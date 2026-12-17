// task-progress.mjs — 工作台账 v3 · FR-1 纯派生叶子（设计档 docs/2026-12-17-task-ledger-v3-workbench-design.md §4.1 / D2 / D4）。
// 零 IO / 零本地依赖 / 不抛：进度汇总、双时钟（挂钟与工作段折叠）都只吃入参。
// 工作段不是落盘字段（不得建 task.workLog）：只由 events 里的 work_started / work_stopped 折叠。

export function toMs(v) {
  if (v === null || v === undefined) return NaN
  if (v instanceof Date) return v.getTime()
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN
  if (typeof v === "string") return Date.parse(v)
  return NaN
}

function nowMsOf(now) {
  const ms = toMs(now)
  return Number.isFinite(ms) ? ms : Date.now()
}

function weightOf(t) {
  const w = t && typeof t === "object" ? t.weight : undefined
  return Number.isFinite(w) && w > 0 ? w : 1
}

function progressOf(task) {
  const p = task && typeof task === "object" ? task.progress : undefined
  const done = p && Number.isFinite(p.done) ? p.done : 0
  const total = p && Number.isFinite(p.total) ? p.total : 1
  return { done, total }
}

/** 叶子自身进度比例（完成 ⇒ 1；缺省/非法 ⇒ 0）。父任务不在此函数内汇总。 */
export function leafRatio(task) {
  if (!task || typeof task !== "object") return 0
  if (task.status === "完成") return 1
  const p = task.progress
  if (!p || typeof p !== "object") return 0
  if (!Number.isFinite(p.done) || !Number.isFinite(p.total) || p.total <= 0) return 0
  return Math.max(0, Math.min(1, p.done / p.total))
}

/**
 * 任务递归加权汇总。
 * @returns {{ratio:number,done:number,total:number,percent:number,hasChildren:boolean,invalid:boolean}}
 * 环/自环/深度 >64/缺失任务 ⇒ invalid:true ratio:0 percent:0（读面绝不栈溢出）。
 * 非完成项封顶 99%；状态完成或全部后代完成 ⇒ 100%。
 */
export function rollupTaskProgress(taskId, tasks, seen = new Set(), depth = 0) {
  const invalid = { ratio: 0, done: 0, total: 0, percent: 0, hasChildren: false, invalid: true, completed: false }
  try {
    const list = Array.isArray(tasks) ? tasks : []
    if (!taskId || seen instanceof Set && seen.has(taskId) || depth > 64) return invalid
    const task = list.find((t) => t && t.id === taskId)
    if (!task) return invalid
    const nextSeen = new Set(seen instanceof Set ? seen : [])
    nextSeen.add(taskId)
    // 不自排除：自环（parentId === 自身）会把自己当子节点递归一次，随即被上面的
    // `seen.has(taskId)` 守卫判 invalid —— 旧实现排除自身会让自环任务落到叶子分支算出 50%。
    const children = list.filter((t) => t && t.parentId === taskId)
    if (children.length > 0) {
      let sumW = 0
      let sumR = 0
      let done = 0
      let total = 0
      let anyInvalid = false
      let allChildrenDone = true
      for (const c of children) {
        const r = rollupTaskProgress(c.id, list, nextSeen, depth + 1)
        if (r.invalid) anyInvalid = true
        const w = weightOf(c)
        sumW += w
        sumR += w * (Number.isFinite(r.ratio) ? r.ratio : 0)
        done += Number.isFinite(r.done) ? r.done : 0
        total += Number.isFinite(r.total) ? r.total : 0
        // 完成只认显式 completed（状态完成或全部后代完成），不把 ratio===1 当成完成：
        // 未完成任务 done===total 时 ratio 可以是 1，但显示仍须封顶 99%。
        if (!r.completed || r.invalid) allChildrenDone = false
      }
      if (anyInvalid) return { ratio: 0, done, total, percent: 0, hasChildren: true, invalid: true, completed: false }
      const ratio = task.status === "完成" ? 1 : sumW > 0 ? Math.max(0, Math.min(1, sumR / sumW)) : 0
      const completed = task.status === "完成" || allChildrenDone
      const percent = completed ? 100 : Math.min(99, Math.round(ratio * 100))
      return { ratio: completed ? 1 : ratio, done, total, percent, hasChildren: true, invalid: false, completed }
    }
    const completed = task.status === "完成"
    const ratio = completed ? 1 : leafRatio(task)
    const p = progressOf(task)
    const percent = completed ? 100 : Math.min(99, Math.max(0, Math.round(ratio * 100)))
    return { ratio, done: p.done, total: p.total, percent, hasChildren: false, invalid: false, completed }
  } catch {
    return invalid
  }
}

/**
 * 目标进度：根任务（parentId 为空）按权重加权平均；空目标 percent:null（不是 0% 假进度）。
 * @returns {{ratio:number,percent:number|null,done:number,total:number,doneTasks:number,totalTasks:number,hasTasks:boolean,invalid:boolean}}
 */
export function rollupGoalProgress(goalId, tasks) {
  const empty = { ratio: 0, percent: null, done: 0, total: 0, doneTasks: 0, totalTasks: 0, hasTasks: false, invalid: false, completed: false }
  try {
    if (!goalId) return empty
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === "object") : []
    if (list.length === 0) return empty
    const goalTasks = list.filter((t) => t.goalId === goalId)
    const roots = goalTasks.filter((t) => !t.parentId)
    const doneTasks = goalTasks.filter((t) => t.status === "完成").length
    const totalTasks = goalTasks.length
    if (roots.length === 0) return { ...empty, doneTasks, totalTasks }
    let sumW = 0
    let sumR = 0
    let done = 0
    let total = 0
    let anyInvalid = false
    let allDone = true
    for (const root of roots) {
      const r = rollupTaskProgress(root.id, list, new Set(), 0)
      if (r.invalid) anyInvalid = true
      const w = weightOf(root)
      sumW += w
      sumR += w * (Number.isFinite(r.ratio) ? r.ratio : 0)
      done += Number.isFinite(r.done) ? r.done : 0
      total += Number.isFinite(r.total) ? r.total : 0
      if (!r.completed || r.invalid) allDone = false
    }
    if (anyInvalid) return { ratio: 0, percent: 0, done, total, doneTasks, totalTasks, hasTasks: true, invalid: true, completed: false }
    const ratio = sumW > 0 ? Math.max(0, Math.min(1, sumR / sumW)) : 0
    const completed = allDone
    const percent = completed ? 100 : Math.min(99, Math.round(ratio * 100))
    return { ratio: completed ? 1 : ratio, percent, done, total, doneTasks, totalTasks, hasTasks: true, invalid: false, completed }
  } catch {
    return { ...empty, invalid: true, percent: 0 }
  }
}

/** 挂钟时长：startedAt → doneAt（完成）或 now；缺 startedAt ⇒ 0；时钟回拨钳到 0。 */
export function wallMsOf(task, now) {
  try {
    if (!task || typeof task !== "object") return 0
    const start = toMs(task.startedAt)
    if (!Number.isFinite(start)) return 0
    let end = nowMsOf(now)
    if (task.status === "完成") {
      const done = toMs(task.doneAt)
      if (Number.isFinite(done)) end = done
    }
    return Math.max(0, end - start)
  } catch { return 0 }
}

/**
 * 从事件流折叠某任务的工作段（只认 work_started / work_stopped；不读任何落盘 workLog）。
 * @returns {{sessions:Array<{workId:string,startedAt:string,startedAtMs:number,stoppedAt:string|null,stoppedAtMs:number|null,durationMs:number|null,reason:string|null,open:boolean}>,open:object|null,openWorkId:string|null,closedMs:number}}
 */
export function foldWorkSessions(events, taskId) {
  const out = { sessions: [], open: null, openWorkId: null, closedMs: 0 }
  try {
    if (!Array.isArray(events) || !taskId) return out
    for (const ev of events) {
      if (!ev || typeof ev !== "object") continue
      if (ev.taskId !== taskId) continue
      if (ev.type === "work_started") {
        if (out.open) continue // 同一任务同一时刻最多一个打开段
        const atMs = toMs(ev.at)
        const startMs = Number.isFinite(atMs) ? atMs : nowMsOf(undefined)
        const workId = typeof ev.workId === "string" && ev.workId ? ev.workId : "w-" + out.sessions.length
        const s = {
          workId, startedAt: typeof ev.at === "string" ? ev.at : new Date(startMs).toISOString(),
          startedAtMs: startMs, stoppedAt: null, stoppedAtMs: null, durationMs: null, reason: null, open: true,
        }
        out.sessions.push(s)
        out.open = s
        out.openWorkId = workId
      } else if (ev.type === "work_stopped") {
        if (!out.open) continue
        if (typeof ev.workId === "string" && ev.workId && out.open.workId !== ev.workId) continue
        const stopMs = toMs(ev.at)
        const stoppedMs = Number.isFinite(stopMs) ? stopMs : out.open.startedAtMs
        let dur = Number.isFinite(ev.durationMs) && ev.durationMs >= 0 ? ev.durationMs : Math.max(0, stoppedMs - out.open.startedAtMs)
        if (!Number.isFinite(dur) || dur < 0) dur = 0
        out.open.stoppedAt = typeof ev.at === "string" ? ev.at : new Date(stoppedMs).toISOString()
        out.open.stoppedAtMs = stoppedMs
        out.open.durationMs = dur
        out.open.reason = typeof ev.reason === "string" ? ev.reason : null
        out.open.open = false
        out.closedMs += dur
        out.open = null
        out.openWorkId = null
      }
    }
    return out
  } catch {
    return out
  }
}

/** 有效工时：已闭合段 durationMs 之和 + 当前打开段（now - startedAt），恒 ≥0。 */
export function effectiveMsOf(events, taskId, now) {
  try {
    const folded = foldWorkSessions(events, taskId)
    let total = folded.closedMs
    if (folded.open) {
      const nowMs = nowMsOf(now)
      total += Math.max(0, nowMs - folded.open.startedAtMs)
    }
    return Number.isFinite(total) && total > 0 ? Math.round(total) : 0
  } catch { return 0 }
}

/** 目标挂钟跨度：目标下任务最早 startedAt → 最晚 doneAt 或 now（跨度，不求和）。 */
export function goalWallSpanMs(goalId, tasks, now) {
  try {
    if (!goalId || !Array.isArray(tasks)) return 0
    const list = tasks.filter((t) => t && typeof t === "object" && t.goalId === goalId)
    const started = list.map((t) => ({ t, s: toMs(t.startedAt) })).filter((x) => Number.isFinite(x.s))
    if (started.length === 0) return 0
    const nowMs = nowMsOf(now)
    const start = Math.min(...started.map((x) => x.s))
    let end = nowMs
    const openEnded = list.some((t) => {
      const s = toMs(t.startedAt)
      return Number.isFinite(s) && (t.status !== "完成" || !Number.isFinite(toMs(t.doneAt)))
    })
    if (!openEnded) {
      const dones = list.map((t) => toMs(t.doneAt)).filter((x) => Number.isFinite(x))
      if (dones.length > 0) end = Math.max(...dones)
    }
    return Math.max(0, Math.round(end - start))
  } catch { return 0 }
}
