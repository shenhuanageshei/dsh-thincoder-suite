// task-reminder.mjs — 2026-12-16 设计 v2.1 · D-A6/FR-A3 的 24 步停滞提醒状态机（零本地依赖叶子）
//
// 仅进程内状态：WeakMap<Agent, tracker> 由 lib/index.mjs 持有；本档是纯函数/小状态，不读写盘、
// 不依赖 index / runtime-injection / lore-hint，也不含任何宿主注册/投影符号（T-15 / ps7 静态面）。

/** 阈值固定 24 步（首版不新增配置项）。 */
export const REMINDER_STALE_THRESHOLD = 24

/** 创建主代理的提醒计数状态（只由 pre-step 为真实 Agent 按需创建）。 */
export function createTracker() {
  return { lastTurn: null, lastStep: null, stale: 0 }
}

/**
 * 记录一个已接受的模型步（pre-step 在 await next() 且 decision.kind === "enter" 后调用）。
 * 连续相同的 (turn, step) 只计一次（重试/重评估不重复累计）；每次新对子 stale++；跨 turn 不清零。
 * @param {{lastTurn: any, lastStep: any, stale: number}} state
 * @param {{turn?: any, step?: any}} [at]
 * @returns {typeof state}
 */
export function noteStep(state, at = {}) {
  if (!state || typeof state !== "object") return state
  const turn = at && typeof at === "object" ? at.turn : undefined
  const step = at && typeof at === "object" ? at.step : undefined
  if (state.lastTurn !== turn || state.lastStep !== step) {
    state.lastTurn = turn
    state.lastStep = step
    const prev = Number.isFinite(state.stale) ? state.stale : 0
    state.stale = prev + 1
  }
  return state
}

/**
 * 确认成功的台账写入（仅四个写工具 r.ok === true 的 onCommitted 回调）⇒ stale 归零。
 * 不改 lastTurn / lastStep：同一 (turn,step) 的重复 pre-step 仍按去重处理。
 * @param {{stale: number}} state
 * @returns {typeof state}
 */
export function noteCommitted(state) {
  if (!state || typeof state !== "object") return state
  state.stale = 0
  return state
}

/**
 * 是否应追加 24 步提醒。
 * 条件：stale ≥ 24 ∧ hasOpenTasks（严格派生式布尔）∧ 主代理 ∧ ledger.mode ≠ off ∧ Timeline 工具不可见。
 * @param {{state?: object, hasOpenTasks?: boolean, ledgerOff?: boolean, isMain?: boolean, timelineVisible?: boolean}} [opts]
 * @returns {boolean}
 */
export function shouldRemind(opts = {}) {
  const o = opts && typeof opts === "object" ? opts : {}
  const state = o.state
  if (!state || typeof state !== "object") return false
  const stale = Number.isFinite(state.stale) ? state.stale : 0
  return stale >= REMINDER_STALE_THRESHOLD
    && o.hasOpenTasks === true
    && o.isMain === true
    && o.ledgerOff !== true
    && o.timelineVisible !== true
}

/**
 * 固定提醒文案（不含 stale 数值/计数，不随步数变化；不写「一定存在未落账进展」断言）。
 * 长度必须 ≤ runtime-injection 的 TASK_REMINDER_MAX_CHARS（由测试锁上限）。
 * @returns {string}
 */
export function reminderText() {
  return "[thincoder 任务台账提醒] 已连续多步未确认写入任务台账。请先 task_list 核对：若有新的完成、阻塞、决策、接手或交接等持久进展，请用 task_update / task_done / task_add / task_claim 记录；若没有变化，无需空写。完成答复前先核对台账。"
}
