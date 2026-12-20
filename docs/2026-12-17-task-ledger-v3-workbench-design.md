# 2026-12-17 设计：工作台账 v3 — 目标工作台、时间脉络、双时钟、按需报告与原生侧栏

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：2026-12-17 需求口径与交互预览已获用户确认；本档已按 advisor 设计评审 #1–#11 修订（v3.1）并通过复评 PASS（#12 状态图已按迁移表订正）。**实施状态**：产品 v3（落盘 schema v2）代码与静态/stub 测试已落地；首轮交付分歧审计 D-01…D-12 修复后本机验收命令全绿（精确计数见修复轮交付报告），真机验收 t-48 于 2026-12-17 在用户重启 DSH 后通过：原生右栏单入口可见、八档筛选计数与点选后行数一致、手动建/改目标/分配/进度/备注/暂停继续往返、复制 Markdown 与导出 .md、重启后旧账本字段/事件/进度保留（详见台账 t-48 凭据）；better-sidebar 同装分支仍由 stub 矩阵覆盖。D7 的 manifest inject 前置核实结论见 §2 D7（未改 package.json inject，纯运行时探测）。2026-12-17 用户反馈补充：筛选 chips 显示计数（见 §6.2/§7）。2026-12-17 下游反馈订正（t-50，0.43.45）：统一在办/在做口径并补状态明细（见 §10）。2026-12-19 用户真机反馈订正（t-53，0.43.48）：任务行常显编号、在做实心徽标+左侧强调条、侧栏列表按最近活动时间倒序（见 §11）。2026-12-20 用户反馈订正（t-54，0.43.49）：目标菜单显示各目标/未归属任务数；空目标但存在未归属任务时给可点击提示（见 §12）。2026-12-20 用户反馈订正（t-55，0.43.50）：默认全部目标会话视角、卡片/底栏/注入对齐当前会话目标、compact 载荷与刷新修复（见 §13）。2026-12-20 用户追加（t-56，0.43.51）：全部目标视图标注本会话目标；宿主目标 pause/resume/complete 自动回写台账状态，新增「已暂停」（见 §14）。
> **需求**：[2026-12-17-task-ledger-v3-workbench-requirements.md](2026-12-17-task-ledger-v3-workbench-requirements.md)
> **基线**：v2.1 / 0.43.43（提交 f1b2d9d）；本档只改工作台账视角及必要的数据/工具/侧栏面，不重做注入接线、提醒与 dsh-lore。

## §0 白话结论

**工作台账从「状态清单」升级成「目标工作台」。** 目标可以由人手工定；任务在目标下留下进度和两类时间；每一次开始、推进、阻塞、备注、完成都落成一条不能篡改的事件，时间脉络按真实发生顺序把它们串起来；日报/周报只是按时间窗口读取这些事件，不另存一份报告。

```mermaid
flowchart LR
  G["工作区 Goal 目标<br/>人工创建/编辑 · 状态 · 标题"] --> T["Task 任务<br/>可选父子 · 权重 · done/total"]
  T --> P["派生进度<br/>叶子/父任务/目标 加权汇总"]
  T --> W["双时钟<br/>挂钟 startedAt→done/now<br/>有效工时 = work_started/work_stopped 折出的工作段"]
  T --> E["只追加 Event 事件流<br/>开始/进度/备注/阻塞/接手/完成/工作段"]
  E --> TL["时间脉络视图"]
  E --> R["按需报告<br/>日报/周报（即时生成，不存盘）"]
  P --> U["右侧栏：目标卡 + 任务 / 时间脉络 / 报告"]
  U --> N["原生侧栏挂载器（sidebarRightTabs + sidebar.right.pane.tab）"]
  U --> B["better-sidebar 兼容挂载器（ctx.get，可选）"]
  U --> F["无侧栏：会话内 task_list view=board 降级"]
```

## §1 背景、问题与证据

| 问题 | 证据（as-of 2026-12-17，v0.43.43） | 影响 |
|---|---|---|
| 没有目标层 | `lib/tasks.mjs` `normalizeTask`（as-of `lib/tasks.mjs:166`）字段不含 `goalId/parentId/weight/progress`；`LEDGER_SCHEMA_VERSION = 1`（as-of `lib/tasks.mjs:45`），写门固定写 `version: 1` | 目标进度无法存在；任务只是平铺清单 |
| 没有部分进度 | `UPDATABLE_FIELDS = ["title","check","why","priority"]`（as-of `lib/tasks.mjs:71`）；`lib/tool-tasks.mjs` `buildScopeView` 的 `progress` 是完成行数 ÷ 总行数（as-of `lib/tool-tasks.mjs:395-403`） | 在做只能是「未完成」；无法显示 3/5、62%、目标加权 |
| 没有时间与进展 | 任务仅 `createdAt`、`doneAt`（as-of `lib/tasks.mjs:189-190`）；没有 startedAt、workLog、events；`why`/`check`/`evidence` 各有别的语义（as-of `lib/tasks.mjs:178-192`） | 无开始/耗时/进度变化/备注历史；无法回放过程 |
| 没有报告读面 | 无时间窗聚合读面、无 Markdown 导出、无只读报告工具（as-of `lib/index.mjs:1604-1623` 只有 `GET /tasks` 与 `POST /tasks/claim`） | 无法从台账直接出本机日报/周报 |
| 侧栏依赖 better-sidebar | `lib/client.js` 只在 `ctx.get("betterSidebar")` 命中时 `registerTab`（as-of `lib/client.js:3336/3371-3378`）；客户端 `inject = ["slots","connection"]`；betterSidebar 在 `inject` 中缺席时走会话内降级 | 不装 better-sidebar 时没有真正的侧栏工作台 |
| 原生侧栏能力已存在 | 安装版 `dsh-timeline/src/client/index.ts` 使用 `ctx.sidebarRightTabs.register(...)` + `sidebar.right.pane.tab` 槽位；其 `dsh.client.inject` 含 `deepseek-ai/dsh-client-ui-sidebar-right` | 可照公开 API 做原生挂载器，不必再绑 better-sidebar |

**行号均为 as-of 2026-12-17，长期以符号/语义引用为准；外部 Timeline 源码以安装版路径+符号为锚。**

**用户反馈与预览**：2026-12-17 用户对比当前台账截图与 DSH Timeline 截图，明确指出缺「时间线」核心概念、单项/整体进度、进展备注和时间脉络；随后确认交互预览「可以」，并确认人工目标、挂钟+有效工时、报告不存可导出、原生侧栏与 better-sidebar 默认兼容。

## §1.5 目标与非目标

- **目标**：工作区级多目标；人工/模型可建目标与挂靠任务；任务部分进度与加权汇总；挂钟与有效工时分离；只追加事件与时间脉络；按需日报/周报（可复制/导出，模型可读事实）；原生侧栏优先独立、better-sidebar 兼容；旧数据兼容。
- **非目标**：不同步 Timeline 私有数据；不做跨工作区本机汇总；不保存/定时生成报告；不做到期日/日历排期；不自动推断有效工时；不删除历史；不新增 npm 依赖；不改 v2.1 注入/提醒核心机制与 dsh-lore。

## §2 决策与理由

### D1 · 目标是一等工作区对象：同账本新增 `goals`，任务可选挂靠

- **选定**：`tasks.json` 顶层增加 `goals: Goal[]`；任务增加 `goalId: string|null`（一个任务最多属一个目标）与可选 `parentId: string|null`（同目标内任务树，禁止环路）。任务可没有目标，在「未归属」组展示。
- **目标字段**：`id`（`g-<n>`）、`title`、`description`、`status`（`进行中 | 已完成 | 已归档`）、`source`（`user | agent`）、`createdBy`、`createdAt`、`updatedAt`、`doneAt`、`archivedAt`。
- **人工与模型**：人工在侧栏新建/编辑/改状态/归档/分配任务；模型可用 `goal_add` / `goal_update` 创建/建议/更新；事件记录 actor 与来源。**「人工修改优先」= 不静默覆盖**：所有写经 `rev` 乐观锁，后到者冲突被拒、刷新后再提交；`source` 只记创建来源（审计），不赋予用户或模型覆盖特权；
- **为什么**：目标和任务同属工作表、生命周期与报告，放同一文件才能在同一个 rev 下原子写、同一读面派生进度与报告，符合既有「唯一写门/唯一读函数」纪律。
- **否决**：单独 goals.json（双文件无法原子、rev 分裂）；SQLite/新存储（引入依赖与运维面，违背零新增依赖）；把目标做成标签（无法承载状态、归档与进度语义）；接 Timeline 私有树（跨插件存储耦合）。

### D2 · 进度：叶子用 done/total + 权重，父项/目标递归加权汇总，目标不手填百分比

- **任务字段**：`progress: { done: number, total: number }`（整数，`total ≥ 1`，`0 ≤ done ≤ total`）；`weight: number`（正数，缺省 1）；`parentId` 指向同一 `goalId` 下的父任务（或 `goalId` 非空时挂靠；父子与 goal 一致性校验）。
- **叶子进度** = `status === "完成" ? 1 : clamp(done / total, 0, 1)`；父任务进度 = 子任务进度按 `weight` 加权平均；目标进度 = 该目标根任务（`parentId === null`）按 `weight` 加权平均。
- **显示百分比**：`Math.round(ratio * 100)`，非完成项封顶 99%，只有状态完成/全部后代完成才显示 100%；空目标显示「尚无任务」而不是 0% 假进度/100%。
- **完成不覆盖部分进度**：任务转完成时事件带 `progressAfter: 100%`，但保留叶子 `progress.done/total` 存储值供重开后回到部分进度；父/目标进度每次读时重算，不落盘冗余百分比。
- **为什么**：统一口径、可机械测试、避免手动总进度与实际任务脱节；权重允许重点任务占更大比重。
- **否决**：只有状态完成率（v2.1 现状，无法表达在做的 60%）；目标百分比手填（会与任务漂移）；简单算术平均（忽略权重与父子层级）。

### D3 · 时间线来自只追加事件流，不伪造历史

- **选定**：顶层 `events: Event[]` 只追加；每次成功写在同一原子写里追加 1 条或多条事件并 `rev+1`；无事件修改/删除路径；拒写不追加、rev 不变。
- **事件种类**：`goal_created` / `goal_updated` / `goal_status_changed`；`task_created` / `task_updated` / `task_progress` / `task_note` / `task_status_changed` / `task_claimed`；`work_started` / `work_stopped`。进度事件带 before/after；状态事件带 before/after + 原因/证据；工作段事件带 `workId`、停止时带 `durationMs`。
- **事件字段**：`id`（`ev-<n>`）、`at`（ISO）、`type`、`actor`（会话 id / `"user"` / null）、`goalId`、`taskId`、可选 `note`（≤2000 字符，走凭据形态检测）、`progressBefore/After`、`statusBefore/After`、`evidence`、`workId`、`durationMs`。
- **旧账本**：读取 v1 时不写盘、不补造事件；时间脉络/报告可由 `createdAt` / `doneAt` 派生 `inferred:true` 的只读历史条目（标「旧记录·推断」），不伪造中间过程；首次真实写升级为 v2 schema 但不回填虚假中间事件。
- **为什么**：事件流是时间脉络与报告的同一事实源；放在同一 JSON 内与现有 rev 乐观锁和原子写同事务。
- **代价**：文件随历史增长；v3 不做归档/截断（列边界），报告读取一次折叠；时间脉络默认只取最近一段事件（§5）。

### D4 · 双时钟：挂钟自动算，有效工时只由明确工作段累计

- **挂钟**：任务首次进入「在做」时写 `startedAt`（此后保留）；`wallMs = startedAt ? ((status === "完成" && doneAt ? doneAt : now) - startedAt) : 0`；包含暂停、卡住、交接、等待。重开（完成→待办）保留 startedAt，doneAt 清空后挂钟继续从首次开始到现在。
- **有效工时**：只从事件流折叠工作段：`work_started` 开段、`work_stopped` 收段；`effectiveMs` = 已闭合段 `durationMs` 之和 + 当前打开段（now - startedAt）。不存单独累计字段，避免与事件漂移。**US-3 所称 `workLog` 是概念名，不落盘为字段；工作段只由 `events` 折叠得到，实现者不得新建 `task.workLog`。**
- **自动规则**：状态转入「在做」→ 若 `startedAt` 为空则写 now，并追加 `work_started`；离开「在做」→ 若有打开段则追加 `work_stopped`（原因 paused/blocked/handoff/done/reopened）再追加状态事件；转「完成」后有效工时停止增长。
- **显式暂停/继续**：侧栏按钮与 `task_work({action:"pause"|"resume"})`；暂停只允许状态「在做」且有打开段；暂停结束该段、任务仍在做，有效工时停表；继续开新 `workId` 的新段；重复暂停/继续返回拒绝码且零写入。
- **为什么**：挂钟说明「跨了多久」，有效工时说明「真正被计时的工作」；保真、可审计、可测试；不把搁置/过夜/等待算成有效工作。
- **否决**：有效工时 = 挂钟（不诚实）；按会话活跃/心跳自动推断（v3 无可靠任务归属与暂停信号，留二期）；把有效工时写成独立可变数字（与事件漂移）。

### D5 · 报告是按需只读投影：本地时区自然日/周，不存盘，不调模型

- 纯函数 `buildTaskReport({ view, period:"day"|"week", anchor?, from?, to?, now })` 返回确定性结构 + Markdown；只读，不写文件、不写台账、不调用 LLM。
- **时间窗**：本机本地时区；`day` = `anchor` 的本地 00:00 到次日 00:00；`week` = 包含 anchor 的周一到下周一 00:00；`custom` 为本地日界闭开区间 `[from 00:00, to 次日 00:00)`。边界不跨时区/DST 特殊规则用本地 Date 构造（见 §8）。
- **事实**：完成（`task_status_changed → 完成` 事件 + 证据摘要）；有进展（`task_progress` 范围首末变化与备注）；阻塞/待决策（`task_status_changed → 卡住` 或 kind=decision 未完成相关事件）；接手/交接/关键备注；按目标汇总进度变化；下一步 = 仍未完成的任务按目标/最近活动取；有效工时 = 工作段与时间窗交集（跨午夜按日切分）；挂钟时长按任务展示不汇总成假总工时。
- **交付**：侧栏「报告」页切换日报/周报，调用 host `GET /tasks/report`；可复制 Markdown、由浏览器下载导出 `.md`（用户动作）；只读模型工具 `task_report` 返回同一结构 + Markdown 供模型写总结；无报告文件/无调度/无数据库。
- **为什么**：报告是事件流的自然投影；即时计算保证与台账同步；不存报告避免过期副本与清理负担。
- **否决**：内部保存日报/周报 JSON/MD（双写、过期与清理）；后台定时生成（需要新的生命周期/调度与通知）；让 LLM 直接读原始台账自由编造事实（工具返回同一份确定性事实更可靠）。

### D6 · 交互视角：目标卡片 + 「任务 / 时间脉络 / 报告」三视图；视觉重做

- **选定**：右侧栏顶部「工作台账」+ 范围切换；当前目标卡（目标名/状态、总进度%、x/y 完成、**挂钟跨度 / 有效工时合计**（口径见 §6.1）、分段条、最近更新）；下方三 tab；默认「任务」；用户确认的预览即此结构。
- **任务视图**：紧凑行显示状态点+标题+进度条/百分比+状态/里程碑或单位+挂钟+有效工时；点行头展开（button+`aria-expanded`），详情含验收标准、工作段与当前计时、进展备注、动作；「接手」等动作是兄弟按钮；筛选项保留八档（全部/未完成/待决策/待办/待接手/在做/卡住/完成），横向滚动弱化；已完成组弱化并默认折叠/排在后面。
- **时间脉络视图**：按本地日期分组，时间倒序；时间轴+卡片，展示事件类型、目标/任务、进度前后、备注、时长；有休止间隔时显示安静的留白；默认加载最近事件（见 §5），不做无限滚动。
- **报告视图**：日报/周报切换；顶部摘要 KPI（完成/有进展/卡住/有效工时）；分段「完成了 / 有进展 / 卡住·待决策 / 下一步」；底部「复制 Markdown / 导出 .md」。
- **人工操作**：目标新建/改名/说明/状态/归档、任务挂目标/设权重、记录进展/备注、暂停/继续计时等都要能在面板完成（host `POST /tasks/action` 走写门）；不是只读看板。写冲突/失败用行内提示，不乐观假成功。
- **视觉**：浅底/深底跟随宿主主题；中性画布、单一强调色（鲸蓝/墨色主操作）、状态只用小圆点/低饱和文字；弱边框、圆角卡片、充分留白、数字等宽；去掉大环图、重复计数行、满屏彩色 badge 与高饱和绿按钮堆叠。目标进度条与时间线是主视觉。
- **为什么**：用户对预览认可；把信息重心从「状态分类」移到「目标进度 + 时间 + 过程」。
- **否决**：仅在 v2.1 清单上换配色；保留大环图/重复计数；纯只读看板（无法人工建目标/记进展）。

### D7 · 侧栏双挂载器：原生为主能力，better-sidebar 默认兼容，不重复入口

- **原生挂载器**：在客户端 `apply` 中运行时探测 `ctx.get("sidebarRightTabs")`；可用则调用 `register({id:"@dsh-external/dsh-thincoder-suite", kind:"thincoder-tasks", priority:"extension", title:()=> "工作台账", guide:[...]})`，并在 `ctx.slots.inject("sidebar.right.pane.tab", ...)` 中注册 key 相同的面板组件；参照安装版 Timeline 的公开用法（`sidebarRightTabs` + `sidebar.right.pane.tab`）。`package.json` 的 `dsh.client.inject` 补入 `deepseek-ai/dsh-client-ui-sidebar-right`（宿主内置包）**仅是待验证候选**：交付 UI 前（stage 3 前置）必须在最低支持版实测该内置包存在性与 manifest 注入语义——若 manifest 级 inject 是硬依赖（缺包会使整个客户端侧 pending），则**不写 manifest**，改为纯运行时 `ctx.get("sidebarRightTabs")` / `slots.inject` 探测，或按宿主版本条件化，并把结论写回本档；不得让无原生服务的版本整客户端 pending。
- **better-sidebar 挂载器**：保留既有 `ctx.get("betterSidebar").registerTab({...})` 与 openTab 逻辑；**绝不把 betterSidebar 写进客户端 inject**。
- **选择策略（默认兼容）**：先按现有有界重试观察 better-sidebar；在可用窗口内出现则只挂 better-sidebar 路径（保持现有用户默认体验）；否则若原生服务与槽位可用则只挂原生；都不可用则不抛，保留会话内 `task_list view=board` / `/task_list` 降级。两个挂载器同一会话只允许一个活动入口，不出现两个同名 tab；**挂载决策在有界窗口结束后一次性定案：窗口结束后才迟到的 better-sidebar/原生服务不改挂，直到插件重载或页面重开再评估；切换由插件生命周期清理旧注册，不在运行中动态改挂**。
- **同一面板**：抽出一个与挂载器无关的面板根组件/渲染函数，数据来自同一 host `/tasks`、`/tasks/report` 与 `/tasks/action`；挂载器只负责提供会话上下文与打开方式。原生侧栏无 better-sidebar 的 sidechat 时，「在侧边聊」如实降级为复制话术/提示，不假装已打开。
- **为什么**：用户明确要求脱离 better-sidebar 也能用原生侧栏，同时默认兼容 better-sidebar；公开 API 已在宿主 Timeline 中验证。
- **否决**：继续只挂 better-sidebar（无该插件就没有侧栏）；把 betterSidebar 放进 inject（缺席导致客户端半边永远 pending）；同时在两边注册（重复 tab 且状态分裂）；自己重写右栏/槽位基础设施。

- **实施前置核实结论（2026-12-17，stage 3，D7/FR-4 门槛）**：
  - **实测面**：本机安装版 DSH 0.3.0 的 `app.asar` 中 `@deepseek-ai/dsh-client-ui-sidebar-right` 存在（提供 `sidebarRightTabs` 服务与 `sidebar.right.pane.tab` 槽位）；`@deepseek-ai/dsh-client-modules/lib/client.js` 的 boot 图装载循环对每个 `row.inject` 包先查 `graphRows.get(packageName)`，**仅当依赖行存在才 await**（`if (dependency !== void 0) await arriveDependency(...)`）——在 0.3.0 上缺失的 manifest inject 行不会让客户端 pending。
  - **最低支持版限制**：peerDependencies 允许 `>=0.2.1-rc.2 <0.4.0`，本机没有 0.2.1-rc.2 安装可直接对照，故不把「0.3.0 的非硬依赖」推广为所有低版的保证。
  - **选定路径（保守，按 D7 备选）**：**不改 `package.json` 的 `dsh.client.inject`**（仍只有 slots / connection 两个既有条目）；原生右栏只走**纯运行时探测** `ctx.get("sidebarRightTabs")` + `ctx.slots.inject("sidebar.right.pane.tab", ...)`，服务或槽位缺失即视为不可用，不会让任何版本的整客户端 pending。betterSidebar 同样只在运行时 `ctx.get`，绝不进 inject。
  - **待真机项**：安装版原生右栏中「工作台账」tab 的真实渲染、点击/手动写往返、导出下载与重启旧数据由父会话/t-39 验证；当前仅静态源码 + stub 行为测试。

### D8 · 工具/路由/提示面：扩展现有写门，新增少量专用工具，不新增注入通道

- 保留现有工具 `task_add/task_update/task_done/task_list/task_claim`；扩展 `task_update` 支持 `progress`、`note`、`goalId`、`parentId`、`weight`；新增 `goal_add`、`goal_update`、`task_work`、`task_report`；所有写工具经 `lib/tasks.mjs` 写门；`task_report` 只读，不调 LLM，不改文件。
- HTTP：`GET /tasks` 扩展 payload（goals、带派生字段的 tasks、events 窗口）；`GET /tasks/report`；`POST /tasks/action`（**闭合 action 全量枚举**：`goal_create`、`goal_update`（含 `status:"已归档"`）、`task_update`（title/check/why/priority/goalId/parentId/weight，可带 note）、`task_progress`（progress? + note?，至少一个）、`task_note`（仅 note）、`task_work`（HTTP payload：`workAction:"pause"|"resume"`，与顶层 `action:"task_work"` 区分）；不含 task_add/删除/事件改写；全部委托写门，route 零状态机；调用方必须显式携带整数 `expectedRev`，缺失/非法 ⇒ `expected-rev-invalid` / HTTP 400 且零写入）；保留 `POST /tasks/claim`。
- 提醒复位：v2.1 的 `onCommitted` 只覆盖四个写工具；v3 起所有成功写台账的工具（含 `goal_add/goal_update/task_work`）在 `r.ok === true` 后都通知 `onCommitted` 清零提醒；`task_list/task_report` 与拒写不清零。旧测试按新口径更新。
- 提示词：`lib/runtime-injection.mjs` 的常驻指令在 600 字符硬顶内补充新工具/进度/计时/报告一句；不新增 context/section；既有注入预算、提醒、lore 改动保持。
- 权限：`task_report` 为只读，沿用 `task_list` 的只读角色分类；新写工具与现有写工具同级；具体白名单/deny 表按仓内现行契约实现并在测试中登记。

## §3 方案（FR 单元）

### FR-1 · 账本 v3 模型与唯一写门（`lib/tasks.mjs` + 新纯函数叶子 `lib/task-progress.mjs`）

- schema：`LEDGER_SCHEMA_VERSION = 2`（产品 v3）；顶层 `{version:2, rev, goals, tasks, events}`；读面兼容 v1 并归一缺省字段；写面只在成功写时将文件升级为 v2；读不改写。拒绝路径零写、rev 不增，沿用全部既有拒绝码并增补新场景码。
- 新纯函数叶子 `lib/task-progress.mjs`：导出 `leafRatio(task)`、`rollupTaskProgress(taskId, tasks)`、`rollupGoalProgress(goalId, tasks)`、`wallMsOf(task, now)`、`foldWorkSessions(events, taskId)`、`effectiveMsOf(events, taskId, now)`；零 IO、零本地依赖，缺失/非法字段防御不抛。
- 写门新增/扩展：`applyGoalCreate`、`applyGoalUpdate`（无实际字段变化且无 note 的更新拒绝为 `no-fields`，零写、rev 不增）；扩展 `applyTaskCreate`/`applyTaskUpdate`（progress/note/goalId/parentId/weight）；扩展 `applyTaskTransition`（自动 startedAt/work_started/work_stopped/事件，转完成时事件 progressAfter=100）；扩展 `applyTaskClaim`（追加 task_claimed）；新增 `applyTaskWork`（pause/resume）；所有写在同一 rev 原子替换 `tasks.json`；事件 id 单调递增（`ev-<max+1>`）。
- 新拒绝码（闭集扩展，命名实施时可微调但需集中常量）：`goal-required`、`goal-missing`、`goal-invalid`、`goal-cycle`、`goal-has-open-tasks`、`progress-invalid`、`weight-invalid`、`parent-invalid`、`task-has-children`、`note-invalid`、`work-not-active`、`work-already-paused`、`clock-rollback`（时钟回拨导致结束早于工作段开始 ⇒ 拒绝写负时长并 warn）等；具体以集中 `REJECT_CODES` 为准。
- 事件追加只经 helper `appendedEvents`；禁止调用方自己拼 events（单一写门）。

### FR-2 · 工具面、HTTP 路由与报告纯函数（`lib/tool-tasks.mjs`、`lib/task-report.mjs`、`lib/index.mjs`）

- 工具（详见 §4/§5）：扩展 `task_add/task_update`；新增 `goal_add/goal_update/task_work/task_report`；既有 `task_done/task_claim/task_list` 同步输出新字段/事件；每个工具保留独立 `register` 调用点（不动既有注册点计数锁，按基线新增登记）。
- 载荷扩展：`GET /tasks` 保留旧字段，增加 `goals`、`events`（默认最近 200 条，`?eventLimit=` 上限 1000；带 `eventsTotal/eventsTruncated`）、每个任务的派生 `progress:{done,total,percent}`、`wallMs`、`effectiveMs`、`workOpen`、`goalId/parentId/weight`；旧客户端缺字段兼容逻辑保留。
- 新纯函数报告 `lib/task-report.mjs`：零 IO/零网络/零 LLM；导出 `reportRange(period, anchor?, now?, from?, to?)`、`buildTaskReport({view, events?, period, anchor?, from?, to?, now?})`、`renderReportMarkdown(report)`；输出固定结构 `{ok, degraded:{malformed,trace}, range, summary:{completedCount, progressedCount, blockedCount, decisionCount, effectiveMs}, goals, sections:{completed, progressed, blocked, decisions, activity, next}, markdown}`（字段实施可微调，但 UI 与工具必须同源同函数）。`degraded` 透传 `readTasksView` 的 `malformed/trace`：部分畸形（仍有可解析任务）时报告照常基于可解析部分生成，`degraded.malformed:true` 且 Markdown 顶部带降级警告行；全空畸形仍 `ok:false` + `error/trace`。
- HTTP：`GET /tasks/report?period=day|week|custom&anchor=YYYY-MM-DD&from=&to=`（只读）；`POST /tasks/action` 的闭合 action 集穷举为：`goal_create`、`goal_update`（含归档状态）、`task_update`（title/check/why/priority/goalId/parentId/weight，可带 note）、`task_progress`（progress? + note?，至少一个）、`task_note`（仅 note）、`task_work`（payload 用 `workAction:"pause"|"resume"`；每次写必须显式携带整数 `expectedRev`，缺失/非法返回 `expected-rev-invalid` / HTTP 400 零写入）；`goal_*`/`task_*` 分别调对应写门，其余 action 一律拒绝；`task_claim` 仍走 `/tasks/claim`；沿用现有信任栅栏与工作区根从目标会话 cwd 取，不接受调用方指定任意路径。
- 既有提醒接线：`makeTaskTools` 所有写工具成功都调用 `onCommitted`；`task_list/task_report` 不调用。

### FR-3 · 报告与导出（纯函数 + HTTP + 客户端）

- 报告数据来自同一 `readTasksView`（含 events）+ `buildTaskReport`；报告生成不写文件/不写 `tasks.json`；每次请求即时计算。
- 客户端「报告」tab：日报/周报切换与可选日期；加载时请求 `GET /tasks/report`；渲染完成/进展/卡住·待决策/下一步/目标汇总/有效工时；`复制 Markdown` 用既有剪贴板 helper；`导出 .md` 用 Blob + 临时 `<a download>` 触发浏览器下载（用户手势）；不写服务器文件。
- 模型：`task_report` 工具返回与页面同源的结构化事实 + Markdown；模型可据此自写总结，但不把模型输出写回台账或报告库。
- 空窗口/旧账本推断记录/无工作段：明确空态与「旧记录·推断」标识，不编造活动。

### FR-4 · 侧栏客户端重做与双挂载器（`lib/client.js`、`package.json`）

- 抽出与挂载器无关的 `TasksPanel`（含目标卡、三 tab、真实可用的表单/按钮）；原生槽位 `sidebar.right.pane.tab` 与 better-sidebar `registerTab` 都渲染同一 `TasksPanel`；数据只来自 host HTTP；客户端 `inject` 保留 `["slots","connection"]`（不写 betterSidebar；原生服务用 `ctx.get("sidebarRightTabs")` 探测；按需通过 `slots.inject` 注册槽位）。
- `package.json` `dsh.client.inject` 增 `deepseek-ai/dsh-client-ui-sidebar-right`（与 Timeline 同款宿主内置包）是待验证建议而非已定事实：**UI stage 3 前先实测最低支持版**；若它是硬依赖，按 D7 备选不写 manifest、改为纯运行时 `ctx.get("sidebarRightTabs")` / `slots.inject` 探测或按版本条件化，确保无原生侧栏版本不会整客户端 pending；无论采用哪种实现，若宿主无原生侧栏服务则不注册、不抛、保留 better-sidebar 或会话内降级。
- UI 状态全部内存：`selectedGoalId`、`activeTab`、`activeFilter`、`expandedRowIds`、`detailId`、`collapsedGroups`、`reportPeriod`；15s 轮询保留状态；切 scope 重置筛选/展开/详情（沿用 v2.1），切 tab 保留；不写 localStorage/sessionStorage。
- 目标手工写：目标选择器（含未归属）→ 新建/编辑目标表单 → `POST /tasks/action`；任务分配/权重/进度/备注/暂停继续同理；提交后重新拉取；冲突/拒绝显示行内错误，不假装成功。
- 旧 UI 锁（v2.1 环图/默认展开/选择器/CSS 断言）按新界面有意更新，不能保留假行为。

### FR-5 · 兼容、提示、契约与文档（`lib/runtime-injection.mjs`、`lib/contract-baseline.mjs`、测试、docs）

- 旧 v1 read 测试保留并新增 v2 兼容/升级测试；既有 v2.1 注入/预算/提醒/lore 测试保留（必要处更新事件次数/旧 UI 锁）。
- 常驻指令在既有硬顶内补充使用新工具的话；`contract-baseline` 增加新工具注册数（textTool 16→20）等平台触点 EXPECT。**裁定（2026-12-17 代码评审 #3）**：插件自有 HTTP 路由 `GET /tasks/report` 与 `POST /tasks/action` 由 `test/config-api.test.mjs` 的 D-39g 13 端点栅栏矩阵锁定；原生 `sidebar.right.pane.tab` 槽位由 `test/tasks.test.mjs` T-12 双挂载器 stub 锁定；它们不是平台触点契约，故不进 `lib/contract-baseline.mjs` 的平台 EXPECT。新增工具与路由必须有静态/行为测试。
- 文档：更新需求/设计档、docs/README、README/CHANGELOG/版本（发版另批）；新增测试档或改变顶层 `test()` 计数时同步 `docs/test-lifecycle.md` / `test/guard-e.test.mjs` T-E19 / `AGENTS.md` §五。
- 真实机验证：原生右栏真实出现、两个挂载器只显示一个、手动目标/进度写入真实往返、导出下载、重启后旧字段不丢；静态夹具通过不冒充实机。

## §4 机制伪代码

### 4.1 进度汇总（纯函数）

```js
// lib/task-progress.mjs — 纯派生；不读盘、不写盘
export function leafRatio(task) {
  if (!task) return 0;
  if (task.status === "完成") return 1;
  const p = task.progress || { done: 0, total: 1 };
  if (!Number.isFinite(p.done) || !Number.isFinite(p.total) || p.total <= 0) return 0;
  return Math.max(0, Math.min(1, p.done / p.total));
}
export function rollupTaskProgress(taskId, tasks, seen = new Set(), depth = 0) {
  // pre: tasks 为同一份快照；post: 返回 {ratio, done, total, percent, hasChildren, invalid} 不抛
  // 若 !task || seen.has(taskId) || depth > 64 ⇒ 返回 invalid:true, ratio:0, percent:0
  // nextSeen = new Set(seen); nextSeen.add(taskId)
  // children = tasks.filter(t => t.parentId === taskId)
  // 2) 若 children 非空：sum(weight * rollupTaskProgress(child.id, tasks, nextSeen, depth+1).ratio) / sum(weight)
  //    任一 child.invalid ⇒ 当前 invalid:true（不无限递归）
  // 3) 否则 leafRatio(task)
  // 4) 非完成项显示 percent = Math.min(99, Math.round(ratio * 100)); 完成/全部后代完成 = 100
}
export function rollupGoalProgress(goalId, tasks) {
  // roots = tasks.filter(t => t.goalId === goalId && !t.parentId)
  // 无 roots => { percent: null, done: 0, total: 0 }（UI 显示「尚无任务」）
  // 否则加权平均 roots 的 rollupTaskProgress(root.id, tasks, new Set(), 0)；同样 100 只在全部完成时出现
  // 任一 root.invalid ⇒ 目标返回 invalid:true（读面不崩溃）
}
```

**前置/后置**：所有派生函数对缺失/非法字段返回 0 或 null，不抛；不写任务对象；权重非正数已在写门拒绝，读面仍需防御。**读面环守卫**：手改/损坏文件中出现 parentId 环、自环或深度 >64 时，`visited`/`depth` 立刻返回 `invalid:true`（ratio=0/percent=0），绝不栈溢出；写门仍拒绝环并零写。

### 4.2 状态迁移 + 工作段 + 事件（写门内部）

```js
function applyTaskTransition(ws, input) {
  // 1) loadLedger(ws) / malformed? -> 拒写；校验 expectedRev、id、from/to 迁移表
  // 2) now = nowIso(); next = {...cur, status: to, updatedAt: now}
  // 3) 若 to === "在做" 且没有打开的工作段：
  //      next.startedAt ||= now;
  //      events.push(work_started(now, taskId, workId=nextWorkId, actor));
  // 4) 若 from === "在做" 且 to !== "在做"：关闭打开段（work_stopped(reason=..., durationMs)）
  // 5) to === "完成": next.doneAt = now；事件 progressAfter=100（不覆盖 next.progress.done/total）
  //    其他迁移按既有规则写 blockedReason/blockedBy / doneAt=null
  // 6) 追加 task_status_changed(at, before, after, note/evidence)
  // 7) 写一次原子文件（rev+1），拒绝路径零写
}
```

**前置/后置**：同一任务最多一个打开工作段；`work_stopped.durationMs ≥ 0`；拒写无事件、无 rev；事件顺序在同一 `at` 下按追加顺序稳定。

### 4.3 手动暂停/继续（`task_work` / POST action）

```js
function applyTaskWork(ws, { id, expectedRev, action, actor }) {
  // action ∈ {"pause","resume"}；校验权限/rev/任务存在
  // pause: 仅 status === "在做" 且有打开段 => work_stopped(reason:"paused", durationMs)
  // resume: 仅 status === "在做" 且无打开段 => work_started(新 workId)
  // 其他情况拒绝（work-not-active / work-already-paused），零写零事件
}
```

**前置/后置**：`startedAt` 不被 pause/resume 重置；挂钟不受 pause 影响；有效工时只随工作段变化。

### 4.4 报告构建（纯函数）

```js
// lib/task-report.mjs
export function buildTaskReport({ view, events, period, anchor, from, to, now }) {
  // 1) range = localDay / localWeek / custom -> [startMs, endMs)
  // 2) 仅取 at ∈ range 的事件做「本期活动」；工作段按与 range 交集计有效工时
  // 3) completed = 本期 completed 事件；progressed = 本期有 progressBefore/After 变化的任务（取首末）
  // 4) blocked/decisions/next/goals 从当前 view + 本期事件汇总
  // 5) 旧任务 createdAt/doneAt 可派生 inferred 旧记录（标 inferred:true，不写成事件）
  // 6) 返回确定对象；renderReportMarkdown(report) 纯字符串
}
```

**前置/后置**：报告函数不触盘、不写 view、不调用模型；同一输入+now 输出逐字稳定；空窗口返回合法空报告；无效日期范围返回明确错误而非编造。

### 4.5 侧栏挂载选择

```js
function mountTasksSidebar(ctx, mountRoot) {
  // 优先兼容：在既有有界窗口内尝试 ctx.get("betterSidebar")?.registerTab(...)
  //   - 成功则仅挂 better-sidebar，不再注册原生 tab
  // 否则尝试 ctx.get("sidebarRightTabs")?.register({id,kind,priority,title,guide})：
  //   - 成功则通过 ctx.slots.inject("sidebar.right.pane.tab", ...) 注册同 id 的 TasksPanel
  // 否则：不抛，记录一次 warn；会话内 task_list view=board 维持可用
  // 决策在有界窗口结束时一次性定案：窗口后迟到的 better-sidebar/原生服务不改挂，直到重载/重开再评估
  // 任一挂载器都必须走 ctx.effect / cleanup 注销，避免热重载或重开时残留第二个入口
}
```

**前置/后置**：不把 betterSidebar 放入 `inject`；同一客户端生命周期最多一个活动入口；服务抛错按不可用处理；可安全热卸载。

### 4.6 工作段生命周期（状态图）

```mermaid
stateDiagram-v2
    state "待办" as TODO
    state "已接手" as CLAIMED
    state "卡住" as BLOCKED
    state "完成" as DONE
    state "在做" as DOING {
        state "工作中（有打开段）" as WORKING
        state "已暂停（无打开段）" as PAUSED
        [*] --> WORKING: 进入在做 / work_started + startedAt ||= now
        WORKING --> PAUSED: task_work(pause) / work_stopped
        PAUSED --> WORKING: task_work(resume) / work_started
        WORKING --> [*]: 离开在做 / work_stopped
        PAUSED --> [*]: 离开在做 / 无打开段（无需 work_stopped）
    }
    [*] --> TODO
    TODO --> CLAIMED: task_done(已接手)（task_claim 仅改 owner，不改状态）
    TODO --> BLOCKED: task_done(卡住)
    CLAIMED --> DOING: task_done(在做) / work_started
    CLAIMED --> TODO: 退回
    CLAIMED --> BLOCKED: 阻塞
    DOING --> DONE: task_done(完成) / work_stopped + progressAfter=100%
    DOING --> BLOCKED: task_done(卡住) / work_stopped
    DOING --> CLAIMED: task_done(已接手) / work_stopped
    BLOCKED --> TODO: 退回
    BLOCKED --> CLAIMED: 解阻
    BLOCKED --> DOING: 解阻恢复 / work_started
    DONE --> TODO: 重开（保留部分进度）
```

**说明**：状态迁移以 `lib/tasks.mjs` 的 `ALLOWED_MIGRATIONS` 为唯一权威（本图与它一致；`task_claim` 只改 owner，状态迁移仍由 `task_done` 执行）。进入「在做」自动开段；在工作中的暂停/继续只开关工作段、不改变状态；从「工作中」离开「在做」收口当前段，从「已暂停」离开「在做」无需再收口；「卡住」不算有效工时；重开不回滚已记录事件与有效工时。

## §5 状态与 schema

### 5.1 持久化（`<工作区>/.thincoder/tasks.json`，schema version 2 / 产品 v3）

**命名约定**：产品/批次称 v3，但落盘 `version` 字段固定为 **2（schema version 2）**；不得写成 `version: 3`。读兼容 v1，首次成功写升级为 v2。

```json
{
  "version": 2,
  "rev": 12,
  "goals": [
    { "id": "g-1", "title": "任务台账 v3", "description": "...", "status": "进行中",
      "source": "user", "createdBy": "user", "createdAt": "...", "updatedAt": "...",
      "doneAt": null, "archivedAt": null }
  ],
  "tasks": [
    { "id": "t-10", "kind": "work", "title": "接通原生侧栏挂载", "status": "在做",
      "check": "...", "why": "...", "priority": 1, "evidence": null,
      "blockedReason": null, "blockedBy": null,
      "createdAt": "...", "doneAt": null, "createdBy": "...", "owner": "...", "claimedFrom": null,
      "goalId": "g-1", "parentId": null, "weight": 1,
      "progress": { "done": 3, "total": 5 },
      "startedAt": "...", "updatedAt": "..." }
  ],
  "events": [
    { "id": "ev-37", "at": "...", "type": "task_progress", "actor": "session-...",
      "goalId": "g-1", "taskId": "t-10",
      "progressBefore": { "done": 2, "total": 5 }, "progressAfter": { "done": 3, "total": 5 },
      "note": "原生右栏 tab 已接通", "statusBefore": null, "statusAfter": null }
  ]
}
```

- **谁写谁读**：所有写仅经 `lib/tasks.mjs` 写门；读面 `readTasksView` 返回归一视图（保留旧字段 + 新字段 + 派生）；client/tool/report 不直接解析文件。
- **派生、不落盘**：任务/目标进度百分比、父项汇总、`wallMs`、`effectiveMs`、`workOpen`、`eventsTruncated` 等每次读或构造 payload 时计算；不得存冗余累计数字。
- **旧版兼容**：读 `version:1` 时 `goals=[]`、`events=[]`、任务缺省 `goalId=null`、`parentId=null`、`weight=1`、`progress={done:status==="完成"?1:0,total:1}`、`startedAt=null`；读取不改文件；首次成功写升级为 `version:2`，保留旧字段。
- **推断旧事件**：不写入旧记录；读面可为旧任务的 `createdAt`（`task_created inferred`）与 `doneAt`（完成 inferred）提供只读推断项，明确标记 `inferred:true`。

### 5.2 事件契约（只追加）

| type | 触发 | 关键字段 |
|---|---|---|
| `goal_created` / `goal_updated` / `goal_status_changed` | 目标新建/编辑/状态变化 | `goalId`、before/after 摘要（或事件 note） |
| `task_created` / `task_updated` | 任务新建/改标题/验收/优先级/归属/权重/父子 | `taskId`、`goalId?`、`note?` |
| `task_progress` | 任务进度变化（可能同时带备注） | `progressBefore`/After、`note?` |
| `task_note` | 仅追加备注 | `note` |
| `task_status_changed` | 五态迁移（含完成/阻塞/解阻/重开/开始） | `statusBefore`/After、`note/reason/evidence?`、完成时 `progressAfter:100%` |
| `task_claimed` | 接手 | `owner/claimedFrom`、`claimant` |
| `work_started` / `work_stopped` | 自动进入/离开在做或手动暂停/继续 | `workId`、`taskId`、停止时 `durationMs`、`reason` |

- 事件 `note` 最长 2000 字符，拒绝凭据形态（沿用写入自由文本检测）；不接受客户端指定 `id/at`（服务端分配/取 now，测试可注入时钟）。
- **事件历史不提供任何修改/删除工具或 HTTP action**；未来归档另立设计，本版不做截断。

### 5.3 读面 payload 与 UI 状态

- `GET /tasks` 旧字段（`ledger/counts/sections/views`）保留；新增 `goals[]`（含派生 `progress:{percent, doneTasks,totalTasks}`、`wallSpanMs`（最早 startedAt→最晚 doneAt/now 跨度）、`effectiveMsTotal`（各任务有效工时之和，并行各自计可能重叠））、`tasks` 新/派生字段、`events` 最近窗口（默认 200，上限 1000）与 `eventsTotal/eventsTruncated`；每个 scope view 的旧 `statusCounts/progress` 保留（旧 UI/测试兼容），新 UI 目标卡以目标派生进度为主。
- UI 内存状态：`selectedGoalId`、`activeTab`、`activeFilter`、`expandedRowIds`、`detailId`、`collapsedGroups`、`reportPeriod`；刷新/轮询保留，切 scope 重置筛选/展开/详情（目标选中保留若仍存在）；不写 storage。报告不缓存到盘。
- 计时状态：不存「activeWorkId」之类冗余字段；写门从 events 折叠当前打开的 workId（同一任务最多一个），读面派生 `workOpen/workStartedAt`。

## §6 UI 交互与视觉规范

### 6.1 结构

- 面板顶部：`工作台账` + 范围切换（全部 / 本会话 / 待接手）+ 目标切换/管理入口（当前目标标题可点，菜单列出目标/未归属/＋新建目标）；
- **已完成/归档目标展示规则**：目标选择器按「进行中 / 已完成 / 已归档」分组；进行中默认展开；已完成默认折叠；已归档默认折叠且仅可切换查看；默认选中最近更新的进行中目标；当前选中已完成/归档目标时目标卡仍正常展示其进度/任务；不物理删除目标。
- 目标卡：`当前目标` 小标签、目标标题、状态胶囊（小圆点 + 文字）、大号总进度百分比 + `x/y 项完成`、`挂钟跨度 / 有效工时合计`、分段进度条（done 强调色、active 浅强调、blocked 警告色、待办底色）、最近更新时间；**目标级时间口径**：`挂钟跨度` = 目标下任务最早 `startedAt` → 最晚 `doneAt` 或 `now`（跨度，不求和，避免并行重叠双算）；`有效工时合计` = 各任务有效工时之和，UI/报告须标注「并行任务各自计，可能重叠」；报告仍按任务展示挂钟时长，不把挂钟求和冒称总投入。
- 三 tab：`任务`（默认）/ `时间脉络` / `报告`，使用原生 button + `role=tab`；tab 切换只换面板，不清筛选。
- 空态：无目标显示「新建目标」；无任务显示空态；筛选无匹配与无任务区分；报告空窗明确写出无活动，不造假。

### 6.2 任务视图

- 紧凑行头是独立 `button`（含 `aria-expanded`），只切换 `expandedRowIds`；动作按钮是兄弟节点；
- 行头显示：状态点、标题、进度条+百分比、状态文字、进度单位（如 3/5）、挂钟、有效工时；优先级降为次要/不生色彩；父任务缩进或分组显示；
- 展开详情：验收标准 `check`、工作段条（有效累计 / 当前工作段 / 暂停·继续按钮）、进展列表（时间、类型、进度前后、备注）、动作（记录进展/在侧边聊；待接手紧凑行仍可见「接手」）；
- 人工写操作：进度/备注表单追加事件；暂停/继续计时调 `task_work`；失败/冲突行内提示并刷新；不静默丢弃。
- 筛选保持八档（全部/未完成/待决策/待办/待接手/在做/卡住/完成），**每个 chip 在标签旁显示当前目标 + 当前范围下的匹配计数**（如「全部（47）」「未完成（32）」「待办（14）」，为 0 也显示）；计数 = `scoped.filter(t => taskMatchesFilter(t, f.key, sessionId)).length`（`all` 为 `scoped.length`），必须等于点该 chip 后列表呈现的任务条数；各筛选谓词可重叠，不要求相加等于全部；计数随目标/范围切换、刷新、轮询与写操作后自动更新，由当前读面派生不新增持久字段。样式弱化为低对比 chips 横向滚动；已完成组弱化，默认折叠/后排；scope 切换重置筛选/展开/详情，轮询保留。

### 6.3 时间脉络

- 日期分组标题（今天/昨天/具体日期）+ 时间轴；事件卡显示时间、类型、目标/任务标题、进度变化或备注、时长；休止间隔用留白提示（如「休止 52m」）；默认按时间倒序；最新事件窗口取 payload。
- 来源：`events` + 旧任务推断条目（明确标记）；不把聊天记录当时间线，不按优先级排序。

### 6.4 报告

- 顶部报告日期/周期切换（日报/周报；自定义可后续开放）、KPI（完成/有进展/卡住/有效工时）、分段内容（完成了、有进展、卡住·待决策、下一步、按目标汇总）；按钮「复制 Markdown」「导出 .md」；
- 底部说明：事实由台账事件即时计算，不存文件；模型可读取同源事实来写总结；导出后无后台任务。

### 6.5 视觉令牌与层次

- 延续宿主明暗主题，不写死浅色：定义语义变量（画布/面板/表面/弱表面/正文/弱文/边框/强调/强调弱底/成功/警告/危险），全部用 `light-dark()` 或宿主变量；
- 字号 ≥11px；正文 12–13.5px；标题 15–17px；目标百分比 27px 左右大字；等宽数字 `font-variant-numeric: tabular-nums`；
- 圆角：面板 22px、目标卡/任务卡 14–16px、小按钮 8px；阴影轻；零大环图、零满屏彩虹 badge、零重复计数行；单一强调色只用于进度/激活/主要动作。

## §7 防偏离与测试

- **模型/写门单元测试**（新增或扩既有测试档，按生命周期登记）：
  - 目标增改/状态/归档/多目标/未归属；非法 goalId、parentId 跨目标/环、权重 ≤0、进度越界、父任务写进度、归档有未完成任务等均拒绝且文件字节/rev/事件零变化。
  - 进度汇总：叶子 done/total、权重、父子多层、完成封顶 100%、非完成封顶 99%、空目标 null、旧任务缺省；随机快照性质测试（权重归一、和一致）；手改/损坏快照里的 parentId 环、自环、深度 >64 读面不得栈溢出，返回 invalid/0（写门仍拒绝并零写）。
  - 双时钟：进入在做自动开段、暂停/继续、卡住/接手/完成自动收口、重开累计、跨会话事件、now 注入；挂钟与有效工时不混；pause/resume 幂等拒绝零写；目标挂钟取跨度不求和（并行不双算），有效工时合计标注并行各自计/可能重叠。
  - 事件只追加：成功写事件类型/字段/顺序正确；拒写无事件；事件不可改删（无 API/工具）；legacy 读不写盘；首次写升级保留旧字段；事件 id 单调。
- **报告测试**：本地自然日/周/自定义范围（含跨午夜工作段、周界、空窗、无 events 旧账本、DST 边界按本地 Date 行为）；完成/进展/阻塞/决策/下一步/目标汇总/有效工时与事件一致；报告函数前后文件 hash/mtime 不变；`task_report` 与 HTTP 返回同源；Markdown 稳定；无模型调用。
- **工具/路由契约**：`task_add/task_update` 扩展参数；新工具 `goal_add/goal_update/task_work/task_report`；所有写工具成功触发 `onCommitted`、只读工具不触发；旧工具参数/返回兼容；`POST /tasks/action` 闭合集逐项契约：`goal_create/goal_update/task_update/task_progress/task_note/task_work`（`task_work` 用 `workAction:"pause"|"resume"`，所有 action 必须显式整数 `expectedRev`、缺失/非法 ⇒ HTTP 400 `expected-rev-invalid` 零写），未知 action 拒绝；`task_claim` 仍走 `/tasks/claim`；全部写走写门；路线权限栅栏不绕过；`contract-baseline`/平台面测试更新计数与 EXPECT。
- **客户端真实渲染**（沿用 `node:vm` 加载真实 bundle，不以源码正则代替）：默认目标卡/三 tab/任务紧凑行；点行头展开（`aria-expanded`）/兄弟动作；八档筛选 chips 显示当前目标+范围匹配计数（含 0；切目标/范围/写后更新；点击后列表条数与计数一致）；时间脉络按日与留白；日报→周报切换；手动目标表单与进度/备注/暂停按钮发出正确 POST 并更新；冲突/错误提示；空态；无 storage 写入；旧 v2.1 环图/默认展开/选择器旧锁按新设计有意更新并在测试注释说明。
- **侧栏适配器 stub**：无 betterSidebar + 有 native ⇒ 只注册 native；有 betterSidebar ⇒ 默认 better，且不再挂 native；二者都无 ⇒ 不抛、降级保留；服务抛错 ⇒ 不崩；cleanup 注销；决策窗口后迟到服务不改挂（直到重载）；`inject` 不含 `betterSidebar`；原生 tab/slot 同 id、同面板；**最低支持版原生 sidebar 包存在性与 manifest 注入语义实测结论登记；若 manifest 为硬依赖则按 D7 备选纯运行时探测，且无原生包版本不得整客户端 pending**。
- **既有回归**：v2.1 注入接线/预算/提醒/dsh-lore 测试全绿；旧 `tasks.json` 测试与文档闸全绿；新增档案/顶层用例同步 `docs/test-lifecycle.md`、`test/guard-e.test.mjs` T-E19、`AGENTS.md` §五；全量 `npm test` + 三闸实跑。
- **旧锁清单（有意更新，禁止删断言凑绿）**：`test/tasks.test.mjs` 中只认五态/旧视图结构/默认展开/大环图/`.tc-tasks-donut` 的断言；v2.1 payload 旧进度断言保留兼容，但新 UI 测试改为目标/任务派生进度；`test/anti-drift.test.mjs` 注入预算/旧 context 锁若因指令文案更新需同步；新增工具/路由纳入契约 EXPECT。

## §8 边界与失败方向

- **旧账本/畸形**：读面 fail-open（畸形照现有规则给空+痕，不崩）；写面 fail-closed；旧记录无事件时推断条目标记 `inferred`；不写回假事件；**读面遇到 parentId 环/自环/深度 >64 用 visited/depth 守卫返回 invalid/0，不栈溢出**。
- **并发与多会话**：仍由 `rev` 乐观锁；并发写只有第一个成功，其余 `rev-conflict` 零写入；事件与任务同文件原子替换；多个会话可读同一工作区，但同一任务的最多一个打开工作段由事件折叠与写门保证。
- **时间与时钟**：`now` 由服务端写门取（测试注入）；时钟回拨导致结束早于开始则拒绝负时长并记录 warn，不写负数；跨午夜按时间窗交集拆段；本地时区自然日/周，暂不支持自定义时区/跨时区团队；ISO 时间统一 UTC 存储、按本地展示。
- **目标生命周期**：目标有未完成任务时归档拒绝（`goal-has-open-tasks`）并提示先完成/改归属；目标选择器按「进行中 / 已完成 / 已归档」分组——已完成默认折叠，已归档默认折叠且仅可切换查看；当前选中的已完成/归档目标仍可查看；目标不物理删除；任务改 goalId 后父任务必须在同一目标内否则拒绝；删除任务不存在于本版。
- **事件/数据增长**：`events` 无上限、无删除/归档；payload 默认事件窗口 200/上限 1000，超出标 `eventsTruncated`；报告在服务端折叠全部事件计算，不做分页；未来归档/压缩另立设计。
- **有效工时诚实边界**：只有明确开始的工作段计时；暂停/卡住/交接/完成自动停；页面关闭不影响已记录事件（未闭合段在下次读时按 now 继续计，直到下一次写或完成；如果长时间离开且未暂停，挂钟继续、有效工时也会继续——这是用户未暂停的选择；UI 应提示可暂停）。不提供自动离开检测（非目标）。
- **侧栏可用性**：better-sidebar 延迟出现按既有有界重试；挂载决策在有界窗口结束后一次性定案，窗口后迟到的服务不改挂（直到插件重载/页面重开再评估）；原生服务/槽位缺失不抛，回退 better-sidebar 或会话内；两个同时可用时默认 better-sidebar，只挂一个；热卸载重载时清理注册/定时器/样式；旧 DSH 无原生服务不崩；原生挂载前完成最低支持版 manifest inject 语义实测（硬依赖则改纯运行时探测，不写 manifest）。
- **报告只读性**：`GET /tasks/report`、`task_report` 前后 `tasks.json` 与报告目录字节不变（本身无报告目录）；导出只由浏览器用户手势触发下载，node 侧无写。
- **安全/权限**：自由文本（目标说明、备注、事件 note）过凭据形态检测；HTTP 沿用信任栅栏 + 工作区根由目标会话 cwd 决定；不接受请求指定任意文件路径；新增工具权限按现有角色分类，只读报告不提升权限。
- **旧数据升级失败**：写门升级失败/写盘失败保持原文件（原子写既有失败语义），返回错误不撒谎；升级后写 `version:2`，旧版插件若只认 version:1 无法读 v2：升级前提示/文档说明；回滚需备份，本版不改旧插件读面。
- **UI 兼容**：旧 payload 缺 `goals/events/progress` 等字段时新客户端隐藏对应区或显示空态，不崩、不把缺字段当 0%；旧服务只返回五态时降级为现有视图（如可行）；不写 storage。

## §9 受影响文件清单与实施顺序

### 受影响文件（预计，实施前以设计评审为准）

- **核心写门/读面**：`lib/tasks.mjs`（schema v2、goals/tasks/events、写门扩展、读面派生、兼容与升级）；新增纯函数叶子 `lib/task-progress.mjs`（进度/工作段/时间派生）；新增纯函数叶子 `lib/task-report.mjs`（时间窗与报告/Markdown）。
- **工具/路由/提示**：`lib/tool-tasks.mjs`（工具 schema/execute、payload、onCommitted、报告路由数据）；`lib/index.mjs`（新工具注册、HTTP 路由、任务写门 wiring、静态 EXPECT 接线）；`lib/runtime-injection.mjs`（常驻指令文案更新，保持预算）。
- **客户端/侧栏**：`lib/client.js`（面板重做、目标/表单/进度/计时/报告/复制导出、原生+better-sidebar 双挂载器、旧 UI 测试钩子）；`package.json`（dsh.client.inject 补原生 sidebar 包；版本/CHANGELOG 另批发版）。
- **契约/测试**：`lib/contract-baseline.mjs`、`test/tasks.test.mjs`、`test/anti-drift.test.mjs`、`test/contract-baseline.test.mjs`、`test/platform-surface.test.mjs`、可能新增测试档（按生命周期登记 `docs/test-lifecycle.md` / `test/guard-e.test.mjs` / `AGENTS.md` §五）；不替换/删除既有 v2.1 回归测试（按设计有意更新旧 UI 锁）。
- **文档**：本需求/设计档、docs/README 地图；实施验收后按 t-38 类流程更新 README/CHANGELOG/版本。
- **不动**：`.lore/` 生成物、其他会话的未跟踪 consult-minutes、v2.1 的 `lib/lore-hint.mjs` / `lib/task-reminder.mjs` / `lib/runtime-injection.mjs` 预算常量与 compose 逻辑（除指令文案）、`lib/readonly-tools.mjs`。
- **已改（2026-12-17 代码评审 #1 裁定）**：`lib/consult-ro-restrict.mjs` 属本批合法改动——依 D8「新写工具与现有写工具同级；具体白名单/deny 表按仓内现行契约实现并在测试中登记」，向 `READONLY_DENY` 增补 `goal_add` / `goal_update` / `task_work`（`task_report` 只读不进 deny）；`test/consult.test.mjs` 已登记并可失败；`lib/readonly-tools.mjs` 未改。

### 实施顺序（建议）

1. **模型与写门**：FR-1 + `task-progress.mjs` + 单元测试（旧数据兼容、目标/进度/双时钟/事件、写入失败零写）。
2. **工具/路由/报告**：FR-2 + `task-report.mjs` + `onCommitted` 扩展 + HTTP endpoints + 契约登记。
3. **客户端与双挂载**：**前置实测门（#2）**：先在最低支持版核实 `deepseek-ai/dsh-client-ui-sidebar-right` 包存在性与 manifest 注入语义；若为硬依赖则按 D7 备选不写 manifest、改为纯运行时探测并回写本档；然后 FR-4（原生/better-sidebar 适配器 stub 测试先绿）→ 新面板（任务/时间脉络/报告、人工写操作、导出）→ 旧 UI 锁有意更新与真实渲染测试。
4. **提示/文档/全量验收**：常驻指令、contract baseline、文档闸、全量测试；真机验收单登记（原生右栏真实出现、双挂载不重复、真实导出、重启后旧数据）。设计评审 PASS 后再派 `eng_coder`；实现阶段仍遵守工单审计与代码评审流程。

## §10 后续订正（2026-12-17，t-50 / 0.43.45）：在办 ≠ 在做与状态明细

### 10.1 背景、根因与证据

- 2026-12-17 下游反馈 + 本仓只读复现：`mal-analyze-cli/.thincoder/tasks.json`（`rev=4366`，835 条；待办 3 / 已接手 0 / 在做 5 / 卡住 0 / 完成 827）上，`renderTaskDigest` 输出 `…待你决策 0·在做 8·卡住 0·完成 827`；`renderTaskListText` 输出 `…在办 8…`；`renderBoardText`（实际会话 id）输出 `—— 本会话（8）——` / `—— 任务（8）——`。
- 根因：`renderTaskDigest` 直接拼 `active.length` 并标「在做」；`active` 是 `待办 + 已接手 + 在做` 的 work 混合桶。看板与列表标签/scope 头未说明口径。另：`view.counts.todo` 按全账本状态计数（含 `kind=decision` 的待办）；`view.counts.doing` = 在做 + 已接手合计；二者都不能作为 `active` 的三分明细。

### D9 · 口径与单一派生（用户 2026-12-17 确认「按你建议」）

- **口径**：在办 = 待办 + 已接手 + 在做（`kind=work` ∧ 未完成 ∧ 未卡住）；在做 = 仅 `status === "在做"`。`待你决策` 是独立桶（`kind=decision` 且未完成），不参与在办子项。scope 数（`mine`/`all`）是该范围内全部条目数，标题明确写「共 N 条」，不冒充在办。
- **选定方案**：服务端 `lib/tasks.mjs` 新增并导出纯函数 `formatActiveBreakdown(tasks)`：遍历传入的 active 桶/行对象（必须带 `status`），分别计 `todo/claimed/doing`，`other = total - todo - claimed - doing`，输出 `在办 N（待办 a·已接手 b·在做 c[·其他 d]）`。摘要、`task_list` 首行直接传 active；看板文本的 `active` 分区传该分区行对象。客户端 `lib/client.js` 用同谓词过滤出 `scoped` 中 activeWork 后按同一格式生成侧栏明细行（浏览器 bundle 独立，保留一个小型同形 helper，由 T-50 锁两端输出一致）。
- **被否决备选**：① 直接把摘要的「在做」改成「在办」不带明细——不能展示三分构成，下游仍难分辨；② 用 `counts.todo/doing` 或 `statusCounts` 拼明细——会把 decision 项计入待办，或把已接手混进在做；③ 把内部 `active` 字段/group key 改名为 doing/pending——破坏既有载荷、测试与 API 兼容；④ 拆成两个独立分区——需改区块顺序与 UI 结构，超出文案修复范围。

### FR-6 · 修改点（读取/渲染层，零 schema/写门改动）

- `lib/tasks.mjs`：新增 `formatActiveBreakdown`；`renderTaskDigest` 头部改为 `待你决策 D·<在办明细>·卡住 B·完成 C`。
- `lib/tool-tasks.mjs`：`buildScopeView` 的 active 分区 title 由「任务」改为「在办」；`renderTaskListText` 首行用 `formatActiveBreakdown(v.active)`，分组名「任务」→「在办」；`renderBoardText` 对 `s.key === "active"` 的分区标题使用 `formatActiveBreakdown(s.tasks)`，scope 头改为 `本会话（共 N 条）` / `待接手（N 条）` / `全部（共 N 条）`，底部汇总带「共 N 条」。
- `lib/client.js`：scope 按钮改为 `（共 N 条）`；任务视图筛选下新增 `tc-tasks-note` 明细行（`data-testid="active-summary"`）；八档 chips 的计数谓词保持既有设计（`待办` chip 仍按 `status === "待办"`，含 decision 项，不做改动）。
- 不改：`tasks.json` schema/字段、写门、事件、`counts` 旧字段语义、HTTP 载荷结构、排序/筛选规则。旧任务视图中的目标卡、报告、时间脉络不受影响。

### 10.2 防偏离与测试

- `test/tasks.test.mjs` 新增顶层 `T-50`（29 条）：夹具一（待办 3 + 在做 5）断言摘要/列表/看板/侧栏出现 `在办 8（待办 3·已接手 0·在做 5）` 且不出现 `在做 8`，看板 scope 为 `本会话（共 8 条）`；夹具二（待办 3 + 已接手 2 + 在做 5 + 待办决策 1）断言 `待你决策 1·在办 10（待办 3·已接手 2·在做 5）`，证明决策不进在办、已接手不进在做。既有 T-17 的三区按钮文案锁随新 scope 标注更新。
- 只用真实 `renderTaskDigest` / `renderTaskListText` / `renderBoardText` / `renderClientBoard` 输出断言；负控为「不得出现在做 8/在做 10」。下游台账只读探针复核输出与新口径一致。
- 全量测试与三闸随发版批实跑；计数行、`docs/2026-09-17-scope-alignment-design.md` 绑定值同步更新。

### 10.3 边界与风险

- active 中出现未知状态：`other > 0` 时追加「其他 N」，保持分项和=总数；空数组/缺省 → `在办 0（待办 0·已接手 0·在做 0）`。
- scope 头数字包含完成/决策/卡住是既有事实，用「共 N 条」显式区分；不把它误标为在办。
- 决策项的 `status=待办/在做` 仍计入 chip「待办/在做」（既有筛选用例口径按原始 status）；摘要/看板的在办明细明确排除决策项，二者用途不同，已在 §10.1 记录，不视为回归。
- `ledger.mode=off`：摘要不输出，侧栏仅显示关闭说明，不受本次修改影响。

## §11 后续订正（2026-12-19，t-53 / 0.43.48）：任务行编号、在做强调与时间线排序

### 11.1 背景与根因

- 2026-12-19 用户真机验收 t-52 后反馈，附 `threat-intel` 台账（`rev=2607`，g-1 的 11 条任务）。对同一磁盘数据的只读核对：
  - 未完成三行顺序为 t-459（待办，`priority=0`，`updatedAt=2026-12-19T03:32:10.643Z`）→ t-456（在做，`priority=-1`，`06:54:19.686Z`）→ t-458（待办，`priority=-1`，`03:32:10.557Z`）；
  - 已完成前几行为 t-462（`priority=95`，`updatedAt=03:32:10.776Z`，`doneAt=03:31:37.138Z`）→ t-461（`priority=90`）→ t-451（`priority=0`，`doneAt=2026-12-18T20:25:55.897Z`）→ t-452…，而 t-455 实际在 `06:52:36.280Z` 才完成。
- **根因**：① `lib/client.js` 的 `TaskRow` 只渲染状态点/标题/进度/双时钟，没有渲染 `.tc-tasks-id`（CSS 仍留有旧样式但 DOM 已不用）；② 状态仍是 `.tc-tasks-meta` 灰色小字，和挂钟等次要读数同级；③ `TasksPanel` 的 `orderedActive = orderTasksTree(activeFiltered)` 直接沿用服务端 `readTasksView` 的 `compareTasks` 顺序（`priority` 降序 → id 升序 → createdAt 升序），这是摘要 Top-N 的全序，不是用户读任务列表时预期的时间线。

### D10 · 编号常显、状态胶囊化，仅「在做」高强调（选定）

- 每行在状态点后固定显示 `t-xxx` 等宽中性小徽标（`.tc-tasks-id`），始终可见，不依赖 hover/展开/`title`；仍保留 `data-task-id` 与 key。
- 状态统一渲染为 `.tc-tasks-status is-<slug>`：在做用强调色实心（`.is-doing`，`background: var(--tc-accent)` + 加粗 + 外圈），所在行 `.tc-tasks-row.is-doing` 加 3px 内阴影左侧条、强调色边框和轻底色；已接手/卡住/完成用低饱和同色系轻底，待办中性。
- 被否决：① 只在展开详情显示编号（列表层仍无法定位）；② 只改 `title` tooltip/`aria-label`（不算可见，用户要能直接读）；③ 所有状态都上高饱和实心（满屏彩虹，违 §6.5 低饱和方向；只对需要一眼看出的「在做」高强调）；④ 只靠状态点颜色（7px 圆点识别弱，用户明确说没有显眼标识）。

### D11 · 侧栏列表按「最近活动时间」倒序（选定）

- 排序键按优先级取任务的时间戳：`updatedAt`（最新写入/进展/状态变化）→ 缺失依次回落 `doneAt` / `startedAt` / `createdAt`；直接 `Date.parse` 比较毫秒，倒序（最新在前）。同毫秒按任务 id 的数值部分降序，再按 id 字典序兜底。与「时间脉络」tab 的「最新在前」同向。
- 应用范围：仅客户端任务列表渲染；`sortTasksByTimeline(activeFiltered)` 与 `sortTasksByTimeline(doneFiltered)` 后交 `orderTasksTree`，其子节点也按同一比较器（仍是父在前、子缩进在后）。未完成组/已完成组分别排序。
- 被否决：
  - **B1 改服务端 `compareTasks`**：摘要 Top-N / 注入行 / `task_list` 文本 / 既有全部优先级测试都锁该全序；为了列表观感改全库排序会越界。保留服务端优先级全序，客户端只改展示顺序。
  - **B2 按 `createdAt` 或 id 升序（最早在前）**：最新发生的在做/刚完成会被压到下面，需要滚动找当前工作；也与时间脉络默认倒序不一致。
  - **B3 按 `doneAt` 只排已完成、按 createdAt 排未完成**：键不统一且 `doneAt` 缺失时退化；统一用最近活动戳更简单稳定。
  - **B4 由用户点排序控件**：用户要的是合理默认，不要求新控件；新增控件还会引入 UI 内存状态与持久化边界，收益低。

### 11.2 机制伪代码与数据流

```mermaid
flowchart LR
  S["服务端 readTasksView\ncompareTasks: priority↓, id↑, createdAt↑"] --> P["buildTasksBoardPayload.tasks\n原序保留（摘要/Top-N/task_list 不变）"]
  P --> C["客户端 TasksPanel:\nscoped → filtered → activeFiltered / doneFiltered"]
  C --> T["sortTasksByTimeline:\nupdatedAt (→doneAt→startedAt→createdAt)↓, id 数值↓"]
  T --> O["orderTasksTree（父在前，子按同比较器）"]
  O --> R["TaskRow 渲染\n• .tc-tasks-id 常显 t-xxx\n• .tc-tasks-status is-<slug>\n• .is-doing 行左侧强调条"]
```

```js
// lib/client.js（新增，不改服务端）
function taskTimelineMs(t) {
  for (const k of ["updatedAt", "doneAt", "startedAt", "createdAt"]) {
    const ms = Date.parse(t?.[k])
    if (isFinite(ms)) return ms
  }
  return 0
}
function taskIdNum(t) { const m = /(\d+)$/.exec(String(t?.id || "")); return m ? Number(m[1]) : -1 }
function compareTasksByTimeline(a, b) {
  const ta = taskTimelineMs(a), tb = taskTimelineMs(b)
  if (tb !== ta) return tb - ta
  const na = taskIdNum(a), nb = taskIdNum(b)
  return nb !== na ? nb - na : String(b?.id || "").localeCompare(String(a?.id || ""), "en", { numeric: true })
}
function sortTasksByTimeline(list) { return (Array.isArray(list) ? list : []).slice().sort(compareTasksByTimeline) }

// TasksPanel
const orderedActive = orderTasksTree(sortTasksByTimeline(activeFiltered))
const orderedDone = orderTasksTree(sortTasksByTimeline(doneFiltered))
// orderTasksTree: kids.sort(compareTasksByTimeline)（之前按 createdAt 升序）
```

- 后置：`sortTasksByTimeline` 纯函数、不改原数组；无时间字段的任务回落到 id 数值降序；相同输入同输出（确定性）。
- TaskRow DOM 顺序：状态点 → `.tc-tasks-id`（`t.id`）→ `.tc-tasks-name`（标题）→ minibar → 百分比 → `.tc-tasks-status is-<slug>`（状态胶囊）→ 进度单位 → 挂钟 → 有效工时；展开详情/动作按钮位置不变。

### 11.3 状态与 schema

- 无新增/变更持久化字段、无服务端 API 变更、无新依赖；所有排序/强调由既有 payload 的 `tasks[]` 字段派生。
- `priority` 仍保留在服务端排序/摘要选条与任务数据中，本批只让它不再决定侧栏行顺序。

### 11.4 防偏离与测试

- `test/tasks.test.mjs` 新增顶层 **T-53**（tasks 32→33，全套 936→937）：用截图同构夹具渲染真实客户端；断言未完成顺序 `t-456 → t-459 → t-458`（priority=0 的 t-459 不得提前）、点「完成（3）」后已完成顺序 `t-455 → t-462 → t-451`；每行 `.tc-tasks-id` 文案=id 且在行头可见文本；t-456 行/胶囊含 `is-doing` 且文案「在做」；t-459 不具 `is-doing`。
- T-17 待接手点击夹具按新排序补 `t-1 updatedAt=02:00`、`t-2 updatedAt=01:00`，使 A 会话待接手首行仍为 t-2、B 会话（t-2 被接手后）首行仍为 t-1；其余断言不改。
- **负控/变异**：不渲染 `.tc-tasks-id` ⇒ 编号断言红；去掉 `.is-doing` 行/胶囊类名 ⇒ T-53 在做断言红；排序退回原 `priority` 序 ⇒ 未完成（t-459 会提前）/已完成（t-462/t-451 顺序不对）断言红。
- 发布批实跑全量测试与三闸；真机需重启 DSH 后看实际侧栏（用户决定时机）。

### 11.5 边界与影响

- 任务无 `updatedAt`（旧账本/旧夹具）：依次回落 `doneAt/startedAt/createdAt`；都无则同 ms=0，按 id 数值降序。
- 父子任务：父仍是根顺序的一部分；子保持缩进挂在父下，子之间按同一时间线比较器（不再按 createdAt 升序）。
- 正在做但长时间未更新的任务可能被最近更新的待办排在前面：这是时间线语义的结果，靠实心「在做」徽标+左侧条识别；不把优先级混回列表。
- 已完成组默认折叠规则不变；展开后最新完成/更新者在最上。筛选/计数/写门/详情/时间脉络/报告完全不变。
- 窄侧栏：新增编号徽标与状态胶囊约占 45–55px，标题可收缩省略（`min-width:60px`）；完整标题可通过标题元素的 `title` 悬停提示查看（与编号徽标 title 同）；展开详情/动作等交互不变。

### 11.6 受影响文件

- `lib/client.js`：`taskTimelineMs`/`taskIdNum`/`compareTasksByTimeline`/`sortTasksByTimeline`、`orderTasksTree` 子排序、`TasksPanel` 两组排序入口、`TaskRow` 编号+状态胶囊、`is-doing` 行类、相关 CSS。
- `test/tasks.test.mjs`：T-53 新增；T-17 夹具 updatedAt。

## §12 后续订正（2026-12-20，t-54 / 0.43.49）：目标菜单任务数 + 空目标下的未归属任务提示

### 12.1 背景、实测与根因

- 用户 2026-12-20 截图：助手称已把 `t-463`～`t-475` 登记进 `threat-intel` 台账，但看板显示「尚无任务 0/0」。只读核对 `threat-intel/.thincoder/tasks.json`（`rev=2635`）：
  - `t-463`～`t-475` 共 13 条：`owner/createdBy=session-482f1120…`，**全部 `goalId: null`**；
  - `goals`: `g-1` 已完成（11 条任务）；`g-2` 进行中、`updatedAt=2026-12-19T17:05:13.128Z` 最近更新、**0 条任务**；
  - 全库 475 条中 464 条未归属；本会话名下 55 条 = g-1 的 11 条 + 未归属 44 条（含新 13 条）。
- 根因（`lib/client.js` TasksPanel）：① 默认 `defaultGoalId(data)` 按既有规则选最近更新的进行中目标 `g-2`，任务只按 `goalId===selected` 过滤，未归属任务不在其中；② `scoped.length===0` 的空态只显示「这个范围下还没有任务。」，未提示未归属存在与入口；③ 目标菜单项只显示标题，不显示各目标/未归属的任务数；模型在 `task_add` 漏写 `goalId` 时用户无法从看板看出任务去向。
- 另注：宿主会话目标被暂停后，t-51 的自动关联只在创建时建台账目标，不回写状态，所以 `g-2` 在台账仍是「进行中」而被默认选中；本批不改该边界，只让空目标下的未归属任务可见。

### D13 · 目标菜单选项显示当前 scope 全状态任务数（选定）

- 在 TasksPanel 渲染前按 `allTasks.filter(t => taskInScope(t, activeScope, sessionId))` 算 `goalTaskCounts[goalId]++` 与 `unassignedScopedAll[]`；菜单中每个目标项渲染 `title`（`.tc-goalitem-title`，单行省略 + `title` 全文）与右侧 `.tc-goalitem-count` 文本 `N 条`；「未归属」同样显示 `unassignedScopedAll.length + ' 条'`。计数包含该 scope 下全部状态（完成/卡住/决策等），与 chip 的状态筛选无关；scope 切换后自动重算。
- 被否决：① 只把未归属任务数加到空态而不改菜单（用户在其他目标有任务时仍看不到未归属入口）；② 计数按 statusFilter 变化（会让「有多少任务」随筛选跳动，不利于目标总览；空态提示才按筛选计数保证可落地）；③ 合并显示所有目标任务（破坏目标进度/卡片语义）。

### D14 · 空目标空态给「查看未归属」一键入口（选定）

- 条件：`selected !== UNASSIGNED_GOAL && scoped.length === 0 && unassignedMatching.length > 0`，其中 `unassignedMatching = unassignedScopedAll.filter(t => taskMatchesFilter(t, activeFilter, sessionId))`。
- 渲染在任务列表 body 空态后：`.tc-unassigned-hint`（`role=status`，`data-testid=unassigned-hint`）文字 `当前目标在当前范围下暂无任务；另有 N 条未归属任务。` + 按钮 `.tc-unassigned-hint-btn`「查看未归属」。
- 点击按钮仅 `setSelectedGoalId(UNASSIGNED_GOAL); setGoalMenuOpen(false); setEditingGoal(null)`；保持当前 scope 与 activeFilter（N 已按 activeFilter 计数，切后能看到对应任务）。切到未归属后提示消失。
- 被否决：① 自动把未归属任务绑定到当前目标（擅改归属、可能绑错目标；用户明确「不需要你帮我写入目标」）；② 自动改默认目标为未归属（违背 §6.1 默认最近更新进行中目标，且会影响有任务的目标）；③ 把未归属任务混进每个目标的列表/进度（污染目标口径）；④ 在无归属任务时也显示提示（噪音）。

### 12.2 机制伪代码与数据流

```mermaid
flowchart LR
  A["allTasks（payload.tasks）"] --> B["按当前 scope 过滤\ntaskInScope(t, activeScope, sessionId)"]
  B --> C["goalTaskCounts[goalId]++\nunassignedScopedAll[]"]
  C --> D["目标菜单：每项/未归属右侧 N 条"]
  B --> E["scoped = 当前目标 + scope"]
  C --> F["unassignedMatching = unassignedScopedAll\n.filter(activeFilter)"]
  E --> G{"selected ≠ 未归属 ∧ scoped=0\n∧ unassignedMatching>0 ?"}
  G -- 是 --> H["空态提示：另有 N 条未归属任务 + 查看未归属"]
  H -- 点击 --> I["setSelectedGoalId(未归属)（保留 scope/filter）"]
  G -- 否 --> J["既有空态/正常行渲染"]
```

```js
// 计数（scope 全状态；不随 activeFilter）
const scopeTasksAll = allTasks.filter(t => taskInScope(t, activeScope, sessionId))
const goalTaskCounts = {}; const unassignedScopedAll = []
for (const t of scopeTasksAll) {
  if (t.goalId) goalTaskCounts[t.goalId] = (goalTaskCounts[t.goalId] || 0) + 1
  else unassignedScopedAll.push(t)
}
// 菜单项：<span class='tc-goalitem-title' title='full title'>title</span><span class='tc-goalitem-count'>N 条</span>
// 空目标提示（filter 口径计数）
const unassignedMatching = unassignedScopedAll.filter(t => taskMatchesFilter(t, activeFilter, sessionId))
const showUnassignedHint = selected !== UNASSIGNED_GOAL && scoped.length === 0 && unassignedMatching.length > 0
// 按钮 onClick: setSelectedGoalId(UNASSIGNED_GOAL); setGoalMenuOpen(false); setEditingGoal(null)
```

- 后置：不写任何文件/不调用 HTTP；仅派生渲染与本地 UI state。`selected === UNASSIGNED_GOAL` 或 `scoped.length > 0` 时提示恒不出现。

### 12.3 状态与 schema

- 无持久化字段/后端载荷变更；仅在 TasksPanel 渲染期计算临时映射；新增 CSS 类 `.tc-goalitem-title`/`.tc-goalitem-count`/`.tc-unassigned-hint`/`.tc-unassigned-hint-btn`。

### 12.4 防偏离与测试

- `test/tasks.test.mjs` 新增顶层 **T-54**（tasks 33→34，全套 937→938）：夹具 g-1（进行中，1 条任务）、g-2（进行中、最近更新、0 条）、g-3（已完成）；未归属 t-10 在做 / t-11 待办 / t-12 完成属 s-1，t-13 属 s-other。默认选 g-2/本会话：提示文案 `另有 3 条未归属任务`（不含 t-13）；菜单计数 g-1=`1 条`、g-2=`0 条`、未归属=`3 条`；点「查看未归属」后提示消失、可见未归属任务、未完成行序 `t-11 → t-10`；scope=全部 后未归属=`4 条`；切到 g-1 不再显示提示且显示其任务。
- 既有 chip 测试的 `clickGoal` 辅助按 `.tc-goalitem-title` 匹配（菜单项文本现含计数 `N 条`），其余断言不变。
- **负控/变异**：去掉空态提示块 ⇒ 首屏提示断言红；计数固定不随 scope ⇒ 菜单 `3 条/4 条` 断言红；提示条件漏 `selected !== UNASSIGNED` ⇒ 未归属视图仍显提示断言红；把 `taskInScope` 去掉 ⇒ 本会话计数会含 t-13（4 而非 3）断言红。

### 12.5 边界与影响

- 选中真实目标在当前 scope 下 0 条、但有符合当前筛选的未归属任务 ⇒ 显示提示；若当前筛选下未归属匹配为 0（如筛选「在做」而本会话未归属都非在做）⇒ 不显示，避免点了看不到。
- 当前目标自身有任务（即使筛选后暂时 0 条）⇒ 不显示未归属提示，保留既有「当前筛选无匹配」文案。
- 归属该会话的任务若 `goalId` 指向不存在目标：不计入任何菜单项；既有行为不变。
- 未归属任务不会自动改变归属/默认目标；用户可在提示入口一键查看后自行展开行「保存归属」，或由模型后续 `task_update goalId` 绑定。
- 长目标标题在菜单里单行省略（`title` 保留全文），计数固定在右侧不被挤压。

### 12.6 受影响文件

- `lib/client.js`：TasksPanel 目标菜单计数、空态提示与按钮、相关 CSS。
- `test/tasks.test.mjs`：T-54；T-50 系列 chip 测试的菜单项匹配从整项文本改为 `.tc-goalitem-title`。
- `docs/2026-12-17-task-ledger-v3-workbench-{requirements,design}.md` 追加 §八/§12；`README.md`/`CHANGELOG.md`/`docs/test-lifecycle.md`/`docs/2026-09-17-scope-alignment-design.md` 随发版更新。

## §13 后续订正（2026-12-20，t-55 / 0.43.50）：会话视角默认视图、目标对齐与载荷/刷新性能

### 13.1 背景、实测与根因

- 用户 2026-12-20 反馈（附并行会话台账）：目标与防漂移状态区对不上；待办要么看不到要么只能看未归属；刷新按钮基本无效、加载极慢，只能关掉侧栏重开。
- 对 `D:/workspace/threat-intel/.thincoder/tasks.json`（`rev=2821`）只读实测：6 个目标（g-1 已完成、g-2 进行中但 8 条任务全完成且宿主目标已暂停、g-3 已归档、g-4 进行中 7 完成+3 待办但宿主目标已完成、g-5/g-6 分别为会话 B/A 的当前目标）、450 条未归属。会话 B（`session-a10ceb09…`）15 条分布在 g-4(10)、g-5(3)、未归属(2 完成)，6 条未完成全在 g-4/g-5；会话 A（`session-ac8e3f05…`）15 条在 g-2(8 完成)、g-6(7 未完成)。
- **根因 A（默认目标错位）**：`lib/client.js` 的 `defaultGoalId(data)` 取工作区全局最近更新的进行中目标。g-6 全局更新最晚但属于会话 A；会话 B 默认被带到 g-6，本会话 scope 下 0 条 → 看不到 g-4/g-5 的 6 条待办；切待接手仍按 g-6 过滤 → 看不到其他会话任务。
- **根因 B（投影不按会话）**：`renderLedgerGoalsLine(view)` 与客户端 `ledgerGoalBrief(goals)` 按全局 updatedAt 取前 2 个进行中目标；会话 B 的防漂移宿主目标是 g-5，但底栏/注入先出现 g-6，卡片默认也是全局目标，和防漂移区对不上。
- **根因 C（刷新慢/无效）**：`buildTasksBoardPayload` 为兼容旧版同时返回 `ledger`（4.39MB）+ `views`（4.57MB）+ `sections`（75KB）+ `tasks`（1.15MB）等，实测 490 条任务整份 JSON **10,218,028 字节**，每次刷新/15s 轮询都传；GET 无 `cache:"no-store"`；`load` 无请求序号（慢响应可覆盖新响应）、刷新按钮无忙碌反馈、`refreshing` 不可见；用户感知为点刷新没用。

### 目标与非目标

- **目标**：默认「全部目标」会话视角；目标聚焦仍可选；卡片与防漂移宿主目标配对；底栏/注入只投影本会话目标；compact 载荷 + no-store + 刷新反馈 + 序号守卫。
- **非目标**：不改其他工作区台账、不写 goalId、不同步宿主目标状态到台账 goal.status（g-2/g-4 仍为进行中，作为已知边界）；不改写门/schema/服务端 compareTasks；旧调用方完整载荷保留。

### D15 · 默认视图 = 全部目标（跨目标 + 未归属），目标筛选降级为可选聚焦

- `selectedGoalId` 初值/非法值 → `ALL_GOALS ("__all_goals__")`；菜单首项「全部目标」显示当前 scope 总数；`scoped` 在全部目标下只按 `taskInScope` 过滤。
- 全部目标视图下每行加 `.tc-tasks-goal` 徽标（`g-X` / `未归属`）；单目标聚焦时省略。
- 为什么：旧版整块看板能直接看到本会话名下所有任务；目标应是组织/筛选维度，不应成为默认视野的墙。会话 B 默认即见 g-4 3 待办 + g-5 2 在做 1 待办 + 未归属；待接手/全部 scope 同样跨目标。
- 否决：① 仅把 defaultGoalId 改为按会话选最新目标——仍只看到一个目标（B 只看到 g-5 3 条，漏 g-4 3 条）；② 把未归属/其他目标混入每个目标进度——污染目标统计；③ 保持目标强制筛选，只在空态提示——多目标时永远靠人猜；④ 改服务端默认目标/删除旧目标——破坏兼容与历史。

### D16 · 卡片主目标与防漂移宿主目标配对；底栏/注入只投影自己的目标

- 服务端 `goalRows` 暴露只读 `sessionGoalId`/`sessionId`（来自 t-51 关联元数据；旧目标可空）。
- `primarySessionGoal(data, sid)`：先找 `data.drift.goal.id === goal.sessionGoalId` 且 `goal.sessionId` 为空或等于 sid 的台账目标（`via:"host"`）；无则取 `goalBelongsToSession(g,sid)` 的进行中目标按 updatedAt 最新（`via:"own"`）；再退无会话默认。全部目标视图的 GoalCard 显示该主目标并带 `goal-card-caption` 说明「全部目标视图…卡片显示与防漂移状态区对齐的当前会话执行目标（g-X）」。
- `goalBelongsToSession(g,sid)`：`g.sessionId ? g.sessionId===sid : g.createdBy===sid`（优先关联会话，回退创建者）。
- 服务端 `renderLedgerGoalsLine(view,{sessionId})` 与客户端 `ledgerGoalBrief(goals,sid)` 同规则过滤进行中目标；`index.mjs` 注入传 sid，`DriftBlock` 传 sessionId。未传 sid 的旧调用保持全量。
- 否决：① 直接按 updatedAt 全局排名——正是 B 被 A 的 g-6 抢占的原因；② 改宿主 goal 服务或删除兄弟会话目标——越权；③ 自动把宿主暂停/完成写回台账状态——涉及多会话共享目标/待办保留，另案评估。

### D17 · compact 载荷与刷新可靠性

- 服务端 `buildTasksBoardPayload({..., compact:true})`：在旧 `ledger/views/sections` 构建前提前返回 `{...base, scopes, defaultScope}`；`scopes` 只按 `tasksInScope(view.tasks,key,sid).length` 轻算。旧调用不传 compact 保持原样。
- 路由：`GET /tasks?compact=1` → compact；`POST /tasks/claim` 与 `POST /tasks/action` 的 body `compact:true` → 响应 compact（`buildTaskClaimResult`/`buildTaskActionRoute` 透传）。实测 threat-intel rev2821：完整 **10,218,028 B / 构建 108–128ms** → compact **1,217,157 B / 构建 24–26ms**（体积 11.9%，约 1/8.4）；含 tasks 490、goals 6、scopes。
- 客户端 `fetchTasks` → `/tasks?sessionId=…&compact=1`；`apiCall` GET → `cache:"no-store"`；claim/action body 加 `compact:true`。
- TasksPanel 刷新：`reqSeqRef = useRef(0)`；`load()` 取 `seq=++reqSeqRef.current` 并 `setRefreshing(true)`，响应仅在 `seq===reqSeqRef.current` 时落地并 `setRefreshing(false)`，旧慢响应/旧失败直接丢弃；按钮 `data-testid="tasks-refresh"` 在 refreshing 时文案「刷新中…」且 `disabled`。首屏/手动刷新/15s 轮询共用 load。
- 否决：① 删除旧载荷字段——旧渲染/测试/外部消费者兼容破坏；② 只在客户端删减已到达的 10MB——传输/JSON.parse 成本仍在；③ 降低轮询频率掩盖问题——手动刷新仍慢；（可选后续）再对 tasks 行瘦身/服务端缓存/增量修订未在本批做。

### 13.2 数据流与伪代码

```mermaid
flowchart LR
  A["客户端 TasksPanel\nsessionId=sid"] --> B["GET /tasks?sessionId=sid&compact=1\ncache:no-store"]
  B --> C["buildTasksBoardPayload compact\nbase(goals含关联键/tasks/events/drift)+scopes"]
  C --> D["selected 默认 ALL_GOALS\nscoped = scope 过滤（跨目标+未归属）"]
  D --> E["卡片主目标 primarySessionGoal:\ndrift.goal.id ↔ goal.sessionGoalId\n→ 本会话 updatedAt 最新 → 默认"]
  D --> F["列表：未完成按最近活动倒序 + 行内目标徽标\n已完成折叠；待接手/全部同默认跨目标"]
  C --> G["DriftBlock ledgerGoalBrief(goals,sid)\n→ 只投影本会话目标"]
  C --> H["注入 renderLedgerGoalsLine(view,{sessionId:sid})\n→ 只投影本会话目标"]
  B --> I["load: seq=++reqSeq; refreshing=true\n仅最新 seq 落地；过期响应丢弃"]
```

```js
// 默认选择
let selected = selectedGoalId || ALL_GOALS
if (selected !== ALL_GOALS && selected !== UNASSIGNED_GOAL && !goals.some(g => g.id === selected)) selected = ALL_GOALS
// 卡片主目标（仅全部目标视图）
const primaryInfo = selectedIsAll ? primarySessionGoal(data, sessionId) : { goal: null, via: "specific" }
const cardGoalId = selectedIsAll ? (primaryInfo.goal ? primaryInfo.goal.id : UNASSIGNED_GOAL) : selected
const scoped = allTasks.filter(t => (selectedIsAll ? true : selected === UNASSIGNED_GOAL ? !t.goalId : t.goalId === selected) && taskInScope(t, activeScope, sessionId))

// 服务端 compact
if (compact === true) {
  const scopes = BOARD_SCOPES.map(s => ({ key: s.key, title: s.title, count: tasksInScope(view.tasks, s.key, sid).length }))
  return { ...base, scopes, defaultScope: sid === null ? "all" : "mine" }
}

// 会话投影（服务端/客户端同规则）
const ownGoals = sid ? goals.filter(g => g && (g.sessionId ? g.sessionId === sid : g.createdBy === sid)) : goals
const active = ownGoals.filter(g => g.status === "进行中") // 再按 updatedAt desc 取前 2
```

### 13.3 载荷与状态

- `goalRows[]` 新增只读字段 `sessionGoalId: string|null`、`sessionId: string|null`；无持久化 schema 变更、无写盘。
- compact 载荷字段：保留 `ok/generatedFrom/mode/sessionId/workspace/path/rev/malformed/trace/counts/drift/copyTemplate/docPaths/goals/tasks/events/eventsTotal/eventsTruncated/eventsLimit/scopes/defaultScope`；省略 `ledger/views/sections/emptyState/copyAllDecisions/docs`（新版客户端 TasksPanel 不消费；旧调用不传 compact 完整保留）。
- 会话 goal 过滤为纯读，不修改任何目标/任务归属；宿主目标暂停/完成与台账状态未同步的边界继续存在（g-2/g-4 仍在目标菜单显示进行中，但不再遮挡默认视图）。

### 13.4 防偏离与测试

- `test/tasks.test.mjs` 新增顶层 **T-55a**（会话视角）：镜像两并行会话夹具；默认全部目标显示本会话 g-4/g-5/未归属与旧 g-2 完成项；卡片按 host-B 配 g-5 而非全局更新的 g-6；底栏/`renderLedgerGoalsLine`/真实 `applyPlugin` 注入只列 own 目标；待接手跨目标显示其他会话；目标聚焦仍只显示该目标；compact 无 ledger/views/sections、体积不到完整一半。
- 新增 **T-55b**（刷新）：客户端请求 URL compact=1、GET `cache:"no-store"`；刷新立即发请求、进行中按钮显示「刷新中…」且 disabled；模拟轮询响应先返回、旧刷新响应后返回，只应用新 rev、不回退。
- T-12 默认断言改为先验证「全部目标」再点选目标甲继续既有目标内断言；T-54 改为验证默认全目标可见后从菜单选空目标 g-2 验证未归属提示与一键切换；T-50/T-51/T-52/T-53 保持通过。全量 938 → **940**（tasks 34 → 36）。
- 负控/变异：默认仍是单目标或只按会话挑一个目标 ⇒ T-55a 默认跨目标 g-4 可见断言红；卡片按全局 updatedAt 或底栏/注入不过滤 ⇒ host-B 配对/不含 g-6 断言红；compact 不生效 ⇒ 体积断言红；GET 无 no-store/无 compact ⇒ T-55b 请求断言红；去掉 seq 守卫 ⇒ 旧 rev 覆盖断言红。

### 13.5 边界

- 无 `drift.goal` 或宿主目标未配对：卡片退本会话最近更新的进行中目标（caption 写 own）；无会话时沿用旧默认；仍无则显示未归属伪目标卡。
- 旧目标链接缺失（无 sessionId/sessionGoalId）：归属回退 `createdBy`；`renderLedgerGoalsLine`/`ledgerGoalBrief` 同规则；若两者都无且传了 sid，则该目标不投影（不冒认）。
- 旧台账/旧宿主 `compact` 缺省：完整旧载荷不变；新版客户端与服务端可独立灰度——服务端不认 `compact` 时返回完整载荷，客户端 `tasksOf` 仍可用（只是性能退化）。
- 多请求并发：手动刷新进行中按钮 disabled；轮询仍可能触发新 seq，旧响应即使成功/失败都丢弃；请求失败且是最新 seq 时才显示错误。
- 其他工作区数据未被本补丁改写；真实 `threat-intel` 数据只读；本轮未重启 DSH，需刷新/重启加载 0.43.50 后真机复验。

### 13.6 受影响文件

- `lib/client.js`：ALL_GOALS 默认、primarySessionGoal/goalBelongsToSession/goalMatchesHostGoal、会话过滤 ledgerGoalBrief、GoalCard caption、TaskRow 目标徽标、DriftBlock sessionId、compact/no-store、seq/refreshing/刷新按钮、CSS。
- `lib/tool-tasks.mjs`：goalRows 关联键、compact 早返回、claim/action compact 透传。
- `lib/tasks.mjs`：renderLedgerGoalsLine session 过滤。
- `lib/index.mjs`：任务路由 compact、claim compact、注入 sessionId 过滤。
- `test/tasks.test.mjs`：T-55a/T-55b 新增；T-12/T-54 适配。
- 文档：本需求/设计 v3 追加 §九/§13；`README.md`/`CHANGELOG.md`/`docs/test-lifecycle.md`/`docs/2026-09-17-scope-alignment-design.md` 随发版。

## §14 后续订正（2026-12-20，t-56 / 0.43.51）：全部目标视图本会话目标标注 + 宿主目标状态自动回写

### 14.1 背景与目标

- 用户看到 v0.43.50 的「全部目标」视图后要求：视图里应标注哪些目标属于本会话；同时同意做「宿主目标完成/暂停 → 自动回写台账目标状态」。
- 目标：① 目标菜单/任务行/卡片说明明确 `本会话` vs `其他会话`；② 宿主 `update_goal` 的 pause/resume/complete 成功后，把同会话 `sessionGoalId` 配对的已有台账目标状态自动更新，台账新增「已暂停」。
- 非目标：不反向写宿主 goal 服务；不自动新建链接目标；不同步 blocked/edit（无明确映射不猜）；不改历史其他工作区台账；不改写门/任务归属/进度口径。

### D19 · 归属标注：同一判定源 `goalBelongsToSession`

- 判定：`goalBelongsToSession(g,sid) = g.sessionId ? g.sessionId===sid : g.createdBy===sid`（优先关联会话，缺省创建者）。
- 目标菜单：每个真实目标项 `.tc-goalitem-own` → `本会话`（`.own` 强调色）或 `其他会话`（默认弱色）；全部目标/未归属不标；无 sessionId 不标。
- 任务行：全部目标视图 `TaskRow` 在 `g-X` 后渲染 `.tc-tasks-goal-own`（`本会话`/`其他会话`）；`未归属` 任务不标；单目标聚焦/未归属聚焦不显示（原有 `.tc-tasks-goal` 仅在全部目标视图显示）。
- 卡片 caption 追加「本会话的目标以『本会话』徽标标注」。
- 否决：按任务 owner 推断目标归属（t-464 任务 owner=B 但目标 g-2 属旧会话——应显示其他会话）；按 goalId 是否在「本会话 scope 有任务」推断（会把目标归属与会话数据混淆）；只标菜单不标行（行内仍难判断）。

### D20 · 台账状态新增「已暂停」

- `lib/tasks.mjs`：`GOAL_STATUSES = ["进行中","已暂停","已完成","已归档"]`；`normalizeGoal`/`applyGoalUpdate` 自动接受新枚举；`applyGoalUpdate` 进入 else 分支清 doneAt/archivedAt；状态变化照常写 `goal_status_changed`。
- 客户端：`TASKS_GOAL_GROUPS` 顺序改为 `进行中 / 已暂停 / 已完成 / 已归档`；默认折叠仅 `已完成/已归档`（已暂停组展开可见）；GoalForm 下拉加「已暂停」。
- 活跃判定不变：默认目标、进行中投影、卡片回落仅把 `进行中` 当活跃；已暂停目标不再出现在「进行中」投影，但可在菜单「已暂停」组查看；防漂移配对的 paused 当前目标仍由 `primarySessionGoal` 按 sessionGoalId 匹配到并展示其 `已暂停` 状态。
- 否决：把 paused 映射成「进行中」（与宿主状态对不上，还是误报活跃）；映射成「已归档」（语义错且归档校验要求无未完成任务，会挡写回）；只在描述/note 写暂停不改状态（看板仍显示进行中）。

### D21 · 宿主 → 台账单向状态同步（写回复用唯一写门）

- 纯映射 `ledgerStatusForHostPhase(raw)`：active/running/in_progress/in-progress→进行中；paused/pause→已暂停；complete/completed→已完成；archived/archive→已归档；其余（含 blocked、空）→ null。
- `syncLedgerGoalStatusForHost({ws,sessionId,sessionGoalId,hostPhase,now})`：
  1. sid/gid 非空，否则 `{ok:false,code:"sync-invalid"}`；phase 无映射 → `{ok:true,changed:false,skipped:true,code:"phase-not-mapped"}`（零写）；
  2. 读 `readTasksView(ws)`；按 `g.sessionGoalId===gid && (g.sessionId?g.sessionId===sid:g.createdBy===sid)` 找已有链接目标；无 → `{ok:true,changed:false,skipped:true,code:"goal-not-linked"}`（零写、不新建）；
  3. 所有链接目标都已是目标状态 → `{ok:true,changed:false,...}`（零写、rev 不增）；否则挑第一个不一致目标调 `applyGoalUpdate(ws,{id, patch:{status:target}, note:"自动同步宿主目标状态："+hostPhase, expectedRev, sessionId:sid, actor:sid, now})`；`rev-conflict` 最多重试一次；成功返回 `{ok:true,changed:true,goalId,from,status,rev}`；写门拒绝原样回 `{ok:false,code,error}`。
- 接线：`lib/index.mjs` 的 `tools/post-execute`（仅在成功结果且非 `isError` 后）对 `update_goal`：`action` 归一化为小写，仅 `pause|resume|complete` 触发同步；`gid` 取 `arguments.goal_id || extractGoalId(result) || beforeGoalId`；`beforeGoalId` 在 `await next()` 前由 `hostGoalRawOf(ctx, agent)` 捕获（用于无 goal_id 且结果无 id 的真实调用）。
- 调用前检查 `ledgerWsOf(agent)` 与 `resolveLedgerConfig(effectiveGlobalConfig(config)).mode !== "off"`；无 ws/off 跳过；同步失败/异常只 `console.warn`（绝不阻断宿主 update_goal 返回值/决定；永不改 `d`）；`syncLedgerGoalStatusForHost` 内零宿主调用（单向）。
- 否决：在 GET /tasks 或注入读取时写台账（GET 应只读；且跨会话旧目标无可靠宿主来源）；直接改 tasks.json 绕过写门（失去 rev/事件/校验）；在 blocked/edit 也猜状态（blocked 非暂停/完成，edit 无状态变化）；在同步父级直接 throw 影响宿主工具（自动化不能拖垮宿主）。

### 14.2 数据流与伪代码

```mermaid
flowchart LR
  A["宿主 update_goal 成功\naction=pause|resume|complete"] --> B["tools/post-execute\n非 isError"]
  B --> C["gid = args.goal_id\n|| extractGoalId(result)\n|| beforeGoalId(执行前宿主当前goal)"]
  C --> D{"ws && ledger.mode!=off ?"}
  D -- 否 --> Z["跳过（不写）"]
  D -- 是 --> E["syncLedgerGoalStatusForHost\nphase paused/active/complete"]
  E --> F{"ledgerStatusForHostPhase\n映射存在?"}
  F -- 否 --> Z2["零写 skipped"]
  F -- 是 --> G["找同会话 sessionGoalId 配对的已有目标"]
  G --> H{"存在且状态不同?"}
  H -- 否 --> Z3["零写（幂等/无链接）"]
  H -- 是 --> I["applyGoalUpdate 唯一写门\nstatus+note+event+rev/doneAt"]
  I --> J["看板/注入下次刷新/poll 自动读到新状态"]
```

```js
// lib/index.mjs post-execute (update_goal branch)
const act = String(exec?.arguments?.action ?? "").trim().toLowerCase()
const gid = String(exec?.arguments?.goal_id ?? "").trim() || extractGoalId(result) || beforeGoalId || ""
if (act === "pause" || act === "resume" || act === "complete") {
  const hostPhase = act === "pause" ? "paused" : act === "resume" ? "active" : "complete"
  try { syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: gid, hostPhase }) } catch (e) { console.warn(...) }
}

// lib/tasks.mjs
export const GOAL_STATUSES = Object.freeze(["进行中", "已暂停", "已完成", "已归档"])
export function ledgerStatusForHostPhase(rawPhase) {
  // active/running/in_progress→进行中; paused/pause→已暂停; complete/completed→已完成; archived/archive→已归档; else null
}
export function syncLedgerGoalStatusForHost({ ws, sessionId, sessionGoalId, hostPhase, now } = {}) {
  const target = ledgerStatusForHostPhase(hostPhase)
  if (!target) return { ok: true, changed: false, skipped: true, code: "phase-not-mapped" }
  const view = readTasksView(ws)
  const linked = view.goals.filter(g => g.sessionGoalId === gid && (g.sessionId ? g.sessionId === sid : g.createdBy === sid))
  if (!linked.length) return { ok: true, changed: false, skipped: true, code: "goal-not-linked" }
  const goal = linked.find(g => g.status !== target)
  if (!goal) return { ok: true, changed: false, goalId: linked[0].id, status: target, rev: view.rev }
  return applyGoalUpdate(ws, { id: goal.id, patch: { status: target }, note: "自动同步宿主目标状态：" + hostPhase, expectedRev: view.rev, sessionId: sid, actor: sid, now })
}

// lib/client.js (归属标注)
const ownNow = !!sessionId && goalBelongsToSession(g, sessionId)
// 菜单: <span class="tc-goalitem-own own|other">本会话|其他会话</span>
// 行(全部目标视图): <span class="tc-tasks-goal-own own|other">本会话|其他会话</span>（未归属任务不标）
```

### 14.3 状态与 schema

- 持久化：`goals[].status` 枚举新增 `"已暂停"`（仍为字符串，无新必填字段/迁移；已暂停时 `doneAt=null`、`archivedAt=null`）；`applyGoalUpdate` 是唯一写门；事件 `goal_status_changed` 记录 before/after/note。
- 读面：`readTasksView`/`goalRows` 透传新状态；`renderLedgerGoalsLine` 与 `ledgerGoalBrief` 仅投影 `进行中`；客户端 `TASKS_GOAL_GROUPS` 含已暂停组；`primarySessionGoal` 可按 host 配对取到 paused 目标并在卡片展示 `已暂停`。
- 无新增服务端点、无 schema 版本升级、无写宿主 goal 服务。

### 14.4 防偏离与测试

- `test/tasks.test.mjs` 新增 **T-56**（tasks 36→37，全量 940→941）：纯映射 active/paused/complete/archived 与 blocked=null；GOAL_STATUSES 含已暂停；sync helper pause 改已暂停（rev+1、goal_status_changed、note 含 paused）、重复 pause 零写、resume→进行中、complete→已完成且 doneAt；blocked/错会话/无链接均零写且不改无关目标；真实 applyPlugin post-execute：pause 无 goal_id 兜底 beforeGoalId、resume 显式 goal_id、complete 从 result 取 id，均自动回写；`isError:true`/`ledger.mode=off` 零写。
- T-55a 扩展 UI 归属断言：t-482(g-4)/t-487(g-5) 徽标本会话 + own 类；t-900 无归属徽标；已完成 t-464(g-2 旧会话) 徽标其他会话；目标菜单 g-5/g-4 本会话、g-6 其他会话；caption 含「本会话的目标以『本会话』徽标标注」。
- 负控/变异：删掉菜单/行归属渲染 ⇒ T-55a own 断言红；`goalBelongsToSession` 错按 createdBy 导致 t-464 标本会话 ⇒ T-55a 其他会话断言红；映射去掉 paused ⇒ helper pause 断言红；同状态仍写门 ⇒ 重复 pause rev 不变断言红；sync 不校验 sessionId ⇒ 错会话零写断言红；hook 去掉 isError 早退/mode off 判断 ⇒ 零写断言红。

### 14.5 边界

- 宿主 phase `blocked` 不映射（台账保持原状态；用户未定义其语义，后续可单独决定）；`edit/pause` 之外不触发。
- 历史遗留：本批上线前已发生暂停/完成且之后没有新的 update_goal 调用的旧目标（如当前 threat-intel 中 g-2/g-4）无法凭空得知宿主历史 phase，不会自动回写；需要对应宿主再次触发 pause/resume/complete，或人工把台账目标改为已暂停/已完成。本批不修改该工作区台账。
- 同一 sessionGoalId 存在多条历史链接目标时：更新第一个状态不一致者；都一致则零写；不为未来重复目标去重。
- 写门拒写/rev 冲突重试仍失败：返回 `{ok:false}`，hook 只 warn 不阻断宿主工具；下次更新可再同步。
- `ledger.mode=off`、无 ws、无绑定目标、工具结果 isError：一律不写，零副作用。

### 14.6 受影响文件

- `lib/tasks.mjs`：GOAL_STATUSES + 已暂停、ledgerStatusForHostPhase、syncLedgerGoalStatusForHost。
- `lib/index.mjs`：import、hostGoalRawOf、post-execute update_goal pause/resume/complete 回写接线与 beforeGoalId 兜底。
- `lib/client.js`：目标分组加已暂停、菜单/行归属徽标（.tc-goalitem-own/.tc-tasks-goal-own）、caption、GoalForm 状态下拉。
- `test/tasks.test.mjs`：T-56；T-55a 归属断言；imports。
- 文档：本需求/设计 v3 追加 §十/§14；`README.md`/`CHANGELOG.md`/`docs/test-lifecycle.md`/`docs/2026-09-17-scope-alignment-design.md` 随发版。

- `docs/2026-12-17-task-ledger-v3-workbench-{requirements,design}.md` 追加 §七/§11；`README.md`/`CHANGELOG.md`/`docs/test-lifecycle.md`/`docs/2026-09-17-scope-alignment-design.md` 随发版更新。


