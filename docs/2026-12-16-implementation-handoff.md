# 2026-12-16 交接说明：任务台账增强 + dsh-lore 可选联动（设计 v2.1）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：设计 v2.1 已通过工程模式 advisor 设计评审（VERDICT PASS，10 条建议均已采纳修订）及文档三闸；交接给另一台机器实施，**本机尚未改任何业务代码**。
> **本文件随四份文档、会诊 #262 纪要与 docs/README 地图同批提交**；请与设计档一起阅读。

## 1. 文档与唯一权威

- 任务台账增强：[需求](2026-12-16-task-ledger-timeline-enhancement-requirements.md) · [设计](2026-12-16-task-ledger-timeline-enhancement-design.md)
- dsh-lore 可选只读联动：[需求](2026-12-16-dsh-lore-optional-integration-requirements.md) · [设计](2026-12-16-dsh-lore-optional-integration-design.md)
- 会诊 #262 原始 digest 与裁定层：[纪要](consult-minutes/2026-12-16-consult-262-minutes.md)
- 文档地图：[docs/README.md](README.md)

**单一事实源约定**：预算上限/总限只以任务设计 **D-A8** 与未来 `lib/runtime-injection.mjs` 导出常量为准；lore 实跑读数、一致性与可检索性边界只以 lore 设计 **§1.1/§1.2** 为准；其他文档只保留指针，不再复制数值。

## 2. 已完成 / 未做

- 已完成：会诊 #262（4/4 回复）及逐条处置；工程模式设计评审 PASS（advisor 后台 job `advisor-dsh-6131c4972ed84c09`，模型 `zai-codingplan-v2:glm-5.3`），10 条 🟡/🔵 建议已全部修订；四份文档状态升到 v2.1；文档三闸复跑通过。
- 未做：**未修改业务代码**（`lib/*.js/.mjs`、测试均未动）；未派发 eng_coder；未发版；未重启 DSH。
- 设计令牌：本会话曾获得 `advisor(type=design)` 签发的令牌（TTL 至 2026-12-23），但它是**本会话/本机状态**；换机器或新会话后不要假设可用，若继续工程模式请按流程由用户发起设计评审并取得当前机器可用的设计令牌，再派 `eng_coder`。

## 3. 实施顺序（会诊 #262 后的修订）

1. **A0（t-42，先做）**：修唯一 context 接线与预算底座。
2. **A3（t-32）**：常驻台账指令 + `agent/pre-step` 跨 turn 24 步提醒（先于 UI/payload，验证注入真的生效）。
3. **A1（t-30）**：`buildScopeView` payload 增量 `statusCounts/progress`。
4. **A2（t-31）**：`lib/client.js` 看板紧凑层级/筛选/折叠/单行渐进展开。
5. **B1（t-34）→ B2（t-35）**：`lib/lore-hint.mjs` 探测/提示构建，再接入工程模式现有 context。
6. **验收（t-33/t-36）**：定向/全量测试 + 文档三闸 + 设计对照；之后 t-38 文档/CHANGELOG/版本发版；重启时机由用户决定后在 t-39 做真机验收（快照段名、pre-step、lore 双向等）；t-40 上游 extractor 反馈可选；t-37（.lore 版本控制策略）仍待用户裁定。
7. 工作区任务台账（本机 `.thincoder/tasks.json`，不在本次提交内）中 t-30/t-31/t-32/t-33/t-34/t-35/t-36/t-38/t-39/t-40/t-42 为待办；t-43 是本次文档签收任务。

## 4. 必须遵守的设计约束（摘要，细节看设计档）

- **A0 接线**：唯一 `systemPrompt.context` 的 `text` 以 `context.agent` 为事实源（旧无参调用/旧宿主才回退 `agentAtRegister`）；设置 `required: true`、`interpolate: false`；只对非 `origin === "subagent"` 的主代理渲染；无有效工作区（无 cwd/相对 cwd）整条空串（包括 anti-drift 与工程便签）。不得新增第二个 context/section/tool 或改 `inject`/依赖。
- **模块归属**：新增叶子 `lib/runtime-injection.mjs`（旧/新预算常量唯一源、`composeRuntimeInjection`、`buildTaskDirective`，零本地依赖）；`lib/task-reminder.mjs`（tracker、固定提醒文案、`shouldRemind`，零本地依赖）；`lib/lore-hint.mjs`（探测/提示构建，仅 node:fs/path，可从 runtime-injection 取常量）。`lib/index.mjs` 只接线，导入三叶子并 re-export 旧 `INJECT_TOTAL_MAX_CHARS`/`INJECT_TOTAL_MAX_CHARS_ENGINEERING`；叶子不得 import index，避免环。
- **预算（D-A8 唯一权威）**：保留旧 `assembleInjection`/`composeInjectionForMode` 语义与导出；新段追加由 `composeRuntimeInjection` 统一完成（指令 600 / 提醒 240 / lore 500，新总上限标准 1992、工程 3055，由常量派生；新段缺席不占位、旧摘要/便签/adLine 不被新段裁）。旧纯函数测试保留，但集成白盒锁要按新语义更新（见 §5）。
- **提醒（D-A6/FR-A3）**：用非弃用 `agent/pre-step`（global true，先 `await next()` 且放 try 外，原样返回同一 decision；只 catch 自己的记账逻辑）；同 `(turn,step)` 去重，跨 turn `stale` 不清零，阈值 24；仅 `makeTaskTools` 的四个写工具 `r.ok === true` 后通过 `onCommitted` 清零（拒写/`task_list` 不清零，不看 `tools/result.isError`、不嗅文案）；未完成项派生式 `hasOpenTasks = Array.isArray(view.tasks) && view.tasks.some(t => t.status !== "完成")`（含 decision 行）；Timeline 工具 `tools.get("timeline_tasks", agent)` 可见时暂停本插件提醒；worker/off/无未完成不提醒；固定文案、`WeakMap<Agent>` 进程内状态、不落盘。
- **看板（D-A2/A3/A4/FR-A1/A2）**：`statusCounts` 五态 + `unknown`（decision 行按自身状态计入），`total = 五态 + unknown`，`percent = total ? Math.round(done/total*100) : 0`；不误用合并 `counts.doing`；claimable scope 隐藏完成进度条；默认紧凑、已完成组默认折叠；待接手紧凑行保留可见「接手」按钮；拆分 `expandedRowIds/detailId/collapsedGroups/activeFilter`；八档筛选（全部/未完成/待决策/待办/已接手/在做/卡住/完成）；全部展开不打开详情、全部收起关闭已展开详情；scope 切换重置、轮询保留、无 storage；旧载荷缺字段只隐藏进度条。
- **lore（D-B1/B3/B4/FR-B1/B2）**：仅工程模式主代理；只通过 `tools.get(name, agent)` 逐项查 5 个工具（`lore_map/context/impact/tour/ask`），不调用无参 `get`/`getAll`；PTC root 静默；地图组/wiki 组独立、只提实际可见工具；cwd 仅来自 `ledgerWsOf(agent)`（不用 `adHint`/不回落 `process.cwd()`）；只查 `<cwd>/.lore` 根下固定文件（有意保守子集，不向上/registry/loreRoot）；`statSync().isFile()` + `accessSync(R_OK)`，不解析 map；map 损坏/过期仍可能提示，由 lore 工具自行 notice；`ledger.mode=off` 不关闭 lore 提示；提示 ≤ D-A8 的 `LORE_HINT_MAX_CHARS` 且含「静态导入图初筛/可能缺失或过期/以源码、测试、git 为准」限定；本插件探测零写，但实际调用 lore 工具可能触发上游地图重建/缓存写；首版有意不探测 `lore_graph/lore_page/lore_glossary`。
- **Timeline 分工**：按公开工具可见性分支写分工句；不读/写 Timeline 私有状态、不改其 `todo_write` 屏蔽。

## 5. 测试 / 旧锁 / 三闸

- 完成实现后至少跑：相关定向 `node --test test/tasks.test.mjs test/anti-drift.test.mjs test/contract-baseline.test.mjs`、全量 `npm test`、三闸 `node --test test/doc-hygiene.test.mjs test/test-lifecycle.test.mjs test/release-check.test.mjs`。
- **必须有意更新的旧锁**（详细见设计 §6 V-A0 与 §8）：
  - UI：旧默认展开腿（T-33/④-a）、五态环图腿（④-b）、`.tc-tasks-donut` 选择器/CSS 锁 → 替换为默认紧凑/分段进度/筛选/arity 新断言，不能留假环图凑绿。
  - 注入：`test/anti-drift.test.mjs` 的 `eng52.length <= 1712` 字面量、`renderAntiDriftLine` 700 字符窗口、`startsWith(std52)`/`tail52` 顺序断言、零参 `captured[0].text()` → 改为从导出常量派生、传 `{{agent}}`（旧无参回退另测）、按新组合顺序断言；旧 `assembleInjection`/`composeInjectionForMode` 纯函数测试保留。
  - 新监听器/`required/interpolate` options 纳入 `contract-baseline` EXPECT；新叶子满足 T-15/ps7（无注册/投影/todo 符号，导入仅 node:/相对；lore-hint 可取 runtime-injection 常量）。
  - 若新增测试档或改变既有档顶层 `test()` 计数：同步 `docs/test-lifecycle.md`、`test/guard-e.test.mjs` T-E19、`AGENTS.md` §五档数，并重跑三闸。
- **本轮已跑**：`node --test test/doc-hygiene.test.mjs test/test-lifecycle.test.mjs test/release-check.test.mjs` 实测 **41/41 pass**（v2.1 文档与交接说明落盘后需复跑记录）；业务测试未跑（未改代码）。
- **真机未验（留给 t-39）**：`context.agent` 实际快照/反漂移段是否出现、`agent/pre-step` 事件形状与 `{{global:true}}` 传播、`required/interpolate` 实际效果、runtime-context 相同快照去重/消息增长、lore native 工具在当前 agent 作用域与 PTC 的可见性、上游重建写盘副作用；不得把静态推断写成真机读数。

## 6. 仓库工作树注意（交接时）

- 本次只提交**四份设计/需求文档 + 本交接说明 + 会诊 #262 纪要 + docs/README 地图**；**不提交** `.lore/` 生成物、`.gitignore` 的 lore init 4 行、`.gitattributes`、本地 post-commit hook（t-37 仍待用户裁定；其他机器请勿把它们当本批改动）。
- **不要触碰**其他会话遗留的未跟踪 `docs/consult-minutes/*.md`（除本次 #262 纪要外）；不要 `git add -A`。
- 设计评审背景：~/.dsh/AGENTS.md 与 AGENTS.md 的工程模式/文档卫生/测试生命周期规则在另一台机器继续适用；若使用工程模式，先按流程完成设计评审/令签收再 `eng_coder` 派发。
