// workspace-fingerprint.mjs — 只读机制（advisor / consult）的**改动检查**快照与 diff（批 49 §8）。
//
// 语义（D9）：三层判据 —— ① denied_actions（CLI 报告被拦的动作）② 仓变化 ③ 范围变化。
// **默认任何一层命中都只告警**（并发会话同仓写是常用操作，用户明确拒绝误杀）；只有
// strictReadOnly=true 且（changed 非空，或快照 partial/失败而无法判断）才判失败
// （由 adapter 结算，见 antigravity-adapter.mjs）。
//
// 边界（§8.1）：
// - git 仓：git status --porcelain=v1 -z --untracked-files=all（**异步** execFile，5s 超时），
//   对脏/未跟踪档补 stat(size,mtime)；脏档上限 2000。git 不可用/非仓 ⇒ fs 兜底。
// - 非 git：遍历 cwd，跳过 .git / node_modules，记 path -> {size, mtimeMs}；上限 5000 档，超限标 partial。
// - 全部只读：不改任何文件、不写盘。
import { execFile as nodeExecFile } from "node:child_process"
import { readdir as fsReaddir, stat as fsStat } from "node:fs/promises"
import { join, relative, resolve, sep } from "node:path"

export const FINGERPRINT_DEFAULT_TIMEOUT_MS = 5000
export const FINGERPRINT_MAX_GIT_FILES = 2000
export const FINGERPRINT_MAX_FS_FILES = 5000

const isWin = (platform) => (platform ?? process.platform) === "win32"
const normRel = (p) => String(p ?? "").split("\\").join("/")
// fs 兜底全异步（第四轮修复 🔵 #7）：同步 readdir/stat 在 5000 档上限下会阻塞宿主事件循环
// （consult 并行子会话各跑一次快照）。默认用 node:fs/promises；deps.fs 是可注入的异步缝
// （{ readdir, stat }）——注入对象里即使带同步方法，也永远不会被本模块调用。
const defaultFsAsync = { readdir: fsReaddir, stat: fsStat }
function fsSeam(d) {
  const f = (d && typeof d === "object" && d.fs && typeof d.fs === "object") ? d.fs : null
  return {
    readdir: f && typeof f.readdir === "function" ? f.readdir : fsReaddir,
    stat: f && typeof f.stat === "function" ? f.stat : fsStat,
  }
}
const statOf = async (abs, fsAsync) => {
  const stFn = (fsAsync && typeof fsAsync.stat === "function") ? fsAsync.stat : fsStat
  try {
    const st = await stFn(abs)
    return { size: st.size, mtimeMs: st.mtimeMs }
  } catch { return { size: null, mtimeMs: null } }
}

/**
 * 异步 execFile 包装（修复 🟡 #7）：默认走异步 execFile，**不阻塞事件循环**。
 * 注入口优先级：deps.execFile（异步）> deps.execFileSync（同步兼容缝，仅测试注入）。
 * @returns {Promise<string>}
 */
function makeExecAsync(d) {
  if (typeof d.execFile === "function") return (file, args, opts) => Promise.resolve(d.execFile(file, args, opts))
  if (typeof d.execFileSync === "function") return (file, args, opts) => Promise.resolve(d.execFileSync(file, args, opts))
  return (file, args, opts) => new Promise((resolveDone, reject) => {
    nodeExecFile(file, args, opts, (err, stdout) => (err ? reject(err) : resolveDone(stdout)))
  })
}

/** git status 的路径是**仓库根**相对；取 --show-prefix 才能归一成 cwd 相对（🔵 #15）。 */
async function gitShowPrefix(execFile, cwd, timeoutMs) {
  try {
    const out = await execFile("git", ["rev-parse", "--show-prefix"], {
      cwd,
      timeout: timeoutMs,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    })
    const s = String(out ?? "").replace(/\r?\n/g, "")
    if (s === "") return ""
    // git 输出形如 "sub/dir/"；畸形（无尾斜杠 / NUL / 反斜杠）⇒ 视为仓库根，宁可退回旧语义。
    if (!s.endsWith("/") || /[\\\0]/.test(s)) return ""
    return s
  } catch {
    return "" // 非 git / 不可用 ⇒ 与 status 的失败分支同向：按仓库根处理
  }
}

/**
 * git status -z 解析（rename/copy 的第二个 NUL 字段丢弃）。
 * 修复（🔵 #10）：partial 只在**确实存在第 maxFiles+1 个候选项**时置位——恰好 maxFiles
 * 个脏档且未截断时不得谎报 partial（旧实现 >= 判据 off-by-one）。
 * ★ t-15 #9（第六轮评审 🔵 #9）：判据改成与 walkFs 同形的**计数器**——旧实现每轮
 *   Object.keys(out).length 重建键数组（2000 档 ≈ 2M 次键拷贝），且 >= 判据与
 *   「恰好收满不算截断」的注释并存容易误读。语义保持逐字不变：第 maxFiles+1 个候选
 *   才置 truncated，恰好 maxFiles 个则正常结束。
 * @returns {{files: object, truncated: boolean}}
 */
function parseGitStatusZ(text, maxFiles = FINGERPRINT_MAX_GIT_FILES) {
  const out = {}
  let truncated = false
  let count = 0
  const parts = String(text ?? "").split("\0")
  for (let i = 0; i < parts.length; i++) {
    const tok = parts[i]
    if (!tok) continue
    const xy = tok.slice(0, 2)
    const path = normRel(tok.slice(3))
    if (!path) continue
    // 与 walkFs 同形：先计数再判上限 ⇒ 恰好收满 maxFiles 个不置 truncated，
    // 出现第 maxFiles+1 个候选才置位（该候选不入 files，与旧实现一致）。
    // 只数**新**路径（旧实现数 Object.keys(out) 的长度 ⇒ 同路径重复 token 不得提前截断）。
    if (!Object.prototype.hasOwnProperty.call(out, path)) {
      count++
      if (count > maxFiles) { truncated = true; break }
    }
    out[path] = { status: xy.trim() === "" ? xy : xy.trim(), size: null, mtimeMs: null }
    if (xy[0] === "R" || xy[0] === "C") i++ // -z：原路径是下一字段
  }
  return { files: out, truncated }
}

/**
 * fs 兜底遍历（跳过 .git / node_modules）。**全异步**（第四轮修复 🔵 #7）：readdir/stat 都走
 * fs.promises（可注入），5000 档上限下不再同步阻塞事件循环；每个 stat 之间天然让出。
 * 修复（🔵 #10）：partial 只在**第 maxFiles+1 个文件**出现时置位——恰好收满 maxFiles 个
 * 文件、栈里只剩空目录时不得误标「已截断」（旧实现循环顶端 count>=max 即置位）。
 * ★ t-15 #6（第六轮评审 🟡 #6）：**目录读失败 ≠ 空目录**。旧实现 catch 后直接 continue，
 *   根 cwd 整片不可读时返回 {ok:true, files:{}, partial:false} ⇒ diff 判「无变化」⇒
 *   strictReadOnly 把「无法判断」当「无变化」放行（偏离设计档 §8.2 的 fail-closed）。
 *   现在根读失败或任一子目录读失败都置 partial=true（其余可读目录照常收录），由 adapter
 *   既有 partial 分支在 strict 下按失败处理。
 * @param {string} root
 * @param {number} maxFiles
 * @param {{readdir: Function, stat: Function}} [fsAsync]
 */
async function walkFs(root, maxFiles, fsAsync) {
  const f = fsAsync ?? defaultFsAsync
  const files = {}
  let partial = false
  const stack = [""]
  let count = 0
  outer: while (stack.length > 0) {
    const rel = stack.pop()
    let entries
    try { entries = await f.readdir(rel === "" ? root : join(root, rel), { withFileTypes: true }) } catch {
      // ★ t-15 #6：读失败同样让快照**不可判定**（根读失败＝整个快照不可读；子目录读失败＝
      //   该子树的增删不可判定）⇒ partial=true，绝不当作空目录放行。
      partial = true
      continue
    }
    for (const ent of entries) {
      const name = ent.name
      if (name === ".git" || name === "node_modules") continue
      const childRel = rel === "" ? name : rel + "/" + name
      if (ent.isDirectory()) { stack.push(childRel); continue }
      count++
      if (count > maxFiles) { partial = true; break outer }
      const st = await statOf(join(root, childRel), f)
      files[childRel] = { status: "file", size: st.size, mtimeMs: st.mtimeMs }
    }
  }
  return { files, partial }
}

/**
 * 工作区快照（只读，异步）。
 * @param {object} deps — 注入缝 { execFile?, execFileSync?, fs?, platform?, now? }（默认 execFile 异步、
 *                        fs 为 node:fs/promises；fs 的 { readdir, stat } 均可替换；now 为时钟缝，缺省 Date.now）
 * @param {{cwd: string, timeoutMs?: number}} opts
 * @returns {Promise<{ok: boolean, kind: "git"|"fs", files: object, partial: boolean, error?: string}>}
 */
export async function snapshotWorkspace(deps, opts) {
  const d = deps ?? {}
  const o = opts ?? {}
  const cwd = o.cwd ?? process.cwd()
  const timeoutMs = Number.isFinite(o.timeoutMs) && o.timeoutMs > 0 ? o.timeoutMs : FINGERPRINT_DEFAULT_TIMEOUT_MS
  const execFile = makeExecAsync(d)
  const fsAsync = fsSeam(d)
  // ★ t-13 #13（第五轮评审 🔵 #13）：git 腿的两次调用共享**同一个**截止时间。
  //   旧实现 status 与 rev-parse 各给 timeoutMs（默认 5s）⇒ 快照最长约 10s，与设计档 §8.1
  //   「git 腿 5s 超时」不符。现在 status 用完整预算，show-prefix 只拿**剩余预算**。
  // ★ t-24 #3（t-23 代码评审 🔵 #3）：时钟注入缝（与 adapter 的 `deps.now` 同形）——两次 git 调用的
  // 耗时可用假时钟确定性驱动（旧实现硬读 Date.now ⇒ 测试只能真实忙等，宿主抢占即
  // 假红）。生产路径行为零变化。
  const now = typeof d.now === "function" ? d.now : Date.now
  const gitStartedAt = now()
  let gitOut = null
  try {
    gitOut = await execFile("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], {
      cwd,
      timeout: timeoutMs,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    })
  } catch {
    gitOut = null // 非 git / git 不可用 / 超时 ⇒ fs 兜底
  }
  if (gitOut !== null) {
    const parsed = parseGitStatusZ(gitOut)
    const files = parsed.files
    const truncated = parsed.truncated
    // 修复（🔵 #15）：status 路径相对仓库根；cwd 是仓库子目录时 join(cwd, rel) 全 miss。
    // 归一 = repoRoot + rev-parse --show-prefix，快照键统一成 **cwd 相对**（scope 解析同一基座）。
    // t-13 #13：第二次 git 调用只拿剩余预算（至少 1ms——已耗尽时不允许无限期）。
    const remainingMs = Math.max(1, timeoutMs - (now() - gitStartedAt))
    const prefix = await gitShowPrefix(execFile, cwd, remainingMs)
    const depth = prefix.split("/").filter(Boolean).length
    const repoRoot = depth > 0 ? resolve(cwd, ...Array(depth).fill("..")) : cwd
    const normalized = {}
    for (const rel of Object.keys(files)) {
      const abs = join(repoRoot, rel)
      // 每个 stat 都 await ⇒ 2000 档上限下也会定期让出事件循环（🔵 #7）。
      const st = await statOf(abs, fsAsync)
      normalized[normRel(relative(cwd, abs))] = { ...files[rel], size: st.size, mtimeMs: st.mtimeMs }
    }
    return { ok: true, kind: "git", files: normalized, partial: truncated }
  }
  try {
    const w = await walkFs(cwd, FINGERPRINT_MAX_FS_FILES, fsAsync)
    return { ok: true, kind: "fs", files: w.files, partial: w.partial }
  } catch (e) {
    return { ok: false, kind: "fs", files: {}, partial: false, error: e?.message ?? String(e) }
  }
}

// 测试专用导出（下划线前缀 = 内部实现可见性，不是公开 API）：边界值（maxFiles）无法从
// 公开快照面低成本驱动，直接对纯函数做边界腿。
export { walkFs as _walkFsForTests, parseGitStatusZ as _parseGitStatusZForTests }
// 注：_walkFsForTests 自第四轮修复（🔵 #7）起是 **async**（fs.promises）；调用方必须 await。

// fs 兜底（§8.1）把文件标成 "file"；git 标 M/A/D/??。对外统一归一（第四轮修复 🟡 #6）：
// 新增 ⇒ A（git 的 ?? / A 原样保留），修改 ⇒ M（"file" 与空 status 都映射 M）——调用方与告警
// 文本此前会看到 fs 专属的 "file"，与 git 快照不同形。
const addedStatusOf = (f) => {
  const s = f && typeof f.status === "string" ? f.status : ""
  return (s === "" || s === "file") ? "A" : s
}
const modifiedStatusOf = (f) => {
  const s = f && typeof f.status === "string" ? f.status : ""
  return (s === "" || s === "file") ? "M" : s
}

/** 快照 diff：新增 / 修改 / 删除（size/mtime 或 status 变化）。
 *  任一侧 `partial`（快照被截断）⇒ 增删不可判定：`changed` 恒空、只标 `partial`。
 *  before/after 的 `kind` 不一致（git ↔ fs）⇒ `kindMismatch`：两侧 status 语义不可比
 *  （fs 的 file ↔ git 的 M），`changed` 恒空——调用方须转成 snapshotError（strict fail-closed）。 */
export function diffWorkspace(before, after) {
  const b = before && typeof before === "object" && before.files ? before : { files: {}, partial: false }
  const a = after && typeof after === "object" && after.files ? after : { files: {}, partial: false }
  const beforeKind = typeof b.kind === "string" ? b.kind : null
  const afterKind = typeof a.kind === "string" ? a.kind : null
  // 只有**两侧都记录了** kind 才判不一致（注入/旧夹具可能不带 kind —— 保持兼容）。
  const kindMismatch = Boolean(beforeKind && afterKind && beforeKind !== afterKind)
  const keys = [...new Set([...Object.keys(b.files ?? {}), ...Object.keys(a.files ?? {})])].sort()
  const changed = []
  for (const path of keys) {
    const bf = (b.files ?? {})[path]
    const af = (a.files ?? {})[path]
    if (!bf && af) { changed.push({ status: addedStatusOf(af), path }); continue }
    if (bf && !af) { changed.push({ status: "D", path }); continue }
    if (!bf || !af) continue
    const statChanged = bf.size !== af.size || bf.mtimeMs !== af.mtimeMs
    if (bf.status !== af.status || statChanged) changed.push({ status: modifiedStatusOf(af), path, previousStatus: bf.status ?? null })
  }
  // 第四轮修复（🔵 #8）：任一侧 partial（git >2000 / fs >5000 被截断）时，被截掉的路径会被
  // 误判成 "A"/"D" ⇒ **不可判定的 diff 不产出 changed**（只标 partial）；strictReadOnly 由
  // adapter 走「无法判断 ⇒ fail-closed」分支，避免把伪增删当评审失败证据。
  const partial = Boolean(b.partial || a.partial)
  if (kindMismatch) return { changed: [], partial, kindMismatch: true, beforeKind, afterKind }
  return { changed: partial ? [] : changed, partial, kindMismatch: false, beforeKind, afterKind }
}

/**
 * 范围命中：变化文件是否落在评审范围（paths ∪ documents）内。
 *
 * ★ t-14 #7（第五轮评审 🔵 #7）：平台判定**可注入**（缺省 `process.platform`），与
 * `lib/advisor.mjs` 的 `codeReviewScopeKey`（同签名的 `platform = process.platform` 形参）同式。
 * 旧形态硬读 `process.platform`（`isWin()` 缺省参数）⇒ 在非 Windows 宿主上把大小写折叠逻辑删掉
 * **不会有任何腿转红**（同一类可测性缺口，批 50 已为范围键修过一次）。调用点零改动。
 * @param {{path: string}[]} changed
 * @param {{paths?: string[], documents?: string[]}} scope
 * @param {string} cwd
 * @param {string} [platform] — 大小写/分隔符折叠的平台判定；缺省 `process.platform`
 * @returns {{status: string, path: string}[]}
 */
export function scopeChangedPaths(changed, scope, cwd, platform = process.platform) {
  const list = []
  for (const p of (scope?.paths ?? [])) if (typeof p === "string" && p.trim() !== "") list.push(p.trim())
  for (const d of (scope?.documents ?? [])) if (typeof d === "string" && d.trim() !== "") list.push(d.trim())
  if (list.length === 0) return []
  const win = isWin(platform)
  const fold = (s) => (win ? s.toLowerCase() : s)
  const bases = list.map((p) => fold(resolve(cwd, p)))
  const sepFolded = win ? sep.toLowerCase() : sep
  const hits = []
  for (const c of (Array.isArray(changed) ? changed : [])) {
    const abs = fold(resolve(cwd, c.path))
    const hit = bases.some((base) => abs === base || abs.startsWith(base.endsWith(sepFolded) ? base : base + sepFolded))
    if (hit) hits.push(c)
  }
  return hits
}

/**
 * 告警文本（§8.3）。无变化且无 denied_actions ⇒ null（不产生空告警）。
 * @param {{status: string, path: string}[]} changed
 * @param {{status: string, path: string}[]} scopeChanged
 * @param {unknown[]} deniedActions
 * @param {{partial?: boolean}} [opts] — partial = 任一侧快照被截断（调用方不得只靠自有拼接：
 *   旧实现把「无法完整判断」放在 adapter 侧另拼一段，调用方漏拼就会静默丢失）
 * @returns {string|null}
 */
export function formatChangeWarning(changed, scopeChanged, deniedActions, opts) {
  const ch = Array.isArray(changed) ? changed : []
  const sc = Array.isArray(scopeChanged) ? scopeChanged : []
  const denied = Array.isArray(deniedActions) ? deniedActions : []
  const partial = !!(opts && opts.partial)
  const lines = []
  // 第四轮修复（🟡 #6）：partial/truncated 必须出现在告警正文里（且排在 changed 之前）。
  if (partial) {
    lines.push("[thincoder-suite] 改动检查：工作区快照被截断（partial），本次无法完整判断变化——增删比对已跳过（strictReadOnly=true 时按失败处理）。")
  }
  if (denied.length > 0) {
    const labels = denied.map((d) => (typeof d === "string" ? d : JSON.stringify(d))).join(", ")
    lines.push("[thincoder-suite] 本次评审期间 CLI 报告被拒绝的动作（plan 模式拦截）：" + labels
      + " —— 文件应未被修改；若确有写入，请复核工作区。")
  }
  if (ch.length > 0) {
    if (lines.length > 0) lines.push("")
    lines.push("[thincoder-suite] 评审期间工作区发生变化（可能来自并发会话，未判失败）：")
    for (const f of ch.slice(0, 20)) lines.push("  " + String(f.status ?? "?").padEnd(2) + " " + f.path)
    if (ch.length > 20) lines.push("  …（另有 " + (ch.length - 20) + " 档）")
    if (sc.length > 0) {
      lines.push("评审范围内变化：" + sc.length + " 档 —— 若并发会话未改这些文件，请复核本次评审是否被写入污染。")
    }
  }
  return lines.length > 0 ? lines.join("\n") : null
}
