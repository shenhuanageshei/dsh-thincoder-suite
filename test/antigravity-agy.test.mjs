// antigravity-agy.test.mjs — 批 53「让 agy.exe 真正可用」的锚档（AG-1…AG-8）。
//
// 设计与证据出处：docs/2026-12-08-antigravity-agy-design.md
//   §六（统一解析 / 隔离副本伪代码）· §八（锚 AG-1…AG-8 与各自的变异方向）· §12.0（FR-0 取证）。
//
// 零真实 agy：全部走 deps.spawn（假子进程）+ 假代理探活 + 假快照（execFileSync）；
// 唯一真实 I/O 是临时工程目录（隔离副本必须真的拷贝/删除才可验）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"

process.env.DSH_HOME = ""

import {
  runAntigravityTask, runReadOnlyAntigravityTask, resolveAntigravityRuntime,
  resolveAntigravityCliGlobals, openIsolatedWorkspace,
  ANTIGRAVITY_CLI_FIELDS, ANTIGRAVITY_ISOLATION_MODES, ANTIGRAVITY_ISOLATION_DEFAULT,
  ANTIGRAVITY_READONLY_DEGRADED_NOTE, ANTIGRAVITY_READONLY_DEGRADED_MARK,
  _resetAntigravityCachesForTests,
} from "../lib/antigravity-adapter.mjs"
import { runCodexTask, resolveCodexCliGlobals } from "../lib/codex-adapter.mjs"
import { runAdvisorReview, generateDesignToken } from "../lib/advisor.mjs"
import { startConsultSession, cleanupConsultSessions } from "../lib/consult.mjs"
import { runEscalate, clearCodexThread } from "../lib/escalate.mjs"
import { runEngCoder } from "../lib/eng.mjs"
import { sessionState, dropSession } from "../lib/state.mjs"
import { mergeGlobalConfig } from "../lib/config-store.mjs"
import { validateGlobalUserConfig } from "../lib/index.mjs"

// ————————————— 夹具（与 test/antigravity-runner.test.mjs 同形：假子进程 / 假探活 / 假时钟） —————————————

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mkTmp = (prefix) => mkdtempSync(join(tmpdir(), prefix))
const rmTmp = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* 已清理 */ } }
const PROXY = "http://127.0.0.1:18082"

async function pumpUntil(ready, label, budgetMs = 20000) {
  const deadline = Date.now() + budgetMs
  for (;;) {
    if (ready()) return
    if (Date.now() > deadline) assert.fail("就绪等待超时【" + label + "】")
    await sleep(1)
  }
}

/** 假子进程（记录 file / args / options；handler 可同步做副作用——AG-7 的写穿透探针靠它）。 */
function makeSpawn(handler) {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options, stdinWrites: [] }
    calls.push(rec)
    const child = new EventEmitter()
    child.pid = 2_100_000_000 + calls.length
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdin = { write(d) { rec.stdinWrites.push(String(d)) }, end() { } }
    child.kill = () => setImmediate(() => child.emit("exit", null, "SIGKILL"))
    const spec = (handler && handler(args, calls)) || {}
    setImmediate(async () => {
      for (const ev of spec.events ?? []) {
        if (ev.delay) await sleep(ev.delay)
        child[ev.stream ?? "stdout"].emit("data", Buffer.from(ev.data ?? ""))
      }
      if (spec.hang) return
      await sleep(spec.exitDelay ?? 1)
      child.emit("exit", spec.exitCode ?? 0, null)
      if (spec.close !== false) child.emit("close", spec.exitCode ?? 0, null)
    })
    return child
  }
  return { spawn, calls }
}

const okProxy = async () => ({ ok: true })
const versionOk = (args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : null)
const successEvents = (text) => [
  { data: JSON.stringify({ event: "init", cwd: "/tmp/root", permission_mode: "write" }) + "\n" },
  { data: JSON.stringify({ event: "result", status: "SUCCESS", response: text }) + "\n" },
]
const agentOf = (sid, cwd) => ({ session: { id: sid, header: { cwd }, deriveMessages: () => [] }, options: { provider: "p", model: "m" } })
const taskCallOf = (sp) => sp.calls.find((c) => c.args.includes("--input-format"))
const baseDeps = (sp, extra) => ({ spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: {}, ...(extra ?? {}) })

function tempProject(files) {
  const dir = mkTmp("thincoder-agy-proj-")
  for (const [rel, text] of Object.entries(files || {})) {
    const abs = join(dir, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, text)
  }
  return dir
}
function fakeExe() {
  const dir = mkTmp("thincoder-agy-exe-")
  const file = join(dir, process.platform === "win32" ? "agy.exe" : "agy")
  writeFileSync(file, "")
  return { dir, file }
}
const samePath = (a, b) => {
  try { return realpathSync(a) === realpathSync(b) } catch { return resolve(a) === resolve(b) }
}
/** 生效配置（四条调用点统一传这一份：antigravityCli 全在这里）。 */
const agConfig = (extra) => ({ antigravityCli: { proxyUrl: PROXY, ...(extra ?? {}) } })

/**
 * 载入 `lib/client.js` 的设置页配置镜像（★ 修复轮 #4 的 AG-8b 落点；手法照搬
 * `test/config-api.test.mjs` 的 `loadClientLedgerMirror`）：**不改 client.js 一个字节**，
 * 只在内存里于 `exports.apply = apply;` 之前注入一行导出作为测试入口。
 * @returns {{draftToPayload: Function, effectiveToDraft: Function, validateDraft: Function,
 *            mergeDraftPreservingTouched: Function}}
 */
function loadClientConfigMirror() {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "client.js"), "utf8")
  const ANCHOR = "exports.apply = apply;"
  assert.equal(src.split(ANCHOR).length - 1, 1, "客户端 bundle 的导出锚唯一（注入点可定位）")
  const injected = src.replace(ANCHOR,
    "exports.__cfgMirror = { draftToPayload: draftToPayload, effectiveToDraft: effectiveToDraft,"
    + " validateDraft: validateDraft, mergeDraftPreservingTouched: mergeDraftPreservingTouched };\n"
    + ANCHOR)
  let spec = null
  const requireStub = () => ({
    useState(init) { return [typeof init === "function" ? init() : init, function () {}] },
    useEffect() {},
    useCallback(fn) { return fn },
    useRef(v) { return { current: v === undefined ? null : v } },
    createElement() { return null },
  })
  // eslint-disable-next-line no-new-func
  new Function("window", "require", injected)({ __ModuleLoader__: { load(s) { spec = s } } }, requireStub)
  assert.ok(spec && typeof spec.factory === "function", "客户端 bundle 必须经 __ModuleLoader__.load 注册一个 factory")
  const exported = spec.factory(requireStub)
  assert.ok(exported && exported.__cfgMirror, "设置页配置镜像导出成功（注入点存在）")
  return exported.__cfgMirror
}

// ————————————— AG-1：统一解析 + 统一 config 来源 —————————————

test("AG-1 四条调用点（advisor round1/convergence · consult · eng_coder · escalate）解析出同一个 executable", async () => {
  const exe = fakeExe()
  const sid = "agy-a1-" + randomUUID()
  try {
    // ① 单点解析：唯一入口给出的三个字段。
    const rt = resolveAntigravityRuntime(agConfig({ executable: exe.file }))
    assert.ok(samePath(rt.executable, exe.file), "解析入口必须给出配置的绝对路径：" + rt.executable)
    assert.equal(rt.proxyUrl, PROXY, "proxyUrl 必须来自同一份配置")
    assert.equal(rt.isolation, ANTIGRAVITY_ISOLATION_DEFAULT, "isolation 缺省 = " + ANTIGRAVITY_ISOLATION_DEFAULT)
    // 覆盖（设置页 ?executable= 的模型发现面）优先于配置。
    assert.ok(samePath(resolveAntigravityRuntime(agConfig({ executable: "agy" }), { executable: exe.file }).executable, exe.file),
      "override.executable 必须优先（设置页覆盖面）")

    const seen = []
    const record = (label, sp) => {
      const call = taskCallOf(sp)
      assert.ok(call, label + " 必须真的起任务子进程（否则本腿空转）")
      seen.push({ label, file: call.file })
      return call
    }

    // ② advisor round1 → round2（convergence）：同一份配置两次调用。
    // ★ 修复轮（AG-1 空转）：轮次路由键 = 会话 advisorRound（0 ⇒ round1 组；>=1 ⇒ convergence 组，
    //   见 lib/advisor.mjs 的 advisorGroupKey）。**只配 round1 而不配 convergence** 时，第二轮
    //   根本不会走 antigravity —— 它整对下探到 agent 路由（dsh），而本夹具的 deps.llm = {} 让对方
    //   返回 "Advisor: review failed … llm.stream is not a function"，一次任务子进程都不起 ⇒
    //   「convergence 也解析同一个 executable」这条腿**空转**（record 会直接判失败）。
    //   两轮都配 antigravity-cli 才是这条腿要验的语义（round1/convergence 同源解析），不是改实现
    //   去让 round1 的 runner 冒充满足 round2。
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("| # | Category | Severity | Issue | Suggestion |\n| 1 | a | b | c | d |") })
      const agRunner = { runner: { kind: "antigravity-cli", model: "m" } }
      const config = { advisor: { round1: agRunner, convergence: agRunner }, ...agConfig({ executable: exe.file }) }
      const cwd = tempProject({ "package.json": "{}" })
      try {
        const agent = agentOf(sid, cwd)
        await runAdvisorReview(baseDeps(sp), { agent, config, reviewType: "code", paths: ["package.json"], documents: [] })
        record("advisor round1", sp)
        sp.calls.length = 0
        await runAdvisorReview(baseDeps(sp), { agent, config, reviewType: "code", paths: ["package.json"], documents: [] })
        record("advisor convergence(round2)", sp)
      } finally { rmTmp(cwd) }
    }
    // ③ consult
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("consult answer") })
      const cwd = mkTmp("thincoder-agy-consult-")
      const home = mkTmp("thincoder-agy-home-")
      const st = sessionState(sid)
      const jobs = { start(spec) { spec.run(); return "agy-a1-job" } }
      const deps = { ...baseDeps(sp), ctx: { get: (s) => (s === "jobs" ? jobs : null) }, agent: agentOf(sid, cwd), state: st, dshHome: home }
      try {
        const s = await startConsultSession({ ...deps, config: { consultModels: [{ runner: { kind: "antigravity-cli", model: "m" } }], ...agConfig({ executable: exe.file }) } }, "问题", undefined)
        await pumpUntil(() => !!st.consultSessions.get(String(s.id))?.digest, "AG-1 consult digest")
        record("consult", sp)
      } finally { cleanupConsultSessions(st); rmTmp(cwd); rmTmp(home) }
    }
    // ④ eng_coder（写模式）
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("implemented\nTouched files: none") })
      const cwd = mkTmp("thincoder-agy-eng-")
      const st = sessionState(sid)
      const config = { codexCli: { engCoderRunner: "antigravity-cli", budgetCapMs: 60000 }, ...agConfig({ executable: exe.file }) }
      const token = generateDesignToken(config)
      st.designToken = token
      try {
        await runEngCoder({ ...baseDeps(sp), ctx: { get: () => null }, agent: agentOf(sid, cwd), config, state: st, configDefaultEngineering: true },
          { task: "implement x", designToken: token, docs: [] })
        record("eng_coder", sp)
      } finally { st.designToken = null; rmTmp(cwd) }
    }
    // ⑤ escalate（写模式）
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("done\nTouched files: none") })
      const cwd = mkTmp("thincoder-agy-esc-")
      try {
        await runEscalate({
          ...baseDeps(sp), ctx: { get: () => null }, agent: agentOf(sid, cwd), state: sessionState(sid),
          config: { consultModels: [{ runner: { kind: "antigravity-cli", model: "m" } }], codexCli: { budgetCapMs: 60000 }, ...agConfig({ executable: exe.file }) },
        }, "do the work")
        record("escalate", sp)
      } finally { clearCodexThread(sid); rmTmp(cwd) }
    }

    assert.equal(seen.length, 5, "四条调用点都必须真的跑到任务子进程（advisor 两轮各一条）：" + seen.map((s) => s.label).join(" / "))
    // ★ 修复轮 #10（第 1 轮代码评审 🔵 #10）：原两条断言语义重叠（逐条与配置比 + 集合大小 == 1）。
    //   合并成一条**等价**断言（全部等于配置 ⇔ 全部相同），变异方向不变：回落到
    //   `o.executable ?? DEFAULT`（不读 globals）⇒ 本腿红。
    const mismatched = seen.filter((s) => !samePath(s.file, exe.file))
    assert.deepEqual(mismatched.map((s) => s.label + " → " + s.file), [],
      "AG-1：四条调用点必须都解析出配置的**同一个** executable（回落到 o.executable ?? DEFAULT 且不读 globals 即本腿红）："
      + seen.map((s) => s.label + "=" + s.file).join(" / "))
  } finally {
    dropSession(sid)
    rmTmp(exe.dir)
  }
})

// ————————————— AG-2：只读任务 argv 不含 --mode plan —————————————

test("AG-2 只读调用点（advisor / consult）的 argv 不含 --mode plan，且确实在写模式下跑", async () => {
  const exe = fakeExe()
  const sid = "agy-a2-" + randomUUID()
  try {
    _resetAntigravityCachesForTests()
    // advisor
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const cwd = tempProject({ "package.json": "{}" })
      try {
        await runAdvisorReview(baseDeps(sp), {
          agent: agentOf(sid, cwd), config: { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, ...agConfig({ executable: exe.file }) },
          reviewType: "code", paths: ["package.json"], documents: [],
        })
        const task = taskCallOf(sp)
        assert.ok(task, "advisor 必须起任务子进程")
        assert.ok(!task.args.includes("--mode"), "AG-2：只读调用点的 argv 不得含 --mode（回填 --mode plan ⇒ 本腿红）：" + JSON.stringify(task.args))
        assert.ok(!task.args.includes("plan"), "AG-2：argv 不得出现 plan 字面")
      } finally { rmTmp(cwd) }
    }
    // consult
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("answer") })
      const cwd = mkTmp("thincoder-agy-a2c-")
      const home = mkTmp("thincoder-agy-a2h-")
      const st = sessionState(sid)
      const jobs = { start(spec) { spec.run(); return "agy-a2-job" } }
      try {
        const s = await startConsultSession({
          ...baseDeps(sp), ctx: { get: (svc) => (svc === "jobs" ? jobs : null) }, agent: agentOf(sid, cwd), state: st, dshHome: home,
          config: { consultModels: [{ runner: { kind: "antigravity-cli", model: "m" } }], ...agConfig({ executable: exe.file }) },
        }, "问题", undefined)
        await pumpUntil(() => !!st.consultSessions.get(String(s.id))?.digest, "AG-2 consult digest")
        const task = taskCallOf(sp)
        assert.ok(task, "consult 必须起任务子进程")
        assert.ok(!task.args.includes("--mode"), "AG-2：consult 的 argv 不得含 --mode：" + JSON.stringify(task.args))
      } finally { cleanupConsultSessions(st); rmTmp(cwd); rmTmp(home) }
    }
  } finally { dropSession(sid); rmTmp(exe.dir) }
})

// ————————————— AG-3：代理必配 + fail-closed —————————————

test("AG-3 代理未配 ⇒ PROXY_NOT_CONFIGURED（零子进程）；不可达 ⇒ PROXY_UNREACHABLE（零子进程）", async () => {
  const exe = fakeExe()
  const sid = "agy-a3-" + randomUUID()
  try {
    // ① 解析入口：未配 ⇒ proxyUrl === null（旧实现的 7897 内置默认已废）
    assert.equal(resolveAntigravityRuntime({ antigravityCli: { executable: exe.file } }).proxyUrl, null,
      "未配 proxyUrl ⇒ 解析入口必须给 null（有内置默认 ⇒ 本腿红）")
    assert.equal(resolveAntigravityRuntime({}).proxyUrl, null, "完全未配 antigravityCli ⇒ proxyUrl 仍为 null")

    // ② 任务路径：未配 ⇒ PROXY_NOT_CONFIGURED，且**零子进程**（连 --version 探测都不起）
    _resetAntigravityCachesForTests()
    const spNone = makeSpawn(() => ({}))
    const envNone = await runAntigravityTask(baseDeps(spNone), {
      taskText: "x", cwd: exe.dir, mode: "write", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: exe.file } },
    })
    assert.equal(envNone.code, "PROXY_NOT_CONFIGURED", "未配代理必须拒跑（旧实现会静默走 127.0.0.1:7897）：" + envNone.code)
    assert.equal(envNone.ok, false)
    assert.equal(spNone.calls.length, 0, "未配代理 ⇒ 零子进程（去掉预检 ⇒ 本腿红）")
    assert.ok(String(envNone.diagnostics).includes("antigravityCli.proxyUrl"), "文案必须点名字段：" + envNone.diagnostics)

    // ③ 只读入口：未配 ⇒ 同码（且不做隔离拷贝、零子进程）
    const spRo = makeSpawn(() => ({}))
    const envRo = await runReadOnlyAntigravityTask(baseDeps(spRo), {
      taskText: "x", cwd: exe.dir, timeoutMs: 5000, runner: { kind: "antigravity-cli" },
      config: { antigravityCli: { executable: exe.file } },
    })
    assert.equal(envRo.code, "PROXY_NOT_CONFIGURED")
    assert.equal(spRo.calls.length, 0, "只读入口未配代理 ⇒ 零子进程")

    // ④ 不可达 ⇒ PROXY_UNREACHABLE + 零子进程
    _resetAntigravityCachesForTests()
    const spUnreach = makeSpawn(() => ({}))
    const envUnreach = await runAntigravityTask(
      { ...baseDeps(spUnreach), probeProxy: async () => ({ ok: false, error: "ECONNREFUSED" }) },
      { taskText: "x", cwd: exe.dir, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: agConfig({ executable: exe.file }) },
    )
    assert.equal(envUnreach.code, "PROXY_UNREACHABLE")
    assert.equal(spUnreach.calls.length, 0, "代理不可达 ⇒ 零子进程")

    // ⑤ 机制面（advisor）：未配代理时信封点上字段可见（不能被笼统的 RUNNER_UNAVAILABLE 盖掉）
    _resetAntigravityCachesForTests()
    const cwd = tempProject({ "package.json": "{}" })
    try {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("body") })
      const out = await runAdvisorReview(baseDeps(sp), {
        agent: agentOf(sid, cwd), config: { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, antigravityCli: { executable: exe.file } },
        reviewType: "code", paths: ["package.json"], documents: [],
      })
      assert.ok(out.includes("PROXY_NOT_CONFIGURED"), "advisor 必须把代理未配的码透出来：" + out.slice(0, 240))
      assert.equal(sp.calls.length, 0, "advisor 未配代理 ⇒ 零子进程")
    } finally { rmTmp(cwd) }

    // ⑥ 只读入口：代理**不可达** ⇒ 零拷贝（第 2 轮代码评审 #1 / 设计档 §六 的固定顺序：
    //   探活必须早于隔离副本）。旧实现先做秒级真拷贝，再在任务入口发现代理不可达 ⇒ 付了全量拷贝
    //   却必然失败；去掉前置探活 ⇒ mkdtemp/cp 计数非 0 ⇒ 本腿红。
    _resetAntigravityCachesForTests()
    const spUnreachRo = makeSpawn(() => ({}))
    const isoCalls = { mkdtemp: 0, cp: 0, rm: 0 }
    const envUnreachRo = await runReadOnlyAntigravityTask(
      {
        ...baseDeps(spUnreachRo),
        probeProxy: async () => ({ ok: false, error: "ECONNREFUSED" }),
        isolationFs: {
          mkdtemp: async () => { isoCalls.mkdtemp += 1; return mkTmp("thincoder-agy-iso-a3-") },
          cp: async () => { isoCalls.cp += 1 },
          rm: async () => { isoCalls.rm += 1 },
        },
      },
      { taskText: "x", cwd: exe.dir, timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: agConfig({ executable: exe.file }) },
    )
    assert.equal(envUnreachRo.code, "PROXY_UNREACHABLE", "只读入口：代理不可达必须拒跑：" + envUnreachRo.code)
    assert.equal(isoCalls.mkdtemp, 0, "代理不可达 ⇒ **不创建副本目录**（探活必须先于拷贝；第 2 轮 #1 ⇒ 本腿红）")
    assert.equal(isoCalls.cp, 0, "代理不可达 ⇒ 零拷贝（付全量拷贝即本腿红）")
    assert.equal(spUnreachRo.calls.length, 0, "代理不可达 ⇒ 零子进程")
  } finally { dropSession(sid); rmTmp(exe.dir) }
})

// ————————————— AG-4：isolation:"none" ⇒ 强制 strictReadOnly —————————————

test("AG-4 isolation:\"none\" 下评审期间改动工作区 ⇒ STRICT_READ_ONLY（用户 strictReadOnly:false 覆盖不了）", async () => {
  const exe = fakeExe()
  const sid = "agy-a4-" + randomUUID()
  const makeExec = () => {
    let n = 0
    return () => {
      n += 1
      return n === 1 ? " M a.js\0" : " M a.js\0?? scratch.txt\0"
    }
  }
  try {
    _resetAntigravityCachesForTests()
    const cwd = tempProject({ "package.json": "{}" })
    try {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const out = await runAdvisorReview(baseDeps(sp, { execFileSync: makeExec() }), {
        agent: agentOf(sid, cwd),
        config: {
          advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } },
          // ★ 用户把 strictReadOnly 关掉：isolation:none 下**不得**因此失去保护。
          ...agConfig({ executable: exe.file, isolation: "none", strictReadOnly: false }),
        },
        reviewType: "code", paths: ["package.json"], documents: [],
      })
      assert.ok(out.includes("STRICT_READ_ONLY"), "AG-4：isolation:none 必须强制 strictReadOnly（传 false 覆盖 ⇒ 本腿红）：" + out.slice(0, 300))
      assert.ok(out.includes("strictReadOnly"), "人话必须点名 strictReadOnly：" + out.slice(0, 300))
    } finally { rmTmp(cwd) }
  } finally { dropSession(sid); rmTmp(exe.dir) }
})

// ————————————— AG-4b：isolation:"none" ⇒ 正文含降级标注（修复轮 #1） —————————————
// 设计档 §九：`isolation:"none"` 回落档必须「返回正文标注降级」（N-1：只读能力不得静默消失）。
// 变异方向：删掉 adapter 的 annotateReadOnlyDegraded / advisor 的 degraded 后缀 / consult 的
// degradedNote ⇒ 本腿对应断言红。

test("AG-4b isolation:\"none\" ⇒ 只读降级标注进返回正文（信封 / advisor 后缀 / consult digest）", async () => {
  const exe = fakeExe()
  const sid = "agy-a4b-" + randomUUID()
  const cwd = tempProject({ "package.json": "{}" })
  try {
    // ① 直连只读入口：降级分支给信封三面确定性标注（否则成功信封的 userMessage 为空，完全看不出降级）。
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const env = await runReadOnlyAntigravityTask(baseDeps(sp, { execFileSync: () => "" }), {
        taskText: "x", cwd, timeoutMs: 5000, idleTimeoutMs: 0,
        runner: { kind: "antigravity-cli", model: "m" },
        config: agConfig({ executable: exe.file, isolation: "none" }),
      })
      assert.equal(env.code, "OK", "降级档在无仓变化时必须跑成功（否则下面只看得到失败面）：" + env.diagnostics)
      assert.equal(env.readOnlyDegraded, true, "降级分支必须给信封打一阶标志（删标注 ⇒ 本腿红）")
      assert.ok(String(env.userMessage).includes(ANTIGRAVITY_READONLY_DEGRADED_NOTE),
        "降级档的 userMessage 必须以固定 note 开头（删标注 ⇒ 本腿红）：" + String(env.userMessage).slice(0, 120))
      assert.ok(String(env.diagnostics).includes(ANTIGRAVITY_READONLY_DEGRADED_MARK),
        "诊断必须带确定性固定段 " + ANTIGRAVITY_READONLY_DEGRADED_MARK + "：" + env.diagnostics)
    }
    // ② advisor：成功正文由 antigravityNote 追加降级 note（finalize 之后追加，不进 prior）。
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const out = await runAdvisorReview(baseDeps(sp, { execFileSync: () => "" }), {
        agent: agentOf(sid, cwd),
        config: {
          advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } },
          ...agConfig({ executable: exe.file, isolation: "none" }),
        },
        reviewType: "code", paths: ["package.json"], documents: [],
      })
      assert.ok(out.includes("review body"), "隔离降级档的评审正文必须可见：" + out.slice(0, 240))
      assert.ok(out.includes(ANTIGRAVITY_READONLY_DEGRADED_NOTE),
        "AG-4b：advisor 返回正文必须标注「只读已降级」（删 antigravityNote 的 note ⇒ 本腿红）：" + out.slice(-320))
    }
    // ③ consult：成功回复带 note，settle 后经 digest（唯一生产消费面）透出。
    _resetAntigravityCachesForTests()
    {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("consult answer") })
      const consultCwd = mkTmp("thincoder-agy-a4bc-")
      const home = mkTmp("thincoder-agy-a4bh-")
      const st = sessionState(sid)
      const jobs = { start(spec) { spec.run(); return "agy-a4b-job" } }
      try {
        const s = await startConsultSession({
          ...baseDeps(sp), execFileSync: () => "",
          ctx: { get: (svc) => (svc === "jobs" ? jobs : null) }, agent: agentOf(sid, consultCwd), state: st, dshHome: home,
          config: { consultModels: [{ runner: { kind: "antigravity-cli", model: "m" } }], ...agConfig({ executable: exe.file, isolation: "none" }) },
        }, "问题", undefined)
        await pumpUntil(() => !!st.consultSessions.get(String(s.id))?.digest, "AG-4b consult digest")
        const digest = String(st.consultSessions.get(String(s.id)).digest)
        assert.ok(digest.includes(ANTIGRAVITY_READONLY_DEGRADED_NOTE),
          "AG-4b：consult digest 必须透出降级标注（删 degradedNote ⇒ 本腿红）：" + digest.slice(0, 400))
      } finally { cleanupConsultSessions(st); rmTmp(consultCwd); rmTmp(home) }
    }
    // ④ 诊断预算打满时，降级标注**仍在**（第 2 轮代码评审 #3）：标注走 diagnostics 的**固定前段**，
    //   旧实现「追加在末尾再 slice(0, 4000)」在尾部预算（2797）+ 头部（1200）顶满时把标注截掉 ⇒
    //   降级再次静默。夹具把头部（denied_actions / usage）与尾部（stdoutTail / stderrTail）都顶满。
    _resetAntigravityCachesForTests()
    {
      const spLong = makeSpawn((args) => {
        const ver = versionOk(args)
        if (ver) return ver
        return {
          events: [
            { data: JSON.stringify({ event: "init", cwd: "/tmp/root", permission_mode: "write" }) + "\n" },
            {
              data: JSON.stringify({
                event: "result", status: "SUCCESS", response: "review body",
                denied_actions: [{ action: "a".repeat(400), reason: "b".repeat(400) }],
                usage: { input_tokens: 1, output_tokens: 2, detail: "c".repeat(900) },
              }) + "\n",
            },
            { data: "z".repeat(4000) },
            { data: "E".repeat(8000), stream: "stderr" },
          ],
        }
      })
      const envLong = await runReadOnlyAntigravityTask(baseDeps(spLong, { execFileSync: () => "" }), {
        taskText: "x", cwd, timeoutMs: 5000, idleTimeoutMs: 0,
        runner: { kind: "antigravity-cli", model: "m" },
        config: agConfig({ executable: exe.file, isolation: "none" }),
      })
      assert.equal(envLong.code, "OK", "超长诊断夹具必须跑成功（否则只看得到失败面）：" + envLong.code)
      const diagLong = String(envLong.diagnostics)
      assert.ok(diagLong.length >= 3990,
        "本腿必须构造出**接近诊断上限**的诊断（否则预算断言是空转）：实测 " + diagLong.length)
      assert.ok(diagLong.startsWith(ANTIGRAVITY_READONLY_DEGRADED_MARK),
        "AG-4b：诊断预算打满时降级标注仍必须在**固定前段**（旧实现追加到末尾 ⇒ 被截掉 ⇒ 本腿红）："
        + diagLong.slice(0, 160))
    }
  } finally { dropSession(sid); rmTmp(cwd); rmTmp(exe.dir) }
})

// ————————————— AG-5：三类错误文案各自点名 —————————————

test("AG-5 未知键 / 路径不可解析 / 代理未配 三类文案各自点名具体字段", async () => {
  const exe = fakeExe()
  try {
    // ① 未知键 ⇒ 告警点名键名 + 合法键集合
    const unknown = resolveAntigravityCliGlobals({ antigravityCli: { executabl: "typo", proxyURL: "x" } })
    const joined = (unknown.warnings ?? []).join(" | ")
    assert.ok(joined.includes("antigravityCli.executabl"), "未知键必须点名具体键：" + joined)
    assert.ok(joined.includes("antigravityCli.proxyURL"), "未知键必须点名具体键：" + joined)
    assert.ok(joined.includes("合法键") && joined.includes("isolation"), "未知键必须给出合法键集合：" + joined)

    // ② executable 不可解析 ⇒ RUNNER_UNAVAILABLE 点名字段 + 期望形态
    _resetAntigravityCachesForTests()
    const spBadExe = makeSpawn(() => ({}))
    const envBadExe = await runAntigravityTask(baseDeps(spBadExe), {
      taskText: "x", cwd: exe.dir, mode: "write", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" },
      config: agConfig({ executable: join(exe.dir, "does-not-exist", "agy.exe") }),
    })
    assert.equal(envBadExe.code, "RUNNER_UNAVAILABLE")
    assert.ok(String(envBadExe.diagnostics).includes("antigravityCli.executable"),
      "路径不可解析必须点名字段：" + envBadExe.diagnostics)
    assert.ok(String(envBadExe.diagnostics).includes("agy.exe"), "文案必须给出期望形态（agy.exe）：" + envBadExe.diagnostics)

    // ③ 代理未配 ⇒ PROXY_NOT_CONFIGURED 点名字段 + 期望形态（http(s) URL）
    _resetAntigravityCachesForTests()
    const spNoProxy = makeSpawn(() => ({}))
    const envNoProxy = await runAntigravityTask(baseDeps(spNoProxy), {
      taskText: "x", cwd: exe.dir, mode: "write", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { executable: exe.file } },
    })
    assert.equal(envNoProxy.code, "PROXY_NOT_CONFIGURED")
    assert.ok(String(envNoProxy.diagnostics).includes("antigravityCli.proxyUrl"), "代理未配必须点名字段：" + envNoProxy.diagnostics)
    assert.ok(/https?:\/\//.test(String(envNoProxy.diagnostics)), "文案必须给出期望形态（http(s) URL）：" + envNoProxy.diagnostics)

    // ④ 完全不配 antigravityCli ⇒ 默认裸名 agy（req §六：解析不到才报错，不静默）
    assert.equal(resolveAntigravityRuntime({}).executable, "agy", "未配 ⇒ 默认裸名 agy（不静默失败）")
    assert.equal(resolveAntigravityRuntime({}).proxyUrl, null, "但代理仍然必须显式配置")
  } finally { rmTmp(exe.dir) }
})

// ————————————— AG-6：dsh / codex 零漂移 —————————————

test("AG-6 codex 路径的 argv 与解析快照逐字不变（antigravity 的改动不得外溢）", async () => {
  const dir = mkTmp("thincoder-agy-codex-")
  const exe = join(dir, process.platform === "win32" ? "codex.exe" : "codex")
  writeFileSync(exe, "")
  try {
    // ① 解析快照（codexCli 全局节的归一化结果逐字钉住）
    const sample = {
      codexCli: {
        executable: "codex", proxyMode: "inherit", proxyUrl: null, agentsMdPolicy: "disable",
        model: null, defaultTimeoutMs: 600000, idleTimeoutMs: 300000, engCoderRunner: "codex-cli",
        budgetCapMs: 540000, maxConcurrent: 8,
      },
    }
    assert.deepEqual(resolveCodexCliGlobals(sample), {
      globals: {
        executable: "codex", proxyMode: "inherit", proxyUrl: null, agentsMdPolicy: "disable",
        model: null, defaultTimeoutMs: 600000, maxConcurrent: 8,
      },
      warnings: [],
    }, "AG-6：codex 的解析快照不得漂移")

    // ② argv 快照（codex exec 的实参序列；只把机器相关的两个路径规范化）
    const calls = []
    const sp = (file, args, options) => {
      calls.push({ file, args: args.slice(), options })
      const child = new EventEmitter()
      child.pid = 2_200_000_000 + calls.length
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.stdin = { write() { }, end() { } }
      child.kill = () => setImmediate(() => child.emit("exit", null, "SIGKILL"))
      setImmediate(() => {
        if (args.includes("--version")) child.stdout.emit("data", Buffer.from("codex-cli 0.5.0\n"))
        else child.stdout.emit("data", Buffer.from(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "ok" } }) + "\n"))
        setImmediate(() => { child.emit("exit", 0, null); child.emit("close", 0, null) })
      })
      return child
    }
    const cwd = mkTmp("thincoder-agy-codexproj-")
    try {
      const env = await runCodexTask({ spawn: sp, platform: "linux", env: { PATH: "" }, execFileSync: () => "", llm: {} }, {
        taskText: "x", cwd, sandbox: "read-only", timeoutMs: 600000,
        runner: { kind: "codex-cli", model: "m" }, config: { codexCli: { executable: exe, proxyMode: "none" } },
      })
      assert.equal(env.code, "OK", "codex 夹具必须真的跑通（否则 argv 快照是空转）：" + env.code)
      const task = calls.find((c) => c.args.includes("exec"))
      assert.ok(task, "codex 必须起任务子进程")
      const normalized = task.args.map((a) => {
        if (a === resolve(cwd)) return "<CWD>"
        if (String(a).includes("thincoder-codex-")) return "<OUT>/last-message.txt"
        return a
      })
      assert.deepEqual(normalized, [
        "exec", "-C", "<CWD>", "--skip-git-repo-check", "-s", "read-only", "-m", "m",
        "-c", "project_doc_max_bytes=0", "--json", "-o", "<OUT>/last-message.txt", "-",
      ], "AG-6：codex 的 argv 必须逐字不变（顺手动 codex 路径 ⇒ 本腿红）")

      // ③ 互不干扰：解析 antigravity 的运行时装之后，codex 的解析结果逐字相同。
      const before = JSON.stringify(resolveCodexCliGlobals(sample))
      resolveAntigravityRuntime({ antigravityCli: { executable: "agy", proxyUrl: PROXY, isolation: "none" } })
      assert.equal(JSON.stringify(resolveCodexCliGlobals(sample)), before, "AG-6：antigravity 的解析不得改变 codex 的解析结果")
    } finally { rmTmp(cwd) }
  } finally { rmTmp(dir) }
})

// ————————————— AG-7：隔离副本 —————————————

test("AG-7 隔离副本：真工作区零写入 · 副本含未提交/未跟踪改动 · 副本销毁不跟随 symlink", async () => {
  const proj = tempProject({ "tracked.js": "committed\n", "package.json": "{}" })
  const outside = mkTmp("thincoder-agy-outside-")
  writeFileSync(join(outside, "target.txt"), "OUTSIDE-ORIGINAL\n")
  const sid = "agy-a7-" + randomUUID()
  const exe = fakeExe()
  const trace = {}
  try {
    // ★ 目录 junction（Windows 上不需要管理权限；与 adapter 的 osPlatform 判定同一形态）。
    symlinkSync(outside, join(proj, "link-out"), process.platform === "win32" ? "junction" : "dir")
    // 未提交改动 + 未跟踪文件（副本必须包含它们 —— worktree(HEAD) 会漏掉这两类）
    writeFileSync(join(proj, "tracked.js"), "dirty-uncommitted\n")
    writeFileSync(join(proj, "untracked.txt"), "untracked-marker\n")
    // 被排除项（不应进副本）
    mkdirSync(join(proj, "node_modules"), { recursive: true })
    writeFileSync(join(proj, "node_modules", "skipme.txt"), "SKIP-ME\n")
    const projBefore = readdirSync(proj).sort()

    const sp = makeSpawn((args, calls) => {
      if (!args.includes("--input-format")) return versionOk(args)
      // —— 在任务子进程的 cwd 里做「写穿透」探针 ——
      // ★ 批 56（用户裁定 B）：只读路径不再造第二层「干净根 + repo 链接」——副本本身就是 cwd。
      const cwd = calls[calls.length - 1].options.cwd
      const repo = cwd
      trace.repo = repo
      trace.repoIsLink = false
      trace.repoTarget = realpathSync(repo)
      trace.dirtyInCopy = readFileSync(join(repo, "tracked.js"), "utf8").trim()
      trace.untrackedInCopy = existsSync(join(repo, "untracked.txt"))
      trace.nodeModulesInCopy = existsSync(join(repo, "node_modules"))
      // ★ 第 2 轮代码评审 #2：指向**工作区外**的链接**不得**进副本（原样保留 ⇒ 写穿透面）。
      trace.outsideLinkInCopy = existsSync(join(repo, "link-out"))
      // 写穿透探针：若副本就是真实工作区（或 symlink 到它），这一笔会落到 proj 里
      writeFileSync(join(repo, "AG7-WRITE.txt"), "written-through\n")
      trace.writeLanded = existsSync(join(repo, "AG7-WRITE.txt"))
      return { events: successEvents("review body") }
    })
    _resetAntigravityCachesForTests()
    const out = await runAdvisorReview(baseDeps(sp), {
      agent: agentOf(sid, proj),
      config: { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, ...agConfig({ executable: exe.file }) },
      reviewType: "code", paths: ["package.json"], documents: [],
    })
    assert.ok(out.includes("review body"), "隔离副本里必须跑成功：" + out.slice(0, 240))
    // ★ 批 56：旧断言要求 cwd/repo 是链接（两层机制）；现在只读路径直接以副本为 cwd。
    assert.ok(!trace.repoIsLink, "批 56：只读路径不再造 repo 链接（改为副本直挂）")
    assert.ok(!samePath(trace.repoTarget, proj), "AG-7：任务 cwd 必须指向**副本**而不是真实工作区（改成真工作区 ⇒ 本腿红）")
    assert.equal(trace.dirtyInCopy, "dirty-uncommitted", "AG-7：副本必须包含**未提交**改动（worktree(HEAD) ⇒ 本腿红）")
    assert.equal(trace.untrackedInCopy, true, "AG-7：副本必须包含未跟踪文件")
    assert.equal(trace.nodeModulesInCopy, false, "副本必须排除 node_modules")
    assert.equal(trace.outsideLinkInCopy, false,
      "指向工作区外的链接不得进副本（原样保留 ⇒ 写穿透面；第 2 轮代码评审 #2 —— 去掉跳过逻辑 ⇒ 本腿红）")
    assert.equal(trace.writeLanded, true, "写穿透探针必须真的写进去（否则「零写入」断言是空转）")
    // —— 真实工作区：零写入 ——
    assert.equal(existsSync(join(proj, "AG7-WRITE.txt")), false, "AG-7：真实工作区必须零写入（用 symlink 当副本 / 直接在真工作区跑 ⇒ 本腿红）")
    assert.equal(readFileSync(join(proj, "tracked.js"), "utf8").trim(), "dirty-uncommitted", "真实工作区的脏文件必须原样")
    assert.equal(readFileSync(join(outside, "target.txt"), "utf8").trim(), "OUTSIDE-ORIGINAL", "副本销毁不得跟随 symlink 动到目标")
    assert.deepEqual(readdirSync(proj).sort(), projBefore, "真实工作区不得多出/少掉任何条目（零写入）")
    // —— 副本已销毁（且真工作区还在）——
    assert.equal(existsSync(trace.repoTarget), false, "AG-7：任务结束后副本必须被销毁（残留 ⇒ 磁盘泄漏）")
    assert.equal(existsSync(proj), true, "真实工作区必须原样存在")
  } finally {
    dropSession(sid)
    rmTmp(proj); rmTmp(outside); rmTmp(exe.dir)
  }
})

// ————————————— AG-7b：指向真工作区的链接 ⇒ 跳过（符号链接写穿透，第 2 轮代码评审 #2） —————————————
// 设计档 §九「副本用 symlink 实现 = 禁止」的**树内链接**形态：`cp({dereference:false})` 会把链接
// 原样复制 ⇒ 副本里的链接仍指向真实目标，写就**穿透**回真工作区（「真工作区零写入」的结构性承诺
// 被打了洞）。变异方向：恢复「链接原样拷贝」⇒ self-link 进副本 ⇒ 写探针落到 proj ⇒ 本腿红。

test("AG-7b 副本内指向真工作区的链接 ⇒ 跳过（isolation=skipped-link）且写操作后真工作区零写入", async () => {
  const proj = tempProject({ "tracked.js": "committed\n", "package.json": "{}" })
  const outside = mkTmp("thincoder-agy-a7b-out-")
  writeFileSync(join(outside, "target.txt"), "OUTSIDE-ORIGINAL\n")
  const exe = fakeExe()
  const trace = {}
  try {
    // 危险链接①：目标 = **真工作区本身**（绝对目标；junction 在 Windows 上不需要管理权限，
    //   且其目标总被解析成绝对路径——正是最危险的「写穿透」形态）。
    symlinkSync(proj, join(proj, "self-link"), process.platform === "win32" ? "junction" : "dir")
    // 危险链接②：目标在**工作区外部**（副本里解析到别处 ⇒ 同样是写逃逸面）。
    symlinkSync(outside, join(proj, "out-link"), process.platform === "win32" ? "junction" : "dir")
    const projBefore = readdirSync(proj).sort()

    const sp = makeSpawn((args, calls) => {
      if (!args.includes("--input-format")) return versionOk(args)
      const cwd = calls[calls.length - 1].options.cwd
      // ★ 批 56（用户裁定 B）：只读路径以副本为 cwd（不再有 repo 链接层）。
      const repo = cwd
      trace.copyRoot = realpathSync(repo)
      trace.selfLinkInCopy = existsSync(join(repo, "self-link"))
      trace.outLinkInCopy = existsSync(join(repo, "out-link"))
      trace.trackedInCopy = readFileSync(join(repo, "tracked.js"), "utf8").trim()
      // 写探针：若 self-link 原样进了副本，这一笔会落到**真工作区**（proj）。
      try { writeFileSync(join(repo, "self-link", "AG7B-WRITE.txt"), "written-through\n") } catch { /* 已跳过 ⇒ ENOENT，正是期望 */ }
      return { events: successEvents("review body") }
    })
    _resetAntigravityCachesForTests()
    const env = await runReadOnlyAntigravityTask(baseDeps(sp, { execFileSync: () => "" }), {
      taskText: "x", cwd: proj, timeoutMs: 5000, idleTimeoutMs: 0,
      runner: { kind: "antigravity-cli", model: "m" },
      config: agConfig({ executable: exe.file }),
    })
    assert.equal(env.code, "OK", "隔离副本里必须跑成功（否则只看得到失败面）：" + env.code + " / " + env.diagnostics)
    assert.ok(!samePath(trace.copyRoot, proj), "AG-7b：任务 cwd 必须指向**副本**而不是真实工作区")
    assert.equal(trace.selfLinkInCopy, false,
      "指向真工作区的链接**不得**进副本（原样保留 ⇒ 写穿透回真工作区 ⇒ 本腿红）")
    assert.equal(trace.outLinkInCopy, false, "指向工作区外的链接不得进副本")
    assert.equal(trace.trackedInCopy, "committed", "跳过链接不等于不拷贝：工作区内容仍必须在副本里")
    assert.ok(String(env.diagnostics).includes("isolation=skipped-link"),
      "跳过必须**可见**（诊断固定前段 isolation=skipped-link）：" + String(env.diagnostics).slice(0, 240))
    // —— 真工作区：零写入 ——
    assert.equal(existsSync(join(proj, "AG7B-WRITE.txt")), false,
      "AG-7b：写操作后真工作区必须零写入（链接被原样拷贝 ⇒ 本腿红）")
    assert.deepEqual(readdirSync(proj).sort(), projBefore, "真工作区不得多出/少掉任何条目")
    assert.equal(readFileSync(join(outside, "target.txt"), "utf8").trim(), "OUTSIDE-ORIGINAL",
      "副本销毁不得跟随链接动到外部目标")
  } finally { rmTmp(proj); rmTmp(outside); rmTmp(exe.dir) }
})

// ————————————— AG-8：配置面（三处白名单）与优先级 —————————————

test("AG-8 isolation / strictReadOnly 配置面生效且优先级正确（三处白名单同一份）", async () => {
  // ① 运行时名单（adapter = 单一事实源）
  assert.ok(ANTIGRAVITY_CLI_FIELDS.includes("isolation"), "运行时名单必须含 isolation")
  assert.ok(ANTIGRAVITY_CLI_FIELDS.includes("strictReadOnly"), "运行时名单必须含 strictReadOnly")
  assert.deepEqual(ANTIGRAVITY_ISOLATION_MODES, ["copy", "none"], "隔离档闭集 == copy|none")
  assert.equal(ANTIGRAVITY_ISOLATION_DEFAULT, "copy", "隔离档缺省必须 copy")

  // ② 运行时归一 + 默认
  assert.equal(resolveAntigravityCliGlobals({}).globals.isolation, "copy", "未配 ⇒ 默认 copy")
  assert.equal(resolveAntigravityCliGlobals({ antigravityCli: { isolation: "none" } }).globals.isolation, "none")
  const badIsolation = resolveAntigravityCliGlobals({ antigravityCli: { isolation: "symlink" } })
  assert.equal(badIsolation.globals.isolation, "copy", "非法值回落默认 copy")
  assert.ok((badIsolation.warnings ?? []).some((w) => w.includes("isolation")), "非法值必须 warn 且点名：" + (badIsolation.warnings ?? []).join("|"))

  // ③ 合并面（config-store 的白名单）：只改运行时名单 ⇒ 这里读不到用户值 ⇒ 本腿红
  const merged = mergeGlobalConfig({}, { antigravityCli: { isolation: "none", strictReadOnly: true } })
  assert.equal(merged.antigravityCli && merged.antigravityCli.isolation, "none", "合并白名单必须透传 isolation")
  assert.equal(merged.antigravityCli && merged.antigravityCli.strictReadOnly, true, "合并白名单必须透传 strictReadOnly")

  // ④ 设置页网关（index 的 PUT 校验）：只改前两处 ⇒ 这里会 400/不认 ⇒ 本腿红
  assert.equal(validateGlobalUserConfig({ antigravityCli: { isolation: "none" } }, []).ok, true, "PUT 必须接受 isolation:none")
  assert.equal(validateGlobalUserConfig({ antigravityCli: { isolation: "copy" } }, []).ok, true, "PUT 必须接受 isolation:copy")
  const rejected = validateGlobalUserConfig({ antigravityCli: { isolation: "symlink" } }, [])
  assert.equal(rejected.ok, false, "PUT 必须拒绝闭集外的 isolation")
  assert.ok(JSON.stringify(rejected).includes("isolation"), "PUT 的错误必须点名 isolation：" + JSON.stringify(rejected))

  // ⑤ 优先级：isolation:"none" ⇒ 只读调用点**强制** strictReadOnly=true（用户 false 覆盖不了）
  const exe = fakeExe()
  const sid = "agy-a8-" + randomUUID()
  const makeExec = () => {
    let n = 0
    return () => {
      n += 1
      return n === 1 ? " M a.js\0" : " M a.js\0?? b.js\0"
    }
  }
  try {
    _resetAntigravityCachesForTests()
    const cwd = tempProject({ "package.json": "{}" })
    try {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const out = await runAdvisorReview(baseDeps(sp, { execFileSync: makeExec() }), {
        agent: agentOf(sid, cwd),
        config: {
          advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } },
          ...agConfig({ executable: exe.file, isolation: "none", strictReadOnly: false }),
        },
        reviewType: "code", paths: ["package.json"], documents: [],
      })
      assert.ok(out.includes("STRICT_READ_ONLY"),
        "AG-8：isolation:none 的强制 strictReadOnly 必须赢过用户配置 false（交换优先级 ⇒ 本腿红）：" + out.slice(0, 300))
      // 反向：copy 档下不需要事后判定（真实工作区不在写入路径上）
      _resetAntigravityCachesForTests()
      const spCopy = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
      const outCopy = await runAdvisorReview(baseDeps(spCopy, { execFileSync: makeExec() }), {
        agent: agentOf(sid, cwd),
        config: {
          advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } },
          ...agConfig({ executable: exe.file, isolation: "copy", strictReadOnly: true }),
        },
        reviewType: "code", paths: ["package.json"], documents: [],
      })
      assert.ok(outCopy.includes("review body"), "copy 档必须跑成功：" + outCopy.slice(0, 240))
      assert.ok(!outCopy.includes("STRICT_READ_ONLY"), "copy 档不做事后判定（隔离是结构性的）：" + outCopy.slice(0, 300))
    } finally { rmTmp(cwd) }
  } finally { dropSession(sid); rmTmp(exe.dir) }
})

// ————————————— AG-8b：设置页 isolation 三面往返（修复轮 #4） —————————————
// 变异方向：三张字段表（draftToPayload / effectiveToDraft / busy 保留清单）任一漏掉 isolation
// ⇒ 手配值在 UI 保存一次就被整体替换写盘清掉 ⇒ 对应断言红。

test("AG-8b 设置页三张 antigravityCli 字段表都含 isolation（手配值保存一次不丢）", () => {
  const mirror = loadClientConfigMirror()
  // ① effectiveToDraft：手配值必须进草稿（否则 UI 看不到、保存即丢）。
  const draft = mirror.effectiveToDraft({ antigravityCli: { isolation: "none", executable: "D:/agy.exe" } })
  assert.equal(draft.antigravityCli.isolation, "none", "effectiveToDraft 必须播种 isolation（删该字段 ⇒ 本腿红）")
  // ② draftToPayload：本节 dirty 时整体替换写盘 ⇒ 必须发送 isolation。
  const payload = mirror.draftToPayload({ ...draft, antigravityDirty: true })
  assert.equal(payload.antigravityCli && payload.antigravityCli.isolation, "none",
    "draftToPayload 必须发送 isolation（删该字段 ⇒ 保存一次即抹掉手配值 ⇒ 本腿红）：" + JSON.stringify(payload.antigravityCli))
  // ③ busy 窗口保留清单：保存竞态期间的编辑不得被服务端新值覆盖。
  const seeded = mirror.effectiveToDraft({ antigravityCli: {} })
  const merged = mirror.mergeDraftPreservingTouched(seeded, { antigravityCli: { isolation: "none" } }, { "antigravityCli.isolation": true })
  assert.equal(merged.antigravityCli.isolation, "none", "busy 保留清单必须含 isolation（删该字段 ⇒ 本腿红）")
  assert.equal(merged.antigravityDirty, true, "保留的编辑必须随下次保存发出（否则永远落不了盘）")
  // ④ 前端校验：闭集 copy|none（空串 = 未设，不发）。
  assert.deepEqual(mirror.validateDraft({ antigravityCli: { isolation: "copy" } }).filter((e) => e.includes("antigravityCli.isolation")), [],
    "copy 必须被前端校验接受")
  const bad = mirror.validateDraft({ antigravityCli: { isolation: "symlink" } })
  assert.equal(bad.filter((e) => e.includes("antigravityCli.isolation")).length, 1,
    "闭集外的 isolation 必须被点名（删校验 ⇒ 本腿红）：" + JSON.stringify(bad))
})

// ————————————— AG-7 附：openIsolatedWorkspace 的失败方向（fail-closed，不回落真工作区） —————————————

// ★ 第 2 轮代码评审：本条原为 AG-7b，而 AG-7b 现在归「树内链接写穿透」（安全面，见上文）；
//   拷贝失败的 fail-closed 面改挂 **AG-7d**（设计档 §八 同批登记）。
test("AG-7d 隔离副本创建失败 ⇒ WORKSPACE_ISOLATION_UNAVAILABLE + 零子进程（绝不回落真实工作区）", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn(() => ({}))
  // ★ 修复轮 #7：旧夹具拿 `tmpdir()` 本身当 projectCwd，而注入的 mkdtemp 又落在 tmpdir 之内 ⇒
  //   新加的「目标不得在源内部」前置判据会先命中（那是对的：往 tmpdir 的子目录里拷 tmpdir 就是自噬）。
  //   本腿要验的是 **cp 失败**的 fail-closed 面 ⇒ 项目目录换成独立临时目录（与副本目录互为兄弟）。
  const proj = mkTmp("thincoder-agy-7b-")
  try {
    const env = await runReadOnlyAntigravityTask(
      {
        ...baseDeps(sp),
        // 注入一个必然失败的 cp（fail-closed 的可红路径）
        isolationFs: {
          mkdtemp: async () => mkTmp("thincoder-agy-iso-"),
          cp: async () => { throw new Error("cp boom 42") },
          rm: async (p) => { try { rmSync(p, { recursive: true, force: true }) } catch { /* 已清理 */ } },
        },
      },
      { taskText: "x", cwd: proj, timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: agConfig({ executable: "agy" }) },
    )
    assert.equal(env.code, "WORKSPACE_ISOLATION_UNAVAILABLE", "拷贝失败必须 fail-closed：" + env.code)
    assert.ok(String(env.diagnostics).includes("cp boom 42"), "失败原因必须可见：" + env.diagnostics)
    assert.equal(sp.calls.length, 0, "副本创建失败 ⇒ 零子进程（退回真工作区 ⇒ 本腿红）")
  } finally { rmTmp(proj) }
})

// ————————————— AG-7c：隔离副本目标落在源内部 ⇒ fail-closed（修复轮 #7） —————————————
// 变异方向：删掉 openIsolatedWorkspace 里的 isPathInside 前置判据 ⇒ cp 会被真正调用 ⇒ 本腿红。

test("AG-7c 隔离副本目标落在项目目录内部 ⇒ fail-closed，且危险 cp 零调用", async () => {
  const proj = tempProject({ "a.txt": "x" })
  let cpCalls = 0
  try {
    await assert.rejects(
      () => openIsolatedWorkspace(proj, "copy", {
        isolationFs: {
          // 注入一个「mkdtemp 把副本建在源内部」的面（tmpdir 落在项目内时的最坏形态）
          mkdtemp: async () => join(proj, "copy-root"),
          cp: async () => { cpCalls += 1 },
          rm: async () => {},
        },
      }),
      (e) => e && e.code === "WORKSPACE_ISOLATION_UNAVAILABLE" && /项目目录内部/.test(String(e.message)),
      "AG-7c：目标落在源内部必须 fail-closed（删 isPathInside 判据 ⇒ 本腿红）",
    )
    assert.equal(cpCalls, 0, "危险 cp 必须在**前置判据**被拦下（真实调用过 ⇒ 自噬拷贝已发生）")
    assert.equal(existsSync(join(proj, "copy-root")), false, "失败路径不得留下半成品副本")

    // ② 注入缝纪律（第 2 轮代码评审 #4）：**非法 deps.isolationFs 不得静默忽略**——告警点名
    //   deps.isolationFs，然后回落缺省面（旧实现 typeof === "object" 静默丢弃 ⇒ 注入却没用、零痕迹）。
    const warns = []
    const origWarn = console.warn
    console.warn = (...a) => { warns.push(a.map(String).join(" ")) }
    let wsInvalid
    try {
      wsInvalid = await openIsolatedWorkspace(proj, "copy", { isolationFs: "not-an-object" })
    } finally { console.warn = origWarn }
    try {
      assert.ok(warns.some((w) => w.includes("deps.isolationFs")),
        "非法注入必须告警并点名 deps.isolationFs（静默忽略 ⇒ 本腿红）：" + (warns.join(" | ") || "（零告警）"))
      assert.ok(wsInvalid && typeof wsInvalid.cwd === "string" && !samePath(wsInvalid.cwd, proj),
        "告警后必须回落**缺省** fs 面（真的拷出独立副本）：got " + (wsInvalid && wsInvalid.cwd))
      assert.equal(existsSync(join(wsInvalid.cwd, "a.txt")), true, "回落到缺省面后副本内容必须真的可读")
      assert.equal(await wsInvalid.dispose(), null, "缺省面副本必须可正常销毁")
      assert.equal(existsSync(wsInvalid.cwd), false, "销毁后副本目录必须消失")
    } finally { if (wsInvalid && wsInvalid.cwd && existsSync(wsInvalid.cwd)) rmTmp(wsInvalid.cwd) }
  } finally { rmTmp(proj) }
})

// ————————————— AG-7e：已取消的调用零拷贝（第 2 轮代码评审 #5） —————————————
// 变异方向：去掉入口的 signal.aborted 早退 ⇒ 先付整份工作区的真拷贝、再在任务入口发现取消 ⇒ 本腿红。

test("AG-7e 已取消的调用 ⇒ ABORTED 且零拷贝（不建副本目录、零子进程）", async () => {
  const proj = tempProject({ "a.txt": "x" })
  const isoCalls = { mkdtemp: 0, cp: 0, rm: 0 }
  try {
    const ac = new AbortController()
    ac.abort()
    const sp = makeSpawn(() => ({}))
    const env = await runReadOnlyAntigravityTask(
      {
        ...baseDeps(sp),
        isolationFs: {
          mkdtemp: async () => { isoCalls.mkdtemp += 1; return mkTmp("thincoder-agy-a7e-") },
          cp: async () => { isoCalls.cp += 1 },
          rm: async () => { isoCalls.rm += 1 },
        },
      },
      { taskText: "x", cwd: proj, timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: agConfig({ executable: "agy" }), signal: ac.signal },
    )
    assert.equal(env.code, "ABORTED", "已取消的调用必须早退 ABORTED（付全量拷贝 ⇒ 本腿红）：" + env.code)
    assert.equal(isoCalls.mkdtemp, 0, "ABORTED 必须**零拷贝**：不得创建副本目录")
    assert.equal(isoCalls.cp, 0, "ABORTED 必须零拷贝")
    assert.equal(sp.calls.length, 0, "ABORTED ⇒ 零子进程")
  } finally { rmTmp(proj) }
})
