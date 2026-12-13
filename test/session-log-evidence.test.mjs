// test/session-log-evidence.test.mjs — 批 65（docs/2026-12-13-sqlite-evidence-design.md：§八 防偏离）
//
// 三条正控 + 一条不抛 + 一条零依赖 + **两条负向断言**（§八「负向断言」逐字要求）：
//   AC-65-1 JSONL 正控 · AC-65-2 SQLite 负控（reason 含「未验」）· AC-65-3 未知态且三态可分
//   AC-65-4 目录不存在 ⇒ unknown 且不抛 · AC-65-5 零依赖
//   负向断言 1：把 FR-65-2 的 sqlite 分支删掉 ⇒ AC-65-2 的 sqlite 夹具判定**必红**
//   负向断言 2：把三态压成两态（sqlite 与 unknown 合并）⇒ AC-65-3 的三态可分判定**必红**
//
// 两条负向断言的做法：**变异真实源码**（按模块内的变异锚整行删除 / 整行替换），把变异体落到临时目录
// 再 `import()` 执行，然后用**与正控同一套判定函数**去判它 —— 这样断言「判据不是恒真」是**跑出来的**，
// 不是注释里声明的。变异锚漂移（找不到锚行）⇒ 变异体源码与原档逐字相同 ⇒ 负向断言会因
// 「变异未生效」先行变红（fail-closed，不会静默变绿）。
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { detectPersistenceKind, evidenceOf, locateChildSessionLog, readModelSurface } from "../lib/session-log-evidence.mjs"

const TEST_DIR = dirname(fileURLToPath(import.meta.url))
const PLUGIN_DIR = resolve(TEST_DIR, "..")
const MODULE_PATH = join(PLUGIN_DIR, "lib", "session-log-evidence.mjs")
const MODULE_SRC = readFileSync(MODULE_PATH, "utf8")

/** 夹具 cwd-slug（形态取 `lib/consult.mjs` 的真机观测值形态：前后各两个 `-`）。 */
const SLUG = "--D-fixture-thincoder--"
/** 变异锚（模块内的两条整行标记；用于「删掉 sqlite 分支」「把 unknown 并进 sqlite」两种变异）。 */
const SQLITE_MARK = "MUTATION-ANCHOR:SQLITE-BRANCH"
const UNKNOWN_MARK = "MUTATION-ANCHOR:UNKNOWN-BRANCH"

const TMP_ROOT = mkdtempSync(join(tmpdir(), "thincoder-sle-"))
after(() => { try { rmSync(TMP_ROOT, { recursive: true, force: true }) } catch { /* 已清理 */ } })

/** 在临时根下取一个（并创建）子目录。 */
function mksub(name) {
  const dir = join(TMP_ROOT, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** AC-65-1 夹具：`<home>/sessions/<slug>/<child>/session.v4.jsonl.zstd` 在场。 */
function jsonlFixture() {
  const home = mksub("home-jsonl")
  const dir = join(home, "sessions", SLUG, "child-jsonl")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "session.v4.jsonl.zstd"), '{"type":"request/header"}\n')
  return { home, dir }
}

/** AC-65-2 夹具：只有 `<home>/sessions/.segments/sessions.sqlite`（会话目录本身**不存在**）。 */
function sqliteFixture() {
  const home = mksub("home-sqlite")
  const segments = join(home, "sessions", ".segments")
  mkdirSync(segments, { recursive: true })
  writeFileSync(join(segments, "sessions.sqlite"), "")
  return { home, dir: join(home, "sessions", SLUG, "child-sqlite") }
}

/** AC-65-3 夹具：空会话目录（既无 jsonl，也无 SQLite 库）。 */
function emptyFixture() {
  const home = mksub("home-empty")
  const dir = join(home, "sessions", SLUG, "child-empty")
  mkdirSync(dir, { recursive: true })
  return { home, dir }
}

// ————————————— 判定函数（正控与变异体**共用同一套**，这是负向断言有意义的前提） —————————————

/** AC-65-1 的判定：JSONL 正控。 */
function checkJsonl(evidence) {
  assert.equal(evidence.ok, true, "jsonl 证据面必须 ok:true，实测 " + JSON.stringify(evidence))
  assert.equal(evidence.kind, "jsonl")
  assert.equal(evidence.reason, null)
  assert.ok(typeof evidence.path === "string" && evidence.path.endsWith("session.v4.jsonl.zstd"),
    "path 必须指向会话日志，实测 " + String(evidence.path))
}

/** AC-65-2 的判定：SQLite 负控（`ok:false` / `kind:'sqlite'` / reason 含「未验」）。 */
function checkSqlite(evidence) {
  assert.equal(evidence.ok, false, "SQLite 部署不得判成可读，实测 " + JSON.stringify(evidence))
  assert.equal(evidence.kind, "sqlite", "必须点名 sqlite（不得压成 unknown），实测 " + evidence.kind)
  assert.match(String(evidence.reason ?? ""), /未验/, "reason 必须含「未验」，实测 " + String(evidence.reason))
  assert.ok(typeof evidence.path === "string" && evidence.path.endsWith("sessions.sqlite"),
    "path 必须指向库文件，实测 " + String(evidence.path))
}

/** AC-65-3 的判定：未知态。 */
function checkUnknown(evidence) {
  assert.equal(evidence.ok, false, "定位失败不得判成可读，实测 " + JSON.stringify(evidence))
  assert.equal(evidence.kind, "unknown", "必须判 unknown，实测 " + evidence.kind)
  assert.match(String(evidence.reason ?? ""), /未验/, "reason 必须含「未验」，实测 " + String(evidence.reason))
}

/** AC-65-3 的判定：三态必须**两两可分**（集合大小 = 3）。 */
function checkThreeStatesDistinct(kinds) {
  assert.equal(new Set(kinds).size, 3, "三态必须两两可分（压平即红），实测 " + JSON.stringify(kinds))
}

// ————————————— 变异体装载（真实源码 → 变异 → 临时档 → import） —————————————

/** 变异锚必须在位（否则变异是空操作，负向断言会变成假绿）。 */
function assertAnchorPresent(mark) {
  assert.ok(MODULE_SRC.split("\n").some((line) => line.includes(mark)),
    "变异锚不在位（模块被改写？）⇒ 负向断言无法构造真正会红的输入：" + mark)
}

/** 把变异体落到**独立**临时目录并 import（`node:` 内建导入在任意路径下都可解析）。 */
async function importMutant(label, source) {
  const dir = mksub("mutant-" + label)
  const file = join(dir, "session-log-evidence.mutated.mjs")
  writeFileSync(file, source)
  return import(pathToFileURL(file).href)
}

/** 变异 1：整行删掉 sqlite 分支（= FR-65-2 的 sqlite 判据不存在）。 */
function dropSqliteBranch(source) {
  return source.split("\n").filter((line) => !line.includes(SQLITE_MARK)).join("\n")
}

/** 变异 2：把 unknown 分支改成返回 `sqlite`（= 三态压成两态）。 */
function collapseUnknownIntoSqlite(source) {
  return source
    .split("\n")
    .map((line) => (line.includes(UNKNOWN_MARK) ? '    return { kind: "sqlite", path: null }' : line))
    .join("\n")
}

// ═══════════ AC-65-1 … AC-65-5 ═══════════

test("AC-65-1（JSONL 正控）: 会话目录含 session.v4.jsonl.zstd ⇒ ok===true && kind==='jsonl'", () => {
  const { home, dir } = jsonlFixture()
  const detected = detectPersistenceKind(dir)
  assert.equal(detected.kind, "jsonl")
  assert.equal(detected.path, join(dir, "session.v4.jsonl.zstd"))
  checkJsonl(evidenceOf(dir))
  // 定位面：主路径（slug 命中）必须指到同一目录，且读数一致
  const located = locateChildSessionLog(home, "child-jsonl", SLUG)
  assert.equal(located.dir, dir, "slug 主路径必须命中")
  assert.equal(located.exists, true)
  assert.equal(located.kind, "jsonl")
  checkJsonl(evidenceOf(located.dir))
})

test("AC-65-2（SQLite 负控）: <home>/sessions/.segments/sessions.sqlite ⇒ ok===false && kind==='sqlite' 且 reason 含「未验」", () => {
  const { home, dir } = sqliteFixture()
  assert.ok(existsSync(join(home, "sessions", ".segments", "sessions.sqlite")), "夹具：库文件必须在场")
  assert.equal(existsSync(join(dir, "session.v4.jsonl.zstd")), false, "夹具：不得有 jsonl 档（否则测的不是 sqlite 分支）")
  checkSqlite(evidenceOf(dir))
  // 会话目录本身不存在也要判得出 sqlite（库是全局面；这正是「压成两态会谎报成没落盘」的现场）
  assert.equal(existsSync(dir), false, "夹具：会话目录不存在")
  // 定位面同样指向全局库（按主路径推导的目录）
  const located = locateChildSessionLog(home, "child-sqlite", SLUG)
  assert.equal(located.dir, dir, "定位失败时仍必须给出按主路径推导的会话目录")
  assert.equal(located.exists, false)
  assert.equal(located.kind, "sqlite")
  assert.equal(located.path, join(home, "sessions", ".segments", "sessions.sqlite"))
})

test("AC-65-3（未知态 + 三态可分）: 空目录 ⇒ kind==='unknown'，且与 jsonl / sqlite 两两可分", () => {
  const { dir: emptyDir } = emptyFixture()
  checkUnknown(evidenceOf(emptyDir))
  const jsonl = evidenceOf(jsonlFixture().dir)
  const sqlite = evidenceOf(sqliteFixture().dir)
  const unknown = evidenceOf(emptyDir)
  checkThreeStatesDistinct([jsonl.kind, sqlite.kind, unknown.kind])
  // §七 边界：sqlite 与 unknown 的**文案**也必须可分（不能只靠 kind 一个字段）
  assert.notEqual(sqlite.reason, unknown.reason, "sqlite 与 unknown 的 reason 必须不同")
  assert.equal(new Set([sqlite.reason, unknown.reason]).size, 2)
})

test("AC-65-4（不抛）: 目录不存在 / 入参非法 ⇒ 一律 unknown，永不抛", () => {
  const missing = join(TMP_ROOT, "no-such-home", "sessions", SLUG, "no-such-child")
  for (const input of [missing, null, undefined, "", 0, 42, {}, []]) {
    const evidence = evidenceOf(input)
    assert.equal(evidence.ok, false)
    assert.equal(evidence.kind, "unknown", "非法入参必须落 unknown，实测 " + JSON.stringify(input) + " → " + evidence.kind)
    assert.equal(detectPersistenceKind(input).kind, "unknown")
  }
  // 入参是**文件**（不是目录）时同样不抛
  const { dir } = jsonlFixture()
  assert.doesNotThrow(() => detectPersistenceKind(join(dir, "session.v4.jsonl.zstd")))
  // 定位面的非法入参也不抛
  for (const [home, childId] of [[null, "c"], ["", "c"], ["/tmp", ""], [undefined, undefined]]) {
    const located = locateChildSessionLog(home, childId, SLUG)
    assert.equal(located.dir, null)
    assert.equal(located.kind, "unknown")
  }
})

test("AC-65-5（零依赖）: 仅 node:fs / node:path；无本地 import / require；package.json 依赖面仍空", () => {
  const specifiers = [...MODULE_SRC.matchAll(/\bfrom\s+"([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual([...new Set(specifiers)].sort(), ["node:fs", "node:path"],
    "叶子模块只允许 node:fs / node:path，实测 " + JSON.stringify(specifiers))
  assert.equal(/\brequire\s*\(/.test(MODULE_SRC), false, "不得 require")
  assert.equal(/\bimport\s*\(/.test(MODULE_SRC), false, "不得动态 import")
  const pkg = JSON.parse(readFileSync(join(PLUGIN_DIR, "package.json"), "utf8"))
  const depKeys = Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length
  assert.equal(depKeys, 0, "dependencies / devDependencies 必须仍为空（实测 " + depKeys + " 个键）")
})

// ═══════════ 两条负向断言（§八） ═══════════

test("负向断言 1（§八）: 删掉 FR-65-2 的 sqlite 分支 ⇒ 针对 sqlite 夹具的用例必红", async () => {
  assertAnchorPresent(SQLITE_MARK)
  const mutated = dropSqliteBranch(MODULE_SRC)
  assert.notEqual(mutated, MODULE_SRC, "变异未生效（源码逐字未变）")
  const mutant = await importMutant("no-sqlite", mutated)
  // 阳性对照：原模块 + 原判定 ⇒ 不抛（证明判定不是恒抛）
  assert.doesNotThrow(() => checkSqlite(evidenceOf(sqliteFixture().dir)))
  // 非空性：变异确实改掉了读数（不再判 sqlite）
  assert.equal(mutant.detectPersistenceKind(sqliteFixture().dir).kind, "unknown",
    "变异后必须不再判 sqlite（否则删的不是判据）")
  // 原判定在变异体上**必红**
  assert.throws(() => checkSqlite(mutant.evidenceOf(sqliteFixture().dir)), Error,
    "sqlite 分支被删掉后，AC-65-2 的判定必须变红（否则它是恒真腿）")
})

test("负向断言 2（§八）: 把三态压成两态（sqlite 与 unknown 合并）⇒ 三态可分那条用例必红", async () => {
  assertAnchorPresent(UNKNOWN_MARK)
  const mutated = collapseUnknownIntoSqlite(MODULE_SRC)
  assert.notEqual(mutated, MODULE_SRC, "变异未生效（源码逐字未变）")
  const mutant = await importMutant("two-state", mutated)
  const emptyDir = emptyFixture().dir
  // 阳性对照：原模块三态可分
  assert.doesNotThrow(() => checkThreeStatesDistinct([
    jsonlFixture().dir, sqliteFixture().dir, emptyDir,
  ].map((dir) => evidenceOf(dir).kind)))
  // 非空性：变异确实把 unknown 并进了 sqlite
  assert.equal(mutant.detectPersistenceKind(emptyDir).kind, "sqlite",
    "变异后未知态必须被并进 sqlite（否则压平没发生）")
  // 原判定在变异体上**必红**
  assert.throws(() => checkThreeStatesDistinct([
    jsonlFixture().dir, sqliteFixture().dir, emptyDir,
  ].map((dir) => mutant.detectPersistenceKind(dir).kind)), Error,
    "压成两态后三态可分判定必须变红（否则它是恒真腿）")
})

// ═══════════ FR-65-1 的第三导出：readModelSurface ═══════════

test("FR-65-1 第三导出 readModelSurface(events): 取最后一个 request/header 的工具面；取不到 ⇒ 未验（不抛）", () => {
  const events = [
    { type: "request/header", data: { tools: [{ name: "read" }, { name: "glob" }] } },
    { type: "turn/start", data: {} },
    { type: "request/header", data: { header: { toolNames: new Set(["run_code"]) } } },
  ]
  const surface = readModelSurface(events)
  assert.equal(surface.verified, true, "两次 request/header ⇒ 以最后一个为准，实测 " + JSON.stringify(surface))
  assert.deepEqual(surface.tools, ["run_code"])
  assert.equal(surface.reason, null)

  const noHeader = readModelSurface([{ type: "turn/start" }])
  assert.equal(noHeader.verified, false)
  assert.match(String(noHeader.reason ?? ""), /未验/)

  const noSurface = readModelSurface([{ type: "request/header", data: {} }])
  assert.equal(noSurface.verified, false)
  assert.match(String(noSurface.reason ?? ""), /未验/)

  for (const input of [null, undefined, 0, "text"]) {
    const none = readModelSurface(input)
    assert.equal(none.verified, false, "非法入参不得判已验，实测 " + JSON.stringify(input))
    assert.match(String(none.reason ?? ""), /未验/)
  }
})
