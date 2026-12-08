// planning-card.mjs — 批 52「工程模式台账绑定 + 规划便签」的**便签构造器**（v1：同步纯函数）。
//
// 设计档 docs/2026-12-07-engineering-ledger-planning-design.md §2.2 / §4.1（§13 复评修订覆盖前述冲突句）；
// 需求档 docs/2026-12-07-engineering-ledger-planning-requirements.md §七（会话作用域 / 团队黑板边界）。
//
// 三条结构性纪律：
//   ① **单一来源**：唯一输入 = `readTasksView(ws)` 的返回（台账是**唯一**计划源）。本模块**不读盘**、
//      **不读**团队黑板 `team/<队名>/tasks.md`（那是另一套账——设计 §13#14 明令不读、不混、不同步）；
//      归属判据**复用** `tasks.mjs` 的 `isOwnedBy` / `isClaimableBy`，**不写第二份谓词**；
//   ② **有界**：最少 4 行、最多 8 行、总字符 ≤ 1200；必需行（当前 / 下一步 / 卡住或待决策 / 完成线）
//      **永不丢**；超限只丢可选行，丢行次序 = 7 → 6 → 5（台账计数 → 别做 → 待接手）；
//      `check` ≤ 140 字符、标题 ≤ 80 字符（超限加 `…`）；
//   ③ **纯函数**：同入参 ⇒ 逐字同输出；不改入参、不写盘、不调模型。`planningCall` 是 **v2 缝**，
//      v1 **永不调用**（T52-11 以 spy 钉 0 次；v2 才在开关下调用——设计 §3 / §13#6）。
//
// ★ 会话作用域（设计 §13#14）：当前 / 下一步 / 完成线**只看本会话 owner** 的条目；
//   其他会话（含无归属）的未完成条目只进「待接手」——**只列，不 claim**（构造便签 = 零写入）。
//   决策项（`kind=decision`）是**工作区级**，可列进「卡住/待决策」。
//   ★ 当前项多条时：台账**没有 claim 时间戳**（只有 createdAt/doneAt），无法派生「最近 claim」
//   ⇒ 确定性兜底 = **id 升序**取第一条（设计 §13#8；将来补 claim timestamp 再改口径）。
// ★ 只有 decision、没有 active（设计 §6 / §14#2）：当前行如实写「没有在做任务」，而「下一步」写
//   「先处理待决策项或登记新任务」——**不写「没有待办」**（决策项就是待办面的真相）。
// ★ 已有「待办」、只是没有在做（设计 §17#8）：当前行**点名该 id + 合法两跳**（已接手 → 在做），
//   **不写**泛泛的「先 task_add」；连待办都没有才提示登记（软门文案同一口径）。
import { isClaimableBy, isOwnedBy, taskNumber } from "./tasks.mjs"
// 批 50（FR-2 / D2）：占位 check 与硬闸文案的**单一口径**住工具面模块（设计档 §十一 受影响文件表）；
// 本档只消费常量，不写第二份字面（否则「全等比较」的判据会分裂成两份）。
import {
  ENG_PLACEHOLDER_CHECK, ENG_GATE_NO_DOING_TEXT, engGatePlaceholderText, engGateReadFailedText,
} from "./tool-tasks.mjs"

/** 必需行的**下限**（设计 §13#3：1–4 必需行永不丢 ⇒ 任何输入下都至少 4 行）。 */
export const PLANNING_CARD_MIN_LINES = 4
/** 硬上限（4–8 行；本实现最长为 4 必需 + 3 可选 = 7 行，仍满足 ≤ 8）。 */
export const PLANNING_CARD_MAX_LINES = 8
/** 硬上限（字符口径 = JS `String#length`，与台账摘要 / 注入行预算同口径）。 */
export const PLANNING_CARD_MAX_CHARS = 1200
/** 标题截断上限（超限加 `…`）。 */
export const PLANNING_CARD_TITLE_MAX = 80
/** `check` 截断上限（超限加 `…`）。 */
export const PLANNING_CARD_CHECK_MAX = 140
/** 便签首行标记（**只**出现在第 1 行；标准模式「不含任何 `[规划]` 行」即以此判据）。 */
export const PLANNING_CARD_HEAD = "[规划]"
/** 单行列表最多列出的条目数（超出的只报条数——有界，不是截断半句；设计 §14#8）。 */
export const PLANNING_CARD_LIST_MAX = 3
/** 无 active、但有决策项时的「下一步」文案（设计 §6 / §14#2：此处**不写**「没有待办」）。 */
const DECISION_ONLY_NEXT = "先处理待决策项或登记新任务"
/**
 * eng_coder **软门**警告（设计 §2.4 逐字）——**本会话没有待办可转**时的通用文案。
 * 追加在回执**末尾**：不拒绝、不改 stages、不改授权语义。
 * ★ 本会话已有「待办」时不回这条：`planningGateWarning` 改用下面的 `pendingGuidance()` 点名 id
 *   与合法两跳（§17#8）。
 */
export const PLANNING_GATE_WARNING = "⚠️ 当前没有“在做”的台账任务（或缺 check）——先 task_add/task_update 登记再派"

/**
 * 已有「待办」时的合法入口（设计 §17#8）：**不得**泛泛提示 task_add —— 台账五态里
 * 待办 → 在做 只能两跳（`ALLOWED_MIGRATIONS` 的 待办 → 已接手 → 在做）。
 * 软门与便签「当前」行共用**同一句**，不写第二份口径。
 */
const pendingGuidance = (id) => String(id) + " 已是待办：先 task_done to=\"已接手\"，再 task_done to=\"在做\""

/** 单行化（便签是逐行结构；换行/多余空白折叠，防把结构撑坏）。 */
const oneLine = (v) => String(v ?? "").replace(/\s+/g, " ").trim()

/** 按**码点**截断并加 `…`（与台账 `cutText` 同口径：`slice` 是 UTF-16 单元语义，会切半个代理对）。 */
function cutChars(text, max) {
  const chars = Array.from(String(text ?? ""))
  if (max <= 0) return ""
  if (chars.length <= max) return chars.join("")
  return chars.slice(0, max - 1).join("") + "…"
}

/** 只留对象条目（畸形读数一律丢；本函数不抛）。 */
const objectList = (v) => (Array.isArray(v) ? v.filter((t) => t && typeof t === "object") : [])

/** 确定性全序：id 数值升序（同号再按字符串）——不读任何时间戳。 */
function byIdAsc(a, b) {
  const na = taskNumber(a.id)
  const nb = taskNumber(b.id)
  if (na !== nb) return na - nb
  const ia = String(a.id ?? "")
  const ib = String(b.id ?? "")
  return ia < ib ? -1 : ia > ib ? 1 : 0
}

/** 条目引用：`<id> <标题≤80>`（当前 / 下一步行共用）。 */
const refOf = (t) => String(t.id ?? "") + " " + cutChars(oneLine(t.title), PLANNING_CARD_TITLE_MAX)

/** 列表单元格：`<id>（<label>）<标题≤80>`，超出 `PLANNING_CARD_LIST_MAX` 报条数。 */
function listText(items) {
  const shown = items.slice(0, PLANNING_CARD_LIST_MAX)
  const rest = items.length - shown.length
  const parts = shown.map((it) => String(it.t.id ?? "") + "（" + it.label + "）"
    + cutChars(oneLine(it.t.title), PLANNING_CARD_TITLE_MAX))
  return parts.join("；") + (rest > 0 ? "；…还有 " + rest + " 项" : "")
}

/**
 * 4 行兜底（畸形 / 空台账 / 读面降级**共用**一份文案——设计 §4.1 / §6）。
 * 变异自证：把「没有在做任务」那句删掉 ⇒ T52-4 / T52-5 当场红。
 */
function fallbackCard() {
  return [
    PLANNING_CARD_HEAD + " 没有在做任务——先 task_add 登记并写 check",
    "下一步：没有待办",
    "卡住/待决策：无",
    "完成线：未写 check（先补）",
  ].join("\n")
}

/** 4 个必需行的段头（逐行兜底时**永不切掉**它；与 lib/index.mjs 的 PLANNING_CARD_LABELS 同口径）。 */
const REQUIRED_LABELS = ["完成线：", "卡住/待决策：", "下一步：", PLANNING_CARD_HEAD + " "]

/** 认出一行自带的必需段头长度（认不出 ⇒ 0，按普通行处理）。 */
function requiredLabelLen(line) {
  for (const label of REQUIRED_LABELS) if (line.startsWith(label)) return label.length
  return 0
}

/**
 * 逐行兜底（设计 §17#6）：必需行合计仍超 `max` 时，**按行**把每行裁到「段头 + …」/「段头」，
 * **绝不做整串码点截断**（整串切会把「完成线：」从中间切断）。
 * 触发面：正常输入（标题 ≤80 / check ≤140 / 列表 ≤3 项 ⇒ 4 条必需行约 ≤620 字符）永不触发；
 * 读面只校验 id 形态 `t-\d+`（不封长度）⇒ 被篡改的台账里可能出现超长 id，此时走本兜底。
 */
function fitRequiredLines(lines, max) {
  const join = () => lines.join("\n")
  if (join().length <= max) return join()
  for (let i = lines.length - 1; i >= 0; i--) {
    const excess = join().length - max
    if (excess <= 0) break
    const labelLen = requiredLabelLen(lines[i])
    const target = Math.max(labelLen + 1, lines[i].length - excess)
    if (target < lines[i].length) lines[i] = cutChars(lines[i], target)
  }
  if (join().length <= max) return join()
  for (const withEllipsis of [true, false]) {
    const floors = lines.map((line) => {
      const labelLen = requiredLabelLen(line)
      if (labelLen === 0) return ""
      return withEllipsis ? cutChars(line, labelLen + 1) : line.slice(0, labelLen)
    })
    const out = floors.join("\n")
    if (out.length <= max) return out
  }
  return "" // 连 4 个段头都放不下（max < 22；本函数只被 buildPlanningCard 以 1200 调用 ⇒ 不可达）
}

/**
 * 「别做」行（可选 6）：**只有 signal 存在且有来源**时才出（设计 §13#5：无来源 ⇒ 省略该行，不造数）。
 * - `lastReview === "FAIL"` ⇒ 固定写「先处理评审未闭合项」；
 * - `lastReview === "PASS"` ⇒ **省略**（不写无信息句）；
 * - `lastDelivery ∈ {failed, unclosed}` ⇒ 提示先收口上一次交付（成功交付不出行）。
 * ★ **v1 只启用 `lastReview`**（唯一有已证实来源的字段：会话状态 `lastAdvisorOutput`，设计 §14#5）。
 *   `lastDelivery` / `errors` / `compaction` / `interval` 属 **v2**：v1 不传 ⇒ 该分支不可达，
 *   **保留为 v2 缝、不声称有源**（不写第二套口径 —— §14#5）。
 */
function noDoLine(signal) {
  const s = signal && typeof signal === "object" ? signal : null
  if (!s) return null
  if (s.lastReview === "FAIL") return "别做：先处理评审未闭合项"
  if (s.lastDelivery === "failed" || s.lastDelivery === "unclosed") return "别做：先收口上一次交付（验收未闭合）"
  return null
}

/** 本会话 owner 的活任务（`view.active` 已按「kind=work ∧ status ∈ {待办,已接手,在做}」分区）。 */
function ownActive(view, sessionId) {
  return objectList(view?.active).filter((t) => isOwnedBy(t, sessionId)).sort(byIdAsc)
}

/**
 * 便签**「当前」行**的判定（US-2 / §13#8）：本会话「在做 / 已接手」的第一条（id 升序；无 ⇒ `null`）。
 * ★ 两个面口径不同（§16#1）：**便签行**可显示 在做/已接手；**软门**只认 在做（见 `inProgressOf`）。
 */
function currentOf(ownList) {
  return ownList.find((t) => t.status === "在做" || t.status === "已接手") ?? null
}

/**
 * **软门**判据（US-3 / §2.4 / §16#1）：只认「在做」。
 * 「已接手」是便签当前行的合法显示态，但**不**满足派活前的软门（提示词 MUST「在做」）。
 */
function inProgressOf(ownList) {
  return ownList.find((t) => t.status === "在做") ?? null
}

/**
 * `check` 是否**写实**（批 50 / FR-2 · D2 的判据本体，便签「完成线」与软门与硬闸**三面共用**）。
 * 写实 = 字符串 ∧ trim 后非空 ∧ **不全等**于占位常量（§七：占位按全等判，不靠包含——用户自己写的
 * check 里出现同样字样时不得被误判）。
 */
function hasRealCheck(t) {
  const c = t && typeof t === "object" ? t.check : null
  if (typeof c !== "string") return false
  const s = c.trim()
  return s !== "" && s !== ENG_PLACEHOLDER_CHECK
}

/**
 * **FR-2 派发硬闸**（批 50 · 设计档 docs/2026-12-08-eng-discipline-design.md §四 D2 / §六 伪代码）。
 *
 * @pre  `tasks` = 本会话条目（`lib/tasks.mjs` 的 `listBySession` 结果；读面抛错时调用方传 null +
 *       `ledgerError` —— 闸门不自己读盘，保持可单测）
 * @post **作用域**：`engineering !== true` ⇒ 返回 `null`（放行）。工程模式关闭时**不拦**——
 *       否则会误伤标准模式的 `eng_coder` 用法（§四 D2 明文，锚 AG-10 的变异方向之一）
 * @post 台账读失败（`ledgerError` 非空）⇒ **fail-closed 拒发**（无法证明有在做 ⇒ 不派，§六 伪代码）
 * @post 判据两条**缺一即拒**：① 本会话存在「在做」条目；② **任一**该条 `check` 写实
 *       ★ 「任一」而非「最近更新」（§六 评审 #13：按最近更新会误拒）——台账 schema 没有 updatedAt，
 *       也不需要它
 * @post 拒绝 ⇒ 返回**可执行指引**文本（task_add / task_update / task_done 两跳）；放行 ⇒ `null`
 * @post 纯函数：不读盘、不写盘、不抛（畸形条目按「不写实」处理 —— 与 fail-closed 同向）
 */
export function engDispatchGate({ engineering, tasks = null, ledgerError = null } = {}) {
  if (engineering !== true) return null
  if (typeof ledgerError === "string" && ledgerError.trim() !== "") {
    return engGateReadFailedText(ledgerError.trim())
  }
  const list = objectList(tasks)
  const doing = list.filter((t) => t.status === "在做")
  if (doing.length === 0) return ENG_GATE_NO_DOING_TEXT
  if (doing.some((t) => hasRealCheck(t))) return null
  // 多条在做 ⇒ 文案自带条数（§四 D2 末条 / §九 边界「多条在做」）
  return engGatePlaceholderText(doing.length)
}

/** 本会话第一个「待办」（id 升序；无 ⇒ null）——便签与软门两条文案的**同一判据**（设计 §17#8）。 */
function pendingOf(ownList) {
  return ownList.find((t) => t.status === "待办") ?? null
}

/**
 * **便签构造器**（v1）。
 * @param {object} opts
 *   - `tasksView` = `readTasksView(ws)` 的返回（畸形 / 空 ⇒ 4 行兜底，**不抛**）
 *   - `sessionId` = 当前会话 id（作用域键；缺 ⇒ 当前/下一步为空、「待接手」不列）
 *   - `signal` = `{ lastReview?: "PASS"|"FAIL", lastDelivery?: "failed"|"unclosed" }`（可空）
 *   - `planningCall` = **v2 缝**（async；v1 永不调用）
 * @returns {string} 4–8 行、≤1200 字符的便签文本（**纯函数**：零 IO / 零模型 / 零状态变更）
 * @post 行数 ∈ [4, 8]（实测最长 7）；字符数 ≤ 1200；必需 4 行**永不丢**；
 *       必需行字符不够时**截断 check / 标题**，绝不丢行（设计 §13#3/#4）；
 *       末级兜底为**逐行**截断（4 个段头必活），绝不做整串码点截断（§17#6）
 * @post 同 `tasksView` + 同 `sessionId` + 同 `signal` ⇒ **逐字节相同**（无时间戳 / 无随机 / 无计数推测）
 * @post **判空按桶**（§15#5）：`tasks` / `active` / `blocked` / `decisions` 全空才走 4 行兜底；
 *       部分视图（tasks 空而某桶非空）照常渲染该桶，**不得**被兜底吞掉
 */
export function buildPlanningCard({ tasksView, sessionId, signal = null, planningCall = null } = {}) {
  // ★ v1 **不调用** `planningCall`（v2 缝：async 调用必须在渲染路径外预计算并缓存，见设计 §13#6）。
  void planningCall
  try {
    const view = tasksView && typeof tasksView === "object" ? tasksView : null
    if (!view) return fallbackCard()
    // ★ §15#5：判空**按桶**——只有 `tasks` / `active` / `blocked` / `decisions` **全空**才是空台账
    //   ⇒ 4 行兜底；**部分视图**（如只带 active / blocked / decisions 的投影）照常渲染，
    //   不被兜底吞掉。真实读面 `readTasksView` 的四桶互斥穷尽 ⇒ 此处与「tasks 为空」等价，
    //   差别只在调用方传入的部分视图（这正是评审抓到的缺陷面）。
    if (objectList(view.tasks).length === 0 && objectList(view.active).length === 0
      && objectList(view.blocked).length === 0 && objectList(view.decisions).length === 0) {
      return fallbackCard()
    }

    const ownList = ownActive(view, sessionId)
    const cur = currentOf(ownList)
    const next = pendingOf(ownList)
    const ownBlocked = objectList(view.blocked).filter((t) => isOwnedBy(t, sessionId)).sort(byIdAsc)
    const decisions = objectList(view.decisions).slice().sort(byIdAsc)
    const claimable = [...objectList(view.active), ...objectList(view.blocked)]
      .filter((t) => isClaimableBy(t, sessionId)).sort(byIdAsc)

    // —— 必需 1–4（永不被丢弃）——
    const required = []
    // ★ §17#8：没有在做、但本会话**已有待办** ⇒ 点名该 id + 合法两跳（待办 → 已接手 → 在做），
    //   不写泛泛的「先 task_add」；只有连待办都没有时才提示登记。
    required.push(cur
      ? PLANNING_CARD_HEAD + " 当前：" + refOf(cur) + "（" + String(cur.status) + "）"
      : next
        ? PLANNING_CARD_HEAD + " 没有在做任务——" + pendingGuidance(next.id)
        : PLANNING_CARD_HEAD + " 没有在做任务——先 task_add 登记并写 check")
    // ★ 只有 decision 的台账（设计 §6 / §14#2）：**本会话没有任何 active**、但决策项非空 ⇒
    //   「先处理待决策项或登记新任务」，**不写「没有待办」**（决策项本身就是待办面的真相）。
    //   仍有 active（例：在做中、只是没有下一个待办）⇒ 照实写「没有待办」。
    required.push(next
      ? "下一步：" + refOf(next)
      : "下一步：" + (ownList.length === 0 && decisions.length > 0 ? DECISION_ONLY_NEXT : "没有待办"))
    const triage = [
      ...ownBlocked.map((t) => ({ label: "卡住", t })),
      ...decisions.map((t) => ({ label: "待决策", t })),
    ]
    required.push("卡住/待决策：" + (triage.length === 0 ? "无" : listText(triage)))
    // ★ 批 50（FR-2 口径一致）：**占位 check 与空 check 同读**——「完成线」不得把占位常量当成
    //   写实的完成判据（否则便签会说"有完成线"、硬闸却拒发，两面互相打脸）。
    const check = cur && typeof cur.check === "string" ? cur.check.trim() : ""
    required.push("完成线：" + (cur
      ? (check === "" || check === ENG_PLACEHOLDER_CHECK ? "未写 check（先补）" : cutChars(oneLine(check), PLANNING_CARD_CHECK_MAX))
      : "—"))

    // —— 可选 5–7（优先级 = 5 > 6 > 7；丢行次序 7 → 6 → 5）——
    const optional = []
    if (claimable.length > 0) {
      optional.push("待接手：" + listText(claimable.map((t) => ({ label: "待接手", t }))) + "（只列不 claim）")
    }
    const noDo = noDoLine(signal)
    if (noDo !== null) optional.push(noDo)
    const rev = Number.isInteger(view.rev) && view.rev >= 0 ? view.rev : 0
    optional.push("台账 rev " + rev + "；active " + objectList(view.active).length
      + " / blocked " + objectList(view.blocked).length
      + " / decisions " + objectList(view.decisions).length)

    const kept = [...required]
    while (optional.length > 0 && kept.length + optional.length > PLANNING_CARD_MAX_LINES) optional.pop()
    let text = [...kept, ...optional].join("\n")
    // 超字符预算 ⇒ 继续按同一优先级丢可选行（必需行不动）
    while (optional.length > 0 && text.length > PLANNING_CARD_MAX_CHARS) {
      optional.pop()
      text = [...kept, ...optional].join("\n")
    }
    // ★ §17#6 逐行兜底：必需行自己仍超预算（只可能来自被篡改的超长 id）⇒ **按行**裁（段头必留），
    //   **绝不整串码点截断**（那会把「完成线：」从中间切掉）。
    if (text.length > PLANNING_CARD_MAX_CHARS) text = fitRequiredLines(kept, PLANNING_CARD_MAX_CHARS)
    return text
  } catch {
    return fallbackCard() // fail-open：便签面任何异常都只是「4 行兜底」，绝不影响回合
  }
}

/**
 * eng_coder **软门**判据（设计 §2.4 / §13#7 / §16#1 / §17#8）：本会话**有「在做」项**且 `check` 写实
 * （非空 ∧ **非占位常量** —— 批 50 起与 FR-2 硬闸同一份判据 `hasRealCheck`）⇒ `""`；
 * 本会话已有「待办」⇒ 点名该 id + 合法两跳（`task_done to="已接手"` → `to="在做"`，不泛泛提示
 * task_add）；否则 ⇒ `PLANNING_GATE_WARNING`（**只警告，不拒绝**）。
 * ★ 两个面口径不同（§16#1）：软门**只认「在做」**（US-3 / 提示词 MUST 在做）；便签「当前」行
 *   可显示**在做/已接手**（US-2 / §13#8）。判据复用 `inProgressOf` / `pendingOf`，不写第二份谓词。
 * @post 不抛；畸形 view ⇒ 返回通用警告（如实：看不到在做项）
 */
export function planningGateWarning({ tasksView, sessionId } = {}) {
  try {
    const view = tasksView && typeof tasksView === "object" ? tasksView : null
    const ownList = ownActive(view, sessionId)
    const cur = inProgressOf(ownList)
    // ★ 批 50（描述面与实现一致）：判据与 FR-2 硬闸**同一份** —— 占位 check 不算写实
    //   （旧写法只看 trim 非空 ⇒ 骨架的占位 check 会让软门判「没问题」，与硬闸的拒发互相矛盾）。
    if (cur && hasRealCheck(cur)) return ""
    // ★ §17#8：本会话**已有待办** ⇒ 指向该 id 与合法两跳（已接手 → 在做），**不泛泛提示 task_add**
    //   （待办已在台账里，缺的只是迁移）；连待办都没有才用通用文案。
    const todo = pendingOf(ownList)
    if (todo) return "⚠️ 当前没有“在做”的台账任务（或缺 check）——" + pendingGuidance(todo.id) + "，然后派"
    return PLANNING_GATE_WARNING
  } catch {
    // fail-open：判据面自身异常 ⇒ 返回**空串**（= 不追加任何警告、不阻断派发）。
    // 这里刻意**不是**「返回警告」——异常时宁可少一次提醒，也不让警告面反过来挡住派发。
    return ""
  }
}
