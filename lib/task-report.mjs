// task-report.mjs — 工作台账 v3 · FR-2/FR-3 报告纯函数叶子（设计档 §4.4 / D5）。
// 零 IO / 零网络 / 零 LLM / 不写 view；同一输入 + now ⇒ 逐字稳定输出。
// 时间窗按本机本地时区自然日/周（周一至周日）/自定义本地日界闭开区间 [from 00:00, to 次日 00:00)。
import { foldWorkSessions, toMs } from "./task-progress.mjs"

const pad2 = (n) => String(n).padStart(2, "0")
const dateKey = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate())

function parseLocalDate(v, fallbackMs) {
  if (v === undefined || v === null || v === "") return new Date(fallbackMs)
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? new Date(v.getFullYear(), v.getMonth(), v.getDate()) : null
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null
    const d = new Date(v)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
  }
  if (typeof v === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim())
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]) - 1, da = Number(m[3])
      const d = new Date(y, mo, da)
      if (d.getFullYear() === y && d.getMonth() === mo && d.getDate() === da) return d
      return null
    }
    const ms = Date.parse(v)
    if (Number.isFinite(ms)) { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()) }
    return null
  }
  return null
}

/**
 * 计算报告时间窗（本地自然日/自然周/自定义日区间）。
 * @returns {{ok:true,period:string,startMs:number,endMs:number,startIso:string,endIso:string,from:string,to:string,label:string}|{ok:false,error:string}}
 */
export function reportRange(period, anchor, now, from, to) {
  const nowMs = Number.isFinite(toMs(now)) ? toMs(now) : Date.now()
  const p = typeof period === "string" && period.trim() !== "" ? period.trim() : "day"
  if (p !== "day" && p !== "week" && p !== "custom") return { ok: false, error: "period 必须是 day|week|custom" }
  if (p === "day" || p === "week") {
    const a = parseLocalDate(anchor, nowMs)
    if (a === null) return { ok: false, error: "anchor 日期非法（需要 YYYY-MM-DD）" }
    let start
    if (p === "day") start = new Date(a.getFullYear(), a.getMonth(), a.getDate())
    else {
      const dow = (a.getDay() + 6) % 7 // 周一 = 0
      start = new Date(a.getFullYear(), a.getMonth(), a.getDate() - dow)
    }
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (p === "day" ? 1 : 7))
    const startMs = start.getTime(), endMs = end.getTime()
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)
    return {
      ok: true, period: p, startMs, endMs, startIso: start.toISOString(), endIso: end.toISOString(),
      from: dateKey(start), to: dateKey(last), label: p === "day" ? "日报" : "周报",
    }
  }
  const f = parseLocalDate(from, NaN)
  const t = parseLocalDate(to, NaN)
  if (!f || !t) return { ok: false, error: "custom 需要合法的 from / to（YYYY-MM-DD）" }
  const start = new Date(f.getFullYear(), f.getMonth(), f.getDate())
  const end = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)
  if (end.getTime() <= start.getTime()) return { ok: false, error: "from 不能晚于 to" }
  return {
    ok: true, period: "custom", startMs: start.getTime(), endMs: end.getTime(), startIso: start.toISOString(), endIso: end.toISOString(),
    from: dateKey(start), to: dateKey(t), label: "自定义报告",
  }
}

/** 毫秒 → 紧凑时长文本（稳定、非负）。 */
export function formatDuration(ms) {
  let n = Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0
  if (n < 1000) return n + "ms"
  const totalSec = Math.floor(n / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) return h + "h " + m + "m"
  if (m > 0) return m + "m"
  return s + "s"
}

function pctText(p) {
  return p && Number.isFinite(p.percent) ? p.percent + "%" : "尚无任务"
}

/**
 * 按需报告（纯函数）：事件 + 工作段 + 当前任务/目标状态确定性聚合。
 * @param {{view:object, events?:Array, period?:string, anchor?:string, from?:string, to?:string, now?:any}} input
 */
export function buildTaskReport(input = {}) {
  const view = input && input.view && typeof input.view === "object" ? input.view : {}
  // 读面降级透传（P1 评审 #2）：读面 fail-open 时 malformed/trace 必须进报告结果与 Markdown，
  // 否则「条目被丢弃的畸形账本」会渲染成一份看起来正常的空/少活动报告。纯只读，零写入。
  const degraded = {
    malformed: view.malformed === true,
    trace: view.trace === undefined ? null : view.trace,
  }
  const period = input.period ?? "day"
  const nowRaw = input.now
  const nowMs = Number.isFinite(toMs(nowRaw)) ? toMs(nowRaw) : Date.now()
  const range = reportRange(period, input.anchor, nowRaw, input.from, input.to)
  const emptySections = { completed: [], progressed: [], blocked: [], decisions: [], activity: [], next: [] }
  if (!range.ok) {
    return {
      ok: false, error: range.error,
      degraded,
      range: { period, from: null, to: null, startMs: null, endMs: null },
      summary: { completedCount: 0, progressedCount: 0, blockedCount: 0, decisionCount: 0, effectiveMs: 0 },
      goals: [], sections: emptySections, markdown: "",
    }
  }
  const tasks = Array.isArray(view.tasks) ? view.tasks.filter((t) => t && typeof t === "object") : []
  const goals = Array.isArray(view.goals) ? view.goals.filter((g) => g && typeof g === "object") : []
  const allEvents = Array.isArray(input.events) ? input.events : Array.isArray(view.events) ? view.events : []
  const taskById = new Map(tasks.map((t) => [t.id, t]))
  const goalById = new Map(goals.map((g) => [g.id, g]))
  const titleOfTask = (id) => taskById.get(id)?.title ?? String(id ?? "（未知任务）")
  const titleOfGoal = (id) => goalById.get(id)?.title ?? (id ? String(id) : null)
  const inRange = (at) => { const ms = toMs(at); return Number.isFinite(ms) && ms >= range.startMs && ms < range.endMs }
  const events = allEvents.filter((ev) => ev && typeof ev === "object" && inRange(ev.at))
  const sortedEvents = events.slice().sort((a, b) => toMs(a.at) - toMs(b.at) || String(a.id).localeCompare(String(b.id)))

  // —— 完成 ——
  const completed = []
  const completedTaskIds = new Set()
  for (const ev of sortedEvents) {
    if (ev.type === "task_status_changed" && ev.statusAfter === "完成") {
      completed.push({
        eventId: ev.id, taskId: ev.taskId, title: titleOfTask(ev.taskId), goalId: ev.goalId ?? null,
        goalTitle: titleOfGoal(ev.goalId), at: ev.at, evidence: ev.evidence ?? "", inferred: false,
      })
      if (ev.taskId) completedTaskIds.add(ev.taskId)
    }
  }
  // 旧账本推断：无完成事件但 doneAt 落在时间窗内（只读、标 inferred，不写回）
  for (const t of tasks) {
    if (t.status === "完成" && !completedTaskIds.has(t.id) && inRange(t.doneAt)) {
      completed.push({
        eventId: null, taskId: t.id, title: t.title, goalId: t.goalId ?? null, goalTitle: titleOfGoal(t.goalId),
        at: t.doneAt, evidence: t.evidence ?? "", inferred: true,
      })
    }
  }
  completed.sort((a, b) => toMs(b.at) - toMs(a.at))

  // —— 有进展（按任务合并首末进度变化与备注）——
  const progressedMap = new Map()
  for (const ev of sortedEvents) {
    if (ev.type !== "task_progress") continue
    const key = ev.taskId ?? "?"
    let item = progressedMap.get(key)
    if (!item) {
      item = {
        taskId: ev.taskId, title: titleOfTask(ev.taskId), goalId: ev.goalId ?? null, goalTitle: titleOfGoal(ev.goalId),
        before: ev.progressBefore ?? null, after: ev.progressAfter ?? null, notes: [], count: 0, at: ev.at,
      }
      progressedMap.set(key, item)
    }
    if (item.before === null || item.before === undefined) item.before = ev.progressBefore ?? null
    item.after = ev.progressAfter ?? item.after
    if (typeof ev.note === "string" && ev.note.trim() !== "") item.notes.push(ev.note.trim())
    item.count += 1
    item.at = ev.at
  }
  const progressed = [...progressedMap.values()]

  // —— 卡住 · 待决策 ——
  const blocked = []
  const seenBlocked = new Set()
  for (const ev of sortedEvents) {
    if (ev.type === "task_status_changed" && ev.statusAfter === "卡住") {
      blocked.push({
        eventId: ev.id, taskId: ev.taskId, title: titleOfTask(ev.taskId), goalId: ev.goalId ?? null,
        goalTitle: titleOfGoal(ev.goalId), at: ev.at, reason: ev.reason ?? "", blockedBy: ev.blockedBy ?? null, current: false, inferred: false,
      })
      if (ev.taskId) seenBlocked.add(ev.taskId)
    }
  }
  for (const t of tasks) {
    if (t.kind === "work" && t.status === "卡住" && !seenBlocked.has(t.id)) {
      blocked.push({
        eventId: null, taskId: t.id, title: t.title, goalId: t.goalId ?? null, goalTitle: titleOfGoal(t.goalId),
        at: t.updatedAt ?? t.createdAt ?? null, reason: t.blockedReason ?? "", blockedBy: t.blockedBy ?? null, current: true, inferred: false,
      })
    }
  }
  const decisions = []
  for (const t of tasks) {
    if (t.kind === "decision" && t.status !== "完成") {
      decisions.push({
        taskId: t.id, title: t.title, status: t.status, goalId: t.goalId ?? null, goalTitle: titleOfGoal(t.goalId),
        check: t.check ?? "", why: t.why ?? null, blockedReason: t.blockedReason ?? null,
        decisionsText: t.kind === "decision" ? (t.check ?? "") : "",
      })
    }
  }

  // —— 关键活动（其余事件 + 旧记录推断）——
  const activity = []
  const hadCreated = new Set()
  for (const ev of sortedEvents) {
    if (ev.type === "task_created" && ev.taskId) hadCreated.add(ev.taskId)
    if (ev.type === "task_status_changed" && (ev.statusAfter === "完成" || ev.statusAfter === "卡住")) continue
    if (ev.type === "task_progress") {
      activity.push({
        id: ev.id, at: ev.at, type: ev.type, actor: ev.actor ?? null, taskId: ev.taskId ?? null, goalId: ev.goalId ?? null,
        title: ev.taskId ? titleOfTask(ev.taskId) : (ev.goalId ? titleOfGoal(ev.goalId) : null), goalTitle: titleOfGoal(ev.goalId),
        note: ev.note ?? null, statusBefore: ev.statusBefore ?? null, statusAfter: ev.statusAfter ?? null,
        progressBefore: ev.progressBefore ?? null, progressAfter: ev.progressAfter ?? null, inferred: false,
      })
      continue
    }
    activity.push({
      id: ev.id, at: ev.at, type: ev.type, actor: ev.actor ?? null, taskId: ev.taskId ?? null, goalId: ev.goalId ?? null,
      title: ev.taskId ? titleOfTask(ev.taskId) : (ev.goalId ? titleOfGoal(ev.goalId) : null), goalTitle: titleOfGoal(ev.goalId),
      note: ev.note ?? null, statusBefore: ev.statusBefore ?? null, statusAfter: ev.statusAfter ?? null,
      evidence: ev.evidence ?? null, reason: ev.reason ?? null, durationMs: ev.durationMs ?? null, workId: ev.workId ?? null,
      inferred: false,
    })
  }
  for (const t of tasks) {
    if (hadCreated.has(t.id)) continue
    if (inRange(t.createdAt)) {
      activity.push({
        id: null, at: t.createdAt, type: "task_created", actor: t.createdBy ?? null, taskId: t.id, goalId: t.goalId ?? null,
        title: t.title, goalTitle: titleOfGoal(t.goalId), note: null, inferred: true,
      })
    }
  }
  activity.sort((a, b) => toMs(b.at) - toMs(a.at))

  // —— 下一步：仍未完成的任务，按最近活动倒序（updatedAt 与全部事件的 taskId 最新时刻取较大者）——
  // 同刻以 goalId、taskId 作确定性次序；无任何时间戳的旧任务排在最后。
  const latestEventAtByTask = new Map()
  for (const ev of allEvents) {
    if (!ev || typeof ev !== "object" || !ev.taskId) continue
    const ms = toMs(ev.at)
    if (!Number.isFinite(ms)) continue
    const prev = latestEventAtByTask.get(ev.taskId)
    if (prev === undefined || ms > prev) latestEventAtByTask.set(ev.taskId, ms)
  }
  const next = tasks.filter((t) => t.status !== "完成").map((t) => {
    const updatedMs = toMs(t.updatedAt)
    const eventMs = latestEventAtByTask.get(t.id)
    const lastMs = Math.max(Number.isFinite(updatedMs) ? updatedMs : -Infinity, eventMs === undefined ? -Infinity : eventMs)
    return {
      taskId: t.id, title: t.title, status: t.status, kind: t.kind, goalId: t.goalId ?? null, goalTitle: titleOfGoal(t.goalId),
      percent: Number.isFinite(t.percent) ? t.percent : (t.derived?.percent ?? 0),
      blockedReason: t.blockedReason ?? null,
      updatedAt: t.updatedAt ?? null,
      lastActivityAt: Number.isFinite(lastMs) ? new Date(lastMs).toISOString() : null,
      lastActivityMs: Number.isFinite(lastMs) ? lastMs : null,
    }
  })
  next.sort((a, b) => {
    const am = a.lastActivityMs ?? -Infinity
    const bm = b.lastActivityMs ?? -Infinity
    if (am !== bm) return bm - am
    const ag = String(a.goalId ?? "")
    const bg = String(b.goalId ?? "")
    if (ag !== bg) return ag < bg ? -1 : ag > bg ? 1 : 0
    return a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0
  })
  for (const n of next) delete n.lastActivityMs

  // —— 有效工时：工作段与时间窗交集（跨午夜自然按窗口切分）——
  const taskIds = new Set()
  for (const ev of allEvents) if (ev && ev.type === "work_started" && ev.taskId) taskIds.add(ev.taskId)
  for (const t of tasks) taskIds.add(t.id)
  let effectiveMs = 0
  const effectiveByTask = new Map()
  for (const taskId of taskIds) {
    const folded = foldWorkSessions(allEvents, taskId)
    let ms = 0
    for (const s of folded.sessions) {
      const sStart = s.startedAtMs
      const sEnd = s.open ? nowMs : (Number.isFinite(s.stoppedAtMs) ? s.stoppedAtMs : sStart + (Number.isFinite(s.durationMs) ? s.durationMs : 0))
      const lo = Math.max(range.startMs, sStart)
      const hi = Math.min(range.endMs, sEnd)
      if (hi > lo) ms += hi - lo
    }
    ms = Math.max(0, Math.round(ms))
    if (ms > 0) effectiveByTask.set(taskId, ms)
    effectiveMs += ms
  }

  // —— 按目标汇总 ——
  // 本期进度对比（D5「按目标汇总进度变化」）：只聚合时间窗内的 task_progress 事件；
  // 每个任务取首个有效 progressBefore 为 before、末个有效 progressAfter 为 after，再按目标合计里程碑。
  // delta = 合计比例（done/total）之差 × 100，四舍五入为百分点；无相关事件 ⇒ before/after/delta=null。
  const validProgress = (p) => p && typeof p === "object" && Number.isFinite(p.done) && Number.isFinite(p.total) && p.total > 0
  const periodProgressByGoal = new Map()
  for (const ev of sortedEvents) {
    if (ev.type !== "task_progress") continue
    const goalId = ev.goalId ?? taskById.get(ev.taskId)?.goalId ?? null
    if (!goalId) continue
    let bucket = periodProgressByGoal.get(goalId)
    if (!bucket) { bucket = new Map(); periodProgressByGoal.set(goalId, bucket) }
    const key = ev.taskId ?? "?"
    let item = bucket.get(key)
    if (!item) { item = { before: null, after: null, count: 0 }; bucket.set(key, item) }
    if (item.before === null && validProgress(ev.progressBefore)) item.before = { done: ev.progressBefore.done, total: ev.progressBefore.total }
    if (validProgress(ev.progressAfter)) item.after = { done: ev.progressAfter.done, total: ev.progressAfter.total }
    item.count += 1
  }
  const periodProgressOf = (goalId) => {
    const bucket = periodProgressByGoal.get(goalId)
    if (!bucket || bucket.size === 0) return { count: 0, tasks: 0, before: null, after: null, delta: null }
    let count = 0
    let beforeDone = 0, beforeTotal = 0, afterDone = 0, afterTotal = 0
    let beforeOk = true, afterOk = true
    for (const item of bucket.values()) {
      count += item.count
      if (item.before === null || item.after === null) {
        beforeOk = false
        afterOk = false
        continue
      }
      beforeDone += item.before.done; beforeTotal += item.before.total
      afterDone += item.after.done; afterTotal += item.after.total
    }
    const before = beforeOk && beforeTotal > 0 ? { done: beforeDone, total: beforeTotal } : null
    const after = afterOk && afterTotal > 0 ? { done: afterDone, total: afterTotal } : null
    const delta = before && after ? Math.round((after.done / after.total - before.done / before.total) * 100) : null
    return { count, tasks: bucket.size, before, after, delta }
  }
  const goalSummaries = goals.map((g) => ({
    id: g.id, title: g.title, status: g.status,
    percent: g.progress?.percent ?? null,
    doneTasks: g.progress?.doneTasks ?? 0, totalTasks: g.progress?.totalTasks ?? 0,
    wallSpanMs: g.wallSpanMs ?? 0, effectiveMsTotal: g.effectiveMsTotal ?? 0,
    periodProgress: periodProgressOf(g.id),
  }))

  const report = {
    ok: true,
    degraded,
    range: {
      period: range.period, label: range.label, from: range.from, to: range.to,
      startMs: range.startMs, endMs: range.endMs, startIso: range.startIso, endIso: range.endIso,
    },
    summary: {
      completedCount: completed.length, progressedCount: progressed.length,
      blockedCount: blocked.length, decisionCount: decisions.length, effectiveMs,
    },
    goals: goalSummaries,
    sections: { completed, progressed, blocked, decisions, activity, next },
  }
  report.markdown = renderReportMarkdown(report)
  return report
}

/** 渲染稳定 Markdown（纯字符串；空段写「（无）」；不编造活动）。 */
export function renderReportMarkdown(report) {
  const r = report && typeof report === "object" ? report : {}
  if (r.ok === false) return ""
  const range = r.range ?? {}
  const s = r.summary ?? {}
  const sec = r.sections ?? {}
  const lines = []
  lines.push("# 工作" + (range.label ?? "报告") + "（" + (range.from ?? "?") + " ~ " + (range.to ?? "?") + "）")
  lines.push("")
  const degraded = r.degraded && typeof r.degraded === "object" ? r.degraded : null
  if (degraded && degraded.malformed === true) {
    lines.push("> ⚠ 台账读取降级（畸形）：报告仅基于可解析的部分，可能缺失部分任务或事件；写面已 fail-closed。" + (degraded.trace ? "痕迹：" + String(degraded.trace).replace(/\s+/g, " ") : ""))
    lines.push("")
  }
  lines.push("- 完成：" + (s.completedCount ?? 0))
  lines.push("- 有进展：" + (s.progressedCount ?? 0))
  lines.push("- 卡住：" + (s.blockedCount ?? 0))
  lines.push("- 待决策：" + (s.decisionCount ?? 0))
  lines.push("- 有效工时：" + formatDuration(s.effectiveMs ?? 0))
  lines.push("")
  lines.push("## 完成了")
  const completed = Array.isArray(sec.completed) ? sec.completed : []
  if (completed.length === 0) lines.push("（无）")
  for (const c of completed) {
    const goal = c.goalTitle ? "〔" + c.goalTitle + "〕" : ""
    lines.push("- " + goal + c.taskId + " " + c.title + (c.inferred ? "（旧记录·推断）" : "") + (c.evidence ? " — 凭据：" + String(c.evidence).replace(/\s+/g, " ") : ""))
  }
  lines.push("")
  lines.push("## 有进展")
  const progressed = Array.isArray(sec.progressed) ? sec.progressed : []
  if (progressed.length === 0) lines.push("（无）")
  for (const p of progressed) {
    const goal = p.goalTitle ? "〔" + p.goalTitle + "〕" : ""
    const a = p.before ? p.before.done + "/" + p.before.total : "?"
    const b = p.after ? p.after.done + "/" + p.after.total : "?"
    lines.push("- " + goal + p.taskId + " " + p.title + "：" + a + " → " + b + "（" + p.count + " 次记录）" + (p.notes.length ? " — " + p.notes.join("；") : ""))
  }
  lines.push("")
  lines.push("## 卡住 · 待决策")
  const blocked = Array.isArray(sec.blocked) ? sec.blocked : []
  const decisions = Array.isArray(sec.decisions) ? sec.decisions : []
  if (blocked.length === 0 && decisions.length === 0) lines.push("（无）")
  for (const b of blocked) {
    lines.push("- 卡住 " + b.taskId + " " + b.title + (b.reason ? "：" + b.reason : "") + (b.blockedBy ? "（" + (b.blockedBy === "external" ? "等外部" : "等自己动手") + "）" : "") + (b.current ? "（当前仍卡住）" : ""))
  }
  for (const d of decisions) {
    lines.push("- 待决策 " + d.taskId + " " + d.title + "（" + d.status + "）" + (d.decisionsText ? "：" + d.decisionsText : ""))
  }
  lines.push("")
  lines.push("## 下一步")
  const next = Array.isArray(sec.next) ? sec.next : []
  if (next.length === 0) lines.push("（无）")
  for (const n of next) {
    const goal = n.goalTitle ? "〔" + n.goalTitle + "〕" : ""
    lines.push("- " + goal + n.taskId + " " + n.title + "（" + n.status + "，" + (n.percent ?? 0) + "%）" + (n.blockedReason ? " — 卡在：" + n.blockedReason : ""))
  }
  lines.push("")
  lines.push("## 按目标汇总")
  const goals = Array.isArray(r.goals) ? r.goals : []
  if (goals.length === 0) lines.push("（无目标）")
  for (const g of goals) {
    lines.push("- " + g.title + "（" + g.status + "）：进度 " + pctText({ percent: g.percent }) + "，" + g.doneTasks + "/" + g.totalTasks + " 项完成；挂钟跨度 " + formatDuration(g.wallSpanMs) + "；有效工时合计 " + formatDuration(g.effectiveMsTotal) + "（并行任务各自计，可能重叠）" + goalPeriodProgressText(g.periodProgress))
  }
  lines.push("")
  lines.push("## 关键活动")
  const activity = Array.isArray(sec.activity) ? sec.activity : []
  if (activity.length === 0) lines.push("（无）")
  for (const a of activity) {
    lines.push("- " + String(a.at ?? "") + " " + a.type + " " + (a.taskId ?? a.goalId ?? "") + (a.title ? " " + a.title : "") + (a.inferred ? "（旧记录·推断）" : "") + (a.note ? " — " + a.note : "") + (Number.isFinite(a.durationMs) ? "（" + formatDuration(a.durationMs) + "）" : ""))
  }
  lines.push("")
  lines.push("> 事实由台账事件即时计算，不存文件；模型可读取同源事实来写总结；导出后无后台任务。")
  return lines.join("\n")
}

/** 目标本期进度对比的稳定文本尾注（无本期进度记录 ⇒ 空串；Markdown 与测试共用同一口径）。 */
function goalPeriodProgressText(pp) {
  if (!pp || typeof pp !== "object" || !(pp.count > 0)) return ""
  if (pp.before && pp.after && Number.isFinite(pp.delta)) {
    const sign = pp.delta > 0 ? "+" : ""
    return "；本期进展 " + pp.before.done + "/" + pp.before.total + " → " + pp.after.done + "/" + pp.after.total
      + "（" + sign + pp.delta + " 个百分点，" + pp.count + " 次记录）"
  }
  return "；本期进展记录 " + pp.count + " 次"
}
