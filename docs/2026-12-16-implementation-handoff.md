# 2026-12-16 交接说明：任务台账增强 + dsh-lore 可选联动（设计 v2.1）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：设计 v2.1 已通过工程模式 advisor 设计评审（VERDICT PASS，10 条建议均已采纳修订）及文档三闸；2026-12-16 用户在本机批准实施并完成当前工作树实现（定向 72/72、全量 925/925、三闸 41/41）；2026-12-17 重启后完成真机验收（见 §5），用户裁定 `.lore` 生成物纳入版本控制。
> **本文件随四份文档、会诊 #262 纪要与 docs/README 地图同批提交**；请与设计档一起阅读。

## 1. 文档与唯一权威

- 任务台账增强：[需求](2026-12-16-task-ledger-timeline-enhancement-requirements.md) · [设计](2026-12-16-task-ledger-timeline-enhancement-design.md)
- dsh-lore 可选只读联动：[需求](2026-12-16-dsh-lore-optional-integration-requirements.md) · [设计](2026-12-16-dsh-lore-optional-integration-design.md)
- 会诊 #262 原始 digest 与裁定层：[纪要](consult-minutes/2026-12-16-consult-262-minutes.md)
- 文档地图：[docs/README.md](README.md)

**单一事实源约定**：预算上限/总限只以任务设计 **D-A8** 与未来 `lib/runtime-injection.mjs` 导出常量为准；lore 实跑读数、一致性与可检索性边界只以 lore 设计 **§1.1/§1.2** 为准；其他文档只保留指针，不再复制数值。

## 2. 已完成 / 未做

- 已完成：会诊 #262（4/4 回复）及逐条处置；2026-12-16 当前工作树完成 A0→A3→A1→A2→B 实现、偏离审计与审计修复轮（`eng_coder` 后台作业 `eng-dsh-47fa097aaee4470e` / `eng-dsh-f830e9abda394900`）；advisor 代码评审 PASS（`advisor-dsh-a3d98be5045a44a3`）；定向测试 72/72、全量测试 925/925、文档三闸 41/41 通过；旧锁按设计有意更新。
- 未做/边界：t-37 已由用户裁定 `.lore` 生成物纳入版本控制并生成本机 `.lore`；t-39 已完成重启后真机验收（见 §5；真实侧栏视觉截图未自动取证）；t-40 上游反馈可选；t-38 发版在提交推送后收口。
- 设计令牌：本机设计评审（`advisor-dsh-80f5ecb3d5e249d7`）签发本会话可用令牌（TTL 至 2026-12-23）；它是**本会话/本机状态**，换机器或新会话后不可假设可用，后续工程模式须重新走流程取得当前机器令牌。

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
- **预算（D-A8 唯一权威）**：保留旧 `assembleInjection`/`composeInjectionForMode` 语义与导出；新段追加由 `composeRuntimeInjection` 统一完成（各段上限、新总上限与派生规则以任务设计 D-A8 及 `lib/runtime-injection.mjs` 导出常量为唯一权威；新段缺席不占位、旧摘要/便签/adLine 不被新段裁）。旧纯函数测试保留，但集成白盒锁要按新语义更新（见 §5）。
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
- **真机验收（2026-12-17，DSH 重启后）**：本会话上下文实时注入可见 `[thincoder 目标]`/审计句、任务摘要 `[thincoder 任务台账] rev=…`、工程便签 `[规划]`、`[thincoder 任务台账指令]`（标准版），证明 `context.agent` 回调接线、`required/interpolate:false` 字面保留与主代理渲染生效；用真实 task_add 建标题含 `{{not-a-var}}` 的 t-51，注入原样保留字面且无插值异常；连续 23 个只读工具步后（第 24 步）出现固定 `[thincoder 任务台账提醒]`，随后被拒绝的 task_done 未清零，成功写入后新快照（rev=215）提醒消失，证明 `agent/pre-step` 计数、`payload.agent` 与 `context.agent` 同键（WeakMap）与 onCommitted 清零生效；本会话为 PTC root（模型直接可见工具仅 run_code），按设计 Timeline 分支走标准指令、lore 提示静默；`lore_map`/`lore_context` 真机调用成功读取生成的 `.lore/map.json`；`.lore` 生成物（config、map、journal 47 档/536 原子、wiki manifest/HOME/INDEX）已生成且未被 `.gitignore` 忽略。**未验/边界**：native 主代理的 lore 提示正路径与 Timeline 可见分工句仅夹具覆盖（本会话 PTC root 无法实测）；真实侧栏视觉截图未取证（CUA 截图超时），由真实 `node:vm` 客户端渲染测试覆盖；runtime-context 相同快照去重/消息增长未单独计量。

## 6. 仓库工作树注意（交接时）

- **t-37 已由用户裁定**：`.lore` 生成物纳入版本控制（`.lore/config.yml`、`map.json`、`journal/`、`wiki/` 入版本控制；`.lore/.state/`、`cache/`、`site/`、`human/` 按 lore init 生成的 `.gitignore` 运行态忽略）；`.gitignore` 的 lore init 运行态忽略行与 `.gitattributes` 随本次一并提交；本地 `.git/hooks/post-commit` 不入库。
- **不要触碰**其他会话遗留的未跟踪 `docs/consult-minutes/*.md`（除本次 #262 纪要外）；不要 `git add -A`。
- 设计评审背景：~/.dsh/AGENTS.md 与 AGENTS.md 的工程模式/文档卫生/测试生命周期规则在另一台机器继续适用；若使用工程模式，先按流程完成设计评审/令签收再 `eng_coder` 派发。
