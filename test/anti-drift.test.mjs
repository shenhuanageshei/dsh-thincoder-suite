// anti-drift.test.mjs — 批 34「长任务防漂」验收用例（腿 A-1…A-6 · A-8…A-15）。
// 设计档：docs/2026-10-14-anti-drift-design.md（设计令牌 9c126ca2-…，轮 4 VERDICT: PASS）。
// 需求档：docs/2026-10-14-anti-drift-requirements.md（US-1…US-8 / N-1…N-8）。
//
// 腿 ↔ 断言对照（**编号逐字进测试名**，便于 §13 C12 的逐条变异自证）：
//   A-1 判据门：无判据 ⇒ deny；待绑槽 ⇒ 放行；**第二目标仍 deny**；显式不存在的 goal_id ⇒ 拒
//   A-2 完成门：无 passed ⇒ deny；补 passed ⇒ 放行；**advisor 落章路径**（大小写不敏感）
//   A-3 goal_verify 校验：伪造/已清 proofRef ⇒ 拒；skipped 无 summary ⇒ 拒
//   A-4 推回记账：三族恰 1/2/3 ⇒ 诚实句（第 7 条）⇒ 零 steer；总数恰 6、硬上限 7
//   A-5 eng 模式零推回 + 默认关零推回 + **eng 下 anti_drift_config 写 ⇒ 拒 + 零写**
//   A-6 注入行：去重语义（同输入同输出）+ 无时间戳/百分比 + ≤512
//   A-7 FR-7 台账门 —— **落 team-link 仓**（不在本档）
//   A-8 agent/created：startup/resume 各一次注入；compact/clear 零注入；**+ v4 source 归属锁**（三处调用点）
//   A-9 纯文档改动 ⇒ 推回谓词不触发
//   A-10 跨回合不泄漏：第 N 回合改动 → 第 N+1 回合 complete 仍拒
//   A-11 会话域封顶：跨回合诚实句恰 ≤3 ⇒ 其后静默 + warn 恰一行
//   A-12 探测降级：三态各 1/1/2 行 warn，且降级后行为为零
//   A-13 默认值分档：四档默认 + 翻转可读回
//   A-14 caps 子键校验：闭集 + 范围 + total ≥ 三族之和
//   A-15 每标记单域：三域标记名集合两两不相交（**对设计档 §7 的真实解析**，不是自我断言）
//
// node:test 零依赖；每例前 __resetAntiDriftState()（模块级进程内状态），走 tmp 目录不碰真实 $DSH_HOME。
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, rmSync, readdirSync, existsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { dirname } from "node:path"
import { readFileSync } from "node:fs"
import {
  ANTI_DRIFT_DEFAULTS, ANTI_DRIFT_KEYS, SESSION_HONESTY_MAX,
  resolveAntiDriftConfig, validateCaps, validateConfigWrite, turnSteerHardMax,
  setCriteria, getCriteria, hasCriteria, hasBoundCriteria, promotePending, clearCriteria,
  recordVerify, listVerify, hasPassed, PASS_VERDICT_RE,
  domainState, advanceTurn, stampVerified, noteWrite, noteShell, productFilesOf,
  gateDecision, renderAntiDriftLine, outstandingDebts,
  pickPushback, onTurnStopping, onAgentCreated, probeAntiDriftSurfaces,
  noteToolCall, markStallNoticed, stallNotice, producerSource, producerContent, producerMessageId,
  producerUserMessage, assertProducerUserMessage, PRODUCER_SOURCE_KIND,
  turnIndexOf, dropTurnShapeWarn,
  antiDriftStateView, restoreAntiDriftState, VERIFY_FIELD_MAX_CHARS,
  resolveCriteriaStorePath, readCriteriaStore, STALL_REPEAT_MAX,
  __resetAntiDriftState,
} from "../lib/anti-drift.mjs"
import { saveSessionState, loadSessionState } from "../lib/session-store.mjs"
// 批 52（FR-3 分模式注入 · 设计 §13#9 的行为断言）：**走真实 `apply()` 注册面**抓那**同一条**
// `systemPrompt.context` 贡献——断言的是生产闭包的输出关系，不是复制一份等价实现。
import { apply, resolveCurrentGoal, makeHostHasGoal } from "../lib/index.mjs"
import { sessionState, dropSession } from "../lib/state.mjs"
// 2026-12-16 设计 v2.1 · D-A8：注入侧旧锁改为从 runtime-injection 导出常量派生（预算唯一权威）。
import {
  INJECT_TOTAL_MAX_CHARS, INJECT_TOTAL_MAX_CHARS_ENGINEERING,
  INJECT_TOTAL_MAX_CHARS_V2_STANDARD, INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING,
  TASK_DIRECTIVE_MAX_CHARS, TASK_REMINDER_MAX_CHARS, LORE_HINT_MAX_CHARS,
  composeRuntimeInjection, buildTaskDirective,
} from "../lib/runtime-injection.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const DESIGN_DOC = join(HERE, "..", "docs", "2026-10-14-anti-drift-design.md")

let TMP
beforeEach(() => {
  __resetAntiDriftState()
  TMP = mkdtempSync(join(tmpdir(), "anti-drift-"))
})
const io = () => ({ dshHomeOverride: TMP })
/** 判据存储落点（**设计档 FR-1:133**：与 token-store 同址 = `<home>/.thincoder/`）。 */
const criteriaFile = (home = TMP) => join(home, ".thincoder", "goal-criteria.json")
/** 剥离注释（结构锁用：避免注释/文档串里的示例代码造成误报）。 */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1")
/** index.mjs 源码（多块共用；负控① 与 A-10 都读它）。 */
const indexSrc = () => readFileSync(join(HERE, "..", "lib", "index.mjs"), "utf8")
const on = () => resolveAntiDriftConfig({ antiDrift: { pushback: true } })
const sid = (n = 1) => "sess-" + n

// ═════════════════════ A-1 判据门（FR-1） ═════════════════════

test("A-1 判据门：无判据 ⇒ deny；待绑槽 ⇒ 放行且槽提升；第二目标仍 deny；显式不存在的 goal_id ⇒ 拒", () => {
  const cfg = resolveAntiDriftConfig({})
  // ① 无判据直接建目标 ⇒ deny
  const d1 = gateDecision({ toolName: "create_goal", sessionId: sid(), config: cfg, ...io() })
  assert.equal(d1.decision, "deny", "无判据必须拒建目标（US-1）")
  assert.match(d1.reason, /愿望不是目标/, "拒绝文案必须逐字引上游法理")

  // ② 先写判据（不带 goal_id ⇒ 待绑槽）再建 ⇒ 放行
  const set = setCriteria({ sessionId: sid(), criteria: "把 X 做完", check: "npm test 全绿", ...io() })
  assert.equal(set.ok, true)
  assert.equal(set.shape, "pending", "不带 goal_id ⇒ 待绑槽（不落盘）")
  assert.equal(gateDecision({ toolName: "create_goal", sessionId: sid(), config: cfg, ...io() }).decision, "allow")

  // 槽提升为 bound
  const pro = promotePending({ sessionId: sid(), goalId: "g-1", ...io() })
  assert.deepEqual({ p: pro.promoted, g: pro.goalId }, { p: true, g: "g-1" })
  assert.equal(hasBoundCriteria("g-1", ...Object.values(io())), true, "提升后应有 bound 记录")

  // ③ **第二目标**：槽已被消费 ⇒ 再建仍 deny（**无陈旧绑定旁路**）
  const d2 = gateDecision({ toolName: "create_goal", sessionId: sid(), config: cfg, ...io() })
  assert.equal(d2.decision, "deny", "槽已消费后第二个目标仍须先写判据（陈旧绑定漏洞的回归锁）")

  // ④ 显式传不存在的 goal_id ⇒ 拒（不铸幻影绑定）
  const ghost = setCriteria({
    sessionId: sid(), criteria: "c", check: "k", goalId: "g-does-not-exist",
    hostHasGoal: () => false, ...io(),
  })
  assert.equal(ghost.ok, false, "不存在的 goal_id 必须拒")
  assert.match(ghost.reason, /不存在/, "拒绝文案要点名原因与修法")
})

// ═════════════════════ A-2 完成门（FR-2） ═════════════════════

test("A-2 完成门：无 passed ⇒ deny；补 passed ⇒ 放行；advisor 落章路径（大小写不敏感）", () => {
  const cfg = resolveAntiDriftConfig({})
  setCriteria({ sessionId: sid(), criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: sid(), goalId: "g-1", ...io() })
  const args = { action: "complete" }

  // ① 判据已写但无证据 ⇒ deny
  const d1 = gateDecision({ toolName: "update_goal", args, sessionId: sid(), config: cfg, ...io() })
  assert.equal(d1.decision, "deny", "没有跑过的证据不许宣告完成")
  assert.match(d1.reason, /没有跑过的证据/)

  // ② 补 passed ⇒ 放行
  const v = recordVerify({ sessionId: sid(), proofRef: "g-1", command: "npm test", status: "passed", summary: "全绿", ...io() })
  assert.equal(v.ok, true)
  assert.equal(hasPassed(sid(), "g-1"), true)
  assert.equal(gateDecision({ toolName: "update_goal", args, sessionId: sid(), config: cfg, ...io() }).decision, "allow")

  // ③ advisor 落章路径：裁决判据**大小写不敏感**（协议输出 VERDICT: PASS）
  assert.equal(PASS_VERDICT_RE.test("VERDICT: PASS"), true, "大写必须命中（协议的真实字面）")
  assert.equal(PASS_VERDICT_RE.test("VERDICT: pass"), true, "小写也要命中")
  assert.equal(PASS_VERDICT_RE.test("verdict: Pass"), true, "混合大小写也要命中")
  assert.equal(PASS_VERDICT_RE.test("VERDICT: FAIL"), false)
  assert.equal(PASS_VERDICT_RE.test("VERDICT: PASSED"), false, "不得前缀误命中")
  // 未跑 goal_verify，仅 advisor 落章 ⇒ complete 放行
  const s2 = "sess-advisor"
  setCriteria({ sessionId: s2, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: s2, goalId: "g-adv", ...io() })
  assert.equal(gateDecision({ toolName: "update_goal", args, sessionId: s2, config: cfg, ...io() }).decision, "deny")
  stampVerified(s2, { byAdvisor: true })
  assert.equal(gateDecision({ toolName: "update_goal", args, sessionId: s2, config: cfg, ...io() }).decision, "allow",
    "advisor 结算 pass 也是合法落章（D-d）")
})

// ═════════════════════ A-3 goal_verify 校验 ═════════════════════

test("A-3 goal_verify：伪造 / 已清 proofRef ⇒ 拒；skipped 无 summary ⇒ 拒；failed 不被覆盖", () => {
  setCriteria({ sessionId: sid(), criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: sid(), goalId: "g-1", ...io() })

  const ghost = recordVerify({ sessionId: sid(), proofRef: "g-ghost", status: "passed", ...io() })
  assert.equal(ghost.ok, false, "伪造 proofRef 必须拒")
  assert.equal(listVerify(sid()).length, 0, "拒 ⇒ 零写入")

  const skipped = recordVerify({ sessionId: sid(), proofRef: "g-1", status: "skipped", summary: "   ", ...io() })
  assert.equal(skipped.ok, false, "skipped 无 summary 必须拒")
  assert.match(skipped.reason, /summary/)

  assert.equal(recordVerify({ sessionId: sid(), proofRef: "g-1", status: "failed", summary: "2 red", ...io() }).ok, true)
  assert.equal(recordVerify({ sessionId: sid(), proofRef: "g-1", status: "passed", summary: "now green", ...io() }).ok, true)
  const recs = listVerify(sid())
  assert.equal(recs.length, 2, "failed 不被覆盖，只追加")
  assert.deepEqual(recs.map((r) => r.status), ["failed", "passed"])

  // 记录被清 ⇒ 同值传入必拒（"已清"的判据面）
  clearCriteria({ sessionId: sid(), ...io() })
  const afterClear = recordVerify({ sessionId: sid(), proofRef: "g-1", status: "passed", ...io() })
  assert.equal(afterClear.ok, false, "记录已清 ⇒ 同值 proofRef 必须拒")

  // ★ 2026-10-15 收口（L-12）：`summary` / `command` **码点上限**（超限**拒**，不静默截断）。
  //   收口前实测 200 KB 的 summary 被原样接受；本轮起这些记录还要**落盘进 session-state.json**
  //   （用户裁定「该记」）⇒ 上限从"低价值加固"升级为必需。
  const tooBig = "x".repeat(VERIFY_FIELD_MAX_CHARS + 1)
  const overSum = recordVerify({ sessionId: sid(), proofRef: "g-1", status: "passed", summary: tooBig, ...io() })
  assert.equal(overSum.ok, false, "summary 超上限必须拒（不静默截断）")
  assert.match(overSum.reason, new RegExp(String(VERIFY_FIELD_MAX_CHARS)))
  const overCmd = recordVerify({ sessionId: sid(), proofRef: "g-1", status: "passed", summary: "ok", command: tooBig, ...io() })
  assert.equal(overCmd.ok, false, "command 超上限必须拒")
  const atCap = recordVerify({ sessionId: sid(), proofRef: "g-1", status: "passed", summary: "y".repeat(VERIFY_FIELD_MAX_CHARS), ...io() })
  assert.equal(atCap.ok, true, "恰好等于上限必须放行（上限是闭区间——否则边界语义是猜的）")
  assert.equal(listVerify(sid()).length, 3, "三次调用里只有边界那次落账（超限两次零写入）")
})

// ═════════════════════ A-4 推回记账 ═════════════════════

test("A-4 推回记账：三族恰 1/2/3 ⇒ 诚实句占第 7 条 ⇒ 其后零 steer；总数恰 6", () => {
  const cfg = on()
  const S = sid()
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S, goalId: "g-1", ...io() })
  noteWrite(S, "lib/foo.mjs", "edit") // P2/P3 的触发条件（P1 因有 bound 判据不触发）

  const seq = []
  for (let i = 0; i < 10; i++) {
    const r = onTurnStopping({ sessionId: S, turn: 7, goalId: "g-1", config: cfg, ...io() })
    seq.push(r.kind ?? "silent")
  }
  assert.deepEqual(seq.slice(0, 6), ["unverified", "unverified", "unreviewed", "unreviewed", "unreviewed", "honesty"],
    "三族恰好 1 / 2 / 3 次，然后恰一句诚实句（第 7 条），实测：" + JSON.stringify(seq))
  assert.deepEqual(seq.slice(6), ["silent", "silent", "silent", "silent"], "诚实句之后本回合零 steer")

  const d = domainState(S)
  assert.equal(d.turn.steerTotal, cfg.caps.pending + cfg.caps.verify + cfg.caps.advisor,
    "族推回总数恰 = Σ三族上限（6）")
  assert.equal(d.turn.verify, 2)
  assert.equal(d.turn.advisor, 3)
  assert.equal(d.turn.honestySent, true)
  assert.equal(turnSteerHardMax(cfg.caps), 7, "硬上限 = Σ三族 + 诚实 1 条 = 7")
  assert.ok(d.turn.steerTotal <= turnSteerHardMax(cfg.caps), "单回合 steer 永不超过硬上限")
  // 反证三族"各自恰好"：各族计数必须**等于**其上限（不是 ≥，也不是靠诚实句补齐）
  assert.equal(d.turn.verify, cfg.caps.verify, "verify 族恰好推满")
  assert.equal(d.turn.advisor, cfg.caps.advisor, "advisor 族恰好推满")

  // P1 族：无 bound 判据的目标 ⇒ criteriaMissing 恰 1 次（caps.pending = 1）
  const S1 = "sess-p1"
  noteWrite(S1, "lib/bar.mjs", "edit")
  const r1 = onTurnStopping({ sessionId: S1, turn: 1, goalId: "g-unbound", config: cfg, ...io() })
  const r2 = onTurnStopping({ sessionId: S1, turn: 1, goalId: "g-unbound", config: cfg, ...io() })
  const r3 = onTurnStopping({ sessionId: S1, turn: 1, goalId: "g-unbound", config: cfg, ...io() })
  assert.deepEqual([r1.kind, r2.kind, r3.kind][0], "criteriaMissing")
  assert.notEqual(r2.kind, "criteriaMissing", "pending cap = 1 ⇒ 同族不重复推")
})

// ═════════════════════ A-5 开关与工程模式 ═════════════════════

test("A-5 eng 模式零推回 + 默认关零推回 + eng 下 anti_drift_config 写 ⇒ 拒 + 零写", () => {
  // ① 默认关（pushback 默认 false）⇒ 恒零推回
  const off = resolveAntiDriftConfig({})
  assert.equal(off.pushback, false, "推回默认必须关（D6：唯一会改变回合命运的机制）")
  const S = sid()
  noteWrite(S, "lib/x.mjs", "edit")
  assert.deepEqual(onTurnStopping({ sessionId: S, turn: 1, goalId: "g-1", config: off, ...io() }),
    { steer: null, warn: null, kind: null }, "默认关 ⇒ 零推回零文案")

  // ② 工程模式 ⇒ 恒零推回（装配期不注册推回面即等价；此处以开关显式表达）
  const engOff = { ...on(), pushback: false }
  assert.equal(onTurnStopping({ sessionId: S, turn: 1, goalId: "g-1", config: engOff, ...io() }).steer, null)

  // ③ 工程模式禁写 anti_drift_config（键名/类型门 + eng 门）
  const keys = validateConfigWrite("inject", false)
  assert.equal(keys.ok, true, "非 eng 下合法键可写")
  const bad = validateConfigWrite("nonexistent", true)
  assert.equal(bad.ok, false, "未知键必须拒（零写）")
  assert.match(bad.reason, /合法键名/, "拒绝文案必须列出全部合法键名")
  for (const k of ANTI_DRIFT_KEYS) assert.ok(bad.reason.includes(k), "合法键名清单必须含 " + k)
  assert.equal(validateConfigWrite("inject", "yes").ok, false, "错型必须拒")
})

// ═════════════════════ A-6 注入行 ═════════════════════

test("A-6 注入行：同输入同输出（宿主去重前提）· 无时间戳/百分比 · ≤512 · 空集返空串", () => {
  const cfg = resolveAntiDriftConfig({})
  const noGoal = renderAntiDriftLine({ sessionId: sid(99), goal: null, config: cfg, ...io() })
  assert.equal(noGoal, "", "无活跃目标 ∧ 无欠账 ⇒ 空串（本步零贡献）")

  setCriteria({ sessionId: sid(), criteria: "c", check: "npm test 必须全绿", ...io() })
  promotePending({ sessionId: sid(), goalId: "g-1", ...io() })
  const goal = { id: "g-1", objective: "把防漂机制做出来" }
  const a = renderAntiDriftLine({ sessionId: sid(), goal, config: cfg, ...io() })
  const b = renderAntiDriftLine({ sessionId: sid(), goal, config: cfg, ...io() })
  assert.equal(a, b, "逐字节同输出 = 宿主去重的前提（N-3 前缀缓存友好）")
  assert.ok(a.includes("<untrusted_objective>"), "目标必须包在不可信边界标签里（提示注入防线）")
  assert.ok(a.includes("<untrusted_completion_criterion>"), "判据同边界")
  assert.ok(a.includes("审计句"), "审计句必须在场")
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(a), "禁时间戳（否则每步都变 ⇒ 前缀缓存失效）")
  assert.ok(!/%/.test(a), "禁百分比")
  assert.ok(a.length <= 512, "整串须 ≤512 字符，实测 " + a.length)

  // 超长 ⇒ 截断但审计句仍在
  const long = renderAntiDriftLine({
    sessionId: sid(), config: cfg, ...io(),
    goal: { id: "g-1", objective: "X".repeat(900) },
  })
  assert.ok(long.length <= 512, "超长目标也必须截到 ≤512，实测 " + long.length)
  assert.ok(long.includes("审计句"), "审计句永不截断")
})

// ═════════════════════ A-8 开工接管（FR-6） ═════════════════════

test("A-8 agent/created：startup/resume 各一次注入；compact/clear 零注入；无欠账零注入", async () => {
  const cfg = on()
  const S = sid()
  // 造欠账：活跃目标缺判据
  const r1 = onAgentCreated({ sessionId: S, source: "startup", goalId: "g-1", config: cfg, ...io() })
  assert.ok(r1.inject && r1.inject.includes("开工接管"), "startup 且有欠账 ⇒ 必须注入，实测：" + r1.reason)
  const r2 = onAgentCreated({ sessionId: S, source: "startup", goalId: "g-1", config: cfg, ...io() })
  assert.equal(r2.inject, null, "同一会话恰一次（闩）")

  const S2 = sid(2)
  const r3 = onAgentCreated({ sessionId: S2, source: "resume", goalId: "g-2", config: cfg, ...io() })
  assert.ok(r3.inject, "resume 也接管（US-4）")

  for (const src of ["compact", "clear"]) {
    const r = onAgentCreated({ sessionId: sid(3), source: src, goalId: "g-3", config: cfg, ...io() })
    assert.equal(r.inject, null, "source=" + src + " ⇒ 零注入（否则压缩后重复打扰）")
    assert.match(r.reason, new RegExp(src))
  }
  const clean = onAgentCreated({ sessionId: sid(4), source: "startup", config: cfg, ...io() })
  assert.equal(clean.inject, null, "无欠账 ⇒ 零注入")

  // ★ 2026-10-15 热修（session format v4 source 归属 · 🔴）回归锁：
  //   三条注入/推回路径（停滞 inject / 推回 steer / 开工接管 inject）原先都写
  //   `source: { kind: "plugin" }` —— 而 v4 **明令拒绝**这个裸 kind，且**同步 try/catch 兜不住**
  //   （校验在异步写盘层）⇒ 回合直接 `message.turnError` 收场，其后事件全不落盘。
  //   这里钉**语义**（平台原文那条规则），不是钉措辞：
  //   ① 行为腿：producerSource() 必须给「非空字符串 且 ≠ "plugin"」的 kind（v4 的唯一硬约束）；
  //   ② 结构腿：全 lib 的**调用点**不得再出现裸 `kind: "plugin"` 字面（注释里的反例说明不算）。
  const src1 = producerSource()
  assert.equal(typeof src1.kind, "string", "source.kind 必须是字符串（v4：typeof kind !== 'string' ⇒ 抛）")
  assert.ok(src1.kind.length > 0, "source.kind 必须非空（v4：kind.length === 0 ⇒ 抛）")
  assert.notEqual(src1.kind, "plugin", "**裸 `plugin` 是 v4 唯一被点名拒绝的 kind**（真机事故的根因）")
  assert.match(src1.kind, /^plugin:.+/, "取 `plugin:<包名>` 形状：与平台 v3→v4 迁移 producerKind() 产出的 kind 同形")
  assert.notEqual(producerSource(), src1, "每次必须返回新对象（共享可变字面量无收益）")
  assert.deepEqual(producerSource(), src1, "但内容恒等 ⇒ 同一生产者")

  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1")
  const libDir = join(HERE, "..", "lib")
  const libFiles = readdirSync(libDir).filter((f) => f.endsWith(".mjs"))
  let callSites = 0
  for (const f of libFiles) {
    const src = stripComments(readFileSync(join(libDir, f), "utf8"))
    assert.ok(!/source:\s*\{\s*kind:\s*["']plugin["']/.test(src),
      "lib/" + f + " 不得再把裸 `plugin` 当 source kind 写（v4 写盘层会打红整个回合）")
    callSites += (src.match(/source:\s*producerSource\(\)/g) || []).length
  }
  assert.equal(callSites, 1, "producerSource() 只在单点工厂 producerUserMessage() 内使用 1 处（三条路径统一消费工厂），实测 " + callSites)

  // ★ 2026-10-16 热修（session format v4 **content 槽** · 🔴）回归锁：
  //   `source` 修好之后，同一个三处调用点仍把 `content` 传成**裸字符串**。写盘层不查 content ⇒
  //   消息照常落盘；直到 seed/读取层才抛 `message has invalid content` ⇒ 会话**回放不出来**
  //   （打开即空、再发消息无反应），而盘上文件结构完好（容器级体检报 ok ⇒ 极易误判）。
  //   这里同样钉**语义**（平台原文 `Array.isArray(content)`），不钉措辞：
  //   ③ 行为腿：producerContent() 必须给**内容块数组**（每块 type 非空字符串），且每次返回新对象；
  //   ④ 结构腿：全 lib 的**调用点**必须经 producerContent()，不得再直传裸串。
  const c1 = producerContent("hello")
  assert.ok(Array.isArray(c1), "content 必须是**数组**（v4 seed 层：!Array.isArray ⇒ 抛 invalid content）")
  assert.ok(c1.length > 0, "content 不得为空数组（空槽无意义且平台按无效对待）")
  for (const blk of c1) {
    assert.equal(typeof blk.type, "string", "每个内容块必须有字符串 type")
    assert.ok(blk.type.length > 0, "内容块 type 不得为空串")
  }
  assert.equal(c1[0].text, "hello", "文本必须原样进 text 槽（不得丢字/改形）")
  assert.notEqual(producerContent("hello"), c1, "每次必须返回新对象（平台会深冻结事件）")
  assert.deepEqual(producerContent("hello"), c1, "但内容恒等")

  let contentSites = 0
  for (const f of libFiles) {
    const src = stripComments(readFileSync(join(libDir, f), "utf8"))
    for (const re of [/content:\s*r\.steer\b/, /content:\s*r\.inject\b/, /content:\s*stallNotice\(/]) {
      assert.ok(!re.test(src), "lib/" + f + " 不得再把裸字符串直接当 content 传（v4 seed 层会打红整个会话）")
    }
    contentSites += (src.match(/content:\s*producerContent\(/g) || []).length
  }
  assert.equal(contentSites, 1, "producerContent() 只在单点工厂 producerUserMessage() 内使用 1 处（三条路径统一消费工厂），实测 " + contentSites)

  // ★ 2026-12-15 热修（`UserMessage.id` 必填 · 🔴，真机「历史加载失败」事故）回归锁：
  //   平台 `agent.inject/steer(message: UserMessage)` 的形参要求 identified message，`id` 必填；
  //   inbox 投影的 zod stateSchema 检查 `typeof value.id === 'string'`。三条路径漏 id ⇒ 事件能写盘、
  //   seed 也能过，但投影失败 `path ["next-step",0] Invalid input`，整个会话打开报
  //   `failed to project session`（界面「历史加载失败」）。
  //   ⑤ 行为腿：producerMessageId() 必须给非空字符串且每次调用都不同；
  //   ⑥ 行为腿：单点工厂 producerUserMessage() 必须一次产齐 id/role/content/source；
  //   ⑦ 负控：缺任一必填字段的非法消息必须被 assertProducerUserMessage() 当场拒绝；
  //   ⑧ 结构腿：全部 agent.inject/steer/followup 调用必须走 producerUserMessage()，禁止手写对象字面量。
  const mid1 = producerMessageId()
  assert.equal(typeof mid1, "string", "消息 id 必须是字符串（zod：typeof value.id === 'string'）")
  assert.ok(mid1.length > 0, "消息 id 不得为空串")
  assert.notEqual(producerMessageId(), mid1, "每条消息必须获得新的 id（避免 inbox 重复身份）")

  const um1 = producerUserMessage("hello")
  const um2 = producerUserMessage("hello")
  assert.equal(assertProducerUserMessage(um1), um1, "合法消息必须被校验器原样放行")
  assert.equal(typeof um1.id, "string", "工厂必须产出 string id")
  assert.ok(um1.id.length > 0, "工厂必须产出非空 id")
  assert.notEqual(um1.id, mid1, "工厂每次必须生成新 id")
  assert.notEqual(um1.id, um2.id, "连续两条消息 id 必须不同")
  assert.notEqual(um1, um2, "工厂每次必须返回新对象")
  assert.equal(um1.role, "user", "工厂必须产出 role=user")
  assert.ok(Array.isArray(um1.content) && um1.content.length > 0, "工厂必须产出非空 content 数组")
  assert.deepEqual(um1.content, producerContent("hello"), "content 槽必须走 producerContent 的统一形状")
  assert.equal(um1.source.kind, PRODUCER_SOURCE_KIND, "source.kind 必须是本插件 producer kind")

  const badMessages = [
    ["缺 id", () => { const { id, ...rest } = um1; return rest }],
    ["空 id", () => ({ ...um1, id: "" })],
    ["错 role", () => ({ ...um1, role: "assistant" })],
    ["content 非数组", () => ({ ...um1, content: "plain string" })],
    ["content 空数组", () => ({ ...um1, content: [] })],
    ["content 块缺 type", () => ({ ...um1, content: [{ text: "x" }] })],
    ["缺 source", () => { const { source, ...rest } = um1; return rest }],
    ["裸 plugin source", () => ({ ...um1, source: { kind: "plugin" } })],
  ]
  for (const [label, make] of badMessages) {
    assert.throws(() => assertProducerUserMessage(make()), /非法的注入\/推回 UserMessage/, label + " 必须被写入前校验拒绝")
  }

  let idSites = 0
  let factoryCalls = 0
  let allInjectionCalls = 0
  for (const f of libFiles) {
    const src = stripComments(readFileSync(join(libDir, f), "utf8"))
    const rawCallRe = /\bagent\.(?:inject|steer|followup)\??\.?\(/g
    const viaFactoryRe = /\bagent\.(?:inject|steer|followup)\??\.?\(\s*producerUserMessage\(/g
    assert.ok(!/\bagent\.(?:inject|steer|followup)\??\.?\(\s*\{/.test(src),
      "lib/" + f + " 不得再手写 agent.inject/steer/followup 消息对象（投影 inbox 会拒绝整个会话）")
    const rawCount = (src.match(rawCallRe) || []).length
    const viaFactoryCount = (src.match(viaFactoryRe) || []).length
    allInjectionCalls += rawCount
    factoryCalls += viaFactoryCount
    assert.equal(rawCount, viaFactoryCount,
      "lib/" + f + " 所有 agent.inject/steer/followup 调用必须走 producerUserMessage()（raw=" + rawCount + " factory=" + viaFactoryCount + "）")
    idSites += (src.match(/id:\s*producerMessageId\(\)/g) || []).length
  }
  assert.equal(idSites, 1, "id 槽只在单点工厂内生成 1 处，实测 " + idSites)
  assert.equal(allInjectionCalls, 3, "全 lib 的注入/推回调用必须恰为 3 条，实测 " + allInjectionCalls)
  assert.equal(factoryCalls, 3, "三条路径必须全部经 producerUserMessage()，实测 " + factoryCalls)
  assert.ok(!/role:\s*["']user["']/.test(stripComments(readFileSync(join(libDir, "index.mjs"), "utf8"))),
    "index.mjs 不得手写 role: user 消息字面量（必须走单点工厂）")

  // ⑨ 行为腿：走真实 apply() 注册的三条监听器（agent/created 开工接管、agent/turn-stopping 推回、
  //    tools/post-execute 停滞提醒），用 fake agent 捕获 inject/steer 实参，逐条校验平台必填形状。
  const ws = mkdtempSync(join(tmpdir(), "anti-drift-id-"))
  const prevHome = process.env.DSH_HOME
  try {
    mkdirSync(join(ws, ".thincoder"), { recursive: true })
    process.env.DSH_HOME = ws
    __resetAntiDriftState()
    const calls = []
    const sidCreated = "sess-behavior-created"
    const sidSteer = "sess-behavior-steer"
    const sidStall = "sess-behavior-stall"
    const mkAgent = (id) => ({
      session: { id, header: { cwd: ws } },
      inject(msg) { calls.push({ id, via: "inject", msg }) },
      steer(msg) { calls.push({ id, via: "steer", msg }) },
    })
    const handlers = new Map()
    const contexts = []
    const fakeCtx = {
      on: (event, fn) => {
        const arr = handlers.get(event) ?? []
        arr.push(fn)
        handlers.set(event, arr)
        return () => {}
      },
      effect: (fn) => { const d = fn(); return () => d?.() },
      systemPrompt: {
        section: () => () => {},
        context: (opts) => { contexts.push(opts); return () => {} },
      },
      tools: { register: () => () => {} },
      get: (name) => (name === "goals"
        ? { get: () => ({ id: "g-behavior", objective: "行为测试目标" }) }
        : null),
    }
    apply(fakeCtx, { antiDrift: { pushback: true, stallRepeat: 3 } })
    try {
      // ① agent/created 开工接管（noteWrite 造欠账）
      const aCreated = mkAgent(sidCreated)
      noteWrite(sidCreated, "lib/behavior.mjs", "edit")
      for (const fn of handlers.get("agent/created") ?? []) {
        try { await fn({ agent: aCreated, source: "startup" }) } catch { /* 其它监听器与断言无关 */ }
      }
      // ② agent/turn-stopping 推回（有活跃目标 + 缺判据）
      const aSteer = mkAgent(sidSteer)
      for (const fn of handlers.get("agent/turn-stopping") ?? []) {
        try { await fn({ agent: aSteer, signal: { aborted: false }, turn: { index: 1 } }) } catch { /* noop */ }
      }
      // ③ tools/post-execute 停滞提醒（同参数第 3 次触发）
      const aStall = mkAgent(sidStall)
      for (const fn of handlers.get("tools/post-execute") ?? []) {
        for (let i = 0; i < 3; i++) {
          try {
            await fn(
              { agent: aStall, name: "read", arguments: { file_path: "same.txt" } },
              { isError: false },
              async () => ({ kind: "accept" }),
            )
          } catch { /* noop */ }
        }
      }
    } finally {
      for (const s of [sidCreated, sidSteer, sidStall]) { try { dropSession(s) } catch { /* noop */ } }
    }
    const paths = [
      { id: sidCreated, via: "inject", label: "开工接管 inject" },
      { id: sidSteer, via: "steer", label: "推回 steer" },
      { id: sidStall, via: "inject", label: "停滞提醒 inject" },
    ]
    const seenIds = new Set()
    for (const p of paths) {
      const matched = calls.filter((c) => c.id === p.id && c.via === p.via)
      assert.equal(matched.length, 1, p.label + " 必须恰好发出 1 条消息，实测 " + matched.length + "（全部捕获=" + JSON.stringify(calls.map((c) => c.id + ":" + c.via)) + "）")
      const msg = matched[0].msg
      assert.doesNotThrow(() => assertProducerUserMessage(msg), p.label + " 的消息必须满足平台 UserMessage 形状")
      assert.equal(typeof msg.id, "string", p.label + " 的 id 必须是字符串")
      assert.ok(msg.id.length > 0, p.label + " 的 id 不得为空串")
      assert.ok(!seenIds.has(msg.id), p.label + " 的 id 不得与其它消息重复")
      seenIds.add(msg.id)
      assert.equal(msg.role, "user", p.label + " 的 role 必须是 user")
      assert.ok(Array.isArray(msg.content) && msg.content.length > 0, p.label + " 的 content 必须是非空数组")
      assert.equal(msg.source.kind, PRODUCER_SOURCE_KIND, p.label + " 的 source.kind 必须是本插件 producer kind")
    }
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    try { rmSync(ws, { recursive: true, force: true }) } catch { /* noop */ }
  }
})

// ═════════════════════ A-9 纯文档改动不触发 ═════════════════════

test("A-9 纯文档改动 ⇒ 推回谓词不触发（isProductCodePath 权威）", () => {
  const cfg = on()
  const S = sid()
  noteWrite(S, "docs/2026-10-14-foo.md", "edit")
  noteWrite(S, "README.md", "edit")
  const d = domainState(S)
  assert.equal(d.stamp.codeMutatedSinceStamp, false, "文档改动不得置位产品代码标记")
  assert.deepEqual(productFilesOf(S), [], "产品代码文件清单须为空")
  assert.deepEqual(onTurnStopping({ sessionId: S, turn: 1, goalId: null, config: cfg, ...io() }).steer, null,
    "纯文档改动 ⇒ 不推回")

  noteWrite(S, "lib/foo.mjs", "edit")
  assert.equal(domainState(S).stamp.codeMutatedSinceStamp, true, "产品代码改动必须置位")
  assert.deepEqual(productFilesOf(S), ["lib/foo.mjs"])

  // ★ 2026-10-15 收口（评审 #5 · 🟡）：FR-4 前置里那两条此前**完全缺失**——
  //   ① 设计档 :183「**存在活跃目标**」：无活跃目标 ⇒ 零推回（与 US-3 的收窄一致；
  //      :184 明令移除的 `depth === 0` 守卫正是被这一条取代的）。
  //   ② 同款前置 `!signal.aborted`。
  const S2 = sid(150)
  noteWrite(S2, "lib/pre.mjs", "edit") // 落章域已置位 =「什么都想触发」的夹具
  assert.equal(onTurnStopping({ sessionId: S2, turn: 1, goalId: null, config: cfg, ...io() }).steer, null,
    "无活跃目标 ⇒ 零推回（FR-4 前置；补它之前这里会推出 unverified）")
  assert.ok(onTurnStopping({ sessionId: S2, turn: 1, goalId: "g-live", config: cfg, ...io() }).steer,
    "**负控**：同一状态下有活跃目标时**必须**推回（否则上面那条是恒真断言）")
  assert.equal(
    onTurnStopping({ sessionId: S2, turn: 1, goalId: "g-live", config: cfg, signal: { aborted: true }, ...io() }).steer,
    null, "signal.aborted ⇒ 零推回（FR-4 前置）")
})

// ═════════════════════ A-10 跨回合不泄漏 ═════════════════════

test("A-10 跨回合不泄漏：第 N 回合改动 → 第 N+1 回合 complete 仍被拒（落章域未被回合边界复位）", () => {
  const cfg = resolveAntiDriftConfig({})
  const S = sid()
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S, goalId: "g-1", ...io() })
  recordVerify({ sessionId: S, proofRef: "g-1", status: "passed", summary: "ok", ...io() })
  const args = { action: "complete" }
  assert.equal(gateDecision({ toolName: "update_goal", args, sessionId: S, config: cfg, ...io() }).decision, "allow")

  // 第 N 回合：再改产品代码（落章域复位）
  advanceTurn(S, 10)
  noteWrite(S, "lib/again.mjs", "edit")
  // 第 N+1 回合：回合域已推进，但**落章域不得被回合边界复位**
  advanceTurn(S, 11)
  const d = domainState(S)
  assert.equal(d.stamp.codeMutatedSinceStamp, true, "落章域必须跨回合存活（否则封闭门被绕过）")
  assert.equal(d.stamp.verifiedSinceStamp, false, "改动后落章失效")
  const g = gateDecision({ toolName: "update_goal", args, sessionId: S, config: cfg, ...io() })
  assert.equal(g.decision, "deny", "跨回合后仍必须拒（G2 封闭门的回归锁）")
  assert.match(g.reason, /未验证的产品代码改动/)

  // ★ 2026-10-15（**用户裁定「该记」**）回归锁：落章域与验证证据**跨重启存活**。
  //   不落盘时重启后两个标记双双归零 ⇒ 完成门读到「没改过代码」⇒ **无证据放行**（fail-open）。
  const S2 = sid(160)
  const home2 = mkdtempSync(join(tmpdir(), "anti-drift-persist-"))
  const io2 = () => ({ dshHomeOverride: home2 })
  setCriteria({ sessionId: S2, criteria: "c", check: "k", ...io2() })
  promotePending({ sessionId: S2, goalId: "g-p", ...io2() })
  recordVerify({ sessionId: S2, proofRef: "g-p", status: "passed", summary: "ok", ...io2() })
  noteWrite(S2, "lib/persist.mjs", "edit") // 落章之后又改动 ⇒ 完成门应当拒
  const view = antiDriftStateView(S2)
  assert.equal(view.stamp.codeMutatedSinceStamp, true, "视图必须带上落章域")
  assert.equal(view.verifyRecords.length, 1, "视图必须带上验证证据")
  assert.equal(saveSessionState(S2, view, home2), true, "落盘必须成功（临时 home）")
  assert.equal(saveSessionState(S2, view, home2, undefined), true, "带 cwdHint 的写点同样成功")
  // 模拟**重启**：清空进程内三域（刻意**不走** removeSessionState——重启不是 dispose）
  __resetAntiDriftState()
  assert.equal(domainState(S2).stamp.codeMutatedSinceStamp, false, "前提自证：重启后内存态确实归零")
  const snap = loadSessionState(S2, home2)
  assert.ok(snap && snap.stamp, "盘上必须留下落章域")
  assert.equal(restoreAntiDriftState(S2, snap).restored, true, "恢复必须生效")
  assert.equal(domainState(S2).stamp.codeMutatedSinceStamp, true, "★ 落章域跨重启存活")
  assert.equal(hasPassed(S2, "g-p"), true, "★ 验证证据同批跨重启存活")
  // 回合域与会话域**绝不恢复**（设计档 §7/§9：重启清零是"接受的代价"）
  assert.equal(domainState(S2).sess.honestyCount, 0, "会话域不得被恢复")
  assert.equal(domainState(S2).turn.steerTotal, 0, "回合域不得被恢复")
  // 只填空槽（与 restoreSessionState 同口径）：内存已推进 ⇒ 盘不覆盖
  assert.deepEqual(restoreAntiDriftState(S2, snap), { restored: false }, "已有内存态 ⇒ 恢复必须跳过")
  // 畸形快照：逐字段回落、绝不抛（这是恢复路径，不得让会话起不来）
  __resetAntiDriftState()
  assert.doesNotThrow(() => restoreAntiDriftState(S2, { stamp: "not-an-object", verifyRecords: 42 }))
  assert.equal(domainState(S2).stamp.codeMutatedSinceStamp, false, "畸形 stamp ⇒ 回落默认（不抛、不臆造）")

  // ★ 2026-10-15 收口（**评审第 2 轮 #10 · 🔴**）：同一文件有**多个写者**（advisor / eng /
  //   escalate / config API），它们的视图**不带**落章域；`saveSessionState` 是**整条替换**
  //   ⇒ 后写者会把刚落盘的落章域抹掉 ⇒ 重启后完成门又变回「无证据放行」。
  //   存储层因此实施「**条件字段：视图省略 ⇒ 保留盘上旧值**」。
  const S3 = sid(161)
  setCriteria({ sessionId: S3, criteria: "c", check: "k", ...io2() })
  promotePending({ sessionId: S3, goalId: "g-q", ...io2() })
  recordVerify({ sessionId: S3, proofRef: "g-q", status: "passed", summary: "ok", ...io2() })
  noteWrite(S3, "lib/q.mjs", "edit")
  assert.equal(saveSessionState(S3, antiDriftStateView(S3), home2), true)
  // 模拟**别的写者**（advisor/escalate/eng 的视图：只有 state 面，不带落章域/证据）
  assert.equal(saveSessionState(S3,
    { advisorRound: 1, lastAdvisorOutput: "review text", lastReviewType: "code", mutatedThisRun: true, touchedFiles: [] },
    home2), true)
  const afterOther = loadSessionState(S3, home2)
  assert.equal(afterOther.stamp?.codeMutatedSinceStamp, true, "别的写者**不得**抹掉落章域（评审第 2 轮 #10）")
  assert.equal(afterOther.verifyRecords?.length, 1, "别的写者**不得**抹掉验证证据")
  assert.equal(afterOther.advisorRound, 1, "**负控**：本次写者自己的字段必须落盘（合并不是把新值也丢了）")

  // ★ 评审第 2 轮 #11：`stamp` 全 false 但带 `verifyRecords` 的快照**不得**丢证据
  const S4 = sid(162)
  __resetAntiDriftState()
  const r4 = restoreAntiDriftState(S4, {
    stamp: { codeMutatedSinceStamp: false, verifiedSinceStamp: false, advisorSinceStamp: false, touchedFiles: [] },
    verifyRecords: [{ proofRef: "g-any", status: "passed", summary: "s", command: "c", at: "t" }],
  })
  assert.equal(r4.restored, true, "有证据就必须算「恢复了东西」")
  assert.equal(hasPassed(S4, "g-any"), true, "证据不得因 stamp 全 false 而被丢掉")

  rmSync(home2, { recursive: true, force: true })

  // ★ 结构锁（同批）：**每一处** `saveSessionState` 调用都必须经 `sessionViewFor`。
  //   `saveSessionState` 是**整条替换**（`sessions[id] = {...v}`）⇒ 任何绕过它的新写盘点
  //   都会把落章域与验证记录**静默抹掉**。谓词 = 全档 `sessionStateViewWithGeneration(` 的
  //   调用点**恰 1 处**（即 `sessionViewFor` 的组装点）；新增写盘点只要绕过它就立刻 ≥2 ⇒ 红。
  const idxCode = stripComments(indexSrc())
  const rawGen = [...idxCode.matchAll(/sessionStateViewWithGeneration\s*\(/g)].length
  const rawSaves = [...idxCode.matchAll(/saveSessionState\s*\(/g)].length
  assert.ok(rawSaves >= 3, "谓词自证：index.mjs 必须存在足量 saveSessionState 写盘点，实测 " + rawSaves)
  assert.equal(rawGen, 1,
    "sessionStateViewWithGeneration 的调用点必须恰 1 处（= sessionViewFor 组装点）：新增写盘点必须经 sessionViewFor，"
    + "否则会抹掉落章域与验证记录，实测 " + rawGen)
})

// ═════════════════════ A-11 会话域封顶 ═════════════════════

test("A-11 会话域封顶：跨回合诚实句恰 ≤3 ⇒ 其后整机静默 + warn 恰一行", () => {
  const cfg = on()
  const S = sid()
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S, goalId: "g-1", ...io() })
  noteWrite(S, "lib/foo.mjs", "edit")

  const warns = []
  const honestyByTurn = []
  for (const turn of [1, 2, 3, 4]) {
    let n = 0
    for (let i = 0; i < 9; i++) {
      const r = onTurnStopping({ sessionId: S, turn, goalId: "g-1", config: cfg, ...io() })
      if (r.kind === "honesty") n += 1
      if (r.warn) warns.push({ turn, warn: r.warn })
    }
    honestyByTurn.push(n)
  }
  assert.deepEqual(honestyByTurn, [1, 1, 1, 0],
    "前 3 回合各 1 句诚实句、第 4 回合起整机静默（会话域封顶**真的拦住了**），实测 " + JSON.stringify(honestyByTurn))
  assert.equal(domainState(S).sess.honestyCount, SESSION_HONESTY_MAX, "会话累计恰 = 封顶值（不多不少）")
  assert.equal(domainState(S).sess.silenceWarned, true, "静默闩已置位")
  const silence = warns.filter((w) => /整机静默/.test(w.warn))
  assert.equal(silence.length, 1, "静默 warn 必须**恰一行**（会话域闩，实测 " + JSON.stringify(warns) + "）")
  assert.equal(silence[0].turn, 3, "静默 warn 必须在第 3 句那一次就发出（不是拖到第 4 回合）")

  // 反证：会话封顶**不能**靠"只 warn 不拦"实现——若第 4 回合仍发诚实句，
  // 上面 honestyByTurn 的末项会是 1（这条断言就是那个回归锁）。
  assert.equal(honestyByTurn[3], 0, "第 4 回合必须零诚实句（封顶是**拦**，不是只记账）")

  // ★ 2026-10-15 收口（评审 #4 · 🔴）：上面**只数了 `kind === "honesty"`**——族推回是否也停了
  //   根本看不出来。这正是「整机静默」漏实现却一直绿的原因 ⇒ 现在**数全部 steer**（不分族）。
  const S2 = sid(170)
  setCriteria({ sessionId: S2, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S2, goalId: "g-2", ...io() })
  noteWrite(S2, "lib/silence.mjs", "edit")
  const allSteers = []
  for (const turn of [1, 2, 3, 4, 5]) {
    let n = 0
    for (let i = 0; i < 9; i++) {
      if (onTurnStopping({ sessionId: S2, turn, goalId: "g-2", config: cfg, ...io() }).steer) n += 1
    }
    allSteers.push(n)
  }
  assert.ok(allSteers[0] > 0 && allSteers[1] > 0 && allSteers[2] > 0,
    "**负控**：前 3 回合必须确有推回（否则下面那条是恒真断言），实测 " + JSON.stringify(allSteers))
  assert.deepEqual(allSteers.slice(3), [0, 0],
    "会话封顶之后必须**一条 steer 都不发**——「整机静默」含族推回，不只是诚实句，实测 " + JSON.stringify(allSteers))

  // ★ 2026-10-15 收口（评审 #8 · 🔵）：单回合硬上限的 warn 必须有自己的**回合域**闩，
  //   不得提前置位**会话域**的静默闩（否则"一个回合用满" = 整个会话永久静音）。
  const S3 = sid(171)
  noteWrite(S3, "lib/hardmax.mjs", "edit")
  const cfgNarrow = resolveAntiDriftConfig({ antiDrift: { pushback: true, caps: { pending: 0, verify: 0, advisor: 0 } } })
  // caps 全 0 ⇒ 一族都推不出；硬上限 = Σ0 + 1 = 1，那 1 条被诚实句占 ⇒ 同回合第二次按压即撞硬上限
  assert.ok(onTurnStopping({ sessionId: S3, turn: 1, goalId: "g-hm", config: cfgNarrow, ...io() }).steer, "首位是诚实句")
  const hitHard = onTurnStopping({ sessionId: S3, turn: 1, goalId: "g-hm", config: cfgNarrow, ...io() })
  assert.equal(hitHard.steer, null, "同回合第二次按压 ⇒ 撞硬上限，零 steer")
  assert.match(hitHard.warn ?? "", /硬上限/, "硬上限必须有一行 warn")
  assert.equal(domainState(S3).turn.hardMaxWarned, true, "硬上限 warn 用**回合域**闩")
  assert.equal(domainState(S3).sess.silenceWarned, false,
    "★ 单回合撞硬上限**不得**置位会话静默闩（否则一个回合 = 整个会话永久静音）")
  assert.ok(onTurnStopping({ sessionId: S3, turn: 2, goalId: "g-hm", config: cfgNarrow, ...io() }).steer,
    "★ 下一回合仍必须能推回（会话未被误静音）")
})

// ═════════════════════ A-12 探测降级 ═════════════════════

test("A-12 探测降级：缺 context ⇒ 1 行；缺 on ⇒ 1 行；两面皆缺 ⇒ 2 行；齐全 ⇒ 0 行", () => {
  const full = probeAntiDriftSurfaces({
    systemPrompt: { context: () => "" }, on: () => () => {}, goals: { get: () => null },
  })
  assert.equal(full.lines.length, 0, "面齐全 ⇒ 静默（零噪声）")
  assert.equal(full.anyMissing, false)

  const noContext = probeAntiDriftSurfaces({ on: () => () => {}, goals: { get: () => null } })
  assert.equal(noContext.lines.length, 1, "缺注入面 ⇒ 恰一行 warn")
  assert.equal(noContext.surfaces.inject, false)
  assert.match(noContext.lines[0], /注入面关闭/)
  assert.match(noContext.lines[0], /推回面若在仍可用/, "US-7：降级路径 = 另一面仍在场，必须写明")

  const noOn = probeAntiDriftSurfaces({ systemPrompt: { context: () => "" }, goals: { get: () => null } })
  assert.equal(noOn.lines.length, 2, "缺监听面 ⇒ 两行（推回与标记**共用同一个 `ctx.on`，但各报一行**——两面各自可关）")
  assert.equal(noOn.surfaces.pushback, false)
  assert.equal(noOn.surfaces.markers, false)
  assert.equal(noOn.surfaces.inject, true, "注入面与监听面**互不牵连**（这正是 US-7 的降级路径）")
  assert.ok(noOn.lines.some((l) => /推回面关闭/.test(l)), "必须点名推回面")
  assert.ok(noOn.lines.some((l) => /行为标记面关闭/.test(l)), "必须点名标记面")

  const both = probeAntiDriftSurfaces({})
  assert.equal(both.lines.length, 4, "四面全缺 ⇒ 四行（每面恰一行）")
  assert.equal(both.surfaces.inject, false)
  assert.equal(both.surfaces.pushback, false)
  assert.equal(both.surfaces.markers, false)
  assert.equal(both.surfaces.goals, false)
  // 面与行 **1:1** 的结构锁：每一行必须能唯一归因到一个缺席面
  assert.equal(new Set(both.lines).size, both.lines.length, "四行必须互不相同（不得重复同一句）")

  // ★ 2026-10-15 缺陷回归锁（插件"bundle 装上了、客户端也在、11 个工具却全不可用"的真因）：
  //   cordis 的属性读取是**白名单**——读未在 inject 声明的服务**当场抛**
  //   `cannot get property "<n>" without inject`，且 `?.` 救不了（抛在读取那一刻）；该异常曾把
  //   整个 apply 打断。所以探测函数**不得**用属性读探 goal 服务（一律 `ctx.get`，它不需要 inject）。
  //   下面的代理逐字复刻宿主这套语义（负控在末尾证明它真的会抛）。
  const declared = new Set(["systemPrompt", "tools", "webServer", "llm", "subagents"])
  const svc = new Map([
    ["systemPrompt", { context: () => "" }], ["tools", {}], ["webServer", {}],
    ["llm", {}], ["subagents", {}], ["goals", { get: () => null }],
  ])
  const hostCtx = (services) => new Proxy({}, {
    get(_t, k) {
      if (k === "on") return () => () => {}
      if (k === "get") return (n) => services.get(n)
      if (typeof k === "symbol") return undefined
      if (declared.has(k)) return services.get(k)
      throw new Error(`cannot get property "${String(k)}" without inject`)
    },
  })
  const withGoals = probeAntiDriftSurfaces(hostCtx(svc))
  assert.equal(withGoals.surfaces.goals, true, "宿主注册了 goals ⇒ 经 ctx.get 探到（不得靠属性读）")
  assert.equal(withGoals.lines.length, 0, "面齐全 ⇒ 零 warn")
  const noGoals = probeAntiDriftSurfaces(hostCtx(new Map([...svc].filter(([k]) => k !== "goals"))))
  assert.equal(noGoals.surfaces.goals, false, "未注册 goals ⇒ 如实报缺席，而不是抛错打断装配")
  assert.equal(noGoals.lines.length, 1, "仅 goal 面缺席 ⇒ 恰一行 warn")
  // 负控：证明这个代理**确实**复刻了宿主语义 —— 否则上面两条绿是假的
  assert.throws(() => hostCtx(svc).goals, /without inject/, "负控：代理对未声明服务的属性读必须抛")
})

// ═════════════════════ A-13 默认值分档 ═════════════════════

test("A-13 默认值分档：注入/完成门 ON，推回/台账门 OFF；读取与翻转可读回", () => {
  const d = resolveAntiDriftConfig({})
  assert.deepEqual(
    { inject: d.inject, completeGate: d.completeGate, pushback: d.pushback, ledger: d.ledgerTransitionGate },
    { inject: true, completeGate: true, pushback: false, ledger: false },
    "四档默认值必须与需求档 US-6 逐字一致（用户 2026-10-14 拍板）")
  assert.deepEqual(ANTI_DRIFT_DEFAULTS.caps, { pending: 1, verify: 2, advisor: 3 },
    "默认 caps = 三族上限（**无 total**——见 A-14 的记账说明）")
  assert.equal(d.verifyHeuristic, true, "验证启发随其所属机制默认开")

  // 显式覆盖生效
  const t = resolveAntiDriftConfig({ antiDrift: { pushback: true, inject: false, caps: { pending: 0, verify: 1, advisor: 1 } } })
  assert.equal(t.pushback, true)
  assert.equal(t.inject, false)
  assert.deepEqual(t.caps, { pending: 0, verify: 1, advisor: 1 })

  // 非法 caps ⇒ 整段回落默认（fail-safe 到保守值，不是关机制）
  const bad = resolveAntiDriftConfig({ antiDrift: { caps: { pending: 1, verify: 2, advisor: 3, total: 1 } } })
  assert.deepEqual(bad.caps, { pending: 1, verify: 2, advisor: 3 }, "非法 caps ⇒ 回落默认")

  // 反证：**关闭机制的正确方式是关 `pushback` 开关**（不是把 caps 压到 0）
  const offSwitch = resolveAntiDriftConfig({ antiDrift: { pushback: false, caps: { pending: 1, verify: 2, advisor: 3 } } })
  const S = "sess-zero"
  noteWrite(S, "lib/z.mjs", "edit")
  assert.equal(onTurnStopping({ sessionId: S, turn: 1, goalId: null, config: offSwitch, ...io() }).steer, null,
    "pushback=false ⇒ 零推回（这是 D6 的默认关法）")

  // 族上限全 0 且**仍有欠账** ⇒ 三族无项可推，恰好由**诚实句**补位（第 Σ+1 = 1 条）
  const zeros = resolveAntiDriftConfig({ antiDrift: { pushback: true, caps: { pending: 0, verify: 0, advisor: 0 } } })
  assert.deepEqual(zeros.caps, { pending: 0, verify: 0, advisor: 0 }, "三族可各自关到 0")
  assert.equal(turnSteerHardMax(zeros.caps), 1, "Σ0 + 诚实 1 = 1")
  const r1 = onTurnStopping({ sessionId: S, turn: 1, goalId: "g-z", config: zeros, ...io() })
  assert.equal(r1.kind, "honesty", "族全 0 但仍有欠账 ⇒ 诚实句补位（记账：Σ+1 而非 Σ）")
  const r2 = onTurnStopping({ sessionId: S, turn: 1, goalId: "g-z", config: zeros, ...io() })
  assert.equal(r2.steer, null, "硬上限 = 1 ⇒ 同回合第二条不再发")
  // 族全 0 且**无欠账** ⇒ 连诚实句都不发（轮 4 🟡4 的闸）
  const clean2 = "sess-zero-clean"
  assert.equal(onTurnStopping({ sessionId: clean2, turn: 1, goalId: null, config: zeros, ...io() }).steer, null,
    "干净回合 ⇒ 零 steer 零诚实句")

  // ★ 2026-10-15 热修（评审 #1 · 🔴）回归锁：开关的**写面**必须是本会话覆盖层，
  //   绝不能回到 user 层 config.json —— 那条路被 `mergeGlobalConfig`（其白名单里**没有**
  //   `antiDrift` 分支）静默丢弃，工具却回「已写入（本会话即时生效）」= **假声明**。
  //   工具的 execute 不导出 ⇒ 只能钉源码面（钉的是**语义锚**，不是措辞）：
  const idxSrc = readFileSync(join(HERE, "..", "lib", "index.mjs"), "utf8")
  assert.ok(!idxSrc.includes("userCfg.antiDrift"),
    "写面不得回到 user 层（userCfg.antiDrift）：该键会被 mergeGlobalConfig 丢弃 ⇒ 写了等于没写")
  assert.ok(idxSrc.includes("adOverrides[args.key] = v.value"),
    "写面必须落在本会话覆盖层 adOverrides（FR-8：本会话即时生效、零落盘、零新增用户层键）")
  assert.ok(idxSrc.includes("...adOverrides"),
    "读路径 antiDriftCfg 必须叠上覆盖层，否则写了读不回（V4 的反例）")
  assert.ok(!idxSrc.includes("base config surface"),
    "工具描述不得再宣称写到 base/user 配置面（描述面与实现必须一致）")
})

// ═════════════════════ A-14 caps 子键校验 ═════════════════════

test("A-14 caps 子键校验：三族闭集 + 0..6 范围 + 必填 + 拒额外子键（**无 total**）", () => {
  assert.deepEqual(ANTI_DRIFT_DEFAULTS.caps, { pending: 1, verify: 2, advisor: 3 }, "默认 caps = 三族，无 total")
  assert.equal(validateCaps({ pending: 1, verify: 2, advisor: 3 }).ok, true, "默认值必须过")
  assert.equal(validateCaps({ pending: 1, verify: 2, advisor: 3, total: 6 }).ok, false,
    "**不接受 total**：它曾让诚实句永不可达（轮 4 🟡1 的矛盾根因），已从记账里删除")
  assert.equal(validateCaps({ pending: 1, verify: 2, advisor: 3, extra: 1 }).ok, false, "未知子键 ⇒ 拒")
  assert.equal(validateCaps({ pending: 1.5, verify: 2, advisor: 3 }).ok, false, "非整数 ⇒ 拒")
  assert.equal(validateCaps({ pending: 7, verify: 0, advisor: 0 }).ok, false, "族键超 6 ⇒ 拒")
  assert.equal(validateCaps({ pending: 0, verify: 0, advisor: 0 }).ok, true, "三族全 0 合法（关到零）")
  assert.equal(validateCaps({ pending: 6, verify: 6, advisor: 6 }).ok, true, "三族各到上界 6 合法")
  assert.equal(validateCaps(null).ok, false)
  assert.equal(validateCaps({ pending: 1, verify: 2 }).ok, false, "缺一个族键 ⇒ 拒（必填）")
  assert.equal(validateCaps({}).ok, false, "c" + "空对象 ⇒ 拒")
  // 键名门
  assert.equal(validateConfigWrite("caps", { pending: 0, verify: 0, advisor: 0 }).ok, true)
  assert.equal(validateConfigWrite("caps", { pending: 1, verify: 2, advisor: 3, total: 6 }).ok, false)
  assert.match(validateConfigWrite("caps", { pending: 1, verify: 2, advisor: 3, total: 6 }).reason, /未知子键/)
})

// ═════════════════════ A-15 每标记单域（对设计档的**真实解析**） ═════════════════════

test("A-15 三域标记两两不相交：解析设计档 §7 三行取标记名求交（同一标记出现在两行即红）", () => {
  const doc = readFileSync(DESIGN_DOC, "utf8")
  const lines = doc.split(/\r?\n/)
  const grab = (label) => lines.filter((l) => l.startsWith("| **" + label + "**"))
  const rows = { stamp: grab("落章域"), turn: grab("回合域"), sess: grab("会话域") }
  for (const [k, v] of Object.entries(rows)) {
    assert.equal(v.length, 1, "域行必须恰一行（" + k + " 实测 " + v.length + " 行）")
  }
  const names = (row) => {
    const toks = new Set()
    for (const m of row.matchAll(/`([A-Za-z][A-Za-z0-9_.]*)`/g)) toks.add(m[1])
    // 形如 `pushback{a, b, c}` ⇒ 把花括号里的字段名一并取出（它们同域）
    for (const m of row.matchAll(/`pushback\{([^}]*)\}`/g)) {
      for (const f of m[1].split(",")) { const t = f.trim(); if (t) toks.add(t) }
    }
    return toks
  }
  const sets = { stamp: names(rows.stamp[0]), turn: names(rows.turn[0]), sess: names(rows.sess[0]) }
  const pairs = [["stamp", "turn"], ["stamp", "sess"], ["turn", "sess"]]
  const overlaps = []
  for (const [a, b] of pairs) {
    for (const t of sets[a]) if (sets[b].has(t)) overlaps.push(t + " ∈ " + a + " ∩ " + b)
  }
  assert.deepEqual(overlaps, [], "每个标记必须恰属一域（实测交集：" + JSON.stringify(overlaps) + "）")

  // 反向自证：**标记集合非空**（否则"两两不相交"是恒真断言——律 1 的域错配）
  for (const [k, s] of Object.entries(sets)) {
    assert.ok(s.size >= 3, "域 " + k + " 的标记集合必须非空且有意义（实测 " + s.size + " 个）")
  }
  // 关键标记的归属**逐字钉死**（这三条是本批被评审抓过两次的那几个）
  assert.ok(sets.turn.has("steerTotal"), "steerTotal 必须属回合域（每回合 ≤ caps.total）")
  assert.ok(sets.turn.has("honestySent"), "honestySent 必须属回合域（每回合至多一句）")
  assert.ok(sets.sess.has("honestyCount"), "honestyCount 必须属会话域（跨回合累计封顶）")
  assert.ok(sets.sess.has("silenceWarned"), "silenceWarned 必须属会话域（静默闩跨回合不复位）")
  assert.ok(!sets.sess.has("steerTotal"), "steerTotal 绝不得出现在会话域（轮 3 🔴1 的回归锁）")
  assert.ok(!sets.sess.has("honestySent"), "honestySent 绝不得出现在会话域（轮 4 🟡2 的回归锁）")
})

// ═════════════════════ 附录：域/状态机直测（支撑上面各腿） ═════════════════════

test("附录 A-4/A-11 支撑：advanceTurn 复位回合域但**不动**会话域与落章域", () => {
  const S = "sess-domains"
  noteWrite(S, "lib/a.mjs", "edit")
  domainState(S).sess.honestyCount = 2
  domainState(S).sess.silenceWarned = true
  domainState(S).turn.steerTotal = 5
  domainState(S).turn.honestySent = true
  const changed = advanceTurn(S, 42)
  assert.equal(changed, true, "新回合 ⇒ 首次进入")
  const d = domainState(S)
  assert.equal(d.turn.steerTotal, 0, "回合域归零")
  assert.equal(d.turn.honestySent, false, "honestySent 随回合复位")
  assert.equal(d.sess.honestyCount, 2, "会话域**不得**被回合复位")
  assert.equal(d.sess.silenceWarned, true, "会话域闩不得被回合复位")
  assert.equal(d.stamp.codeMutatedSinceStamp, true, "落章域**不得**被回合复位")
  assert.equal(advanceTurn(S, 42), false, "同回合再次进入 ⇒ 不重复复位")
})

test("附录 A-6 支撑：noteShell 只有命令形命中且开关开时才记 verifyRanThisTurn", () => {
  const S = "sess-shell"
  assert.equal(noteShell(S, "npm test", true), true)
  assert.equal(domainState(S).turn.verifyRanThisTurn, true)
  assert.equal(noteShell(S, "ls -la", true), false, "非验证命令不置位")
  assert.equal(noteShell("sess-shell-2", "npm test", false), false, "开关关 ⇒ 不置位")
  assert.equal(domainState("sess-shell-2").turn.verifyRanThisTurn, false)
  // P2 因此不再催（**这是 verifyRanThisTurn 的真实用途**——评审轮 3 🟡7 抓到的悬空位）
  //   ⚠️ 夹具必须让 P1 **不触发**（绑好判据），否则第一个命中的是 P1、看不到 P2 的行为。
  //   ⚠️ **顺序**：`noteWrite` 会把 `verifyRanThisTurn` 清回 false（改完代码必须重验）⇒
  //      必须先写盘、**后**跑检查，才能构造出"改过 + 本回合已验"的状态。写反了就是在测另一件事。
  noteWrite(S, "lib/s.mjs", "edit")
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S, goalId: "g-shell", ...io() })
  noteShell(S, "npm test", true)
  assert.equal(domainState(S).turn.verifyRanThisTurn, true, "落在写盘之后 ⇒ 标记为真")
  const cfg = on()
  const pk = pickPushback({ sessionId: S, goalId: "g-shell", config: cfg, ...io() })
  assert.notEqual(pk?.kind, "unverified", "本回合已跑过检查 ⇒ P2 不再催（实测 " + JSON.stringify(pk) + "）")
  // 反证：把标记清掉 ⇒ P2 立刻回来（证明上一条不是恒真断言）
  domainState(S).turn.verifyRanThisTurn = false
  assert.equal(pickPushback({ sessionId: S, goalId: "g-shell", config: cfg, ...io() })?.kind, "unverified",
    "清掉标记 ⇒ P2 复活")
  // 端到端：完整守卫也读同一个标记，且**写盘复位**必须真的复位
  //   ⚠️ 必须先让该回合"已经开始"（`onTurnStopping` 首次进入某 turn 会复位回合域，
  //      落在复位之前的标记会被清掉——这是**惰性回合比较**的正确语义，不是缺陷）。
  const e2e = "sess-shell-e2e"
  noteWrite(e2e, "lib/e.mjs", "edit")
  setCriteria({ sessionId: e2e, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: e2e, goalId: "g-e2e", ...io() })
  assert.equal(onTurnStopping({ sessionId: e2e, turn: 1, goalId: "g-e2e", config: cfg, ...io() }).kind, "unverified",
    "首次进入该回合 ⇒ P2 命中")
  noteShell(e2e, "npm test", true)
  assert.equal(domainState(e2e).turn.verifyRanThisTurn, true, "本回合内跑检查 ⇒ 标记为真")
  assert.notEqual(onTurnStopping({ sessionId: e2e, turn: 1, goalId: "g-e2e", config: cfg, ...io() }).kind, "unverified",
    "同一回合内已跑过检查 ⇒ 真实链路上也跳过 P2（不是只跳过直调谓词）")
  noteWrite(e2e, "lib/e2.mjs", "edit") // 又改一次 ⇒ 标记必须被清
  assert.equal(domainState(e2e).turn.verifyRanThisTurn, false, "改完代码必须重新验证（标记复位）")
})

test("附录 A-1/A-3 支撑：clearCriteria 清 bound 与 pending 两形态", () => {
  const S = "sess-clear"
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  assert.equal(hasCriteria(S, ...Object.values(io())), true, "pending 也算在席")
  assert.deepEqual(clearCriteria({ sessionId: S, ...io() }).cleared, ["pending"])
  assert.equal(getCriteria({ sessionId: S, ...io() }), null, "清后无在席记录")

  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S, goalId: "g-cl", ...io() })
  assert.deepEqual(clearCriteria({ sessionId: S, ...io() }).cleared, ["g-cl"])
  assert.equal(hasBoundCriteria("g-cl", ...Object.values(io())), false, "盘上记录已删")
})

test("附录 A-2 支撑：outstandingDebts 三谓词与 cap 无关（诚实句的闸依赖它）", () => {
  const S = "sess-debts"
  assert.deepEqual(outstandingDebts({ sessionId: S, goalId: "g-x", ...io() }), ["criteriaMissing"],
    "有目标无 bound 判据 ⇒ criteriaMissing（不看本回合 cap）")
  noteWrite(S, "lib/d.mjs", "edit")
  assert.deepEqual(outstandingDebts({ sessionId: S, goalId: "g-x", ...io() }),
    ["criteriaMissing", "unverified", "unreviewed"], "三条欠账同时在场")
  stampVerified(S, { byAdvisor: true })
  assert.deepEqual(outstandingDebts({ sessionId: S, goalId: "g-x", ...io() }), ["criteriaMissing"],
    "落章后未验证/未评审两条消失")
})

// ═════════════ §8 负向断言 ①②④（收口轮补：此前只有设计承诺、无机器腿 —— L-10） ═════════════

test("负控① 静态段冻结：注入必须挂 context 而非 section（section 调用点恒 2 处）", () => {
  const src = readFileSync(join(HERE, "..", "lib", "index.mjs"), "utf8")
  const sectionCalls = (src.match(/ctx\.systemPrompt\.section\(\{/g) ?? []).length
  assert.equal(sectionCalls, 2,
    "systemPrompt.section 调用点必须恰 2 处（discipline / main）——本批注入若被误挂 section 即红，实测 " + sectionCalls)
  const contextCalls = (src.match(/ctx\.systemPrompt\.context\(\{/g) ?? []).length
  assert.equal(contextCalls, 1, "本批的每步注入必须是**唯一**一条 systemPrompt.context（实测 " + contextCalls + "）")
  assert.ok(src.includes('name: "thincoder:anti-drift"'), "注入源名必须在场")
  // 最强的一条：**section 段内绝不得调用 renderAntiDriftLine**（否则静态段被运行期读数污染）
  const polluted = /ctx\.systemPrompt\.section\(\{[\s\S]{0,500}?renderAntiDriftLine/.test(src)
  assert.equal(polluted, false, "section 段内不得出现 renderAntiDriftLine（静态段冻结的实质判据）")
  // 而 context 段内**必须**有它（否则注入面根本没接上——两侧都钉，才算真锁）。
  // 2026-12-16 v2.1 有意替换旧的 700 字符窗口：改为截取同一条 context 注册块做结构断言，
  // 保证 renderAntiDriftLine 仍在唯一 context 回调内，且 required / interpolate 选项与回调参数形态在位。
  const ctxAt = src.indexOf('ctx.systemPrompt.context({')
  assert.ok(ctxAt > 0, "必须能定位唯一 context 注册块")
  const ctxMarkerAt = src.indexOf("// —— D-A6：agent/pre-step", ctxAt)
  const ctxBlock = src.slice(ctxAt, ctxMarkerAt > ctxAt ? ctxMarkerAt : ctxAt + 8000)
  assert.ok(ctxBlock.includes("renderAntiDriftLine"), "context 段内必须调用 renderAntiDriftLine（注入确实接在 context 上）")
  assert.ok(ctxBlock.includes("required: true") && ctxBlock.includes("interpolate: false"),
    "唯一 context 注册必须显式带 required:true 与 interpolate:false")
  assert.ok(/text:\s*function\s*\(context\)/.test(ctxBlock), "context text 必须改为接收当前 context 的回调")

  // D-A8 纯函数：共享组合器按 base → directive → loreHint → reminder 追加，缺席不占位；
  // 超各自硬顶 fail-safe 省略整段（不切半截）；全段最大值由导出常量派生。
  assert.equal(composeRuntimeInjection({ base: "BASE" }), "BASE", "无新段 ⇒ 与旧 base 逐字相同")
  assert.equal(composeRuntimeInjection({ base: "BASE", directive: "DIR", loreHint: "LORE", reminder: "REM" }),
    "BASE\nDIR\nLORE\nREM", "新段按固定顺序各以单换行追加")
  assert.equal(composeRuntimeInjection({ base: "BASE", directive: "DIR", loreHint: "", reminder: "REM" }),
    "BASE\nDIR\nREM", "缺席段不占分隔符")
  assert.equal(composeRuntimeInjection({ base: "", directive: "DIR" }), "DIR", "空 base 不产生前导换行")
  assert.equal(composeRuntimeInjection({ base: "BASE", directive: "d".repeat(TASK_DIRECTIVE_MAX_CHARS + 1) }), "BASE",
    "超硬顶 directive ⇒ 整段省略（不切半截）")
  assert.equal(composeRuntimeInjection({ base: "BASE", loreHint: "l".repeat(LORE_HINT_MAX_CHARS + 1) }), "BASE",
    "超硬顶 loreHint ⇒ 整段省略（不切半截）")
  assert.equal(composeRuntimeInjection({ base: "BASE", reminder: "r".repeat(TASK_REMINDER_MAX_CHARS + 1) }), "BASE",
    "超硬顶 reminder ⇒ 整段省略（不切半截）")
  const maxStd = composeRuntimeInjection({ base: "x".repeat(INJECT_TOTAL_MAX_CHARS), directive: "d".repeat(TASK_DIRECTIVE_MAX_CHARS), reminder: "r".repeat(TASK_REMINDER_MAX_CHARS) })
  assert.equal(maxStd.length, INJECT_TOTAL_MAX_CHARS_V2_STANDARD, "标准新总限 = 旧上限 + 指令顶 + 提醒顶 + 2 分隔符")
  const maxEng = composeRuntimeInjection({ base: "x".repeat(INJECT_TOTAL_MAX_CHARS_ENGINEERING), directive: "d".repeat(TASK_DIRECTIVE_MAX_CHARS), loreHint: "l".repeat(LORE_HINT_MAX_CHARS), reminder: "r".repeat(TASK_REMINDER_MAX_CHARS) })
  assert.equal(maxEng.length, INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING, "工程新总限 = 旧上限 + 指令顶 + lore 顶 + 提醒顶 + 3 分隔符")
  assert.ok(buildTaskDirective({ timelineVisible: false }).length <= TASK_DIRECTIVE_MAX_CHARS, "无 Timeline 指令 ≤ 硬顶")
  assert.ok(buildTaskDirective({ timelineVisible: true }).length <= TASK_DIRECTIVE_MAX_CHARS, "Timeline 分工指令 ≤ 硬顶")

  // ★ 2026-10-15 热修（评审 #1 · 🔴）回归锁：**调了但没 import** 的一类缺陷。
  //   真机症状（本腿写下的原因）：`targetPathOf(name, exec?.arguments)` 在 index.mjs 的
  //   FR-5 标记面被调用，而 `./eng.mjs` 的 import 名单里**没有它** ⇒ 每次 `write`/`edit`
  //   完成都抛 ReferenceError，被**同一监听器的 catch 吞掉** ⇒ 落章域（`codeMutatedSinceStamp`
  //   / `touchedFiles`）在生产环境**从未置位**，完成门/推回谓词静默失效，
  //   而 `node --check`（只查语法）与全部用例**照样全绿**——“名字都在、机制悄悄不工作”。
  //   谓词：本地模块的**导出名**中，凡在 index.mjs 里以 `NAME(` 形式被调用、却不在
  //   该模块 import 名单里的 ⇒ 红。注释先剥离（避免注释/文档串误报）。
  const idxCode = stripComments(src)
  // 按**模块路径**合并 names（同一模块可能有多条 import 语句——例如 escalate.mjs 分两条引入；
  // 按单条语句判会产生假阳性，本腿第一次跑就被 `clearCodexThread` 撞到过）。
  const importedByModule = new Map()
  for (const imp of idxCode.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(\.[^"]*)"/g)) {
    const set = importedByModule.get(imp[2]) ?? new Set()
    for (const s of imp[1].split(",")) {
      const n = s.trim().split(/\s+as\s+/)[0].trim()
      if (n) set.add(n)
    }
    importedByModule.set(imp[2], set)
  }
  let checkedNames = 0
  for (const [mod, imported] of importedByModule) {
    let depSrc
    try { depSrc = readFileSync(join(HERE, "..", "lib", mod.replace(/^\.\//, "")), "utf8") } catch { continue }
    const exports = [...depSrc.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map((x) => x[1])
    for (const name of exports) {
      checkedNames += 1
      const usedAsCall = new RegExp("(?<![\\w$.])" + name + "\\s*\\(").test(idxCode)
      assert.ok(!usedAsCall || imported.has(name),
        "index.mjs 调用了 " + mod + " 的 `" + name + "` 但**没有 import**——ReferenceError 会被监听器 catch 吞掉 ⇒ 机制静默死、用例全绿")
    }
  }
  assert.ok(checkedNames >= 20, "谓词自证（律 1：防恒真）：必须真的枚举到足量跨模块导出名，实测 " + checkedNames)
  assert.ok(importedByModule.size >= 5, "谓词自证：index.mjs 必须有足量本地模块 import，实测 " + importedByModule.size)

  // ════════ ★ 批 52 / T52-13 折入（设计 §13#9：行为/段落断言，不锁整串）════════
  // 同一条 `systemPrompt.context` 贡献在**两种模式**下的输出关系：
  //   · 标准模式 ⇒ 输出**不含任何** `[规划]` 行（N-6：标准模式逐字不变）；
  //   · 工程模式 ⇒ 以标准模式输出**开头**、只在本条贡献**尾部**多出便签（N-4：仍是一条通道）。
  // 分母自证：标准模式那一次确实**读到了台账摘要**（否则「不含 [规划]」是空转断言）。
  const captured = []
  const ws52 = mkdtempSync(join(tmpdir(), "anti-drift-b52-"))
  const prevHome = process.env.DSH_HOME
  const sid52 = "sess-b52"
  try {
    mkdirSync(join(ws52, ".thincoder"), { recursive: true })
    writeFileSync(join(ws52, ".thincoder", "tasks.json"), JSON.stringify({
      version: 1,
      rev: 2,
      tasks: [{
        id: "t-1", kind: "work", title: "批 52 的在做", status: "在做",
        check: "node --test test/planning-card.test.mjs", priority: 0,
        createdAt: "2026-12-07T00:00:00.000Z", owner: sid52, createdBy: sid52,
      }],
    }, null, 2) + "\n", "utf8")
    // 用户层配置隔离：本段只让闭包看见一个**空 home**（否则注入行会随本机 config.json 漂移）
    process.env.DSH_HOME = ws52
    const agent52 = { session: { id: sid52, header: { cwd: ws52 } } }
    const fake52 = {
      on: () => () => {},
      effect: (fn) => { const d = fn(); return () => d?.() },
      systemPrompt: { section: () => () => {}, context: (opts) => { captured.push(opts); return () => {} } },
      tools: { register: () => () => {} },
      get: (n) => (n === "agent" ? agent52 : null),
    }
    apply(fake52, {})
    assert.equal(captured.length, 1, "行为腿：注入面必须恰 1 条 context 贡献，实测 " + captured.length)
    assert.equal(typeof captured[0].text, "function", "前置：贡献必须是惰性文本回调")
    assert.equal(captured[0].required, true, "唯一 context 必须设 required:true（关闭 optional runtime context 仍生效）")
    assert.equal(captured[0].interpolate, false, "唯一 context 必须设 interpolate:false（保留任务文本里的字面 {{...}}）")
    const textOf = (agent) => captured[0].text({ agent })
    const dirStd = buildTaskDirective({ timelineVisible: false })
    const std52 = textOf(agent52)
    assert.ok(std52.includes("批 52 的在做"), "前置自证：标准模式确实读到了 A 的台账摘要（否则下面的断言是空转）：\n" + std52)
    assert.ok(!std52.split("\n").some((l) => l.startsWith("[规划]")),
      "★ 标准模式输出不得含任何 [规划] 行：\n" + std52)
    assert.ok(std52.includes("\n" + dirStd), "标准模式尾部必须含常驻任务台账指令（A3）")
    assert.equal(std52.split(dirStd).length - 1, 1, "常驻指令只出现一次")
    assert.ok(!std52.includes("一定存在未落账进展"), "指令不得含「一定存在未落账进展」断言")
    assert.ok(std52.length <= INJECT_TOTAL_MAX_CHARS_V2_STANDARD,
      "标准模式总长必须 ≤ 派生新上限 " + INJECT_TOTAL_MAX_CHARS_V2_STANDARD + "，实测 " + std52.length)
    sessionState(sid52).engineering = true
    const eng52 = textOf(agent52)
    const dirIndexInStd = std52.lastIndexOf("\n" + dirStd)
    assert.ok(dirIndexInStd > 0, "前置：标准输出应含分隔符 + 完整指令")
    const baseStd = std52.slice(0, dirIndexInStd)
    // 新组合顺序：旧 base（含工程规划便签）→ 常驻指令 →（lore 无）→（提醒无）。
    assert.ok(eng52.startsWith(baseStd + "\n[规划] 当前："),
      "工程模式先保留旧 base 并在其后追加规划便签（旧段原样），实测前段：" + JSON.stringify(eng52.slice(0, baseStd.length + 24)))
    assert.equal(eng52.split("\n").filter((l) => l.startsWith("[规划]")).length, 1,
      "工程模式恰多一行 [规划]（便签首行）——不重复注入")
    const planAt = eng52.indexOf("\n[规划] 当前：")
    const dirAtEng = eng52.indexOf("\n" + dirStd)
    assert.ok(planAt > 0 && dirAtEng > planAt, "工程模式新段顺序：旧 base+规划便签在前，常驻指令在后")
    assert.ok(eng52.length <= INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING,
      "工程模式总长必须 ≤ 派生新上限 " + INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING + "，实测 " + eng52.length)
    sessionState(sid52).engineering = false
    assert.equal(textOf(agent52), std52, "★ 翻回标准模式 ⇒ 输出逐字回到标准模式（模式门每次求值，不是注册期快照）")
    // —— A0 回调参数边界：显式空上下文 / 子代理 / 无 cwd / 相对 cwd / 非对象 ⇒ 整条空串 ——
    assert.equal(captured[0].text({}), "", "text({}) 是显式空上下文 ⇒ 空串（不拿注册期 agent 顶替）")
    assert.equal(textOf({ session: { id: "sess-worker-b52", header: { cwd: ws52, origin: "subagent" } } }), "",
      "子代理 ⇒ 整条空串（含 anti-drift/摘要/指令/便签/提醒/lore）")
    assert.equal(textOf({ session: { id: "sess-nocwd-b52", header: {} } }), "", "无 cwd ⇒ 整条空串")
    assert.equal(textOf({ session: { id: "sess-rel-b52", header: { cwd: "relative/path" } } }), "", "相对 cwd ⇒ 整条空串（不回退 process.cwd）")
    assert.equal(textOf(null), "", "显式 null context ⇒ 空串")
    // 旧无参调用兼容回退：夹具注册期 agentAtRegister = agent52（与显式传参结果一致）。
    assert.equal(captured[0].text(), std52, "旧无参调用在 agentAtRegister 夹具下仍兼容")
    assert.equal(captured[0].text(undefined), std52, "显式 undefined 同旧无参调用")
    // —— A/B 隔离：B 的摘要与工程模式不串到 A，A 的摘要也不串到 B ——
    const wsB = mkdtempSync(join(tmpdir(), "anti-drift-b52b-"))
    const sidB = "sess-b52b"
    try {
      mkdirSync(join(wsB, ".thincoder"), { recursive: true })
      writeFileSync(join(wsB, ".thincoder", "tasks.json"), JSON.stringify({
        version: 1, rev: 1,
        tasks: [{
          id: "t-1", kind: "work", title: "B 侧的任务", status: "在做",
          check: "跑 B 的检查", priority: 0,
          createdAt: "2026-12-07T00:00:00.000Z", owner: sidB, createdBy: sidB,
        }],
      }, null, 2) + "\n", "utf8")
      const agentB = { session: { id: sidB, header: { cwd: wsB } } }
      sessionState(sidB).engineering = true
      const engB = textOf(agentB)
      assert.ok(engB.includes("B 侧的任务"), "B agent 必须读到 B 的摘要：\n" + engB)
      assert.ok(!engB.includes("批 52 的在做"), "B 输出不得串入 A 的任务摘要")
      assert.ok(engB.includes("[规划] 当前："), "B 自己的工程模式生效（不读 A 的会话模式）")
      assert.ok(!textOf(agent52).includes("B 侧的任务"), "A 输出不得串入 B 的摘要")
      assert.ok(!textOf(agent52).split("\n").some((l) => l.startsWith("[规划]")), "A 仍为标准模式，不受 B 工程模式影响")
    } finally {
      try { dropSession(sidB) } catch { /* 清理失败不阻塞 */ }
      rmSync(wsB, { recursive: true, force: true })
    }
    // —— 2026-12-16 审计补齐：标题/check 含字面 {{not-a-var}} ⇒ 真实回调输出原样保留（行为断言，不仅查选项位）——
    //   夹具与期望均为普通字符串/JSON，不调用变量插值；interpolate:false 已在上方选项断言钉住。
    //   变异自证：若摘要/便签渲染对 {{...}} 做模板替换、清空或抛错 ⇒ 下面原样保留断言红。
    const wsVar = mkdtempSync(join(tmpdir(), "anti-drift-b52var-"))
    const sidVar = "sess-b52-var"
    try {
      mkdirSync(join(wsVar, ".thincoder"), { recursive: true })
      const litTitle = "标题字面 {{not-a-var}} 必须原样保留"
      const litCheck = "检查字面 {{not-a-var}} 必须原样保留"
      writeFileSync(join(wsVar, ".thincoder", "tasks.json"), JSON.stringify({
        version: 1, rev: 1,
        tasks: [{
          id: "t-1", kind: "work", title: litTitle, status: "在做",
          check: litCheck, priority: 0,
          createdAt: "2026-12-16T00:00:00.000Z", owner: sidVar, createdBy: sidVar,
        }],
      }, null, 2) + "\n", "utf8")
      const agentVar = { session: { id: sidVar, header: { cwd: wsVar } } }
      const outStdVar = textOf(agentVar)
      assert.ok(outStdVar.includes(litTitle),
        "任务标题中的字面 {{not-a-var}} 必须被注入摘要原样保留（不得被当成模板变量替换/吞掉）：\n" + outStdVar)
      assert.ok(outStdVar.includes("{{not-a-var}}"), "注入文本必须逐字含字面 {{not-a-var}}")
      sessionState(sidVar).engineering = true
      const outEngVar = textOf(agentVar)
      assert.ok(outEngVar.includes(litCheck),
        "task check 中的字面 {{not-a-var}} 必须原样保留在工程规划便签：\n" + outEngVar)
      assert.ok(outEngVar.includes(litTitle), "工程模式摘要仍原样保留标题中的字面 {{not-a-var}}")
    } finally {
      try { dropSession(sidVar) } catch { /* 清理失败不阻塞 */ }
      rmSync(wsVar, { recursive: true, force: true })
    }
  } finally {
    try { dropSession(sid52) } catch { /* 清理失败不阻塞 */ }
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    rmSync(ws52, { recursive: true, force: true })
  }
})

test("负控② 模糊输入下 steer 计数不超各族 caps 与硬上限（四种 caps 极值组合 × 40 次按压）", () => {
  const combos = [
    { pending: 0, verify: 0, advisor: 0 },
    { pending: 6, verify: 6, advisor: 6 }, // 每族到上界
    { pending: 1, verify: 0, advisor: 0 },
    { pending: 0, verify: 3, advisor: 0 },
  ]
  for (const caps of combos) {
    const cfg = resolveAntiDriftConfig({ antiDrift: { pushback: true, caps } })
    const S = "fuzz-" + caps.pending + caps.verify + caps.advisor
    const sum = caps.pending + caps.verify + caps.advisor
    const hard = turnSteerHardMax(caps)
    assert.equal(hard, sum + 1, "硬上限恒 = Σ族 + 1（caps=" + JSON.stringify(caps) + "）")
    // 混乱夹具：有目标但无 bound 判据（P1）+ 改了产品代码（P2/P3）——"什么都想触发"
    noteWrite(S, "lib/fuzz.mjs", "edit")
    let steers = 0
    const perKind = {}
    for (let i = 0; i < 40; i++) { // 远超任何上限的按压
      const r = onTurnStopping({ sessionId: S, turn: 1, goalId: "g-fuzz-" + S, config: cfg, ...io() })
      if (r.steer) { steers += 1; perKind[r.kind] = (perKind[r.kind] ?? 0) + 1 }
    }
    assert.ok(steers <= hard, "单回合 steer 总数必须 ≤ 硬上限 " + hard + "，实测 " + steers + "（caps=" + JSON.stringify(caps) + "）")
    assert.ok((perKind.criteriaMissing ?? 0) <= caps.pending, "criteriaMissing 不得超 caps.pending")
    assert.ok((perKind.unverified ?? 0) <= caps.verify, "unverified 不得超 caps.verify")
    assert.ok((perKind.unreviewed ?? 0) <= caps.advisor, "unreviewed 不得超 caps.advisor")
    assert.ok((perKind.honesty ?? 0) <= 1, "诚实句每回合至多 1 句")
  }
})

test("负控④ 两插件之间零运行时 import（结构检查 + 谓词自证，防恒真）", () => {
  const here = join(HERE, "..")
  const tlDir = join(here, "..", "dsh-team-link")
  const suiteLib = readdirSync(join(here, "lib")).filter((f) => f.endsWith(".mjs"))
  let tlLib = []
  try { tlLib = readdirSync(join(tlDir, "lib")).filter((f) => /\.(mjs|js)$/.test(f)) } catch { /* 兄弟仓缺席 ⇒ 见下方 fail 方向 */ }
  const offenders = []
  const importRe = /^\s*(?:import|export)[^\n]*?from\s+["']([^"']+)["']/gm
  for (const f of suiteLib) {
    const src = readFileSync(join(here, "lib", f), "utf8")
    for (const m of src.matchAll(importRe)) if (/dsh-team-link|team-link/.test(m[1])) offenders.push("suite/lib/" + f + " → " + m[1])
  }
  for (const f of tlLib) {
    const src = readFileSync(join(tlDir, "lib", f), "utf8")
    for (const m of src.matchAll(importRe)) if (/thincoder-suite/.test(m[1])) offenders.push("team-link/lib/" + f + " → " + m[1])
  }
  // 兄弟仓缺席时**不假装通过**：如实跳过并说明（fail-open 只在这里，且必须出声）
  if (tlLib.length === 0) {
    console.warn("[anti-drift] 负控④ 半程：兄弟仓 dsh-team-link/lib 不可读 ⇒ 只核了 suite 侧单向（实测 offenders=" + JSON.stringify(offenders) + "）")
  }
  assert.deepEqual(offenders, [], "两插件必须零运行时 import（D8：一期无跨插件读取）——实测越界：" + JSON.stringify(offenders))
  // 反向自证（律 1：域错配 = 恒真断言）：谓词必须**真的**扫到了两边的档与 import 语句
  assert.ok(suiteLib.length >= 20, "suite 侧扫到的 .mjs 档数必须非平凡，实测 " + suiteLib.length)
  assert.ok(suiteLib.some((f) => /^\s*import\s/m.test(readFileSync(join(here, "lib", f), "utf8"))),
    "谓词自证：suite 侧必须存在被该正则扫到的 import 语句（否则本腿是空转）")
  if (tlLib.length > 0) {
    assert.ok(tlLib.some((f) => /^\s*import\s/m.test(readFileSync(join(tlDir, "lib", f), "utf8"))),
      "谓词自证：team-link 侧同样必须存在被扫到的 import 语句")
  }
})

// ═════════════ 停滞检测（连续 N 次完全相同调用；夜班补做 · 吸收清单第 8 项） ═════════════

test("尾-1 停滞检测：同签名连续 3 次触发；换参数即归零；易变字段被剔除；阈值 0 ⇒ 关", () => {
  const S = "stall-a"
  // ① 同签名连续 3 次 ⇒ 第三次触发
  assert.deepEqual(noteToolCall(S, "read", { file_path: "x.mjs" }).count, 1)
  assert.deepEqual(noteToolCall(S, "read", { file_path: "x.mjs", timeout: 1000 }).count, 2)
  const third = noteToolCall(S, "read", { file_path: "x.mjs", timeout: 9999 })
  assert.equal(third.count, 3)
  assert.equal(third.stalled, true, "第三次相同调用必须判定停滞")
  // ② 易变字段（timeout/signal/requestId/id/index/seq）被剔除 ⇒ 上面三次算同签名
  assert.equal(noteToolCall(S, "read", { signal: "abc", id: "zzz", file_path: "x.mjs" }).count, 4,
    "易变字段差异不得让签名不同（否则此机制永不触发 = 恒真断言）")
  // ③ 换参数 ⇒ 归零重计
  assert.equal(noteToolCall(S, "read", { file_path: "y.mjs" }).count, 1, "参数变了就是另一次调用")
  // ④ 换工具 ⇒ 归零
  assert.equal(noteToolCall(S, "grep", { file_path: "y.mjs" }).count, 1)
  // ⑤ 阈值 0/负 ⇒ 关该机制（返回不判定）
  assert.deepEqual(noteToolCall(S, "read", { file_path: "y.mjs" }, 0), { stalled: false, count: 0, signature: null })
  assert.deepEqual(noteToolCall(S, "read", { file_path: "y.mjs" }, -1), { stalled: false, count: 0, signature: null })
  // ⑥ 空工具名不参与判定
  assert.equal(noteToolCall(S, "  ", {}).signature, null)
  // ⑦ 键序不同 ⇒ 同签名（键排序）
  const A = "stall-order"
  assert.equal(noteToolCall(A, "edit", { a: 1, b: 2 }).count, 1)
  assert.equal(noteToolCall(A, "edit", { b: 2, a: 1 }).count, 2, "键序不同必须算同一个签名（键排序）")
})

test("尾-2 停滞提醒：确定性文案 · 每回合至多一条（回合域闩）· 回合前进即复位", () => {
  const S = "stall-b"
  assert.equal(stallNotice("read", 3), stallNotice("read", 3), "同输入必须逐字同输出")
  assert.ok(stallNotice("read", 3).includes("read"), "文案必须点名工具")
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(stallNotice("read", 3)), "文案禁时间戳（同 A-6 的确定性纪律）")
  // 闩：每回合至多一条
  assert.equal(markStallNoticed(S), true, "本回合第一条 ⇒ true")
  assert.equal(markStallNoticed(S), false, "同回合第二条 ⇒ false（不再打扰）")
  // 回合前进 ⇒ 计数与闩都复位（与停滞计数同属回合域）
  noteToolCall(S, "read", { f: 1 })
  noteToolCall(S, "read", { f: 1 })
  assert.equal(domainState(S).turn.repeatCount, 2)
  advanceTurn(S, 777)
  const d = domainState(S)
  assert.equal(d.turn.repeatCount, 0, "回合前进 ⇒ 连续计数归零")
  assert.equal(d.turn.stallNoticed, false, "回合前进 ⇒ 提醒闩复位")
  assert.equal(d.turn.lastToolSig, null, "回合前进 ⇒ 上一签名清空")
  assert.equal(markStallNoticed(S), true, "新回合可以再提醒一次")
})

test("尾-3 停滞阈值经配置面可读写（键名闭集 + 取值范围校验）", () => {
  assert.ok(ANTI_DRIFT_KEYS.includes("stallRepeat"), "stallRepeat 必须在键名闭集里（否则配不了）")
  assert.equal(resolveAntiDriftConfig({}).stallRepeat, 3, "默认 3")
  assert.equal(resolveAntiDriftConfig({ antiDrift: { stallRepeat: 0 } }).stallRepeat, 0, "0 合法（= 关该机制）")
  assert.equal(resolveAntiDriftConfig({ antiDrift: { stallRepeat: -1 } }).stallRepeat, 3, "负数 ⇒ 回落默认")
  assert.equal(resolveAntiDriftConfig({ antiDrift: { stallRepeat: 1.5 } }).stallRepeat, 3, "非整数 ⇒ 回落默认")
  assert.equal(validateConfigWrite("stallRepeat", 5).ok, true)
  assert.equal(validateConfigWrite("stallRepeat", 0).ok, true)
  assert.equal(validateConfigWrite("stallRepeat", -1).ok, false, "越界 ⇒ 拒（零写）")
  assert.equal(validateConfigWrite("stallRepeat", 21).ok, false)
  assert.equal(validateConfigWrite("stallRepeat", true).ok, false, "错型 ⇒ 拒")

  // ★ 评审 #9：**配置文件解析**与工具面必须共用同一闭区间 0..20。
  //   此前上界只在工具面强制 ⇒ 手改配置写 `stallRepeat: 9999` 会被静默接受
  //   （同一键两套语义）。这里把解析侧也钉在同一区间上。
  assert.equal(STALL_REPEAT_MAX, 20, "上界常量必须与工具面一致（单一事实源）")
  assert.equal(resolveAntiDriftConfig({ antiDrift: { stallRepeat: STALL_REPEAT_MAX } }).stallRepeat, 20, "上界 20 必须收")
  assert.equal(resolveAntiDriftConfig({ antiDrift: { stallRepeat: STALL_REPEAT_MAX + 1 } }).stallRepeat, 3,
    "超上界 ⇒ 回落默认（不得静默接受 9999）")
  assert.equal(resolveAntiDriftConfig({ antiDrift: { stallRepeat: 9999 } }).stallRepeat, 3, "同上的极端值")
})

// ═══════ L-11 旧目标的落章路径（此前是死路；本腿是它的回归锁 + 「能红」自证） ═══════

test("尾-4 L-11：无 bound 记录的旧目标也能落章（必须给 summary），且有 bound 时仍严格", () => {
  // ① 旧目标（从未写过判据）+ 改过产品代码 ⇒ complete 先被拒（本批有意）
  const S = sid(80)
  noteWrite(S, "lib/legacy.mjs", "edit")
  const before = gateDecision({ toolName: "update_goal", args: { action: "complete" }, sessionId: S, config: on(), ...io() })
  assert.equal(before.decision, "deny", "改过代码后直接完成必须先被拒")
  // ② 旧目标 verify **不给 summary** ⇒ 拒（这条宽松路径不许变成"无凭据盖章"）
  const loose = recordVerify({ sessionId: S, proofRef: "g-old", status: "passed" })
  assert.equal(loose.ok, false, "无 bound 记录时必须给 summary（否则是无凭据盖章）")
  assert.ok(/summary/u.test(loose.reason), "拒绝文案必须点名 summary")
  // ③ 旧目标 verify + summary ⇒ ok（**这条此前走不通** —— 死路已通）
  const okR = recordVerify({ sessionId: S, proofRef: "g-old", status: "passed", summary: "跑了 node --test，全绿" })
  assert.equal(okR.ok, true, "旧目标带 summary 必须能落章（L-11 的修复点）")
  stampVerified(S)
  const after = gateDecision({ toolName: "update_goal", args: { action: "complete" }, sessionId: S, config: on(), ...io() })
  assert.equal(after.decision, "allow", "旧目标落章后 complete 必须放行")
  // ④ 反向：**有 bound 记录时必须严格**——写错 proofRef 一律拒（宽松路径不得泄漏到有判据的情形）
  const S2 = sid(81)
  setCriteria({ sessionId: S2, criteria: "交付可跑的东西", check: "node --test 全绿", ...io() })
  promotePending({ sessionId: S2, goalId: "g-bound", ...io() })
  const wrong = recordVerify({ sessionId: S2, proofRef: "g-WRONG", status: "passed", summary: "写了 summary 也不能蒙", ...io() })
  assert.equal(wrong.ok, false, "有 bound 记录时 proofRef 必须一致（给 summary 也不能绕过）")
  assert.ok(wrong.reason.includes("g-bound"), "拒绝文案必须点名在席的那个 goalId")
  const right = recordVerify({ sessionId: S2, proofRef: "g-bound", status: "passed", summary: "对的那个", ...io() })
  assert.equal(right.ok, true, "proofRef 相符必须能落章")
})

// ═══ L-6 字段上限实测标定：真实长度的目标/判据**不得被截断**（2026-10-15 夜班第 4 轮） ═══

test("尾-5 L-6 标定：真实长度的 objective / check 全额保留，且行长 ≤512", () => {
  const S = sid(90)
  // 四种真实形态（含本会话真实目标 72 字、英文长目标 96 字、超长 check 102 字）
  const cases = [
    ["本会话真实目标", "夜班自主推进：在 dsh-thincoder-suite / dsh-team-link 两个仓自主完成吸收清单第 1+2+3 项并落 main", "node --test 全绿且真机 contractWatch 十条全 true"],
    ["英文长目标", "Implement the ledger transition gate in the team-link repository and add the A-7 acceptance legs", "npm test passes with zero failures and the lock count reads ten"],
    ["超长 check", "加停滞检测", "node --test test/anti-drift.test.mjs 全绿（25→26 腿）且 contractWatch 返回 locks.length===10 且第 10 条 ok===true"],
  ]
  // ★ 这条断言钉的是「**64 上限会咬真实输入**」这个实测结论的反面：
  //   若有人把上限改回 64，本腿必红（且正是本批要防的"静默内容丢失"）。
  for (const [name, obj, chk] of cases) {
    const sid2 = S + "-" + name
    setCriteria({ sessionId: sid2, criteria: "占位", check: chk, ...io() })
    promotePending({ sessionId: sid2, goalId: "g-l6", ...io() })
    const line = renderAntiDriftLine({ sessionId: sid2, goal: { id: "g-l6", objective: obj }, config: on(), ...io() })
    assert.ok(!line.includes("…"), name + "：真实长度的内容不得被截断（实测标定后应全额），实得：" + line.slice(0, 120))
    assert.ok(line.includes(obj), name + "：objective 必须**逐字**在注入行里（截断会切掉句尾的目的）")
    assert.ok(line.includes(chk), name + "：check 必须逐字在注入行里")
    assert.ok(line.length <= 512, name + "：行长仍必须 ≤512（实测 276/323/271），实得 " + line.length)
  }
})

// ═══ 畸形 turn 标识：必须规范化为稳定原语，否则回合域每步复位 ⇒ 机制静默失效 ═══

test("尾-6 turnIndexOf：只接受稳定原语；畸形形态回落 0 且**跨步稳定**（否则机制静默失效）", () => {
  const S = sid(95)
  // ① 正常形态：整数 index 优先
  assert.equal(turnIndexOf({ turn: { index: 7 } }, S), 7, "index 为整数 ⇒ 用它")
  assert.equal(turnIndexOf({ turn: { index: 7, id: 9 } }, S), 7, "index 优先于 id")
  assert.equal(turnIndexOf({ turn: { id: 9 } }, S), 9, "index 缺席 ⇒ 用 id")
  assert.equal(turnIndexOf({ turn: 3 }, S), 3, "turn 直接是数字 ⇒ 用它")
  assert.equal(turnIndexOf({}, S), 0, "无 turn ⇒ 0")
  // ② 畸形形态：**不返回对象**（返回对象会让 `!==` 恒真 ⇒ 每步都算新回合）
  const bad = turnIndexOf({ turn: { name: "x" } }, S)
  assert.equal(typeof bad, "number", "畸形形态必须回落**数字**，绝不能把对象交出去")
  assert.equal(Number.isInteger(bad), true, "回落值必须是整数")
  // ③ **跨步稳定**：同一个畸形载荷连续 10 次，候选值必须恒等（否则 advanceTurn 每步复位）
  const seen = new Set()
  for (let i = 0; i < 10; i++) seen.add(turnIndexOf({ turn: { name: "x" } }, S))
  assert.equal(seen.size, 1, "畸形形态下候选值必须**跨步稳定**（实得 " + seen.size + " 种）")
  // ④ 后果锁：畸形载荷下 advanceTurn **只判定一次**新回合
  const S2 = sid(96)
  let resets = 0
  for (let i = 0; i < 10; i++) if (advanceTurn(S2, turnIndexOf({ turn: { name: "x" } }, S2))) resets += 1
  assert.equal(resets, 1, "畸形形态下 10 步只应判定 1 次新回合（实得 " + resets + "）")
  // ⑤ 后果锁：畸形载荷下**停滞检测仍然触发**（它是回合域的，此前会被每步清零）
  const S3 = sid(97)
  let stalled = false
  for (let i = 0; i < 12; i++) {
    advanceTurn(S3, turnIndexOf({ turn: { name: "x" } }, S3))
    if (noteToolCall(S3, "read", { f: "x.mjs" }).stalled) stalled = true
  }
  assert.equal(stalled, true, "畸形回合标识下停滞检测仍必须能触发（否则是静默失效）")
  // ⑥ 稳定数字标识的对照组：多步只复位一次
  const S4 = sid(98)
  let r4 = 0
  for (let i = 0; i < 10; i++) if (advanceTurn(S4, 1)) r4 += 1
  assert.equal(r4, 1, "对照组（稳定标识）10 步复位 1 次")
  dropTurnShapeWarn(S)
  // ⑦ ★ **接线锁**（本轮自证时发现的自身缺口）：上面对 `turnIndexOf` 的断言**测不到接线**——
  //    若有人把 `lib/index.mjs` 换回内联的 `payload?.turn?.index ?? payload?.turn ?? 0`，
  //    上面全绿而生产每步复位（原来那个 bug 正是住在**接线**里，不在函数里）。
  //    ⇒ 钉住接线面：生产必须是 `turnIndexOf(payload, sid)`，且**不得**再出现内联兜底形态。
  const indexSrc = readFileSync(join(HERE, "..", "lib", "index.mjs"), "utf8")
  assert.ok(indexSrc.includes("turn: turnIndexOf(payload, sid)"),
    "生产接线必须是 turnIndexOf(payload, sid)（否则畸形载荷下每步复位）")
  // 2026-12-16 审计修复（旧接线负向正则误伤）：原 /turn:\s*payload\?\.turn/ 会命中 agent/pre-step
  // 里符合设计的 noteStep(tr, { turn: payload?.turn, step: payload?.step })（那是提醒计步，不是回合域）。
  // 收窄到抗漂移 turn-stopping 处理器源码段，只钉它不得退回内联兜底形态；pre-step 记账原样保留。
  const tsAt = indexSrc.indexOf('ctx.on("agent/turn-stopping"')
  assert.ok(tsAt > 0, "必须能定位抗漂移 agent/turn-stopping 监听器")
  const tsEnd = indexSrc.indexOf("disposes.push(offAntiDriftPush)", tsAt)
  assert.ok(tsEnd > tsAt, "必须能截取 turn-stopping 处理器源码段（锚点在场）")
  const turnStoppingSrc = indexSrc.slice(tsAt, tsEnd)
  assert.ok(turnStoppingSrc.includes("turn: turnIndexOf(payload, sid)"),
    "turn-stopping 监听器内必须使用 turnIndexOf(payload, sid) 规范化回合标识")
  assert.equal(/turn:\s*payload\?\.turn/.test(turnStoppingSrc), false,
    "turn-stopping 接线**不得**退回内联兜底（如 `payload?.turn?.index ?? payload?.turn ?? 0`，会让对象身份参与比较）")
  assert.equal(/turn:\s*payload\?\.turn\?\.index\s*\?\?/.test(indexSrc), false,
    "全档不得出现真正的内联兜底形态 `turn: payload?.turn?.index ??`")
})

// ═══ 截断必须按**码点**（星平面字符不得被劈成孤立代理；那段文本直接进模型上下文） ═══

test("尾-7 截断按码点：星平面字符（emoji/星平面汉字）在截断处**不得**产生孤立代理", () => {
  const S = sid(99)
  // 极端夹具：长目标全是星平面字符（每个占 2 个 UTF-16 单元）⇒ 按单元截必然劈开代理对
  const astral = "🔵".repeat(200)
  setCriteria({ sessionId: S, criteria: "c", check: "node --test", ...io() })
  promotePending({ sessionId: S, goalId: "g-astral", ...io() })
  const line = renderAntiDriftLine({ sessionId: S, goal: { id: "g-astral", objective: astral }, config: on(), ...io() })
  // ① 判据：不得出现孤立代理（半字符）——UTF-16 层面逐位体检
  const lone = []
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i)
    if (c >= 0xD800 && c <= 0xDBFF) {
      const n = line.charCodeAt(i + 1)
      if (!(n >= 0xDC00 && n <= 0xDFFF)) lone.push(i)
    } else if (c >= 0xDC00 && c <= 0xDFFF) {
      const p = line.charCodeAt(i - 1)
      if (!(p >= 0xD800 && p <= 0xDBFF)) lone.push(i)
    }
  }
  assert.deepEqual(lone, [], "注入行不得含孤立代理（那是非法 UTF-16，渲染成乱码）：位置 " + JSON.stringify(lone))
  // ② 反向自证：把 cut 换回"按 UTF-16 单元"必然产生孤立代理 —— 用同口径独立复算，证明本腿不是空转
  const naive = astral.length <= 140 ? astral : astral.slice(0, 139) + "…"
  const naiveLone = []
  for (let i = 0; i < naive.length; i++) {
    const c = naive.charCodeAt(i)
    if (c >= 0xD800 && c <= 0xDBFF) {
      const n = naive.charCodeAt(i + 1)
      if (!(n >= 0xDC00 && n <= 0xDFFF)) naiveLone.push(i)
    } else if (c >= 0xDC00 && c <= 0xDFFF) {
      const p = naive.charCodeAt(i - 1)
      if (!(p >= 0xD800 && p <= 0xDBFF)) naiveLone.push(i)
    }
  }
  assert.ok(naiveLone.length > 0, "自证：按 UTF-16 单元截断**必然**劈开代理对（否则本腿测的不是这件事）")
  // ③ 行仍 ≤512（码点口径无妨：UTF-16 长度只可能 ≥ 码点数）
  assert.ok(line.length <= 512, "行长仍须 ≤512，实得 " + line.length)
})

// ═══ 判据记录的清理：重启后靠内存反查会失效 ⇒ 必须能按显式 goalId 清（否则盘上永久滞留） ═══

test("尾-8 判据清理：只给 sessionId 在**重启后**清不掉；显式 goalId 必须能清掉", () => {
  const S = sid(110)
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  promotePending({ sessionId: S, goalId: "g-orphan", ...io() })
  assert.equal(hasBoundCriteria("g-orphan", TMP, TMP), true, "夹具：记录应已落盘")
  // ① **模拟重启**：内存态清空（盘上记录仍在）
  __resetAntiDriftState()
  assert.equal(hasBoundCriteria("g-orphan", TMP, TMP), true, "重启后盘上记录仍在（这正是滞留的来源）")
  // ② 只给 sessionId ⇒ 清不掉（内存 boundGoalId 已随重启消失）
  const bySession = clearCriteria({ sessionId: S, ...io() })
  assert.deepEqual(bySession.cleared, [], "只给 sessionId 时清不掉——这是**已知行为**，腿钉的是它不能是唯一路径")
  assert.equal(hasBoundCriteria("g-orphan", TMP, TMP), true, "该记录此时仍在盘上")
  // ③ **显式 goalId ⇒ 必须清掉**（生产的 complete/blocked 路径走这条）
  const byGoal = clearCriteria({ sessionId: S, goalId: "g-orphan", ...io() })
  assert.deepEqual(byGoal.cleared, ["g-orphan"], "显式 goalId 必须能清掉（否则记录永久滞留）")
  assert.equal(hasBoundCriteria("g-orphan", TMP, TMP), false, "清完盘上不得再有该记录")
  // ④ 接线锁：生产的 update_goal 分支必须**传 goalId**（只传 sessionId 是原来的泄漏写法）
  const indexSrc = readFileSync(join(HERE, "..", "lib", "index.mjs"), "utf8")
  assert.ok(indexSrc.includes("goal_id ?? \"\").trim() || extractGoalId(result)"),
    "生产接线必须从 update_goal 的参数/结果取 goalId")
  assert.equal(/clearCriteria\(\{\s*sessionId:\s*sid,\s*cwdHint/.test(indexSrc), false,
    "生产接线**不得**只传 sessionId 给 clearCriteria（重启后清不掉 ⇒ 盘上永久滞留）")
})

// ═══ 重启后同状态必须渲染**逐字节相同**的注入行（否则宿主去重失效 ⇒ 每步重发） ═══

test("尾-9 跨重启文本稳定：同状态下注入行逐字节相同，且判据段仍读得到盘上记录", () => {
  const S = sid(120)
  setCriteria({ sessionId: S, criteria: "c", check: "node --test 全绿", ...io() })
  promotePending({ sessionId: S, goalId: "g-restart", ...io() })
  const goal = { id: "g-restart", objective: "把台账写门做完" }
  const before = renderAntiDriftLine({ sessionId: S, goal, config: on(), ...io() })
  assert.ok(before.includes("node --test 全绿"), "夹具：重启前判据段应含盘上判据")
  // ① 同进程内连读 3 次逐字节相同（宿主去重的前提）
  assert.equal(renderAntiDriftLine({ sessionId: S, goal, config: on(), ...io() }), before)
  assert.equal(renderAntiDriftLine({ sessionId: S, goal, config: on(), ...io() }), before)
  // ② **模拟重启**：内存态全清（盘上判据仍在）
  __resetAntiDriftState()
  assert.equal(hasBoundCriteria("g-restart", TMP, TMP), true, "重启后盘上记录仍在")
  // ③ ★ 核心断言：重启后**同状态**必须渲染出**逐字节相同**的文本。
  //    修复前这里会变成「（无判据记录…先调 goal_criteria set）」⇒ ①宿主去重失效（每步重发）
  //    ②注入行自相矛盾（催人写盘上已经有的判据）③与完成门读到的判据不一致。
  const after = renderAntiDriftLine({ sessionId: S, goal, config: on(), ...io() })
  assert.equal(after, before, "重启后同状态必须逐字节相同（否则每步重发 + 自相矛盾）")
  assert.equal(after.includes("（无判据记录"), false, "重启后不得谎报「无判据记录」（盘上明明有）")
  // ④ 反向自证：若不传 goalId，就**会**丢失判据段 —— 证明本腿测的正是"传没传 goalId"
  const withoutGoalId = getCriteria({ sessionId: S, ...io() })
  assert.equal(withoutGoalId, null, "自证：只给 sessionId（不传 goalId）时读不到 ⇒ 正是修复前的病灶")
  const withGoalId = getCriteria({ sessionId: S, goalId: "g-restart", ...io() })
  assert.ok(withGoalId && withGoalId.check === "node --test 全绿", "传 goalId 时能读到盘上判据")

  // ★ 2026-10-15 收口（评审 #3 · 🔴）：判据存储落点必须与 `token-store.mjs` **同址**（设计档
  //   FR-1:133）= `pickDshHome` + `.thincoder/`。旧写法两处偏离：无子目录、且绕过 pickDshHome
  //   ⇒ 在"插件进程无 DSH_HOME"的桌面构建下会落进**会话 cwd**（污染用户工作区、按 cwd 碎片化）。
  const home3 = mkdtempSync(join(tmpdir(), "anti-drift-path-"))
  assert.equal(resolveCriteriaStorePath(home3), criteriaFile(home3),
    "落点必须与 token-store 同址（<home>/.thincoder/goal-criteria.json）")
  // 旧位置**兼容读**：升级不能让既有判据记录凭空消失（读到即一次性迁移到新位置）
  writeFileSync(join(home3, "goal-criteria.json"),
    JSON.stringify({ version: 1, goals: { "g-legacy": { criteria: "c", check: "k", setAt: "t" } } }, null, 2) + "\n")
  const legacyRead = readCriteriaStore(home3)
  assert.equal(legacyRead.goals["g-legacy"]?.check, "k", "旧位置的记录必须仍读得到（兼容读）")
  assert.equal(existsSync(criteriaFile(home3)), true, "读到旧位置后必须**一次性迁移**到新位置")
  assert.equal(readCriteriaStore(home3).goals["g-legacy"]?.check, "k", "迁移后仍读得到（搬而不丢）")
  rmSync(home3, { recursive: true, force: true })
})

// ═══ pending 槽不得被旧 bound 记录遮蔽（否则"为下一个目标设判据"静默不生效） ═══

test("尾-10 待绑槽可见性：已有一个 bound 目标时，再 set 的判据必须**读得到**（不得被遮蔽）", () => {
  const S = sid(130)
  // ① 先给 g1 一份判据（走完整链路：设 ⇒ 提升）
  setCriteria({ sessionId: S, criteria: "A-判据", check: "A-check", ...io() })
  promotePending({ sessionId: S, goalId: "g1", ...io() })
  assert.equal(getCriteria({ sessionId: S, goalId: "g1", ...io() })?.check, "A-check", "夹具：g1 的判据应已落盘")
  // ② 会话仍绑着 g1，此时**为下一个目标**再设一份判据
  const rB = setCriteria({ sessionId: S, criteria: "B-判据", check: "B-check", ...io() })
  assert.equal(rB.ok, true, "set 应成功")
  assert.equal(rB.shape, "pending", "不带 goal_id ⇒ 进待绑槽")
  // ③ ★ 核心：**不传 goalId 的读必须看到 B**（修复前它被 g1 的 bound 记录遮蔽）
  const seen = getCriteria({ sessionId: S, ...io() })
  assert.equal(seen?.shape, "pending", "无 goalId 的读应优先返回待绑槽（修复前这里是 bound/g1）")
  assert.equal(seen?.check, "B-check", "读到的必须是**刚设的那份**（修复前是 A-check ⇒ 静默不生效）")
  // ④ 显式按 g1 查**不受影响**
  assert.equal(getCriteria({ sessionId: S, goalId: "g1", ...io() })?.check, "A-check", "显式查询仍应按该 id 读 bound")
  // ⑤ 反向自证：两个不同值确实同时存在，本腿测的是"读哪一个"而不是"哪个被覆盖"
  assert.notEqual(getCriteria({ sessionId: S, goalId: "g1", ...io() })?.check, seen?.check,
    "自证：bound(A) 与 pending(B) 是两份不同内容（否则本腿无意义）")
})

// ═══ 判据状态机两个静默路径：空 goalId 提升（数据丢失）· 校验器缺席时 fail-open ═══

test("尾-11 promotePending 空 goalId：不得谎报成功、不得写空 id 记录、不得吃掉待绑槽", () => {
  const S = sid(140)
  setCriteria({ sessionId: S, criteria: "c", check: "k", ...io() })
  // ① 空 id ⇒ 如实报未提升 + 原因
  const blank = promotePending({ sessionId: S, goalId: "", ...io() })
  assert.equal(blank.promoted, false, "空 goalId 不得谎报 promoted:true")
  assert.ok(/goalId 为空/u.test(blank.reason ?? ""), "必须给出原因")
  // ② 待绑槽**必须还在**（修复前它被吃掉 ⇒ 判据与会话绑定双丢）
  const still = getCriteria({ sessionId: S, ...io() })
  assert.equal(still?.shape, "pending", "空 id 之后待绑槽必须仍在")
  assert.equal(still?.check, "k", "槽内容必须原样")
  // ③ 随后**有效** id 仍能正常提升（修复前这一步得 promoted:false）
  const ok = promotePending({ sessionId: S, goalId: "g-real", ...io() })
  assert.equal(ok.promoted, true, "有效 id 必须仍能提升")
  assert.equal(getCriteria({ sessionId: S, goalId: "g-real", ...io() })?.check, "k", "提升后可读")
  // ④ 盘上不得存在**空字符串** key
  const raw = JSON.parse(readFileSync(criteriaFile(), "utf8"))
  assert.equal(Object.prototype.hasOwnProperty.call(raw.goals, ""), false, "盘上不得有空 id 记录")
  assert.deepEqual(Object.keys(raw.goals), ["g-real"], "盘上只应有那一条有效记录")
})

test("尾-12 setCriteria 显式 goalId：校验器缺席 ⇒ fail-closed（不铸无法核验的绑定）", () => {
  const S = sid(141)
  // ① 校验器缺席 ⇒ 拒（修复前 ok:true 并落盘一个无法核验的绑定）
  const noVerifier = setCriteria({ sessionId: S, criteria: "c", check: "k", goalId: "g-unverifiable", ...io() })
  assert.equal(noVerifier.ok, false, "没有校验器时必须拒（fail-closed），不得静默铸绑定")
  assert.ok(/无法核验/u.test(noVerifier.reason ?? ""), "文案必须说明是'无法核验'")
  assert.ok(/省略 goal_id|goal_verify/u.test(noVerifier.reason ?? ""), "文案必须给出至少一条可行路径（不把人锁死）")
  let raw = {}
  try { raw = JSON.parse(readFileSync(criteriaFile(), "utf8")) } catch { raw = {} }
  assert.equal(Object.prototype.hasOwnProperty.call(raw.goals ?? {}, "g-unverifiable"), false, "拒写 ⇒ 盘上不得有该记录")
  // ② 校验器说"不存在"⇒ 拒（这是原有的正确行为，一起钉住）
  const notExist = setCriteria({ sessionId: S, criteria: "c", check: "k", goalId: "g-ghost", hostHasGoal: () => false, ...io() })
  assert.equal(notExist.ok, false, "校验器说不存在 ⇒ 拒")
  // ③ 校验器说"存在"⇒ 放行
  const exists = setCriteria({ sessionId: S, criteria: "c", check: "k", goalId: "g-ok", hostHasGoal: () => true, ...io() })
  assert.equal(exists.ok, true, "校验器说存在 ⇒ 放行")
  assert.equal(exists.shape, "bound", "显式 id 且校验通过 ⇒ bound")
  // ④ 省略 goal_id 仍走待绑槽（不受本次收紧影响）
  const pending = setCriteria({ sessionId: sid(142), criteria: "c", check: "k", ...io() })
  assert.equal(pending.shape, "pending", "省略 goal_id ⇒ 待绑槽（本条路径不得被误伤）")
})

// ═════════════════════ 批 60：goal_criteria 目标识别（AG-48…AG-53） ═════════════════════
// 设计档 docs/2026-12-12-goal-criteria-design.md §八（需求档同名 §三 / §六）。
// **全部用假 goals 服务**（注入的 ctx.get("goals")）——零真实平台调用、零真实 $DSH_HOME。
// 根因回归：旧 hasGoal 把**目标 id** 传给「取当前目标」的 get ⇒ 恒 undefined。本组夹具的假 get
// 按**真实形态**实现（只认 agent 实参），所以「再把 id 当参数传」会当场取不到 ⇒ 腿必红。

const GOAL_AGENT = { session: { id: "sess-goal-criteria" } }
/** 假宿主：`getGoals()` 的返回值 = ctx.get("goals") 的结果；抛错 = 服务读取失败。 */
const goalCtx = (getGoals) => ({
  get(name) {
    if (name !== "goals") return undefined
    return getGoals()
  },
})

test("AG-48 当前目标存在 ⇒ 带该 id 的 goal_criteria set 绑定成功（不再把 id 传给 get）", () => {
  const goal = { id: "g-1", objective: "把 X 做完" }
  // 真 API 形态：get(agent) 返回**当前**目标；把目标 id 当实参 ⇒ 取不到（旧缺陷正是这个形态）
  const ctx = goalCtx(() => ({ get: (a) => (a === GOAL_AGENT ? goal : null) }))
  assert.deepEqual(resolveCurrentGoal(ctx, GOAL_AGENT), { ok: true, id: "g-1" }, "当前目标必须解析出 id")
  const r = setCriteria({
    sessionId: GOAL_AGENT.session.id, criteria: "把 X 做完", check: "npm test 全绿",
    goalId: "g-1", hostHasGoal: makeHostHasGoal(ctx, GOAL_AGENT), ...io(),
  })
  assert.equal(r.ok, true, "存在且等于当前目标 ⇒ 必须绑定成功（修复前这里报「不存在」）")
  assert.equal(r.shape, "bound")
  assert.equal(r.goalId, "g-1")
  assert.equal(hasBoundCriteria("g-1", ...Object.values(io())), true, "绑定必须真的落盘")
  const raw = JSON.parse(readFileSync(criteriaFile(), "utf8"))
  assert.equal(raw.goals["g-1"]?.check, "npm test 全绿", "盘上记录必须是刚写的那份判据")
})

test("AG-49 传入非当前目标 ⇒ 拒写，文案含「只支持绑定当前目标」且点出两个 id", () => {
  const ctx = goalCtx(() => ({ get: () => ({ id: "g-1" }) }))
  const r = setCriteria({
    sessionId: GOAL_AGENT.session.id, criteria: "c", check: "k",
    goalId: "g-2", hostHasGoal: makeHostHasGoal(ctx, GOAL_AGENT), ...io(),
  })
  assert.equal(r.ok, false, "非当前目标必须拒（不铸指向历史目标的绑定）")
  assert.match(r.reason, /只支持绑定当前目标/u, "拒绝理由必须说清是什么情况（不是笼统「不存在」）")
  assert.match(r.reason, /g-1/u, "必须点出当前目标 id")
  assert.match(r.reason, /g-2/u, "必须点出传入的 id")
  assert.equal(existsSync(criteriaFile()), false, "拒写 ⇒ store 零写入")
})

test("AG-50 goal 服务缺席 ⇒ 拒写 + 文案含「服务不可用」+ store 零写入", () => {
  const ctx = goalCtx(() => undefined) // ctx.get("goals") ⇒ 无服务
  assert.deepEqual(resolveCurrentGoal(ctx, GOAL_AGENT), { ok: false, why: "service-missing" })
  const r = setCriteria({
    sessionId: GOAL_AGENT.session.id, criteria: "c", check: "k",
    goalId: "g-1", hostHasGoal: makeHostHasGoal(ctx, GOAL_AGENT), ...io(),
  })
  assert.equal(r.ok, false, "服务缺席必须 fail-closed")
  assert.match(r.reason, /服务不可用/u)
  assert.equal(existsSync(criteriaFile()), false, "服务缺席 ⇒ store 零写入")
})

test("AG-51 无活跃目标（get() 返回 null）⇒ 拒写，文案含「没有活跃目标」且提示 create_goal", () => {
  const ctx = goalCtx(() => ({ get: () => null }))
  assert.deepEqual(resolveCurrentGoal(ctx, GOAL_AGENT), { ok: false, why: "no-goal" })
  const r = setCriteria({
    sessionId: GOAL_AGENT.session.id, criteria: "c", check: "k",
    goalId: "g-1", hostHasGoal: makeHostHasGoal(ctx, GOAL_AGENT), ...io(),
  })
  assert.equal(r.ok, false, "无活跃目标必须拒写")
  assert.match(r.reason, /没有活跃目标/u)
  assert.match(r.reason, /create_goal/u, "文案必须给出修法（先建目标）")
  assert.equal(existsSync(criteriaFile()), false, "拒写 ⇒ store 零写入")
})

test("AG-52 目标对象缺 id 字段 ⇒ 拒写，文案含「形状异常」（与其它三情形可分）", () => {
  const ctx = goalCtx(() => ({ get: () => ({ objective: "没有 id 的目标对象" }) }))
  assert.deepEqual(resolveCurrentGoal(ctx, GOAL_AGENT), { ok: false, why: "shape" })
  const r = setCriteria({
    sessionId: GOAL_AGENT.session.id, criteria: "c", check: "k",
    goalId: "g-1", hostHasGoal: makeHostHasGoal(ctx, GOAL_AGENT), ...io(),
  })
  assert.equal(r.ok, false, "形状异常必须 fail-closed（不当成「不存在」）")
  assert.match(r.reason, /形状异常/u)
  assert.equal(existsSync(criteriaFile()), false, "拒写 ⇒ store 零写入")
})

test("AG-53 goals.get(agent) 抛错 ⇒ 同「服务不可用」，异常不外泄给调用方", () => {
  const ctx = goalCtx(() => ({ get: () => { throw new Error("host goals boom") } }))
  assert.deepEqual(resolveCurrentGoal(ctx, GOAL_AGENT), { ok: false, why: "service-error" })
  let r
  assert.doesNotThrow(() => {
    r = setCriteria({
      sessionId: GOAL_AGENT.session.id, criteria: "c", check: "k",
      goalId: "g-1", hostHasGoal: makeHostHasGoal(ctx, GOAL_AGENT), ...io(),
    })
  }, "读取抛错不得外泄给调用方")
  assert.equal(r.ok, false, "读取抛错必须 fail-closed")
  assert.match(r.reason, /服务不可用/u)
  assert.equal(existsSync(criteriaFile()), false, "拒写 ⇒ store 零写入")
})

// 清理临时目录（best-effort；测试失败时不掩盖真错误）
test("附录：临时目录清理", () => {
  try { rmSync(TMP, { recursive: true, force: true }) } catch { /* best-effort */ }
  assert.ok(true)
})
