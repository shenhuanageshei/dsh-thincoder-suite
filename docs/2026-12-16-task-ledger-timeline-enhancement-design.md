# 2026-12-16 设计：任务台账看板借鉴时间线 + 提示词/提醒增强（v2 · 会诊 #262 后）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：初稿 2026-12-16 获用户确认；按会诊 #262 四模型意见与设计评审 PASS 的 10 条建议修订为 v2.1；2026-12-16 用户批准实施，同日在当前工作树完成实现并通过定向/全量测试与文档三闸（真机验收见交接说明 t-39）。
> **需求**：[task-ledger-timeline-enhancement-requirements.md](2026-12-16-task-ledger-timeline-enhancement-requirements.md) · **纪要**：[consult #262](consult-minutes/2026-12-16-consult-262-minutes.md)。
> **配套**：dsh-lore 可选联动见 [dsh-lore-optional-integration-design.md](2026-12-16-dsh-lore-optional-integration-design.md)。

---

## §0 白话结论

**先修“电线”，再装修、再加提醒。** 现有唯一注入可能在 DSH 0.3.0-rc.2 上没有拿到当前 agent，等于一直空转；先做 A0：回调拿 `context.agent`、显式分段预算，再按 A1 载荷 → A2 UI → A3 指令/提醒实施；提醒改走非弃用 `agent/pre-step`，只认“任务工具确实写成功”才清零；与时间线按公开工具可见性分工，避免双催。

```mermaid
flowchart TD
  A["tasks.json（工作区唯一事实源）"] --> B["readTasksView(ws)"]
  B --> C["buildTasksBoardPayload(scope)"]
  C --> D["GET /thincoder-suite/api/tasks"]
  D --> E["TasksTab（纯渲染）"]
  E --> F["紧凑总览 + 分段进度（claimable 不显示假进度）"]
  E --> G["筛选 / 分组折叠 / 单行渐进展开"]
  G --> H["既有动作：看详情 / 问 / 侧聊 / 接手（接手紧凑可见）"]
  B --> I["renderTaskDigest"]
  I --> J["唯一 systemPrompt.context(text(context))"]
  J --> K["A0：取 context.agent → 读 cwd/模式/状态"]
  K --> L["旧 base：anti-drift + 摘要 + 工程便签"]
  M["agent/pre-step 计步（主代理）"] --> N["WeakMap agent 提醒状态"]
  N --> J
  O["makeTaskTools onCommitted（r.ok===true）"] --> N
  P["A3 常驻指令 / 提醒"] --> J
  Q["B lore 可选提示（工程模式）"] --> J
  L --> R["composeRuntimeInjection（显式预算）"]
  P --> R
  Q --> R
  J --> S["主代理模型上下文"]
```

---

## §1 背景、问题与证据

| 现状 | 证据 | 影响 |
|---|---|---|
| 注入闭包按注册期 agent 取数 | `lib/index.mjs` 的唯一 `systemPrompt.context`：`agentAtRegister = ctx.get?.("agent")`；无 `sidAtRegister` 即 `return ""` | DSH 0.3.0-rc.2 的 `AssembleContext` 由 `assembleContextFor(agent, signal)` 注入 `agent`；官方 `dsh-timeline/src/guidance.ts` 的 context 用 `text: ({ agent, signal }) => ...`。注册期 `ctx.get("agent")` 不是可靠服务；现有假 ctx 测试掩盖了风险。 |
| context 注册无 `required` / `interpolate` | 平台 `PromptContext` 有 `interpolate?: boolean`（默认 true）与 `required?: boolean`；Timeline 两个 context 都设为 `required:true, interpolate:false` | 关闭可选 runtime context 会丢掉“常驻”段；任务标题/check 含 `{{...}}` 会触发严格插值抛错。 |
| 写成功判据缺失 | `lib/tool-tasks.mjs` 的 `writeResultText`：写门拒写也返回普通字符串；`tools/result` 只有抛错才是 `isError:true` | 用 `!isError` 清零会把拒写当成功，提醒永不触发。 |
| 计步事件已弃用 / 跨回合丢失 | 平台 `runtime-types.ts` 对 `agent/request` 标注 `deprecated`（不要新增监听器）；`agent/pre-step` 非弃用 waterfall | 照抄 Timeline 旧监听器会被平台淘汰；新 turn 清零会让跨回合忘账不触发提醒。 |
| 预算无法容纳新增段 | `INJECT_TOTAL_MAX_CHARS = 1150`；工程 `INJECT_TOTAL_MAX_CHARS_ENGINEERING = 1712`；`composeInjectionForMode` 标准模式直接返回 base | 直接加 600 指令 + 500 lore + 提醒会挤掉摘要/超限；A/B 各自追加会冲突。 |
| 旧 UI 契约锁 | `test/tasks.test.mjs` 的默认展开腿（T-33 等）与五态环图/选择器锁；`TaskRow` collapsed 时不渲染动作 | 默认紧凑/去大环图是**有意的产品决定变更**，必须同批改写旧断言，不能绕锁；接手按钮需在紧凑行保留。 |
| 现有状态模型 | `rowsCollapsed` 是全局布尔，`openId` 只控制额外详情；`TaskRow` collapsed 不渲染动作 | “单行点开 + 全部展开”需拆成 `expandedRowIds` / `detailId` / `collapsedGroups`。 |

**证据 as-of 行号（2026-12-16 工作树；行号仅作锚点，长期以语义引用为准）**：具体锚点见 [consult #262 纪要](consult-minutes/2026-12-16-consult-262-minutes.md) §1.1 未截断全文，例如 `lib/index.mjs:2415-2421`（注册期 agent 闭包）、`lib/tool-tasks.mjs:532-547`（writeResultText 普通字符串返回）、`lib/index.mjs:175/236`（1150/1712 上限）、`test/tasks.test.mjs:1419-1499`（默认展开/环图旧锁）、`test/anti-drift.test.mjs:1052-1063`（零参调用/工程上限旧锁）。

## §1.5 目标与非目标

### 目标
- A0：恢复唯一 context 的真实接线，以当前回调 agent 取数并使用 `required:true/interpolate:false`；共享显式预算组合，旧 base/card 不被新段裁。
- A1/A2：看板紧凑层级、host 派生五态计数（含 unknown）与分段进度、单行渐进展开、八档筛选与折叠；保留接手可达性与既有动作。
- A3：常驻台账指令 + 跨 turn 24 步提醒（`agent/pre-step` + 确认成功写回调）；与 Timeline 按公开工具可见性分工并暂停重复提醒。
- B：工程模式主代理的可选 lore 只读线索提示；无插件/无产物静默；不改存储/写门/注册面。

### 非目标
- 不做时间线数据同步、不读取 Timeline 私有存储、不改 `todo_write` 屏蔽；不替换 `tasks.json` 单一事实源。
- 不新增任务工具/schema/持久化提醒计数/配置项；不新增 context/section/inject/依赖。
- 不自动调用 lore、不解析 map 内容、不做门禁/自动决策、不修 dsh-lore 上游 extractor；不提交 `.lore` 生成物。
- 不改变 advisor 自定义只读工具循环或 consult deny 面；不改版本/发布流程（另由 t-38 处理）。

---

## §2 决策与理由

### D-A0 · 先修线：回调用 `context.agent`、显式注册选项、先做 A0

- `text: (context = {}) => { const agent = context?.agent ?? agentAtRegister; ... }`；当前主路径只用回调参数中的 agent，注册期 agent 仅兼容无参旧调用/旧宿主；无 `agent.session.id` 返回空串。
- 只对主代理渲染整条 thincoder context（`session.header.origin !== "subagent"`）；子代理不再输出 anti-drift/摘要/指令/提醒/lore；静态 discipline/main section 不受影响。这是修线后的有意生效范围，写入边界与测试。
- **无有效工作区（cwd 缺失/相对/非绝对）⇒ 整条 thincoder context 输出 `""`，包括 anti-drift 行与工程规划便签**；与需求 US-A0/§7 一致（主代理无 cwd 罕见；不保留会话级段落）。
- 现唯一 context 增加 `required: true`、`interpolate: false`：前者保证 optional runtime context 关闭时仍工作；后者保留字面 `{{...}}`，不执行变量插值。注释/文档同步订正旧的“无 agent 字段”说法。
- **否决**：保留死闭包只改文案（真机看不到）；新开第二个 context（触犯 ps10/缓存）；把 agent 存在 `ctx` 服务里（平台无此服务）。

### D-A1 · 保留工作区 `tasks.json` 为唯一事实源

同需求档 §1.3；不做时间线同步。AI 按范围变化/交接/证据记录，时间线仅会话执行视图。

### D-A2 · payload 口径显式化

- `statusCounts`：五态键 + `unknown`；由当前 scope 的行集合计算；`total = 五态 + unknown`；`done = statusCounts["完成"]`；`percent = total ? Math.round(done/total*100) : 0`；决策项按自身状态计入，不另建集合。
- 总览进度 = 当前 scope 全量；筛选只影响列表；`claimable`（待接手）只包含未完成项 → 隐藏完成进度条，只显示分布/计数。
- 旧载荷缺字段或形状非法 → 隐藏分段进度条、保留列表/文本计数，不把缺失当 0、不在前端重算。旧单测里的合并口径圈套 `counts.doing` 禁止用于单态展示。

### D-A3 · 默认紧凑、完成组折叠、去大环图；接手保留在紧凑行

- 默认 `expandedRowIds = 空`、`detailId = null`、`collapsedGroups = {"done"}`。
- 分组键直接沿用 host 载荷 `sections[].key`（`decisions` / `blocked` / `active` / `done`），不另造五态分组；默认仅 `done` 折叠，其余分组默认展开，筛选时（见 D-A4）自动展开有命中的分组。
- 行头是独立 `button`（`aria-expanded`）只切换 `expandedRowIds`；详情按钮单独控制 `detailId`；`claimable` 紧凑行始终直接显示紧凑「接手」按钮，其他动作点开行后显示。
- 「全部展开」打开所有分组+行但不主动打开 `detailId`；「全部收起」清空 `expandedRowIds` 与 `detailId` 并折叠所有组（同时关闭已打开详情、不打开新详情）；轮询刷新保留内存态；scope 切换重置状态（见 D-A4）。
- 大环图作为主视觉移除；旧环图腿、`.tc-tasks-donut` 选择器锁、CSS 规则与默认展开腿**有意同批更新**为分段进度条/默认紧凑腿，并在设计/测试注释登记“取代旧产品决定”，不保留假环图以保绿。总览始终提供文字计数，不只靠颜色。

### D-A4 · 筛选八档；scope 切换重置、轮询保留

- chips：全部 / 未完成 / 待决策 / 待办 / 已接手 / 在做 / 卡住 / 完成；`待决策 = kind === "decision" && status !== "完成"`，与五态筛选可重叠；`未完成 = status !== "完成"`。
- 筛选生效时自动展开有命中的分组（尤其「完成」）；空结果区分 host `emptyState` 与「当前筛选无匹配」。
- 切换 scope 重置 `activeFilter/expandedRowIds/detailId/collapsedGroups` 到默认；刷新/轮询不重置。否决“筛选跨 scope 保持”，因为验收与状态可预期性更差；在需求中已统一。

### D-A5 · 常驻指令复用唯一 context；按 Timeline 工具可见性分支

- 仅 `ledger.mode !== "off"` 且主代理：指令作为新段追加到旧 base 之后（见 D-A8），标准/工程都出现。无 Timeline 可见时要求开工读旧账/建单（`check` 必填）、检查点更新、收尾核对。
- 用 `tools.get("timeline_tasks", agent)` 查公开工具表（当前 agent 作用域，失败按不可见）；可见时切换为分工句：Timeline 管本轮执行计划/细步骤，`tasks.json` 管跨会话持久事实/决策/阻塞/证据/交接；不为每个 leaf 重复建 task，只在持久事实变化或交付收口时读写。不读私有状态、不改其屏蔽。

### D-A6 · 提醒：`agent/pre-step` + 成功写回调 + 跨 turn 持久 stale

- 用非弃用 `ctx.on("agent/pre-step", handler, { global: true })`（若宿主需全 agent 传播；实施探针验证）。`const decision = await next()` 必须在 try 外；只在自己的记账逻辑 catch；始终返回同一 decision，不改 messages/不 inject/steer。
- 计数条件：主代理、`decision.kind === "enter"`、`signal` 未 abort；用 `(turn,step)` 去重；每个新接受步 `stale++`；**新 turn 不清零**（理由：跨回合防遗忘才符合工作区账本目标；否决“每 turn 重置/只用单回合长任务”）。
- 成功写重置：`makeTaskTools` 增加可选 `onCommitted(agent, toolName, rev)`，只在四个写工具 `r.ok === true` 后调用（内部 try/catch，不能影响写结果）；`task_list`/拒写/无 cwd/非法迁移不调用。提醒状态模块暴露 `noteCommitted` 清零。**否决** `tools/result.isError` 判成功与文案正则；也否决首版用 rev 观察（跨源/基线复杂，留后续）。
- 提醒条件：`stale >= 24` ∧ `hasOpenTasks` ∧ 主代理 ∧ ledger.mode≠off ∧ Timeline 工具当前不可见。**`hasOpenTasks` 派生式**：`Array.isArray(view.tasks) && view.tasks.some(t => t.status !== "完成")`（含 decision 行；畸形 view.tasks=[] ⇒ false）。Timeline 可见时本插件提醒暂停（Timeline 自身已有维护提醒；避免同一步双催），保留分工指令。否决仅“文案降级/阈值×2”作为首版主策略（规则更复杂且仍可能双提醒）。
- 提醒文案固定（不含 stale 数值/计数），避免每次步数变化生成新 runtime-context 快照；达到阈值后保持显示直到成功写重置/无未完成；不要求无变化也空写。计数/清零绝不在 `text()` 中做；text 每步会被求值多次，只读当前 state。
- 状态：进程内 `WeakMap<Agent, {lastTurn,lastStep,stale}>`（键来自 pre-step 与 context 的同一 agent 对象）；子代理不建状态；`agent/disposed` 清理/WeakMap 自动，插件销毁清空；无持久化、无新配置项。

### D-A7 · 与 Timeline 共存只走公开可见性

不读/写 Timeline 私有记录，不调用其 service，不改 `todo_write` 屏蔽；仅 `tools.get("timeline_tasks", agent)` 决定指令分支与提醒是否暂停；探测异常按不可见（我们照常提醒），绝不影响时间线本身。

### D-A8 · 共享一次显式预算合并（A/B 共用）

**唯一权威与模块归属**：预算常量与新组合器全部住在新的零本地依赖叶子 `lib/runtime-injection.mjs`；本档 D-A8 是文档中这些数字的唯一权威，其他文档只引用本节。该叶子导出旧上限 `INJECT_TOTAL_MAX_CHARS=1150`、`INJECT_TOTAL_MAX_CHARS_ENGINEERING=1712`（`lib/index.mjs` 改为导入并 re-export 旧名以保持旧测试/外部导出面兼容，不保留第二份字面量）、`TASK_DIRECTIVE_MAX_CHARS`、`TASK_REMINDER_MAX_CHARS`、`LORE_HINT_MAX_CHARS`、派生总上限、`composeRuntimeInjection`、`buildTaskDirective`。依赖方向固定：`lib/index.mjs` → 三个叶子；`lib/lore-hint.mjs` 只可从 `lib/runtime-injection.mjs` 导入常量；`runtime-injection.mjs` 与 `task-reminder.mjs` 不导入 index/lore-hint，杜绝入口环。

保留旧纯函数 `assembleInjection`（base ≤ 旧标准上限）与 `composeInjectionForMode`（工程合计 ≤ 旧工程上限）语义与导出，旧纯函数单测继续对拍；唯一 context 在拿到旧 base 后调用新纯函数 `composeRuntimeInjection({ base, directive, loreHint, reminder })`，按顺序追加非空段，每段前加 `"\n"`；禁止 A/B 各自再追加。

| 段 | 上限/来源 | 规则 |
|---|---|---|
| 旧 base（adLine + 摘要） | 旧函数 ≤1150；adLine≤512、摘要≤768 | 原样；超限仍由旧函数先裁摘要，不裁 adLine |
| 工程规划便签 | 旧函数使 base+card ≤1712 | 原样；只按旧规则裁便签 |
| 常驻指令 `directive` | `TASK_DIRECTIVE_MAX_CHARS = 600`（runtime-injection 导出） | 仅 ledger 启用/主代理；两版文案均须 ≤ 该常量；不做半截裁剪（构建器保证，超限测试红） |
| lore 提示 `loreHint` | `LORE_HINT_MAX_CHARS = 500` | 仅工程模式+可用；超 500 构建器应缩文案/省略可选句，测试保证；可空 |
| 停滞提醒 `reminder` | `TASK_REMINDER_MAX_CHARS = 240` | 固定文案；可达条件才追加；超限测试红（不半截截断） |
| 新总上限 | `INJECT_TOTAL_MAX_CHARS_V2_STANDARD = 1150 + 600 + 240 + 2 = 1992`；`INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING = 1712 + 600 + 500 + 240 + 3 = 3055` | 由常量派生；没有新段时输出与旧结果逐字相同（零回归）；新段缺席不占分隔符 |

**优先级说明**：由于新段预算为“旧上限 + 各自硬顶 + 分隔符”，旧摘要/便签不再被新段挤压；无需在新段之间互相裁。若运行时某可选段超过自己硬顶，组合器按 fail-safe 省略该段（并应有测试证明构建器不会产生超限），绝不切半截。新增上下文成本约 +600~+860 字符（标准/工程典型），由需求 N-A8 明示；否决“压指令到 300 字并牺牲摘要”或“只把旧上限改 1750 而漏 reminder/lore”。

---

## §3 方案（FR 单元）

### FR-A0 · 修线与预算底座（前置）

- 修改 `lib/index.mjs` 唯一 context registration：`required: true, interpolate: false`、`text: (context = {}) => render...`；以回调 agent 取 `sid/cwd/engineering``ledgerCfg/view/goal`。保留旧 `agentAtRegister` 仅作无参旧调用回退；无 agent/无 cwd/subagent 直接空串；cwd 用 `ledgerWsOf(agent)`（绝不用 `adHint` 的 `process.cwd()` 回落）。
- **固定新叶子模块**：`lib/runtime-injection.mjs`（唯一预算常量/旧上限、`composeRuntimeInjection`、`buildTaskDirective`；零本地依赖）；`lib/task-reminder.mjs`（tracker/reminderText/shouldRemind；零本地依赖）；`lib/lore-hint.mjs`（probe/buildLoreHint；仅 node:fs/path，可导入 runtime-injection 常量）。`lib/index.mjs` 只做接线，导入三叶子并 re-export 旧 `INJECT_TOTAL_MAX_CHARS`/`INJECT_TOTAL_MAX_CHARS_ENGINEERING` 保持旧导出面；叶子不得导入 `index.mjs`，避免循环。
- 旧 `assembleInjection`/`composeInjectionForMode` 保留并继续从 `lib/index.mjs` 导出；纯函数 agent 解析/组合单测可分别引用叶子模块。
- 新增 A3 所需的 `agent/pre-step` 监听与成功写回调放在本批或按 FR-A3 实现，但 A0 必须先修通 callback/options/base 输出，后续所有提示才可见。新增监听器与 options 纳入 `contract-baseline` 的 EXPECT 检查（防止静默断线）。

### FR-A1 · Host payload 增量（`lib/tool-tasks.mjs`）

`buildScopeView(scope)` 返回增加：

```js
statusCounts: { "待办": n, "已接手": n, "在做": n, "卡住": n, "完成": n, unknown: n },
progress: { done: number, total: number, percent: number }
```

- 从 `scoped` 行计算；`statusCounts` 的五个状态键 + `unknown` 全量之和 === 行数；`total = 五态之和 + unknown`；decision 行按自身五态计入；`done = statusCounts["完成"]`；`percent = total ? Math.round(done/total*100) : 0`（`total=0 ⇒ 0`）。
- 不改 `ledger`、`counts`、sections 旧字段；`mode=off` 提前返回路径不变；旧 payload 缺字段由客户端隐藏进度条。

### FR-A2 · 看板 UI（`lib/client.js`）

- `TasksTab` 增加：`expandedRowIds:Set`、`detailId:string|null`、`collapsedGroups:Set`、`activeFilter:string`（均默认值见 D-A3/A4；无 hooks 加在 `TasksBoardBody` 普通函数里）。轮询/重渲染保留，切 scope 重置，不写 storage。
- 顶部：紧凑 scope 切换 + 五态计数/分段进度（claimable 不显示进度条；未知状态用中性说明）；防漂移折叠一行；移除大环图主视觉并同批替换旧测试锁（`.tc-tasks-donut` 选择器/CSS/五段弧长腿等）。
- 列表：筛选 chips 八档；分组键 = host `sections[].key`（`decisions` / `blocked` / `active` / `done`），分组标题显示计数/状态色；仅 `done` 分组默认折叠、其余默认展开；筛选命中自动展开命中组；单行任务行头按钮展开；折叠行保留紧凑「接手」(claimable)；行内动作兄弟按钮；全部展开/收起可逆；空态区分。
- **UI 字段/层级细节（自需求 US-A1/A2 收编，供 eng_coder 直接引用）**：紧凑行显示 状态、优先级、编号、标题、短阻断原因（过长截断，悬停可看全文）；顶部显示 scope/五态计数/分段进度；防漂移区默认折叠为一行摘要、可展开；账本 rev/路径降为次级信息。其余交互细节以需求档 US-A1/A2 为准。
- 真实客户端渲染测试沿用既有 `node:vm` 加载真实 bundle 的 harness（不要退回源码正则），另做真实侧栏视觉验收。

### FR-A3 · 指令、提醒与工具接线（`lib/index.mjs` + 新 `lib/runtime-injection.mjs` / `lib/task-reminder.mjs` + `lib/tool-tasks.mjs`）

- 新叶子 `lib/task-reminder.mjs` 纯函数/小状态：`createTracker()`、`noteStep(state, {turn,step})`（连续相同 `(turn, step)` 只计一次、stale++、跨 turn 不清）、`noteCommitted(state)`（stale=0）、`shouldRemind({state, hasOpenTasks, ledgerOff, isMain, timelineVisible})`、`reminderText()` 固定串。导入仅 `node:`/相对路径，不出现被禁注册符号（T-15/ps7）。
- `lib/index.mjs`：`WeakMap<Agent, tracker>`；注册 `agent/pre-step`（global true，先 next 后记账，原样返回）；`agent/disposed` 清理；插件销毁清空；文本回调只读取当前 agent 的 tracker。`makeTaskTools({... onCommitted})`；在 4 个写工具成功分支调用；`task_list` 不调用。
- 常驻指令两版（Timeline 可见/不可见）由 `buildTaskDirective` 生成、上限取 D-A8 的 `TASK_DIRECTIVE_MAX_CHARS`，与 `ledger.mode` 和 agent 主代理状态绑定；提醒文案由 `task-reminder.mjs` 固定生成、上限取 D-A8 的 `TASK_REMINDER_MAX_CHARS`；不出现“一定存在未落账进展”的断言，改为“若…请记录；无变化无需空写”。
- Timeline 可见性探测：`tools.get("timeline_tasks", agent)` try/catch；不可见/抛错照常；绝不读私有数据。

### FR-A4 · 组合与预算（与 lore 共享）

唯一 context 的最终输出：`composeRuntimeInjection({ base, directive, loreHint, reminder })`。参数/上限见 D-A8；旧 base 由现有 `assembleInjection` + `composeInjectionForMode` 生成（保持旧语义）；`directive` 由 FR-A3 构建；`loreHint` 由 dsh-lore 设计 FR-B1 构建（仅工程模式+可用）；`reminder` 仅在 FR-A3 条件可达时非空。引擎按 `base + …` 追加，输出总长 ≤派生常量；测试覆盖全段最大输入（含工程模式）与新段缺席逐字旧输出。

---

## §4 机制伪代码

```js
// A0：唯一 context provider（示意）
text: (context = {}) => {
  const agent = context.agent ?? agentAtRegister;      // 回调优先；旧调用兼容
  const sid = agent?.session?.id;
  if (!sid) return "";
  if (agent.session.header?.origin === "subagent") return ""; // 主代理专属
  const ws = ledgerWsOf(agent);                        // 无/相对 cwd => null，绝不 process.cwd()
  if (!ws) return "";                                  // 无有效工作区 => 整条空串（含 anti-drift/便签）
  const engineering = engEffective(sessionState(sid), configDefaultEngineering);
  // 旧 base（保持原行为，读盘/异常 fail-open）
  const adLine = renderAntiDriftLine({ sessionId: sid, goal: goalViewOf(ctx, agent), ... });
  const view = ... readTasksView(ws) ...; const taskLine = ...; const planningCard = ...;
  const base = composeInjectionForMode(assembleInjection(adLine, taskLine), planningCard, engineering);
  // 新段
  const tools = ctx.get?.("tools");
  const ledgerOff = resolveLedgerConfig(effectiveGlobalConfig(config)).mode === "off";
  const timelineVisible = visibleTool(tools, "timeline_tasks", agent);
  const directive = ledgerOff ? "" : buildTaskDirective({ timelineVisible });
  const loreHint = engineering ? loreHintFor({ tools, agent, ws }) : "";
  const reminder = shouldRemindFor({ trackerOf(agent), view, ledgerOff, timelineVisible }) ? reminderText() : "";
  return composeRuntimeInjection({ base, directive, loreHint, reminder });
}

// A3：pre-step 与写成功（next 必须在 try 外）
ctx.on("agent/pre-step", async (payload, next) => {
  const decision = await next();                       // 下游异常原样传播
  try {
    if (payload.agent && payload.agent.session.header?.origin !== "subagent"
        && !payload.signal?.aborted && decision?.kind === "enter") {
      const tr = trackerOf(payload.agent);
      if (tr.lastTurn !== payload.turn || tr.lastStep !== payload.step) {
        tr.lastTurn = payload.turn; tr.lastStep = payload.step; tr.stale += 1;
      }
    }
  } catch { /* 仅吞自己的记账异常 */ }
  return decision;                                     // 同一对象、不改消息
}, { global: true });

// tool-tasks：写成功才通知（示意，仅 r.ok===true）
const r = applyTask...(...);
if (r?.ok === true) { try { deps.onCommitted?.(exec?.agent, "task_add", r.rev) } catch { /* 不影响返回 */ } }
return writeResultText(...);

// A8 组合器（示意；旧 base/card 不在本函数内裁）
export function composeRuntimeInjection({ base, directive = "", loreHint = "", reminder = "" } = {}) {
  let out = typeof base === "string" ? base : "";
  for (const seg of [directive, loreHint, reminder]) {
    if (typeof seg !== "string" || seg === "") continue;
    out = out === "" ? seg : out + "\n" + seg;
  }
  return out; // 各段由构建器保证 ≤ 各自 MAX；测试锁上限
}
```

**前置/后置条件**：A0 text 无有效主代理→空串；只使用传入 agent 的 sid/cwd/状态；不抛（各段 catch fail-open）。pre-step 对下游 decision 必须同一引用；只记录已接受步；不应导致比无监听器更多的异常。写回调只在 `r.ok===true` 且不影响工具返回；组合器同入参确定性输出，旧段总长保持旧上限，新段缺席不产生分隔符。

---

## §5 状态与 schema

| 状态 | 位置 | 谁写 | 谁读 | 生命周期 |
|---|---|---|---|---|
| `statusCounts`（五态+unknown）、`progress` | GET /tasks 响应派生字段（不落盘） | host `buildScopeView` | client `TasksBoardBody` | 每次请求派生 |
| `tracker {lastTurn,lastStep,stale}` | 进程内 `WeakMap<Agent,…>` | `agent/pre-step` / 写成功回调 | 唯一 context provider | 插件进程；agent 销毁/WeakMap 回收；不持久化 |
| `expandedRowIds / detailId / activeFilter / collapsedGroups` | `TasksTab` 内存 state | 用户交互（scope 切换重置；刷新保留） | `TasksBoardBody` | 组件挂载期间；不写 storage |
| `tasks.json` | 既有工作区文件 | 既有五工具/写门（新增 `onCommitted` 只观察，不改数据） | 既有读函数 | 不变（零 schema 变更） |
| agent context 输入 | 宿主每次 `text(context)` | DSH 平台 `assembleContextFor(agent)` | 唯一 context | 每次求值；桥接兼容无参回退 |

---

## §6 防偏离与测试

### V-A0（必须先失败后通过）

- 回调 `text({agent})` 对 agent A/B 各自输出（A 的任务/模式/目标不串 B）；`text({})` 返回空串；worker 返回空串；**有 agent 但 cwd 缺失/相对/非绝对 ⇒ 整条空串（含 anti-drift 与工程便签）**；无参旧调用在夹具 `agentAtRegister` 下仍兼容；标题/check 含 `{{not-a-var}}` 时经 `interpolate:false` 不抛。
- **注入侧旧测试锁（有意同批更新，不得删除）**：`test/anti-drift.test.mjs` 的（a）`eng52.length <= 1712` 字面量断言（约 as-of :1063）→ 改为从 D-A8 导出常量派生并覆盖含新段的两模式；（b）上下文后 700 字符窗口内出现 `renderAntiDriftLine` 的结构腿（约 :981）→ 保证接线 helper 仍在该窗口内，或改为等价的结构/纯函数绑定断言；（c）`eng52.startsWith(std52)` 与 `tail52.startsWith("\n[规划] 当前：")` 顺序断言（约 :1054-1065）→ 按新组合顺序/分段语义更新（旧 base/card 仍原样，新段按 D-A8 追加）；（d）零参 `captured[0].text()`（约 :1052）→ 主用例传 `{{agent}}`，无参旧调用兼容另列夹具。
- 注册选项测试断言 `required === true`、`interpolate === false`；既有 `systemPrompt.context` 调用仍恰 1 处；新增 `agent/pre-step` 监听唯一（EXPECT 表）；无新增工具/section/context/inject/依赖。
- 旧 `assembleInjection`/`composeInjectionForMode` 纯函数断言不改（回归）；新增 `composeRuntimeInjection` 断言：新段缺席输出逐字等于旧结果；全段最大输入 ≤ D-A8 派生总上限（由 runtime-injection 导出常量读取，不写死数字）；段顺序/分隔符/超段 fail-safe。
- 提醒：纯函数测试不设额外依赖，纯函数测试 + 夹具/事件模拟：23 不提醒/24 提醒；同 (turn,step) 重试不重复；跨 turn stale 不清；成功写回调清零；写门拒写（`r.ok=false`）不调用回调/不清零；`task_list` 不清零；worker/off/无未完成项/Timeline 可见不提醒；`next()` 只调一次且返回同一对象；`next()` 抛错原样传播；`noteStep` 抛错不影响返回。
- UI 真实渲染：默认紧凑；点行头仅该行展开 check/归属/动作；待接手紧凑行有接手；完成组默认折叠、「完成」筛选自动展开命中；八档筛选集合/重叠语义；scope 切换重置、轮询保留；空态两种；`aria-expanded`；旧载荷缺字段隐藏进度条不崩溃；无 storage 写入；旧环图/默认展开/选择器/CSS 锁按新决定有意更新（写进测试注释并在设计登记，不是绕过）。
- 工具回调：四个写工具成功（`r.ok===true`）才调用 `onCommitted`；拒写/无 cwd/非法键/状态机拒绝不调用；回调抛错不影响工具结果；`task_list` 不调用。
- 文档 lifecycle：新增测试档或顶层 `test()` 改变计数时，同批更新 `docs/test-lifecycle.md`、`test/guard-e.test.mjs` T-E19 清单与相关计数声明，并跑三条文档闸；不新增未登记测试档；新叶子 `lib/runtime-injection.mjs` / `lib/task-reminder.mjs` / `lib/lore-hint.mjs` 满足 T-15/ps7 静态面（无注册/投影/todo 符号，导入仅 node: 与相对路径；lore-hint 可从 runtime-injection 取常量，不得环）。

---

## §7 边界

- 空/畸形 `tasks.json`、无 cwd、无 agent、无 `systemPrompt` 面、关闭 optional runtime context：按 fail-open/空串；**无 cwd 整条空串（含 anti-drift/工程便签）**；`required:true` 使唯一 context 在可选 runtime context 关闭时仍保留；其他静态纪律 section 行为不变。
- 并行/轮询/快速切 scope：前端仅内存状态；host 每次只读；无新写点。
- 长时间无写：达到阈值保持固定提醒文本（DSH 相同快照去重；不因每步求值重复追加消息）；重置后消失；不强制空写。
- 宿主升级：若 `agent/pre-step` 形状/传播变化，监听器只读已知字段并 fail-open；`context.agent` 是公开扩展点；真机探针在 t-39 验证。
- 子代理：不渲染/不计数/不提醒，但仍可调用任务工具；主代理与 worker 互不污染。
- 与 Timeline 同会话：Timeline 可见时切换分工句并暂停本插件提醒；探测异常按不可见照常；不改 Timeline 行为。
- 预算上限增加是有意的上下文成本（具体上限/增量见 D-A8）；若用户不接受，再单独裁减指令/减少摘要预算，不能悄悄丢免责声明。

---

## §8 受影响的旧决定与实施顺序

- **有意取代的旧 UI 决定**：看板不再默认整行展开、大环图不再作为主视觉（旧 T-33/④-a/④-b/选择器/CSS 锁按需求改写）。
- **有意修订的旧文档口径**：上下文“无 agent 字段”结论订正；预算不再固定 1150/1712 作为新总限；提醒不再用 `agent/request`、不再每 turn 清零；旧模型字段/行号仅 as-of 参考。
- **顺序**：A0（修线/预算）→ A3（指令+提醒，可见可验）→ A1（payload）→ A2（UI）→ B1/B2（lore 纯函数+注入）→ 收口（全量+三闸+真机 t-39）。A3 先于 A1/A2 是为了尽早验证“注入真的活”；A1/A2 不依赖新事件，可并行但按批交付。会诊中建议的“探针批”纳入 A0 的单元夹具，真机部分需用户决定重启时机后在 t-39 执行。
- **注入侧旧锁更新**：见 §6 V-A0 第 2 条（`test/anti-drift.test.mjs` 的 1712 字面量、700 字符窗口、`startsWith(std52)/tail52`、零参 `text()`）；UI 旧锁见 §6 V-A0 的 UI 真实渲染段。所有旧锁是**有意更新**，不得删除或保留假行为。

---

## §9 受影响文件清单（汇总）

- **修改**：`lib/index.mjs`（唯一 context 回调/选项/预算接线、`agent/pre-step` 与 onCommitted 接线、re-export 旧常量）；`lib/tool-tasks.mjs`（scope view `statusCounts/progress` 增量；`makeTaskTools` 可选 `onCommitted` 仅在 `r.ok===true` 后触发）；`lib/client.js`（TasksTab/TasksBoardBody/TaskRow UI 状态机、筛选/折叠/单行展开、紧凑接手、空态/旧载荷降级）。
- **新增叶子**：`lib/runtime-injection.mjs`（旧/新预算常量唯一源、`composeRuntimeInjection`、`buildTaskDirective`；零本地依赖）；`lib/task-reminder.mjs`（tracker 状态机、固定提醒文案、`shouldRemind`）；`lib/lore-hint.mjs`（作用域逐工具探测、能力组提示构建；仅 node:fs/path + 可取 runtime-injection 常量）。
- **不改（契约面）**：`lib/tasks.mjs` 的存储/schema/写门；`lib/planning-card.mjs`、`lib/readonly-tools.mjs`、`lib/consult-ro-restrict.mjs`、`lib/prompts/engineering.md`；`package.json`/`cordis.patch.yml`/`inject`/工具注册面/唯一 context 调用点数不变。
- **测试**（优先既有档，新增档/顶层用例须同步生命周期三处）：`test/tasks.test.mjs`（payload/回调/提醒/UI 真实渲染/工具 onCommitted/旧锁有意更新）；`test/anti-drift.test.mjs`（回调 options/旧注入锁按 §6 V-A0 更新）；`test/contract-baseline.test.mjs` 与可能 `lib/contract-baseline.mjs`（新监听器/选项 EXPECT 登记）；如新增测试档：`docs/test-lifecycle.md`、`test/guard-e.test.mjs` T-E19 清单与 `AGENTS.md` §五档数同批更新。
- **文档**：四份 2026-12-16 需求/设计档、`docs/consult-minutes/2026-12-16-consult-262-minutes.md`（已写裁定层）、`docs/README.md`（状态/主题更新）；发版时另按 t-38 更新 README/CHANGELOG/版本，不在本实现批内。
- **明确不改**：`.lore/` 生成物、`docs/consult-minutes/` 其他会话文件、其他会话的未跟踪文档；不新增依赖；不创建新工具/context/section。
