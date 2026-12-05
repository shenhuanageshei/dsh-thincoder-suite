// advisor-review-fixes.test.mjs — 批 50：advisor 评审修复包（F42 范围键 / 报告定形 /
// 设计评审背景判据 / F41 用户原话一等）。
// 设计档：docs/2026-12-05-advisor-review-fixes-design.md §7（T50-1…T50-20）/
// §10（AC-1…AC-10）/ D1–D10；需求档：2026-12-05-advisor-review-fixes-requirements.md。
// 纪律：零网络、零真实 LLM（deps.llm.stream 桩）、零长等待；DSH_HOME 置空 →
// 所有落盘走 storPathOverride / env 临时目录（不碰真实 $DSH_HOME）；每个用例独立 sessionId。
import { test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { fileURLToPath } from "node:url"
import { dirname, join, resolve } from "node:path"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import {
  runAdvisorReview, codeReviewScopeKey, IMPLICIT_CODE_SCOPE, stripProcessNarration,
  designDocKey, designChainKey, sessionStateViewWithGeneration,
} from "../lib/advisor.mjs"
import { buildAdvisorUserMessage } from "../lib/advisor-msgs.mjs"
import { sessionState, dropSession, restoreSessionState } from "../lib/state.mjs"
import { loadSessionState, resolveSessionStorePath } from "../lib/session-store.mjs"
import { sha256Hex } from "../lib/doc-hash.mjs"

const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
/** 隔离契约（对齐 advisor-config / design-review-guard）：空串 = 显式无 env → 只走 override 临时目录。 */
process.env.DSH_HOME = ""

const mkHome = () => mkdtempSync(join(tmpdir(), "thincoder-b50-"))
const rmHome = (h) => { try { rmSync(h, { recursive: true, force: true }) } catch { /* 已清理 */ } }
const newSid = (tag) => "b50-" + tag + "-" + randomUUID()
const cleanSid = (sid) => { try { dropSession(sid) } catch { /* noop */ } }

/**
 * 持久化形态（D-5）：范围键的 sha256 摘要；`<implicit>` 哨兵同样哈希。
 * 内存态与 session-state.json 都必须是这个形态（原始路径 / 哨兵原文一律不得落盘）。
 */
const persistedScopeKey = (paths, documents, cwd) =>
  sha256Hex(codeReviewScopeKey(paths, documents, cwd) ?? IMPLICIT_CODE_SCOPE)

/** advisor 用 agent stub（路由走 agent options；deriveMessages 空）。 */
function makeAgent(id, cwd = PLUGIN_DIR) {
  return {
    session: { id, header: { cwd }, deriveMessages: () => [] },
    options: { provider: "p", model: "m" },
  }
}

/** 结论面文本：含结论表 ⇒ looksLikeReview 成立（round 推进 + prior 落盘）。 */
const REVIEW_BODY = "| # | Severity | Issue |\n|---|---|---|\n| 1 | 🔵 | B50-MARKER-REVIEW |\n\nVERDICT: PASS"

/** 脚本化 llm stub：每次 stream 返回同一段完成文本；calls 保留 streamOpts（messages 可读）。 */
function reviewLlm(text = REVIEW_BODY) {
  const calls = []
  const llm = {
    calls,
    stream(opts) {
      calls.push(opts)
      return (async function* () {
        yield { type: "block-end", block: { type: "text", text } }
        yield { type: "finish", reason: { kind: "stop" } }
      })()
    },
  }
  return llm
}

/** design 评审 stub：从提示词里取本轮批准码，交给 builder 组装正文（回显位置由用例决定）。 */
function designLlm(builder) {
  const calls = []
  return {
    calls,
    stream(opts) {
      calls.push(opts)
      const userText = opts?.messages?.[0]?.content?.[0]?.text ?? ""
      const m = userText.match(/\[APPROVE:([0-9a-f]{8})\]/)
      const text = builder(m ? m[1] : "00000000")
      return (async function* () {
        yield { type: "block-end", block: { type: "text", text } }
        yield { type: "finish", reason: { kind: "stop" } }
      })()
    },
  }
}

/** 把一次 stream 的 messages 摊平成可搜索文本（prior 注入断言用）。 */
const messagesText = (opts) => JSON.stringify(opts?.messages ?? [])

/** 跑一次代码评审（storPathOverride 隔离落盘）。 */
async function runCode(sid, home, opts = {}) {
  const llm = opts.llm ?? reviewLlm()
  const out = await runAdvisorReview({ llm }, {
    agent: makeAgent(sid, opts.cwd ?? PLUGIN_DIR),
    config: opts.config ?? {},
    reviewType: "code",
    storPathOverride: home,
    ...(Object.hasOwn(opts, "paths") ? { paths: opts.paths } : {}),
    ...(Object.hasOwn(opts, "documents") ? { documents: opts.documents } : {}),
  })
  return { out, llm }
}

/** 跑一次设计评审（storPathOverride 隔离落盘）。 */
async function runDesign(sid, home, documents, opts = {}) {
  const llm = opts.llm ?? reviewLlm()
  const out = await runAdvisorReview({ llm }, {
    agent: makeAgent(sid, opts.cwd ?? PLUGIN_DIR),
    config: opts.config ?? {},
    reviewType: "design",
    documents,
    storPathOverride: home,
  })
  return { out, llm }
}

// ————————————————————— S1：F42 范围键（T50-1…T50-6） —————————————————————

test("T50-1: same code review scope twice ⇒ same instance (round 2, prior injected)", async () => {
  const sid = newSid("t50-1"); const home = mkHome()
  try {
    const a = await runCode(sid, home, { paths: ["package.json"] })
    const state = sessionState(sid)
    assert.equal(state.advisorRound, 1, "首轮 = round 1")
    assert.ok(state.lastAdvisorOutput, "首轮正文必须落 prior（否则本腿测不到续跑）")
    // D-5：范围键落盘形态 = sha256Hex(归一范围键)；原始路径不得出现在内存态/镜像里。
    const expectedScope = persistedScopeKey(["package.json"], null, PLUGIN_DIR)
    assert.equal(state.lastCodeScopeKey, expectedScope, "首轮必须写下范围键摘要（D3/D5 写点）")
    assert.match(state.lastCodeScopeKey, /^[0-9a-f]{64}$/, "范围键落盘形态 = sha256 hex")
    assert.ok(!state.lastCodeScopeKey.includes("package.json"), "镜像字段不得含原始范围路径")
    const snap1 = loadSessionState(sid, home)
    assert.equal(snap1.lastCodeScopeKey, expectedScope, "session-state.json 落盘的是同一个摘要")
    assert.ok(!JSON.stringify(snap1).includes("package.json"), "落盘镜像不得出现原始范围路径")
    const gen1 = state.advisorGeneration ?? 0
    // 写→读往返（D-5）：清内存 + 从盘恢复后，同范围仍必须匹配（不得误判成新实例/首次迁移）。
    dropSession(sid)
    const restored = restoreSessionState(sid, loadSessionState(sid, home))
    assert.equal(restored.restored, true, "重启模拟：盘上条目必须可恢复")
    assert.equal(sessionState(sid).lastCodeScopeKey, expectedScope, "恢复后范围键仍是同一摘要")
    const b = await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(b.llm.calls.length, 1, "第二次评审必须真的发起一次 llm.stream: " + a.out.slice(0, 120))
    assert.equal(sessionState(sid).advisorRound, 2, "同范围 ⇒ 同实例（写→读往返后仍匹配），round 递增到 2")
    assert.equal(sessionState(sid).advisorGeneration ?? 0, gen1, "同范围不换代（代际只在语义转换点 +1）")
    assert.ok(messagesText(b.llm.calls[0]).includes("B50-MARKER-REVIEW"),
      "round 2 的提示词必须注入上一轮结论面（prior）")
    // D4（一次性迁移）：模拟批 50 前的旧状态——没有范围键但留着 prior。下一次同范围发起必须
    // **重置一次**（否则遗留 prior 跨范围串台，正是 F42 的事故形态），随后写下本次键。
    delete sessionState(sid).lastCodeScopeKey
    assert.ok(sessionState(sid).lastAdvisorOutput, "迁移前提：prior 在")
    const c = await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(sessionState(sid).advisorRound, 1, "无键 ∧ 有 prior ⇒ 一次性迁移重置")
    assert.ok(!messagesText(c.llm.calls[0]).includes("B50-MARKER-REVIEW"), "迁移后不再注入旧 prior")
    assert.equal(sessionState(sid).lastCodeScopeKey, expectedScope,
      "迁移重置后必须写下本次范围键摘要（D-5 哈希形态）")
    // 迁移只发生一次：紧接着同范围发起 ⇒ 续跑（round 2），不得每次重置
    await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(sessionState(sid).advisorRound, 2, "迁移是一次性的（键已写 ⇒ 下次续跑）")
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-2: changed code review scope ⇒ new instance (round 1, no prior)", async () => {
  const sid = newSid("t50-2"); const home = mkHome()
  try {
    await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(sessionState(sid).advisorRound, 1)
    const gen1 = sessionState(sid).advisorGeneration ?? 0
    const b = await runCode(sid, home, { paths: ["lib/advisor.mjs"] })
    const state = sessionState(sid)
    assert.equal(state.advisorRound, 1, "换范围 ⇒ 新实例 round 1（不得读成上一批的修复轮）")
    assert.equal(state.advisorGeneration ?? 0, gen1 + 1, "范围键变化是语义转换点 ⇒ 代际 +1（D3）")
    assert.ok(!messagesText(b.llm.calls[0]).includes("B50-MARKER-REVIEW"),
      "新实例的提示词不得注入上一批 prior")
    assert.equal(state.lastCodeScopeKey, persistedScopeKey(["lib/advisor.mjs"], null, PLUGIN_DIR),
      "换范围后写下新范围的 sha256 摘要")
    assert.match(state.lastCodeScopeKey, /^[0-9a-f]{64}$/, "新范围键同样是 sha256 hex")
    assert.ok(!state.lastCodeScopeKey.includes("lib/advisor.mjs"), "镜像字段不得含原始范围路径")
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-3: scope-key normalization (relative/absolute, order, duplicates, trailing sep, win32 case)", () => {
  const cwd = join(PLUGIN_DIR)
  const a = codeReviewScopeKey(["lib/advisor.mjs"], null, cwd)
  assert.equal(a, codeReviewScopeKey([join(cwd, "lib/advisor.mjs")], null, cwd), "相对与绝对写法同键")
  assert.equal(a, codeReviewScopeKey(["  lib/advisor.mjs  "], null, cwd), "首尾空白 trim")
  const ordered = codeReviewScopeKey(["lib/b.mjs", "lib/a.mjs", "lib/a.mjs", "lib/a.mjs/"], null, cwd)
  const plain = codeReviewScopeKey(["lib/a.mjs", "lib/b.mjs"], null, cwd)
  assert.equal(ordered, plain, "顺序/重复项/尾分隔符不影响键")
  assert.ok(a.includes("lib/advisor.mjs") && a.endsWith("\n--\n"),
    "归一值用 / 分隔、paths 与 documents 两面以 -- 分隔: " + JSON.stringify(a))
  // 平台**可注入**（§4.1 / 第三轮评审 #4）：显式传 "win32" ⇒ 折叠在**所有宿主 OS** 上都被断言。
  // 旧形态读硬编码 process.platform 并按宿主跳过 —— 非 Windows 上删掉折叠逻辑不会有腿转红。
  assert.equal(codeReviewScopeKey(["LIB/Advisor.MJS"], null, cwd, "win32"),
    codeReviewScopeKey(["lib/advisor.mjs"], null, cwd, "win32"), "win32 路径大小写不敏感 ⇒ 同键（平台注入）")
  // 默认值 = process.platform（§4.1：默认行为零变化）：非 win32 宿主上大小写仍敏感。
  if (process.platform !== "win32") {
    assert.notEqual(codeReviewScopeKey(["LIB/Advisor.MJS"], null, cwd),
      codeReviewScopeKey(["lib/advisor.mjs"], null, cwd), "非 win32 默认不折叠（缺省平台 = process.platform）")
  }
  // documents 面同样归一（与消息面同一实参）
  assert.equal(
    codeReviewScopeKey([], ["docs/README.md"], cwd),
    codeReviewScopeKey([], [join(cwd, "docs/README.md")], cwd),
    "documents 面相对/绝对同键")
  // 两表单分隔：尾部路径与首部文档不得拼成同一个键
  assert.notEqual(codeReviewScopeKey(["a"], ["b"], cwd), codeReviewScopeKey(["a\nb"], [], cwd))
})

test("T50-4: fallback surface shares <implicit>; explicit surface never shares it; paths:[] ≡ omitted", async () => {
  const cwd = PLUGIN_DIR
  assert.equal(codeReviewScopeKey([], [], cwd), null, "两面皆空 ⇒ null")
  assert.equal(codeReviewScopeKey(null, undefined, cwd), null, "非数组守卫（不抛 TypeError）")
  assert.equal(codeReviewScopeKey("lib/a.mjs", { x: 1 }, cwd), null, "传字符串/对象 ⇒ 退化为空面")
  // 第三轮评审 #5：旧断言「归一键原文 != 裸哨兵」是恒真式（序列化键永不可能等于裸哨兵），
  // 证明不了「两面不共实例」。真正可红的面 = **落盘摘要**（D3/D5：lastCodeScopeKey 存
  // sha256(键 ?? 哨兵)）：显式面的摘要必须 != 隐含面的摘要 sha256Hex(IMPLICIT_CODE_SCOPE)
  // ——把显式面也哈希成哨兵、或把落盘形态改回原文，这条都会红。
  assert.notEqual(persistedScopeKey(["package.json"], [], cwd), sha256Hex(IMPLICIT_CODE_SCOPE),
    "显式面落盘摘要 != 隐含面落盘摘要（两面不共实例，D3/D5 哈希形态）")
  assert.equal(persistedScopeKey([], [], cwd), sha256Hex(IMPLICIT_CODE_SCOPE),
    "对照：回退面落盘摘要 = sha256Hex(IMPLICIT_CODE_SCOPE)")

  const sid = newSid("t50-4"); const home = mkHome()
  try {
    // 回退面：不传 paths ⇒ 范围来自 state.touchedFiles
    sessionState(sid).touchedFiles = ["package.json"]
    await runCode(sid, home)
    assert.equal(sessionState(sid).advisorRound, 1)
    assert.equal(sessionState(sid).lastCodeScopeKey, persistedScopeKey([], [], PLUGIN_DIR),
      "回退面 ⇒ 隐含键的 sha256（哨兵也哈希）")
    assert.ok(!sessionState(sid).lastCodeScopeKey.includes("<implicit>"), "哨兵原文不得落盘")
    // 回退面本身变化（touchedFiles 换了）+ 显式 paths: [] ⇒ 仍是同一实例（[] 与未传同义）
    sessionState(sid).touchedFiles = ["lib/advisor.mjs"]
    const b = await runCode(sid, home, { paths: [] })
    assert.equal(b.llm.calls.length, 1)
    assert.equal(sessionState(sid).advisorRound, 2, "回退值不入键：回退面变化不得误开新实例")
    assert.ok(messagesText(b.llm.calls[0]).includes("B50-MARKER-REVIEW"), "回退面续跑仍注入 prior")
    assert.equal(sessionState(sid).lastCodeScopeKey, persistedScopeKey([], [], PLUGIN_DIR))
    // 从回退面切到显式面 ⇒ 新实例（两面不共实例）
    await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(sessionState(sid).advisorRound, 1, "显式面与回退面不共实例")
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-5: design review still keyed on designDocKey; no code scope key is written", async () => {
  const sid = newSid("t50-5"); const home = mkHome()
  const docs = ["docs/test-lifecycle.md"]
  try {
    await runDesign(sid, home, docs)
    const st = sessionState(sid)
    assert.equal(st.advisorRound, 1)
    assert.equal(st.lastDesignDocKey, designChainKey(docs), "设计轨链键照旧落盘（sha256 形态）")
    assert.equal(st.lastCodeScopeKey, undefined, "设计轨零写点：不得写下 lastCodeScopeKey（T50-5）")
    assert.ok(!("lastCodeScopeKey" in sessionStateViewWithGeneration(st)), "视图不得凭空引入该键")
    // 同一文档集 ⇒ 续跑；换文档集 ⇒ 重置（设计轨既有语义零变）
    await runDesign(sid, home, docs)
    assert.equal(sessionState(sid).advisorRound, 2, "同文档集续跑")
    await runDesign(sid, home, ["docs/README.md"])
    assert.equal(sessionState(sid).advisorRound, 1, "换文档集重置")
    assert.equal(sessionState(sid).lastDesignDocKey, designChainKey(["docs/README.md"]))
    assert.equal(designDocKey(docs), designDocKey([join(PLUGIN_DIR, "docs/test-lifecycle.md")]),
      "docKey 归一化既有语义不变（对照腿）")
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-6: type switch code↔design resets rounds/prior/keys", async () => {
  const sid = newSid("t50-6"); const home = mkHome()
  try {
    await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(sessionState(sid).advisorRound, 1)
    await runDesign(sid, home, ["docs/test-lifecycle.md"])
    let st = sessionState(sid)
    assert.equal(st.advisorRound, 1, "code → design 重置（F11 既有语义）")
    assert.equal(st.lastReviewType, "design")
    const genAfterDesign = st.advisorGeneration
    await runCode(sid, home, { paths: ["package.json"] })
    st = sessionState(sid)
    assert.equal(st.advisorRound, 1, "design → code 重置")
    assert.equal(st.lastReviewType, "code")
    assert.equal(st.advisorGeneration, genAfterDesign + 1, "类型切换是语义转换点 ⇒ 代际 +1")
    assert.equal(st.lastCodeScopeKey, persistedScopeKey(["package.json"], null, PLUGIN_DIR),
      "切回 code 照常写范围键摘要（D-5 哈希形态）")
    // 类型切换之后同范围必须续跑（重置只发生一次语义转换点，不得连坐下一轮）
    await runCode(sid, home, { paths: ["package.json"] })
    assert.equal(sessionState(sid).advisorRound, 2)
    // 批 50 评审修复 #2：**被拒的发起零变更**。旧顺序先把「换范围」的重置/键写/落盘执行完，再因
    // 「无范围」或「路由失败」拒绝 ⇒ 一次空实参 code 调用会以 <implicit> 键毁掉在途链
    // （round/prior/代际 + 范围键）。两条纯拒绝路径都必须字节级零变更。
    const beforeView = JSON.stringify(sessionStateViewWithGeneration(sessionState(sid)))
    const statePath = resolveSessionStorePath(home)
    const beforeDisk = readFileSync(statePath, "utf8")
    const empty = await runCode(sid, home)
    assert.ok(empty.out.startsWith("Advisor: no review scope specified"),
      "空实参 code 调用 = 无范围拒绝: " + empty.out.slice(0, 120))
    assert.equal(JSON.stringify(sessionStateViewWithGeneration(sessionState(sid))), beforeView,
      "N-2：无范围拒绝不得改轮次/prior/代际/范围键（内存态）")
    assert.equal(readFileSync(statePath, "utf8"), beforeDisk, "N-2：无范围拒绝不得落盘")
    // 路由失败同样零变更——且本次请求本身「会换范围」（lib/advisor.mjs ≠ package.json），
    // 正是旧顺序里「先毁链再失败」的形态。
    const noRoute = {
      session: { id: sid, header: { cwd: PLUGIN_DIR }, deriveMessages: () => [] },
      options: {},
    }
    const routeFail = await runAdvisorReview({ llm: {} }, {
      agent: noRoute, config: {}, reviewType: "code", paths: ["lib/advisor.mjs"], storPathOverride: home,
    })
    assert.ok(routeFail.includes("no LLM route available"), "路由失败照旧响亮: " + routeFail)
    assert.equal(JSON.stringify(sessionStateViewWithGeneration(sessionState(sid))), beforeView,
      "N-2：路由失败拒绝不得改轮次/prior/代际/范围键（内存态）")
    assert.equal(readFileSync(statePath, "utf8"), beforeDisk, "N-2：路由失败拒绝不得落盘")
  } finally { cleanSid(sid); rmHome(home) }
})
// ————————————————————— S2：报告定形（T50-7…T50-12） —————————————————————

const NARRATION = "I'll start by reading the review scope, then the callers.\n\n→ read lib/advisor.mjs\n→ grep \"designDocKey\"\n\nLet me check one more thing."
const TABLE = "| # | Severity | Issue |\n|---|---|---|\n| 1 | 🔵 | note |"

test("T50-7: narration + tool lines + conclusion table ⇒ report starts at the table (no-blank case fails open)", () => {
  const withBlank = NARRATION + "\n\n" + TABLE + "\n\nVERDICT: PASS"
  const stripped = stripProcessNarration(withBlank)
  assert.equal(stripped[0], "|", "剥离后首个非空白字符属于结论面: " + JSON.stringify(stripped.slice(0, 40)))
  assert.ok(stripped.startsWith(TABLE), "表头逐字保留")
  assert.ok(!stripped.includes("I'll start"), "叙述被剥掉")
  assert.ok(stripped.endsWith("VERDICT: PASS"), "结尾 trimEnd 后仍是判词行")
  // 无空行紧贴（叙述末句后直接跟表头）⇒ 按块首判据 fail-open，**原样返回**（绝不切掉表头）
  const glued = NARRATION + "\n" + TABLE
  assert.equal(stripProcessNarration(glued), glued, "无空行紧贴 ⇒ 不剥离（fail-open）")
  // 端到端：报告确实定形成功（不是只在纯函数上成立）
  return (async () => {
    const sid = newSid("t50-7"); const home = mkHome()
    try {
      const r = await runCode(sid, home, { paths: ["package.json"], llm: reviewLlm(withBlank) })
      assert.equal(r.out[0], "|", "端到端：返回文本以结论表开头: " + JSON.stringify(r.out.slice(0, 60)))
      assert.ok(!r.out.includes("I'll start"), "端到端：返回文本不含过程流水")
      assert.ok(!sessionState(sid).lastAdvisorOutput.includes("I'll start"), "prior 也不含过程流水")
    } finally { cleanSid(sid); rmHome(home) }
    // 第三轮评审 #6 / 设计档 §5「宿主前缀例外」：路由/配置告警走 warnPrefix **前缀**拼接
    // （报告因此以宿主文本 "⚠️" 开头）；但**模型正文**仍必须以结论面开头 —— 剥离只作用正文。
    // 夹具 = 一条非法组配置（route.warnings 非空、路由照旧可用；N-1 行为零变化，前缀形态不动）。
    const sidW = newSid("t50-7w"); const homeW = mkHome()
    try {
      const warned = await runCode(sidW, homeW, {
        paths: ["package.json"], llm: reviewLlm(withBlank),
        config: { advisor: { round1: { effort: "b50-not-an-effort" } } },
      })
      assert.ok(warned.out.startsWith("⚠️ [thincoder-suite] advisor configuration warnings:"),
        "夹具前置：本腿必须真的产出宿主告警前缀: " + JSON.stringify(warned.out.slice(0, 100)))
      const bodyStart = warned.out.indexOf("\n\n") + 2
      assert.ok(bodyStart > 1, "告警前缀以空行收尾")
      assert.equal(warned.out.slice(bodyStart)[0], "|",
        "有告警时**模型正文**仍以结论面开头（⚠️ 是宿主前缀，不属模型流水）: "
        + JSON.stringify(warned.out.slice(bodyStart, bodyStart + 60)))
      assert.ok(!warned.out.slice(bodyStart).includes("I'll start"),
        "告警不改变剥离：正文仍无过程流水")
    } finally { cleanSid(sidW); rmHome(homeW) }
  })()
})

test("T50-8: conclusion table + VERDICT + approval code are preserved verbatim", () => {
  const raw = NARRATION + "\n\n" + TABLE + "\n\n[APPROVE:deadbeef]\n\nVERDICT: PASS"
  const stripped = stripProcessNarration(raw)
  for (const piece of [TABLE, "[APPROVE:deadbeef]", "VERDICT: PASS"]) {
    assert.ok(stripped.includes(piece), "结论面逐字保留: " + piece)
  }
  assert.equal(stripped, TABLE + "\n\n[APPROVE:deadbeef]\n\nVERDICT: PASS", "剥离结果逐字节 = 自首个锚点起的原文")
  // 缩进结论表也可锚（比 col0 判据稳）
  const indented = NARRATION + "\n\n  " + TABLE
  assert.ok(stripProcessNarration(indented).startsWith("  | # |"), "缩进表头同样被认作锚点")
})

test("T50-9: no anchor / anchor on the first line / host 'Advisor:' text ⇒ returned unchanged", async () => {
  const allClear = "All clear — no code changes to review."
  assert.equal(stripProcessNarration(allClear), allClear, "无锚点 ⇒ 原样（绝不切空）")
  const startsWithTable = TABLE + "\n\nVERDICT: PASS"
  assert.equal(stripProcessNarration(startsWithTable), startsWithTable, "锚点在首行 ⇒ 原样")
  assert.equal(stripProcessNarration(""), "", "空串原样")
  assert.equal(stripProcessNarration(null), "", "非字符串 ⇒ 空串（不抛）")
  const hostFail = "Advisor: review failed (codex-cli TIMEOUT) — no output"
  assert.equal(stripProcessNarration(hostFail), hostFail, "宿主失败文本原样（completed=false 不进剥离）")
  // 端到端：宿主失败文本不推进轮次、不写 prior（completed 判定仍读 raw 前缀）
  const sid = newSid("t50-9"); const home = mkHome()
  try {
    await runCode(sid, home, { paths: ["package.json"], llm: reviewLlm(hostFail) })
    const st = sessionState(sid)
    assert.equal(st.advisorRound ?? 0, 0, "宿主失败不算一轮")
    assert.equal(st.lastAdvisorOutput ?? null, null, "宿主失败不写 prior")
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-10: table lines inside a fenced block do not anchor", () => {
  const fencedOnly = NARRATION + "\n\n```\n\n| a | b |\n|---|---|\n```"
  assert.equal(stripProcessNarration(fencedOnly), fencedOnly, "围栏内的表行不是锚点（整体原样）")
  const fenceThenTable = NARRATION + "\n\n```\n\n| a | b |\n```\n\n" + TABLE
  const stripped = stripProcessNarration(fenceThenTable)
  assert.equal(stripped, TABLE, "围栏被跳过，锚点落在围栏之后的真结论表")
  assert.ok(!stripped.includes("| a | b |"), "围栏里的示例表不留在结论面")
})

test("T50-11: verdict/approval parsing reads the RAW text while prior stores the conclusion face", async () => {
  const sid = newSid("t50-11"); const home = mkHome()
  try {
    // 批准码刻意放在锚点**之前**（叙述区）：剥离会切掉它 ⇒ 只有「先按 raw 解析签发」才签得出来
    const llm = designLlm((code) => "I'll start by reading the design document.\n\n"
      + "Preliminary note [APPROVE:" + code + "]\n\n"
      + "| # | Category | Severity | Issue | Suggestion |\n|---|---|---|---|---|\n| 1 | Docs | 🔵 | nit | - |\n\n"
      + "The design is approved with no unresolved Critical issues.\n\nVERDICT: PASS")
    const r = await runDesign(sid, home, ["docs/test-lifecycle.md"], { llm })
    const st = sessionState(sid)
    assert.ok(st.designToken, "raw 上的批准码回显必须生效（先剥后解析会导致不签发）: " + r.out.slice(0, 160))
    assert.equal(r.out[0], "|", "返回文本从结论面开始")
    assert.ok(!r.out.includes("I'll start"), "返回文本不含叙述")
    assert.ok(st.lastAdvisorOutput && !st.lastAdvisorOutput.includes("I'll start"),
      "prior 存结论面（不含叙述）")
    assert.ok(!st.lastAdvisorOutput.includes("designToken parameter"),
      "prior 不含宿主追加的令牌文案（后缀在剥离之后）")
    // 批 50 评审修复 #1：长叙述（≥200 字符）+ **无结论表** + 仅一行 `VERDICT: FAIL`。
    // 剥离后正文只剩判词行（<200 字符、无表格），但 looksLikeReview 必须对 **raw** 求值：
    // prior 仍要落盘、轮次照增；否则下一次 hasPrior=false 会把轮次清零 —— 无表格 FAIL 评审的
    // 发现（prior）随之丢失、收敛链断裂（strip 只影响「存什么」，不影响「是否存」）。
    const sid2 = newSid("t50-11b"); const home2 = mkHome()
    try {
      const longNarration = "I'll start by reading the review scope and every caller before I judge anything at all. "
        .repeat(4).trim()
      assert.ok(longNarration.length >= 200, "夹具前置：叙述本身 ≥200 字符（否则测不到 raw 求值面）")
      const failBody = longNarration + "\n\nVERDICT: FAIL — B50-PRIOR-MARKER-FAIL"
      const first = await runCode(sid2, home2, { paths: ["package.json"], llm: reviewLlm(failBody) })
      const st2 = sessionState(sid2)
      assert.equal(st2.advisorRound, 1, "完成态轮次照增")
      assert.ok(st2.lastAdvisorOutput, "raw 长叙述 ⇒ prior 必须落盘（剥离只改存什么，不改是否存）")
      assert.ok(st2.lastAdvisorOutput.includes("VERDICT: FAIL"), "prior 存结论面（判词行）")
      assert.ok(!st2.lastAdvisorOutput.includes("I'll start"), "prior 不含过程流水（仍是剥离后的结论面）")
      assert.equal(first.out[0], "V", "返回文本同样从结论面开始: " + JSON.stringify(first.out.slice(0, 40)))
      // 紧接同范围第二次 ⇒ 续跑（round 2）且 prior 被注入 —— 收敛链未断
      const second = await runCode(sid2, home2, { paths: ["package.json"] })
      assert.equal(sessionState(sid2).advisorRound, 2, "同范围续跑：round 2（未被 hasPrior=false 清零）")
      assert.ok(messagesText(second.llm.calls[0]).includes("B50-PRIOR-MARKER-FAIL"),
        "round 2 提示词必须注入上一轮判词（prior 未丢）")
    } finally { cleanSid(sid2); rmHome(home2) }
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-12: host suffix (approval token text) is appended after the strip and never stripped", async () => {
  const sid = newSid("t50-12"); const home = mkHome()
  try {
    const llm = designLlm((code) => "I'll start by reading the requirements.\n\n"
      + "| # | Category | Severity | Issue | Suggestion |\n|---|---|---|---|---|\n| 1 | Docs | 🔵 | nit | - |\n\n"
      + "[APPROVE:" + code + "]\n\nVERDICT: PASS")
    const r = await runDesign(sid, home, ["docs/test-lifecycle.md"], { llm })
    const st = sessionState(sid)
    assert.ok(st.designToken, "签发成功（后缀路径的前置条件）")
    assert.ok(r.out.startsWith("| "), "宿主后缀不得挤到结论面之前: " + JSON.stringify(r.out.slice(0, 60)))
    const idxBody = r.out.indexOf("| # | Category")
    const idxSuffix = r.out.indexOf("Approved. Pass this exact token to eng_coder")
    assert.ok(idxBody === 0 && idxSuffix > idxBody, "令牌文案在结论面**之后**追加（剥离之后）")
    assert.ok(r.out.includes(st.designToken), "令牌本体原样可见（宿主后缀不过剥离）")
    assert.ok(!r.out.includes("I'll start"), "正文的过程流水仍被剥掉")
    assert.ok(st.lastAdvisorOutput && !st.lastAdvisorOutput.includes("designToken parameter"),
      "宿主后缀不进 prior")
  } finally { cleanSid(sid); rmHome(home) }
})
// ————————————————————— S3：设计消息 + F41 + 收口（T50-13…T50-20） —————————————————————

const PROMPT_ROUND1 = join(PLUGIN_DIR, "lib", "prompts", "advisor-round1.md")
const readPrompt = () => readFileSync(PROMPT_ROUND1, "utf8")
const HISTORY = [
  { role: "user", content: [{ type: "text", text: "B50-HIST-USER-1: 先做范围键" }] },
  { role: "assistant", content: [{ type: "text", text: "B50-HIST-ASSIST-1: 收到" }] },
  { role: "user", content: [{ type: "text", text: "B50-HIST-USER-2: 再做报告定形" }] },
  { role: "assistant", content: [{ type: "text", text: "B50-HIST-ASSIST-2: 明白" }] },
  { role: "user", content: [{ type: "text", text: "B50-HIST-USER-3: 最后补设计背景" }] },
]

/**
 * design round-1 用户消息（与 path-kind 档同形的夹具；cwd 缺省 = 仓库根）。
 * includeProjectGuide 缺省 false（评审独立，§3.5）；要覆盖 **guideRoot 分支**必须显式传 true
 * （cwd = 仓库根 ⇒ AGENTS.md 命中）——T50-15b 的 guide 臂即此形态（第三轮评审 #2：旧注释说
 * 「仓库根 ⇒ guideRoot 分支」，但默认值让两臂都走 else，该分支的句子因此没有机器腿）。
 */
function designMsg(overrides = {}) {
  return buildAdvisorUserMessage({
    cwd: overrides.cwd ?? PLUGIN_DIR, history: [], state: { advisorRound: 0 },
    reviewType: "design", designToken: null, documents: ["docs/README.md"], paths: [],
    includeProjectGuide: false,
    ...overrides,
  })
}

test("T50-13: design round 1 carries the recent-turns conversation background", () => {
  const msg = designMsg({ history: HISTORY })
  assert.ok(msg.includes("## Conversation Background (recent turns)"), "背景段在场")
  assert.ok(msg.includes("B50-HIST-USER-3"), "最近一轮用户原话在背景里")
  assert.ok(msg.includes("B50-HIST-ASSIST-1"), "最近三轮（含更早一轮）都在")
  // 段序：文档清单 → 背景 → 判据 → Instructions（§4.3）
  const iDocs = msg.indexOf("## Documents to Review")
  const iBg = msg.indexOf("## Conversation Background")
  const iCrit = msg.indexOf("## Review Criteria (project)")
  const iIns = msg.indexOf("## Instructions")
  assert.ok(iDocs > 0 && iBg > iDocs && iCrit > iBg && iIns > iCrit,
    "位次：文档清单 → 背景 → 判据 → Instructions")
  // 空背景 ⇒ 不输出空标题（不新增噪声）
  const bare = designMsg({ history: [] })
  assert.ok(!bare.includes("## Conversation Background"), "无背景 ⇒ 不加该段")
})

test("T50-14: design round 1 carries the criteria document (same three states as the code branch)", () => {
  const dir = mkdtempSync(join(tmpdir(), "b50-crit-"))
  try {
    writeFileSync(join(dir, "criteria.md"), "# Criteria\n\nB50-CRITERIA-CONTENT: no silent degradation.\n")
    const declared = designMsg({ cwd: dir, criteriaDoc: "criteria.md" })
    assert.ok(declared.includes("## Review Criteria (project)"),
      "判据段标题 = ## Review Criteria (project)（与系统提示 advisor-design.md 的 ## Review Criteria 区分）")
    assert.ok(!/^## Review Criteria$/m.test(declared),
      "设计消息不得出现与系统提示同名的裸标题 ## Review Criteria（评审员会读错以哪份为准）")
    assert.ok(declared.includes("B50-CRITERIA-CONTENT"), "判据档内容被注入")
    // 态 ②：声明但不可读 ⇒ 与 code 分支同口径的响亮降级句（不是静默）；回落**设计向**缺省判据
    const unreadable = designMsg({ cwd: dir, criteriaDoc: "nope.md" })
    assert.ok(unreadable.includes("(Declared review criteria document 'nope.md' could not be read"),
      "态② 响亮句点名 advisor.criteriaDoc（与 code 分支同口径）")
    assert.ok(unreadable.includes("Review the design documents, focusing on:"),
      "态② 回落设计向缺省判据（不是代码向 DEFAULT_CRITERIA）")
    // 态 ③：未声明 ⇒ 设计向缺省判据（批 50 / D7 + 评审修复 #5：**不得**回落代码向 DEFAULT_CRITERIA）
    const builtin = designMsg({ cwd: dir })
    assert.ok(builtin.includes("1. Requirements fit"), "态③ 设计向内置判据")
    assert.ok(!builtin.includes("Review the code changes"), "态③ 设计评审不得出现代码向判据导语")
    assert.ok(!builtin.includes("1. Correctness: logic errors"), "态③ 不复用代码向五条")
    // 对照：code 面的缺省判据逐字节不变（本批只切 design 面的缺省值）
    const codeBuiltin = designMsg({ reviewType: "code", documents: [], paths: [], cwd: dir })
    assert.ok(codeBuiltin.includes("Review the code changes, focusing on:"), "对照：code 面判据零变化")
    // 批 50 评审修复 #2（D7）：design round 1 用 { allowLegacy: false } **跳过** legacy 探测。
    // 仓里仍留着上游遗留判据档时，设计消息不得注入代码向正文，必须回落设计向缺省判据；
    // code 分支的 legacy 链逐字节不变（对照腿）。
    const legacyDir = join(dir, "legacy")
    mkdirSync(join(legacyDir, ".thincoder"), { recursive: true })
    writeFileSync(join(legacyDir, ".thincoder", "advisor.md"),
      "# Legacy\n\nB50-LEGACY-CODE-ORIENTED: Review the code changes, focusing on correctness.\n")
    const designLegacy = designMsg({ cwd: legacyDir })
    assert.ok(!designLegacy.includes("B50-LEGACY-CODE-ORIENTED"),
      "design round-1 不得注入 legacy .thincoder/advisor.md（代码向判据污染设计评审）")
    assert.ok(designLegacy.includes("Review the design documents, focusing on:"),
      "design round-1 回落设计向缺省判据（legacy 不参与）")
    const codeLegacy = designMsg({ reviewType: "code", documents: [], paths: [], cwd: legacyDir })
    assert.ok(codeLegacy.includes("B50-LEGACY-CODE-ORIENTED"),
      "对照：code 分支 legacy 链逐字节不变（仍读 .thincoder/advisor.md）")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("T50-15a: design round-1 instructions no longer contain 'scope (appropriate?)'", () => {
  const msg = designMsg({ history: HISTORY })
  const line = msg.split("\n").find(l => l.startsWith("2. Review against:"))
  assert.ok(line, "检查项行必须在场（否则本腿是空转）: " + msg.slice(0, 120))
  assert.ok(!line.includes("scope (appropriate?)"), "检查项不得含 'scope (appropriate?)': " + line)
  // 其余六维零损失（删的只是那一条，不是整段）
  for (const dim of ["completeness", "feasibility", "standards compliance", "clarity", "acceptance criteria", "document ownership"]) {
    assert.ok(line.includes(dim), "其余检查维保留: " + dim)
  }
  assert.ok(!msg.includes("scope (appropriate?)"), "整条消息零残留")
})

test("T50-15b: design round-1 git-diff sentence forbids only git diff and permits reading docs/criteria", () => {
  const dir = mkdtempSync(join(tmpdir(), "b50-msg-"))
  try {
    // 无 AGENTS.md 的 cwd ⇒ 无 Project Guide 分支（else 分支）；仓库根 + includeProjectGuide=true
    // ⇒ guideRoot 分支。★ 第三轮评审 #2：designMsg() 写死 includeProjectGuide:false，旧「guide」
    // 臂其实也走 else —— guideRoot 那份 git-diff 句因此没有任何机器腿（改回旧句仍绿）。
    const guideMsg = designMsg({ includeProjectGuide: true })
    assert.ok(guideMsg.includes("## Project Guide (AGENTS.md)"),
      "guide 臂必须真的走 guideRoot 分支（否则它只是 else 分支的第二份拷贝）")
    assert.ok(!designMsg({ cwd: dir }).includes("## Project Guide (AGENTS.md)"),
      "对照：no-guide 臂不注入 Project Guide（否则两臂不可区分）")
    for (const [where, msg] of [["no-guide", designMsg({ cwd: dir })], ["guide", guideMsg]]) {
      assert.ok(!msg.includes("or look for code changes"), where + ": 旧句「or look for code changes」零残留")
      assert.ok(msg.includes("Do NOT run git diff"), where + ": 仍然禁止 git diff")
      assert.ok(msg.includes("and the criteria above"), where + ": 明确允许读上方判据")
      assert.ok(msg.includes("reading those files is expected"), where + ": 读清单文档不是越界")
    }
    // guideRoot 分支的编号位次 = 4（3 已被 requirement-fit 占用）——只认这一份句子：
    // 把 guideRoot 分支改回「or look for code changes」或改回旧编号 ⇒ 本行红（第三轮评审 #2 的腿）。
    assert.ok(guideMsg.includes("\n4. Do NOT run git diff — this is a design review: there are no code changes at this stage. Read only the documents listed above (and the criteria above); reading those files is expected, not out of scope."),
      "guideRoot 分支的第二份 git-diff 句逐字为「只禁 git diff」句（位次 4）")
    // D-6（批 50 后续 · 同 D8 意图）：两处**系统提示词**（design 档 + Verdict 契约快照）里的同一句
    // 也必须只禁 git diff、允许读清单文档与上方判据——消息面与系统面不得一个允许一个禁止。
    for (const name of ["advisor-design.md", "verdict-contract.md"]) {
      const src = readFileSync(join(PLUGIN_DIR, "lib", "prompts", name), "utf8")
      assert.ok(!src.includes("or look for code changes"), name + ": 旧句「or look for code changes」零残留")
      assert.ok(src.includes("Do NOT run git diff"), name + ": 仍然禁止 git diff")
      assert.ok(src.includes("listed design documents and the review criteria"),
        name + ": 明确允许读清单文档与上方判据")
      assert.ok(src.includes("reading those files is expected"), name + ": 读清单文档不是越界")
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

/** (b) 段的正文片段（三来源清单只住在这里）。 */
function requirementFitSection() {
  const src = readPrompt()
  const start = src.indexOf("(b) **User expectation vs delivered shape**")
  const end = src.indexOf("**Original words come first**")
  assert.ok(start > 0 && end > start, "(b) 段必须在场（本腿的前置，防空转）")
  return src.slice(start, end)
}

test("T50-16: F41 — the round-1 prompt inventories the three expectation sources in order", () => {
  const section = requirementFitSection()
  assert.match(section, /1\. \*\*The current task brief/, "来源① = 当前任务书 / 设计档授权行")
  assert.match(section, /2\. \*\*The requirements documents named by the Project Guide/, "来源② = Project Guide 点名的需求文档")
  assert.match(section, /3\. \*\*The conversation background/, "来源③ = 最近 3 轮对话背景")
  const i1 = section.indexOf("1. **The current task brief")
  const i2 = section.indexOf("2. **The requirements documents")
  const i3 = section.indexOf("3. **The conversation background")
  assert.ok(i1 < i2 && i2 < i3, "三来源**顺序**固定（① → ② → ③）")
  assert.match(section, /in this order/, "明确要求按序盘点")
  // 旧「尽力而为」面零残留（静默放行句必须消失）
  const src = readPrompt()
  assert.ok(!/best-effort/i.test(src), "不得残留 best-effort 措辞")
  assert.ok(!/invisible expectation/i.test(src), "不得残留「看不见的期望不算缺口」")
  assert.ok(!/Do not judge against expectations you cannot see/i.test(src), "不得残留「不许按看不见的期望判」")
  assert.ok(!/Known limit/.test(src), "旧 Known limit 段已删")
})

test("T50-17a: F41 — a visible unmet expectation is a 🔴 with evidence", () => {
  const section = requirementFitSection()
  assert.match(section, /A visible expectation that was not delivered is a defect/, "可见未做到 = 缺陷（不是尽力而为）")
  assert.match(section, /report it as 🔴/, "判 🔴")
  assert.match(section, /cite the evidence/, "必须给证据")
  assert.match(section, /quote the user's own words/, "证据形态之一 = 用户原话")
})

test("T50-17b: F41 — an all-sources-inventoried invisibility is a 🟡 expectation visibility gap naming sources", () => {
  const section = requirementFitSection()
  assert.match(section, /All three sources inventoried and no expectation visible/, "三处都盘过仍看不见的分支")
  assert.match(section, /expectation visibility gap/, "名额 = 「期望可见性缺口」")
  assert.match(section, /🟡/, "严重度 = 🟡（不阻断，但不静默）")
  assert.match(section, /name the sources you checked/, "必须点名查过的面")
  assert.match(section, /Never pass silently/, "不得静默放行")
})

test("T50-18: F41 — original words come first; a paraphrase is not the original words", () => {
  const src = readPrompt()
  assert.match(src, /earliest original words/, "优先追**最早**的原话")
  assert.match(src, /is \*\*not\*\* the original words/, "转述不是原话")
  assert.match(src, /original words not seen/, "拿不到原话要写明「原话未见」")
  assert.match(src, /based on a paraphrase/, "并声明判据来自转述")
})

test("T50-19: default behaviour unchanged where batch 50 does not apply", async () => {
  // ① 已经只有结论面的报告 ⇒ 剥离是恒等（不误伤、不 trim 掉结论面）
  assert.equal(stripProcessNarration(REVIEW_BODY), REVIEW_BODY, "干净报告 ⇒ 逐字节不变")
  // ② 端到端：干净的代码评审返回文本 = 原文 + 引用核对（批 50 前后逐字节同）
  const sid = newSid("t50-19"); const home = mkHome()
  try {
    const r = await runCode(sid, home, { paths: ["package.json"] })
    // 正文逐字节不变；宿主机制后缀（上下文窗口说明 / 预算钳制告警）照旧追加在其后
    //（D6：宿主后缀在定形之后追加，不过剥离、不进 prior）
    assert.ok(r.out.startsWith(REVIEW_BODY), "默认代码评审正文零变化: " + JSON.stringify(r.out.slice(0, 120)))
    assert.equal(sessionState(sid).lastAdvisorOutput, REVIEW_BODY, "prior = 纯正文（后缀不入 prior）")
    // ③ code round1 消息面零变化（本批只改设计分支与提示词）
    const codeMsg = buildAdvisorUserMessage({
      cwd: PLUGIN_DIR, history: [], state: { advisorRound: 0 }, reviewType: "code",
      designToken: null, documents: [], paths: ["package.json"], includeProjectGuide: false,
    })
    assert.ok(codeMsg.includes("## Review Scope"), "code 消息仍走既有形状")
    assert.ok(codeMsg.includes("## Review Criteria"), "code 消息的判据段不变")
    assert.ok(!codeMsg.includes("## Review Criteria (project)"),
      "code 消息不得出现 design 面标题（标题只切设计面）")
    assert.ok(!codeMsg.includes("scope (appropriate?)"), "设计期的 scope 检查项从未进过 code 消息")
    assert.ok(!codeMsg.includes("## Conversation Background"), "空背景仍不输出该段")
  } finally { cleanSid(sid); rmHome(home) }
})

test("T50-20: new test file is registered in test-lifecycle + T-E19, and counts match fs", () => {
  const self = readFileSync(fileURLToPath(import.meta.url), "utf8")
  const legs = (self.match(/^\s*test\s*\(/gm) || []).length
  assert.equal(legs, 22, "本档顶层 test( 计数（22 腿 = T50-1…T50-20 含 15a/15b、17a/17b）")
  const lifecycle = readFileSync(join(PLUGIN_DIR, "docs", "test-lifecycle.md"), "utf8")
  const row = lifecycle.split("\n").find(l => l.startsWith("| advisor-review-fixes.test.mjs |"))
  assert.ok(row, "台账必须为该档登记一行")
  assert.ok(row.includes("| 22 |"), "台账用例数与 fs 实测一致: " + row)
  assert.ok(row.includes("standing"), "处置 = standing")
  const guardE = readFileSync(join(PLUGIN_DIR, "test", "guard-e.test.mjs"), "utf8")
  assert.ok(guardE.includes('"advisor-review-fixes.test.mjs"'), "T-E19 登记清单必须含该档")
  const readme = readFileSync(join(PLUGIN_DIR, "docs", "README.md"), "utf8")
  assert.ok(readme.includes("2026-12-05-advisor-review-fixes-design.md"), "docs/README 登记设计档")
  assert.ok(readme.includes("2026-12-05-advisor-review-fixes-requirements.md"), "docs/README 登记需求档")
})
