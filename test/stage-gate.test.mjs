// stage-gate.test.mjs — 阶段门（stageGateNote）三态 + 接线断言（批 9 · 设计档 §6.4 / AC-9/AC-10/AC-11）。
//
// 本档锁四件事：
//   ① **判定三态**（全 passed ⇒ 零横幅 · 任一 failed ⇒ 点名阶段号 · 表缺失/不可解析 ⇒ UNDECLARED）；
//   ② **接线**：每个**成功交付返回点**各调一次（helper 单一实现 —— D-26-⑥），**失败/abort 返回点零接线**
//      （失败交付已是失败，不需声明闸——AGENTS 令牌化的边缘设计，见设计档 §6.4/图 2）；
//   ③ **横幅形态**：置于交付文本**前部**，报告正文**一字不改**（US-9：主代理要读完整报告来发修复轮）。
//   ④ **形状放宽（D-54）**：表头 **≥3 列**且按名定位（中文表头 / 多一列均可）· 数据行 **≥3 格** ·
//      状态词中英双表；横幅文案按「找不到带头行」与「表在场但不可解析」**分岔**（诊断质量）。
//
// ★ 计数口径说明（**与设计档 §10.3 / AC-11 的「5 个成功返回点」的差异，如实登记、不静默**）：
//   设计档 / 纪要初稿把「4 个路径（codex 同步 / codex 后台 / dsh 同步 / dsh 后台）**+ 主返回点**」
//   记为 5，并引了 `eng.mjs:665 / :719 / :790 / :918` 四个行号。**实测（接线落地后的当前值）**：
//   `deliverBookkeeping` 的调用点共 **4** 处 —— `lib/eng.mjs:747 / :802 / :874 / :1003`（与设计档
//   首部口径表一致）；初稿那四个行号是**接线前的旧值**（helper 插入后整体下移），**不是实测现值**。
//   而初稿所称「主返回点 :918 一带」与「dsh 同步」**是同一个返回点**（簿记调用与其同属一个
//   返回语句的 `return`）——「5」是把同一处数了两遍的产物。故本档按**实测 4** 接线，并把
//   「接线数 == 簿记数」做成**结构配对断言**（任何一处漏接或劈叉都会红），断言强度不降。
import { test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { dirname, join, resolve } from "node:path"
import { stageGateNote, buildCoderBrief, runEngCoder } from "../lib/eng.mjs"
import { sessionState, dropSession } from "../lib/state.mjs"

process.env.DSH_HOME = ""
const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const LIB_DIR = join(PLUGIN_DIR, "lib")
// EOL 归一：见 test/doc-hygiene.test.mjs 同款说明（LF blob 在 core.autocrlf=true 的检出里是 CRLF）。
const ENG_SRC = readFileSync(join(LIB_DIR, "eng.mjs"), "utf8").replace(/\r\n/g, "\n")

const BANNER_HEAD = "[thincoder-suite] stage verification: "

/** 一份合法的阶段状态表（契约列位：Stage | Status | check summary）。 */
const table = (rows) => ["| Stage | Status (passed/failed/skipped) | check summary |", "|---|---|---|", ...rows].join("\n")
const ALL_PASSED = table(["| 1 | passed | node --check lib/a.mjs |", "| 2 | passed | node --test test/a.test.mjs |"])
const ONE_FAILED = table(["| 1 | passed | ok |", "| 2 | failed | node --test test/b.test.mjs → red |", "| 3 | passed | ok |"])
/** 阶段列表：门只在**派遣带了 stages** 时才核验（§9 边界 1）。 */
const STAGES = [
  { goal: "g1", files: ["lib/a.mjs"], acceptance: "a", check: "node --check lib/a.mjs" },
  { goal: "g2", files: ["lib/b.mjs"], acceptance: "b", check: "node --test test/b.test.mjs" },
]

// ————————————— ① 判定三态 —————————————

test("T-SG1 (AC-9): 全 passed ⇒ 零横幅；任一 failed ⇒ 点名阶段号；表缺失 ⇒ UNDECLARED", () => {
  assert.equal(stageGateNote(STAGES, ALL_PASSED + "\n\nTouched files: lib/a.mjs"), "",
    "全 passed ⇒ **零横幅**（不许有噪声）")
  const failed = stageGateNote(STAGES, ONE_FAILED)
  assert.ok(failed.startsWith(BANNER_HEAD), "横幅必须走响亮通道：" + JSON.stringify(failed))
  assert.ok(failed.includes("FAILED stage 2"), "必须**点名阶段号**（只写「有阶段失败」不可诊断）：" + failed)
  assert.ok(!failed.includes("FAILED stage 1") && !failed.includes("FAILED stage 3"), "不得误伤通过阶段：" + failed)
  const undeclared = stageGateNote(STAGES, "delivered ok\n\nTouched files: lib/a.mjs")
  assert.ok(undeclared.includes("UNDECLARED"), "表缺失 ⇒ UNDECLARED：" + undeclared)
  assert.ok(undeclared.startsWith(BANNER_HEAD), "UNDECLARED 同样是响亮横幅")
})

test("T-SG2 (AC-10): skipped 无 summary ⇒ 横幅；skipped 带 summary ⇒ 零横幅", () => {
  const withReason = table(["| 1 | passed | ok |", "| 2 | skipped | 上游未交付该面，留待批 10 |"])
  assert.equal(stageGateNote(STAGES, withReason), "", "skipped **带** summary ⇒ 合法（不冤杀）")
  const noReason = table(["| 1 | passed | ok |", "| 2 | skipped |  |"])
  const out = stageGateNote(STAGES, noReason)
  assert.ok(out.includes("skipped without a summary 2"), "skipped 无理由必须点名：" + out)
  // 两族同时命中 ⇒ 用 ` · ` 连接（两条信息都不许丢）
  const both = table(["| 1 | failed | red |", "| 2 | skipped |  |", "| 3 | passed | ok |"])
  const bothOut = stageGateNote(STAGES, both)
  assert.ok(bothOut.includes("FAILED stage 1") && bothOut.includes("skipped without a summary 2"),
    "两类不合格必须同时报出：" + bothOut)
})

test("T-SG3 (§9 边界 1+2+3): 未带 stages ⇒ 不核验；缺列 / 超扫描窗 ⇒ UNDECLARED（宁响亮不猜）", () => {
  for (const s of [undefined, null, [], "stages"]) {
    assert.equal(stageGateNote(s, "no table here"), "", "未带 stages ⇒ 不核验（" + JSON.stringify(s) + "）")
  }
  // 断到 AC-9 声明的**确定结果**（都走 UNDECLARED 分支）。**不得**写成「两个调用相等」——
  // 若两者都返回空串，相等照样成立，断言会静默恒真（律 1：谓词必须写全结果，不是写全关系）。
  for (const emptyish of ["", "x"]) {
    const declared = stageGateNote(STAGES, emptyish)
    assert.ok(declared.includes("UNDECLARED"),
      "空报告与无表报告都必须判 UNDECLARED（实测报告 " + JSON.stringify(emptyish) + " ⇒ "
      + JSON.stringify(declared) + "）")
  }
  // 缺 check summary 列 ⇒ 按列位取值失败 ⇒ UNDECLARED（不是「猜成 skipped 无理由」）
  const twoCols = ["| Stage | Status |", "|---|---|", "| 1 | failed |"].join("\n")
  assert.ok(stageGateNote(STAGES, twoCols).includes("UNDECLARED"), "缺列 ⇒ UNDECLARED")
  // 表在头部但超出 4000 字符扫描窗 ⇒ UNDECLARED（契约要求表在**最前**，超窗即违约）
  const late = "x".repeat(4200) + "\n" + ONE_FAILED
  assert.ok(stageGateNote(STAGES, late).includes("UNDECLARED"), "超扫描窗 ⇒ UNDECLARED")
  const early = "pad\n" + ONE_FAILED
  assert.ok(stageGateNote(STAGES, early).includes("FAILED stage 2"), "窗内的表照常解析")
  // 表在头部之后仍能被找到（契约是「最前」，但门按扫描窗找表，不按行号猜）
  const headerless = ["some prose", "| Stage | Status | check summary |", "|---|---|---|", "| 1 | failed | red |"].join("\n")
  assert.ok(stageGateNote(STAGES, headerless).includes("FAILED stage 1"), "带前置散文的表仍可解析")
})

// ————————————— ② 接线（成功返回点全接，失败/abort 返回点零接） —————————————

test("T-SG4 (AC-11 / 锚 N5): 每个成功交付返回点各调一次 stageGateNote；失败/abort 返回点零接线；零新执行面", () => {
  const callSites = (ENG_SRC.match(/stageGateNote\(/g) ?? []).length - 1 // 减去函数定义自身
  const bookkeepingSites = (ENG_SRC.match(/deliverBookkeeping\(/g) ?? []).length - 1
  assert.equal(bookkeepingSites, 4, "簿记调用点实测 = 4（codex 同步/后台 + dsh 同步/后台）")
  assert.equal(callSites, bookkeepingSites,
    "**结构配对**：门必须与簿记**同点同数**（漏接 ⇒ 门按路径劈叉；多接 ⇒ 在无交付处加横幅）")

  // 四个成功返回点的**逐点**接线断言（每个都是独立的返回语句）
  const POINTS = [
    ["codex 后台", "output: stageGateNote(stages, env.text) + deliveryText(env.text)"],
    ["codex 同步", "return stageGateNote(stages, env.text) + deliveryText(env.text) + capNote"],
    ["dsh 后台", 'output: stageGateNote(stages, outputText) + warnPrefix() + "eng_coder delivery:\\n"'],
    ["dsh 同步", 'return stageGateNote(stages, outputText) + warnPrefix() + "eng_coder delivery:\\n"'],
  ]
  for (const [label, needle] of POINTS) {
    assert.ok(ENG_SRC.includes(needle), label + " 成功返回点未接线（缺：" + needle + "）")
  }

  // 反向：失败 / abort 返回点**一律不含**门调用（逐 return 语句判）
  const returns = ENG_SRC.split("\n").filter((l) => /\breturn\b/.test(l))
  const failureish = returns.filter((l) => /status: "failed"|failureText\(|eng_coder error|eng_coder aborted|eng_coder ended|failed to start/.test(l))
  assert.ok(failureish.length >= 8, "失败/abort 返回点应被识别到（实测 " + failureish.length + " 条）")
  for (const l of failureish) {
    assert.ok(!l.includes("stageGateNote"), "失败/abort 返回点不得接门：" + l.trim().slice(0, 120))
  }
  // 门调用只出现在成功返回点上（4 条，且都携带交付文本）
  const wired = returns.filter((l) => l.includes("stageGateNote"))
  assert.equal(wired.length, 4, "门调用点必须恰为 4 条 return/字段语句（实测 " + wired.length + "）")
  for (const l of wired) {
    assert.ok(/deliveryText\(|eng_coder delivery:/.test(l), "接线点必须携带交付文本：" + l.trim().slice(0, 120))
  }

  // 执行面基线（批 26 / 决策 D26-5 有意改锁）：原锁「`lib/**` 的子进程调用点计数恒 1（仅 codex 适配器）」。
  // 随 D48-2 宿主验收回执落地放宽——`lib/host-check.mjs` 新增一个执行面调用点（D48-5 leaf 模块：
  // `runHostStageChecks` 的 spawn，跑 stages 的 check 命令做验收，设计档 docs/dsh017-batch26-design.md
  // §2.5 执行信封；原写「eng.mjs」系 D48-5 抽模块前的落点）。「门纯解析、不得 spawn」的原始语义仍成立：
  // stageGateNote 函数体切片的四标识符禁用检查（T-SG6）原样保留。
  // 批 40 再换基线 2 → 3：新增的 lib/system-proxy.mjs 用 execFileSync 起 reg.exe（Windows 系统代理
  // 读取——`codexCli.proxyMode=inherit` 的系统代理兜底）是**第三处**有意执行面。
  // 批 49 再换基线 3 → 6：antigravity runner 的三处有意执行面——lib/antigravity-adapter.mjs
  // （agy 子进程 + --version/models 探测）· lib/workspace-fingerprint.mjs（git status 只读快照）·
  // lib/child-process.mjs（killTree 的 taskkill 回落：未注入 spawn 时用真 spawn，与 codex 原实现
  // 逐字同义；抽模块不改行为）。新基线 = 6；再新增执行面（计数 > 6）仍会红（锁的判别力不降，
  // 只随设计变更换基线）。
  // 批 58 的隔离副本 **Git 清单**读面（`tryGitManifest` → `makeGitRunner` 异步 `execFile`；设计档
  // 2026-12-09-config-safety §四 D2 / 2026-12-04-antigravity-runner §8.1）与既有 agy 子进程**共用**
  // lib/antigravity-adapter.mjs 的同一条 import ⇒ 导入面不因它变化。
  // ★ 2026-12-13 评审 #4 订正计数口径：原锁统计 `child_process` 的**字面出现次数**——该档 :1011
  //   的**注释**（「缺省 = node:child_process.execFile」）被算成一处 ⇒ 基线虚高为 7，且无害的注释
  //   清理会让 7→6 假红。现口径 = **`node:child_process` 导入语句**计数（`from …` / `require(…)`），
  //   基线 6 档；新增执行面（新档 import，或把既有用法搬进新档）仍会红。历史行里的 1/2/3/6 是
  //   旧口径（字面出现次数）下的沿革，不按新口径重算。
  const hits = readdirSync(LIB_DIR).filter((f) => f.endsWith(".mjs"))
    .reduce((n, f) => n + (readFileSync(join(LIB_DIR, f), "utf8").match(/(?:from\s+|require\()\s*["']node:child_process["']/g) ?? []).length, 0)
  assert.equal(hits, 6, "`lib/**` 的 node:child_process 导入语句 = 6 档（antigravity-adapter · child-process · codex-adapter · host-check · system-proxy · workspace-fingerprint）——实测 " + hits)
})

// ————————————— ③ 端到端：横幅前置 + 报告正文一字不改 + 失败路径反向 —————————————

const mkHome = () => mkdtempSync(join(tmpdir(), "thincoder-sg-"))
const rmHome = (h) => { try { rmSync(h, { recursive: true, force: true }) } catch { /* 已清理 */ } }

/** eng 会话 fixture：engineering=true + 有效 token（两段式 uuid:expiresAt）。 */
function makeEngState(id) {
  const state = sessionState(id)
  state.engineering = true
  state.designToken = randomUUID() + ":" + (Date.now() + 3600_000)
  return state
}

/** deps stub：subagents.start 收集 request，并按 `report` / `stopReason` 返回交付。 */
function makeDeps(id, home, started, report, stopReason) {
  const subagents = {
    async start(kind, req) {
      started.push(req)
      return {
        result: Promise.resolve({ output: [{ type: "text", text: report }], stopReason, diagnostic: null }),
        dispose: async () => {},
      }
    },
  }
  const llm = {
    async resolveModelInfo() {
      return { reasoning: { efforts: [{ id: "off" }, { id: "low" }, { id: "medium" }, { id: "high" }, { id: "max" }], defaultEffort: "low" } }
    },
  }
  return {
    ctx: { subagents, llm },
    agent: { session: { id, header: { cwd: PLUGIN_DIR } }, options: { provider: "p", model: "m" } },
    config: {}, signal: undefined, configDefaultEngineering: false, storPathOverride: home,
  }
}

test("T-SG5 (US-8 / US-9): 端到端——横幅落在交付文本**前部**，报告正文一字不改；失败交付整条不接门", async () => {
  const home = mkHome()
  try {
    // (1) 成功 + 报告自报 stage 2 failed ⇒ 横幅在前，正文逐字保留
    const sid = "sg-e2e-" + randomUUID()
    makeEngState(sid)
    const report = ONE_FAILED + "\n\nTouched files: lib/a.mjs, docs/x.md"
    const out = await runEngCoder(makeDeps(sid, home, [], report, "completed"), {
      task: "implement the staged design", designToken: sessionState(sid).designToken, stages: STAGES,
    })
    assert.ok(out.startsWith(BANNER_HEAD), "横幅必须在交付文本**最前**：" + JSON.stringify(out.slice(0, 80)))
    assert.ok(out.includes("FAILED stage 2"), "点名阶段号")
    assert.ok(out.includes(report), "报告正文必须**一字不改**地在位（主代理要靠它发修复轮）")
    assert.ok(out.includes("eng_coder delivery:"), "交付信封照旧（不阻断）")
    // 簿记语义零改动：`Touched files:` 尾行仍被簿记解析（touchedFiles 合并照常）
    assert.ok(sessionState(sid).touchedFiles.includes("lib/a.mjs"), "簿记照常消费尾行")
    assert.equal(sessionState(sid).mutatedThisRun, true, "簿记语义零改动（mutated 照常置位）")
    dropSession(sid)

    // (2) 成功 + 报告合规 ⇒ 零横幅（同一条链路，证明横幅不是无条件附加）
    const sid2 = "sg-e2e2-" + randomUUID()
    makeEngState(sid2)
    const clean = ALL_PASSED + "\n\nTouched files: lib/a.mjs"
    const out2 = await runEngCoder(makeDeps(sid2, home, [], clean, "completed"), {
      task: "implement the staged design", designToken: sessionState(sid2).designToken, stages: STAGES,
    })
    assert.ok(out2.startsWith("[thincoder-suite] warning:") || out2.startsWith("eng_coder delivery:"),
      "合规报告 ⇒ 零横幅（文本以既有通道或交付信封开头）：" + JSON.stringify(out2.slice(0, 80)))
    assert.ok(!out2.includes("stage verification:"), "合规报告不得出现门横幅")
    dropSession(sid2)

    // (3) 反向：失败交付（stopReason !== completed）**整条不接门**——即使带 stages 且报告里有 failed 行
    const sid3 = "sg-e2e3-" + randomUUID()
    makeEngState(sid3)
    const out3 = await runEngCoder(makeDeps(sid3, home, [], ONE_FAILED, "failed"), {
      task: "implement the staged design", designToken: sessionState(sid3).designToken, stages: STAGES,
    })
    assert.ok(out3.includes("eng_coder ended: failed"), "失败交付走既有失败路径：" + out3.slice(0, 120))
    assert.ok(!out3.includes("stage verification:"), "失败/abort 返回点不得加门横幅")
    assert.equal(sessionState(sid3).mutatedThisRun, false, "失败交付不簿记（语义零改动）")
    dropSession(sid3)

    // (4) 未带 stages 的派遣 ⇒ 不核验（既有行为逐字不变：报告不合规也不出横幅）
    const sid4 = "sg-e2e4-" + randomUUID()
    makeEngState(sid4)
    const out4 = await runEngCoder(makeDeps(sid4, home, [], ONE_FAILED, "completed"), {
      task: "implement the staged design", designToken: sessionState(sid4).designToken,
    })
    assert.ok(!out4.includes("stage verification:"), "未带 stages ⇒ 不核验（§9 边界 1）")
    assert.ok(out4.includes("eng_coder delivery:"))
    dropSession(sid4)
  } finally {
    rmHome(home)
  }
})

test("T-SG6 (D9-11 / AC-14): 门不碰任务书——T9 fixture 逐字节未动，brief 渲染零改动", () => {
  // EOL 归一：fixture blob 是 LF，core.autocrlf=true 的检出会写成 CRLF；buildCoderBrief 恒产出 LF
  // ⇒ 归一后比的才是「brief 内容逐字节」，不是 checkout 投影。
  const fixture = Buffer.from(
    readFileSync(join(PLUGIN_DIR, "test", "fixtures", "coder-brief-with-docs.txt"), "utf8").replace(/\r\n/g, "\n"),
    "utf8",
  )
  const actual = Buffer.from(
    buildCoderBrief("implement the design doc", ["docs/2026-09-02-session-state-stages-design.md", "docs/other.md"]),
    "utf8",
  )
  assert.ok(Buffer.compare(actual, fixture) === 0,
    "T9 fixture 必须逐字节不变（批 9 零 brief 改动 ⇒ 零触碰基线锁）：实得 " + actual.length + " 字节 / fixture " + fixture.length + " 字节")
  assert.ok(!ENG_SRC.includes("stageGateNote(task"), "门只读**交付报告与 stages 清单**，不得读任务书")
  // 门函数体切片（到下一个 export 为止）：不得调用任务书渲染 / 不得碰簿记（单一职责）
  const body = ENG_SRC.slice(ENG_SRC.indexOf("export function stageGateNote"), ENG_SRC.indexOf("export function makeWriteGate"))
  assert.ok(body.length > 0, "门函数体切片可定位")
  for (const banned of ["buildCoderBrief", "renderStagesBlock", "deliverBookkeeping", "child_process"]) {
    assert.ok(!body.includes(banned), "门函数体不得出现 " + banned + "（门与任务书/簿记/执行面三者解耦）")
  }
})

// ————————————— ④ D-54：表头/数据行形状放宽（恒假阳性专项） —————————————

/**
 * T-SG7（D-54）：旧实现把「表在报告最前」写成「表头**恰 3 列** + 列名逐字 + 数据行**恰 3 格**」⇒
 * 真实报告（中文表头 / 多一列）**恒**判 UNDECLARED ⇒ 一个恒假阳性的门等于没有门。本腿锁五类：
 *   ① 中文 4 列表 / 中文 3 列（含粗体与「阶段 N — …」）/ 英文 4 列表 ⇒ **零横幅**（D-54 主形态）；
 *   ② 英文 3 列契约表头 ⇒ **零横幅**（既有契约形，必须**不靠**放宽才过）；
 *   ③ **无表** ⇒ 沿用旧文案的 UNDECLARED（检测力不退化）；
 *   ④ 表在场但**列位**或**状态词**不可解析 ⇒ **分岔的新文案**（点名表在场 + 它实际看到的那一行）；
 *   ⑤ failed / 失败 行 ⇒ FAILED stage N 横幅**仍燃**（中英两形）。
 * 末段为「还原即红」自证：旧谓词的两条**字面**必须已从 lib/eng.mjs 消失。
 */
test("T-SG7 (D-54): 表头按名定位（中文/多列形判绿）· 无表仍 UNDECLARED · 表在场不可解析走分岔文案 · failed 仍燃", () => {
  // ① 中文 4 列表（真实反馈形：| # | 项 | 状态 | 证据 |）⇒ **零横幅**
  const cn4 = ["| # | 项 | 状态 | 证据 |", "|---|---|---|---|",
    "| 1 | 补漏 import | 通过 | python -m pytest tests/a.py |",
    "| 2 | 作用域扫描 | 完成 | AST 全量扫描，零未定义名 |"].join("\n")
  assert.equal(stageGateNote(STAGES, cn4), "", "中文 4 列表必须判绿（D-54 恒假阳性的主形态）")

  // ①b 中文 3 列（真实落盘形：| 阶段 | 状态 | 检查摘要 |，含 **粗体** 与「阶段 N — …」阶段格）
  const cn3 = ["| 阶段 | 状态 | 检查摘要 |", "|---|---|---|",
    "| 阶段 1 — 补漏 import + 未定义名扫描 | **通过** | 宿主待跑：python -m pytest tests/a.py |",
    "| 2 | ✅ 完成 | 已提交 5f2a56b7 |"].join("\n")
  assert.equal(stageGateNote(STAGES, cn3), "", "中文 3 列表（粗体 + 前导装饰）必须判绿")

  // ② 英文 3 列表（既有契约形）⇒ 零横幅——这一条必须**不是**靠放宽才过
  assert.equal(stageGateNote(STAGES, ALL_PASSED), "", "英文 3 列契约表头 ⇒ 零横幅（既有契约形）")

  // ②b 多一列（真实落盘形：| Stage | Status | check summary | Files |）⇒ 零横幅
  const en4 = ["| Stage | Status | check summary | Files |", "|---|---|---|---|",
    "| 1 | **passed** | 宿主待跑：node host-half.test.mjs | lib/index.js |",
    "| 2 | passed（已提交 43a166d1） | node --check | lib/a.mjs |"].join("\n")
  assert.equal(stageGateNote(STAGES, en4), "", "英文 4 列表必须判绿（旧实现恒 null）")

  // ③ 无表 ⇒ UNDECLARED（沿用旧文案；检测力不退化）
  const noTable = stageGateNote(STAGES, "delivered ok\n\nTouched files: lib/a.mjs")
  assert.ok(noTable.includes("UNDECLARED") && noTable.includes("报告未以阶段状态表开头"),
    "无表 ⇒ 沿用旧文案：" + noTable)
  assert.ok(noTable.startsWith(BANNER_HEAD), "无表同样是响亮横幅（stageGateBanner 通道）")

  // ④ 表在场但**列位**不可解析 ⇒ 分岔的新文案（不得报成「表缺失」）
  const badCols = stageGateNote(STAGES, ["| 阶段 | 状态 |", "|---|---|", "| 1 | 通过 |"].join("\n"))
  assert.ok(badCols.includes("UNDECLARED"), "表在场但缺列 ⇒ 仍 UNDECLARED：" + badCols)
  assert.ok(badCols.includes("阶段表在场但列位或状态词不可解析"),
    "④ 必须走**分岔的新文案**（不得与「表缺失」同文案）：" + badCols)
  assert.ok(badCols.includes("摘要"), "新文案必须点名它**实际看到**的表头/缺列：" + badCols)
  assert.ok(!badCols.includes("报告未以阶段状态表开头"), "表在场不得报「表缺失」：" + badCols)
  assert.ok(badCols.startsWith(BANNER_HEAD), "分岔文案同样走 stageGateBanner 响亮通道")

  // ④b 表在但**状态词**不可识别 ⇒ 同一分岔文案，并点名实际看到的那一行（否定形「未通过」不猜成通过）
  const badStatus = stageGateNote(STAGES, ["| 阶段 | 状态 | 检查摘要 |", "|---|---|---|",
    "| 1 | 未通过 | 宿主待跑 |"].join("\n"))
  assert.ok(badStatus.includes("阶段表在场但列位或状态词不可解析") && badStatus.includes("未通过"),
    "状态词不可识别 ⇒ 分岔文案 + 实际行：" + badStatus)

  // ⑤ failed 行 ⇒ FAILED stage N 横幅**仍燃**（中英两形）
  const cnFailed = stageGateNote(STAGES, ["| 阶段 | 状态 | 检查摘要 |", "|---|---|---|",
    "| 1 | 通过 | ok |", "| 2 | 失败 | 宿主待跑 → red |"].join("\n"))
  assert.ok(cnFailed.includes("FAILED stage 2"), "中文「失败」必须仍燃 FAILED 横幅：" + cnFailed)
  assert.ok(!cnFailed.includes("FAILED stage 1"), "不得误伤通过阶段：" + cnFailed)
  const enFailed = stageGateNote(STAGES, ["| Stage | Status | check summary | Files |", "|---|---|---|---|",
    "| 1 | passed | ok | lib/a.mjs |", "| 2 | **failed** | red | lib/b.mjs |"].join("\n"))
  assert.ok(enFailed.includes("FAILED stage 2"), "英文 4 列表的 failed 行必须仍燃：" + enFailed)

  // 「还原即红」自证（同 T-LC2 计数器正负对照先例）：旧谓词对上面判绿的三形**必然**不可解析，
  // 且那两条旧形状字面必须已从生产源码消失 ⇒ 把定位逻辑改回去，① 立刻转红。
  const legacyHeaderOk = (cells) => cells.length === 3
    && /stage/i.test(cells[0]) && /status/i.test(cells[1]) && /summary/i.test(cells[2])
  assert.equal(legacyHeaderOk(["#", "项", "状态", "证据"]), false, "自证：旧谓词必判中文 4 列表不可解析")
  assert.equal(legacyHeaderOk(["阶段", "状态", "检查摘要"]), false, "自证：旧谓词必判中文 3 列不可解析")
  assert.equal(legacyHeaderOk(["Stage", "Status", "check summary"]), true,
    "自证：旧谓词对英文 3 列契约表头是过的（② 不靠放宽才过）")
  assert.ok(!ENG_SRC.includes("header.length !== 3"), "还原即红：源码不得回退到「表头恰 3 列」旧谓词")
  assert.ok(!ENG_SRC.includes("c.length !== 3"), "还原即红：源码不得回退到「数据行恰 3 格」旧谓词")
})
