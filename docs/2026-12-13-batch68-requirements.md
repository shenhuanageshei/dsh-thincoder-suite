# 需求：CUA 配置绕过 + 免责声明改写 + 基线上调 + SQLite 接线（批 68）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-13 · **批次**：批 68 · **状态**：**已实施 · 真机验证通过**（consult #6 读数见 [2026-12-13-batch68-design.md](./2026-12-13-batch68-design.md) 头部状态行与回传档 §四-5）
- **关联**：批 67 设计 [2026-12-13-readonly-enforce-design.md](./2026-12-13-readonly-enforce-design.md) §十二-4 · 批 65 设计 [2026-12-13-sqlite-evidence-design.md](./2026-12-13-sqlite-evidence-design.md) §九 · 回传档 [2026-12-13-receipt-0.3.0-rc.1.md](./2026-12-13-receipt-0.3.0-rc.1.md) §四-5

## §一 总体目标

1. **让只读会诊连 CUA 工具也看不到**：`cua_run_code` 是 agent 作用域注入、名单遮蔽不了（批 67 真机实证）⇒ 用**本机配置绕过**把它换成可遮蔽的全局 raw `cua`；
2. **免责声明与实测一致**：现在的声明说「本部署无法保证只读（平台面无法收窄）」「实测 [run_code] 单元素」——与真机读数（118 → 37、102 名挡住）不符，按两态纪律用证据改写；
3. **版本基线上调到 `0.3.0-rc.1`**：十条契约锁已在 0.3.0 上全绿，但「验证基线」还是 `0.2.2-rc.5` ⇒ 每次启动打一条告警；
4. **SQLite 部署下证据面不瞎**：批 65 的检测叶子模块已写好（8/8 绿）、接线未做 ⇒ 接进 `lib/consult.mjs` 的读档点。

## §二 背景（实测 / 源码事实）

| # | 事实 | 来源 |
|---|---|---|
| 1 | CUA 工具**按 agent 作用域**注入：`createScope(agent.ctx, agent)` + `scope.tools.include(...)`；配置 `agentPreset`（默认 `ptc`）决定「该预设拿 raw `cua`、其余 agent 拿 `cua_run_code`」 | DSH 源码 `packages/experimental/cua/src/tool-registration.ts:116-169` · `src/config.ts:45` |
| 2 | `cua_run_code` 已进禁止名单（103 条）但真机仍可见；另一 102 名全挡住（批 67 时点 118 → 38；批 68 终验 37） | 回传档 §四-5 · 批 67 设计 §十二-4 |
| 3 | `agentPreset: false` ⇒ raw `cua` 注册在 **provider 上下文（全局）** ⇒ 可被 preset scope restriction 遮蔽（名单里已有 `cua`） | `tool-registration.ts:116` |
| 4 | 免责声明仍写「本部署无法保证只读（平台面无法收窄）」「实测 = [run_code] 单元素 ⇒ 残余绕行口在场」 | `lib/consult.mjs:1472-1475` |
| 5 | 版本基线 `PLATFORM_VERSION_BASELINE` 仍是 `0.2.2-rc.5`（批 47 记录）；0.3.0-rc.1 上十锁实测全绿 | `lib/contract-baseline.mjs:49-57` · `contractWatch` 读数 |
| 6 | SQLite 部署下会话档不在 JSONL 路径 ⇒ 现有证据读取恒空；检测叶子模块 `lib/session-log-evidence.mjs` 已有三态 `detectPersistenceKind` / `evidenceOf` | 批 65 设计 §九 · 模块导出 |

## §三 功能用户故事

| # | 用户故事 | 验收判据 |
|---|---|---|
| **US-1** | 只读会诊子会话**一个 CUA 工具都看不到** | 真机探针：`cua` 与 `cua_run_code` 都不在工具面；`read`/`glob`/`grep` 仍在 |
| **US-2** | 主会话的 CUA 能力不受影响 | 主会话工具面仍有 `cua`（静态断言 + 不实际调用，避免动桌面） |
| **US-3** | 我看到的免责声明与实测一致 | 声明含「118 → 38」「102 名挡住」「沙箱仍 danger-full-access」这些读数，且不再含「[run_code] 单元素」旧句 |
| **US-4** | 启动不再为「基线版本不一致」告警（0.3.0 机器） | 启动日志无该告警；`contractWatch` 读到基线 = `0.3.0-rc.1` |
| **US-5** | SQLite 部署下证据面不瞎、也不谎报 | sqlite/unknown ⇒ digest 明写「未验 + 原因」；JSONL 部署零回归 |

## §四 非功能标准

| # | 标准 |
|---|---|
| **N-1** | 配置绕过只动 profile 的 `cordis.patch.yml`（不改平台包、不改本仓运行时代码）；片段写进本仓文档可复制 |
| **N-2** | 免责声明遵守**两态纪律**：有真机证据 ⇒ 改写并写明读数来源；无证据 ⇒ 逐字保留（本批有证据） |
| **N-3** | 基线上调必须**四处同批**：代码常量 + `contractWatch` 工具描述 + 测试 + 文档 |
| **N-4** | SQLite 接线**永不抛**、三态如实（jsonl / sqlite / unknown）；不猜、不假装读到 |
| **N-5** | 全部改动零新增依赖、零网络 |

## §五 非目标

1. **不写上游需求档**（用户裁定「上游很难」⇒ 本批不做，残余继续登记）；
2. 不改 0.3.0 平台代码、不改 CUA 插件源码；
3. 不处理 AC-7（子会话沙箱 `danger-full-access`）——那是平台能力缺口；
4. 不动 `lib/eng.mjs` 的模型面捕获（本批只接 consult 的证据面）。

## §六 边界

- 0.2.2 机器上基线上调后会**出现**基线告警（可接受；文档写明「想静默请把基线改回或忽略」）；
- profile 配置绕过**随机器走**，不进本仓版本控制 ⇒ 文档必须写清「换机器要重做这一步」；
- SQLite 部署下 `ro-probe-read` 的 header 判据仍不可用（PTC/E5 盲区另案），本批只保证「读不到时如实说」。
