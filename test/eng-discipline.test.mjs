// eng-discipline.test.mjs — 批 50：工程模式自动建单（FR-1 · AG-9/AG-9b/AG-12）、
// eng_coder 派发硬闸（FR-2 · AG-10）、会诊工作区变更检测（FR-3 · AG-11/AG-11b/AG-11c）的落点。
// 设计档：docs/2026-12-08-eng-discipline-design.md（§八 防偏离锚表 = 本档逐条清单）
// 需求档：docs/2026-12-08-eng-discipline-requirements.md
//
// 纪律（与既有档同款）：
//   · 零网络 / 零真实 LLM / 零真实子代理：所有派发面都是收集器 stub；
//   · 台账、状态、会诊产物一律落**临时目录**（mkdtemp）——绝不写本仓 .thincoder/ 与真实 DSH_HOME；
//   · 每条断言都对应设计档 §八 的一个锚，且每条腿都写明「删掉被测那一行 ⇒ 它变红」的变异方向。
//
// 批 61（会诊变更检测加强 + 平台只读需求档 · 设计档 docs/2026-12-12-consult-watch-design.md）：
//   AG-54…AG-57 = FR-1/2/3 的机验锚（清单上限 20 / 每段封顶 / 目录分布 / 只检测不阻止不归因），
//   AG-58 = FR-4 的载体验证（docs/ops/ 需求档存在且六节齐全）。四条落在本档是因为本档已承载
//   AG-11/11b/11c 的变更检测锚（同一段落合成器）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"
import { dropSession, sessionState } from "../lib/state.mjs"
import {
  ensureEngTask, engEnterTaskNote, engineeringToggle,
} from "../lib/eng.mjs"
import {
  applyTaskCreate, applyTaskTransition, applyTaskUpdate, listBySession, readTasksView,
} from "../lib/tasks.mjs"
import {
  ENG_SKELETON_TITLE, ENG_PLACEHOLDER_CHECK,
  ENG_GATE_NO_DOING_TEXT, engGatePlaceholderText, engGateReadFailedText,
} from "../lib/tool-tasks.mjs"
import { engDispatchGate } from "../lib/planning-card.mjs"
// 端到端腿走**真实注册的工具 execute**（与 session-state.test.mjs 的 advisor_config 腿同款）——
// 断言的是接线，不是手搓的中间函数。
import { apply } from "../lib/index.mjs"
// 批 50 / FR-3：会诊双读数变更检测（受测对象 = consult.mjs 的生产站点，非手搓等价物）。
import {
  startConsultSession, cleanupConsultSessions, workspaceChangeSegment,
  summarizeDirs, CONSULT_WS_CHANGE_LIST_MAX,
} from "../lib/consult.mjs"

// 真实 profile 一律屏蔽：本档除显式传入的临时目录外，不触碰任何 $DSH_HOME（进程内生效）。
process.env.DSH_HOME = ""

const mkTmp = (p) => mkdtempSync(join(tmpdir(), p))
const rmTmp = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* 已清理 */ } }

/** 临时工作区 + agent stub（cwd = 该工作区；台账落 <ws>/.thincoder/tasks.json）。 */
function makeWsAgent(sid = "b50-" + randomUUID()) {
  const ws = mkTmp("thincoder-b50-ws-")
  // ★ 评审 #1：调用点解构了 home（:205/:215）并把它当 storPathOverride 传入，
  //   而本函数此前不返回它 ⇒ home===undefined、按存储隔离写的断言实际靠进程级 DSH_HOME="" 兜底。
  //   这里补上真实临时 home，让「存储隔离」名副其实（finally 里的 rmTmp(home) 也随之成立）。
  const home = mkTmp("thincoder-b50-home-")
  return {
    ws,
    home,
    sid,
    agent: { session: { id: sid, header: { cwd: ws }, deriveMessages: () => [] }, options: { provider: "p", model: "m" } },
  }
}

/** 本会话条目（腿里只用真实读函数，不自己解析 tasks.json）。 */
const mineOf = (ws, sid) => listBySession(ws, sid)

/**
 * apply() 接线用 fake ctx：捕获注册的工具与派发请求；\`get\` 恒返回 null ⇒ jobs / agents / 命令
 * 服务一律「缺席」，走各自既有降级分支（与生产容错同形）。
 */
function makeCtx(report = "delivered ok\n\nTouched files: lib/a.mjs") {
  const registered = []
  const started = []
  const handlers = new Map()
  return {
    registered,
    started,
    on: (ev, fn) => { if (!handlers.has(ev)) handlers.set(ev, []); handlers.get(ev).push(fn); return () => {} },
    emit: (ev, payload) => { for (const fn of handlers.get(ev) ?? []) fn(payload) },
    effect: (fn) => { const d = fn?.(); return () => d?.() },
    systemPrompt: { section: () => () => {}, context: () => () => {} },
    tools: { register: (t) => { registered.push(t); return () => {} } },
    get: () => null,
    subagents: {
      async start(kind, req) {
        started.push({ kind, req })
        return {
          result: Promise.resolve({ output: [{ type: "text", text: report }], stopReason: "completed", diagnostic: null }),
          dispose: async () => {},
        }
      },
    },
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: "off" }, { id: "low" }, { id: "medium" }, { id: "high" }, { id: "max" }], defaultEffort: "low" } }
      },
    },
  }
}

/** 工程模式 ON + 有效设计令牌（两段式 uuid:expiresAt）——既有 eng 夹具同形。 */
function makeEngState(sid) {
  const state = sessionState(sid)
  state.engineering = true
  state.designToken = randomUUID() + ":" + (Date.now() + 3600_000)
  return state
}

/** 建一条「在做」条目（三步合法迁移：待办 → 已接手 → 在做）并返回 id。 */
function makeDoingTask(ws, sid, title, check) {
  const c = applyTaskCreate(ws, { kind: "work", title, check, expectedRev: readTasksView(ws).rev, sessionId: sid })
  assert.equal(c.ok, true, "前置：建单成功（" + JSON.stringify(c) + "）")
  assert.equal(applyTaskTransition(ws, { id: c.id, to: "已接手", expectedRev: readTasksView(ws).rev }).ok, true)
  assert.equal(applyTaskTransition(ws, { id: c.id, to: "在做", expectedRev: readTasksView(ws).rev }).ok, true)
  return c.id
}

/** 取已注册的工具（取不到即红——注册面缺失比断言失败更好定位）。 */
const toolOf = (ctx, name) => {
  const t = ctx.registered.find((x) => x.name === name)
  assert.ok(t, name + " 必须已注册")
  return t
}

// ═════════ AG-9 / AG-12：eng enter 自动建骨架（1 条 · 待办 · 既有写门） ═════════

test("AG-9 / AG-12: eng enter 建**恰 1 条**骨架（status=待办 · 常量 check · createdBy=本会话 · rev+1）；再进仍 1 条", () => {
  const { ws, sid, agent } = makeWsAgent()
  try {
    assert.equal(readTasksView(ws).rev, 0, "前置：空工作区 rev=0")
    const note1 = engEnterTaskNote(agent)
    const view1 = readTasksView(ws)
    assert.equal(view1.tasks.length, 1, "进一次 ⇒ 台账恰 1 条（AG-9 前半）：" + JSON.stringify(view1.tasks))
    const t = view1.tasks[0]
    assert.equal(t.title, ENG_SKELETON_TITLE, "标题 = 固定骨架标题")
    assert.equal(t.status, "待办", "★ D1：骨架状态固定「待办」（不得自动置「在做」——那会让进入模式本身成为派发许可）")
    assert.equal(t.check, ENG_PLACEHOLDER_CHECK, "check = 固定占位常量（全等比较的单一字面）")
    assert.equal(t.kind, "work")
    assert.equal(t.createdBy, sid, "AG-12：createdBy = 本会话（走既有写门的归属语义）")
    assert.equal(t.owner, sid, "建单时 owner = createdBy")
    assert.equal(view1.rev, 1, "AG-12：rev 递增（0 → 1 ⇒ 确实经 applyTaskCreate 的 rev 门）")
    assert.ok(note1.includes(t.id) && note1.includes("待办"), "回执点名 id 与状态：" + note1)
    // 再进一次 ⇒ 幂等（N-1）
    const note2 = engEnterTaskNote(agent)
    const view2 = readTasksView(ws)
    assert.equal(view2.tasks.length, 1, "★ AG-9 后半：再进仍是 1 条（骨架是「待办」，只看「在做」的判据会在这里再建一条）")
    assert.equal(view2.rev, 1, "幂等成立 ⇒ 第二次连一次写都没有（rev 不动）")
    assert.equal(note2, "", "无需建单 ⇒ 不追加任何文案")
    // ★ AG-12 的「applyTaskCreate 被调用恰 1 次」：白盒计数——建单若旁路写盘，就走不到这个 add 钩子（计数 0）。
    const ws2 = mkTmp("thincoder-b50-ws2-")
    try {
      const calls = []
      const r = ensureEngTask({
        sid,
        tasks: {
          listBySession: () => [],
          add: (input) => {
            calls.push(input)
            return applyTaskCreate(ws2, { ...input, expectedRev: readTasksView(ws2).rev, sessionId: sid })
          },
        },
      })
      assert.equal(r.ok, true, "白盒路径建单成功")
      assert.equal(calls.length, 1, "★ AG-12：建单只经既有写门**恰 1 次**（add 钩子被调用一次）")
      assert.deepEqual(Object.keys(calls[0]).sort(), ["check", "kind", "priority", "title"],
        "入参闭集：不带 status / owner（状态由写门置「待办」，归属由 createdBy 语义决定）")
      assert.equal(calls[0].title, ENG_SKELETON_TITLE)
      assert.equal(calls[0].check, ENG_PLACEHOLDER_CHECK)
    } finally { rmTmp(ws2) }
  } finally { rmTmp(ws); dropSession(sid) }
})

test("AG-9 判据二: 本会话已有「在做」条目 ⇒ 不建骨架（作用域 = 本会话，不是整个工作区）", () => {
  const wsAgent = makeWsAgent()
  const otherSid = "b50-other-" + randomUUID()
  try {
    // 本会话已有在做 ⇒ 不建
    makeDoingTask(wsAgent.ws, wsAgent.sid, "本会话的活", "ls")
    const noteMine = engEnterTaskNote(wsAgent.agent)
    const viewMine = readTasksView(wsAgent.ws)
    assert.equal(viewMine.tasks.length, 1, "已有在做 ⇒ 不建骨架（§九 边界「既有在做条目」）：" + JSON.stringify(viewMine.tasks.map((x) => x.title)))
    assert.equal(viewMine.tasks[0].title, "本会话的活")
    assert.equal(noteMine, "", "不建单 ⇒ 无文案")
    // 另一个会话已有在做、本会话没有 ⇒ 本会话照样建（判据只读本会话）
    const ws2 = makeWsAgent()
    try {
      makeDoingTask(ws2.ws, otherSid, "别的会话的活", "ls")
      const note2 = engEnterTaskNote(ws2.agent)
      const view2 = readTasksView(ws2.ws)
      assert.equal(view2.tasks.length, 2, "别的会话的在做不挡本会话建骨架")
      const skeleton = view2.tasks.find((x) => x.title === ENG_SKELETON_TITLE)
      assert.ok(skeleton, "骨架在场")
      assert.equal(skeleton.owner, ws2.sid, "骨架归属本会话")
      assert.ok(note2.includes(skeleton.id), "回执点名本会话骨架：" + note2)
      assert.deepEqual(mineOf(ws2.ws, ws2.sid).map((x) => x.title), [ENG_SKELETON_TITLE],
        "listBySession 只返回本会话条目（不把别人的活算进来）")
    } finally { rmTmp(ws2.ws); dropSession(ws2.sid) }
  } finally { rmTmp(wsAgent.ws); dropSession(wsAgent.sid); dropSession(otherSid) }
})

test("AG-9 变异自证: 把幂等读面换成恒空 ⇒ 第二次会再建一条（证明「1 条」来自判据，不是巧合）", () => {
  const { ws, sid } = makeWsAgent()
  try {
    // 「去掉幂等判断」的等价形态：读面恒空 ⇒ 两条判据都看不见已有条目。
    const blind = {
      sid,
      tasks: {
        listBySession: () => [],
        add: (input) => applyTaskCreate(ws, { ...input, expectedRev: readTasksView(ws).rev, sessionId: sid }),
      },
    }
    assert.equal(ensureEngTask(blind).ok, true, "第一次建单成功")
    assert.equal(ensureEngTask(blind).ok, true, "第二次（盲读面）仍会建 ⇒ 判据缺失时幂等性不复存在")
    assert.equal(readTasksView(ws).tasks.length, 2, "变异后 ⇒ 2 条（真实路径的 1 条依赖幂等判据）")
  } finally { rmTmp(ws); dropSession(sid) }
})

test("AG-9b: 台账不可写 ⇒ **告警但不阻断**（enter 仍成功、返回 ⚠ 行、不抛）", () => {
  const { ws, home, sid, agent } = makeWsAgent()
  try {
    // 让 .thincoder 成为**文件**：原子写建不了目录 ⇒ applyTaskCreate 必 write-failed（真实失败面，不靠 mock）
    writeFileSync(join(ws, ".thincoder"), "occupied")
    let note = ""
    assert.doesNotThrow(() => { note = engEnterTaskNote(agent) }, "建单失败不得抛（AG-9b 的「不阻断」）")
    assert.ok(note.includes("⚠"), "告警文案在场：" + note)
    assert.ok(note.includes("未能建单") && note.includes("不阻断"), "告警必须自陈「不阻断」：" + note)
    assert.ok(note.includes("硬闸"), "告警必须指向后果（派发会被硬闸拒绝）：" + note)
    // 模式本身照常开启（进入模式不依赖台账写成功）
    const out = engineeringToggle(agent, "enter", { storPathOverride: home })
    assert.match(out, /Engineering mode ON/, "进入模式照常成功：" + out)
    assert.ok(!existsSync(join(ws, ".thincoder", "tasks.json")), "写失败 ⇒ 盘上没有台账（不伪装成已建）")
  } finally { rmTmp(ws); rmTmp(home); dropSession(sid) }
})

// ═════════ AG-9（接线）：注册的 eng 工具 enter ⇒ 回执带建单行 + 台账恰 1 条 ═════════

test("AG-9 接线: 注册的 eng 工具 enter ⇒ 回执带建单行、台账恰 1 条（status=待办）；再 enter 仍 1 条", async () => {
  const { ws, sid, agent } = makeWsAgent()
  const ctx = makeCtx()
  try {
    apply(ctx, {})
    const eng = toolOf(ctx, "eng")
    const out1 = await eng.execute({ action: "enter" }, { agent })
    assert.match(out1, /Engineering mode ON/, "既有回执逐字保留：" + String(out1).slice(0, 80))
    assert.ok(out1.includes("工程模式骨架已建"), "回执追加骨架一行：" + out1)
    const view = readTasksView(ws)
    assert.equal(view.tasks.length, 1, "进入模式后看板不再为空（AG-9）：" + JSON.stringify(view.tasks))
    assert.equal(view.tasks[0].status, "待办", "骨架状态 = 待办（不得自动置在做）")
    assert.ok(out1.includes(view.tasks[0].id), "回执点名 id：" + out1)
    // 再进一次 ⇒ 幂等（AG-9 后半的接线面）
    const out2 = await eng.execute({ action: "enter" }, { agent })
    assert.equal(readTasksView(ws).tasks.length, 1, "再 enter 仍 1 条（N-1 幂等）")
    assert.ok(!out2.includes("骨架已建"), "第二次 enter 不再追加建单行：" + out2)
    // exit 不改台账
    await eng.execute({ action: "exit" }, { agent })
    assert.equal(readTasksView(ws).tasks.length, 1, "exit 不建单也不改台账")
  } finally { rmTmp(ws); dropSession(sid) }
})

// ═════════ AG-10：白盒四情形（模式关闭放行 / 无在做 / 占位 check / 写实放行） ═════════

test("AG-10 (白盒): 闸门谓词四情形 + 多条在做（任一写实即放行；全占位 ⇒ 文案点名条数）", () => {
  // ① 工程模式关闭 ⇒ 放行（作用域；把闸扩到标准模式这条就红）
  assert.equal(engDispatchGate({ engineering: false, tasks: [], ledgerError: null }), null, "模式关闭 ⇒ 放行")
  assert.equal(engDispatchGate({ engineering: undefined, tasks: [] }), null, "缺省（未翻转）⇒ 放行")
  // ② 工程模式开启 + 无「在做」⇒ 拒
  const noDoing = engDispatchGate({ engineering: true, tasks: [{ id: "t-1", status: "待办", check: "x" }] })
  assert.equal(noDoing, ENG_GATE_NO_DOING_TEXT, "无在做 ⇒ 拒发文案")
  // ③ 在做 + 占位 check ⇒ 拒（占位 = 假证据，D2 判据之二）
  const placeholder = engDispatchGate({ engineering: true, tasks: [{ id: "t-1", status: "在做", check: ENG_PLACEHOLDER_CHECK }] })
  assert.equal(placeholder, engGatePlaceholderText(1), "占位 check ⇒ 拒发且点名 1 条")
  assert.ok(placeholder.includes("1 条「在做」"), "文案自带条数：" + placeholder)
  // ③b 在做 + 空 check（旧台账 / 被篡改 ⇒ 不写实）
  assert.ok(engDispatchGate({ engineering: true, tasks: [{ id: "t-1", status: "在做", check: "   " }] }) !== null, "空 check ⇒ 拒")
  // ④ 在做 + 写实 check ⇒ 放行
  assert.equal(engDispatchGate({ engineering: true, tasks: [{ id: "t-1", status: "在做", check: "node --test test/eng-discipline.test.mjs" }] }), null, "写实 ⇒ 放行")
  // ⑤ 多条在做：任一写实即放行（§六 评审 #13：按「最近更新」会误拒）
  assert.equal(engDispatchGate({
    engineering: true,
    tasks: [
      { id: "t-1", status: "在做", check: ENG_PLACEHOLDER_CHECK },
      { id: "t-2", status: "在做", check: "ls" },
    ],
  }), null, "多条在做、其中一条写实 ⇒ 放行")
  // ⑤b 多条在做全占位 ⇒ 拒且点名「2 条」
  assert.equal(engDispatchGate({
    engineering: true,
    tasks: [{ id: "t-1", status: "在做", check: ENG_PLACEHOLDER_CHECK }, { id: "t-2", status: "在做", check: "" }],
  }), engGatePlaceholderText(2), "全占位 ⇒ 拒发并点名 2 条")
  // ⑥ 台账读失败 ⇒ fail-closed（不是放行、也不是「没有在做」的文案）
  const readFail = engDispatchGate({ engineering: true, tasks: null, ledgerError: "tasks.json 畸形" })
  assert.equal(readFail, engGateReadFailedText("tasks.json 畸形"), "读失败 ⇒ fail-closed 专项文案")
  assert.ok(!readFail.includes(ENG_GATE_NO_DOING_TEXT.slice(0, 20)), "读失败不得伪装成「没有在做」")
  // 变异方向：删掉 ledgerError 分支 ⇒ ⑥ 的区分断言红；删掉 engineering 守卫 ⇒ ① 红；
  //           some 改成 every ⇒ ⑤ 红；占位全等改成「包含」判 ⇒ ③b 之外还须看 t.check 含占位字样的用户输入。
})

// ═════════ AG-10（端到端）：拒绝时**零子代理**；写实才派发 ═════════

test("AG-10 (端到端): 工程模式无在做 / 占位 check ⇒ 拒发且**零子代理**；check 写实 ⇒ 照常派发；模式关闭 ⇒ 硬闸不生效", async () => {
  const { ws, sid, agent } = makeWsAgent()
  const ctx = makeCtx()
  try {
    apply(ctx, {})
    const coder = toolOf(ctx, "eng_coder")
    const state = makeEngState(sid)
    const args = { task: "实现设计档", designToken: state.designToken }

    // (1) 工程模式 ON + 台账无「在做」⇒ 拒 + 零子代理
    const r1 = await coder.execute(args, { agent })
    assert.equal(r1, ENG_GATE_NO_DOING_TEXT, "无在做 ⇒ 硬闸拒绝文本（不是告警）：" + String(r1).slice(0, 120))
    assert.equal(ctx.started.length, 0, "★ 拒绝时**零子代理**（runEngCoder 未被调用）")

    // (2) 骨架进到「在做」但 check 是占位 ⇒ 拒 + 零子代理
    engEnterTaskNote(agent)
    const skel = readTasksView(ws).tasks.find((t) => t.title === ENG_SKELETON_TITLE)
    assert.ok(skel, "前置：骨架在场")
    assert.equal(applyTaskTransition(ws, { id: skel.id, to: "已接手", expectedRev: readTasksView(ws).rev }).ok, true)
    assert.equal(applyTaskTransition(ws, { id: skel.id, to: "在做", expectedRev: readTasksView(ws).rev }).ok, true)
    const r2 = await coder.execute(args, { agent })
    assert.equal(r2, engGatePlaceholderText(1), "占位 check ⇒ 拒绝文本：" + String(r2).slice(0, 120))
    assert.equal(ctx.started.length, 0, "★ 拒绝时零子代理（占位按假证据处理）")

    // (3) 把 check 写实（走既有写门）⇒ 放行并真的派发
    const up = applyTaskUpdate(ws, { id: skel.id, patch: { check: "node --test test/eng-discipline.test.mjs" }, expectedRev: readTasksView(ws).rev })
    assert.equal(up.ok, true, "前置：check 写实成功（" + JSON.stringify(up) + "）")
    const r3 = await coder.execute(args, { agent })
    assert.ok(String(r3).includes("eng_coder delivery:"), "写实 ⇒ 照常派发：" + String(r3).slice(0, 120))
    assert.equal(ctx.started.length, 1, "★ 放行 ⇒ 恰一次派发")

    // (4) 工程模式关闭 + 台账无在做 ⇒ **硬闸不生效**：拒绝只能来自既有的「工程模式 OFF」前置检查
    //     （lib/eng.mjs 的 runEngCoder 第一条前置），不得是本闸的文案。
    //     ★ 设计档 §四 D2 说「关闭 ⇒ 不拦」，而既有实现里标准模式的 eng_coder 本身被
    //     「engineering mode is OFF」拒 —— 故本腿断言的是**归因**（哪一句拒），不是「派发成功」。
    const sid4 = "b50-std-" + randomUUID()
    const ws4 = makeWsAgent(sid4)
    const ctx4 = makeCtx()
    try {
      apply(ctx4, {})
      const st4 = sessionState(sid4)
      st4.engineering = false
      st4.designToken = randomUUID() + ":" + (Date.now() + 3600_000)
      const r4 = await toolOf(ctx4, "eng_coder").execute({ task: "标准模式实现", designToken: st4.designToken }, { agent: ws4.agent })
      assert.ok(String(r4).includes("Error: engineering mode is OFF"), "标准模式 ⇒ 既有前置拒绝（文案归属既有实现）：" + String(r4).slice(0, 140))
      assert.ok(!String(r4).includes(ENG_GATE_NO_DOING_TEXT), "★ 硬闸在标准模式**不生效**（拒绝不得由本闸产生）：" + String(r4).slice(0, 140))
      assert.equal(ctx4.started.length, 0, "标准模式路径未进入本闸的派发面")
    } finally { rmTmp(ws4.ws); dropSession(sid4) }
  } finally { rmTmp(ws); dropSession(sid) }
})

test("AG-10 读面失败: 台账畸形 ⇒ listBySession 抛、硬闸 fail-closed 拒发且零子代理", async () => {
  const { ws, sid, agent } = makeWsAgent()
  const ctx = makeCtx()
  try {
    mkdirSync(join(ws, ".thincoder"))
    writeFileSync(join(ws, ".thincoder", "tasks.json"), "{ not json")
    const state = makeEngState(sid)
    apply(ctx, {})
    const r = await toolOf(ctx, "eng_coder").execute({ task: "实现", designToken: state.designToken }, { agent })
    assert.ok(String(r).startsWith("Error: 台账读取失败"), "读失败 ⇒ fail-closed 专项文案（不是「没有在做」）：" + String(r).slice(0, 140))
    assert.equal(ctx.started.length, 0, "★ 读失败 ⇒ 零子代理")
    assert.throws(() => listBySession(ws, sid), /台账读失败/, "读面把「读不到」与「没有条目」分开（错误可被上游转告警/拒发）")
  } finally { rmTmp(ws); dropSession(sid) }
})
// ═════════ FR-3 / AG-11…AG-11c：会诊工作区变更检测（双读数 · 全 settle 路径） ═════════

/**
 * 会诊夹具：假 subagents（立即完成）+ 假 jobs（收集 run 体）+ 临时 cwd/dshHome。
 * snapshot 注入缝 = workspaceSnapshotOpts.execFile（生产不传 ⇒ 真 git）；status 读数按调用次序脚本化
 * ——每次快照恰好一次 status + 一次 rev-parse（workspace-fingerprint.mjs 的 git 腿顺序）。
 */
function makeConsultDeps({ statusOutputs, onStatus, cwd: cwdOverride, gitMarker = false } = {}) {
  const cwd = cwdOverride ?? mkTmp("thincoder-b50-consult-")
  // 注入式腿必须有 .git 标记：hasGitWorktree 是**真路径**的前置判据（非 git ⇒ 直接「无法检测」），
  // 它不被注入缝绕过 —— 这也正是 AG-11c 用「无 .git」造出非 git 场景的方式。
  if (gitMarker) mkdirSync(join(cwd, ".git"))
  const dshHome = mkTmp("thincoder-b50-consult-home-")
  const specs = []
  const sessionId = "b50-consult-" + randomUUID()
  const state = sessionState(sessionId)
  let statusCalls = 0
  const execFile = async (file, args) => {
    if (Array.isArray(args) && args[0] === "status") {
      const idx = statusCalls++
      if (typeof onStatus === "function") onStatus(idx, cwd)
      return Array.isArray(statusOutputs) ? String(statusOutputs[idx] ?? statusOutputs[statusOutputs.length - 1] ?? "") : ""
    }
    if (Array.isArray(args) && args[0] === "rev-parse") return ""
    return ""
  }
  const jobs = {
    start(spec) {
      const hooks = spec.run()
      specs.push(hooks)
      return "consult-" + specs.length
    },
  }
  const subagents = {
    async start() {
      return {
        result: Promise.resolve({ output: [{ type: "text", text: "reply-ok" }], stopReason: "completed", diagnostic: null }),
        dispose: async () => {},
      }
    },
  }
  const deps = {
    ctx: {
      subagents,
      get: (svc) => (svc === "jobs" ? jobs : null),
    },
    agent: { session: { id: sessionId, header: { cwd }, deriveMessages: () => [] }, options: { provider: "p", model: "m" } },
    config: { consultModels: [{ provider: "p", model: "m" }] },
    state,
    dshHome,
    workspaceSnapshotOpts: { execFile },
  }
  return { cwd, dshHome, deps, jobs, specs, state, sessionId, statusCalls: () => statusCalls }
}

const cleanupConsult = (h) => {
  cleanupConsultSessions(h.state)
  dropSession(h.sessionId, (s) => cleanupConsultSessions(s))
  rmTmp(h.cwd)
  rmTmp(h.dshHome)
}

test("AG-11: 会诊前脏工作区 + 会诊中新增 ⇒ digest **只报新增**；会诊中未改动 ⇒ **不出现该段**", async () => {
  // (1) 只报新增：before = 只有脏档 a.js；after = a.js 未变 + 新增 b.js
  const h1 = makeConsultDeps({ statusOutputs: [" M a.js\0", " M a.js\0?? b.js\0"], gitMarker: true })
  try {
    writeFileSync(join(h1.cwd, "a.js"), "x")
    writeFileSync(join(h1.cwd, "b.js"), "y")
    const s = await startConsultSession(h1.deps, "问题", undefined)
    const digest = String((await h1.specs[0].done)?.output ?? "")
    assert.ok(digest.includes("[workspace change]"), "有改动 ⇒ 该段在场：" + digest.slice(0, 400))
    assert.ok(digest.includes("新增 1 个"), "新增段报 1 个：" + digest.slice(0, 400))
    assert.ok(digest.includes("b.js"), "新增文件被点名")
    assert.ok(!digest.includes("a.js"), "★ AG-11：**只报新增**——会诊前就已脏且未再变的 a.js 不得出现在该段")
    assert.ok(!digest.includes("已脏再变："), "没有「已脏再变」⇒ 该子段不出现")
    assert.ok(digest.includes("检测范围：本工作区 git 可见变更"), "段末固定附检测范围说明（D3 逐字口径）")
    assert.ok(digest.includes("reply-ok"), "digest 的既有形状不变（回复仍在）")
  } finally { cleanupConsult(h1) }

  // (2) 未改动 ⇒ 该段完全不出现（AG-11 后半）
  const h2 = makeConsultDeps({ statusOutputs: [" M a.js\0", " M a.js\0"], gitMarker: true })
  try {
    writeFileSync(join(h2.cwd, "a.js"), "x")
    await startConsultSession(h2.deps, "问题", undefined)
    const digest = String((await h2.specs[0].done)?.output ?? "")
    assert.ok(!digest.includes("[workspace change]"), "★ AG-11：会诊中未改动 ⇒ 该段**不出现**：" + digest.slice(0, 300))
    assert.ok(digest.includes("reply-ok"), "digest 照常合成")
  } finally { cleanupConsult(h2) }
})

test("AG-11b: 会诊前已脏的文件在会诊中**再次变化**（size/mtime）⇒ 在「已脏再变」段点名", async () => {
  // 两次 status 输出**逐字相同**（集合差看不见变化），但第 2 次读数前文件内容变了 ⇒ size/mtime 变。
  const h = makeConsultDeps({
    statusOutputs: [" M a.js\0", " M a.js\0"],
    gitMarker: true,
    onStatus: (idx, cwd) => { if (idx === 1) writeFileSync(join(cwd, "a.js"), "x".repeat(64)) },
  })
  try {
    writeFileSync(join(h.cwd, "a.js"), "x")
    await startConsultSession(h.deps, "问题", undefined)
    const digest = String((await h.specs[0].done)?.output ?? "")
    assert.ok(digest.includes("已脏再变："), "★ AG-11b：必须出现「已脏再变」子段：" + digest.slice(0, 500))
    assert.ok(digest.includes("a.js"), "再次变化的已脏文件被点名")
    assert.ok(digest.includes("新增 0 个"), "集合差口径下新增为 0（变化只能从第二段看见）")
  } finally { cleanupConsult(h) }
})

test("AG-11c: 非 git 工作区 ⇒ digest 写「无法检测（非 git 工作区）」且**不失败**", async () => {
  // ★ 评审 #3：本腿**不是**「不注入 execFile」——makeConsultDeps 无条件注入 workspaceSnapshotOpts.execFile。
  //   实际是：临时目录无 .git ⇒ hasGitWorktree 的纯文件系统判据先返回「非 git」，
  //   注入的 execFile **不可达**。本腿验证的是「非 git 分支先于 git 调用返回」，注释如实改口。
  const h = makeConsultDeps({ statusOutputs: [] })
  try {
    const s = await startConsultSession(h.deps, "问题", undefined)
    const outcome = await h.specs[0].done
    assert.equal(outcome.status, "completed", "★ AG-11c：非 git 不失败（失败信封才是违约）：" + JSON.stringify(outcome.status))
    const digest = String(outcome.output ?? "")
    assert.ok(digest.includes("无法检测（非 git 工作区）"), "digest 明确写无法检测：" + digest.slice(0, 400))
    assert.ok(digest.includes("检测范围：本工作区 git 可见变更"), "同样附检测范围说明")
    assert.ok(digest.includes("reply-ok"), "digest 的既有形状不变")
  } finally { cleanupConsult(h) }
})

test("FR-3 单元: 段落合成器——无变化 ⇒ null；双读数分类（新增/已脏再变/非 git/报错/截断）", () => {
  const snap = (files, extra = {}) => ({ ok: true, kind: "git", files, partial: false, ...extra })
  // 无变化 ⇒ null（AG-11 的判据本体；删掉这条 return null ⇒ 本腿红）
  assert.equal(workspaceChangeSegment(snap({ "a.js": { status: "M", size: 1, mtimeMs: 10 } }), snap({ "a.js": { status: "M", size: 1, mtimeMs: 10 } })), null)
  // 新增
  const added = workspaceChangeSegment(snap({}), snap({ "b.js": { status: "??", size: 2, mtimeMs: 20 } }))
  assert.ok(added.includes("b.js") && added.includes("新增 1 个"), added)
  // 已脏再变（size 变 / mtime 变 / status 变 三种都算）
  for (const after of [
    { status: "M", size: 9, mtimeMs: 10 },
    { status: "M", size: 1, mtimeMs: 99 },
    { status: "MM", size: 1, mtimeMs: 10 },
  ]) {
    const t = workspaceChangeSegment(snap({ "a.js": { status: "M", size: 1, mtimeMs: 10 } }), snap({ "a.js": after }))
    assert.ok(t.includes("已脏再变：") && t.includes("a.js"), "size/mtime/status 任一变化 ⇒ 已脏再变：" + String(t))
  }
  // 已脏文件被删/还原（只出现在 before）⇒ 同样点名（集合差反向）
  const gone = workspaceChangeSegment(snap({ "a.js": { status: "M", size: 1, mtimeMs: 10 } }), snap({}))
  assert.ok(gone.includes("已脏再变：") && gone.includes("删除或已还原"), String(gone))
  // 非 git ⇒ 无法检测（且不是 null：这条必须出段）
  assert.ok(workspaceChangeSegment({ ok: false, kind: "not-git" }, { ok: false, kind: "not-git" }).includes("无法检测（非 git 工作区）"))
  // git 报错 ⇒ 检测失败 + 原因
  const failed = workspaceChangeSegment(snap({}), { ok: false, kind: "error", reason: "锁超时" })
  assert.ok(failed.includes("检测失败") && failed.includes("锁超时"), String(failed))
  // 快照截断 ⇒ 无法完整判断（不冒充「无变化」）
  const trunc = workspaceChangeSegment(snap({}, { partial: true }), snap({}))
  assert.ok(trunc.includes("检测失败") && trunc.includes("截断"), String(trunc))
  // 有界：按导出常量封顶（超限者只报剩余数）。批 61：常量 5 → 20，故夹具改为「常量 + 3」；
  // 上限**本身**由 AG-54（字面 20 个全列）与 AG-55（单段 25 个 ⇒ 列 20 + 另有 5）钉住。
  const many = {}
  for (let i = 0; i < CONSULT_WS_CHANGE_LIST_MAX + 3; i++) many["f" + i + ".js"] = { status: "??", size: i, mtimeMs: i }
  const big = workspaceChangeSegment(snap({}), snap(many))
  assert.ok(big.includes("另有 3 个"), "超出者只报数量（有界，不截断半句）：" + big)
})

// ═════════ 批 61 / FR-1…FR-3：变更检测加强（AG-54…AG-57）· FR-4 需求档（AG-58） ═════════

/** git 快照构造器（键 = 相对路径；与 production 的 takeWorkspaceSnapshot 同形）。 */
const gsnap = (files, extra = {}) => ({ ok: true, kind: "git", files, partial: false, ...extra })

test("AG-54: 单段 20 个改动 ⇒ **全部列出**（不出现「另有」行；回到 5 即红）", () => {
  const names = Array.from({ length: 20 }, (_, i) => "f" + String(i).padStart(2, "0") + ".js")
  const after = {}
  names.forEach((n, i) => { after[n] = { status: "??", size: i + 1, mtimeMs: i + 1 } })
  const seg = workspaceChangeSegment(gsnap({}), gsnap(after))
  assert.ok(seg.includes("新增 20 个"), "新增段报 20 个：" + seg)
  for (const n of names) assert.ok(seg.includes(n), "★ AG-54：20 个必须**逐个**列出（漏 " + n + " ⇒ 红）：" + seg)
  assert.ok(!seg.includes("另有"), "★ 20 个恰在上限内 ⇒ 不得出现「另有」行（常量回到 5 ⇒ 本腿红）：" + seg)
})

test("AG-55: **每段各自封顶**——单段 25 个 ⇒ 该段列 20 + 「另有 5 个」，另一段 3 个全列", () => {
  const addedNames = Array.from({ length: 25 }, (_, i) => "a" + String(i).padStart(2, "0") + ".js")
  const retouchedNames = ["r0.js", "r1.js", "r2.js"]
  const beforeFiles = {}
  const afterFiles = {}
  retouchedNames.forEach((n, i) => {
    beforeFiles[n] = { status: "M", size: 1, mtimeMs: 1 }
    afterFiles[n] = { status: "M", size: 9 + i, mtimeMs: 9 + i }
  })
  addedNames.forEach((n, i) => { afterFiles[n] = { status: "??", size: i + 1, mtimeMs: i + 1 } })
  const seg = workspaceChangeSegment(gsnap(beforeFiles), gsnap(afterFiles))
  const another = seg.split("\n").filter((l) => l.includes("另有"))
  assert.equal(another.length, 1, "★ AG-55：只允许**一个**「另有」行（封顶按段，不是按总数）：" + seg)
  assert.ok(seg.includes("另有 5 个"), "★ 25 − 20 = 5（上限不是 20 ⇒ 本数字变；截断不报剩余 ⇒ 本行消失）：" + seg)
  addedNames.forEach((n, i) => {
    if (i < CONSULT_WS_CHANGE_LIST_MAX) assert.ok(seg.includes(n), "前 20 个必须列出：" + n)
    else assert.ok(!seg.includes(n), "第 " + (i + 1) + " 个不得进明细（只进「另有」计数）：" + n)
  })
  for (const n of retouchedNames) assert.ok(seg.includes(n), "★ 未超限的另一段必须全列：" + n)
})

test("AG-56: 目录分布——一级目录计数降序 / 同数按名升序 / 根文件归「（根）」", () => {
  // 纯函数面（确定性由 deepEqual 的顺序钉住）
  assert.deepEqual(summarizeDirs(["docs/a.md", "docs/b.md", "lib/b.mjs", "x.txt"]),
    [["docs", 2], ["lib", 1], ["（根）", 1]], "计数降序 + 同数按名升序 + 根文件归「（根）」")
  assert.deepEqual(summarizeDirs(["lib/x.mjs", "docs/y.md"]), [["docs", 1], ["lib", 1]],
    "★ 同数按**名升序**（顺序不定 ⇒ 本腿红）")
  assert.deepEqual(summarizeDirs([]), [], "空输入 ⇒ []（后置条件）")
  // 段落面：同一个输入必须产出那一行（缺根 / 顺序不定 ⇒ 红）
  const after = {
    "docs/a.md": { status: "??", size: 1, mtimeMs: 1 },
    "docs/b.md": { status: "??", size: 2, mtimeMs: 2 },
    "lib/b.mjs": { status: "??", size: 3, mtimeMs: 3 },
    "x.txt": { status: "??", size: 4, mtimeMs: 4 },
  }
  const seg = workspaceChangeSegment(gsnap({}), gsnap(after))
  assert.ok(seg.includes("目录分布：docs 2 · lib 1 ·（根）1"),
    "★ AG-56：分布行逐字（一级目录 · 计数降序 · 根归「（根）」）：" + seg)
  // 全是根文件 ⇒ 分布行只出「（根）N」
  const rootOnly = { "p.js": { status: "??", size: 1, mtimeMs: 1 }, "q.js": { status: "??", size: 2, mtimeMs: 2 } }
  assert.ok(workspaceChangeSegment(gsnap({}), gsnap(rootOnly)).includes("目录分布：（根）2"),
    "全是根文件 ⇒ 只出「（根）2」")
})

test("AG-57: 任何出段情形 ⇒ 段末含「只检测」「不阻止」「不归因」三词（非 git 分支同款）", () => {
  const segs = {
    "正常改动": workspaceChangeSegment(gsnap({}), gsnap({ "a.js": { status: "??", size: 1, mtimeMs: 1 } })),
    "非 git": workspaceChangeSegment({ ok: false, kind: "not-git" }, { ok: false, kind: "not-git" }),
    "git 报错": workspaceChangeSegment(gsnap({}), { ok: false, kind: "error", reason: "锁超时" }),
    "快照截断": workspaceChangeSegment(gsnap({}, { partial: true }), gsnap({})),
    "缺读数": workspaceChangeSegment(null, gsnap({})),
  }
  for (const [name, seg] of Object.entries(segs)) {
    for (const w of ["只检测", "不阻止", "不归因"]) {
      assert.ok(String(seg).includes(w), "★ AG-57：" + name + " 段缺「" + w + "」：" + seg)
    }
    assert.ok(String(seg).trimEnd().endsWith("本段只检测、不阻止、不归因（PTC 部署下父侧与子侧写入不可区分）"),
      "★ 该句必须逐字在**段末**（D3 的固定尾注）：" + seg)
  }
})

test("AG-58: 平台只读需求档存在且六节齐全（现象/复现/根因/影响/建议修法/可失败判据）", () => {
  const docPath = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "ops", "2026-12-12-dsh-subagent-readonly-requirement.md")
  assert.ok(existsSync(docPath), "需求档必须存在（US-5 的转述载体）：" + docPath)
  const text = readFileSync(docPath, "utf8")
  for (const h of ["现象", "复现", "根因", "影响", "建议修法", "可失败判据"]) {
    assert.ok(new RegExp("^## " + h, "m").test(text), "★ AG-58：缺节标题「## " + h + "」（六节缺一 ⇒ 红）")
  }
  // 三个要点（D4 逐字）：filePolicy 请求面 / read-only 取值 / 插件侧接线点
  for (const needle of ["filePolicy", "read-only", "activationRequestOf"]) {
    assert.ok(text.includes(needle), "D4 要点必须逐字在场：" + needle)
  }
})
