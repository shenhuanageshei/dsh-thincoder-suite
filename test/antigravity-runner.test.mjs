// antigravity-runner.test.mjs — 批 49 antigravity CLI runner 单元/集成腿。
// 锚 id = 设计档 §10 的 T49-1…T49-28 ⊕ t-16/t-19/t-20 补登的 T49-29…T49-38 ⊕ t-21 拆分的
// T49-14a…g / T49-15a…f / T49-22d / T49-24a…f ⊕ t-22 补登的 T49-39 / T49-40 ⊕ t-24/t-25 补登的
// T49-41…T49-43 ⊕ t-31 补登的 T49-44 ⊕ t-31 拆分的 T49-26a…f ⊕ t-32 补登的 T49-45…T49-47 与
// 再拆的 T49-26b1…b3（每条顶层用例都带稳定 id 前缀，id ↔ 用例名的映射因此可机检）。
//
// node:test 零依赖：adapter 用假子进程（deps.spawn 注入）与假代理探活，不碰真实 agy / 不出网。
// 设计档 docs/2026-12-04-antigravity-runner-design.md §10 是本档的验收矩阵。
//
// ★ t-16（2026-12-08，t-15 代码评审修复）：按批 42 先例把 T49-21 里七条互不相关的腿拆成
// 六个独立顶层用例（T49-21 / T49-23 / 简写标签 / codex 线程槽 / budgetCap / idle 值域），
// 并新增「诊断尾部配额」「NO_OUTPUT」「CLEANUP_FAILED」三条顶层腿 ⇒ 顶层用例 29 → 37
// （台账 docs/test-lifecycle.md：§三 的计数格与 §七 的 t-16 行同批更新）。
// ★ t-19（2026-12-08，t-18 代码评审修复）：T49-21 余下的三条腿再拆成 T49-21a/b/c（成功合并 /
// 失败不合并 / jobs 落盘），T49-22 的形态表与 respect 端到端各拆为独立顶层用例（T49-22b/c），
// 并新增「代理 env 逐键一致」一条（#6）⇒ 顶层用例 37 → 42（台账 docs/test-lifecycle.md：
// §三 的计数格同批更新；T-E19 档清单面不变——t-19 无新增档，只拆用例 + 一条新腿）。
// ★ t-20（2026-12-08，t-19 代码评审修复）：给 10 条**无编号**顶层用例补稳定锚 id
// （T49-29 代理 env · T49-30 诊断尾部配额 · T49-31 exe 解析 · T49-32 版本探测 ·
//  T49-33 简写标签 · T49-34 codex 线程槽 · T49-35 budgetCap · T49-36 idle 值域 ·
//  T49-37 NO_OUTPUT · T49-38 CLEANUP_FAILED；§三 的 prose 同批登记）· T49-18 的
// designToken 空转断言换成「成功恰推进一轮 + prior 落盘」· T49-14 的 git 共享截止腿改
// `Date.now()` 自驱忙等 + 区间断言（不再依赖真实 `setTimeout(10)` 的计时器粒度）⇒
// 顶层用例数**不变（42）**（§三 计数格与 fs 实测的等值锁不动）。
// ★ t-21（2026-12-08，修 t-20 代码评审的 6 条代码/测试项）：① T49-3 补代理门预算断言（捕获注入
// 探活的 timeoutMs = 配置值且 ≤ ANTIGRAVITY_PROXY_PROBE_MAX_MS，默认值锁 1500）；② T49-21a /
// T49-22a 补簿记唯一性/计数（filter(...).length === 1 + 总数 2）；③ 新增 T49-22d（eng_coder 失败
// 面：ERROR ⇒ 失败文本 + touched 不写 + 交付簿记四字段不动）；④ T49-14 拆成 a…g、T49-15 拆成
// a…f、T49-24 拆成 a…f（批 42 先例：巨型用例首个红遮蔽后续腿，删实现即红不可达）⇒ 顶层用例
// 42 → 59（台账 docs/test-lifecycle.md：§三 计数格同批更新；T-E19 档清单面不变）。
// ★ t-22（2026-12-08，修 t-21 代码评审的 3 条代码项）：#3 去掉 `const startedAt = preflight.startedAt`
// 的同名局部（唯一计时原点只经 `preflight.startedAt` 读取）· #4 `runGuardedTaskExecutor` 兜底
// **先 dispose**（清 watchdog/idle/grace + removeEventListener("abort")）**再 killTree**，phase 标
// `running(wiring)` · #5 预检期 `--version` 5s 与 `agy models` 15s 计时器改走 taskTimers 注入面
// ⇒ 新增 T49-39 / T49-40 两条顶层腿 ⇒ 顶层用例 59 → 61（台账 docs/test-lifecycle.md：§三 计数格
// 同批更新；T-E19 档清单面不变——t-22 无新增档）。
// ★ t-22 宿主回归（T49-14c 的锁面）：快照路径的「源码零 readdirSync/statSync」锁此前被读成覆盖整个
// adapter，而 t-21 #12 让启动清扫 sweepStaleAntigravityRoots **有意**保留同步 readdirSync/statSync
// （进程启动期单线程、只 readdir 一个临时目录）⇒ 锁面与实现打架。现在锁面显式收敛成
// 「**快照路径零豁免** + adapter 里**按函数体**豁免该清扫」——见 T49-14c 与它的谓词自证。
// ★ t-23（2026-12-08，修 t-22 代码评审的 4 条代码/测试项）：
//   ① **版本探测**（第三条子进程）改走 buildAntigravityProxyEnv（probeAntigravity 接受
//      {force, proxyUrl}）⇒ T49-29 扩到三条路径 + 「缺省 proxyUrl 也不继承宿主 env」两条腿；
//   ② normalizeAntigravityRepoPath 的 `/repo/` 干净根视角收敛到「本插件干净根」或调用方给的
//      tempRoot（外部绝对路径原样返回）⇒ T49-22b 补四条负控/边界腿；
//   ③ adapter 头注释与各函数 jsdoc 的注入缝清单补齐 deps.fs / deps.osPlatform / deps.netConnect，
//      并写明 platform（spawn/kill）与 osPlatform（链接类型）分工（文档面，无新腿）；
//   ④ 三处「共享 tmpdir 前后差集」的干净根断言改成**按本次运行实际创建的根**断言已清理
//      （T49-12 用本次独占临时基座里的读数 · T49-15f / T49-40 用任务子进程的 options.cwd）
//      —— `node --test` 默认并行多档，差集会把它测试进程的 thincoder-antigravity-* 算进来 ⇒ 假红；
//   ⑤ **基线红修复（与本批改动无关）**：T49-14c 的「注入异步 fs 必须被走到」腿在**空**临时目录上
//      恒假（walkFs 只对有文件的条目 stat ⇒ 实测 1/0；在 `git archive HEAD` 的干净导出里复跑同样红）
//      ⇒ 夹具补一个文件让 stat 腿真的有对象。
//      顶层用例数**不变（61）**（无新增档、无增删用例；docs/test-lifecycle.md §三 的计数格因此不动）。
// ★ t-24（2026-12-08，修 t-23 代码评审的 4 条代码/测试项）：
//   ① stdout 单行缓冲加上界（ANTIGRAVITY_LINE_BUFFER_MAX = 1MB）——无换行的超长行计 badLines 并丢弃，
//      后续行照常解析 ⇒ 新增 T49-41 一条顶层腿；
//   ② executor 兜底（wiring 抛错）的 userMessage 改为「内部执行器异常（宿主侧判定，非 CLI 错误）」，
//      诊断首段前置 host-side judgement（T49-40 补人话断言）；
//   ③ T49-14g 改注入假时钟推进 20ms（剩余预算恒等于 4980，断言收紧成等值）· T49-14c 补「别名导入」与
//      「模板插值」两种逃逸的锁 + 各自的谓词自证（snapshotWorkspace 新增 deps.now 注入缝）。
//      ⇒ 顶层用例 61 → 62（台账 docs/test-lifecycle.md：§三 计数格同批更新；
//      T-E19 档清单面不变——无新增档）。
// ★ t-25（2026-12-08，修 t-24 代码评审的 2 条代码/测试项）：
//   ① 任务 stdin 挂兜底 'error' 监听（antigravity-adapter 与 codex-adapter 同形）——真实
//      ChildProcess.stdin 是 Socket，子进程提前退出后冲刷缓冲会**异步**发 EPIPE；旧实现只包
//      同步 try/catch ⇒ 未捕获异常（宿主进程级 uncaughtException）⇒ 新增 T49-42（写即异步
//      emit 'error' 的假 stdin；删掉兜底监听 ⇒ 未捕获异常变红）；
//   ② 预检入口 abort 检查前移到 mode/并发裁决之后（可执行/代理/版本/工作目录之前）⇒ 进入时
//      即取消 = 零子进程（含 `agy --version` 探测）、不占并发槽 ⇒ 新增 T49-43；
//   ③ normalizeAntigravityRepoPath 的 `disabled` 改为**显式布尔**（只有 `=== true` 才进
//      disable 语义；缺省/非 true ⇒ respect）⇒ T49-22b 的 disable 形态显式传 true，并补
//      「缺省 = respect」fail-closed 腿（无新增用例）；
//   ④ T49-26 的夹具改注入 `deps.osPlatform`（链接**类型**真正消费的缝；旧夹具传的是子进程面
//      `platform`，看着像已注入其实无效果），并断言 repo 是链接且解析到真实项目根（无新增用例）。
//   ⇒ 顶层用例 62 → 64（台账 docs/test-lifecycle.md：§三 计数格同批更新；
//      T-E19 档清单面不变——无新增档）。
// ★ t-26（2026-12-08，修 t-25 代码评审的代码/测试面 #2/#3/#4/#5）：
//   ② idle 下界**单一定义**住 codex-adapter（adapter import 并 re-export），T49-36 补一致性腿
//      （re-export 同源 + 行校验的域由该常量决定）；
//   ③ 启动清扫的存在性判据改 **lstat 语义**（悬挂 junction/符号链接也必须先 unlink 再递归删根）
//      ⇒ T49-26 补悬挂链接负控腿（真实悬挂链接 + 注入 fs 探针记录「先删链接、后删根」顺序）；
//   ④ 快照档的「源码零 readdirSync/statSync」锁也先过掩码（与 adapter 同口径）⇒ 补「注释/字符串
//      里的同形文本不算命中」自证；
//   ⑤ maskJsNonCode 增加**正则字面量**状态（含字符组/转义）⇒ 补 /['"]/ 与 /^\/\// 的自证腿
//      （掩码等长 + 正则后的真实调用仍被点名 + 正则内容不算调用点）。
//   ⇒ 顶层用例数**不变（64）**——四条都是既有用例内的腿（台账计数格因此不动；无新增档）。
// ★ t-29（2026-12-08，修 t-28 代码评审 🟡 #3 后半）：`runGuardedTaskExecutor` 的 wiring 兜底路径
//   丢弃 `killTree` 返回值 ⇒ 杀不掉进程树时信封里没有任何痕迹。现在 kill 失败写确定性 note
//   （`tree kill failed: …`）进 diagnostics；T49-40 补第二条腿（child.kill 抛错 ⇒ killTree 返回
//   false）：同一 wiring 抛错下断言 note 可见、信封码/phase/host-side judgement 不丢，并加
//   「kill 成功 ⇒ 无 note」的负控。⇒ 顶层用例数**不变（64）**——腿折进既有 T49-40（台账计数格
//   因此不动；无新增档）。
// ★ t-31（2026-12-08，修 t-30 代码评审的代码/测试面 #3 / #4 / #5）：
//   ① #3：T49-24d 补设计档 §4.1 三个区间的**字面量**钉法（200/3000 · 30000/3600000 · 1/64）——
//      旧版只用 adapter 常量断言 PUT 面（PUT 实现 import 同一批常量）⇒ 两侧同源漂移时恒绿；
//      现常量一改即红（idle 的 15000 / 3600000 字面量已由 T49-36 钉住）；
//   ② #4：T49-26（一条用例塞七个互不相关的夹具段）按批 42 / t-21 / t-24 先例拆成 T49-26a…f
//      六个独立顶层用例，每段自建夹具、断言逐条保留；
//   ③ #5：模型 / 版本缓存键按 `resolveAntigravityExecutable` 解析后的**真实文件路径**归一
//      （解析失败回落原始串）⇒ 同一 exe 的不同写法共享缓存；新增 T49-44 锁这件事（旧实现下
//      设置页覆盖值刷新的目录对预检不可见 ⇒ MODEL_INVALID 被静默跳过）。
//   ⇒ 顶层用例 64 → 70（新增 T49-44 一条 + 拆分净增五条；台账 docs/test-lifecycle.md §三 计数格
//      同批更新；T-E19 档清单面不变——无新增档）。
// ★ t-31 修复轮（2026-12-08，修 t-31 代码评审 🔴：清扫面把快照缝 deps.fs 误当旧清扫键）：
//   设计档 §8.1 的 `deps.fs = { readdir, stat }` 是**异步快照**缝；旧实现见任何 `deps.fs` 都按旧清扫键
//   处理 ⇒ 异步形状 fail-closed：disable 下 prepare 抛错（信封 RUNNER_UNAVAILABLE）、成功评审的清理
//   返回错误（CLEANUP_FAILED）。现在按**形状**判定：同步六方法齐备 ⇒ 一次性 warn + 照旧使用；
//   readdir/stat 异步快照形状（且不同时具备同步六方法）⇒ 清扫**静默**用缺省面、不 warn；
//   非对象 / 部分同步 / 两者都不是 ⇒ fail-closed 抛错（点名 deps.sweepFs）。T49-26b 因此改腿：
//   `deps.fs={readdir,stat}` 正控（disable 与 respect 都跑通任务、cleanup === null）+ 函数 / 字符串 /
//   部分同步三条负控。⇒ 顶层用例数**不变（70）**（腿折进既有 T49-26b，无新增档）。
// ★ t-32（2026-12-08，修 t-31 代码评审的代码/测试面 #2/#3/#4/#5；文档面 #1/#6/#7 归父侧）：
//   ② cleanupAntigravityWorkspace 在**无条目可清**时先短路（respect 下 tempRoot/linkPath 皆 null）：
//      注入非法清扫面不得把一次成功评审改写成 CLEANUP_FAILED ⇒ 新增 T49-45；
//   ③ snapshotDepsOf 对**非对象** deps.snapshotFs 由「静默回落 fs.promises」改为 fail-closed 抛错并
//      点名（与 deps.sweepFs 的非对象判定对称；对象缺 readdir/stat 仍由 assertFsShape 抛）⇒ 新增 T49-46；
//   ④ 预检的模型缓存 TTL 改走注入时钟（preflight.timers.now，此前写死 Date.now）⇒ 新增 T49-47
//      （过期前 MODEL_INVALID / 过期后跳过，由 deps.now 确定性驱动）；
//   ⑤ T49-26b 再拆成 T49-26b1（陈旧/新鲜清扫 + 旧键 warn/使用）/ T49-26b2（快照形状正控 +
//      disable/respect 端到端）/ T49-26b3（非法形状负控）。
//   ⇒ 顶层用例 70 → 75（新增 3 条 + 拆分净增 2 条；台账 docs/test-lifecycle.md §三 计数格同批更新；
//      T-E19 档清单面不变——无新增档）。
// ★ t-33（2026-12-08，修 t-32 代码评审的 3 条代码项 #5/#6/#7；文档项归父侧）：
//   ⑤ 任务 stdin 的兜底 'error' 监听移进 runGuardedTaskExecutor 包住的 executor：注入/自定义
//      stdin 的 `.on` 抛错不再 reject，与其它 wiring 同一条 RUNNER_UNAVAILABLE 兜底（T49-42 补段）；
//   ⑥ 启动清扫的候选根改 lstatSync 并跳过非 real directory：thincoder-antigravity-* 链接不再被按
//      目标年龄清扫、不穿过链接去动目标里的 repo 条目（T49-26c 补段）；
//   ⑦ 模型发现的 wiring 兜底只在**有 pid** 时 kill / 写「探测进程可能残留」note（T49-17 补段）。
//   ⇒ 顶层用例数**不变（75）**——三条都是既有用例内的腿（台账 docs/test-lifecycle.md §三 计数格
//   因此不动；T-E19 档清单面不变——无新增档）。
// ★ t-34（2026-12-08，修 t-33 代码评审的代码/测试面 #1/#2/#3；文档项 #4/#5 归父侧）：
//   ① abort 分支的清理返回值改捕获并拼进 ABORTED 诊断（旧实现丢弃 ⇒ 删链接/删根失败也读起来像
//      「干净取消」）——T49-12 补「abort + 清理失败 ⇒ 原因可见」一条腿，含「注入缝真的被走到」
//      的前置计数断言（防空转）；② 版本门跳过从 `probe:false` 改名成显式测试缝
//      `__skipVersionProbeForTests`（生产调用点禁止传；T49-16 同步）；③ T49-10 前的注释与夹具
//      对齐（idle 合法值是 §4.1 下界 15000，60 只作 T49-11 的非法值负控）。
//   ⇒ 顶层用例数**不变（75）**（台账 docs/test-lifecycle.md §三 计数格因此不动）。
// ★ t-35（2026-12-08，修 t-34 代码评审的两条代码项 #3/#4；文档项 #1/#2/#5 归父侧）：
//   ③ 版本探测的 `timer.unref` 改**判空 + 判类型**（注入/自定义 deps.setTimeout 返回 undefined / null
//      时不再在 Promise executor 内抛 TypeError ⇒ probeAntigravity 不再 reject）——T49-32 补三档
//      计时器形态（undefined / null / 原始值 42）的腿，含「注入计时器真的被走到」的前置计数断言；
//   ④ fin 的清理分支只在**有 pid** 时追加「可能有残留进程（pid …）」——无 pid 的假子进程 + killTree
//      失败时只写「进程树终止失败」（t-33 #7 在 guard / 模型发现两条路径上立的同一纪律）——T49-38
//      补一条无 pid 的腿（两条否定断言：无「可能有残留进程」、无占位 `pid ?`）。
//   ⇒ 顶层用例数**不变（75）**——两条都是既有用例内的腿（台账 docs/test-lifecycle.md §三 计数格
//   因此不动；T-E19 档清单面不变——无新增档）。
// ★ t-36（2026-12-08，修 t-35 代码评审的代码/测试面 #2/#3/#4/#5；文档项 #6 N-4 口径归父侧）：
//   ② 代理门不再把时间上界交给注入的 probeFn——任务路径与模型发现都在 adapter 侧与
//      `proxyProbeTimeoutMs` 做 race（永不 settle ⇒ PROXY_UNREACHABLE、零子进程）——T49-3 补一条
//      假时钟驱动的「探活永不 settle」腿（变异自证：删掉 race ⇒ 结算护栏红）；
//   ③ T49-17 那条约 130 行、**七段互不相关**的巨型用例按批 42 / t-21 / t-31 先例拆成 **T49-17a…e**
//      （解析 + TTL / 失败面 / close 结算 / 代理门 + 探活抛错 / wiring 兜底 + null child），断言逐条
//      保留 ⇒ 拆分净增 4；
//   ④ `_resetAntigravityCachesForTests` 不再清零 `activeAntigravityTasks`（它是 CONCURRENCY_LIMIT 的
//      **唯一**判定输入），计数另出 `_resetAntigravityConcurrencyForTests`——T49-13 补两条行为腿
//      （缓存复位后并发上限仍生效 / 结算后计数自然归零）；
//   ⑤「现在」统一到 `deps.now`（函数）一种形状：模型发现接受函数、旧 `opts.now` **数值**形兼容一次
//      并 warn；`getCachedAntigravityModels` 的缺省也取 `deps.now()`——T49-17 / T49-47 改用
//      `deps.now`，T49-47 补「旧数值形仍驱动 TTL + 按对象去重告警」两条腿。
//   ⇒ 顶层用例数 **75 → 79**（拆出净增 4；其余三条是既有用例内的腿）——台账
//   docs/test-lifecycle.md §三 计数格与 §七 的 t-36 行同批更新；T-E19 档清单面不变（无新增档）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, statSync, mkdirSync, utimesSync, rmdirSync, unlinkSync, lstatSync, symlinkSync, realpathSync } from "node:fs"
import * as fsp from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, dirname, basename, resolve } from "node:path"
import { fileURLToPath } from "node:url"
process.env.DSH_HOME = ""

import {
  runAntigravityTask, buildAntigravityArgs, buildAntigravityStdin, buildAntigravityTaskText,
  resolveAntigravityCliGlobals, resolveAntigravityExecutable, probeAntigravity,
  parseAntigravityModels, discoverAntigravityModels, getCachedAntigravityModels,
  prepareAntigravityWorkspace, cleanupAntigravityWorkspace, sweepStaleAntigravityRoots,
  antigravityRowLabel, _resetAntigravityCachesForTests, _resetAntigravityConcurrencyForTests,
  activeAntigravityTaskCount, ANTIGRAVITY_MODEL_CACHE_TTL_MS,
  normalizeAntigravityRepoPath,
  // 第四轮修复（🔵 #12）：PUT 面数值边界必须与 adapter 常量同源（一致性腿直接引用它们）。
  ANTIGRAVITY_PROXY_PROBE_MIN_MS, ANTIGRAVITY_PROXY_PROBE_MAX_MS, ANTIGRAVITY_PROXY_PROBE_DEFAULT_MS,
  ANTIGRAVITY_TIMEOUT_MIN_MS, ANTIGRAVITY_TIMEOUT_MAX_MS,
  ANTIGRAVITY_IDLE_MIN_MS, ANTIGRAVITY_MAX_CONCURRENT_MIN, ANTIGRAVITY_MAX_CONCURRENT_MAX,
  // t-16 #9 / #11：结果宽限常量（假计时器腿点名点火）+ idle 值域谓词（唯一权威的单元腿）。
  ANTIGRAVITY_RESULT_SETTLE_GRACE_MS, isValidAntigravityIdleTimeoutMs,
  // t-24 #2：行缓冲上界（负控腿直接用它构造超长行，不另写一份字面量）。
  ANTIGRAVITY_LINE_BUFFER_MAX,
  // ★ t-28 #4：effort=off 的确定性 note（断言直接引用常量，不另写一份字面量）。
  ANTIGRAVITY_EFFORT_OFF_NOTE,
} from "../lib/antigravity-adapter.mjs"
// ★ t-26 #2 / t-27 #2：idle 值域（下界常量 + 谓词）的单一定义住 codex-adapter
// （本档锁「adapter re-export == 唯一定义」：常量值相等 + 谓词是**同一个函数对象**）。
import {
  normalizeRunnerValue,
  ANTIGRAVITY_IDLE_MIN_MS as CODEX_ADAPTER_IDLE_MIN_MS,
  isValidAntigravityIdleTimeoutMs as CODEX_ADAPTER_IDLE_PREDICATE,
} from "../lib/codex-adapter.mjs"
import { parseProxyUrl, probeProxy, maskProxyUrl } from "../lib/proxy-probe.mjs"
import { snapshotWorkspace, diffWorkspace, scopeChangedPaths, formatChangeWarning, _walkFsForTests, _parseGitStatusZForTests } from "../lib/workspace-fingerprint.mjs"
// 集成腿（T49-18/19/20/21/22/24/27/28）：四个机制入口 + 配置面
import { runAdvisorReview, generateDesignToken } from "../lib/advisor.mjs"
import { startConsultSession, cleanupConsultSessions } from "../lib/consult.mjs"
import { runEscalate, clearCodexThread, resolveEscalateAntigravityIdleMs } from "../lib/escalate.mjs"
import { runEngCoder } from "../lib/eng.mjs"
import { sessionState, dropSession } from "../lib/state.mjs"
// t-17 #4：escalate antigravity 的落盘语义（同步 = 内存态 / jobs = 自查落盘）靠盘面观察。
import { loadSessionState } from "../lib/session-store.mjs"
import { mergeGlobalConfig } from "../lib/config-store.mjs"
import { validateGlobalUserConfig, resolveAntigravityModelsExecutable, resolveCodexModelsExecutable } from "../lib/index.mjs"
import { randomUUID } from "node:crypto"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/**
 * 确定性就绪泵（修复 🔵 #16 + 第四轮复查 🔵 #11 后续）：按**就绪条件**推进，就绪即停。
 * ★ 旧实现以「500 次 setImmediate」为界——那是**回合数**上界，不是时间上界：setImmediate 回合
 *   可以在几毫秒内跑完，而夹具的就绪依赖**真实计时器**（假子进程的 `sleep`、版本探测的 close）
 *   与线程池 I/O（临时目录 / 链接）。全量跑（三十多个测试档并行）下这些真实等待被拉长 ⇒ 泵在
 *   就绪前耗尽 ⇒ T49-10 / T49-11 偶发红（单档跑从不复现）。改为**真实墙钟预算**内轮询，每次
 *   让出一整个事件循环回合（计时器相位 + 轮询相位都能推进）：满载只改变等多久，不改变结论。
 */
const PUMP_BUDGET_MS = 20000
async function pumpUntil(ready, label, budgetMs = PUMP_BUDGET_MS) {
  const deadline = Date.now() + budgetMs
  for (;;) {
    if (ready()) return
    if (Date.now() > deadline) {
      assert.fail("就绪等待超时（" + budgetMs + "ms 真实墙钟预算，非固定回合数）【" + label + "】")
    }
    await sleep(1)
  }
}
const mkTmp = (prefix) => mkdtempSync(join(tmpdir(), prefix))
const rmTmp = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* 已清理 */ } }

/**
 * 本次运行**独占**的临时基座（★ t-23 #7，t-22 代码评审 🔵 #7）。
 * 把 TEMP/TMP/TMPDIR 重定向到一个新建空目录 ⇒ 适配器的 `mkdtemp(tmpdir(), "thincoder-antigravity-")`
 * 只能落在这里，「本插件干净根」因此可以**按本次运行**断言（存在过、且已被清理），不再需要
 * 「共享 tmpdir 前后差集」——那种差集会把它测试进程的干净根算进来（`node --test` 默认并行多档 ⇒ 假红）。
 * 必须在 finally 里 restore()（环境变量是进程级状态；同档用例串行执行，故不会互相踩）。
 */
function isolatedTmpBase() {
  const base = mkdtempSync(join(tmpdir(), "thincoder-ag-tmpbase-"))
  const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }
  process.env.TEMP = base
  process.env.TMP = base
  process.env.TMPDIR = base
  return {
    base,
    roots() {
      try { return readdirSync(base).filter((n) => String(n).startsWith("thincoder-antigravity-")) } catch { return [] }
    },
    restore() {
      for (const key of ["TEMP", "TMP", "TMPDIR"]) {
        if (saved[key] === undefined) delete process.env[key]
        else process.env[key] = saved[key]
      }
      rmTmp(base)
    },
  }
}

// —————— 源码级锁的小工具（T49-14c 专用；与夹具无关，故住文件顶部） ——————
// ★ t-22 宿主回归：T49-14c 的「源码零 readdirSync/statSync」只能锁**快照路径**，不能把 adapter 里
//   唯一有意的同步 I/O（启动清扫 sweepStaleAntigravityRoots，t-21 #12）一起判红。豁免因此**绑在
//   真实函数边界上**（花括号配对算出），而不是绑在可随手改宽的标记注释上——「把 sync fs 挪进别的
//   函数」会让锁转红，而清扫自己的同步实现不再误红。
/** 把注释与字符串/模板字面量换成**等长空白**（换行原样保留：索引与行号在原文上仍然成立）。
 *  ★ t-24 #4（t-23 代码评审 🔵 #4）：模板字面量的 `${...}` **插值段保留为代码面**——旧实现把整个
 *  模板（含插值）一起掩掉，`${fs.readdirSync(p)}` 因此能逃过 T49-14c 的「快照路径零 sync fs」锁。
 *  只有字面量文本段被掩掉；插值内可嵌套字符串 / 注释 / 模板（递归扫描）。
 * ★ t-26 #5（t-25 代码评审 🔵 #5）：**正则字面量**也按非代码掩掉（含 [... ] 字符组与转义）。
 *  旧扫描器不认正则 ⇒ /["']/ 的引号会让引号分支吃错长度、/^\/\// 会让 // 注释分支吃错长度，
 *  掩码与原文错位（源码锁的判别力依赖这个掩码器：错位会假红或假绿）。
 */
function maskJsNonCode(src) {
  const s = String(src ?? "")
  const n = s.length
  const out = s.split("")
  // 只把非换行字符换成空格：行号因此仍可直接用于报错（JSDoc 里的大量换行不得被吃掉）。
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (s[k] !== "\n") out[k] = " "
  }
  // 模板字面量：反引号与字面量文本段掩掉；`${ ... }` 的插值表达式按**代码**递归扫描。
  const scanTemplate = (i) => {
    let j = i + 1
    let literalFrom = i
    while (j < n) {
      const ch = s[j]
      if (ch === "\\") { j += 2; continue }
      if (ch === "`") { blank(literalFrom, j + 1); return j + 1 }
      if (ch === "$" && s[j + 1] === "{") {
        blank(literalFrom, j + 2) // 字面量段 + "${"；插值内容从 j+2 起是代码面
        j = scanCode(j + 2, true)
        literalFrom = j // 插值闭括号之后继续是字面量文本
        continue
      }
      j += 1
    }
    blank(literalFrom, n)
    return n
  }
  // ★ t-26 #5：正则字面量的判定与扫描（细节见 maskJsNonCode 的 jsdoc）。
  //  判定用常见启发式：`/` 前一个**代码面**（out 已掩掉注释/字符串）非空白字符若不能结束一个
  //  表达式（运算符 / 开括号 / 分隔符 / 起始位），或前一个词是关键字 ⇒ 正则起点；否则按除法。
  //  正则不得跨行：本行内找不到未转义的闭合 `/` 时回落为普通字符（不吞代码）。
  const prevCodeIndex = (at) => {
    let k = at - 1
    while (k >= 0 && /\s/.test(out[k])) k -= 1
    return k
  }
  const REGEX_PREV_CHARS = "(,=:[!&|?{};+-*%<>~^"
  const REGEX_PREV_WORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new",
    "delete", "void", "throw", "case", "do", "else", "yield", "await"])
  const isRegexStart = (at) => {
    const k = prevCodeIndex(at)
    if (k < 0) return true
    const pc = out[k]
    if (REGEX_PREV_CHARS.indexOf(pc) >= 0) return true
    if (!/[A-Za-z_$]/.test(pc)) return false
    let w = k
    while (w >= 0 && /[A-Za-z0-9_$]/.test(out[w])) w -= 1
    return REGEX_PREV_WORDS.has(out.slice(w + 1, k + 1))
  }
  const scanRegex = (at) => {
    let j = at + 1
    let inClass = false
    while (j < n) {
      const c = s[j]
      if (c === "\\") { j += 2; continue }
      if (c === "\n" || c === "\r") return -1
      if (inClass) { if (c === "]") inClass = false; j += 1; continue }
      if (c === "[") { inClass = true; j += 1; continue }
      if (c === "/") {
        let k = j + 1
        while (k < n && /[A-Za-z]/.test(s[k])) k += 1
        return k
      }
      j += 1
    }
    return -1
  }
  const scanCode = (from, stopAtBrace) => {
    let i = from
    let depth = 0
    while (i < n) {
      const ch = s[i]
      const nx = s[i + 1]
      if (ch === "/" && nx === "/") {
        const j = s.indexOf("\n", i)
        const end = j < 0 ? n : j
        blank(i, end); i = end; continue
      }
      if (ch === "/" && nx === "*") {
        const j = s.indexOf("*/", i + 2)
        const end = j < 0 ? n : j + 2
        blank(i, end); i = end; continue
      }
      // ★ t-26 #5（t-25 代码评审 🔵 #5）：正则字面量状态——见上方 isRegexStart 的说明。
      if (ch === "/" && isRegexStart(i)) {
        const end = scanRegex(i)
        if (end > 0) { blank(i, end); i = end; continue } // 找不到闭合 / ⇒ 回落为普通字符（除法）
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1
        while (j < n) {
          if (s[j] === "\\") { j += 2; continue }
          if (s[j] === ch) { j += 1; break }
          j += 1
        }
        const end = Math.min(j, n)
        blank(i, end); i = end; continue
      }
      if (ch === "`") { i = scanTemplate(i); continue }
      if (stopAtBrace) {
        if (ch === "{") depth += 1
        else if (ch === "}") {
          if (depth === 0) return i + 1 // 吃掉与本插值配对的闭括号
          depth -= 1
        }
      }
      i += 1
    }
    return n
  }
  scanCode(0, false)
  return out.join("")
}
/** 取 `function <name>(...) {...}` 的**函数体**区间（定位在掩码文本上做，索引对原文成立）。 */
function functionBodyRange(src, name) {
  const masked = maskJsNonCode(src)
  const head = new RegExp("function\\s+" + name + "\\s*\\(").exec(masked)
  if (!head) return null
  let p = head.index + head[0].length - 1 // 形参表的 "("
  let depth = 0
  let closeParen = -1
  for (; p < masked.length; p++) {
    const c = masked[p]
    if (c === "(") depth += 1
    else if (c === ")") { depth -= 1; if (depth === 0) { closeParen = p; break } }
  }
  if (closeParen < 0) return null
  const open = masked.indexOf("{", closeParen)
  if (open < 0) return null
  let braces = 0
  for (let j = open; j < masked.length; j++) {
    const c = masked[j]
    if (c === "{") braces += 1
    else if (c === "}") {
      braces -= 1
      if (braces === 0) return { start: open, end: j + 1 }
    }
  }
  return null
}
/** 同步 fs 的**调用点**（`readdirSync(` / `statSync(`）——导入绑定与对象简写不算「使用了同步 I/O」。 */
function syncFsCallSites(masked) {
  const hits = []
  const re = /(?<![\w$])(readdirSync|statSync)\s*\(/g
  let m
  while ((m = re.exec(masked)) !== null) hits.push({ index: m.index, token: m[1] + "(" })
  return hits
}
/**
 * **改名导入**的同步 fs 绑定（`import { readdirSync as rd } from "node:fs"`）。
 * ★ t-24 #4（t-23 代码评审 🔵 #4）：改名后调用点不再是「原名 + (」的形状 ⇒ `syncFsCallSites` 抓不到；
 * 必须单独锁导入面。只在**代码面**（掩码区前缀恰为 import，注释/字符串里的同形文本不算）
 * 且 specifier 真的来自 `node:fs` 时命中。
 * @param {string} src
 * @returns {{index: number, token: string}[]}
 */
function syncFsAliasedImports(src) {
  const text = String(src ?? "")
  const masked = maskJsNonCode(text)
  const hits = []
  const re = /import\s*\{([^}]*)\}\s*from\s*["'](?:node:)?fs["']/g
  let m
  while ((m = re.exec(text)) !== null) {
    if (masked.slice(m.index, m.index + 6) !== "import") continue // 注释/字符串里的同形文本不算
    for (const part of m[1].split(",")) {
      const am = /(readdirSync|statSync)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(part)
      if (am) hits.push({ index: m.index, token: am[1] + " as " + am[2] })
    }
  }
  return hits
}

/** 假子进程：handler(args, calls) → { events, afterExit, exitCode, hang, exitDelay, close, closeDelay }。 */
function makeSpawn(handler) {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options, stdinWrites: [] }
    calls.push(rec)
    const child = new EventEmitter()
    // 假 pid 必须**不可能**命中真实进程组：killTree 的 POSIX 分支会先试 process.kill(-pid)，
    // 低段 pid（如 4002）在长跑主机上可能真的是某个进程组的 pgid ⇒ 既可能误杀真实进程、
    // 也让「是否真的走了 child.kill 回落」变得不确定。超出 pid_max 的值恒 ESRCH ⇒ 回落确定。
    child.pid = 2_100_000_000 + calls.length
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

/**
 * 设计档 §7.2 / 需求 US-7：**任何**失败信封的 diagnostics 都必须带固定字段
 * （phase · elapsedMs · proxy 掩码 · model/effort · cwd）——预检期各分支也不例外
 * （t-14 #2：旧实现 RUNNER_UNAVAILABLE / MODEL_INVALID / CONCURRENCY_LIMIT / INVALID_MODE
 * 各写各的字符串，缺 elapsedMs / proxy / cwd）。
 * 变异自证：把某一支改回手写字符串（不带这些字段）⇒ 该腿必红；字段名打错 ⇒ 必红。
 */
function assertPreflightDiag(env, label) {
  const diag = String(env?.diagnostics ?? "")
  for (const field of ["phase=", "elapsedMs=", "proxy=", "model=", "effort=", "cwd="]) {
    assert.ok(diag.includes(field), label + " 的 diagnostics 必须含 " + field + "：" + diag)
  }
  assert.ok(/elapsedMs=\d+/.test(diag), label + " 的 elapsedMs 必须是数字：" + diag)
  assert.ok(!diag.includes("undefined"), label + " 的诊断不得出现 undefined：" + diag)
}

/**
 * 确定性计时器/时钟（第四轮修复 🔵 #11）：只经 deps 注入给 **adapter 任务路径**
 * （deps.now / setTimeout / setInterval / clear*）；夹具自己的事件泵仍用真实
 * setImmediate / sleep，互不干扰。计时器只在测试点火时执行 ⇒ 超时判定不再与真实墙钟竞争。
 */
function makeFakeTimers(startAt = 1_000_000) {
  let clock = startAt
  let seq = 0
  let nowCalls = 0
  const timeouts = []
  const intervals = []
  const deps = {
    now() { nowCalls += 1; return clock },
    setTimeout(fn, ms) { const rec = { id: ++seq, fn, ms: Number(ms) || 0, cleared: false }; timeouts.push(rec); return rec.id },
    clearTimeout(id) { const rec = timeouts.find((t) => t.id === id); if (rec) rec.cleared = true },
    setInterval(fn, ms) { const rec = { id: ++seq, fn, ms: Number(ms) || 0, cleared: false }; intervals.push(rec); return rec.id },
    clearInterval(id) { const rec = intervals.find((t) => t.id === id); if (rec) rec.cleared = true },
  }
  return {
    deps,
    advance(ms) { clock += ms },
    get nowCalls() { return nowCalls },
    pendingTimeout(ms) { return timeouts.find((t) => t.ms === ms && !t.cleared) },
    activeInterval() { const live = intervals.filter((t) => !t.cleared); return live.length > 0 ? live[live.length - 1] : undefined },
    fire(rec) { return rec.fn() },
  }
}

/**
 * 结算上界（只作**失败护栏**，不是结算机制）：假时钟腿若因子真缺陷没被点火/未命中判据，
 * 直接 await 会永久挂住整个档；这里用一条真实计时器把「永不结算」变成明确失败。
 * ★ 第四轮复查（🔵 #11 后续）：预算取**远大于**实际结算耗时（点火后只剩 killTree/结算的
 * microtask 级工作），因此它不会成为「负载下会输」的时序断言——满载只是同一毫秒级工作的延迟。
 */
function settleWithin(promise, ms, label) {
  return new Promise((resolve, reject) => {
    // **不 unref**：护栏必须自己把事件循环撑住，否则「永挂」会退化成进程静默退出而不是明确失败。
    const timer = setTimeout(() => reject(new Error("未在 " + ms + "ms 内结算【" + label + "】")), ms)
    promise.then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e) => { clearTimeout(timer); reject(e) },
    )
  })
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
      { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file, proxyProbeTimeoutMs: 200 } } },
    )
    assert.equal(env.code, "PROXY_UNREACHABLE")
    assert.equal(env.ok, false)
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0, "代理门失败 ⇒ 任务子进程必须为 0")
    assert.equal(sp.calls.length, 0, "预检在代理门之前不产生任何子进程（版本探测在代理门之后）")
    // t-14 #2：预检期失败信封必须带设计档 §7.2 固定字段（旧实现只有 phase + error）
    assertPreflightDiag(env, "PROXY_UNREACHABLE(probe)")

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
    assertPreflightDiag(envTok, "PROXY_UNREACHABLE(parse)")
    assert.ok(!envTok.diagnostics.includes("SECRET-TOKEN-42"), "不可解析 URL 的 token 不得原样进诊断：" + envTok.diagnostics)
    assert.ok(envTok.diagnostics.includes("token=***"), "token 必须被掩码：" + envTok.diagnostics)
    assert.ok(envTok.diagnostics.includes("x=keep"), "非敏感 query 原样保留：" + envTok.diagnostics)
    assert.equal(spTok.calls.length, 0, "不可解析 ⇒ 零子进程（代理门仍 fail-closed）")

    // ★ t-16 #3（t-15 代码评审 🟡 #3）：**任务路径**的探活抛错同样必须收敛成 PROXY_UNREACHABLE
    //   信封（旧实现没有 try/catch ⇒ runAntigravityTask reject，四个机制拿不到 §7.1 的码与
    //   「零子进程」保证）。负控：注入自定义 probeProxy 直接抛。
    _resetAntigravityCachesForTests()
    const spThrow = makeSpawn(() => ({}))
    const envThrow = await runAntigravityTask(
      {
        spawn: spThrow.spawn, platform: process.platform, env: { PATH: "" },
        probeProxy: async () => { throw new Error("probe boom 42") },
      },
      { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file } } },
    )
    assert.equal(envThrow.ok, false, "探活抛错不得判成功")
    assert.equal(envThrow.code, "PROXY_UNREACHABLE", "探活抛错 = 代理门失败（不得让 Promise reject）：" + envThrow.code)
    assert.ok(String(envThrow.diagnostics).includes("probe boom 42"), "抛错原文必须可见：" + envThrow.diagnostics)
    assert.ok(String(envThrow.diagnostics).includes("proxy="), "掩码 proxy 必须可见：" + envThrow.diagnostics)
    assertPreflightDiag(envThrow, "PROXY_UNREACHABLE(probe-throw)")
    assert.equal(spThrow.calls.length, 0, "探活抛错 ⇒ 零子进程（含版本探测）")

    // ★ t-21 #4（t-20 代码评审 🟡 #4）：设计档 §10 的 T49-3 断言列点名「代理门 ≤3s」/ N-4
    //   「探活 ≤1.5s」，但此前**没有任何** timeoutMs 机器检查。这里捕获注入探活收到的预算：
    //   ① 必等于配置的 proxyProbeTimeoutMs；② 必 ≤ ANTIGRAVITY_PROXY_PROBE_MAX_MS（3000）；
    //   ③ 默认值锁 1500（N-4 / 设计档 §4.1 的「探活 ≤1.5s」，常量漂移 ⇒ 红）。
    //   只断言「传进去的预算」，不测真实墙钟 ⇒ 无新增时序 flake（注入探活立即返回）。
    _resetAntigravityCachesForTests()
    let probeArgs = null
    const spGate = makeSpawn(() => ({}))
    const envGate = await runAntigravityTask(
      {
        spawn: spGate.spawn, platform: process.platform, env: { PATH: "" },
        probeProxy: async (a) => { probeArgs = a; return { ok: false, error: "ECONNREFUSED" } },
      },
      { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file, proxyProbeTimeoutMs: 200 } } },
    )
    assert.equal(envGate.code, "PROXY_UNREACHABLE")
    assert.ok(probeArgs, "代理门必须真的探活（零子进程承诺的前提）")
    assert.equal(probeArgs.timeoutMs, 200, "探活预算必须等于配置的 proxyProbeTimeoutMs：" + JSON.stringify(probeArgs))
    assert.ok(probeArgs.timeoutMs <= ANTIGRAVITY_PROXY_PROBE_MAX_MS,
      "代理门必须 ≤ " + ANTIGRAVITY_PROXY_PROBE_MAX_MS + "ms（N-4 / 设计档 T49-3「代理门 ≤3s」）")
    assert.equal(ANTIGRAVITY_PROXY_PROBE_DEFAULT_MS, 1500, "N-4 / 设计档 §4.1：探活默认 1500ms 不得漂移")
    assert.equal(spGate.calls.length, 0, "代理门失败 ⇒ 零子进程")

    // ★ t-36 #2（t-35 代码评审 🔵 #2）：注入/自定义探活**永不 settle** 时，时间上界不得只靠
    //   probeFn 自己——旧实现把上界完全交给注入实现 ⇒ 整段预检永久挂住、任务路径一直占着并发槽
    //   （§5.2 的 fail-fast 与 N-4「失败快、超时有界」同时失效）。现在 adapter 侧按
    //   proxyProbeTimeoutMs 做 race：预算到点 ⇒ PROXY_UNREACHABLE + 零子进程。
    //   假时钟驱动（无新增时序 flake）；变异自证：删掉 race ⇒ settleWithin 护栏在「未结算」上红。
    _resetAntigravityCachesForTests()
    let neverSettleCalls = 0
    const spNever = makeSpawn(() => ({}))
    const fakeGate = makeFakeTimers()
    const runNever = runAntigravityTask(
      {
        spawn: spNever.spawn, platform: process.platform, env: { PATH: "" }, ...fakeGate.deps,
        probeProxy: () => { neverSettleCalls += 1; return new Promise(() => {}) },
      },
      {
        taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" },
        config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file, proxyProbeTimeoutMs: 200 } },
      },
    )
    await pumpUntil(() => !!fakeGate.pendingTimeout(200),
      "T49-3 代理门的 adapter 侧上界计时器必须出现在注入面", 2000)
    await fakeGate.fire(fakeGate.pendingTimeout(200))
    const envNever = await settleWithin(runNever, 5000, "T49-3 探活永不 settle 时的 adapter 侧兜底")
    assert.equal(neverSettleCalls, 1, "注入的探活必须真的被走到（否则本节空转）：" + neverSettleCalls)
    assert.equal(envNever.ok, false, "探活永不 settle 不得判成功")
    assert.equal(envNever.code, "PROXY_UNREACHABLE", "adapter 侧预算到点 = 代理门失败：" + envNever.code)
    assert.ok(String(envNever.diagnostics).includes("adapter 侧上界"),
      "诊断必须点名这是 adapter 侧兜底（不是代理真的拒连）：" + envNever.diagnostics)
    assert.ok(String(envNever.diagnostics).includes("200ms"),
      "诊断必须点名实际预算值：" + envNever.diagnostics)
    assertPreflightDiag(envNever, "PROXY_UNREACHABLE(probe-never-settles)")
    assert.equal(spNever.calls.length, 0, "探活不 settle ⇒ 零子进程（含版本探测）")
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
      { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file } } },
    )
    assert.equal(env.code, "RUNNER_UNAVAILABLE")
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0, "版本探测失败 ⇒ 不得起任务子进程")
    assert.ok(sp.calls.some((c) => c.args.includes("--version")), "版本探测本身确实发生了（且只在代理门之后）")
    // t-14 #2：版本分支同样带 §7.2 固定字段
    assertPreflightDiag(env, "RUNNER_UNAVAILABLE(version)")

    // t-14 #2：**可执行解析失败**（RUNNER_UNAVAILABLE 的另一支）同样要带固定字段，且零子进程
    _resetAntigravityCachesForTests()
    const spExe = makeSpawn(() => ({}))
    const envExe = await runAntigravityTask(baseDeps(spExe.spawn), {
      taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" },
      // 不存在的**带分隔符**路径 ⇒ resolveExecutableFile 返回 null（裸名在非 win32 下会原样返回，
      // 那个分支要到 spawn 才失败，不属于「可执行解析失败」）
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file.replace(/\\/g, "/") + ".nope" } },
    })
    assert.equal(envExe.code, "RUNNER_UNAVAILABLE", envExe.diagnostics)
    assertPreflightDiag(envExe, "RUNNER_UNAVAILABLE(executable)")
    assert.equal(spExe.calls.length, 0, "可执行解析失败 ⇒ 零子进程（含版本探测）")

    // ★ t-28 #5（t-27 代码评审 🔵 #5）：版本探测的 `await` 必须接住**注入子进程 wiring 抛错**——
    //   probeAntigravity 的 Promise executor 只把 spawn 包在 try 内，`child.on("error", …)` 等接线在
    //   try 之外；注入的假子进程缺 `.on` 时 executor 同步抛 ⇒ rejection。旧实现让它冒泡出
    //   runAntigravityTask（四个机制拿异常而非 §7.1 信封，与 runGuardedTaskExecutor 的「永不 reject」
    //   口径不一致）。变异自证：删掉该 await 的 try/catch ⇒ 本段变 rejection ⇒ 运行整体红。
    _resetAntigravityCachesForTests()
    const brokenProbeCalls = []
    const brokenSpawn = (file2, args2) => { brokenProbeCalls.push(args2.slice()); return {} }
    let brokenEnv = null
    let brokenReject = null
    try {
      brokenEnv = await runAntigravityTask(
        { spawn: brokenSpawn, platform: process.platform, env: { PATH: "" }, probeProxy: okProxy },
        { taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000, runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file } } },
      )
    } catch (e) { brokenReject = e }
    assert.equal(brokenReject, null,
      "版本探测 wiring 抛错不得让 runAntigravityTask reject（永不 reject）：" + (brokenReject && brokenReject.message))
    assert.equal(brokenEnv.ok, false, "探测 wiring 抛错不得判成功")
    assert.equal(brokenEnv.code, "RUNNER_UNAVAILABLE", "兜底码保持 RUNNER_UNAVAILABLE：" + brokenEnv.code)
    assert.ok(String(brokenEnv.userMessage).includes("宿主侧判定"),
      "人话必须区分宿主侧 wiring 异常（不得误导去查 agy.exe）：" + brokenEnv.userMessage)
    assert.ok(String(brokenEnv.diagnostics).includes("host-side judgement"),
      "诊断首段必须前置 host-side judgement：" + brokenEnv.diagnostics)
    assert.ok(String(brokenEnv.diagnostics).includes("version probe error"),
      "诊断必须点名 version probe error：" + brokenEnv.diagnostics)
    assertPreflightDiag(brokenEnv, "RUNNER_UNAVAILABLE(version-probe-wiring)")
    assert.equal(brokenProbeCalls.filter((a) => a.includes("--input-format")).length, 0,
      "探测 wiring 抛错 ⇒ 零任务子进程")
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

  // ★ t-28 #4（t-27 代码评审 🔵 #4 / 设计档 §4.1 effort 行「`off` ⇒ 不传 + note」）：argv 不传
  //   --effort 是契约，但**必须留一条确定性 note**——旧实现静默丢弃，用户选了 off 却拿到 CLI 默认档，
  //   结果面看不出「推理其实没关」。断言 note 常量原样出现在诊断里；负控 = 非 off 不得出现。
  _resetAntigravityCachesForTests()
  const runEffort = async (effort) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("ok") }))
    const env = await runAntigravityTask(baseDeps(sp.spawn), {
      taskText: "x", cwd: tmpdir(), mode: "write", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", effort } },
    })
    return { env, task: sp.calls.find((c) => c.args.includes("--input-format")) }
  }
  const effortOff = await runEffort("off")
  assert.equal(effortOff.env.ok, true, effortOff.env.code + " " + effortOff.env.diagnostics)
  assert.ok(effortOff.task, "effort=off 的任务子进程必须存在")
  assert.ok(!effortOff.task.args.includes("--effort"), "effort=off ⇒ argv 不传 --effort")
  assert.ok(String(effortOff.env.diagnostics).includes("effortNote=" + ANTIGRAVITY_EFFORT_OFF_NOTE),
    "effort=off 必须带确定性 note（设计档 §4.1「off ⇒ 不传 + note」）：" + effortOff.env.diagnostics)
  const effortHigh = await runEffort("high")
  assert.equal(effortHigh.env.ok, true, effortHigh.env.code + " " + effortHigh.env.diagnostics)
  assert.ok(effortHigh.task.args.includes("--effort") && effortHigh.task.args.includes("high"),
    "effort=high ⇒ argv 必须传 --effort high：" + JSON.stringify(effortHigh.task.args))
  assert.ok(!String(effortHigh.env.diagnostics).includes("effortNote="),
    "effort 非 off 不得出现 effortNote（负控）：" + effortHigh.env.diagnostics)
  // 预检期失败信封走 preflightDiagLine，同样必须带这条 note（两处同源；INVALID_MODE 零子进程）。
  const spPreflightOff = makeSpawn(() => ({}))
  const preflightOff = await runAntigravityTask(baseDeps(spPreflightOff.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "readonly", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", effort: "off" } },
  })
  assert.equal(preflightOff.code, "INVALID_MODE")
  assert.ok(String(preflightOff.diagnostics).includes("effortNote=" + ANTIGRAVITY_EFFORT_OFF_NOTE),
    "预检期失败信封也必须带 effort=off 的 note：" + preflightOff.diagnostics)
  assert.equal(spPreflightOff.calls.length, 0, "INVALID_MODE ⇒ 零子进程（note 不得靠子进程产生）")

  // 第四轮修复（🔵 #5）：入口单点裁决——未知 mode 返回固定 INVALID_MODE、**零子进程**；
  // 旧实现把任何非 "write" 静默当 "plan"（写机制漏传 ⇒ 只读成功，eng 还会合并 touched）。
  _resetAntigravityCachesForTests()
  const exe = fakeExe()
  try {
    const sp = makeSpawn(() => ({}))
    const env = await runAntigravityTask(baseDeps(sp.spawn), {
      taskText: "x", cwd: exe.dir, mode: "readonly", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file } },
    })
    assert.equal(env.ok, false)
    assert.equal(env.code, "INVALID_MODE", "未知 mode 必须给固定错误码：" + env.code)
    assert.ok(String(env.userMessage).includes("plan|write"), env.userMessage)
    assert.equal(sp.calls.length, 0, "未知 mode ⇒ 零子进程（含版本探测）")
    // t-14 #2：mode 分支的诊断也要带 §7.2 固定字段（旧实现只有 phase + mode）
    assertPreflightDiag(env, "INVALID_MODE")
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
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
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
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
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
  // ★ t-16 #10（t-15 代码评审 🔵 #10）：旧断言只排除 tmpdir() 本身（任何别的值都通过，
  // 包括误传项目根）⇒ 锁不住「干净临时根」语义。改为形态断言：系统临时目录的**直接子目录**，
  // 且名字带 prepareAntigravityWorkspace 的 mkdtemp 固定前缀。
  assert.equal(dirname(taskCall.options.cwd), tmpdir(), "干净根必须是系统临时目录的直接子目录：" + taskCall.options.cwd)
  assert.ok(basename(taskCall.options.cwd).startsWith("thincoder-antigravity-"),
    "干净根名必须带本插件前缀：" + taskCall.options.cwd)
  assert.notEqual(taskCall.options.cwd, tmpdir(), "干净根不是临时目录本身")
  assert.equal(taskCall.options.env.HTTPS_PROXY, "http://127.0.0.1:7897")
  // ★ 批 55（2026-12-09 真机实测）：agy 只认 `AGY_PROXY`（官方 agy.cmd 亦设它）；缺它时 agy
  //   **不走代理**，Google 侧看到直连 IP ⇒ 403 "Verify your account"（伪装成账号问题）。
  assert.equal(taskCall.options.env.AGY_PROXY, "http://127.0.0.1:7897", "agy 专用代理变量必须设：缺它 agy 不路由")
  assert.equal(taskCall.options.env.ALL_PROXY, undefined, "ALL_PROXY 仍按既定口径清除（实测 AGY_PROXY 单独即够）")

  // 修复（🟡 #6）：response 纯空白但 text_delta 有真实文本 ⇒ 不得误判 NO_OUTPUT。
  _resetAntigravityCachesForTests()
  const spW = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("   ") }))
  const envW = await runAntigravityTask(baseDeps(spW.spawn), {
    taskText: "do it", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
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
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(envLate.code, "OK", "exit 后到达的 result 必须仍被结算：" + envLate.code + " " + envLate.diagnostics)
  assert.equal(envLate.text, "late result")
  assert.equal(envLate.conversationId, "conv-late")

  // 第三轮评审 🟡 #2（b）：result 已到但进程**不退出**（无 exit / close）⇒ 短宽限内结算，
  // 不得等满墙钟。★ t-16 #9（t-15 代码评审 🔵 #9）：**不再用真实墙钟断言**（负载下唯一的新时序腿）
  // ——改注入假计时器，点名点火 ANTIGRAVITY_RESULT_SETTLE_GRACE_MS，并断言该宽限定时器确实
  // 被武装过（不是「反正很快结算」的恒真形态）；墙钟定时器同时在场（宽限不是唯一守卫）。
  _resetAntigravityCachesForTests()
  const spNoExit = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "result", status: "SUCCESS", response: "no exit yet" }) + "\n" }], hang: true }))
  const graceFake = makeFakeTimers()
  const runNoExit = runAntigravityTask(baseDeps(spNoExit.spawn, { ...graceFake.deps }), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 60000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  await pumpUntil(() => !!graceFake.pendingTimeout(ANTIGRAVITY_RESULT_SETTLE_GRACE_MS), "T49-7 result 宽限定时器已武装")
  assert.ok(graceFake.pendingTimeout(60000), "墙钟定时器仍须在（宽限只负责「result 后不退出」）")
  await graceFake.fire(graceFake.pendingTimeout(ANTIGRAVITY_RESULT_SETTLE_GRACE_MS))
  const envNoExit = await settleWithin(runNoExit, 10000, "T49-7 result 宽限点火")
  assert.equal(envNoExit.code, "OK", "result 后的短宽限必须结算：" + envNoExit.code + " " + envNoExit.diagnostics)
})

// ★ t-19 #6（t-18 代码评审 🔵 #6）：代理门判定与运行时 env 必须**逐键一致**——只覆写大写的
// HTTPS_PROXY/HTTP_PROXY/NO_PROXY 挡不住宿主残留的小写形态与 ALL_PROXY/all_proxy（POSIX 的
// Node 生态可能优先采用它们）⇒ 预检 URL 与实际运行 URL 可能不同（设计档 §6.1 的核心承诺）。
// 任务路径与模型发现路径必须走同一条 env 构造。
test("T49-29 代理 env：ALL_PROXY/all_proxy 清除 + 大小写形态同 URL（任务 / 模型发现 / 版本探测三条路径）", async () => {
  _resetAntigravityCachesForTests()
  const proxyUrl = "http://127.0.0.1:7897"
  const hostile = {
    PATH: "",
    HTTPS_PROXY: "http://stale-host:9999", https_proxy: "http://old:9999",
    HTTP_PROXY: "http://stale-host:9999", http_proxy: "http://old:9999",
    ALL_PROXY: "socks5://10.9.9.9:1080", all_proxy: "socks5://10.9.9.9:1080", no_proxy: "*",
  }
  const assertProxyEnv = (childEnv, label, expected = proxyUrl) => {
    for (const key of ["ALL_PROXY", "all_proxy"]) {
      assert.ok(!(key in childEnv), label + "：子进程 env 必须删除 " + key + "（否则运行时可能绕过代理门）")
    }
    for (const key of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) {
      assert.equal(childEnv[key], expected, label + "：" + key + " 必须与预检探活同一 URL")
    }
    for (const key of ["NO_PROXY", "no_proxy"]) {
      assert.equal(childEnv[key], "localhost,127.0.0.1,::1", label + "：" + key + " 必须是同一 no-proxy 集合")
    }
  }
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("ok") }))
  const env = await runAntigravityTask(baseDeps(sp.spawn, { env: hostile }), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.code, "OK", env.diagnostics)
  assertProxyEnv(sp.calls.find((c) => c.args.includes("--input-format")).options.env, "任务路径")

  // 模型发现（agy models）与任务同一条构造 —— 旧实现只有大写覆写，本腿对小写/ALL_PROXY 必红。
  _resetAntigravityCachesForTests()
  const spModels = makeSpawn(() => ({ events: [{ data: "m1\tModel One\n" }] }))
  // ★ 批 53（D3）：模型发现同样**代理必配**——夹具补上 proxyUrl（未配 ⇒ PROXY_NOT_CONFIGURED）。
  const found = await discoverAntigravityModels(
    { spawn: spModels.spawn, platform: "linux", env: hostile, probeProxy: okProxy, config: { antigravityCli: { proxyUrl } } },
    { proxyUrl: "http://127.0.0.1:7897", executable: "agy", refresh: true },
  )
  assert.equal(found.ok, true, JSON.stringify(found))
  const modelsCall = spModels.calls.find((c) => c.args.includes("models"))
  assert.ok(modelsCall, "模型发现子进程必须存在")
  assertProxyEnv(modelsCall.options.env, "模型发现路径")

  // ★ t-23 #4（t-22 代码评审 🔵 #4）：**版本探测**是第三条子进程，旧实现直接 {...deps.env} ⇒
  //   宿主残留的 ALL_PROXY / 小写代理键原样继承（§6.1「预检与运行同一 URL」在探测上出现缺口）。
  _resetAntigravityCachesForTests()
  const explicitProxy = "http://127.0.0.1:7123"
  const spVer = makeSpawn(() => ({ events: [{ data: "1.5.24\n" }] }))
  const vp = await probeAntigravity({ spawn: spVer.spawn, platform: "linux", env: hostile }, "agy", { proxyUrl: explicitProxy })
  assert.equal(vp.ok, true, JSON.stringify(vp))
  const verCall = spVer.calls.find((c) => c.args.includes("--version"))
  assert.ok(verCall, "版本探测子进程必须存在")
  assertProxyEnv(verCall.options.env, "版本探测路径", explicitProxy)
  assert.equal(verCall.options.env.PATH, "", "env 构造只动代理键，其它宿主变量原样保留")

  // ★ 修复轮 #3（第 1 轮代码评审 🟡 #3）：未给 proxyUrl 时**不得回落到任何内置代理**——旧实现
  //   回落 127.0.0.1:7897（D3 的同一承诺被第三条子进程破坏：漏传 proxyUrl 的新调用点会静默构造
  //   用户没配过的代理）。当前语义 = **只清不设**：宿主残留的代理键仍全部删除，但不写入任何地址。
  _resetAntigravityCachesForTests()
  const spVerDefault = makeSpawn(() => ({ events: [{ data: "1.5.24\n" }] }))
  const vpDefault = await probeAntigravity({ spawn: spVerDefault.spawn, platform: "linux", env: hostile }, "agy")
  assert.equal(vpDefault.ok, true, JSON.stringify(vpDefault))
  const verDefaultCall = spVerDefault.calls.find((c) => c.args.includes("--version"))
  assert.ok(verDefaultCall, "版本探测子进程必须存在（缺省 proxyUrl 分支）")
  const defaultEnv = verDefaultCall.options.env
  for (const key of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy", "NO_PROXY", "no_proxy"]) {
    assert.equal(defaultEnv[key], undefined,
      "缺省 proxyUrl 不得设置任何代理键（回落 127.0.0.1:7897 ⇒ 本腿红）：" + key + "=" + JSON.stringify(defaultEnv[key]))
  }
  assert.equal(defaultEnv.PATH, "", "env 构造只清代理键，其它宿主变量原样保留")
})

// ————————————— T49-8：result ERROR（exit 0） —————————————

test("T49-8 result ERROR + exit 0 ⇒ PROCESS_ERROR（exit code 不参与成功判定）", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "invalid model" }) + "\n" }], exitCode: 0 }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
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
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.code, "PROTOCOL_ERROR")
  assert.ok(env.diagnostics.includes("no result event"), env.diagnostics)
  assert.ok(env.diagnostics.includes("stderr-tail-42"), "stderr 尾部必须可见：" + env.diagnostics)

  // t-13 #6（第五轮评审 🔵 #6）：成功状态是**精确闭集 SUCCESS**（设计档 §4.5）——OK / SUCCEEDED /
  // 小写 success / 任何未知 status 都必须 PROTOCOL_ERROR；旧实现把 OK/SUCCEEDED 当成功
  // （带 error 的 OK 信封 fail-open），并且 toUpperCase 归一还会接受小写写法。
  for (const status of ["OK", "SUCCEEDED", "success", "success-ish"]) {
    _resetAntigravityCachesForTests()
    const spFake = makeSpawn((args) => (args.includes("--version")
      ? { events: [{ data: "1.5.24\n" }] }
      : { events: [{ data: JSON.stringify({ event: "result", status, response: "looks-fine", error: "not in the closed set" }) + "\n" }] }))
    const envFake = await runAntigravityTask(baseDeps(spFake.spawn), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    })
    assert.equal(envFake.ok, false, "status=" + status + " 不得判成功（fail-open 回归）")
    assert.equal(envFake.code, "PROTOCOL_ERROR", "status=" + status + " 必须走 PROTOCOL_ERROR")
    assert.ok(envFake.diagnostics.includes("unrecognized result.status"), envFake.diagnostics)
  }
})

// ————————————— T49-10：墙钟超时 —————————————

// t-13 #12（第五轮评审 🔵 #12）：两条腿依赖真实计时器（timeoutMs 80 / idle 15000（§4.1 值域
// **下界**；真实计时器下实际触发约 18.75s，见 T49-11 的夹具注释）），若看门狗被改坏，缺 test 级
// 上界会**挂死整个套件**。上界 30s 远大于实际结算（毫秒级），只把「永不结算」变成干净红——
// 行为零改动。
// ★ t-34 #3（t-33 代码评审 🔵 #3）：旧注释写「idle 60+2000」，那是 t-14 #4 之前的夹具读数——
// 60 已被 §4.1 值域（0 或 15000..3600000）判**非法**，现在只作 T49-11 的负控（非法行级值不得
// 生效），合法夹具取的是下界 15000。
test("T49-10 墙钟超时 ⇒ kill + TIMEOUT + 最后事件", { timeout: 30000 }, async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "step_update", text_delta: "last-event" }) + "\n" }], hang: true }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 80,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.code, "TIMEOUT", "墙钟到点必须结算（{timeout:30000} 只是防挂死上界，不参与判定）")
  const taskCall = sp.calls.filter((c) => c.args.includes("--input-format"))[0]
  assert.ok(taskCall, "任务子进程存在")
  assert.ok(env.diagnostics.includes("timeoutMs=80"), env.diagnostics)
  // ★ t-19 #4（t-18 代码评审 🔵 #4）：标题承诺的「最后事件」此前**没有任何断言**——§5.5 要求
  //   超时诊断含最后事件与部分文本；尾部配额或 partial-text 回退被改坏时旧腿仍全绿。
  //   最后一条 CLI 事件（step_update 的 text_delta）必须能从部分文本或诊断尾部读到。
  const lastEventVisible = String(env.diagnostics ?? "") + "\n" + String(env.text ?? "")
  assert.ok(lastEventVisible.includes("last-event"),
    "超时必须保留最后一条 CLI 事件（部分文本或诊断尾部）：" + lastEventVisible.slice(-260))
  // ★ t-15 #5（US-7 / 设计档 §4.7）：TIMEOUT 人话必须带**可操作建议**（旧实现只写现象）。
  assert.ok(String(env.userMessage).includes("调大超时"), "TIMEOUT 建议缺「调大超时」：" + env.userMessage)
  assert.ok(String(env.userMessage).includes("缩小任务") && String(env.userMessage).includes("最后事件"),
    "TIMEOUT 建议必须同时含「缩小任务」与「看最后事件」：" + env.userMessage)
})

// ————————————— T49-11：空闲超时 —————————————

test("T49-11 空闲超时：有活动后静默触发（TIMEOUT，人话写空闲超时）", { timeout: 60000 }, async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: JSON.stringify({ event: "step_update", text_delta: "tick" }) + "\n" }], hang: true }))
  // 修复（🟡 #3）：runner.idleTimeoutMs > 机制 opts > 全局。此处 opts=0（显式关）而
  // runner=15000 ⇒ 行级必须赢（旧实现 opts 优先 ⇒ idle 被关掉，只剩墙钟）。
  // ★ t-14 #4（第五轮评审 🔵 #4）：行级 idle 的取值必须落在设计档 §4.1 的权威值域
  //   （0 或 15000..3600000）——旧夹具用 60，只有「任务路径只判 >= 0」时才能生效；值域对齐后
  //   60 会被判非法并回落 opts=0（=关），本腿因此改用下界 15000。
  // ★ t-12 #11（用户裁定，见 docs/test-lifecycle.md 五 的 flake 表）：两条超时腿保留**真实计时器**
  //   版本（假时钟重写在全量并行下同样红）。真实计时器下空闲判定 = 首个「已超 15000ms」的轮询
  //   拍点（轮询周期 = min(5000, max(1000, 15000/4)) = 3750ms ⇒ 约 18.75s 触发），故墙钟必须
  //   显著大于它（120000）；test 级 timeout=60000 只作「永不结算」的失败护栏，不参与判定。
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "write", timeoutMs: 120000, idleTimeoutMs: 0,
    runner: { kind: "antigravity-cli", idleTimeoutMs: 15000 },
    config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.code, "TIMEOUT")
  assert.ok(env.diagnostics.includes("空闲超时"), "行级 idle 必须生效：" + env.diagnostics)
  assert.ok(env.diagnostics.includes("idleTimeoutMs=15000"), "实际生效值必须是行级 15000：" + env.diagnostics)
  // ★ t-15 #5：空闲超时人话同样必须带可操作建议（调大 idleTimeoutMs / 看最后事件）。
  assert.ok(String(env.userMessage).includes("调大 idleTimeoutMs"), "空闲超时建议缺「调大 idleTimeoutMs」：" + env.userMessage)
  assert.ok(String(env.userMessage).includes("最后事件"), "空闲超时建议缺「看最后事件」：" + env.userMessage)

  // ★ t-14 #4 的反向腿（直接调用面）：行级值**低于 §4.1 下界**时必须被拒、不得生效——
  //   旧夹具的 60 只有「任务路径只判 >= 0」时才可能生效，因此这正是旧实现与契约的差集。
  //   opts 显式 0（=关）⇒ 非法行级值被丢弃后只剩墙钟（1500ms）⇒ 读到的是墙钟超时；旧实现会让
  //   idle=60 生效（轮询周期 max(1000, 60/4)=1000ms，首拍即到点，远早于 1500ms 墙钟）⇒ 诊断里
  //   是「空闲超时」、没有 timeoutMs=1500 ⇒ 本腿必红。墙钟不能取更小值：那会让墙钟先于 idle 首拍
  //   结算，腿就失去判别力（实测 400ms 版本在旧实现下仍绿）。
  _resetAntigravityCachesForTests()
  const spIllegalRow = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [], hang: true }))
  const envIllegalRow = await runAntigravityTask(baseDeps(spIllegalRow.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "write", timeoutMs: 1500, idleTimeoutMs: 0,
    runner: { kind: "antigravity-cli", idleTimeoutMs: 60 },
    config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(envIllegalRow.code, "TIMEOUT")
  assert.ok(envIllegalRow.diagnostics.includes("timeoutMs=1500"),
    "非法行级 idle（60）不得生效 ⇒ 只剩墙钟：" + envIllegalRow.diagnostics)
  assert.ok(!envIllegalRow.diagnostics.includes("空闲超时"),
    "60 不在设计档 §4.1 值域（0 或 15000..3600000）⇒ 必须被拒（旧实现只判 >= 0 会误接受）：" + envIllegalRow.diagnostics)
})

// ★ t-16 #1（t-15 代码评审 🟡 #1）：运行期诊断的**尾部配额**——长 stderr + 墙钟超时下
// 「最后一条 CLI 输出」（stdoutTail）与阶段标记（timeoutMs=）必须存活。
// 变异自证：把 diagnosticsOf 改回「整串拼完再 slice(0, 4000)」⇒ 头部
// denied_actions(≤500)+usage(≥500)+init.cwd(≤300)+permission_mode(≤100) 已占 ~1600，
// 其后 stderrTail(2000) + stdoutTail(1000) + extra 必然越过 4000 ⇒ 本腿尾部两条断言同时红。
// ★ t-18 #3（t-17 代码评审 🔵 #3）：同一夹具还锁**头部**——init.cwd / permission_mode 必须
// 完整存活（旧实现把它们排在 denied_actions/usage 之后 ⇒ 被挤出 1200 头部预算；把 init 的
// push 挪回可变长段之后 ⇒ 本腿两条 init 断言必红）。
test("T49-30 诊断尾部配额：长 stderr + 墙钟超时 ⇒ stdoutTail= 与 timeoutMs= 必须存活", async () => {
  _resetAntigravityCachesForTests()
  const marker = "LAST-STDOUT-MARKER-42"
  // init.cwd 的原始值（>300 ⇒ 头部自截到 300；断言的是**截断后的完整字段**）。
  const initCwdRaw = "C:/" + "d".repeat(320)
  const denied = Array.from({ length: 40 }, () => "Bash-command-blocked-by-plan-mode")
  // ★ t-18 #3（t-17 代码评审 🔵 #3）：usage 也必须拉到与 denied_actions 同级的 ≥500 字符——
  //   否则「denied(≤500)+usage(≤500) 合计占满头部 1200」这个形态在夹具里根本不成立，
  //   下面新增的 init.cwd / permission_mode 断言就会在旧实现下**恒绿**（假腿）。
  const usage = {
    input_tokens: 111111111, output_tokens: 222222222, cache_read_input_tokens: 333333333,
    cache_write_input_tokens: 444444444, thinking_tokens: 555555555, total_tokens: 666666666,
    ...Object.fromEntries(Array.from({ length: 24 }, (_, i) => ["quota_bucket_" + i, 123456789])),
  }
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : {
      events: [
        // 头部字段拉满（旧实现把它们全部塞在尾部段之前）
        { data: JSON.stringify({ event: "init", cwd: initCwdRaw, permission_mode: "plan" }) + "\n" },
        { data: JSON.stringify({ event: "result", status: "SUCCESS", response: marker, denied_actions: denied, usage }) + "\n" },
        // stdout 尾部拉满（>1000）：marker 在最后
        { data: JSON.stringify({ event: "step_update", text_delta: "x".repeat(2500) + marker }) + "\n" },
        // stderr 也拉满（>2000）
        { stream: "stderr", data: "E".repeat(9000) + "STDERR-TAIL-END" },
      ],
      hang: true,
    }))
  const fake = makeFakeTimers()
  const run = runAntigravityTask(baseDeps(sp.spawn, { ...fake.deps }), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 60000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  await pumpUntil(() => !!fake.pendingTimeout(60000), "T49 诊断尾部配额：墙钟定时器已武装")
  // ★ t-18 #3（实证：两档并跑时本腿曾随机红）：就绪泵以「假计时器已武装」为条件，而夹具的
  //   stream 事件是在 **spawn 时的 setImmediate（check 相位）** 里投递的。若泵的 1ms 真实计时器
  //   与夹具的 1ms 计时器落在同一 timers 相位，点火会早于事件投递 ⇒ 诊断退化成「零事件」形态
  //   （无 init / status / stdoutTail），尾部与 init 断言同时红。这里再让出**一个 check 相位**：
  //   夹具的 setImmediate 先入队（spawn 之前就排定）⇒ 它必在我们的之前执行，事件先全部送达
  //   adapter 再点火。确定性就绪条件，不依赖固定 sleep。
  await new Promise((r) => setImmediate(r))
  await fake.fire(fake.pendingTimeout(60000))
  const env = await settleWithin(run, 10000, "诊断尾部配额 墙钟点火")
  assert.equal(env.code, "TIMEOUT", env.diagnostics)
  const diag = String(env.diagnostics)
  assert.ok(diag.length <= 4000, "诊断总长必须 ≤4000（实测 " + diag.length + "）")
  assert.ok(diag.includes("timeoutMs=60000"), "阶段标记 timeoutMs= 必须存活（尾部优先级最高）：" + diag.slice(-260))
  assert.ok(diag.includes("stdoutTail="), "最后一条 CLI 输出段必须存活：" + diag.slice(-260))
  assert.ok(diag.includes(marker), "stdout 尾部内容必须可见：" + diag.slice(-260))
  assert.ok(diag.includes("stderrTail="), "stderr 尾部段必须仍在（设计档 §7.2 字段清单）：" + diag.slice(-260))
  assert.ok(diag.includes("STDERR-TAIL"), "stderr 必须保留其**尾部**内容（截断从远端吃）：" + diag.slice(-160))
  // 头部固定字段仍在（头部自截不影响最前面的 phase/elapsed）
  assert.ok(diag.includes("phase=running") && /elapsedMs=\d+/.test(diag), diag.slice(0, 200))
  // ★ t-18 #3（t-17 代码评审 🔵 #3）：设计档 §4.5 的 init 两段在**同一夹具**下必须完整存活——
  //   denied_actions(≤500)+usage(≥500) 拉满时，旧实现（init 排在两者之后）会把它们挤出
  //   头部 1200 预算 ⇒ 断言红；新实现把固定字段前置、可变长段后置自截 ⇒ init 全文可见。
  assert.ok(diag.includes("init.cwd=" + initCwdRaw.slice(0, 300)),
    "设计档 §4.5：init.cwd 必须在头部预算下**完整**可见（旧实现被 denied_actions/usage 挤出）：" + diag.slice(0, 400))
  assert.ok(diag.includes("permission_mode=plan"),
    "设计档 §4.5：permission_mode 必须在头部预算下可见（旧实现被挤出）：" + diag.slice(0, 400))
  // ★ t-19 #2（t-18 代码评审 🟡 #2）：同一拉满夹具下 §7.2 的**固定标量**（proxy/model/effort/
  //   cwd）也必须**完整**可见——旧实现把它们排在 denied_actions(≤500)+usage(≤500) **之后** ⇒ 被
  //   DIAG_HEAD_MAX=1200 从尾部切掉（§7.2 的「固定字段」于是取决于变长段的长度）。
  //   断言取**完整值**而非字段名：字段名即使值被切掉也仍然出现（假腿），值才是有判别力的形态。
  //   变异自证：把 fixedParts 与 varParts 的拼装顺序对调 ⇒ cwd 的值被截断 ⇒ 最后一条断言必红。
  const quotaTask = sp.calls.find((c) => c.args.includes("--input-format"))
  assert.ok(quotaTask, "配额夹具的任务子进程必须存在")
  assert.ok(diag.includes("proxy=http://127.0.0.1:7897"), "§7.2 固定字段 proxy 必须完整存活：" + diag.slice(0, 500))
  assert.ok(diag.includes("model=default"), "§7.2 固定字段 model 必须完整存活：" + diag.slice(0, 500))
  assert.ok(diag.includes("effort=default"), "§7.2 固定字段 effort 必须完整存活：" + diag.slice(0, 500))
  assert.ok(diag.includes("cwd=" + quotaTask.options.cwd),
    "§7.2 固定字段 cwd 必须完整存活（旧实现被 denied_actions/usage 从尾部切掉）：" + diag.slice(0, 500))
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
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  // 确定性：等到任务子进程真的起来（不靠固定 sleep）
  await pumpUntil(() => sp.calls.some((c) => c.args.includes("--input-format")), "T49-12 任务子进程已起")
  ctrl.abort(new Error("user cancel"))
  const env = await p
  assert.equal(env.code, "ABORTED")

  // t-13 #7（第五轮评审 🔵 #7）：abort 在 **beforeSnap 期间**到达 ⇒ spawn 前必须再查一次：
  // 零任务子进程 + 干净根被清理（旧实现会起一个已取消的任务子进程，直到运行期才 kill）。
  // ★ t-23 #7（t-22 代码评审 🔵 #7）：干净根断言**只针对本次运行实际创建的那一个根**。
  //   旧实现对共享 tmpdir 做前后差集 ⇒ 并行测试进程的干净根会被算进来（假红）。这条腿
  //   abort 发生在 spawn 之前 ⇒ 拿不到任务子进程的 options.cwd，因此用 isolatedTmpBase() 把
  //   临时基座换成本次独占的空目录：里面出现的 thincoder-antigravity-* 只可能由本次调用创建
  //   （在注入的快照里记录「此刻已创建」，再断言它已被清理——非空转）。
  _resetAntigravityCachesForTests()
  const spSnapAbort = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: [], hang: true }))
  const ctrlSnap = new AbortController()
  const iso = isolatedTmpBase()
  try {
    let rootsDuringRun = null
    const envSnapAbort = await runAntigravityTask(baseDeps(spSnapAbort.spawn, {
      snapshotWorkspace: async () => {
        // 干净根在 beforeSnap 之前已创建（预检第 6 步）⇒ 此刻的读数就是本次运行创建的根。
        rootsDuringRun = iso.roots()
        ctrlSnap.abort(new Error("abort during before snapshot"))
        return { ok: true, kind: "fs", files: {}, partial: false }
      },
    }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, signal: ctrlSnap.signal, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    })
    assert.equal(envSnapAbort.code, "ABORTED", envSnapAbort.diagnostics)
    assert.equal(spSnapAbort.calls.filter((c) => c.args.includes("--input-format")).length, 0,
      "beforeSnap 期间 abort ⇒ 不得再起任务子进程")
    assert.ok(Array.isArray(rootsDuringRun), "beforeSnap 必须真的被执行（否则本腿的空断言是空转）")
    assert.equal(rootsDuringRun.length, 1, "本次运行必须恰创建一个干净根（否则下面的清理断言是空转）：" + JSON.stringify(rootsDuringRun))
    assert.equal(existsSync(join(iso.base, rootsDuringRun[0])), false,
      "abort 后不得残留本次运行创建的干净根：" + join(iso.base, rootsDuringRun[0]))
    assert.deepEqual(iso.roots(), [], "独占基座里不得残留任何本插件干净根")
  } finally { iso.restore() }

  // ★ t-34 #1（t-33 代码评审 🟡 #1）：abort 分支的清理返回值此前被丢弃——删链接/删干净根失败时，
  //   ABORTED 信封读起来像「干净取消」，实际留下一个干净根（只等 24h 启动清扫）。这里注入**必失败**
  //   的同步清扫面，并让 abort 在「工作目录已备、spawn 前」那条检查上到达（链接注入缝里点火）⇒
  //   诊断必须点名清理失败原因，且仍零任务子进程。
  //   变异自证：把清理调用改回丢弃返回值 ⇒ 下面两条「原因可见」断言必红（本腿的两条前置计数
  //   断言证明注入缝真的被走到，不是空转）。
  _resetAntigravityCachesForTests()
  const spCleanFail = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [], hang: true }))
  const ctrlClean = new AbortController()
  const projectDir = mkTmp("thincoder-ag-project-")
  const isoClean = isolatedTmpBase()
  const cleanupBoom = "injected cleanup failure (EPERM)"
  let cleanupAttempts = 0
  let symlinkCalls = 0
  const failingSweepFs = {
    readdirSync, statSync, lstatSync, rmSync,
    rmdirSync() {
      cleanupAttempts += 1
      const e = new Error(cleanupBoom)
      e.code = "EPERM"
      throw e
    },
    unlinkSync() {
      const e = new Error(cleanupBoom)
      e.code = "EPERM"
      throw e
    },
  }
  try {
    const envCleanFail = await runAntigravityTask(baseDeps(spCleanFail.spawn, {
      sweepFs: failingSweepFs,
      symlinkSync: (target, p, type) => {
        symlinkCalls += 1
        // 干净根已建、链接即将就位 ⇒ 此刻点火，命中「spawn 前（工作目录已备）」那条 abort 检查。
        ctrlClean.abort(new Error("abort after workspace prep"))
        return symlinkSync(target, p, type)
      },
    }), {
      taskText: "x", cwd: projectDir, mode: "plan", timeoutMs: 20000, signal: ctrlClean.signal,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    })
    assert.equal(symlinkCalls, 1, "注入的链接缝必须真的被走到（否则下面的清理断言是空转）")
    assert.ok(cleanupAttempts > 0, "注入的失败清扫面必须真的被走到（否则「清理失败」断言是空转）")
    assert.equal(envCleanFail.code, "ABORTED", envCleanFail.diagnostics)
    const diagCleanFail = String(envCleanFail.diagnostics)
    assert.ok(diagCleanFail.includes("repo 链接删除失败"),
      "abort 分支的清理失败必须点名失败面（旧实现丢弃返回值 ⇒ 读起来像干净取消）：" + diagCleanFail)
    assert.ok(diagCleanFail.includes(cleanupBoom),
      "abort 分支的清理失败原因必须进诊断（旧实现丢弃返回值）：" + diagCleanFail)
    assert.equal(spCleanFail.calls.filter((c) => c.args.includes("--input-format")).length, 0,
      "工作目录已备但 abort ⇒ 不得起任务子进程")
  } finally {
    isoClean.restore()
    rmTmp(projectDir)
  }
})

// ————————————— T49-13：并发上限 —————————————

test("T49-13 并发上限 fail-fast（不排队）", async () => {
  // ★ t-36 #4：缓存复位缝与并发复位缝**拆分**后，计数复位要显式点名（本用例起始无在飞任务）。
  _resetAntigravityCachesForTests()
  _resetAntigravityConcurrencyForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [], hang: true }))
  const deps = baseDeps(sp.spawn)
  const cfg = { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", maxConcurrent: 1 } }
  const ctrl = new AbortController()
  const first = runAntigravityTask(deps, { taskText: "a", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, signal: ctrl.signal, runner: { kind: "antigravity-cli" }, config: cfg })
  // 确定性：等第一个任务真的占住并发槽（不靠固定 sleep）
  await pumpUntil(() => sp.calls.some((c) => c.args.includes("--input-format")), "T49-13 第一个任务已起")
  const second = await runAntigravityTask(deps, { taskText: "b", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, runner: { kind: "antigravity-cli" }, config: cfg })
  assert.equal(second.code, "CONCURRENCY_LIMIT")
  assert.equal(second.ok, false)
  // t-14 #2：并发准入分支的诊断也要带 §7.2 固定字段（旧实现只有计数文案）
  assertPreflightDiag(second, "CONCURRENCY_LIMIT")
  // t-17 #3：§4.7 的「可操作建议」必须进**人话**（旧实现只在 diagnostics 尾巴可见）。
  assert.ok(String(second.userMessage).includes("等任务完成"), "并发上限人话必须给建议：" + second.userMessage)
  assert.ok(String(second.userMessage).includes("maxConcurrent"), "建议必须点名 maxConcurrent：" + second.userMessage)

  // ★ t-36 #4（t-35 代码评审 🔵 #4）：`_resetAntigravityCachesForTests` 此前顺手把
  //   `activeAntigravityTasks` 归零，而它是 CONCURRENCY_LIMIT 的**唯一**判定输入 ⇒ 任务在飞时
  //   调用它会把并发上限静默绕过且无告警。现在缓存缝只清两处 Map，计数另有显式缝。
  //   变异自证：把 `activeAntigravityTasks = 0` 放回缓存缝 ⇒ 下面第三条请求会被放行（本腿红）。
  _resetAntigravityCachesForTests()
  assert.equal(activeAntigravityTaskCount(), 1,
    "缓存复位不得动活跃计数（在飞任务仍占槽）：" + activeAntigravityTaskCount())
  const third = await runAntigravityTask(deps, {
    taskText: "c", cwd: tmpdir(), mode: "plan", timeoutMs: 20000,
    runner: { kind: "antigravity-cli" }, config: cfg,
  })
  assert.equal(third.code, "CONCURRENCY_LIMIT", "缓存复位后并发上限仍须生效（旧实现静默清零 ⇒ 放行）："
    + third.code)
  assertPreflightDiag(third, "CONCURRENCY_LIMIT(after-cache-reset)")

  ctrl.abort()
  await first
  assert.equal(activeAntigravityTaskCount(), 0, "在飞任务结算后计数必须自然归零：" + activeAntigravityTaskCount())
  // 无在飞任务时显式复位是安全的（缝独立存在；生产路径零调用）。
  _resetAntigravityConcurrencyForTests()
  assert.equal(activeAntigravityTaskCount(), 0, "无在飞时显式复位仍是 0：" + activeAntigravityTaskCount())
})

// ————————————— T49-14：改动检查三层（t-21 #10：按批 42 先例拆成独立顶层用例） —————————————
// ★ t-21 #10（t-20 代码评审 🔵 #10）：旧 T49-14 是一条 200+ 行、20+ 条互不相关断言的巨型用例；
//   首个断言一红，后面的腿全部不执行 ⇒「删实现即红」对后续腿不可达。按批 42 先例拆成七个
//   独立顶层用例：diff/scope 三层 · 快照读取面 · 异步注入 · partial 边界 · readdir 负控 ·
//   不可判定 diff · git 共享截止。断言逐条保留，只换承载用例。

test("T49-14a 改动检查三层：diff + scope（含 win32 大小写折叠）+ 告警文本", async () => {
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
    // ★ t-14 #7（第五轮评审 🔵 #7）：平台**可注入**（缺省 process.platform，调用点零改动）——
    //   显式传 "win32" 即可在任意宿主上确定性断言大小写折叠；旧形态硬读 process.platform
    //   ⇒ 在非 Windows 环境把折叠逻辑删掉不会有任何腿转红（与 advisor 的 codeReviewScopeKey 同式缺口）。
    const foldHits = scopeChangedPaths(
      [{ status: "M", path: "lib/Advisor.mjs" }],
      { paths: ["lib/advisor.mjs"], documents: [] },
      cwd,
      "win32",
    )
    assert.deepEqual(foldHits.map((h) => h.path), ["lib/Advisor.mjs"],
      "win32 下范围命中必须折叠大小写（旧实现读 process.platform ⇒ 本腿在非 Windows 宿主上不折叠即红）")
    const noFoldHits = scopeChangedPaths(
      [{ status: "M", path: "lib/Advisor.mjs" }],
      { paths: ["lib/advisor.mjs"], documents: [] },
      cwd,
      "linux",
    )
    // 负控：Windows 宿主上「忽略 platform 形参（旧形态）」会让这一行折叠并命中 ⇒ 必红；
    // 非 Windows 宿主则由上面那条正控变红 —— 两条合起来在任意宿主上都吃得住参数被忽略。
    assert.deepEqual(noFoldHits, [], "非 win32 不得折叠（负控：实现忽略 platform 形参时本腿在 Windows 宿主上必红）")
    const warn = formatChangeWarning(diff.changed, hits, ["Bash"])
    assert.ok(warn.includes("可能来自并发会话"), warn)
    assert.ok(warn.includes("a.js") && warn.includes("b.js"), warn)
    assert.ok(warn.includes("评审范围内变化：1 档"), warn)
    assert.ok(warn.includes("被拒绝的动作") && warn.includes("Bash"), warn)
    assert.equal(formatChangeWarning([], [], []), null, "无变化 ⇒ 不产生空告警")
  } finally { rmTmp(cwd) }
})

test("T49-14b 快照读取面：fs 兜底新增档并入 diff；git status 路径归一成 cwd 相对", async () => {
  const cwd = mkTmp("thincoder-ag-snap-")
  try {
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
  } finally { rmTmp(cwd) }
})

test("T49-14c 快照异步注入：异步 execFile / fs 真的被走；快照路径源码零 sync fs（启动清扫按函数体豁免）", async () => {
  const cwd = mkTmp("thincoder-ag-async-")
  // ★ t-23 宿主回归（**基线就红**，与本批改动无关）：空临时目录里 walkFs 只 readdir、**零 stat**
  //   （walkFs 只对文件调 stat），而下面断言「注入的异步 readdir 与 stat 都必须被走到」⇒ 恒假。
  //   在 git archive HEAD 的干净导出里复跑同一用例同样红（实测 1/0）。补一个文件让 stat 腿
  //   真的有对象；快照面语义不变（同一 cwd、同一注入缝、同一断言）。
  writeFileSync(join(cwd, "a.js"), "a")
  try {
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
    // 一旦被调用就抛），断言异步面真的被走到；下方源码级锁保证**快照路径**不再出现 sync fs。
    let fakeReaddir = 0
    let fakeStat = 0
    const boomSync = () => { throw new Error("sync fs API must not be called") }
    const fakeFs = {
      async readdir(dir, options) { fakeReaddir += 1; return fsp.readdir(dir, options) },
      async stat(path) { fakeStat += 1; return fsp.stat(path) },
      readdirSync: boomSync,
      statSync: boomSync,
    }
    const asyncFsSnap = await snapshotWorkspace({
      platform: "linux", execFile: async () => { throw new Error("no git") }, fs: fakeFs,
    }, { cwd })
    assert.equal(asyncFsSnap.ok, true)
    assert.equal(asyncFsSnap.kind, "fs")
    assert.ok(fakeReaddir > 0 && fakeStat > 0, "fs 兜底必须走注入的异步 readdir/stat（" + fakeReaddir + "/" + fakeStat + "）")
    // ★ t-22 宿主回归（修 t-21 #12 的锁面错配）：这把源码锁的**域**必须写死成「快照路径」——
    //   ① 快照路径本身（walkFs / snapshotWorkspace 所在的 workspace-fingerprint.mjs）**零豁免**：
    //     设计档 §8.1「非 git 腿用 fs.promises 的 readdir/stat，可经 deps.fs 注入；源码不留任何
    //     同步遍历」，改回同步遍历即红（consult 并行子会话里同步遍历会阻塞宿主事件循环）。
    //   ② adapter 里的**启动清扫** sweepStaleAntigravityRoots 是 t-21 #12 的有意同步 I/O（进程启动期
    //     单线程、只 readdir 一个临时目录 + 对为数不多的候选根各 stat 一次；挪到异步面反而要在启动
    //     早期引入未收敛的竞态面）⇒ 显式豁免，但豁免**绑在真实函数体上**（functionBodyRange 花括号
    //     配对），不绑在标记注释上：sync fs 一旦离开该函数（例如挪进快照/预检路径）立即转红。
    const libDir = join(dirname(fileURLToPath(import.meta.url)), "..", "lib")
    const fpSrc = readFileSync(join(libDir, "workspace-fingerprint.mjs"), "utf8")
    // ★ t-26 #4（t-25 代码评审 🔵 #4）：与 adapter 那一路**同口径**——先掩码再扫。直接扫原文时，
    //   快照档里一条注释/诊断文案只要**提到** readdirSync/statSync，T49-14c 就会为一个无行为意义
    //   的理由转红（同一把锁在两个面上判定口径不一致）。
    assert.ok(!/readdirSync|statSync/.test(maskJsNonCode(fpSrc)),
      "快照路径源码（workspace-fingerprint.mjs 的 walkFs / snapshotWorkspace）的代码面不得出现 readdirSync/statSync（全异步、零豁免）")
    // 谓词自证（律 3）：注释与字符串里的同形文本不算命中；代码面的真实调用必须命中。
    const fpProbeText = [
      "// walkFs used to call readdirSync here (historical note only)",
      'export const note = "readdirSync is banned in the snapshot path"',
      "export function walkFs(d) { return fsp.readdir(d) }",
    ].join("\n")
    assert.ok(!/readdirSync|statSync/.test(maskJsNonCode(fpProbeText)),
      "自证：注释与字符串里的 readdirSync/statSync 不算命中（掩码器必须吃掉它们）")
    const fpProbeHit = "export function walkFs(d) { return d.fs.statSync(d.cwd) }"
    assert.ok(/readdirSync|statSync/.test(maskJsNonCode(fpProbeHit)),
      "自证：代码面里的真实调用必须命中（掩码器不得把代码也吃掉）")
    const adSrc = readFileSync(join(libDir, "antigravity-adapter.mjs"), "utf8")
    const adCode = maskJsNonCode(adSrc)
    const sweep = functionBodyRange(adSrc, "sweepStaleAntigravityRoots")
    assert.ok(sweep, "必须能在 adapter 源码里定位 sweepStaleAntigravityRoots 的函数体（定位失败 ⇒ 本腿 fail-closed，绝不静默放行）")
    const lineOf = (src, index) => src.slice(0, index).split("\n").length
    const outsideSweep = syncFsCallSites(adCode).filter((h) => h.index < sweep.start || h.index >= sweep.end)
    assert.deepEqual(outsideSweep.map((h) => lineOf(adCode, h.index) + ":" + h.token), [],
      "adapter 的同步 fs 调用只允许留在 sweepStaleAntigravityRoots 内（快照路径必须全异步）")
    // ★ t-24 #4（t-23 代码评审 🔵 #4）：**改名导入**是这条锁的第二条逃逸面——调用点不再匹配
    //   「原名 + (」的形状（`import { readdirSync as rd }` + `rd(tmp)`）。隔离的导入面锁必须命中这种写法。
    assert.deepEqual(syncFsAliasedImports(adSrc).map((h) => lineOf(adSrc, h.index) + ":" + h.token), [],
      "adapter 的 node:fs 具名导入不得用 as 改名同步 fs（改名后调用点逃过 syncFsCallSites）")
    // 谓词自证（律 3：不是恒真的锁）：同一套扫描器在**合成源码**上必须有判别力——
    // 豁免区外的 sync fs 必然被点名，豁免区内的必然被放行。
    const probeSrc = [
      "export function sweepStaleAntigravityRoots(d) { return d.fs.readdirSync(d.tmp) }",
      "export function snapshotWorkspace(d) { return d.fs.statSync(d.cwd) }",
    ].join("\n")
    const probeCode = maskJsNonCode(probeSrc)
    const probeSweep = functionBodyRange(probeSrc, "sweepStaleAntigravityRoots")
    assert.ok(probeSweep, "自证：豁免函数必须能在合成源码里定位（否则豁免面无从计算）")
    const probeOutside = syncFsCallSites(probeCode).filter((h) => h.index < probeSweep.start || h.index >= probeSweep.end)
    assert.equal(probeOutside.length, 1, "自证：豁免区外的 sync fs 必须恰被点名一次（扫描器恒真 ⇒ 红）")
    assert.ok(probeOutside[0].token.startsWith("statSync"), "自证：被点名的必须是豁免区外那一处：" + probeOutside[0].token)
    const probeInside = syncFsCallSites(probeCode).filter((h) => h.index >= probeSweep.start && h.index < probeSweep.end)
    assert.equal(probeInside.length, 1, "自证：豁免区内的 sync fs 必须被放行（豁免过窄 ⇒ 红）")
    assert.ok(probeInside[0].token.startsWith("readdirSync"), "自证：被放行的必须是豁免函数自己那一处：" + probeInside[0].token)
    // ★ t-24 #4 的谓词自证：① 别名导入必须被点名（且只点名被改名的那一个）；
    //   ② 模板字面量的 `${...}` 插值必须留在代码面（旧实现整段掩掉 ⇒ 0 命中）。
    const aliasProbe = [
      'import { existsSync, readdirSync as rd, statSync } from "node:fs"',
      'export const x = rd',
    ].join("\n")
    const aliasHits = syncFsAliasedImports(aliasProbe)
    assert.equal(aliasHits.length, 1, "自证：被 as 改名的同步 fs 必须恰被点名一次：" + JSON.stringify(aliasHits))
    assert.equal(aliasHits[0].token, "readdirSync as rd", "自证：被点名的必须是被改名的那一个：" + aliasHits[0].token)
    assert.equal(syncFsAliasedImports('import { existsSync, readdirSync, statSync } from "node:fs"').length, 0,
      "自证：原名导入不得被误报（谓词不得恒真）")
    assert.equal(syncFsAliasedImports('// import { readdirSync as rd } from "node:fs"').length, 0,
      "自证：注释里的同形文本不算导入（代码面判定）")
    const tplProbe = 'export const a = `readdirSync(${p})`\nexport const b = `x${fs.statSync(q)}`'
    const tplHits = syncFsCallSites(maskJsNonCode(tplProbe))
    assert.equal(tplHits.length, 1,
      "自证：模板字面量文本段里的同步 fs 必须被掩掉、${...} 插值里的必须被点名（旧掩码整段掩掉 ⇒ 0 命中）：" + JSON.stringify(tplHits))
    assert.ok(tplHits[0].token.startsWith("statSync"), "自证：被点名的必须是插值里的那一个：" + tplHits[0].token)
    // ★ t-26 #5（t-25 代码评审 🔵 #5）：**正则字面量**的谓词自证——旧扫描器不认正则，/['"]/ 里的
    //   引号会让引号分支吃到后面的行（掩码与原文错位 ⇒ 锁会假红/假绿）；/^\/\// 里的斜杠会让
    //   // 注释分支吃错长度。这里断言：① 掩码等长；② 正则之后的真实调用仍恰被点名一次；
    //   ③ 正则内容里的 readdirSync( 是数据，不算调用点。
    const reProbe = [
      "export const quoteRe = /[\"']/",
      "export const commentRe = /^\\/\\//",
      "export function snap(d) { return d.fs.statSync(d.cwd) }",
    ].join("\n")
    const reMasked = maskJsNonCode(reProbe)
    assert.equal(reMasked.length, reProbe.length, "自证：正则字面量的掩码必须与原文等长（错位会让源码锁假红/假绿）")
    const reHits = syncFsCallSites(reMasked)
    assert.equal(reHits.length, 1, "自证：正则之后的真实 statSync 调用必须恰被点名一次：" + JSON.stringify(reHits))
    assert.ok(reHits[0].token.startsWith("statSync"), "自证：被点名的必须是正则之后那一处真实调用：" + reHits[0].token)
    const regexDataProbe = "export const callRe = /readdirSync\\(x\\)/"
    assert.equal(syncFsCallSites(maskJsNonCode(regexDataProbe)).length, 0,
      "自证：正则字面量里的 readdirSync( 是数据、不算调用点")
  } finally { rmTmp(cwd) }
})

test("T49-14d partial 判定边界：恰好 maxFiles 不截断，第 maxFiles+1 个才置位", async () => {
  // 修复（🔵 #10）：partial 只在「确实存在第 maxFiles+1 个候选」时置位（旧实现 >= 判据 off-by-one）
  const row = (i) => " M f" + i + ".js\0"
  const exact = _parseGitStatusZForTests(Array.from({ length: 3 }, (_, i) => row(i)).join(""), 3)
  assert.equal(Object.keys(exact.files).length, 3)
  assert.equal(exact.truncated, false, "恰好 maxFiles 个脏档不得误标 partial")
  const over = _parseGitStatusZForTests(Array.from({ length: 4 }, (_, i) => row(i)).join(""), 3)
  assert.equal(Object.keys(over.files).length, 3)
  assert.equal(over.truncated, true, "存在第 maxFiles+1 个候选才标 partial")
  // ★ t-15 #9：计数器判据的边界——maxFiles=0 且存在候选 ⇒ 零收录 + 立即截断
  // （「先计数再判上限」被写反成「收满再判」时，本腿与上面的 over 腿都会红）。
  const zero = _parseGitStatusZForTests(row(0), 0)
  assert.equal(Object.keys(zero.files).length, 0, "maxFiles=0 ⇒ 不得收录任何档")
  assert.equal(zero.truncated, true, "maxFiles=0 且存在候选 ⇒ 必须截断")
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
})

test("T49-14e 快照负控：readdir 失败 ⇒ partial（不得当成空目录）", async () => {
  // ★ t-15 #6（第六轮评审 🟡 #6）负控：readdir 失败不得被当成「空目录」——
  //   根读失败 / 任一子目录读失败都必须让快照标记 partial（strict 才能 fail-closed）；
  //   旧实现 catch 后 continue ⇒ partial=false ⇒ 不可读的仓被 diff 判成「无变化」放行。
  const unreadableRoot = mkTmp("thincoder-ag-unreadable-")
  try {
    writeFileSync(join(unreadableRoot, "a.txt"), "1")
    mkdirSync(join(unreadableRoot, "sub"))
    writeFileSync(join(unreadableRoot, "sub", "b.txt"), "2")
    const eacces = () => Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" })
    const rootFail = await _walkFsForTests(unreadableRoot, 10, {
      readdir: async () => { throw eacces() },
      stat: fsp.stat,
    })
    assert.equal(rootFail.partial, true, "根目录 readdir 失败 ⇒ partial（旧实现当空目录 ⇒ false）")
    assert.deepEqual(Object.keys(rootFail.files), [], "根读失败时零条目（不得伪造空快照）")
    const subFail = await _walkFsForTests(unreadableRoot, 10, {
      readdir: async (dir, options) => {
        if (String(dir).endsWith("sub")) throw eacces()
        return fsp.readdir(dir, options)
      },
      stat: fsp.stat,
    })
    assert.equal(subFail.partial, true, "任一子目录 readdir 失败 ⇒ partial（不得静默跳过子树）")
    assert.ok(Object.keys(subFail.files).includes("a.txt"), "可读条目仍要收录：" + JSON.stringify(subFail.files))
    // snapshotWorkspace 必须把该 partial 透出（adapter 的 strict fail-closed 通道）。
    const unreadableSnap = await snapshotWorkspace({
      platform: "linux",
      execFile: async () => { throw new Error("no git") },
      fs: { readdir: async () => { throw eacces() }, stat: fsp.stat },
    }, { cwd: unreadableRoot })
    assert.equal(unreadableSnap.ok, true)
    assert.equal(unreadableSnap.kind, "fs")
    assert.equal(unreadableSnap.partial, true, "快照读不到目录 ⇒ partial 必须透出给 adapter")
  } finally { rmTmp(unreadableRoot) }
})

test("T49-14f diff 不可判定与 fs 归一：partial / kind 不一致不产伪 A/D；fs 状态归一 M/A/D", () => {
  // 第四轮修复（🔵 #8）：任一侧 partial ⇒ 不可判定的 diff 不得产出伪 A/D（负控）。
  const dp = diffWorkspace(
    { files: { "keep.js": { status: "M", size: 1, mtimeMs: 1 } }, partial: true },
    { files: { "keep.js": { status: "M", size: 1, mtimeMs: 1 }, "ghost.js": { status: "file", size: 1, mtimeMs: 1 } }, partial: false },
  )
  assert.equal(dp.partial, true)
  assert.equal(dp.changed.length, 0, "任一侧 partial ⇒ changed 不可判定（不得产伪 A/D）")

  // 第四轮修复（🟡 #6）：快照记录 kind；before/after kind 不一致 ⇒ 不可比较（不产假 diff）。
  const mixed = diffWorkspace(
    { ok: true, kind: "git", files: { "a.js": { status: "M", size: 1, mtimeMs: 1 } }, partial: false },
    { ok: true, kind: "fs", files: { "a.js": { status: "file", size: 1, mtimeMs: 1 } }, partial: false },
  )
  assert.equal(mixed.kindMismatch, true, "git/fs 两路快照必须判不可比较")
  assert.equal(mixed.changed.length, 0, "kind 不一致 ⇒ 不得产假 changed（M ↔ file）")
  assert.equal(mixed.beforeKind, "git")
  assert.equal(mixed.afterKind, "fs")
  // fs 兜底的条目 status 是 "file"（不是 git 的 M/A/D）——diff 对外必须归一成 M/A/D。
  const fsMod = diffWorkspace(
    { kind: "fs", files: { "n.txt": { status: "file", size: 1, mtimeMs: 1 } }, partial: false },
    { kind: "fs", files: { "n.txt": { status: "file", size: 2, mtimeMs: 2 } }, partial: false },
  )
  assert.equal(fsMod.changed[0].status, "M", "fs 修改必须归一成 M：" + JSON.stringify(fsMod.changed))
  const fsAdd = diffWorkspace(
    { kind: "fs", files: {}, partial: false },
    { kind: "fs", files: { "new.txt": { status: "file", size: 1, mtimeMs: 1 } }, partial: false },
  )
  assert.equal(fsAdd.changed[0].status, "A", "fs 新增必须归一成 A：" + JSON.stringify(fsAdd.changed))
  const fsDel = diffWorkspace(
    { kind: "fs", files: { "gone.txt": { status: "file", size: 1, mtimeMs: 1 } }, partial: false },
    { kind: "fs", files: {}, partial: false },
  )
  assert.equal(fsDel.changed[0].status, "D", "fs 删除必须归一成 D：" + JSON.stringify(fsDel.changed))
  // 第四轮修复（🔵 #8 收口）：formatChangeWarning 自己渲染 partial/truncated（不再由 adapter 拼接）。
  const partialWarn = formatChangeWarning([], [], [], { partial: true })
  assert.ok(partialWarn.includes("partial") && partialWarn.includes("截断"), partialWarn)
})

test("T49-14g git 腿两次调用共享 5s 截止（第二次拿剩余预算）", async () => {
  const cwd = mkTmp("thincoder-ag-git-")
  try {
    // t-13 #13（第五轮评审 🔵 #13）：git 腿的两次调用（status + rev-parse --show-prefix）共享
    // 同一个截止时间——旧实现各给 timeoutMs ⇒ 快照最长约 10s（设计档 §8.1 写的是 5s）。
    // ★ t-24 #3（t-23 代码评审 🔵 #3）：旧腿用**真实 Date.now() 自驱忙等**制造「已消耗 ≥20ms」，
    //   而 snapshotWorkspace 当时硬读 Date.now ⇒ 宿主被抢占 ≥1s（全量并行负载）时剩余预算仍可跌破 4000
    //   ⇒ 假红。现在给 snapshotWorkspace 加了与 adapter 同形的 `deps.now` 注入缝：假时钟在 status
    //   调用里推进 20ms ⇒ 剩余预算**恒等于 4980**，断言因此收紧成等值（彻底去掉对真实
    //   计时器/墙钟的依赖）；旧实现（忽略 now 缝）下这条必红。
    const gitTimeouts = []
    let clock = 0
    const shared = await snapshotWorkspace({
      platform: "linux",
      now: () => clock,
      execFile: async (_cmd, args, opts) => {
        gitTimeouts.push(opts?.timeout)
        if (args.includes("--show-prefix")) return ""
        clock += 20 // 模拟 status 已消耗 20ms（假时钟 ⇒ 确定性，不受宿主负载影响）
        return ""
      },
    }, { cwd, timeoutMs: 5000 })
    assert.equal(shared.kind, "git")
    assert.equal(gitTimeouts.length, 2, "git 腿恰好两次调用")
    assert.equal(gitTimeouts[0], 5000, "第一次调用拿完整预算")
    assert.equal(gitTimeouts[1], 4980,
      "第二次调用必须拿剩余预算（共享截止；假时钟推进 20ms ⇒ 恰 5000-20=4980）；旧实现恒传 5000 ⇒ 红，实测 " + gitTimeouts[1])
  } finally { rmTmp(cwd) }
})

// ————————————— T49-15：strictReadOnly（t-21 #10：按批 42 先例拆成独立顶层用例） —————————————
// ★ t-21 #10（t-20 代码评审 🔵 #10）：旧 T49-15 一条用例塞了六个互不相关的分支（changed /
//   快照失败 / partial / 真实链路 readdir / kind 不一致 / before 抛错）；首个红遮蔽后续全部腿。
//   按批 42 先例拆成六个独立顶层用例，断言逐条保留、每个用例自建夹具。

test("T49-15a strictReadOnly：false 只告警、true 判失败且保留评审正文", async () => {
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
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strict } },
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
  // ★ t-15 #5（US-7 / 设计档 §4.7）：STRICT_READ_ONLY 人话必须带可操作建议。
  assert.ok(String(strict.userMessage).includes("复核并发会话改动") && String(strict.userMessage).includes("重跑"),
    "STRICT_READ_ONLY（changed）建议缺「复核并发会话改动 / 重跑」：" + strict.userMessage)
})

test("T49-15b strictReadOnly：快照失败 ⇒ 非 strict 告警 / strict fail-closed", async () => {
  // 修复（🟡 #7）：strict + 快照失败（无法判断）⇒ fail-closed（旧行为 changed 恒空 ⇒ 静默放行）。
  _resetAntigravityCachesForTests()
  const runSnapFail = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    return runAntigravityTask(baseDeps(sp.spawn, { snapshotWorkspace: () => ({ ok: false, error: "snapshot boom" }) }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strictFlag } },
    })
  }
  const lenientSnap = await runSnapFail(false)
  assert.equal(lenientSnap.ok, true, "非 strict：快照失败仅告警、不判失败")
  assert.ok(String(lenientSnap.changeCheck.warning).includes("快照失败"), lenientSnap.changeCheck.warning)
  const strictSnap = await runSnapFail(true)
  assert.equal(strictSnap.ok, false, "strict + 快照失败必须 fail-closed")
  assert.equal(strictSnap.code, "STRICT_READ_ONLY")
  assert.ok(String(strictSnap.userMessage).includes("strictReadOnly"), strictSnap.userMessage)
  assert.ok(String(strictSnap.userMessage).includes("复核并发会话改动"), strictSnap.userMessage)
  assert.ok(String(strictSnap.diagnostics).includes("snapshot failure"), strictSnap.diagnostics)
})

test("T49-15c strictReadOnly：partial 快照 ⇒ 非 strict 告警 / strict fail-closed（不产伪 A/D）", async () => {
  // 第四轮修复（🔵 #8）：partial 快照（任一侧被截断）⇒ 增删不可判定——不产出伪 A/D；
  // 非 strict 只告警，strict 走「无法判断 ⇒ fail-closed」（不是把伪 A/D 当失败证据）。
  _resetAntigravityCachesForTests()
  const runPartial = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    const partialSnap = () => ({ ok: true, kind: "fs", files: { "a.js": { status: "file", size: 1, mtimeMs: 1 } }, partial: true })
    return runAntigravityTask(baseDeps(sp.spawn, { snapshotWorkspace: partialSnap }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strictFlag } },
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
  assert.ok(String(strictPartial.userMessage).includes("复核并发会话改动"), strictPartial.userMessage)
  assert.ok(String(strictPartial.diagnostics).includes("partial"), strictPartial.diagnostics)
})

test("T49-15d strictReadOnly：真实快照链路 readdir 失败 ⇒ partial / strict fail-closed", async () => {
  // ★ t-15 #6：**真实快照链路**的负控——fs readdir 抛错（目录读不到）⇒ snapshotWorkspace
  //   返回 partial ⇒ strict 走既有 partial fail-closed（旧实现 partial=false ⇒ 被当成
  //   「无变化」放行）。这里不注入 snapshotWorkspace，走 adapter 的默认快照函数。
  _resetAntigravityCachesForTests()
  const runUnreadable = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    const eacces = () => Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" })
    return runAntigravityTask(baseDeps(sp.spawn, {
      execFile: async () => { throw new Error("no git") },
      snapshotFs: { readdir: async () => { throw eacces() }, stat: fsp.stat },
    }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strictFlag } },
    })
  }
  const lenientUnreadable = await runUnreadable(false)
  assert.equal(lenientUnreadable.ok, true, "非 strict：快照读不到目录仅告警、不判失败")
  assert.equal(lenientUnreadable.changeCheck.partial, true, "读不到目录 ⇒ partial 必须进 changeCheck")
  assert.ok(String(lenientUnreadable.changeCheck.warning).includes("截断"), lenientUnreadable.changeCheck.warning)
  const strictUnreadable = await runUnreadable(true)
  assert.equal(strictUnreadable.ok, false, "strict + 快照读不到（partial）必须 fail-closed")
  assert.equal(strictUnreadable.code, "STRICT_READ_ONLY")
  assert.ok(String(strictUnreadable.diagnostics).includes("partial"), strictUnreadable.diagnostics)

  // ★ t-28 #7：把**同步**形状喂给快照缝（deps.snapshotFs）同样 fail-closed——形状校验在快照入口，
  //   抛错由既有 beforeSnap try/catch 转成 snapshotError（非 strict 告警 / strict fail-closed），
  //   绝不静默改用缺省面假装「读到了空目录」。变异自证：删掉 snapshotDepsOf 的形状校验 ⇒ 本腿红。
  const spWrongShape = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
  const wrongShape = await runAntigravityTask(baseDeps(spWrongShape.spawn, {
    execFile: async () => { throw new Error("no git") },
    snapshotFs: { readdirSync: () => [], statSync: () => ({}) },
  }), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: true } },
  })
  assert.equal(wrongShape.ok, false, "strict + 快照缝形状不符必须 fail-closed")
  assert.equal(wrongShape.code, "STRICT_READ_ONLY")
  assert.ok(String(wrongShape.changeCheck.snapshotError).includes("deps.snapshotFs"),
    "形状不符必须点名注入缝（不得静默回落到缺省面）：" + wrongShape.changeCheck.snapshotError)
})

test("T49-15e strictReadOnly：before/after 快照 kind 不一致 ⇒ 非 strict 告警 / strict fail-closed", async () => {
  // 第四轮修复（🟡 #6）：before/after kind 不一致（git 超时降级成 fs）⇒ 非 strict 只告警、
  // strict 走 snapshotError fail-closed（绝不把不可比当「无变化」放行）。
  _resetAntigravityCachesForTests()
  const runKind = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    let n = 0
    const kindSnap = () => (++n === 1
      ? { ok: true, kind: "git", files: {}, partial: false }
      : { ok: true, kind: "fs", files: {}, partial: false })
    return runAntigravityTask(baseDeps(sp.spawn, { snapshotWorkspace: kindSnap }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strictFlag } },
    })
  }
  const lenientKind = await runKind(false)
  assert.equal(lenientKind.ok, true, "非 strict：kind 不一致仅告警、不判失败")
  assert.ok(String(lenientKind.changeCheck.snapshotError).includes("kind mismatch"), lenientKind.changeCheck.snapshotError)
  assert.ok(String(lenientKind.changeCheck.warning).includes("快照失败"), lenientKind.changeCheck.warning)
  const strictKind = await runKind(true)
  assert.equal(strictKind.ok, false, "strict + kind 不一致必须 fail-closed")
  assert.equal(strictKind.code, "STRICT_READ_ONLY")
})

test("T49-15f strictReadOnly：spawn 前快照抛错不 reject、无残留干净根；strict fail-closed", async () => {
  // 第四轮修复（🔵 #10）：spawn 前快照**抛错**不得让 Promise reject，也不得残留干净根。
  // ★ t-23 #7（t-22 代码评审 🔵 #7）：残留断言只针对**本次运行实际创建**的干净根——来源是
  //   任务子进程的 options.cwd（这条腿快照抛错后仍会 spawn 任务），不再对共享 tmpdir 做前后
  //   差集（并行测试进程的干净根会被算进来 ⇒ 假红）。
  _resetAntigravityCachesForTests()
  const createdRoots = []
  const runBeforeThrow = async (strictFlag) => {
    const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: successEvents("review body") }))
    let n = 0
    const throwSnap = () => { n += 1; if (n === 1) throw new Error("before snapshot boom"); return { ok: true, kind: "fs", files: {}, partial: false } }
    const env = await runAntigravityTask(baseDeps(sp.spawn, { snapshotWorkspace: throwSnap }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strictFlag } },
    })
    const task = sp.calls.find((c) => c.args.includes("--input-format"))
    if (task && task.options && typeof task.options.cwd === "string") createdRoots.push(task.options.cwd)
    return env
  }
  const lenientThrow = await runBeforeThrow(false)
  assert.equal(lenientThrow.ok, true, "非 strict：spawn 前快照抛错仅告警（不得 reject）")
  assert.ok(String(lenientThrow.changeCheck.snapshotError).includes("before snapshot boom"), lenientThrow.changeCheck.snapshotError)
  const strictThrow = await runBeforeThrow(true)
  assert.equal(strictThrow.ok, false, "strict + spawn 前快照抛错必须 fail-closed")
  assert.equal(strictThrow.code, "STRICT_READ_ONLY")
  assert.equal(createdRoots.length, 2, "两次运行都必须真的起了任务子进程（否则下面的清理断言是空转）")
  for (const root of createdRoots) {
    assert.ok(basename(root).startsWith("thincoder-antigravity-"), "干净根名必须带本插件前缀：" + root)
    assert.equal(existsSync(root), false, "快照抛错后不得残留本次运行创建的干净根：" + root)
  }
})

// ————————————— T49-46：deps.snapshotFs 非对象形状可见（t-32 #3） —————————————

test("T49-46 deps.snapshotFs 非对象 ⇒ 形状错误可见（不静默回落 fs.promises）", async () => {
  // ★ t-32 #3（t-31 代码评审 #3）：旧实现只认对象形状——`snapshotFs: fn` / 字符串这类拼错被**静默
  //   忽略**并回落到 fs.promises，注入缝「注入了却没被用」没有任何痕迹（与 deps.sweepFs 对非对象
  //   注入的 fail-closed 相反）。现在非对象同样抛错并点名 deps.snapshotFs：快照入口抛错 ⇒ beforeSnap
  //   失败 ⇒ changeCheck 点名原因（非 strict 告警 / strict fail-closed）。
  //   变异自证：删掉 snapshotDepsOf 的非对象分支 ⇒ 每组四条断言全红（快照照走 fs.promises：snapshotError
  //   为 null、strict 也判成功）。
  const runWithSeam = async (seam, strictFlag) => {
    _resetAntigravityCachesForTests()
    const sp = makeSpawn((args) => (args.includes("--version")
      ? { events: [{ data: "1.5.24\n" }] }
      : { events: successEvents("review body") }))
    return runAntigravityTask(baseDeps(sp.spawn, { snapshotFs: seam }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, changeCheck: true,
      runner: { kind: "antigravity-cli" },
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", strictReadOnly: strictFlag } },
    })
  }
  for (const [label, seam] of [["函数", () => {}], ["字符串", "not-an-fs"]]) {
    const env = await runWithSeam(seam, false)
    assert.equal(env.ok, true, "非 strict：形状错误只告警、不判失败（deps.snapshotFs=" + label + "）：" + JSON.stringify(env.code))
    assert.ok(String(env.changeCheck.snapshotError).includes("deps.snapshotFs"),
      "deps.snapshotFs=" + label + " 必须可见地点名注入缝（旧实现静默回落 fs.promises）：" + env.changeCheck.snapshotError)
    assert.ok(String(env.changeCheck.warning).includes("快照失败"), "非 strict 必须告警（" + label + "）：" + env.changeCheck.warning)
    const strictEnv = await runWithSeam(seam, true)
    assert.equal(strictEnv.code, "STRICT_READ_ONLY", "strict + 形状错误 ⇒ fail-closed（deps.snapshotFs=" + label + "）：" + strictEnv.code)
  }
})

// ————————————— T49-16：缓存模型校验 —————————————

test("T49-16 模型缓存命中且非法 ⇒ MODEL_INVALID、零任务 spawn", async () => {
  _resetAntigravityCachesForTests()
  const modelSpawn = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "gemini-4-neon-high\tNeon High\n" }] } : {}))
  const disc = await discoverAntigravityModels({ spawn: modelSpawn.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} }, { proxyUrl: "http://127.0.0.1:7897", executable: "agy" })
  assert.equal(disc.ok, true)
  // ★ t-31 #5：缓存键归一后，读取必须带上与 discover **同源**的注入缝（平台 / env 决定解析结果）。
  assert.ok(getCachedAntigravityModels("agy", Date.now(), { platform: "linux", env: { PATH: "" } }),
    "发现成功后必须有缓存")
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : successEvents("no")))
  // ★ t-34 #2（t-33 代码评审 🔵 #2）：版本门跳过是**测试缝**（显式键名，生产调用点禁止传）；
  //   旧名 `probe: false` 读起来像一条公开的可关版本门参数。
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000, __skipVersionProbeForTests: true,
    runner: { kind: "antigravity-cli", model: "not-in-catalog" },
    config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.code, "MODEL_INVALID")
  assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0)
  // t-14 #2：模型分支的诊断也要带 §7.2 固定字段（旧实现只有 phase + model + 缓存说明）
  assertPreflightDiag(env, "MODEL_INVALID")
})

// ————————————— T49-47：模型缓存 TTL 走注入时钟（t-32 #4） —————————————

test("T49-47 模型缓存 TTL 由 deps.now 驱动：过期前 MODEL_INVALID、过期后跳过（旧实现写死 Date.now）", async () => {
  // ★ t-32 #4（t-31 代码评审 #4）：预检的模型缓存 TTL 此前写死 Date.now()（本模块其余计时面都走
  //   deps.now / taskTimers）⇒ 注入了 deps.now 的用例无法确定性驱动「缓存过期 ⇒ 跳过 MODEL_INVALID」。
  //   这里用**同一个注入时钟**写缓存（发现路径的 deps.now）再读缓存（任务的 deps.now）：
  //   TTL 边界（严格大于才过期）⇒ 仍 MODEL_INVALID；TTL + 1ms ⇒ 缓存过期 ⇒ 任务正常启动。
  //   变异自证：把读取端改回 Date.now() ⇒ 第 1 条腿先红（真实墙钟远大于注入的 fetchedAt ⇒ 缓存被判过期、
  //   不再 MODEL_INVALID），第 2 条腿随之失去意义。
  _resetAntigravityCachesForTests()
  const base = 1_000_000
  const seam = { platform: "linux", env: { PATH: "" } }
  try {
    const modelSpawn = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "m1\tM1\n" }] } : {}))
    // ★ t-36 #5：时钟只有 deps.now（函数）一种形状（旧 `opts.now` 数值形见本用例末段的兼容腿）。
    const disc = await discoverAntigravityModels(
      { ...seam, spawn: modelSpawn.spawn, probeProxy: okProxy, config: {}, now: () => base },
      { proxyUrl: "http://127.0.0.1:7897", executable: "agy" })
    assert.equal(disc.ok, true, JSON.stringify(disc))
    const sp = makeSpawn((args) => (args.includes("--version")
      ? { events: [{ data: "1.5.24\n" }] }
      : { events: successEvents("started") }))
    const runAt = (clock) => runAntigravityTask(baseDeps(sp.spawn, { ...seam, now: () => clock }), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
      runner: { kind: "antigravity-cli", model: "not-in-catalog" },
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    })
    const within = await runAt(base + ANTIGRAVITY_MODEL_CACHE_TTL_MS)
    assert.equal(within.code, "MODEL_INVALID", "TTL 内（恰在边界）必须 MODEL_INVALID（过期判据是严格大于）："
      + within.code + " | " + within.diagnostics)
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0, "MODEL_INVALID ⇒ 零任务子进程")
    const expired = await runAt(base + ANTIGRAVITY_MODEL_CACHE_TTL_MS + 1)
    assert.equal(expired.ok, true, "注入时钟推进过 TTL ⇒ 缓存过期、跳过模型校验（旧实现写死 Date.now ⇒ 仍 MODEL_INVALID）："
      + expired.code + " | " + expired.diagnostics)
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 1, "缓存过期后恰起一次任务子进程")

    // ★ t-36 #5（t-35 代码评审 🔵 #5）：旧 `opts.now` **数值**形（第二种「现在」形状）按旧形兼容
    //   **一次并 warn**——绝不静默按真实墙钟跑（那会让 TTL 读数不确定）。三条断言：
    //   ① 同一 deps 对象只告警一次且点名 deps.now；② 旧数值形**真的驱动** TTL（换了时钟的 deps
    //   推进过 TTL ⇒ 必须重新发现；若数值形被忽略、退回真实墙钟，缓存会被判为「远未过期」⇒ 红）；
    //   ③ 第二次用的仍是新的 deps 对象 ⇒ 各自一条告警（按对象去重，不跨对象静默）。
    _resetAntigravityCachesForTests()
    const legacySpawn = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "legacy-1\tL1\n" }] } : {}))
    const legacyDepsShape = () => ({ platform: "linux", env: { PATH: "" }, spawn: legacySpawn.spawn, probeProxy: okProxy, config: {} })
    const legacyDeps = legacyDepsShape()
    const legacyWarns = []
    const realWarn = console.warn
    let dLegacy = null
    let dLegacyExpired = null
    try {
      console.warn = (m) => { legacyWarns.push(String(m)) }
      dLegacy = await discoverAntigravityModels(legacyDeps, { proxyUrl: "http://127.0.0.1:7897", executable: "agy-legacy", now: base })
      // 同一 deps 对象再跑一次（缓存已热）⇒ 不得重复告警（一次性按对象去重）
      await discoverAntigravityModels(legacyDeps, { proxyUrl: "http://127.0.0.1:7897", executable: "agy-legacy", now: base + 1 })
      // 新 deps 对象（新去重键）+ 数值时钟推进过 TTL ⇒ 缓存过期、必须重新发现
      dLegacyExpired = await discoverAntigravityModels(legacyDepsShape(),
        { proxyUrl: "http://127.0.0.1:7897", executable: "agy-legacy", now: base + ANTIGRAVITY_MODEL_CACHE_TTL_MS + 1 })
    } finally { console.warn = realWarn }
    assert.equal(dLegacy.ok, true, "旧数值形仍被兼容（不得静默失效）：" + JSON.stringify(dLegacy))
    assert.equal(dLegacyExpired.ok, true, JSON.stringify(dLegacyExpired))
    assert.equal(dLegacyExpired.source, "agy models",
      "旧 `opts.now` 数值形必须真的驱动 TTL（若被忽略而退回真实墙钟，缓存会被判为远未过期）："
      + dLegacyExpired.source)
    assert.equal(legacyWarns.length, 2,
      "告警按 deps 对象去重（同一对象一次；两个对象各一次）：" + JSON.stringify(legacyWarns))
    assert.ok(String(legacyWarns[0]).includes("deps.now"),
      "告警必须点名**新**形状 deps.now：" + JSON.stringify(legacyWarns))
    assert.ok(String(legacyWarns[0]).includes("已弃用"),
      "告警必须明说数值形已弃用（不是静默兼容）：" + JSON.stringify(legacyWarns))
  } finally {
    // 缓存是进程级快照：本腿写完就清（不把夹具的时钟读数留给后续用例）。
    _resetAntigravityCachesForTests()
  }
})

// ————————————— T49-17：模型列表解析 + 缓存 + 失败面 —————————————
// ★ t-36 #3（t-35 代码评审 🟡 #3）：T49-17 原是一条约 130 行、**七个互不相关的段**（解析 / TTL /
//   失败面 / close 结算 / 代理门零 spawn / 探活抛错 / wiring 兜底 + null child）的巨型用例。按批 42 /
//   t-21 / t-31 先例（首段一红 ⇒ 后续腿全不执行，「删实现即红」对后续腿不可达）拆成五个独立顶层用例，
//   断言逐条保留，只换承载用例：17a 解析 + TTL / 17b 失败面 / 17c close 结算 / 17d 代理门 + 探活抛错 /
//   17e wiring 兜底 + null child。台账 docs/test-lifecycle.md §三 计数格同批更新（75 → 79）。

test("T49-17a 模型列表解析（id/name）+ TTL 缓存（进程内快照，过期重新发现）", async () => {
  _resetAntigravityCachesForTests()
  assert.deepEqual(parseAntigravityModels("a\tA Name\nb\tB\n\nc\n"), [
    { id: "a", name: "A Name" }, { id: "b", name: "B" }, { id: "c", name: "c" },
  ])
  const sp = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "m1\tM1\n" }] } : {}))
  // ★ t-36 #5：时钟只经 deps.now（函数）注入（旧 `opts.now` 数值形的兼容腿见 T49-47）。
  const depsAt = (at) => ({ spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {}, now: () => at })
  const base = 1_000_000
  const d1 = await discoverAntigravityModels(depsAt(base), { proxyUrl: "http://127.0.0.1:7897", executable: "agy" })
  assert.equal(d1.ok, true)
  assert.equal(d1.source, "agy models")
  const callsAfterFirst = sp.calls.length
  const d2 = await discoverAntigravityModels(depsAt(base + ANTIGRAVITY_MODEL_CACHE_TTL_MS - 1), { proxyUrl: "http://127.0.0.1:7897", executable: "agy" })
  assert.equal(d2.ok, true)
  assert.equal(d2.source, "cache")
  assert.equal(sp.calls.length, callsAfterFirst, "TTL 内必须走缓存（不再 spawn）")
  // 修复（🟡 #10）：TTL 过期必须重新 spawn（时钟注入 ⇒ 确定性的，不靠真实墙钟）
  const dExp = await discoverAntigravityModels(depsAt(base + ANTIGRAVITY_MODEL_CACHE_TTL_MS + 1), { proxyUrl: "http://127.0.0.1:7897", executable: "agy" })
  assert.equal(dExp.ok, true)
  assert.equal(dExp.source, "agy models", "TTL 过期必须重新发现")
  assert.equal(sp.calls.length, callsAfterFirst + 1, "TTL 过期恰重新 spawn 一次")
})

// ————————————— T49-17b：模型发现的失败面 —————————————

test("T49-17b 模型发现失败面：exit 1 ⇒ PROCESS_ERROR（不抛、不判成功）", async () => {
  _resetAntigravityCachesForTests()
  const bad = makeSpawn(() => ({ events: [{ data: "oops" }], exitCode: 1 }))
  const d3 = await discoverAntigravityModels({ spawn: bad.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} }, { proxyUrl: "http://127.0.0.1:7897", executable: "agy" })
  assert.equal(d3.ok, false)
  assert.equal(d3.code, "PROCESS_ERROR")
})

// ————————————— T49-17c：models 结算等 stdio close —————————————

test("T49-17c close 结算：exit 之后冲刷的模型行必须被计入", async () => {
  // 第四轮修复（🟡 #3）负控：models 结算同样必须等 close——exit 之后冲刷的行必须被计入
  // （旧实现按 exit 结算 ⇒ 模型列表被截断成前半段）。
  _resetAntigravityCachesForTests()
  const lateModels = makeSpawn((args) => (args.includes("models")
    ? { events: [{ data: "m1\tM1\n" }], afterExit: [{ data: "m2\tM2\n" }] }
    : {}))
  const dLate = await discoverAntigravityModels(
    { spawn: lateModels.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} },
    { proxyUrl: "http://127.0.0.1:7897", executable: "agy-late-models" },
  )
  assert.equal(dLate.ok, true, JSON.stringify(dLate))
  assert.deepEqual(dLate.models.map((m) => m.id), ["m1", "m2"], "exit 后冲刷的模型行必须被计入（close 结算）")
})

// ————————————— T49-17d：模型发现的代理门（零 spawn）+ 探活抛错 —————————————

test("T49-17d 代理门：不可达 / URL 不可解析 / 探活抛错 ⇒ PROXY_UNREACHABLE、零 spawn", async () => {
  // 修复（🔴 #1）：代理不可达 ⇒ 模型发现必须**零子进程**（旧实现无条件 spawn agy models）
  _resetAntigravityCachesForTests()
  const spGate = makeSpawn(() => ({ events: [{ data: "m1\tM1\n" }] }))
  const dGate = await discoverAntigravityModels(
    { spawn: spGate.spawn, platform: "linux", env: { PATH: "" }, probeProxy: async () => ({ ok: false, error: "ECONNREFUSED" }), config: {} },
    { proxyUrl: "http://127.0.0.1:7897", executable: "agy" },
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

  // t-13 #10（第五轮评审 🔵 #10）：探活抛错不得逃逸成端点 500——模型发现必须回落
  // {ok:false, code, error} 信封（设计档 §4.8），且仍是零子进程。
  _resetAntigravityCachesForTests()
  const spThrowProbe = makeSpawn(() => ({ events: [{ data: "m1\tM1\n" }] }))
  const dThrowProbe = await discoverAntigravityModels(
    {
      spawn: spThrowProbe.spawn, platform: "linux", env: { PATH: "" }, config: {},
      probeProxy: async () => { throw new Error("probe boom") },
    },
    { proxyUrl: "http://127.0.0.1:7897", executable: "agy" },
  )
  assert.equal(dThrowProbe.ok, false, "探活抛错不得判成功")
  assert.equal(dThrowProbe.code, "PROXY_UNREACHABLE", "探活失败属于代理门失败：" + JSON.stringify(dThrowProbe))
  assert.ok(String(dThrowProbe.error).includes("probe boom"), "抛错原文必须可见：" + dThrowProbe.error)
  assert.equal(spThrowProbe.calls.length, 0, "探活抛错 ⇒ models 发现零 spawn")
})

// ————————————— T49-17e：wiring 兜底 + null child —————————————

test("T49-17e wiring 兜底：spawn 缺 .on / 返回 null ⇒ 信封不 reject、无残留 note", async () => {
  // ★ t-30 #1（t-29 代码评审 🟡 #1）：executor 的 **wiring** 抛错同样不得逃逸——注入的 spawn 返回
  //   `{}`（缺 `.on`）时，`child.on(...)` 在 try 之外抛 ⇒ 旧实现让该 Promise **reject**，
  //   `/antigravity/models` 于是落到 lib/index.mjs 的通用兜底 500 `{ ok:false, error }`（缺 `code`、
  //   状态码 500 而非 502），违反设计档 §4.8「失败时返回 `{ ok:false, code, error }`」。
  //   现在调用点接住 ⇒ 仍是同一个信封形状（`ok:false` + `code` + `error`），且**永不 reject**。
  //   变异自证：删掉 discoverAntigravityModels 调用点的 try/catch ⇒ 本段在「不得 reject」上红。
  _resetAntigravityCachesForTests()
  let wiringReject = null
  let dWiring = null
  try {
    dWiring = await discoverAntigravityModels(
      { spawn: () => ({}), platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} },
      { proxyUrl: "http://127.0.0.1:7897", executable: "agy-wiring" },
    )
  } catch (e) { wiringReject = e }
  assert.equal(wiringReject, null, "executor wiring 抛错不得让模型发现 reject（端点会因此掉进通用 500）："
    + (wiringReject && wiringReject.message))
  assert.equal(dWiring.ok, false, "wiring 抛错不得判成功：" + JSON.stringify(dWiring))
  assert.equal(typeof dWiring.code, "string", "失败面必须带 code（§4.8；缺 code = 端点通用 500 形态）："
    + JSON.stringify(dWiring))
  assert.notEqual(dWiring.code, "", "code 不得为空串：" + JSON.stringify(dWiring))
  assert.equal(dWiring.code, "RUNNER_UNAVAILABLE", "wiring 抛错属宿主侧内部异常（与任务路径同码）："
    + JSON.stringify(dWiring))
  assert.ok(String(dWiring.error).includes("宿主侧判定"),
    "人话必须点名宿主侧判定（不把用户指去查 executable / 版本）：" + dWiring.error)
  assert.ok(String(dWiring.error).includes("is not a function"),
    "抛错原文必须可见（wiring 缺方法）：" + dWiring.error)

  // ★ t-33 #7（t-32 代码评审 #7）：上面这个假子进程**没有 pid**（`{}`）。`killTree` 对无 pid 的 child
  //   直接 resolve false（它自己没有可杀的东西），旧实现却无条件把返回值当「杀失败」⇒ error 里写出
  //   「探测进程可能残留，pid ?」，与实现自己的注释（「极早抛错时……还没有东西可撤」）矛盾：读者会去
  //   查一个**从未存在**的孤儿进程。现在只有真的带 pid 才 kill / 写 note。
  //   变异自证：去掉 pid 判定（恢复无条件 killTree + note）⇒ 下面这条断言红。
  assert.ok(!String(dWiring.error).includes("tree kill failed"),
    "没有 pid（无需终止的探测子进程）时不得写「探测进程可能残留」note：" + dWiring.error)

  // 同一纪律的 null 形态：spawn 返回 null（极早抛错，wiring.child 仍是 null）⇒ 同样不得写残留 note。
  _resetAntigravityCachesForTests()
  let nullReject = null
  let dNull = null
  try {
    dNull = await discoverAntigravityModels(
      { spawn: () => null, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {} },
      { proxyUrl: "http://127.0.0.1:7897", executable: "agy-null-child" },
    )
  } catch (e) { nullReject = e }
  assert.equal(nullReject, null, "spawn 返回 null 的 wiring 抛错不得让模型发现 reject：" + (nullReject && nullReject.message))
  assert.equal(dNull.ok, false, "spawn 返回 null 不得判成功：" + JSON.stringify(dNull))
  assert.equal(dNull.code, "RUNNER_UNAVAILABLE", "仍走宿主侧内部异常码：" + JSON.stringify(dNull))
  assert.ok(String(dNull.error).includes("宿主侧判定"),
    "必须真的走到 wiring 兜底（否则本节空转）：" + dNull.error)
  assert.ok(!String(dNull.error).includes("tree kill failed"),
    "wiring.child 为 null 时不得写「探测进程可能残留」note：" + dNull.error)
})

// ————————————— T49-44：缓存键归一（t-31 #5） —————————————

// ★ t-31 #5（t-30 代码评审 🔵 #5）：模型 / 版本缓存此前按**原始 executable 字符串**作键，而设置页的
//   `?executable=` 覆盖会把同一个 agy.exe 以另一种写法传进来（`"agy"` vs 绝对路径）。旧实现下覆盖值
//   刷新出的目录落进 key A、预检读的是生效配置 key B ⇒ 缓存永远「冷」⇒ 设计档 §5.2 第 5 步的
//   MODEL_INVALID 校验被静默跳过（任务照常启动，用户看不到差别）。
//   变异自证：把两处缓存键改回 `String(executable)` ⇒ ② 的 MODEL_INVALID 转红（任务真的起来）、
//   ③ 的「不再 spawn」转红（同一 exe 被探测两次）。
test("T49-44 模型/版本缓存键按解析后的可执行文件归一：同一 exe 的不同写法共享缓存", async () => {
  const exe = fakeExe()
  // ★ t-31 修复轮（Windows 窄测红）：`resolveExecutableFile` 的契约是「带 .exe 且不含分隔符的串
  //   按**相对路径**（cwd）解析」，不是 PATH 裸名；Windows 上 PATH 裸名是 "agy"（解析器负责补 .exe）。
  //   旧夹具取 `basename(exe.file)` = "agy.exe"，在本机被当成 cwd 相对路径 ⇒ 解析失败 ⇒ 缓存键
  //   两边都落到原始串，`getCachedAntigravityModels` 读不到 ⇒ 本腿在 Windows 上恒红（POSIX 无此形态）。
  const bare = basename(exe.file).replace(/\.exe$/i, "")
  // 同一 exe 的两种写法：裸名（PATH 命中）= 配置值的形态；绝对路径 = 设置页覆盖值的形态。
  const deps = () => ({ platform: process.platform, env: { PATH: exe.dir }, probeProxy: okProxy })
  try {
    // ① 模型缓存：覆盖值用**绝对路径**发现，读取用**裸名** ⇒ 必须命中同一份缓存。
    _resetAntigravityCachesForTests()
    const modelSpawn = makeSpawn((args) => (args.includes("models") ? { events: [{ data: "m1\tM1\n" }] } : {}))
    const disc = await discoverAntigravityModels({ ...deps(), spawn: modelSpawn.spawn, config: {} }, { proxyUrl: "http://127.0.0.1:7897", executable: exe.file })
    assert.equal(disc.ok, true, JSON.stringify(disc))
    const hitBare = getCachedAntigravityModels(bare, Date.now(), deps())
    assert.ok(hitBare, "同一 exe 的另一种写法（裸名）必须命中覆盖值刷新出的缓存（旧实现=另一个槽 ⇒ null）")
    assert.deepEqual(hitBare.models.map((m) => m.id), ["m1"])

    // ② 行为面（真正的缺陷）：发现用绝对路径、任务配置用裸名 ⇒ MODEL_INVALID 必须生效、零任务 spawn。
    const sp = makeSpawn((args) => (args.includes("--version")
      ? { events: [{ data: "1.5.24\n" }] }
      : successEvents("unexpected")))
    const env = await runAntigravityTask({ ...deps(), spawn: sp.spawn }, {
      taskText: "x", cwd: exe.dir, mode: "plan", timeoutMs: 5000,
      runner: { kind: "antigravity-cli", model: "not-in-catalog" },
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: bare } },
    })
    assert.equal(env.code, "MODEL_INVALID",
      "缓存命中必须跨写法：旧实现预检读不到覆盖值写的缓存 ⇒ 冷缓存跳过校验（任务真的起来）：" + JSON.stringify(env))
    assert.equal(sp.calls.filter((c) => c.args.includes("--input-format")).length, 0, "MODEL_INVALID ⇒ 零任务子进程")

    // ③ 版本缓存：绝对路径探测成功后，裸名探测不得再 spawn（同一缓存槽）。
    _resetAntigravityCachesForTests()
    const verSpawn = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.6.0\n" }] } : {}))
    const v1 = await probeAntigravity({ ...deps(), spawn: verSpawn.spawn }, exe.file)
    assert.equal(v1.ok, true, JSON.stringify(v1))
    const n = verSpawn.calls.length
    const v2 = await probeAntigravity({ ...deps(), spawn: verSpawn.spawn }, bare)
    assert.equal(v2.ok, true, JSON.stringify(v2))
    assert.equal(verSpawn.calls.length, n, "同一 exe 的另一种写法必须命中同一版本缓存（旧实现=两次探测）")
  } finally {
    // 缓存是**进程级**快照：本腿写完就清，避免把夹具路径（临时目录）留给后续用例。
    _resetAntigravityCachesForTests()
    rmTmp(exe.dir)
  }
})

// ————————————— T49-25 / T49-26：agentsMdPolicy + 干净根/链接生命周期 —————————————

test("T49-25 agentsMdPolicy 默认 disable（globals + 任务前置语）；respect 不注入 ./repo 说明", () => {
  const g = resolveAntigravityCliGlobals({}).globals
  assert.equal(g.agentsMdPolicy, "disable")
  assert.equal(g.strictReadOnly, false)
  // ★ 批 53（D3）：`proxyUrl` **无内置默认**——未配就是 null（未配即拒跑，见 AG-3）。
  assert.equal(g.proxyUrl, null, "proxyUrl 不得有内置默认（旧实现回落 127.0.0.1:7897 ⇒ 本腿红）")
  assert.equal(g.isolation, "copy", "隔离档缺省 copy")
  const disabledText = buildAntigravityTaskText("TASK", { agentsMdPolicy: "disable" })
  assert.ok(disabledText.includes("./repo"), "disable 下任务前置语必须说明项目根是 ./repo")
  assert.ok(disabledText.includes("TASK"))
  const respectText = buildAntigravityTaskText("TASK", { agentsMdPolicy: "respect" })
  assert.ok(!respectText.includes("./repo"), "respect 下 cwd 已是项目根，不注入 repo 说明")
})

// ★ t-31 #4（t-30 代码评审 🔵 #4）：旧 T49-26 一条用例里塞了**七个**互不相关的夹具段（正常清理顺序 /
//   启动清扫 / 悬挂链接 / 链接类型缝 / 链接实体化负控 / 部分创建 / 删不掉保留根），首段一红后续全部
//   不执行——与批 42 / t-21 / t-24 明文采纳的「拆成独立顶层用例」纪律相反。现按同一先例拆成
//   T49-26a…f（每段自建夹具），断言逐条保留（台账 docs/test-lifecycle.md：§三 计数格同批更新）。
test("T49-26a 干净根/链接生命周期：零拷贝、仅 repo 链接、先删链接再删根、目标完好；respect 分支", () => {
  const project = mkTmp("thincoder-ag-proj-")
  writeFileSync(join(project, "package.json"), "{\"name\":\"p\"}")
  // ★ t-25 #5（t-24 代码评审 🔵 #5）：夹具必须注入 prepareAntigravityWorkspace **真正消费**的
  //   那个缝——链接**类型**只看 deps.osPlatform（win32 ⇒ junction / 其余 ⇒ dir）。旧夹具传的是
  //   子进程面 deps.platform（spawn detached / kill 语义），参数看着像「已注入」其实无效果，
  //   将来有人照抄去控制链接类型会在 Windows 上造出需管理员权限的目录符号链接。
  const ws = prepareAntigravityWorkspace({ osPlatform: process.platform }, "disable", project)
  try {
    assert.equal(ws.ok, true)
    // 链接类型路径的可观察断言（junction 与目录符号链接在 lstat 下都是 symbolic link）：
    // 必须是**链接**而不是实体目录，且解析到真实项目根。
    assert.ok(lstatSync(ws.linkPath).isSymbolicLink(),
      "repo 必须是链接（类型由 osPlatform 决定：win32=junction / 其余=dir），不得是实体目录")
    assert.equal(realpathSync(ws.linkPath), realpathSync(project), "链接必须解析到真实项目根")
    assert.equal(readdirSync(ws.tempRoot).sort().join(","), "repo", "干净根内只允许 repo 链接（零项目副本）")
    assert.equal(readFileSync(join(ws.linkPath, "package.json"), "utf8"), "{\"name\":\"p\"}", "链接可读项目文件")
    writeFileSync(join(ws.linkPath, "written.txt"), "ok")
    assert.ok(existsSync(join(project, "written.txt")), "通过链接写入应落到真实项目")
    // ★ t-28 #3（t-27 代码评审 🟡 #3）：**正常清理腿**的顺序也必须可观测。设计档 §10 的 T49-26
    //   变异自证写「反序删除 ⇒ 红」，但旧实现里 cleanupAntigravityWorkspace 没有注入缝、测试只在
    //   启动清扫腿注入探针 ⇒ 把清理腿改成「先 rm 根」后该腿仍然绿（Node 的 rm 只删 reparse point、
    //   不跟随链接）。现在清理腿与启动清扫**共用同一条同步 fs 注入缝**（deps.sweepFs），并断言「先删链接、
    //   后删根」。变异自证：把 discardCleanRoot 改成先 rmSync(root) ⇒ 链接已随根消失 ⇒ 探针只剩
    //   rmSync ⇒ 本组红。
    const cleanupCalls = []
    const cleanupFs = {
      readdirSync: (...a) => readdirSync(...a),
      statSync: (...a) => statSync(...a),
      lstatSync: (...a) => lstatSync(...a),
      rmSync: (...a) => { cleanupCalls.push("rmSync:" + basename(a[0])); return rmSync(...a) },
      rmdirSync: (...a) => { cleanupCalls.push("rmdirSync:" + basename(a[0])); return rmdirSync(...a) },
      unlinkSync: (...a) => { cleanupCalls.push("unlinkSync:" + basename(a[0])); return unlinkSync(...a) },
    }
    const err = cleanupAntigravityWorkspace(ws, { sweepFs: cleanupFs })
    assert.equal(err, null)
    assert.equal(existsSync(ws.tempRoot), false, "干净根必须被清除")
    const cleanupLinkIdx = cleanupCalls.findIndex((c) => c === "rmdirSync:repo" || c === "unlinkSync:repo")
    const cleanupRootIdx = cleanupCalls.indexOf("rmSync:" + basename(ws.tempRoot))
    assert.ok(cleanupLinkIdx >= 0, "清理腿必须先删 repo 链接：" + JSON.stringify(cleanupCalls))
    assert.ok(cleanupRootIdx > cleanupLinkIdx,
      "清理腿必须「先删链接、再删干净根」（§6.3；反序 ⇒ 本组红）：" + JSON.stringify(cleanupCalls))
    assert.ok(existsSync(join(project, "package.json")), "清理不得删到真实项目")
    assert.ok(existsSync(join(project, "written.txt")), "链接目标不得被递归删除")
  } finally {
    cleanupAntigravityWorkspace(ws)
    rmTmp(project)
  }
  const respect = prepareAntigravityWorkspace({ osPlatform: process.platform }, "respect", project)
  assert.equal(respect.ok, true)
  assert.equal(respect.cwd, project)
  assert.equal(respect.tempRoot, null)
})

// ————————————— T49-26b1：启动清扫（陈旧/新鲜 + 旧键 deps.fs 一次性 warn） —————————————
// ★ t-32 #5（t-31 代码评审 #5）：t-31 修复轮又把八段互不相关的腿塞回同一条 T49-26b（首段一红后续
//   全部不执行），与批 42 / t-21 / t-24 / t-31 拆出的 T49-26c…f 粒度纪律相反。现按同一先例再拆成
//   b1（陈旧/新鲜清扫 + 旧键 warn/照旧使用）/ b2（快照形状正控 + disable/respect 端到端）/
//   b3（非法形状负控）——每段自建夹具（台账 docs/test-lifecycle.md：§三 计数格同批更新）。
test("T49-26b1 启动清扫：只清 >24h 的本插件干净根；旧键 deps.fs 同步形状 ⇒ 一次性 warn + 照旧使用", () => {
  // 启动清扫：只清 >24h 的本插件干净根；新鲜目录保留
  const tmpRoot = mkTmp("thincoder-ag-sweep-stale-")
  // ★ 2026-12-08 宿主回归（stage 1 红 / stage 2 绿 ⇒ 夹具抖动，不是实现缺陷）：**新鲜根的 mtime 不得取「现在」**。
  //   mkdirSync 落的 mtime 精度高于 Date.now()（NTFS 100ns 刻度，可能落到「当前毫秒」之后），于是
  //   now - mtimeMs 可能是**负的亚毫秒**：olderThanMs=0 时「0-ε < 0」成立 ⇒ 直接 continue ⇒ swept=0（旧
  //   夹具取「现在」⇒ 本腿偶发红）。夹具因此把时钟与年龄都钉死，与真实墙钟无关：
  //   ① 新鲜根 mtime 显式拨到 **60s 前**（年龄 60000ms：既 > 0ms 阈值，又 << 24h 阈值 ⇒ 两个阈值都可判别）；
  //   ② 本腿全部清扫调用注入 deps.now（adapter 自 t-21 #12 起消费该时钟缝）⇒ 进程被挂起/降速也不改读数。
  const clockNow = Date.now()
  const freshMtime = new Date(clockNow - 60 * 1000)
  const longAgo = new Date(clockNow - 48 * 3600 * 1000)
  const clock = { now: () => clockNow }
  try {
    const stale = join(tmpRoot, "thincoder-antigravity-stale")
    const fresh = join(tmpRoot, "thincoder-antigravity-fresh")
    mkdirSync(stale)
    mkdirSync(fresh)
    writeFileSync(join(stale, "repo"), "not-a-real-link") // 不存在链接时 removeRepoLink 容忍
    utimesSync(stale, longAgo, longAgo)
    utimesSync(fresh, freshMtime, freshMtime)
    const swept = sweepStaleAntigravityRoots(clock, { tmpDir: tmpRoot, olderThanMs: 24 * 3600 * 1000 })
    assert.ok(swept >= 1)
    assert.equal(existsSync(stale), false)
    assert.equal(existsSync(fresh), true, "未超过阈值的干净根必须保留")
    // olderThanMs=0 = 清扫全部本插件干净根（测试注入的「陈旧」语义）。
    //   ★ 宿主回归（见上）：年龄恒为 60000ms ⇒ 该腿不再取决于「mtime 与 now 谁先取到」。
    //   0 仍是**合法阈值**（不得回落到 24h 缺省）——回落时 60s 的新鲜根会被保留 ⇒ 本组红。
    const sweptAll = sweepStaleAntigravityRoots(clock, { tmpDir: tmpRoot, olderThanMs: 0 })
    assert.ok(sweptAll >= 1, "olderThanMs=0 必须清扫新鲜干净根（0 是合法阈值，不得回落 24h 缺省）：swept=" + sweptAll)
    assert.equal(existsSync(fresh), false, "olderThanMs=0 时新鲜目录也属清扫面")
    // ★ t-30 #4：旧键 deps.fs 的**同步六方法**形状 ⇒ 一次性 console.warn 点名改名，并**照旧使用**该面。
    //   变异自证：删掉 sweepFsOf 的旧键分支 ⇒ 旧键注入静默回落（warn 计数 0、探针 legacyCalls 为空）。
    const legacyRoot = join(tmpRoot, "thincoder-antigravity-legacy")
    mkdirSync(legacyRoot)
    utimesSync(legacyRoot, longAgo, longAgo)
    const legacyCalls = []
    const legacyFs = {
      readdirSync: (...a) => readdirSync(...a),
      statSync: (...a) => statSync(...a),
      lstatSync: (...a) => lstatSync(...a),
      rmSync: (...a) => { legacyCalls.push("rmSync:" + basename(a[0])); return rmSync(...a) },
      rmdirSync: (...a) => { legacyCalls.push("rmdirSync:" + basename(a[0])); return rmdirSync(...a) },
      unlinkSync: (...a) => { legacyCalls.push("unlinkSync:" + basename(a[0])); return unlinkSync(...a) },
    }
    // 同一 deps 对象（WeakSet 去重键 ⇒ warn 恰一次）再带受控时钟：legacyRoot 的 mtime 是 clockNow-48h，
    // 年龄恒为 48h，不随真实墙钟漂移。
    const legacyDeps = { fs: legacyFs, now: () => clockNow }
    const legacyWarns = []
    const realWarn = console.warn
    let legacySwept = null
    try {
      console.warn = (m) => { legacyWarns.push(String(m)) }
      legacySwept = sweepStaleAntigravityRoots(legacyDeps, { tmpDir: tmpRoot, olderThanMs: 24 * 3600 * 1000 })
      // 同一个 deps 对象再跑一次（prepare / 清理 / 启动清扫共用同一 deps 的真实形态）⇒ 不得重复告警
      sweepStaleAntigravityRoots(legacyDeps, { tmpDir: tmpRoot, olderThanMs: 24 * 3600 * 1000 })
    } finally { console.warn = realWarn }
    assert.equal(legacySwept, 1, "旧键 deps.fs 的同步形状必须照旧被**使用**（不得静默回落到 node:fs）："
      + JSON.stringify(legacyCalls))
    assert.ok(legacyCalls.some((c) => c === "rmSync:thincoder-antigravity-legacy"),
      "旧键注入面必须真的参与清扫（探针记录到删根）：" + JSON.stringify(legacyCalls))
    assert.equal(legacyWarns.length, 1, "同一 deps 对象只告警一次（one-time，不是每次调用一条）："
      + JSON.stringify(legacyWarns))
    assert.ok(String(legacyWarns[0]).includes("deps.sweepFs"), "告警必须点名**新**名字 deps.sweepFs："
      + JSON.stringify(legacyWarns))
    assert.ok(String(legacyWarns[0]).includes("deps.fs"), "告警必须点名**旧**键 deps.fs（否则读者不知道在说哪个键）："
      + JSON.stringify(legacyWarns))
    assert.equal(existsSync(legacyRoot), false, "旧键注入面清扫后干净根必须消失")
  } finally { rmTmp(tmpRoot) }
})

// ————————————— T49-26b2：deps.fs 异步快照形状（正控 + disable/respect 端到端） —————————————
test("T49-26b2 deps.fs={readdir,stat} 快照形状：清扫静默用缺省面；disable/respect 端到端都跑通", async () => {
  // ★ t-31（修 t-31 代码评审 🔴）：设计档 §8.1 的 deps.fs = { readdir, stat } 是**异步快照**缝。
  //   旧实现见任何 deps.fs 都按旧清扫键处理 ⇒ 异步形状 fail-closed：disable 下 prepare 抛错
  //   （信封 RUNNER_UNAVAILABLE）、成功评审的 cleanup 返回错误（CLEANUP_FAILED）。
  //   现在按形状三分：快照形状必须**静默**走缺省清扫面（本段正控）；非法形状见 T49-26b3。
  const snapshotShape = { readdir: async () => [], stat: fsp.stat }
  const sweepRoot = mkTmp("thincoder-ag-sweep-snapshot-")
  const project = mkTmp("thincoder-ag-fsseam-")
  try {
    // ① 清扫面：快照形状 ⇒ 静默用**缺省同步面**——用一条真的陈旧干净根证明缺省面被消费（且零告警）。
    const staleRoot = join(sweepRoot, "thincoder-antigravity-stale")
    mkdirSync(staleRoot)
    const longAgo = new Date(Date.now() - 48 * 3600 * 1000)
    utimesSync(staleRoot, longAgo, longAgo)
    const sweepWarns = []
    const realWarn = console.warn
    let swept = 0
    try {
      console.warn = (m) => { sweepWarns.push(String(m)) }
      swept = sweepStaleAntigravityRoots({ fs: snapshotShape }, { tmpDir: sweepRoot, olderThanMs: 24 * 3600 * 1000 })
    } finally { console.warn = realWarn }
    assert.equal(swept, 1, "快照形状 ⇒ 清扫静默用缺省同步面（旧实现 fail-closed 抛错）：" + JSON.stringify(sweepWarns))
    assert.equal(existsSync(staleRoot), false, "缺省清扫面必须真的清掉陈旧干净根")
    assert.equal(sweepWarns.length, 0, "deps.fs={readdir,stat} 是合法快照缝 ⇒ 不得报「已改名」告警"
      + JSON.stringify(sweepWarns))
    // ② prepare / cleanup（disable）：快照形状不得 fail-closed，清理必须成功且不告警。
    const snapshotWarns = []
    const warnBeforeSnapshot = console.warn
    let snapshotWs = null
    let snapshotCleanup = null
    try {
      console.warn = (m) => { snapshotWarns.push(String(m)) }
      snapshotWs = prepareAntigravityWorkspace({ osPlatform: process.platform, fs: snapshotShape }, "disable", project)
      assert.equal(snapshotWs.ok, true, "deps.fs={readdir,stat} 是快照缝，disable 下 prepare 不得 fail-closed："
        + JSON.stringify(snapshotWs))
      snapshotCleanup = cleanupAntigravityWorkspace(snapshotWs, { fs: snapshotShape })
    } finally { console.warn = warnBeforeSnapshot }
    assert.equal(snapshotCleanup, null, "快照形状下 cleanup 必须成功（旧实现返回错误 ⇒ 成功评审被改写成 CLEANUP_FAILED）："
      + String(snapshotCleanup))
    assert.equal(existsSync(snapshotWs.tempRoot), false, "正常清理后干净根必须消失")
    assert.equal(snapshotWarns.length, 0, "deps.fs={readdir,stat} 是设计档 §8.1 的合法快照缝 ⇒ 清扫面**不得**报「已改名」告警："
      + JSON.stringify(snapshotWarns))
    // ③ respect：快照形状同样不得让 prepare fail-closed。
    const respectWs = prepareAntigravityWorkspace({ osPlatform: process.platform, fs: snapshotShape }, "respect", project)
    assert.equal(respectWs.ok, true, "respect 下 deps.fs 快照形状同样不得让 prepare fail-closed")
    assert.equal(respectWs.cwd, project)
    assert.equal(respectWs.tempRoot, null)
    // ④ 端到端：两条策略都要真的跑通一次任务（旧实现 disable 在 prepare 就失败）。
    const exe = fakeExe()
    try {
      for (const policy of ["disable", "respect"]) {
        _resetAntigravityCachesForTests()
        let fsReads = 0
        const taskFs = { readdir: async () => { fsReads += 1; return [] }, stat: fsp.stat }
        const sp = makeSpawn((args) => (args.includes("--version")
          ? { events: [{ data: "1.5.24\n" }] }
          : { events: successEvents("ok") }))
        const env = await runAntigravityTask(baseDeps(sp.spawn, {
          fs: taskFs,
          execFile: async () => { throw new Error("no git") },
        }), {
          taskText: "x", cwd: project, mode: "plan", timeoutMs: 5000, changeCheck: true,
          runner: { kind: "antigravity-cli" },
          config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: exe.file, agentsMdPolicy: policy } },
        })
        assert.equal(env.ok, true, policy + " 下 deps.fs={readdir,stat} 必须作为快照缝可用（旧实现 prepare 即失败）："
          + JSON.stringify({ code: env.code, diagnostics: env.diagnostics }))
        assert.ok(fsReads >= 2, policy + " 下快照缝必须真的被消费（before/after 各一次）：" + fsReads)
      }
    } finally { rmTmp(exe.dir) }
  } finally { rmTmp(project); rmTmp(sweepRoot) }
})

// ————————————— T49-26b3：非法注入形状负控（deps.fs / deps.sweepFs） —————————————
test("T49-26b3 非法注入形状负控：deps.fs / deps.sweepFs 非对象或部分同步 ⇒ fail-closed 并点名 deps.sweepFs", () => {
  const tmpRoot = mkTmp("thincoder-ag-sweep-bad-")
  try {
    // ★ t-28 #7：同步/异步两种 fs 面**不得混用**——把异步快照形状喂给 deps.sweepFs（同步清扫面）
    //   必须 fail-closed 抛错，绝不静默回落到缺省面。
    assert.throws(() => sweepStaleAntigravityRoots({ sweepFs: { readdir: async () => [], stat: async () => ({}) } },
      { tmpDir: tmpRoot, olderThanMs: 0 }), /deps\.sweepFs/, "异步快照形状喂给 deps.sweepFs ⇒ 必须 fail-closed")
    // 负控：非对象 / 部分同步 / 两者都不是 ⇒ fail-closed 抛错，点名 deps.sweepFs（不得静默回落）。
    const badShapes = [
      ["函数", () => {}],
      ["字符串", "not-an-fs"],
      ["部分同步", { readdirSync: () => [], statSync: () => ({}) }],
    ]
    const badWarns = []
    const warnBeforeBad = console.warn
    try {
      console.warn = (m) => { badWarns.push(String(m)) }
      for (const [label, value] of badShapes) {
        assert.throws(() => sweepStaleAntigravityRoots({ fs: value }, { tmpDir: tmpRoot, olderThanMs: 0 }),
          /deps\.sweepFs/, "deps.fs=" + label + " ⇒ 必须 fail-closed 并点名 deps.sweepFs")
      }
      assert.throws(() => sweepStaleAntigravityRoots({ sweepFs: () => {} },
        { tmpDir: tmpRoot, olderThanMs: 0 }), /deps\.sweepFs/,
      "deps.sweepFs 非对象（函数）⇒ 必须 fail-closed，不得静默回落到缺省面")
    } finally { console.warn = warnBeforeBad }
    assert.equal(badWarns.length, 0, "非法形状靠抛错可见，不再触发「已改名」告警：" + JSON.stringify(badWarns))
    // 观测到的两条失败路径也必须 fail-closed（不是抛到调用方）：prepare 返回 ok:false、cleanup 返回原因。
    const badPrepare = prepareAntigravityWorkspace({ fs: () => {} }, "disable", tmpRoot)
    assert.equal(badPrepare.ok, false, "非法 deps.fs 形状 ⇒ prepare 必须 fail-closed（未创建干净根）：" + JSON.stringify(badPrepare))
    assert.match(String(badPrepare.reason), /deps\.sweepFs/, "prepare 失败原因必须点名 deps.sweepFs：" + badPrepare.reason)
    // ★ t-32 #2（t-31 代码评审 #2）：**无条目可清**（tempRoot/linkPath 皆 null）现在先短路返回 null
    //   （非法清扫面不得把成功评审改写成 CLEANUP_FAILED）；fail-closed 只在**确有条目要删**时成立。
    assert.equal(cleanupAntigravityWorkspace({ tempRoot: null, linkPath: null }, { fs: "nope" }), null,
      "无条目可清 ⇒ 不解析清扫面（旧实现返回错误）")
    const badCleanup = cleanupAntigravityWorkspace({ tempRoot: tmpRoot, linkPath: null }, { fs: "nope" })
    assert.match(String(badCleanup), /deps\.sweepFs/, "确有条目要删 + 非法 deps.fs 形状 ⇒ cleanup 必须返回点名 deps.sweepFs 的原因：" + String(badCleanup))
    assert.equal(existsSync(tmpRoot), true, "fail-closed 不得删除任何条目")
  } finally { rmTmp(tmpRoot) }
})

// ————————————— T49-26c：悬挂链接的启动清扫 —————————————
test("T49-26c 悬挂链接的启动清扫：lstat 语义 ⇒ 先 unlink 链接、再递归删根", () => {
  // 夹具自带独立临时基座（不与 T49-26b 共享 tmpRoot：一段红不遮蔽其余段）。
  const tmpRoot = mkTmp("thincoder-ag-sweep-dangling-")
  const longAgo = new Date(Date.now() - 48 * 3600 * 1000)
  try {
    // ★ t-26 #3（t-25 代码评审 🔵 #3）：**悬挂链接**的启动清扫必须先删链接再递归删根。
    //   existsSync 跟随链接 ⇒ 悬挂 junction / 符号链接（目标不存在）返回 false，旧实现因此跳过
    //   removeRepoLink 直接 rmSync(root)，绕过设计档 §6.3/§9 的「先删链接再删目录」不变量。
    //   这里用**真实悬挂链接** + 注入的 fs 探针记录调用顺序（探针同时提供 existsSync，以便旧实现
    //   真的跑起来并**因顺序断言失败**而红，而不是靠缺方法抛错——那会红成另一个理由）。
    const danglingRoot = join(tmpRoot, "thincoder-antigravity-dangling")
    mkdirSync(danglingRoot)
    const danglingLink = join(danglingRoot, "repo")
    const danglingTarget = join(tmpRoot, "gone-target")
    symlinkSync(danglingTarget, danglingLink, process.platform === "win32" ? "junction" : "dir")
    assert.equal(lstatSync(danglingLink).isSymbolicLink(), true, "夹具：repo 必须是链接（悬挂也算）")
    assert.equal(existsSync(danglingLink), false, "夹具：悬挂链接的 existsSync 必须为 false（旧实现的盲区）")
    utimesSync(danglingRoot, longAgo, longAgo)
    const sweepCalls = []
    // 探针 fs 的每一项委托都必须是本档 **node:fs 具名导入**里的真实函数（readdirSync / statSync /
    // lstatSync / rmSync / rmdirSync / unlinkSync 均已导入）。少了任何一个导入 ⇒ 该委托抛
    // ReferenceError ⇒ sweepStaleAntigravityRoots 的 `try { fsApi.lstatSync(root) } catch { continue }`
    // 把**每个候选根**静默跳过（swept = 0、sweepCalls = []）——**腿红但红在夹具自己的拼写错误上**，
    // 断言文本会误导成实现缺陷。★ t-27 宿主回归：旧夹具漏导入 `statSync` ⇒ 悬挂链接腿恒 0/1 红。
    const probeFs = {
      readdirSync: (...a) => readdirSync(...a),
      statSync: (...a) => statSync(...a),
      lstatSync: (...a) => lstatSync(...a),
      existsSync: (...a) => existsSync(...a),
      rmSync: (...a) => { sweepCalls.push("rmSync:" + basename(a[0])); return rmSync(...a) },
      rmdirSync: (...a) => { sweepCalls.push("rmdirSync:" + basename(a[0])); return rmdirSync(...a) },
      unlinkSync: (...a) => { sweepCalls.push("unlinkSync:" + basename(a[0])); return unlinkSync(...a) },
    }
    const sweptDangling = sweepStaleAntigravityRoots({ sweepFs: probeFs }, { tmpDir: tmpRoot, olderThanMs: 24 * 3600 * 1000 })
    assert.equal(sweptDangling, 1, "悬挂链接的陈旧干净根必须被清扫：" + JSON.stringify(sweepCalls))
    assert.equal(existsSync(danglingRoot), false, "清扫后干净根必须消失")
    const linkCallIdx = sweepCalls.findIndex((c) => c === "rmdirSync:repo" || c === "unlinkSync:repo")
    const rmCallIdx = sweepCalls.indexOf("rmSync:thincoder-antigravity-dangling")
    assert.ok(linkCallIdx >= 0, "悬挂链接必须被 unlink（existsSync 语义 ⇒ 跳过删链接）：" + JSON.stringify(sweepCalls))
    assert.ok(rmCallIdx > linkCallIdx,
      "必须先删链接再递归删根（设计档 §6.3/§9 的顺序契约）：" + JSON.stringify(sweepCalls))

    // ★ t-33 #6（t-32 代码评审 #6）：候选根**自身是链接**（thincoder-antigravity-* 指向别处）时必须跳过。
    //   旧实现用 statSync（跟随链接）：年龄按**目标** mtime 算、isDirectory() 也为真 ⇒ discardCleanRoot
    //   会穿过该链接去掉目标里的 `repo` 条目（违反设计档 §6.3/§9「绝不碰链接目标」）。现在 lstatSync +
    //   跳过非 real directory：链接根原样保留、目标文件逐字未动。
    //   变异自证：把 lstatSync 改回 statSync ⇒ sweptLink=1 且 victim/repo 被 unlink ⇒ 三条断言红。
    const victim = join(tmpRoot, "victim-project")
    mkdirSync(victim)
    const victimRepo = join(victim, "repo")
    writeFileSync(victimRepo, "victim repo payload")
    utimesSync(victim, longAgo, longAgo)
    const linkRoot = join(tmpRoot, "thincoder-antigravity-linked")
    symlinkSync(victim, linkRoot, process.platform === "win32" ? "junction" : "dir")
    assert.equal(lstatSync(linkRoot).isSymbolicLink(), true, "夹具：候选根必须是链接")
    const sweptLink = sweepStaleAntigravityRoots({ sweepFs: probeFs }, { tmpDir: tmpRoot, olderThanMs: 0 })
    assert.equal(sweptLink, 0, "链接形态的候选根不得计入清扫（lstat 语义）：" + JSON.stringify(sweepCalls))
    assert.equal(lstatSync(linkRoot).isSymbolicLink(), true, "链接根必须原样保留（不得跟随进去删）")
    assert.equal(existsSync(victimRepo), true, "绝不碰链接目标：目标里的 repo 条目必须完好")
  } finally {
    // ★ AGENTS.md §四.5：删临时基座前先删**链接本身**（非递归 ⇒ 不跟随 ReparsePoint 删目标）。
    try { rmSync(join(tmpRoot, "thincoder-antigravity-linked"), { force: true }) } catch { /* 不存在 */ }
    rmTmp(tmpRoot)
  }
})

// ————————————— T49-26d：链接类型由 osPlatform 决定 —————————————
test("T49-26d 链接类型：osPlatform=win32 ⇒ junction（读 deps.platform ⇒ dir ⇒ 本腿红）", () => {
  // ★ t-27 #4（t-26 代码评审 🔵 #4）/ t-27 宿主回归：**链接类型**的可红路径单独成段（独立夹具）。
  //   旧夹具传 osPlatform: process.platform（与实现缺省同值）⇒ 把实现改回读 deps.platform 仍然绿。
  //   这里注入**可判别缝** `deps.symlinkSync` 记录第三实参，且 osPlatform=win32 / platform=linux：
  //   正确实现 ⇒ "junction"；读 deps.platform ⇒ "dir" ⇒ 本段红（Windows 上 "dir" 无符号链接
  //   权限时直接 EPERM ⇒ 同样红）。跨平台可判：缝委托真实 symlinkSync 落盘，POSIX 忽略 type、
  //   Windows junction 免管理员权限。
  //   ★ 刻意与上面的启动清扫段**物理分离**：清扫腿用的是真实悬挂 junction + 真实陈旧干净根 +
  //     真实 fs 探针（不经过这条可判别缝），两段不共享任何 fs 状态——可判别缝因此只服务于「第三
  //     实参是 junction 还是 dir」这一个断言，不会被当成清扫腿的夹具（两种夹具的失败面互不遮蔽）。
  //   ★ t-27 宿主回归（链接实体化）：缝**委托**给真实 symlinkSync 落一个真链接（只拦截第三实参），
  //     因此这段同时证明「junction 实参真的被用来创建」与「创建后的 lstat 核验通过」；POSIX 忽略
  //     type、Windows 上 junction 免管理员权限 ⇒ 跨平台可跑。
  //   项目路径改用自己的空夹具目录（不复用已被 rmTmp 删掉的 project）。
  const seamProject = mkTmp("thincoder-ag-seam-")
  const linkTypes = []
  const seamWs = prepareAntigravityWorkspace({
    osPlatform: "win32",
    platform: "linux",
    symlinkSync: (target, at, type) => { linkTypes.push(type); return symlinkSync(target, at, type) },
  }, "disable", seamProject)
  try {
    assert.equal(seamWs.ok, true, "注入缝路径必须成功：" + JSON.stringify(seamWs))
    assert.deepEqual(linkTypes, ["junction"],
      "链接类型必须由 osPlatform 决定（读 deps.platform ⇒ dir）：" + JSON.stringify(linkTypes))
    assert.equal(lstatSync(seamWs.linkPath).isSymbolicLink(), true,
      "缝落盘的 repo 必须真的是链接（实体目录 = 违反零拷贝不变量）")
    assert.equal(realpathSync(seamWs.linkPath), realpathSync(seamProject), "缝落盘的链接必须解析到夹具根")
  } finally {
    cleanupAntigravityWorkspace(seamWs)
    rmTmp(seamProject)
  }
})

// ————————————— T49-26e：链接实体化负控 —————————————
test("T49-26e 链接实体化负控：落盘的 repo 不是链接 ⇒ fail-closed 并立刻清理干净根", () => {
  // ★ t-27 宿主回归负控（链接实体化 ⇒ fail-closed）：创建调用「成功」但落盘的不是链接
  //   （这里让缝把 repo 造成实体目录）⇒ 实现必须返回 ok:false、原因点名「不是符号链接」，
  //   并立刻清理干净根；绝不能让任务在「有副本的干净根」里跑（零拷贝不变量）。
  //   变异自证：删掉 prepareAntigravityWorkspace 创建后的 lstat 核验 ⇒ 本段红（ok=true）。
  const bogusProject = mkTmp("thincoder-ag-bogus-")
  let bogusRoot = null
  const bogusWs = prepareAntigravityWorkspace({
    osPlatform: "win32",
    symlinkSync: (target, at) => { bogusRoot = dirname(at); mkdirSync(at) },
  }, "disable", bogusProject)
  try {
    assert.equal(bogusWs.ok, false, "落盘的 repo 不是链接 ⇒ 必须 fail-closed：" + JSON.stringify(bogusWs))
    assert.ok(String(bogusWs.reason).includes("不是符号链接"), "失败原因必须点名「不是符号链接」：" + bogusWs.reason)
    assert.equal(existsSync(bogusRoot), false, "fail-closed 必须立刻清理干净根（不留实体 repo）")
  } finally { rmTmp(bogusProject) }
})

// ————————————— T49-26f：部分创建 / 删不掉时保留干净根 —————————————
test("T49-26f 部分创建 ⇒ 先删链接再删根；链接删不掉 ⇒ 保留干净根给启动清扫", () => {
  // ★ t-28 #1：**链接创建抛错但条目已落盘**（部分创建）时，fail-closed 必须**先删链接、再删根**
  //   ——旧实现直接 `rmSync(root)`，repo 条目连同干净根一起被递归删除（§6.3 禁止的反序；此刻条目
  //   可能已是指向真实项目的链接）。注入 fs 探针记录顺序，断言 removeRepoLink 真的先跑。
  const partialProject = mkTmp("thincoder-ag-partial-")
  let partialRoot = null
  const partialCalls = []
  const partialFs = {
    readdirSync: (...a) => readdirSync(...a),
    statSync: (...a) => statSync(...a),
    lstatSync: (...a) => lstatSync(...a),
    rmSync: (...a) => { partialCalls.push("rmSync:" + basename(a[0])); return rmSync(...a) },
    rmdirSync: (...a) => { partialCalls.push("rmdirSync:" + basename(a[0])); return rmdirSync(...a) },
    unlinkSync: (...a) => { partialCalls.push("unlinkSync:" + basename(a[0])); return unlinkSync(...a) },
  }
  const partialWs = prepareAntigravityWorkspace({
    osPlatform: process.platform,
    sweepFs: partialFs,
    symlinkSync: (target, at, type) => {
      partialRoot = dirname(at)
      symlinkSync(target, at, type)
      throw new Error("boom after link created")
    },
  }, "disable", partialProject)
  try {
    assert.equal(partialWs.ok, false, "链接创建抛错 ⇒ 必须 fail-closed：" + JSON.stringify(partialWs))
    assert.ok(String(partialWs.reason).includes("repo 链接创建失败"), partialWs.reason)
    const partialLinkIdx = partialCalls.findIndex((c) => c === "rmdirSync:repo" || c === "unlinkSync:repo")
    const partialRootIdx = partialCalls.indexOf("rmSync:" + (partialRoot ? basename(partialRoot) : "?"))
    assert.ok(partialLinkIdx >= 0, "已落盘的 repo 条目必须先被删除：" + JSON.stringify(partialCalls))
    assert.ok(partialRootIdx > partialLinkIdx,
      "链接创建失败分支也必须「先删链接、再删根」：" + JSON.stringify(partialCalls))
    assert.equal(existsSync(partialRoot), false, "链接删掉后干净根必须被清除")
  } finally { rmTmp(partialProject) }

  // ★ t-28 #1（t-27 代码评审 🟡 #1）负控：**链接条目删不掉**（实体目录且非空）时，两条 fail-closed
  //   分支必须**保留干净根**（留给 24h 启动清扫重试），绝不先递归删根。旧实现是裸
  //   `rmSync(root, {recursive:true})`——先删根、且根本没删 repo 条目（§6.3 禁止的反序）。
  //   变异自证：把 failClosed 改回裸 rmSync(root) ⇒ 根被删 ⇒ 本组红。
  const stuckProject = mkTmp("thincoder-ag-stuck-")
  let stuckRoot = null
  const stuckWs = prepareAntigravityWorkspace({
    osPlatform: "win32",
    symlinkSync: (target, at) => {
      stuckRoot = dirname(at)
      mkdirSync(at)
      writeFileSync(join(at, "copy.txt"), "copied")
    },
  }, "disable", stuckProject)
  try {
    assert.equal(stuckWs.ok, false, "非链接且删不掉的 repo 条目 ⇒ 必须 fail-closed：" + JSON.stringify(stuckWs))
    assert.ok(String(stuckWs.reason).includes("不是符号链接"), stuckWs.reason)
    assert.ok(String(stuckWs.reason).includes("未能完全清理"),
      "链接条目删不掉时必须点名残留（绝不静默）：" + stuckWs.reason)
    assert.equal(existsSync(stuckRoot), true, "链接删不掉时不得递归删根（保留给 24h 启动清扫）")
  } finally {
    if (stuckRoot) rmTmp(stuckRoot)
    rmTmp(stuckProject)
  }
})

// ————————————— T49-45：无条目可清 ⇒ 不解析清扫面（t-32 #2） —————————————

test("T49-45 无条目可清 ⇒ 清理不解析清扫面：respect 下非法注入不得把成功评审改写成 CLEANUP_FAILED", async () => {
  // ★ t-32 #2（t-31 代码评审 #2）：旧实现先解析清扫面再判断有没有东西要删——respect 模式
  //   （tempRoot/linkPath 都为 null）下若能注入非法清扫面，清理就返回错误，fin 的
  //   `if (killFailed || cleanupErr)` 于是把一次**成功**评审改写成 CLEANUP_FAILED，而实际上一个
  //   条目都没删。现在无条目可清 ⇒ 直接返回 null；形状解析与 fail-closed 只发生在确有条目要删时。
  //   变异自证：删掉短路 ⇒ 前两条断言返回错误串、端到端腿的 env.code 变 CLEANUP_FAILED。
  assert.equal(cleanupAntigravityWorkspace({ ok: true, cwd: "/p", tempRoot: null, linkPath: null }, { sweepFs: () => {} }), null,
    "无条目可清 ⇒ 不得因非法清扫面返回失败（旧实现 ⇒ 清理错误 ⇒ CLEANUP_FAILED）")
  assert.equal(cleanupAntigravityWorkspace({ ok: true, tempRoot: null, linkPath: "" }, { fs: "nope" }), null,
    "空串 linkPath 同样视为无条目可清")
  // fail-closed 保留：**确有条目要删**时非法形状仍返回点名原因，且一个条目都没删。
  const realRoot = mkTmp("thincoder-ag-noop-root-")
  try {
    const stillThere = cleanupAntigravityWorkspace({ tempRoot: realRoot, linkPath: null }, { sweepFs: () => {} })
    assert.match(String(stillThere), /deps\.sweepFs/, "确有条目要删 + 非法清扫面 ⇒ 仍须 fail-closed 并点名：" + String(stillThere))
    assert.equal(existsSync(realRoot), true, "fail-closed 不得删除任何条目")
  } finally { rmTmp(realRoot) }
  // 端到端：respect 策略 + 非法清扫面注入 ⇒ 评审仍成功（旧实现 start→fin 的 cleanupErr 分支 ⇒ CLEANUP_FAILED）。
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: successEvents("reviewed body") }))
  const env = await runAntigravityTask(baseDeps(sp.spawn, { sweepFs: () => {} }), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" },
    config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", agentsMdPolicy: "respect" } },
  })
  assert.equal(env.code, "OK", "respect 下无条目可清 ⇒ 成功评审不得被改写成清理失败：" + env.code + " | " + env.diagnostics)
  assert.equal(env.ok, true)
  assert.equal(env.text, "reviewed body")
})

// ————————————— 可执行解析：.cmd shim 拒绝 / 标签 —————————————

test("T49-31 exe 解析：只有 agy.exe 接受（其余 .exe 拒绝）；.cmd / shim-only ⇒ RUNNER_UNAVAILABLE；标签 antigravity:<model|default>", () => {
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
    // 第四轮修复（🟡 #9）：设计档 §4.1「解析后必须是 agy.exe」——旧实现只判 .exe 扩展名，
    // 任意 other.exe（或重命名的 exe）都能通过。
    const otherExe = join(dir, "other.exe")
    writeFileSync(otherExe, "")
    const other = resolveAntigravityExecutable({ platform: "win32", env: { PATH: "" } }, otherExe)
    assert.equal(other.ok, false, "非 agy.exe 的 exe 必须被拒绝")
    assert.ok(String(other.reason).includes("agy.exe"), other.reason)
    // 大小写不敏感（AGY.EXE 在 Windows 上就是同一个文件）
    const upperExe = join(dir, "AGY.EXE")
    writeFileSync(upperExe, "")
    const upper = resolveAntigravityExecutable({ platform: "win32", env: { PATH: "" } }, upperExe)
    assert.equal(upper.ok, true, "basename 判定必须大小写不敏感：" + (upper.reason ?? upper.file))
  } finally { rmTmp(dir) }
  assert.equal(antigravityRowLabel({ model: "m" }), "antigravity:m")
  assert.equal(antigravityRowLabel({}, { model: "g" }), "antigravity:g")
  assert.equal(antigravityRowLabel({}, {}), "antigravity:default")
  const g = resolveAntigravityCliGlobals({ antigravityCli: { executable: "x&y", proxyUrl: "ftp://x", effort: "ultra", agentsMdPolicy: "nope", maxConcurrent: 0 } })
  // ★ 批 53（D3）：非法 proxyUrl 也回落**默认值 null**（不再回落 127.0.0.1:7897——那等于替用户选代理）。
  assert.ok(g.globals.executable === "agy" && g.globals.proxyUrl === null, "非法值回落默认（proxyUrl 默认 null）")
  assert.ok(g.warnings.length >= 4)
})

// ————————————— 版本探测细节：解析/过低/缓存 —————————————

test("T49-32 版本探测：解析 >=1.5 成功；过低失败；第二次走缓存", async () => {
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

  // 第四轮修复（🟡 #3）负控：结算必须等 stdio **close**——「数据在 exit 之后才到达」的尾部分片
  // 不得被 exit 结算吞掉（旧实现只看得到 "1.5"，三段式正则不匹配 ⇒ 误判 RUNNER_UNAVAILABLE）。
  _resetAntigravityCachesForTests()
  const lateSp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5" }], afterExit: [{ data: ".24\n" }] }
    : {}))
  const vLate = await probeAntigravity({ spawn: lateSp.spawn, platform: "linux", env: { PATH: "" } }, "agy-late-version")
  assert.deepEqual(vLate, { ok: true, version: "1.5.24" }, "exit 之后冲刷的 stdout 必须计入（close 结算）")

  // ★ t-35 #3（t-34 代码评审 🔵 #3）：`timer.unref` 的**判空 + 判类型**。注入/自定义的
  //   `deps.setTimeout` 返回 undefined / null 时，旧实现 `if (timer.unref) …` 会在 **Promise executor
  //   内**抛 TypeError ⇒ probeAntigravity 直接 **reject**（直接调用方拿到 rejection 而不是
  //   {ok:false,error}；runAntigravityTask 的 try/catch 只兜住了症状）。现在与
  //   discoverAntigravityModels / watchdog / idleTimer 同形：只有真带 unref 函数才调用。
  //   变异自证：把该行改回 `if (timer.unref) timer.unref()` ⇒ undefined / null 两档在「不得 reject」上红。
  for (const oddTimer of [undefined, null, 42]) {
    _resetAntigravityCachesForTests()
    let timerCalls = 0
    const spOdd = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : {}))
    let timerRejection = null
    let vOdd = null
    try {
      vOdd = await probeAntigravity({
        spawn: spOdd.spawn, platform: "linux", env: { PATH: "" },
        setTimeout: () => { timerCalls += 1; return oddTimer },
      }, "agy")
    } catch (e) { timerRejection = e }
    assert.equal(timerRejection, null, "注入计时器返回 " + String(oddTimer)
      + " 时 probeAntigravity 不得 reject（旧实现 `if (timer.unref)` 在 executor 内抛 TypeError）："
      + (timerRejection && timerRejection.message))
    // 防空转：注入的计时器面必须**真的**被走到（不走到就不可能触达 unref 那一行）。
    assert.equal(timerCalls, 1, "注入的 deps.setTimeout 必须被调用一次（否则本节空转）：" + timerCalls)
    assert.equal(vOdd.ok, true, "计时器形态不影响读数：" + JSON.stringify(vOdd))
    assert.equal(vOdd.version, "1.5.24", "读数必须是解析出的版本：" + JSON.stringify(vOdd))
  }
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

test("T49-18 advisor 只读成功：返回评审文本、argv 必含 --mode plan、成功恰推进一轮并落 prior", async () => {
  _resetAntigravityCachesForTests() // 版本/模型缓存是进程级快照：每个集成腿独立预检
  const sid = "ag-adv-" + randomUUID()
  const cwd = tempProject({ "package.json": "{}" })
  try {
    const sp = makeSpawn((args) => versionOk(args) || { events: successEvents("| # | Category | Severity | Issue | Suggestion |\n| 1 | x | y | z | w |") })
    const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: {} }
    // 修复（🟡 #2）：组级 effort 必须透传到 adapter（旧实现 antigravity 分支为空 ⇒ 静默丢弃）
    const config = { advisor: { round1: { runner: { kind: "antigravity-cli", model: "gemini-4-neon-high" }, effort: "high" } }, antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } }
    const out = await runAdvisorReview(deps, { agent: agentOf(sid, cwd), config, reviewType: "code", paths: ["package.json"], documents: [] })
    assert.ok(out.includes("| # | Category |"), out.slice(0, 200))
    const task = taskCallOf(sp)
    assert.ok(task, "任务子进程必须存在")
    // ★ 批 53（FR-2 / AG-2）：只读调用点改在**隔离副本**里以写模式跑 ⇒ argv **无** `--mode`。
    //   （agy 1.5.25 的 `--mode plan` 是规划器，跑不完真实评审——设计档 §2.2。）
    assert.ok(!task.args.includes("--mode"), "advisor 不得再传 --mode plan（改回 plan ⇒ 本腿红）：" + JSON.stringify(task.args))
    assert.ok(task.args.includes("--effort") && task.args[task.args.indexOf("--effort") + 1] === "high",
      "组级 effort=high 必须进 argv：" + JSON.stringify(task.args))
    assert.ok(task.stdinWrites.join("").includes("independent review"), "任务正文经 stdin NDJSON 送达")
    // ★ t-20 #9（t-19 代码评审 🔵 #9）：旧行 `!designToken` 是**空转断言**——code 型评审本就
    //   不在签发分支（签发由 `reviewType === "design"` 门控），把整条 finalize 拆掉也照样绿。
    //   改断**成功侧的终态契约**：finalize 必须恰推进一轮 + 把结论面写进 prior——antigravity
    //   成功路径若绕过 finalize（或把成功当失败）这两条必红。令牌面的失败侧由 T49-19 的
    //   design 夹具覆盖（失败 ⇒ advisorRound 仍 0 且不签发）。
    const st = sessionState(sid)
    assert.equal(st.advisorRound, 1, "成功评审必须恰推进一轮（未走 finalize ⇒ 0 ⇒ 本腿红）")
    assert.ok(String(st.lastAdvisorOutput ?? "").includes("| # | Category |"),
      "成功评审必须把结论面写入 prior（lastAdvisorOutput）：" + String(st.lastAdvisorOutput ?? "").slice(0, 120))
  } finally { dropSession(sid); rmTmp(cwd) }
})

test("T49-19 advisor 失败：不签令牌、不推进轮次（design 评审）", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-adv-fail-" + randomUUID()
  const cwd = tempProject({ "docs/x.md": "# X\n", "package.json": "{}" })
  try {
    const sp = makeSpawn((args) => versionOk(args) || { events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "invalid model" }) + "\n" }] })
    const deps = { spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, llm: {} }
    const config = { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } }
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
        antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", agentsMdPolicy: "disable" },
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
    const config = { advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" } } }, antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } }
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
    // ★ 批 53（FR-2 / AG-2 / AG-4）：默认档是隔离副本（结构性只读 ⇒ 不做事后改动检查），
    //   本腿要验「改动检查合并成 digest 单段」⇒ 显式用**回落档** isolation:"none"。
    config: { consultModels: [{ runner: { kind: "antigravity-cli", model: "m" }, effort: "high" }], antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", isolation: "none" }, consultTimeoutMs: 30000 },
    state, dshHome,
    spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
    // ★ 批 53：isolation:"none" 会**强制** strictReadOnly=true（D4）⇒ 若两次快照不同，
    //   本次会按 STRICT_READ_ONLY 失败、正文换成失败文案。本腿要验的是「改动检查合并成
    //   digest 单段」这条**形状**，故让前后快照相同（无变化 ⇒ 成功 + 该段仍在）。
    execFileSync: () => (++snap === 1 ? " M a.js\0" : " M a.js\0"),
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
    const task = taskCallOf(sp)
    // ★ 批 53（FR-2 / AG-2）：只读子会话改在隔离副本里以写模式跑 ⇒ argv **无** `--mode`。
    assert.ok(!task.args.includes("--mode"), "consult 不得再传 --mode plan（改回 plan ⇒ 本腿红）：" + JSON.stringify(task.args))
    assert.ok(task.args.includes("--effort") && task.args[task.args.indexOf("--effort") + 1] === "high",
      "行级 effort=high 必须进 argv：" + JSON.stringify(task.args))
  } finally {
    cleanupConsultSessions(state)
    dropSession(sid)
    rmTmp(cwd); rmTmp(dshHome)
  }
})

// ————————————— escalate antigravity（t-16 #7：按批 42 先例拆成独立顶层用例） —————————————
/**
 * escalate antigravity 用例的共享夹具（**每个顶层用例各自建**，不共用可变状态）。
 * 批 42 先例（docs/test-lifecycle.md §二）：一个顶层用例塞多条互不相关的腿 ⇒ 前面一红、
 * 后面的腿全部不执行，「删实现即红」对后面的腿不可达。因此这里只抽**无状态**的夹具构造。
 */
function escalateAgDeps(sid, cwd, sp) {
  return {
    ctx: { get: () => null },
    agent: { session: { id: sid, header: { cwd, delegationDepth: 0 }, deriveMessages: () => [] }, options: {} },
    config: {
      consultModels: [{ runner: { kind: "antigravity-cli", model: "m" } }],
      antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" },
      codexCli: { budgetCapMs: 60000 },
    },
    state: sessionState(sid),
    signal: undefined,
    spawn: sp.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
  }
}

test("T49-21a escalate antigravity 写模式：成功合并 touched（同步路径只写内存）", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
  // ★ t-17 #4：落盘语义与 codex 同源——同步路径只写内存（advisor 的 F12 写点兜底），
  //   jobs 路径在完成回调里自查落盘。用临时 DSH_HOME 观察盘面（本档顶层已把 DSH_HOME 置空做隔离）。
  const dshHome = mkTmp("thincoder-ag-home-")
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  const sidOk = "ag-esc-ok-" + randomUUID()
  try {
    const spOk = makeSpawn((args) => versionOk(args) || { events: successEvents("done\nTouched files: a.js, ./repo/lib/b.js") })
    const out = await runEscalate(escalateAgDeps(sidOk, cwd, spOk), "do the work")
    assert.ok(out.includes("post-op report"), out.slice(0, 200))
    assert.ok(sessionState(sidOk).touchedFiles.includes("a.js"), "成功必须合并 touched")
    // 第四轮修复（🔵 #6）：escalate 的 touched 归一必须覆盖 ./repo/ 形态（旧实现只剥 repo/）。
    assert.ok(sessionState(sidOk).touchedFiles.includes("lib/b.js"), "./repo/ 必须归一成项目根相对：" + JSON.stringify(sessionState(sidOk).touchedFiles))
    assert.ok(!sessionState(sidOk).touchedFiles.some((p) => String(p).includes("repo/")), "不得把 repo/ 形态留在 touched 里")
    // ★ t-21 #11（t-20 代码评审 🔵 #11）：只断 includes 锁不住设计档 T49-21 的「合并**一次**」——
    //   同一路径被合并两次（或写入重复簿记）仍全绿。追加唯一性/计数断言。
    const touchedOk = sessionState(sidOk).touchedFiles
    assert.equal(touchedOk.filter((p) => p === "a.js").length, 1, "a.js 必须恰好合并一次：" + JSON.stringify(touchedOk))
    assert.equal(touchedOk.filter((p) => p === "lib/b.js").length, 1, "lib/b.js 必须恰好合并一次：" + JSON.stringify(touchedOk))
    assert.equal(touchedOk.length, 2, "成功后 touched 恰为两条（重复合并/重复簿记 ⇒ 红）：" + JSON.stringify(touchedOk))
    const task = taskCallOf(spOk)
    assert.ok(!task.args.includes("--mode"), "escalate 是写模式（不传 --mode）")
    // t-17 #4：同步路径**不得**即刻落盘（旧实现无条件 saveSessionState ⇒ 与 codex 同步分支不对称）。
    assert.equal(loadSessionState(sidOk, dshHome), null, "同步路径只写内存态，落盘交 advisor 下一次 finalize")
  } finally {
    clearCodexThread(sidOk); dropSession(sidOk)
    rmTmp(cwd); rmTmp(dshHome)
    if (savedHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = savedHome
  }
})

test("T49-21b escalate antigravity 失败：不合并 touched（失败信封不改写台账）", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
  const sidBad = "ag-esc-bad-" + randomUUID()
  try {
    // ★ t-19 #7：失败夹具**自带**一份可合并的 touched 声明（ERROR 信封的 response）——旧用例把这条
    //   腿挂在另一个会话（sidOk）的 touched 上，对空数组恒真（假腿）。现在「失败仍合并」必红。
    const spBad = makeSpawn((args) => versionOk(args) || {
      events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "fail", response: "Touched files: bad.js" }) + "\n" }],
    })
    const outBad = await runEscalate(escalateAgDeps(sidBad, cwd, spBad), "do the work")
    assert.ok(outBad.includes("antigravity-cli PROCESS_ERROR"), outBad.slice(0, 200))
    assert.deepEqual(sessionState(sidBad).touchedFiles ?? [], [], "失败不得合并 touched（含夹具里的 bad.js 形态）")
  } finally { clearCodexThread(sidBad); dropSession(sidBad); rmTmp(cwd) }
})

test("T49-21c escalate antigravity jobs：完成回调自查落盘（盘面带 touched）", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
  const dshHome = mkTmp("thincoder-ag-home-")
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  const sidJob = "ag-esc-job-" + randomUUID()
  try {
    // jobs 路径：后台完成晚于工具返回 ⇒ 完成回调必须自查落盘（盘面可见 touched）。
    const spJob = makeSpawn((args) => versionOk(args) || { events: successEvents("bg done\nTouched files: bg.js") })
    const jobDeps = escalateAgDeps(sidJob, cwd, spJob)
    jobDeps.config.consultModels = [{ runner: { kind: "antigravity-cli", model: "m", timeoutMs: 120000 } }]
    let jobDone = null
    jobDeps.ctx = {
      get: (svc) => (svc === "jobs"
        ? { start(spec) { const handle = { id: "escalate-ag-1", append() { } }; jobDone = spec.run(handle).done; return "escalate-ag-1" } }
        : null),
    }
    const outJob = await runEscalate(jobDeps, "background work")
    assert.ok(outJob.includes("background job escalate-ag-1"), "预算 > budgetCap 必须派后台 job：" + outJob.slice(0, 200))
    assert.ok(jobDone, "jobs 路径必须真的启动 run()")
    await jobDone
    const persistedJob = loadSessionState(sidJob, dshHome)
    assert.ok(persistedJob, "jobs 路径必须在完成回调落盘（advisor F12 不会再跑）")
    assert.ok((persistedJob.touchedFiles ?? []).includes("bg.js"), "jobs 路径落盘必须带 touched：" + JSON.stringify(persistedJob.touchedFiles))
  } finally {
    clearCodexThread(sidJob); dropSession(sidJob)
    rmTmp(cwd); rmTmp(dshHome)
    if (savedHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = savedHome
  }
})

test("T49-23 默认零变化：未配置 antigravity 时飞刀仍走 dsh、零 agy 子进程", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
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
    spawn: () => { agSpawns += 1; const ch = new EventEmitter(); ch.pid = 1; ch.stdout = new EventEmitter(); ch.stderr = new EventEmitter(); ch.stdin = { write() { }, end() { } }; ch.kill = () => { }; return ch },
    platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
  }
  try {
    const outDsh = await runEscalate(dshDeps, "do dsh work")
    assert.ok(outDsh.includes("post-op report"), "默认 dsh 路线必须照常交付：" + outDsh.slice(0, 200))
    assert.equal(agSpawns, 0, "未配置 antigravity ⇒ 默认路由零 agy 子进程（零变化）")
  } finally { dropSession(sidDsh); rmTmp(cwd) }
})

test("T49-33 简写标签：字符串 runner=antigravity-cli 与对象形态等价", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
  const sidShort = "ag-esc-short-" + randomUUID()
  try {
    // 修复（🟡 #1）：设计档 §4.2 的字符串简写与对象形态等价——labelOf 必须先归一化再判 kind
    // （旧实现落到 provider:model ⇒ undefined:undefined）。
    const spShort = makeSpawn((args) => versionOk(args) || { events: successEvents("done\nTouched files: none") })
    const shortDeps = escalateAgDeps(sidShort, cwd, spShort)
    shortDeps.config.consultModels = [{ runner: "antigravity-cli" }]
    // ★ 批 53（D3）：整体替换 antigravityCli 时**必须带上 proxyUrl**（未配即拒跑）。
    shortDeps.config.antigravityCli = { proxyUrl: "http://127.0.0.1:7897", executable: "agy", model: "m" }
    // 点名 antigravity:m 能命中 ⇒ 标签已被归一成 antigravity:<model>
    const outShort = await runEscalate(shortDeps, "do it", "antigravity:m")
    assert.ok(outShort.includes("escalate (antigravity:m)"), "简写行标签必须是 antigravity:<model>：" + outShort.slice(0, 200))
    const taskShort = taskCallOf(spShort)
    assert.equal(taskShort.args[taskShort.args.indexOf("--model") + 1], "m", "antigravity 行 model 必须透传")
  } finally { clearCodexThread(sidShort); dropSession(sidShort); rmTmp(cwd) }
})

test("T49-34 codex 线程槽：antigravity 行不覆盖 codex followup 线程", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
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
    antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" },
  }
  const slotDeps = escalateAgDeps(sidSlot, cwd, { spawn: slotSpawn })
  slotDeps.config = slotConfig
  try {
    // 修复（🟡 #4）：codex 线程后再跑 antigravity，codex followup 仍可用——antigravity 只记
    // 独立 marker，绝不改写 codexThreads 的线程槽（旧实现会覆盖 threadId ⇒ followup 失效）。
    const slotFirst = await runEscalate(slotDeps, "codex first")
    assert.ok(slotFirst.includes("post-op report"), slotFirst.slice(0, 200))
    slotConfig.consultModels = [{ runner: { kind: "antigravity-cli", model: "m" } }]
    const slotSecond = await runEscalate(slotDeps, "antigravity work")
    assert.ok(slotSecond.includes("escalate (antigravity:m)"), slotSecond.slice(0, 200))
    const slotThird = await runEscalate(slotDeps, "continue codex", undefined, true)
    assert.ok(slotThird.includes("resume) post-op report"), "codex followup 必须仍然可用：" + slotThird.slice(0, 300))
    assert.ok(slotCalls.some((c) => c.file === process.execPath && c.args.includes("resume") && c.args.includes("codex-tid-slot")),
      "followup 必须走 codex exec resume 原线程")
  } finally { clearCodexThread(sidSlot); dropSession(sidSlot); rmTmp(cwd) }
})

test("T49-35 budgetCap：行级 timeoutMs 超过 budgetCap 且无 jobs ⇒ 同步墙钟取 cap", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-esc-")
  const sidCap = "ag-esc-cap-" + randomUUID()
  const spCap = makeSpawn((args) => versionOk(args) || { events: [], hang: true })
  const capFake = makeFakeTimers()
  const capDeps = { ...escalateAgDeps(sidCap, cwd, spCap), ...capFake.deps }
  capDeps.config.consultModels = [{ runner: { kind: "antigravity-cli", model: "m", timeoutMs: 120000 } }]
  try {
    // 第四轮修复（🟡 #2）：行级 timeoutMs（120000）> budgetCapMs（60000）且 jobs 缺失 ⇒ 同步
    // 路径必须以 budgetCap 结算（旧实现把行级 runner.timeoutMs 原样交给 adapter：adapter 优先级
    // 更高，effTimeout 被完全忽略 ⇒ 墙钟 120000，capNote 却在宣称「已截断」）。
    const capRun = runEscalate(capDeps, "long work")
    capRun.catch(() => { /* noop：由 pumpUntil 断言失败定位 */ })
    await pumpUntil(() => !!capFake.pendingTimeout(60000), "T49 budgetCap 同步墙钟必须取 budgetCap=60000")
    assert.equal(capFake.pendingTimeout(120000), undefined, "行级 120000ms 不得成为同步墙钟（cap 必须生效）")
    await capFake.fire(capFake.pendingTimeout(60000))
    const outCap = await settleWithin(capRun, 10000, "T49 budgetCap 点火")
    assert.ok(outCap.includes("antigravity-cli TIMEOUT"), "cap 到点必须 TIMEOUT：" + outCap.slice(0, 300))
    assert.ok(outCap.includes("已截断同步执行"), "capNote 必须与真实结算一致：" + outCap.slice(0, 300))
    assert.equal((sessionState(sidCap).touchedFiles ?? []).length, 0, "超时不得合并 touched")
  } finally { clearCodexThread(sidCap); dropSession(sidCap); rmTmp(cwd) }
})

test("T49-36 idle 值域：escalate antigravity idle 只接受 0 或 15000..3600000", () => {
  // 修复（🟡 #4）：非法（含超上界）回落 300000；t-16 #11 / t-27 #2 起值域判定只有一处实现
  // （codex-adapter 定义谓词，adapter re-export——旧实现行校验另有一份内联同域表达式）。
  assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 0 }), 0)
  assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 15000 }), 15000)
  assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 3600000 }), 3600000)
  assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 3600001 }), 300000, "超上界必须回落 300000")
  assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 99999999 }), 300000, "大数不得透传 adapter")
  assert.equal(resolveEscalateAntigravityIdleMs({ idleTimeoutMs: 14999 }), 300000)
  assert.equal(resolveEscalateAntigravityIdleMs(undefined), 300000)
  // t-16 #11（t-15 代码评审 🔵 #11）：值域谓词本身是**唯一权威**（eng / escalate / PUT 三面
  // import 它，不再各写一份同域表达式）——这里直接锁它的域边界。
  assert.equal(isValidAntigravityIdleTimeoutMs(0), true, "0 = 关，合法")
  assert.equal(isValidAntigravityIdleTimeoutMs(ANTIGRAVITY_IDLE_MIN_MS), true)
  assert.equal(isValidAntigravityIdleTimeoutMs(ANTIGRAVITY_TIMEOUT_MAX_MS), true)
  assert.equal(isValidAntigravityIdleTimeoutMs(ANTIGRAVITY_IDLE_MIN_MS - 1), false)
  assert.equal(isValidAntigravityIdleTimeoutMs(ANTIGRAVITY_TIMEOUT_MAX_MS + 1), false)
  assert.equal(isValidAntigravityIdleTimeoutMs(15000.5), false, "非整数必须拒绝")
  // ★ t-26 #2（t-25 代码评审 🔵 #2）：**下界单一定义**的一致性腿——旧实现 codex-adapter 的行校验
  //   内联 15000，而本档谓词消费 adapter 常量：下界一旦调整（如 10000）两处就会**静默漂移**
  //   （谓词放行、行校验拒绝，或反过来）。这里同时锁 ① adapter 的 re-export 就是 codex-adapter
  //   导出的那一个常量；② 行校验的域**真的**由它决定（边界两侧各一步）。
  assert.equal(CODEX_ADAPTER_IDLE_MIN_MS, ANTIGRAVITY_IDLE_MIN_MS,
    "idle 下界必须单一定义（codex-adapter 定义、antigravity-adapter re-export 同一常量）")
  // ★ t-27 #2：谓词也必须是**同一个函数对象**（adapter re-export，而非第二份实现）。
  //   变异自证：在 adapter 里再写一份 isValidAntigravityIdleTimeoutMs 定义 ⇒ 本腿红。
  assert.equal(CODEX_ADAPTER_IDLE_PREDICATE, isValidAntigravityIdleTimeoutMs,
    "adapter 的 idle 谓词必须是 codex-adapter 那一个函数（re-export，不得有第二份实现）")
  const rowAtMin = normalizeRunnerValue({ kind: "antigravity-cli", idleTimeoutMs: ANTIGRAVITY_IDLE_MIN_MS })
  assert.equal(rowAtMin.ok, true, "行校验必须接受共享下界：" + JSON.stringify(rowAtMin))
  assert.equal(rowAtMin.runner.idleTimeoutMs, ANTIGRAVITY_IDLE_MIN_MS)
  const rowBelowMin = normalizeRunnerValue({ kind: "antigravity-cli", idleTimeoutMs: ANTIGRAVITY_IDLE_MIN_MS - 1 })
  assert.equal(rowBelowMin.ok, false, "行校验必须拒绝下界-1（内联字面量漂移 ⇒ 本腿红）：" + JSON.stringify(rowBelowMin))
  assert.equal(normalizeRunnerValue({ kind: "antigravity-cli", idleTimeoutMs: 0 }).ok, true, "行校验必须接受 0 = 关")
  // ★ t-27 #2（t-26 代码评审 🟡 #2）：**两处值域相等**的行为锁。行校验（PUT / B12 的判定面）
  //   此前是「共享下界 + 第二份内联谓词」——旧实现把任一侧单独改值域，另一侧不会红。
  //   现在两侧消费同一个函数；本腿仍按**行为**锁它：同一输入必须在两处得到同一结论
  //   （任一侧改回内联字面量且与另一侧不同 ⇒ 红）。变异自证：把任一侧上界改 3600001 ⇒ 红。
  for (const v of [0, 1, 14999, 15000, 3600000, 3600001, 15000.5, "15000"]) {
    assert.equal(
      normalizeRunnerValue({ kind: "antigravity-cli", idleTimeoutMs: v }).ok,
      isValidAntigravityIdleTimeoutMs(v),
      "idle 值域必须同源（行校验 vs adapter 谓词）：input=" + JSON.stringify(v),
    )
  }
})




// ★ t-16 #12（t-15 代码评审 🔵 #12）：设计档 §4.5 定义「SUCCESS 但 response trim 为空且无
// 文本块 ⇒ NO_OUTPUT」，§7.1 也列出 CLEANUP_FAILED —— 此前 29 条腿里**没有**任何一条断言它们。
test("T49-37 NO_OUTPUT：SUCCESS + 空白 response + 无 text_delta ⇒ NO_OUTPUT", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    // 只有 result，**没有** step_update ⇒ 没有可回落的 text_delta（与 T49-7 的回落腿互补）
    : { events: [{ data: JSON.stringify({ event: "result", status: "SUCCESS", response: "   " }) + "\n" }] }))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.ok, false, "空白 response 不得判成功：" + env.code)
  assert.equal(env.code, "NO_OUTPUT", env.diagnostics)
  assert.equal(env.text, "", "NO_OUTPUT 不得伪造正文")
  assert.ok(String(env.diagnostics).includes("status=SUCCESS but response is empty"), env.diagnostics)
  assert.ok(String(env.userMessage).includes("未产出有效输出"), env.userMessage)
})

test("T49-38 CLEANUP_FAILED：killTree 失败保住原失败码；清理失败 ⇒ CLEANUP_FAILED 且有界", async () => {
  // ① 已结算 TIMEOUT + killTree 失败 ⇒ code 仍是 TIMEOUT（t-16 #2 的 code 规则；旧实现覆写成
  //    CLEANUP_FAILED，用户看到的是「清理失败」而不是真实原因）。
  _resetAntigravityCachesForTests()
  const spHang = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: [], hang: true }))
  const fakeKill = makeFakeTimers()
  const killDeps = baseDeps((file, args, options) => {
    const ch = spHang.spawn(file, args, options)
    // POSIX 分支：process.kill(-pid) 必 ESRCH（假 pid 超 pid_max）⇒ 回落到 child.kill；
    // 让它抛错 ⇒ killTree 返回 false（真实的生产失败形态）。
    if (args.includes("--input-format")) ch.kill = () => { throw new Error("kill boom") }
    return ch
  }, { ...fakeKill.deps })
  const runKill = runAntigravityTask(killDeps, {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 60000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  await pumpUntil(() => !!fakeKill.pendingTimeout(60000), "T49 CLEANUP_FAILED：墙钟定时器已武装")
  await fakeKill.fire(fakeKill.pendingTimeout(60000))
  const envKill = await settleWithin(runKill, 10000, "CLEANUP_FAILED 墙钟点火")
  assert.equal(envKill.code, "TIMEOUT", "已结算的失败码不得被清理失败覆写（旧实现 ⇒ CLEANUP_FAILED）：" + envKill.code)
  assert.ok(String(envKill.diagnostics).includes("进程树终止失败"), "清理失败必须写进诊断：" + envKill.diagnostics)
  assert.ok(String(envKill.diagnostics).length <= 4000, "诊断仍须 ≤4000（旧实现只拼接不截断）")

  // ①b ★ t-35 #4（t-34 代码评审 🔵 #4）：**无 pid** 的任务子进程 + killTree 失败 ⇒ 诊断只写
  //   「进程树终止失败」，**不得**追加「可能有残留进程（pid ?）」——t-33 #7 在 guard
  //   （runGuardedTaskExecutor）与模型发现两条路径上立的同一纪律，fin 的清理分支此前未同口径。
  //   真实 ChildProcess 恒有 pid，故仅注入面可达：killTree 对无 pid 的 child 短路 resolve false
  //   ⇒ killFailed=true，旧实现于是写出占位 pid「?」，把一次注入面失败误诊成「有孤儿进程要查」。
  //   变异自证：恢复无条件的「可能有残留进程（pid …）」拼接 ⇒ 下面两条否定断言红。
  _resetAntigravityCachesForTests()
  const spNoPid = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [], hang: true }))
  const fakeNoPid = makeFakeTimers()
  const noPidDeps = baseDeps((file, args, options) => {
    const ch = spNoPid.spawn(file, args, options)
    // 任务子进程**不带 pid**（killTree 因此短路返回 false——没有可杀的东西）。
    if (args.includes("--input-format")) delete ch.pid
    return ch
  }, { ...fakeNoPid.deps })
  const runNoPid = runAntigravityTask(noPidDeps, {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 60000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  await pumpUntil(() => !!fakeNoPid.pendingTimeout(60000), "T49-38 无 pid：墙钟定时器已武装")
  await fakeNoPid.fire(fakeNoPid.pendingTimeout(60000))
  const envNoPid = await settleWithin(runNoPid, 10000, "T49-38 无 pid 墙钟点火")
  const diagNoPid = String(envNoPid.diagnostics)
  assert.equal(envNoPid.code, "TIMEOUT", "无 pid 的 kill 失败同样不得覆写已结算的 TIMEOUT：" + diagNoPid)
  assert.ok(diagNoPid.includes("进程树终止失败"), "kill 失败仍须如实写进诊断：" + diagNoPid)
  assert.ok(!diagNoPid.includes("可能有残留进程"),
    "无 pid 时不得写「可能有残留进程」（旧实现写出 pid ?，读者会去查一个从未存在的孤儿）：" + diagNoPid)
  assert.ok(!diagNoPid.includes("pid ?"), "无 pid 时诊断不得出现占位 pid ?：" + diagNoPid)

  // ② 成功结算 + 干净根清理失败 ⇒ CLEANUP_FAILED（§5.1 Killing→Failed / §7.1 的「终止/清理失败」）。
  _resetAntigravityCachesForTests()
  let leakedRoot = null
  const spOk = makeSpawn((args, calls) => {
    if (args.includes("--version")) return { events: [{ data: "1.5.24\n" }] }
    leakedRoot = calls[calls.length - 1].options.cwd
    // 把 repo 链接换成「非空真实目录」：清理时 rmdir 失败、unlink 也失败（先删链接的顺序不可回退）
    const link = join(leakedRoot, "repo")
    try { rmdirSync(link) } catch { try { unlinkSync(link) } catch { /* 已不可删 */ } }
    mkdirSync(link)
    writeFileSync(join(link, "keep.txt"), "1")
    return { events: successEvents("done") }
  })
  try {
    const envOk = await runAntigravityTask(baseDeps(spOk.spawn), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    })
    // ★ 批 56（2026-12-09 用户裁定 C · 真机教训）：**成功结果不被清理问题抹掉**。
    //   实测：agy 留下常驻 helper 进程占住临时目录 ⇒ rm 失败 ⇒ 旧实现把一次**已拿到完整评审结论**
    //   的成功运行改写成 CLEANUP_FAILED（用户看不到评审、后台 job 判 failed）。
    //   新语义：清理是尽力而为 —— 失败只进诊断，不覆写成功语义（与 v0.43.26 FR-1 同一哲学）。
    assert.equal(envOk.ok, true, "成功结算 + 清理失败 ⇒ 仍判成功（清理只标注）")
    assert.equal(envOk.code, "OK", "清理失败不得覆写成功码：" + envOk.code)
    assert.ok(String(envOk.diagnostics).includes("repo 链接删除失败"), "清理原因必须写进诊断：" + envOk.diagnostics)
    assert.ok(String(envOk.diagnostics).includes("cleanup="), "清理原因须带固定前缀，便于机器识别：" + envOk.diagnostics)
    assert.equal(envOk.userMessage, "", "成功面 userMessage 应为空（清理问题走诊断，不打扰用户）")
    assert.ok(String(envOk.diagnostics).length <= 4000, "诊断仍须 ≤4000")
    // ★ t-19 #3（t-18 代码评审 🟡 #3）：t-18 的原缺陷是「成功 + 清理失败 ⇒ 信封丢」，而此前只断言
    //   ok/code/userMessage/诊断长度 ⇒ 把改码**改回「新建信封」时本腿仍全绿**（变异不可红）。
    //   successEvents 夹具带 conversation_id=conv-1 与 usage，这里锁住原信封负载仍在。
    assert.equal(envOk.text, "done", "清理失败不得丢原信封正文（旧缺陷即信封被重建）：" + JSON.stringify(envOk.text))
    assert.equal(envOk.conversationId, "conv-1", "清理失败不得丢原信封 conversationId")
    assert.deepEqual(envOk.usage, { input_tokens: 3 }, "清理失败不得丢原信封 usage")
    // ★ t-18 #1（t-17 代码评审 🟡 #1）：成功结算 + 清理失败时，清理原因**不是**诊断的全部——
    //   §7.2 / US-7 的固定字段必须仍在（旧实现 base="" ⇒ 只剩清理原因，且随后的
    //   `if (!env.diagnostics) …` 已不补 ⇒ 这条最常见的形态上固定字段全部缺席）。
    //   变异自证（实测）：把 base 改回 `env.diagnostics ? … : ""` ⇒ 下面四条字段断言全红。
    const diagOk = String(envOk.diagnostics)
    for (const field of ["phase=", "elapsedMs=", "proxy=", "cwd="]) {
      assert.ok(diagOk.includes(field), "CLEANUP_FAILED 诊断必须保留 §7.2 固定字段 " + field + "：" + diagOk)
    }
    assert.ok(/elapsedMs=\d+/.test(diagOk), "CLEANUP_FAILED 的 elapsedMs 必须是数字：" + diagOk)
  } finally { if (leakedRoot) rmTmp(leakedRoot) }
})

test("T49-22a eng_coder antigravity：写模式 + checkMode subagent + 簿记合并一次", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-eng-" + randomUUID()
  const cwd = mkTmp("thincoder-ag-eng-")
  const state = sessionState(sid)
  const config = {
    engTokenTtlMs: 600000,
    codexCli: { engCoderRunner: "antigravity-cli", budgetCapMs: 60000 },
    antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" },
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
    // ★ t-21 #11（t-20 代码评审 🔵 #11）：设计档 T49-22 的「交付簿记一次」只断 includes 锁不住
    //   重复合并 —— 同一路径合并两次仍全绿。追加唯一性/计数断言。
    assert.equal(state.touchedFiles.filter((p) => p === "lib/a.js").length, 1, "lib/a.js 必须恰好合并一次：" + JSON.stringify(state.touchedFiles))
    assert.equal(state.touchedFiles.filter((p) => p === "lib/b.js").length, 1, "lib/b.js 必须恰好合并一次：" + JSON.stringify(state.touchedFiles))
    assert.equal(state.touchedFiles.length, 2, "成功后 touched 恰为两条（重复合并/重复簿记 ⇒ 红）：" + JSON.stringify(state.touchedFiles))
    assert.ok(!task.args.includes("--mode"), "eng_coder 是写模式（不传 --mode）")
  } finally {
    state.designToken = null
    dropSession(sid); rmTmp(cwd)
  }
})

// ★ t-19 #7（t-18 代码评审 🔵 #7）：T49-22 的「形态表」与「respect 端到端」继续按批 42 先例拆成
// 独立顶层用例（旧形态一条红 ⇒ 后面的腿不执行，「删实现即红」对它们不可达）。
test("T49-22b normalizeAntigravityRepoPath 形态表：disable 归一 / respect 只剥前导 ./", () => {
  const cwd = mkTmp("thincoder-ag-eng-")
  try {
    // 第四轮修复（🔵 #6）：共享 helper 的完整形态表（相对前缀 + disabled 下的绝对路径）。
    // ★ t-25 #4：`disabled` 是**显式布尔**——disable 语义只在 `=== true` 时生效，因此 disable
    //   形态必须显式传 true（旧实现在缺省时也按 disable 跑，那正是被修掉的 fail-open）。
    assert.equal(normalizeAntigravityRepoPath("repo/lib/a.js", { disabled: true }), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath("./repo/lib/a.js", { disabled: true }), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath("repo\\lib\\a.js", { disabled: true }), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath("./lib/a.js"), "lib/a.js")
    assert.equal(normalizeAntigravityRepoPath(join(cwd, "lib", "a.js"), { cwd, disabled: true }), "lib/a.js",
      "disabled 下项目根内的绝对路径必须转相对")
    // ★ t-28 #8（t-27 代码评审 🔵 #8）：项目根内**真有 repo/ 子目录**时的绝对路径——先换算成项目根
    //   相对（repo/lib/a.js），**不得**再被 repo/ 前缀剥离剥成 lib/a.js（旧实现两段叠加 ⇒ touched
    //   簿记指向错文件）。变异自证：把 disable 分支的剥离条件改回无条件 ⇒ 本腿红。
    assert.equal(normalizeAntigravityRepoPath(join(cwd, "repo", "lib", "a.js"), { cwd, disabled: true }), "repo/lib/a.js",
      "绝对路径换算后不得再剥 repo/ 前缀（项目真有 repo/ 子目录时那是真实路径）")
    const tempRepro = join(tmpdir(), "thincoder-antigravity-x", "repo", "lib", "a.js")
    assert.equal(normalizeAntigravityRepoPath(tempRepro, { cwd, disabled: true }), "lib/a.js",
      "干净根视角的绝对路径必须取 repo/ 之后的部分")
    const respectAbs = normalizeAntigravityRepoPath(join(cwd, "lib", "a.js"), { cwd, disabled: false })
    assert.notEqual(respectAbs, "lib/a.js", "respect 模式不做绝对路径换算")
    assert.ok(String(respectAbs).includes("lib/a.js"))
    assert.equal(normalizeAntigravityRepoPath(null), null, "非字符串原样返回")
    // ★ t-16 #4（t-15 代码评审 🟡 #4）：`repo/` 前缀归一**仅 disable 模式**——respect 下 cwd
    //   就是项目根，项目本身可以真有 repo/ 子目录（旧实现无条件剥 ⇒ 真实路径被改写）。
    assert.equal(normalizeAntigravityRepoPath("repo/lib/a.js", { cwd, disabled: false }), "repo/lib/a.js",
      "respect 模式不得剥 repo/ 前缀（真实子目录路径）")
    assert.equal(normalizeAntigravityRepoPath("./repo/lib/a.js", { cwd, disabled: false }), "repo/lib/a.js",
      "respect 模式只剥前导 ./，保留 repo/ 子目录名")
    assert.equal(normalizeAntigravityRepoPath("repo/lib/a.js", { cwd, disabled: true }), "lib/a.js",
      "disable 模式仍剥 repo/ 前缀（负控：门控不能把 disable 一起关掉）")

    // ★ t-25 #4（t-24 代码评审 🔵 #4）：**漏传 disabled** 必须按 respect（fail-closed）——旧实现
    //   `!== false` 让缺省等同 disable：任何忘传该键的调用方都会**静默**把 respect 下真实的
    //   `repo/lib/a.js` 改写成 `lib/a.js`（fail-open）。变异自证：任一把 `=== true` 改回
    //   `!== false` ⇒ 本组必红。
    assert.equal(normalizeAntigravityRepoPath("repo/lib/a.js"), "repo/lib/a.js",
      "缺省（disabled 不是显式 true）⇒ respect：不剥 repo/ 前缀")
    assert.equal(normalizeAntigravityRepoPath(join(cwd, "lib", "a.js"), { cwd }), respectAbs,
      "缺省 ⇒ 与显式 respect 同形（不做绝对路径换算）")
    assert.equal(normalizeAntigravityRepoPath("repo/lib/a.js", { disabled: "true" }), "repo/lib/a.js",
      "非布尔 truthy 不算显式 true（契约要求布尔；字符串同理按 respect 处理）")

    // ★ t-23 #5（t-22 代码评审 🔵 #5）：干净根视角**不是**「最后一个 /repo/ 段」——旧实现把任意
    //   外部绝对路径都按该段截断（D:/x/repo/y.js ⇒ y.js），touched 簿记会指向错文件。
    //   界 = 本插件的干净根（系统临时目录 + mkdtemp 前缀），或调用方显式给的 tempRoot。
    assert.equal(normalizeAntigravityRepoPath("D:/x/repo/y.js", { cwd, disabled: true }), "D:/x/repo/y.js",
      "外部绝对路径（不在本插件干净根内）必须原样返回，不得按 /repo/ 段截断")
    const notOurRoot = join(tmpdir(), "someone-else", "repo", "y.js")
    assert.equal(normalizeAntigravityRepoPath(notOurRoot, { cwd, disabled: true }), notOurRoot,
      "系统临时目录下的**别人**的目录同样不是干净根视角")
    // 显式 tempRoot：只在该根下归一；前缀相近的兄弟根不认（不是字符串前缀匹配就行）。
    const ownRoot = join(tmpdir(), "thincoder-antigravity-run-" + randomUUID())
    assert.equal(normalizeAntigravityRepoPath(join(ownRoot, "repo", "lib", "a.js"), { cwd, disabled: true, tempRoot: ownRoot }),
      "lib/a.js", "显式 tempRoot 下的 repo/ 视角必须归一")
    const siblingRoot = ownRoot + "-sibling"
    assert.equal(
      normalizeAntigravityRepoPath(join(siblingRoot, "repo", "a.js"), { cwd, disabled: true, tempRoot: ownRoot }),
      join(siblingRoot, "repo", "a.js"),
      "tempRoot 的兄弟根（名字前缀相同但不同根）不得被归一",
    )
    assert.equal(normalizeAntigravityRepoPath(join(ownRoot, "sub", "repo", "a.js"), { cwd, disabled: true, tempRoot: ownRoot }),
      join(ownRoot, "sub", "repo", "a.js"),
      "repo 链接必须紧贴干净根（干净根内的更深一层 repo 不是链接）")

    // ★ t-27 #1（t-26 代码评审 🟡 #1）：大小写折叠**随平台**（与 workspace-fingerprint.mjs 的
    //   scopeChangedPaths 同式：win32 折叠两侧、POSIX 都不折叠）。旧实现基座前缀无条件
    //   toLowerCase、紧接的插件前缀却区分大小写 ⇒ 两向都错。
    //   ① 基座大小写不同（POSIX 的变异腿：旧实现无条件折叠 ⇒ 此处被误归一成相对路径）。
    const tmpBase = resolve(tmpdir()).replace(/\\/g, "/")
    const upperCaseBase = tmpBase.toUpperCase() + "/thincoder-antigravity-casetest/repo/lib/a.js"
    assert.equal(normalizeAntigravityRepoPath(upperCaseBase, { cwd, disabled: true, osPlatform: "linux" }),
      upperCaseBase, "POSIX：临时基座大小写不同不得命中干净根（外部路径必须原样返回）")
    assert.equal(normalizeAntigravityRepoPath(upperCaseBase, { cwd, disabled: true, osPlatform: "win32" }),
      "lib/a.js", "win32：基座大小写不同仍须归一（折叠两侧）")
    //   ② 插件前缀大小写不同（win32 的变异腿：旧实现区分大小写 ⇒ 大写回报的干净根名漏归一）。
    const upperPrefix = tmpBase + "/THincoder-anTigravity-casetest/repo/lib/a.js"
    assert.equal(normalizeAntigravityRepoPath(upperPrefix, { cwd, disabled: true, osPlatform: "linux" }),
      upperPrefix, "POSIX：干净根名大写不得命中（大小写敏感）")
    assert.equal(normalizeAntigravityRepoPath(upperPrefix, { cwd, disabled: true, osPlatform: "win32" }),
      "lib/a.js", "win32：大写回报的干净根名必须归一（旧实现区分大小写 ⇒ 漏归一）")
  } finally { rmTmp(cwd) }
})

test("T49-22c eng_coder respect 模式端到端：touched 的 repo/ 子目录路径原样合并", async () => {
  _resetAntigravityCachesForTests()
  const cwd = mkTmp("thincoder-ag-eng-")
  // ★ t-16 #4 端到端：respect 模式跑一次 eng_coder，touched 的 repo/ 子目录路径必须原样合并。
  const sidRespect = "ag-eng-respect-" + randomUUID()
  const stateRespect = sessionState(sidRespect)
  const configRespect = {
    engTokenTtlMs: 600000,
    codexCli: { engCoderRunner: "antigravity-cli", budgetCapMs: 60000 },
    antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", agentsMdPolicy: "respect" },
  }
  const tokenRespect = generateDesignToken(configRespect)
  stateRespect.designToken = tokenRespect
  const spRespect = makeSpawn((args) => versionOk(args) || { events: successEvents("implemented\nTouched files: repo/lib/c.js") })
  try {
    const outRespect = await runEngCoder({
      ctx: { get: () => null },
      agent: { session: { id: sidRespect, header: { cwd }, deriveMessages: () => [] }, options: {} },
      config: configRespect, state: stateRespect, signal: undefined, configDefaultEngineering: true,
      spawn: spRespect.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy,
    }, { task: "implement it", designToken: tokenRespect })
    assert.ok(String(outRespect).includes("eng_coder delivery (antigravity-cli)"), String(outRespect).slice(0, 300))
    assert.ok((stateRespect.touchedFiles ?? []).includes("repo/lib/c.js"),
      "respect 模式必须保留真实 repo/ 子目录路径：" + JSON.stringify(stateRespect.touchedFiles))
    assert.ok(!(stateRespect.touchedFiles ?? []).includes("lib/c.js"),
      "respect 模式不得把 repo/ 前缀归一掉")
  } finally {
    stateRespect.designToken = null
    dropSession(sidRespect); rmTmp(cwd)
  }
})

// ★ t-21 #3（t-20 代码评审 🟡 #3）：设计档 AC-7 / §10 T49-22 点名「失败不合并改动」，但 T49-22a/b/c
//   全是写模式**成功**面——eng_coder antigravity 失败面没有任何机验锚（escalate 侧由 T49-21b 覆盖）。
//   本腿补齐：result.status=ERROR ⇒ 失败文本、touched 不写、交付簿记四字段全不动。
//   失败夹具**自带可合并的** `Touched files: repo/lib/bad.js` —— 「失败仍合并」必然转红（不是空数组恒真）。
test("T49-22d eng_coder antigravity 失败：不合并 touched、不写交付簿记（失败文本）", async () => {
  _resetAntigravityCachesForTests()
  const sid = "ag-eng-fail-" + randomUUID()
  const cwd = mkTmp("thincoder-ag-eng-")
  const state = sessionState(sid)
  const config = {
    engTokenTtlMs: 600000,
    codexCli: { engCoderRunner: "antigravity-cli", budgetCapMs: 60000 },
    antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" },
  }
  const token = generateDesignToken(config)
  state.designToken = token
  // 交付簿记哨兵（deliverBookkeeping 会重置轮次/清 prior/推进代际/置 mutated/并 touched）：
  state.advisorRound = 2
  state.lastAdvisorOutput = "stale-prior"
  state.mutatedThisRun = false
  state.advisorGeneration = 7 // 交付簿记会 +1 ⇒ 失败必须仍为 7（数字哨兵比 undefined 更可判别）
  const sp = makeSpawn((args) => versionOk(args) || {
    events: [{ data: JSON.stringify({ event: "result", status: "ERROR", error: "invalid model", response: "failed report\nTouched files: repo/lib/bad.js" }) + "\n" }],
  })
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
    assert.ok(out.includes("eng_coder ended: antigravity-cli PROCESS_ERROR"),
      "失败必须返回失败文本（不得冒充成功交付）：" + out.slice(0, 300))
    assert.ok(out.includes("invalid model"), "失败原因必须可见：" + out.slice(0, 400))
    assert.ok(!out.includes("eng_coder delivery (antigravity-cli)"),
      "失败不得产出成功交付文本：" + out.slice(0, 300))
    // 「失败仍合并」⇒ 本腿必红：夹具的 response 自带可解析的 Touched files 声明。
    assert.deepEqual(state.touchedFiles ?? [], [], "失败不得合并 touched（夹具自带 repo/lib/bad.js）")
    assert.equal((state.touchedFiles ?? []).filter((x) => x === "lib/bad.js").length, 0,
      "失败不得把夹具的 bad.js 归一后合并：" + JSON.stringify(state.touchedFiles))
    // 交付簿记四字段逐一不动。
    assert.equal(state.advisorRound, 2, "失败不得重置 advisor 预算（交付簿记）")
    assert.equal(state.lastAdvisorOutput, "stale-prior", "失败不得清 prior")
    assert.equal(state.mutatedThisRun, false, "失败不得置 mutatedThisRun")
    assert.equal(state.advisorGeneration, 7, "失败不得推进 advisor 代际（交付簿记会 +1 ⇒ 8）")
  } finally {
    state.designToken = null
    dropSession(sid); rmTmp(cwd)
  }
})

// ————————————— T49-24：配置面（t-21 #10：按批 42 先例拆成独立顶层用例） —————————————
// ★ t-21 #10（t-20 代码评审 🔵 #10）：旧 T49-24 一条用例 100+ 行、六组互不相关断言（白名单 /
//   effort 枚举 / 字段丢弃 / 数值边界 / 设置页镜像 / 模型端点白名单）；首个红遮蔽后续全部腿。
//   「配置面 PUT」与「设置页镜像」在此各为独立顶层用例，断言逐条保留。

test("T49-24a 配置面白名单/合并：合法值 sanitize、非法值 400、未知键 warn、merge 语义", () => {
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
  // ★ 批 53（D3）：回落的是**默认值 null**（未配），不是某个内置代理地址。
  assert.equal(rt.globals.proxyUrl, null)
  assert.ok(rt.warnings.some((w) => w.includes("proxyUrl")), JSON.stringify(rt.warnings))
  // 设计档 §4.1：未知键忽略 + warn（手编配置的拼写错误必须可见，不再静默不生效）
  const unknown = resolveAntigravityCliGlobals({ antigravityCli: { proxyURL: "http://127.0.0.1:7897", executabl: "x" } })
  assert.ok(unknown.warnings.some((w) => w.includes("proxyURL")), JSON.stringify(unknown.warnings))
  assert.ok(unknown.warnings.some((w) => w.includes("executabl")), JSON.stringify(unknown.warnings))
  assert.equal(unknown.globals.proxyUrl, null, "未知键不得改变合法默认（proxyUrl 默认 null）")

  const merged = mergeGlobalConfig(
    { antigravityCli: { proxyUrl: "http://base:1", model: "base-model" } },
    { antigravityCli: { model: "user-model", strictReadOnly: true } },
  )
  assert.equal(merged.antigravityCli.proxyUrl, "http://base:1", "base 未覆盖字段保留")
  assert.equal(merged.antigravityCli.model, "user-model", "user 覆盖 base")
  assert.equal(merged.antigravityCli.strictReadOnly, true)
})

test("T49-24b effort 枚举按 runner kind 选择，且 PUT 先 trim 再判枚举", () => {
  // 第四轮修复（🟡 #7）：antigravity 行/组的 effort 枚举必须**按 runner kind** 选（CLI 原生档位
  // 含 xhigh）；dsh 的 EFFORT_LEVELS 不含它——此前统一 isValidEffort ⇒ 400 拒绝 / sanitize 丢弃。
  const xhGroup = validateGlobalUserConfig({ advisor: { round1: { runner: { kind: "antigravity-cli", model: "m" }, effort: "xhigh" } } }, [])
  assert.equal(xhGroup.ok, true, "antigravity 组的 xhigh 必须被接受：" + JSON.stringify(xhGroup.errors))
  assert.equal(xhGroup.sanitized.advisor.round1.effort, "xhigh", "sanitize 不得丢弃 antigravity 行的 xhigh")
  const xhRow = validateGlobalUserConfig({ consultModels: [{ runner: { kind: "antigravity-cli", model: "m" }, effort: "xhigh" }] }, [])
  assert.equal(xhRow.ok, true, "antigravity 行的 xhigh 必须被接受：" + JSON.stringify(xhRow.errors))
  assert.equal(xhRow.sanitized.consultModels[0].effort, "xhigh", "sanitize 不得丢弃行级 xhigh")
  const xhDsh = validateGlobalUserConfig({ advisor: { round1: { provider: "p", model: "m", effort: "xhigh" } } })
  assert.equal(xhDsh.ok, false, "dsh 组的 effort 枚举不得放宽（xhigh 仍非法）")
  assert.ok(xhDsh.errors.some((e) => e.includes("effort")), JSON.stringify(xhDsh.errors))

  // t-13 #11（第五轮评审 🔵 #11）：PUT 的 effort 必须**先 trim** 再判枚举（运行时
  // resolveAntigravityCliGlobals 用的是 raw.effort.trim()）——否则手编配置 " high " 运行时可用、
  // PUT 却 400，两面口径不一致。
  const trimmedEffort = validateGlobalUserConfig({ antigravityCli: { effort: "  high  " } }, [])
  assert.equal(trimmedEffort.ok, true, JSON.stringify(trimmedEffort.errors))
  assert.equal(trimmedEffort.sanitized.antigravityCli.effort, "high", "落库必须是 trim 后的值")
  const badTrimmedEffort = validateGlobalUserConfig({ antigravityCli: { effort: " high-x " } }, [])
  assert.equal(badTrimmedEffort.ok, false, "trim 后不在枚举内仍必须拒绝")
  assert.ok(badTrimmedEffort.errors.some((e) => e.includes("effort")), JSON.stringify(badTrimmedEffort.errors))
})

test("T49-24c codex 专属字段在 antigravity 行上可见丢弃（PUT notes，不静默）", () => {
  // 第四轮修复（🟡 #8）：antigravity 行上的 codex 专属字段必须**可见地**被丢弃（PUT notes），
  // 不得静默消失（设计档 §4.2「丢弃 + warn，与 app-server 同款纪律」）。
  const agSandbox = validateGlobalUserConfig({ advisor: { round1: { runner: { kind: "antigravity-cli", model: "m", sandbox: "read-only" } } } }, [])
  assert.equal(agSandbox.ok, true, JSON.stringify(agSandbox.errors))
  assert.ok(agSandbox.notes.some((n) => n.includes("sandbox") && n.includes("忽略")), JSON.stringify(agSandbox.notes))
  assert.equal(agSandbox.sanitized.advisor.round1.runner.sandbox, undefined, "丢弃后不得落库")
  const agRowExec = validateGlobalUserConfig({ consultModels: [{ runner: { kind: "antigravity-cli", model: "m", executable: "x" } }] }, [])
  assert.ok(agRowExec.notes.some((n) => n.includes("executable") && n.includes("忽略")), JSON.stringify(agRowExec.notes))
})

test("T49-24d PUT 数值边界与 idle 值域（设计档 §4.1 的字面区间 + 与 adapter 常量同源）", () => {
  // 第四轮修复（🔵 #12）：PUT 面的数值边界必须来自 adapter 常量（同源），不得再写死字面量；
  // 行为一致性断言：边界值接受、越界一步拒绝。
  // ★ t-31 #3（t-30 代码评审 🔵 #3）：上面这条「同源」纪律本身是**同源 tautology**——PUT 实现 import
  //   同一批常量，两侧一起漂移时行为断言恒绿。因此这里先把设计档 §4.1 的三个区间用**字面量**钉一次：
  //   常量被改动 ⇒ 本组立刻转红（不再只靠「两侧一致」）。idle 的 15000 / 3600000 字面量已由 T49-36 钉住。
  assert.deepEqual(
    [ANTIGRAVITY_PROXY_PROBE_MIN_MS, ANTIGRAVITY_PROXY_PROBE_MAX_MS], [200, 3000],
    "设计档 §4.1：proxyProbeTimeoutMs 值域必须是 200..3000")
  assert.deepEqual(
    [ANTIGRAVITY_TIMEOUT_MIN_MS, ANTIGRAVITY_TIMEOUT_MAX_MS], [30000, 3600000],
    "设计档 §4.1：defaultTimeoutMs 值域必须是 30000..3600000")
  assert.deepEqual(
    [ANTIGRAVITY_MAX_CONCURRENT_MIN, ANTIGRAVITY_MAX_CONCURRENT_MAX], [1, 64],
    "设计档 §4.1：maxConcurrent 值域必须是 1..64")
  const boundaryCases = [
    ["proxyProbeTimeoutMs", ANTIGRAVITY_PROXY_PROBE_MIN_MS, ANTIGRAVITY_PROXY_PROBE_MAX_MS],
    ["defaultTimeoutMs", ANTIGRAVITY_TIMEOUT_MIN_MS, ANTIGRAVITY_TIMEOUT_MAX_MS],
    ["maxConcurrent", ANTIGRAVITY_MAX_CONCURRENT_MIN, ANTIGRAVITY_MAX_CONCURRENT_MAX],
  ]
  for (const [field, min, max] of boundaryCases) {
    assert.equal(validateGlobalUserConfig({ antigravityCli: { [field]: min } }, []).ok, true, field + " 下界 " + min + " 必须接受")
    assert.equal(validateGlobalUserConfig({ antigravityCli: { [field]: max } }, []).ok, true, field + " 上界 " + max + " 必须接受")
    assert.equal(validateGlobalUserConfig({ antigravityCli: { [field]: min - 1 } }, []).ok, false, field + " 下界-1 必须拒绝")
    assert.equal(validateGlobalUserConfig({ antigravityCli: { [field]: max + 1 } }, []).ok, false, field + " 上界+1 必须拒绝")
  }
  assert.equal(validateGlobalUserConfig({ antigravityCli: { idleTimeoutMs: 0 } }, []).ok, true, "idle 0 = 关，合法")
  assert.equal(validateGlobalUserConfig({ antigravityCli: { idleTimeoutMs: ANTIGRAVITY_IDLE_MIN_MS } }, []).ok, true)
  assert.equal(validateGlobalUserConfig({ antigravityCli: { idleTimeoutMs: ANTIGRAVITY_IDLE_MIN_MS - 1 } }, []).ok, false)
  assert.equal(validateGlobalUserConfig({ antigravityCli: { idleTimeoutMs: ANTIGRAVITY_TIMEOUT_MAX_MS + 1 } }, []).ok, false)
})

test("T49-24e 设置页镜像：关键控件/端点源码在场，validateDraft 真调用（不依赖 engCoderMaxTokens）", () => {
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
})

test("T49-24f /antigravity/models 的 executable 白名单（HTTP 入参不原样交给 spawn；codex 同口径）", () => {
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

// ————————————— t-22：#5 预检计时器注入面 —————————————

// ★ t-22 #5（t-21 代码评审 🔵 #5）：预检期的两处计时器——版本探测 5s（设计档 §5.2 第 4 步）与
// `agy models` 15s（§4.8）——必须与任务路径走同一个 taskTimers 注入面。旧实现直接用全局
// setTimeout：假时钟驱动不到这两条超时（真实计时器又与夹具竞争），与文件头声明的注入缝契约不符。
// 变异自证：把任一处改回全局 setTimeout ⇒ 对应 pendingTimeout(5s/15s) 断言在 pumpUntil 处必红。
test("T49-39 预检计时器注入：--version 5s 与 agy models 15s 都经 deps.setTimeout", async () => {
  const exe = fakeExe()
  try {
    // ① 版本探测：子进程 hang ⇒ 只能由注入的 5s 计时器结算。
    _resetAntigravityCachesForTests()
    const spVer = makeSpawn(() => ({ hang: true }))
    const fakeVer = makeFakeTimers()
    const runVer = probeAntigravity(
      { spawn: spVer.spawn, platform: "linux", env: { PATH: "" }, ...fakeVer.deps },
      exe.file,
    )
    await pumpUntil(() => !!fakeVer.pendingTimeout(5000), "T49-39 版本探测 5s 计时器必须出现在注入面", 2000)
    await fakeVer.fire(fakeVer.pendingTimeout(5000))
    const vr = await settleWithin(runVer, 5000, "T49-39 版本探测超时点火")
    assert.equal(vr.ok, false, "5s 到点必须判失败：" + JSON.stringify(vr))
    assert.ok(String(vr.error).includes("超时"), "失败文本必须点名超时：" + String(vr.error))
  } finally { rmTmp(exe.dir) }

  // ② agy models：同一注入面，15s。
  _resetAntigravityCachesForTests()
  const spModels = makeSpawn(() => ({ hang: true }))
  const fakeModels = makeFakeTimers()
  const runModels = discoverAntigravityModels(
    { spawn: spModels.spawn, platform: "linux", env: { PATH: "" }, probeProxy: okProxy, config: {}, ...fakeModels.deps },
    { proxyUrl: "http://127.0.0.1:7897", executable: "agy", refresh: true },
  )
  await pumpUntil(() => !!fakeModels.pendingTimeout(15000), "T49-39 agy models 15s 计时器必须出现在注入面", 2000)
  await fakeModels.fire(fakeModels.pendingTimeout(15000))
  const mr = await settleWithin(runModels, 5000, "T49-39 agy models 超时点火")
  assert.equal(mr.ok, false, "15s 到点必须判失败：" + JSON.stringify(mr))
  assert.equal(mr.code, "PROCESS_ERROR")
  assert.ok(String(mr.error).includes("超时"), "失败文本必须点名超时：" + String(mr.error))

  // ③ ★ t-27 #6（t-26 代码评审 🔵 #6）：探测**超时**必须走共享 killTree（任务路径同一「杀整棵树」
  //   口径），不得只 child.kill()。判别缝 = 注入 win32 平台面：killTree 的 win32 分支会
  //   spawn `taskkill /PID <pid> /T /F`；旧实现直接 child.kill() ⇒ 零 taskkill 子进程 ⇒ 本腿红。
  const killExe = mkTmp("thincoder-ag-probe-kill-")
  try {
    const killExeFile = join(killExe, "agy.exe")
    writeFileSync(killExeFile, "")
    _resetAntigravityCachesForTests()
    const spKill = makeSpawn((args) => (args.includes("--version") ? { hang: true } : { exitCode: 0 }))
    const fakeKill = makeFakeTimers()
    const runKill = probeAntigravity(
      { spawn: spKill.spawn, platform: "win32", env: { PATH: "" }, ...fakeKill.deps },
      killExeFile,
    )
    await pumpUntil(() => !!fakeKill.pendingTimeout(5000), "T49-39 killTree 版本探测 5s 计时器必须出现在注入面", 2000)
    await fakeKill.fire(fakeKill.pendingTimeout(5000))
    const kr = await settleWithin(runKill, 5000, "T49-39 killTree 版本探测超时点火")
    assert.equal(kr.ok, false, "5s 到点仍必须判失败：" + JSON.stringify(kr))
    const taskkillCalls = spKill.calls.filter((c) => String(c.file).indexOf("taskkill") >= 0)
    assert.equal(taskkillCalls.length, 1,
      "版本探测超时必须经 killTree 走 taskkill（直接 child.kill ⇒ 零 taskkill）：" + JSON.stringify(spKill.calls.map((c) => [c.file, c.args])))
    assert.ok(taskkillCalls[0].args.includes("/T") && taskkillCalls[0].args.includes("/F"),
      "必须杀整棵树（/T）且强制（/F）：" + JSON.stringify(taskkillCalls[0].args))
  } finally { rmTmp(killExe) }

  // ④ 同一纪律覆盖 `agy models` 的 15s 分支（★ t-27 #6）。
  const killExe2 = mkTmp("thincoder-ag-probe-kill2-")
  try {
    const killExeFile2 = join(killExe2, "agy.exe")
    writeFileSync(killExeFile2, "")
    _resetAntigravityCachesForTests()
    const spModelsKill = makeSpawn((args) => (args.includes("models") ? { hang: true } : { exitCode: 0 }))
    const fakeModelsKill = makeFakeTimers()
    const runModelsKill = discoverAntigravityModels(
      { spawn: spModelsKill.spawn, platform: "win32", env: { PATH: "" }, probeProxy: okProxy, config: {}, ...fakeModelsKill.deps },
      { proxyUrl: "http://127.0.0.1:7897", executable: killExeFile2, refresh: true },
    )
    await pumpUntil(() => !!fakeModelsKill.pendingTimeout(15000), "T49-39 killTree models 15s 计时器必须出现在注入面", 2000)
    await fakeModelsKill.fire(fakeModelsKill.pendingTimeout(15000))
    const mk = await settleWithin(runModelsKill, 5000, "T49-39 killTree models 超时点火")
    assert.equal(mk.ok, false, "15s 到点仍必须判失败：" + JSON.stringify(mk))
    assert.equal(mk.code, "PROCESS_ERROR")
    const taskkillModels = spModelsKill.calls.filter((c) => String(c.file).indexOf("taskkill") >= 0)
    assert.equal(taskkillModels.length, 1,
      "agy models 超时同样必须经 killTree： " + JSON.stringify(spModelsKill.calls.map((c) => [c.file, c.args])))
  } finally { rmTmp(killExe2) }
})

// ————————————— t-22：#4 wiring 失败兜底先 dispose —————————————

// ★ t-22 #4（t-21 代码评审 🔵 #4）：runGuardedTaskExecutor 的兜底路径此前只做 kill + 清理 + 信封，
// **不撤销** executor 抛错前已武装的 watchdog / idle / result-grace 计时器与 opts.signal 的 abort
// 监听 ⇒ 迟到的看门狗/abort 会对已死子进程再跑一遍 kill/清理（幻影动作），监听也不释放。
// 本腿在「计时器与监听都已武装之后」制造 wiring 抛错（child.stdout.on 抛），断言：
//   ① 信封 phase = running(wiring)（不再谎称已在运行期）；② abort 监听被撤；③ 两个计时器被清；
//   ④ 干净根被清理（兜底语义仍在）。
// 变异自证：把 guard 里的 dispose 调用删掉 ⇒ ②③ 红；把 phase 改回 "running" ⇒ ① 红。
test("T49-40 wiring 抛错兜底：dispose 先清计时器/撤 abort 监听再 kill；phase=running(wiring)", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: [] }))
  const fake = makeFakeTimers()
  let removed = 0
  let added = 0
  const fakeSignal = {
    aborted: false,
    addEventListener() { added += 1 },
    removeEventListener() { removed += 1 },
  }
  const spawnWiring = (file, args, options) => {
    const ch = sp.spawn(file, args, options)
    if (args.includes("--input-format")) {
      // 计时器（watchdog/idle）与 abort 监听已武装之后才抛 —— 正是旧实现会泄漏的窗口。
      ch.stdout.on = () => { throw new Error("wiring boom") }
    }
    return ch
  }
  const env = await runAntigravityTask(
    baseDeps(spawnWiring, { ...fake.deps }),
    {
      taskText: "x", cwd: tmpdir(), mode: "write", timeoutMs: 60000, idleTimeoutMs: 300000,
      signal: fakeSignal, runner: { kind: "antigravity-cli" },
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    },
  )
  assert.equal(env.code, "RUNNER_UNAVAILABLE", "wiring 抛错必须转成信封（永不 reject）：" + env.diagnostics)
  assert.ok(String(env.diagnostics).includes("phase=running(wiring)"),
    "兜底信封的阶段必须标 running(wiring)（不得谎称已在运行期）：" + env.diagnostics)
  assert.ok(String(env.diagnostics).includes("wiring boom"), "原始抛错文本必须进诊断：" + env.diagnostics)
  // ★ t-24 #6（t-23 代码评审 🔵 #6）：兜底信封的**人话必须区分宿主侧 wiring 异常与 CLI 可执行文件/版本问题**——
  // 旧实现复用 RUNNER_UNAVAILABLE 的人话（「检查 executable 是否指向 agy.exe，以及版本是否 >= 1.5」）⇒ 用户被指去查 exe。
  assert.ok(String(env.userMessage).includes("内部执行器异常"), "兜底人话必须点名内部执行器异常：" + env.userMessage)
  assert.ok(String(env.userMessage).includes("宿主侧判定"), "兜底人话必须标明宿主侧判定（非 CLI 错误）：" + env.userMessage)
  assert.ok(!String(env.userMessage).includes("agy.exe"), "兜底人话不得把 wiring 错误误导成 executable/版本问题：" + env.userMessage)
  assert.ok(String(env.diagnostics).includes("host-side judgement"), "诊断首段必须前置 host-side judgement：" + env.diagnostics)
  assert.equal(added, 1, "abort 监听必须先真的挂上（否则本腿没走到撤销路径）")
  assert.equal(removed, 1, "guard 兜底必须在 killTree 之前撤销 abort 监听")
  assert.equal(fake.pendingTimeout(60000), undefined, "watchdog 计时器必须被清掉")
  assert.equal(fake.activeInterval(), undefined, "idle 轮询计时器必须被清掉")
  // ★ t-23 #7（t-22 代码评审 🔵 #7）：只断言**本次运行创建**的干净根（任务子进程的 options.cwd）
  //   已被清理 —— 共享 tmpdir 的前后差集会把它测试进程的根算进来（并行多档 ⇒ 假红）。
  const wiringTask = taskCallOf(sp)
  assert.ok(wiringTask, "wiring 抛错前任务子进程必须已起（否则清理断言没有对象）")
  const wiringRoot = wiringTask.options && wiringTask.options.cwd
  assert.equal(typeof wiringRoot, "string", "任务子进程必须带 cwd（干净根）：" + JSON.stringify(wiringRoot))
  assert.ok(basename(wiringRoot).startsWith("thincoder-antigravity-"), "干净根名必须带本插件前缀：" + wiringRoot)
  assert.equal(existsSync(wiringRoot), false, "兜底路径仍须清理本次运行创建的干净根：" + wiringRoot)
  // 对照（负控）：kill 成功时不得出现失败 note（避免把 note 写成无条件噪音）。
  assert.ok(!String(env.diagnostics).includes("tree kill failed"),
    "killTree 成功时不得出现失败 note：" + env.diagnostics)

  // ★ t-29 #1（t-28 代码评审 🟡 #3 后半）：同一兜底路径上 killTree **失败**时，旧实现丢弃返回值
  //   ⇒ 残留进程树在信封里完全不可见。child.kill 抛错（POSIX 分支：process.kill(-fakePid) 必
  //   ESRCH ⇒ 回落 child.kill ⇒ 抛错 ⇒ killTree 返回 false）复现真实的生产失败形态。
  //   变异自证：把 adapter 里的返回值判定改回 `await killTree(...)` 丢弃 ⇒ 本段必红。
  _resetAntigravityCachesForTests()
  const spKillFail = makeSpawn((args) => (args.includes("--version") ? { events: [{ data: "1.5.24\n" }] } : { events: [] }))
  const spawnWiringKillFail = (file, args, options) => {
    const ch = spKillFail.spawn(file, args, options)
    if (args.includes("--input-format")) {
      ch.stdout.on = () => { throw new Error("wiring boom (kill fails)") }
      ch.kill = () => { throw new Error("kill boom") }
    }
    return ch
  }
  const envKillFail = await runAntigravityTask(
    baseDeps(spawnWiringKillFail, { ...fake.deps }),
    {
      taskText: "x", cwd: tmpdir(), mode: "write", timeoutMs: 60000, idleTimeoutMs: 300000,
      runner: { kind: "antigravity-cli" },
      config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    },
  )
  assert.equal(envKillFail.code, "RUNNER_UNAVAILABLE", "kill 失败不得改变兜底信封码：" + envKillFail.diagnostics)
  assert.ok(String(envKillFail.diagnostics).includes("tree kill failed"),
    "wiring 兜底路径的 kill 失败必须可见（旧实现丢弃返回值 ⇒ 无痕迹）：" + envKillFail.diagnostics)
  assert.ok(String(envKillFail.diagnostics).includes("killTree 返回 false"),
    "note 必须点名失败形态（而不是一句泛化错误）：" + envKillFail.diagnostics)
  assert.ok(String(envKillFail.diagnostics).includes("phase=running(wiring)"), envKillFail.diagnostics)
  assert.ok(String(envKillFail.diagnostics).includes("host-side judgement"), envKillFail.diagnostics)
})

// ————————————— t-24：#2 行缓冲上界 —————————————

// ★ t-24 #2（t-23 代码评审 🟡 #2）：任务 stdout 的**单行缓冲**此前无上界（lineBuffer += s 只在 \n 切分）——
// 外部进程吐一条不含换行的超长行（协议违例 / 半截大 JSON）时内存随输出线性增长。现在超上界
// （ANTIGRAVITY_LINE_BUFFER_MAX）即 badLines++ 并丢弃该行，诊断里 badJsonLines= 可观测；丢弃只作用于那一行，
// 后续行照常解析。变异自证：删掉上界判定 ⇒ ① 的 badJsonLines 断言红；丢弃后不再解析后续行 ⇒ ② 红。
test("T49-41 行缓冲有界：无换行超长行被丢弃（不 OOM），结算仍是 PROTOCOL_ERROR；后续行照常解析", async () => {
  _resetAntigravityCachesForTests()
  const over = "x".repeat(ANTIGRAVITY_LINE_BUFFER_MAX + 64)
  // ① 只有一条超长无换行行 ⇒ 没有 result 事件 ⇒ PROTOCOL_ERROR（不挂住、诊断可观测）。
  const spJunk = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: over }] }))
  const envJunk = await runAntigravityTask(baseDeps(spJunk.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" },
    config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(envJunk.code, "PROTOCOL_ERROR", "无 result 必须结算为 PROTOCOL_ERROR（不得当成成功）：" + envJunk.diagnostics)
  assert.ok(String(envJunk.diagnostics).includes("badJsonLines=1"),
    "超长行必须计入 badLines（诊断可观测）：" + envJunk.diagnostics)
  assert.ok(String(envJunk.diagnostics).includes("phase=running"), envJunk.diagnostics)

  // ② 超长行之后紧跟一条合法 result 行 ⇒ 丢弃只作用于那一行，后续行照常解析（不静默丢结果）。
  const resultLine = JSON.stringify({ event: "result", status: "SUCCESS", response: "after junk" })
  const spJunkThenOk = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: [{ data: over }, { data: "\n" + resultLine + "\n" }] }))
  const envOk = await runAntigravityTask(baseDeps(spJunkThenOk.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" },
    config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(envOk.ok, true, "丢弃超长行之后仍必须解析后续的 result 行：" + JSON.stringify({ code: envOk.code, diagnostics: envOk.diagnostics }))
  assert.equal(envOk.text, "after junk")
})

// ————————————— t-25：#2 stdin 异步 error（EPIPE） —————————————
// ★ t-25 #2（t-24 代码评审 🟡 #2）：真实 ChildProcess.stdin 是 Socket——子进程提前退出后冲刷
// 缓冲会**异步**发 'error'（EPIPE）；旧实现只把写 stdin 包在同步 try/catch 里，抓不到异步事件，
// 无监听者时 EventEmitter 抛未捕获异常（宿主进程级 uncaughtException）。本腿用「写即异步 emit
// 'error'」的假 stdin 复现该形态：兜底监听在位 ⇒ 结算照常；删掉 adapter 里那一行 ⇒ 本腿因
// 未捕获异常变红（变异自证）。
function makeStdinErrorSpawn() {
  const calls = []
  const spawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options, stdinWrites: [] }
    calls.push(rec)
    const child = new EventEmitter()
    // 同 makeSpawn：pid 必须不可能命中真实进程组（killTree 的 POSIX 分支会先试 -pid）。
    child.pid = 2_100_000_000 + calls.length
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    const stdin = new EventEmitter()
    stdin.write = (d) => {
      rec.stdinWrites.push(String(d))
      // 异步形态：真实 Socket 在子进程已退出后再冲刷缓冲，会在事件循环下一轮发 'error'。
      setImmediate(() => stdin.emit("error", Object.assign(new Error("EPIPE"), { code: "EPIPE" })))
    }
    stdin.end = () => {}
    child.stdin = stdin
    child.kill = () => { child.killed = true; setImmediate(() => child.emit("exit", null, "SIGKILL")) }
    setImmediate(async () => {
      if (args.includes("--version")) {
        child.stdout.emit("data", Buffer.from("1.5.24\n"))
        child.emit("exit", 0, null)
        child.emit("close", 0, null)
        return
      }
      child.stdout.emit("data", Buffer.from(JSON.stringify({ event: "result", status: "SUCCESS", response: "survived EPIPE" }) + "\n"))
      await sleep(5)
      child.emit("exit", 0, null)
      child.emit("close", 0, null)
    })
    return child
  }
  return { spawn, calls }
}

test("T49-42 stdin 异步 error（EPIPE）有兜底监听：不得成为未捕获异常，结算照常", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeStdinErrorSpawn()
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
  })
  assert.equal(env.ok, true, "stdin 的异步 'error' 只应被吞掉，不得把结算变成宿主级崩溃：" + env.code + " " + env.diagnostics)
  assert.equal(env.text, "survived EPIPE")
  const task = sp.calls.filter((c) => c.args.includes("--input-format"))[0]
  assert.ok(task, "任务子进程必须存在（否则本腿的空断言是空转）")
  assert.ok(task.stdinWrites.length > 0, "夹具必须真的写过 stdin（异步 error 由 write 触发）")

  // ★ t-33 #5（t-32 代码评审 #5）：注入/自定义 stdin 的 `.on` **抛错**同样属 wiring 抛错。旧实现把
  //   兜底监听的挂载点放在 runGuardedTaskExecutor **之前** ⇒ 该抛错直接 reject runAntigravityTask
  //   （违反 t-20 #8「永不 reject：四个机制拿到的永远是 §7.1 信封」），且本次干净根不会被清理。
  //   现在监听挂在 guard 包住的 executor 内 ⇒ 与其它 wiring 同一口径：先 dispose、再 killTree、
  //   再清理，返回 RUNNER_UNAVAILABLE。
  //   变异自证：把 adapter 里那一行移回 guard 之前（或去掉 guard）⇒ 本段在「不得 reject」上红。
  _resetAntigravityCachesForTests()
  const boomCalls = []
  const boomSpawn = (file, args, options) => {
    const rec = { file, args: args.slice(), options }
    boomCalls.push(rec)
    const child = new EventEmitter()
    // 同 makeSpawn：pid 必须不可能命中真实进程组（killTree 的 POSIX 分支会先试 -pid）。
    child.pid = 2_100_000_000 + boomCalls.length
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    if (args.includes("--version")) {
      child.stdin = { write() {}, end() {} }
      setImmediate(() => {
        child.stdout.emit("data", Buffer.from("1.5.24\n"))
        child.emit("exit", 0, null)
        child.emit("close", 0, null)
      })
    } else {
      // 任务子进程的 stdin：`.on` 抛错——这一抛错必须被 guard 接住，而不是 reject 整个调用。
      child.stdin = { write() {}, end() {}, on() { throw new Error("stdin wiring boom") } }
    }
    child.kill = () => { child.killed = true; setImmediate(() => child.emit("exit", null, "SIGKILL")) }
    return child
  }
  let boomReject = null
  let envBoom = null
  try {
    envBoom = await runAntigravityTask(baseDeps(boomSpawn), {
      taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
      runner: { kind: "antigravity-cli" }, config: { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy" } },
    })
  } catch (e) { boomReject = e }
  assert.equal(boomReject, null, "stdin 的 `.on` 抛错不得让 runAntigravityTask reject（永不 reject）："
    + (boomReject && boomReject.message))
  assert.equal(envBoom.ok, false, "stdin wiring 抛错不得判成功：" + JSON.stringify(envBoom))
  assert.equal(envBoom.code, "RUNNER_UNAVAILABLE", "stdin wiring 抛错与其它宿主侧 wiring 同码："
    + JSON.stringify(envBoom))
  assert.ok(String(envBoom.diagnostics).includes("stdin wiring boom"),
    "抛错原文必须可见：" + envBoom.diagnostics)
  assert.ok(String(envBoom.userMessage).includes("宿主侧判定"),
    "人话必须点名宿主侧判定（不把用户指去查 executable / 版本）：" + envBoom.userMessage)
  const boomTask = boomCalls.filter((c) => c.args.includes("--input-format"))[0]
  assert.ok(boomTask, "stdin 抛错前任务子进程必须已起（否则清理断言没有对象）")
  assert.equal(existsSync(boomTask.options.cwd), false,
    "stdin wiring 兜底路径仍须清理本次运行创建的干净根：" + boomTask.options.cwd)
})

// ————————————— t-25：#7 预检入口 abort —————————————
// ★ t-25 #7（t-24 代码评审 🔵 #7）：取消检查此前排在工作目录准备之后——进入时即已取消的调用
// 仍会起一次 `agy --version` 探测子进程并创建/删除干净根，然后才返回 ABORTED。现在 mode/并发
// 裁决之后立刻查一次：零子进程（含探测）、不占并发槽；既有两条检查保留（abort 可在快照等待中到达）。
// 变异自证：删掉入口那条检查 ⇒ 本腿的 spawn 计数从 0 变 1 ⇒ 必红。
test("T49-43 预检入口 abort：零子进程（版本探测也不起）且不占并发槽", async () => {
  _resetAntigravityCachesForTests()
  const sp = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: successEvents("unexpected run") }))
  const cfg = { antigravityCli: { proxyUrl: "http://127.0.0.1:7897", executable: "agy", maxConcurrent: 1 } }
  const ctrl = new AbortController()
  ctrl.abort(new Error("already canceled"))
  const env = await runAntigravityTask(baseDeps(sp.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, signal: ctrl.signal,
    runner: { kind: "antigravity-cli" }, config: cfg,
  })
  assert.equal(env.code, "ABORTED", env.diagnostics)
  assert.equal(sp.calls.length, 0,
    "进入时即已取消 ⇒ 零子进程（旧实现会先起 agy --version 探测）：" + JSON.stringify(sp.calls.map((c) => c.args)))
  assertPreflightDiag(env, "ABORTED")
  assert.ok(String(env.diagnostics).includes("preflight(abort)"), "诊断必须点名预检入口：" + env.diagnostics)

  // ★ t-27 #6（t-26 代码评审 🔵 #6）：版本探测是**异步**等待（最长 5s）——abort 在版本/模型两步
  //   之间到达时必须**零任务子进程**、且不白建干净根（旧实现要等到工作目录准备之后才查）。
  //   变异自证：删掉「版本之后」那次速查 ⇒ 走工作目录分支 ⇒ 诊断变成「abort 在 spawn 前到达」⇒ 本腿红。
  _resetAntigravityCachesForTests()
  const spMid = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }], exitDelay: 50 }
    : { events: successEvents("mid abort should not spawn") }))
  const ctrlMid = new AbortController()
  const runMid = runAntigravityTask(baseDeps(spMid.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 20000, signal: ctrlMid.signal,
    runner: { kind: "antigravity-cli" }, config: cfg,
  })
  await pumpUntil(() => spMid.calls.some((c) => c.args.includes("--version")), "T49-43 版本探测必须已起", 2000)
  ctrlMid.abort(new Error("mid abort"))
  const envMid = await runMid
  assert.equal(envMid.code, "ABORTED", envMid.diagnostics)
  assert.equal(spMid.calls.filter((c) => c.args.includes("--input-format")).length, 0,
    "版本/模型之间 abort ⇒ 零任务子进程：" + JSON.stringify(spMid.calls.map((c) => c.args)))
  assert.ok(String(envMid.diagnostics).includes("版本探测后"),
    "必须在版本/模型之间速查 abort（旧实现要等到工作目录之后）：" + envMid.diagnostics)

  // 不占并发槽：maxConcurrent=1 时紧接一次正常调用必须能准入（若在 abort 检查之前占位则会被拒）。
  const spOk = makeSpawn((args) => (args.includes("--version")
    ? { events: [{ data: "1.5.24\n" }] }
    : { events: successEvents("ok after abort") }))
  const envOk = await runAntigravityTask(baseDeps(spOk.spawn), {
    taskText: "x", cwd: tmpdir(), mode: "plan", timeoutMs: 5000,
    runner: { kind: "antigravity-cli" }, config: cfg,
  })
  assert.equal(envOk.code, "OK", "已取消的调用不得残留并发占位：" + envOk.code + " " + envOk.diagnostics)
  assert.equal(envOk.text, "ok after abort")
})
