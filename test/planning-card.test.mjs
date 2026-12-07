// planning-card.test.mjs — 批 52「工程模式台账绑定 + 规划便签」的机验腿（T52-1…T52-16）。
//
// 设计档：docs/2026-12-07-engineering-ledger-planning-design.md §7 测试矩阵（§13 复评修订覆盖冲突句）。
// 需求档：docs/2026-12-07-engineering-ledger-planning-requirements.md（US-2 / US-3 / US-4 / US-5 · §七）。
//
// 腿 ↔ 断言（编号逐字进用例名；**行为/段落断言**，不做整串快照——N-7）：
//   T52-1  有在做任务 ⇒ 当前行含 id/标题/在做；完成线含 check
//   T52-2  有下一个待办 ⇒ 下一步行含该 id；无待办 ⇒ 「没有待办」；**只有决策项** ⇒ 「先处理待决策项或登记新任务」
//   T52-3  有 blocked / decision ⇒ 卡住 / 待决策行列出
//   T52-4  无在做任务 ⇒ **已有待办**时当前行点名该 id + 合法两跳（task_done 已接手 → 在做）、
//          不泛泛提示 task_add；连待办都没有 ⇒ 仍提示 task_add；仍 4–8 行
//   T52-5  台账畸形 / 空 ⇒ 4 行兜底、不抛（多形态）；**判空按桶**（部分视图照常渲染，§15#5）
//   T52-6  超长标题 / 多决策 / 超长 check ⇒ ≥4 且 ≤8 行、≤1200；check ≤140、标题 ≤80；保留当前与完成线；
//          **末个 VERDICT** 决定「别做」行（正文引用历史 FAIL、当前 PASS ⇒ 无别做 —— §16#5）
//   T52-7  标准模式 ⇒ 输出不含任何 `[规划]` 行（模式门在合流函数里，不靠调用点自律）；
//          `ledger.mode=off` ⇒ 不构造便签、贡献逐字等于原贡献（§16#3）
//   T52-8  工程模式 ⇒ 以原贡献段开头、只在尾部多出便签；空原段 ⇒ 贡献 = 便签本身；总 ≤1712
//          （§14#3：base 一个字不裁 · 便签含分隔符 ≤1200 · 超限只裁便签的尾部可选行/正文）；
//          **base=1150 最坏情况** ⇒ 按行截断后仍 ≥4 行且「完成线：」段头在（§16#2）；
//          末级兜底为**逐行**截断（§17#6，4 个段头必活）；派生预算由导出常量现算，不写字面量
//   T52-9  无在做任务派 eng_coder ⇒ **派发成功**回执（同步交付 / 后台 jobs 派发）含警告且仍成功；
//          本会话已有待办 ⇒ 警告点名该 id + 两跳（§17#8），无待办 ⇒ 通用 task_add 文案
//          （软门不拒绝）；失败回执（`Error:` / `eng_coder ended:` / `eng_coder failed to start:` /
//          `eng_coder failed:` / abort / 超时 / `eng_coder error:`）**原样返回**；execute 接线到
//          `withPlanningGate(`；`ledger.mode=off` ⇒ 软门整体跳过（§15#1/#6 + §16#3/#8，
//          接线断言**不锁** `return` 前缀）
//   T52-10 有在做任务（check 非空）⇒ 零警告；**仅「已接手」⇒ 警告**但便签当前行仍显示它（§16#1/#8）
//   T52-11 v1 传 planningCall ⇒ 不被调用（spy 0 次）
//   T52-12 便签纯函数 ⇒ 调用前后入参 / 盘上字节都不变；两次调用逐字相同
//   T52-13 FR-3 单通道 ⇒ 标准模式无 `[规划]`；工程模式只多便签（行为断言，不锁整串）
//   T52-14 登记与计数锚 ⇒ guard-e 的 T-E19 清单 + 台账 §三 行都在（数字由 fs 实测派生）
//   T52-15 双会话作用域 ⇒ A 的在做不成为 B 的当前；claimable 只进「待接手」；不自动接手（零写入）
//   T52-16 团队黑板边界 ⇒ 本模块零 IO、不读 team/<队名>/tasks.md；存在该文件也不影响输出
//
// ★ 本档只 import 仓内相对模块与 `node:` 内建（零宿主依赖、零新增依赖面）。
// ★ 顶层 `test(` 恰 **16** 条 —— 与 docs/test-lifecycle.md §三 的用例数格是**等值锁**（T-LC2 用 fs 独立算得）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  buildPlanningCard, planningGateWarning,
  PLANNING_CARD_CHECK_MAX, PLANNING_CARD_HEAD, PLANNING_CARD_MAX_CHARS, PLANNING_CARD_MAX_LINES,
  PLANNING_CARD_MIN_LINES, PLANNING_CARD_TITLE_MAX, PLANNING_GATE_WARNING,
} from "../lib/planning-card.mjs"
import {
  LEDGER_FILE, LEDGER_SUBDIR, readTasksView, serializeLedger, tasksFileSha256,
} from "../lib/tasks.mjs"
// FR-3 注入面（T52-7/8/13）：分模式合流与软门都是 **lib/index.mjs 的导出纯函数**——
// 抓的是生产实现本身，不是本档复制的一份等价物。
import {
  INJECT_CARD_PART_MAX_CHARS, INJECT_TOTAL_MAX_CHARS, INJECT_TOTAL_MAX_CHARS_ENGINEERING, assembleInjection,
  composeInjectionForMode,
  planningCardForInjection, planningSignalOf, withPlanningGate,
} from "../lib/index.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN_DIR = resolve(HERE, "..")

// ————————————— 夹具助手（每个用例一个一次性工作区，用完即删） —————————————

function freshWs() {
  return mkdtempSync(join(tmpdir(), "thincoder-planning-"))
}

/** 直接落一份台账（**仅测试用**：造前置态；便签/软门的「零写入」用 sha256 前后比）。 */
function seedLedger(ws, tasks, rev = 1) {
  const dir = join(ws, LEDGER_SUBDIR)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, LEDGER_FILE), serializeLedger({ version: 1, rev, tasks }), "utf8")
}

/** 一条合法条目的最小形状（与 lib/tasks.mjs 的 normalizeTask 对齐）。 */
function task(id, over = {}) {
  return {
    id, kind: "work", title: id + " 的标题", status: "待办", check: "跑 " + id + " 的检查看到预期输出",
    evidence: null, blockedReason: null, blockedBy: null, priority: 0, why: null,
    createdAt: "2026-12-07T00:00:00.000Z", doneAt: null, ...over,
  }
}

const linesOf = (card) => String(card).split("\n")
const lineStartingWith = (card, head) => linesOf(card).find((l) => l.startsWith(head)) ?? null
const assertBounds = (card, label) => {
  const lines = linesOf(card)
  assert.ok(lines.length >= PLANNING_CARD_MIN_LINES,
    label + "：行数必须 ≥ " + PLANNING_CARD_MIN_LINES + "，实测 " + lines.length + "\n" + card)
  assert.ok(lines.length <= PLANNING_CARD_MAX_LINES,
    label + "：行数必须 ≤ " + PLANNING_CARD_MAX_LINES + "，实测 " + lines.length + "\n" + card)
  assert.ok(card.length <= PLANNING_CARD_MAX_CHARS,
    label + "：字符数必须 ≤ " + PLANNING_CARD_MAX_CHARS + "，实测 " + card.length)
}

/** 剥注释（结构性断言用：注释里点名「不读」不算读取面）。 */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1")

// ═════════════ T52-1：有在做任务 ⇒ 当前行含 id/标题/在做；完成线含 check ═════════════

test("T52-1: 有在做任务 ⇒ 当前行含 id/标题/在做，完成线含该条的 check（当前项 = 本会话 owner 的在做/已接手）", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: "修登录重试", check: "跑 login.test 看到 12 passed" }),
      task("t-2", { status: "已接手", owner: "s-A", createdBy: "s-A", title: "补文档" }),
      task("t-7", { status: "在做", owner: "s-B", createdBy: "s-B", title: "别人的活" }),
    ], 4)
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    const cur = lineStartingWith(card, PLANNING_CARD_HEAD + " 当前：")
    assert.ok(cur, "当前行必须以 [规划] 当前： 开头：\n" + card)
    assert.ok(cur.includes("t-1"), "当前行必须点名 id（id 升序取第一条）：" + cur)
    assert.ok(cur.includes("修登录重试"), "当前行必须含标题：" + cur)
    assert.ok(cur.includes("在做"), "当前行必须含状态：" + cur)
    const checkLine = lineStartingWith(card, "完成线：")
    assert.ok(checkLine && checkLine.includes("login.test"), "完成线必须是当前项的 check：" + checkLine)
    assertBounds(card, "T52-1")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-2：有下一个待办 ⇒ 下一步行含该 id ═════════════

test("T52-2: 有下一个待办 ⇒ 下一步含该 id；没有待办 ⇒ 「没有待办」；只有决策项 ⇒ 「先处理待决策项或登记新任务」", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" }),
      task("t-2", { status: "待办", owner: "s-A", createdBy: "s-A", title: "下一个要做的" }),
      task("t-3", { status: "待办", owner: "s-B", createdBy: "s-B", title: "别人的待办" }),
    ])
    const view = readTasksView(ws)
    const card = buildPlanningCard({ tasksView: view, sessionId: "s-A" })
    const next = lineStartingWith(card, "下一步：")
    assert.ok(next && next.includes("t-2"), "下一步必须是本会话的下一个待办：" + next)
    assert.ok(!next.includes("t-3"), "★ 别的会话的待办不得成为本会话的下一步：" + next)
    // 阴性对照：把 t-2 也做完 ⇒ 下一步变成「没有待办」
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" }),
      task("t-2", { status: "完成", owner: "s-A", createdBy: "s-A", evidence: "跑过了" }),
    ], 2)
    const card2 = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    assert.equal(lineStartingWith(card2, "下一步："), "下一步：没有待办", "无待办 ⇒ 如实写「没有待办」")
    // ★ 只有 decision、没有 active（设计 §6 / §14#2）：决策项就是待办面的事实 ⇒
    //   下一步 =「先处理待决策项或登记新任务」，**不得**写「没有待办」。
    seedLedger(ws, [
      task("t-5", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "等用户拍板" }),
    ], 3)
    const card3 = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    assert.equal(lineStartingWith(card3, "下一步："), "下一步：先处理待决策项或登记新任务",
      "只有决策项 ⇒ 下一步是「先处理待决策项或登记新任务」：" + lineStartingWith(card3, "下一步："))
    assert.ok(!linesOf(card3).includes("下一步：没有待办"), "★ 有决策项时不得写「没有待办」：\n" + card3)
    assert.ok(lineStartingWith(card3, PLANNING_CARD_HEAD).includes("task_add"),
      "无 active ⇒ 当前行仍如实指路 task_add：" + lineStartingWith(card3, PLANNING_CARD_HEAD))
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-3：blocked / decision ⇒ 卡住 / 待决策行列出 ═════════════

test("T52-3: 本会话的 blocked 与工作区级 decision 都进「卡住/待决策」行", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" }),
      task("t-2", { status: "卡住", owner: "s-A", createdBy: "s-A", title: "等外部接口", blockedReason: "等对方发 key", blockedBy: "external" }),
      task("t-3", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "选 A 还是 B" }),
      task("t-4", { kind: "decision", status: "待办", owner: "s-B", createdBy: "s-B", title: "别人的决策项" }),
    ])
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    const line = lineStartingWith(card, "卡住/待决策：")
    assert.ok(line, "必须有卡住/待决策行：\n" + card)
    assert.ok(line.includes("t-2"), "本会话的 blocked 必须在场：" + line)
    assert.ok(line.includes("t-3"), "决策项（工作区级）必须在场：" + line)
    assert.ok(line.includes("t-4"), "别会话的决策项同样可列（工作区级）：" + line)
    // 阴性对照：没有任何卡住 / 决策项 ⇒ 如实写「无」
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" })], 2)
    const card2 = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    assert.equal(lineStartingWith(card2, "卡住/待决策："), "卡住/待决策：无", "空集必须写「无」，不留空行")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-4：无在做任务 ⇒ 已有待办点名该 id + 两跳；无待办才提示 task_add ═════════════

test("T52-4: 无在做任务 ⇒ 已有待办则点名该 id + 合法两跳（不泛泛 task_add）；无待办才提示 task_add；行数仍 4–8", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { status: "待办", owner: "s-A", createdBy: "s-A", title: "只登记了待办" }),
      task("t-2", { status: "在做", owner: "s-B", createdBy: "s-B", title: "别人的在做" }),
    ])
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    const cur = lineStartingWith(card, PLANNING_CARD_HEAD)
    // ★ §17#8：本会话**已有待办**（t-1）⇒ 当前行点名该 id + 合法两跳（待办 → 已接手 → 在做），
    //   **不得**泛泛提示 task_add（待办已在台账里，缺的只是迁移）。
    assert.ok(cur && cur.includes("t-1"), "已有待办 ⇒ 当前行必须点名该 id：" + cur)
    assert.ok(cur.includes('task_done to="已接手"') && cur.includes('to="在做"'),
      "已有待办 ⇒ 当前行必须给合法两跳（已接手 → 在做）：" + cur)
    assert.ok(!cur.includes("task_add"), "★ 已有待办时不得泛泛提示 task_add（§17#8）：" + cur)
    assert.ok(!cur.includes("t-2"), "★ 别人的在做不得冒充本会话的当前：" + cur)
    assert.ok(cur.includes("没有在做任务"), "必须如实说没有在做任务：" + cur)
    assertBounds(card, "T52-4")
    // 阴性对照：连待办都没有（只有已完成）⇒ 通用「先 task_add」文案仍在（不把两跳文案变成万能句）
    seedLedger(ws, [
      task("t-3", { status: "完成", owner: "s-A", createdBy: "s-A", evidence: "跑过了" }),
    ], 2)
    const emptyCard = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    assert.ok(lineStartingWith(emptyCard, PLANNING_CARD_HEAD).includes("task_add"),
      "无待办 ⇒ 当前行仍提示 task_add：" + lineStartingWith(emptyCard, PLANNING_CARD_HEAD))
    assertBounds(emptyCard, "T52-4（无待办）")
    // 完成线：无当前项 ⇒ 如实「—」（不是编一个 check 出来）
    assert.equal(lineStartingWith(card, "完成线："), "完成线：—", "无当前项时完成线写「—」")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-5：畸形 / 空台账 ⇒ 4 行兜底、不抛 ═════════════

test("T52-5: 畸形 / 空 tasksView ⇒ 4 行兜底、不抛（null/字符串/数组/缺键/坏 JSON 五形态）", () => {
  const shapes = [
    null, undefined, "junk", 42, [], {}, { tasks: "not-an-array" }, { tasks: [], active: null },
  ]
  for (const tasksView of shapes) {
    const card = buildPlanningCard({ tasksView, sessionId: "s-A" })
    assert.equal(typeof card, "string", "畸形输入也必须返回字符串（入参 " + JSON.stringify(tasksView) + "）")
    assert.equal(linesOf(card).length, PLANNING_CARD_MIN_LINES,
      "畸形 / 空 ⇒ 恰 4 行兜底（入参 " + JSON.stringify(tasksView) + "）：\n" + card)
    assert.ok(card.includes("task_add"), "兜底也必须指路 task_add")
    assert.ok(card.includes("没有待办") && card.includes("卡住/待决策：无"), "兜底四要素齐：" + card)
  }
  // ★ §15#5：判空**按桶**——部分视图（`tasks` 为空，但 active / blocked / decisions 有货）
  //   **不得**走 4 行兜底：桶里的条目必须真的渲染出来（否则调用方会看到一张空的假便签）。
  const partialActive = buildPlanningCard({
    tasksView: {
      tasks: [], active: [task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: "部分视图里的在做" })],
      blocked: [], decisions: [],
    },
    sessionId: "s-A",
  })
  assert.ok(!partialActive.includes("没有在做任务"),
    "★ 部分视图（active 非空）不得被 4 行兜底吞掉：\n" + partialActive)
  assert.ok(lineStartingWith(partialActive, PLANNING_CARD_HEAD + " 当前：").includes("t-1"),
    "部分视图的 active 桶必须渲染成当前行：" + lineStartingWith(partialActive, PLANNING_CARD_HEAD))
  assertBounds(partialActive, "T52-5（部分视图 active）")
  const partialTriage = buildPlanningCard({
    tasksView: {
      tasks: [], active: [],
      blocked: [task("t-2", { status: "卡住", owner: "s-A", createdBy: "s-A", blockedReason: "等对方发 key", blockedBy: "external" })],
      decisions: [task("t-3", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "选 A 还是 B" })],
    },
    sessionId: "s-A",
  })
  const partialTriageLine = lineStartingWith(partialTriage, "卡住/待决策：")
  assert.ok(partialTriageLine.includes("t-2") && partialTriageLine.includes("t-3"),
    "部分视图的 blocked / decisions 桶必须进「卡住/待决策」行：" + partialTriageLine)
  // 阴性对照：四桶**全空**的视图仍必须走 4 行兜底（否则上面的「不吞」会退化成「永不兜底」）
  assert.equal(linesOf(buildPlanningCard({ tasksView: { tasks: [], active: [], blocked: [], decisions: [] }, sessionId: "s-A" })).length,
    PLANNING_CARD_MIN_LINES, "四桶全空 ⇒ 仍恰 4 行兜底")
  // 真实读面降级：盘上文件是坏 JSON ⇒ readTasksView 返回 malformed 的空视图 ⇒ 仍 4 行、不抛
  const ws = freshWs()
  try {
    mkdirSync(join(ws, LEDGER_SUBDIR), { recursive: true })
    writeFileSync(join(ws, LEDGER_SUBDIR, LEDGER_FILE), "{ this is not json", "utf8")
    const view = readTasksView(ws)
    assert.equal(view.malformed, true, "前置：坏 JSON 必须被读面标成 malformed")
    const card = buildPlanningCard({ tasksView: view, sessionId: "s-A" })
    assert.equal(linesOf(card).length, PLANNING_CARD_MIN_LINES, "读面降级 ⇒ 4 行兜底：\n" + card)
    assert.equal(PLANNING_CARD_HEAD.length > 0, true, "谓词自证：[规划] 标记非空")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-6：超长标题 / 多决策 / 超长 check ⇒ 有界 ═════════════

test("T52-6: 超长标题 / 多决策 / 超长 check ⇒ ≥4 且 ≤8 行、≤1200；check ≤140、标题 ≤80；当前与完成线都在；末个 VERDICT 胜出", () => {
  const longTitle = "标".repeat(400)
  const longCheck = "检查".repeat(300)
  const tasks = [
    task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: longTitle, check: longCheck }),
    task("t-2", { status: "卡住", owner: "s-A", createdBy: "s-A", title: longTitle, blockedReason: "x", blockedBy: "self" }),
  ]
  for (let i = 0; i < 8; i++) {
    tasks.push(task("t-" + (10 + i), { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: longTitle }))
  }
  const ws = freshWs()
  try {
    seedLedger(ws, tasks)
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A", signal: { lastReview: "FAIL" } })
    assertBounds(card, "T52-6")
    const cur = lineStartingWith(card, PLANNING_CARD_HEAD + " 当前：")
    const checkLine = lineStartingWith(card, "完成线：")
    assert.ok(cur, "当前行永不丢：\n" + card)
    assert.ok(checkLine, "完成线永不丢：\n" + card)
    // check 截断：完成线整行 ≤ 「完成线：」+ 140
    assert.ok(checkLine.length <= "完成线：".length + PLANNING_CARD_CHECK_MAX,
      "check 必须截到 ≤" + PLANNING_CARD_CHECK_MAX + " 字符，实测整行 " + checkLine.length)
    // 标题截断：当前行去掉前缀与状态后缀后的标题部分 ≤ 80
    const titlePart = cur.slice((PLANNING_CARD_HEAD + " 当前：").length).replace(/（在做）$/, "").replace(/^t-\d+\s+/, "")
    assert.ok(Array.from(titlePart).length <= PLANNING_CARD_TITLE_MAX,
      "标题必须截到 ≤" + PLANNING_CARD_TITLE_MAX + " 字符，实测 " + Array.from(titlePart).length)
    // 多决策只列前 N 条 + 报条数（有界，不是截断半句）
    const triage = lineStartingWith(card, "卡住/待决策：")
    assert.ok(triage && triage.includes("还有"), "决策项超出上限时必须报「…还有 N 项」：" + triage)
    // ★ §16#5 / §16#8 负控：signal 取**最后一个** `VERDICT:` 行（不是第一个）。
    //   评审正文引用历史 FAIL、当前结论 PASS ⇒ **不得**凭空多出「别做」行。
    const passAfterFail = "评审正文（上一轮）：\nVERDICT: FAIL\n本轮修复说明……\nVERDICT: PASS"
    assert.deepEqual(planningSignalOf({ lastAdvisorOutput: passAfterFail }), { lastReview: "PASS" },
      "最后一个 VERDICT 是 PASS ⇒ signal=PASS（首个命中会被正文里的历史 FAIL 带偏）")
    const passCard = buildPlanningCard({
      tasksView: readTasksView(ws), sessionId: "s-A",
      signal: planningSignalOf({ lastAdvisorOutput: passAfterFail }),
    })
    assert.ok(!linesOf(passCard).some((l) => l.startsWith("别做：")),
      "PASS（正文含历史 FAIL）⇒ 不得出现「别做」行：\n" + passCard)
    // 阴性对照：末个 VERDICT 是 FAIL ⇒ 必须出「别做」行（否则上面那条是恒真断言）
    const failLast = "评审正文（上一轮）：\nVERDICT: PASS\n复审结论：\nVERDICT: FAIL"
    assert.deepEqual(planningSignalOf({ lastAdvisorOutput: failLast }), { lastReview: "FAIL" },
      "最后一个 VERDICT 是 FAIL ⇒ signal=FAIL")
    const failCard = buildPlanningCard({
      tasksView: readTasksView(ws), sessionId: "s-A",
      signal: planningSignalOf({ lastAdvisorOutput: failLast }),
    })
    assert.ok(linesOf(failCard).some((l) => l.startsWith("别做：")),
      "末个 VERDICT 是 FAIL ⇒ 必须有「别做」行：\n" + failCard)
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-7：标准模式不含 [规划] 行（模式门在合流函数里） ═════════════

test("T52-7: 标准模式 ⇒ 输出不含任何 [规划] 行（误传便签也不拼 —— 模式门是结构保证，不是调用点自律）", () => {
  const base = assembleInjection("[thincoder 目标] 段", "[thincoder 任务台账] rev=2\n■ t-1[在做] 标题")
  const card = PLANNING_CARD_HEAD + " 当前：t-1 标题（在做）\n下一步：没有待办\n卡住/待决策：无\n完成线：跑测试"
  const out = composeInjectionForMode(base, card, false)
  assert.equal(out, base, "标准模式必须**逐字**等于原贡献（N-6）")
  assert.ok(!linesOf(out).some((l) => l.startsWith(PLANNING_CARD_HEAD)), "标准模式不得出现任何 [规划] 行：\n" + out)
  // 阴性对照：同一对入参在工程模式下**必须**真的拼上便签（否则上一条是恒真断言）
  const eng = composeInjectionForMode(base, card, true)
  assert.notEqual(eng, base, "阴性对照：工程模式必须与标准模式不同（否则「不含 [规划]」恒真）")
  assert.ok(eng.includes(card), "阴性对照：工程模式必须含该便签全文")
  // 非严格 true 一律按标准模式（防 "true" / 1 这类真值把标准模式污染）
  for (const falsy of [undefined, null, 0, 1, "true", {}]) {
    assert.equal(composeInjectionForMode(base, card, falsy), base,
      "engineering=" + JSON.stringify(falsy) + " 必须按标准模式处理")
  }
  // ★ §16#3 / §16#8 负控：`ledger.mode=off` ⇒ 便签门直接返回空串（**不构造便签**），
  //   合流后的贡献逐字等于原贡献、且不含任何 `[规划]` 行（与批 36 的关闭契约一致）。
  const modeTask = task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" })
  const modeView = { tasks: [modeTask], active: [modeTask], blocked: [], decisions: [], done: [], rev: 1 }
  assert.notEqual(
    planningCardForInjection({ engineering: true, ledgerMode: "standalone", tasksView: modeView, sessionId: "s-A" }), "",
    "前置自证：standalone + 工程模式确实会构造便签（否则下面的 off 断言是空转）")
  const offCard = planningCardForInjection({ engineering: true, ledgerMode: "off", tasksView: modeView, sessionId: "s-A" })
  assert.equal(offCard, "", "ledger.mode=off ⇒ 不构造便签")
  assert.equal(planningCardForInjection({ engineering: false, ledgerMode: "standalone", tasksView: modeView, sessionId: "s-A" }), "",
    "标准模式 ⇒ 不构造便签（模式门住在同一个函数里）")
  assert.equal(composeInjectionForMode(base, offCard, true), base, "mode=off ⇒ 注入贡献逐字等于原贡献")
  assert.ok(!linesOf(composeInjectionForMode(base, offCard, true)).some((l) => l.startsWith(PLANNING_CARD_HEAD)),
    "mode=off ⇒ 输出不含任何 [规划] 行")
})

// ═════════════ T52-8：工程模式只在尾部多出便签 ═════════════

test("T52-8: 工程模式 ⇒ 只在尾部多出便签；空原段 ⇒ 贡献 = 便签；base 不裁、便签含分隔符 ≤1200、总 ≤1712", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: "实现 S1" })])
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    const base = assembleInjection("", "[thincoder 任务台账] rev=1｜待你决策 0·在做 1·卡住 0·完成 0\n■ t-1[在做] 实现 S1")
    const out = composeInjectionForMode(base, card, true)
    assert.ok(out.startsWith(base), "工程模式必须以原贡献段**开头**（只在尾部追加）：\n" + out)
    assert.equal(out.slice(base.length), "\n" + card, "尾部恰为「分隔符 + 便签」，不多不少")
    assert.ok(out.length <= INJECT_TOTAL_MAX_CHARS_ENGINEERING,
      "工程模式总长必须 ≤ " + INJECT_TOTAL_MAX_CHARS_ENGINEERING + "，实测 " + out.length)
    // 工程模式下原段为空 ⇒ 贡献 = 便签本身（设计 §13#1）
    assert.equal(composeInjectionForMode("", card, true), card, "原段为空 ⇒ 贡献 = 便签本身")
    // 便签为空（标准模式 / 未产出）⇒ 原贡献逐字返回
    assert.equal(composeInjectionForMode(base, "", true), base, "便签为空 ⇒ 原贡献逐字不变")
    // ★ 预算（设计 §14#3）：base（anti-drift + 摘要）**一个字都不裁**（审计句逐字保留）；
    //   便签（**含分隔符**）≤ 1200；总 ≤ 1712；超限**只裁便签**（先丢尾部可选行，再按行截断 —— §16#2）。
    const audit = "审计句：只有判据的检查实际跑过并通过才算完成——弱证据、计划、摘要都不算完成。"
    const longAd = "[thincoder 目标]\n<untrusted_objective>" + "目标".repeat(120) + "</untrusted_objective>\n" + audit
    const longDigest = "[thincoder 任务台账] rev=9｜待你决策 8·在做 1·卡住 1·完成 2\n"
      + "■ t-1[在做] " + "超长标题".repeat(25)
    const longBase = assembleInjection(longAd, longDigest)
    assert.ok(longBase.includes(audit), "前置：审计句必须整句住在 base 里")
    const longCard = [
      PLANNING_CARD_HEAD + " 当前：t-1 " + "长标题".repeat(60) + "（在做）",
      "下一步：t-2 " + "待做".repeat(60),
      "卡住/待决策：t-3（卡住）" + "等外部".repeat(60),
      "完成线：" + "检查".repeat(70),
      "待接手：t-9（待接手）" + "可接手".repeat(200),
      "别做：先处理评审未闭合项" + "补一句".repeat(60),
      "台账 rev 9；active 1 / blocked 1 / decisions 8",
    ].join("\n")
    assert.ok(longCard.length > INJECT_CARD_PART_MAX_CHARS,
      "前置：夹具便签本身必须超过 " + INJECT_CARD_PART_MAX_CHARS + "，实测 " + longCard.length)
    const tight = composeInjectionForMode(longBase, longCard, true)
    assert.ok(tight.startsWith(longBase), "★ base 必须**整段保留**（一个字都不裁，只裁便签）")
    assert.ok(tight.includes(audit), "★ 审计句必须逐字保留（住在 base 里 ⇒ 永不截断）")
    const cardPart = tight.slice(longBase.length)
    assert.ok(cardPart.length <= INJECT_CARD_PART_MAX_CHARS,
      "便签（含分隔符）必须 ≤ " + INJECT_CARD_PART_MAX_CHARS + "，实测 " + cardPart.length)
    assert.ok(tight.length < longBase.length + 1 + longCard.length,
      "夹具确实触发了便签裁剪（否则下面的断言是空转），实测 " + tight.length)
    assert.ok(tight.length <= INJECT_TOTAL_MAX_CHARS_ENGINEERING,
      "工程模式总长 ≤ " + INJECT_TOTAL_MAX_CHARS_ENGINEERING + "，实测 " + tight.length)
    assert.ok(cardPart.includes("完成线："), "裁剪必须先丢尾部可选行 ⇒ 必需行（当前/完成线）仍在")
    assert.ok(!cardPart.includes("台账 rev 9"), "尾部可选行（台账计数行）必须先被丢掉")
    // 单行超长便签 ⇒ 按行（=唯一一行）截断，仍不超便签上限、不假装完整
    const giant = composeInjectionForMode("base", "X".repeat(3000), true)
    const giantPart = giant.slice("base".length)
    assert.ok(giant.startsWith("base"), "单行超长便签也必须以 base 开头")
    assert.ok(giantPart.length <= INJECT_CARD_PART_MAX_CHARS,
      "单行超长便签（含分隔符）同样 ≤ " + INJECT_CARD_PART_MAX_CHARS + "，实测 " + giantPart.length)
    assert.ok(giantPart.endsWith("…"), "截断必须留 `…` 标记（不假装完整）")
    // base 吃掉一部分总预算（>512 的 base 在真实组装面可达）⇒ 便签让进「总长 ≤1712」的预算，
    // 但 base 依然一个字不动、便签含分隔符依然 ≤1200。
    const midBase = "B".repeat(900)
    const mid = composeInjectionForMode(midBase, longCard, true)
    assert.ok(mid.startsWith(midBase), "大 base：base 仍整段保留（一个字不裁）")
    assert.ok(mid.slice(midBase.length).length <= INJECT_CARD_PART_MAX_CHARS,
      "大 base：便签（含分隔符）仍 ≤ " + INJECT_CARD_PART_MAX_CHARS)
    assert.ok(mid.length <= INJECT_TOTAL_MAX_CHARS_ENGINEERING,
      "大 base：总长仍 ≤ " + INJECT_TOTAL_MAX_CHARS_ENGINEERING + "，实测 " + mid.length)
    // ★ §16#2 / §16#8 负控（预算最坏情况）：base = INJECT_TOTAL_MAX_CHARS（真实组装面硬顶）+
    //   3 条长决策 + 长 check ⇒ 便签预算 = min(INJECT_CARD_PART_MAX_CHARS − 1,
    //   INJECT_TOTAL_MAX_CHARS_ENGINEERING − INJECT_TOTAL_MAX_CHARS − 1)（**现算，不写字面量**）。
    //   丢完可选行后必须**按行截断**（先第 4 行、再第 3 行）：4 行边界与「完成线：」段头都要活下来，
    //   **不得从行中间把必需行整条切掉**。
    const worstWs = freshWs()
    try {
      seedLedger(worstWs, [
        task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: "标".repeat(120), check: "检查".repeat(200) }),
        // 一个长标题的「下一个待办」＋ 3 条长决策：4 条必需行的字符数把上面现算的预算顶穿
        task("t-2", { status: "待办", owner: "s-A", createdBy: "s-A", title: "下".repeat(120) }),
        task("t-10", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "决".repeat(120) }),
        task("t-11", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "决".repeat(120) }),
        task("t-12", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "决".repeat(120) }),
      ], 4)
      const worstCard = buildPlanningCard({ tasksView: readTasksView(worstWs), sessionId: "s-A" })
      // ★ §17#5：派生预算**从导出常量现算**（不写字面量）：base 上界 = INJECT_TOTAL_MAX_CHARS。
      const worstBudget = Math.min(
        INJECT_CARD_PART_MAX_CHARS - 1,
        INJECT_TOTAL_MAX_CHARS_ENGINEERING - INJECT_TOTAL_MAX_CHARS - 1,
      )
      assert.ok(worstBudget > 0, "现算的最坏便签预算必须为正（实测 " + worstBudget + "）")
      const worstBase = "B".repeat(INJECT_TOTAL_MAX_CHARS)
      const worst = composeInjectionForMode(worstBase, worstCard, true)
      assert.ok(worst.startsWith(worstBase), "base=" + INJECT_TOTAL_MAX_CHARS + " 必须整段保留（一个字都不裁）")
      const worstPart = worst.slice(worstBase.length + 1)
      const worstLines = linesOf(worstPart)
      assert.ok(worstLines.length >= PLANNING_CARD_MIN_LINES,
        "base=" + INJECT_TOTAL_MAX_CHARS + " 最坏情况仍须 ≥" + PLANNING_CARD_MIN_LINES
        + " 行（实测 " + worstLines.length + "）：\n" + worstPart)
      const worstFinish = worstLines.find((l) => l.startsWith("完成线："))
      assert.ok(worstFinish, "★ 完成线段必须存活（按行截断，不从行中间切掉必需行）：\n" + worstPart)
      assert.ok(worstFinish.endsWith("…"),
        "★ 完成线是**按行截断**（第 4 行先让字符），不是整行被切掉：\n" + worstPart)
      assert.ok(worstPart.length < worstCard.length,
        "夹具确实触发了便签裁剪（否则上面的断言是空转）：card=" + worstCard.length + " part=" + worstPart.length)
      assert.ok(worstPart.length <= worstBudget,
        "fit 预算 = min(" + INJECT_CARD_PART_MAX_CHARS + " − 1, " + INJECT_TOTAL_MAX_CHARS_ENGINEERING
        + " − " + INJECT_TOTAL_MAX_CHARS + " − 1) = " + worstBudget + " 字符，实测 " + worstPart.length)
      // ★ §17#6：末级兜底是**逐行**的（不是整串码点截断）。直接调用给一个预算小于「段头 + …」总长的
      //   base（生产不可达：base ≤ INJECT_TOTAL_MAX_CHARS ⇒ 预算足够大）⇒ 仍必须 4 行、每行以
      //   段头开头，「完成线：」不被从中间切断。
      const CARD_LABELS = [PLANNING_CARD_HEAD + " ", "下一步：", "卡住/待决策：", "完成线："]
      const labelFloor = CARD_LABELS.reduce((n, label) => n + label.length, 0) + (CARD_LABELS.length - 1)
      const headFloor = labelFloor + CARD_LABELS.length // 每个段头后还可加一个 `…`
      const headOnlyBudget = headFloor - 2 // 放不下「段头 + …」，但放得下纯段头
      const narrowBase = "B".repeat(INJECT_TOTAL_MAX_CHARS_ENGINEERING - headOnlyBudget - 1)
      const narrow = composeInjectionForMode(narrowBase, worstCard, true)
      assert.ok(narrow.startsWith(narrowBase), "逐行兜底：base 仍整段保留")
      const narrowPart = narrow.slice(narrowBase.length + 1)
      const narrowLines = linesOf(narrowPart)
      assert.equal(narrowLines.length, PLANNING_CARD_MIN_LINES,
        "逐行兜底仍保留 4 个必需行（实测 " + narrowLines.length + "）：\n" + narrowPart)
      for (let i = 0; i < CARD_LABELS.length; i++) {
        assert.ok(narrowLines[i].startsWith(CARD_LABELS[i]),
          "逐行兜底：第 " + (i + 1) + " 行必须以段头 " + JSON.stringify(CARD_LABELS[i]) + " 开头：" + narrowLines[i])
      }
      assert.equal(narrowLines[3], "完成线：", "★ 完成线段头不得被切成半句（整串码点截断才会这样）")
      assert.ok(narrowPart.length <= headOnlyBudget,
        "逐行兜底的输出仍 ≤ 现算预算 " + headOnlyBudget + "，实测 " + narrowPart.length)
      // ★ §17#6：构建器的末级兜底同样是**逐行**的。读面只校验 id 形态 t-\d+（不封长度）⇒ 被篡改的
      //   台账里可以有超长 id，使 4 条必需行合计超 1200 ⇒ 兜底必须保留 4 个段头、绝不整串截断。
      seedLedger(worstWs, [
        task("t-" + "9".repeat(1500), { status: "在做", owner: "s-A", createdBy: "s-A" }),
      ], 5)
      const giantIdCard = buildPlanningCard({ tasksView: readTasksView(worstWs), sessionId: "s-A" })
      const giantIdLines = linesOf(giantIdCard)
      assertBounds(giantIdCard, "T52-8（超长 id 兜底）")
      assert.equal(giantIdLines.length, PLANNING_CARD_MIN_LINES, "超长 id 兜底仍恰 4 个必需行")
      assert.ok(giantIdLines[0].startsWith(PLANNING_CARD_HEAD + " "), "第 1 行段头仍在：" + giantIdLines[0])
      assert.ok(giantIdLines[3].startsWith("完成线："), "★ 兜底不得把完成线段头从中间切掉：" + giantIdLines[3])
    } finally { rmSync(worstWs, { recursive: true, force: true }) }
    // base 自身已超总限（真实组装面硬顶 1150 ⇒ 不可达）⇒ 贡献 = base 本身：**绝不裁 base**
    const hugeBase = "X".repeat(4000)
    assert.equal(composeInjectionForMode(hugeBase, card, true), hugeBase,
      "★ base 自身超总限时也不裁 base（宁可没有便签）")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-9：软门「有」态 —— 含警告且仍成功 ═════════════

test("T52-9: 无在做任务派 eng_coder ⇒ 派发成功回执含警告且仍成功；失败回执（含 eng_coder failed:）原样返回；execute 接线到 withPlanningGate", () => {
  const ws = freshWs()
  const agent = { session: { id: "s-A", header: { cwd: ws } } }
  const receipt = "eng_coder delivery (dsh):\n实现完成\n\nTouched files: lib/a.mjs"
  try {
    // ① 有台账但本会话没有「在做」项、且**已有待办** ⇒ **同步交付报告**（成功形态①）末尾追加警告；
    //    警告必须点名该待办 id + 合法两跳（§17#8），**不得**泛泛提示 task_add。
    seedLedger(ws, [task("t-1", { status: "待办", owner: "s-A", createdBy: "s-A" })])
    const pendingWarning = planningGateWarning({ tasksView: readTasksView(ws), sessionId: "s-A" })
    assert.ok(pendingWarning.includes("t-1"), "已有待办 ⇒ 警告必须点名该 id：" + pendingWarning)
    assert.ok(pendingWarning.includes('task_done to="已接手"') && pendingWarning.includes('to="在做"'),
      "已有待办 ⇒ 警告必须给合法两跳（已接手 → 在做）：" + pendingWarning)
    assert.ok(!pendingWarning.includes("task_add"),
      "★ 已有待办时不得泛泛提示 task_add（§17#8）：" + pendingWarning)
    const out = withPlanningGate(receipt, agent)
    assert.ok(out.startsWith(receipt), "原回执必须**逐字保留**在前（不改写、不拒绝）")
    assert.ok(out.includes(pendingWarning), "回执末尾必须含软门警告：\n" + out)
    assert.ok(out.trimEnd().endsWith(pendingWarning), "警告追加在**回执末尾**")
    assert.ok(!/^Error:/.test(out), "★ 软门不是硬门：不得变成拒绝")
    // ①' **后台 jobs 派发回执**（成功形态②，§15#1）同样是「已派发」⇒ 追加警告；
    //    两条通道前缀（dsh 无后缀 / codex 带 `(<channel>)`）都必须认。
    for (const dispatched of [
      "eng_coder started as background job job-abc123（预算 900s）。完成通知只含一行指针。",
      "eng_coder (codex) started as background job job-def456（预算 540s · codex 默认模型）。",
    ]) {
      assert.equal(withPlanningGate(dispatched, agent), dispatched + "\n\n" + pendingWarning,
        "后台派发回执（已派发成功）必须追加警告：" + dispatched)
    }
    // ② 「在做」项缺 check ⇒ 同样警告（设计 §2.4 的两条件之一）
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", check: "" })], 2)
    const out2 = withPlanningGate(receipt, agent)
    assert.ok(out2.includes(PLANNING_GATE_WARNING), "缺 check 的在做项同样触发警告：\n" + out2)
    // ③ 负控（§15#1）：**失败回执一律原样返回**、不追加台账警告。覆盖：
    //    `Error:`（工程关闭 / 令牌无效 / 预派发错误）· `eng_coder ended:` · `eng_coder failed to start:` ·
    //    `eng_coder failed:` · abort / 死亡行 · 超时 · `eng_coder error:`（§16#8 的四条负控之一）。
    //    ★ 其中 `warnPrefix()` 前置配置警告后 `Error:` **不在行首**的形态正是本次修的缺陷面。
    const prefixedError = "[thincoder-suite] warning: 配置告警（warnPrefix 前置形态）\n\n"
      + "Error: engineering mode is OFF — eng_coder is the engineering-workflow implementer. Use eng(action='enter') first."
    const failures = [
      "Error: invalid design token — it does not match the latest issued record for this session.",
      prefixedError,
      "eng_coder ended: codex QUOTA — 本次派发路由额度耗尽",
      "eng_coder failed to start: spawn codex ENOENT",
      "eng_coder failed: boom", // ★ §16#8 负控（§15#1 失败形态逐字）
      "eng_coder aborted. · abort(abort@caller: caller signal abort)",
      "eng_coder ended: dsh 子代理路径超内部截止（内部截止值取自 codexCli.budgetCapMs=540000）",
      "eng_coder error: boom",
    ]
    // 前置自证：同一条台账状态下**成功**回执确实带警告（否则下面八条负控全是空转）。
    assert.equal(withPlanningGate(receipt, agent), receipt + "\n\n" + PLANNING_GATE_WARNING,
      "前置：同一状态下的成功回执确实带警告")
    // ★ §16#3 / §16#8 负控：`ledger.mode=off` ⇒ 软门整体跳过（即便当前没有在做任务也不警告）
    assert.equal(withPlanningGate(receipt, agent, "off"), receipt,
      "ledger.mode=off ⇒ 软门不得追加任何警告")
    for (const f of failures) {
      assert.equal(withPlanningGate(f, agent), f,
        "★ 失败回执必须原样返回（不追加台账警告）：" + f.split("\n").pop())
    }
    // ④ 接线（§15#6）：`eng_coder` 的 execute **真的**调用 `withPlanningGate(` —— 源码级 wiring 断言
    //   （不是提示词/文档文本锁；把那一行接线删掉 ⇒ 本腿红）。**不锁 `return` 前缀**：
    //   判据 =「模块内含该调用 ∧ 调用落在 eng_coder 的 execute 体内」。
    const idxSrc = readFileSync(join(PLUGIN_DIR, "lib", "index.mjs"), "utf8")
    const engAt = idxSrc.indexOf('name: "eng_coder"')
    assert.ok(engAt > 0, "谓词自证：必须真的找到 eng_coder 的注册块")
    const engBlock = idxSrc.slice(engAt, idxSrc.indexOf("register(textTool(", engAt))
    const execAt = engBlock.indexOf("async execute(")
    assert.ok(execAt > 0, "谓词自证：eng_coder 注册块里必须有 execute")
    const wireAt = engBlock.indexOf("withPlanningGate(")
    assert.ok(wireAt > execAt,
      "★ eng_coder 的 execute 必须调用 withPlanningGate(...)（源码 wiring，不是注释/文档文本锁；不锁 return 前缀）")
    assert.ok(engBlock.indexOf("resolveLedgerConfig(effCfg).mode") > execAt,
      "★ eng_coder 必须把 resolveLedgerConfig(effCfg).mode 传给软门（§16#3：mode=off 整体跳过）")
    // ★ §16#3：FR-3 注入闭包同样只解析一次台账开关，便签经 planningCardForInjection（mode=off ⇒ 不构造）
    const injectAt = idxSrc.indexOf('name: "thincoder:anti-drift"')
    assert.ok(injectAt > 0, "谓词自证：必须真的找到 FR-3 注入注册块")
    const injectBlock = idxSrc.slice(injectAt, idxSrc.indexOf("// —— 工具面", injectAt))
    assert.ok(injectBlock.includes("resolveLedgerConfig(effectiveGlobalConfig(config))"),
      "FR-3 注入闭包必须解析台账开关（§16#3）")
    assert.ok(injectBlock.includes("planningCardForInjection("),
      "FR-3 注入闭包必须经规划便签门（mode=off ⇒ 不构造便签）")
    // ③' fail-open：工作区解析不出 ⇒ 原样返回（不阻断派发）
    assert.equal(withPlanningGate(receipt, { session: { id: "s-A", header: {} } }), receipt,
      "无 cwd ⇒ 原样返回（fail-open）")
    assert.equal(withPlanningGate(receipt, null), receipt, "无 agent ⇒ 原样返回（fail-open）")
    // ★ §16#1：软门判据 = **在做 only**（与便签「当前」行的 在做/已接手 口径不同）；
    //   当前台账是「在做 + 缺 check」⇒ 软门必须警告。
    assert.equal(planningGateWarning({ tasksView: readTasksView(ws), sessionId: "s-A" }), PLANNING_GATE_WARNING,
      "在做项缺 check ⇒ 软门必须警告（判据 = 在做 only）")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-10：软门「无」态 —— 零警告 ═════════════

test("T52-10: 有在做任务且 check 非空 ⇒ 零警告（回执逐字不变）；别人的在做与「仅已接手」都不算在做", () => {
  const ws = freshWs()
  const receipt = "eng_coder delivery (dsh):\n实现完成"
  try {
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", check: "npm test 全绿" })])
    const view = readTasksView(ws)
    assert.equal(planningGateWarning({ tasksView: view, sessionId: "s-A" }), "", "有在做且 check 非空 ⇒ 零警告")
    const out = withPlanningGate(receipt, { session: { id: "s-A", header: { cwd: ws } } })
    assert.equal(out, receipt, "零警告 ⇒ 回执必须逐字不变")
    assert.ok(!out.includes("⚠️"), "零警告时不得出现警告符号")
    // 阴性对照：把归属换成别的会话 ⇒ 本会话又没有在做项了 ⇒ 警告回来（判据是本会话作用域）
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-B", createdBy: "s-B", check: "npm test 全绿" })], 2)
    assert.equal(withPlanningGate(receipt, { session: { id: "s-A", header: { cwd: ws } } }),
      receipt + "\n\n" + PLANNING_GATE_WARNING, "★ 别人的在做不算本会话的在做（作用域判据）")
    // ★ §16#1 / §16#8 负控：只有「已接手」⇒ 软门**警告**（软门判据 = 在做 only），
    //   但便签「当前」行**仍显示它**（US-2 / §13#8 的便签面允许 在做/已接手 —— 两个面口径不同）。
    seedLedger(ws, [task("t-1", { status: "已接手", owner: "s-A", createdBy: "s-A", check: "npm test 全绿" })], 3)
    const handedView = readTasksView(ws)
    assert.equal(planningGateWarning({ tasksView: handedView, sessionId: "s-A" }), PLANNING_GATE_WARNING,
      "★ 只有已接手 ⇒ 软门必须警告（不得算作在做）")
    const handedCard = buildPlanningCard({ tasksView: handedView, sessionId: "s-A" })
    const handedCur = lineStartingWith(handedCard, PLANNING_CARD_HEAD + " 当前：")
    assert.ok(handedCur && handedCur.includes("t-1") && handedCur.includes("已接手"),
      "已接手仍必须出现在便签当前行：" + handedCur)
    assert.equal(withPlanningGate(receipt, { session: { id: "s-A", header: { cwd: ws } } }),
      receipt + "\n\n" + PLANNING_GATE_WARNING, "只有已接手 ⇒ 派活回执仍追加软门警告")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-13：FR-3 单通道（分模式段落断言） ═════════════

test("T52-13: FR-3 单通道 —— 标准模式不含 [规划]；工程模式**只多出**便签（段落断言，不锁整串）", () => {
  const adLine = "[thincoder 目标]\n<untrusted_objective>把台账变成计划</untrusted_objective>\n审计句：只有判据真跑过才算完成。"
  const digest = "[thincoder 任务台账] rev=5｜待你决策 1·在做 1·卡住 0·完成 2\n■ t-3[在做] 实现 S2"
  const base = assembleInjection(adLine, digest)
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-3", { status: "在做", owner: "s-A", createdBy: "s-A", title: "实现 S2" }),
      task("t-9", { kind: "decision", status: "待办", owner: "s-A", createdBy: "s-A", title: "选方案" }),
    ], 5)
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    const std = composeInjectionForMode(base, card, false)
    const eng = composeInjectionForMode(base, card, true)
    // ① 标准模式：原贡献逐字、且无任何 [规划] 行
    assert.equal(std, base, "标准模式必须是原贡献逐字（两段都在场时同样成立）")
    assert.ok(!linesOf(std).some((l) => l.startsWith(PLANNING_CARD_HEAD)), "标准模式不得含 [规划] 行")
    // ② 工程模式：**只多出便签**（去掉尾部便签段后与标准模式逐字相同），且 [规划] 恰一条
    assert.equal(eng.slice(0, eng.length - card.length - 1), std, "工程模式 = 标准模式 + 尾部便签（其余逐字相同）")
    assert.equal(linesOf(eng).filter((l) => l.startsWith(PLANNING_CARD_HEAD)).length, 1,
      "工程模式恰多**一行** [规划]（便签首行）——不新开段落、不重复注入")
    // ③ 段落边界：便签以**单行分隔**并入（不插空行、不新开 section 头）
    assert.ok(eng.includes("\n" + PLANNING_CARD_HEAD), "便签以单行分隔并入既有贡献")
    assert.ok(!eng.includes("\n\n" + PLANNING_CARD_HEAD), "不得以空行新开段落（仍是同一条 context 贡献）")
    assert.ok(eng.length <= INJECT_TOTAL_MAX_CHARS_ENGINEERING, "工程模式总长 ≤ 1712")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-11：v1 永不调用 planningCall ═════════════

test("T52-11: v1 传了 planningCall 也**不调用**（spy 0 次；v2 缝只留形状）", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" })])
    let calls = 0
    const spy = async () => { calls += 1; return "v2 计划"; }
    const card = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A", planningCall: spy })
    assert.equal(calls, 0, "v1 绝不调用 planningCall（实测 " + calls + " 次）")
    assert.ok(!card.includes("v2 计划"), "返回值不得来自 planningCall")
    assert.ok(card.length > 0, "阴性对照：便签本身必须产出了内容（否则上一条是恒真）")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-12：纯函数（入参 / 盘上字节都不变） ═════════════

test("T52-12: 便签纯函数 —— 调用前后入参深相等、盘上字节不变、两次调用逐字相同", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" }),
      task("t-2", { status: "卡住", owner: "s-A", createdBy: "s-A", blockedReason: "等", blockedBy: "self" }),
      task("t-3", { kind: "decision", status: "待办", owner: "s-B", createdBy: "s-B" }),
      task("t-4", { status: "在做", owner: "s-B", createdBy: "s-B" }),
    ], 7)
    const view = readTasksView(ws)
    const snapshot = JSON.parse(JSON.stringify(view))
    const shaBefore = tasksFileSha256(ws)
    const a = buildPlanningCard({ tasksView: view, sessionId: "s-A", signal: { lastReview: "FAIL" } })
    const b = buildPlanningCard({ tasksView: view, sessionId: "s-A", signal: { lastReview: "FAIL" } })
    assert.equal(a, b, "两次调用必须逐字节相同（确定性：无时间戳 / 无随机）")
    assert.deepEqual(view, snapshot, "★ 入参必须原样（不得就地排序 / 改字段）")
    assert.equal(tasksFileSha256(ws), shaBefore, "★ 便签零写入（盘上字节前后相同）")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═════════════ T52-15：双会话作用域（只列不 claim） ═════════════

test("T52-15: A 的在做不成为 B 的当前；claimable 只进「待接手」；构造便签不 claim（零写入）", () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: "A 的活" }),
      task("t-2", { status: "在做", owner: "s-B", createdBy: "s-B", title: "B 的活" }),
      task("t-3", { status: "完成", owner: "s-B", createdBy: "s-B", evidence: "跑过了" }),
      task("t-4", { status: "待办", owner: null, title: "无归属的一条" }),
    ], 3)
    const view = readTasksView(ws)
    const shaBefore = tasksFileSha256(ws)
    const cardA = buildPlanningCard({ tasksView: view, sessionId: "s-A" })
    const cardB = buildPlanningCard({ tasksView: view, sessionId: "s-B" })
    const curA = lineStartingWith(cardA, PLANNING_CARD_HEAD + " 当前：")
    const curB = lineStartingWith(cardB, PLANNING_CARD_HEAD + " 当前：")
    assert.ok(curA.includes("t-1"), "A 的当前 = 自己的在做：" + curA)
    assert.ok(!curA.includes("t-2"), "★ B 的在做不得成为 A 的当前：" + curA)
    assert.ok(curB.includes("t-2"), "B 的当前 = 自己的在做：" + curB)
    assert.ok(!curB.includes("t-1"), "★ A 的在做不得成为 B 的当前：" + curB)
    // 待接手：对方的未完成 + 无归属的都进列表（只列），完成的（t-3）不进
    const claimB = lineStartingWith(cardB, "待接手：")
    assert.ok(claimB && claimB.includes("t-1"), "A 的在做必须出现在 B 的「待接手」：" + claimB)
    assert.ok(claimB.includes("t-4"), "无归属的未完成条目同样可接手：" + claimB)
    assert.ok(!claimB.includes("t-3"), "完成的条目不进「待接手」：" + claimB)
    // 不自动接手：构造便签全程零写入，owner 原样
    assert.equal(tasksFileSha256(ws), shaBefore, "★ 便签只列不 claim（盘上字节前后相同）")
    const t1 = readTasksView(ws).tasks.find((t) => t.id === "t-1")
    assert.equal(t1.owner, "s-A", "★ 构造便签不得改动归属（未自动接手）")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})


// ═════════════ T52-14：登记与计数锚（新档 + guard-e 清单 + 台账 §三 行） ═════════════

test("T52-14: 登记锚 —— 新档已在 guard-e 的 T-E19 清单与台账 §三 处置行里（计数格的等值由 T-LC2 用 fs 独立算得）", () => {
  const guardSrc = readFileSync(join(PLUGIN_DIR, "test", "guard-e.test.mjs"), "utf8")
  assert.ok(guardSrc.includes('"planning-card.test.mjs"'),
    "T-E19 的登记清单必须含本档（多一个越界、少一个改名/删除 —— 登记闸会红）")
  const ledger = readFileSync(join(PLUGIN_DIR, "docs", "test-lifecycle.md"), "utf8")
  const row = ledger.split("\n").find((l) => l.startsWith("| planning-card.test.mjs |"))
  assert.ok(row, "台账 §三 必须有本档的处置行（落地即登记：新增档不得攒到最后补）")
  const cells = row.split("|").map((c) => c.trim())
  assert.equal(cells[1], "planning-card.test.mjs", "第 1 列必须逐字是本档文件名")
  const declared = Number(cells[2])
  assert.ok(Number.isInteger(declared) && declared > 0,
    "用例数格必须是正整数（实测 " + JSON.stringify(cells[2]) + "）；它与 fs 实测的等值由 T-LC2 钉住")
  assert.ok(cells[3] === "②" && cells[4] === "standing", "层/处置两格必须是 ② / standing（对外可感行为 · 常驻）")
  // 谓词自证：本档确实住着 T52 腿、且台账理由格点名了本批（否则上面全是空转断言）
  const self = readFileSync(join(PLUGIN_DIR, "test", "planning-card.test.mjs"), "utf8")
  assert.ok(self.includes("T52-1"), "谓词自证：本档确实住着 T52 腿")
  assert.ok(cells[6].includes("批 52"), "理由格必须点名本批（登记不是只加一行）")
})

// ═════════════ T52-16：团队黑板边界（不读、不混） ═════════════

test("T52-16: 本模块零 IO、不读团队黑板 team/<队名>/tasks.md；盘上存在该文件也不影响输出", () => {
  const src = stripComments(readFileSync(join(PLUGIN_DIR, "lib", "planning-card.mjs"), "utf8"))
  // 谓词自证（防「扫描面为空 ⇒ 恒真」）：剥注释后仍有实质代码，且复用台账谓词
  assert.ok(src.length > 500, "扫描面非空（剥注释后实测 " + src.length + " 字符）")
  assert.ok(src.includes("isClaimableBy("), "谓词自证：归属/可接手判据确实来自台账模块")
  for (const banned of ["node:fs", "readFileSync", "readdirSync", "node:path"]) {
    assert.ok(!src.includes(banned), "本模块必须零 IO，实测命中 " + JSON.stringify(banned))
  }
  assert.ok(!/team/i.test(src), "本模块不得触碰团队黑板（代码面无 team 引用——注释里的「不读」声明已剥掉）")

  // 行为面：工作区里放了团队黑板文件，便签输出与没有它时**逐字相同**（读不到 = 不混入）
  const ws = freshWs()
  const ws2 = freshWs()
  try {
    const tasks = [
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A" }),
      task("t-2", { status: "待办", owner: "s-B", createdBy: "s-B" }),
    ]
    seedLedger(ws, tasks)
    seedLedger(ws2, tasks)
    mkdirSync(join(ws2, "team", "demo"), { recursive: true })
    writeFileSync(join(ws2, "team", "demo", "tasks.md"), "t-1 | 在做 | 团队黑板里的一条（本模块不得读）\n", "utf8")
    const withTeam = buildPlanningCard({ tasksView: readTasksView(ws2), sessionId: "s-A" })
    const withoutTeam = buildPlanningCard({ tasksView: readTasksView(ws), sessionId: "s-A" })
    assert.equal(withTeam, withoutTeam, "★ 团队黑板不得混进便签（两棵树同一台账 ⇒ 逐字相同）")
    assert.ok(!withTeam.includes("团队黑板里的一条"), "团队黑板的正文不得出现在便签里")
  } finally {
    rmSync(ws, { recursive: true, force: true })
    rmSync(ws2, { recursive: true, force: true })
  }
})
