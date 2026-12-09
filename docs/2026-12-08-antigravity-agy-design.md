# 设计：让 agy.exe 真正可用（统一解析 · 隔离副本 · 弃用 plan 模式）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-08（第 2 稿，按设计评审第 1 轮 12 条 + 用户 3 项裁定修订）
- **状态**：已通过第 4 轮设计评审（2026-12-08）；第 2 轮代码评审 **PASS**（8 条建议，本轮修 #1–#6，见 §12.3；#7/#8 记为后续收口）；实施完成，待第 3 轮复核（第 1 轮修复记录见 §12.2；FR-0/FR-0b 取证见 §12.0）
- **需求档**：[2026-12-08-antigravity-agy-requirements.md](./2026-12-08-antigravity-agy-requirements.md)

## §一 背景

用户本机 `agy` 1.5.25 交互式可用，但插件四条能力都用不了。实测把问题拆成**三件独立的事**：
配置解析不统一（会诊读不到用户配的 exe）、`--mode plan` 是规划器语义、代理口径不清。

## §二 问题（现象 + 根因）

### 2.1 配置解析不统一（US-1）

**现象**（实测）：advisor 在补上 `antigravityCli.executable` 后**真的把 `agy.exe` 跑起来了**；
会诊无论改**全局**还是**行级** `runner.executable`，诊断行**恒为** `executable="agy"`。

**根因（假设，实施期第一步证实）**：`o.executable ?? ANTIGRAVITY_EXECUTABLE_DEFAULT`（`lib/antigravity-adapter.mjs:577`）
不读 globals；globals 只在 `resolveAntigravityCliGlobals(o.config ?? {})`（`:592`）用于其它字段。

**新增（评审 #6）**：两条路径传入的 **config 来源本身也不同**（advisor 传 `<effectiveGlobalConfig>`，
会诊传 `deps.config`）⇒ 可能是「解析漂移」，也可能是「输入漂移」。**FR-0 必须同时打印两者的 config 来源与关键字段**。

### 2.2 plan 模式语义错配（US-2）

`agy` 1.5.25 的 `--mode plan` 是**规划器**（产出实施计划文件），不是只读执行。
实测：同一 prompt，plan 返回「I have created the implementation plan…」；去掉 `--mode` 返回真实结果（`main`）。

### 2.3 代理口径（US-3，评审 #5）

内置默认 `http://127.0.0.1:7897`（`lib/antigravity-adapter.mjs:91`）。
**若用户没配而该端口恰好有其它代理在跑 ⇒ 会走一个用户从没配过的代理**——与「避免封号」直接冲突。

## §三 目标与非目标

**目标**：四条能力用**同一份**解析结果；只读任务**结构性零写入真实工作区**且能跑完；代理**必配必验**。

**非目标**：兼容 `--mode plan`；改 `agy` 行为；动 dsh / codex 两条 runner；新增外部依赖。

## §四 决策与理由

**D1 — adapter 入口统一解析，且统一 config 来源（评审 #6）**

- 做法：`resolveAntigravityRuntime(config, override)` 单点解析；四条调用点**统一传经 `effectiveGlobalConfig` 合并后的 config**，不再各传一份。
- 为什么：N-2。评审 #6 指出「只统一函数、不统一输入」仍会漂。
- 否决：B1 各调用点补传（下次第五条又漏）；B2 只改会诊。

**D2'（**评审 #8 采纳 · 取代第 1 稿的 D2**）— 只读任务在「隔离副本」里用写模式跑**

- 做法：只读任务（advisor / 会诊）不再传 `--mode plan`；改为**在隔离工作副本**里以写模式运行：
  1. **默认 = 真拷贝**当前工作区到临时目录，**排除** `node_modules` / `.git` / `.thincoder`；
  2. 拷贝失败（权限/空间/超时）⇒ `WORKSPACE_ISOLATION_UNAVAILABLE` **fail-closed**（绝不退回直接跑真实工作区）。
  任务结束销毁副本（递归删除；**绝不跟随 symlink**，见 §九）。
- 为什么：**只读重新变回结构性**（真实工作区从物理上就不在写入路径上），同时解掉评审 #7 的并发误判
  （每个 run 有独立副本，A 写不到 B 的副本）。用户**不必**再接受「只读降级」。
- **★ 评审第 3 轮 🔴 的关键订正**：~~worktree 优先~~ **不采用 `git worktree add HEAD`** ——
  它给的是**已提交状态**，而评审者要看的往往是**未提交的改动**（脏工作区）⇒ 会「评到旧代码」，
  比不隔离更危险。**真拷贝**反映的是**当前实际状态**（已提交 + 未提交 + 未跟踪），语义正确。
- 代价（如实）：拷贝有 I/O 成本（已排除 `node_modules`/`.git`，本仓量级为秒级）；副本占磁盘；
  ⇒ 提供 `antigravityCli.isolation: "copy"|"none"`（默认 `copy`），`none` 才回落旧行为（write + strictReadOnly）。
- 否决：B3 继续 plan（跑不完）；B4 换 dsh runner（用户要 agy）；
  **B7 直接 write + strictReadOnly（第 1 稿的 D2）**——评审指出它把只读降级为事后检测且会并发误判，
  在有更好备选时不应让用户付这个代价；保留为 `isolation:"none"` 的显式回退档。

**D3 — 代理必须显式配置，不配即拒（用户裁定 #5）**

- 做法：`proxyUrl` **无内置默认值**；未配 ⇒ `PROXY_NOT_CONFIGURED`（新码）**零子进程**。
  配了但不可达 ⇒ `PROXY_UNREACHABLE`（既有）。
- 为什么：用户原话「必须配好代理避免封号」；内置默认在该端口被别的代理占用时会**静默走错代理**。
- 否决：B5 不可达回落直连（封号风险）；B8 沿用默认 7897（同上）。

**D4 — `strictReadOnly` 暴露为配置（用户裁定 #12）**

- 做法：`antigravityCli.strictReadOnly` 恢复为**用户可配**（默认 `false`）；`isolation:"none"` 时只读调用点强制传 `true`，
  且该强制**不被用户配置覆盖**（两条语义分开：`isolation` 决定是否在副本里跑，`strictReadOnly` 决定回落档下是否事后判定）。
- 为什么：满足 N-3「可用配置回退」；同时不让用户把 `isolation:"none"` 下的唯一保护关掉。

## §五 方案（FR-x）

| FR | 内容 | 验收 |
|---|---|---|
| **FR-0** | 插桩：打印**四条调用点**的 config 来源 + 解析出的 `{executable, proxyUrl, isolation}`。**落点 = 测试侧脚本**（`test/_probe-agy-*.mjs`，**不进产品路径、不加运行时开关**）；证据须贴进设计档 §十二；**若证伪本条设计，回设计层修订而不是继续实施**；两轮内删除脚本 | 四条路径的差异被点名，并留下证据行 |
| **FR-0b** | 实测核验：`strictReadOnly` 在 **write 模式**下是否真的存在并生效；`agy` 在**拷贝出来的 cwd** 里能否正常读写 | 拿到实测结论再定 FR-2 的回落档 |
| **FR-1** | 统一解析 + 统一 config 来源（D1） | AG-1 |
| **FR-2** | 只读任务改「隔离副本 + 写模式」（D2'） | AG-2 / AG-4 / AG-7 |
| **FR-3** | 代理必配 + fail-closed（D3） | AG-3 |
| **FR-4** | 三类错误各自点名（US-4） | AG-5 |
| **FR-5** | `isolation` 与 `strictReadOnly` 的配置面（D4） | AG-8 |

## §六 机制伪代码与条件

```js
/** 统一解析（唯一入口）。@post executable 非空；proxyUrl 可能为 null（= 未配 ⇒ 调用方必须拒跑） */
function resolveAntigravityRuntime(cfg, override) {
  const { globals } = resolveAntigravityCliGlobals(cfg ?? {})   // 默认值只在这一处注入
  const executable = override?.executable ?? globals.executable
  // 错误码唯一：复用既有 RUNNER_UNAVAILABLE（不新造 AG_NO_EXECUTABLE）
  if (typeof executable !== "string" || executable.trim() === "") throw new Error("RUNNER_UNAVAILABLE")
  return { globals, executable, proxyUrl: globals.proxyUrl ?? null, isolation: globals.isolation }
}

/** 只读任务的隔离副本（D2'）。@post 返回 {cwd, dispose, skippedLinks}；失败 ⇒ 抛 WORKSPACE_ISOLATION_UNAVAILABLE */
async function openIsolatedWorkspace(projectCwd, mode) {
  // ★ 评审第 3 轮 🔴：**不用 worktree**（HEAD ≠ 当前状态，脏工作区会评到旧代码）
  if (mode === "copy") return copyTree(projectCwd, { exclude: ["node_modules", ".git", ".thincoder"] })
  return { cwd: projectCwd, dispose: async () => {}, degraded: true, skippedLinks: [] }   // isolation:"none"
}
// ★ 评审 new#8：**不得复用既有 clean-root 的 symlink 机制** —— symlink 会把写穿透到真实工作区，等于没隔离。
//   copyTree 必须是**真拷贝**；dispose 递归删除时**不跟随 symlink**（删链接本身，不删目标）。
// ★ 第 2 轮 #2：树内链接同样不能「按链接原样拷」——绝对目标一律**跳过**，相对目标只有解析后仍在
//   工作区内才保留（副本内等价、写不穿透）；跳过项进 skippedLinks（诊断固定前段 isolation=skipped-link）。

/** 只读任务主流程（实现名：antigravity-adapter.mjs 的 runReadOnlyAntigravityTask —— 加前缀是为了
 *  在 adapter 内与写任务路径一眼分开，语义与本节逐条一致） */
async function runReadOnlyAntigravityTask(deps, opts) {
  // ★ 第 2 轮 #5：已取消 ⇒ 零拷贝早退（解析 / 拷贝之前）；探活是异步等待 ⇒ 拷贝前再查一次
  if (opts.signal?.aborted) return envelope("ABORTED")
  const rt = resolveAntigravityRuntime(cfg)
  if (!rt.proxyUrl) return envelope("PROXY_NOT_CONFIGURED")
  if (!await probeProxy(rt.proxyUrl)) return envelope("PROXY_UNREACHABLE")   // 零子进程、**零拷贝**（第 2 轮 #1）
  if (opts.signal?.aborted) return envelope("ABORTED")
  const ws = await openIsolatedWorkspace(task.cwd, rt.isolation)
  // ★ 评审 new#5：isolation:"none" 时必须**自己**强制 strictReadOnly（D4），不能指望用户配置
  const strict = ws.degraded === true ? true : undefined
  try { return await runAntigravityTask({ ...task, cwd: ws.cwd, mode: "write", strictReadOnly: strict }) }
  finally { await ws.dispose() }
}
```

| 函数 | 前置 | 后置 |
|---|---|---|
| `resolveAntigravityRuntime` | `cfg` 可为 `{}` | `executable` 非空；`proxyUrl` 为 `null` 表示未配 |
| `openIsolatedWorkspace` | `mode ∈ {copy,none}` | 副本**真拷贝**（不复制指向工作区外的链接，`skippedLinks` 如实返回）且可销毁；失败不静默回落 |
| `runReadOnlyTask` | 代理已验可达 | 真实工作区**零写入**（`isolation ≠ none`） |

## §七 状态与 schema

| 键 | 默认 | 语义 |
|---|---|---|
| `antigravityCli.proxyUrl` | **无默认** | 未配 ⇒ `PROXY_NOT_CONFIGURED` |
| `antigravityCli.isolation` | `"copy"` | `copy` / `none`（`none` = 旧行为，需 `strictReadOnly` 兜底） |
| `antigravityCli.strictReadOnly` | `false`（仅 `isolation:"none"` 时被强制 `true`） | 事后判定开关 |

## §八 防偏离

| 锚 | 断言 | 变异（必须变红） |
|---|---|---|
| **AG-1** | **四条**调用点（advisor round1/convergence、consult、eng_coder、escalate）解析出的 `executable` 相同 | 改回 `o.executable ?? DEFAULT` ⇒ 红 |
| **AG-2** | 只读调用点 argv **不含** `--mode plan` | 改回 plan ⇒ 红 |
| **AG-3** | 代理未配 / 不可达 ⇒ 对应错误码且**零子进程**；只读入口**探活先于隔离拷贝**（不可达 ⇒ 零拷贝，不建副本目录） | 去掉预检 ⇒ 红；把探活挪到拷贝之后（第 2 轮 #1 的旧形态）⇒ 红 |
| **AG-4** | `isolation:"none"` 下评审期间改动工作区 ⇒ `STRICT_READ_ONLY` | 传 false ⇒ 红 |
| **AG-4b** | `isolation:"none"` ⇒ 返回正文含**只读降级**标注（adapter 信封的 userMessage / diagnostics · advisor 正文后缀 · consult digest 三面）；**诊断预算打满时标注仍在诊断固定前段**（第 2 轮 #3） | 删除标注 ⇒ 红；把标注改回「追加末尾再 slice」⇒ 红（超长诊断腿） |
| **AG-5** | 三类错误文案各自点名具体字段 | 删点名逻辑 ⇒ 红 |
| **AG-6** | dsh / codex 路径的 argv 与解析快照**逐字不变** | 顺手动它们 ⇒ 红 |
| **AG-7** | 隔离副本：真工作区**零写入**（评审后 `git status --porcelain` 为空）；副本内容 == **当前工作区状态**（含未提交改动，锚一条脏文件用例）；副本**不复制**指向工作区外的链接（跳过项由 AG-7b 守） | 改成直接在真工作区跑 ⇒ 红；**用 symlink 当副本 ⇒ 红**（写穿透）；**改用 worktree(HEAD) ⇒ 红**（脏工作区评到旧代码）；把树内链接原样拷进副本 ⇒ 红 |
| **AG-7b** | 副本内**指向真工作区的链接**（绝对目标，含 junction）⇒ **跳过不复制**，诊断固定前段记 `isolation=skipped-link`；经该链接的写探针执行后真工作区**零写入**（夹具目录条目逐项不变；有仓时同价于 `git status --porcelain` 为空） | 链接原样进副本（写穿透）⇒ 红；跳过但**不记**诊断 ⇒ 红 |
| **AG-7c** | 隔离副本目标落在项目目录内部 ⇒ `WORKSPACE_ISOLATION_UNAVAILABLE` 且 **cp 零调用**（fail-closed，绝不自噬拷贝） | 删 `isPathInside` 前置判据 ⇒ 红 |
| **AG-7d** | 隔离副本**创建失败** ⇒ `WORKSPACE_ISOLATION_UNAVAILABLE` 且**零子进程**（绝不回落真实工作区）；非法 `deps.isolationFs` 注入 ⇒ **告警点名**该缝后回落缺省面（第 2 轮 #4） | 拷贝失败后回落真实工作区 ⇒ 红；非法注入静默忽略 ⇒ 红 |
| **AG-7e** | 进入时即**已取消**（`signal.aborted`）⇒ `ABORTED` 且**零拷贝**（不建副本目录、零子进程）（第 2 轮 #5） | 去掉入口/拷贝前的 abort 早退 ⇒ 红 |
| **AG-8** | `isolation` / `strictReadOnly` 配置面生效且优先级正确 | 交换优先级 ⇒ 红 |
| **AG-8b** | 设置页三张 `antigravityCli` 字段表（写盘 / 草稿播种 / busy 保留）都含 `isolation` | 删任一字段 ⇒ 红（保存一次即抹掉手配值） |

## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| 未配 `proxyUrl` | **`PROXY_NOT_CONFIGURED`**，零子进程（D3） |
| 代理不可达 | `PROXY_UNREACHABLE`，零子进程；只读任务**零拷贝**（探活先于隔离副本，第 2 轮修复 #1） |
| 未配 `antigravityCli` | `executable` 由解析层注入默认 `agy`；解析不到 ⇒ `RUNNER_UNAVAILABLE` |
| 未提交改动 / 未跟踪文件 | **副本必须包含它们**（真拷贝语义；worktree(HEAD) 已因这条被否决） |
| 副本用 symlink 实现 | **禁止**（写会穿透到真实工作区），AG-7 负控守 |
| 副本内含指向工作区外的链接 | **跳过不复制**（绝对目标含 junction；相对目标解析后在工作区外者同办），诊断固定前段记 `isolation=skipped-link` + 日志一条；相对目标且落在工作区内 ⇒ 保留（副本内等价，写不穿透）——AG-7b，第 2 轮修复 #2 |
| 进入时即已取消（`signal.aborted`） | 只读入口直接 `ABORTED`，**零拷贝、零子进程**（第 2 轮修复 #5） |
| 副本创建失败 | `WORKSPACE_ISOLATION_UNAVAILABLE` fail-closed，**不改跑真实工作区** |
| `isolation:"none"` | 回落 write + 强制 `strictReadOnly`（事后检测），返回正文标注「降级」 |
| **批 58 增补**：`isolation:"copy"` 的准入 | 副本来源改为 **Git 清单优先**（tracked + 非忽略未跟踪；ignored 文件不进副本，任务正文与诊断如实列出，不得声称已评审这些路径）；明确非 Git 才走**流式有界测量**（work/files/字节/5000ms 预算/abort）。超限·不可判定·部分读数**默认 fail-closed**（零任务子进程，绝不改跑真实工作区）；只有显式 `antigravityCli.isolationOverLimit:"allow-none"` 才降级真实工作区 + 写模式 + 强制 `strictReadOnly`，诊断固定前段 `isolation=auto-degraded`（见 `docs/2026-12-09-config-safety-design.md` §四 D2/D4）。新增四键：`isolationMaxFiles` / `isolationMaxBytes` / `isolationExcludes` / `isolationOverLimit`。默认 `copy` 的失败方向仍是 fail-closed |
| 隔离副本目标落在项目目录内部（tmpdir 在项目内） | `WORKSPACE_ISOLATION_UNAVAILABLE` fail-closed，**cp 零调用**（AG-7c；修复轮 #7） |
| 硬崩（kill -9 / 断电）残留的副本 | **不参与启动清扫**（副本在任务结束即销毁）；残留在系统 tmpdir，由系统/人工清理——修复轮 #8 的显式取舍（见 §12.2） |
| `agy` <1.5 | 版本门拒绝（判定**不起任务子进程**，评审 #9） |
| 并发会诊 | 每个 run 独立副本 ⇒ 无跨会话误判（评审 #7） |

## §十 图示

```mermaid
flowchart TD
  A["调用点（advisor/consult/eng/escalate）"] --> B["resolveAntigravityRuntime(config)"]
  B --> C{"proxyUrl 已配?"}
  C -- 否 --> R0["PROXY_NOT_CONFIGURED（零子进程）"]
  C -- 是 --> D{"proxy 可达?"}
  D -- 否 --> R3["PROXY_UNREACHABLE（零子进程）"]
  D -- 是 --> E{"executable 可解析?"}
  E -- 否 --> R1["RUNNER_UNAVAILABLE"]
  E -- 是 --> F{"agy --version ≥ 1.5?（不起任务子进程）"}
  F -- 否 --> R2["版本门拒绝"]
  F -- 是 --> G{"只读任务?"}
  G -- 是 --> H["开隔离副本（真拷贝当前工作区）"]
  G -- 否 --> I["真工作区直接跑（写模式）"]
  H --> J["write 模式运行 → 销毁副本"]
  J --> K["返回结果（真工作区零写入）"]
```

## §十一 受影响文件（评审 #2）

| 文件 | 改什么 |
|---|---|
| `lib/antigravity-adapter.mjs` | 新增 `resolveAntigravityRuntime` / `openIsolatedWorkspace`；`proxyUrl` 去默认；`isolation` 进白名单；预检顺序按 §十。**修复轮**：#1 降级标注（`annotateReadOnlyDegraded` + 两个固定常量）· #3 `probeAntigravity` 缺省去 7897（`buildAntigravityProxyEnv` 只清不设）· #7 `isPathInside` 自噬前置判据 · #8 前缀改名 `ISOLATION_COPY_ROOT_PREFIX`；**第 2 轮修复轮**：#1 只读入口**探活先于拷贝** · #2 拷贝时跳过指向工作区外的链接（`linkDisposition` + `skippedLinks` + 诊断固定前段 `isolation=skipped-link`）· #3 降级标注改走**诊断固定前段**（`prefixEnvelopeDiagnostics`，预算截断切不掉）· #4 非法 `deps.isolationFs` **告警点名**（`isolationFsOf`）· #5 入口/拷贝前的 `signal.aborted` **零拷贝早退** |
| `lib/advisor.mjs` | 只读调用点改走 `runReadOnlyAntigravityTask`（§六 的 runReadOnlyTask）；传合并后 config |
| `lib/consult.mjs` | 同上（`config: deps.config` 改为 `effectiveGlobalConfig` 结果） |
| `lib/eng.mjs` / `lib/escalate.mjs` | 写模式路径改走统一解析（无隔离副本） |
| `lib/antigravity-adapter.mjs` · `lib/config-store.mjs` · `lib/index.mjs` | **三处**白名单同时加 `isolation`：运行时（`ANTIGRAVITY_CLI_FIELDS`，adapter:294）／合并（`ANTIGRAVITYCLI_FIELDS`，config-store:357）／设置页网关校验（index:818）——只改一处会导致「能存不能用」或「能用存不进」 |
| `test/antigravity-agy.test.mjs`（新档） | AG-1…AG-8 落点；**修复轮补 AG-4b / AG-7c / AG-8b**（用例数 9 → 12——T-LC2 等值锁）；**第 2 轮修复轮补 AG-7b（树内链接写穿透）/ AG-7d（拷贝失败 + 非法注入）**，并把 AG-3（探活先于拷贝）/ AG-4b（超长诊断预算）/ AG-7c（非法 `isolationFs` 告警）/ AG-7e（已取消零拷贝）的腿并进既有块或新增顶层块（用例数 12 → 14，T-LC2 等值锁）；**落地即登记** `docs/test-lifecycle.md` + `T-E19` |
| `test/_probe-agy-*.mjs`（临时 · **已删除**） | FR-0 插桩脚本（本批落成 `test/_probe-agy-config.mjs`）。证据已保全在 §12.0，脚本按设计「两轮内删除」于修复轮删除（★ 它落在 `node --test` 的 `test/**/*.mjs` 扫描面内，留档即污染套件） |
| `test/antigravity-runner.test.mjs`（既有档，**契约变更连带**） | 四处必须同改：① `--mode plan` 断言**翻转**成「argv 无 --mode」（AG-2 的机制面）；② 任务夹具补 `proxyUrl`（D3 之后未配即拒跑，旧夹具编码的是旧契约）；③ 模型发现调的 **opts** 补 `proxyUrl`（模型发现同样是联网调用，D3 同一条门）；④ 四条「内置默认代理 = 127.0.0.1:7897」的断言翻转成 `null`（D3 的核心承诺），T49-20 的「改动检查进 digest」腿改用 `isolation:"none"`（copy 档是结构性只读，不做事后判定；该档会强制 strictReadOnly ⇒ 快照需无变化才能保住成功面）；**修复轮 #3 另翻转第五条**：`probeAntigravity` 缺 `proxyUrl` 不再回落 7897（断言改为「零代理键、只清不设」） |
| `test/guard-e.test.mjs`（既有档，**登记面**） | T-E19 档清单加 `antigravity-agy.test.mjs`（登记制：不登记则等值腿红） |
| `test/doc-hygiene.test.mjs`（既有档，**旧红灯对齐**） | T4 的 `lib/eng.mjs` 针按旧文案（`detail: "codex-cli " + env.code`）查找，该行已重构成 `channel` ⇒ 恒 0 命中（别的批次留下的假红）；**只改测试不改实现**，变异方向不变。**修复轮另修 V7 的 spawn 定位针**：批 49 起 codex 任务调用已改为整组透传的 `runCodexTask(deps, o)`，旧针 `runCodexTask(deps, {` 恒 -1 且被静默折成 `MAX_SAFE_INTEGER` ⇒「首个 spawn」错位成更靠后的 dsh 派发点（判据不变量不变：首挂点必须在**首个** spawn 之后） |
| `README.md`（根，:317 与 :393） | :317 的注释块与 :393 的 runner 说明**两处**都必须去掉「只读 plan」假话；修复轮 #2 把 :393 改成指向配置块的指针（同一机制不在 README 两处各写一遍），并在配置块补 `isolation` 键 |
| `docs/README.md`（:55） | 该行描述的「D2 代价 / AG-1…AG-4」已过时，改为 D2' 与新锚清单（修复轮补 AG-4b / AG-7c / AG-8b；第 2 轮补 AG-7b / AG-7d / AG-7e 与「第 2 轮修复见 §12.3」） |
| `docs/test-lifecycle.md`（§三 台账行） | `antigravity-agy.test.mjs` 行的**用例数格 12 → 14** + 第 2 轮锚清单（T-LC2 从 fs 独立算得等值锁，不手写数字） |
| `lib/client.js` | **修复轮 #4**：设置页 `draftToPayload` / `effectiveToDraft` / busy 保留清单三处 `antigravityCli` 字段表补 `isolation`（含默认与校验），否则用户在 UI 保存一次就把手配值整体替换写掉；★ 设置页注释里「advisor/consult 只读 plan」这句历史口径仍是**后续收口项**（#9），本批**不改**（只动字段面，不动那句注释） |

## §十二 实施顺序

1. **FR-0 / FR-0b** 插桩与实测（先拿证据）。
2. FR-1 统一解析 + 统一 config 来源（AG-1）。
3. FR-5 配置面（`isolation` / `strictReadOnly`）。
4. FR-2 隔离副本 + 弃用 plan（AG-2 / AG-4 / AG-7）。
5. FR-3 代理必配（AG-3）。
6. FR-4 文案（AG-5）。
7. 回归：全绿 + AG-6（dsh/codex 零漂移）。

### 12.0 FR-0 / FR-0b 取证证据（2026-12-08 实测；脚本 `test/_probe-agy-config.mjs` 已在修复轮按设计删除，证据保留于本节）

**口径**（脚本已删；当时运行：`node test/_probe-agy-config.mjs`）：注入 `deps.spawn`（假子进程）与
`probeProxy`（假探活）；用户层写在临时 `DSH_HOME/.thincoder/config.json`
（`antigravityCli.executable` = 一个临时绝对路径、`antigravityCli.proxyUrl` = `http://127.0.0.1:18080`）；
`platform=linux` 注入的是 adapter 的 **spawn/kill 面**（与既有测试夹具同形）。读数 = 任务子进程的
`file` 与它收到的 `HTTPS_PROXY`。

**运行读数（逐字）**：

| # | 调用点 | 传入 config 来源 | 解析出的 executable | proxyUrl | argv 的 mode |
|---|---|---|---|---|---|
| 1 | advisor | entry-base（未合并） | 用户层配的绝对路径 | http://127.0.0.1:18080 | plan |
| 2 | consult | entry-base（未合并） | `agy`（裸名） | http://127.0.0.1:7897 | plan |
| 3 | eng_coder | entry-base（未合并） | `agy`（裸名） | http://127.0.0.1:7897 | write（默认） |
| 4 | escalate | entry-base（未合并） | `agy`（裸名） | http://127.0.0.1:7897 | write（默认） |
| 5 | advisor | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | plan |
| 6 | consult | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | plan |
| 7 | eng_coder | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | write（默认） |
| 8 | escalate | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | write（默认） |

另：模型发现面（`discoverAntigravityModels`，**不传** `opts.executable`）spawn 的 file = `"agy"`
（裸名，完全不读 globals），调用仍返回 ok。

**结论一：谁不同（实证，不只是推断）**

- **advisor 在机制内部自己合并用户层**（`lib/advisor.mjs:2288` 的 `effectiveGlobalConfig`），
  所以第 1 行拿到了用户配的 exe 与代理。
- **consult / eng_coder / escalate 不自合并**：它们只消费调用方传进来的 config。传 entry base 时
  第 2–4 行解析出 **`executable="agy"`** 且 **`proxyUrl=http://127.0.0.1:7897`（内置默认）**——
  后一条正是 §2.3 点名的危险形态：**用户从没配过这个代理，却会被静默使用**。
- 生产 `index.mjs` 目前替这三条合并了用户层（`lib/index.mjs:1693` / `lib/index.mjs:1739` /
  `lib/index.mjs:1817`），所以第 5–8 行全都一致。但「解析正确性取决于**调用方是否记得合并**」
  本身就是 N-2 的违反，且与 D1「只统一函数、不统一输入仍会漂」的判断完全对上。

**结论二：解析入口不统一（§2.1 引用的根因成立）**

`lib/antigravity-adapter.mjs:577` 的 `o.executable ?? ANTIGRAVITY_EXECUTABLE_DEFAULT`（模型发现面）
**不读 globals**：不传 `opts.executable` 时 spawn 出裸名 `"agy"`，用户配的 exe 被完全忽略。

**结论三（FR-0b 之一）：`strictReadOnly` 在 write 模式确实存在并生效**

`mode:"write"`（argv **无** `--mode`）+ `changeCheck:true` + `strictReadOnly:true` + 注入快照显示有改动
⇒ `code=STRICT_READ_ONLY`（`ok=false`）。⇒ FR-2 的回落档（`isolation:"none"` ⇒ write + 强制
strictReadOnly）**技术上可行**，不会被「write 模式不支持改动检查」推翻。

**结论四（FR-0b 之二）：agy 在拷贝出来的 cwd 里可运行**

真机 `agy 1.5.26`（`D:/SoftWare/antigravity-cli/bin/agy.exe`）在**新拷贝目录**里 `--version` 正常返回；
该拷贝目录可读（读到只有副本才有的标记文件）且可写（写入后读回成功）。
**未实测（如实标注，不据此宣称）**：一次**真实任务**（读工程文件 + 改文件）需要真实代理与账号消耗，
本批不跑 ⇒「拷贝 cwd 下 agy 能正常读写**工程内容**」是 `unverified`；已证的只有「进程能在拷贝 cwd
起来」+「拷贝目录本身可读写」。

**对设计的处置**：证据**支持** D1 / D2'，**不证伪**；并把 §2.1 的两条「可能」升格为实证——
机制内自合并只有 advisor 一家，模型发现面完全不读 globals。FR-1 因此必须**同时**收口
「解析入口」与「config 来源」（只做其中一件仍会漂）。

**落地后复跑（同一口径，2026-12-08，FR-1…FR-5 已实施；脚本已在修复轮删除，读数保留）**

| # | 调用点 | 传入 config 来源 | 解析出的 executable | proxyUrl | isolation | argv 的 mode |
|---|---|---|---|---|---|---|
| 1 | advisor | entry-base（未合并） | 用户层配的绝对路径 | http://127.0.0.1:18080 | copy | write（默认） |
| 2 | consult | entry-base（未合并） | （无任务子进程） | — | copy | — |
| 3 | eng_coder | entry-base（未合并） | （无任务子进程） | — | copy | — |
| 4 | escalate | entry-base（未合并） | （无任务子进程） | — | copy | — |
| 5 | advisor | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | copy | write（默认） |
| 6 | consult | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | copy | write（默认） |
| 7 | eng_coder | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | copy | write（默认） |
| 8 | escalate | `effectiveGlobalConfig(entryBase)` | 用户层配的绝对路径 | http://127.0.0.1:18080 | copy | write（默认） |

模型发现面（不传 `opts.executable`）现在 spawn **用户层配的绝对路径**（不再是裸名 `agy`）。

与前表对照，三条改动都**可观测**：① 只读调用点的 argv 从 `plan` 变成**写模式**（`--mode` 消失，
AG-2）；② 第 2–4 行不再「解析出裸名 agy + 内置代理 7897」——未合并的输入现在**拒跑**
（`PROXY_NOT_CONFIGURED`，零子进程），这正是 D3 要的 fail-closed；③ 第 5–8 行四条一致且
`isolation` 解析为 `copy`（FR-5 的配置面生效）。


### 12.1 实施注记（§十一 表内条目的补充理由 · 本批额外收口项 · 修复轮记录）

- **`test/antigravity-runner.test.mjs`（§十一 表内）必须改**：它编码的是**旧契约**（advisor/consult 传 `--mode plan`、
  任务可以不带 `proxyUrl` 就跑）。FR-2 / FR-3 是按设计**有意**改这两条契约 ⇒ 旧断言与旧夹具必须同批
  对齐，否则「实现正确」与「套件全绿」二者不可同时成立（N-5 的「既有用例全绿」只能按
  「契约未变的用例逐字不变、契约变的用例同批对齐」理解）。
- **`test/guard-e.test.mjs`（§十一 表内）必须改**：T-E19 是**登记制**（`readdirSync(test)` 等值），新档不登记即红。
- **`test/doc-hygiene.test.mjs`（§十一 表内）必须改**：T4 的针指向 `lib/eng.mjs` 里一行已被重构掉的旧文案
  ——那是设计评审之外的既有红灯，本批按「只改测试、不改实现」对齐（变异方向不变：摘掉该行的
  `failStop(` ⇒ 期望次数 2 vs 实测 1 ⇒ 红）。
- **`lib/client.js`（§十一 末行 · 后续收口项）**：只涉及设置页注释里「只读 plan」这句历史口径；
  **本批不改**（注释不影响行为，且不在需求/设计确认的改动面内）——已在 §十一 末行登记为**后续收口项**。
- **修复轮（第 1 次交付后的实测红，2026-12-08）**：① `lib/index.mjs` 的
  `isValidAntigravityIdleTimeoutMs` 原先经 `./antigravity-adapter.mjs` 的 re-export 间接取得，而
  anti-drift 负控① 按**定义模块**归属导出名 ⇒ 判成「调用但未 import」；改为按定义模块
  `./codex-adapter.mjs` 直接导入（语义等价，删掉该 import 才是真的 ReferenceError）。
  ② `test/antigravity-agy.test.mjs` 的 AG-1：advisor 轮次路由键 = 会话 `advisorRound`
  （0 ⇒ `round1` 组 / >=1 ⇒ `convergence` 组）；夹具只配 `round1` ⇒ 第二轮整对下探到 dsh
  （夹具的 `deps.llm = {}`）⇒ **零任务子进程**，该腿空转。修法是**夹具**两轮都配
  `antigravity-cli`，不是改实现让 round1 的 runner 冒充满足 round2。
  ③ `test/doc-hygiene.test.mjs` 的 T4/V7 spawn 定位针过期（详见 §十一 该行）。

### 12.2 第 1 轮代码评审修复记录（2026-12-08）

评审结论：FAIL（10 条）。逐条处置与可复核证据：

1. **#1 🔴 `isolation:"none"` 缺降级标注**（N-1）：`runReadOnlyAntigravityTask` 的降级分支现在经
   `annotateReadOnlyDegraded` 给信封打三面标注——`userMessage` 以固定 note 开头、`diagnostics` 追加
   固定段 `isolation=degraded`、并置 `readOnlyDegraded:true`；advisor 在**成功正文**后追加同一 note
   （失败面的 `userMessage` 已带出），consult 把 note 拼进成功回复 ⇒ 经 digest 透出。
   新增 **AG-4b**；变异（删 `annotateReadOnlyDegraded` 调用）⇒ AG-4b 红。
   ★ **as-of 第 2 轮 #3**：`diagnostics` 的这段标注改为写在**固定前段**（`slice` 截断切不到它）——
   理由与证据见 §12.3 的第 3 条。
2. **#2 🟡 README:393 假话**：去掉「advisor/consult 固定 `--mode plan` 只读」，改为指向上方
   `antigravityCli` 配置块的指针（同一机制不在 README 写两遍），并在配置块补 `isolation` 键。
3. **#3 🟡 `probeAntigravity` 回落 7897**（选**方案②**）：缺省改 `null` 且
   `buildAntigravityProxyEnv` 在该档**只清不设**；`ANTIGRAVITY_PROXY_URL_DEFAULT` 常量删除（不再有
   任何内置代理地址）；`test/antigravity-runner.test.mjs` 的回落断言翻转为「零代理键、其它宿主变量
   原样」。理由：任务路径永远先过代理门，只有**直接调用面**会在缺省下走到这里；「只清不设」同时
   保住 t-23 #4 的「不继承宿主代理键」承诺，且不新造「`proxyUrl` 变必填」的破坏性契约。
4. **#4 🟡 设置页缺 isolation**：`lib/client.js` 的 `draftToPayload` / `effectiveToDraft` /
   `mergeDraftPreservingTouched`（busy 保留清单）三处字段表补 `isolation`，校验加闭集
   `copy|none`，并补一个下拉控件（含「未设 = 默认 copy」空态）；新增 **AG-8b**。
5. **#5 🟡 临时取证脚本**：删除 `test/_probe-agy-config.mjs`（证据保留在 §12.0，本档已注明）。
   理由是它落在 `node --test` 的 `test/**/*.mjs` 扫描面内，留档即污染套件。
6. **#6 🟡 状态行滞后**：本档与需求档 §头同改为「已通过第 4 轮设计评审；实施完成，待代码评审」。
7. **#7 🟡 自噬拷贝**：`openIsolatedWorkspace` 在 `cp` **之前**用 `isPathInside` 判目标不得落在源
   内部，违规 `WORKSPACE_ISOLATION_UNAVAILABLE` fail-closed；新增 **AG-7c**（并修拷贝失败腿的夹具：
   旧夹具拿 `tmpdir()` 当项目目录，本就会被新判据正确拦下）。变异（删前置判据）⇒ AG-7c 红。
   ★ **as-of 第 2 轮修复**：这条「拷贝失败 fail-closed」腿当时写作 AG-7b；第 2 轮把 **AG-7b 让给
   「树内链接写穿透」（安全面）**，该腿改挂 **AG-7d**（见 §八 / §12.3）。
8. **#8 🔵 前缀与注释不符**（选**改注释/改前缀名**，不实现启动清扫）：常量改名为
   `ISOLATION_COPY_ROOT_PREFIX`（脱离 `ANTIGRAVITY_*` 公共命名区），注释写明副本**不参与**启动清扫、
   硬崩残留落在系统 tmpdir 由系统/人工清理。不实现清扫的理由：新增启动清扫属本档未登记的新机制，
   且「误删仍在运行任务的副本」的风险高于磁盘残留；该取舍登记在 §九 边界表。
9. **#9 🔵 历史口径注释**：按 §十一 末行「后续收口项」处理，**本批不改**（`lib/client.js` 里
   「只读 plan」那句注释保留，只有字段面按 #4 改动）。
10. **#10 🔵 AG-1 断言重叠**：两条语义重叠的断言（逐条与配置比 + 集合大小 == 1）合并为一条等价
    断言（`mismatched` 为空），变异方向不变（回落到 `o.executable ?? DEFAULT` ⇒ 红）。

### 12.3 第 2 轮代码评审修复记录（2026-12-08）

评审结论：PASS（8 条建议）。本轮**只修 #1–#6**；**#7 / #8 记为后续收口、本批不改**（见本节末）。

1. **#1 🟡 拷贝前应先探代理可达**（顺序与 §六 不一致）：`runReadOnlyAntigravityTask` 现在在
   `openIsolatedWorkspace` **之前**走与任务路径同源的代理门（`parseProxyUrl` → `probeProxy` +
   `probeWithinAdapterBudget` 预算），不可达 ⇒ `PROXY_UNREACHABLE` 且**零拷贝**（不建副本目录）。
   证据腿：AG-3 ⑥（注入计数版 `isolationFs`，断言 `mkdtemp`/`cp` 计数为 0）；变异（忽略探活读数
   ⇒ 先拷贝再在任务入口失败）⇒ 该腿红（实测）。
2. **#2 🔴 副本内绝对符号链接写穿透**（`dereference:false` 原样保留树内链接 ⇒ 副本里的链接指向
   **真实**目标，写穿透，「真实工作区零写入」的结构性承诺有洞）：新增 `linkDisposition` ——
   **绝对目标一律跳过**（含 Windows junction，其目标总为绝对路径），**相对目标**只有解析后仍在
   工作区内才保留（此时副本内的相对链接指向副本自身，语义等价且写不穿透）；跳过项进 `skippedLinks`
   ⇒ 任务入口把它写进诊断**固定前段** `isolation=skipped-link`（+ `openIsolatedWorkspace` 记一条
   `console.warn`）。新增 **AG-7b**（真工作区零写入 + `isolation=skipped-link` 可见）并改 AG-7 的
   链接断言（原「链接原样保留」翻转为「指向工作区外的链接不进副本」）。变异（`keep` 恒真）⇒
   AG-7 / AG-7b 双红（实测）。
3. **#3 🟡 降级标注可能被诊断预算截掉**（`diagnostics = (diag + " | " + marker).slice(0, 4000)`
   在诊断顶满 4000 时把 `isolation=degraded` 整段切掉 ⇒ 上一轮刚修的 🔴 回潮）：`diagnostics` 的
   标注改走**固定前段**（`prefixEnvelopeDiagnostics`：标注先入、原诊断随后、再按总预算截断 ⇒ 截断
   只能切到标注之后），`userMessage` 前缀不变（本就不受诊断预算约束）。证据腿：AG-4b ④（夹具把
   头部 denied_actions/usage 与尾部 stdoutTail/stderrTail 都顶满 ⇒ 诊断长度 ≥ 3990，断言
   `startsWith(isolation=degraded)`）。变异（改回「追加末尾再 slice」）⇒ 该腿红（实测）。
4. **#4 🔵 `deps.isolationFs` 非对象被静默忽略**：新增 `isolationFsOf` —— 形状不符（非对象 /
   数组 / 缺 `cp`|`mkdtemp`|`rm`）⇒ **告警一次并点名 deps.isolationFs**，随后回落缺省面（生产语义
   不变），不再静默。证据腿：AG-7c ②（捕获 `console.warn` 点名 + 回落缺省面后真的拷出可读副本）。
   变异（静默回落）⇒ 该腿红（实测）。
5. **#5 🔵 已取消的调用仍付全量拷贝**：只读入口在解析 / 拷贝**之前**加 `signal.aborted` 早退
   （`ABORTED`、零拷贝、零子进程），并在代理探活（异步等待）之后**再查一次**——abort 可能在这段
   里到达。证据腿：AG-7e（计数版 `isolationFs`，断言三计数恒 0）。变异（去掉两处早退）⇒ 该腿红（实测）。
6. **#6 🟡 需求档 US-2 与默认档不符**：需求档 US-2 的验收改为「**默认档 `isolation:"copy"` 是结构性
   零写入**（真拷贝副本里跑，真实工作区从物理上不在写入路径上，不做事后判定）；只有
   `isolation:"none"` 回落档才走事后判定（`STRICT_READ_ONLY`）」——与 §四 D2' / §七 / AG-4 / AG-7
   的口径一致。

**后续收口（本批不改）**：第 2 轮评审的 **#7 / #8** 按本轮任务书登记为后续收口，本批**不改**、也不在此
复述其条目内容（本轮只拿到 #1–#6 的逐条正文；#7/#8 的正文与处置留待下一轮收口轮登记）。


**CHANGELOG 声称 vs 代码实测（2026-12-08 父侧核对）**

| 声称 | 实测 | 判定 |
|---|---|---|
| 「全仓不再有任何内置代理地址」 | `grep -rn 7897 lib` = **10 处命中、2 个文件**，逐条查看后：全部是**注释**（说明旧的缺省回落已删）或**错误文案里的示例**（`PROXY_NOT_CONFIGURED` 提示「例：`http://127.0.0.1:7897`」）；`lib/system-proxy.mjs:71` 是 Windows 注册表格式的 docstring 示例。**无任何代码路径把它当默认值** | ✅ 声称成立；措辞可更精确 → 见下行 |
| 「`isolation` 进三处白名单」 | `grep -c isolation`：`config-store.mjs` 2 · `antigravity-adapter.mjs` 48 · `index.mjs` 3 | ✅ 成立 |
| 「只读任务不再传 `--mode plan`」 | 只读入口 `runReadOnlyAntigravityTask` 固定 `mode:"write"`；`mode:"plan"` 仅保留在**直接调用面**的闭集里（既有历史契约） | ✅ 成立 |
| 「四条能力共用一份解析」 | 只读入口 :664 用 `resolveAntigravityRuntime(o.config ?? {})`；但 :1805 的 `makePreflight` **仍认 `o.globals`** ⇒ 双来源残留 | ⚠️ **已登记为批 54 的 FR-2** |

> 措辞建议（下次改 CHANGELOG 时）：把「全仓不再有任何内置代理地址」改为「**代码中不再有任何代理默认值**；注释与错误示例里仍出现该地址」。
## §十三 开放项

- 无未裁定项（评审第 1 轮的 3 项已被用户裁定：代理必配 / 采用隔离副本方案 / `strictReadOnly` 暴露为配置）。
- **后续收口（已登记，非未裁定）**：第 2 轮代码评审的 **#7 / #8**——按本轮任务书登记为后续收口、本批不改，见 §12.3 末段。