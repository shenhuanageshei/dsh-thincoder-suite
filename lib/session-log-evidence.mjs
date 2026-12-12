// lib/session-log-evidence.mjs — 批 65（docs/2026-12-13-sqlite-evidence-design.md：§五 FR-65-1…FR-65-4 · §六 机制伪代码）
//
// 病（设计档：§二）：会诊「只读」唯一的一手证据面是**直读子会话落盘日志**
// （`session.v4.jsonl.zstd`）。部署切到 SQLite 持久化后该档不存在 ⇒ 证据面读不到；
// **危险的不是读不到，是读不到被当成正常**（会被读成「只读生效了」）。
//
// 本叶子模块只做一件事：把「证据面在哪 / 能不能读」判成**三态可分**的读数，且**永不抛**。
//   · `jsonl`   ⇒ 会话目录下有 `session.v4.jsonl.zstd` ⇒ { ok: true, reason: null }
//   · `sqlite`  ⇒ 本部署换了后端（`<home>/sessions/.segments/sessions.sqlite`），
//                  模型面证据面**未接入** ⇒ { ok: false, reason 含「未验」 }
//   · `unknown` ⇒ 定位失败（路径漂移 / 尚未落盘 / 入参非法）⇒ { ok: false, reason 含「未验」 }
// 三态**不许压平**：`sqlite` 与 `unknown` 的 `kind` 与 `reason` 都必须可分（设计档：§四 D65-2 · §七 边界）。
//
// 非目标（设计档：§三）：① 不实现 SQLite 读取（那要走平台的 session-query 服务，跨批）；
// ② 本批**不改** `lib/consult.mjs` 的调用面（另一会话在飞，见设计档 §七）。接线点见设计档 §九。
//
// 约束：零依赖（只 `node:fs` / `node:path`）、零网络、零子进程、零持久化写入、零抛错。
import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"

/** 子会话落盘日志的档名（与 `lib/consult.mjs` 的 `CHILD_LOG_FILENAME` 同一事实；本批不 import 它，避免把会诊面拉进来）。 */
const CHILD_LOG_FILENAME = "session.v4.jsonl.zstd"
/** 会话根目录名（`<home>/sessions`）与其下的段目录名。 */
const SESSIONS_DIRNAME = "sessions"
const SEGMENTS_DIRNAME = ".segments"
/** SQLite 持久化的库文件（上游 `session-persistence-sqlite` 的落点）。 */
const SESSION_DB_FILENAME = "sessions.sqlite"
/** 平台在「子会话无 cwd」时的目录名（与 `lib/consult.mjs` 的兜底探测同一口径）。 */
const NO_CWD_SLUG = "_no-cwd"

/** SQLite 部署的如实声明（设计档：§六 逐字；含「未验」是硬判据——机器可 grep）。 */
export const SQLITE_EVIDENCE_REASON =
  "本部署为 SQLite 持久化，模型面证据面未接入 ⇒ 未验（不得据此宣称只读生效）"
/** 定位失败的如实声明（设计档：§六 逐字；同样含「未验」，但文案与 `sqlite` 可分）。 */
export const UNKNOWN_EVIDENCE_REASON = "会话落盘定位失败（路径漂移或尚未落盘）⇒ 未验"

/** `request/header` 事件里工具面的候选键（形状漂移容忍；与 `lib/eng.mjs` 的候选键同口径）。 */
const MODEL_SURFACE_KEYS = ["tools", "toolNames", "toolSchemas"]

/**
 * 库文件路径的候选面（**有序**，取第一个在场的文件）。
 * 第 1 处 = 设计档 §六 伪代码的 `join(dirname(dirname(dir)), '.segments', 'sessions.sqlite')`
 * ——对写死的目录形态 `<home>/sessions/<cwd-slug>/<childId>` 恰为
 * `<home>/sessions/.segments/sessions.sqlite`（设计档 §五 FR-65-2）。
 * 另两处只**上/下探一格**：目录层级一旦漂移（子会话目录直接挂在会话根下、或入参已是会话根），
 * 单候选会把 SQLite 部署误判成 `unknown` —— 那正是 D65-2 明令禁止的「压平」。
 * @param {string} dir 子会话目录
 * @returns {string[]} 候选库文件路径（只算路径，不判存在）
 */
function sqlitePathCandidates(dir) {
  return [
    join(dirname(dirname(dir)), SEGMENTS_DIRNAME, SESSION_DB_FILENAME),
    join(dirname(dir), SEGMENTS_DIRNAME, SESSION_DB_FILENAME),
    join(dir, SEGMENTS_DIRNAME, SESSION_DB_FILENAME),
  ]
}

/**
 * 会话根下是否已有 SQLite 库 ⇒ 返回其路径。
 * @param {string} dir 子会话目录
 * @returns {string|null} 库文件路径；不存在 ⇒ null
 */
function sqlitePathOf(dir) {
  for (const candidate of sqlitePathCandidates(dir)) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

/**
 * 三态检测（设计档：§五 FR-65-2 · §六 伪代码）。
 * @pre  `dir` 是子会话目录（**可以不存在**；也可传 null / 非字符串）
 * @post 返回 `{ kind: 'jsonl'|'sqlite'|'unknown', path: string|null }`；**永不抛**（检测失败 → unknown）
 * @param {unknown} dir 子会话目录
 * @returns {{ kind: "jsonl"|"sqlite"|"unknown", path: string|null }}
 */
export function detectPersistenceKind(dir) {
  try {
    if (typeof dir !== "string" || dir === "") return { kind: "unknown", path: null }
    const jsonl = join(dir, CHILD_LOG_FILENAME)
    if (existsSync(jsonl)) return { kind: "jsonl", path: jsonl }
    const db = sqlitePathOf(dir)
    if (db !== null) return { kind: "sqlite", path: db } // MUTATION-ANCHOR:SQLITE-BRANCH
    return { kind: "unknown", path: null } // MUTATION-ANCHOR:UNKNOWN-BRANCH
  } catch {
    return { kind: "unknown", path: null }
  }
}

/**
 * 证据面读数（设计档：§六 `evidenceOf` · §七 `{ ok, kind, reason, path }` 加性 schema）。
 * ★ 本函数的全部意义：`ok:false` 时 `reason` **必须**说得清「为什么读不到」，且含「未验」——
 *   调用方只允许据此**如实声明**，不得改写为「没写」「已只读」。
 * @pre  `dir` 是子会话目录（可不存在 / 可非法）
 * @post 永不抛；`jsonl` ⇒ `ok:true && reason:null`；`sqlite` ⇒ `ok:false && kind:'sqlite' && /未验/.test(reason)`；
 *       其余 ⇒ `ok:false && kind:'unknown'`
 * @param {unknown} dir 子会话目录
 * @returns {{ ok: boolean, kind: "jsonl"|"sqlite"|"unknown", reason: string|null, path: string|null }}
 */
export function evidenceOf(dir) {
  try {
    const detected = detectPersistenceKind(dir)
    if (detected.kind === "jsonl") {
      return { ok: true, kind: "jsonl", reason: null, path: detected.path }
    }
    if (detected.kind === "sqlite") {
      return { ok: false, kind: "sqlite", reason: SQLITE_EVIDENCE_REASON, path: detected.path }
    }
    return { ok: false, kind: "unknown", reason: UNKNOWN_EVIDENCE_REASON, path: null }
  } catch {
    return { ok: false, kind: "unknown", reason: UNKNOWN_EVIDENCE_REASON, path: null }
  }
}

/**
 * 子会话目录定位（设计档：§五 FR-65-1 的 `locateChildSessionLog(home, childId, cwdSlug)`）。
 * 通道知识沿用 `lib/consult.mjs`（as-of 2026-12-13 的 `locateChildSessionLog`）：主路径 =
 * `<home>/sessions/<cwd-slug>/<childId>`；兜底 = `_no-cwd` 槽 + 在会话根下扫一层（slug 漂移时仍可定位）。
 * @pre  `home` 是 DSH_HOME（非法 ⇒ 全 null）；`childId` 非空；`cwdSlug` 可缺省
 * @post 永不抛；返回 `{ dir, exists, kind, path }`：`dir` 即使不存在也**给出按主路径推导的会话目录**
 *       （SQLite 库是**全局**的，目录不在场仍要判得出 `sqlite`）；入参非法 ⇒ `dir:null, kind:'unknown'`
 * @param {unknown} home DSH_HOME
 * @param {unknown} childId 子会话 id
 * @param {unknown} [cwdSlug] 会话 cwd 的 slug（`--D-…--` 形态）
 * @returns {{ dir: string|null, exists: boolean, kind: "jsonl"|"sqlite"|"unknown", path: string|null }}
 */
export function locateChildSessionLog(home, childId, cwdSlug) {
  const invalid = { dir: null, exists: false, kind: "unknown", path: null }
  try {
    if (typeof home !== "string" || home === "") return invalid
    if (typeof childId !== "string" || childId === "") return invalid
    const root = join(home, SESSIONS_DIRNAME)
    const candidates = []
    if (typeof cwdSlug === "string" && cwdSlug !== "") candidates.push(join(root, cwdSlug, childId))
    candidates.push(join(root, NO_CWD_SLUG, childId))
    const found = candidates.find((p) => existsSync(p))
    if (found !== undefined) return { dir: found, exists: true, ...detectPersistenceKind(found) }
    try {
      for (const name of readdirSync(root)) {
        if (name === SEGMENTS_DIRNAME) continue
        const dir = join(root, name, childId)
        if (existsSync(dir)) return { dir, exists: true, ...detectPersistenceKind(dir) }
      }
    } catch { /* 会话根不可读 ⇒ 落到主路径推导 */ }
    const fallback = candidates[0]
    return { dir: fallback, exists: false, ...detectPersistenceKind(fallback) }
  } catch {
    return invalid
  }
}

/**
 * 工具名集合归一（`Set` / `Map` / 数组 / 逐项带 `name` / 任意可迭代 / 单个带 `name` 的对象）。
 * @param {unknown} raw 候选集合
 * @returns {string[]|null} 非空名字数组；抽不到 ⇒ null
 */
function normalizeNames(raw) {
  if (raw === null || raw === undefined) return null
  if (typeof raw === "string") return raw === "" ? null : [raw]
  if (Array.isArray(raw)) {
    const names = raw
      .map((e) => (typeof e === "string" ? e : (e && typeof e.name === "string" ? e.name : null)))
      .filter((n) => typeof n === "string" && n !== "")
    return names.length > 0 ? names : null
  }
  if (raw instanceof Map) {
    const names = [...raw.keys()].filter((k) => typeof k === "string" && k !== "")
    return names.length > 0 ? names : null
  }
  if (typeof raw === "object" && typeof raw[Symbol.iterator] === "function") {
    const names = [...raw].filter((n) => typeof n === "string" && n !== "")
    return names.length > 0 ? names : null
  }
  if (typeof raw === "object" && typeof raw.name === "string" && raw.name !== "") return [raw.name]
  return null
}

/**
 * 从单个 `request/header` 事件里抽工具名清单（候选键逐个试；抽不到 ⇒ null）。
 * @param {unknown} ev 事件对象
 * @returns {string[]|null} 工具名数组；抽不到 ⇒ null
 */
function toolNamesFromEvent(ev) {
  for (const box of [ev?.data, ev?.data?.request, ev?.data?.header, ev]) {
    if (!box || typeof box !== "object") continue
    for (const key of MODEL_SURFACE_KEYS) {
      const names = normalizeNames(box[key])
      if (names !== null) return names
    }
  }
  return null
}

/**
 * 从**已解析的事件序列**里读模型可见工具面（设计档：§五 FR-65-1 的 `readModelSurface(events)`）。
 * 多个 `request/header` 以**最后一个**为准（同一子会话可有多次模型请求）；与 `lib/eng.mjs`
 * 的 `readChildModelToolSurface` 同口径——证据 = 模型请求头里的工具面，**不得**以「restrict 未抛错」代替。
 * @pre  `events` 是事件对象数组（亦可传单个对象 / null / 非数组 ⇒ 按空处理，不抛）
 * @post 永不抛；`{ verified, tools, reason }`：`verified:false` ⇒ `reason` 含「未验」（调用方不得升级为断言）
 * @param {unknown} events 已解析的事件（数组）
 * @returns {{ verified: boolean, tools: string[]|null, reason: string|null }}
 */
export function readModelSurface(events) {
  try {
    const list = Array.isArray(events)
      ? events
      : (events !== null && typeof events === "object" ? [events] : [])
    let sawHeader = false
    let tools = null
    for (const ev of list) {
      if (ev === null || typeof ev !== "object") continue
      if (ev.type !== "request/header") continue
      sawHeader = true
      const got = toolNamesFromEvent(ev)
      if (got !== null) tools = got
    }
    if (!sawHeader) return { verified: false, tools: null, reason: "事件序列里没有 request/header 事件 ⇒ 未验" }
    if (tools === null) return { verified: false, tools: null, reason: "request/header 事件里没有可读的工具面 ⇒ 未验" }
    return { verified: true, tools, reason: null }
  } catch {
    return { verified: false, tools: null, reason: "模型面证据抽取失败（事件形状不可读）⇒ 未验" }
  }
}
