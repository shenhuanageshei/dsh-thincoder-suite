// antigravity-runner.test.mjs — 批 49 antigravity CLI runner 单元/集成腿（T49-1…T49-28）。
//
// node:test 零依赖：adapter 用假子进程（deps.spawn 注入）与假代理探活，不碰真实 agy / 不出网。
// 设计档 docs/2026-12-04-antigravity-runner-design.md §10 是本档的验收矩阵。
import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, mkdirSync, utimesSync } from "node:fs"
import * as fsp from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
process.env.DSH_HOME = ""

import {
  runAntigravityTask, buildAntigravityArgs, buildAntigravityStdin, buildAntigravityTaskText,
  resolveAntigravityCliGlobals, resolveAntigravityExecutable, probeAntigravity,
  parseAntigravityModels, discoverAntigravityModels, getCachedAntigravityModels,
  prepareAntigravityWorkspace, cleanupAntigravityWorkspace, sweepStaleAntigravityRoots,
  antigravityRowLabel, _resetAntigravityCachesForTests, ANTIGRAVITY_MODEL_CACHE_TTL_MS,
  normalizeAntigravityRepoPath,
} from "../lib/antigravity-adapter.mjs"
import { parseProxyUrl, probeProxy, maskProxyUrl } from "../lib/proxy-probe.mjs"
import { snapshotWorkspace, diffWorkspace, scopeChangedPaths, formatChangeWarning, _walkFsForTests, _parseGitStatusZForTests } from "../lib/workspace-fingerprint.mjs"
// 集成腿（T49-18/19/20/21/22/24/27/28）：四个机制入口 + 配置面
import { runAdvisorReview, generateDesignToken } from "../lib/advisor.mjs"
import { startConsultSession, cleanupConsultSessions } from "../lib/consult.mjs"
import { runEscalate, clearCodexThread, resolveEscalateAntigravityIdleMs } from "../lib/escalate.mjs"
import { runEngCoder } from "../lib/eng.mjs"
import { sessionState, dropSession } from "../lib/state.mjs"
import { mergeGlobalConfig } from "../lib/config-store.mjs"
import { validateGlobalUserConfig, resolveAntigravityModelsExecutable, resolveCodexModelsExecutable } from "../lib/index.mjs"
import { randomUUID } from "node:crypto"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/**
 * 确定性就绪泵（修复 🔵 #16）：不设墙钟上界——按**事件循环回合**推进，
 * 就绪即停；超过固定回合数仍不就绪才 fail（那不是时序 flake，是真缺陷）。
 */
async function pumpUntil(ready, label) {
  for (let i = 0; i <= 500; i++) {
    if (ready()) return
    await new Promise((r) => setImmediate(r))
  }
  assert.fail("事件循环泵未到达就绪条件【" + label + "】")
}
const mkTmp = (prefix) => mkdtempSync(join(tmpdir(), prefix))
const rmTmp = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* 已清理 */ } }

/** 假子进程：handler(args, calls) → { events, afterExit, exitCode, hang, exitDelay, close, closeDelay }。 */
function makeSpawn(handler) {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options, stdinWrites: [] }
    calls.push(rec)
    const child = new EventEmitter()
    child.pid = 4000 + calls.length
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdin = {
      writes: [], ended: false,
      write(d) { this.writes.push(String(d)); rec.stdinWrites.push(String(d)) },
      end() { this.ended = true },
    }
    child.kill = () => { child.killed = true; setImmediate(() => child.emit("exit", null, "SIGKILL")) }
    const spec = (handler && handler(args, calls)) || {}
    setImmediate(async () => {
      for (const ev of spec.events ?? []) {
        if (ev.delay) await sleep(ev.delay)
        child[ev.stream ?? "stdout"].emit("data", Buffer.from(ev.data ?? ""))
      }
      if (spec.hang) return
      await sleep(spec.exitDelay ?? 1)
      child.emit("exit", spec.exitCode ?? 0, spec.signal ?? null)
      // 第三轮评审 🟡 #2：真实 ChildProcess 在 exit 后还会发 close（stdio 全关）——结算改由
      // close 驱动 ⇒ 夹具必须同形。afterExit 用于「result 在 exit 之后才随缓冲 stdout 到达」。
      for (const ev of spec.afterExit ?? []) {
        if (ev.delay) await sleep(ev.delay)
        child[ev.stream ?? "stdout"].emit("data", Buffer.from(ev.data ?? ""))
      }
      if (spec.close !== false) {
        await sleep(spec.closeDelay ?? 0)
        child.emit("close", spec.exitCode ?? 0, spec.signal ?? null)
      }
    })
    return child
  }
  return { spawn, calls }
}

const okProxy = async () => ({ ok: true })
function baseDeps(spawn, extra) {
  return { spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, ...(extra ?? {}) }
}

/** 成功任务的 stream 事件（init + step_update + result）。 */
function successEvents(response) {
  return [
    { data: JSON.stringify({ event: "init", cwd: "/tmp/root", permission_mode: "plan" }) + "\n" },
    { data: JSON.stringify({ event: "step_update", text_delta: "partial " }) + "\n" },
    { data: JSON.stringify({ event: "result", status: "SUCCESS", response: response, conversation_id: "conv-1", usage: { input_tokens: 3 }, num_turns: 2 }) + "\n" },
  ]
}

/** 临时可执行文件（win32 需要 .exe；其它平台任意文件）。 */
function fakeExe() {
  const dir = mkTmp("thincoder-ag-exe-")
  const file = join(dir, process.platform === "win32" ? "agy.exe" : "agy")
  writeFileSync(file, "")
  return { dir, file }
}

/**
 * 载入 client.js 工厂并取回 validateDraft（照 test/path-kind.test.mjs 的 loadClientInternals 手法：
 * 只在内存里于 exports.apply 之前注入导出行，**不改 lib/client.js 一个字节**）。
 * 第三轮评审 🟡 #1：结构错位（校验块嵌进无关条件）无法被「源码字面在场」抓到 ⇒ 必须真调用。
 */
function loadClientValidateDraft() {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "client.js"), "utf8")
  const ANCHOR = "exports.apply = apply;"
  assert.equal(src.split(ANCHOR).length - 1, 1, "工厂尾部导出锚唯一（注入点可定位）")
  const injected = src.replace(ANCHOR, "exports.__ag = { validateDraft: validateDraft };\n" + ANCHOR)
  let spec = null
  const fakeWindow = { __ModuleLoader__: { load(s) { spec = s } } }
  const requireStub = () => ({
    useState() { return [undefined, function () {}] }, useEffect() {}, useCallback(fn) { return fn },
    useRef() { return { current: null } }, createElement() { return null },
  })
  // eslint-disable-next-line no-new-func
  new Function("window", "require", injected)(fakeWindow, requireStub)
  assert.ok(spec && typeof spec.factory === "function", "客户端 bundle 顶层可执行（factory 注册成功）")
  const exportsObj = spec.factory(requireStub)
  assert.ok(exportsObj && exportsObj.__ag && typeof exportsObj.__ag.validateDraft === "function", "validateDraft 可调用（注入点存在）")
  return exportsObj.__ag.validateDraft
}

// ————————————— T49-1：代理 URL 解析 + 掩码 —————————————

test("T49-1 proxy URL 解析 + 掩码（端口缺省 / 非法 / 凭据掩码）", () => {
  const a = parseProxyUrl("http://127.0.0.1:7897")
  assert.equal(a.ok, true)
  assert.equal(a.host, "127.0.0.1")
  assert.equal(a.port, 7897)
  assert.equal(a.masked, "http://127.0.0.1:7897")

  const b = parseProxyUrl("https://example.com")
  assert.equal(b.ok, true)
  assert.equal(b.port, 443)

  const c = parseProxyUrl("http://user:pass@10.0.0.1:8080")
  assert.equal(c.ok, true)
  assert.equal(c.port, 8080)
  assert.equal(c.masked, "http://***@10.0.0.1:8080")
  assert.ok(!c.masked.includes("pass"), "凭据不得出现在掩码里")

  // 修复（🔵 #14）：query 里的敏感键也必须掩码（token / apikey / password）
  const q = parseProxyUrl("http://10.0.0.1:8080/p?token=SECRET-1&x=keep&apiKey=SECRET-2")
  assert.ok(q.ok, q.error)
  assert.ok(!q.masked.includes("SECRET-1") && !q.masked.includes("SECRET-2"), "query 凭据不得原样进诊断：" + q.masked)
  assert.ok(q.masked.includes("token=***") && q.masked.includes("apiKey=***"), q.masked)
  assert.ok(q.masked.includes("x=keep"), "非敏感 query 原样保留：" + q.masked)

  assert.equal(parseProxyUrl("socks5://127.0.0.1:1080").ok, false)
  assert.equal(parseProxyUrl("").ok, false)
  assert.equal(parseProxyUrl("not a url").ok, false)

  // 第三轮评审 🟡 #3：**不可解析**的 URL 也要掩凭据（userinfo + 敏感 query 键）——
  // 共用的 maskProxyUrl 不依赖 URL 构造，不可解析分支因此不会把 ?token= 原文写进诊断。
  const badMasked = maskProxyUrl("not a url //user:pass@127.0.0.1:7897?token=SECRET-TOKEN&apiKey=KEY-42&x=keep")
  assert.ok(!badMasked.includes("SECRET-TOKEN") && !badMasked.includes("KEY-42") && !badMasked.includes("pass"),
    "不可解析 URL 的凭据不得原样保留：" + badMasked)
  assert.ok(badMasked.includes("token=***") && badMasked.includes("apiKey=***"), badMasked)
  assert.ok(badMasked.includes("x=keep"), "非敏感 query 原样保留：" + badMasked)
})

// ————————————— T49-2：代理探活成功/失败 —————————————

test("T49-2 代理 TCP 探活：connect ⇒ ok；error / timeout ⇒ 失败", async () => {
  const mkSocket = (mode) => {
    const s = new EventEmitter()
    s.destroy = () => {}
    setImmediate(() => { if (mode === "connect") s.emit("connect"); if (mode === "error") s.emit("error", Object.assign(new Error("refused"), { code: "ECONNREFUSED" })) })
    return s
  }
  assert.deepEqual(await probeProxy({ host: "h", port: 1, timeoutMs: 50, netConnect: () => mkSocket("connect") }), { ok: true })
  const err = await probeProxy({ host: "h", port: 1, timeoutMs: 50, netConnect: () => mkSocket("error") })
  assert.equal(err.ok, false)
  assert.ok(String(err.error).includes("ECONNREFUSED"))
  const to = await probeProxy({ host: "h", port: 1, timeoutMs: 40, netConnect: () => mkSocket("hang") })
  assert.equal(to.ok, false)
  assert.ok(String(to.error).includes("timeout"), "超时必须由 timeout 分支结算（不是挂死）")
})

// ————————————— T49-3：代理失败 ⇒ 零任务子进程 + 代理门 ≤3s —————————————

test("T49-3 代理不可达 ⇒ PROXY_UNREACHABLE、零任务 spawn", async () => {
  _resetAntigravityCachesForTests()
  const exe = fakeExe()
  try {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : successEvents("should-not-run")))
    const env = await runAntigravityTask(
      { spawn: sp.spawn, platform: process.platform, env: { PATH: "" }, probeProxy: async () => ({ ok: false, error: "ECONNREFUSED" }) },
      { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: exe.file, proxyProbeTimeoutMs: 200 } } },
    )
    assert.equal(env.code, "PROXY_UNREACHABLE")
    assert.equal(env.ok, false)
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0, "代理门失败 ⇒ 任务子进程必须为 0")
    assert.equal(sp.calls.length, 0, "预检在代理门之前不产生任何子进程（版本探测在代理门之后）")

    // 第三轮评审 🟡 #3：**代理 URL 不可解析**分支的诊断也必须掩 query 凭据——
    // 旧实现只掩 userinfo ⇒ ?token= 原文进 diagnostics。注入解析器制造不可解析（配置层用真实
    // parseProxyUrl 已放行该 URL，故只有适配器内部这一条腿能触达该分支）。
    const spTok = makeSpawn(() => ({}))
    const envTok = await runAntigravityTask(
      { spawn: spTok.spawn, platform: process.platform, env: { PATH: "" }, probeProxy: okProxy, parseProxyUrl: () => ({ ok: false, error: "forced unparseable" }) },
      {
        taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" },
        config: { antigravityCli: { executable: exe.file, proxyUrl: "http://127.0.0.1:7897/?token=SECRET-TOKEN-42&x=keep" } },
      },
    )
    assert.equal(envTok.code, "PROXY_UNREACHABLE")
    assert.ok(!envTok.diagnostics.includes("SECRET-TOKEN-42"), "不可解析 URL 的 token 不得原样进诊断：" + envTok.diagnostics)
    assert.ok(envTok.diagnostics.includes("token=***"), "token 必须被掩码：" + envTok.diagnostics)
    assert.ok(envTok.diagnostics.includes("x=keep"), "非敏感 query 原样保留：" + envTok.diagnostics)
    assert.equal(spTok.calls.length, 0, "不可解析 ⇒ 零子进程（代理门仍 fail-closed）")
  } finally { rmTmp(exe.dir) }
})

// ————————————— T49-4：版本探测失败 —————————————

test("T49-4 版本探测失败 ⇒ RUNNER_UNAVAILABLE、零任务 spawn", async () => {
  _resetAntigravityCachesForTests()
  const exe = fakeExe()
  try {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "boom" }], exitCode: 1 } : successEvents("nope")))
    const env = await runAntigravityTask(
      { spawn: sp.spawn, platform: process.platform, env: { PATH: "" }, probeProxy: okProxy },
      { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: exe.file } } },
    )
    assert.equal(env.code, "RUNNER_UNAVAILABLE")
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0, "版本探测失败 ⇒ 不得起任务子进程")
    assert.ok(sp.calls.some((c) => c.args.includes("--version")), "版本探测本身确实发生了（且只在代理门之后）")
  } finally { rmTmp(exe.dir) }
})

// ————————————— T49-5：只读/写 argv —————————————

test("T49-5 只读 argv 含 --mode plan；写 argv 不含 --mode；两种模式都无 --add-dir", async () => {
  const ro = buildAntigravityArgs({ mode: "plan", model: "gemini-4-neon-high", effort: "high", timeoutMs: 123456 })
  assert.deepEqual(ro, ["-p=", "--input-format", "stream-json", "--output-format", "stream-json", "--mode", "plan", "--model", "gemini-4-neon-high", "--effort", "high", "--print-timeout", "124s"])
  const wr = buildAntigravityArgs({ mode: "write", model: null, effort: "off", timeoutMs: 600000 })
  assert.ok(!wr.includes("--mode"), "写模式必须是默认模式（不传 --mode）")
  assert.ok(!wr.includes("--effort"), "effort=off ⇒ 不传")
  assert.ok(!wr.includes("--model"), "model 未设 ⇒ 不传")
  for (const args of [ro, wr]) assert.ok(!args.includes("--add-dir"), "两种策略都不得传 --add-dir")
  // 修复（🟡 #8）：未知 mode fail-closed——拼错 / 漏传 / "readonly" 绝不静默变写模式
  for (const bad of [undefined, null, "readonly", "PLAN", "accept-edits", "write "]) {
    assert.throws(() => buildAntigravityArgs({ mode: bad }), /mode 必须是 plan\|write/, "未知 mode 必须抛：" + JSON.stringify(bad))
  }

  // 第四轮修复（🔵 #5）：入口单点裁决——未知 mode 返回固定 INVALID_MODE、**零子进程**；
  // 旧实现把任何非 "write" 静默当 "plan"（写机制漏传 ⇒ 只读成功，eng 还会合并 touched）。
  _resetAntigravityCachesForTests()
  const exe = fakeExe()
  try {
    const sp = makeSpawn(() => ({}))
    const env = await runAntigravityTask(baseDeps(sp.spawn), {
      taskText: "x", cwd: exe.dir, mode: "readonly", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: exe.file } },
    })
    assert.equal(env.ok, false)
    assert.equal(env.code, "INVALID_MODE", "未知 mode 必须给固定错误码：" + env.code)
    assert.ok(String(env.userMessage).includes("plan|write"), env.userMessage)
    assert.equal(sp.calls.length, 0, "未知 mode ⇒ 零子进程（含版本探测）")
  } finally { rmTmp(exe.dir) }
})

// ————————————— T49-6：stdin NDJSON —————————————

test("T49-6 stdin 单行 NDJSON 形态（event/message.role/content）+ >32K 端到端", async () => {
  const s = buildAntigravityStdin("hello\nworld")
  assert.ok(s.endsWith("\n"), "必须是一行 NDJSON（尾随换行）")
  assert.equal(s.split("\n").length, 2, "任务正文内的换行必须被 JSON 转义（只有末尾一个换行）")
  const obj = JSON.parse(s.trim())
  assert.deepEqual(obj, { event: "user", message: { role: "user", content: "hello\nworld" } })

  // 修复（🟡 #10 / AC-4）：>32K 任务走真实 runAntigravityTask——正文只经 stdin，argv 不含它。
  _resetAntigravityCachesForTests()
  const longBody = "LONG-" + "x".repeat(40000)
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("long-ok") }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: longBody, cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.ok, true, "超长任务必须能完成：" + env.code + " " + env.diagnostics)
  assert.equal(env.text, "long-ok")
  const task = sp.calls.filter((c) => c.args.includes("--input-format"))[0]
  assert.ok(task, "任务子进程必须存在")
  const sent = JSON.parse(task.stdinWrites.join("").trim())
  assert.ok(sent.message.content.includes(longBody), "任务正文必须完整经 stdin NDJSON 送达")
  assert.ok(sent.message.content.length > 32000, "夹具必须真的 >32K（实测 " + sent.message.content.length + "）")
  const needle = longBody.slice(0, 200)
  assert.ok(!task.args.some((a) => String(a).includes(needle)), "argv 绝不含任务正文")
})

// ————————————— T49-7：result SUCCESS 解析 —————————————

test("T49-7 result SUCCESS ⇒ text / usage / conversationId / numTurns", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("final answer") }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "do it", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.code, "OK")
  assert.equal(env.ok, true)
  assert.equal(env.text, "final answer")
  assert.equal(env.conversationId, "conv-1")
  assert.deepEqual(env.usage, { input_tokens: 3 })
  assert.equal(env.numTurns, 2)
  assert.equal(env.runner.label, "antigravity-cli")
  assert.equal(env.threadId, null, "与 codex envelope 同形占位")
  const taskCall = sp.calls.filter((c) => c.args.includes("--input-format"))[0]
  assert.ok(taskCall, "任务子进程确实起了")
  assert.ok(taskCall.args.includes("--mode") && taskCall.args[taskCall.args.indexOf("--mode") + 1] === "plan")
  assert.ok(!taskCall.args.some((a) => String(a).includes("do it")), "任务正文绝不能进 argv")
  assert.notEqual(taskCall.options.cwd, tmpdir(), "默认 disable ⇒ cwd 是干净临时根，不是项目根")
  assert.equal(taskCall.options.env.HTTPS_PROXY, "http://127.0.0.1:7897")

  // 修复（🟡 #6）：response 纯空白但 text_delta 有真实文本 ⇒ 不得误判 NO_OUTPUT。
  _resetAntigravityCachesForTests()
  const spW = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("   ") }))
  const envW = await runAntigravityTask(baseDeps(spW.spawn), {
    taskText: "do it", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(envW.ok, true, "response 纯空白 + 有 text_delta ⇒ 成功（不是 NO_OUTPUT）：" + envW.code)
  assert.equal(envW.text, "partial", "必须回落到 text_delta 累积文本")

  // 第三轮评审 🟡 #2（a）：result 在 exit **之后**才随缓冲 stdout 到达 ⇒ 必须以 close 结算并处理
  // 缓冲；按 exit 提前结算的旧实现会在这里判 PROTOCOL_ERROR。尾随还带一个不完整 JSON 行，
  // 证明结算前的 lineBuffer 被消费且不挂住。
  _resetAntigravityCachesForTests()
  const spLate = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : {
      events: [],
      afterExit: [{ data: JSON.stringify({ event: "result", status: "SUCCESS", response: "late result", conversation_id: "conv-late" }) + "\n" + "{" }],
    }))
  const envLate = await runAntigravityTask(baseDeps(spLate.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(envLate.code, "OK", "exit 后到达的 result 必须仍被结算：" + envLate.code + " " + envLate.diagnostics)
  assert.equal(envLate.text, "late result")
  assert.equal(envLate.conversationId, "conv-late")

  // 第三轮评审 🟡 #2（b）：result 已到但进程**不退出**（无 exit / close）⇒ 短宽限内结算，
  // 不得等满墙钟（timeoutMs=60000 是负控：若仍等墙钟，本腿会读到 TIMEOUT）。
  _resetAntigravityCachesForTests()
  const spNoExit = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "result", status: "SUCCESS", response: "no exit yet" }) + "\n" }], hang: true }))
  const startedNoExit = Date.now()
  const envNoExit = await runAntigravityTask(baseDeps(spNoExit.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 60000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  const elapsedNoExit = Date.now() - startedNoExit
  assert.equal(envNoExit.code, "OK", "result 后的短宽限必须结算：" + envNoExit.code + " " + envNoExit.diagnostics)
  assert.ok(elapsedNoExit < 5000, "必须在短宽限内结算，不得等满 60000ms 墙钟（实测 " + elapsedNoExit + "ms）")
})

// ————————————— T49-8：result ERROR（exit 0） —————————————

test("T49-8 result ERROR + exit 0 ⇒ PROCESS_ERROR（exit code 不参与成功判定）", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "invalid model" }) + "\n" }], exitCode: 0 }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.ok, false)
  assert.equal(env.code, "PROCESS_ERROR")
  assert.ok(env.diagnostics.includes("invalid model"), "错误原文必须进诊断：" + env.diagnostics)
})

// ————————————— T49-9：无 result —————————————

test("T49-9 无 result 事件 ⇒ PROTOCOL_ERROR + stdout/stderr 尾部", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "init" }) + "\n" }, { stream: "stderr", data: "stderr-tail-42\n" }], exitCode: 0 }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.code, "PROTOCOL_ERROR")
  assert.ok(env.diagnostics.includes("no result event"), env.diagnostics)
  assert.ok(env.diagnostics.includes("stderr-tail-42"), "stderr 尾部必须可见：" + env.diagnostics)
})

// ————————————— T49-10：墙钟超时 —————————————

test("T49-10 墙钟超时 ⇒ kill + TIMEOUT + 最后事件", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "step_update", text_delta: "last-event" }) + "\n" }], hang: true }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 80,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.code, "TIMEOUT", "墙钟到点必须结算（挂死会让本用例超时，不设墙钟上界）")
  const taskCall = sp.calls.filter((c) => c.args.includes("--input-format"))[0]
  assert.ok(taskCall, "任务子进程存在")
  assert.ok(env.diagnostics.includes("timeoutMs=80"), env.diagnostics)
})

// ————————————— T49-11：空闲超时 —————————————

test("T49-11 空闲超时：有活动后静默触发（TIMEOUT，人话写空闲超时）", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "step_update", text_delta: "tick" }) + "\n" }], hang: true }))
  // 修复（🟡 #3）：runner.idleTimeoutMs > 机制 opts > 全局。此处 opts=0（显式关）而
  // runner=60 ⇒ 行级必须赢（旧实现 opts 优先 ⇒ idle 被关掉，只剩墙钟）。
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "write", timeoutMs: 2000, idleTimeoutMs: 0,
    runner: { kind: "antigravity-cli", idleTimeoutMs: 60 },
    config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.code, "TIMEOUT")
  assert.ok(env.diagnostics.includes("空闲超时"), "行级 idle 必须生效：" + env.diagnostics)
})

// ————————————— T49-12：abort —————————————

test("T49-12 abort ⇒ kill + ABORTED", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [], hang: true }))
  const ctrl = new AbortController()
  const p = runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, signal: ctrl.signal,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy" } },
  })
  // 确定性：等到任务子进程真的起来（不靠固定 sleep）
  await pumpUntil(() => sp.calls.some((c) => c.args.includes("--input-format")), "T49-12 任务子进程已起")
  ctrl.abort(new Error("user cancel"))
  const env = await p
  assert.equal(env.code, "ABORTED")
})

// ————————————— T49-13：并发上限 —————————————

test("T49-13 并发上限 fail-fast（不排队）", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [], hang: true }))
  const deps = baseDeps(sp.spawn)
  const cfg = { antigravityCli: { executable: "agy", maxConcurrent: 1 } }
  const ctrl = new AbortController()
  const first = runAntigravityTask(deps, { taskText: "a", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, signal: ctrl.signal, runner: { kind: "antigravity-cli" }, config: cfg })
  // 确定性：等第一个任务真的占住并发槽（不靠固定 sleep）
  await pumpUntil(() => sp.calls.some((c) => c.args.includes("--input-format")), "T49-13 第一个任务已起")
  const second = await runAntigravityTask(deps, { taskText: "b", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, runner: { kind: "antigravity-cli" }, config: cfg })
  assert.equal(second.code, "CONCURRENCY_LIMIT")
  assert.equal(second.ok, false)
  ctrl.abort()
  await first
})

// ————————————— T49-14：改动检查三层 —————————————

test("T49-14 改动检查：git/fs 快照 diff + scope + denied_actions 三层（快照异步）", async () => {
  const before = { ok: true, kind: "git", files: { "a.js": { status: "M", size: 1, mtimeMs: 1 } }, partial: false }
  const after = { ok: true, kind: "git", files: { "a.js": { status: "M", size: 2, mtimeMs: 2 }, "b.js": { status: "??", size: 1, mtimeMs: 3 } }, partial: false }
  const diff = diffWorkspace(before, after)
  assert.equal(diff.changed.length, 2)
  assert.ok(diff.changed.some((c) => c.path === "a.js" && c.status === "M"))
  assert.ok(diff.changed.some((c) => c.path === "b.js" && c.status === "??"))
  const cwd = mkTmp("thincoder-ag-scope-")
  try {
    const hits = scopeChangedPaths(diff.changed, { paths: ["a.js"], documents: [] }, cwd)
    assert.deepEqual(hits.map((h) => h.path), ["a.js"], "范围命中只含 a.js")
    const warn = formatChangeWarning(diff.changed, hits, ["Bash"])
    assert.ok(warn.includes("可能来自并发会话"), warn)
    assert.ok(warn.includes("a.js") && warn.includes("b.js"), warn)
    assert.ok(warn.includes("评审范围内变化：1 档"), warn)
    assert.ok(warn.includes("被拒绝的动作") && warn.includes("Bash"), warn)
    assert.equal(formatChangeWarning([], [], []), null, "无变化 ⇒ 不产生空告警")
    // fs 兜底：真实目录中新增文件能被 diff 抓到
    writeFileSync(join(cwd, "x.txt"), "1")
    const s1 = await snapshotWorkspace({ platform: "linux", execFile: async () => { throw new Error("no git") } }, { cwd })
    assert.equal(s1.kind, "fs")
    writeFileSync(join(cwd, "y.txt"), "2")
    const s2 = await snapshotWorkspace({ platform: "linux", execFile: async () => { throw new Error("no git") } }, { cwd })
    const d2 = diffWorkspace(s1, s2)
    assert.ok(d2.changed.some((c) => c.path === "y.txt"), JSON.stringify(d2.changed))
    // 修复（🔵 #15）：git status 路径相对仓库根；cwd 是子目录时必须归一 + stat 能命中。
    mkdirSync(join(cwd, "sub"))
    writeFileSync(join(cwd, "sub", "a.js"), "1")
    const gitExec = (_cmd, args) => (args.includes("--show-prefix") ? "sub/\n" : " M sub/a.js\0")
    const sg = await snapshotWorkspace({ platform: "linux", execFile: async (_cmd, args) => gitExec(_cmd, args) }, { cwd: join(cwd, "sub") })
    assert.equal(sg.kind, "git")
    assert.deepEqual(Object.keys(sg.files), ["a.js"], "git 路径必须归一成 cwd 相对：" + JSON.stringify(sg.files))
    assert.notEqual(sg.files["a.js"].size, null, "归一后 stat 必须命中（旧实现 join(cwd, repoRootRelative) 全 miss）")

    // 修复（🔵 #7）：异步注入口必须被使用（生产默认 node:child_process.execFile，不阻塞事件循环）
    let asyncCalls = 0
    let syncCalls = 0
    const asyncSnap = await snapshotWorkspace({
      platform: "linux",
      execFile: async () => { asyncCalls += 1; throw new Error("no git") },
      execFileSync: () => { syncCalls += 1; throw new Error("sync seam must not be used") },
    }, { cwd })
    assert.equal(asyncCalls, 1, "有异步缝时必须走异步 execFile")
    assert.equal(syncCalls, 0, "有异步缝时不得回落到同步 execFileSync")
    assert.equal(asyncSnap.ok, true)
    assert.equal(asyncSnap.kind, "fs")

    // 第四轮修复（🔵 #7）：fs 兜底也必须全异步——注入只带异步 readdir/stat 的缝（同步方法
    // 一旦被调用就抛），断言异步面真的被走到；源码级锁保证不再出现 readdirSync/statSync。
    let fakeReaddir = 0
    let fakeStat = 0
    const boomSync = () => { throw new Error("sync fs API must not be called") }
    const fakeFs = {
      async readdir(dir, options) { fakeReaddir += 1; return fsp.readdir(dir, options) },
      async stat(p) { fakeStat += 1; return fsp.stat(p) },
      readdirSync: boomSync,
      statSync: boomSync,
    }
    const asyncFsSnap = await snapshotWorkspace({
      platform: "linux", execFile: async () => { throw new Error("no git") }, fs: fakeFs,
    }, { cwd })
    assert.equal(asyncFsSnap.ok, true)
    assert.equal(asyncFsSnap.kind, "fs")
    assert.ok(fakeReaddir > 0 && fakeStat > 0, "fs 兜底必须走注入的异步 readdir/stat（" + fakeReaddir + "/" + fakeStat + "）")
    const fpSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "workspace-fingerprint.mjs"), "utf8")
    assert.ok(!/readdirSync|statSync/.test(fpSrc), "fs 兜底源码不得出现 readdirSync/statSync（全异步）")

    // 修复（🔵 #10）：partial 只在「确实存在第 maxFiles+1 个候选」时置位（旧实现 >= 判据 off-by-one）
    const row = (i) => " M f" + i + ".js\0"
    const exact = _parseGitStatusZForTests(Array.from({ length: 3 }, (_, i) => row(i)).join(""), 3)
    assert.equal(Object.keys(exact.files).length, 3)
    assert.equal(exact.truncated, false, "恰好 maxFiles 个脏档不得误标 partial")
    const over = _parseGitStatusZForTests(Array.from({ length: 4 }, (_, i) => row(i)).join(""), 3)
    assert.equal(Object.keys(over.files).length, 3)
    assert.equal(over.truncated, true, "存在第 maxFiles+1 个候选才标 partial")
    // fs 侧：恰好 maxFiles 个文件 + 栈里只剩空目录 ⇒ false；多一个文件 ⇒ true
    const partialRoot = mkTmp("thincoder-ag-partial-")
    try {
      writeFileSync(join(partialRoot, "a.txt"), "1")
      writeFileSync(join(partialRoot, "b.txt"), "2")
      mkdirSync(join(partialRoot, "empty"))
      const exactFs = await _walkFsForTests(partialRoot, 2)
      assert.equal(Object.keys(exactFs.files).length, 2)
      assert.equal(exactFs.partial, false, "恰好收满 maxFiles、只剩空目录时不得误标 partial")
      writeFileSync(join(partialRoot, "c.txt"), "3")
      const overFs = await _walkFsForTests(partialRoot, 2)
      assert.equal(Object.keys(overFs.files).length, 2)
      assert.equal(overFs.partial, true, "第 maxFiles+1 个文件出现才标 partial")
    } finally { rmTmp(partialRoot) }

    // 第四轮修复（🔵 #8）：任一侧 partial ⇒ 不可判定的 diff 不得产出伪 A/D（负控）。
    const dp = diffWorkspace(
      { files: { "keep.js": { status: "M", size: 1, mtimeMs: 1 } }, partial: true },
      { files: { "keep.js": { status: "M", size: 1, mtimeMs: 1 }, "ghost.js": { status: "file", size: 1, mtimeMs: 1 } }, partial: false },
    )
    assert.equal(dp.partial, true)
    assert.equal(dp.changed.length, 0, "任一侧 partial ⇒ changed 不可判定（不得产伪 A/D）")
  } finally { rmTmp(cwd) }
})

// ————————————— T49-15：strictReadOnly —————————————

test("T49-15 strictReadOnly=false 只告警；=true 判失败且文本保留", async () => {
  _resetAntigravityCachesForTests()
  const makeExec = () => {
    let n = 0
    return () => {
      n++
      return n === 1 ? " M a.js\0" : " M a.js\0?? scratch.txt\0"
    }
  }
  const run = async (strict) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    return runAntigravityTask(baseDeps(sp.spawn, { execFileSync: makeExec() }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
      changeCheck: true, changeCheckScope: { paths: ["other.js"] },
      runner: { kind: "antigravity-cli" },
      config: { antigravityCli: { executable: "agy", strictReadOnly: strict } },
    })
  }
  const lenient = await run(false)
  assert.equal(lenient.ok, true)
  assert.equal(lenient.text, "review body")
  assert.ok(lenient.changeCheck && lenient.changeCheck.changed.length === 1, JSON.stringify(lenient.changeCheck))
  assert.ok(lenient.changeCheck.warning.includes("可能来自并发会话"))

  const strict = await run(true)
  assert.equal(strict.ok, false)
  assert.equal(strict.code, "STRICT_READ_ONLY", "宿主侧判定用语义准确的码（非 CLI PROCESS_ERROR）")
  assert.equal(strict.text, "review body", "失败信封保留评审正文（partial/原文可读）")
  assert.ok(String(strict.userMessage).includes("strictReadOnly"), strict.userMessage)

  // 修复（🟡 #7）：strict + 快照失败（无法判断）⇒ fail-closed（旧行为 changed 恒空 ⇒ 静默放行）。
  const runSnapFail = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    return runAntigravityTask(baseDeps(sp.spawn, { snapshotWorkspace: () => ({ ok: false, error: "snapshot boom" }) }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy", strictReadOnly: strictFlag } },
    })
  }
  const lenientSnap = await runSnapFail(false)
  assert.equal(lenientSnap.ok, true, "非 strict：快照失败仅告警、不判失败")
  assert.ok(String(lenientSnap.changeCheck.warning).includes("快照失败"), lenientSnap.changeCheck.warning)
  const strictSnap = await runSnapFail(true)
  assert.equal(strictSnap.ok, false, "strict + 快照失败必须 fail-closed")
  assert.equal(strictSnap.code, "STRICT_READ_ONLY")
  assert.ok(String(strictSnap.userMessage).includes("strictReadOnly"), strictSnap.userMessage)
  assert.ok(String(strictSnap.diagnostics).includes("snapshot failure"), strictSnap.diagnostics)

  // 第四轮修复（🔵 #8）：partial 快照（任一侧被截断）⇒ 增删不可判定——不产出伪 A/D；
  // 非 strict 只告警，strict 走「无法判断 ⇒ fail-closed」（不是把伪 A/D 当失败证据）。
  const runPartial = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    const partialSnap = () => ({ ok: true, kind: "fs", files: { "a.js": { status: "file", size: 1, mtimeMs: 1 } }, partial: true })
    return runAntigravityTask(baseDeps(sp.spawn, { snapshotWorkspace: partialSnap }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: "agy", strictReadOnly: strictFlag } },
    })
  }
  const lenientPartial = await runPartial(false)
  assert.equal(lenientPartial.ok, true, "非 strict：partial 快照仅告警、不判失败")
  assert.equal(lenientPartial.changeCheck.partial, true)
  assert.equal(lenientPartial.changeCheck.changed.length, 0, "partial ⇒ 不得产出可判定的 changed（伪 A/D）")
  assert.ok(String(lenientPartial.changeCheck.warning).includes("截断"), lenientPartial.changeCheck.warning)
  const strictPartial = await runPartial(true)
  assert.equal(strictPartial.ok, false, "strict + partial 必须走 cannot-determine/fail-closed")
  assert.equal(strictPartial.code, "STRICT_READ_ONLY")
  assert.ok(String(strictPartial.userMessage).includes("strictReadOnly"), strictPartial.userMessage)
  assert.ok(String(strictPartial.diagnostics).includes("partial"), strictPartial.diagnostics)
})

// ————————————— T49-16：缓存模型校验 —————————————

test("T49-16 模型缓存命中且非法 ⇒ MODEL_INVALID、零任务 spawn", async () => {
  _resetAntigravityCachesForTests()
  const modelSpawn = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "gemini-4-neon-high\tNeon High\n" }] } : {}))
  const disc = await discoverAntigravityModels({ spawn: modelSpawn.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} }, { executable: "agy" })
  assert.equal(disc.ok, true)
  assert.ok(getCachedAntigravityModels("agy"), "发现成功后必须有缓存")
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : successEvents("no")))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, probe: false,
    runner: { kind: "antigravity-cli", model: "not-in-catalog" },
    config: { antigravityCli: { executable: "agy" } },
  })
  assert.equal(env.code, "MODEL_INVALID")
  assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0)
})

// ————————————— T49-17：模型列表解析 + 缓存 + 失败面 —————————————

test("T49-17 模型列表解析（id/name）+ TTL 缓存 + 失败面不抛", async () => {
  _resetAntigravityCachesForTests()
  assert.deepEqual(parseAntigravityModels("a\tA Name\nb\tB\n\nc\n"), [
    { id: "a", name: "A Name" }, { id: "b", name: "B" }, { id: "c", name: "c" },
  ])
  const sp = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "m1\tM1\n" }] } : {}))
  const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} }
  const base = 1_000_000
  const d1 = await discoverAntigravityModels(deps, { executable: "agy", now: base })
  assert.equal(d1.ok, true)
  assert.equal(d1.source, "agy models")
  const callsAfterFirst = sp.calls.length
  const d2 = await discoverAntigravityModels(deps, { executable: "agy", now: base + ANTIGRAVITY_MODEL_CACHE_TTL_MS - 1 })
  assert.equal(d2.ok, true)
  assert.equal(d2.source, "cache")
  assert.equal(sp.calls.length, callsAfterFirst, "TTL 内必须走缓存（不再 spawn）")
  // 修复（🟡 #10）：TTL 过期必须重新 spawn（时钟注入 ⇒ 确定性的，不靠真实墙钟）
  const dExp = await discoverAntigravityModels(deps, { executable: "agy", now: base + ANTIGRAVITY_MODEL_CACHE_TTL_MS + 1 })
  assert.equal(dExp.ok, true)
  assert.equal(dExp.source, "agy models", "TTL 过期必须重新发现")
  assert.equal(sp.calls.length, callsAfterFirst + 1, "TTL 过期恰重新 spawn 一次")

  _resetAntigravityCachesForTests()
  const bad = makeSpawn(() => ({ events: [{ data: "oops" }], exitCode: 1 }))
  const d3 = await discoverAntigravityModels({ spawn: bad.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} }, { executable: "agy" })
  assert.equal(d3.ok, false)
  assert.equal(d3.code, "PROCESS_ERROR")

  // 修复（🔴 #1）：代理不可达 ⇒ 模型发现必须**零子进程**（旧实现无条件 spawn agy models）
  _resetAntigravityCachesForTests()
  const spGate = makeSpawn(() => ({ events: [{ data: "m1\tM1\n" }] }))
  const dGate = await discoverAntigravityModels(
    { spawn: spGate.spawn, platform: "linux", env: { PATH: "" }, probeProxy: async () => ({ ok: false, error: "ECONNREFUSED" }), config: {} },
    { executable: "agy" },
  )
  assert.equal(dGate.ok, false)
  assert.equal(dGate.code, "PROXY_UNREACHABLE")
  assert.equal(spGate.calls.length, 0, "代理门失败 ⇒ models 发现零 spawn")
  // URL 不可解析同样 fail-closed、零 spawn
  const spBadUrl = makeSpawn(() => ({ events: [{ data: "m1\tM1\n" }] }))
  const dBadUrl = await discoverAntigravityModels(
    { spawn: spBadUrl.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} },
    { executable: "agy", proxyUrl: "ftp://nope" },
  )
  assert.equal(dBadUrl.code, "PROXY_UNREACHABLE")
  assert.equal(spBadUrl.calls.length, 0, "URL 不可解析 ⇒ 零 spawn")
})

// ————————————— T49-25 / T49-26：agentsMdPolicy + 干净根/链接生命周期 —————————————

test("T49-25 agentsMdPolicy 默认 disable（globals + 任务前置语）；respect 不注入 ./repo 说明", () => {
  const g = resolveAntigravityCliGlobals({}).globals
  assert.equal(g.agentsMdPolicy, "disable")
  assert.equal(g.strictReadOnly, false)
  assert.equal(g.proxyUrl, "http://127.0.0.1:7897")
  const disabledText = buildAntigravityTaskText("TASK", { agentsMdPolicy: "disable" })
  assert.ok(disabledText.includes("./repo"), "disable 下任务前置语必须说明项目根是 ./repo")
  assert.ok(disabledText.includes("TASK"))
  const respectText = buildAntigravityTaskText("TASK", { agentsMdPolicy: "respect" })
  assert.ok(!respectText.includes("./repo"), "respect 下 cwd 已是项目根，不注入 repo 说明")
})

test("T49-26 干净根/链接生命周期：零拷贝、仅 repo 链接、先删链接再删根、目标完好；启动清扫", () => {
  const project = mkTmp("thincoder-ag-proj-")
  writeFileSync(join(project, "package.json"), "{\"name\":\"p\"}")
  const ws = prepareAntigravityWorkspace({ platform: process.platform }, "disable", project)
  try {
    assert.equal(ws.ok, true)
    assert.equal(readdirSync(ws.tempRoot).sort().join(","), "repo", "干净根内只允许 repo 链接（零项目副本）")
    assert.equal(readFileSync(join(ws.linkPath, "package.json"), "utf8"), "{\"name\":\"p\"}", "链接可读项目文件")
    writeFileSync(join(ws.linkPath, "written.txt"), "ok")
    assert.ok(existsSync(join(project, "written.txt")), "通过链接写入应落到真实项目")
    const err = cleanupAntigravityWorkspace(ws)
    assert.equal(err, null)
    assert.equal(existsSync(ws.tempRoot), false, "干净根必须被清除")
    assert.ok(existsSync(join(project, "package.json")), "清理不得删到真实项目")
    assert.ok(existsSync(join(project, "written.txt")), "链接目标不得被递归删除")
  } finally {
    cleanupAntigravityWorkspace(ws)
    rmTmp(project)
  }
  const respect = prepareAntigravityWorkspace({ platform: process.platform }, "respect", project)
  assert.equal(respect.ok, true)
  assert.equal(respect.cwd, project)
  assert.equal(respect.tempRoot, null)

  // 启动清扫：只清 >24h 的本插件干净根；新鲜目录保留
  const tmpRoot = mkTmp("thincoder-ag-sweep-")
  try {
    const stale = join(tmpRoot, "thincoder-antigravity-stale")
    const fresh = join(tmpRoot, "thincoder-antigravity-fresh")
    mkdirSync(stale)
    mkdirSync(fresh)
    writeFileSync(join(stale, "repo"), "not-a-real-link") // 不存在链接时 removeRepoLink 容忍
    // 陈旧目录：mtime 拨到 48h 前；新鲜目录保持当前 mtime ⇒ 必须被保留
    const longAgo = new Date(Date.now() - 48 * 3600 * 1000)
    utimesSync(stale, longAgo, longAgo)
    const swept = sweepStaleAntigravityRoots({}, { tmpDir: tmpRoot, olderThanMs: 24 * 3600 * 1000 })
    assert.ok(swept >= 1)
    assert.equal(existsSync(stale), false)
    assert.equal(existsSync(fresh), true, "未超过阈值的干净根必须保留")
    // olderThanMs=0 = 清扫全部本插件干净根（测试注入的「陈旧」语义）
    assert.ok(sweepStaleAntigravityRoots({}, { tmpDir: tmpRoot, olderThanMs: 0 }) >= 1)
    assert.equal(existsSync(fresh), false, "olderThanMs=0 时新鲜目录也属清扫面")
  } finally { rmTmp(tmpRoot) }
})

// ————————————— 可执行解析：.cmd shim 拒绝 / 标签 —————————————

test("T49 exe 解析：绝对 .exe 接受；.cmd / shim-only ⇒ RUNNER_UNAVAILABLE；标签 antigravity:<model|default>", () => {
  const dir = mkTmp("thincoder-ag-resolve-")
  try {
    const exe = join(dir, "agy.exe")
    writeFileSync(exe, "")
    const cmd = join(dir, "agy.cmd")
    writeFileSync(cmd, "@echo off\n")
    const ok = resolveAntigravityExecutable({ platform: "win32", env: { PATH: "" } }, exe)
    assert.equal(ok.ok, true)
    const bad = resolveAntigravityExecutable({ platform: "win32", env: { PATH: "" } }, cmd)
    assert.equal(bad.ok, false)
    assert.ok(String(bad.reason).includes("agy.exe"), bad.reason)
    const missing = resolveAntigravityExecutable({ platform: "win32", env: { PATH: "" } }, join(dir, "nope.exe"))
    assert.equal(missing.ok, false)
  } finally { rmTmp(dir) }
  assert.equal(antigravityRowLabel({ model: "m" }), "antigravity:m")
  assert.equal(antigravityRowLabel({}, { model: "g" }), "antigravity:g")
  assert.equal(antigravityRowLabel({}, {}), "antigravity:default")
  const g = resolveAntigravityCliGlobals({ antigravityCli: { executable: "x&y", proxyUrl: "ftp://x", effort: "ultra", agentsMdPolicy: "nope", maxConcurrent: 0 } })
  assert.ok(g.globals.executable === "agy" && g.globals.proxyUrl === "http://127.0.0.1:7897", "非法值回落默认")
  assert.ok(g.warnings.length >= 4)
})

// ————————————— 版本探测细节：解析/过低/缓存 —————————————

test("T49 版本探测：解析 >=1.5 成功；过低失败；第二次走缓存", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "agy 1.6.0\n" }] } : {}))
  const v1 = await probeAntigravity({ spawn: sp.spawn, platform: "linux", env: { PATH: "" } }, "agy")
  assert.deepEqual(v1, { ok: true, version: "1.6.0" })
  const n = sp.calls.length
  const v2 = await probeAntigravity({ spawn: sp.spawn, platform: "linux", env: { PATH: "" } }, "agy")
  assert.equal(v2.ok, true)
  assert.equal(sp.calls.length, n, "版本探测按 executable 缓存（不重复 spawn）")
  _resetAntigravityCachesForTests()
  const old = makeSpawn(() => ({ events: [{ data: "1.4.9\n" }] }))
  const v3 = await probeAntigravity({ spawn: old.spawn, platform: "linux", env: { PATH: "" } }, "agy")
  assert.equal(v3.ok, false)
  assert.ok(String(v3.error).includes("过低"))
  // 修复（🟡 #9）：失败不得永久缓存——同一 executable 用修好的 spawn 重试必须成功。
  const fixed = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.6.1\n" }] } : {}))
  const v4 = await probeAntigravity({ spawn: fixed.spawn, platform: "linux", env: { PATH: "" } }, "agy")
  assert.equal(v4.ok, true, "一次失败后环境已修好必须能恢复（旧实现永久缓存 ok:false）")
  assert.equal(v4.version, "1.6.1")
  assert.equal(fixed.calls.length, 1, "失败未缓存 ⇒ 重试真的重新探测")
})

// ═══════════════ 集成腿：四个机制入口 ═══════════════

/** 临时项目目录（必要时写文件）。 */
function tempProject(files) {
  const dir = mkTmp("thincoder-ag-proj-")
  for (const [rel, text] of Object.entries(files || {})) {
    const abs = join(dir, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, text)
  }
  return dir
}
const versionOk = (args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : null)
const taskCallOf = (sp) => sp.calls.find((c) => c.args.includes("--input-format"))
const agentOf = (sid, cwd) => ({ session: { id: sid, header: { cwd }, deriveMessages: () => [] }, options: { provider: "p", model: "m" } })

test("T49-18 advisor 只读成功：返回评审文本、argv 必含 --mode plan、无设计令牌", async () => {
  _resetAntigravityCachesForTests() // 版本/模型缓存是进程级快照：每个集成腿独立预检
  const sid = "ag-adv-" + randomUUID()
  const cwd = tempProject({ "package.json": "{}" })
  try {
    const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("| # | Category | Severity | Issue | Suggestion |\n| 1 | x | y | z | w |") })
    const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: {} }
    // 修复（🟡 #2）：组级 effort 必须透传到 adapter（旧实现 antigravity 分支为空 ⇒ 静默丢弃）
    const config = { advisor: { round1: { runner: { kind: "antigravity-cli", model: "gemini-4-neon-high" }, effort: "high" } }, antigravityCli: { executable: "agy" } }
    const out = await runAdvisorReview(deps, { agent: agentOf(sid, cwd), config, reviewType: "code", paths: ["package.json"], documents: [] })
    assert.ok(out.includes("| # | Category |"), out.slice(0, 200))
    const task = taskCallOf(sp)
    assert.ok(task, "任务子进程必须存在")
    assert.equal(task.args[task.args.indexOf("--mode") + 1], "plan", "advisor 必须 --mode plan")
    assert.ok(task.args.includes("--effort") && task.args[task.args.indexOf("--effort") + 1] === "high",
      "组级 effort=high 必须进 argv：" + JSON.stringify(task.args))
    assert.ok(task.stdinWrites.join("").includes("independent review"), "任务正文经 stdin NDJSON 送达")
    assert.ok(!sessionState(sid).designToken, "code 评审不签设计令牌")
  } finally { dropSession(sid); rmTmp(cwd) }
})

test("T49-19 advisor 失败：不签令牌、不推进轮次（design 评审）", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-adv-fail-" + randomUUID()
  const cwd = tempProject({ "docs/x.md": "# X\n", "package.json": "{}" })
  try {
    const sp = makeSpawn((args) => versionOk(args) || { events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "invalid model" }) + "\n" }] })
    const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: {} }
    const config = { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, antigravityCli: { executable: "agy" } }
    const out = await runAdvisorReview(deps, {
      agent: agentOf(sid, cwd), config, reviewType: "design", documents: ["docs/x.md"],
      storPathOverride: join(cwd, "tokens"),
    })
    assert.ok(out.startsWith("Advisor:"), out.slice(0, 200))
    assert.ok(out.includes("antigravity-cli"), out.slice(0, 200))
    const st = sessionState(sid)
    assert.equal(st.advisorRound || 0, 0, "失败不得推进轮次")
    assert.ok(!st.designToken, "失败不得签发设计令牌")
  } finally { dropSession(sid); rmTmp(cwd) }
})

test("T49-27 disable 下 advisor includeProjectGuide 仍显式注入（不靠自动读）", async () => {
  _resetAntigravityCachesForTests()
  const mine = async (include) => {
    const sid = "ag-adv-guide-" + randomUUID()
    const cwd = tempProject({ "package.json": "{}", "AGENTS.md": "ZEBRA-42 project rule\n" })
    try {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: {} }
      const config = {
        advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } }, includeProjectGuide: include },
        antigravityCli: { executable: "agy", agentsMdPolicy: "disable" },
      }
      await runAdvisorReview(deps, { agent: agentOf(sid, cwd), config, reviewType: "code", paths: ["package.json"], documents: [] })
      return taskCallOf(sp).stdinWrites.join("")
    } finally { dropSession(sid); rmTmp(cwd) }
  }
  const on = await mine(true)
  assert.ok(on.includes("ZEBRA-42"), "includeProjectGuide=true ⇒ 项目指南必须显式注入 stdin")
  const off = await mine(false)
  assert.ok(!off.includes("ZEBRA-42"), "includeProjectGuide=false ⇒ 不注入")
})

test("T49-28 antigravity 失败不触发 codex/dsh 智能回落（llm 零调用）", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-adv-nofb-" + randomUUID()
  const cwd = tempProject({ "package.json": "{}" })
  try {
    const sp = makeSpawn((args) => versionOk(args) || { events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "boom" }) + "\n" }] })
    let llmCalls = 0
    const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: { stream() { llmCalls++; throw new Error("dsh path must not run") } } }
    const config = { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, antigravityCli: { executable: "agy" } }
    const a = await runAdvisorReview(deps, { agent: agentOf(sid, cwd), config, reviewType: "code", paths: ["package.json"], documents: [] })
    const b = await runAdvisorReview(deps, { agent: agentOf(sid, cwd), config, reviewType: "code", paths: ["package.json"], documents: [] })
    assert.ok(a.includes("antigravity-cli") && b.includes("antigravity-cli"), "两次失败都走 antigravity")
    assert.equal(llmCalls, 0, "antigravity 失败不得触发 dsh 回落（T49-28）")
    assert.ok(!b.includes("回落"), "不得出现回落文案: " + b.slice(0, 200))
  } finally { dropSession(sid); rmTmp(cwd) }
})

test("T49-20 consult antigravity 行：子会话结算 + digest 标签/改动检查单段", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-consult-" + randomUUID()
  const cwd = mkTmp("thincoder-ag-consult-")
  const dshHome = mkTmp("thincoder-ag-home-")
  const state = sessionState(sid)
  let snap = 0
  const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("consult answer") })
  const jobs = { start(spec) { spec.run(); return "consult-1" } }
  const deps = {
    ctx: { get: (svc) => (svc === "jobs" ? jobs : null) },
    agent: agentOf(sid, cwd),
    // 修复（🟡 #2）：行级 effort 必须透传（旧实现丢掉 m.effort）
    config: { consultModels: [{ runner: { kind: "antigravity-cli", model: "m" }, effort: "high" }], antigravityCli: { executable: "agy" }, consultTimeoutMs: 30000 },
    state, dshHome,
    spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
    execFileSync: () => (++snap === 1 ? " M a.js\0" : " M a.js\0?? scratch.txt\0"),
  }
  try {
    const s = await startConsultSession(deps, "问题", undefined)
    assert.deepEqual(s.models, ["antigravity:m"], "标签 = antigravity:<model>")
    const sess = state.consultSessions.get(String(s.id))
    // 修复（🔵 #11）：不用 Date.now 墙钟轮询（负载下 flake）——按事件循环回合推进。
    await pumpUntil(() => !!sess?.digest, "T49-20 digest settled")
    assert.ok(sess?.digest, "digest 必须在事件循环泵内 settle")
    assert.ok(sess.digest.includes("antigravity:m"), sess.digest.slice(0, 300))
    assert.ok(sess.digest.includes("consult answer"))
    assert.ok(sess.digest.includes("[change check]"), "改动检查必须合并成 digest 单段")
    assert.ok(sess.digest.includes("scratch.txt"))
    const task = taskCallOf(sp)
    assert.equal(task.args[task.args.indexOf("--mode") + 1], "plan", "consult 子会话必须只读 plan")
    assert.ok(task.args.includes("--effort") && task.args[task.args.indexOf("--effort") + 1] === "high",
      "行级 effort=high 必须进 argv：" + JSON.stringify(task.args))
  } finally {
    cleanupConsultSessions(state)
    dropSession(sid)
    rmTmp(cwd); rmTmp(dshHome)
  }
})

test("T49-21 escalate antigravity 写模式：成功合并 touched / 失败不合并", async () => {
  _resetAntigravityCachesForTests()
  const mkDeps = (sid, cwd, sp) => ({
    ctx: { get: () => null },
    agent: { session: { id: sid, header: { cwd, delegationDepth: 0 }, deriveMessages: () => [] }, options: {} },
    config: {
      consultModels: [{ runner: { kind: "antigravity-cli", model: "m" } }],
      antigravityCli: { executable: "agy" },
      codexCli: { budgetCapMs: 60000 },
    },
    state: sessionState(sid),
    signal: undefined,
    spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
  })
  const cwd = mkTmp("thincoder-ag-esc-")
  const sidOk = "ag-esc-ok-" + randomUUID()
  const sidBad = "ag-esc-bad-" + randomUUID()
  try {
    const spOk = makeSpawn((args) => versionOk(args) || { events: successEvents("done\nTouched files: a.js, ./repo/lib/b.js") })
    const out = await runEscalate(mkDeps(sidOk, cwd, spOk), "do the work")
    assert.ok(out.includes("post-op report"), out.slice(0, 200))
    assert.ok(sessionState(sidOk).touchedFiles.includes("a.js"), "成功必须合并 touched")
    // 第四轮修复（🔵 #6）：escalate 的 touched 归一必须覆盖 ./repo/ 形态（旧实现只剥 repo/）。
    assert.ok(sessionState(sidOk).touchedFiles.includes("lib/b.js"), "./repo/ 必须归一成项目根相对：" + JSON.stringify(sessionState(sidOk).touchedFiles))
    assert.ok(!sessionState(sidOk).touchedFiles.some((p) => String(p).includes("repo/")), "不得把 repo/ 形态留在 touched 里")
    const task = taskCallOf(spOk)
    assert.ok(!task.args.includes("--mode"), "escalate 是写模式（不传 --mode）")
    clearCodexThread(sidOk)

    const spBad = makeSpawn((args) => versionOk(args) || { events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "fail" }) + "\n" }] })
    const outBad = await runEscalate(mkDeps(sidBad, cwd, spBad), "do the work")
    assert.ok(outBad.includes("antigravity-cli PROCESS_ERROR"), outBad.slice(0, 200))
    assert.ok(!(sessionState(sidBad).touchedFiles ?? []).includes("a.js"), "失败不得合并 touched")
    clearCodexThread(sidBad)

    // 修复（🟡 #10 / T49-23）：默认路由零变化——未配置 antigravity 时飞刀仍走 dsh，零 agy 子进程。
    const sidDsh = "ag-esc-dsh-" + randomUUID()
    let agSpawns = 0
    const dshSub = {
      getProvider: () => ({ name: "spawn", capabilities: { agentOptions: true, agentPreset: true, outputSchema: true, depthLimit: true }, async prepareContinuable() { return {} } }),
      agents: { get: (id) => ({ id }) },
      async startActivation() {
        return {
          childId: "dsh-child",
          result: Promise.resolve({ output: [{ type: "text", text: "dsh done\n\nTouched files: none" }], stopReason: "completed" }),
          dispose: async () => { },
        }
      },
    }
    const dshDeps = {
      ctx: { get: () => null, subagents: dshSub },
      agent: { session: { id: sidDsh, header: { cwd, delegationDepth: 0 }, deriveMessages: () => [] }, options: {} },
      config: { consultModels: [{ provider: "p", model: "m" }], codexCli: { budgetCapMs: 60000 } },
      state: sessionState(sidDsh), signal: undefined,
      // 任何 agy spawn 都是回归（未配置 antigravity 却启动了它）
      spawn: () => { agSpawns += 1; const c = new EventEmitter(); c.pid = 1; c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = { write() { }, end() { } }; c.kill = () => { }; return c },
      platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
    }
    const outDsh = await runEscalate(dshDeps, "do dsh work")
    assert.ok(outDsh.includes("post-op report"), "默认 dsh 路线必须照常交付：" + outDsh.slice(0, 200))
    assert.equal(agSpawns, 0, "未配置 antigravity ⇒ 默认路由零 agy 子进程（零变化）")
    dropSession(sidDsh)

    // 修复（🟡 #1）：设计档 §4.2 的字符串简写 runner="antigravity-cli" 与对象形态等价——
    // labelOf 必须先归一化再判 kind（旧实现落到 provider:model ⇒ undefined:undefined）。
    const sidShort = "ag-esc-short-" + randomUUID()
    const spShort = makeSpawn((args) => versionOk(args) || { events: successEvents("done\nTouched files: none") })
    const shortDeps = mkDeps(sidShort, cwd, spShort)
    shortDeps.config.consultModels = [{ runner: "antigravity-cli" }]
    shortDeps.config.antigravityCli = { executable: "agy", model: "m" }
    try {
      // 点名 antigravity:m 能命中 ⇒ 标签已被归一成 antigravity:<model>
      const outShort = await runEscalate(shortDeps, "do it", "antigravity:m")
      assert.ok(outShort.includes("escalate (antigravity:m)"), "简写行标签必须是 antigravity:<model>：" + outShort.slice(0, 200))
      const taskShort = taskCallOf(spShort)
      assert.equal(taskShort.args[taskShort.args.indexOf("--model") + 1], "m", "antigravity 行 model 必须透传")
    } finally { clearCodexThread(sidShort); dropSession(sidShort) }

    // 修复（🟡 #4）：codex 线程后再跑 antigravity，codex followup 仍可用——antigravity 只记
    // 独立 marker，绝不改写 codexThreads 的线程槽（旧实现会覆盖 threadId ⇒ followup 失效）。
    const sidSlot = "ag-esc-slot-" + randomUUID()
    const slotCalls = []
    const slotSpawn = (file, args) => {
      slotCalls.push({ file, args: args.slice() })
      const child = new EventEmitter()
      child.pid = 7000 + slotCalls.length
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.stdin = { writes: [], write(d) { this.writes.push(String(d)) }, end() {} }
      child.kill = () => { child.killed = true; setImmediate(() => child.emit("exit", null, "SIGKILL")) }
      const isAgy = /agy/.test(String(file))
      setImmediate(async () => {
        if (args.includes("--version")) {
          child.stdout.emit("data", Buffer.from(isAgy ? "1.5.24\n" : "codex-cli 0.150.1\n"))
          child.emit("exit", 0)
          child.emit("close", 0)
          return
        }
        if (isAgy) {
          for (const ev of successEvents("antigravity done\n\nTouched files: none")) child.stdout.emit("data", Buffer.from(ev.data))
          child.emit("exit", 0)
          // 第三轮评审 🟡 #2：结算由 stdio close 驱动 ⇒ 自建夹具必须发 close（否则只能靠 500ms 宽限）。
          child.emit("close", 0)
          return
        }
        child.stdout.emit("data", Buffer.from(JSON.stringify({ type: "thread.started", thread_id: "codex-tid-slot" }) + "\n"))
        const oi = args.indexOf("-o")
        if (oi >= 0) writeFileSync(args[oi + 1], "codex done\n\nTouched files: none")
        await sleep(5)
        child.emit("exit", 0)
      })
      return child
    }
    const slotConfig = {
      consultModels: [{ runner: { kind: "codex-cli", model: "codex-model-a" } }],
      codexCli: { executable: process.execPath, agentsMdPolicy: "disable", budgetCapMs: 60000 },
      antigravityCli: { executable: "agy" },
    }
    const slotDeps = mkDeps(sidSlot, cwd, { spawn: slotSpawn })
    slotDeps.config = slotConfig
    try {
      const slotFirst = await runEscalate(slotDeps, "codex first")
      assert.ok(slotFirst.includes("post-op report"), slotFirst.slice(0, 200))
      slotConfig.consultModels = [{ runner: { kind: "antigravity-cli", model: "m" } }]
      const slotSecond = await runEscalate(slotDeps, "antigravity work")
      assert.ok(slotSecond.includes("escalate (antigravity:m)"), slotSecond.slice(0, 200))
      const slotThird = await runEscalate(slotDeps, "continue codex", undefined, true)
      assert.ok(slotThird.includes("resume) post-op report"), "codex followup 必须仍然可用：" + slotThird.slice(0, 300))
      assert.ok(slotCalls.some((c) => c.file === process.execPath && c.args.includes("resume") && c.args.includes("codex-tid-slot")),
        "followup 必须走 codex exec resume 原线程")
    } finally { clearCodexThread(sidSlot); dropSession(sidSlot) }

    // 修复（🟡 #4）：escalate 的 idle 全局值域 = 0 或 15000..3600000；非法（含超上界）回落 300000。
    assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 0 }), 0)
    assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 15000 }), 15000)
    assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 3600000 }), 3600000)
    assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 3600001 }), 300000, "超上界必须回落 300000")
    assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 99999999 }), 300000, "大数不得透传 adapter")
    assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 14999 }), 300000)
    assert.equal(resolveEscalateAntigravityIdleMs(undefined), 300000)
  } finally {
    dropSession(sidOk); dropSession(sidBad); rmTmp(cwd)
  }
})



test("T49-22 eng_coder antigravity 分支：写模式 + checkMode subagent + 簿记一次", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-eng-" + randomUUID()
  const cwd = mkTmp("thincoder-ag-eng-")
  const state = sessionState(sid)
  const config = {
    engTokenTtlMs: 600000,
    codexCli: { engCoderRunner: "antigravity-cli", budgetCapMs: 60000 },
    antigravityCli: { executable: "agy" },
  }
  const token = generateDesignToken(config)
  state.designToken = token
  const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("implemented\nTouched files: repo/lib/a.js, ./repo/lib/b.js") })
  const deps = {
    ctx: { get: () => null },
    agent: { session: { id: sid, header: { cwd }, deriveMessages: () => [] }, options: {} },
    config, state, signal: undefined, configDefaultEngineering: true,
    spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
  }
  try {
    const out = await runEngCoder(deps, {
      task: "implement it", designToken: token,
      stages: [{ goal: "g1", files: ["lib/a.js"], acceptance: "acc", check: "node --test" }],
    })
    assert.ok(out.includes("eng_coder delivery (antigravity-cli)"), out.slice(0, 300))
    const task = taskCallOf(sp)
    assert.ok(task.stdinWrites.join("").includes("Self-check:"), "antigravity 写路径缺省 checkMode=subagent（任务书出现 Self-check）")
    assert.ok(state.touchedFiles.includes("lib/a.js"), "repo/ 形态必须归一后合并（交付簿记）")
    assert.ok(state.touchedFiles.includes("lib/b.js"), "./repo/ 形态必须归一后合并：" + JSON.stringify(state.touchedFiles))
    assert.ok(!state.touchedFiles.some((p) => String(p).includes("repo/")), "不得把 repo/ 形态留在 touched 里")
    assert.ok(!task.args.includes("--mode"), "eng_coder 是写模式（不传 --mode）")
    // 第四轮修复（🔵 #6）：共享 helper 的完整形态表（相对前缀 + disabled 下的绝对路径）。
    assert.equal(normalizeAntigravityRepoPath("repo/lib/a.js"), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath("./repo/lib/a.js"), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath("repo\\lib\\a.js"), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath("./lib/a.js"), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath(join(cwd, "lib", "a.js"), { cwd, disabled: true }), "lib/a.js",
      "disabled 下项目根内的绝对路径必须转相对")
    const tempRepro = join(tmpdir(), "thincoder-antigravity-x", "repo", "lib", "a.js")
    assert.equal(normalizeAntigravityRepoPath(tempRepro, { cwd, disabled: true }), "lib/a.js",
      "干净根视角的绝对路径必须取 repo/ 之后的部分")
    const respectAbs = normalizeAntigravityRepoPath(join(cwd, "lib", "a.js"), { cwd, disabled: false })
    assert.notEqual(respectAbs, "lib/a.js", "respect 模式不做绝对路径换算")
    assert.ok(String(respectAbs).includes("lib/a.js"))
    assert.equal(normalizeAntigravityRepoPath(null), null, "非字符串原样返回")
  } finally {
    state.designToken = null
    dropSession(sid); rmTmp(cwd)
  }
})

test("T49-24 配置面：antigravityCli 白名单/合并/PUT 校验 + 设置页镜像字段", () => {
  const ok = validateGlobalUserConfig({
    antigravityCli: {
      executable: "C:/tools/agy.exe", proxyUrl: "http://127.0.0.1:7897", proxyProbeTimeoutMs: 1500,
      model: "gemini-4-neon-high", effort: "high", defaultTimeoutMs: 600000, idleTimeoutMs: 300000,
      maxConcurrent: 8, strictReadOnly: true, agentsMdPolicy: "disable",
    },
    codexCli: { engCoderRunner: "antigravity-cli" },
  }, [])
  assert.equal(ok.ok, true, JSON.stringify(ok.errors))
  assert.equal(ok.sanitized.antigravityCli.strictReadOnly, true)
  assert.equal(ok.sanitized.codexCli.engCoderRunner, "antigravity-cli")

  const bad = validateGlobalUserConfig({ antigravityCli: { proxyUrl: "ftp://x", effort: "ultra", maxConcurrent: 0, agentsMdPolicy: "nope" } }, [])
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.some((e) => e.includes("proxyUrl")))
  assert.ok(bad.errors.some((e) => e.includes("effort")))
  assert.ok(bad.errors.some((e) => e.includes("maxConcurrent")))

  // 修复（🟡 #5）：只判前缀不够——"http://" 这类不可解析值必须 400（与运行时 parseProxyUrl 同源）
  const unparseable = validateGlobalUserConfig({ antigravityCli: { proxyUrl: "http://" } }, [])
  assert.equal(unparseable.ok, false)
  assert.ok(unparseable.errors.some((e) => e.includes("proxyUrl")), JSON.stringify(unparseable.errors))
  // 运行时同源：不可解析 ⇒ warning + 回落默认（设计档 §4.1）
  const rt = resolveAntigravityCliGlobals({ antigravityCli: { proxyUrl: "https://" } })
  assert.equal(rt.globals.proxyUrl, "http://127.0.0.1:7897")
  assert.ok(rt.warnings.some((w) => w.includes("proxyUrl")), JSON.stringify(rt.warnings))
  // 设计档 §4.1：未知键忽略 + warn（手编配置的拼写错误必须可见，不再静默不生效）
  const unknown = resolveAntigravityCliGlobals({ antigravityCli: { proxyURL: "http://127.0.0.1:7897", executabl: "x" } })
  assert.ok(unknown.warnings.some((w) => w.includes("proxyURL")), JSON.stringify(unknown.warnings))
  assert.ok(unknown.warnings.some((w) => w.includes("executabl")), JSON.stringify(unknown.warnings))
  assert.equal(unknown.globals.proxyUrl, "http://127.0.0.1:7897", "未知键不得改变合法默认")

  const merged = mergeGlobalConfig(
    { antigravityCli: { proxyUrl: "http://base:1", model: "base-model" } },
    { antigravityCli: { model: "user-model", strictReadOnly: true } },
  )
  assert.equal(merged.antigravityCli.proxyUrl, "http://base:1", "base 未覆盖字段保留")
  assert.equal(merged.antigravityCli.model, "user-model", "user 覆盖 base")
  assert.equal(merged.antigravityCli.strictReadOnly, true)

  // 设置页镜像（浏览器 bundle 无法 import lib：以源码面锁住关键控件与端点）
  const clientSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "client.js"), "utf8")
  for (const lit of ["antigravityCliCard", "\"/antigravity/models\"", "setAntigravityField", "strictReadOnly", "agentsMdPolicy", "proxyUrl"]) {
    assert.ok(clientSrc.includes(lit), "设置页必须含 " + lit)
  }

  // 第三轮评审 🟡 #1：antigravity 校验块**不得**嵌在 engCoderMaxTokens 条件里——
  // 真调用 bundle 的 validateDraft（不是源码字面包含）。旧结构下 maxTokens 为空 ⇒ 本腿红。
  const validateDraft = loadClientValidateDraft()
  const emptyMt = validateDraft({ advisor: {}, consultModels: [], engCoderMaxTokens: "", antigravityCli: { proxyUrl: "ftp://not-http", executable: "agy.exe" } })
  assert.ok(emptyMt.some((e) => e.includes("antigravityCli.proxyUrl")),
    "engCoderMaxTokens 为空时 antigravity 非法 proxyUrl 仍必须被前端拒绝：" + JSON.stringify(emptyMt))
  assert.ok(!emptyMt.some((e) => e.includes("engCoderMaxTokens")), "空 maxTokens 不得被当成非法值：" + JSON.stringify(emptyMt))
  const withMt = validateDraft({ advisor: {}, consultModels: [], engCoderMaxTokens: "65536", antigravityCli: { proxyUrl: "ftp://not-http" } })
  assert.ok(withMt.some((e) => e.includes("antigravityCli.proxyUrl")), "maxTokens 非空时同一校验仍在（两侧同口径）：" + JSON.stringify(withMt))

  // 第四轮修复（🔵 #9）：/antigravity/models 的 ?executable= 走**白名单**——只接受等于生效配置
  // 或能解析成真实存在的可执行文件；其余回落生效值并 warn。HTTP 入参不得原样交给 spawn。
  const exe = fakeExe()
  try {
    const same = resolveAntigravityModelsExecutable("agy", "agy")
    assert.equal(same.executable, "agy", "等于生效配置 ⇒ 接受")
    assert.equal(same.warning, null)
    const real = resolveAntigravityModelsExecutable(exe.file, "agy")
    assert.equal(real.executable, exe.file, "解析到真实可执行文件 ⇒ 接受覆盖")
    assert.equal(real.warning, null)
    const bogus = resolveAntigravityModelsExecutable(join(exe.dir, "nope.exe"), "agy")
    assert.equal(bogus.executable, "agy", "无法解析 ⇒ 回落生效值")
    assert.ok(String(bogus.warning).includes("antigravity") && String(bogus.warning).includes("回落"), bogus.warning)
    const bare = resolveAntigravityModelsExecutable("not-a-real-executable-xyz", "agy")
    assert.equal(bare.executable, "agy", "裸名解析不到真实文件 ⇒ 回落")
    assert.ok(String(bare.warning).includes("not-a-real-executable-xyz"), bare.warning)
    // codex 端点同口径（对齐，避免两处漂移）
    assert.equal(resolveCodexModelsExecutable("codex", "codex").executable, "codex")
    const codexBogus = resolveCodexModelsExecutable(join(exe.dir, "nope", "codex.exe"), "codex")
    assert.equal(codexBogus.executable, "codex")
    assert.ok(String(codexBogus.warning).includes("codex"))
  } finally { rmTmp(exe.dir) }
})
