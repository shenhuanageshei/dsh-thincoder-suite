# 2026-12-18 需求：已完成/归档的会话目标不再当作活跃目标（t-52 / 0.43.47）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：2026-12-18 用户确认「确认」修复 t-52；发布 0.43.47（真机生效需重启 DSH，由用户决定时机）。
> **配套设计**：[2026-12-18-terminal-goal-filter-design.md](2026-12-18-terminal-goal-filter-design.md)。

## 三句话结论

1. 真机验收 t-51 时发现：`update_goal(complete)` 后宿主 `get_goal` 已是 `phase=complete / disarmed`，但防漂移注入与侧栏仍显示该已完成目标，并把它当作活跃目标报「目标缺判据」。
2. 根因是插件读宿主 `goals.get` 的 `goalViewOf` / `resolveCurrentGoal` 只看 `id/objective`，没有过滤 `phase=complete`（历史 backlog 2026-12-05 已记过同现象）。
3. 本批只修读面：把终态 phase（complete/completed/archived/cancelled/canceled）当作『无活跃会话目标』；active/paused/blocked 与缺 phase 的旧夹具保持原行为；不改宿主 goal 服务、不改台账 schema、不改变活跃目标的完成门。

## 一、背景与问题

- 2026-12-18 用户重启 DSH 后做 v0.43.46 真机验收：真实调用 `create_goal` 创建临时宿主目标 `goal-fb7da0b6-e831-4a71-8549-512b82c8767a`；验证通过后 `goal_verify(passed)` → `update_goal(complete)`。
- `get_goal` 返回 `goal.phase = "complete"`、`activation = "disarmed"`；但紧接着的系统注入仍显示 `<untrusted_objective>真机验收：v0.43.46 会话目标自动关联工作台账目标</untrusted_objective>`，并出现 `欠账：目标缺判据`；侧栏底部仍把该已完成目标显示为『会话执行目标』。
- 既有边界：`goalViewOf`（`lib/index.mjs`）与 `resolveCurrentGoal`（`lib/index.mjs`）只取 `g.id/g.objective`，不检查 `phase`；`renderAntiDriftLine`/`outstandingDebts`（`lib/anti-drift.mjs`）与 `driftStatusOf`（`lib/index.mjs`）都经 `goalViewOf` 读取，所以所有展示面一起残留。

## 二、目标与非目标

### 目标

- 已完成/归档等终态会话目标不再作为『当前活跃目标』出现在防漂移注入、开工接管、回合推回判据、侧栏底部、`task_list view=board` 防漂移区。
- 终态后不再因该目标产生 `criteriaMissing`（目标缺判据）欠账；`goal_criteria` 也不把已完成目标当可绑定的当前目标。
- active/paused/blocked 以及没有 phase 字段的旧夹具/旧宿主保持兼容，不改变活跃目标既有行为。

### 非目标

- 不改宿主 goal 服务或 DSH Timeline；不删除/改写已完成目标；不新增强制清理命令。
- 不改 `goal-criteria.json`、`tasks.json` schema、t-51 自动关联/台账只读投影逻辑。
- 不改变活跃目标的 `update_goal(complete)` 完成门、`goal_verify` 证据门、t-51 自动建台账目标行为。
- 不处理 paused/blocked 的语义（它们是否有欠账/是否展示维持现状）。

## 三、功能要求

- **FR-1 终态集合**：phase（或 `state.phase` / `status`）忽略大小写为 `complete | completed | archived | cancelled | canceled` 时视为终态；其它值或缺失按非终态兼容。
- **FR-2 读取统一**：`goalViewOf` 对终态返回 `null`；`resolveCurrentGoal` 对终态返回 `{ok:false, why:"no-goal"}`（文案『当前会话没有活跃目标；先用 create_goal 建目标...』）。
- **FR-3 下游自动生效**：注入/侧栏/看板/回合推回/开工接管只通过这两个读取函数取活跃目标，无需各自打补丁；t-51 的台账目标只读投影仍照常显示。

## 四、非功能要求

- 无持久化变更、无迁移、无新增依赖/工具/HTTP 路由；纯读面过滤，异常仍 fail-open（读取抛错按既有路径返回 null / service-error 等，不抛给调用方）。

## 五、验收方向

- **AC-1**：`resolveCurrentGoal` 对 `{phase:"complete"}`、`{phase:"archived"}` 返回 `no-goal`；对 `active`/`paused`/`blocked`/缺 phase 返回原 id。
- **AC-2**：假宿主返回 `{phase:"complete"}` 的已完成目标时，真实 `applyPlugin` 注入不含其 objective、不含『目标缺判据』、含『（无会话执行目标）』与既有工作台账目标投影；真实注册的 `task_list view=board` 防漂移区显示『当前目标：（无活跃目标）』且无该目标/欠账。
- **AC-3**：全量测试与文档三闸通过；真机重启后（用户决定时机）当前会话注入不再显示已完成目标与『目标缺判据』，侧栏底部显示『会话执行目标：（无会话执行目标）』且保留 `工作台账目标：g-1…`。
