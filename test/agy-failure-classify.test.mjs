// agy-failure-classify.test.mjs — 批 59「agy 失败面区分（账号验证 / 代理 / 其他）+ 验证链接透出」的锚档。
//
// 设计与证据出处：docs/2026-12-10-agy-account-eligibility-design.md
//   §四 D2（纯函数分类）/ D3（--log-file 生命周期与 URL 提取）· §六 伪代码与文案契约 · §八 锚表
//   AG-38…AG-43 · AG-45…AG-47。
//
// 零真实 agy：全部走 deps.spawn（假子进程）+ 假代理探活 + deps.logFs 注入面；
// 唯一真实 I/O 是临时工程目录与临时日志目录（日志生命周期**必须**真的落盘/删盘才可验）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

process.env.DSH_HOME = ""

import {
  runAntigravityTask, discoverAntigravityModels,
  ANTIGRAVITY_ERROR_CODES, ANTIGRAVITY_VALIDATION_URL_UNAVAILABLE,
  classifyAntigravityFailure, extractValidationUrl,
} from "../lib/antigravity-adapter.mjs"

// ————————————— 夹具（与 test/antigravity-agy.test.mjs 同形：假子进程 / 假探活） —————————————

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mkTmp = (prefix) => mkdtempSync(join(tmpdir(), prefix))
const rmTmp = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* 已清理 */ } }
const PROXY = "http://127.0.0.1:18086"

/** 假子进程（记录 file / args / options；handler 同步做副作用——日志写盘探针靠它）。 */
function makeSpawn(handler) {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options, stdinWrites: [] }
    calls.push(rec)
    const child = new EventEmitter()
    child.pid = 2_400_000_000 + calls.length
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
const taskCallOf = (sp) => sp.calls.find((c) => c.args.includes("--input-format"))
/** \`--log-file\` 的实参（缺失 ⇒ null）。 */
const logFileOf = (call) => {
  if (!call) return null
  const i = call.args.indexOf("--log-file")
  return i >= 0 && i + 1 < call.args.length ? call.args[i + 1] : null
}
const resultEvent = (status, extra) => JSON.stringify({ event: "result", status, ...(extra ?? {}) }) + "\n"

function fakeExe() {
  const dir = mkTmp("thincoder-agy59-exe-")
  const file = join(dir, process.platform === "win32" ? "agy.exe" : "agy")
  writeFileSync(file, "")
  return { dir, file }
}

const config = (exe, extra) => ({ antigravityCli: { proxyUrl: PROXY, executable: exe, ...(extra ?? {}) } })

const ACCOUNT_TEXT = "Verify your account to continue."
// 日志里的**转义形态**（JSON 的 \u0026）与提取后的**期望形态**（&）各一份。
const URL_1_RAW = "https://accounts.google.com/o/oauth2/auth?client_id=a\\u0026scope=one"
const URL_2_RAW = "https://accounts.google.com/o/oauth2/auth?client_id=b\\u0026scope=two"
const URL_1 = "https://accounts.google.com/o/oauth2/auth?client_id=a&scope=one"
const URL_2 = "https://accounts.google.com/o/oauth2/auth?client_id=b&scope=two"

// ————————————— AG-38：四类实态文本 ⇒ 账号码（纯函数） —————————————

test("AG-38 四类账号实态文本 ⇒ ACCOUNT_VALIDATION_REQUIRED（纯函数，零副作用）", () => {
  // 设计档 §八 AG-38 逐条：① VALIDATION_REQUIRED ② Verify your account ③ not eligible
  //（agy models 短句实态）④ validation_url。变异：回到 PROCESS_ERROR ⇒ 本腿红。
  for (const text of [
    'HTTP 403: {"reason": "VALIDATION_REQUIRED"}',
    "Verify your account to continue.",
    "not eligible",
    '{"validation_url": "https://accounts.google.com/x"}',
    "Eligibility check failed",
  ]) {
    const r = classifyAntigravityFailure(text)
    assert.equal(r.code, "ACCOUNT_VALIDATION_REQUIRED", "必须判账号码：" + JSON.stringify(text) + " → " + JSON.stringify(r))
    assert.equal(r.matched, "eligibility", "命中面必须是 eligibility：" + JSON.stringify(text))
  }
  // 反向（AG-41 的纯函数面）：非账号文本仍是 PROCESS_ERROR；空值不抛。
  for (const text of ["", null, undefined, "oops", "connection reset by peer"]) {
    assert.equal(classifyAntigravityFailure(text).code, "PROCESS_ERROR",
      "非账号文本必须 PROCESS_ERROR：" + JSON.stringify(text))
  }
  assert.equal(classifyAntigravityFailure("oops").matched, null, "未命中 ⇒ matched === null")
  // 码表登记（设计档 §九「历史信封兼容：新码加入 ANTIGRAVITY_ERROR_CODES」）。
  assert.ok(ANTIGRAVITY_ERROR_CODES.includes("ACCOUNT_VALIDATION_REQUIRED"),
    "新码必须在 ANTIGRAVITY_ERROR_CODES 里：" + JSON.stringify(ANTIGRAVITY_ERROR_CODES))
})

// ————————————— AG-42 / AG-39 / AG-43(失败态)：日志两链接取最后 + 反转义 + 三态删除 —————————————

test("AG-42/AG-39/AG-43 失败态：两处 validation_url 取最后一个并反转义；文案含「账号」不含「代理不通」；日志目录已删", async () => {
  const exe = fakeExe()
  const cwd = mkTmp("thincoder-agy59-proj-")
  const trace = {}
  try {
    const sp = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      if (!args.includes("--input-format")) return {}
      const logPath = logFileOf({ args })
      trace.logPath = logPath
      trace.dirExistedAtSpawn = logPath ? existsSync(dirname(logPath)) : false
      if (logPath) {
        // 假日志：两个 validation_url（JSON 里的 \u0026 转义形态），最后一条才是「最新一次失败」。
        // ★ 头部先垫 >256 KiB 填充 ⇒ 只读**末尾** 256 KiB 的实现才能看到这两个链接（读头部 / 全量
        //   读完再取最后一个虽也能过，但 D3-4 的**有界尾读**由这条夹具变成可观测）。
        writeFileSync(logPath, "x".repeat(300 * 1024) + "\n" + [
          '{"reason": "VALIDATION_REQUIRED", "validation_url": "' + URL_1_RAW + '"}',
          '{"reason": "VALIDATION_REQUIRED", "validation_url": "' + URL_2_RAW + '"}',
        ].join("\n") + "\n")
      }
      return {
        events: [
          { data: ACCOUNT_TEXT + "\n", stream: "stderr" },
          { data: resultEvent("ERROR", { error: ACCOUNT_TEXT }) },
        ],
      }
    })
    const env = await runAntigravityTask(
      { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    // —— 机制面 ——
    assert.equal(trace.dirExistedAtSpawn, true, "任务日志目录必须在 spawn **之前**就已创建（否则下面的删除断言是空转）")
    assert.equal(env.code, "ACCOUNT_VALIDATION_REQUIRED", "账号类失败必须用新码（回到 PROCESS_ERROR ⇒ 本腿红）：" + env.code)
    assert.equal(env.ok, false)
    // —— 提取面（AG-42）：最后一个 + \u0026 已反转义 ——
    assert.ok(String(env.userMessage).includes(URL_2),
      "必须取**最后一个** validation_url 且已反转义 \u0026（取第一个 / 不反转义 ⇒ 本腿红）：" + String(env.userMessage))
    assert.ok(!String(env.userMessage).includes(URL_1),
      "不得取第一个链接（取第一个 ⇒ 本腿红）：" + String(env.userMessage))
    assert.ok(String(env.userMessage).includes("&scope=two"), "反转义后必须是 &scope=two（未反转义 ⇒ 本腿红）：" + String(env.userMessage))
    // —— 文案面（AG-39）——
    assert.ok(String(env.userMessage).includes("账号"), "账号类文案必须含「账号」：" + String(env.userMessage))
    assert.ok(!String(env.userMessage).includes("代理不通"), "账号类文案不得混入「代理不通」：" + String(env.userMessage))
    // —— 诊断面（§六 契约表）——
    const diag = String(env.diagnostics)
    assert.ok(diag.includes("phase=eligibility"), "诊断必须带 phase=eligibility：" + diag)
    assert.ok(diag.includes("validation_url=" + URL_2),
      "诊断必须带提取到的 URL：" + diag)
    // —— 生命周期（AG-43 失败态）——
    assert.equal(existsSync(dirname(trace.logPath)), false, "结算后任务日志目录必须被删除（留档 ⇒ 本腿红）")
    assert.equal(existsSync(trace.logPath), false, "结算后日志文件必须被删除")
  } finally { rmTmp(cwd); rmTmp(exe.dir) }
})

// ————————————— AG-46 / AG-47：URL 缺失兜底 + 日志写盘失败仍判定 —————————————

test("AG-46 命中账号码但提取不到 URL ⇒ 兜底文案（含 agy usage --log-file，无空 URL 片段）", async () => {
  const exe = fakeExe()
  const cwd = mkTmp("thincoder-agy59-proj46-")
  try {
    const sp = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      if (!args.includes("--input-format")) return {}
      const logPath = logFileOf({ args })
      // 日志存在但**没有** validation_url（agy 换了日志格式的形态）。
      if (logPath) writeFileSync(logPath, '{"reason": "SOMETHING_ELSE"}\n')
      return { events: [{ data: ACCOUNT_TEXT + "\n", stream: "stderr" }, { data: resultEvent("ERROR", { error: ACCOUNT_TEXT }) }] }
    })
    const env = await runAntigravityTask(
      { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    assert.equal(env.code, "ACCOUNT_VALIDATION_REQUIRED", "提取不到 URL 仍必须是账号码：" + env.code)
    assert.ok(String(env.userMessage).includes("agy usage --log-file"),
      "兜底文案必须给出自查命令（AG-46）：" + String(env.userMessage))
    assert.ok(!String(env.userMessage).includes("undefined"), "不得拼接出 undefined：" + String(env.userMessage))
    assert.ok(!/validation_url=\s*$/m.test(String(env.userMessage)), "兜底文案不得出现空 URL 片段：" + String(env.userMessage))
    assert.ok(String(env.diagnostics).includes("validation_url=" + ANTIGRAVITY_VALIDATION_URL_UNAVAILABLE),
      "诊断必须写 validation_url=(unavailable)：" + env.diagnostics)
  } finally { rmTmp(cwd); rmTmp(exe.dir) }
})

test("AG-47 日志目录创建失败（假 fs 抛错）⇒ 不传 --log-file，判定仍成立（账号码 + unavailable）", async () => {
  const exe = fakeExe()
  const cwd = mkTmp("thincoder-agy59-proj47-")
  try {
    const sp = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      assert.ok(!args.includes("--log-file"), "日志目录建不出来时**不得**传 --log-file：" + JSON.stringify(args))
      return { events: [{ data: ACCOUNT_TEXT + "\n", stream: "stderr" }, { data: resultEvent("ERROR", { error: ACCOUNT_TEXT }) }] }
    })
    const env = await runAntigravityTask(
      {
        spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
        // 假 fs：mkdtemp 必抛（磁盘满 / 权限）——其余方法回落缺省（部分对象合并的注入纪律）。
        logFs: { mkdtemp: async () => { throw new Error("ENOSPC: no space left") } },
      },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    assert.equal(env.code, "ACCOUNT_VALIDATION_REQUIRED", "日志写盘失败不得放弃分类（AG-47）：" + env.code)
    assert.ok(String(env.diagnostics).includes("validation_url=" + ANTIGRAVITY_VALIDATION_URL_UNAVAILABLE),
      "取不到链接时必须写 (unavailable)：" + env.diagnostics)
    assert.ok(String(env.userMessage).includes("agy usage --log-file"), "兜底文案仍然可用：" + String(env.userMessage))
    assert.equal(taskCallOf(sp) !== null, true, "任务子进程仍必须真的起过（否则判定是空转）")
  } finally { rmTmp(cwd); rmTmp(exe.dir) }
})

// ————————————— AG-41：任意乱码 stderr ⇒ PROCESS_ERROR —————————————

test("AG-41 任意乱码 stderr ⇒ PROCESS_ERROR（不得全判账号）", async () => {
  const exe = fakeExe()
  const cwd = mkTmp("thincoder-agy59-proj41-")
  try {
    const sp = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      if (!args.includes("--input-format")) return {}
      return { events: [{ data: "oops garbage !!!\n", stream: "stderr" }, { data: resultEvent("ERROR", { error: "boom" }) }] }
    })
    const env = await runAntigravityTask(
      { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    assert.equal(env.code, "PROCESS_ERROR", "乱码 stderr 必须保持 PROCESS_ERROR（全判账号 ⇒ 本腿红）：" + env.code)
    assert.ok(!String(env.diagnostics).includes("validation_url="), "PROCESS_ERROR 路径不写 URL 段：" + env.diagnostics)
  } finally { rmTmp(cwd); rmTmp(exe.dir) }
})

// ————————————— AG-40：代理探活先行（账号分类不得吞掉代理失败） —————————————

test("AG-40 死端口代理 ⇒ PROXY_UNREACHABLE 且零子进程（账号文本在场也不得被分类吞掉）", async () => {
  const exe = fakeExe()
  const cwd = mkTmp("thincoder-agy59-proj40-")
  try {
    // 夹具本身会输出账号文本——若实现「先分类后探活」，本腿会拿到 ACCOUNT_VALIDATION_REQUIRED。
    const sp = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      return { events: [{ data: ACCOUNT_TEXT + "\n", stream: "stderr" }, { data: resultEvent("ERROR", { error: ACCOUNT_TEXT }) }] }
    })
    const env = await runAntigravityTask(
      { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: async () => ({ ok: false, error: "ECONNREFUSED" }) },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    assert.equal(env.code, "PROXY_UNREACHABLE", "代理不可达必须仍是 PROXY_UNREACHABLE（分类先行 ⇒ 本腿红）：" + env.code)
    assert.equal(sp.calls.length, 0, "代理探活失败 ⇒ 零子进程（含版本探测）：" + JSON.stringify(sp.calls.map((c) => c.args)))
  } finally { rmTmp(cwd); rmTmp(exe.dir) }
})

// ————————————— AG-45：agy models 探测路径同样分类（不带 URL） —————————————

test("AG-45 agy models 的账号类失败 ⇒ ACCOUNT_VALIDATION_REQUIRED + validation_url=(unavailable)", async () => {
  const exe = fakeExe()
  try {
    const sp = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      if (args.includes("models")) {
        return { events: [{ data: "not eligible\n", stream: "stderr" }], exitCode: 1 }
      }
      return {}
    })
    const d = await discoverAntigravityModels(
      { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} },
      { proxyUrl: PROXY, executable: exe.file, refresh: true },
    )
    assert.equal(d.ok, false, "失败不得判成功：" + JSON.stringify(d))
    assert.equal(d.code, "ACCOUNT_VALIDATION_REQUIRED", "models 路径必须用同一账号码（不分类 ⇒ 本腿红）：" + d.code)
    assert.ok(String(d.error).includes("validation_url=" + ANTIGRAVITY_VALIDATION_URL_UNAVAILABLE),
      "models 探测不传 --log-file ⇒ 诊断写 (unavailable)：" + String(d.error))
    const modelsCall = sp.calls.find((c) => c.args.includes("models"))
    assert.ok(modelsCall && !modelsCall.args.includes("--log-file"), "models 探测不传 --log-file")
  } finally { rmTmp(exe.dir) }
})

// ————————————— AG-43（成功态 / 异常态）：日志目录三态都删 —————————————

test("AG-43 成功态与异常态：任务日志目录同样被删除", async () => {
  const exe = fakeExe()
  const cwd = mkTmp("thincoder-agy59-proj43-")
  const trace = { success: {}, boom: {} }
  try {
    // ① 成功态
    const spOk = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      if (!args.includes("--input-format")) return {}
      const logPath = logFileOf({ args })
      trace.success.logPath = logPath
      trace.success.dirExisted = logPath ? existsSync(dirname(logPath)) : false
      if (logPath) writeFileSync(logPath, "noise\n")
      return { events: [{ data: resultEvent("SUCCESS", { response: "done" }) }] }
    })
    const okEnv = await runAntigravityTask(
      { spawn: spOk.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    assert.equal(okEnv.code, "OK", "成功态夹具必须真的成功：" + okEnv.code + " " + okEnv.diagnostics)
    assert.equal(trace.success.dirExisted, true, "成功态：日志目录必须在 spawn 前已创建（删除断言非空转）")
    assert.equal(existsSync(dirname(trace.success.logPath)), false, "成功态也必须删日志目录（AG-43）：" + trace.success.logPath)

    // ② 异常态（spawn 同步抛错 ⇒ RUNNER_UNAVAILABLE 兜底路径）
    const spBoom = makeSpawn((args) => {
      const ver = versionOk(args)
      if (ver) return ver
      trace.boom.logPath = logFileOf({ args })
      trace.boom.dirExisted = trace.boom.logPath ? existsSync(dirname(trace.boom.logPath)) : false
      throw new Error("spawn exploded")
    })
    const boomEnv = await runAntigravityTask(
      { spawn: spBoom.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy },
      { taskText: "x", cwd, mode: "write", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: config(exe.file) },
    )
    assert.equal(boomEnv.code, "RUNNER_UNAVAILABLE", "spawn 抛错必须走既有兜底码：" + boomEnv.code)
    assert.equal(trace.boom.dirExisted, true, "异常态：日志目录必须在 spawn 前已创建（删除断言非空转）")
    assert.equal(existsSync(dirname(trace.boom.logPath)), false, "异常态也必须删日志目录（AG-43）：" + trace.boom.logPath)
  } finally { rmTmp(cwd); rmTmp(exe.dir) }
})

// ————————————— 纯函数：extractValidationUrl 的边界（AG-42 的下半） —————————————

test("AG-42b extractValidationUrl：无 URL ⇒ null；多个 ⇒ 最后一个；\\u0026 反转义", () => {
  assert.equal(extractValidationUrl(""), null, "空文本 ⇒ null")
  assert.equal(extractValidationUrl("no url here"), null, "无 URL ⇒ null")
  assert.equal(extractValidationUrl('"validation_url": "https://a/one"'), "https://a/one", "单条原样返回")
  const two = '"validation_url": "https://a/one"\n"validation_url": "https://a/two\\u0026x=1"'
  assert.equal(extractValidationUrl(two), "https://a/two&x=1", "多个 ⇒ 最后一个且 \\u0026 已反转义")
})
