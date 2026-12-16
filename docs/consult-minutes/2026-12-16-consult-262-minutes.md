# 会诊纪要 —— consult #262（原始层，机制落盘）

- 日期：2026-12-16
- 会诊 id：262
- 模型：deepseek-official:deepseek-flash, zai-codingplan-v2:glm-5.3, fangzhou-codeplan:kimi-k3.1-pro, minimax-cn:MiniMax-M4
- 平台 job：consult-e2212b2a928d4e77
- 结果：4/4 交付（其中 4 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：true
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #262 finished — 4 of 4 replied (0 failed)]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #262 finished — 4 of 4 replied (0 failed)]
effective: 4 of 4 (0 failed · 0 without content)
权限面如实（批 67/68 真机读数）：**只读是工具面级收窄，不是沙箱级保证**——会诊子会话的模型可见工具面 **118 → 37**（只读预设的 restriction 生效：写盘 / 执行 / 终端 / 再委派 / 改宿主状态 / 桌面控制 **102 名全挡**（名单 103 条，`cua_run_code` 经配置绕过出域）；`read` / `glob` / `grep` / web 等读侧保留）；CUA 的 `cua_run_code` 属 agent 作用域注入、名单遮不住，本机已用 profile 配置绕过（全局 raw `cua` 被同一名单遮蔽）⇒ 子会话一个 CUA 工具都看不到。**证据**：探针读子会话 `request/header` 做双向判据（⊆ 名单零泄漏 · ⊇ read/glob/grep 在场）+ 行为夹具未变。**残余**：子会话沙箱仍为 `danger-full-access`（平台未给子会话文件策略）⇒ 隔离只能靠工具面，不能靠沙箱。
models: deepseek-official:deepseek-flash, zai-codingplan-v2:glm-5.3, fangzhou-codeplan:kimi-k3.1-pro, minimax-cn:MiniMax-M4
job: consult-e2212b2a928d4e77
minutes: docs/consult-minutes/2026-12-16-consult-262-minutes.md
requiresReport: true

--- replies (raw, unjudged — verify with your own tools) ---

[1] deepseek-official:deepseek-flash — ok
## 三句话结论

1. **方向可行，但四份初稿现在不能直接开工**：有四处会直接失效或算不平的硬伤——注入闭包在 DSH 0.3.0-rc.2 取不到当前 agent、拒写会被当成成功重置提醒、新增提示装不进现有预算、新监听器用了已弃用事件。
2. **建议把“修好既有注入接线”列为 A0，再按 A1 载荷 → A2 UI → A3 提醒 → B lore 实施**；A、B 不能各自往同一个注入函数里“再追加一段”，必须共用一次预算合并。
3. **UI 改版本身合理，但会推翻几条旧测试锁；Timeline 共存需要条件化分工，而不是只加一句“它是会话级的”；lore 探测应使用回调里的当前 agent，并对自动寻仓、部分工具可见和上游自动重建写盘如实设边界。**

以下 DSH 证据来自本机 `app.asar` 内的 **0.3.0-rc.2** 源码；本仓证据为当前工作树。本次只读，未改文件、未跑测试。

---

## 一、必须先处理的硬伤

### P0-1　现有 `systemPrompt.context` 闭包在 rc.2 很可能整条都是空输出

这是最大问题：不仅新指令和提醒失效，初稿引以为基础的摘要、anti-drift 行、规划便签也可能都从未在真机出现。

- rc.2 的实际契约是：`systemPrompt.context.text` 每次拿到**本次装配的 context**；`AssembleContext` 被 `dsh-agent` 增补了 `agent?: Agent`，装配时由 `assembleContextFor(agent, signal)` 填入 `{ agent, session, scope, signal }`。见 `@deepseek-ai/dsh-system-prompt/src/index.ts:114-125,445-450`、`@deepseek-ai/dsh-agent/src/runtime-types.ts:18-24`、`@deepseek-ai/dsh-agent/src/dispatch.ts:174-175`。
- 本仓却在**注册时**取 `const agentAtRegister = ctx.get?.("agent")`，然后闭包只认它；取不到 `sidAtRegister` 直接返回 `""`（`lib/index.mjs:2415-2421`）。rc.2 的 `dsh-agent` 暴露的是 `agents` 注册表，`ctx.get("agent")` 查的是 Cordis 服务表；我扫描了安装包内官方 `.ts/.js` 共 4124 个候选文件，未找到提供名为 `agent` 服务的代码。干净 profile 下该值应为 `undefined`。
- 现有测试恰好掩盖了它：`test/anti-drift.test.mjs:1041-1052` 的假 ctx 主动让 `get("agent")` 返回夹具 agent，并且无参调用 `text()`；所以测试全绿并不能证明真实装配可用。

**替代方案（A0，必须先做）**

1. 唯一 context 改为从前向后取的 `text: ({ agent, signal } = {}) => ...`，不再以 `agentAtRegister` 为事实源；cwd 从 `agent.session.header.cwd` 取。
2. 所有新增的台账指令、提醒、lore 提示都先判断“有真实 agent、非 subagent（`session.header.origin === 'subagent'` 已由 Timeline 的 `delegation.ts:14-16` 证实）、属本次模式”，再读该 agent 自己的状态与工作区。
3. 明确既有 anti-drift 对子代理是否也应生效；不能靠“顺手换参数”导致主代理的摘要漏给子代理，或反之。
4. 补测试：同一 provider 分别拿 agent A、agent B、subagent、无 agent 调用，断言 A/B 不串 cwd、不串摘要、不串提醒；测试一律走回调入参，不再造 `ctx.get("agent")`。

建议同时把注册项设为 `required: true, interpolate: false`，与 Timeline 的 `guidance.ts:49-53`、`reminders.ts:79-84` 同款：

- 不加 `required`：部署关闭可选 runtime context 时，所谓“常驻”直接消失；
- 不加 `interpolate:false`：任务标题、check、why 是模型/用户可控文本，一旦含 `{{未知变量}}`，DSH 渲染会抛 unknown prompt variable（`dsh-system-prompt/src/index.ts:395-401`）。这是一个现成风险，借本次改注入时应一并堵住。

### P0-2　`tools/result` 的 `isError:false` 不等于“写入成功”

初稿说“成功且非 error 的 task_* 重置”。但本仓所有写门拒写都返回**普通字符串**：

- `task_add/task_update/task_done/task_claim` 返回 `writeResultText(...)`，失败时是 `task_add 拒写（没有写入任何内容）…`（`lib/tool-tasks.mjs:527-547,600-656`）；无工作区、非法键也返回普通提示。
- rc.2 中工具正常返回字符串就是 `ToolExecutionSuccess { isError:false }`；只有抛错/失败才是 `isError:true`（`dsh-tools/src/contracts.ts:194-197,445-470`）。`tools/result` 是结果观察事件（`dsh-tools/src/events.ts:42-49`）。

**后果**：模型连续调用非法 `task_update`、重复 `task_claim` 或其他被拒操作时，每次 `isError:false` 都把 `stale` 清零，提醒永远不会触发——正好绕过本次要解决的问题。

**替代方案**：不要嗅文案，也不要只用 `isError`。在 `makeTaskTools` 的写成功分支里显式调用注入的 `onCommitted(toolName, r, agent)`（仅当 `r.ok===true`）；或在工具适配层拿到同一结构化成功信号。`tools/result` 可留作日志/观测，但不能作为重置依据。测试必须包含“真实执行一次被拒的 task_update → tracker 不清零”，纯函数 `noteTaskToolResult({isError:false})` 不够。

### P0-3　600 字指令 + 500 字 lore + 提醒装不进现有预算，两批设计还会互相撞

当前硬上限：

- 标准模式总长 `≤1150`，anti-drift 行最多 512（`lib/index.mjs:175,192-221`）；
- 工程模式总长 `≤1712`，规划便签最多 1200（`lib/index.mjs:236,302-330`）。

算数就很清楚：1150 − 512 − 分隔符只剩约 637 字符，加一段 600 字指令后摘要几乎没位置；1712 里还要保留最多 1200 字便签，更不可能再塞 600 字指令、500 字 lore 和提醒。初稿的“保持原预算、只裁提醒、摘要优先、便签优先”互相矛盾。

而且 A、B 都只写“给 `composeInjectionForMode` 增加一个可选段”（FR-A4、FR-B2）。若各自实现，参数顺序、截断优先级、总限会冲突。

**替代方案：一个合并函数、一张显式预算表。** 建议优先级从硬到软：

| 段 | 策略 |
|---|---|
| anti-drift 行 | 原样保留，永不裁 |
| 台账常驻指令 | 设计时压到固定上限（建议比 600 更短），启用台账时永不裁 |
| 既有任务摘要 | 用剩余预算，沿用按行截断 |
| 工程规划便签 | 沿用“先丢可选行”的既有策略，但额度显式计入新总限 |
| lore 提示 | 可选，有界；预算不足时先整段丢 |
| 停滞提醒 | 可选，有界；不足时丢/单行截断 |

新的标准/工程总上限应由各段真实上限相加得出并写进常量与测试；代价是每个发生变化的 runtime-context 快照会变长，需要确认可接受。若不愿扩大上下文，就必须把固定指令压到约 300 字以内并接受摘要少显示几行，不能两者都承诺。

### P0-4　不要新注册 `agent/request`；且“新 turn 清零”会让提醒基本失效

- rc.2 的 `agent/request` 文档明确标了 **`@deprecated`，并写明现有监听器保留、不要新增监听器**；它也不能改消息（`@deepseek-ai/dsh-agent/src/runtime-types.ts:352-374`）。Timeline 是旧监听器，不是可照抄的新增范例。
- 新 turn 就 `stale=0`（D-A6）意味着：**只有单个用户回合内连续跑满 24 个模型请求才会提醒**。绝大多数任务每回合十几步就结束，模型跨回合持续忘记台账却永远不提醒，这与“工作区跨会话持久账本、模型经常忘记维护”的初衷相反。

**替代方案**

- 用非弃用的 `agent/pre-step`（`runtime-types.ts:329-351`）：`const d = await next()` 原样返回；仅在 `d.kind === 'enter'` 且未 abort 时，按 `(turn, step)` 去重计数。该事件在真正请求前、且在每次模型请求的 `refreshContext` 之前，故本步就能在 runtime-context 里看到新计数。
- `stale` 只在**确认成功的任务写入**、agent 销毁、插件销毁或确认无未完成任务时清零；**不要因 turn 切换清零**。若产品坚持按回合重置，则必须在需求中承认它只检测“单回合内停滞”，不能作为跨回合防遗忘。
- 捕获范围只包自己的记账逻辑，**绝不能连 `await next()` 的异常一起吞**；返回原 decision，不 inject/steer、不改 messages。
- 状态用 `WeakMap<Agent,{turn,step,stale}>`，键必须同时来自事件 payload 与 context 回调里的**同一个实际 agent**；只给主代理建状态，subagent 不建、不读、不重置他人。
- 关于“每步重复”：上下文提供者确实每步会被求值，但 DSH 只在渲染出的快照内容变化时才追加新的 `<system-reminder>` 快照（`dsh-agent-loop/src/runtime-context.ts` 的 `project()`）。提醒文案不变时不会每步刷一条，模型仍能在当前 runtime-context 中看到它；不需要另造 cooldown 或手动注入消息。文档应把“每步注入一行”改成“每步重估，变化时生成新快照”。

---

## 二、Timeline 共存：必须写成有条件的两种策略

现在 Timeline 的常驻 system section 明确要求：多步开工先建 `timeline_tree`、检查点用 `timeline_tasks`、最终答复前调 `timeline_pull`（`dsh-timeline/src/guidance.ts:16-24`）。初稿的台账指令又要求开工先 `task_list`/`task_add`、检查点用 `task_update`、结束前再查。只补一句“时间线是会话级视图”并不会告诉模型**同一件事到底记哪边**，结果很可能是重复记账，或两边提醒同时催。

**可落地方案：按当前 agent 的公开工具可见性分支。**

- `tools.get("timeline_tasks", agent)`（必要时再看 `timeline_tree`）可见时：
  - 台账指令改成“**Timeline 管本轮执行计划；工作区台账是跨会话登记簿**”，只在接手/交接、需要用户裁决、需跨会话保留的证据/阻塞、交付收口时读写；**不要把 Timeline 的每个步骤镜像进 tasks.json**。
  - 暂停本插件的 24 步 `stale` 提醒，避免 Timeline 在催 `timeline_tasks` 时我们又催 `task_*`。代价是 Timeline 开启时台账更新频率下降，这是有意的去重取舍，需要明确告诉用户。
- Timeline 不可见时：才使用“台账作为主要执行记录 + 24 步停滞提醒”的完整策略。
- 只用工具名可见性，不读 Timeline 存储、不调用其服务；探测失败按“不可见”处理。不要把“时间线可选视图”写成无条件断言，因为工具可能被灰度/限制隐藏。

这样需同步改需求 A5/A6 的无条件表述；否则实现会违背其中一条。

---

## 三、UI / payload / 旧契约锁

### 可行但会被旧测试明确挡住的变更

- 旧测试 T-33 锁定“**默认展开**、默认就看得到‘怎么算完成’和动作按钮”（`test/tasks.test.mjs:1419-1452`）；
- 旧测试锁定“有任务必须渲染五态环图、总数、五个图例和五段配色”（`:1455-1499`），静态 CSS 检查还要求 `.tc-tasks-donut` 的毛玻璃规则存在（`:971-976`）。

所以不能写“保持现有测试全绿、只更新计数”。设计要把这些列成**被新产品决定取代的旧契约**，同批改测试断言与注释/设计档，不是删锁不提；若不能改旧产品决定，则默认折叠和移除环图两项只能二选一。收尾的进度条应同时提供文字计数，不能只靠颜色。默认折叠已完成、移除大环图作为主视觉本身合理。

### 现有状态模型不足以实现“单行点开 + 全部展开”

当前 `rowsCollapsed` 是全局布尔，`openId` 只控制额外详情块；`TaskRow` 在 `collapsed` 时不渲染 meta/动作，点行无法单独展开（`lib/client.js:2809-2860,3020-3023,3070-3094`）。初稿说“复用 openId 做单行展开、全部展开展开所有行”做不到。建议明确：

- `expandedRowIds: Set<string>`：控制该行是否显示 meta/动作，默认空；
- `detailId: string|null`：控制额外详情，默认空；
- `expandedGroups`：默认仅 `done` 关闭；
- “全部展开”打开所有分组和所有行；“全部收起”清空两者；scope 切换的清空范围写清；
- 刷新轮询保留这些纯内存状态，不写 storage。切换 scope 时到底保不保持 filter：需求 US-A3 的“筛选在挂载期间保持”和验收里的“切换 scope 重置筛选”有张力，D-A4 又说“正交”；必须选一个并测。建议真正交：切换 scope 保留 filter，刷新也保留；仅在组件卸载时丢。

### 三个易漏的交互/语义点

1. **筛选“完成”却遇到默认折叠的已完成组**：用户点了“完成”只看到折叠标题，像没结果。筛选生效时应自动展开有命中的分组；并区分“账本无任务（host emptyState）”与“当前筛选无匹配”。
2. **待接手区默认折叠后“接手”被藏进二级展开**：主操作不可见。建议 claimable 的紧凑行保留一个紧凑“接手”按钮，或明确这是有意多一次点击；所有可点击行头用真正的 `button` + `aria-expanded`，行内动作用兄弟按钮，避免按钮嵌套及事件冒泡。
3. **`待接手` scope 算“完成进度”没有意义**：`tasksInScope(...,'claimable')` 只包含未完成任务（`lib/tasks.mjs:313-335`），所以 `progress.done` 恒 0、百分比恒 0%。应在 claimable 隐藏完成进度条，只显示五态分布/计数，否则会误导。

### payload 口径

- 加 `statusCounts/progress` 到每个 `view` 是兼容增量，旧字段不改、`mode=off` 提前返回不受影响，方案成立。
- 但需求说“计数按当前 scope 与筛选口径一致”，设计 D-A2 只说按 scope。建议明确：**总览进度始终是当前 scope 的全量；筛选只过滤列表，不改写总览**；chip 计数另算，并说明“待决策”与“在做/卡住”可重叠，不是五态分区。
- `progress` 不能把决策项的完成漏掉；断言 `sum(statusCounts)==view.count`、`done/total` 与百分比取整边界、total=0。旧载荷缺新字段的退化只能选一种：保留列表并隐藏新总览，或明确从已有行派生只读展示；不要两条路径都写。

---

## 四、dsh-lore 联动：探测 API 与文案边界

### 工具可见性必须按当前 agent 的作用域

rc.2 的 `ToolsService.get(name, scope?)` 第二参就是查看作用域，文档明确 scope 传当前 agent；不传是 unscoped 视图（`@deepseek-ai/dsh-tools/src/index.ts:339-388`，内部还会应用 scope 链上的 allow/deny 限制）。初稿 `probeLoreAvailability({tools,ws})` 只调 `tools.get(name)`，以及“拿不到 scope 就无参/getAll 回退”会误报。

**改法**：传当前 agent 给 `tools.get(name, agent)`，取不到/抛错一律 false，不做无作用域回退。并且只提示**确实可见的工具**：例如作用域只放行 `lore_map` 而禁了 `lore_context/lore_impact/lore_tour`，现在基句仍把四个全写出来。建议按工具名→用途表逐项探测、逐项提及；至少对基句实际点名的四个工具都验证可见。

### cwd 不得用 `adHint`

D-B4 说要“沿用 `ledgerWsOf(agent)`”，但 FR-B2 又写“沿用 `adHint(agentAtRegister)`”。二者相反：`adHint` 在取不到 agent 时会回落 **`p
… [reply capped at 8000 chars — the uncapped text is in the minutes' §1.1]

[2] minimax-cn:MiniMax-M4 — ok
## 三句话结论

1. **设计里"接线假设"有三条在 DSH 0.3.0-rc.2 上不成立或会直接打红**：`agent/request` 已被平台标注 `@deprecated / do not add new listeners`；`text()` 闭包其实**能拿到 agent**（`AssembleContext.agent`），根本不需要 `agentAtRegister`；用 `tools/post-execute` 拿工具结果会撞 ps10 契约锁（必须走 `tools/result`）。
2. **UI 与注入两处"改动"会打红一串既有行为锁**（默认折叠会抹掉「接手」按钮、删环图会打红环图腿与 CSS 锁、注入追加会撞 1150/1712 预算与负控① 的 700 字符窗口），设计档目前没有列出这些锁的同步更新。
3. 建议：**先做一条真机探针 + 载荷增量（低风险）→ 再做 UI 默认态（需你拍板并同步锁）→ 最后做常驻指令/提醒/lore（需重排预算）**；提醒重置判据必须改成"写门真的写成功"，不能用 `result.isError`。

以下为只读审查结论（未改任何文件）。证据均为本次实读；平台侧读的是 `D:\DSH-Desktop-Official\resources\app.asar\dsh\node_modules\@deepseek-ai\*`（0.3.0-rc.2）。

---

## 一、三个硬伤与替代方案

### 🔴 H1 · `agentAtRegister` 这条腿可能是空的，而平台已经给了正确的入口

- 现状：`lib/index.mjs:2415-2421` 用 `ctx.get?.("agent")` 取注册期 agent，`if (!sidAtRegister) return ""`。而本仓 bundle 把插件插在**全局**（`cordis.patch.yml:18-21`），预设不再装配本插件（`lib/index.mjs:2796-2797` 注释）。
- 平台事实：服务名是 **`agents`**（注册表，`dsh-agent/src/index.ts:304` `super(ctx, 'agents')`）与 `agentLoop`（`dsh-agent-loop/src/index.ts:203`）；我读过的包里**没有名为 `agent` 的服务**（未穷举全部平台包，标**待实测**）。
- 同时，`lib/index.mjs:2404-2405` 那句「宿主 `AssembleContext` 无 agent 字段」在 0.3.0-rc.2 **已不成立**：`dsh-agent/src/runtime-types.ts:18-25` 声明 `AssembleContext.agent?: Agent`，`dsh-agent/src/dispatch.ts:174-176` 的 `assembleContextFor()` 返回 `{ agent, session, scope: agent, signal }`；官方 timeline 同版本正是这么用的（`dsh-timeline/src/guidance.ts:54` `text: ({ agent, signal })`、`reminders.ts:84` `text: ({ agent })`）。
- 风险：若 `ctx.get("agent")` 取不到，则 `text()` 第一行就返回空串 ⇒ **anti-drift 行 + 台账摘要 + 工程便签在真机上整条不出现**；而 `test/anti-drift.test.mjs:1047` 的假 ctx（`get: n => n==="agent" ? agent52 : null`）把它掩盖了。设计 FR-A4/FR-B2 全部建立在 `agentAtRegister` 上，等于建在沙上。
- **替代方案**：`text: (context) => { const agent = context?.agent ?? agentAtRegister; ... }`（零参调用仍要容错，见 H3），子代理判据用 `agent.session.header.origin === "subagent"`（平台口径，`dsh-timeline/src/delegation.ts:14-16`），cwd 用 `agent.session.header.cwd`（跟 `ledgerWsOf` 的"绝不回落 `process.cwd()`"口径，`lib/index.mjs:2887-2892`），工具可见性用 `context.scope`。
- **先做探针**：装配期打一行 `typeof ctx.get?.("agent")` + 在 `text(context)` 里打 `context?.agent?.id`，真机确认后再动设计。

### 🔴 H2 · 提醒的三处接线判据不成立

| 设计写法 | 平台事实（0.3.0-rc.2） | 后果 / 替代 |
|---|---|---|
| `agent/request` 计数（设计档 §D-A6、FR-A4） | 事件存在，但**已 `@deprecated`：「Retained for existing listeners; do not add new listeners」**（`dsh-agent/src/runtime-types.ts:363-374`）；且它是**每请求尝试**面（重试会重复触发），timeline 靠 `if (state.step === step) return` 去重（`reminders.ts:101`） | 改用 **`agent/pre-step`**（`runtime-types.ts:339-351`，每"提议的一步"一次、payload 带 `agent/turn/step/signal`）；必须 `const d = await next()` 提到 try 外并**原样返回**（本仓已有同款教训：`lib/index.mjs:2651-2656`）。pre-step 还能让本步的 assembly 立刻看到更新（`agent/request` 在 assembly **之后**才跑） |
| `tools/result` 判"成功"用 `!result.isError` | 事件存在且是 `@mode emit`、**监听器失败被平台隔离**（`dsh-tools/src/events.ts:42-49`）✓；但我们的写门拒写是**正常字符串返回**：`writeResultText` 拒写文案 = `tool + " 拒写（**没有写入任何内容**）：…"`（`lib/tool-tasks.mjs:527-547`），`noWs` 同理 | `isError` 恒为 false ⇒ **写门拒写也会把 stale 清零**，等于骗模型"已落账"。替代：在 `lib/tool-tasks.mjs` 导出与 `writeResultText` 同源的纯谓词（如 `isTaskWriteOkText(tool, text)`），监听器只调它；不要在 index 里另写一份正则 |
| （若为了拿结果改用 `tools/post-execute`） | ps10 钉死 `ctx.on("tools/post-execute"` **恰 1 处**（`lib/contract-baseline.mjs:1030-1040`，`test/platform-surface.test.mjs:85` 同源） | 第二处注册 = **契约锁立刻红**。必须走 `tools/result`（或并进既有那一个监听器体） |

补充（同一批）：
- **每步重复**：`text()` 每步至少跑两次 —— `assemble()` 解析一次（`dsh-system-prompt/src/index.ts:797-800`），请求准入时 `refreshContext()` **再跑一次**（同档 `:664-684`）。⇒ 计数/清零**绝不能放在 `text()` 里**（设计已对，但要写进"防偏离"）；且提醒文案必须是**不含计数的固定串**——平台对 runtime context 快照做 `deepEqualJson` 去重（`dsh-agent-loop/src/runtime-context.ts:76-92`），文本一变就**新增一条 user 消息**进历史。
- **状态泄漏**：用 `Map<Agent,…>` + `agent/disposed` 清理（事件存在，`runtime-types.ts:296-300`）或 `WeakMap`（不可遍历，清理只能靠事件）；fiber dispose 时清空（timeline 用 `ctx.effect`，`reminders.ts:133-144`）。
- **长期挂提醒**：达到阈值后每步都渲染同一行。建议**冷却**（提醒一次后再 +N 步才再提醒），并写成可失败的成对断言。
- **上下文可选性**：我们的 context **没有 `required: true`**（timeline 两个 context 都设了）。部署若 `includeRuntimeContext:false` 或调 `suppressRuntimeContext()`，非 required 的 context 会被**整条丢掉**（`dsh-system-prompt/src/index.ts:664-684, 753-818`）⇒ 现有注入与新提醒会静默消失。建议同批加 `required: true`（不触碰 ps10 的字面计数）。

### 🔴 H3 · 注入预算与既有行为锁没算账

- 预算现状：标准模式合计硬顶 `INJECT_TOTAL_MAX_CHARS = 1150`（`lib/index.mjs:175`），工程模式 `1712`（`:236`），`assembleInjection` **超限先砍摘要**（`:192-222`），`composeInjectionForMode` **只裁便签、base 一个字不裁**（`:314-331`）。
- 加 ≤600 字符常驻指令 + ≤500 字符 lore 提示 + 提醒行 ⇒ 要么把摘要裁掉（结构化台账读数先死），要么超 1712。
- 会红的既有腿：
  - `test/anti-drift.test.mjs:1063` `assert.ok(eng52.length <= 1712, …)`（字面量，不是派生常量）；
  - `:1054-1065` 标准模式"不含 `[规划]`"、工程模式 `startsWith(std52)`、`tail52.startsWith("\n[规划] 当前：")`、翻回标准模式逐字相等；
  - `:981` `ctx.systemPrompt.context({` 之后 **700 字符窗口内必须出现 `renderAntiDriftLine`**（`/[\s\S]{0,700}?renderAntiDriftLine/`）——在 `text()` 里把 lore 探测/提醒拼装插到 `renderAntiDriftLine` 之前且超过 700 字符 ⇒ **假红**；`:978` 另有 section 段 500 字符窗口的负向锁；
  - `:1052` `captured[0].text()` 是**零参调用** ⇒ 改成 `text: (context) => …` 后必须容忍 `context === undefined`。
- **替代方案**：新增一个显式分段的纯函数（如 `composeInjection({ adLine, taskLine, directive, reminder, planningCard, loreLine, engineering })`），每段有独立上限 + 新总上限；`assembleInjection` / `composeInjectionForMode` 保持导出与语义不变（既有测试继续对拍），**优先级明确为：anti-drift 行 > 台账摘要 > 便签 > 常驻指令 > lore > 提醒**；同步更新上述三条断言（改成从导出常量派生，不写死 1712）。

---

## 二、逐题回答

### Q1 · 事件接线（见 H1/H2）
- 成立：`tools/result`（emit，失败被隔离，scope-filtered by `exec.agent` ⇒ 需要 `{global:true}`）、`agent/disposed`、`agent/created`、子代理判据 `session.header.origin === "subagent"`。
- 不成立/需改：`agent/request`（弃用 + 每尝试触发）、`ctx.get("agent")`（待实测）、`result.isError` 作为"写成功"判据。
- 防"每步重复/噪音"三条：计数放事件不放 `text()`；同 `(turn, step)` 去重；提醒固定文案 + 冷却。
- 防"改模型请求"：waterfall 里先 `const d = await next()`（提到 try 外）再观测，**原样返回**；监听器体整体 try/catch，异常只吞（`agent/created` 抛错会让创建失败，本仓注释已写明）。

### Q2 · UI / payload 与契约锁
- **payload 增量本身安全**：`buildScopeView` 已有 `scoped`（`lib/tool-tasks.mjs:374-413`），加字段不碰旧字段；`counts.doing = 在做+已接手` 的坑已核实（`lib/tasks.mjs:387-388`）。
  - ⚠️ 补一条：`readTasksView` 允许 `status = null`（畸形行，`lib/tasks.mjs:170`）且有 `counts.unknown` ⇒ `statusCounts`/`progress.total` 必须显式处理 unknown（要么单列 `unknown`，要么断言 `total = 五态 + unknown`），否则百分比会静默错。
  - ⚠️ 语义变化：现有环图按 `payload.ledger`（**全账本**）数五态，新分段条按**当前 scope** ⇒ 全账本五态分布会消失，建议在「全部」chip 或次级行保留。
- **默认折叠会打红既有腿并丢功能**：`collapsed` 行**不渲染任何动作按钮**（`lib/client.js:2834-2847`）⇒ 待接手区的「接手」在默认态**不可见**（`T-17` 真实渲染腿会红）；`T-13`（两个复制按钮）、`④-a`（默认展开/全部收起切换）同样受影响。
  - 建议：**默认仍展开**，只把「已完成」分区默认折叠 + 新增**按行**展开（`openId` 只控制详情块，**不能复用**——需另加 `expandedIds`），或在折叠行里保留「接手」按钮。
- **删环图 = 删一整条既有腿**：`④-b 环图腿`（`test/tasks.test.mjs:1455-1499`：图例五条逐字、中心总数、五段配色、弧长和、空集不渲染）+ `T-4a⑤` 要求 `.tc-tasks-donut` 的 CSS 规则必须在场（`:971-976`）。删组件但留 CSS 才不红；必须作为**有意改锁**登记。
- 客户端还有静态锁：`T-4a③` 禁 `readFileSync(`/写盘/`localStorage.`/`sessionStorage.`/`indexedDB.`/`document.cookie=`/`"tasks.json"` 字面（`:925-936`），`T-4a④` 禁 `LEDGER_FILE`/`resolveTasksPath` 等（`:863-870`）；`.tc-` 规则禁硬编码白/黑底色（`:986-990`）。**新 UI 只能纯渲染 + 纯过滤，不得引入解析/存储。**
- **客户端其实可测**：已有 `node:vm` 空载真实 bundle + 带状态 hook 桩（`test/tasks.test.mjs:1065-1121`）。设计档 FR-A5 说"若不可直接渲染则用源码锚"是**低估**——请直接写真实渲染断言 + 变异自证。

### Q3 · 与 Timeline 同会话的冲突（建议具体化）
- 事实：timeline 静态 section 明写「Before substantive multi-step work, reuse the goal's tree or start one with timeline_tree」（`guidance.ts:16-24`），并在 **同一事件面、同一阈值 24** 上注入 "Task progress checkpoint…"（`reminders.ts:79-90`）；它还按 agent 屏蔽 `todo_write`（`guidance.ts:167`、`ctx.tools.guard`）。
- 建议（不读它的私有存储，只用**工具名可见性**，与 lore 同一机制）：
  1. `ctx.tools.get("timeline_tasks", context.scope)` 可见 ⇒ 常驻指令改为**分工句**（"工作区 tasks.json 是跨会话持久账本；Timeline 是会话级执行视图；检查点两边都更新"），**不要**写"开工前先 task_list"这种与 timeline 冲突的祈使句；
  2. 提醒去重：timeline 工具可见时**不提醒**或阈值 ×2（避免同一步两条 checkpoint 互相矛盾）；
  3. 明确不做：不读 timeline 记录、不改它的 mask、不碰 `todo_write` 拦截。

### Q4 · lore 探测的作用域 / cwd / 文案
- **作用域 API**：`ToolsService.get(name, scope?)` / `getAll(scope?)`，scope = **观察作用域（agent）**，省略 = unscoped 视图（`dsh-tools/src/index.ts:363-389`）。⇒ 必须传 `context.scope`（= `AssembleContext.scope`，与 `agent` 同源）；**不要**无参兜底、**不要** `getAll` 兜底（任一名字在决定作用域里有多个定义就整表抛 `ToolCom
… [reply capped at 8000 chars — the uncapped text is in the minutes' §1.1]

[3] fangzhou-codeplan:kimi-k3.1-pro — ok
## 三句话结论

1. **方向可行，但不建议按当前初稿直接实施**：事件时序基本成立，真正的问题是「注册时 agent 闭包、写成功判定、提醒重复、工具作用域、预算和 UI 展开状态」。
2. **看板改造不破坏存储与写门**；新增 payload 字段可向后兼容，移除大环图、默认紧凑也合理，但现有环图/默认展开测试要有意改写，不能为保绿而保留旧行为。
3. 我建议：**提醒改为 `agent/pre-step + rev 变化检测`，lore 首版明确为 native 直接工具可见的保守联动，Timeline 与台账采用“双层、不同写入频率”的分工**。以下是 **t-29 只读评审结果**，未改文件。

---

# 一、必须先改的硬伤

## 1. `agentAtRegister` 是旧假设；0.3.0-rc.2 已直接给当前 agent

当前实现捕获注册时的 agent 和 sessionId：

- [lib/index.mjs:2415-2429](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/index.mjs#L2415-L2429>)

但 DSH 0.3.0-rc.2 的 `AssembleContext` 已包含 `agent?: Agent`：

- [dsh-agent/src/runtime-types.ts:18-24](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts#L18-L24>)
- 实际装配也传入当前 agent：[dsh-agent-loop/src/agent.ts:286-307](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts#L286-L307>)

**替代方案：**

```js
text: ({ agent } = {}) => {
  const sid = agent?.session?.id
  const cwd = ledgerWsOf(agent) // 无 cwd => null，绝不退 process.cwd()
  const isSubagent = agent?.session?.header?.origin === "subagent"
  // ...
}
```

- 注册时的 `agentAtRegister` 只可作为旧宿主兼容回退，不能作为首选。
- 新增的常驻指令、提醒、lore 提示都对 worker 关闭；现有摘要是否保持原行为可单独决定。
- lore 初稿虽写“不要回落 `process.cwd()`”，却又让使用 `adHint`，而它会回落进程目录：[lib/index.mjs:2379](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/index.mjs#L2379>)。这里必须改用 `ledgerWsOf`。

另外，当前 context 没有 `required:true`，所以“每轮常驻”在 runtime context 被关闭时并不成立。建议：

- 若坚持“必见”，给现有唯一 context 增加 `required:true`，并明确这是有意行为变化；
- 否则把需求降级为“启用 runtime context 时每步可见”。

---

## 2. `tools/result.isError=false` 不等于任务写成功

本仓写门拒绝时，工具仍返回普通字符串，例如：

- [lib/tool-tasks.mjs:527-546](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/tool-tasks.mjs#L527-L546>)
- 无 cwd、rev 冲突、证据不足等也走正常文本返回：[lib/tool-tasks.mjs:600-688](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/tool-tasks.mjs#L600-L688>)

因此初稿的“`!result.isError` 就重置”会把**拒写、无 cwd、非法迁移**都当成功。

### 我建议的替代：不监听 `tools/result`，观察 `rev`

在现有 `readTasksView(cwd)` 后做幂等更新：

```text
同一 agent、同一 workspace：
  rev > lastRev  => 台账确实被维护，stale=0
  rev === lastRev => 不变
  rev 降低或 malformed => 只重建基线，不算写成功
```

优点：

- 不需要解析模型可见文本；
- 能覆盖工具、slash 命令、侧栏 `task_claim`；
- 其他会话维护同一工作区台账时也会重置，符合“这本账有人维护”的目标。

若必须只认“本代理自己的成功写入”，则应在 `makeTaskTools` 内基于 `r.ok===true` 增加内部回调，**不要 sniff 成功文案**；但跨会话 `rev` 方案更简单。

---

## 3. `agent/request` 可用但已弃用；异常不能一刀切吞掉

DSH 源码明确标记：

- `agent/request` “Retained for existing listeners; **do not add new listeners**”：[runtime-types.ts:353-374](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts#L353-L374>)

实际时序是：

```text
初次 assemble context
  → agent/pre-step
  → agent/request
  → refreshContext
  → 真正模型请求
```

证据：[agent.ts:286-307](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts#L286-L307>)、[agent.ts:423-461](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts#L423-L461>)。所以 Timeline 同款计数可以在当前请求的 refresh 中生效，并非必然晚一步。

**推荐改用 `agent/pre-step`**：

```js
const decision = await next()       // 必须在 try 外，宿主异常原样传播
try {
  if (!signal.aborted && decision.kind === "enter") {
    // 按 turn/step 去重并计数
  }
} catch {
  // 只吞自己的跟踪异常
}
return decision                     // 原对象返回，不改 messages
```

这里数的是“已接受的工作步”，对维护提醒已经足够，不必追求计费级模型请求口径。

**禁止**把 `await next()` 包进“异常全吞”的 catch，否则可能掩盖下游模型/步骤错误，违背“不修改请求、fail-open”的原意。

---

## 4. 初稿会在 24 步后每步提醒，与自己的“不刷屏”决策冲突

初稿一方面否决“每次请求都重复强提醒”，另一方面选择 `stale >= 24`，结果是第 24、25、26……步都提醒。

建议首版：

- 每 turn 第 24 步提醒一次：`stale === 24`；
- 成功写账后重置；
- 新 turn 重置；
- 同一 turn/step 的重试去重；
- 如日后证明一次不够，再改成每 24 步周期提醒。

提醒文案也不要断言“当前有未落账进展”，因为只凭步数无法知道是否有实质变化。建议：

> 已连续 24 步未写工作区台账；若有实质进展、范围变化或阻塞，请在安全检查点用 task_update/task_done 记录；无变化无需空写，完成答复前核对 task_list。

---

## 5. 现有 compose 不支持“标准模式提醒”，预算也没有闭环

当前 `composeInjectionForMode` 在非工程模式直接返回 base：

- [lib/index.mjs:302-330](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/index.mjs#L302-L330>)

所以把 reminder 作为第四参数追加，**标准模式根本不会出现**。

同时现有预算是：

- 标准 base ≤1150；
- 工程 base + planning card ≤1712。

新增台账指令 600、lore 500、提醒一段后，不可能仍宣称“不超过现有总预算”。

### 建议

改成显式的可选段装配器：

```text
固定台账指令
+ 现有 base
+ 工程 planning card（仅工程）
+ lore hint（仅工程且可用）
+ reminder（标准/工程均可）
```

- 保留现有 base 和 planning card 的裁剪语义；
- 新固定段各自有硬上限，不做半截截断；
- 新总上限由常量相加得出：
  - 标准：`1150 + 600 + REMINDER_MAX + separators`
  - 工程：`1712 + 600 + 500 + REMINDER_MAX + separators`

这比“超限时截掉提醒”更可测，也不会悄悄丢失不确定性限定句。lore 需求中的“不超过现有总预算”必须同步修订。

---

# 二、Timeline 共存：只写“定位不同”还不够

Timeline 当前要求：

- 开工前复用/创建 tree；
- 检查点更新 leaf；
- 最终保存并 `timeline_pull`：[guidance.ts:16-24](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-timeline/src/guidance.ts#L16-L24>)

初稿又要求同一时点 `task_list/task_add/task_update/task_done`，会形成**双重强制维护、双重收尾**，不是单纯措辞冲突。

建议把提示写成明确的四层规则：

| 时点 | Timeline | 工作区台账 |
|---|---|---|
| 开工 | 复用当前会话执行树 | 先读跨会话旧账、决策与交接项 |
| 细步骤 | 更新执行 leaf | 不为每个 leaf 重复建任务 |
| 实质里程碑 | 可同步更新执行树 | 仅记录范围变化、决策、阻塞、证据、归属 |
| 收尾 | 按 Timeline 规则保存/pull | 最后核对一次持久证据与未完成项 |

核心句应是：

> Timeline 管当前会话执行粒度；tasks.json 管跨会话持久事实与交接。不要为每个 Timeline leaf 重复建 task，只在持久事实变化时写台账。

不探测、不读取 Timeline 私有数据是对的；保留“若启用”的条件文案即可。

---

# 三、UI / payload：方案合理，但状态机需要重画

## 1. 当前 `rowsCollapsed + openId` 无法实现设计中的逐行展开

现有行为：

- `rowsCollapsed=false` 默认全部展开：[lib/client.js:3020-3023](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/client.js#L3020-L3023>)
- collapsed 时连“看详情”等动作也不渲染：[lib/client.js:2834-2848](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/client.js#L2834-L2848>)

因此默认紧凑后，仅设置 `openId` 仍打不开行。

建议拆成：

```text
bulkMode: all | custom
expandedIds: Set<taskId>
detailId: taskId | null
collapsedGroups: Set<sectionKey>
activeFilter
```

- 默认 `bulkMode=custom`、`expandedIds=空`；
- 单行自己有 chevron/标题按钮，可展开 check、归属和动作；
- `detailId` 控制现有的人话/文档/核验进度；
- 全部展开/收起只控制 row，不混淆 detail；
- 切 scope 时重置 filter、expandedIds、detailId、collapsedGroups；
- 不要把整行做成包含嵌套按钮的 `<button>`，用独立行头按钮避免非法嵌套。

`TasksBoardBody` 目前被当普通纯函数直接调用，**新增 hooks 必须留在 `TasksTab`**，不能在 body 里直接加 `useState`。

## 2. 默认紧凑、完成区折叠、移除大环图是合理取舍

它们不会改 `tasks.json`、写门或 host API 旧字段。受影响的主要是既有行为测试：

- 默认行展开断言：[test/tasks.test.mjs:1419-1452](<D:/workspace/dsh-plugins/dsh-thincoder-suite/test/tasks.test.mjs#L1419-L1452>)
- 环图断言：[test/tasks.test.mjs:1455-1499](<D:/workspace/dsh-plugins/dsh-thincoder-suite/test/tasks.test.mjs#L1455-L1499>)

这些应按新需求**有意替换**为紧凑行、分段条、完成区折叠测试，不属于“为了过测试而绕锁”。

旧 payload 兼容建议选一种明确策略：

- `statusCounts/progress` 完整且校验通过才画分段条；
- 缺失或形状非法时隐藏分段条、保留文本计数；
- **不得把缺失当 0**，也不要再复制一套五态计算逻辑。

顶部进度应明确是**当前 scope 总进度**，filter 只过滤列表，不反向改变顶部口径；否则“host scope 派生”与“随筛选一致”互相矛盾。

另外，筛选 chips 目前缺「待办 / 已接手」两个独立状态。建议补齐五态 + 待决策，或明确提供“在办”合并筛选项，不能让五态中两态无法单独筛选。

“首屏可见第一条任务”无法靠 node:vm DOM 断言充分证明，仍需一次真实侧栏宽度下的视觉验收。

---

# 四、lore 探测：当前设计会误报，也会漏报

## 1. 必须传当前 agent；禁止无 scope 回落

真实签名是：

- `tools.get(name, scope)` / `getAll(scope)`，scope 就是当前 agent：[dsh-tools/src/index.ts:339-389](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tools/src/index.ts#L339-L389>)

因此只能：

```js
tools.get("lore_map", agent)
```

不能退回无参 `get()`，否则可能把别的作用域或全局工具当成当前 agent 可用。

PTC root 只直接暴露 `run_code`：

- [dsh-tool-registry-ptc/src/index.ts:103-109](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tool-registry-ptc/src/index.ts#L103-L109>)

所以首版应明确：**只支持 native 直接可见工具；PTC 下静默不出提示**。若要支持 PTC，需要上游提供公开的 binding 可见性查询，不能靠无 scope fallback 猜。

## 2. 探测了 `lore_map`，不代表能推荐其余工具

当前初稿只查 map/ask，却同时推荐 context/impact/tour。agent-local deny 可以只隐藏其中一部分。

建议返回能力集合：

```text
map / context / impact / tour / ask
```

提示只列当前实际可见且有对应产物支持的名字。每个被隐藏的工具都应有“不得出现在提示中”的负向测试。

## 3. cwd 和文件语义需要定稿

dsh-lore 自身会从 cwd 向上寻找 `.lore`，还会查 registry/loreRoot：

- [dsh-lore/lib/tools.mjs:329-354](<D:/workspace/lore/plugin/dsh/lib/tools.mjs#L329-L354>)
- [dsh-lore/lib/tools.mjs:439-478](<D:/workspace/lore/plugin/dsh/lib/tools.mjs#L439-L478>)

初稿只查 `<cwd>/.lore/map.json`，因此在“会话 cwd 是仓库子目录”时会漏报。首版可接受这个**保守漏报**，但必须写明；不要宣称覆盖了 lore 的真实寻仓能力。

文件检查还需统一：

- 用 `stat/access` 验证普通可读文件，不能只 `existsSync`；
- 若保留“
… [reply capped at 8000 chars — the uncapped text is in the minutes' §1.1]

[4] zai-codingplan-v2:glm-5.3 — ok
所有证据链已闭合。整理最终评审报告。

## 三句话结论

1. **两个设计都建在一根已经断掉的电线上**：现有唯一 `systemPrompt.context` 注入在 DSH 0.3.0-rc.2 生产环境**从未生效过**（`ctx.get("agent")` 在该平台不存在此服务，闭包恒早退返回空串；本工作区 2026-09-28 至今所有会话的 runtime-context 快照里只有 timeline 的段、从无 `thincoder:anti-drift`）——A5/A6/B 三批全部骑在这根死线上，必须先修接线再谈增强。
2. 设计选的计步事件 `agent/request` 在 0.3.0-rc.2 是 **@deprecated**（声明原文"Retained for existing listeners; do not add new listeners"），照抄 timeline 是抄了一个被豁免的既有监听器；应换 `agent/pre-step`（非弃用、载荷同形）。
3. 其余（UI 分层、载荷增量、lore 可选联动框架）方向正确、边界意识到位，但有四个需拍板的口径缺口：注入预算挤压（600 字指令 vs 1150 上限）、statusCounts 是否混计 decision 项、与 timeline 的双提醒软化、lore 文件探测的“只看 cwd 根”与 dsh-lore 实际“向上找”的子集关系。

---

## 一、硬伤（发现即需改设计，非建议）

### 硬伤 1：注入闭包死线 —— 设计的前置事实不成立

**证据链（两条独立线互相印证）**：

- 静态：DSH 0.3.0-rc.2 全平台（`app.asar/dsh/node_modules/@deepseek-ai/**` 的 src+lib、asar 根 `lib/`、`renderer/`）不存在任何 `provide('agent')` / `super(ctx, 'agent')`——cordis 的服务只有 `llm`、`subagents`、`systemPrompt`、`tools`、`agents`（注册表，`dsh-agent/src/index.ts:304`）。`lib/index.mjs:2415` 的 `ctx.get?.("agent")` 恒得 `undefined` ⇒ `agentAtRegister=null` ⇒ `sidAtRegister=undefined` ⇒ 闭包在 `lib/index.mjs:2421` 恒早退 `return ""`。
- 动态：解压本工作区全部 40 个会话日志（`~/.dsh/sessions/--D-workspace-dsh-plugins-dsh-thincoder-suite--/**/session.v4.jsonl.zstd`），凡含 runtime-context 快照的（2026-09-28 → 2026-12-16，覆盖批 34/36 开发期、0.2.x、0.3.0-rc.2），`sections[].name` 里 `timeline:maintenance`/`timeline:state` 出现过、**`thincoder:anti-drift` 出现 0 次**。静态 section（DISCIPLINE/MAIN_EXTRA）正常在系统提示里。
- 为什么现有闸门全绿：`contract-baseline.mjs` 的 ps10 与 `anti-drift.test.mjs` 负控①都是**源码子串计数**；`probeAntiDriftSurfaces`（`lib/anti-drift.mjs:1224`）只探 `ctx.systemPrompt.context` 这个**面**在不在，不探**线**通不通。这正是用户全局规矩 §五元规则说的“从未红过的检查”。

**修复方案（并入设计，建议作为批 A0）**：

- 0.3.0-rc.2 的运行时 AssembleContext **带 `agent`**：`dsh-agent/src/dispatch.ts:174` 的 `assembleContextFor(agent, signal)` 返回 `{ agent, session, scope, signal }`；timeline 两个 context 都靠 `text: ({ agent }) => …` 存活（`dsh-timeline/src/guidance.ts:42,54`、`reminders.ts:84`）——这就是可抄的正解。`lib/index.mjs:2404` 注释“宿主 AssembleContext 无 agent 字段（TL 实证）”是**过时结论**，应订正。
- 注册改为 `text: (ac) => renderThincoderContext(ac, deps)`，把纯函数导出可测；`ac.agent === undefined`（registry-only 装配）返回 ""。
- 连带两个必须一起改的注册参数（timeline 同款，见硬伤 3）：`interpolate: false`、`required: true`。
- **范围扩大要显式决策**：换成 `ac.agent` 后，注入面从“注册时会话”变为“本 profile 全部装配代理”（各工作区各读各的 `tasks.json`，无台账的出空段）；worker（`agent.session.header.origin === "subagent"`，判据与 `dsh-timeline/src/delegation.ts:14` 同源）要跳过摘要/指令/提醒。设计 §5.2 已有 worker 边界，但没意识到这是从“死线”到“全面生效”的行为面变化，需要写进状态与 schema 节。
- 验收必须含**真机探针**：重启后任一会话的 runtime-context 快照 `sections[].name` 含 `thincoder:anti-drift`（我这次用的就是这条判据，可直接抄进 t-39 验收单）。

### 硬伤 2：`agent/request` 是弃用 API，新监听器应走 `agent/pre-step`

`dsh-agent/src/runtime-types.ts:363-374`：`'agent/request'` 标注 `@deprecated Retained for existing listeners; do not add new listeners. Use agent.model.select() …`。timeline 是豁免的既有监听器，我们新加就是顶风。另外该 waterfall 对返回值有**严格校验**（`agent.ts:617-622`：provider/model/effort 与 selection 不符即 throw），监听器 catch 分支若返回 `undefined` 会直接 TypeError 打断请求——设计 FR-A4“异常只吞掉”的写法在这个事件上是错的。

替代：`'agent/pre-step'`（`runtime-types.ts:339-351`，waterfall，载荷 `{ agent, messages, turn, step, signal, modelSelection }`，非弃用，每步提案触发一次，时序上与 `agent/request` 一样晚于装配渲染、阈值语义不变）。安全模式必须写死：

```js
ctx.on("agent/pre-step", async (payload, next) => {
  const decision = await next()          // next() 自身异常必须自然传播，不得吞
  try { noteStep(state, payload) } catch { /* 仅包计步更新 */ }
  return decision                         // 任何路径都返回 next() 的原值
}, { global: true })
```

`tools/result`（`(exec, result)`，emit、listener 失败被平台容纳、`exec.agent`/`result.isError` 在位，`dsh-tools/src/events.ts:49`）与 `agent/disposed`（`runtime-types.ts:300`）都可用；本仓 `lib/silence-watchdog.mjs:283` 已有 `tools/result` global 监听先例。**建议把新增的三条监听器登记进 `contract-baseline.mjs` 的 EXPECT 表**（现在 ps10 只锁四张旧脸，新脸不锁就是下一根静默断线）。

### 硬伤 3：`interpolate` 严格模式是一颗待引爆的雷（修线时必须一起加 `interpolate: false`）

`dsh-system-prompt/src/index.ts:405-442`：默认对 context 文本做**严格** `{{variable}}` 插值——未注册变量名、畸形引用直接 `throw`，且 `resolveContext`（:445-451）对 text provider 的调用**无容纳**，异常沿 preStep 打断回合。摘要与 anti-drift 行嵌的是**任意任务标题/check 文本/目标原文**：只要哪天一条任务标题里出现 `{{…}}`（写设计文档的会话完全可能），回合就炸。timeline 两个 context 都设了 `interpolate: false`（`guidance.ts:47,53`、`reminders.ts:83`），我们复活闭包时必须同款。同理建议 `required: true`（用户关掉“可选运行时上下文”时保住这条纪律行——timeline:maintenance 就是这么做的；否则冲突场景下只剩 timeline 的声音，恰与设计目标相反）。

---

## 二、按提问逐项的评审意见

### Q1 其余：每步重复 / 状态泄漏 / 子代理 / 预算

- **每步重复**：context 是“每步一次 user-role 快照 + supersedes 声明”，常驻指令每步出现是设计意图，无重复渲染问题。可选优化：学 timeline 的 `WeakMap<AbortSignal, string>` 快照缓存（`guidance.ts:38`）——“一 turn 一快照”，还能省掉 admission refresh 的重复读盘（现状闭包每次求值读 tasks.json + config 两次盘，批 42 ⑩ 已记录该成本；lore 探测再加 2 stat + tools.get）。
- **状态泄漏**：`WeakMap<Agent,…>` + `agent/disposed` 清理 + 插件 `ctx.effect` 兜底（timeline 三件套，`reminders.ts:124-144`）——设计已具备，照抄即可。
- **子代理**：pre-step 监听器按 `session.header.origin === "subagent"` 跳过（已实证该字段存在且判据与 timeline `isWorker` 同源）；渲染面 worker 的 state 查不到自然无提醒，双保险。注意 FR-A3 的常驻指令同样会被 worker 的装配吃到（修线后）——要么在渲染函数里同样跳过 worker，要么接受并写进边界节。
- **预算挤压（设计未算账）**：标准模式总上限 `INJECT_TOTAL_MAX_CHARS=1150`（`lib/index.mjs:175`），adLine 典型 245、硬顶 512；再加 ≤600 的常驻指令后，**典型场景摘要只剩 ~305 字符**（768 预算被砍大半），最坏（adLine 512）摘要只剩 38。这不是“实施时再看”的事，是需要现在拍板的口径：建议指令在场时上限 +600（标准 1750 / 工程 2312），裁剪次序定为“先裁摘要行、再裁提醒行、指令与 adLine 永不裁”，并把 T-4e/T-4f 的夹具同步扩一档。
- 提醒行长度 ~100+ 字符也参与同一预算，FR-A4“超过时仅截断提醒文本本身”要落成显式优先级表，避免实现各自发挥。

### Q2：UI/payload 与契约锁

**会被翻红、必须同批复位的既有锁（设计 FR-A5/§6 只模糊带过）**：

| 锁 | 位置 | 影响 |
|---|---|---|
| 「默认展开腿」（用户 2026-10 定调） | `test/tasks.test.mjs:1347-1352` | 默认紧凑直接翻案，需改断言并在设计档写明“取代 §19.9 用户裁定” |
| T-33 全部展开/收起·默认展开 | `test/tasks.test.mjs:1419-1435` | 同上；变异自证注释也要改 |
| 环图腿（五段/中心总数/图例/空集不渲染） | `test/tasks.test.mjs:1455-1497` | 移除大环图 ⇒ 整块腿重写为“分段进度条腿” |
| 选择器清单含 `.tc-tasks-donut` | `test/tasks.test.mjs:971` | 同批改 |
| ps10 / 负控① / REGISTRATION_SURFACE_BASELINE | `lib/contract-baseline.mjs:1022-1045` | 不加 context 就不红；但建议**主动**把新监听器与 `interpolate:false`/`required:true` 写进 EXPECT |

- “默认紧凑 + 已完成默认折叠 + 去环图”本身合理（与用户本次诉求直接对应）；建议保留：环图退化为一枚小号总数徽标或并入图例行（设计已留此选项）、已完成区计数常显。无障碍（`aria-expanded`、非颜色传达）设计已写。
- **payload 兼容**：`views[scope]` 加 `statusCounts`/`progress` 是纯增量，旧客户端忽略——成立。真正要拍的是**口径**：`scoped` 数组里混着 `kind=decision` 条目，它们也有五态。`statusCounts.待办` 与 `progress.total` 是否把 decision 计入？两个选项都行，但 FR-A2 没写；测试夹具必须含“decision 处于待办态”的行把口径钉死（否则前端进度条与用户心算对不上就是下一个工单）。
- 零存储：现有 client 本就无 localStorage（`lib/client.js:2559,2575` 注释即证据），新增筛选/折叠态放 React state 即可，V-A4 的“无新写入”用源码级守卫（沿用现有 storage 提及检查）比行为测试便宜。

### Q3：与 Timeline 同会话冲突的具体处理

设计 D-A7 的“一句定位说明”不够，给三条可落地动作：

1. **分工写进指令**（改 FR-A3 文案）：“若 Timeline 的规划提示在场：会话内步骤规划用 Timeline 树；**跨会话持久的结果、决策、阻塞、交接**在检查点落入本台账——不要把每个叶子步骤在两边重复登记。”现在那句“Timeline is session-local”只说了身份、没说**怎么分工**，模型仍会二选一。
2. **双提醒软化**：两边都是 24 阈值的“该存盘了”提醒，同会话会齐鸣。可接受，但建议：thincoder 提醒触发时若 `tools.get("timeline_tasks")` 可见（公开工具注册表，不是 timeline 私有状态——与 lore 探测同一合规通道），提醒文案降级为“只补台账侧的持久项”；设计应至少把“双提醒齐鸣”写进边界节而不是留白。
3. **不争“唯一计划”措辞**：设计已做到（US-A7），保持。order 3400 vs timeline 120/121 只是拼接顺序，无机械冲突。

### Q4：lore 探测的四个缺口

1. **探测作用域参数没定**：`ToolsService.get(name, scope?)`（`dsh-tools/src/index.ts:363-375`）的 scope=“查看者（agent）”；**省略时读未限定上下文选中的 root**。修线后有 `ac.agent`，应显式传 `tools.get("lore_map", agent)`，否则“当前 agent 可见”这个前提是虚的（工具限制/作用域收窄时误报）。抛错类型（`ToolRegistryUnavailableError` 等）已被 try/catch 覆盖，OK。
2. **文件面口径是 dsh-lore 真语义的子集**：dsh-lore 实际从调用 cwd **逐级向上**找 `.lore`（`dsh-lore/lib/tools.mjs:341` `findLoreUpward`，另有注册表层）。设计只 stat `ws/.lore/map.json` ⇒ monorepo 子工作区会漏报（保守方向，可接受），但必须在设计里写明“有意取子集”并配负向测试，否则以后会被当 bug 修错方向。
3. **逐工具探测**：提示点名 `lore_context/lore_impact/lore_map/lore_tour` 四个工具，探测却只看 `lore_map`。注册面今天捆绑，明天拆分/单独限制时提示会指到不可用工具。`get()` 逐个查一次成本可忽略，建议全查（US-B5 矩阵补一档“map 在而 impact 不在”）。
4. **设计内部矛盾**：FR-B2 说“沿用 `adHint(agentAtRegister)`”，D-B4 说“ws 来自 `ledgerWsOf(agent)`”——`adHint` 会回落 `process.cwd()`（`lib/index.mjs:2379`），正是 D-B4 要拒的；统一为 `ledgerWsOf`（`lib/index.mjs:2887`，无回落、空串判空）。文案与不确定性限定（≤500 字符、初筛/可能过期/以源码测试为准）已充分，V-B7 的“不把线索当裁决”设计到位。

### Q5：测试与实施顺序补强

**补的可失败断言**（在设计的 FR-A5/V-Ax 之上）：

1. **A0 专属**：① text provider 对 `{}`（无 agent）返回 ""；② 对夹具 `{ agent }` 返回非空且含指
… [reply capped at 8000 chars — the uncapped text is in the minutes' §1.1]
```

### §1.1 未截断全文（**仅当有回复超 8000 字软顶时出现**；机制写）

#### [1] deepseek-official:deepseek-flash（10506 字）

```text
## 三句话结论

1. **方向可行，但四份初稿现在不能直接开工**：有四处会直接失效或算不平的硬伤——注入闭包在 DSH 0.3.0-rc.2 取不到当前 agent、拒写会被当成成功重置提醒、新增提示装不进现有预算、新监听器用了已弃用事件。
2. **建议把“修好既有注入接线”列为 A0，再按 A1 载荷 → A2 UI → A3 提醒 → B lore 实施**；A、B 不能各自往同一个注入函数里“再追加一段”，必须共用一次预算合并。
3. **UI 改版本身合理，但会推翻几条旧测试锁；Timeline 共存需要条件化分工，而不是只加一句“它是会话级的”；lore 探测应使用回调里的当前 agent，并对自动寻仓、部分工具可见和上游自动重建写盘如实设边界。**

以下 DSH 证据来自本机 `app.asar` 内的 **0.3.0-rc.2** 源码；本仓证据为当前工作树。本次只读，未改文件、未跑测试。

---

## 一、必须先处理的硬伤

### P0-1　现有 `systemPrompt.context` 闭包在 rc.2 很可能整条都是空输出

这是最大问题：不仅新指令和提醒失效，初稿引以为基础的摘要、anti-drift 行、规划便签也可能都从未在真机出现。

- rc.2 的实际契约是：`systemPrompt.context.text` 每次拿到**本次装配的 context**；`AssembleContext` 被 `dsh-agent` 增补了 `agent?: Agent`，装配时由 `assembleContextFor(agent, signal)` 填入 `{ agent, session, scope, signal }`。见 `@deepseek-ai/dsh-system-prompt/src/index.ts:114-125,445-450`、`@deepseek-ai/dsh-agent/src/runtime-types.ts:18-24`、`@deepseek-ai/dsh-agent/src/dispatch.ts:174-175`。
- 本仓却在**注册时**取 `const agentAtRegister = ctx.get?.("agent")`，然后闭包只认它；取不到 `sidAtRegister` 直接返回 `""`（`lib/index.mjs:2415-2421`）。rc.2 的 `dsh-agent` 暴露的是 `agents` 注册表，`ctx.get("agent")` 查的是 Cordis 服务表；我扫描了安装包内官方 `.ts/.js` 共 4124 个候选文件，未找到提供名为 `agent` 服务的代码。干净 profile 下该值应为 `undefined`。
- 现有测试恰好掩盖了它：`test/anti-drift.test.mjs:1041-1052` 的假 ctx 主动让 `get("agent")` 返回夹具 agent，并且无参调用 `text()`；所以测试全绿并不能证明真实装配可用。

**替代方案（A0，必须先做）**

1. 唯一 context 改为从前向后取的 `text: ({ agent, signal } = {}) => ...`，不再以 `agentAtRegister` 为事实源；cwd 从 `agent.session.header.cwd` 取。
2. 所有新增的台账指令、提醒、lore 提示都先判断“有真实 agent、非 subagent（`session.header.origin === 'subagent'` 已由 Timeline 的 `delegation.ts:14-16` 证实）、属本次模式”，再读该 agent 自己的状态与工作区。
3. 明确既有 anti-drift 对子代理是否也应生效；不能靠“顺手换参数”导致主代理的摘要漏给子代理，或反之。
4. 补测试：同一 provider 分别拿 agent A、agent B、subagent、无 agent 调用，断言 A/B 不串 cwd、不串摘要、不串提醒；测试一律走回调入参，不再造 `ctx.get("agent")`。

建议同时把注册项设为 `required: true, interpolate: false`，与 Timeline 的 `guidance.ts:49-53`、`reminders.ts:79-84` 同款：

- 不加 `required`：部署关闭可选 runtime context 时，所谓“常驻”直接消失；
- 不加 `interpolate:false`：任务标题、check、why 是模型/用户可控文本，一旦含 `{{未知变量}}`，DSH 渲染会抛 unknown prompt variable（`dsh-system-prompt/src/index.ts:395-401`）。这是一个现成风险，借本次改注入时应一并堵住。

### P0-2　`tools/result` 的 `isError:false` 不等于“写入成功”

初稿说“成功且非 error 的 task_* 重置”。但本仓所有写门拒写都返回**普通字符串**：

- `task_add/task_update/task_done/task_claim` 返回 `writeResultText(...)`，失败时是 `task_add 拒写（没有写入任何内容）…`（`lib/tool-tasks.mjs:527-547,600-656`）；无工作区、非法键也返回普通提示。
- rc.2 中工具正常返回字符串就是 `ToolExecutionSuccess { isError:false }`；只有抛错/失败才是 `isError:true`（`dsh-tools/src/contracts.ts:194-197,445-470`）。`tools/result` 是结果观察事件（`dsh-tools/src/events.ts:42-49`）。

**后果**：模型连续调用非法 `task_update`、重复 `task_claim` 或其他被拒操作时，每次 `isError:false` 都把 `stale` 清零，提醒永远不会触发——正好绕过本次要解决的问题。

**替代方案**：不要嗅文案，也不要只用 `isError`。在 `makeTaskTools` 的写成功分支里显式调用注入的 `onCommitted(toolName, r, agent)`（仅当 `r.ok===true`）；或在工具适配层拿到同一结构化成功信号。`tools/result` 可留作日志/观测，但不能作为重置依据。测试必须包含“真实执行一次被拒的 task_update → tracker 不清零”，纯函数 `noteTaskToolResult({isError:false})` 不够。

### P0-3　600 字指令 + 500 字 lore + 提醒装不进现有预算，两批设计还会互相撞

当前硬上限：

- 标准模式总长 `≤1150`，anti-drift 行最多 512（`lib/index.mjs:175,192-221`）；
- 工程模式总长 `≤1712`，规划便签最多 1200（`lib/index.mjs:236,302-330`）。

算数就很清楚：1150 − 512 − 分隔符只剩约 637 字符，加一段 600 字指令后摘要几乎没位置；1712 里还要保留最多 1200 字便签，更不可能再塞 600 字指令、500 字 lore 和提醒。初稿的“保持原预算、只裁提醒、摘要优先、便签优先”互相矛盾。

而且 A、B 都只写“给 `composeInjectionForMode` 增加一个可选段”（FR-A4、FR-B2）。若各自实现，参数顺序、截断优先级、总限会冲突。

**替代方案：一个合并函数、一张显式预算表。** 建议优先级从硬到软：

| 段 | 策略 |
|---|---|
| anti-drift 行 | 原样保留，永不裁 |
| 台账常驻指令 | 设计时压到固定上限（建议比 600 更短），启用台账时永不裁 |
| 既有任务摘要 | 用剩余预算，沿用按行截断 |
| 工程规划便签 | 沿用“先丢可选行”的既有策略，但额度显式计入新总限 |
| lore 提示 | 可选，有界；预算不足时先整段丢 |
| 停滞提醒 | 可选，有界；不足时丢/单行截断 |

新的标准/工程总上限应由各段真实上限相加得出并写进常量与测试；代价是每个发生变化的 runtime-context 快照会变长，需要确认可接受。若不愿扩大上下文，就必须把固定指令压到约 300 字以内并接受摘要少显示几行，不能两者都承诺。

### P0-4　不要新注册 `agent/request`；且“新 turn 清零”会让提醒基本失效

- rc.2 的 `agent/request` 文档明确标了 **`@deprecated`，并写明现有监听器保留、不要新增监听器**；它也不能改消息（`@deepseek-ai/dsh-agent/src/runtime-types.ts:352-374`）。Timeline 是旧监听器，不是可照抄的新增范例。
- 新 turn 就 `stale=0`（D-A6）意味着：**只有单个用户回合内连续跑满 24 个模型请求才会提醒**。绝大多数任务每回合十几步就结束，模型跨回合持续忘记台账却永远不提醒，这与“工作区跨会话持久账本、模型经常忘记维护”的初衷相反。

**替代方案**

- 用非弃用的 `agent/pre-step`（`runtime-types.ts:329-351`）：`const d = await next()` 原样返回；仅在 `d.kind === 'enter'` 且未 abort 时，按 `(turn, step)` 去重计数。该事件在真正请求前、且在每次模型请求的 `refreshContext` 之前，故本步就能在 runtime-context 里看到新计数。
- `stale` 只在**确认成功的任务写入**、agent 销毁、插件销毁或确认无未完成任务时清零；**不要因 turn 切换清零**。若产品坚持按回合重置，则必须在需求中承认它只检测“单回合内停滞”，不能作为跨回合防遗忘。
- 捕获范围只包自己的记账逻辑，**绝不能连 `await next()` 的异常一起吞**；返回原 decision，不 inject/steer、不改 messages。
- 状态用 `WeakMap<Agent,{turn,step,stale}>`，键必须同时来自事件 payload 与 context 回调里的**同一个实际 agent**；只给主代理建状态，subagent 不建、不读、不重置他人。
- 关于“每步重复”：上下文提供者确实每步会被求值，但 DSH 只在渲染出的快照内容变化时才追加新的 `<system-reminder>` 快照（`dsh-agent-loop/src/runtime-context.ts` 的 `project()`）。提醒文案不变时不会每步刷一条，模型仍能在当前 runtime-context 中看到它；不需要另造 cooldown 或手动注入消息。文档应把“每步注入一行”改成“每步重估，变化时生成新快照”。

---

## 二、Timeline 共存：必须写成有条件的两种策略

现在 Timeline 的常驻 system section 明确要求：多步开工先建 `timeline_tree`、检查点用 `timeline_tasks`、最终答复前调 `timeline_pull`（`dsh-timeline/src/guidance.ts:16-24`）。初稿的台账指令又要求开工先 `task_list`/`task_add`、检查点用 `task_update`、结束前再查。只补一句“时间线是会话级视图”并不会告诉模型**同一件事到底记哪边**，结果很可能是重复记账，或两边提醒同时催。

**可落地方案：按当前 agent 的公开工具可见性分支。**

- `tools.get("timeline_tasks", agent)`（必要时再看 `timeline_tree`）可见时：
  - 台账指令改成“**Timeline 管本轮执行计划；工作区台账是跨会话登记簿**”，只在接手/交接、需要用户裁决、需跨会话保留的证据/阻塞、交付收口时读写；**不要把 Timeline 的每个步骤镜像进 tasks.json**。
  - 暂停本插件的 24 步 `stale` 提醒，避免 Timeline 在催 `timeline_tasks` 时我们又催 `task_*`。代价是 Timeline 开启时台账更新频率下降，这是有意的去重取舍，需要明确告诉用户。
- Timeline 不可见时：才使用“台账作为主要执行记录 + 24 步停滞提醒”的完整策略。
- 只用工具名可见性，不读 Timeline 存储、不调用其服务；探测失败按“不可见”处理。不要把“时间线可选视图”写成无条件断言，因为工具可能被灰度/限制隐藏。

这样需同步改需求 A5/A6 的无条件表述；否则实现会违背其中一条。

---

## 三、UI / payload / 旧契约锁

### 可行但会被旧测试明确挡住的变更

- 旧测试 T-33 锁定“**默认展开**、默认就看得到‘怎么算完成’和动作按钮”（`test/tasks.test.mjs:1419-1452`）；
- 旧测试锁定“有任务必须渲染五态环图、总数、五个图例和五段配色”（`:1455-1499`），静态 CSS 检查还要求 `.tc-tasks-donut` 的毛玻璃规则存在（`:971-976`）。

所以不能写“保持现有测试全绿、只更新计数”。设计要把这些列成**被新产品决定取代的旧契约**，同批改测试断言与注释/设计档，不是删锁不提；若不能改旧产品决定，则默认折叠和移除环图两项只能二选一。收尾的进度条应同时提供文字计数，不能只靠颜色。默认折叠已完成、移除大环图作为主视觉本身合理。

### 现有状态模型不足以实现“单行点开 + 全部展开”

当前 `rowsCollapsed` 是全局布尔，`openId` 只控制额外详情块；`TaskRow` 在 `collapsed` 时不渲染 meta/动作，点行无法单独展开（`lib/client.js:2809-2860,3020-3023,3070-3094`）。初稿说“复用 openId 做单行展开、全部展开展开所有行”做不到。建议明确：

- `expandedRowIds: Set<string>`：控制该行是否显示 meta/动作，默认空；
- `detailId: string|null`：控制额外详情，默认空；
- `expandedGroups`：默认仅 `done` 关闭；
- “全部展开”打开所有分组和所有行；“全部收起”清空两者；scope 切换的清空范围写清；
- 刷新轮询保留这些纯内存状态，不写 storage。切换 scope 时到底保不保持 filter：需求 US-A3 的“筛选在挂载期间保持”和验收里的“切换 scope 重置筛选”有张力，D-A4 又说“正交”；必须选一个并测。建议真正交：切换 scope 保留 filter，刷新也保留；仅在组件卸载时丢。

### 三个易漏的交互/语义点

1. **筛选“完成”却遇到默认折叠的已完成组**：用户点了“完成”只看到折叠标题，像没结果。筛选生效时应自动展开有命中的分组；并区分“账本无任务（host emptyState）”与“当前筛选无匹配”。
2. **待接手区默认折叠后“接手”被藏进二级展开**：主操作不可见。建议 claimable 的紧凑行保留一个紧凑“接手”按钮，或明确这是有意多一次点击；所有可点击行头用真正的 `button` + `aria-expanded`，行内动作用兄弟按钮，避免按钮嵌套及事件冒泡。
3. **`待接手` scope 算“完成进度”没有意义**：`tasksInScope(...,'claimable')` 只包含未完成任务（`lib/tasks.mjs:313-335`），所以 `progress.done` 恒 0、百分比恒 0%。应在 claimable 隐藏完成进度条，只显示五态分布/计数，否则会误导。

### payload 口径

- 加 `statusCounts/progress` 到每个 `view` 是兼容增量，旧字段不改、`mode=off` 提前返回不受影响，方案成立。
- 但需求说“计数按当前 scope 与筛选口径一致”，设计 D-A2 只说按 scope。建议明确：**总览进度始终是当前 scope 的全量；筛选只过滤列表，不改写总览**；chip 计数另算，并说明“待决策”与“在做/卡住”可重叠，不是五态分区。
- `progress` 不能把决策项的完成漏掉；断言 `sum(statusCounts)==view.count`、`done/total` 与百分比取整边界、total=0。旧载荷缺新字段的退化只能选一种：保留列表并隐藏新总览，或明确从已有行派生只读展示；不要两条路径都写。

---

## 四、dsh-lore 联动：探测 API 与文案边界

### 工具可见性必须按当前 agent 的作用域

rc.2 的 `ToolsService.get(name, scope?)` 第二参就是查看作用域，文档明确 scope 传当前 agent；不传是 unscoped 视图（`@deepseek-ai/dsh-tools/src/index.ts:339-388`，内部还会应用 scope 链上的 allow/deny 限制）。初稿 `probeLoreAvailability({tools,ws})` 只调 `tools.get(name)`，以及“拿不到 scope 就无参/getAll 回退”会误报。

**改法**：传当前 agent 给 `tools.get(name, agent)`，取不到/抛错一律 false，不做无作用域回退。并且只提示**确实可见的工具**：例如作用域只放行 `lore_map` 而禁了 `lore_context/lore_impact/lore_tour`，现在基句仍把四个全写出来。建议按工具名→用途表逐项探测、逐项提及；至少对基句实际点名的四个工具都验证可见。

### cwd 不得用 `adHint`

D-B4 说要“沿用 `ledgerWsOf(agent)`”，但 FR-B2 又写“沿用 `adHint(agentAtRegister)`”。二者相反：`adHint` 在取不到 agent 时会回落 **`process.cwd()`**（`lib/index.mjs:2379`），可能提示的是 DSH 进程目录而非用户工作区。统一用 `ledgerWsOf(agent)` 的语义：非空、trim、且拒绝非绝对路径。`existsSync` 也弱于需求写的“可读普通文件”，至少检查 `isFile()`；若坚持宣称“越出工作区不可用”，需处理符号链接/realpath，否则删掉该强承诺。

### 与上游真实寻仓规则不一致，建议接受“保守少提示”

当前安装的 dsh-lore 早已不只是 `<cwd>/.lore`：先向上逐级找最近 `.lore`，再走已登记仓，再到插件配置 `loreRoot`（`D:/workspace/lore/plugin/dsh/lib/tools.mjs:256-270,329-354,415-487`）。会话 cwd 在子目录时，lore 工具可用，但本插件只查 `<cwd>/.lore` 会完全沉默；配置了 `loreRoot` 也会沉默。反过来只看工具存在又会在未初始化仓库制造无效广告。

**建议第一版明确选择“只对 session cwd 自带的 `.lore` 提示”**：这是保守的假阴性，不影响其他功能，也不复制上游完整私有解析链；在需求中写清“子目录会话、仅依赖 registry/loreRoot 的仓不会得到提示”。若要求“有工具能用就提示”，则必须同样向上查找并接受仍覆盖不了 registry/loreRoot 的边界，不能继续宣称当前双条件等同可用性。

另外，manifest 存在只说明“可能可用”，损坏或未 finalize 也可能存在；`wiki ? 追加 lore_ask` 的分支可以保留，但措辞用“若已生成、可尝试检索”，不要把它写成必然有答案。

### “只读联动”需要对用户说准确

我们自己的探测只是 stat、不写盘；但模型真的调用 `lore_*` 时，dsh-lore 的新鲜度守卫在 HEAD 不符时会起 `lore map` 子进程，由引擎写 `.lore/map.json` 与缓存（`D:/workspace/lore/plugin/dsh/lib/tools.mjs:20-22,123-128,214-222,549-554`）。因此提示可能间接触发文件更新，不能说端到端“零写入”。应写成：“本插件的探测不写；实际调用 lore 工具可能有上游自己的重建/缓存副作用”。

另一个分支要定清：需求 US-B4 说 `ledger.mode=off` 是否阻断 lore 按设计定，V-B4 却把 `ledger.mode=off` 放进“不出现”分支。建议 **lore 与个人台账独立**：工程模式主代理 + 工具可见 + 产物存在即可出现，即使台账关闭也不消失；这样各自开关语义清楚。

---

## 五、验收还应补的可失败断言与实施顺序

建议顺序：**A0 注入接线与预算（含回归）→ A1 payload → A2 UI → A3 提醒 → B lore**。A0 不先做，后面所有“提示出现”测试都可能在测一个真实运行恒空的闭包。

至少补这些“删掉对应实现就会红”的断言：

1. **真实接线形状**：provider 以 `{agent}` 调用；A/B 两 agent 各自摘要、模式、提醒独立；`origin:"subagent"` 无新提示且不影响主代理；注销/销毁后不残留。
2. **提醒边界**：同 `(turn,step)` 重试不重复加一；abort 不计；23 不提醒、24 提醒；跨新 turn 且仍有未完成任务时**不清零**；成功写入清；被拒写入（`isError:false` 且文案“拒写”）不清；无未完成任务、off 不提醒；`task_list` 成功不清。
3. **预算性质**：取各段最大长度输入，总长不超新上限；台账指令与 anti-drift 完整保留；摘要按现行规则截断；lore/提醒按声明顺序让位；A 批单独与 B 批合并后都跑同一组预算断言，避免互相顶破。
4. **上下文健壮性**：注册项确为 `interpolate:false/required:true`；任务标题含 `{{变量}}` 的夹具不能导致渲染报错；可选 runtime context 被 suppress 时仍保留。
5. **真实客户端行为**（沿用现有 `renderClientBoard` 沙箱，不要退回源码正则锚）：默认只显示紧凑行；点单行仅该行出现 check/归属/动作；全部展开/收起往返；完成组默认折叠、点“完成”筛选能看见结果；六种筛选逐项精确集合且空筛选文案独立；切换 scope/轮询的 filter 行为符合定稿；键盘/`aria-expanded`；旧载荷缺 `statusCounts` 不崩溃；claimable 不显示假 0% 进度；`counts.doing` 合并值绝不拿来当单态。
6. **lore 矩阵**：scope 级 mock 验证 `get(name, agent)` 被调用且无作用域回退；每个被提示的工具逐名可见；仅 `.lore` 目录但无 map、map 是目录、cwd 缺失/相对、探测抛错都静默；wiki/ask 条件独立；off 与工程模式组合按最终选择；提示长度上界与“静态初筛/可能缺失过期/以源码测试 git 为准”语义在场；模块本身零写调用、真实调用前后本插件不创建文件。
7. **旧契约变更**：T-33、环图相关测试与注释、相关 CSS 锁、设计文档状态同批更新；保留的 `systemPrompt.context` 恰 1、注册面/工具数/依赖不变由既有锁验证。

最重要的一句话给主代理：**先不要把 A5/A6/B2 当作“往现有注入里加字”——先确认并修好 rc.2 下这条注入到底有没有拿到当前 agent；否则实现完所有文案和状态机，真机仍可能一个字都看不到。**
```

#### [2] minimax-cn:MiniMax-M4（11077 字）

```text
## 三句话结论

1. **设计里"接线假设"有三条在 DSH 0.3.0-rc.2 上不成立或会直接打红**：`agent/request` 已被平台标注 `@deprecated / do not add new listeners`；`text()` 闭包其实**能拿到 agent**（`AssembleContext.agent`），根本不需要 `agentAtRegister`；用 `tools/post-execute` 拿工具结果会撞 ps10 契约锁（必须走 `tools/result`）。
2. **UI 与注入两处"改动"会打红一串既有行为锁**（默认折叠会抹掉「接手」按钮、删环图会打红环图腿与 CSS 锁、注入追加会撞 1150/1712 预算与负控① 的 700 字符窗口），设计档目前没有列出这些锁的同步更新。
3. 建议：**先做一条真机探针 + 载荷增量（低风险）→ 再做 UI 默认态（需你拍板并同步锁）→ 最后做常驻指令/提醒/lore（需重排预算）**；提醒重置判据必须改成"写门真的写成功"，不能用 `result.isError`。

以下为只读审查结论（未改任何文件）。证据均为本次实读；平台侧读的是 `D:\DSH-Desktop-Official\resources\app.asar\dsh\node_modules\@deepseek-ai\*`（0.3.0-rc.2）。

---

## 一、三个硬伤与替代方案

### 🔴 H1 · `agentAtRegister` 这条腿可能是空的，而平台已经给了正确的入口

- 现状：`lib/index.mjs:2415-2421` 用 `ctx.get?.("agent")` 取注册期 agent，`if (!sidAtRegister) return ""`。而本仓 bundle 把插件插在**全局**（`cordis.patch.yml:18-21`），预设不再装配本插件（`lib/index.mjs:2796-2797` 注释）。
- 平台事实：服务名是 **`agents`**（注册表，`dsh-agent/src/index.ts:304` `super(ctx, 'agents')`）与 `agentLoop`（`dsh-agent-loop/src/index.ts:203`）；我读过的包里**没有名为 `agent` 的服务**（未穷举全部平台包，标**待实测**）。
- 同时，`lib/index.mjs:2404-2405` 那句「宿主 `AssembleContext` 无 agent 字段」在 0.3.0-rc.2 **已不成立**：`dsh-agent/src/runtime-types.ts:18-25` 声明 `AssembleContext.agent?: Agent`，`dsh-agent/src/dispatch.ts:174-176` 的 `assembleContextFor()` 返回 `{ agent, session, scope: agent, signal }`；官方 timeline 同版本正是这么用的（`dsh-timeline/src/guidance.ts:54` `text: ({ agent, signal })`、`reminders.ts:84` `text: ({ agent })`）。
- 风险：若 `ctx.get("agent")` 取不到，则 `text()` 第一行就返回空串 ⇒ **anti-drift 行 + 台账摘要 + 工程便签在真机上整条不出现**；而 `test/anti-drift.test.mjs:1047` 的假 ctx（`get: n => n==="agent" ? agent52 : null`）把它掩盖了。设计 FR-A4/FR-B2 全部建立在 `agentAtRegister` 上，等于建在沙上。
- **替代方案**：`text: (context) => { const agent = context?.agent ?? agentAtRegister; ... }`（零参调用仍要容错，见 H3），子代理判据用 `agent.session.header.origin === "subagent"`（平台口径，`dsh-timeline/src/delegation.ts:14-16`），cwd 用 `agent.session.header.cwd`（跟 `ledgerWsOf` 的"绝不回落 `process.cwd()`"口径，`lib/index.mjs:2887-2892`），工具可见性用 `context.scope`。
- **先做探针**：装配期打一行 `typeof ctx.get?.("agent")` + 在 `text(context)` 里打 `context?.agent?.id`，真机确认后再动设计。

### 🔴 H2 · 提醒的三处接线判据不成立

| 设计写法 | 平台事实（0.3.0-rc.2） | 后果 / 替代 |
|---|---|---|
| `agent/request` 计数（设计档 §D-A6、FR-A4） | 事件存在，但**已 `@deprecated`：「Retained for existing listeners; do not add new listeners」**（`dsh-agent/src/runtime-types.ts:363-374`）；且它是**每请求尝试**面（重试会重复触发），timeline 靠 `if (state.step === step) return` 去重（`reminders.ts:101`） | 改用 **`agent/pre-step`**（`runtime-types.ts:339-351`，每"提议的一步"一次、payload 带 `agent/turn/step/signal`）；必须 `const d = await next()` 提到 try 外并**原样返回**（本仓已有同款教训：`lib/index.mjs:2651-2656`）。pre-step 还能让本步的 assembly 立刻看到更新（`agent/request` 在 assembly **之后**才跑） |
| `tools/result` 判"成功"用 `!result.isError` | 事件存在且是 `@mode emit`、**监听器失败被平台隔离**（`dsh-tools/src/events.ts:42-49`）✓；但我们的写门拒写是**正常字符串返回**：`writeResultText` 拒写文案 = `tool + " 拒写（**没有写入任何内容**）：…"`（`lib/tool-tasks.mjs:527-547`），`noWs` 同理 | `isError` 恒为 false ⇒ **写门拒写也会把 stale 清零**，等于骗模型"已落账"。替代：在 `lib/tool-tasks.mjs` 导出与 `writeResultText` 同源的纯谓词（如 `isTaskWriteOkText(tool, text)`），监听器只调它；不要在 index 里另写一份正则 |
| （若为了拿结果改用 `tools/post-execute`） | ps10 钉死 `ctx.on("tools/post-execute"` **恰 1 处**（`lib/contract-baseline.mjs:1030-1040`，`test/platform-surface.test.mjs:85` 同源） | 第二处注册 = **契约锁立刻红**。必须走 `tools/result`（或并进既有那一个监听器体） |

补充（同一批）：
- **每步重复**：`text()` 每步至少跑两次 —— `assemble()` 解析一次（`dsh-system-prompt/src/index.ts:797-800`），请求准入时 `refreshContext()` **再跑一次**（同档 `:664-684`）。⇒ 计数/清零**绝不能放在 `text()` 里**（设计已对，但要写进"防偏离"）；且提醒文案必须是**不含计数的固定串**——平台对 runtime context 快照做 `deepEqualJson` 去重（`dsh-agent-loop/src/runtime-context.ts:76-92`），文本一变就**新增一条 user 消息**进历史。
- **状态泄漏**：用 `Map<Agent,…>` + `agent/disposed` 清理（事件存在，`runtime-types.ts:296-300`）或 `WeakMap`（不可遍历，清理只能靠事件）；fiber dispose 时清空（timeline 用 `ctx.effect`，`reminders.ts:133-144`）。
- **长期挂提醒**：达到阈值后每步都渲染同一行。建议**冷却**（提醒一次后再 +N 步才再提醒），并写成可失败的成对断言。
- **上下文可选性**：我们的 context **没有 `required: true`**（timeline 两个 context 都设了）。部署若 `includeRuntimeContext:false` 或调 `suppressRuntimeContext()`，非 required 的 context 会被**整条丢掉**（`dsh-system-prompt/src/index.ts:664-684, 753-818`）⇒ 现有注入与新提醒会静默消失。建议同批加 `required: true`（不触碰 ps10 的字面计数）。

### 🔴 H3 · 注入预算与既有行为锁没算账

- 预算现状：标准模式合计硬顶 `INJECT_TOTAL_MAX_CHARS = 1150`（`lib/index.mjs:175`），工程模式 `1712`（`:236`），`assembleInjection` **超限先砍摘要**（`:192-222`），`composeInjectionForMode` **只裁便签、base 一个字不裁**（`:314-331`）。
- 加 ≤600 字符常驻指令 + ≤500 字符 lore 提示 + 提醒行 ⇒ 要么把摘要裁掉（结构化台账读数先死），要么超 1712。
- 会红的既有腿：
  - `test/anti-drift.test.mjs:1063` `assert.ok(eng52.length <= 1712, …)`（字面量，不是派生常量）；
  - `:1054-1065` 标准模式"不含 `[规划]`"、工程模式 `startsWith(std52)`、`tail52.startsWith("\n[规划] 当前：")`、翻回标准模式逐字相等；
  - `:981` `ctx.systemPrompt.context({` 之后 **700 字符窗口内必须出现 `renderAntiDriftLine`**（`/[\s\S]{0,700}?renderAntiDriftLine/`）——在 `text()` 里把 lore 探测/提醒拼装插到 `renderAntiDriftLine` 之前且超过 700 字符 ⇒ **假红**；`:978` 另有 section 段 500 字符窗口的负向锁；
  - `:1052` `captured[0].text()` 是**零参调用** ⇒ 改成 `text: (context) => …` 后必须容忍 `context === undefined`。
- **替代方案**：新增一个显式分段的纯函数（如 `composeInjection({ adLine, taskLine, directive, reminder, planningCard, loreLine, engineering })`），每段有独立上限 + 新总上限；`assembleInjection` / `composeInjectionForMode` 保持导出与语义不变（既有测试继续对拍），**优先级明确为：anti-drift 行 > 台账摘要 > 便签 > 常驻指令 > lore > 提醒**；同步更新上述三条断言（改成从导出常量派生，不写死 1712）。

---

## 二、逐题回答

### Q1 · 事件接线（见 H1/H2）
- 成立：`tools/result`（emit，失败被隔离，scope-filtered by `exec.agent` ⇒ 需要 `{global:true}`）、`agent/disposed`、`agent/created`、子代理判据 `session.header.origin === "subagent"`。
- 不成立/需改：`agent/request`（弃用 + 每尝试触发）、`ctx.get("agent")`（待实测）、`result.isError` 作为"写成功"判据。
- 防"每步重复/噪音"三条：计数放事件不放 `text()`；同 `(turn, step)` 去重；提醒固定文案 + 冷却。
- 防"改模型请求"：waterfall 里先 `const d = await next()`（提到 try 外）再观测，**原样返回**；监听器体整体 try/catch，异常只吞（`agent/created` 抛错会让创建失败，本仓注释已写明）。

### Q2 · UI / payload 与契约锁
- **payload 增量本身安全**：`buildScopeView` 已有 `scoped`（`lib/tool-tasks.mjs:374-413`），加字段不碰旧字段；`counts.doing = 在做+已接手` 的坑已核实（`lib/tasks.mjs:387-388`）。
  - ⚠️ 补一条：`readTasksView` 允许 `status = null`（畸形行，`lib/tasks.mjs:170`）且有 `counts.unknown` ⇒ `statusCounts`/`progress.total` 必须显式处理 unknown（要么单列 `unknown`，要么断言 `total = 五态 + unknown`），否则百分比会静默错。
  - ⚠️ 语义变化：现有环图按 `payload.ledger`（**全账本**）数五态，新分段条按**当前 scope** ⇒ 全账本五态分布会消失，建议在「全部」chip 或次级行保留。
- **默认折叠会打红既有腿并丢功能**：`collapsed` 行**不渲染任何动作按钮**（`lib/client.js:2834-2847`）⇒ 待接手区的「接手」在默认态**不可见**（`T-17` 真实渲染腿会红）；`T-13`（两个复制按钮）、`④-a`（默认展开/全部收起切换）同样受影响。
  - 建议：**默认仍展开**，只把「已完成」分区默认折叠 + 新增**按行**展开（`openId` 只控制详情块，**不能复用**——需另加 `expandedIds`），或在折叠行里保留「接手」按钮。
- **删环图 = 删一整条既有腿**：`④-b 环图腿`（`test/tasks.test.mjs:1455-1499`：图例五条逐字、中心总数、五段配色、弧长和、空集不渲染）+ `T-4a⑤` 要求 `.tc-tasks-donut` 的 CSS 规则必须在场（`:971-976`）。删组件但留 CSS 才不红；必须作为**有意改锁**登记。
- 客户端还有静态锁：`T-4a③` 禁 `readFileSync(`/写盘/`localStorage.`/`sessionStorage.`/`indexedDB.`/`document.cookie=`/`"tasks.json"` 字面（`:925-936`），`T-4a④` 禁 `LEDGER_FILE`/`resolveTasksPath` 等（`:863-870`）；`.tc-` 规则禁硬编码白/黑底色（`:986-990`）。**新 UI 只能纯渲染 + 纯过滤，不得引入解析/存储。**
- **客户端其实可测**：已有 `node:vm` 空载真实 bundle + 带状态 hook 桩（`test/tasks.test.mjs:1065-1121`）。设计档 FR-A5 说"若不可直接渲染则用源码锚"是**低估**——请直接写真实渲染断言 + 变异自证。

### Q3 · 与 Timeline 同会话的冲突（建议具体化）
- 事实：timeline 静态 section 明写「Before substantive multi-step work, reuse the goal's tree or start one with timeline_tree」（`guidance.ts:16-24`），并在 **同一事件面、同一阈值 24** 上注入 "Task progress checkpoint…"（`reminders.ts:79-90`）；它还按 agent 屏蔽 `todo_write`（`guidance.ts:167`、`ctx.tools.guard`）。
- 建议（不读它的私有存储，只用**工具名可见性**，与 lore 同一机制）：
  1. `ctx.tools.get("timeline_tasks", context.scope)` 可见 ⇒ 常驻指令改为**分工句**（"工作区 tasks.json 是跨会话持久账本；Timeline 是会话级执行视图；检查点两边都更新"），**不要**写"开工前先 task_list"这种与 timeline 冲突的祈使句；
  2. 提醒去重：timeline 工具可见时**不提醒**或阈值 ×2（避免同一步两条 checkpoint 互相矛盾）；
  3. 明确不做：不读 timeline 记录、不改它的 mask、不碰 `todo_write` 拦截。

### Q4 · lore 探测的作用域 / cwd / 文案
- **作用域 API**：`ToolsService.get(name, scope?)` / `getAll(scope?)`，scope = **观察作用域（agent）**，省略 = unscoped 视图（`dsh-tools/src/index.ts:363-389`）。⇒ 必须传 `context.scope`（= `AssembleContext.scope`，与 `agent` 同源）；**不要**无参兜底、**不要** `getAll` 兜底（任一名字在决定作用域里有多个定义就整表抛 `ToolCompositionError`，且每步列全表）。`get` 还会抛 `ToolRegistryUnavailableError`（root 缺失/卸载）⇒ try/catch ⇒ false（设计已对）。
  - 边界补记：**PTC root** 下 `get` 只返回 program entry（`:366-372`）⇒ lore 工具"不可见" ⇒ 提示不出现（fail-open，可接受，但请写进边界）。
- **cwd**：用 `agent.session.header.cwd`（`ledgerWsOf` 口径），**不要**用 `adHint()`（它回落 `process.cwd()`，`lib/index.mjs:2379`）——否则会在插件进程目录上探测。
- **文件面**：`existsSync` 对目录也为真 ⇒ 用 `statSync().isFile()`；只查 `.lore/map.json` / `.lore/wiki/.manifest.json` 固定名（设计 ✓）。
- **一致性风险**：文件存在 ≠ map 新鲜（dsh-lore 只比 `map.generated.sha` 与 git HEAD，未提交改动不重建；重建失败/超时返回旧图）+ 工具可能返回 notice/degradation ⇒ 提示必须允许"工具可能返回 notice"，并保留"以源码/测试/git 为准"的限定（设计 ✓）。另：提示文本语言要与 `lib/prompts/engineering.md` 一致（避免中英混排）。
- **预算**：lore 段会与便签抢 1712（`composeInjectionForMode` 只裁便签）⇒ 优先级必须低于便签（见 H3）。
- **频率**：`text()` 每步 ≥2 次 ⇒ 每次 2 个 stat + 2 个 `get`；可按 ws 做进程内 memo，用平台 `tools/change` 事件失效（`dsh-tools/src/events.ts:50-64`；注意"included registry 后续增删不发事件"，故 memo 只作优化不作判据）。

### Q5 · 测试、实施顺序与验收（补可失败断言）

**必须补的锁同步（设计档目前没写）**
1. 新增顶层 `test(` 或新测试档 ⇒ `docs/test-lifecycle.md` ⊕ `test/guard-e.test.mjs` T-E19 ⊕ `AGENTS.md §五` 档数 **三处同批改** + 三闸一起跑（doc-hygiene / test-lifecycle / release-check）。设计只说"不新增测试文件"，但**改既有档的顶层用例数是同族事件**。
2. 新增 `lib/*.mjs` 会被 ps7（`lib/contract-baseline.mjs:886-922`，扫 lib 顶层 `.mjs`）与 `T-15`（`test/tasks.test.mjs:766-828`，扫 lib 全部代码档）扫到 ⇒ 新叶子必须零 `ctx.tools.register(` / `systemPrompt.section(` / `register(textTool({` / `todo_write` / `todos` / `sessionProjections` / `useProjection` 字面与点号读，import 只许 `node:` 与相对路径。
3. 改 client.js ⇒ `T-4a③/④/⑤`、`④-a/④-b/④-d`、`T-13`、`T-17` 逐条复核（上面已列）。

**建议补的可失败断言（成对，删实现必红）**
- 提醒：阈值前不提醒 / 达到阈值提醒 / **写门拒写不清零**（喂 `writeResultText` 的拒写文案）/ 成功清零 / 同 `(turn,step)` 不重复计数 / 子代理不提醒 / `ledger.mode=off` 不提醒 / 无未完成项不提醒 / 冷却期内不重复。
- 注入：`ledger.mode=off` 无台账段；标准模式含常驻指令且**摘要不被裁**（用 `assembleInjection` 的 1150 边界夹具）；工程模式总长 ≤ 新上限（**从导出常量派生**，不写死）；`text(undefined)` 不抛；`context.agent` 存在时用它而非 `agentAtRegister`（给两个不同 agent 的夹具，断言按 context 走）。
- payload：`statusCounts` 五态 + `unknown` 与行复算逐项相等；存在「已接手」时不得并入「在做」；`progress.percent` 边界（total=0 / 全完成 / 含 unknown）。
- lore：矩阵七格（设计已有）+ **`tools.get` 抛错 ⇒ false 且不冒泡** + `getAll` 不得被调用（用计数桩）+ PTC/无 scope ⇒ 无提示 + 文件是**目录**时判不可用。
- UI（真实渲染）：默认态下第一条任务可见 / 已完成分区默认折叠 / 筛选空态文案 / 「接手」在待接手区**可见**（若采纳默认折叠则必须保留该按钮）/ 展开后 `check`·归属·动作齐全。

**建议实施顺序**
1. **探针批（零改动）**：确认 `ctx.get("agent")`、`text(context).agent`、`agent/pre-step`、`tools/result` 四件事在真机的形态；顺带确认 `required: true` 的必要性。
2. **批 A1（低风险）**：payload `statusCounts`/`progress`(+unknown) + 客户端只读分段条 + 测试。
3. **批 A2（需拍板 + 改锁）**：UI 默认态/筛选/折叠/去环图。
4. **批 A3（需重排预算）**：常驻指令 + 提醒（新纯函数 + 事件接线 + `tools/result` 成功判据）。
5. **批 B（独立）**：lore 探测纯函数 + 矩阵测试 → 再接注入。
6. 收口：三闸 + 全量 + 文档状态行 + CHANGELOG 计数行。

---

## 四、我未能证实、需探针的点（如实标注）

- `ctx.get("agent")` 在真机是否可得：**待实测**（我读过的平台包里只有 `agents`/`agentLoop` 服务；未穷举全部包）。
- `agent/pre-step` 与 `tools/result` 在本仓全局挂载下是否需要 `{global:true}` 才能收到全部 agent 的事件：**待实测**（平台文档说这些面是 scope-filtered，timeline 用 `{global:true}`）。
- 提醒/指令每次文本变化会新增一条 runtime-context user 消息（`runtime-context.ts:76-92`）——去重与历史膨胀的**量级**需真机读一次会话日志确认。

（本次审查全程只读：读文件、glob/grep、contractWatch；未写入、未运行测试。）
```

#### [3] fangzhou-codeplan:kimi-k3.1-pro（10414 字）

```text
## 三句话结论

1. **方向可行，但不建议按当前初稿直接实施**：事件时序基本成立，真正的问题是「注册时 agent 闭包、写成功判定、提醒重复、工具作用域、预算和 UI 展开状态」。
2. **看板改造不破坏存储与写门**；新增 payload 字段可向后兼容，移除大环图、默认紧凑也合理，但现有环图/默认展开测试要有意改写，不能为保绿而保留旧行为。
3. 我建议：**提醒改为 `agent/pre-step + rev 变化检测`，lore 首版明确为 native 直接工具可见的保守联动，Timeline 与台账采用“双层、不同写入频率”的分工**。以下是 **t-29 只读评审结果**，未改文件。

---

# 一、必须先改的硬伤

## 1. `agentAtRegister` 是旧假设；0.3.0-rc.2 已直接给当前 agent

当前实现捕获注册时的 agent 和 sessionId：

- [lib/index.mjs:2415-2429](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/index.mjs#L2415-L2429>)

但 DSH 0.3.0-rc.2 的 `AssembleContext` 已包含 `agent?: Agent`：

- [dsh-agent/src/runtime-types.ts:18-24](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts#L18-L24>)
- 实际装配也传入当前 agent：[dsh-agent-loop/src/agent.ts:286-307](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts#L286-L307>)

**替代方案：**

```js
text: ({ agent } = {}) => {
  const sid = agent?.session?.id
  const cwd = ledgerWsOf(agent) // 无 cwd => null，绝不退 process.cwd()
  const isSubagent = agent?.session?.header?.origin === "subagent"
  // ...
}
```

- 注册时的 `agentAtRegister` 只可作为旧宿主兼容回退，不能作为首选。
- 新增的常驻指令、提醒、lore 提示都对 worker 关闭；现有摘要是否保持原行为可单独决定。
- lore 初稿虽写“不要回落 `process.cwd()`”，却又让使用 `adHint`，而它会回落进程目录：[lib/index.mjs:2379](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/index.mjs#L2379>)。这里必须改用 `ledgerWsOf`。

另外，当前 context 没有 `required:true`，所以“每轮常驻”在 runtime context 被关闭时并不成立。建议：

- 若坚持“必见”，给现有唯一 context 增加 `required:true`，并明确这是有意行为变化；
- 否则把需求降级为“启用 runtime context 时每步可见”。

---

## 2. `tools/result.isError=false` 不等于任务写成功

本仓写门拒绝时，工具仍返回普通字符串，例如：

- [lib/tool-tasks.mjs:527-546](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/tool-tasks.mjs#L527-L546>)
- 无 cwd、rev 冲突、证据不足等也走正常文本返回：[lib/tool-tasks.mjs:600-688](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/tool-tasks.mjs#L600-L688>)

因此初稿的“`!result.isError` 就重置”会把**拒写、无 cwd、非法迁移**都当成功。

### 我建议的替代：不监听 `tools/result`，观察 `rev`

在现有 `readTasksView(cwd)` 后做幂等更新：

```text
同一 agent、同一 workspace：
  rev > lastRev  => 台账确实被维护，stale=0
  rev === lastRev => 不变
  rev 降低或 malformed => 只重建基线，不算写成功
```

优点：

- 不需要解析模型可见文本；
- 能覆盖工具、slash 命令、侧栏 `task_claim`；
- 其他会话维护同一工作区台账时也会重置，符合“这本账有人维护”的目标。

若必须只认“本代理自己的成功写入”，则应在 `makeTaskTools` 内基于 `r.ok===true` 增加内部回调，**不要 sniff 成功文案**；但跨会话 `rev` 方案更简单。

---

## 3. `agent/request` 可用但已弃用；异常不能一刀切吞掉

DSH 源码明确标记：

- `agent/request` “Retained for existing listeners; **do not add new listeners**”：[runtime-types.ts:353-374](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts#L353-L374>)

实际时序是：

```text
初次 assemble context
  → agent/pre-step
  → agent/request
  → refreshContext
  → 真正模型请求
```

证据：[agent.ts:286-307](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts#L286-L307>)、[agent.ts:423-461](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts#L423-L461>)。所以 Timeline 同款计数可以在当前请求的 refresh 中生效，并非必然晚一步。

**推荐改用 `agent/pre-step`**：

```js
const decision = await next()       // 必须在 try 外，宿主异常原样传播
try {
  if (!signal.aborted && decision.kind === "enter") {
    // 按 turn/step 去重并计数
  }
} catch {
  // 只吞自己的跟踪异常
}
return decision                     // 原对象返回，不改 messages
```

这里数的是“已接受的工作步”，对维护提醒已经足够，不必追求计费级模型请求口径。

**禁止**把 `await next()` 包进“异常全吞”的 catch，否则可能掩盖下游模型/步骤错误，违背“不修改请求、fail-open”的原意。

---

## 4. 初稿会在 24 步后每步提醒，与自己的“不刷屏”决策冲突

初稿一方面否决“每次请求都重复强提醒”，另一方面选择 `stale >= 24`，结果是第 24、25、26……步都提醒。

建议首版：

- 每 turn 第 24 步提醒一次：`stale === 24`；
- 成功写账后重置；
- 新 turn 重置；
- 同一 turn/step 的重试去重；
- 如日后证明一次不够，再改成每 24 步周期提醒。

提醒文案也不要断言“当前有未落账进展”，因为只凭步数无法知道是否有实质变化。建议：

> 已连续 24 步未写工作区台账；若有实质进展、范围变化或阻塞，请在安全检查点用 task_update/task_done 记录；无变化无需空写，完成答复前核对 task_list。

---

## 5. 现有 compose 不支持“标准模式提醒”，预算也没有闭环

当前 `composeInjectionForMode` 在非工程模式直接返回 base：

- [lib/index.mjs:302-330](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/index.mjs#L302-L330>)

所以把 reminder 作为第四参数追加，**标准模式根本不会出现**。

同时现有预算是：

- 标准 base ≤1150；
- 工程 base + planning card ≤1712。

新增台账指令 600、lore 500、提醒一段后，不可能仍宣称“不超过现有总预算”。

### 建议

改成显式的可选段装配器：

```text
固定台账指令
+ 现有 base
+ 工程 planning card（仅工程）
+ lore hint（仅工程且可用）
+ reminder（标准/工程均可）
```

- 保留现有 base 和 planning card 的裁剪语义；
- 新固定段各自有硬上限，不做半截截断；
- 新总上限由常量相加得出：
  - 标准：`1150 + 600 + REMINDER_MAX + separators`
  - 工程：`1712 + 600 + 500 + REMINDER_MAX + separators`

这比“超限时截掉提醒”更可测，也不会悄悄丢失不确定性限定句。lore 需求中的“不超过现有总预算”必须同步修订。

---

# 二、Timeline 共存：只写“定位不同”还不够

Timeline 当前要求：

- 开工前复用/创建 tree；
- 检查点更新 leaf；
- 最终保存并 `timeline_pull`：[guidance.ts:16-24](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-timeline/src/guidance.ts#L16-L24>)

初稿又要求同一时点 `task_list/task_add/task_update/task_done`，会形成**双重强制维护、双重收尾**，不是单纯措辞冲突。

建议把提示写成明确的四层规则：

| 时点 | Timeline | 工作区台账 |
|---|---|---|
| 开工 | 复用当前会话执行树 | 先读跨会话旧账、决策与交接项 |
| 细步骤 | 更新执行 leaf | 不为每个 leaf 重复建任务 |
| 实质里程碑 | 可同步更新执行树 | 仅记录范围变化、决策、阻塞、证据、归属 |
| 收尾 | 按 Timeline 规则保存/pull | 最后核对一次持久证据与未完成项 |

核心句应是：

> Timeline 管当前会话执行粒度；tasks.json 管跨会话持久事实与交接。不要为每个 Timeline leaf 重复建 task，只在持久事实变化时写台账。

不探测、不读取 Timeline 私有数据是对的；保留“若启用”的条件文案即可。

---

# 三、UI / payload：方案合理，但状态机需要重画

## 1. 当前 `rowsCollapsed + openId` 无法实现设计中的逐行展开

现有行为：

- `rowsCollapsed=false` 默认全部展开：[lib/client.js:3020-3023](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/client.js#L3020-L3023>)
- collapsed 时连“看详情”等动作也不渲染：[lib/client.js:2834-2848](<D:/workspace/dsh-plugins/dsh-thincoder-suite/lib/client.js#L2834-L2848>)

因此默认紧凑后，仅设置 `openId` 仍打不开行。

建议拆成：

```text
bulkMode: all | custom
expandedIds: Set<taskId>
detailId: taskId | null
collapsedGroups: Set<sectionKey>
activeFilter
```

- 默认 `bulkMode=custom`、`expandedIds=空`；
- 单行自己有 chevron/标题按钮，可展开 check、归属和动作；
- `detailId` 控制现有的人话/文档/核验进度；
- 全部展开/收起只控制 row，不混淆 detail；
- 切 scope 时重置 filter、expandedIds、detailId、collapsedGroups；
- 不要把整行做成包含嵌套按钮的 `<button>`，用独立行头按钮避免非法嵌套。

`TasksBoardBody` 目前被当普通纯函数直接调用，**新增 hooks 必须留在 `TasksTab`**，不能在 body 里直接加 `useState`。

## 2. 默认紧凑、完成区折叠、移除大环图是合理取舍

它们不会改 `tasks.json`、写门或 host API 旧字段。受影响的主要是既有行为测试：

- 默认行展开断言：[test/tasks.test.mjs:1419-1452](<D:/workspace/dsh-plugins/dsh-thincoder-suite/test/tasks.test.mjs#L1419-L1452>)
- 环图断言：[test/tasks.test.mjs:1455-1499](<D:/workspace/dsh-plugins/dsh-thincoder-suite/test/tasks.test.mjs#L1455-L1499>)

这些应按新需求**有意替换**为紧凑行、分段条、完成区折叠测试，不属于“为了过测试而绕锁”。

旧 payload 兼容建议选一种明确策略：

- `statusCounts/progress` 完整且校验通过才画分段条；
- 缺失或形状非法时隐藏分段条、保留文本计数；
- **不得把缺失当 0**，也不要再复制一套五态计算逻辑。

顶部进度应明确是**当前 scope 总进度**，filter 只过滤列表，不反向改变顶部口径；否则“host scope 派生”与“随筛选一致”互相矛盾。

另外，筛选 chips 目前缺「待办 / 已接手」两个独立状态。建议补齐五态 + 待决策，或明确提供“在办”合并筛选项，不能让五态中两态无法单独筛选。

“首屏可见第一条任务”无法靠 node:vm DOM 断言充分证明，仍需一次真实侧栏宽度下的视觉验收。

---

# 四、lore 探测：当前设计会误报，也会漏报

## 1. 必须传当前 agent；禁止无 scope 回落

真实签名是：

- `tools.get(name, scope)` / `getAll(scope)`，scope 就是当前 agent：[dsh-tools/src/index.ts:339-389](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tools/src/index.ts#L339-L389>)

因此只能：

```js
tools.get("lore_map", agent)
```

不能退回无参 `get()`，否则可能把别的作用域或全局工具当成当前 agent 可用。

PTC root 只直接暴露 `run_code`：

- [dsh-tool-registry-ptc/src/index.ts:103-109](<D:/DSH-Desktop-Official/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tool-registry-ptc/src/index.ts#L103-L109>)

所以首版应明确：**只支持 native 直接可见工具；PTC 下静默不出提示**。若要支持 PTC，需要上游提供公开的 binding 可见性查询，不能靠无 scope fallback 猜。

## 2. 探测了 `lore_map`，不代表能推荐其余工具

当前初稿只查 map/ask，却同时推荐 context/impact/tour。agent-local deny 可以只隐藏其中一部分。

建议返回能力集合：

```text
map / context / impact / tour / ask
```

提示只列当前实际可见且有对应产物支持的名字。每个被隐藏的工具都应有“不得出现在提示中”的负向测试。

## 3. cwd 和文件语义需要定稿

dsh-lore 自身会从 cwd 向上寻找 `.lore`，还会查 registry/loreRoot：

- [dsh-lore/lib/tools.mjs:329-354](<D:/workspace/lore/plugin/dsh/lib/tools.mjs#L329-L354>)
- [dsh-lore/lib/tools.mjs:439-478](<D:/workspace/lore/plugin/dsh/lib/tools.mjs#L439-L478>)

初稿只查 `<cwd>/.lore/map.json`，因此在“会话 cwd 是仓库子目录”时会漏报。首版可接受这个**保守漏报**，但必须写明；不要宣称覆盖了 lore 的真实寻仓能力。

文件检查还需统一：

- 用 `stat/access` 验证普通可读文件，不能只 `existsSync`；
- 若保留“越出工作区不可用”，应 realpath 后做 containment 检查；
- relative cwd 按不可用，不能解析到进程 cwd；
- “map 损坏 ⇒ 提示不出现”与“只 stat、不解析”无法同时成立。建议改为：**损坏仍可能出现提示，lore 工具自行返回 notice/degradation**。

最后，lore 查询并非绝对零写：HEAD 变化时它会自动重建地图：

- [dsh-lore/lib/tools.mjs:17-22](<D:/workspace/lore/plugin/dsh/lib/tools.mjs#L17-L22>)
- [dsh-lore/lib/tools.mjs:214-221](<D:/workspace/lore/plugin/dsh/lib/tools.mjs#L214-L221>)

提示和设计应写成：

> 本插件不主动调用、不生成、不刷新；dsh-lore 工具自身可能按其新鲜度策略重建 `.lore/map.json`。

---

# 五、必须补的可失败测试与实施顺序

## 关键测试

### context / 提醒

1. 同一注册闭包先后传 agent A/B，分别读自己的 sid/cwd，不串状态。
2. worker 不出现新增常驻指令、提醒、lore；`ledger.mode=off` 只关闭台账段，不误关工程 lore。
3. `next()` 返回对象保持同一引用；下游异常原样抛出；`next()` 恰调用一次。
4. 同 turn/step 重试不重复计数；第 23 步无提醒、第 24 步一次、第 25 步无；新 turn 重置。
5. 写门拒绝且 rev 不变不 reset；rev 增加才 reset；malformed/rev 回退不误判成功。
6. context 在一次 step 的 assemble + refresh 两次求值中不重复段、不增加 stale。
7. 空账本、全完成、off 均无提醒；提醒不得强制“无变化也写”。

### UI / payload

8. 五态 + decision 夹具中，五态计数之和等于 scope total，`done/total/percent` 可由行复算；特别证明「已接手 ≠ 在做」。
9. 老 payload 缺字段、字段为 null/负数/字符串时无崩溃、无假 0 色块。
10. 默认只有单行；一次点击出现 check/归属/动作；再一次出现完整 detail；全部展开/收起可逆。
11. 每个状态筛选、待决策、未完成、空结果都命中正确集合；切 scope 后筛选与展开状态确实重置。
12. 完成区默认折叠但计数可见，展开后 evidence/copy/claim 行为不变。
13. 无新增 localStorage/sessionStorage 写入；首屏另做真机视觉验收。

### lore

14. `tools.get` 必须收到当前 agent；PTC 只暴露 `run_code` 时无提示，且无 scope fallback 不被调用。
15. context/impact/tour/ask 任一不可见时，其名字不得出现在提示里。
16. 无 cwd、relative cwd、目录冒充文件、权限异常、realpath 越界、stat 抛错均无提示。
17. map/wiki 损坏按定稿后的语义测试，不再要求“仅 stat 却能识别损坏”。
18. context 渲染前后 `.lore` 文件哈希/mtime 不变，证明本插件探测本身零写入。

## 推荐实施顺序

1. **共享前置**：先把 context 改为当前 agent 回调，并重做可选段装配与预算；否则 A3/B2 会反复返工。
2. **批 A1**：host `statusCounts/progress` + 复算/旧载荷测试。
3. **批 A2**：客户端状态机、分段条、筛选与折叠；同批更新旧环图/默认展开测试。
4. **批 A3**：`agent/pre-step`、rev 检测、常驻指令和一次提醒；走真实 `apply()` 捕获 context 做集成测试，而非只测纯函数。
5. **批 B1/B2**：scoped 工具矩阵、文件探测、lore 文案，再接工程模式。
6. **收口**：定向测试后跑全量 `npm test`；文档变更同跑 `doc-hygiene / test-lifecycle / release-check` 三闸。

特别提醒：**不新增测试文件并不等于不触发生命周期闸**。在既有文件增加顶层 `test(` 也要同步 `docs/test-lifecycle.md`、`test/guard-e.test.mjs` 和必要的计数声明。对于提醒和 lore 两个独立模块，我建议允许新测试文件并按硬门登记，别把大量场景硬塞进旧测试块。

---

## 文档定稿前还要直接修正的矛盾句

- lore §1.3 仍写“待 wiki 生成后验证”，但 §1.1 已有最终实测，应更新。
- lore §5.2 的“map 损坏提示不出现”与只 stat 的方案冲突。
- 任务 D-A6 的“不每次重复”与 `stale >= 24` 冲突。
- lore FR-B2 的“用 `adHint` 但不退 process.cwd”与现有实现冲突。
- lore N-B4 的“不超现有预算”与新增 500 字符段冲突。
- 任务 US-A4 的“随当前筛选一致”与 host 仅按 scope 派生需统一口径。

**总评：保留 A/B 两批的产品方向，先把上述六处机制改掉，再进入实施。**
```

#### [4] zai-codingplan-v2:glm-5.3（9773 字）

```text
所有证据链已闭合。整理最终评审报告。

## 三句话结论

1. **两个设计都建在一根已经断掉的电线上**：现有唯一 `systemPrompt.context` 注入在 DSH 0.3.0-rc.2 生产环境**从未生效过**（`ctx.get("agent")` 在该平台不存在此服务，闭包恒早退返回空串；本工作区 2026-09-28 至今所有会话的 runtime-context 快照里只有 timeline 的段、从无 `thincoder:anti-drift`）——A5/A6/B 三批全部骑在这根死线上，必须先修接线再谈增强。
2. 设计选的计步事件 `agent/request` 在 0.3.0-rc.2 是 **@deprecated**（声明原文"Retained for existing listeners; do not add new listeners"），照抄 timeline 是抄了一个被豁免的既有监听器；应换 `agent/pre-step`（非弃用、载荷同形）。
3. 其余（UI 分层、载荷增量、lore 可选联动框架）方向正确、边界意识到位，但有四个需拍板的口径缺口：注入预算挤压（600 字指令 vs 1150 上限）、statusCounts 是否混计 decision 项、与 timeline 的双提醒软化、lore 文件探测的“只看 cwd 根”与 dsh-lore 实际“向上找”的子集关系。

---

## 一、硬伤（发现即需改设计，非建议）

### 硬伤 1：注入闭包死线 —— 设计的前置事实不成立

**证据链（两条独立线互相印证）**：

- 静态：DSH 0.3.0-rc.2 全平台（`app.asar/dsh/node_modules/@deepseek-ai/**` 的 src+lib、asar 根 `lib/`、`renderer/`）不存在任何 `provide('agent')` / `super(ctx, 'agent')`——cordis 的服务只有 `llm`、`subagents`、`systemPrompt`、`tools`、`agents`（注册表，`dsh-agent/src/index.ts:304`）。`lib/index.mjs:2415` 的 `ctx.get?.("agent")` 恒得 `undefined` ⇒ `agentAtRegister=null` ⇒ `sidAtRegister=undefined` ⇒ 闭包在 `lib/index.mjs:2421` 恒早退 `return ""`。
- 动态：解压本工作区全部 40 个会话日志（`~/.dsh/sessions/--D-workspace-dsh-plugins-dsh-thincoder-suite--/**/session.v4.jsonl.zstd`），凡含 runtime-context 快照的（2026-09-28 → 2026-12-16，覆盖批 34/36 开发期、0.2.x、0.3.0-rc.2），`sections[].name` 里 `timeline:maintenance`/`timeline:state` 出现过、**`thincoder:anti-drift` 出现 0 次**。静态 section（DISCIPLINE/MAIN_EXTRA）正常在系统提示里。
- 为什么现有闸门全绿：`contract-baseline.mjs` 的 ps10 与 `anti-drift.test.mjs` 负控①都是**源码子串计数**；`probeAntiDriftSurfaces`（`lib/anti-drift.mjs:1224`）只探 `ctx.systemPrompt.context` 这个**面**在不在，不探**线**通不通。这正是用户全局规矩 §五元规则说的“从未红过的检查”。

**修复方案（并入设计，建议作为批 A0）**：

- 0.3.0-rc.2 的运行时 AssembleContext **带 `agent`**：`dsh-agent/src/dispatch.ts:174` 的 `assembleContextFor(agent, signal)` 返回 `{ agent, session, scope, signal }`；timeline 两个 context 都靠 `text: ({ agent }) => …` 存活（`dsh-timeline/src/guidance.ts:42,54`、`reminders.ts:84`）——这就是可抄的正解。`lib/index.mjs:2404` 注释“宿主 AssembleContext 无 agent 字段（TL 实证）”是**过时结论**，应订正。
- 注册改为 `text: (ac) => renderThincoderContext(ac, deps)`，把纯函数导出可测；`ac.agent === undefined`（registry-only 装配）返回 ""。
- 连带两个必须一起改的注册参数（timeline 同款，见硬伤 3）：`interpolate: false`、`required: true`。
- **范围扩大要显式决策**：换成 `ac.agent` 后，注入面从“注册时会话”变为“本 profile 全部装配代理”（各工作区各读各的 `tasks.json`，无台账的出空段）；worker（`agent.session.header.origin === "subagent"`，判据与 `dsh-timeline/src/delegation.ts:14` 同源）要跳过摘要/指令/提醒。设计 §5.2 已有 worker 边界，但没意识到这是从“死线”到“全面生效”的行为面变化，需要写进状态与 schema 节。
- 验收必须含**真机探针**：重启后任一会话的 runtime-context 快照 `sections[].name` 含 `thincoder:anti-drift`（我这次用的就是这条判据，可直接抄进 t-39 验收单）。

### 硬伤 2：`agent/request` 是弃用 API，新监听器应走 `agent/pre-step`

`dsh-agent/src/runtime-types.ts:363-374`：`'agent/request'` 标注 `@deprecated Retained for existing listeners; do not add new listeners. Use agent.model.select() …`。timeline 是豁免的既有监听器，我们新加就是顶风。另外该 waterfall 对返回值有**严格校验**（`agent.ts:617-622`：provider/model/effort 与 selection 不符即 throw），监听器 catch 分支若返回 `undefined` 会直接 TypeError 打断请求——设计 FR-A4“异常只吞掉”的写法在这个事件上是错的。

替代：`'agent/pre-step'`（`runtime-types.ts:339-351`，waterfall，载荷 `{ agent, messages, turn, step, signal, modelSelection }`，非弃用，每步提案触发一次，时序上与 `agent/request` 一样晚于装配渲染、阈值语义不变）。安全模式必须写死：

```js
ctx.on("agent/pre-step", async (payload, next) => {
  const decision = await next()          // next() 自身异常必须自然传播，不得吞
  try { noteStep(state, payload) } catch { /* 仅包计步更新 */ }
  return decision                         // 任何路径都返回 next() 的原值
}, { global: true })
```

`tools/result`（`(exec, result)`，emit、listener 失败被平台容纳、`exec.agent`/`result.isError` 在位，`dsh-tools/src/events.ts:49`）与 `agent/disposed`（`runtime-types.ts:300`）都可用；本仓 `lib/silence-watchdog.mjs:283` 已有 `tools/result` global 监听先例。**建议把新增的三条监听器登记进 `contract-baseline.mjs` 的 EXPECT 表**（现在 ps10 只锁四张旧脸，新脸不锁就是下一根静默断线）。

### 硬伤 3：`interpolate` 严格模式是一颗待引爆的雷（修线时必须一起加 `interpolate: false`）

`dsh-system-prompt/src/index.ts:405-442`：默认对 context 文本做**严格** `{{variable}}` 插值——未注册变量名、畸形引用直接 `throw`，且 `resolveContext`（:445-451）对 text provider 的调用**无容纳**，异常沿 preStep 打断回合。摘要与 anti-drift 行嵌的是**任意任务标题/check 文本/目标原文**：只要哪天一条任务标题里出现 `{{…}}`（写设计文档的会话完全可能），回合就炸。timeline 两个 context 都设了 `interpolate: false`（`guidance.ts:47,53`、`reminders.ts:83`），我们复活闭包时必须同款。同理建议 `required: true`（用户关掉“可选运行时上下文”时保住这条纪律行——timeline:maintenance 就是这么做的；否则冲突场景下只剩 timeline 的声音，恰与设计目标相反）。

---

## 二、按提问逐项的评审意见

### Q1 其余：每步重复 / 状态泄漏 / 子代理 / 预算

- **每步重复**：context 是“每步一次 user-role 快照 + supersedes 声明”，常驻指令每步出现是设计意图，无重复渲染问题。可选优化：学 timeline 的 `WeakMap<AbortSignal, string>` 快照缓存（`guidance.ts:38`）——“一 turn 一快照”，还能省掉 admission refresh 的重复读盘（现状闭包每次求值读 tasks.json + config 两次盘，批 42 ⑩ 已记录该成本；lore 探测再加 2 stat + tools.get）。
- **状态泄漏**：`WeakMap<Agent,…>` + `agent/disposed` 清理 + 插件 `ctx.effect` 兜底（timeline 三件套，`reminders.ts:124-144`）——设计已具备，照抄即可。
- **子代理**：pre-step 监听器按 `session.header.origin === "subagent"` 跳过（已实证该字段存在且判据与 timeline `isWorker` 同源）；渲染面 worker 的 state 查不到自然无提醒，双保险。注意 FR-A3 的常驻指令同样会被 worker 的装配吃到（修线后）——要么在渲染函数里同样跳过 worker，要么接受并写进边界节。
- **预算挤压（设计未算账）**：标准模式总上限 `INJECT_TOTAL_MAX_CHARS=1150`（`lib/index.mjs:175`），adLine 典型 245、硬顶 512；再加 ≤600 的常驻指令后，**典型场景摘要只剩 ~305 字符**（768 预算被砍大半），最坏（adLine 512）摘要只剩 38。这不是“实施时再看”的事，是需要现在拍板的口径：建议指令在场时上限 +600（标准 1750 / 工程 2312），裁剪次序定为“先裁摘要行、再裁提醒行、指令与 adLine 永不裁”，并把 T-4e/T-4f 的夹具同步扩一档。
- 提醒行长度 ~100+ 字符也参与同一预算，FR-A4“超过时仅截断提醒文本本身”要落成显式优先级表，避免实现各自发挥。

### Q2：UI/payload 与契约锁

**会被翻红、必须同批复位的既有锁（设计 FR-A5/§6 只模糊带过）**：

| 锁 | 位置 | 影响 |
|---|---|---|
| 「默认展开腿」（用户 2026-10 定调） | `test/tasks.test.mjs:1347-1352` | 默认紧凑直接翻案，需改断言并在设计档写明“取代 §19.9 用户裁定” |
| T-33 全部展开/收起·默认展开 | `test/tasks.test.mjs:1419-1435` | 同上；变异自证注释也要改 |
| 环图腿（五段/中心总数/图例/空集不渲染） | `test/tasks.test.mjs:1455-1497` | 移除大环图 ⇒ 整块腿重写为“分段进度条腿” |
| 选择器清单含 `.tc-tasks-donut` | `test/tasks.test.mjs:971` | 同批改 |
| ps10 / 负控① / REGISTRATION_SURFACE_BASELINE | `lib/contract-baseline.mjs:1022-1045` | 不加 context 就不红；但建议**主动**把新监听器与 `interpolate:false`/`required:true` 写进 EXPECT |

- “默认紧凑 + 已完成默认折叠 + 去环图”本身合理（与用户本次诉求直接对应）；建议保留：环图退化为一枚小号总数徽标或并入图例行（设计已留此选项）、已完成区计数常显。无障碍（`aria-expanded`、非颜色传达）设计已写。
- **payload 兼容**：`views[scope]` 加 `statusCounts`/`progress` 是纯增量，旧客户端忽略——成立。真正要拍的是**口径**：`scoped` 数组里混着 `kind=decision` 条目，它们也有五态。`statusCounts.待办` 与 `progress.total` 是否把 decision 计入？两个选项都行，但 FR-A2 没写；测试夹具必须含“decision 处于待办态”的行把口径钉死（否则前端进度条与用户心算对不上就是下一个工单）。
- 零存储：现有 client 本就无 localStorage（`lib/client.js:2559,2575` 注释即证据），新增筛选/折叠态放 React state 即可，V-A4 的“无新写入”用源码级守卫（沿用现有 storage 提及检查）比行为测试便宜。

### Q3：与 Timeline 同会话冲突的具体处理

设计 D-A7 的“一句定位说明”不够，给三条可落地动作：

1. **分工写进指令**（改 FR-A3 文案）：“若 Timeline 的规划提示在场：会话内步骤规划用 Timeline 树；**跨会话持久的结果、决策、阻塞、交接**在检查点落入本台账——不要把每个叶子步骤在两边重复登记。”现在那句“Timeline is session-local”只说了身份、没说**怎么分工**，模型仍会二选一。
2. **双提醒软化**：两边都是 24 阈值的“该存盘了”提醒，同会话会齐鸣。可接受，但建议：thincoder 提醒触发时若 `tools.get("timeline_tasks")` 可见（公开工具注册表，不是 timeline 私有状态——与 lore 探测同一合规通道），提醒文案降级为“只补台账侧的持久项”；设计应至少把“双提醒齐鸣”写进边界节而不是留白。
3. **不争“唯一计划”措辞**：设计已做到（US-A7），保持。order 3400 vs timeline 120/121 只是拼接顺序，无机械冲突。

### Q4：lore 探测的四个缺口

1. **探测作用域参数没定**：`ToolsService.get(name, scope?)`（`dsh-tools/src/index.ts:363-375`）的 scope=“查看者（agent）”；**省略时读未限定上下文选中的 root**。修线后有 `ac.agent`，应显式传 `tools.get("lore_map", agent)`，否则“当前 agent 可见”这个前提是虚的（工具限制/作用域收窄时误报）。抛错类型（`ToolRegistryUnavailableError` 等）已被 try/catch 覆盖，OK。
2. **文件面口径是 dsh-lore 真语义的子集**：dsh-lore 实际从调用 cwd **逐级向上**找 `.lore`（`dsh-lore/lib/tools.mjs:341` `findLoreUpward`，另有注册表层）。设计只 stat `ws/.lore/map.json` ⇒ monorepo 子工作区会漏报（保守方向，可接受），但必须在设计里写明“有意取子集”并配负向测试，否则以后会被当 bug 修错方向。
3. **逐工具探测**：提示点名 `lore_context/lore_impact/lore_map/lore_tour` 四个工具，探测却只看 `lore_map`。注册面今天捆绑，明天拆分/单独限制时提示会指到不可用工具。`get()` 逐个查一次成本可忽略，建议全查（US-B5 矩阵补一档“map 在而 impact 不在”）。
4. **设计内部矛盾**：FR-B2 说“沿用 `adHint(agentAtRegister)`”，D-B4 说“ws 来自 `ledgerWsOf(agent)`”——`adHint` 会回落 `process.cwd()`（`lib/index.mjs:2379`），正是 D-B4 要拒的；统一为 `ledgerWsOf`（`lib/index.mjs:2887`，无回落、空串判空）。文案与不确定性限定（≤500 字符、初筛/可能过期/以源码测试为准）已充分，V-B7 的“不把线索当裁决”设计到位。

### Q5：测试与实施顺序补强

**补的可失败断言**（在设计的 FR-A5/V-Ax 之上）：

1. **A0 专属**：① text provider 对 `{}`（无 agent）返回 ""；② 对夹具 `{ agent }` 返回非空且含指令；③ 注册 options 含 `interpolate:false` 与 `required:true`（锁 options 形状，不锁文案）；④ 含 `{{not-a-var}}` 的任务标题走完渲染不抛（interpolate:false 的行为腿）；⑤ pre-step 监听器在 `noteStep` 抛异常时仍返回 `next()` 原值（变异：删 try/catch 必红）。
2. 提醒面：worker 夹具（origin=subagent）不计数不提醒；`ledger.mode=off` 不提醒；提醒行在场时总长仍 ≤ 上限。
3. statusCounts：含“已接手 ≠ 在做”负向夹具（设计已有）**再加** decision 混计口径行；`progress` 能由行复算。
4. UI：筛选 chips 六档命中矩阵 + 空筛选态文案 + 已完成默认折叠 + aria-expanded（替换旧默认展开/环图腿，同批）。
5. lore：矩阵（设计已有）+ “传 scope 参数”的调用形状锁 + 提示长度 ≤500 + 上限内不泄露绝对路径；自动化测试一律临时目录夹具，**不依赖本仓未入库的 `.lore`**（t-37 未决前它是本地证据不是测试资产；真机两向验证留给 t-39 验收单）。

**实施顺序修订**：设计顺序 A1→A2→A3→B 应改为 **A0（修线）→ A3（指令+提醒，此时才可见可验）→ A1 → A2 → B → 收口**。理由：A3/B 的可见性全部依赖 A0；A1/A2 独立可验放后不阻塞。t-39 真机验收单加三条硬判据：快照段名含 `thincoder:anti-drift`；工程模式出现 `[规划]` 便签；lore 提示随 `.lore` 存在与否双向变化。

---

## 三、需你拍板的决策点

| # | 决策 | 我的建议 | 代价/不选会怎样 |
|---|---|---|---|
| 1 | 是否新增批 A0（修注入接线 + `interpolate:false`/`required:true` + 快照缓存 + 基线表扩项） | **强烈建议单列**，且排在一切增强之前 | 不修则 A3/A6/B 全部交付即死线，真机验收必然露馅 |
| 2 | 常驻指令进入后的注入预算 | 指令在场时标准上限 1150→1750（工程 1712→2312），裁剪次序=摘要→提醒行，指令/adLine 永不裁 | 不调则摘要典型只剩 ~305 字符，台账摘要功能实质残废 |
| 3 | `statusCounts`/`progress` 是否混计 decision 项 | 建议**计入**（与筛选“未完成= status≠完成”同口径），夹具钉死 | 两个口径都能活，但不说清就是前后端两张账 |
| 4 | timeline 在场时是否软化 24 步提醒 | 建议用公开工具表探测 `timeline_tasks` 后降级文案 | 不做则双提醒齐鸣（可接受但吵） |
| 5 | lore 文件探测保持“仅 cwd 根”子集 | 建议保持并**写明是有意子集**+负向测试 | 对齐 dsh-lore 的向上找逻辑成本高且引入对它内部路径规则的依赖 |
| 6 | 计步事件 | `agent/pre-step`（替代弃用的 `agent/request`） | 用弃用 API 会在平台升级时再断一次线，且违反其声明的使用方向 |

**审查范围与限定**：只读审查，未改任何文件。平台侧结论均出自 `D:\DSH-Desktop-Official\resources\app.asar\dsh\`（0.3.0-rc.2，desktop-runtime.json 实读）与本机 `~/.dsh/profiles/desktop/node_modules/@dsh-external/dsh-lore@0.1.0`；生产实证据出自本工作区 40 个会话日志的解压扫描（as-of 2026-12-16）。“注入从未生效”是**扫描面内**结论——扫过全部会话目录的 runtime-context 快照与全部平台包的服务注册，未扫其他工作区的会话。
```

## §2 逐问裁定（主代理写）

> 已通读 #262 全文 digest（4/4 回复，0 failed，含 §1.1 未截断全文），并以本机 DSH 0.3.0-rc.2 的 `dsh-agent/src/runtime-types.ts`、`dsh-system-prompt/src/index.ts`、`dsh-timeline/src/guidance.ts` 与本仓 `lib/index.mjs` / `lib/tool-tasks.mjs` 复核关键接线。未能在本轮重启或真机执行的判据列在 §5。

| 回复 | 模型 | 处置 | 采纳/不采纳摘要 |
|---|---|---|---|
| [1] | deepseek-official:deepseek-flash | **采纳** | 采纳 A0 修线（`context.agent`、`required:true`、`interpolate:false`）、`agent/pre-step`、成功写回调、显式共享预算、Timeline 条件分工/暂停提醒、旧 UI 测试锁有意更新、按当前 agent 作用域逐工具探测 lore、测试顺序 A0 前置。 |
| [2] | minimax-cn:MiniMax-M4 | **采纳（局部不采纳）** | 采纳 H1/H2/H3、真实客户端 `node:vm` 渲染测试、默认紧凑产品方向、Timeline 分工、lore scope/PTC/capability 探测、旧锁清单；**不采纳**其“默认仍展开”替代（改以紧凑行保留「接手」+ 真实渲染断言解决可达性）；**不采纳**首版加冷却计时（固定文案 + DSH 相同快照去重已足够，先保持简单）。 |
| [3] | fangzhou-codeplan:kimi-k3.1-pro | **采纳（局部不采纳）** | 采纳 A0、`agent/pre-step`、`next()` 原样返回、UI 状态机拆分、八档筛选与 scope 切换重置、Timeline 分工、按 agent scope 逐工具探测、lore 保守子集/损坏不解析/上游副作用说明、测试矩阵；**不采纳**“新 turn 重置/每 turn 只第 24 步一次”（改为跨 turn 累计）；**不采纳**首版用 rev 观察作为重置主判据（改用四写工具 `r.ok===true` 的显式回调，rev 方案留后续）。 |
| [4] | zai-codingplan-v2:glm-5.3 | **采纳（局部调整）** | 采纳 A0 接线修复与 `interpolate:false/required:true`、`agent/pre-step`、双提醒软化、scope 逐工具探测、UI 锁替换、测试补充、`ledger.mode=off` 与 lore 独立；其“只 +600、标准 1750/工程 2312”的预算方向采纳但数字**调整为显式分段 1992/3055**（纳入 reminder 240 与 lore 500，旧段不被裁）。其“动态扫描 40 个会话证明从未生效”本轮未独立复现，列 §5 待真机。 |

**采纳落点**：A0 + 预算合并写入任务设计 D-A0/D-A8/FR-A0/FR-A4；提醒改 `agent/pre-step` + onCommitted 写入 D-A6/FR-A3；UI 锁与状态机写入 D-A3/A4/FR-A2 与 V-A0；lore 逐工具作用域/分组提示/保守子集写入 lore 设计 D-B1/D-B3/D-B4/FR-B1/B2；新增 A0 任务（t-42）并调整实施顺序为 A0→A3→A1→A2→B。

## §3 分歧与父侧裁定（主代理写）

| 分歧点 | 各回复 | 父侧裁定与理由 |
|---|---|---|
| `stale` 是否跨 turn 清零 | [1][2][4]：不清零；[3]：每 turn 重置、仅第 24 步一次 | **跨 turn 持续累计**。用户痛点是跨回合忘记持久台账，按 turn 清零会让大多数短回合永不提醒；阈值仍 24 个已接受步。 |
| “写入成功”重置判据 | [1] onCommitted；[2] 同源谓词/非 isError；[3] 首选观察 rev；[4] 未定实现 | **首版用 `makeTaskTools` 的 `onCommitted`（仅 `r.ok===true`）**，精确对应当前 agent 的四个写工具且不嗅文案；rev 观察覆盖其他会话/命令但会引入基线复杂度，留后续独立增强。 |
| Timeline 可见时的本插件提醒 | [1][2] 不提醒或阈值×2；[4] 降级文案；[3] 淡化分工 | **暂停本插件 24 步提醒**，保留分工指令与 Timeline 自身维护提醒，避免同一步双催；工具探测异常/不可见则照常提醒。代价：Timeline 开启时本插件的持续提醒频率下降（有意去重，已写入需求 US-A6/A7）。 |
| 默认行展开还是紧凑 | [1][3][4] 默认紧凑；[2] 默认仍展开（仅完成组折叠） | **默认紧凑**（用户原始诉求 + 已确认设计），同时在待接手的紧凑行保留直接可见的「接手」按钮，解决可达性；旧“默认展开”测试锁有意改写。 |
| 注入预算数字 | [1] 显式表；[2] 优先级表；[3] 旧上限 + 新段硬顶 + 分隔符；[4] 仅 +600（1750/2312） | **采用显式加法预算**：旧 base/card 上限不动，新段 directive 600 / reminder 240 / lore 500，新总限标准 1992、工程 3055（派生常量）；[4] 方向对但未计全 reminder/lore，不采用其具体数字。 |
| scope 切换 filter/展开状态 | [1] 建议切 scope 保留 filter；[3] 建议切 scope 重置；原需求有张力 | **切换 scope 重置 filter、expandedRowIds、detailId、collapsedGroups；轮询/刷新保留**。统一 US-A3/AC 与设计 D-A4，减少跨 scope 误判；原“挂载期间保持”只适用于同 scope 的刷新/轮询。 |
| lore 文件探测范围 | [1][3][4] 保持 cwd 根并写明是保守子集；[1] 也提可向上扩展但要另设计 | **首版仅 `<cwd>/.lore` 固定文件**，接受子目录/registry/loreRoot 命中的假阴性并写进边界；逐工具按当前 agent scope 探测，只用 native 直接可见工具（PTC 静默）；与 `ledger.mode=off` 独立。 |
| 损坏 map 的提示行为 | 原设计曾要求“损坏不提示”但只 stat | **改为不解析、仅验证普通可读文件存在**；损坏/过期仍可能出提示，由 lore 工具自行 notice/degradation；提示带限定。删除“损坏即不提示”的不可实现承诺。 |

## §4 教训（主代理写）

1. **假夹具会把“接线已断”测成全绿**：既有 `ctx.get("agent")` 闭包只有假 ctx 能让它拿值，静态“context 恰 1 处”计数不能证明真实回调生效；A0 必须用回调入参夹具（A/B/worker/无 agent）覆盖，并把 `required/interpolate` 也锁住。真机快照验收留给 t-39，不把静态源码推断冒充真机读数。
2. **不要照抄旧插件的弃用事件**：Timeline 用 `agent/request` 是既存豁免；新监听器必须查当前安装版本 API 状态，改用非弃用 `agent/pre-step`，并保证 `next()` 异常不吞、decision 原样返回。
3. **“成功”要看结构化写门结果**：工具正常返回字符串也可能是拒写（`isError:false`），提醒重置必须由写成功回调驱动，不能靠宿主错误位或文案猜测。
4. **预算和旧测试契约要在设计期算清**：600+240+500 必须显式入账，并列出被新决定取代的旧 UI/预算锁；不能把“保持旧总限”与“新增段”同时承诺。文档必须区分“插件探测零写”与“上游工具调用可能写地图缓存”。
5. **多模型意见不盲从多数**：跨 turn stale、onCommitted、Timeline 暂停提醒、lore 保守子集等均按产品目标裁定并记下代价；对“动态扫描 40 会话”等无法本轮复现的强断言降级为待真机探针。

## §5 不可验清单（主代理写）

- **“现有注入在 rc.2 生产从未生效”**：模型 [4] 报告其扫描本工作区 40 个会话日志未见 `thincoder:anti-drift`；本轮我核对平台类型声明与源码（`AssembleContext.agent` 存在、`PromptContext.required/interpolate`、Timeline 用法）与本仓假 ctx 测试风险，但**未重新解压全部会话日志**。真机效果需重启后的 t-39 快照验收，本稿不把“从未生效”写成已实测事实（写成“高风险/需 A0 修复”）。
- **运行期事件形状/传播**：`agent/pre-step` 在 profile 的全局挂载下是否需精确 `{ global: true }`、`decision.kind === "enter"` 的实际枚举、与 admission refresh 的精确时序：静态类型与三份回复一致，仍需实现期夹具 + 重启后真机探针（t-39）。`required:true` 在 optional runtime context 被 suppress 时的实际观测同样待真机。
- **快照去重/历史增长**：固定提醒文案依赖 DSH runtime context 的 `deepEqualJson` 快照去重；本轮未量测真机消息数增长，实施后需在会话日志核对。
- **lore 实际可见性**：native 直接工具与 PTC root 的 `tools.get(name, agent)` 读取行为、部分工具被 deny 的组合、HEAD 变化时 dsh-lore 自动重建的耗时/写盘副作用，需真机 fixture（t-39）确认；静态 API/源码引用已核对。
- **上游 extractor 限制**：本仓 .mjs 的 tests/docs=0、docs 轴无产物、26 条术语 warning 未修；不属本批，不阻塞可选提示，由 t-40 决定是否反馈。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-16 | 机制落盘（§0 汇总 + §1 原始层）；主代理补写 §2–§5 裁定层（会诊 #262 消化；4/4 回复已逐条处置） |
