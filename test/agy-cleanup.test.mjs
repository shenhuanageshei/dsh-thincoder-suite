// agy-cleanup.test.mjs — 批 54「agy 收口四项 + 会话失败信封补全」的锚档（AG-13…AG-16）。
//
// 设计与证据出处：docs/2026-12-08-agy-cleanup-design.md
//   §八（锚 AG-13…AG-16 与各自的变异方向）· §十一·补（四处落点实测）。
//
// 零真实 agy：全部走 deps.spawn（假子进程）+ 假代理探活；唯一真实 I/O 是临时工程目录
// （FR-1 的隔离副本必须真的拷贝/删除才可验，且销毁面用注入的必失败 rm）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { cp, mkdtemp } from "node:fs/promises"

process.env.DSH_HOME = ""

import {
  runReadOnlyAntigravityTask, ANTIGRAVITY_READONLY_COPY_DESTROY_FAILED_MARK,
} from "../lib/antigravity-adapter.mjs"
import { settleFailureEnvelope } from "../lib/consult.mjs"

// ————————————— 夹具（与 test/antigravity-agy.test.mjs 同形：假子进程 / 假探活） —————————————

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mkTmp = (prefix) => mkdtempSync(join(tmpdir(), prefix))
const rmTmp = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* 已清理 */ } }
const PROXY = "http://127.0.0.1:18084"

/** 假子进程（记录 file / args；按 handler 返回的 spec 发事件后 close）。 */
function makeSpawn(handler) {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options }
    calls.push(rec)
    const child = new EventEmitter()
    child.pid = 2_200_000_000 + calls.length
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdin = { write() { }, end() { } }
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
const taskCallOf = (sp) => sp.calls.find((c) => c.args.includes("--input-format"))

function tempProject(files) {
  const dir = mkTmp("thincoder-agy54-proj-")
  for (const [rel, text] of Object.entries(files || {})) {
    const abs = join(dir, rel)
    mkdirSync(join(abs, ".."), { recursive: true })
    writeFileSync(abs, text)
  }
  return dir
}
function fakeExe() {
  const dir = mkTmp("thincoder-agy54-exe-")
  const file = join(dir, process.platform === "win32" ? "agy.exe" : "agy")
  writeFileSync(file, "")
  return { dir, file }
}

// ————————————— AG-13：清理失败进诊断前段（不判失败） —————————————

test("AG-13 注入必失败的 dispose ⇒ 结果仍 ok 且 diagnostics 前段含 copy-destroy-failed（只 console.warn ⇒ 红）", async () => {
  const cwd = tempProject({ "package.json": "{}" })
  const exe = fakeExe()
  const copyRoots = []
  const warns = []
  const origWarn = console.warn
  try {
    const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("selected 3 files") })
    // 真拷贝 + 真 mkdtemp，但 rm **必失败** ⇒ dispose 返回失败原因（调用侧必须接住）。
    const isolationFs = {
      cp,
      mkdtemp: async (prefix) => { const root = await mkdtemp(prefix); copyRoots.push(root); return root },
      rm: async () => { throw new Error("注入的 rm 必失败") },
    }
    console.warn = (...a) => { warns.push(a.join(" ")) }
    const env = await runReadOnlyAntigravityTask(
      { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, isolationFs },
      {
        config: { antigravityCli: { proxyUrl: PROXY, executable: exe.file } },
        cwd,
        taskText: "review the widget",
      },
    )
    assert.equal(env.ok, true, "清理失败不得把任务判失败（fail-open：副本残留可被启动清扫兜住）——实测 "
      + JSON.stringify({ code: env.code, diagnostics: String(env.diagnostics).slice(0, 300) }))
    assert.equal(env.code, "OK", "清理失败不改 code（只附加诊断）")
    assert.ok(String(env.diagnostics).startsWith(ANTIGRAVITY_READONLY_COPY_DESTROY_FAILED_MARK),
      "copy-destroy-failed 必须在诊断**固定前段**（预算截断切不掉）：" + String(env.diagnostics).slice(0, 300))
    assert.ok(String(env.diagnostics).includes("注入的 rm 必失败"), "诊断里必须带 dispose 返回的失败原因")
    // 不静默：日志面照旧保留（只 warn 是**不足**的，但也不能被删掉）。
    assert.ok(warns.some((w) => w.includes("隔离副本删除失败")), "清理失败仍须 console.warn（日志面不静默）")
  } finally {
    console.warn = origWarn
    for (const root of copyRoots) rmTmp(root)
    rmTmp(cwd)
    rmTmp(exe.dir)
  }
})
// ————————————— AG-14：只读入口配置源唯一 —————————————

test("AG-14 只读入口只认 config：{config, globals} 与只传 config 解析出同一个 executable（让 globals 覆盖 ⇒ 红）", async () => {
  const cwd = tempProject({ "package.json": "{}" })
  const exe = fakeExe()
  const warns = []
  const origWarn = console.warn
  try {
    const runOnce = async (extra) => {
      const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("ok text") })
      const env = await runReadOnlyAntigravityTask(
        { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy },
        {
          config: { antigravityCli: { proxyUrl: PROXY, executable: exe.file } },
          cwd,
          taskText: "review the widget",
          ...extra,
        },
      )
      return { env, call: taskCallOf(sp) }
    }
    console.warn = (...a) => { warns.push(a.join(" ")) }
    const configOnly = await runOnce({})
    // globals 故意与 config 相左（不可解析的 executable / 不可达代理 / isolation:none）：
    // 只读路径若仍消费它，第二次调用的 executable 与 isolation 都会漂。
    const withGlobals = await runOnce({
      globals: {
        executable: "definitely-not-agy-and-not-on-path-54",
        proxyUrl: "http://127.0.0.1:1",
        isolation: "none",
      },
    })
    assert.equal(configOnly.env.ok, true, "只传 config 必须成功（前置读数）：" + String(configOnly.env.diagnostics).slice(0, 200))
    assert.equal(withGlobals.env.ok, true, "globals 属于被忽略形态，不得影响结果：" + String(withGlobals.env.diagnostics).slice(0, 200))
    assert.equal(withGlobals.env.readOnlyDegraded, undefined, "globals 的 isolation:none 不得生效（否则该腿红）")
    assert.ok(configOnly.call && withGlobals.call, "两次调用都必须真的起任务子进程（否则本腿空转）")
    assert.deepEqual([configOnly.call.file, withGlobals.call.file], [exe.file, exe.file],
      "两次调用解析出的 executable 必须相同且 = config 的值（让 globals 覆盖 ⇒ 红）")
    assert.ok(warns.some((w) => w.includes("o.globals")),
      "忽略 o.globals 必须告警（不静默）：实测 " + JSON.stringify(warns.slice(0, 5)))
  } finally {
    console.warn = origWarn
    rmTmp(cwd)
    rmTmp(exe.dir)
  }
})
// ————————————— AG-15 / AG-15b：失败信封补工作区变更段 —————————————

test("AG-15 settle 前抛错：工作区有变化 ⇒ 失败信封含变更段；无变化（已算出的 null 读数）⇒ 不含（删掉该段 ⇒ 红）", () => {
  const home = mkTmp("thincoder-agy54-home-")
  try {
    const deps = { dshHome: home, agent: { session: { id: "agy54-15", header: { cwd: home } } } }
    const changed = "[workspace change] 会诊期间工作区有改动：新增 1 个 · 会诊前已脏且再次变化 0 个\n  新增：\n  A  lib/a.js"
    const s1 = { id: 91, workspaceChange: changed }
    const out1 = settleFailureEnvelope(s1, new Error("compose threw"), deps)
    assert.ok(out1.includes("failed — settle path threw before a digest could be composed: compose threw"),
      "失败正文必须保留（不得被变更段替换）：" + out1.slice(0, 200))
    assert.ok(out1.includes(changed.trim()), "有变化 ⇒ 失败信封必须含**同格式**变更段（删掉该段 ⇒ 红）")
    assert.equal(s1.digest, out1, "信封正文即 session.digest（单一正文来源）")
    // 已结算的「无变化」读数（workspaceChangeSegment 返回 null）⇒ 不出段（与成功面同口径）。
    const s2 = { id: 92, workspaceChange: null }
    const out2 = settleFailureEnvelope(s2, new Error("compose threw again"), deps)
    assert.ok(!out2.includes("[workspace change]"),
      "无变化 ⇒ 失败信封**不含**变更段（AG-15 的另一半；恒加段 ⇒ 红）：" + out2.slice(0, 240))
  } finally { rmTmp(home) }
})

test("AG-15b 崩溃路径取不到 before 快照（或非 git）⇒ 写「无法检测」且永不抛、不现算快照（不新起子进程）", () => {
  const home = mkTmp("thincoder-agy54-home-")
  let snapshotExecCalls = 0
  try {
    const deps = {
      dshHome: home,
      // 若实现改成「崩溃路径现算快照」（设计 B5 已否决）⇒ 这里会被调用，下面的零调用断言转红。
      // ★ 评审 🔵#2：本腿夹具**没有 before 快照**且 home 为非 git 目录 ⇒ 走的是「③ 未写入 ⇒ 无法检测」
      //   分支，因此**零调用断言在这条路径上是结构性成立**的（而不是靠夹具恰好不触发）。
      //   它的红路径声明应当理解为：**一旦实现把快照现算搬进本函数**，这条断言会立刻转红。
      workspaceSnapshotOpts: { execFile: () => { snapshotExecCalls += 1; throw new Error("不应被调用") } },
      agent: { session: { id: "agy54-15b", header: { cwd: home } } },
    }
    // ① 未取到读数（崩溃在双读数之前）
    const s1 = { id: 93 }
    const out1 = settleFailureEnvelope(s1, new Error("boom before snapshot"), deps)
    assert.ok(out1.includes("[workspace change] 无法检测"),
      "未取到读数 ⇒ 必须如实写「无法检测」（留空 ⇒ 红）：" + out1.slice(0, 240))
    assert.ok(out1.includes("检测范围：本工作区 git 可见变更"), "段末必须附检测范围（与成功面同口径）")
    // ② 读数访问本身抛错 ⇒ 永不抛
    const s2 = { id: 94 }
    Object.defineProperty(s2, "workspaceChange", { get() { throw new Error("read exploded") } })
    let out2 = ""
    assert.doesNotThrow(() => { out2 = settleFailureEnvelope(s2, new Error("boom"), deps) })
    assert.ok(out2.includes("无法检测"), "读数异常也必须降级成「无法检测」而不是抛")
    // ③ 会话对象缺失 ⇒ 永不抛
    assert.doesNotThrow(() => settleFailureEnvelope(null, new Error("boom"), deps))
    assert.equal(snapshotExecCalls, 0, "失败信封不得现算工作区快照（不新起子进程；实测调用 " + snapshotExecCalls + " 次）")
  } finally { rmTmp(home) }
})
// ————————————— AG-16：注释改口（静态扫 lib/** + README.md） —————————————

test("AG-16 静态扫 lib/** + README.md：现存行为描述不含「只读 plan」；带 as-of 的历史叙述保留（改回旧注释 ⇒ 红）", () => {
  const pluginDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")
  const files = []
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, ent.name)
      if (ent.isDirectory()) walk(abs)
      else files.push(abs)
    }
  }
  walk(join(pluginDir, "lib"))
  files.push(join(pluginDir, "README.md"))
  assert.ok(files.length >= 20, "扫描面非空（0 个输入 ⇒ 本腿未测，判红）：实测 " + files.length + " 档")
  // 谓词 = 「只读 plan」的**现存行为描述**（含空格式变体）。带 as-of 的历史叙述用「曾走 --mode plan」
  // 措辞 ⇒ 不命中；本批不改史料。
  const STALE = /只读\s*plan|read-only\s+plan/i
  const hits = []
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split(/\r?\n/)
    lines.forEach((line, i) => {
      if (STALE.test(line)) hits.push(relative(pluginDir, f) + ":" + (i + 1) + ": " + line.trim().slice(0, 160))
    })
  }
  assert.deepEqual(hits, [], "现存行为描述不得再说「只读 plan」（实际已是隔离副本 + 写模式；改回旧注释 ⇒ 红）")
  // 谓词自证（律 3）：它必须能命中旧注释形态，否则上面的空集是恒真。
  assert.ok(STALE.test("// 批 49：antigravity CLI 行（只读 plan / 写默认；免 provider/model 成对）。"),
    "自证：谓词必须命中旧注释形态（恒不命中 ⇒ 本腿无效）")
  // as-of 历史叙述保留（本批只改行为描述，不重写史料）
  const advisor = readFileSync(join(pluginDir, "lib", "advisor.mjs"), "utf8")
  assert.ok(advisor.includes("批 49 曾走 --mode plan"), "带 as-of 的历史叙述必须保留（advisor.mjs 的批 49 记录）")
})
