// session-store.mjs — 会话级协议推进状态的磁盘持久化（F12，docs/2026-09-02-session-state-stages-design.md §2.2）。
// 纯 fs helper（零新增依赖）：$DSH_HOME/.thincoder/session-state.json（与 design-tokens.json **分文件**——
// ① 生命周期语义不同：token 内嵌 TTL 按 expiresAt 清扫；state 无自然过期 → lastSeen + 独立 7d TTL，
// 混文件 = 两套清扫规则纠缠且稀释 F10「凭证文件」安全推理；② 回滚独立：删本文件即回纯内存行为，
// token 不受牵连）。
// 状态字段白名单（§2.1）：{ advisorRound, lastAdvisorOutput（超 32K 截断 + 尾部 [truncated] 标记）,
// lastReviewType, engineering（tri-state 原样）, mutatedThisRun, touchedFiles（去重封顶 200）,
// advisorOverride, lastSeen, advisorGeneration（R2 §4.4/D-10 代际——条件字段，经
// advisor.mjs sessionStateViewWithGeneration 写点拼入）, lastDesignDocKey（批 4 §12 FR-G9——设计
// 评审链的**文档集作用域键**，字符串可选，同经 sessionStateViewWithGeneration 写点拼入）,
// lastCodeScopeKey（批 50 F42——**代码评审范围键**，字符串可选，同一写点拼入）,
// stamp（anti-drift **落章域**——{codeMutatedSinceStamp, verifiedSinceStamp, advisorSinceStamp,
// touchedFiles}，条件字段，经 anti-drift.antiDriftStateView 写点拼入；设计档 §7:345
// 「跨回合、跨重启」），verifyRecords（anti-drift **验证记录薄** FR-2，条件字段，同批拼入；
// 设计档 §7:344「会话级；落盘」）}
// ——★ 这两项是 2026-10-15 **用户裁定「该记」** 后的新增：此前落章域只活在内存里，
//   重启即归零 ⇒ 完成门读到「没改过代码」⇒ **无证据放行**（fail-open）。
//   **回合域与会话域仍然一律不落盘**（设计档 §7/§9：重启清零是"接受的代价"）。
// ——**绝不含 designToken/pendingDesignToken**
// （N4：F10 token-store 单路管理凭证，双盘写 = 双事实源，撤销要走双写同步，任何一路失败即「撤销失效/复活」），
// 亦**绝不含 D-30 的 pendingDocHash/pendingDocPaths**（FR-T5 文档集指纹：与 token 同域的第二存储语义——
// 指纹随 token 记录落 design-tokens.json；本文件的白名单 normalizeRestored 天然将其丢弃，AC-20 锁死。
// 此处显式登记，防未来把它加进白名单而制造第二个事实源）。
// fail-safe（N3）：损坏/缺失/超 TTL → load 返回 null（回落纯内存行为，不崩溃）；写失败仅 warn 不抛。
// storPathOverride 注入缝（对齐 token-store 先例，测试用临时目录，不碰真实 $DSH_HOME）。
// 原子写 = dsh-home.writeFileAtomic（tmp+rename + rename 白名单错误有界重试、耗尽向上抛——批 20；
// 评审 #4：多会话单文件直写 = 崩半写丢全部会话状态）。
// 写入时序：语义转换点写盘（advisor 完成分支/F11 类型切换重置、eng 翻转、eng_coder/escalate 交付、
// advisor_config set/reset 与二期 config API apply/reset-session——§2.3 写点全表，调用方各自落点）；
// 写时全量清扫 lastSeen 超 7d 孤儿（§2.4，防崩溃孤儿累积；与 F10 token 1h 清扫互不相干各扫各的）。
// normalizeRestored（恢复规范化，T3）：round>0 且无 lastAdvisorOutput → round=0——单存轮次会恢复出
// 「无 prior 的收敛轮」（round≥1 路由 convergence 组且 round2+ 协议要 prior 表），恢复侧消解。

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pickDshHome, writeFileAtomic } from "./dsh-home.mjs"

const STORE_VERSION = 1
const STORE_SUBDIR = ".thincoder"
const STORE_FILE = "session-state.json"

/** §2.4：孤儿清扫 TTL（7d 常量，勿做成用户配置——防泄漏非调优项）。 */
export const STATE_TTL_MS = 7 * 24 * 3600 * 1000
/** §8 写放大：lastAdvisorOutput 落盘/恢复截断上限（超限截断 + 尾部 [truncated] 标记——上限强制而非期望）。 */
export const LAST_ADVISOR_OUTPUT_MAX_CHARS = 32 * 1024
/** §2.1：touchedFiles 去重封顶。 */
export const TOUCHED_FILES_CAP = 200

const warn = (m) => console.warn("[thincoder-suite] " + m)
const isPlainObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v)

/**
 * 存储路径解析。优先 dshHomeOverride（测试注入缝 storPathOverride，语义 = DSH_HOME 目录），
 * 其次 process.env.DSH_HOME，最后从 cwdHint/process.cwd() 向上探测 profile 根（dsh-home 共用）。
 * 无可用 home → null（调用方各自 fail-safe：save 仅 warn，load 视为无记录）。
 * @param {string} [dshHomeOverride]
 * @param {string} [cwdHint] — 探测起点的会话 cwd
 * @returns {string|null} 完整存储文件路径
 */
export function resolveSessionStorePath(dshHomeOverride, cwdHint) {
  const home = pickDshHome(dshHomeOverride, cwdHint)
  return home ? join(home, STORE_SUBDIR, STORE_FILE) : null
}

/** 读整个 store 的 sessions 表：缺失/损坏/不可读/结构不对/version 不符 → {}（N3 fail-safe；
 *  评审 #6：version 不符按「无 store」处理——未来 v2 落空存储 = 纯内存行为，不做部分解读）。 */
function readStore(filePath) {
  try {
    const data = JSON.parse(readFileSync(filePath, "utf8"))
    if (isPlainObj(data) && data.version === STORE_VERSION && isPlainObj(data.sessions)) return data.sessions
  } catch { /* 缺失/损坏/不可读 → 视为空 */ }
  return {}
}

/**
 * §8 写放大：lastAdvisorOutput 截断（超 32K → 截断 + 尾部 [truncated] 标记）。写侧（save）与
 * 恢复侧（normalizeRestored）共用——写侧截断防文件膨胀；恢复侧截断防外部手改文件绕过写侧上限
 * （截断只影响重启后 prior 注入的尾部，正常路径内存态不受影响）。
 */
export function truncateForStore(text) {
  const s = String(text)
  if (s.length <= LAST_ADVISOR_OUTPUT_MAX_CHARS) return s
  return s.slice(0, LAST_ADVISOR_OUTPUT_MAX_CHARS) + "\n[truncated]"
}

/**
 * advisorOverride 结构白名单（键级）：只认 round1/convergence 组（组内只认 provider/model/
 * effort/timeoutMs/runner）+ includeProjectGuide。值级校验（枚举/数值区间）留在 advisor 解析链——
 * §2.1「白名单校验链已存在」（resolveAdvisorRoute 对 override 字段逐个校验、非法忽略并 N4 警告），
 * 此处不复制值校验逻辑（单一事实源）；结构非法的键直接丢弃。
 * R4 §6.2（D-13 三面同步）：组字段白名单增 runner——会话覆盖的 runner 此前落盘即丢
 * （重启后 resolve 链看不到 codex runner 覆盖），与 advisor_config 工具面/apply-session 面对齐。
 */
// ★ 批 46：`sendPurpose` **刻意不入本白名单**——设计档 §七 规定它是**会话内存态**、重启回落默认 true
//   （§九「重启」条款）。代码评审 #2 点名：此处若不写明，未来读者易当成白名单漏项「顺手补上」，
//   一补就违反 §九。**要改这条行为，先改设计档。**
function sanitizeAdvisorOverride(v) {
  if (!isPlainObj(v)) return null
  const out = {}
  for (const gk of ["round1", "convergence"]) {
    const g = v[gk]
    if (!isPlainObj(g)) continue
    const gOut = {}
    for (const f of ["provider", "model", "effort", "timeoutMs", "runner"]) {
      if (g[f] !== undefined && g[f] !== null) gOut[f] = g[f]
    }
    if (Object.keys(gOut).length > 0) out[gk] = gOut
  }
  if (typeof v.includeProjectGuide === "boolean") out.includeProjectGuide = v.includeProjectGuide
  return Object.keys(out).length > 0 ? out : null
}

/**
 * 落章域（anti-drift）**结构白名单**（2026-10-15 用户裁定「该记」）。
 * 设计档 §7:345：落章域「**跨回合、跨重启**（随目标存活；重启用白名单恢复）」。
 * 不落盘的真实后果：重启后 `codeMutatedSinceStamp` 与 `verifiedSinceStamp` 双双归零 ⇒
 * 完成门读到「没改过代码」⇒ **无证据放行**。touchedFiles 去重封顶与既有 advisor 面同口径。
 */
function sanitizeStamp(v) {
  if (!isPlainObj(v)) return null
  return {
    codeMutatedSinceStamp: v.codeMutatedSinceStamp === true,
    verifiedSinceStamp: v.verifiedSinceStamp === true,
    advisorSinceStamp: v.advisorSinceStamp === true,
    touchedFiles: [...new Set(
      (Array.isArray(v.touchedFiles) ? v.touchedFiles : []).filter((f) => typeof f === "string" && f !== ""),
    )].slice(0, TOUCHED_FILES_CAP),
  }
}

/**
 * 验证记录薄（FR-2）**结构白名单**（设计档 §7:344「会话级；**落盘**」；本轮与落章域同批落盘）。
 * 值级回落而非拒整条：这是**恢复路径**，畸形条目最多丢它自己，绝不让会话起不来。
 * 滚动上限的强制在 anti-drift 自己的写侧（`VERIFY_RECORD_MAX`）与恢复侧——
 * 本层只做**类型白名单**，不重复实现业务上限（单一事实源）。
 */
function sanitizeVerifyRecords(v) {
  if (!Array.isArray(v)) return null
  return v
    .filter((r) => isPlainObj(r) && typeof r.proofRef === "string" && r.proofRef !== "")
    .map((r) => ({
      proofRef: String(r.proofRef),
      command: String(r.command ?? ""),
      status: r.status === "passed" || r.status === "failed" || r.status === "skipped" ? r.status : "skipped",
      summary: String(r.summary ?? ""),
      at: String(r.at ?? ""),
    }))
}

/**
 * 恢复规范化 + 字段白名单校验（§2.2-1，T3）：把盘上条目（或调用方快照）净化为可灌入的会话状态字段。
 * - advisorRound：非负有限数取整，否则 0；**round>0 且无 lastAdvisorOutput → round=0（T3）**；
 * - lastAdvisorOutput：string（超 32K 截断 + [truncated] 标记）否则 null；
 * - lastReviewType："code"|"design"|null；engineering：tri-state 原样（null/true/false，§2.1）；
 * - mutatedThisRun：boolean；touchedFiles：非空 string 去重封顶 200；
 * - advisorOverride：结构白名单（见 sanitizeAdvisorOverride）；
 * - 非对象条目 → null（调用方按「无记录/无效」处理，不崩溃）。
 * lastSeen 不属于会话状态字段，丢弃（TTL 判定在 loadSessionState）。
 * @returns {object|null} { advisorRound, lastAdvisorOutput, lastReviewType, engineering,
 *   mutatedThisRun, touchedFiles, advisorOverride }
 */
export function normalizeRestored(entry) {
  if (!isPlainObj(entry)) return null
  const lastAdvisorOutput = typeof entry.lastAdvisorOutput === "string"
    ? truncateForStore(entry.lastAdvisorOutput)
    : null
  let advisorRound = typeof entry.advisorRound === "number" && Number.isFinite(entry.advisorRound)
    && entry.advisorRound >= 0 ? Math.floor(entry.advisorRound) : 0
  if (advisorRound > 0 && !lastAdvisorOutput) advisorRound = 0 // T3：无 prior 的轮次不成立
  const touchedFiles = [...new Set(
    (Array.isArray(entry.touchedFiles) ? entry.touchedFiles : [])
      .filter(f => typeof f === "string" && f.trim() !== ""),
  )].slice(0, TOUCHED_FILES_CAP)
  const out = {
    advisorRound,
    lastAdvisorOutput,
    lastReviewType: entry.lastReviewType === "code" || entry.lastReviewType === "design" ? entry.lastReviewType : null,
    engineering: entry.engineering === true || entry.engineering === false ? entry.engineering : null,
    mutatedThisRun: entry.mutatedThisRun === true,
    touchedFiles,
    advisorOverride: sanitizeAdvisorOverride(entry.advisorOverride),
  }
  // R2 §4.4（D-10）：advisorGeneration 持久化白名单（整数 ≥ 0）。条件字段：写点统一经
  // advisor.mjs sessionStateViewWithGeneration 拼入；不带该字段的视图（viewOfSessionState
  // 形态/旧条目）不引入键——键集兼容既有白名单断言。非法值不保留（恢复侧按 0 兜底）。
  if (Number.isInteger(entry.advisorGeneration) && entry.advisorGeneration >= 0) {
    out.advisorGeneration = entry.advisorGeneration
  }
  // 批 4 §12（FR-G9/N-7）：lastDesignDocKey 持久化白名单（非空字符串；**可选条件字段**——同
  // advisorGeneration 模式，写点经 advisor.mjs sessionStateViewWithGeneration 拼入）。链作用域
  // 键必须落盘（advisorRound 是落盘的；键不落盘会在重启后失配 = 同一文档集被误判为新链）。
  // 值 = advisor.mjs `designChainKey(documents)`（= sha256Hex(designDocKey(...))）的 hex——
  // **不是**裸路径表：既有 AC-20 禁止文档路径出现在本镜像里（见 designChainKey 的 JSDoc）。
  // 空串视为无值不引入键。未确认面（§9 G-5）：落盘继承 D-30 已登记的多进程 last-writer-wins 风险面。
  if (typeof entry.lastDesignDocKey === "string" && entry.lastDesignDocKey !== "") {
    out.lastDesignDocKey = entry.lastDesignDocKey
  }
  // 批 50（F42 / D3–D4）：lastCodeScopeKey 持久化白名单（非空字符串；**可选条件字段**——同
  // lastDesignDocKey 模式，写点经 advisor.mjs sessionStateViewWithGeneration 拼入）。代码评审的
  // 范围键必须落盘：入口的迁移判定是「无键 ∧ 有 prior ⇒ 重置一次」，键不落盘会让**每次重启**
  // 都被判成首次迁移（prior 清空、收敛丢失，正是 T2 的形态）。值 =
  // `sha256Hex(codeReviewScopeKey(...) || IMPLICIT_CODE_SCOPE)`——镜像只存摘要、**不存原始路径**
  // （AC-20 / D-5，与 designChainKey 同一口径；`<implicit>` 哨兵同样哈希）。空串视为无值不引入键。
  if (typeof entry.lastCodeScopeKey === "string" && entry.lastCodeScopeKey !== "") {
    out.lastCodeScopeKey = entry.lastCodeScopeKey
  }
  // 落章域 / 验证证据（anti-drift；2026-10-15 用户裁定「该记」）——**条件字段**口径：
  // 视图确实带了才引入键 ⇒ 不带这两个字段的既有 fixture 输出键集**逐字不变**（既有断言不红）。
  const stamp = sanitizeStamp(entry.stamp)
  if (stamp) out.stamp = stamp
  const verifyRecords = sanitizeVerifyRecords(entry.verifyRecords)
  if (verifyRecords) out.verifyRecords = verifyRecords
  return out
}

/**
 * **条件字段**（视图不带就不引入键的那些）。
 *
 * 同一文件有**多个写者**（advisor / eng / escalate / config API / anti-drift），各自视图覆盖的
 * 字段集**不同**；而 `saveSessionState` 是**整条替换**（`sessions[id] = {...v}`）⇒ 若不做保护，
 * 后写者会把**自己不管理的条件字段抹掉**。
 *
 * ★ 2026-10-15 收口（**评审第 2 轮 #10 · 🔴，实测确实成立**）：`stamp` / `verifyRecords` 正是
 *   这样被别的写者抹掉的 —— 落章域刚落盘，`advisor` / `escalate` / `eng` 的一次写盘就把它清空
 *   ⇒ 重启后完成门又变回「**无证据放行**」（正是本轮要修的那个 fail-open）。
 *
 * 故本层实施「**视图省略 ⇒ 保留盘上旧值**」。代价如实声明：调用方**无法**再用"省略"来清空
 * 这四个键（本版没有这种需求，故不发明清空接口；将来若需要，在此处加显式 `null` 语义再改锁）。
 */
const CONDITIONAL_VIEW_KEYS = ["advisorGeneration", "lastDesignDocKey", "lastCodeScopeKey", "stamp", "verifyRecords"]

/**
 * 写入/更新某 session 的状态条目（读-改-写 + 写时全量清扫 + 原子写，§2.2/§2.4）。
 * view 经 normalizeRestored 同一净化链（截断/去重封顶/白名单——写侧即净化，脏字段不落盘）；
 * **条件字段**额外做「省略 ⇒ 保留盘上旧值」的合并（见 CONDITIONAL_VIEW_KEYS）。
 * 写盘失败仅 warn 并返回 false，不抛（N3：回落纯内存行为）。
 * @param {string} sessionId
 * @param {object} view — 持久化视图（viewOfSessionState/persistedSessionView 的输出）
 * @param {string} [dshHomeOverride] — 测试注入缝（storPathOverride）
 * @param {string} [cwdHint]
 * @returns {boolean} 是否成功写盘
 */
export function saveSessionState(sessionId, view, dshHomeOverride, cwdHint) {
  const filePath = resolveSessionStorePath(dshHomeOverride, cwdHint)
  if (!filePath) {
    warn("session state store path not resolvable (no DSH_HOME / profile root) — session state kept in memory only")
    return false
  }
  try {
    const v = normalizeRestored(view)
    if (!v) return false // 非对象 view（调用方 bug）——fail-safe 拒写
    const sessions = readStore(filePath)
    const key = String(sessionId)
    const prev = isPlainObj(sessions[key]) ? sessions[key] : {}
    // 条件字段的「省略 ⇒ 保留」：盘上旧值已经过同一净化链写入（或读侧会再净化一次），
    // 故直接搬运即可；`v` 是给本次写用的副本，改它不影响调用方。
    for (const k of CONDITIONAL_VIEW_KEYS) {
      if (!(k in v) && prev[k] !== undefined && prev[k] !== null) v[k] = prev[k]
    }
    sessions[key] = { ...v, lastSeen: Date.now() }
    // 写时全量清扫（§2.4）：非对象条目 / lastSeen 非有限数字 / 超 7d TTL 一律删除（防崩溃孤儿累积）。
    // 本条目刚盖 lastSeen=now，天然幸存。
    const now = Date.now()
    for (const [sid, e] of Object.entries(sessions)) {
      const bad = !isPlainObj(e)
        || !(typeof e.lastSeen === "number" && Number.isFinite(e.lastSeen))
        || now - e.lastSeen > STATE_TTL_MS
      if (bad) delete sessions[sid]
    }
    writeFileAtomic(filePath, JSON.stringify({ version: STORE_VERSION, sessions }, null, 2) + "\n")
    return true
  } catch (e) {
    warn("failed to persist session state to " + filePath + ": " + (e?.message ?? String(e)) + " — session state kept in memory only")
    return false
  }
}

/**
 * 读取某 session 的状态条目（恢复侧）。缺失/损坏/不可读/非对象/超 7d TTL → null（N3 fail-safe：
 * 回落纯内存行为，不崩溃）。命中且 TTL 内有效 → normalizeRestored 净化后返回（含 T3 规范化）。
 * @param {string} sessionId
 * @param {string} [dshHomeOverride] — 测试注入缝（storPathOverride）
 * @param {string} [cwdHint]
 * @returns {object|null}
 */
export function loadSessionState(sessionId, dshHomeOverride, cwdHint) {
  const filePath = resolveSessionStorePath(dshHomeOverride, cwdHint)
  if (!filePath) return null
  const entry = readStore(filePath)[String(sessionId)]
  if (!isPlainObj(entry)) return null
  // TTL 内有效条目才可恢复（§2.2-1）；过期/无 lastSeen 按「无记录」处理（写时清扫的读取面）
  if (!(typeof entry.lastSeen === "number" && Number.isFinite(entry.lastSeen))
    || Date.now() - entry.lastSeen > STATE_TTL_MS) {
    return null
  }
  return normalizeRestored(entry)
}

/**
 * 删除某 session 的状态条目（session/disposed 路径，§2.4——镜像 removeTokenRecord）。
 * 失败仅 warn 不抛；无记录可删 → true。
 * @param {string} sessionId
 * @param {string} [dshHomeOverride]
 * @param {string} [cwdHint]
 * @returns {boolean}
 */
export function removeSessionState(sessionId, dshHomeOverride, cwdHint) {
  const filePath = resolveSessionStorePath(dshHomeOverride, cwdHint)
  if (!filePath) {
    warn("session-state store path not resolvable (no DSH_HOME / profile root) — cannot remove record for " + sessionId)
    return false
  }
  try {
    const sessions = readStore(filePath)
    if (!(String(sessionId) in sessions)) return true // 无记录可删
    delete sessions[String(sessionId)]
    writeFileAtomic(filePath, JSON.stringify({ version: STORE_VERSION, sessions }, null, 2) + "\n")
    return true
  } catch (e) {
    warn("failed to remove session state for " + sessionId + ": " + (e?.message ?? String(e)))
    return false
  }
}
