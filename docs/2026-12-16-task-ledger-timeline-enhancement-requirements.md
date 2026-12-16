# 2026-12-16 需求：任务台账看板借鉴时间线 + 提示词/提醒增强

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：2026-12-16 用户确认；按会诊 #262 与设计评审 PASS 的 10 条建议修订（v2.1），设计与本档同步；2026-12-16 用户批准实施，同日在当前工作树完成实现并通过定向/全量测试与文档三闸（真机验收见交接说明 t-39）。
> **关联**：设计见 [task-ledger-timeline-enhancement-design.md](2026-12-16-task-ledger-timeline-enhancement-design.md)；会诊纪要见 [consult #262](consult-minutes/2026-12-16-consult-262-minutes.md)。
> **触发**：用户截图显示任务台账侧栏信息层级过平；模型常忘记维护 `task_list`，而时间线的模型提示更强。

---

## 一、背景与问题

### 1.1 用户现象

- 时间线侧栏顶部紧凑展示当前树/进度/计数，下面才有筛选、折叠与单行任务；任务台账侧栏则先渲染防漂移多行、账本信息、范围切换和 432 总任务环图，每条任务默认展开全部验收标准、归属与动作。
- 模型经常不调用 `task_*`：标准模式只有工具描述软引导与摘要，缺少常驻动作指令；工程模式的台账纪律只在 `lib/prompts/engineering.md`；没有停滞提醒。

### 1.2 根因（本仓读码 + 会诊 #262 核实）

- `lib/client.js` 的 `TasksBoardBody` 把防漂移块、meta、scope 切换与大环图都放在任务列表前；`TaskRow` 默认展开；没有逐行展开状态与分组折叠。
- `lib/index.mjs` 唯一的 `systemPrompt.context` 在注册时用 `ctx.get("agent")` 捕获 agent，取不到 `sid` 就返回空串。DSH 0.3.0-rc.2 的 `AssembleContext` 实际把当前 agent 传给 `text(context)`（官方 Timeline 的 context 也这样用），注册期服务 `agent` 并非可靠事实源。现有测试的假 ctx 让 `ctx.get("agent")` 返回夹具，掩盖了该风险。
- 现有唯一 context 注册未设 `required: true` 与 `interpolate: false`：前者会让部署关闭可选 runtime context 时“常驻”消失；后者可避免任务标题/check 中的 `{{...}}` 触发提示变量插值异常。
- `agent/request` 在 0.3.0-rc.2 已 `deprecated`（明确不要新增监听器）；且“新 turn 清零”会让 24 步提醒几乎只在单回合长任务中生效。`tools/result` 的 `isError:false` 不能代表任务写入成功：写门拒写仍返回普通字符串。
- 现有预算（as-of 2026-12-16 现状读数）：标准模式注入合计硬顶 1150 字符，工程模式 1712 字符；直接把 600 字指令、500 字 lore 提示与提醒追加进去会挤占摘要/便签或超限。A、B 两批若各自向同一个函数追加，参数顺序和裁剪优先级必冲突。新预算数字以设计 D-A8 为唯一权威。

### 1.3 明确保留的约束

- 工作区 `.thincoder/tasks.json` 是跨会话唯一事实源；五态状态机、严格写门、`rev`/证据、`task_claim` 语义不改。
- 时间线是会话级持久化视图，不与其做数据同步；不读其私有存储、不调用其服务、不改其 `todo_write` 屏蔽。
- 注册面不变：仍只有唯一一条 `systemPrompt.context`（恰 1 处），不新增工具、section 或 context；不增加依赖。

---

## 二、目标与非目标

### 目标

1. 恢复并加固既有唯一 context 注入（A0）：使用回调参数里的当前 agent，按该 agent 自己的工作区、模式、提醒状态渲染；显式预算合并。
2. 看板改为「紧凑总览 → 筛选/折叠 → 单行任务 → 点开详情」；进度/计数由 host 从同一读面派生。
3. 常驻动作指令 + 24 步停滞提醒真正生效：主代理跨 turn 持续计数，只有确认成功的任务写入才重置；与时间线按公开工具可见性分工。
4. dsh-lore 仅作工程模式可选只读线索：工具可见 ∧ 对应产物存在; 无依赖、fail-open、无门禁；提示明确图谱是静态导入图初筛，可能过期/不完整。

### 非目标

- 不做时间线数据同步、导入导出、iframe 嵌入；不换 `tasks.json` 存储。
- 不新增任务 schema 字段、不新增工具、不新增依赖/服务要求；不改 `todo_write` 拦截。
- 不自动调用 lore 工具、不解析 `map.json` 内容、不根据 lore 图自动决策或阻止流程。
- 不要求所有仓库都初始化 lore/wiki；不依赖本仓未入库的 `.lore` 作为自动化测试夹具。
- 不改 dsh-lore 上游 extractor；不把 `.lore` 生成物加入版本控制（见 t-37 决策）。

---

## 三、功能需求

### US-A0 · 先修复并锁定注入接线（A0，前置）

- `text` 改为回调，以参数中的 `context.agent` 为事实源（只对无参旧调用/旧宿主保留 `agentAtRegister` 回退）；无 agent、非主代理（`session.header.origin === "subagent"`）或无有效工作区时不输出。**无有效工作区（含无 cwd/相对 cwd）时整条注入为空串——包括 anti-drift 行与工程规划便签**（主代理无 cwd 罕见；这是 v2 确认的行为，若需保留会话级段落须另议）。
- 注册项设置 `required: true`、`interpolate: false`（与官方 Timeline 一致）；任务文本中含 `{{...}}` 不得导致渲染异常。
- A/B 两个 agent 不得串工作区、串摘要、串提醒；不得在 `text` 回调内累计/重置计数。
- 旧 `assembleInjection` / `composeInjectionForMode` 纯函数语义保留；新增分段由同一合并出口装配。

### US-A1 · 顶部总览紧凑可读

- 顶部显示作用域切换、五态计数与分段进度条；大环图不再作为主视觉（由本需求有意取代旧界面决定）。
- 总览进度始终按当前作用域全量数据计算，筛选只过滤列表，不改总览；「待接手」作用域不显示完成进度条（其集合只含未完成项），只显示分布/计数。
- 防漂移区默认折叠为一行摘要，可展开；账本 rev/路径降为次级信息。

### US-A2 · 单行任务、渐进展开与关键动作可达

- 默认任务行为紧凑单行（状态、优先级、编号、标题、短阻断原因）；点行头按钮单独展开该行的验收标准/归属/动作；详情由独立 `detailId` 控制，不与 `expandedRowIds` 混淆。
- 「待接手」作用域的紧凑行仍直接显示紧凑「接手」按钮，不能因默认折叠把主操作藏掉；行头是独立 `button` 带 `aria-expanded`，行内动作是兄弟按钮，不嵌套按钮。
- 已完成分组默认折叠但计数常显；点「完成」筛选时自动展开有命中的分组；保留「全部展开/全部收起」：**全部展开**打开所有分组和行但不主动打开详情；**全部收起**收起所有行/分组并同时关闭已打开的详情（不会打开新详情）。

### US-A3 · 分组、筛选与折叠

- 状态筛选 chips：全部 / 未完成 / 待决策 / 待办 / 已接手 / 在做 / 卡住 / 完成（「待决策」是跨状态属性，可与五态重叠；其余为状态筛选）。
- 保留本会话 / 待接手 / 全部三个 scope；切换 scope 时重置 filter、expandedRowIds、detailId、collapsedGroups；15s 轮询刷新保留这些内存状态，不写任何 storage。
- 区分「账本无任务（host emptyState）」与「当前筛选无匹配」。

### US-A4 · 真实的状态计数与进度来源

- host `buildScopeView` 由同一 `readTasksView` 行数据派生 `statusCounts`（五态 + `unknown`）与 `progress`（`done/total/percent`）；决策项按自身五态计入，不另算一套。
- `total` = 五态 + unknown 的总行数；`done` = `statusCounts["完成"]`；`percent = total ? Math.round(done/total*100) : 0`；`sum(statusCounts)==view.count`。
- 不把合并口径 `counts.doing`（已接手 + 在做）当单独状态。旧载荷缺 `statusCounts/progress` 或字段非法时隐藏进度条、保留列表与文本计数，不把缺失当 0、不在前端重算。

### US-A5 · 常驻模型台账动作指令（含 Timeline 分工）

- 仅 `ledger.mode !== "off"`、主代理时输出；工程模式与标准模式都可见。
- 无 Timeline 可见时：开工先 `task_list`/查旧账；需要时用 `task_add` 带具体 `check`（用户裁决用 `kind=decision`）；检查点用 `task_update`/`task_done` 记录；完成答复前核对；明确 `tasks.json` 是跨会话持久账本。
- 检测到 `tools.get("timeline_tasks", agent)` 可见时，改为分工句：Timeline 管本轮/会话执行计划与细步骤；`tasks.json` 管跨会话持久事实、决策、阻塞、证据、交接；不要为每个 Timeline 叶子重复建 task；只在持久事实变化/交付收口时更新本台账。只读公开工具表，失败按不可见处理；不读 Timeline 私有状态。

### US-A6 · 24 步停滞提醒（跨 turn、确认写入才重置）

- 用非弃用的 `agent/pre-step` 统计主代理**已接受**的模型步（`await next()` 在 try 外，原样返回 decision；异常只包自己的记账逻辑，绝不吞下游异常、不改 messages）。
- 同一 `(turn, step)` 重试只计一次；跨 turn 不清零（`stale` 持续累计）；只在确认成功的 `task_add/task_update/task_done/task_claim` 后清零（由 `makeTaskTools` 的写成功回调 `r.ok===true` 通知；不看 `tools/result.isError`、不嗅文案）；拒写、`task_list` 成功都不清零。
- 达到阈值 24 且仍有未完成项时，在既有每步注入追加固定文案（不含计数、不随 stale 数值变化；DSH 对相同快照去重，不产生每步重复消息）。**未完成项的派生式**：`hasOpenTasks = Array.isArray(view.tasks) && view.tasks.some(t => t.status !== "完成")`（含 decision 行；畸形 view.tasks=[] ⇒ false）；没有未完成项、主代理不满足、`ledger.mode=off` 不提醒；子代理不计数、不提醒。
- Timeline 工具当前可见时，本插件的 24 步提醒暂停（由 Timeline 自身维护提示负责节奏），避免两条提醒互相催；探测失败/不可见则照常提醒。
- 状态只存在进程内按实际 Agent 键控的 `WeakMap`；不落盘、不跨会话共享。阈值固定 24，首版不新增配置项。

### US-A7 · 与 Timeline 共存

- 不修改、不读取、不依赖 Timeline 私有存储；不改变其 `todo_write` 屏蔽或 UI。
- 分工文案与提醒暂停是唯一联动；工具可见性探测异常一律按不可见处理，不影响本插件自身功能。

---

## 四、非功能需求

- **N-A1 单一事实源**：看板与 payload 仍只从 `readTasksView` 派生；新增字段由 host 计算。
- **N-A2 兼容旧数据**：旧 `tasks.json` 与旧 payload 正常读写/渲染；缺新字段隐藏分段条而不崩溃。
- **N-A3 注册面不扩**：不新增工具/ section / context；仍恰 1 处 `systemPrompt.context`；不改 `inject`/依赖；新增 `agent/pre-step` 监听需纳入契约基线 EXPECT 并保持唯一。
- **N-A4 零新持久化**：提醒状态、筛选/折叠/展开状态只在内存（`WeakMap`/React state）；不写 `tasks.json`/localStorage/sessionStorage。
- **N-A5 fail-open 与事件安全**：探测/渲染/记账异常不阻断请求；`pre-step` 的 `next()` 异常必须原样传播；不修改宿主 decision 或消息。
- **N-A6 可访问与性能**：行头用真实 button + `aria-expanded`；不只靠颜色传状态；默认折叠减少 DOM；刷新不丢内存状态。
- **N-A7 可测**：A0 用回调入参夹具（A/B/subagent/无 agent）和真实客户端 `node:vm` 渲染断言；旧 locks 按新决定有意更新；新增测试档或顶层用例须同步生命周期登记。
- **N-A8 显式预算**：旧 `assembleInjection`/`composeInjectionForMode` 语义保留；新分段由显式合并函数追加（不裁旧摘要/便签/adLine；不存在的段不占位置）；上限由常量派生并测试。**预算上限与总限的唯一权威为设计 D-A8**（本档不复述具体数字，避免单点修订漂移）。

---

## 五、明确不做

- 不做时间线数据同步/嵌入/私有服务调用；不改写其记录。
- 不新增任务工具、状态机字段或持久化提醒计数；不自动调用模型或 lore。
- 不自动重试/掩盖下游异常；不强制模型空写台账。
- 不修 dsh-lore 上游 .mjs extractor；不把 .lore 生成物提交进仓。
- 不修改插件版本号/CHANGELOG/发布流程（实施验收通过后按 t-38 单独执行）。

---

## 六、验收方向

- **AC-A0**：回调 `text({agent})` 对 A/B 两 agent 输出各自摘要/模式；`text({})` 空、worker 空、**有 agent 无 cwd/相对 cwd 整条空串（含 anti-drift/便签）**、无 `{{x}}` 插值异常；注册选项含 `required:true`、`interpolate:false`；旧纯函数测试保留；现有 context 计数仍恰 1。
- **AC-A1/A2**：真实客户端渲染：默认只显示单行；点行头仅该行展开 check/归属/动作；待接手紧凑行有「接手」；完成组默认折叠且「完成」筛选展开命中；全部展开/收起可逆；无 storage 写入。
- **AC-A3/A4**：状态与待决策筛选矩阵命中正确集合；scope 切换重置、轮询保留；空筛选文案独立；`statusCounts` 含 unknown 且与行复算相等；已接手不并入在做；claimable 不显示假 0% 进度；旧 payload 隐藏分段条不崩溃。
- **AC-A5**：主代理标准/工程注入均出现常驻指令；Timeline 可见时出现分工句；`ledger.mode=off` 时指令/摘要/提醒不出现；无新 context/section/tool。
- **AC-A6**：`agent/pre-step` 同 (turn,step) 去重、跨 turn 继续累计、23 不提醒/24 提醒、拒写不清零、成功写清零、无未完成/off/worker/Timeline 可见不提醒；`next()` 抛错原样传播、返回同一 decision；提醒文案固定且总长 ≤ 新上限。
- **AC-A7**：Timeline 存在/不可见/探测抛错及禁用场景不影响台账读写与既有时间线行为；无私有接口调用。
- **AC-A8**：定向测试 + 全量测试 + 文档三闸全绿；旧 UI/预算锁按新决定更新并有变异负控；未在真机验证的项（重启后）如实登记给 t-39。
