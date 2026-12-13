// config-safety.test.mjs — 批 58「配置保全（合并写）+ 隔离副本体量上限」的行为锚档（AG-17…AG-37）。
//
// 设计与证据出处：docs/2026-12-09-config-safety-design.md §四（D1…D4）· §八（锚与变异方向）·
// docs/2026-12-09-config-safety-requirements.md（US-1…US-5 / N-1…N-5 / 边界）。
//
// 纪律：全部**行为断言**（HTTP handler 往返 · 真实临时 git 仓 · 注入假 fs / 假 git / 假时钟 / 假子进程）；
// 零真实 agy、零出网、零全量套件。每个锚都能被「删实现」打红（变异方向写在各条注释里）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { EventEmitter } from "node:events"
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs"
import { cp as fsCp, mkdtemp as fsMkdtemp, rm as fsRm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"

process.env.DSH_HOME = ""

import {
  mergeForSave, mergeNode, isPlainObject, probeUserConfig, revisionOfProbe, userConfigRevision,
  backupUserConfigFile, loadUserConfig, saveUserConfig, resolveConfigStorePath, mergeGlobalConfig,
} from "../lib/config-store.mjs"
import { validateGlobalUserConfig, makeApiHandler, CONFIG_API_PREFIX } from "../lib/index.mjs"
import {
  buildWorkspaceCopyPlan, openIsolatedWorkspace, runReadOnlyAntigravityTask, shouldCopySource,
  resolveIsolationLimits, resolveAntigravityCliGlobals, normalizeIsolationExcludes,
  ANTIGRAVITY_CLI_FIELDS, ANTIGRAVITY_ISOLATION_MAX_FILES_DEFAULT, ANTIGRAVITY_ISOLATION_MAX_BYTES_DEFAULT,
  ANTIGRAVITY_ISOLATION_PRODUCT_ROOT_EXCLUDES, ANTIGRAVITY_ISOLATION_PRODUCT_ANY_EXCLUDES,
  ANTIGRAVITY_ISOLATION_INFRA_EXCLUDES, ANTIGRAVITY_READONLY_AUTO_DEGRADED_MARK,
  _resetAntigravityCachesForTests,
} from "../lib/antigravity-adapter.mjs"

const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mkTmp = (prefix) => mkdtempSync(join(tmpdir(), prefix))
const rmTmp = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* 已清理 */ } }
const mkHome = () => mkdtempSync(join(tmpdir(), "thincoder-cs-home-"))
const rmHome = (h) => { try { rmSync(h, { recursive: true, force: true }) } catch { /* 已清理 */ } }
const storePathOf = (home) => resolveConfigStorePath(home)

// ————————————— HTTP handler 夹具（信任栅栏显式放行；与 test/config-api.test.mjs 同形） —————————————
const fenceCtx = (rejection = undefined) => ({
  get: (name) => (name === "connection" ? { requestRejection: () => rejection } : undefined),
})

function makeHandler(home, baseConfig) {
  return makeApiHandler(fenceCtx(), {
    baseConfig: baseConfig ?? {},
    sessionExists: () => false,
    agentOptionsOf: () => ({}),
    stateOf: () => ({}),
    settingsGet: () => null,
    cwdHint: undefined,
    dshHomeOverride: home,
  })
}

/** 一次 handler 调用（返回 { status, payload }）。 */
async function call(handler, method, path, body) {
  let status = 0
  let payload = ""
  const res = { writeHead: (c) => { status = c }, end: (t) => { payload = String(t) } }
  const req = body === undefined
    ? { url: "http://localhost" + path, method, [Symbol.asyncIterator]: async function* () {} }
    : {
      url: "http://localhost" + path, method,
      [Symbol.asyncIterator]: async function* () { yield JSON.stringify(body) },
    }
  await handler(req, res)
  return { status, payload: payload ? JSON.parse(payload) : null }
}
const putCfg = (handler, config, extra) => call(handler, "PUT", CONFIG_API_PREFIX + "/config", Object.assign({ config }, extra ?? {}))
const getCfg = (handler) => call(handler, "GET", CONFIG_API_PREFIX + "/config")

// ————————————— 假子进程夹具（同 test/agy-cleanup.test.mjs） —————————————
const PROXY = "http://127.0.0.1:18089"
const okProxy = async () => ({ ok: true })
const versionOk = (args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : null)
const successEvents = (text) => [
  { data: JSON.stringify({ event: "init", cwd: "/tmp/root", permission_mode: "write" }) + "\n" },
  { data: JSON.stringify({ event: "result", status: "SUCCESS", response: text }) + "\n" },
]
function makeSpawn(handler) {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options, stdinWrites: [] }
    calls.push(rec)
    const child = new EventEmitter()
    child.pid = 2_300_000_000 + calls.length
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdin = { write(d) { rec.stdinWrites.push(String(d)) }, end() {} }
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
const taskCallOf = (sp) => sp.calls.find((c) => c.args.includes("--input-format"))
function fakeExe() {
  const dir = mkTmp("thincoder-cs-exe-")
  const file = join(dir, process.platform === "win32" ? "agy.exe" : "agy")
  writeFileSync(file, "")
  return { dir, file }
}
const agDeps = (sp, extra) => ({ spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, ...(extra ?? {}) })
const agConfig = (exe, extra) => ({ antigravityCli: { proxyUrl: PROXY, executable: exe, ...(extra ?? {}) } })

// ————————————— 临时工程 / 真实 git 仓夹具 —————————————
function tempProject(files) {
  const dir = mkTmp("thincoder-cs-proj-")
  for (const [rel, text] of Object.entries(files || {})) {
    const abs = join(dir, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, text)
  }
  return dir
}
/** 真实 git 仓（同一台机器上 git 可用；不联网、不 push）。 */
function makeGitRepo(files) {
  const dir = mkTmp("thincoder-cs-git-")
  const git = (args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
  git(["init", "-q"])
  git(["config", "user.email", "cs-safety@example.invalid"])
  git(["config", "user.name", "cs-safety"])
  git(["config", "commit.gpgsign", "false"])
  for (const [rel, text] of Object.entries(files || {})) {
    const abs = join(dir, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, text)
  }
  git(["add", "-A"])
  git(["commit", "-q", "-m", "init"])
  return { dir, git }
}

// ————————————— 设置页 bundle 镜像（只读导入，不改 client.js 一个字节） —————————————
function loadClientMirror() {
  const src = readFileSync(join(PLUGIN_DIR, "lib", "client.js"), "utf8")
  const ANCHOR = "exports.apply = apply;"
  assert.equal(src.split(ANCHOR).length - 1, 1, "客户端 bundle 的导出锚唯一（注入点可定位）")
  const injected = src.replace(ANCHOR,
    "exports.__csMirror = { draftToPayload: draftToPayload, effectiveToDraft: effectiveToDraft };\n" + ANCHOR)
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
  assert.ok(exported && exported.__csMirror, "设置页配置镜像导出成功（注入点存在）")
  return exported.__csMirror
}

// ═══════════════ AG-17…AG-19 · AG-24…AG-26 · AG-30…AG-32 · AG-34…AG-37（FR-1：合并写） ═══════════════

test("AG-17 只发 advisor 补丁 ⇒ antigravityCli 等未触碰节深相等；响应是完整 user；GET user/effective 一致", async () => {
  // 变异方向：整份替换（saveUserConfig(sanitized)）⇒ antigravityCli/codexCli 消失 ⇒ 本腿红；
  // 响应只回补丁 ⇒ r.user 与磁盘不一致 ⇒ 本腿红。
  const home = mkHome()
  try {
    const seeded = {
      antigravityCli: { proxyUrl: "http://127.0.0.1:18080", executable: "D:/agy.exe" },
      codexCli: { model: "codex-model", maxConcurrent: 2 },
      advisor: { round1: { provider: "acme", model: "model-a" } },
      engCoderMaxTokens: 65536,
    }
    assert.equal(saveUserConfig(seeded, home), true)
    const h = makeHandler(home)
    const r = await putCfg(h, { advisor: { includeProjectGuide: true } })
    assert.equal(r.status, 200, JSON.stringify(r.payload))
    const disk = loadUserConfig(home)
    assert.deepEqual(disk.antigravityCli, seeded.antigravityCli, "★ AG-17：未触碰的 antigravityCli 必须原样（整份替换 ⇒ 红）")
    assert.deepEqual(disk.codexCli, seeded.codexCli, "未触碰的 codexCli 必须原样")
    assert.equal(disk.engCoderMaxTokens, 65536, "未触碰的顶层键必须原样")
    assert.deepEqual(disk.advisor, { round1: seeded.advisor.round1, includeProjectGuide: true }, "只改被发送的字段")
    assert.deepEqual(r.payload.user, disk, "★ 响应必须是**合并后的完整 user**（只回补丁 ⇒ 红）")
    const g = await getCfg(h)
    assert.deepEqual(g.payload.user, disk, "GET user 与 PUT 响应一致")
    assert.equal(g.payload.effective.antigravityCli.executable, "D:/agy.exe", "effective 与 user 一致")
    assert.equal(g.payload.effective.advisor.includeProjectGuide, true)
  } finally { rmHome(home) }
})

test("AG-17b 两个同 expectedRevision 的不同节 PUT 不得静默双成功：一成一 409，刷新重试后两节都在", async () => {
  // 变异方向：不做 revision 复检 ⇒ 两个 PUT 都 200 且后写覆盖前写 ⇒ 本腿红。
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ antigravityCli: { executable: "D:/agy.exe" } }, home), true)
    const h = makeHandler(home)
    const g0 = await getCfg(h)
    assert.equal(typeof g0.payload.revision, "string", "GET 必须返回 revision")
    const rev0 = g0.payload.revision
    const a = await putCfg(h, { antigravityCli: { executable: "D:/agy2.exe" } }, { expectedRevision: rev0 })
    assert.equal(a.status, 200, "第一个保存 ⇒ 200：" + JSON.stringify(a.payload))
    const bytesBefore = readFileSync(storePathOf(home), "utf8")
    const b = await putCfg(h, { codexCli: { model: "cm" } }, { expectedRevision: rev0 })
    assert.equal(b.status, 409, "第二个（旧 revision）⇒ 409：" + JSON.stringify(b.payload))
    assert.equal(b.payload.code, "CONFIG_STALE", "机器判别用 code")
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytesBefore, "409 ⇒ 盘字节不变")
    const rev1 = (await getCfg(h)).payload.revision
    assert.notEqual(rev1, rev0, "保存后 revision 必须变化")
    const retry = await putCfg(h, { codexCli: { model: "cm" } }, { expectedRevision: rev1 })
    assert.equal(retry.status, 200, "刷新后重试 ⇒ 200：" + JSON.stringify(retry.payload))
    const disk = loadUserConfig(home)
    assert.equal(disk.antigravityCli.executable, "D:/agy2.exe", "两节都在（没有静默覆盖）")
    assert.equal(disk.codexCli.model, "cm")
  } finally { rmHome(home) }
})

test("AG-18 顶层节 null ⇒ 删除该 user 节；其余保留；删除不存在的键幂等（盘字节不变）", async () => {
  // 变异方向：忽略 null（当 0 改动 / 当未知键）⇒ antigravityCli 残留 ⇒ 本腿红。
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ antigravityCli: { executable: "D:/agy.exe" }, codexCli: { model: "cm" }, engCoderMaxTokens: 5 }, home), true)
    const h = makeHandler(home)
    const r = await putCfg(h, { antigravityCli: null })
    assert.equal(r.status, 200, JSON.stringify(r.payload))
    assert.deepEqual(loadUserConfig(home), { codexCli: { model: "cm" }, engCoderMaxTokens: 5 },
      "★ AG-18：null 删除该节、其余原样保留（忽略 null ⇒ 红）")
    const bytes = readFileSync(storePathOf(home), "utf8")
    const again = await putCfg(h, { antigravityCli: null })
    assert.equal(again.status, 200, "删除不存在的键 ⇒ 200（幂等）")
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "幂等删除 ⇒ 盘字节不变")
  } finally { rmHome(home) }
})

test("AG-18b base/user 同键不同值，删 user 后 effective 精确回落 base（不是把 effective 写成 null）", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ antigravityCli: { executable: "user-exe" } }, home), true)
    const base = { antigravityCli: { executable: "base-exe", proxyUrl: "http://127.0.0.1:1" } }
    const h = makeHandler(home, base)
    assert.equal((await getCfg(h)).payload.effective.antigravityCli.executable, "user-exe", "前置：user 覆盖 base")
    const r = await putCfg(h, { antigravityCli: { executable: null } })
    assert.equal(r.status, 200, JSON.stringify(r.payload))
    const eff = (await getCfg(h)).payload.effective.antigravityCli
    assert.equal(eff.executable, "base-exe", "★ AG-18b：精确回落 base（把 effective 写 null ⇒ 红）")
    assert.equal(eff.proxyUrl, "http://127.0.0.1:1", "base 其余字段仍在")
  } finally { rmHome(home) }
})

test("AG-19 只发改 advisor.round1.effort ⇒ runner 与组内其余键保留（组级整替换 ⇒ 红）", async () => {
  const home = mkHome()
  try {
    const runner = { kind: "codex-cli", model: "rm", sandbox: "read-only" }
    assert.equal(saveUserConfig({
      advisor: { round1: { provider: "acme", model: "m", effort: "high", timeoutMs: 900000, runner }, convergence: { provider: "acme", model: "m2" } },
    }, home), true)
    const h = makeHandler(home)
    const r = await putCfg(h, { advisor: { round1: { effort: "low" } } })
    assert.equal(r.status, 200, JSON.stringify(r.payload))
    const g1 = loadUserConfig(home).advisor.round1
    assert.deepEqual(g1, { provider: "acme", model: "m", effort: "low", timeoutMs: 900000, runner },
      "★ AG-19：组字段级合并（组级整替换 ⇒ 红）")
    assert.deepEqual(loadUserConfig(home).advisor.convergence, { provider: "acme", model: "m2" }, "另一组不受影响")
  } finally { rmHome(home) }
})

test("AG-24 `{config:{}}` 与 `{advisor:{}}` 都 200 且盘字节不变（空对象 = 零改动，不物化空节）", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ antigravityCli: { executable: "D:/agy.exe" } }, home), true)
    const h = makeHandler(home)
    const bytes = readFileSync(storePathOf(home), "utf8")
    const r1 = await putCfg(h, {})
    assert.equal(r1.status, 200, JSON.stringify(r1.payload))
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "★ AG-24：{config:{}} ⇒ 盘字节一字不变")
    const r2 = await putCfg(h, { advisor: {} })
    assert.equal(r2.status, 200, JSON.stringify(r2.payload))
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "{advisor:{}} ⇒ 盘字节一字不变（不物化空节）")
    const r3 = await putCfg(h, { antigravityCli: {} })
    assert.equal(r3.status, 200)
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "{antigravityCli:{}} ⇒ 盘字节一字不变")
    // ★ 修复轮 🔴#6：**文件缺失**时空补丁也不得凭空造出配置（旧实现无条件 saveUserConfig ⇒
    //   PUT {config:{}} 会写出 {"version":1,"config":{}}）。
    const home2 = mkHome()
    try {
      const h2 = makeHandler(home2)
      const m1 = await putCfg(h2, {})
      assert.equal(m1.status, 200, "missing + {} ⇒ 200：" + JSON.stringify(m1.payload))
      assert.equal(existsSync(storePathOf(home2)), false, "★ 修复轮 🔴#6：missing + 空补丁不得创建配置文件")
      const m2 = await putCfg(h2, { advisor: {} })
      assert.equal(m2.status, 200)
      assert.equal(existsSync(storePathOf(home2)), false, "missing + {advisor:{}} ⇒ 仍不创建文件")
    } finally { rmHome(home2) }
  } finally { rmHome(home) }
})

test("AG-25 未知键 + null、任意层原型键 ⇒ 400 + 盘不变（把未知 null 当删除 / 放过原型键 ⇒ 红）", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ engCoderMaxTokens: 5 }, home), true)
    const h = makeHandler(home)
    const bytes = readFileSync(storePathOf(home), "utf8")
    const cases = [
      { config: { bogusTop: null } },
      { config: { advisor: { round1: { bogusField: null } } } },
      { config: { advisor: { round1: { runner: { kind: "antigravity-cli", bogusSub: null } } } } },
      { config: { antigravityCli: { bogusField: null } } },
      { config: { ledger: { mode: null } } },
    ]
    for (const body of cases) {
      const r = await call(h, "PUT", CONFIG_API_PREFIX + "/config", body)
      assert.equal(r.status, 400, JSON.stringify(body) + " ⇒ 400（实测 " + r.status + "）")
      assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "400 ⇒ 盘字节不变：" + JSON.stringify(body))
    }
    // ★ 修复轮 🔴#4：consultModels 行与 runner 的未知子键 / 原型键同口径 400（旧实现 200 并写盘）。
    const rowCases = [
      JSON.parse('{"config":{"consultModels":[{"provider":"p","model":"m","runner":{"kind":"codex-cli","bogus":null}}]}}'),
      JSON.parse('{"config":{"consultModels":[{"__proto__":{"polluted":true},"provider":"p","model":"m"}]}}'),
      JSON.parse('{"config":{"consultModels":[{"provider":"p","model":"m","runner":{"kind":"codex-cli","__proto__":{"x":1}}}]}}'),
    ]
    for (const body of rowCases) {
      const r = await call(h, "PUT", CONFIG_API_PREFIX + "/config", body)
      assert.equal(r.status, 400, JSON.stringify(body) + " ⇒ 400（实测 " + r.status + "）")
      assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "400 ⇒ 盘字节不变：" + JSON.stringify(body))
    }
    assert.equal({}.polluted, undefined, "consultModels 原型键不得污染原型链")
    // 原型键（JSON.parse 生成的 __proto__ 是**自有键**）
    const protoBody = JSON.parse('{"config":{"advisor":{"__proto__":{"polluted":true}}}}')
    const p = await call(h, "PUT", CONFIG_API_PREFIX + "/config", protoBody)
    assert.equal(p.status, 400, "★ AG-25：原型键 ⇒ 400：" + JSON.stringify(p.payload))
    assert.equal(({}).polluted, undefined, "★ AG-32：原型链不得被污染")
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "原型键 ⇒ 盘字节不变")
  } finally { rmHome(home) }
})

test("AG-26 嵌套 null 只删目标；只剪本次从非空变空的父；既存空对象保留；runner.model/effort 可清", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({
      advisor: {
        round1: { provider: "acme", model: "m", runner: { kind: "codex-cli", model: "rm", effort: "low" } },
        convergence: {},
      },
    }, home), true)
    const h = makeHandler(home)
    // ① 嵌套 null 只删目标；父仍非空 ⇒ 保留
    const r1 = await putCfg(h, { advisor: { round1: { provider: null } } })
    assert.equal(r1.status, 200, JSON.stringify(r1.payload))
    assert.deepEqual(loadUserConfig(home).advisor.round1, { model: "m", runner: { kind: "codex-cli", model: "rm", effort: "low" } },
      "只删 provider")
    // ② runner 子键 null ⇒ 只删该子键，kind 保留
    const r2 = await putCfg(h, { advisor: { round1: { runner: { kind: "codex-cli", model: null, effort: null } } } })
    assert.equal(r2.status, 200, JSON.stringify(r2.payload))
    assert.deepEqual(loadUserConfig(home).advisor.round1.runner, { kind: "codex-cli" },
      "★ AG-26：runner.model/effort 可清，kind 必须保留（把 null 原样落盘 / 连 kind 一起删 ⇒ 红）")
    // ③ 既存空对象不被顺手剪掉
    assert.deepEqual(loadUserConfig(home).advisor.convergence, {}, "★ AG-26：既存空对象保留（全树剪空 ⇒ 红）")
    // ④ 本次删空的父被剪掉
    const r3 = await putCfg(h, { advisor: { round1: { model: null, runner: null } } })
    assert.equal(r3.status, 200, JSON.stringify(r3.payload))
    assert.equal("round1" in loadUserConfig(home).advisor, false, "本次删空的组被剪掉（保留空壳 ⇒ 假删除）")
    assert.deepEqual(loadUserConfig(home).advisor.convergence, {}, "既存空对象仍在（只剪本次删空的父）")
  } finally { rmHome(home) }
})

test("AG-26c 设置页逐参数「先写值 → 清空 → 保存」后 user 键消失；未触碰字段不误删；idle=0 保留", async () => {
  const mirror = loadClientMirror()
  const user = {
    advisor: { round1: { provider: "acme", model: "m" }, maxOutputTokens: 8192, standardsDoc: "docs/std.md" },
    antigravityCli: { executable: "D:/agy.exe", idleTimeoutMs: 0, maxConcurrent: 4 },
    codexCli: { model: "cm", budgetCapMs: 90000 },
    engCoderEffort: "low",
    engCoderMaxTokens: 65536,
  }
  const draft = mirror.effectiveToDraft(user)
  // 「先写值」= 草稿里本来就有 user 值（effectiveToDraft 播种）；再逐参数清空（空串 = 清空）。
  draft.advisor.maxOutputTokens = ""
  draft.advisor.standardsDoc = ""
  draft.antigravityCli.executable = ""
  draft.engCoderEffort = ""
  draft.engCoderMaxTokens = ""
  draft.antigravityDirty = true
  draft.codexDirty = true
  const payload = mirror.draftToPayload(draft)
  assert.equal(payload.advisor.maxOutputTokens, null, "★ AG-26c：清空 ⇒ null 哨兵")
  assert.equal(payload.advisor.standardsDoc, null, "项目文档键清空 ⇒ null")
  assert.equal(payload.antigravityCli.executable, null, "antigravityCli 节清空字段 ⇒ null")
  assert.equal(payload.engCoderEffort, null, "顶层枚举清空 ⇒ null")
  assert.equal(payload.engCoderMaxTokens, null, "顶层数值清空 ⇒ null")
  assert.equal(payload.antigravityCli.idleTimeoutMs, 0, "★ AG-26c：idleTimeoutMs = 0（关闭）不得被当空值清掉")
  const merged = mergeForSave(user, payload)
  assert.equal("maxOutputTokens" in merged.advisor, false, "清空的 user 键消失")
  assert.equal("standardsDoc" in merged.advisor, false, "项目文档键消失")
  assert.equal("executable" in merged.antigravityCli, false, "antigravityCli.executable 消失")
  assert.equal("engCoderEffort" in merged, false, "engCoderEffort 消失")
  assert.equal("engCoderMaxTokens" in merged, false, "engCoderMaxTokens 消失")
  assert.equal(merged.antigravityCli.idleTimeoutMs, 0, "idle=0 保留")
  assert.equal(merged.antigravityCli.maxConcurrent, 4, "★ 未触碰字段不误删")
  assert.equal(merged.codexCli.budgetCapMs, 90000, "未触碰的 codexCli 字段保留")
  assert.deepEqual(merged.advisor.round1, { provider: "acme", model: "m" }, "未触碰的组字段保留")
})

// ═══════════════ AG-20…AG-23b · AG-27 · AG-28 · AG-33（FR-2/FR-3：隔离准入） ═══════════════

/** 临时工具体量阈值（可表达任意小值；config 值域另由 AG-29 守）。 */
const limitsOf = (maxFiles, maxBytes, extra) => ({
  maxFiles, maxWork: maxFiles * 4, maxBytes: maxBytes ?? ANTIGRAVITY_ISOLATION_MAX_BYTES_DEFAULT,
  excludes: null, overLimit: "fail", ...(extra ?? {}),
})

test("AG-20 Git 清单在门内 ⇒ 真副本、无 auto-degraded、无真实工作区运行", async () => {
  // 变异方向：一律 none / 整树扫 ⇒ 走不到 manifest 或 auto-degraded 被置位 ⇒ 本腿红。
  const exe = fakeExe()
  const repo = makeGitRepo({ ".gitignore": "ignored-dir/\ndist/\n", "a.js": "committed\n" })
  try {
    mkdirSync(join(repo.dir, "dist"))
    writeFileSync(join(repo.dir, "dist", "tracked.js"), "dist-committed\n")
    repo.git(["add", "-f", "dist/tracked.js"])
    repo.git(["commit", "-q", "-m", "force-add dist"])
    mkdirSync(join(repo.dir, "ignored-dir"))
    writeFileSync(join(repo.dir, "ignored-dir", "secret.txt"), "SECRET\n")
    writeFileSync(join(repo.dir, "a.js"), "dirty-uncommitted\n")
    writeFileSync(join(repo.dir, "untracked.js"), "u\n")
    const plan = await buildWorkspaceCopyPlan(repo.dir, limitsOf(50000), {})
    assert.equal(plan.kind, "manifest", "★ AG-20：Git 仓必须走清单档（实测 " + plan.kind + " / " + plan.reason + "）")
    assert.ok(!plan.over && !plan.unknown && !plan.partial, "清单在门内 ⇒ 不超限/不可判定")
    // 副本内容（openIsolatedWorkspace 直接面）
    const ws = await openIsolatedWorkspace(repo.dir, "copy", { config: agConfig(exe.file) })
    try {
      assert.notEqual(resolve(ws.cwd), resolve(repo.dir), "★ AG-20：必须是**真副本**目录")
      assert.equal(ws.degraded, false, "★ AG-20：不得 auto-degraded")
      assert.equal(existsSync(join(ws.cwd, "dist", "tracked.js")), true, "force-added 的 tracked dist 必须在副本里")
      assert.equal(existsSync(join(ws.cwd, "ignored-dir")), false, "ignored 目录不得进副本")
      assert.equal(readFileSync(join(ws.cwd, "a.js"), "utf8").trim(), "dirty-uncommitted", "未提交改动必须在副本里")
      assert.equal(existsSync(join(ws.cwd, "untracked.js")), true, "非忽略未跟踪文件必须在副本里")
    } finally { await ws.dispose() }
    // 只读任务的端到端面：任务 cwd 是副本、真实工作区零写入
    _resetAntigravityCachesForTests()
    const sp = makeSpawn((args, calls) => {
      if (!args.includes("--input-format")) return versionOk(args)
      const cwd = calls[calls.length - 1].options.cwd
      writeFileSync(join(cwd, "AG20-WRITE.txt"), "through\n")
      return { events: successEvents("review body") }
    })
    const env = await runReadOnlyAntigravityTask(agDeps(sp), {
      taskText: "x", cwd: repo.dir, timeoutMs: 5000, idleTimeoutMs: 0,
      runner: { kind: "antigravity-cli", model: "m" }, config: agConfig(exe.file),
    })
    assert.equal(env.code, "OK", "隔离副本里必须跑成功：" + env.code + " / " + String(env.diagnostics).slice(0, 200))
    assert.equal(env.autoDegraded, undefined, "★ AG-20：清单在门内 ⇒ 不得 auto-degraded")
    assert.equal(existsSync(join(repo.dir, "AG20-WRITE.txt")), false, "★ AG-20：真实工作区零写入")
    const task = taskCallOf(sp)
    assert.ok(task && resolve(task.options.cwd) !== resolve(repo.dir), "任务必须在副本里跑（真实工作区 ⇒ 红）")
  } finally { rmTmp(repo.dir); rmTmp(exe.dir) }
})

test("AG-20b over/unknown/partial：默认 fail + 零任务子进程；allow-none 才降级（clean 成功 / partial STRICT_READ_ONLY）", async () => {
  // 变异方向：默认自动降级（不 fail）⇒ 第一腿红；只查 diagnostics 不查子进程 ⇒ 零子进程腿红。
  const exe = fakeExe()
  const repo = makeGitRepo({ "a.js": "a\n", "b.js": "b\n" })
  try {
    // ① 默认 fail：maxFiles=1 ⇒ over ⇒ WORKSPACE_ISOLATION_UNAVAILABLE + 零子进程
    _resetAntigravityCachesForTests()
    const spFail = makeSpawn(() => ({}))
    const envFail = await runReadOnlyAntigravityTask(agDeps(spFail), {
      taskText: "x", cwd: repo.dir, timeoutMs: 5000,
      runner: { kind: "antigravity-cli", model: "m" },
      config: agConfig(exe.file, { isolationMaxFiles: 1 }),
    })
    assert.equal(envFail.code, "WORKSPACE_ISOLATION_UNAVAILABLE", "★ AG-20b：默认 fail-closed：" + envFail.code)
    assert.equal(spFail.calls.length, 0, "★ AG-20b：fail ⇒ 零任务子进程（改跑真实工作区 ⇒ 红）")
    assert.ok(String(envFail.diagnostics).includes("files="), "诊断必须带实测读数：" + envFail.diagnostics)
    assert.ok(String(envFail.diagnostics).includes("allow-none"), "诊断必须给出开启办法：" + envFail.diagnostics)
    // ② allow-none：降级标记 + 正文可见 + clean 快照可成功
    _resetAntigravityCachesForTests()
    const spOk = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
    const envOk = await runReadOnlyAntigravityTask(agDeps(spOk, { execFileSync: () => " M a.js\0" }), {
      taskText: "x", cwd: repo.dir, timeoutMs: 5000,
      runner: { kind: "antigravity-cli", model: "m" },
      config: agConfig(exe.file, { isolationMaxFiles: 1, isolationOverLimit: "allow-none" }),
    })
    assert.equal(envOk.ok, true, "allow-none ⇒ 降级运行并可成功：" + String(envOk.diagnostics).slice(0, 200))
    assert.equal(envOk.autoDegraded, true, "★ AG-20b：allow-none 必须有 autoDegraded 标记")
    assert.equal(envOk.isolation.effective, "none", "隔离结果如实标 none")
    assert.ok(String(envOk.diagnostics).startsWith(ANTIGRAVITY_READONLY_AUTO_DEGRADED_MARK),
      "★ 诊断固定前段 isolation=auto-degraded：" + String(envOk.diagnostics).slice(0, 120))
    const text = (taskCallOf(spOk)?.stdinWrites ?? []).join("")
    assert.ok(text.includes("未隔离"), "★ 任务正文必须明说本次未隔离（静默降级 ⇒ 红）")
    // ③ allow-none + partial 快照 ⇒ 最终仍 STRICT_READ_ONLY（不放宽事后判定）
    _resetAntigravityCachesForTests()
    let snap = 0
    const spSnap = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
    const envSnap = await runReadOnlyAntigravityTask(agDeps(spSnap, { execFileSync: () => (++snap === 1 ? " M a.js\0" : " M a.js\0?? b.js\0") }), {
      taskText: "x", cwd: repo.dir, timeoutMs: 5000,
      runner: { kind: "antigravity-cli", model: "m" },
      config: agConfig(exe.file, { isolationMaxFiles: 1, isolationOverLimit: "allow-none" }),
    })
    assert.equal(envSnap.code, "STRICT_READ_ONLY", "★ AG-20b：allow-none + partial ⇒ STRICT_READ_ONLY（实测 " + envSnap.code + "）")
  } finally { rmTmp(repo.dir); rmTmp(exe.dir) }
})

test("AG-21 非 Git 未超阈值仍真拷贝；恰好文件/字节上限也拷贝（>= 误判 ⇒ 红）", async () => {
  const proj = tempProject({ "a.txt": "12345", "b.txt": "67890" })
  const exe = fakeExe()
  try {
    const plan = await buildWorkspaceCopyPlan(proj, limitsOf(2, 10), {})
    assert.equal(plan.kind, "tree", "明确非 Git ⇒ 流式档")
    assert.ok(!plan.over, "恰好等于上限 ⇒ 不超限（>= 误判 ⇒ 红）")
    assert.equal(plan.files, 2)
    assert.equal(plan.bytes, 10)
    const ws = await openIsolatedWorkspace(proj, "copy", { config: agConfig(exe.file), isolationLimits: { maxFiles: 2 } })
    try {
      assert.notEqual(resolve(ws.cwd), resolve(proj), "未超阈值 ⇒ 真拷贝（一律降级 ⇒ 红）")
      assert.equal(ws.degraded, false)
      assert.equal(readFileSync(join(ws.cwd, "a.txt"), "utf8"), "12345")
    } finally { await ws.dispose() }
  } finally { rmTmp(proj); rmTmp(exe.dir) }
})

test("AG-21b 小源码 + 超大 node_modules/dist 排除树不遍历、不误降级（测量不套排除谓词 ⇒ 红）", async () => {
  const proj = tempProject({ "src/index.js": "x", "node_modules/dep/big.bin": "0".repeat(4096), "dist/big.bin": "0".repeat(4096), "build/x": "y" })
  const exe = fakeExe()
  try {
    const plan = await buildWorkspaceCopyPlan(proj, limitsOf(2, 1024), {})
    assert.ok(!plan.over, "排除树不得把真实源码压成超限（测量不套排除谓词 ⇒ 红）：" + JSON.stringify(plan).slice(0, 200))
    assert.equal(plan.files, 1, "只数未排除的普通文件")
    assert.equal(plan.bytes, 1)
    const ws = await openIsolatedWorkspace(proj, "copy", { config: agConfig(exe.file) })
    try {
      assert.equal(existsSync(join(ws.cwd, "src", "index.js")), true, "源码必须在副本里")
      assert.equal(existsSync(join(ws.cwd, "node_modules")), false)
      assert.equal(existsSync(join(ws.cwd, "dist")), false)
      assert.equal(existsSync(join(ws.cwd, "build")), false)
    } finally { await ws.dispose() }
  } finally { rmTmp(proj); rmTmp(exe.dir) }
})

test("AG-21c 文件很少但字节 +1 超限 ⇒ over；文件数 +1 同理（只判一种阈值 ⇒ 红）", async () => {
  const proj = tempProject({ "a.txt": "12345", "b.txt": "67890" })
  try {
    const overBytes = await buildWorkspaceCopyPlan(proj, limitsOf(2, 9), {})
    assert.ok(overBytes.over, "字节 +1 ⇒ over")
    assert.equal(overBytes.over.dimension, "bytes")
    const overFiles = await buildWorkspaceCopyPlan(proj, limitsOf(1), {})
    assert.ok(overFiles.over, "文件数 +1 ⇒ over")
    assert.equal(overFiles.over.dimension, "files")
  } finally { rmTmp(proj) }
})

test("AG-21d 内部安全链接目标在清单才保留；外部/断链跳过；测量从不跟随（stat 跟随链接 ⇒ 红）", async () => {
  // ① 清单档的链接裁决（假 git + 假 fs：Windows 上跑得动，且能精确构造三种形态）
  const cwd = mkTmp("thincoder-cs-link-")
  try {
    const fakeGit = (args) => {
      if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return { ok: true, stdout: cwd + "\n" }
      if (args[0] === "rev-parse" && args[1] === "--show-prefix") return { ok: true, stdout: "" }
      if (args[0] === "ls-files") return { ok: true, stdout: "a.txt\u0000link-inside\u0000link-outside\u0000link-missing\u0000submodule\u0000" }
      return { ok: false, error: "unexpected git call: " + args.join(" ") }
    }
    const fakeFs = {
      lstat: async (p) => {
        const base = p.split(/[\\/]/).pop()
        if (base === "a.txt") return { isSymbolicLink: () => false, isFile: () => true, size: 5 }
        // ★ 修复轮 🔴#3①：子模块 gitlink = 目录（isDirectory 为真、isFile 为假），不是符号链接。
        if (base === "submodule") return { isSymbolicLink: () => false, isFile: () => false, isDirectory: () => true, size: 0 }
        return { isSymbolicLink: () => true, isFile: () => false, size: 0 }
      },
      readlink: async (p) => {
        const base = p.split(/[\\/]/).pop()
        if (base === "link-inside") return "a.txt"
        if (base === "link-outside") return "../escape.txt"
        return "gone.txt"
      },
    }
    const plan = await buildWorkspaceCopyPlan(cwd, limitsOf(100), { git: fakeGit, fs: fakeFs })
    assert.equal(plan.kind, "manifest")
    assert.deepEqual(plan.links.map((l) => l.rel), ["link-inside"], "★ AG-21d：内部且目标在清单 ⇒ 保留")
    assert.deepEqual(plan.skippedLinks.slice().sort(), ["link-missing", "link-outside"],
      "★ AG-21d：外部目标 / 目标不在清单 ⇒ 跳过（原样保留 ⇒ 写穿透面）")
    assert.equal(plan.files, 1, "链接不计入普通文件数")
    assert.equal(plan.skippedGitlinks, 1, "★ 修复轮 🔴#3①：子模块 gitlink 计入 skippedGitlinks（误记 skippedLinks ⇒ 红）")
    assert.ok(!plan.skippedLinks.includes("submodule"), "gitlink 不得被当成符号链接")
  } finally { rmTmp(cwd) }
  // ② 测量从不跟随链接：真实 junction 指向工作区外的 3 个文件 ⇒ 计量与副本都不含它们
  const proj = tempProject({ "keep.txt": "k" })
  const outside = mkTmp("thincoder-cs-out-")
  try {
    writeFileSync(join(outside, "x1.txt"), "1")
    writeFileSync(join(outside, "x2.txt"), "2")
    writeFileSync(join(outside, "x3.txt"), "3")
    symlinkSync(outside, join(proj, "link-out"), process.platform === "win32" ? "junction" : "dir")
    const plan = await buildWorkspaceCopyPlan(proj, limitsOf(100), {})
    assert.equal(plan.kind, "tree")
    assert.equal(plan.files, 1, "★ AG-21d：测量不得跟随链接（stat 跟随 ⇒ 计到 4 个文件 ⇒ 红）")
    const ws = await openIsolatedWorkspace(proj, "copy", { config: agConfig(fakeExe().file) })
    try {
      assert.equal(existsSync(join(ws.cwd, "link-out")), false, "指向工作区外的链接不得进副本")
      assert.ok(ws.skippedLinks.length >= 1, "跳过必须可见")
    } finally { await ws.dispose() }
  } finally { rmTmp(proj); rmTmp(outside) }
})

test("AG-21e Git 副本集 = 清单经既定规则过滤后的精确集合（force-added dist 在 / ignored 哨兵不在 / 未提交与非忽略未跟踪在）", async () => {
  const repo = makeGitRepo({ ".gitignore": "ignored-dir/\ndist/\n", "a.js": "committed\n" })
  try {
    mkdirSync(join(repo.dir, "dist"))
    writeFileSync(join(repo.dir, "dist", "tracked.js"), "d\n")
    repo.git(["add", "-f", "dist/tracked.js"])
    repo.git(["commit", "-q", "-m", "force dist"])
    mkdirSync(join(repo.dir, "ignored-dir"))
    writeFileSync(join(repo.dir, "ignored-dir", "secret.txt"), "SECRET\n")
    // ★ 修复轮 🔴#1：**tracked 的 node_modules 深层文件**必须被基础设施排除剔除（旧实现只比末段名
    //   ⇒ 清单档里 node_modules/a/b.js 的末段是 b.js，排除表完全不生效）。
    mkdirSync(join(repo.dir, "node_modules", "dep"), { recursive: true })
    writeFileSync(join(repo.dir, "node_modules", "dep", "index.js"), "dep\n")
    repo.git(["add", "-f", "node_modules/dep/index.js"])
    repo.git(["commit", "-q", "-m", "force-add nested node_modules"])
    writeFileSync(join(repo.dir, "untracked.js"), "u\n")
    writeFileSync(join(repo.dir, "a.js"), "dirty\n")
    const plan = await buildWorkspaceCopyPlan(repo.dir, limitsOf(50000), {})
    assert.equal(plan.kind, "manifest")
    assert.ok(!plan.entries.some((p) => p.startsWith("node_modules/")),
      "★ 修复轮 🔴#1：tracked 的 node_modules 深层路径必须被排除（只比末段 ⇒ 拷进副本 ⇒ 红）："
        + JSON.stringify(plan.entries))
    assert.equal(plan.manifestPaths - plan.paths >= 1, true, "清单过滤必须留下可审计的剔除计数")
    assert.ok(plan.entries.includes("dist/tracked.js"), "★ AG-21e：force-added 的 tracked dist 必须在（按名字删 ⇒ 红）")
    assert.ok(plan.entries.includes("untracked.js"), "非忽略未跟踪在")
    assert.ok(plan.entries.includes("a.js"), "tracked 在")
    assert.ok(!plan.entries.some((p) => p.startsWith("ignored-dir/")), "★ AG-21e：ignored 哨兵不在（改回整树 ⇒ 红）")
    const ws = await openIsolatedWorkspace(repo.dir, "copy", { config: { antigravityCli: {} } })
    try {
      const copied = []
      const walk = (d, rel) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p, rel + e.name + "/"); else copied.push(rel + e.name) } }
      walk(ws.cwd, "")
      assert.deepEqual(copied.sort(), plan.entries.slice().sort(), "★ AG-21e：副本集必须 == 清单过滤后的精确集合（实测 " + JSON.stringify(copied.sort()) + "）")
    } finally { await ws.dispose() }
  } finally { rmTmp(repo.dir) }
})

test("AG-22 非 Git 根 build/dist 排除；src/build、packages/out 与根 out 保留（任意深度一刀切 / 仍默认排 out ⇒ 红）", async () => {
  const proj = tempProject({
    "build/a.txt": "a", "dist/b.txt": "b", "src/build/c.txt": "c", "packages/out/d.txt": "d",
    "out/e.txt": "e", "coverage/f.txt": "f", "ci-out/g.txt": "g", ".next/h.txt": "h", ".nuxt/i.txt": "i", ".turbo/j.txt": "j",
    "keep.txt": "k",
  })
  try {
    const ws = await openIsolatedWorkspace(proj, "copy", { config: { antigravityCli: {} } })
    try {
      assert.equal(existsSync(join(ws.cwd, "build")), false, "★ AG-22：根 build 排除")
      assert.equal(existsSync(join(ws.cwd, "dist")), false, "★ AG-22：根 dist 排除")
      assert.equal(existsSync(join(ws.cwd, "src", "build", "c.txt")), true, "src/build 保留（任意深度一刀切 ⇒ 红）")
      assert.equal(existsSync(join(ws.cwd, "packages", "out", "d.txt")), true, "packages/out 保留")
      assert.equal(existsSync(join(ws.cwd, "out", "e.txt")), true, "★ AG-22：根 out 保留（仍默认排 out ⇒ 红）")
      for (const n of ["coverage", "ci-out", ".next", ".nuxt", ".turbo"]) {
        assert.equal(existsSync(join(ws.cwd, n)), false, "任意深度高置信产物必须排除：" + n)
      }
      assert.equal(existsSync(join(ws.cwd, "keep.txt")), true)
    } finally { await ws.dispose() }
  } finally { rmTmp(proj) }
})

test("AG-22b Windows 根 Dist 与 dist 同判；POSIX 大小写规则不变（全平台大小写敏感 ⇒ 红）", () => {
  const proj = mkTmp("thincoder-cs-case-")
  try {
    assert.equal(shouldCopySource(proj, join(proj, "Dist"), { kind: "tree", osPlatform: "win32" }), false, "★ AG-22b：Windows 上 Dist 与 dist 同判")
    assert.equal(shouldCopySource(proj, join(proj, "BUILD"), { kind: "tree", osPlatform: "win32" }), false, "Windows 上 BUILD 也排除")
    assert.equal(shouldCopySource(proj, join(proj, "Dist"), { kind: "tree", osPlatform: "linux" }), true, "POSIX 精确比较（大小写敏感 ⇒ Dist 保留）")
    assert.equal(shouldCopySource(proj, join(proj, "dist"), { kind: "tree", osPlatform: "linux" }), false, "POSIX 上小写 dist 仍排除")
    assert.equal(shouldCopySource(proj, join(proj, "Sub", "Dist"), { kind: "tree", osPlatform: "win32" }), true, "build/dist 只按根判（子目录同名保留）")
  } finally { rmTmp(proj) }
})

test("AG-23 假 fs 的大量空目录 / 单目录大量条目 / 永不返回的 read / abort：操作与墙钟有界，cp 与任务子进程零调用", async () => {
  // ① 大量空目录（只数文件 ⇒ 会绕过；work 上界必须拦住）
  const dirs = mkTmp("thincoder-cs-dirs-")
  try {
    for (let i = 0; i < 300; i++) mkdirSync(join(dirs, "d" + i))
    const plan = await buildWorkspaceCopyPlan(dirs, limitsOf(50), {})
    assert.ok(plan.over, "★ AG-23：300 个空目录必须触发 work 上界（只数文件 ⇒ 不触发 ⇒ 红）")
    assert.equal(plan.over.dimension, "work")
  } finally { rmTmp(dirs) }
  // ② 单目录大量条目
  const many = mkTmp("thincoder-cs-many-")
  try {
    for (let i = 0; i < 300; i++) writeFileSync(join(many, "f" + i + ".txt"), "x")
    const plan = await buildWorkspaceCopyPlan(many, limitsOf(10), {})
    assert.ok(plan.over, "单目录 300 文件 ⇒ files 上界")
    assert.equal(plan.over.dimension, "files")
  } finally { rmTmp(many) }
  // ③ 永不返回的 read + 固定预算 ⇒ 墙钟有界（over=deadline），且 cp 零调用
  const stuck = mkTmp("thincoder-cs-stuck-")
  let cpCalls = 0
  try {
    const fakeFs = {
      opendir: async () => ({ read: () => new Promise(() => {}), close: async () => {} }),
      lstat: async () => { throw new Error("should not be reached") },
    }
    const notRepoGit = () => ({ ok: false, code: "ERROR", error: "not a git repository" })
    const t0 = Date.now()
    const plan = await buildWorkspaceCopyPlan(stuck, limitsOf(100), { git: notRepoGit, fs: fakeFs, deadline: t0 + 50 })
    assert.ok(Date.now() - t0 < 3000, "★ AG-23：deadline 必须真的截断（实测 " + (Date.now() - t0) + "ms）")
    assert.ok(plan.over && plan.over.dimension === "deadline", "超时 ⇒ over=deadline（实测 " + JSON.stringify(plan.over) + "）")
    const keep = mkTmp("thincoder-cs-keep-")
    try {
      const proj = tempProject({ "a.txt": "1" })
      try {
        await assert.rejects(
          () => openIsolatedWorkspace(proj, "copy", {
            config: { antigravityCli: {} },
            isolationLimits: { maxFiles: 1 },
            deadline: Date.now() + 50,
            // ★ 2026-12-13 去抖（本用例在跑量下三次红）：原夹具走真实 fs + 50ms 预算，1 文件的小目录
            //   常在 50ms 内测完 ⇒ 不触发 deadline ⇒ 期望的 reject 落空（结果取决于机器快慢）。
            //   现在注入**永不返回**的 opendir（与 ③ 第一段同一形态）⇒ deadline 必定触发，确定性 fail-closed。
            isolationFs: {
              opendir: async () => ({ read: () => new Promise(() => {}), close: async () => {} }),
              lstat: async () => { throw new Error("should not be reached") },
              mkdtemp: async () => keep, cp: async () => { cpCalls += 1 }, rm: async () => {},
            },
          }),
          (e) => e && e.code === "WORKSPACE_ISOLATION_UNAVAILABLE",
          "deadline 超限（默认 fail）⇒ fail-closed",
        )
        assert.equal(cpCalls, 0, "★ AG-23：准入失败 ⇒ cp 零调用（先拷贝再判 ⇒ 红）")
      } finally { rmTmp(proj) }
    } finally { rmTmp(keep) }
  } finally { rmTmp(stuck) }
  // ④ abort ⇒ ABORTED，零拷贝/零子进程
  const ab = mkTmp("thincoder-cs-abort-")
  try {
    writeFileSync(join(ab, "a.txt"), "1")
    const ac = new AbortController()
    ac.abort()
    const iso = { mkdtemp: async () => { throw new Error("不得建副本") }, cp: async () => { cpCalls += 1 }, rm: async () => {} }
    await assert.rejects(
      () => openIsolatedWorkspace(ab, "copy", { config: { antigravityCli: {} }, signal: ac.signal, isolationFs: iso }),
      (e) => e && e.code === "ABORTED",
      "★ AG-23：已取消 ⇒ ABORTED（不早退 ⇒ 先拷贝 ⇒ 红）",
    )
    assert.equal(cpCalls, 0)
  } finally { rmTmp(ab) }
})

test("AG-23b 测量后、拷贝中增长到超限 ⇒ 停止、清理半成品、执行 D4（只做预检、cp 无阈值 ⇒ 红）", async () => {
  const proj = tempProject({ "a.txt": "1", "b.txt": "2" })
  const exe = fakeExe()
  const leftover = () => readdirSync(tmpdir()).filter((n) => n.startsWith("thincoder-antigravity-copy-"))
  try {
    const before = leftover().length
    const iso = {
      mkdtemp: async () => fsMkdtemp(join(tmpdir(), "thincoder-antigravity-copy-")),
      cp: async (src, dst, opts) => {
        writeFileSync(join(src, "grown.txt"), "g") // 模拟拷贝期源树增长（超出 maxFiles=2）
        return fsCp(src, dst, opts)
      },
      rm: async (p) => { await fsRm(p, { recursive: true, force: true }) },
    }
    await assert.rejects(
      () => openIsolatedWorkspace(proj, "copy", { config: agConfig(exe.file), isolationFs: iso, isolationLimits: { maxFiles: 2 } }),
      (e) => e && e.code === "WORKSPACE_ISOLATION_UNAVAILABLE" && /拷贝期超限/.test(String(e.message)),
      "★ AG-23b：拷贝期超限 ⇒ fail-closed（cp 无阈值 ⇒ 不触发 ⇒ 红）",
    )
    assert.equal(leftover().length, before, "★ AG-23b：半成品必须清理（残留 ⇒ 磁盘泄漏）")
    // allow-none 才降级（同一超限读数）
    rmSync(join(proj, "grown.txt"), { force: true })
    const ws = await openIsolatedWorkspace(proj, "copy", {
      config: agConfig(exe.file), isolationFs: iso,
      isolationLimits: { maxFiles: 2, overLimit: "allow-none" },
      // 先让计划超限（不进入拷贝）：maxFiles=1 时 2 个文件已超 ⇒ 显式降级
    })
    assert.equal(ws.degraded, true, "allow-none ⇒ 降级（默认 fail ⇒ 红）")
    assert.equal(ws.autoDegraded, true)
    assert.equal(resolve(ws.cwd), resolve(proj), "降级后在真实工作区跑")
    await ws.dispose()
  } finally { rmTmp(proj); rmTmp(exe.dir) }
})

test("AG-27 自定义 [dist] 替代默认产物表；[] 无产物排除；基础设施三项始终排除（追加默认 / 空数组恢复默认 ⇒ 红）", () => {
  const proj = mkTmp("thincoder-cs-excl-")
  try {
    // ① 自定义 [dist]：dist 排、build 不排（整体替代，不是追加）
    const custom = { kind: "tree", excludes: ["dist"] }
    assert.equal(shouldCopySource(proj, join(proj, "dist"), custom), false, "自定义 dist 排除")
    assert.equal(shouldCopySource(proj, join(proj, "build"), custom), true, "★ AG-27：自定义表**替代**默认（追加默认 ⇒ 红）")
    assert.equal(shouldCopySource(proj, join(proj, "coverage"), custom), true, "默认任意深度表也被替代")
    for (const n of ANTIGRAVITY_ISOLATION_INFRA_EXCLUDES) {
      assert.equal(shouldCopySource(proj, join(proj, n), custom), false, "★ AG-27：基础设施始终排除：" + n)
      assert.equal(shouldCopySource(proj, join(proj, "x", n), { kind: "tree", excludes: [] }), false, "基础设施任意深度：" + n)
    }
    // ② [] = 无产物排除（空数组不得恢复默认表）
    assert.equal(shouldCopySource(proj, join(proj, "dist"), { kind: "tree", excludes: [] }), true, "★ AG-27：[] ⇒ 无产物排除（恢复默认 ⇒ 红）")
    assert.equal(shouldCopySource(proj, join(proj, "build"), { kind: "tree", excludes: [] }), true)
    assert.equal(shouldCopySource(proj, join(proj, "coverage"), { kind: "tree", excludes: [] }), true)
    // ③ 运行时/合并面消费同一份 Set
    const g = resolveAntigravityCliGlobals({ antigravityCli: { isolationExcludes: ["dist"] } }).globals
    assert.deepEqual(resolveIsolationLimits(g).excludes, ["dist"], "运行时把自定义表带进准入阈值")
    const merged = mergeGlobalConfig({}, { antigravityCli: { isolationExcludes: [] } })
    assert.deepEqual(merged.antigravityCli.isolationExcludes, [], "合并白名单必须透传 []（能被静默丢掉 ⇒ 默认表复活 ⇒ 红）")
  } finally { rmTmp(proj) }
})

test("AG-28 根不可读 unknown / 子目录或 lstat 失败 partial；默认 fail，allow-none 才降级，绝不按 0 通过", async () => {
  // ① 根不可读 ⇒ unknown（不是「0 文件 = 通过」）
  const missing = join(tmpdir(), "thincoder-cs-missing-" + randomUUID())
  const notRepoGit = () => ({ ok: false, code: "ERROR", error: "not a git repository" })
  const planRoot = await buildWorkspaceCopyPlan(missing, limitsOf(100), { git: notRepoGit })
  assert.equal(planRoot.kind, "tree")
  assert.equal(planRoot.unknown, true, "★ AG-28：根不可读 ⇒ unknown（按 0 通过 ⇒ 红）")
  // ② 子目录不可读 ⇒ partial
  const cwd = mkTmp("thincoder-cs-part-")
  try {
    const fakeFs = {
      opendir: async (p) => {
        if (p === cwd) {
          let used = false
          return {
            read: async () => {
              if (used) return null
              used = true
              return { name: "sub", isDirectory: () => true, isSymbolicLink: () => false }
            },
            close: async () => {},
          }
        }
        const e = new Error("EACCES: permission denied"); e.code = "EACCES"; throw e
      },
    }
    const planSub = await buildWorkspaceCopyPlan(cwd, limitsOf(100), { git: notRepoGit, fs: fakeFs })
    assert.equal(planSub.partial, true, "★ AG-28：子目录读失败 ⇒ partial（按 0 通过 ⇒ 红）")
    // ③ 默认 fail：partial ⇒ fail-closed，零 cp/零子进程（注：open/只读入口把注入面的 opendir 一起用，
    //    所以假 fs 必须放在 isolationFs 上——这是唯一缝）
    let cpCalls = 0
    const iso = { ...fakeFs, mkdtemp: async () => mkTmp("thincoder-cs-iso-"), cp: async () => { cpCalls += 1 }, rm: async () => {} }
    const sp = makeSpawn(() => ({}))
    // 注入面在 **deps**（只读入口把它连同 config/signal 一起转给准入面）
    const env = await runReadOnlyAntigravityTask(agDeps(sp, { isolationFs: iso, isolationLimits: { maxFiles: 100 } }), {
      taskText: "x", cwd, timeoutMs: 5000, runner: { kind: "antigravity-cli" },
      config: agConfig(fakeExe().file),
    })
    assert.equal(env.code, "WORKSPACE_ISOLATION_UNAVAILABLE", "★ AG-28：partial + 默认 fail ⇒ 拒绝")
    assert.equal(cpCalls, 0, "partial ⇒ 零 cp")
    assert.equal(sp.calls.length, 0, "partial ⇒ 零任务子进程")
    // ④ allow-none 才降级
    const ws = await openIsolatedWorkspace(cwd, "copy", {
      config: agConfig(fakeExe().file, { isolationOverLimit: "allow-none" }),
      isolationFs: iso,
      isolationLimits: { maxFiles: 100 },
    })
    assert.equal(ws.autoDegraded, true, "allow-none ⇒ 降级（默认 fail ⇒ 红）")
    assert.equal(resolve(ws.cwd), resolve(cwd))
    await ws.dispose()
  } finally { rmTmp(cwd) }
})

test("AG-33 任务正文与诊断都列 Git ignored / 自定义 / 默认排除及有界计数；副本缺路径不被冒充已评审", async () => {
  const exe = fakeExe()
  const repo = makeGitRepo({ ".gitignore": "ignored-dir/\n", "a.js": "a\n" })
  try {
    mkdirSync(join(repo.dir, "ignored-dir"))
    writeFileSync(join(repo.dir, "ignored-dir", "secret.txt"), "SECRET\n")
    _resetAntigravityCachesForTests()
    const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("review body") })
    const env = await runReadOnlyAntigravityTask(agDeps(sp), {
      taskText: "review task", cwd: repo.dir, timeoutMs: 5000, idleTimeoutMs: 0,
      runner: { kind: "antigravity-cli", model: "m" },
      config: agConfig(exe.file, { isolationExcludes: ["dist"] }),
    })
    assert.equal(env.code, "OK", "隔离副本里跑成功：" + String(env.diagnostics).slice(0, 200))
    const text = (taskCallOf(sp)?.stdinWrites ?? []).join("")
    assert.ok(text.includes("Git ignored"), "★ AG-33：正文必须点名 Git ignored 面：" + text.slice(0, 300))
    assert.ok(text.includes("自定义排除=dist"), "★ AG-33：正文必须列实际排除面：" + text.slice(0, 300))
    assert.ok(/files=\d+/.test(text) && /bytes=\d+/.test(text), "★ AG-33：正文必须有界计数")
    assert.ok(text.includes("不得声称已评审"), "★ AG-33：正文必须明说不得冒充已评审")
    assert.ok(String(env.diagnostics).includes("isolation-plan"), "★ AG-33：诊断必须有 isolation-plan 段")
    assert.ok(String(env.diagnostics).includes("ignored=excluded-by-gitignore"), "诊断必须列 ignored 面")
    assert.ok(String(env.diagnostics).includes("excluded=dist"), "诊断必须列自定义排除")
  } finally { rmTmp(repo.dir); rmTmp(exe.dir) }
})

test("AG-29 四新键 PUT 值域 / 运行时回落 / topAllowed 不扩 / Windows 去重（三处白名单漂移 ⇒ 红）", () => {
  // ① PUT 接受合法值并落 sanitized
  const legal = { isolationMaxFiles: 1000, isolationMaxBytes: 1048576, isolationExcludes: ["dist", "npm-cache"], isolationOverLimit: "allow-none" }
  const v = validateGlobalUserConfig({ antigravityCli: legal }, [])
  assert.equal(v.ok, true, JSON.stringify(v.errors))
  assert.deepEqual(v.sanitized.antigravityCli, legal, "四新键必须进 sanitized")
  // ② 非法值 ⇒ 400（值域来自 adapter 常量）
  const bads = [
    [{ isolationMaxFiles: 0 }, "isolationMaxFiles"],
    [{ isolationMaxFiles: 1000001 }, "isolationMaxFiles"],
    [{ isolationMaxBytes: 1024 }, "isolationMaxBytes"],
    [{ isolationMaxBytes: 10737418241 }, "isolationMaxBytes"],
    [{ isolationExcludes: ["a/b"] }, "isolationExcludes"],
    [{ isolationExcludes: [".."] }, "isolationExcludes"],
    [{ isolationExcludes: Array.from({ length: 33 }, (_, i) => "d" + i) }, "isolationExcludes"],
    [{ isolationOverLimit: "auto" }, "isolationOverLimit"],
  ]
  for (const [bad, key] of bads) {
    const r = validateGlobalUserConfig({ antigravityCli: bad }, [])
    assert.equal(r.ok, false, JSON.stringify(bad) + " 必须被拒")
    assert.ok(r.errors.some((e) => e.includes(key)), JSON.stringify(bad) + " 的错误必须点名 " + key + "：" + JSON.stringify(r.errors))
  }
  // ③ topAllowed 不扩（行为断言：把四键写在**顶层** ⇒ 400）
  for (const k of ["isolationMaxFiles", "isolationMaxBytes", "isolationExcludes", "isolationOverLimit"]) {
    const r = validateGlobalUserConfig({ [k]: 1 }, [])
    assert.equal(r.ok, false, "★ AG-29：" + k + " 不得进 topAllowed")
    assert.ok(r.errors.some((e) => e.includes("top-level")), JSON.stringify(r.errors))
  }
  // ④ 运行时回落 + warn（手编非法值不砖化）
  const g = resolveAntigravityCliGlobals({ antigravityCli: { isolationMaxFiles: 0, isolationMaxBytes: 1, isolationExcludes: ["a/b"], isolationOverLimit: "nope" } })
  assert.equal(g.globals.isolationMaxFiles, ANTIGRAVITY_ISOLATION_MAX_FILES_DEFAULT)
  assert.equal(g.globals.isolationMaxBytes, ANTIGRAVITY_ISOLATION_MAX_BYTES_DEFAULT)
  assert.equal(g.globals.isolationOverLimit, "fail", "非法策略回落 fail（安全默认）")
  assert.equal(g.globals.isolationExcludes, null, "非法排除表回落内置产物表")
  assert.ok(g.warnings.length >= 4, "四个非法值各自 warn（静默回落 ⇒ 红）：" + JSON.stringify(g.warnings))
  // ⑤ Windows 去重按平台大小写规则；POSIX 精确比较
  assert.deepEqual(normalizeIsolationExcludes(["Dist", "dist"], "win32").value, ["Dist"], "★ AG-29：Windows 去重 case-fold")
  assert.deepEqual(normalizeIsolationExcludes(["Dist", "dist"], "linux").value, ["Dist", "dist"], "POSIX 精确比较")
  // ⑥ 合并白名单透传（三处白名单同一份）
  const merged = mergeGlobalConfig({}, { antigravityCli: { isolationMaxFiles: 10, isolationMaxBytes: 2097152, isolationExcludes: [], isolationOverLimit: "allow-none" } })
  assert.equal(merged.antigravityCli.isolationMaxFiles, 10)
  assert.equal(merged.antigravityCli.isolationMaxBytes, 2097152)
  assert.deepEqual(merged.antigravityCli.isolationExcludes, [])
  assert.equal(merged.antigravityCli.isolationOverLimit, "allow-none")
  for (const k of ["isolationMaxFiles", "isolationMaxBytes", "isolationExcludes", "isolationOverLimit"]) {
    assert.ok(ANTIGRAVITY_CLI_FIELDS.includes(k), "运行时白名单必须含 " + k)
  }
})

test("AG-30 corrupt 先备份原始字节并回读一致再写；notes/backupPath 可见；missing 不备份", async () => {
  // 变异方向：无备份覆盖 / 备份内容不一致仍写 ⇒ 本腿红。
  const home = mkHome()
  try {
    const p = storePathOf(home)
    mkdirSync(dirname(p), { recursive: true })
    const corrupt = "{ this is not json"
    writeFileSync(p, corrupt, "utf8")
    const h = makeHandler(home)
    const r = await putCfg(h, { engCoderMaxTokens: 4096 })
    assert.equal(r.status, 200, "损坏文件：成功备份后按空层合并保存：" + JSON.stringify(r.payload))
    assert.equal(typeof r.payload.backupPath, "string", "★ AG-30：响应必须给 backupPath")
    assert.ok(existsSync(r.payload.backupPath), "备份文件必须真的存在")
    assert.equal(readFileSync(r.payload.backupPath, "utf8"), corrupt, "★ AG-30：备份必须是**原始字节**（内容不一致 ⇒ 红）")
    assert.ok((r.payload.notes ?? []).some((n) => n.includes("corrupt")), "损坏事实必须进 notes：" + JSON.stringify(r.payload.notes))
    assert.deepEqual(loadUserConfig(home), { engCoderMaxTokens: 4096 }, "保存后是合法配置（按空 user 层合并）")
    // missing ⇒ 不制造备份
    const home2 = mkHome()
    try {
      const h2 = makeHandler(home2)
      const r2 = await putCfg(h2, { engCoderMaxTokens: 8192 })
      assert.equal(r2.status, 200)
      assert.equal(r2.payload.backupPath, undefined, "★ AG-30：missing 不备份")
      const files = readdirSync(dirname(storePathOf(home2)))
      assert.equal(files.some((f) => f.includes(".bak-")), false, "missing ⇒ 无备份文件：" + JSON.stringify(files))
    } finally { rmHome(home2) }
  } finally { rmHome(home) }
})

test("AG-30b 不可读（I/O / 路径不可解析）⇒ 500、原字节不变、不覆盖（把 unreadable 当 corrupt ⇒ 红）", async () => {
  // ① 读失败（EISDIR）：把 config.json 造成目录 ⇒ unreadable ⇒ 500 零写入
  const home = mkHome()
  try {
    const p = storePathOf(home)
    mkdirSync(p, { recursive: true })
    const h = makeHandler(home)
    const r = await putCfg(h, { engCoderMaxTokens: 4096 })
    assert.equal(r.status, 500, "★ AG-30b：不可读 ⇒ 500（实测 " + r.status + "）")
    assert.equal(statSync(p).isDirectory(), true, "原路径不得被覆盖（变成文件 ⇒ 红）")
    assert.equal(readdirSync(p).length, 0, "零写入")
  } finally { rmHome(home) }
  // ② 路径不可解析 ⇒ unreadable ⇒ 500（不是按空配置覆盖）
  const deep = join(mkTmp("thincoder-cs-noho-"), "no", "profile", "here")
  try {
    const handler = makeApiHandler(fenceCtx(), {
      baseConfig: {}, sessionExists: () => false, agentOptionsOf: () => ({}), stateOf: () => ({}),
      settingsGet: () => null, cwdHint: () => deep, dshHomeOverride: undefined,
    })
    const r = await call(handler, "PUT", CONFIG_API_PREFIX + "/config", { config: { engCoderMaxTokens: 4096 } })
    assert.equal(r.status, 500, "★ AG-30b：路径不可解析 ⇒ 500（实测 " + r.status + "）：" + JSON.stringify(r.payload))
    assert.equal(existsSync(deep), false, "零写入（不得 mkdir 出 profile 根）")
  } finally { rmTmp(dirname(deep)) }
})

test("AG-31 现网 legacy 未知键存在时保存合法补丁成功，legacy 原样（全量二次校验 / 净化写盘 ⇒ 红）", async () => {
  const home = mkHome()
  try {
    const p = storePathOf(home)
    mkdirSync(dirname(p), { recursive: true })
    const legacy = { advisor: { round1: { provider: "acme", model: "m" } }, legacySection: { keep: [1, 2, 3] }, engCoderMaxTokens: 5 }
    writeFileSync(p, JSON.stringify({ version: 1, config: legacy }, null, 2) + "\n")
    const h = makeHandler(home)
    const r = await putCfg(h, { advisor: { round1: { effort: "high" } } })
    assert.equal(r.status, 200, "★ AG-31：legacy 键存在的现网文件必须仍可保存：" + JSON.stringify(r.payload))
    const disk = loadUserConfig(home)
    assert.deepEqual(disk.legacySection, legacy.legacySection, "★ AG-31：legacy 键原样保留（净化写盘 ⇒ 红）")
    assert.equal(disk.engCoderMaxTokens, 5)
    assert.equal(disk.advisor.round1.effort, "high")
    assert.equal(disk.advisor.round1.provider, "acme")
  } finally { rmHome(home) }
})

test("AG-32 原型输入被拒/忽略且 ({ }).polluted === undefined（直接 out[k]=v 无防御 ⇒ 红）", () => {
  const protoPatch = JSON.parse('{"__proto__":{"polluted":true},"ok":1}')
  const merged = mergeForSave({ keep: 1 }, protoPatch)
  assert.deepEqual(merged, { keep: 1, ok: 1 }, "★ AG-32：原型键必须被忽略（其余键照常合并）")
  assert.equal(({}).polluted, undefined, "★ AG-32：原型链不得被污染")
  assert.equal(Object.getPrototypeOf(merged), Object.prototype, "结果必须是普通对象")
  assert.equal(isPlainObject(protoPatch), true)
  const nested = JSON.parse('{"a":{"__proto__":{"x":1},"b":2}}')
  const m2 = mergeForSave({}, nested)
  assert.deepEqual(m2, { a: { b: 2 } }, "嵌套原型键同样忽略")
  assert.equal(({}).x, undefined)
})

test("AG-34 CLI runner 组发 {runner:\"dsh\",provider,model} ⇒ 文件里 runner 为 \"dsh\"（sanitizeGroup 丢弃 dsh ⇒ 红）", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ advisor: { round1: { runner: { kind: "codex-cli", model: "rm", sandbox: "read-only" } } } }, home), true)
    const h = makeHandler(home)
    const r = await putCfg(h, { advisor: { round1: { runner: "dsh", provider: "acme", model: "m" } } })
    assert.equal(r.status, 200, JSON.stringify(r.payload))
    const g1 = loadUserConfig(home).advisor.round1
    assert.equal(g1.runner, "dsh", "★ AG-34：runner 必须按设计档落成字面 \"dsh\"（被当缺省丢弃 ⇒ 永远切不回 ⇒ 红）")
    assert.equal(g1.provider, "acme")
    assert.equal(g1.model, "m")
    // 运行时/前端都能看到 dsh 覆盖（不是「存了但不生效」）
    assert.equal(mergeGlobalConfig({}, loadUserConfig(home)).advisor.round1.runner, "dsh",
      "运行时看到字面 dsh 覆盖（消费方经 normalizeRunnerValue 归一成 {kind:\"dsh\"}）")
  } finally { rmHome(home) }
})

test("AG-35 codex-cli → antigravity-cli 切换 ⇒ runner 对象整替（旧 kind 的 sandbox 不残留；递归合并 ⇒ 红）", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({
      advisor: { round1: { provider: "acme", model: "m", runner: { kind: "codex-cli", model: "rm", sandbox: "read-only", executable: "codex.cmd" } } },
    }, home), true)
    const h = makeHandler(home)
    const r = await putCfg(h, { advisor: { round1: { runner: { kind: "antigravity-cli", model: "am" } } } })
    assert.equal(r.status, 200, JSON.stringify(r.payload))
    const runner = loadUserConfig(home).advisor.round1.runner
    assert.deepEqual(runner, { kind: "antigravity-cli", model: "am" },
      "★ AG-35：runner 整替（递归合并会残留 sandbox/executable ⇒ 红）：" + JSON.stringify(runner))
  } finally { rmHome(home) }
})

test("AG-36 项目文档三键发 \"\" ⇒ 400；发 null ⇒ 删除且不入 effective（仍把空串当撤销 ⇒ 红）", async () => {
  const home = mkHome()
  try {
    assert.equal(saveUserConfig({ advisor: { standardsDoc: "docs/std.md", documentMapDoc: "docs/map.md" } }, home), true)
    const h = makeHandler(home)
    const bytes = readFileSync(storePathOf(home), "utf8")
    for (const k of ["standardsDoc", "documentMapDoc", "criteriaDoc"]) {
      const bad = await putCfg(h, { advisor: { [k]: "" } })
      assert.equal(bad.status, 400, "★ AG-36：" + k + " 发空串 ⇒ 400（实测 " + bad.status + "）")
      assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "400 ⇒ 盘字节不变")
    }
    const del = await putCfg(h, { advisor: { standardsDoc: null, documentMapDoc: null } })
    assert.equal(del.status, 200, JSON.stringify(del.payload))
    assert.equal("advisor" in loadUserConfig(home), false, "两键都删 ⇒ 空节被剪掉")
    const eff = (await getCfg(h)).payload.effective.advisor ?? {}
    assert.equal(eff.standardsDoc, undefined, "★ AG-36：删除后不得再出现在 effective")
    assert.equal(eff.documentMapDoc, undefined)
  } finally { rmHome(home) }
})

test("AG-37 ledger.copyTemplate 空/纯空白仍 400（本批不改该节；误改成 null 清空 ⇒ 红）", async () => {
  const home = mkHome()
  try {
    const legal = { mode: "off", docPaths: ["docs/a.md"], copyTemplate: "说人话" }
    assert.equal(saveUserConfig({ ledger: legal }, home), true)
    const h = makeHandler(home)
    const bytes = readFileSync(storePathOf(home), "utf8")
    for (const tpl of ["", "   "]) {
      const r = await putCfg(h, { ledger: { copyTemplate: tpl } })
      assert.equal(r.status, 400, "★ AG-37：copyTemplate=" + JSON.stringify(tpl) + " ⇒ 400（实测 " + r.status + "）")
      assert.ok((r.payload.errors ?? []).some((e) => e.includes("copyTemplate")), JSON.stringify(r.payload.errors))
      assert.equal(readFileSync(storePathOf(home), "utf8"), bytes, "400 ⇒ 盘字节不变")
    }
    // null 也不得被当成清空（ledger null 清空不在本批面）
    const nullR = await putCfg(h, { ledger: { copyTemplate: null } })
    assert.equal(nullR.status, 400, "★ AG-37：ledger 的 null 清空不在本批面（静默当 0 改动/清空 ⇒ 红）")
    assert.equal(readFileSync(storePathOf(home), "utf8"), bytes)
    // 合法值仍可保存
    const ok = await putCfg(h, { ledger: { copyTemplate: "换一句" } })
    assert.equal(ok.status, 200, JSON.stringify(ok.payload))
    assert.equal(loadUserConfig(home).ledger.copyTemplate, "换一句")
  } finally { rmHome(home) }
})