# 需求：DSH 0.3.0-rc.1 适配（装得上 · 三条派发不断 · 会诊只读分层）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-12 · **批次**：批 62 · **状态**：待评审
- **上游目标版本**：`dsh-v0.3.0-rc.1` · **本仓已验证基线**：`0.2.2-rc.5`（见 [contract-baseline](../lib/contract-baseline.mjs)）
- **设计档**：[2026-12-12-dsh030-adapt-design.md](./2026-12-12-dsh030-adapt-design.md)

## §一 总体目标

把插件从「在 0.3.0-rc.1 上**装不上**、spawn 路线**三条派发全灭**」恢复到「同一份代码在 0.2.2-rc.5 与 0.3.0-rc.1 上都可用」，并把会诊只读从「弱证」推进到「确定性工具面收窄 + 尽力而为的文件效应只读」，且**每一条结论都带可复核证据**。

## §二 背景（实测事实）

下表每一行都在本回合实测过，命令见设计档附录。

| # | 事实 | 来源 |
|---|---|---|
| 1 | 本机平台版本 **0.2.2-rc.5**（来源 `plugin-manager → @deepseek-ai/dsh-base@0.2.2-rc.5`），0.3.0-rc.1 **尚未安装** | `contractWatch` 本回合读数 |
| 2 | 上游 peer 闸门用 `semver.satisfies(v, range, {includePrerelease:true})`；**实测** `^0.2.1-rc.2` 对 `0.3.0-rc.1` = `false`，对 `0.2.2-rc.5` = `true` | `packages/boot/app-boot/src/plugin-compatibility.ts:51-52` + 实跑 semver |
| 3 | 闸门命中即 `row.disabled = true` 并在 stderr 打一条诊断 | `packages/boot/app-boot/src/compatibility-preflight.ts:120-124` |
| 4 | 子代理 provider 契约换成 `continuable?: true` + 可选 `start?`，**`prepareContinuable` 已不存在** | `packages/subagent/subagent/src/types.ts:294-331` |
| 5 | 装机包的 `spawn` provider **既无 `start` 也无 `prepareContinuable`**，只有 `capabilities` 与 `continuable = true` | `packages/subagent/subagent-spawn-in-process/src/index.ts:34-45` |
| 6 | 本仓派发判据要求 `start` **或** `prepareContinuable` 是函数，两者皆无即落「契约断层」 | `lib/subagent-dispatch.mjs:82-99` |
| 7 | 平台给了**作用域级工具收窄**：`ctx.tools.restrict()` 过滤该作用域**继承**来的全局与祖先工具，且 **PTC 的 SDK 按收窄后的集合生成** | `packages/core/tools/src/index.ts:273-296` · `docs/subsystems/tools.md:240` · `packages/core/tool-registry-ptc/README.md` |
| 8 | Agent Preset 挂在自己的 scope，子 agent 的 scope 被 reparent 到它下面 ⇒ preset 行里的 restriction 对子 agent 生效 | `packages/preset/agent-preset-registry/src/index.ts:293-317` · `packages/core/scope/src/index.ts:154-156` |
| 9 | 沙箱模式是**每会话一条 log-only 事件**；`read-only` 只禁写、**读不受限** | `packages/sandbox/sandbox-policy/src/session-mode.ts:53-55` · `docs/subsystems/sandbox.md` |
| 10 | 子会话在派发时只继承**父会话的显式 override**；调用方**没有**可传的沙箱字段 | `packages/subagent/subagent/src/child-agent.ts:262-275` · `manager.ts:1016-1031`（组合先挂、`sandbox/mode` 后追加） |
| 11 | 会话可存 SQLite（`<root>/.segments/sessions.sqlite`），但**出厂 profile 仍用 JSONL** | `packages/session/session-persistence-sqlite/README.md` |
| 12 | 会诊的「模型面证据」是**直读**子会话落盘日志 `session.v4.jsonl.zstd` | `lib/consult.mjs:1047（as-of 2026-12-13）` |
| 13 | **`restrict` 的三条语义**（评审 #7 + 本轮复核实测）：① 多条 restriction **取交集**（`packages/core/tools/src/index.ts:263`）；② `allow` 只收**该 scope 继承来的**名字（`docs/subsystems/tools.md:240`；基线版 `@0.2.2-rc.5` 同档 `:157` 明文写 scope-local names fail）；③ **未知名行为两版不对称**——rc.1 只校验 `allow`（`:291`），基线版 `deny` 也校验（`:182`，文案 `unknown global tool`） | `packages/core/tools/src/index.ts`（rc.1）· `git show dsh-v0.2.2-rc.5:` 同档 |

## §三 功能用户故事

| # | 用户故事 | 验收判据 |
|---|---|---|
| **US-1** | 升级到 0.3.0-rc.1 后，插件**仍然装配**，四功能都在 | `[thincoder-suite] active: …` 启动行出现在日志；stderr **无** `disabling profile plugin` 的 thincoder 行 |
| **US-2** | 会诊、eng_coder、飞刀（spawn 路线）**仍然派得出去** | 三条路各派发一次都能拿到子会话 id；错误文案里**不出现**「宿主子代理契约断层」 |
| **US-3** | 老平台（0.2.2-rc.5）**不回归** | 同一份代码在同一台 0.2.2-rc.5 机器上跑全量测试全绿，且真实派发仍成功 |
| **US-4** | 会诊子会话的**工具面被真的收窄** | 子会话落盘 `request/header` 的模型面**不含**写/执行类工具；这条读数写进设计档验收节 |
| **US-5** | 会诊子会话的**文件效应**是只读（尽力而为） | 派发后回读 `sandboxPolicy.overrideOf(childSession)` === `read-only`；拿不到就**响亮降级**、不冒充 |
| **US-6** | 免责声明**只在有实测证据时**才改写 | 改写前必须先有 US-4 的 `request/header` 实测读数；无证据 ⇒ 文案逐字不变 |
| **US-7** | 失败**可见**、方向是 fail-closed | 收窄没生效时，会诊**不让**「已只读」出现；派发失败给出可读归因而不是裸 TypeError |

## §四 非功能标准

| # | 标准 |
|---|---|
| **N-1** | **双版本同源**：不靠版本嗅探分支，用「形状兼容」（同一个 spec 同时满足新老宿主，判据同时接受新老声明）——沿用本仓批 47 的既有做法 |
| **N-2** | **零新增依赖、零构建**：仍是纯 JS `lib/*.mjs`；不引入 TypeScript 编译步骤 |
| **N-3** | **不减弱既有 fail-closed**：派发前的「宿主子代理契约断层」判据、只读预设的存在性/内容核验两条闸门**只准放宽形状识别，不准放宽拒绝条件** |
| **N-4** | **文档卫生**：两档带 `doc-shape` 声明、同批登记进 `docs/README.md`、零 U+FFFD、按语义并入既有一节而非追加 |
| **N-5** | **跨会话不碰**（**点名，不用通配**——通配会连本批自己的两档一起匹配上）：对方在飞的文件是 `CHANGELOG.md` · `docs/test-lifecycle.md` · `lib/consult.mjs` · `test/eng-discipline.test.mjs`，以及他们的三份 `2026-12-12-consult-watch-requirements.md` / `2026-12-12-consult-watch-design.md` / `docs/ops/2026-12-12-dsh-subagent-readonly-requirement.md`（含 `docs/ops/` 目录）。本批对这些一律**不改**；唯一共享文件 `docs/README.md` **只追加本批两行**，冲突时以对方为准后 rebase |
| **N-6** | **可失败**：每条新判据都要能红——形状判据用夹具证明「旧形状仍绿、故障形状变红」 |

## §五 非目标（本批明确不做，已登记为待办）

1. **会话持久化 SQLite 迁移**——登记为批 65（账本 `t-23`）。理由：出厂 profile 仍用 JSONL，非即时风险（§二-11）。
2. **其余破坏面复核**（exec-host 改名 / worktree 合并 / Python PTC 移除 / declarative agents 移除）——登记为批 66（账本 `t-24`）。理由：本轮 grep 与本仓零交集，但结论要带扫描面成文。
3. **只读的「需求口径」成文**（什么叫只读、验收到什么程度、转给上游的需求档）——归批 61（账本 `t-19`，另一会话）。理由见 §七。
4. **不改 codex / antigravity 适配器**：codex provider 在 0.3.0 仍有 `start` ⇒ 其路线不受影响；antigravity 是自管子进程，与本轮契约无关。

> 账本指代：`t-21` = 批 63（本批实现：peer 门 + provider 声明面）· `t-22` = 批 64（本批实现：只读两层）· `t-23` = 批 65（SQLite 兼容）· `t-24` = 批 66（其余破坏面复核）。四条均为 `status=待办` 且各带可验 `check`；定义以账本为唯一事实源，本档只作指针。

## §六 边界

- **空集**：`restrict({ deny: [] })` 是无效调用（平台拒绝空过滤器）。名单里若有本部署不认识的名字，**基线版连 deny 也校验** ⇒ 整次调用抛错。收敛方向 = **零注册 + 一条可读告警 + 返回 false**（判「未收窄」），**绝不逐名重试**（限制取交集，重试只会把工具面收窄到空）——详见设计档 FR-3 与 AC-10。
- **畸形输入**：`subagents.getProvider()` 返回 `undefined`、`capabilities` 缺失、`continuable` 非布尔 ⇒ 一律按「不支持」处理（fail-closed），不得把异常当可用。
- **并发**：会诊是多行并发派发；收窄是按 scope 的**只读**注册，并发安全；沙箱 append 是每子会话一条事件，互不影响。
- **重启/升级**：`sandbox/mode` 与 `agent-preset/selected` 都在会话日志里 ⇒ 重放保留；升级后旧会话的 `sandbox/mode` 仍生效。
- **失败方向**：**工具面收窄失败 ⇒ 本次会诊按「未验只读」继续但响亮标注**（与现状一致，不加重）；**派发不可用 ⇒ 拒发**（沿用现有 fail-closed）。两处方向不同是刻意的：前者是「收窄没做上」，后者是「根本发不出去」。

## §七 用户裁定与跨会话边界

用户在 2026-12-12 的四条裁定（逐条引用原话要点）：

| # | 裁定 | 落点 |
|---|---|---|
| 1 | 只读「按你建议A」= 两层都做（工具面 restrict + 沙箱 read-only） | 设计档 FR-3 / FR-4 |
| 2 | 兼容「A」= 双版本（peer 改范围、代码双形状） | 设计档 FR-1 / FR-2 |
| 3 | 范围同意，但「另立批次要写入 task_list 待办而不是搁置」 | 账本 `t-21`–`t-24`（已建，状态待办） |
| 4 | 与另一会话「你得给另个会话商量好明确边界，不能默认」 | 下表 |

跨会话边界（**提案已发出，正文随批 62 设计档评审一并复核**）：

| 面 | 归属 | 说明 |
|---|---|---|
| 「只读」的需求口径与验收定义 | 批 61（`t-19`） | 本批**不写**需求口径，只提供实现候选与实测证据 |
| peer 闸门 / provider 声明面 | 批 62（本批） | 0.3.0 适配的实现归因 |
| preset 内 `restrict` 行的落地 | 批 62 实现批次（`t-22`） | 若批 61 先动 `lib/consult.mjs`，以先落者为准、后者 rebase |

> ★ **协商状态：已双向确认**（2026-12-12 23:51 对方 `type=ruling` 回执 + 23:58 二次回执）。

对方裁定要点（原文要点，逐条落点如下）：

| # | 对方裁定 | 本批落点 |
|---|---|---|
| 1 | 需求面归批 61，已写成档 `docs/ops/2026-12-12-dsh-subagent-readonly-requirement.md`（随 v0.43.37 发布定稿）⇒ 本批**引用不改** | 设计档头部引用该档为「根治」；本批不重述其口径 |
| 2 | **不许改 `lib/consult.mjs`**（对方正在改它） | D62-4：沙箱层落 **`lib/subagent-dispatch.mjs`**，调用方零改动 |
| 3 | 对方**不碰** `lib/preset-readonly-guard.mjs` / `cordis.patch.yml` 的 preset 段 / `test/consult.test.mjs`（T-42 锁） | 这三处归本批，T-42 同批改 |
| 4 | restrict 情报采纳但**不背书**：先做真机探针再写硬契约 | 设计档 **FR-0 前置探针**，探针失败 ⇒ FR-3 不下发 |

**本批因此确认的改动文件面**（全部在对方不碰清单之外）：`package.json` · `lib/contract-baseline.mjs` · `lib/subagent-dispatch.mjs` · `lib/preset-readonly-guard.mjs` · `test/consult.test.mjs`（T-42）· `cordis.patch.yml`（preset 段）· 两个新增叶子模块 · `docs/README.md`（追加两行）。