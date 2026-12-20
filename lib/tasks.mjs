// tasks.mjs — 批 36「个人任务台账」核心（设计档 docs/2026-10-16-task-ledger-design.md §6 伪代码 / §7.1 落点）。
//
// 三条结构性纪律（设计-D3 / 需求 N-1）：
//   ① **唯一写门**：`applyTaskCreate` / `applyTaskUpdate` / `applyTaskTransition` / `applyTaskClaim`
//      ＋ v3 的 `applyTaskWork` / `applyGoalCreate` / `applyGoalUpdate` —— 台账只能经这些写门变；
//      命令面（`/task_*`）、工具面与 HTTP 路由**一律**走这里，**不得**自己校验状态机或自己写盘；
//   ② **唯一读函数**：`readTasksView()` —— 看板 / 注入行 / 工具三面**只调它**，不得各自解析 `tasks.json`；
//   ③ **任何拒绝路径文件字节不变**：先读、后校验、最后才写一次（`writeFileAtomic`），拒绝分支零写入。
//
// 归属三字段（设计档 §16.1，批 36-补）——这是「交接轮换新会话怎么办」的答案：
//   · `createdBy` **不可变**（谁建的：审计事实，任何写路都不许改）；
//   · `owner`     **可改，且只能经 `applyTaskClaim`**（现在归谁负责；建单时 = createdBy）；
//   · `claimedFrom` 接手时记下的**旧 owner**（只由 claim 写一次）。
//   ★ **向后兼容**：旧台账（本批之前写的）没有这三个字段 ⇒ 读面视为 `null`（=「无归属」），
//     **不报错、不迁移、不改写文件**（腿 T-18）。文件只在**一次真实写**之后才会带上新字段。
//   ★ **绝不自动改归属**：没有任何路径会「顺手」把 owner 改成当前会话（悄悄吞掉别人的活比断层更糟）。
//   ★ **待接手区不判会话活性**（用户 2026-10-17 裁定）：只看 `owner !== 当前会话`，**不引入**任何
//     会话活性 / 投影依赖（那会让判据 flaky，也会把本模块拖进宿主服务面）。
//
// 落点与键控（★ 设计档 §7.1 评审第二轮 N1 明文禁止照搬 goal-criteria 的做法）：
//   · 路径 = `<工作区根>/.thincoder/tasks.json` —— 「约定复用」（本仓既有的项目侧 `.thincoder/` 目录），
//     **不是实现复用**；`.thincoder/` 目录在**用户工作区内**，随仓走 ⇒ 满足需求 N-3「绑工作区、跨会话跨重启」。
//   · 键控 = **按工作区根绝对路径**，本台账**自建**（`resolveTasksPath` / `workspaceRootOf`）。
//     ★ 明确**不用** `lib/anti-drift.mjs` 的 `resolveCriteriaStorePath`：那一处的 `home` 是
//     **DSH profile 根**（`pickDshHome` 的返回），不是工作区根；该档 `:227` 自陈照搬的后果是
//     「回落到会话 cwd ⇒ 把文件写进用户工作区（污染仓库，每个 cwd 一份碎片）」。本台账要的**正是**
//     「住进工作区」，但必须由**工作区根**这一个键决定，不能靠 profile 根探测或 cwd 兜底。
//   · 原子写 = **只复用** `lib/dsh-home.mjs` 的 `writeFileAtomic`（tmp + rename + 有界重试）。
//
// 零新增运行时依赖：只 import `node:` 内建与仓内相对模块（腿 T-15 静态断言）。
// 零宿主复用：本模块**不读**宿主 todos 投影、**零** todo_write 调用点（FR-10 / 腿 T-15）。
//   ★ 腿 T-15 的扫描口径（**权威定义 = 设计档 §九 T-15**；域 = `lib/**` 的全部代码档）——三形并列：
//     ① **引号字面**：把宿主工具名 / 投影键名放进引号里写（注册点与投影键的形态）；
//     ② **调用形**：名字后紧跟左括号（真正的调用点）；
//     ③ **裸属性读**：点号后直接跟名字、不经字符串（点号形态的投影读取）——
//        外加两个宿主投影面的**裸标识符**（它们本身就是投影面的名字，无引号也照抓）。
//     本次定点修复**补齐了 ③**：旧口径只覆盖 ①②，点号形态的宿主投影读取会**漏检**。
//     散文里点名的裸词（如本行上方那句「宿主 todos 投影」）**不算**调用点——那正是「描述 vs 调用」的差别。
//     ★ 自指陷阱：本注释**刻意不逐字写出**那两串工具名/键名（写了就会被 ① 抓到 ⇒ 腿自红）。
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { writeFileAtomic } from "./dsh-home.mjs"
import {
  effectiveMsOf, foldWorkSessions, goalWallSpanMs, rollupGoalProgress, rollupTaskProgress,
  toMs, wallMsOf,
} from "./task-progress.mjs"

/** schema 版本（产品 v3 = 落盘 schema version 2；设计档 2026-12-17 v3 §5.1，绝不写 version:3）。 */
export const LEDGER_SCHEMA_VERSION = 2
/** 项目侧目录约定（`.thincoder/` 住**工作区**内——与 profile 侧的 `$DSH_HOME/.thincoder/` 是两处）。 */
export const LEDGER_SUBDIR = ".thincoder"
/** 台账文件名。 */
export const LEDGER_FILE = "tasks.json"

/** 五态（需求-D4：比三态多「已接手」与「卡住」）。 */
export const TASK_STATUSES = Object.freeze(["待办", "已接手", "在做", "完成", "卡住"])
/** 条目种类：普通任务 / 待用户拍板的决策项（需求-D8，同一账本两个分区）。 */
export const TASK_KINDS = Object.freeze(["work", "decision"])
/** 「卡住」的两个朝向（需求-D4 / US-4：等外部 vs 等自己动手）。 */
export const BLOCKED_BY_VALUES = Object.freeze(["external", "self"])
/** 目标三态（v3 D1）。 */
export const GOAL_STATUSES = Object.freeze(["进行中", "已暂停", "已完成", "已归档"]) // t-56：新增「已暂停」承接宿主 goal pause 回写
/** 目标创建来源（审计；不赋予任何覆盖特权）。 */
export const GOAL_SOURCES = Object.freeze(["user", "agent"])
/** 只追加事件种类闭集（v3 §5.2）。 */
export const EVENT_TYPES = Object.freeze([
  "goal_created", "goal_updated", "goal_status_changed",
  "task_created", "task_updated", "task_progress", "task_note", "task_status_changed", "task_claimed",
  "work_started", "work_stopped",
])
/** 事件 note 上限（字符）。 */
export const EVENT_NOTE_MAX_CHARS = 2000

/**
 * 五态迁移表（设计档 §6 逐行；**可退回**是刻意设计：接手后发现不该做要能退、做一半要能换法）。
 * 一切状态变更**只**经此表 —— 工具层不得自建第二份判定（FR-3）。
 */
export const ALLOWED_MIGRATIONS = Object.freeze({
  待办: Object.freeze(["已接手", "卡住"]),
  已接手: Object.freeze(["在做", "待办", "卡住"]), // 可退回（接手后发现不该做）
  在做: Object.freeze(["完成", "卡住", "已接手"]), // 可退回（做了一半换人/换法）
  卡住: Object.freeze(["待办", "已接手", "在做"]), // 解卡后回到流程
  完成: Object.freeze(["待办"]), // 可重开（但完成时留下的 evidence **不清空**）
})

/** `applyTaskUpdate` 的**可改字段闭集**（设计档 §6：命中不可改字段 ⇒ **拒**，不是静默忽略）。 */
export const UPDATABLE_FIELDS = Object.freeze(["title", "check", "why", "priority", "progress", "note", "goalId", "parentId", "weight"])
/**
 * 明确不可改的字段（闭集；给拒绝文案与文档用）。
 * ★ 批 36-补：归属三字段也在这里 —— `createdBy` **任何写路都不许改**；`owner` / `claimedFrom`
 *   **只能经 `applyTaskClaim`**（改单路径命中它们 ⇒ 与 `status` 同款拒绝，不是静默忽略）。
 */
export const READONLY_FIELDS = Object.freeze([
  "id", "kind", "status", "evidence", "blockedReason", "blockedBy", "createdAt", "doneAt",
  "createdBy", "owner", "claimedFrom",
])

/** 拒绝码闭集（工具面文案与测试共用单一事实源）。 */
export const REJECT_CODES = Object.freeze([
  "ws-unresolvable", // 工作区根解析不出来（无 cwd / 非法输入）
  "malformed", // 盘上文件畸形 ⇒ 写面 fail-closed（读面 fail-open）
  "expected-rev-invalid", // 调用方没给合法修订号（必须先 readTasksView 再写）
  "rev-conflict", // 修订号冲突 ⇒ 账本已被其他会话改动（D5 / 腿 T-11）
  "id-missing", // 条目不存在
  "kind-invalid", // kind ∉ {work, decision}
  "title-required", // 标题空
  "check-required", // 「怎么算完成」空 —— 没写就是许愿不是任务
  "status-invalid", // to ∉ 五态
  "illegal-migration", // to ∉ ALLOWED_MIGRATIONS[from]（腿 T-3）
  "evidence-required", // 转「完成」无凭据（腿 T-1 / US-2）
  "reason-required", // 转「卡住」无原因（腿 T-2 / US-3）
  "blockedby-required", // 转「卡住」的 blockedBy 非 external|self（腿 T-2 / US-4）
  "field-not-updatable", // patch 命中不可改字段（闭集外一律拒）
  "field-invalid", // 可改字段的类型/取值非法（如 priority 给了非数字）
  "no-fields", // patch 是空对象（没有要改的东西 ⇒ 拒，不空转 rev）
  "owner-required", // 接手（claim）没给**接手方会话 id** ⇒ 拒（**不编造归属**）
  "secret-suspected", // 自由文本命中疑似凭据形态（腿 T-10 / N-7，**拒写不是打码**）
  "write-failed", // 原子写失败（上层 warn，台账保持原样）
  // —— v3（产品 v3 / schema v2）新增拒绝码（集中常量；设计档 §FR-1）——
  "goal-required", // 设 parentId 需要任务先有 goalId
  "goal-missing", // 引用了不存在的 goalId
  "goal-invalid", // 目标字段/状态/来源非法
  "goal-cycle", // parentId 造成任务树自环/环
  "goal-has-open-tasks", // 目标仍有未完成任务时拒绝归档
  "progress-invalid", // progress 非整数 / total<1 / done 越界
  "weight-invalid", // weight 非正有限数
  "parent-invalid", // parentId 不存在、跨目标、空值不合法或与 goalId 不一致
  "task-has-children", // 父任务不能写自身进度（由子任务汇总）
  "note-invalid", // 备注不是非空字符串或超过长度上限
  "work-not-active", // 任务不在「在做」/ action 非 pause|resume
  "work-already-paused", // 已暂停时再次 pause
  "work-already-running", // 已打开工作段时再次 resume
  "clock-rollback", // 时钟回拨导致结束早于工作段开始 ⇒ 拒绝写负时长并 warn
])

// ————————————— 落点与键控（自建；见档头「落点与键控」） —————————————

/**
 * 工作区根归一：接受字符串（会话 cwd / 显式根）或带 `cwd`/`root`/`workspaceRoot` 的对象。
 * @post 合法 ⇒ 绝对路径；否则 `null`（调用方各自 fail-safe，本函数**不抛**）
 */
export function workspaceRootOf(ws) {
  try {
    if (typeof ws === "string") {
      const s = ws.trim()
      return s === "" ? null : resolve(s)
    }
    if (ws && typeof ws === "object") {
      for (const k of ["cwd", "root", "workspaceRoot"]) {
        const v = ws[k]
        if (typeof v === "string" && v.trim() !== "") return resolve(v.trim())
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * 台账文件路径 = `<工作区根>/.thincoder/tasks.json`。
 * @post 根不可解析 ⇒ `null`（**绝不**回落到 process.cwd() —— 那正是设计档 §7.1 点名禁止的错法）
 */
export function resolveTasksPath(ws) {
  const root = workspaceRootOf(ws)
  return root === null ? null : join(root, LEDGER_SUBDIR, LEDGER_FILE)
}

/** 空账本（文件不存在时的语义，设计档 §6 前置：不存在 ⇒ version=LEDGER_SCHEMA_VERSION（当前 schema 2）, rev:0, goals:[], tasks:[], events:[]）。 */
export function emptyLedger() {
  return { version: LEDGER_SCHEMA_VERSION, rev: 0, goals: [], tasks: [], events: [] }
}

/** 台账序列化（唯一落盘文本形态：2 空格缩进 + 结尾换行，与仓内 config-store 同惯例）。 */
export function serializeLedger(file) {
  return JSON.stringify(file, null, 2) + "\n"
}

/**
 * 盘上文件字节的 sha256（`null` = 文件不存在/不可读）。
 * 用途：① 腿 T-1/T-2/T-6/T-11 的「拒绝路径零写入」判据（前后同值）；
 *       ② 交付报告里的读数（报告要能让宿主独立复核）。
 */
export function tasksFileSha256(ws) {
  const p = resolveTasksPath(ws)
  if (p === null) return null
  try {
    return createHash("sha256").update(readFileSync(p)).digest("hex")
  } catch {
    return null
  }
}

// ————————————— 读面（fail-open） —————————————

/** 进度归一（读面防御：非法/缺失 ⇒ 完成 1/1，其余 0/1）。 */
function normalizeProgress(raw, status) {
  const fallback = { done: status === "完成" ? 1 : 0, total: 1 }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback
  const { done, total } = raw
  if (!Number.isInteger(done) || !Number.isInteger(total) || total < 1 || done < 0 || done > total) return fallback
  return { done, total }
}

/** 条目归一（读面 fail-open：单条畸形 ⇒ 丢弃该条并留痕，**不抛**）。 */
function normalizeTask(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const id = typeof raw.id === "string" && /^t-\d+$/.test(raw.id.trim()) ? raw.id.trim() : null
  if (id === null) return null
  const status = TASK_STATUSES.includes(raw.status) ? raw.status : null
  if (status === null) return null
  const kind = raw.kind === "decision" ? "decision" : raw.kind === "work" ? "work" : null
  if (kind === null) return null
  const title = typeof raw.title === "string" ? raw.title.trim() : ""
  if (title === "") return null
  const str = (v) => (typeof v === "string" ? v : "")
  const optStr = (v) => (typeof v === "string" && v.trim() !== "" ? v : null)
  const goalId = optStr(raw.goalId)
  const parentId = optStr(raw.parentId)
  return {
    id,
    kind,
    title,
    status,
    check: str(raw.check).trim(),
    evidence: optStr(raw.evidence),
    blockedReason: optStr(raw.blockedReason),
    blockedBy: BLOCKED_BY_VALUES.includes(raw.blockedBy) ? raw.blockedBy : null,
    priority: Number.isFinite(raw.priority) ? raw.priority : 0,
    why: optStr(raw.why),
    createdAt: optStr(raw.createdAt),
    doneAt: optStr(raw.doneAt),
    // ★ 批 36-补 归属三字段：**缺字段 ⇒ `null`**（旧台账兼容，腿 T-18）——**不抛、不迁移、不改写**。
    //   之所以用 `optStr`（空串也归 `null`）：归属只认「一个非空会话 id」，空串没有语义。
    createdBy: optStr(raw.createdBy),
    owner: optStr(raw.owner),
    claimedFrom: optStr(raw.claimedFrom),
    // —— v3 新字段（v1 缺省：goalId/parentId=null、weight=1、progress=完成 1/1 否则 0/1、startedAt=null）——
    goalId,
    parentId,
    weight: Number.isFinite(raw.weight) && raw.weight > 0 ? raw.weight : 1,
    progress: normalizeProgress(raw.progress, status),
    startedAt: optStr(raw.startedAt),
    updatedAt: optStr(raw.updatedAt),
  }
}

/** 目标归一（读面 fail-open：非法条目丢弃；缺省值不写盘）。 */
function normalizeGoal(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const id = typeof raw.id === "string" && /^g-\d+$/.test(raw.id.trim()) ? raw.id.trim() : null
  if (id === null) return null
  const title = typeof raw.title === "string" ? raw.title.trim() : ""
  if (title === "") return null
  if (!GOAL_STATUSES.includes(raw.status)) return null
  const optStr = (v) => (typeof v === "string" && v.trim() !== "" ? v : null)
  const out = {
    id,
    title,
    description: typeof raw.description === "string" ? raw.description : "",
    status: raw.status,
    source: GOAL_SOURCES.includes(raw.source) ? raw.source : "user",
    createdBy: optStr(raw.createdBy),
    createdAt: optStr(raw.createdAt),
    updatedAt: optStr(raw.updatedAt),
    doneAt: optStr(raw.doneAt),
    archivedAt: optStr(raw.archivedAt),
  }
  // t-51：会话目标 ⇄ 台账目标的关联元数据（仅内部自动桥接写入；旧账本没有这两个字段 ⇒ 不补 null、不改写）。
  const linkSessionGoalId = optStr(raw.sessionGoalId)
  const linkSessionId = optStr(raw.sessionId)
  if (linkSessionGoalId && linkSessionId) {
    out.sessionGoalId = linkSessionGoalId
    out.sessionId = linkSessionId
  }
  return out
}

/** 事件归一（只读校验；事件不可改删，未知字段不污染结构）。 */
function normalizeEvent(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const id = typeof raw.id === "string" && /^ev-\d+$/.test(raw.id.trim()) ? raw.id.trim() : null
  if (id === null) return null
  if (typeof raw.at !== "string" || raw.at.trim() === "" || !Number.isFinite(Date.parse(raw.at))) return null
  if (!EVENT_TYPES.includes(raw.type)) return null
  const optStr = (v) => (typeof v === "string" && v.trim() !== "" ? v : null)
  const ev = {
    id,
    at: raw.at,
    type: raw.type,
    actor: optStr(raw.actor),
    goalId: optStr(raw.goalId),
    taskId: optStr(raw.taskId),
  }
  const copy = ["note", "progressBefore", "progressAfter", "statusBefore", "statusAfter", "evidence", "reason", "workId", "durationMs", "owner", "claimedFrom", "claimant", "source", "title", "description", "from", "to"]
  for (const k of copy) {
    if (raw[k] !== undefined && raw[k] !== null) ev[k] = raw[k]
  }
  return ev
}

/**
 * 装载盘上账本（**所有写门与读面的唯一入口**；每次调用返回**全新对象** ⇒ 拒绝路径不可能污染内存态）。
 * @post `{ ok, path, file, malformed, trace }`：
 *   · 路径解析不出 ⇒ `ok:false` + `code:"ws-unresolvable"`
 *   · 文件不存在 ⇒ 空账本（合法，不是畸形）
 *   · 读/解析失败、顶层结构非法、条目被丢弃 ⇒ `malformed:true` + `trace`（**读面照常返回已解析部分**）
 *   · 写门看到 `malformed:true` ⇒ fail-closed 拒写（否则读-改-写会**静默丢**那些没解析出来的数据）
 */
function loadLedger(ws) {
  const path = resolveTasksPath(ws)
  if (path === null) {
    return { ok: false, code: "ws-unresolvable", reason: "工作区根不可解析（没有可用的 cwd / 会话工作区）", path: null, file: emptyLedger(), malformed: true, trace: null }
  }
  let text
  try {
    text = readFileSync(path, "utf8")
  } catch (e) {
    // ★ 2026-10-17 **交付评审 #3 修**：原实现把「文件不存在」与「读失败」**混为一谈**，一律当空账本
    //   且 `malformed:false`。那在生产上是**静默丢更新**：POSIX 下存在「不可读但可写」的文件（如 mode 0200），
    //   读面按空账本降级 ⇒ 写门带着 expectedRev=0 通过 ⇒ writeFileAtomic 把**读不到的原内容**覆盖掉。
    //   这违背 D5「冲突 fail-loud、不静默丢更新」的精神 ⇒ **只有 ENOENT 才算合法空账本**；
    //   其余读错（EACCES/EPERM/EISDIR…）一律 `malformed:true`（读面 fail-open、写面 fail-closed，与畸形文件同款）。
    if (e && e.code === "ENOENT") {
      return { ok: true, path, file: emptyLedger(), malformed: false, trace: null }
    }
    return {
      ok: true, path, file: emptyLedger(), malformed: true,
      trace: "tasks.json 读失败（" + String(e?.code ?? e?.message ?? e) + "）⇒ 读面按空账本降级、写面 fail-closed（**不静默覆盖**）",
    }
  }
  let data
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { ok: true, path, file: emptyLedger(), malformed: true, trace: "tasks.json 畸形：JSON 解析失败（" + String(e?.message ?? e) + "）⇒ 读面按空账本降级、写面 fail-closed" }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: true, path, file: emptyLedger(), malformed: true, trace: "tasks.json 畸形：顶层不是对象 ⇒ 读面按空账本降级、写面 fail-closed" }
  }
  if (!Array.isArray(data.tasks)) {
    return { ok: true, path, file: emptyLedger(), malformed: true, trace: "tasks.json 畸形：tasks 不是数组 ⇒ 读面按空账本降级、写面 fail-closed" }
  }
  const rev = Number.isInteger(data.rev) && data.rev >= 0 ? data.rev : 0
  // 读兼容 v1 与 schema v2（产品 v3）；其他版本 fail-closed 写面（malformed）。读取绝不改写盘上字节。
  const rawVersion = data.version === undefined ? 1 : data.version
  if (rawVersion !== 1 && rawVersion !== 2) {
    return { ok: true, path, file: emptyLedger(), malformed: true, trace: "tasks.json 版本不受支持（version=" + String(data.version) + "）⇒ 读面降级、写面 fail-closed" }
  }
  const version = rawVersion
  const tasks = []
  let dropped = 0
  const seen = new Set()
  for (const raw of data.tasks) {
    const t = normalizeTask(raw)
    if (t === null || seen.has(t.id)) { dropped++; continue }
    seen.add(t.id)
    tasks.push(t)
  }
  const goals = []
  const events = []
  if (version === 2) {
    if (!Array.isArray(data.goals) || !Array.isArray(data.events)) {
      return { ok: true, path, file: emptyLedger(), malformed: true, trace: "tasks.json v2 畸形：goals/events 不是数组 ⇒ 读面降级、写面 fail-closed" }
    }
    const seenG = new Set()
    for (const raw of data.goals) {
      const g = normalizeGoal(raw)
      if (g === null || seenG.has(g.id)) { dropped++; continue }
      seenG.add(g.id)
      goals.push(g)
    }
    const seenE = new Set()
    for (const raw of data.events) {
      const ev = normalizeEvent(raw)
      if (ev === null || seenE.has(ev.id)) { dropped++; continue }
      seenE.add(ev.id)
      events.push(ev)
    }
  }
  const trace = dropped > 0
    ? "tasks.json 有 " + dropped + " 条条目无法解析（缺 id/kind/status/标题，或 id 重复）⇒ 已在读数中丢弃，写面 fail-closed"
    : null
  return { ok: true, path, file: { version, rev, goals, tasks, events }, malformed: dropped > 0, trace }
}

/** 条目排序键（设计档 §6 FR-4 的全序：① priority 降序 ② id 数值升序 ③ createdAt 升序）。 */
function compareTasks(a, b) {
  const pa = Number.isFinite(a.priority) ? a.priority : 0
  const pb = Number.isFinite(b.priority) ? b.priority : 0
  if (pa !== pb) return pb - pa
  const na = taskNumber(a.id)
  const nb = taskNumber(b.id)
  if (na !== nb) return na - nb
  const ca = a.createdAt ?? ""
  const cb = b.createdAt ?? ""
  return ca < cb ? -1 : ca > cb ? 1 : 0
}

/** `t-<n>` 的数值部分（非 `t-<n>` 形态 ⇒ 0；排序用，不参与合法性判定）。 */
export function taskNumber(id) {
  const m = /^t-(\d+)$/.exec(String(id ?? "").trim())
  return m ? Number(m[1]) : 0
}

// ————————————— 归属三区（批 36-补 · 设计档 §16.2） —————————————
//
// ★ **待接手区不判会话活性**（用户 2026-10-17 裁定）：判据只有一条 ——「未完成 ∧ owner ≠ 当前会话」。
//   **刻意不引入**任何会话活性 / 会话投影依赖（宿主那类按会话聚合的读数）：那会让判据随宿主投影
//   形状漂移而 flaky，而本模块的全部读面必须是**纯函数**（同一份盘上字节 ⇒ 同一份读数）。
//   ★ 腿 T-15 的口径会把「点号形态的投影读取」判红 ⇒ 本注释**刻意不写出**那个投影面名字。

/** 会话 id 归一（写门、三区判定、命令面共用）：非空字符串 ⇒ trim 后原样；否则 `null`（**不编造**）。 */
export function sessionIdOf(v) {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null
}

/** 条目的 owner（缺字段 / 空串 ⇒ `null` = 「无归属」；旧台账兼容）。 */
export function ownerOf(t) {
  return t && typeof t === "object" ? sessionIdOf(t.owner) : null
}

/** 未完成 = `status !== "完成"`（**唯一**「待接手」在状态侧的判据）。 */
export function isOpenTask(t) {
  return !!t && typeof t === "object" && t.status !== "完成"
}

/** 是不是**这个会话**的（`owner === sessionId`；两边归一后比较，缺字段一律不等）。 */
export function isOwnedBy(t, sessionId) {
  const sid = sessionIdOf(sessionId)
  if (sid === null) return false
  return ownerOf(t) === sid
}

/**
 * 能不能被这个会话**接手**：未完成 ∧ 不是自己的 ∧ **有接手方会话 id**。
 * ★ 最后一条不是吹毛求疵：没有会话 id 就没法落 owner（写门会以 `owner-required` 拒），
 *   此时把它算成「可接手」等于在看板上给了一个**点不动的按钮** —— 那才是骗人。
 */
export function isClaimableBy(t, sessionId) {
  const sid = sessionIdOf(sessionId)
  if (sid === null) return false
  if (!isOpenTask(t)) return false
  return ownerOf(t) !== sid
}

/** 看板三区（顺序即界面顺序；`mine` 是默认区）。 */
export const BOARD_SCOPES = Object.freeze([
  Object.freeze({ key: "mine", title: "本会话" }),
  Object.freeze({ key: "claimable", title: "待接手" }),
  Object.freeze({ key: "all", title: "全部" }),
])

/**
 * 按区筛条目（**纯函数**；谓词与 `isOwnedBy` / `isClaimableBy` 同源，不写第二份判据）。
 * @post 未登记 / 畸形 scope ⇒ 按「全部」处理（fail-open：看板绝不因一个坏参数而空掉）
 */
export function tasksInScope(tasks, scope, sessionId) {
  const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === "object") : []
  if (scope === "mine") return list.filter((t) => isOwnedBy(t, sessionId))
  if (scope === "claimable") return list.filter((t) => isClaimableBy(t, sessionId))
  return list.slice()
}

/**
 * **唯一读函数**（FR-2 / 设计-D3）：看板、注入行、工具三面**只调它**。
 * @post **纯函数**（不写盘、不改任何模块级状态）；畸形文件 ⇒ 空/部分结构 + `trace`（fail-open），**不抛**。
 * @returns {{ws, path, rev, malformed, trace, tasks: object[], decisions: object[], active: object[],
 *   blocked: object[], done: object[], counts: object}}
 *   四分区**互斥且穷尽**（优先级：完成 → 卡住(work) → 决策 → 活任务）：
 *     · `decisions` = kind=decision ∧ status≠完成（**决策项永在决策区**——需求-D8「待你决策的项单独成区」）
 *     · `blocked`   = kind=work ∧ status=卡住
 *     · `active`    = kind=work ∧ status ∈ {待办,已接手,在做}
 *     · `done`      = status=完成（两种 kind 都进）
 */
export function deriveTaskView(t, tasks, events, nowMs) {
  const rp = rollupTaskProgress(t.id, tasks, new Set(), 0)
  const wallMs = wallMsOf(t, nowMs)
  const effectiveMs = effectiveMsOf(events, t.id, nowMs)
  const workOpen = !!foldWorkSessions(events, t.id).open
  return {
    ...t,
    percent: rp.percent,
    wallMs,
    effectiveMs,
    workOpen,
    hasChildren: rp.hasChildren,
    invalid: rp.invalid,
    derived: {
      ratio: rp.ratio, percent: rp.percent, done: rp.done, total: rp.total,
      hasChildren: rp.hasChildren, invalid: rp.invalid, wallMs, effectiveMs, workOpen,
    },
  }
}

export function deriveGoalView(goal, tasks, events, nowMs) {
  const rp = rollupGoalProgress(goal.id, tasks)
  const goalTasks = tasks.filter((t) => t.goalId === goal.id)
  let effectiveMsTotal = 0
  for (const t of goalTasks) effectiveMsTotal += effectiveMsOf(events, t.id, nowMs)
  return {
    ...goal,
    progress: { percent: rp.percent, doneTasks: rp.doneTasks, totalTasks: rp.totalTasks, ratio: rp.ratio, invalid: rp.invalid },
    wallSpanMs: goalWallSpanMs(goal.id, tasks, nowMs),
    effectiveMsTotal,
    effectiveNote: "并行任务各自计，可能重叠",
  }
}

export function readTasksView(ws, opts = {}) {
  const loaded = loadLedger(ws)
  const nowRaw = opts && typeof opts === "object" ? opts.now : undefined
  const nowMs = Number.isFinite(toMs(nowRaw)) ? toMs(nowRaw) : Date.now()
  if (!loaded.ok) {
    return {
      ws: null, path: null,
      rev: 0, malformed: true, trace: loaded.reason,
      goals: [], events: [], eventsTotal: 0,
      tasks: [], decisions: [], active: [], blocked: [], done: [],
      counts: { total: 0, decisions: 0, active: 0, blocked: 0, done: 0, todo: 0, doing: 0, unknown: 0 },
    }
  }
  const rawTasks = [...loaded.file.tasks].sort(compareTasks)
  const events = loaded.file.events.map((ev) => ({ ...ev }))
  const tasks = rawTasks.map((t) => deriveTaskView(t, rawTasks, events, nowMs))
  const goals = loaded.file.goals.map((g) => deriveGoalView(g, rawTasks, events, nowMs))
  const decisions = []
  const active = []
  const blocked = []
  const done = []
  for (const t of tasks) {
    if (t.status === "完成") done.push(t)
    else if (t.kind === "decision") decisions.push(t)
    else if (t.status === "卡住") blocked.push(t)
    else active.push(t)
  }
  return {
    ws: workspaceRootOf(ws),
    path: loaded.path,
    rev: loaded.file.rev,
    version: loaded.file.version,
    malformed: loaded.malformed,
    trace: loaded.trace,
    goals,
    events,
    eventsTotal: events.length,
    tasks,
    decisions,
    active,
    blocked,
    done,
    counts: {
      total: tasks.length,
      decisions: decisions.length,
      active: active.length,
      blocked: blocked.length,
      done: done.length,
      todo: tasks.filter((t) => t.status === "待办").length,
      doing: tasks.filter((t) => t.status === "在做" || t.status === "已接手").length,
      unknown: 0,
    },
  }
}

/**
 * **本会话条目读面**（批 50 / FR-1 幂等判据与 FR-2 硬闸共用；设计档
 * docs/2026-12-08-eng-discipline-design.md §六「依赖接口」表的 `listBySession`）。
 *
 * @pre  `ws` = 会话工作区根（台账按**工作区**落盘 ⇒ 工作区是这条读面的必需键，不自作主张回落
 *       `process.cwd()`；设计 §六 伪代码里的 `deps.tasks.listBySession(sid)` 是**闭包形态**——
 *       `lib/eng.mjs` 的接线 helper 把 ws 闭进去，本函数保留显式两参）
 * @pre  `sessionId` = 会话 id（非空字符串；取不到 ⇒ 返回空数组，**不编造归属**）
 * @post 只含 `owner === sessionId` 的条目（复用 `isOwnedBy`，不写第二份谓词），
 *       每项带 `status` / `check` / `createdAt` / `doneAt`（台账 schema 只有这两个时间戳；
 *       设计档 §六 表里写的 `updatedAt` **在台账 schema 里不存在**，§七 又明令「无新增持久化字段」
 *       ⇒ 本读面不伪造该字段，判定方（FR-2）用的是「任一在做」的全称判据、不需要排序时刻）
 * @post **畸形 / 不可解析 ⇒ 抛错**（`throw new Error`）。这条读面服务的是**fail-closed 的判据**
 *       ——「读不到」与「确实没有在做」必须可区分（设计 §六 D2 的失败分类）；
 *       与 `readTasksView` 的 fail-open 取向**不同层**：那边是渲染面（看板/摘要绝不因坏文件空掉），
 *       这边是派发闸门的判据面。调用方各自承担（`lib/eng.mjs` 的建单 helper 转成告警、
 *       FR-2 硬闸转成拒发）。
 */
export function listBySession(ws, sessionId) {
  const sid = sessionIdOf(sessionId)
  if (sid === null) return []
  const view = readTasksView(ws)
  if (view.malformed === true) {
    throw new Error("台账读失败（" + String(view.trace ?? "畸形或不可解析") + "）")
  }
  return view.tasks.filter((t) => isOwnedBy(t, sid))
}

// ————————————— 凭据形态检测（N-7 / 腿 T-10：**拒写**，不是打码） —————————————
//
// 为什么是「拒写」而不是「打码」：打码会把疑似凭据**留在盘上**（只是看不见），而台账是自由文本、
// 且被看板与注入行多处渲染 ⇒ 只要落盘过一次就再没有收口点。拒写把风险挡在门外（代价如实说：
// 用户得改写那句凭据再提交一次）。
// 主战场 = `evidence`（「跑了什么、看到什么」是最容易粘贴 token 的自由文本，会诊 D-83-8）；
// 本实现同样覆盖 `reason` / `title` / `check` / `why`（凡经本门写入的自由文本，口径统一）。
// ★ 精度取舍：只认**有前缀/有形状**的形态 —— 每种形态**自带阈值**（`sk-` 取 **≥16 位** `[A-Za-z0-9_-]`；
//   GitHub 家族 `ghp_/gho_/ghu_/ghs_/ghr_` 与 `github_pat_` 取 **≥20 位**；逐条见下表）。
//   **刻意不认「裸 hex」**（**无前缀**的 ≥32 位十六进制串）—— 本仓的工作流恰恰鼓励在 evidence 里写
//   sha256 前后对照，把裸 hex 判成凭据会造成大量误拒（**假阳性比漏检更伤**）。
//   ★ 2026-10-17 交付评审 #2：原注释把「≥32 位十六进制」与 `sk-` 的 `{16,}` 写在同一句，口径含混
//   （易被读成「所有形态都按 32 位 hex 判」）⇒ 此处改为**按形态逐条写清阈值**，与下表正则一致。
const SECRET_PATTERNS = [
  ["sk-", /\bsk-[A-Za-z0-9_-]{16,}\b/],
  ["gh-", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/],
  ["github-pat", /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ["aws-akid", /\bAKIA[0-9A-Z]{16}\b/],
  ["slack", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["pem", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
  ["assigned-secret", /\b(?:api[_-]?key|apikey|secret|token|password|passwd|pwd|bearer)\s*[:=]\s*\S{12,}/i],
]

/**
 * 疑似凭据形态检测（纯函数）。
 * @returns {{hit: boolean, label: string|null}} 命中 ⇒ `hit:true` + 命中族名（文案不回声命中内容）
 */
export function detectSecretShape(text) {
  const s = typeof text === "string" ? text : ""
  if (s === "") return { hit: false, label: null }
  for (const [label, re] of SECRET_PATTERNS) {
    if (re.test(s)) return { hit: true, label }
  }
  return { hit: false, label: null }
}

/** 对一组自由文本做凭据检测（返回第一个命中）。 */
function firstSecretHit(fields) {
  for (const [name, value] of fields) {
    const r = detectSecretShape(value)
    if (r.hit) return { field: name, label: r.label }
  }
  return null
}

// ————————————— 写门（唯一写入口；fail-closed） —————————————

const reject = (code, reason, path = null) => ({ ok: false, code, reason, path })
const ok = (extra) => ({ ok: true, ...extra })

/** 修订号合法性（写门前置：调用方必须先 `readTasksView` 拿到 rev）。 */
const isRev = (v) => Number.isInteger(v) && v >= 0

/** 写门共用的前置（路径/畸形/rev 三重）。返回 `{ok:true, path, file}` 或拒绝结果。 */
function preflight(ws, expectedRev) {
  const loaded = loadLedger(ws)
  if (!loaded.ok) return { rejected: reject(loaded.code, loaded.reason, null) }
  if (loaded.malformed) {
    return { rejected: reject("malformed", "台账文件畸形，写面 fail-closed（" + (loaded.trace ?? "原因未知") + "）——请人工修复或删除该文件后重试", loaded.path) }
  }
  if (!isRev(expectedRev)) {
    return { rejected: reject("expected-rev-invalid", "缺少合法的 expectedRev（请先 task_list 读到 rev 再写）", loaded.path) }
  }
  if (loaded.file.rev !== expectedRev) {
    return {
      rejected: reject("rev-conflict",
        "账本已被其他会话改动（你的 rev=" + expectedRev + "，盘上 rev=" + loaded.file.rev
        + "）——**没有写入任何内容**；请重新 task_list 读到最新 rev 再提交", loaded.path),
    }
  }
  return { ok: true, path: loaded.path, file: loaded.file }
}

/** 落盘（唯一的写点；失败不抛，返回拒绝结果）。 */
function commit(file, path) {
  try {
    writeFileAtomic(path, serializeLedger(file))
    return ok({ rev: file.rev, path })
  } catch (e) {
    return reject("write-failed", "原子写失败：" + String(e?.message ?? e), path)
  }
}

/** 当前时刻（写门统一入口；测试可注入 input.now：ISO 字符串 / 毫秒 / Date）。 */
function clockOf(input) {
  const raw = input && typeof input === "object" ? input.now : undefined
  const parsed = toMs(raw)
  const ms = Number.isFinite(parsed) ? parsed : Date.now()
  return { ms, at: new Date(ms).toISOString() }
}

/**
 * 时钟回拨守卫（写门用）：当前时刻早于打开工作段开始 ⇒ 拒绝写入负时长并 warn。
 * 纯派生函数（lib/task-progress.mjs）仍保留 Math.max(0, …) 的读面防御钳制。
 */
function clockRollbackReject(clock, open, path) {
  if (!open || !Number.isFinite(open.startedAtMs)) return null
  if (!(clock.ms < open.startedAtMs)) return null
  const reason = "检测到时钟回拨：当前时刻 " + clock.at + " 早于工作段开始 " + new Date(open.startedAtMs).toISOString()
    + "，拒绝写入负时长（Nothing was written）"
  try { console.warn("[thincoder-suite] " + reason) } catch { /* 告警失败不改变拒绝 */ }
  return reject("clock-rollback", reason, path)
}

/** 事件 id 分配基数（ev-<max+1>，单调递增）。 */
function maxEventNumber(events) {
  let max = 0
  for (const ev of Array.isArray(events) ? events : []) {
    const m = /^ev-(\d+)$/.exec(String(ev?.id ?? ""))
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max
}

/** 事件追加唯一 helper：写门只把 pending 描述交给它，id/at 由服务端分配（不接受客户端指定）。 */
function appendedEvents(events, pending, at) {
  const out = Array.isArray(events) ? events.slice() : []
  let n = maxEventNumber(out)
  for (const p of Array.isArray(pending) ? pending : []) {
    const ev = {
      id: "ev-" + (++n),
      at: p.at ?? at,
      type: p.type,
      actor: p.actor ?? null,
      goalId: p.goalId ?? null,
      taskId: p.taskId ?? null,
    }
    for (const k of ["note", "progressBefore", "progressAfter", "statusBefore", "statusAfter", "evidence", "reason", "workId", "durationMs", "owner", "claimedFrom", "claimant", "source", "title", "description"]) {
      if (p[k] !== undefined && p[k] !== null) ev[k] = p[k]
    }
    out.push(ev)
  }
  return out
}

/** 组装下一版账本（同一次原子写：rev+1、version 固定 2、事件只追加）。 */
function nextFileOf(file, { tasks, goals, pending, at }) {
  return {
    version: 2,
    rev: file.rev + 1,
    goals: goals ?? file.goals,
    tasks: tasks ?? file.tasks,
    events: appendedEvents(file.events, pending, at),
  }
}

function goalNumber(id) {
  const m = /^g-(\d+)$/.exec(String(id ?? "").trim())
  return m ? Number(m[1]) : 0
}

/** 校验备注（非空、≤2000 字符）。凭据形态由调用方统一走 firstSecretHit。 */
function checkNote(value) {
  if (typeof value !== "string") return { ok: false, reason: "note 必须是非空字符串" }
  const note = value.trim()
  if (note === "") return { ok: false, reason: "note 不能为空" }
  if (note.length > EVENT_NOTE_MAX_CHARS) return { ok: false, reason: "note 超过 " + EVENT_NOTE_MAX_CHARS + " 字符上限" }
  return { ok: true, note }
}

function checkProgress(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const { done, total } = value
  if (!Number.isInteger(done) || !Number.isInteger(total)) return null
  if (total < 1 || done < 0 || done > total) return null
  return { done, total }
}

function checkWeight(value) {
  return Number.isFinite(value) && value > 0 ? value : null
}

/** 任务树中 candidateParent 是否等于 taskId 或位于 taskId 的子树（防环）。 */
function wouldCycle(tasks, taskId, candidateParentId) {
  if (candidateParentId === taskId) return true
  let cur = candidateParentId
  const seen = new Set([taskId])
  for (let depth = 0; depth <= 64; depth++) {
    if (cur === null || cur === undefined) return false
    const m = /^t-(\d+)$/.exec(String(cur))
    const id = m ? String(cur) : (tasks.find((t) => t.id === cur)?.id ?? String(cur))
    if (id === taskId) return true
    if (seen.has(id)) return true
    seen.add(id)
    const node = tasks.find((t) => t.id === id)
    if (!node || !node.parentId) return false
    cur = node.parentId
  }
  return true
}

function nextWorkId(events, taskId) {
  let n = 0
  for (const ev of Array.isArray(events) ? events : []) {
    if (ev && ev.type === "work_started" && ev.taskId === taskId) n++
  }
  return "w-" + taskId + "-" + (n + 1)
}

/**
 * 建单（v3：扩展 goalId / parentId / weight / progress / note；事件只追加）。
 * @post 任何拒绝 ⇒ 零写入；成功 ⇒ version:2、rev+1、追加 task_created。
 */
export function applyTaskCreate(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const kind = input.kind === "decision" ? "decision" : input.kind === "work" ? "work" : null
  if (kind === null) {
    return reject("kind-invalid", "kind 必须是 work|decision（决策项用 kind=decision，看板会把它放进置顶区）", pre.path)
  }
  const title = typeof input.title === "string" ? input.title.trim() : ""
  const check = typeof input.check === "string" ? input.check.trim() : ""
  const why = typeof input.why === "string" && input.why.trim() !== "" ? input.why.trim() : null
  if (title === "") return reject("title-required", "标题不能为空（Nothing was written）", pre.path)
  if (check === "") {
    return reject("check-required", "必须写清「怎么算完成」（check）——写不出完成判据的任务是愿望，不是任务（Nothing was written）", pre.path)
  }
  if (input.priority !== undefined && input.priority !== null && !Number.isFinite(input.priority)) {
    return reject("field-invalid", "priority 必须是数字（Nothing was written）", pre.path)
  }
  let goalId = null
  if (input.goalId !== undefined && input.goalId !== null) {
    if (typeof input.goalId !== "string" || input.goalId.trim() === "") return reject("goal-invalid", "goalId 必须是非空字符串或 null（Nothing was written）", pre.path)
    goalId = input.goalId.trim()
    if (!pre.file.goals.some((g) => g.id === goalId)) return reject("goal-missing", "台账里没有目标 " + JSON.stringify(goalId) + "（Nothing was written）", pre.path)
  }
  let parentId = null
  if (input.parentId !== undefined && input.parentId !== null) {
    if (typeof input.parentId !== "string" || input.parentId.trim() === "") return reject("parent-invalid", "parentId 必须是非空字符串或 null（Nothing was written）", pre.path)
    parentId = input.parentId.trim()
    if (goalId === null) return reject("goal-required", "设置 parentId 前任务必须先归属一个目标（goalId）（Nothing was written）", pre.path)
    const parent = pre.file.tasks.find((t) => t.id === parentId)
    if (!parent || parent.goalId !== goalId) return reject("parent-invalid", "parentId 必须指向同一目标内的已有任务（Nothing was written）", pre.path)
  }
  let weight = 1
  if (input.weight !== undefined && input.weight !== null) {
    const w = checkWeight(input.weight)
    if (w === null) return reject("weight-invalid", "weight 必须是正数（Nothing was written）", pre.path)
    weight = w
  }
  let progress = { done: 0, total: 1 }
  if (input.progress !== undefined && input.progress !== null) {
    const p = checkProgress(input.progress)
    if (p === null) return reject("progress-invalid", "progress 必须是整数 {done,total}，total≥1 且 0≤done≤total（Nothing was written）", pre.path)
    progress = p
  }
  let note = null
  if (input.note !== undefined && input.note !== null) {
    const n = checkNote(input.note)
    if (!n.ok) return reject("note-invalid", n.reason + "（Nothing was written）", pre.path)
    note = n.note
  }
  const secret = firstSecretHit([["title", title], ["check", check], ["why", why], ["note", note]])
  if (secret) {
    return reject("secret-suspected",
      "疑似凭据形态（族=" + secret.label + "，字段=" + secret.field + "）——**拒写，不是打码**：请改写该句后重试（Nothing was written）", pre.path)
  }
  const clock = clockOf(input)
  let max = 0
  for (const t of pre.file.tasks) max = Math.max(max, taskNumber(t.id))
  const id = "t-" + (max + 1)
  const creator = sessionIdOf(input.sessionId)
  const actor = sessionIdOf(input.actor) ?? creator
  const task = {
    id, kind, title, status: "待办", check,
    evidence: null, blockedReason: null, blockedBy: null,
    priority: Number.isFinite(input.priority) ? input.priority : 0,
    why,
    createdAt: clock.at, doneAt: null,
    createdBy: creator, owner: creator, claimedFrom: null,
    goalId, parentId, weight, progress,
    startedAt: null, updatedAt: clock.at,
  }
  const pending = [{ type: "task_created", taskId: id, goalId, actor, note }]
  const file = nextFileOf(pre.file, { tasks: [...pre.file.tasks, task], pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok ? ok({ id, rev: file.rev, status: "待办", owner: creator, path: pre.path }) : done
}

/**
 * 改单（v3 扩展 progress / note / goalId / parentId / weight）。
 * @post 只写备注（仅 note）也合法（追加 task_note）；任何拒绝零写入、零事件、rev 不变。
 */
export function applyTaskUpdate(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const id = typeof input.id === "string" ? input.id.trim() : ""
  const idx = pre.file.tasks.findIndex((t) => t.id === id)
  if (idx < 0) return reject("id-missing", "台账里没有 " + JSON.stringify(id) + " 这一条（Nothing was written）", pre.path)
  const patch = input.patch && typeof input.patch === "object" && !Array.isArray(input.patch) ? input.patch : null
  if (patch === null) return reject("no-fields", "patch 必须是对象（Nothing was written）", pre.path)
  const keys = Object.keys(patch)
  if (keys.length === 0) return reject("no-fields", "patch 是空的：没有要改的字段（Nothing was written）", pre.path)
  const bad = keys.filter((k) => !UPDATABLE_FIELDS.includes(k))
  if (bad.length > 0) {
    const ro = bad.filter((k) => READONLY_FIELDS.includes(k))
    return reject("field-not-updatable",
      "以下字段不可改：" + bad.join(" / ")
      + (ro.length > 0
        ? "（" + ro.join(" / ") + " 属只读面：`status` 只能走 task_done / 状态迁移门，`evidence` 与 `blockedReason`/`blockedBy` 只能由那次迁移写入）"
        : "")
      + "。可改字段闭集 = " + UPDATABLE_FIELDS.join(" / ") + "（Nothing was written）", pre.path)
  }
  const cur = pre.file.tasks[idx]
  const next = { ...cur }
  const str = (v) => (typeof v === "string" ? v.trim() : null)
  if ("title" in patch) {
    const v = str(patch.title)
    if (v === null || v === "") return reject("title-required", "标题不能为空（Nothing was written）", pre.path)
    next.title = v
  }
  if ("check" in patch) {
    const v = str(patch.check)
    if (v === null || v === "") return reject("check-required", "「怎么算完成」不能为空（Nothing was written）", pre.path)
    next.check = v
  }
  if ("why" in patch) {
    if (patch.why === null || patch.why === "") next.why = null
    else {
      const v = str(patch.why)
      if (v === null || v === "") return reject("field-invalid", "why 必须是字符串或 null（Nothing was written）", pre.path)
      next.why = v
    }
  }
  if ("priority" in patch) {
    if (!Number.isFinite(patch.priority)) return reject("field-invalid", "priority 必须是数字（Nothing was written）", pre.path)
    next.priority = patch.priority
  }
  const children = pre.file.tasks.filter((t) => t.parentId === id)
  let progressNext = null
  if ("progress" in patch) {
    if (children.length > 0) return reject("task-has-children", "父任务的进度由子任务加权汇总，不能直接写 progress（Nothing was written）", pre.path)
    const p = checkProgress(patch.progress)
    if (p === null) return reject("progress-invalid", "progress 必须是整数 {done,total}，total≥1 且 0≤done≤total（Nothing was written）", pre.path)
    progressNext = p
    next.progress = p
  }
  if ("weight" in patch) {
    const w = checkWeight(patch.weight)
    if (w === null) return reject("weight-invalid", "weight 必须是正数（Nothing was written）", pre.path)
    next.weight = w
  }
  let goalChanged = false
  if ("goalId" in patch) {
    if (patch.goalId === null) next.goalId = null
    else if (typeof patch.goalId === "string" && patch.goalId.trim() !== "") {
      next.goalId = patch.goalId.trim()
      if (!pre.file.goals.some((g) => g.id === next.goalId)) return reject("goal-missing", "台账里没有目标 " + JSON.stringify(next.goalId) + "（Nothing was written）", pre.path)
    } else return reject("goal-invalid", "goalId 必须是非空字符串或 null（Nothing was written）", pre.path)
    goalChanged = next.goalId !== cur.goalId
  }
  let parentChanged = false
  if ("parentId" in patch) {
    if (patch.parentId === null) next.parentId = null
    else if (typeof patch.parentId === "string" && patch.parentId.trim() !== "") {
      next.parentId = patch.parentId.trim()
      if (next.parentId === id || wouldCycle(pre.file.tasks, id, next.parentId)) return reject("goal-cycle", "parentId 造成任务树环（Nothing was written）", pre.path)
    } else return reject("parent-invalid", "parentId 必须是非空字符串或 null（Nothing was written）", pre.path)
    parentChanged = next.parentId !== cur.parentId
  }
  if (goalChanged || parentChanged || "goalId" in patch || "parentId" in patch) {
    if (next.parentId) {
      if (!next.goalId) return reject("parent-invalid", "有 parentId 的任务必须归属目标（Nothing was written）", pre.path)
      const parent = pre.file.tasks.find((t) => t.id === next.parentId)
      if (!parent || parent.goalId !== next.goalId) return reject("parent-invalid", "parentId 必须指向同一目标内的任务（Nothing was written）", pre.path)
      if (parentChanged && wouldCycle(pre.file.tasks, id, next.parentId)) return reject("goal-cycle", "parentId 造成任务树环（Nothing was written）", pre.path)
    }
    if (children.some((c) => c.goalId !== next.goalId)) {
      return reject("parent-invalid", "子任务必须在同一目标内：请先处理子任务的归属（Nothing was written）", pre.path)
    }
  }
  let note = null
  if ("note" in patch) {
    const n = checkNote(patch.note)
    if (!n.ok) return reject("note-invalid", n.reason + "（Nothing was written）", pre.path)
    note = n.note
  }
  const secret = firstSecretHit([["title", next.title], ["check", next.check], ["why", next.why], ["note", note]])
  if (secret) {
    return reject("secret-suspected",
      "疑似凭据形态（族=" + secret.label + "，字段=" + secret.field + "）——**拒写，不是打码**（Nothing was written）", pre.path)
  }
  const clock = clockOf(input)
  const actor = sessionIdOf(input.actor) ?? sessionIdOf(input.sessionId)
  next.updatedAt = clock.at
  const pending = []
  const fieldKeys = keys.filter((k) => k !== "progress" && k !== "note")
  if (fieldKeys.length > 0) pending.push({ type: "task_updated", taskId: id, goalId: next.goalId ?? null, actor, note })
  if ("progress" in patch) {
    pending.push({
      type: "task_progress", taskId: id, goalId: next.goalId ?? null, actor,
      progressBefore: { ...cur.progress }, progressAfter: { ...next.progress }, note,
    })
  }
  if (note && fieldKeys.length === 0 && !("progress" in patch)) {
    pending.push({ type: "task_note", taskId: id, goalId: next.goalId ?? null, actor, note })
  }
  const file = nextFileOf(pre.file, { tasks: pre.file.tasks.map((t, i) => (i === idx ? next : t)), pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok ? ok({ id, rev: file.rev, progress: progressNext, path: pre.path }) : done
}

/**
 * 状态迁移（v3：自动 startedAt / work_started / work_stopped / 事件）。
 * 状态迁移表、凭据门、卡住原因门槛原样保留；归属三字段不受影响。
 */
export function applyTaskTransition(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const id = typeof input.id === "string" ? input.id.trim() : ""
  const idx = pre.file.tasks.findIndex((t) => t.id === id)
  if (idx < 0) return reject("id-missing", "台账里没有 " + JSON.stringify(id) + " 这一条（Nothing was written）", pre.path)
  const cur = pre.file.tasks[idx]
  const to = typeof input.to === "string" ? input.to.trim() : ""
  if (!TASK_STATUSES.includes(to)) {
    return reject("status-invalid", "目标状态必须是 " + TASK_STATUSES.join("/") + "（Nothing was written）", pre.path)
  }
  const allowed = ALLOWED_MIGRATIONS[cur.status] ?? []
  if (!allowed.includes(to)) {
    return reject("illegal-migration",
      "非法迁移：" + cur.status + " → " + to + "（" + cur.status + " 只允许 → " + (allowed.join(" / ") || "（终态）")
      + "）（Nothing was written）", pre.path)
  }
  const evidence = typeof input.evidence === "string" ? input.evidence.trim() : ""
  const reason = typeof input.reason === "string" ? input.reason.trim() : ""
  const blockedBy = typeof input.blockedBy === "string" ? input.blockedBy.trim() : ""
  if (to === "完成" && evidence === "") {
    return reject("evidence-required",
      "完成必须留凭据（evidence）："
      + (cur.kind === "decision"
        ? "决策项的凭据 = **结论是什么 + 谁拍的**（例：「等批 R 落地后再提 —— 用户 2026-10-17 拍板」）"
        : "写下「跑了什么、看到什么」")
      + "（Nothing was written）", pre.path)
  }
  if (to === "卡住" && reason === "") {
    return reject("reason-required", "标「卡住」必须写原因（reason）——卡住却不说是最需要显眼的信息（Nothing was written）", pre.path)
  }
  if (to === "卡住" && !BLOCKED_BY_VALUES.includes(blockedBy)) {
    return reject("blockedby-required",
      "标「卡住」必须区分 blockedBy=external（等外部）或 self（等自己动手）（Nothing was written）", pre.path)
  }
  let note = null
  if (input.note !== undefined && input.note !== null) {
    const n = checkNote(input.note)
    if (!n.ok) return reject("note-invalid", n.reason + "（Nothing was written）", pre.path)
    note = n.note
  }
  const secret = firstSecretHit([["evidence", evidence], ["reason", reason], ["note", note]])
  if (secret) {
    return reject("secret-suspected",
      "疑似凭据形态（族=" + secret.label + "，字段=" + secret.field + "）——**拒写，不是打码**：台账不记凭据值（T-10 / N-7）（Nothing was written）", pre.path)
  }
  const clock = clockOf(input)
  const actor = sessionIdOf(input.actor) ?? sessionIdOf(input.sessionId)
  const next = { ...cur, status: to, updatedAt: clock.at }
  const pending = []
  if (to === "在做" && cur.status !== "在做") {
    const folded = foldWorkSessions(pre.file.events, id)
    if (!folded.open) {
      if (!next.startedAt) next.startedAt = clock.at
      pending.push({ type: "work_started", taskId: id, goalId: next.goalId ?? null, actor, workId: nextWorkId(pre.file.events, id) })
    }
  }
  if (cur.status === "在做" && to !== "在做") {
    const folded = foldWorkSessions(pre.file.events, id)
    if (folded.open) {
      const rollback = clockRollbackReject(clock, folded.open, pre.path)
      if (rollback) return rollback
      const dur = clock.ms - folded.open.startedAtMs
      const stopReason = to === "完成" ? "done" : to === "卡住" ? "blocked" : to === "已接手" ? "handoff" : "reopened"
      pending.push({ type: "work_stopped", taskId: id, goalId: next.goalId ?? null, actor, workId: folded.open.workId, durationMs: dur, reason: stopReason })
    }
  }
  if (to === "完成") {
    next.evidence = evidence
    next.doneAt = clock.at
    next.blockedReason = null
    next.blockedBy = null
  } else {
    if (cur.status === "完成") next.doneAt = null
    if (to === "卡住") {
      next.blockedReason = reason
      next.blockedBy = blockedBy
    } else {
      next.blockedReason = null
      next.blockedBy = null
    }
  }
  const statusEvent = {
    type: "task_status_changed", taskId: id, goalId: next.goalId ?? null, actor,
    statusBefore: cur.status, statusAfter: to,
  }
  if (evidence) statusEvent.evidence = evidence
  if (reason) statusEvent.reason = reason
  if (note) statusEvent.note = note
  if (to === "完成") statusEvent.progressAfter = 100
  pending.push(statusEvent)
  const file = nextFileOf(pre.file, { tasks: pre.file.tasks.map((t, i) => (i === idx ? next : t)), pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok ? ok({ id, rev: file.rev, status: to, path: pre.path, events: pending.map((p) => p.type) }) : done
}

/** 接手：只改 owner / claimedFrom（+ 追加 task_claimed 事件）；状态/凭据/迁移不动。 */
export function applyTaskClaim(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const id = typeof input.id === "string" ? input.id.trim() : ""
  const idx = pre.file.tasks.findIndex((t) => t.id === id)
  if (idx < 0) return reject("id-missing", "台账里没有 " + JSON.stringify(id) + " 这一条（Nothing was written）", pre.path)
  const nextOwner = sessionIdOf(input.sessionId)
  if (nextOwner === null) {
    return reject("owner-required",
      "接手必须知道**接手方会话 id**（本会话没有可用的 session id）——归属不能凭空写，**没有写入任何内容**", pre.path)
  }
  const cur = pre.file.tasks[idx]
  const prevOwner = ownerOf(cur)
  const next = { ...cur, owner: nextOwner, claimedFrom: prevOwner }
  const clock = clockOf(input)
  const actor = sessionIdOf(input.actor) ?? nextOwner
  const pending = [{
    type: "task_claimed", taskId: id, goalId: next.goalId ?? null, actor,
    owner: nextOwner, claimedFrom: prevOwner, claimant: nextOwner,
  }]
  const file = nextFileOf(pre.file, { tasks: pre.file.tasks.map((t, i) => (i === idx ? next : t)), pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok
    ? ok({ id, rev: file.rev, status: cur.status, owner: nextOwner, claimedFrom: prevOwner, path: pre.path })
    : done
}

/**
 * 手动暂停/继续计时（v3 FR-1）。只开关工作段事件，不改 status、不重置 startedAt。
 * pause: 仅 status=在做 且有打开段；resume: 仅 status=在做 且无打开段；其余拒绝且零写入。
 */
export function applyTaskWork(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const id = typeof input.id === "string" ? input.id.trim() : ""
  const idx = pre.file.tasks.findIndex((t) => t.id === id)
  if (idx < 0) return reject("id-missing", "台账里没有 " + JSON.stringify(id) + " 这一条（Nothing was written）", pre.path)
  const action = typeof input.action === "string" ? input.action.trim() : ""
  if (action !== "pause" && action !== "resume") return reject("work-not-active", "action 必须是 pause|resume（Nothing was written）", pre.path)
  const cur = pre.file.tasks[idx]
  if (cur.status !== "在做") return reject("work-not-active", "只有「在做」的任务可以暂停/继续计时（Nothing was written）", pre.path)
  const folded = foldWorkSessions(pre.file.events, id)
  if (action === "pause" && !folded.open) return reject("work-already-paused", "当前没有打开的工作段，无需再暂停（Nothing was written）", pre.path)
  if (action === "resume" && folded.open) return reject("work-already-running", "当前已有打开的工作段，无需再继续（Nothing was written）", pre.path)
  const clock = clockOf(input)
  const actor = sessionIdOf(input.actor) ?? sessionIdOf(input.sessionId)
  const next = { ...cur, updatedAt: clock.at }
  const pending = []
  if (action === "pause") {
    const rollback = clockRollbackReject(clock, folded.open, pre.path)
    if (rollback) return rollback
    pending.push({ type: "work_stopped", taskId: id, goalId: next.goalId ?? null, actor, workId: folded.open.workId, durationMs: clock.ms - folded.open.startedAtMs, reason: "paused" })
  } else {
    if (!next.startedAt) next.startedAt = clock.at
    pending.push({ type: "work_started", taskId: id, goalId: next.goalId ?? null, actor, workId: nextWorkId(pre.file.events, id) })
  }
  const file = nextFileOf(pre.file, { tasks: pre.file.tasks.map((t, i) => (i === idx ? next : t)), pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok ? ok({ id, rev: file.rev, action, workOpen: action === "resume", path: pre.path }) : done
}

/** 新建目标（user / agent；审计 source；事件 goal_created）。 */
export function applyGoalCreate(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const title = typeof input.title === "string" ? input.title.trim() : ""
  if (title === "") return reject("title-required", "目标标题不能为空（Nothing was written）", pre.path)
  let description = ""
  if (input.description !== undefined && input.description !== null) {
    if (typeof input.description !== "string") return reject("goal-invalid", "description 必须是字符串（Nothing was written）", pre.path)
    description = input.description.trim()
  }
  const status = input.status === undefined || input.status === null ? "进行中" : input.status
  if (!GOAL_STATUSES.includes(status)) return reject("goal-invalid", "目标状态必须是 " + GOAL_STATUSES.join(" / ") + "（Nothing was written）", pre.path)
  const source = input.source === undefined || input.source === null ? "user" : input.source
  if (!GOAL_SOURCES.includes(source)) return reject("goal-invalid", "source 必须是 user|agent（Nothing was written）", pre.path)
  // t-51：可选的会话目标关联（仅内部桥接/测试直接调用；校验成对、幂等：同会话+同宿主目标只建一条台账目标）。
  let linkSessionGoalId = null
  if (input.sessionGoalId !== undefined && input.sessionGoalId !== null) {
    if (typeof input.sessionGoalId !== "string" || input.sessionGoalId.trim() === "") return reject("goal-invalid", "sessionGoalId 必须是非空字符串（Nothing was written）", pre.path)
    linkSessionGoalId = input.sessionGoalId.trim()
  }
  let linkSessionId = null
  if (linkSessionGoalId !== null) {
    linkSessionId = sessionIdOf(input.sessionId)
    if (!linkSessionId) return reject("goal-invalid", "关联会话目标必须同时给出有效 sessionId（Nothing was written）", pre.path)
    const dup = pre.file.goals.find((g) => g && g.sessionGoalId === linkSessionGoalId && g.sessionId === linkSessionId)
    if (dup) return ok({ id: dup.id, rev: pre.file.rev, status: dup.status, path: pre.path, existing: true })
  }
  const secret = firstSecretHit([["title", title], ["description", description]])
  if (secret) return reject("secret-suspected", "疑似凭据形态（族=" + secret.label + "，字段=" + secret.field + "）——拒写，不是打码（Nothing was written）", pre.path)
  const clock = clockOf(input)
  let max = 0
  for (const g of pre.file.goals) max = Math.max(max, goalNumber(g.id))
  const id = "g-" + (max + 1)
  const actor = sessionIdOf(input.actor) ?? sessionIdOf(input.sessionId) ?? (source === "user" ? "user" : null)
  const createdBy = sessionIdOf(input.sessionId) ?? actor
  const goal = {
    id, title, description, status, source, createdBy,
    createdAt: clock.at, updatedAt: clock.at,
    doneAt: status === "已完成" ? clock.at : null,
    archivedAt: status === "已归档" ? clock.at : null,
  }
  if (linkSessionGoalId !== null) { goal.sessionGoalId = linkSessionGoalId; goal.sessionId = linkSessionId }
  const pending = [{ type: "goal_created", goalId: id, actor, source, title, description: description || undefined }]
  const file = nextFileOf(pre.file, { goals: [...pre.file.goals, goal], pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok ? ok({ id, rev: file.rev, status, path: pre.path }) : done
}

/** 更新目标：标题/说明/状态。归档前拒绝仍有未完成任务（goal-has-open-tasks）。 */
export function applyGoalUpdate(ws, input = {}) {
  const pre = preflight(ws, input.expectedRev)
  if (pre.rejected) return pre.rejected
  const id = typeof input.id === "string" ? input.id.trim() : ""
  const idx = pre.file.goals.findIndex((g) => g.id === id)
  if (idx < 0) return reject("goal-missing", "台账里没有目标 " + JSON.stringify(id) + "（Nothing was written）", pre.path)
  const cur = pre.file.goals[idx]
  const patch = input.patch === undefined ? {} : input.patch
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return reject("goal-invalid", "patch 必须是对象（Nothing was written）", pre.path)
  const allowed = ["title", "description", "status"]
  const bad = Object.keys(patch).filter((k) => !allowed.includes(k))
  if (bad.length > 0) return reject("field-not-updatable", "目标不可改这些字段：" + bad.join(" / ") + "（可改：" + allowed.join(" / ") + "；备注请用顶层 note 参数，不要放进 patch）（Nothing was written）", pre.path)
  // note 只接受顶层 input.note；patch 只允许 title/description/status（patch.note 已在上面按 field-not-updatable 拒绝）。
  const noteRaw = input.note
  let note = null
  if (noteRaw !== undefined && noteRaw !== null) {
    const n = checkNote(noteRaw)
    if (!n.ok) return reject("note-invalid", n.reason + "（Nothing was written）", pre.path)
    note = n.note
  }
  if (Object.keys(patch).length === 0 && !note) return reject("no-fields", "没有要改的目标字段（Nothing was written）", pre.path)
  const next = { ...cur }
  if ("title" in patch) {
    const v = typeof patch.title === "string" ? patch.title.trim() : ""
    if (v === "") return reject("title-required", "目标标题不能为空（Nothing was written）", pre.path)
    next.title = v
  }
  if ("description" in patch) {
    if (patch.description === null) next.description = ""
    else if (typeof patch.description === "string") next.description = patch.description.trim()
    else return reject("goal-invalid", "description 必须是字符串或 null（Nothing was written）", pre.path)
  }
  if ("status" in patch) {
    if (!GOAL_STATUSES.includes(patch.status)) return reject("goal-invalid", "目标状态必须是 " + GOAL_STATUSES.join(" / ") + "（Nothing was written）", pre.path)
    next.status = patch.status
  }
  const secret = firstSecretHit([["title", next.title], ["description", next.description], ["note", note]])
  if (secret) return reject("secret-suspected", "疑似凭据形态（族=" + secret.label + "，字段=" + secret.field + "）——拒写，不是打码（Nothing was written）", pre.path)
  const statusChanged = next.status !== cur.status
  const fieldChanged = ["title", "description"].some((k) => k in patch && next[k] !== cur[k])
  if (!fieldChanged && !statusChanged && !note) {
    return reject("no-fields", "目标没有任何实际变化（Nothing was written）", pre.path)
  }
  const clock = clockOf(input)
  if (statusChanged) {
    if (next.status === "已归档") {
      const open = pre.file.tasks.filter((t) => t.goalId === id && t.status !== "完成")
      if (open.length > 0) return reject("goal-has-open-tasks", "目标还有 " + open.length + " 项未完成任务，不能归档；请先完成或改归属（Nothing was written）", pre.path)
      next.archivedAt = cur.archivedAt ?? clock.at
    } else if (next.status === "已完成") {
      next.doneAt = cur.doneAt ?? clock.at
      next.archivedAt = null
    } else {
      next.doneAt = null
      next.archivedAt = null
    }
  }
  next.updatedAt = clock.at
  const actor = sessionIdOf(input.actor) ?? sessionIdOf(input.sessionId)
  const pending = []
  if (fieldChanged || note) pending.push({ type: "goal_updated", goalId: id, actor, note, title: next.title, description: next.description })
  if (statusChanged) pending.push({ type: "goal_status_changed", goalId: id, actor, statusBefore: cur.status, statusAfter: next.status, note })
  const file = nextFileOf(pre.file, { goals: pre.file.goals.map((g, i) => (i === idx ? next : g)), pending, at: clock.at })
  const done = commit(file, pre.path)
  return done.ok ? ok({ id, rev: file.rev, status: next.status, path: pre.path }) : done
}

// ————————————— FR-4 同源注入摘要（纯确定性 · 有界 · 空集不出段） —————————————

/**
 * 摘要默认字符预算（**批 43 / 台账 t-3 实测标定**；权威书写位 = 台账设计档 §十一 U-4）。
 * 四个真实样本实测（`renderTaskDigest`，2026-10-18）：**95 / 501 / 170 / 484** 字符 ——
 * 484 距 512 只差 28 字符，即 **512 已贴顶**（再加一条决策就触发截断），故预算定为 **768**
 * （留出「多 1–2 条决策 + 长中文标题」的可观测余量，且仍在千字符内）。
 * 计量口径 = **字符**（实现按 JS `String#length`，即 UTF-16 长度；**不是字节**）——若哪天有消费面按
 * 字节限，另开批（设计档 §九；768 字符 ≈ 1800 字节）。
 */
export const DIGEST_MAX_CHARS = 768
/** 活任务默认展示条数（Top-N；决策项**全列**——它们是用户最需要看见的）。 */
export const DIGEST_TOP_N = 5
/** 摘要首行标记（稳定可 grep）。 */
export const DIGEST_HEAD = "[thincoder 任务台账]"

const STATUS_TAG = (t) => (t.status === "卡住" && t.blockedBy ? t.status + "/" + (t.blockedBy === "external" ? "等外部" : "等自己动手") : t.status)

/**
 * **同源注入摘要**（FR-4；并入既有 `systemPrompt.context` 那一行——**不新开通道**）。
 * @pre 无
 * @post **纯确定性**：同 `view` + 同 `opts` ⇒ **逐字节相同**；禁时间戳 / 百分比 / 步数 / 随机
 * @post **全序**：排序键 = ① priority 降序 ② id 数值升序 ③ createdAt 升序（`readTasksView` 已排好）
 * @post 策略 = 决策项**全列** + 卡住**全列** + 活任务 Top-N + 完成只给计数
 *       ★ 2026-10-19 订正（批 43 代码评审 #6：描述面与实现一致）：原写「卡住 Top-N」，
 *       实现（`lib/tasks.mjs` 的 `for (const t of blocked)`）是**全列**，本行按实现改写。
 * @post **预算溢出 _或_ Top-N 截断** ⇒ 以 `…还有 N 项` 收尾（**有界，不是截断半句**）
 *       ★ 2026-10-19 订正（批 43）：原写只有「超预算」才收尾，而批 43 让 **Top-N 截断也走同一尾串**
 *       （分母 = 决策 + 卡住 + 全部活任务，见 `listable`）—— 这是本批的行为变更之一。
 * @post `view` 为空 / `opts.mode === "off"` ⇒ 返回**空串**（该段不出现）
 * @post 任何内部异常 ⇒ 空串（fail-open：注入面绝不影响回合）
 */
/** t-51：台账目标在注入/看板/侧栏摘要里的单行投影上限。 */
export const LEDGER_GOAL_TITLE_MAX_CHARS = 40
export const LEDGER_GOAL_LINE_MAX_CHARS = 220

const _ledgerGoalSingle = (s) => String(s ?? "").replace(/\s+/g, " ").trim()
const _ledgerGoalCut = (s, max) => { const t = String(s ?? ""); return t.length <= max ? t : t.slice(0, Math.max(0, max - 1)) + "…" }

/**
 * t-51：把工作台账里「进行中」的目标渲染成只读投影行（不写盘、不创建会话目标）。
 * 默认无进行中目标 ⇒ 空串（不占注入预算）；includeEmpty=true ⇒「工作台账目标：无进行中目标」。
 * 每个目标带 active 明细（在办 = 待办 + 已接手 + 在做）；只显示前 maxGoals 个（默认 2，按 updatedAt 降序）。
 * @param {object} view - readTasksView() 的返回（或同形对象：goals/tasks）
 */
export function renderLedgerGoalsLine(view, opts = {}) {
  const v = view && typeof view === "object" ? view : {}
  const allGoals = Array.isArray(v.goals) ? v.goals : []
  // t-55：给了 sessionId 时只投影本会话关联/创建的台账目标（避免跨会话把别人的最新目标排到前面，和会话执行目标对不上）；
  // 未传 sessionId 的旧调用/测试保持全量行为。
  const sid = sessionIdOf(opts && opts.sessionId)
  const goals = sid ? allGoals.filter((g) => g && (g.sessionId ? g.sessionId === sid : g.createdBy === sid)) : allGoals
  const active = goals.filter((g) => g && g.status === "进行中")
  if (active.length === 0) return opts && opts.includeEmpty ? "工作台账目标：无进行中目标" : ""
  const maxGoals = Number.isInteger(opts.maxGoals) && opts.maxGoals >= 1 ? opts.maxGoals : 2
  const sorted = active.slice().sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")) || String(a.id).localeCompare(String(b.id), "en", { numeric: true }))
  const tasks = Array.isArray(v.tasks) ? v.tasks : []
  const parts = []
  for (const g of sorted.slice(0, maxGoals)) {
    const title = _ledgerGoalCut(_ledgerGoalSingle(g.title), LEDGER_GOAL_TITLE_MAX_CHARS)
    const goalActive = tasks.filter((t) => t && t.goalId === g.id && t.kind === "work" && t.status !== "完成" && t.status !== "卡住")
    parts.push(String(g.id) + "「" + title + "」进行中 · " + formatActiveBreakdown(goalActive))
  }
  let line = "工作台账目标：" + parts.join("；")
  if (active.length > maxGoals) line += "；等共 " + active.length + " 个进行中"
  return _ledgerGoalCut(line, Number.isInteger(opts.maxLine) && opts.maxLine >= 20 ? opts.maxLine : LEDGER_GOAL_LINE_MAX_CHARS)
}

/**
 * t-51：会话目标（host create_goal 成功）→ 自动在台账建一条关联目标（幂等：sessionId+sessionGoalId）。
 * 只写台账，不碰宿主 goal 服务/判据；失败返回 {ok:false} 由调用方 fail-open（不阻断 create_goal）。
 * 说明优先放「会话目标的完成判据：<check>」；若疑似凭据被写门拒绝则退化为固定说明再试一次。
 */
export function ensureLedgerGoalForSessionGoal({ ws, sessionId, sessionGoalId, title, check } = {}) {
  const sid = sessionIdOf(sessionId)
  const gid = typeof sessionGoalId === "string" ? sessionGoalId.trim() : ""
  if (!sid || !gid) return { ok: false, code: "link-invalid", error: "sessionId 与 sessionGoalId 必须为非空字符串" }
  const rawTitle = _ledgerGoalSingle(title)
  if (!rawTitle) return { ok: false, code: "title-required", error: "会话目标缺少 objective，未自动建台账目标" }
  const titleText = _ledgerGoalCut(rawTitle, 200)
  const checkText = _ledgerGoalSingle(check)
  const fullDesc = checkText ? "会话目标的完成判据：" + _ledgerGoalCut(checkText, 500) : "由会话目标自动同步"
  let last = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const view = readTasksView(ws)
    if (view.malformed) return { ok: false, code: "ledger-malformed", rev: view.rev, error: view.trace || "台账畸形" }
    const existing = view.goals.find((g) => g && g.sessionGoalId === gid && g.sessionId === sid)
    if (existing) return { ok: true, existing: true, id: existing.id, rev: view.rev, status: existing.status }
    let r = applyGoalCreate(ws, { title: titleText, description: fullDesc, status: "进行中", source: "agent", expectedRev: view.rev, sessionId: sid, actor: sid, sessionGoalId: gid })
    if (!r.ok && r.code === "secret-suspected" && fullDesc !== "由会话目标自动同步") {
      const v2 = readTasksView(ws)
      if (v2.malformed) return { ok: false, code: "ledger-malformed", rev: v2.rev, error: v2.trace || "台账畸形" }
      r = applyGoalCreate(ws, { title: titleText, description: "由会话目标自动同步", status: "进行中", source: "agent", expectedRev: v2.rev, sessionId: sid, actor: sid, sessionGoalId: gid })
    }
    if (r.ok) return { ...r, existing: false }
    last = r
    if (r.code !== "rev-conflict") break
  }
  return last || { ok: false, code: "unknown", error: "自动建台账目标失败" }
}

// —— t-56：宿主会话目标状态 → 台账目标状态自动回写（完成/暂停/恢复；只更新已有链接目标，绝不新建）——
const HOST_PHASE_TO_LEDGER_STATUS = Object.freeze({
  active: "进行中", running: "进行中", in_progress: "进行中", "in-progress": "进行中",
  paused: "已暂停", pause: "已暂停",
  complete: "已完成", completed: "已完成",
  archived: "已归档", archive: "已归档",
})
/** 纯映射：宿主 goal phase（active/paused/blocked/complete/archived…）→ 台账 goal.status；不认识的 phase 返回 null（不写）。 */
export function ledgerStatusForHostPhase(rawPhase) {
  if (typeof rawPhase !== "string") return null
  return HOST_PHASE_TO_LEDGER_STATUS[rawPhase.trim().toLowerCase()] ?? null
}
/**
 * 把宿主目标状态同步到同一会话中 sessionGoalId 配对的已有台账目标。
 * @pre sessionId + sessionGoalId 非空；hostPhase 只映射 active/paused/complete/archived 族。
 * @post phase 不支持/无链接目标 ⇒ {ok:true,changed:false,skipped:true} 零写；状态已一致 ⇒ changed:false 零写（不增 rev）。
 * @post 状态变化经 applyGoalUpdate 唯一写门提交（goal_status_changed 事件 + rev 原子递增 + 合法性校验）。
 */
export function syncLedgerGoalStatusForHost({ ws, sessionId, sessionGoalId, hostPhase, now } = {}) {
  const sid = sessionIdOf(sessionId)
  const gid = typeof sessionGoalId === "string" ? sessionGoalId.trim() : ""
  if (!sid || !gid) return { ok: false, code: "sync-invalid", error: "sessionId 与 sessionGoalId 必须为非空字符串" }
  const target = ledgerStatusForHostPhase(hostPhase)
  if (!target) return { ok: true, changed: false, skipped: true, code: "phase-not-mapped", hostPhase: hostPhase ?? null }
  if (!ws) return { ok: false, code: "sync-no-workspace", error: "缺少工作区根，未同步" }
  for (let attempt = 0; attempt < 2; attempt++) {
    const view = readTasksView(ws)
    if (view.malformed) return { ok: false, code: "ledger-malformed", error: view.trace || "台账畸形" }
    const linked = view.goals.filter((g) => g && g.sessionGoalId === gid && (g.sessionId ? g.sessionId === sid : g.createdBy === sid))
    if (linked.length === 0) return { ok: true, changed: false, skipped: true, code: "goal-not-linked", hostPhase }
    const goal = linked.find((g) => g.status !== target)
    if (!goal) return { ok: true, changed: false, goalId: linked[0].id, status: target, rev: view.rev }
    const r = applyGoalUpdate(ws, {
      id: goal.id, patch: { status: target }, note: "自动同步宿主目标状态：" + String(hostPhase),
      expectedRev: view.rev, sessionId: sid, actor: sid, now,
    })
    if (r && r.ok === true) return { ok: true, changed: true, goalId: goal.id, from: goal.status, status: r.status, rev: r.rev }
    if (r && r.code === "rev-conflict" && attempt === 0) continue
    return { ok: false, code: r?.code ?? "unknown", error: r?.reason ?? "宿主目标状态同步失败", goalId: goal.id }
  }
  return { ok: false, code: "rev-conflict", error: "宿主目标状态同步冲突，已重试一次" }
}

/**
 * 把「在办」桶格式化为统一口径：在办 = 待办 + 已接手 + 在做（仅 kind=work、未完成且未卡住的任务）。
 * ★ 在办 ≠ 在做：「在做」只数 status === "在做"；明细必须从 active 数组按 status 派生，
 *   不得拿 counts.todo（含 kind=decision）或 counts.doing（把已接手+在做合并）直接当子项。
 * @param {object[]} tasks - active 桶（或同形行对象，必须带 status）
 * @returns {string} 例如「在办 8（待办 3·已接手 0·在做 5）」
 */
export function formatActiveBreakdown(tasks) {
  const arr = Array.isArray(tasks) ? tasks : []
  let todo = 0
  let claimed = 0
  let doing = 0
  for (const t of arr) {
    if (!t || typeof t !== "object") continue
    if (t.status === "待办") todo += 1
    else if (t.status === "已接手") claimed += 1
    else if (t.status === "在做") doing += 1
  }
  const other = arr.length - todo - claimed - doing
  return "在办 " + arr.length + "（待办 " + todo + "·已接手 " + claimed + "·在做 " + doing
    + (other > 0 ? "·其他 " + other : "") + "）"
}

export function renderTaskDigest(view, opts) {
  try {
    const o = opts && typeof opts === "object" ? opts : {}
    if (o.mode === "off") return ""
    const maxChars = Number.isInteger(o.maxChars) && o.maxChars >= 80 ? o.maxChars : DIGEST_MAX_CHARS
    const topN = Number.isInteger(o.topN) && o.topN >= 0 ? o.topN : DIGEST_TOP_N
    const v = view && typeof view === "object" ? view : null
    if (!v || !Array.isArray(v.tasks) || v.tasks.length === 0) return ""

    const decisions = Array.isArray(v.decisions) ? v.decisions : []
    const blocked = Array.isArray(v.blocked) ? v.blocked : []
    const active = Array.isArray(v.active) ? v.active : []
    const done = Array.isArray(v.done) ? v.done : []

    const head = DIGEST_HEAD + " rev=" + String(v.rev ?? 0)
      + "｜待你决策 " + decisions.length
      + "·" + formatActiveBreakdown(active)
      + "·卡住 " + blocked.length
      + "·完成 " + done.length
    const safeHead = "…还有 N 项" // 尾部预留（N 占位，定型时再替换）

    // 候选行（**顺序即优先级**：决策 → 卡住 → 活任务），每行自带 id 与状态 ⇒ 腿 T-4b 可逐条比对
    const candidates = []
    for (const t of decisions) candidates.push({ id: t.id, line: "◆ " + t.id + "[" + STATUS_TAG(t) + "] " + oneLine(t.title) })
    for (const t of blocked) candidates.push({ id: t.id, line: "▲ " + t.id + "[" + STATUS_TAG(t) + "] " + oneLine(t.title) + (t.blockedReason ? "（" + oneLine(t.blockedReason) + "）" : "") })
    for (const t of active.slice(0, topN)) candidates.push({ id: t.id, line: "■ " + t.id + "[" + STATUS_TAG(t) + "] " + oneLine(t.title) })

    const lines = []
    const listed = new Set()
    // ★ 2026-10-17 **交付评审 #2 修**：原先「…还有 N 项」拿**全账本**当分母（`v.tasks.length`），
    //   而 `done` 永远不会进 candidates（策略 = 完成只给计数，首行已报「完成 N」）⇒
    //   **同一批完成项被二次报成"还有"**（极端例：全完成的账本会输出「完成 3 …还有 3 项」）。
    //   ⇒ 分母只数「**可列出**」的三种桶（完成项不在其中，天然不被计入）。
    // ★ 2026-10-19 **批 43 / 台账 t-3（FR-2 / D-3）**：分母再改为**全部**活任务（`active.length`），
    //   不是 Top-N 裁剪后的 `candidates.length` —— 旧口径里 `active.slice(0, topN)` 已经先把多的砍掉，
    //   于是 Top-N 之外的活任务**静默消失**（30 条活任务只列 5 条、不报「…还有 25 项」）。
    //   三个桶在 `readTasksView` 里**互斥**（决策 / 卡住(work) / 活任务(work)，见该函数 docstring），
    //   不会重复计数；已列出数照旧用 `listed.size` ⇒ Top-N 截断与预算截断走**同一个** `pending > 0` 分支。
    const listable = decisions.length + blocked.length + active.length
    for (const c of candidates) {
      const pending = listable - (listed.size + 1)
      const tail = pending > 0 ? "\n…还有 " + pending + " 项" : ""
      const attempt = head + "\n" + [...lines, c.line].join("\n") + tail
      if (attempt.length <= maxChars) {
        lines.push(c.line)
        listed.add(c.id)
      } else {
        break
      }
    }
    // 预算兜底：连首行都放不下（极端：maxChars 很小 / 标题极长）⇒ 只留首行与尾行，必要时安全截断
    if (lines.length === 0) {
      const pending = listable
      const tail = pending > 0 ? "…还有 " + pending + " 项" : ""
      const attempt = head + (tail === "" ? "" : "\n" + tail)
      if (attempt.length <= maxChars) return attempt
      // ★ 评审 #2 第二处：尾行实际长度随 N 的位数变（`…还有 3 项` 6 字符 vs `…还有 10 项` 7 字符），
      //   原先按 7 字符固定预留 ⇒ 两位数时可能超出预算 1 字符。改为**按实际尾行长度**预留。
      const reserve = tail === "" ? 0 : tail.length + 1
      return cutText(head, Math.max(0, maxChars - reserve)) + (tail === "" ? "" : "\n" + tail)
    }
    const rest = listable - listed.size
    const tail = rest > 0 ? ["…还有 " + rest + " 项"] : []
    return [head, ...lines, ...tail].join("\n")
  } catch {
    return "" // fail-open：摘要面任何异常都不贡献上下文
  }
}

/** 单行化（摘要是单行一条；换行/多余空白折叠，防把结构撑坏）。 */
function oneLine(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim()
}

/**
 * 按 **码点** 截断并加省略号（与批 34 的 `cut` 同口径：JS 的 `slice` 是 UTF-16 单元语义，
 * 直接切会把代理对切成半个字符）。
 */
function cutText(t, n) {
  const s = String(t ?? "")
  if (n <= 0) return ""
  const chars = Array.from(s)
  if (chars.length <= n) return s
  return chars.slice(0, Math.max(0, n - 1)).join("") + "…"
}

// ————————————— 台账配置解析（ledger.mode / 文档路径清单 / 话术模板） —————————————
//
// 配置面落点（实施第一步实测，见交付报告）：本仓配置读写集中在 **`lib/config-store.mjs`**
// （`loadUserConfig` / `mergeGlobalConfig` 白名单 / `saveUserConfig`）与 **`lib/index.mjs`**
// （`validateGlobalUserConfig` 的 PUT 校验 + `makeApiHandler` 路由）。解析链（含默认值与归一化）
// 归本模块 —— 它是台账域的一部分，三面（看板 / 工具 / 注入）共用同一份归一结果。

/** `ledger.mode` 闭集（需求-D7 / FR-9）：默认 `standalone`。 */
export const LEDGER_MODES = Object.freeze(["off", "standalone"])
/**
 * 结构化文档路径清单上限（防把整仓 md 都塞进来当看板数据源）。
 * ★ **安全型扩张**（设计档 §十四 / §九 均未写它，由实施期定死）⇒ **已登记**设计档 **§15.2**
 *   （行内带 file:line 与理由，as-of 2026-10-17）。语义**两面不同朝向**：
 *   · 读面 `resolveLedgerConfig` ⇒ 超限**截断**到上限（fail-open，看板照常出）；
 *   · 写面 `isValidDocPathList`（配置 PUT 的校验器，见 `lib/index.mjs`）⇒ 超限**拒**（fail-closed）。
 */
export const MAX_DOC_PATHS = 8
/** 默认复制话术模板（需求-D10：默认带「说人话大白话，说清楚前因后果，给建议」，且**可配置**）。 */
export const DEFAULT_COPY_TEMPLATE = "说人话大白话，说清楚前因后果，给建议。"

/** `ledger.mode` 合法性。 */
export function isValidLedgerMode(v) {
  return typeof v === "string" && LEDGER_MODES.includes(v)
}

/** 复制话术模板合法性（非空字符串且长度有界）。 */
export function isValidCopyTemplate(v) {
  return typeof v === "string" && v.trim() !== "" && v.length <= 500
}

/**
 * 结构化文档路径清单合法性（字符串数组、每项非空、**去重后** ≤ MAX_DOC_PATHS）。
 * @pre  `v` 任意值 —— 本函数是**纯函数、不抛**（非数组 ⇒ false；非字符串元素 ⇒ false；
 *       **不做 ToPrimitive 强转** ⇒ `Object.create(null)` 这类无原型值同样只是 false）
 * @post 判上限读的是 **trim + 去重后**的条数（批 42 ④）：重复项不再吃配额，
 *       但上限**没有放宽**（9 个互异项仍拒）
 * @post 去重与逐项判据都跑在 `Array.from(v)` 的**稠密副本**上（批 42 修复轮 3）：`Array(9)` 这类
 *       **稀疏数组**不得因 `map`/`every` 跳过空洞而绕过上限（空洞 ⇒ `undefined` ⇒ 逐项判 false）
 * @post 取字符串值**只对字符串**做 `trim()`（批 42 修复轮 3）：非字符串元素一律落 `null` 再滤掉 ——
 *       `String()` 那一步会抛（无 ToPrimitive 的对象），与上面的「不抛」后置冲突
 * @post 强转后的值**只用于算去重**（非字符串元素不得变成合法项 —— 合法性仍要求每一项**本身**是非空字符串）
 */
export function isValidDocPathList(v) {
  if (!Array.isArray(v)) return false
  // ★ 批 42 修复轮 3 —— 两条 🔵 是**同一片代码的两个洞**：
  //   ① 稀疏数组：`v.map(...)` 与 `v.every(...)` 都**跳过空洞** ⇒ `Array(9)` / `Array(100)` 会得到
  //      「0 个互异项 + 真空真」⇒ 旧写法返回 true，上限被整个绕过。⇒ 先 `Array.from(v)` **稠密化**
  //      （空洞变 `undefined`），去重与逐项判据都只读这份副本（`list`）。
  //   ② 不可强转的值：`String(p)` 对**无 ToPrimitive** 的对象（`Object.create(null)`）抛 `TypeError`，
  //      推翻本函数「纯函数、不抛」的后置。⇒ 只对**字符串**取值（其余落 `null` 再滤掉）。
  const list = Array.from(v)
  const uniq = [...new Set(list.map((p) => (typeof p === "string" ? p.trim() : null)).filter((s) => s !== null && s !== ""))]
  if (uniq.length > MAX_DOC_PATHS) return false
  return list.every((p) => typeof p === "string" && p.trim() !== "")
}

/**
 * 归一 `ledger` 配置（**三面共用的唯一解析点**）。
 * @post 恒返回 `{mode, docPaths, copyTemplate}`：非法值一律**回落默认**（读面 fail-open；
 *       写面（PUT）另有严格校验，不依赖本函数的宽容）
 */
export function resolveLedgerConfig(rawGlobal) {
  const g = rawGlobal && typeof rawGlobal === "object" && !Array.isArray(rawGlobal) ? rawGlobal : {}
  const raw = g.ledger && typeof g.ledger === "object" && !Array.isArray(g.ledger) ? g.ledger : {}
  const mode = isValidLedgerMode(raw.mode) ? raw.mode : "standalone"
  // ★ 批 44（台账 t-8）FR-4：**先去重、再截断**（设计档 docs/2026-10-19-t8-docpaths-mirror-design.md §六）。
  //   旧形态「先 slice 后（根本没有）去重」在「9 项含 1 重复」时会截掉第 8 条**唯一**路径；
  //   去重与写面 `isValidDocPathList` 同口径（非空字符串 · trim · 保序去重），重复项不吃配额。
  const docPaths = Array.isArray(raw.docPaths)
    ? Array.from(new Set(
      raw.docPaths.filter((p) => typeof p === "string" && p.trim() !== "").map((p) => p.trim()),
    )).slice(0, MAX_DOC_PATHS)
    : []
  const copyTemplate = isValidCopyTemplate(raw.copyTemplate) ? raw.copyTemplate.trim() : DEFAULT_COPY_TEMPLATE
  return { mode, docPaths, copyTemplate }
}

// ————————————— FR-8 结构化文档只读源（`parseChecklistDoc`） —————————————
//
// 设计档 §六：**列数 < 4 ∨ 无状态列 ⇒ 返回 `null`**（不猜、不部分解析）——靠猜列名解析自由文本
// 必然产出假读数（设计-D10）。本函数**只读**：不写回、不改文档、不缓存。
// 状态枚举只认设计档钉死的那五个（大小写不敏感）：TODO / DOING / BLOCKED / PASS / FAIL。
// 「验收五件齐没齐」是**存在性判读**：某件的列存在且该行该格非空 ⇒ 该件齐（缺列或缺格 ⇒ 不齐）。

/** 状态枚举（设计档 §六钉死的五个；大小写不敏感）。 */
export const CHECK_STATUSES = Object.freeze(["TODO", "DOING", "BLOCKED", "PASS", "FAIL"])
/** 验收五件的键（命令 / 预期 / 实际 / 证据 / 基线身份）。 */
export const CHECK_PIECES = Object.freeze(["command", "expected", "actual", "evidence", "baseline"])

/** 表头归一（去装饰字符与空白；只看列名本身）。 */
const headerNorm = (s) => String(s ?? "").replace(/[*`\s]/g, "").trim()
/** 状态列候选（**先精确后包含**：精确匹配能躲开「根因状态（含证据）」这类复合列名）。 */
const STATUS_EXACT = /^(状态|status|state)$/i
const STATUS_LOOSE = /(状态|status)/i
/** 五件的列名前缀表（`证据` 能配 `证据（必填）`，但配不上 `根因状态（含证据）`）。 */
const PIECE_HEADERS = Object.freeze({
  command: ["命令", "command", "check", "自检"],
  expected: ["预期", "expected"],
  actual: ["实际", "actual"],
  evidence: ["证据", "evidence"],
  baseline: ["基线", "baseline"],
})

/** 一行的单元格切分（`| a | b |` ⇒ `["a","b"]`）。 */
const cellsOf = (line) => String(line).trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())
/** 分隔线（`|---|---|` / `|:--|--:|`）。 */
const isSeparator = (line) => /^\|[\s:|-]+\|$/.test(String(line).trim())

/**
 * 解析「验收表」式的结构化文档（FR-8 / US-10）。
 * @pre  `text` = 整份文档文本（只读）
 * @post 找到**第一张**满足「≥4 列 ∧ 含状态列」的表格 ⇒ 返回
 *       `{ columns, rows, counts, tableIndex }`；**没有任何一张满足 ⇒ 返回 `null`**（不猜、不部分解析）
 * @post 每行：`{ id, title, status, rawStatus, cells, pieces }`——`status` 只取那五个枚举之一，
 *       其它一律 `null`（诚实：不认识的写法**不猜**），`pieces` = 五件的存在性判读
 * @post **不可写**：本函数不产生任何副作用（零写盘、零缓存）
 */
export function parseChecklistDoc(text) {
  const src = typeof text === "string" ? text : ""
  if (src === "") return null
  const lines = src.split(/\r?\n/)
  let block = []
  const blocks = []
  for (const line of lines) {
    if (String(line).trim().startsWith("|")) block.push(line)
    else if (block.length > 0) { blocks.push(block); block = [] }
  }
  if (block.length > 0) blocks.push(block)

  for (let bi = 0; bi < blocks.length; bi++) {
    const rows = blocks[bi]
    if (rows.length < 2) continue
    const columns = cellsOf(rows[0])
    if (columns.length < 4) continue
    if (!isSeparator(rows[1])) continue
    let si = columns.findIndex((c) => STATUS_EXACT.test(headerNorm(c)))
    if (si < 0) si = columns.findIndex((c) => STATUS_LOOSE.test(headerNorm(c)))
    if (si < 0) continue // 没有可识别的状态列 ⇒ 这张表不算（继续找下一张；全都不算 ⇒ null）
    const pieceCols = {}
    for (const key of CHECK_PIECES) {
      const keys = PIECE_HEADERS[key]
      pieceCols[key] = columns.findIndex((c) => {
        const h = headerNorm(c).toLowerCase()
        return keys.some((k) => h.startsWith(k.toLowerCase()))
      })
    }
    const counts = { TODO: 0, DOING: 0, BLOCKED: 0, PASS: 0, FAIL: 0, UNKNOWN: 0, total: 0 }
    const outRows = []
    for (const raw of rows.slice(2)) {
      const cells = cellsOf(raw)
      if (cells.every((c) => c === "")) continue
      const rawStatus = cells[si] ?? ""
      // 单元格式：去装饰字符（`*` / 反引号）后取**首个词**，大写后比对枚举。
      // 认不出来 ⇒ `status = null` + `counts.UNKNOWN`（**不猜**：长句状态列如实记为未识别）。
      const token = rawStatus.replace(/[*`]/g, "").trim().split(/\s+/)[0]?.toUpperCase() ?? ""
      const status = CHECK_STATUSES.includes(token) ? token : null
      counts[status ?? "UNKNOWN"]++
      counts.total++
      const pieces = {}
      for (const key of CHECK_PIECES) {
        const idx = pieceCols[key]
        const cell = idx >= 0 ? (cells[idx] ?? "") : ""
        pieces[key] = idx >= 0 && cell.replace(/[*`\s]/g, "") !== "" && !/^[-—]+$/.test(cell.replace(/[*`\s]/g, ""))
      }
      outRows.push({
        id: cells[0] ?? "",
        title: cells[1] ?? "",
        status,
        rawStatus,
        cells,
        pieces,
        piecesComplete: CHECK_PIECES.every((k) => pieces[k]),
      })
    }
    return { columns, rows: outRows, counts, tableIndex: bi, statusColumn: si }
  }
  return null
}
