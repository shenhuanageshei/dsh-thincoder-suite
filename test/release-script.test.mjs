// release-script.test.mjs — 发版脚本（scripts/release.mjs）的**纯函数**单测（批 0.43.31；批 0.43.33 加分支守卫腿）。
//
// 为什么只测纯函数：发版脚本真正危险的部分（改号写盘 / 提交 / push / tag）**只能**在真仓上验，
// 而在测试里跑 git 要么污染开发者工作树、要么依赖网络。设计把它切成两半 —— 上半部是**可注入的
// 纯算法**（版本比较 / 选号 / CHANGELOG 节头 / package.json 字段 / porcelain 解析 / 旗标），
// 下半部才是 git 编排。本档只锁上半部：**零 git、零网络、零子进程**（只 readFileSync 读脚本
// 自己的源码做两条安全面静态锁）。
//
// ★ 每条腿都**点名它的变更方向**（改什么 ⇒ 期望往哪边走），否则「恒真断言」会悄悄长出来。
// ★ 本档是**新增测试档** ⇒ 同批登记在 test/guard-e.test.mjs 的 T-E19 existing 清单
//   （台账行 docs/test-lifecycle.md 由主代理同批登记 —— 本批任务书明文：该档父级所有）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  parseSemver, formatSemver, compareSemver, maxSemver, parseTags,
  shouldRenumber, bumpPatch, computeNextVersion, renumberChangelogHeader,
  setPackageVersionText, statusPathOf, parseStatusLines, unexpectedDirtyFiles,
  parseArgs, RELEASE_FILES, MAX_PUSH_ATTEMPTS, isReleasableBranch,
} from "../scripts/release.mjs"

const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const SCRIPT_PATH = join(PLUGIN_DIR, "scripts", "release.mjs")
const SRC = readFileSync(SCRIPT_PATH, "utf8")

// ————————————————— 版本解析 / 比较（方向：字符串 ↔ 结构化版本） —————————————————

test("T-RS1 parseSemver：v 前缀被剥掉（方向 v1.2.3 → 1.2.3）；段数不足或过多 ⇒ null（方向：畸形 → 拒绝，不猜）", () => {
  assert.deepEqual(parseSemver("v1.2.3"), { major: 1, minor: 2, patch: 3, prerelease: null },
    "v 前缀必须被剥掉（仓里的 tag 带 v、package.json 不带 v）")
  assert.deepEqual(parseSemver("  1.2.3  "), { major: 1, minor: 2, patch: 3, prerelease: null },
    "首尾空白被 trim（git 输出按行给，不该让空格改变结论）")
  assert.equal(parseSemver("1.2.3-rc.1").prerelease, "rc.1", "pre-release 后缀保留（方向：带后缀 ⇒ 带后缀）")
  assert.equal(parseSemver("1.2.3+build.5").prerelease, null, "build 元数据不入 prerelease（semver：它不参与优先级）")
  assert.equal(parseSemver("1.2"), null, "两段 ⇒ 拒绝（方向：不完整 ⇒ null）")
  assert.equal(parseSemver("1.2.3.4"), null, "四段 ⇒ 拒绝（方向：多段 ⇒ null）")
  assert.equal(parseSemver("release-1.2.3"), null, "非 v 前缀的杂串 ⇒ 拒绝（方向：杂串 ⇒ null）")
  assert.equal(parseSemver(""), null, "空串 ⇒ null（方向：空 ⇒ null）")
  assert.equal(parseSemver(null), null, "非字符串 ⇒ null（不抛：调用方按 null 走 fail-closed）")
  assert.equal(formatSemver(parseSemver("v1.2.3")), "1.2.3", "规范化回文本时不带 v（方向：往返只丢前缀）")
})

test("T-RS2 compareSemver：方向单向且反对称（1.2.3 对 1.2.4 ⇒ -1，反过来 ⇒ 1，同版 ⇒ 0）；pre-release 低于同号正式版", () => {
  assert.equal(compareSemver("1.2.3", "1.2.4"), -1, "补丁号小 ⇒ -1（方向：小 → 负）")
  assert.equal(compareSemver("1.2.4", "1.2.3"), 1, "反向必须为正（方向：大 → 正；这条同时否证「恒返回 -1」）")
  assert.equal(compareSemver("1.2.3", "1.2.3"), 0, "同版 ⇒ 0")
  assert.equal(compareSemver("1.10.0", "1.9.9"), 1, "按数值不是按字典序（方向：1.10 > 1.9）")
  assert.ok(compareSemver("1.2.3-rc.1", "1.2.3") < 0, "pre-release 低于同号正式版（方向：rc.1 → 负）")
  assert.ok(compareSemver("1.2.3", "1.2.3-rc.1") > 0, "反向为正（方向：正式版 → 正）")
  assert.ok(compareSemver("1.2.3-rc.1", "1.2.3-rc.2") < 0, "pre-release 之间按段递增（方向：rc.1 < rc.2）")
  assert.ok(compareSemver("1.2.3-alpha", "1.2.3-alpha.1") < 0, "段数少者更小（方向：alpha < alpha.1）")
  assert.throws(() => compareSemver("junk", "1.2.3"), TypeError, "不可解析 ⇒ 抛（方向：无法比较 ⇒ fail-closed）")
})

test("T-RS3 maxSemver：空集 ⇒ null（方向：无候选 ⇒ 无最大号）；畸形项不参与；pre-release 不越过正式版", () => {
  assert.equal(maxSemver([]), null, "空集 ⇒ null（方向：空 → null，绝不退化成 0.0.0）")
  assert.equal(maxSemver(["junk", "v1.2"]), null, "全畸形 ⇒ null（方向：无有效项 → null）")
  assert.equal(maxSemver(["1.2.3", "1.10.0", "0.9.9"]), "1.10.0", "取数值最大（方向：1.10.0 越过 1.2.3）")
  assert.equal(maxSemver(["1.2.3-rc.1", "1.2.3"]), "1.2.3", "正式版越过同号 pre-release（方向：rc → 被正式版取代）")
  assert.equal(maxSemver(["1.2.3-rc.1", "1.2.2"]), "1.2.3-rc.1", "pre-release 仍大于更低的正式版（方向：1.2.3-rc.1 越过 1.2.2）")
  assert.equal(maxSemver("v2.0.0\nv1.0.0\n"), "2.0.0", "字符串多行输入同样受理（方向：逐行 → 最大）")
})

// ————————————————— tag 清单 → 版本串 —————————————————

test("T-RS4 parseTags：v 前缀剥离、pre-release 保留（方向：tag 行 → 裸版本串）；畸形行被丢弃且**不抛**", () => {
  assert.deepEqual(parseTags(["v0.43.30", "v0.43.31-rc.1"]), ["0.43.30", "0.43.31-rc.1"],
    "两条合格 tag ⇒ 两条裸版本串，pre-release 不丢（方向：带后缀 → 仍带后缀）")
  assert.deepEqual(parseTags(["v1.2", "release-1.2.3", "", "  v1.2.3  ", "v1.2.3.4", "vnext"]), ["1.2.3"],
    "畸形行被忽略、合法行照收（方向：5 条畸形 → 0 条；1 条合法 → 1 条）")
  assert.deepEqual(parseTags([]), [], "空清单 ⇒ 空数组（方向：空 → 空，不抛）")
  assert.deepEqual(parseTags("v1.0.0\nv1.1.0\n"), ["1.0.0", "1.1.0"], "整串输出同样受理（git tag 的自然形态）")
})

// ————————————————— 选号（撞号避让的心脏） —————————————————

test("T-RS5 shouldRenumber 四向：本地 > 远端 ⇒ 不动；== ⇒ 改；< ⇒ 改；远端空 ⇒ 不动", () => {
  assert.equal(shouldRenumber("1.2.4", ["1.2.3"]), false, "本地大 ⇒ 不改（方向：已越过 ⇒ false）")
  assert.equal(shouldRenumber("1.2.3", ["1.2.3"]), true, "相等 ⇒ 改（方向：撞号 ⇒ true）")
  assert.equal(shouldRenumber("1.2.3", ["1.4.0"]), true, "本地小 ⇒ 改（方向：落后 ⇒ true）")
  assert.equal(shouldRenumber("1.2.3", []), false, "远端空集 ⇒ 不改（方向：没有对手 ⇒ false，用本地号）")
  assert.equal(shouldRenumber("1.2.3", ["junk", "v1.2"]), false, "全畸形 ≈ 空集 ⇒ 不改（方向：无可比项 ⇒ false）")
  assert.equal(shouldRenumber("1.2.3-rc.1", ["1.2.3"]), true, "pre-release 低于同号正式版 ⇒ 改（方向：rc.1 ⇒ true）")
  assert.throws(() => shouldRenumber("junk", []), TypeError, "本地号畸形 ⇒ 抛（方向：判断不了 ⇒ fail-closed）")
})

test("T-RS6 computeNextVersion：本地大 ⇒ 原样；相等/更小 ⇒ **remoteMax.patch+1**（方向：只朝上、且必越过远端最大号）", () => {
  assert.equal(computeNextVersion("1.2.4", ["1.2.3"]), "1.2.4", "本地大 ⇒ 原样保留（方向：不改）")
  assert.equal(computeNextVersion("1.2.3", ["1.2.3"]), "1.2.4", "相等 ⇒ remoteMax.patch+1（方向：1.2.3 → 1.2.4）")
  assert.equal(computeNextVersion("1.2.3", ["1.4.0"]), "1.4.1",
    "本地小 ⇒ 远端最大号 +1，**不是**本地 patch+1（方向：1.2.3 撞不过 1.4.0 ⇒ 跳到 1.4.1；若返回 1.2.4 则仍撞号）")
  assert.equal(computeNextVersion("1.2.3", []), "1.2.3", "远端空集 ⇒ 用本地（方向：不改）")
  assert.equal(computeNextVersion("1.2.3", ["v1.2", "junk"]), "1.2.3", "畸形远端项被忽略 ⇒ 与原行为一致（方向：畸形不改结论）")
  assert.equal(computeNextVersion("1.2.3", ["1.2.2", "1.2.1"]), "1.2.3", "远端最大号仍小于本地 ⇒ 原样（方向：不改）")
  assert.throws(() => computeNextVersion("junk", ["1.2.3"]), TypeError, "本地号畸形 ⇒ 抛（方向：算不出 ⇒ fail-closed）")
})

test("T-RS7 pre-release 的选号方向：本地 rc 低于远端正式版 ⇒ 再 +1；远端最大号是 pre-release ⇒ patch+1 越过它", () => {
  assert.equal(computeNextVersion("1.2.3-rc.1", ["1.2.3"]), "1.2.4",
    "rc.1 < 1.2.3 ⇒ 改到 1.2.4（方向：pre-release → 正式版 patch+1）")
  assert.equal(computeNextVersion("0.43.30", ["0.44.0-rc.1"]), "0.44.1",
    "远端最大号是 pre-release ⇒ patch+1 越过它（方向：0.44.0-rc.1 → 0.44.1）")
  assert.equal(bumpPatch("0.44.0-rc.1"), "0.44.1", "bumpPatch 丢掉 pre-release（方向：带后缀 → 不带后缀）")
  assert.equal(bumpPatch("1.2.3"), "1.2.4", "普通 patch+1（方向：1.2.3 → 1.2.4）")
  assert.equal(bumpPatch("junk"), null, "畸形 ⇒ null（方向：算不出 → 不抛也不猜）")
})

// ————————————————— CHANGELOG 首节头 —————————————————

test("T-RS8 renumberChangelogHeader：**只**改首个节头（方向：后面的同号节头必须逐字不动）；首个对不上 ⇒ 原样返回", () => {
  const TEXT = [
    "# Changelog",
    "",
    "## [1.2.3] — 2026-01-01",
    "",
    "本节正文。",
    "",
    "## [1.2.3] — 2025-12-01",
    "",
    "历史节正文。",
    "",
  ].join("\n")
  const out = renumberChangelogHeader(TEXT, "1.2.3", "1.2.4")
  assert.ok(out.includes("## [1.2.4] — 2026-01-01"), "首节头被改（方向：1.2.3 → 1.2.4）")
  assert.ok(out.includes("## [1.2.3] — 2025-12-01"), "**后面的**同号节头逐字保留（方向：不改历史节）")
  assert.equal((out.match(/## \[1\.2\.4\]/g) ?? []).length, 1, "只出现一次新号（方向：只改一处；改两处即红）")
  assert.equal((out.match(/## \[1\.2\.3\]/g) ?? []).length, 1, "旧号只剩历史节那一处")
  assert.ok(!out.includes("\uFFFD"), "改写不得引入替换字符")

  const laterOnly = ["# Changelog", "", "## [2.0.0] — 2026-01-01", "", "## [1.2.3] — 2025-12-01", ""].join("\n")
  assert.equal(renumberChangelogHeader(laterOnly, "1.2.3", "1.2.4"), laterOnly,
    "首个节头不是 1.2.3 ⇒ **原样返回**（方向：绝不去改后面的 1.2.3 —— 那是历史事实）")

  assert.equal(renumberChangelogHeader("no header here", "1.2.3", "1.2.4"), "no header here",
    "没有版本头 ⇒ 原样（方向：无锚点 → 不改）")
  assert.equal(renumberChangelogHeader(TEXT, "1.2.3", "1.2.3"), TEXT,
    "from === to ⇒ 原样（方向：无变化 → 不写）")
  assert.equal(renumberChangelogHeader(TEXT, "", "1.2.4"), TEXT, "空 from ⇒ 原样（方向：空 → 不猜）")
  assert.ok(renumberChangelogHeader(TEXT, "1.2.3", "1.2.4").length === TEXT.length,
    "长度不变（只换方括号里的号；日期与破折号一字不差）")
})

// ————————————————— package.json 顶层 version —————————————————

test("T-RS9 setPackageVersionText：只改**顶层** version（方向：其余字段逐字不变）；缺字段或非 semver ⇒ 抛", () => {
  const PKG = [
    "{",
    '  "name": "@dsh-external/dsh-thincoder-suite",',
    '  "version": "0.43.30",',
    '  "myVersion": "0.43.30",',
    '  "peerDependencies": {',
    '    "@deepseek-ai/dsh": ">=0.2.1-rc.2 <0.4.0"',
    "  }",
    "}",
    "",
  ].join("\n")
  const out = setPackageVersionText(PKG, "0.43.31")
  assert.equal(JSON.parse(out).version, "0.43.31", "顶层 version 被改（方向：0.43.30 → 0.43.31）")
  assert.equal(JSON.parse(out).myVersion, "0.43.30", "名字相近的别的字段**不动**（方向：只动顶层 version）")
  assert.equal(JSON.parse(out)["peerDependencies"]["@deepseek-ai/dsh"], ">=0.2.1-rc.2 <0.4.0", "peer 版本区间不动")
  assert.ok(out.includes('  "version": "0.43.31",'), "缩进与行尾风格逐字保留（不经 JSON.stringify 重排）")
  assert.equal(out.length, PKG.length, "长度不变（只换字段值，不动格式）")
  assert.throws(() => setPackageVersionText('{"name":"x"}', "1.2.3"), /version/, "缺顶层 version ⇒ 抛（方向：不猜格式）")
  assert.throws(() => setPackageVersionText(PKG, "junk"), TypeError, "目标非 semver ⇒ 抛（方向：写不进合法版本 → 拒绝）")
})

// ————————————————— porcelain 脏树闸 —————————————————

test("T-RS10 unexpectedDirtyFiles：允许清单内的脏 ⇒ 放过（方向：不点名）；清单外 ⇒ 点名；rename 取新路径、引号去引号", () => {
  assert.equal(statusPathOf(" M package.json"), "package.json", "普通修改取路径（方向：行 → 路径）")
  assert.equal(statusPathOf("?? scripts/release.mjs"), "scripts/release.mjs", "未跟踪形态同形（方向：?? → 路径）")
  assert.equal(statusPathOf("R  old.md -> CHANGELOG.md"), "CHANGELOG.md", "rename 取**新**路径（方向：-> 之后）")
  assert.equal(statusPathOf('?? "docs/a b.md"'), "docs/a b.md", "引号形态去引号（方向：带引号 → 裸路径）")
  assert.deepEqual(parseStatusLines(""), [], "空输出 ⇒ 空数组")

  assert.deepEqual(unexpectedDirtyFiles(" M package.json\n M CHANGELOG.md\n", RELEASE_FILES), [],
    "只脏这两个文件 ⇒ 不点名（方向：允许清单命中 ⇒ 放行）")
  const one = unexpectedDirtyFiles(" M package.json\n?? scripts/release.mjs\n", RELEASE_FILES)
  assert.equal(one.length, 1, "清单外多一个 ⇒ 恰好点名一个（方向：多一个 → 一条）")
  assert.equal(one[0], "?? scripts/release.mjs", "点名时**原样给出行**（作者据此判断该提交还是 stash）")
  assert.equal(unexpectedDirtyFiles(" M package.json", []).length, 1, "允许清单为空 ⇒ 什么都点名（方向：清单空 → 全点名）")
  assert.deepEqual(unexpectedDirtyFiles("", RELEASE_FILES), [], "干净树 ⇒ 空（方向：无输入 → 无输出）")
})

// ————————————————— 旗标 —————————————————

test("T-RS11 parseArgs：旗标 → 意图（方向：加 --dry-run ⇒ dryRun=true；加 --no-tag ⇒ tag=false；未知旗标进 unknown 而不是被静默忽略）", () => {
  assert.deepEqual(parseArgs([]), { dryRun: false, tag: true, help: false, unknown: [] },
    "默认：写盘、打 tag（方向：不加旗标 ⇒ 真实发版）")
  assert.equal(parseArgs(["--dry-run"]).dryRun, true, "--dry-run ⇒ 只读（方向：开）")
  assert.equal(parseArgs(["--no-tag"]).tag, false, "--no-tag ⇒ 不打 tag（方向：关）")
  assert.equal(parseArgs(["--help"]).help, true, "--help ⇒ 印帮助（方向：开）")
  assert.deepEqual(parseArgs(["--force"]).unknown, ["--force"],
    "未知旗标必须被收集（方向：不认识的 ⇒ 点名，绝不静默当没打）")
})

// ————————————————— 发版分支守卫（脚本 push 的是 origin main，不是当前 HEAD） —————————————————

test("T-RS14 isReleasableBranch：**恰好** main 才放行（方向：main ⇒ true；工作树分支 / HEAD / 空 / null ⇒ false；trim 后仍相等；大小写敏感）", () => {
  assert.equal(isReleasableBranch("main"), true,
    "main ⇒ true（方向：连正例都判 false ⇒ 本腿红 —— 守卫会退化成「永远拒绝发版」）")
  assert.equal(isReleasableBranch("dsh-ceb5618f-f2c4"), false,
    "工作树分支名 ⇒ false（方向：把判据放宽成「非空 / 非 HEAD 即放行」⇒ 本腿红；2026-12-09 差点从这样的工作树里推走一条陈旧的 main）")
  assert.equal(isReleasableBranch("HEAD"), false,
    "detached HEAD 的 abbrev-ref 输出 ⇒ false（方向：把 detached 的 HEAD 当合法分支 ⇒ 本腿红）")
  assert.equal(isReleasableBranch(""), false, "空串 ⇒ false（方向：空即放行 ⇒ 本腿红）")
  assert.equal(isReleasableBranch(null), false, "null ⇒ false（方向：按非字符串放宽成放行 ⇒ 本腿红）")
  assert.equal(isReleasableBranch(undefined), false, "undefined ⇒ false（同上）")
  assert.equal(isReleasableBranch(" main "), true,
    "首尾空白先 trim 再比 ⇒ true（方向：删掉 trim ⇒ 本腿红 —— git 输出带行尾空白时会把真 main 误拒）")
  assert.equal(isReleasableBranch("Main"), false,
    "大小写敏感：Main ≠ main（方向：改成 toLowerCase 比较 ⇒ 本腿红）")
  assert.equal(isReleasableBranch("main-backup"), false,
    "前缀不许放行：main-backup ≠ main（方向：把判据改成前缀匹配 ⇒ 本腿红 —— 那会让 main 的任意邻支也能发版）")
  assert.equal(isReleasableBranch("main", "release"), false,
    "expected 可注入且同样逐字比（方向：忽略 expected / 恒比 main 字面 ⇒ 本腿红；给未来其它发版分支留缝）")
})

// ————————————————— 安全面静态锁（源码字节 + 常量） —————————————————

test("T-RS12 只暂存 package.json + CHANGELOG.md：RELEASE_FILES 是唯一清单，所有 git add 调用点都用它（方向：写进 add -A ⇒ 红）", () => {
  assert.deepEqual([...RELEASE_FILES], ["package.json", "CHANGELOG.md"], "清单恰这两个文件")
  assert.equal(MAX_PUSH_ATTEMPTS, 3, "撞号重推上限恰 3 次（设计明文；改大即红）")
  assert.ok(!SRC.includes('"add", "-A"'), "不得出现 git add -A（方向：加上即红 —— 会把别的会话的改动一起提交）")
  assert.ok(!SRC.includes('"add", "--all"'), "不得出现 git add --all（同上）")
  assert.ok(!SRC.includes('"add", "."'), "不得出现 git add .（同上）")
  const addSites = SRC.split("\n").filter((l) => l.includes('"add"'))
  assert.ok(addSites.length >= 1, "至少有一个 git add 调用点（否则上面的负向断言是空转）")
  for (const line of addSites) {
    assert.ok(line.includes("...RELEASE_FILES"),
      "每个 git add 调用点都必须展开 RELEASE_FILES（方向：换成路径通配 ⇒ 红）：" + line.trim())
  }
})

test("T-RS13 永不 force push：源码里零 --force / --force-with-lease 字面（方向：写进任一形态 ⇒ 红）", () => {
  assert.ok(SRC.includes('git(["push", "origin", "main"]'), "正向锚：唯一的主线 push 调用点必须在位（否则下面两条是空转）")
  assert.ok(!SRC.includes("--force"), "零 --force 字面（方向：加上即红 —— force push 会覆盖另一台机器的提交）")
  assert.ok(!SRC.includes("--force-with-lease"), "零 --force-with-lease 字面（方向：加上即红）")
  assert.ok(SRC.includes("git merge --abort") || SRC.includes('["merge", "--abort"]'),
    "冲突时必须执行 merge --abort（方向：删掉这条 ⇒ 红 —— 否则会把半合并工作树留给作者）")
})
