#!/usr/bin/env node
// scripts/release.mjs — 一键发版：**让版本号撞号在结构上不可能**（批 0.43.31）。
//
// 用户裁定（2026-12-09）：「发版脚本自动避让」。两台机器共享同一个仓、但不共享一张桌子 ⇒
// 规则必须住在仓里（本脚本 + AGENTS.md 的第四节小节 + package.json 的 release script），
// 而不是靠人喊一句「我这版是 0.43.31，你别撞」。
//
// 机制（顺序即实现顺序）：
//   ⓪ 发版分支守卫：当前分支**必须恰好是 main**（`git rev-parse --abbrev-ref HEAD`），否则
//      **拒绝并零写入退出非零**。理由：本脚本 push 的是 **refs/heads/main**，不是当前 HEAD ——
//      在工作树（HEAD = dsh-xxxx）里跑会**静默把一条陈旧的 main 推上去**（2026-12-09 差点发生）。
//   ① 工作树卫生闸：除 package.json / CHANGELOG.md 之外还有脏文件 ⇒ **点名并退出非零**。
//   ② git fetch --tags origin（远端真号只有 fetch 之后才知道）。
//   ③ remoteMax = max(远端 tag vX.Y.Z, origin/main 的 package.json#version)；本地号 V。
//   ④ V > remoteMax ⇒ 用 V；否则改号 remoteMax.patch+1，并改写 package.json#version +
//      CHANGELOG **首个** 「## [V]」节头（只改第一个，绝不碰后面的节）。
//      同时打印「仍然字面含旧版本号的文件」清单——**只报不改**（不猜着改文档）。
//   ⑤ commit「release V'」，**只暂存** package.json + CHANGELOG.md（绝不 git add -A）。
//   ⑥ git push origin main；被拒 ⇒ fetch → merge --ff-only → 分叉则 merge → 冲突则
//      merge --abort + 恢复开跑前版本 + 非零退出（**绝不 force push、绝不留半合并工作树**）；
//      合并成功后重算远端最大号，需要就再改号并 amend / 新提交，然后重试 push。**三次封顶**。
//   ⑦ push 成功后建 tag vV'（已存在且指向同一提交 ⇒ 跳过并告警）并推送；最后打摘要
//      （选定版本 / 用了几次 / 改号历史）。
//
// 旗标：--dry-run（只读：算出并打印计划，一个字节都不写）· --no-tag（不建也不推 tag）。
//
// ★ --dry-run 与「非 main 分支拒绝」的关系（**刻意的不对称，明确登记**）：分支守卫存在的唯一理由是
//   **本脚本要 push origin main**；--dry-run 不提交不 push，故它**不阻断** dry-run，而是把「当前分支
//   不是 main —— 真实运行会在此拒绝」响亮打印出来，然后继续把计划列全（否则在工作树里跑 dry-run
//   永远只能看到一条拒绝，也就永远验不了版本算法）。
//
// ★ --dry-run 与「脏树拒绝」的关系（**刻意的不对称，明确登记**）：脏树闸存在的唯一理由是
//   **本脚本要写文件 / 要提交**；--dry-run 不写任何东西，故它**不阻断** dry-run，而是把脏文件
//   响亮打印出来并注明「真实运行会在此拒绝」。这样 npm run release -- --dry-run 在一个施工中的
//   工作树里仍能报出**它打算选哪个版本**（否则 dry-run 在开发期间永远只能看到「拒绝运行」，
//   也就永远验不了版本算法）。
// ★ --dry-run **仍会执行 git fetch --tags origin**（它只更新 .git 里的远端引用，不动任何受版本
//   控制的文件）——不 fetch 算出来的「远端最大号」就是陈旧的，而那正是本脚本要消灭的错。
//
// 纪律：零新增依赖、纯 node ESM；只调 git 与读写这两个文件；所有状态写点都「先算后写」，
//   冲突时按内存里的开跑前快照恢复。
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

/** 本脚本唯一会写入 / 提交的文件（其余任何脏文件 ⇒ 真实运行拒绝）。 */
export const RELEASE_FILES = Object.freeze(["package.json", "CHANGELOG.md"])
/** 撞号重推的硬上限（三次封顶；永不 force push）。 */
export const MAX_PUSH_ATTEMPTS = 3

// ═══════════════════════════ 纯函数（unit-test 面：全部可注入，零 git、零网络） ═══════════════════════════

/** semver 解析：接受可选 v 前缀，**只认 X.Y.Z[-pre][+build]**；畸形 ⇒ null（绝不猜）。
 *  build 元数据被丢弃（semver 的优先级定义里它不参与比较），pre-release 保留。 */
export function parseSemver(input) {
  if (typeof input !== "string") return null
  const s = input.trim().replace(/^v/, "")
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(s)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease: m[4] === undefined ? null : m[4] }
}

/** 规范化回字符串（永远不带 v 前缀，不带 build 元数据）。 */
export function formatSemver(v) {
  if (!v || typeof v !== "object") return null
  const base = v.major + "." + v.minor + "." + v.patch
  return v.prerelease === null || v.prerelease === undefined ? base : base + "-" + v.prerelease
}

/** pre-release 片段比较（semver §11）：数字段按数值、字母段按字典序、数字段 < 字母段、
 *  段数少者在共同前缀相同时更小、**正式版大于任何 pre-release**。 */
function comparePrerelease(a, b) {
  if (a === b) return 0
  if (a === null || a === undefined) return 1
  if (b === null || b === undefined) return -1
  const A = String(a).split(".")
  const B = String(b).split(".")
  for (let i = 0; i < Math.max(A.length, B.length); i += 1) {
    const x = A[i]
    const y = B[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) {
      const d = Number(x) - Number(y)
      if (d !== 0) return d < 0 ? -1 : 1
      continue
    }
    if (xn !== yn) return xn ? -1 : 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** semver 比较：接受字符串或 parseSemver 的产物；不可解析 ⇒ 抛（fail-closed，不猜顺序）。 */
export function compareSemver(a, b) {
  const A = typeof a === "string" ? parseSemver(a) : a
  const B = typeof b === "string" ? parseSemver(b) : b
  if (!A || !B) throw new TypeError("compareSemver: 非 semver 输入 " + JSON.stringify([a, b]))
  for (const k of ["major", "minor", "patch"]) {
    if (A[k] !== B[k]) return A[k] < B[k] ? -1 : 1
  }
  return comparePrerelease(A.prerelease, B.prerelease)
}

/** 一串版本里的最大值（畸形项被忽略；空集 / 全畸形 ⇒ null）。返回规范化字符串。 */
export function maxSemver(versions) {
  let best = null
  const list = Array.isArray(versions) ? versions : (typeof versions === "string" ? versions.split("\n") : [])
  for (const raw of list) {
    const v = parseSemver(String(raw === null || raw === undefined ? "" : raw).trim())
    if (!v) continue
    if (best === null || compareSemver(v, best) > 0) best = v
  }
  return best === null ? null : formatSemver(best)
}

/** git tag --list 的逐行输出 → 版本串（去 v、保留 pre-release）；畸形行**忽略**。
 *  ★ 刻意不排序、不去重：调用方拿它喂 maxSemver / computeNextVersion。 */
export function parseTags(list) {
  const lines = Array.isArray(list) ? list : String(list === null || list === undefined ? "" : list).split("\n")
  const out = []
  for (const line of lines) {
    const t = String(line === null || line === undefined ? "" : line).trim()
    if (t === "") continue
    const v = parseSemver(t)
    if (v) out.push(formatSemver(v))
  }
  return out
}

/** 该不该改号：本地号 **大于** 远端最大号 ⇒ 不改；相等或更小 ⇒ 改；远端集合为空 ⇒ 不改。 */
export function shouldRenumber(localVersion, remoteVersions) {
  const local = parseSemver(localVersion)
  if (!local) throw new TypeError("shouldRenumber: 本地版本不是 semver：" + JSON.stringify(localVersion))
  const remoteMax = maxSemver(remoteVersions)
  if (remoteMax === null) return false
  return compareSemver(local, remoteMax) <= 0
}

/** patch + 1（**丢掉 pre-release**：0.44.0-rc.1 的下一枚是 0.44.1，不是 0.44.0-rc.2）。 */
export function bumpPatch(version) {
  const v = parseSemver(version)
  if (!v) return null
  return v.major + "." + v.minor + "." + (v.patch + 1)
}

/** 选定发版号：本地号 > 远端最大号 ⇒ 原样保留；否则 = **remoteMax.patch+1**（不是本地 patch+1）。
 *  ★ 这是本脚本的心脏：两台机器各自把本地号 +1 会撞；改成「远端最大号 + 1」后，
 *    后发的那台机器**必然**越过先发的那台。 */
export function computeNextVersion(localVersion, remoteVersions) {
  const local = parseSemver(localVersion)
  if (!local) throw new TypeError("computeNextVersion: 本地版本不是 semver：" + JSON.stringify(localVersion))
  const remoteMax = maxSemver(remoteVersions)
  if (remoteMax === null || compareSemver(local, remoteMax) > 0) return formatSemver(local)
  return bumpPatch(remoteMax)
}

/** CHANGELOG 的**首个** 「## [V]」节头改名。三条刻意的语义：
 *  ① 只认**第一个**版本头（后面的节一律不动——历史节的头是既有事实）；
 *  ② 第一个头若 ≠ from ⇒ **原样返回**（宁可不动，也不去猜「作者是不是写错了」）；
 *  ③ 除方括号内的版本号之外，节头其余文本（日期 / 破折号）逐字保留。 */
export function renumberChangelogHeader(text, from, to) {
  const src = String(text === null || text === undefined ? "" : text)
  const fromV = String(from === null || from === undefined ? "" : from).trim()
  const toV = String(to === null || to === undefined ? "" : to).trim()
  if (fromV === "" || toV === "" || fromV === toV) return src
  const first = /^##[^\S\n]*\[([^\]]+)\]/m.exec(src)
  if (!first) return src
  if (first[1].trim() !== fromV) return src
  return src.slice(0, first.index) + "## [" + toV + "]" + src.slice(first.index + first[0].length)
}

/** 只替换**顶层** version 字段的字面值；用正则而非 JSON.stringify ⇒ 原文件的缩进 / 键序 /
 *  行尾风格（本仓工作树是 CRLF）**逐字保留**。缺字段 ⇒ 抛（不猜格式、不重建文件）。 */
export function setPackageVersionText(raw, version) {
  const src = String(raw === null || raw === undefined ? "" : raw)
  const next = String(version === null || version === undefined ? "" : version).trim()
  if (!parseSemver(next)) throw new TypeError("setPackageVersionText: 目标版本不是 semver：" + JSON.stringify(version))
  const re = /^([^\S\n]*"version"[^\S\n]*:[^\S\n]*")[^"]*(")/m
  if (!re.test(src)) throw new Error("package.json 缺少顶层 \"version\" 字段——拒绝改写（不猜格式）")
  return src.replace(re, (_, head, tail) => head + next + tail)
}

/** porcelain v1 单行 → 路径。支持 XY path / rename 形态 XY old -> new / 引号形态去引号。 */
export function statusPathOf(line) {
  const s = String(line === null || line === undefined ? "" : line)
  if (s.length < 4) return ""
  let rest = s.slice(3)
  const arrow = rest.indexOf(" -> ")
  if (arrow >= 0) rest = rest.slice(arrow + 4)
  rest = rest.trim()
  if (rest.length >= 2 && rest.startsWith("\"") && rest.endsWith("\"")) rest = rest.slice(1, -1)
  return rest.replace(/\\/g, "/")
}

/** porcelain 输出 → 非空状态行（空串 / 全空行 ⇒ 空数组）。 */
export function parseStatusLines(porcelain) {
  return String(porcelain === null || porcelain === undefined ? "" : porcelain)
    .split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l !== "")
}

/** 脏树闸的**唯一谓词**：返回**不在允许清单里**的状态行（原样，供逐行打印）。
 *  allowed 的路径口径与 statusPathOf 同形（正斜杠、无引号）。 */
export function unexpectedDirtyFiles(porcelain, allowed) {
  const list = Array.isArray(allowed) ? allowed : RELEASE_FILES
  const allow = new Set(list.map((p) => String(p).replace(/\\/g, "/")))
  return parseStatusLines(porcelain).filter((line) => {
    const p = statusPathOf(line)
    return p === "" || !allow.has(p)
  })
}

/** 旗标解析（未知旗标 ⇒ unknown 非空，由 main 拒绝——静默忽略旗标是「以为打了却没生效」的温床）。 */
export function parseArgs(argv) {
  const out = { dryRun: false, tag: true, help: false, unknown: [] }
  for (const a of Array.isArray(argv) ? argv : []) {
    if (a === "--dry-run" || a === "-n") out.dryRun = true
    else if (a === "--no-tag") out.tag = false
    else if (a === "--help" || a === "-h") out.help = true
    else out.unknown.push(String(a))
  }
  return out
}

/** 发版分支守卫的**唯一谓词**：当前分支**恰好**是 expected（默认 "main"）⇒ true。
 *  ① 先 trim 再比（git 输出按行给，行尾空白不该改变结论）；
 *  ② 比较**大小写敏感**（main ≠ Main）；
 *  ③ 工作树分支名（dsh-xxxx）/ detached 的 "HEAD" / 空串 / null / undefined 一律 false。 */
export function isReleasableBranch(currentBranch, expected = "main") {
  const branch = String(currentBranch === null || currentBranch === undefined ? "" : currentBranch).trim()
  const want = String(expected === null || expected === undefined ? "" : expected).trim()
  if (branch === "" || want === "") return false
  return branch === want
}

// ═══════════════════════════ git 单点（所有外部命令都在这里） ═══════════════════════════

const normalizeEol = (s) => String(s === null || s === undefined ? "" : s).replace(/\r\n?/g, "\n")

/** 跑一条 git；默认失败即抛（fail-closed）。allowFail 把非零退出变成返回值（调用方自己判）。 */
function git(args, opts) {
  const o = opts || {}
  const cwd = o.cwd || process.cwd()
  try {
    const out = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 32 * 1024 * 1024,
      ...(o.timeoutMs ? { timeout: o.timeoutMs } : {}),
    })
    return { ok: true, code: 0, out: normalizeEol(out), err: "" }
  } catch (e) {
    const code = typeof e.status === "number" ? e.status : 1
    const out = normalizeEol(e.stdout)
    const err = normalizeEol(e.stderr)
    if (o.allowFail) return { ok: false, code, out, err }
    throw new Error("git " + args.join(" ") + " 失败（exit " + code + "）："
      + (err.trim() || out.trim() || String(e.message === undefined ? e : e.message)))
  }
}

const firstLine = (s) => String(s === null || s === undefined ? "" : s)
  .split("\n").map((l) => l.trim()).filter((l) => l !== "")[0] || ""

/** 主仓检出目录（给「请到主仓目录运行」的指路，不猜路径）。
 *  从 `git rev-parse --git-common-dir` 推：main 检出 ⇒ `<root>/.git` ⇒ dirname = `<root>`；
 *  linked worktree ⇒ 主仓 .git 的路径 ⇒ dirname = 主仓检出目录。
 *  推不出来（裸仓 / 命令失败 / 空输出）⇒ null —— 调用方给**不带具体路径**的指路，绝不瞎编。 */
function mainCheckoutOf(root) {
  const common = git(["rev-parse", "--git-common-dir"], { cwd: root, allowFail: true })
  if (!common.ok) return null
  const dir = common.out.trim()
  if (dir === "") return null
  const abs = resolve(root, dir)
  return basename(abs) === ".git" ? dirname(abs) : null
}

// ═══════════════════════════ 计划层（纯编排：算出「要做什么」，main 负责「做」） ═══════════════════════════

/** 采集远端事实：tag 版本表 + origin/main 的 package.json 版本 + 两者最大值。 */
function collectRemote(root) {
  const tagList = git(["tag", "--list", "v*"], { cwd: root, allowFail: true })
  const tags = tagList.ok ? parseTags(tagList.out) : []
  const mainPkg = git(["show", "origin/main:package.json"], { cwd: root, allowFail: true })
  let mainVersion = null
  if (mainPkg.ok) {
    const m = /"version"[^\S\n]*:[^\S\n]*"([^"]+)"/.exec(mainPkg.out)
    if (m && parseSemver(m[1])) mainVersion = formatSemver(parseSemver(m[1]))
  }
  const versions = mainVersion === null ? tags.slice() : tags.concat([mainVersion])
  return { tags, mainVersion, versions, remoteMax: maxSemver(versions) }
}

/** 旧版本号的「残留清单」：只报不改（文档里的版本号由作者自己判断该不该动）。 */
function staleVersionReport(root, oldVersion) {
  const r = git(["grep", "--count", "--fixed-strings", "-e", oldVersion], { cwd: root, allowFail: true })
  if (!r.ok) return []
  const out = []
  for (const line of r.out.split("\n")) {
    const s = line.trim()
    if (s === "") continue
    const i = s.lastIndexOf(":")
    if (i <= 0) { out.push({ file: s, count: null }); continue }
    out.push({ file: s.slice(0, i), count: Number(s.slice(i + 1)) })
  }
  return out
}

// ═══════════════════════════ 执行层 ═══════════════════════════

const say = (s) => console.log(s === undefined ? "" : s)
const warn = (s) => console.warn("[release] ⚠ " + s)
const boom = (s) => console.error("[release] ❌ " + s)

function printHelp() {
  say("用法：npm run release -- [--dry-run] [--no-tag]")
  say("")
  say("  --dry-run   只读：算出并打印计划（选定版本 / 要不要改号 / 会提交什么 / 会推什么），不写任何文件")
  say("              工作树脏时只告警不阻断——它本来就不写东西（真实运行会拒绝并退出非零）")
  say("              当前分支不是 main 时同样只告警不阻断（真实运行会拒绝并退出非零：脚本推的是 origin main，不是当前 HEAD）")
  say("  --no-tag    不创建也不推送 tag（只提交 + push main）")
  say("  --help      本帮助")
  say("")
  say("规则（AGENTS.md §四）：发版一律走 npm run release；撞号由脚本自动避让；禁止人手挑号、禁止 force push。")
}

/** 改号：把 package.json 与 CHANGELOG 的首节头从 from 改到 to。返回改动摘要（供摘要行打印）。 */
function applyRenumber(root, fromVersion, toVersion) {
  const pkgPath = join(root, "package.json")
  const clPath = join(root, "CHANGELOG.md")
  const pkgRaw = readFileSync(pkgPath, "utf8")
  const clRaw = existsSync(clPath) ? readFileSync(clPath, "utf8") : null
  const pkgNext = setPackageVersionText(pkgRaw, toVersion)
  const clNext = clRaw === null ? null : renumberChangelogHeader(clRaw, fromVersion, toVersion)
  writeFileSync(pkgPath, pkgNext)
  if (clNext !== null) writeFileSync(clPath, clNext)
  return {
    pkgChanged: pkgNext !== pkgRaw,
    changelogChanged: clNext !== null && clNext !== clRaw,
    changelogMissing: clRaw === null,
  }
}

/** merge origin/main：先 --ff-only；分叉则普通 merge；冲突则 **当场 --abort**（绝不留半合并工作树）。 */
function mergeOriginMain(root) {
  const ff = git(["merge", "--ff-only", "origin/main"], { cwd: root, allowFail: true })
  if (ff.ok) return { ok: true, mode: "ff-only" }
  const mg = git(["merge", "--no-edit", "origin/main"], { cwd: root, allowFail: true })
  if (mg.ok) return { ok: true, mode: "merge" }
  git(["merge", "--abort"], { cwd: root, allowFail: true })
  return { ok: false, mode: "conflict", detail: (mg.err || mg.out || "").trim() }
}

/**
 * 失败回滚（只在「合并冲突」这条路上用）：把开跑前的工作树状态**原样还回去**。
 *  ① merge 已在 mergeOriginMain 内 abort 过；
 *  ② 本脚本自己造的提交（且**恰好**是 HEAD，线性）⇒ git reset --mixed <开跑前 HEAD>
 *     撤掉它们——--mixed 只移动 HEAD 与索引，**不动工作树、不丢任何未提交内容**；
 *  ③ 最后把 package.json / CHANGELOG.md 的字节按开跑前的备份写回（含作者本来就有的未提交改动）。
 *  绝不 force push、绝不 reset --hard、绝不 clean。
 */
function rollbackToPreRun(root, preRun, headSha) {
  if (preRun.ourCommits.length > 0 && headSha === preRun.ourCommits[preRun.ourCommits.length - 1]) {
    const r = git(["reset", "--mixed", preRun.head], { cwd: root, allowFail: true })
    if (!r.ok) warn("reset --mixed 回滚失败（本地提交仍在，请手工处理）：" + firstLine(r.err || r.out))
    else say("[release] 已撤销本次运行创建的提交（回到开跑前 HEAD " + preRun.head.slice(0, 8) + "）")
  }
  for (const rel of RELEASE_FILES) {
    const saved = preRun.bytes[rel]
    if (typeof saved !== "string") continue
    try { writeFileSync(join(root, rel), saved) } catch (e) { warn("恢复 " + rel + " 失败：" + String(e.message === undefined ? e : e.message)) }
  }
  say("[release] 已把 " + RELEASE_FILES.join(" / ") + " 的字节恢复成开跑前的内容（作者的未提交改动一并保留）")
}

/**
 * 主流程。返回进程退出码（0 = 成功 / dry-run 成功；非零 = 拒绝或失败）。
 * ★ 与 git / 文件系统的一切接触都在本函数里；纯算法在文件上半部（unit-test 面）。
 */
export async function main(argv) {
  const args = Array.isArray(argv) ? argv : process.argv.slice(2)
  const opts = parseArgs(args)
  if (opts.help) { printHelp(); return 0 }
  if (opts.unknown.length > 0) {
    boom("不认识的旗标：" + opts.unknown.join(" ") + "（只支持 --dry-run / --no-tag / --help）")
    return 2
  }

  say("━━ 发版（release）" + (opts.dryRun ? " · dry-run（只读）" : "") + " ━━")

  // ── ① 工作树卫生闸 ────────────────────────────────────────────────
  const top = git(["rev-parse", "--show-toplevel"], { allowFail: true })
  if (!top.ok) {
    boom("当前目录不在 git 工作树内（" + firstLine(top.err || top.out) + "）")
    return 1
  }
  const root = resolve(top.out.trim())
  say("仓库根：" + root)

  // ── ⓪ 发版分支守卫（在任何写之前） ─────────────────────────────────
  // 本脚本 push 的是 **refs/heads/main**，不是当前 HEAD。在工作树（HEAD = dsh-xxxx）里跑，
  // 会把一条**陈旧的 main** 静默推上去 —— 2026-12-09 差点发生。故真实运行只接受 main 分支。
  const branchRead = git(["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, allowFail: true })
  const currentBranch = branchRead.ok ? branchRead.out.trim() : ""
  if (!isReleasableBranch(currentBranch)) {
    const shown = currentBranch !== ""
      ? currentBranch
      : (branchRead.ok ? "（空）" : "（读不到：" + firstLine(branchRead.err || branchRead.out) + "）")
    const mainRoot = mainCheckoutOf(root)
    const advice = mainRoot === null
      ? "请在**主仓目录**（并切到 main）运行：npm run release"
      : "请在主仓目录（并切到 main）运行：cd " + mainRoot + " && npm run release"
    if (!opts.dryRun) {
      boom("当前分支是 " + shown + " —— **不是 main**。本脚本 push 的是 origin main（**不是当前 HEAD**），"
        + "在工作树 / 分支上跑会**静默推送一条陈旧的 main**，故拒绝继续（零写入：未改号、未提交、未 push、未打 tag）。")
      boom(advice)
      return 1
    }
    warn("当前分支是 " + shown + " —— **不是 main**。真实运行会在此**拒绝并退出非零**（本脚本 push 的是 "
      + "origin main，不是当前 HEAD；在工作树里跑会静默推一条陈旧的 main）。--dry-run 不写不推，故继续把计划列全。")
    warn(advice)
  } else {
    say("发版分支：" + currentBranch + " ✓")
  }

  const status = git(["status", "--porcelain=v1"], { cwd: root, allowFail: true })
  if (!status.ok) {
    boom("git status 失败：" + firstLine(status.err || status.out))
    return 1
  }
  const dirtyLines = parseStatusLines(status.out)
  const unexpected = unexpectedDirtyFiles(status.out, RELEASE_FILES)
  const allowedDirty = dirtyLines.filter((l) => unexpected.indexOf(l) < 0)
  if (allowedDirty.length > 0) {
    say("允许的脏文件（本脚本会一并提交）：" + allowedDirty.map((l) => statusPathOf(l)).join(", "))
  }
  if (unexpected.length > 0) {
    const detail = unexpected.map((l) => "  " + l).join("\n")
    if (!opts.dryRun) {
      boom("工作树有本脚本不负责的改动——发版只允许脏 " + RELEASE_FILES.join(" / ") + "，其余请先提交或 stash：")
      console.error(detail)
      return 1
    }
    warn("工作树有 " + unexpected.length + " 个非发版文件的改动（**真实运行会在此拒绝并退出非零**；"
      + "--dry-run 不写任何东西，故继续把计划列全）：")
    console.error(detail)
  }

  // ── 开跑前快照（回滚的唯一依据：字节 + HEAD） ─────────────────────
  const preRunHead = git(["rev-parse", "HEAD"], { cwd: root }).out.trim()
  const preRun = { head: preRunHead, bytes: {}, ourCommits: [] }
  for (const rel of RELEASE_FILES) {
    try { preRun.bytes[rel] = readFileSync(join(root, rel), "utf8") } catch (e) { preRun.bytes[rel] = null }
  }
  const pkgRaw = preRun.bytes["package.json"]
  if (typeof pkgRaw !== "string") {
    boom("读不到 package.json（仓库根：" + root + "）")
    return 1
  }
  let localVersion
  try { localVersion = JSON.parse(pkgRaw).version } catch (e) { localVersion = undefined }
  const localParsed = parseSemver(localVersion)
  if (!localParsed) {
    boom("package.json#version 不是 semver：" + JSON.stringify(localVersion))
    return 1
  }
  const localNorm = formatSemver(localParsed)

  // ── ② fetch --tags origin ────────────────────────────────────────
  say("② git fetch --tags origin …")
  const fetched = git(["fetch", "--tags", "origin"], { cwd: root, allowFail: true, timeoutMs: 180000 })
  if (!fetched.ok) {
    if (!opts.dryRun) {
      boom("fetch 失败——算不出远端最大号，拒绝继续（不会在陈旧信息上改号）：" + firstLine(fetched.err || fetched.out))
      return 1
    }
    warn("fetch 失败，改用**现有**远端引用计算（dry-run 只读，接受陈旧读数）：" + firstLine(fetched.err || fetched.out))
  } else {
    say("   ✓ tags 已更新")
  }

  // ── ③④ 远端最大号 / 选定版本 / 改号 ──────────────────────────────
  const remote = collectRemote(root)
  say("③ 远端事实：tags=" + remote.tags.length + " 个 · origin/main 版本=" + (remote.mainVersion === null ? "（读不到）" : remote.mainVersion)
    + " · remoteMax=" + (remote.remoteMax === null ? "（无）" : remote.remoteMax))
  say("   本地 package.json 版本=" + localNorm)

  const renumbered = shouldRenumber(localNorm, remote.versions)
  let chosen = computeNextVersion(localNorm, remote.versions)
  const history = []
  say("④ 选定发版号：" + chosen + (renumbered
    ? "（本地号 " + localNorm + " ≤ 远端最大号 " + remote.remoteMax + " ⇒ 改号为 remoteMax.patch+1）"
    : "（本地号已大于远端最大号 ⇒ 原样保留）"))

  if (renumbered) {
    if (opts.dryRun) {
      say("   [dry-run] 将改写：package.json#version " + localNorm + " → " + chosen
        + " · CHANGELOG 首个「## [" + localNorm + "]」→「## [" + chosen + "]」")
      const clProbe = preRun.bytes["CHANGELOG.md"]
      if (typeof clProbe === "string" && renumberChangelogHeader(clProbe, localNorm, chosen) === clProbe) {
        warn("CHANGELOG 的首个版本头不是 [" + localNorm + "]（或没有版本头）——真实运行会**原样不动**，请手工确认")
      }
    } else {
      const applied = applyRenumber(root, localNorm, chosen)
      if (!applied.pkgChanged) warn("package.json#version 已是 " + chosen + "（无需改动）")
      if (applied.changelogMissing) warn("没有 CHANGELOG.md——只改 package.json，请手工补 CHANGELOG 条目")
      else if (!applied.changelogChanged) {
        warn("CHANGELOG 首个版本头不是 [" + localNorm + "]（或没有版本头）⇒ **原样未动**；"
          + "请确认顶部节的版本号是不是漏改了")
      }
      say("   ✓ 已改写 package.json" + (applied.changelogChanged ? " + CHANGELOG 首节头" : ""))
    }
    history.push({ from: localNorm, to: chosen, reason: "撞号：remoteMax=" + remote.remoteMax + " ⇒ +patch" })
  }

  // 旧版本号的残留清单（只报不改）
  const stale = staleVersionReport(root, localNorm).filter((x) => RELEASE_FILES.indexOf(x.file) < 0)
  if (stale.length > 0) {
    say("")
    say("   ⚠ 下列文件仍然**字面**含有旧版本号 " + localNorm + "（脚本不猜着改文档，请作者自行确认）：")
    for (const s of stale) {
      say("     - " + s.file + (s.count === null ? "" : "（" + s.count + " 处）"))
    }
    if (opts.dryRun) say("     （dry-run 的读数取自**改写前**的工作树，已略去 package.json / CHANGELOG.md）")
  } else if (renumbered) {
    say("   ✓ 除 package.json / CHANGELOG.md 外，没有别处字面引用旧版本号 " + localNorm)
  }

  // ── ⑤ 提交（只暂存这两个文件） ───────────────────────────────────
  let lastCommit = null
  if (opts.dryRun) {
    say("⑤ [dry-run] 将执行：git add -- " + RELEASE_FILES.join(" ") + " && git commit -m \"release " + chosen + "\"")
  } else {
    say("⑤ 提交 release " + chosen + " …")
    git(["add", "--", ...RELEASE_FILES], { cwd: root })
    const staged = git(["diff", "--cached", "--quiet"], { cwd: root, allowFail: true })
    if (staged.code === 0) {
      warn("package.json / CHANGELOG.md 已是目标状态——没有可提交内容，跳过 commit（继续用现有 HEAD）")
    } else {
      git(["commit", "-m", "release " + chosen], { cwd: root })
      lastCommit = git(["rev-parse", "HEAD"], { cwd: root }).out.trim()
      preRun.ourCommits.push(lastCommit)
      say("   ✓ commit " + lastCommit.slice(0, 8) + "（只含 " + RELEASE_FILES.join(" / ") + "）")
    }
  }

  // ── ⑥ push（三次封顶；合并 + 再改号；永不 force） ────────────────
  if (opts.dryRun) {
    say("⑥ [dry-run] 将执行：git push origin main（被拒 ⇒ fetch + merge --ff-only / merge origin/main，"
      + "合并后重算远端最大号、必要时再改号，最多 " + MAX_PUSH_ATTEMPTS + " 次；永不 force push）")
    say("⑦ [dry-run] 将执行：" + (opts.tag ? "git tag v" + chosen + " && git push origin v" + chosen : "（--no-tag：跳过 tag）"))
    printSummary({ chosen, remote, attempts: 0, history, dryRun: true, tag: opts.tag ? "v" + chosen : null, pushed: false })
    return 0
  }

  let attempts = 0
  let pushed = false
  let lastPushFailure = ""
  while (attempts < MAX_PUSH_ATTEMPTS && !pushed) {
    attempts += 1
    say("⑥ 第 " + attempts + "/" + MAX_PUSH_ATTEMPTS + " 次 git push origin main …")
    const p = git(["push", "origin", "main"], { cwd: root, allowFail: true })
    if (p.ok) { pushed = true; break }
    lastPushFailure = (p.err.trim() || p.out.trim() || "（push 未给出原因）")
    warn("push 被拒：" + firstLine(lastPushFailure))
    if (attempts >= MAX_PUSH_ATTEMPTS) break

    const f = git(["fetch", "--tags", "origin"], { cwd: root, allowFail: true, timeoutMs: 180000 })
    if (!f.ok) warn("重新 fetch 失败（继续用现有 origin/main 引用）：" + firstLine(f.err || f.out))

    const merged = mergeOriginMain(root)
    if (!merged.ok) {
      boom("合并 origin/main 时冲突：已执行 git merge --abort（绝不留半合并工作树），并把工作树恢复成开跑前状态")
      boom("冲突摘要：" + (firstLine(merged.detail) || "（无输出）"))
      boom("下一步：手工把 origin/main 合入 / 解决差异，然后重跑 npm run release（本脚本不 force push）")
      rollbackToPreRun(root, preRun, git(["rev-parse", "HEAD"], { cwd: root, allowFail: true }).out.trim())
      return 1
    }
    say("   ✓ 已合入 origin/main（" + merged.mode + "）")

    const remoteNow = collectRemote(root)
    const nextChosen = computeNextVersion(chosen, remoteNow.versions)
    if (nextChosen !== chosen) {
      say("   ↻ 合并后远端最大号变成 " + (remoteNow.remoteMax === null ? "（无）" : remoteNow.remoteMax)
        + " ⇒ 再改号 " + chosen + " → " + nextChosen)
      const applied = applyRenumber(root, chosen, nextChosen)
      if (!applied.pkgChanged) warn("package.json#version 已是 " + nextChosen)
      if (applied.changelogMissing) warn("没有 CHANGELOG.md——只改 package.json")
      else if (!applied.changelogChanged) warn("CHANGELOG 首个版本头不是 [" + chosen + "] ⇒ 原样未动，请手工确认")
      history.push({ from: chosen, to: nextChosen, reason: "合并后重算：remoteMax=" + (remoteNow.remoteMax === null ? "（无）" : remoteNow.remoteMax) })
      chosen = nextChosen
      git(["add", "--", ...RELEASE_FILES], { cwd: root })
      const headNow = git(["rev-parse", "HEAD"], { cwd: root }).out.trim()
      // amend 只在「HEAD 恰好还是本脚本自己的提交」时做（合并提交之后必须新开一笔，绝不改写别人的链）
      if (lastCommit !== null && headNow === lastCommit) {
        git(["commit", "--amend", "-m", "release " + chosen], { cwd: root })
        const amended = git(["rev-parse", "HEAD"], { cwd: root }).out.trim()
        preRun.ourCommits[preRun.ourCommits.length - 1] = amended
        lastCommit = amended
        say("   ✓ 已 amend 发布提交 → " + amended.slice(0, 8) + "（消息同步成 release " + chosen + "）")
      } else {
        git(["commit", "-m", "release " + chosen], { cwd: root })
        const fresh = git(["rev-parse", "HEAD"], { cwd: root }).out.trim()
        preRun.ourCommits.push(fresh)
        lastCommit = fresh
        say("   ✓ 新开一笔发布提交 → " + fresh.slice(0, 8))
      }
    } else {
      say("   ✓ 版本 " + chosen + " 已大于远端最大号，无需再改号")
    }
  }

  if (!pushed) {
    boom("连推 " + attempts + " 次仍被拒（上限 " + MAX_PUSH_ATTEMPTS + "）——**没有 force push**，也没有丢任何东西。")
    boom("最后一次被拒原因：" + firstLine(lastPushFailure))
    if (lastCommit) boom("本地发布提交仍在：" + lastCommit.slice(0, 8) + "（解决远端分叉后重跑 npm run release）")
    printSummary({ chosen, remote, attempts, history, dryRun: false, tag: null, pushed: false })
    return 1
  }
  say("   ✓ 已推送 origin/main")

  // ── ⑦ tag ───────────────────────────────────────────────────────
  let tagState = null
  const tagName = "v" + chosen
  if (!opts.tag) {
    say("⑦ --no-tag：跳过 tag")
  } else {
    say("⑦ tag " + tagName + " …")
    const headNow = git(["rev-parse", "HEAD"], { cwd: root }).out.trim()
    const existing = git(["rev-parse", "-q", "--verify", "refs/tags/" + tagName], { cwd: root, allowFail: true })
    if (existing.ok) {
      const tagCommit = git(["rev-list", "-n", "1", tagName], { cwd: root, allowFail: true })
      const tagSha = tagCommit.ok ? tagCommit.out.trim() : ""
      if (tagSha === headNow) {
        warn("tag " + tagName + " 已存在且正指向 HEAD（" + headNow.slice(0, 8) + "）⇒ 跳过创建，只尝试推送")
        tagState = "existing-on-head"
      } else {
        warn("tag " + tagName + " 已存在且指向**别的**提交（" + tagSha.slice(0, 8) + "）⇒ 跳过创建与推送（绝不移动既有 tag）")
        tagState = "existing-elsewhere"
      }
    } else {
      const made = git(["tag", tagName], { cwd: root, allowFail: true })
      if (!made.ok) {
        warn("创建 tag " + tagName + " 失败（main 已成功推送；可手工补 git tag " + tagName + "）："
          + firstLine(made.err || made.out))
        tagState = "create-failed"
      } else {
        tagState = "created"
        say("   ✓ 已创建 lightweight tag " + tagName + "（与仓里既有 tag 同形态）")
      }
    }
    if (tagState === "created" || tagState === "existing-on-head") {
      const tp = git(["push", "origin", tagName], { cwd: root, allowFail: true })
      if (tp.ok) say("   ✓ tag " + tagName + " 已推送")
      else warn("tag 推送失败（main 已成功推送；tag 可稍后补推 git push origin " + tagName + "）："
        + firstLine(tp.err || tp.out))
    }
  }

  printSummary({ chosen, remote, attempts, history, dryRun: false, tag: opts.tag ? tagName : null, tagState, pushed: true })
  return 0
}

/** 摘要：选定版本 / 用了几次 / 改号历史（设计 §⑦ 的三件事，一件不少）。 */
function printSummary(s) {
  say("")
  say("━━ 发版摘要" + (s.dryRun ? "（dry-run · 未写任何文件）" : "") + " ━━")
  say("  选定版本 : " + s.chosen)
  say("  远端最大 : " + (s.remote.remoteMax === null ? "（无）" : s.remote.remoteMax) + "（tags " + s.remote.tags.length + " 个"
    + (s.remote.mainVersion === null ? "" : " · origin/main " + s.remote.mainVersion) + "）")
  say("  push 次数: " + (s.dryRun ? "0（dry-run）" : s.attempts + " / " + MAX_PUSH_ATTEMPTS)
    + (s.pushed ? " · 已推送" : (s.dryRun ? "" : " · **未推送**")))
  if (s.history.length === 0) {
    say("  改号历史 : （无——本地号本来就大于远端最大号）")
  } else {
    say("  改号历史 :")
    for (const h of s.history) say("    " + h.from + " → " + h.to + "（" + h.reason + "）")
  }
  say("  tag      : " + (s.tag === null ? "（未建）" : s.tag + (s.tagState ? " [" + s.tagState + "]" : "")))
  say("  下一步   : 如果这是要发布的那一版，记得同批更新 CHANGELOG 的条目与计数行。")
}

// ── 入口守卫：只有被 node 直接执行才跑 main（被 import 时**零副作用**） ──────────────
const invokedAsScript = (() => {
  const arg = process.argv[1]
  if (!arg) return false
  try { return import.meta.url === pathToFileURL(resolve(arg)).href } catch (e) { return false }
})()

if (invokedAsScript) {
  main().then((code) => { process.exitCode = code }).catch((e) => {
    boom(String(e && e.message !== undefined ? e.message : e))
    if (process.env.RELEASE_DEBUG) console.error(e && e.stack ? e.stack : "")
    process.exitCode = 1
  })
}
