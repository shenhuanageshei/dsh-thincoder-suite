# 2026-12-17 设计：会话目标 ⇄ 工作台账目标自动桥接（t-51 / 0.43.46）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：2026-12-17 用户确认「可以，按你建议」后实施并发布 0.43.46；本批只做自动关联创建 + 只读投影，显式升级按钮/状态自动回写留后续。
> **需求**：[2026-12-17-session-ledger-goal-bridge-requirements.md](2026-12-17-session-ledger-goal-bridge-requirements.md)

## §0 白话结论

- 会话目标（宿主 `create_goal`）是**执行合同**：单会话、带判据与完成证据、驱动防漂移/自动续跑/Timeline；工作台账目标是**协作账本**：工作区级、可多个、挂任务算进度、跨会话可见。
- 本批给两者接两座**只读/单向**的桥：会话目标成功 → 自动复制成一条带关联键的台账目标；台账目标有变化 → 下一次注入与侧栏底部自动把它投影出来。两份状态仍各自唯一、互不覆盖。

## §1 背景、问题与根因

- 下游 `server-line-1130` 截图/用户观察（2026-12-17）：同一会话里先用 `create_goal` 建了会话目标（防漂移区可见），但工作台账 `goals[]` 为空；用户提醒后才用 `goal_add` 建 g-1 并挂 8 条任务。
- 现状两套读面互不相通：
  - `lib/index.mjs` 的 `tools/post-execute` 只在 `create_goal` 成功后调 `promotePending` 绑判据；不触碰台账。
  - `lib/tasks.mjs` 的 `readTasksView().goals` 来自 `.thincoder/tasks.json`；`goal_add` / `goal_update` 只写台账。
  - `lib/anti-drift.mjs` 的 `renderAntiDriftLine` 只读宿主 goal 服务（`goalViewOf`），因此台账目标永远不会出现在 `[thincoder 目标]`；`lib/client.js` 的 `DriftBlock` 只读 `drift.goal`，所以侧栏底部一直显示『（无活跃目标）』。
- DSH Timeline 的『自动出现』本质是同源：`create_goal` 写宿主 goal 服务，Timeline 与防漂移读同一份；工作台账目标在另一个源，故不会自动出现。

## §2 决策与理由

### D1 · 保留两层身份，做『自动投影 + 显式升级』而非合并存储或双向镜像

- **选定**：会话目标 → 台账目标做**自动创建关联**（单向）；台账目标 → 防漂移/侧栏做**只读投影**（单向）；显式升级为会话执行目标留后续。
- **理由**：两层语义不同——会话目标有判据门/完成证据/自动续跑，单会话唯一；台账目标可人工建多个、长期协作、无判据。硬合并或双向互写会带来重复目标、一边完成一边进行中、人工建目标意外开启自动续跑、绕过『无判据不可立目标』硬门。
- **否决**：① 仅改工具描述/催促模型记得调 `goal_add`（靠提醒，不稳定且用户已遇过）；② `goal_add` 时自动创建宿主 goal（人工目标未必有判据，会违反正义门或削弱它）；③ 合并为一份 tasks.json（宿主 Timeline/goal 服务不读它，仍需桥且改平台）；④ 双向镜像状态（冲突/循环/覆盖人工编辑）。

### D2 · 关联键只在台账 goal 上新增可选元数据

- `goals[]` 增可选字段 `sessionGoalId`（宿主 goal id）与 `sessionId`（所属会话 id），必须成对；`normalizeGoal` 仅在两者都存在时保留，旧账/手工目标不补字段、不改写。
- `applyGoalCreate` 校验：提供 `sessionGoalId` 时必须给有效 `sessionId`；同 `(sessionId, sessionGoalId)` 已存在 ⇒ 返回 `{ok:true, existing:true, id, rev: pre.file.rev}` 且**零写入/零事件**（幂等放写门内，避免读后写竞态）。
- 未新增独立映射文件/表：目标自身就是唯一事实源，查询/去重 O(n) 且不引入双文件一致性。

### D3 · 自动创建放在现有 `tools/post-execute`（不新监听器）

- 时机：`create_goal` 成功且 `extractGoalId(result)` 有 id；在 `promotePending` 前读取待绑判据（仅 `shape=pending` 时取 check），随后提升判据，再调用 `ensureLedgerGoalForSessionGoal`。
- `objective` 依次取 `exec.arguments.objective / text / goal`，再回落结果对象 `goal.objective/objective`/`text`；为空则跳过并 warn，不猜。
- 条件：主代理才有有效 `ledgerWsOf(agent)` 绝对 cwd；`resolveLedgerConfig(effectiveGlobalConfig(config)).mode !== "off"`。不检查 Timeline 可见性（两插件可并存，台账目标仍应同步）。
- 写台账走既有写门 `applyGoalCreate`（`source:"agent"`, `actor/sessionId=sid`, `expectedRev=view.rev`）；不调宿主 goal 服务，不改变 `create_goal` 的返回/决定，任何异常只 warn（fail-open）。
- `ensureLedgerGoalForSessionGoal`：先按关联键查已有；`rev-conflict` 最多重试一次（每次重读最新 rev）；若 description 的 check 触发 `secret-suspected` 则换固定说明重试一次；其它拒绝直接返回失败由调用方 warn。
- **为何不放 pre-execute**：避免把台账写失败变成拒绝建目标的副作用；成功后同步是审计投影。

### D4 · 只读投影从同一读面派生，注入与侧栏各用一份有界纯函数

- 服务端 `renderLedgerGoalsLine(view, opts)`（`lib/tasks.mjs`）：过滤 `status===进行中`、按 `updatedAt` 降序（并列按 id 数值升序）、默认最多 2 个；对每个目标用 `formatActiveBreakdown(goalActive)` 算『在办 N（待办 a·已接手 b·在做 c）』（只数 `kind=work`、未完成未卡住的挂靠任务）；标题上限 40、行上限 220，超出追加『等共 N 个进行中』并截断。
- 注入：`lib/index.mjs` 的唯一 `systemPrompt.context` 先读同一份 `readTasksView(ws)`，再把 `ledgerGoalLine=renderLedgerGoalsLine(view)` 传入 `renderAntiDriftLine`；仍只此一条 context 贡献、不新开通道。
- `renderAntiDriftLine`：无 `ledgerGoalLine` 时输出与旧版逐字一致；有台账目标且无宿主目标时不死于空串，改输出带「（无会话执行目标）」「（无会话判据——工作台账目标仅用于协作跟踪）」的 `[thincoder 目标]` 段并附台账目标行；超 512 时按 objective → check → 欠账 → 台账投影 的次序裁剪，审计句永不截断。
- 客户端 `lib/client.js`：`DriftBlock` 接收 `goals:data.goals`，新增 `ledgerGoalBrief(goals)`（同规则最多 2 个、标题 40 字符）把底部拆为『防漂移状态区 · 会话执行目标：… ｜ 工作台账目标：… · 欠账：… · 推回 N』；展开行分列『会话执行目标 / 判据 / 工作台账目标 / 欠账』。读的是 `boardPayload` 既有 goals 行，零新增请求/写盘。

### D5 · 话术与描述同步

- `goal_add` 描述补：『This writes the workspace ledger ONLY; it does NOT create or update the DSH session execution goal (create_goal / goal_criteria). When create_goal succeeds the suite automatically creates a linked ledger goal...』；避免模型误以为两工具等价。
- 不在 `create_goal` 结果里注入/改写工具返回（保持宿主契约）；模型下一步可从防漂移段/台账摘要看到台账目标，用户直接看侧栏。

## §3 方案与机制伪代码

```mermaid
flowchart LR
  A["宿主 create_goal 成功"] --> B["post-execute: promotePending 绑判据"]
  B --> C{"ledger.mode != off 且有 cwd?"}
  C -- "是" --> D["ensureLedgerGoalForSessionGoal:\n按 (sessionId,sessionGoalId) 查重 → applyGoalCreate"]
  C -- "否" --> X["跳过（fail-open）"]
  D --> E["tasks.json goals[] 新增 g-X\n(sessionGoalId, sessionId, source=agent)"]
  F["goal_add / goal_update / 侧栏人工目标"] --> G["tasks.json goals[]"]
  E --> G
  G --> H["readTasksView(ws) 唯一读面"]
  H --> I["renderLedgerGoalsLine(view)"]
  I --> J["系统注入 [thincoder 目标] 附加 工作台账目标 行"]
  H --> K["boardPayload.goals → 侧栏 DriftBlock\n会话执行目标 ｜ 工作台账目标"]
```

### 3.1 `ensureLedgerGoalForSessionGoal({ws, sessionId, sessionGoalId, title, check})`

- 前置：`ws` 绝对路径、`sessionId`/`sessionGoalId` 非空；title 由调用方取宿主 objective（空则返回 `title-required`）。
- 流程伪代码：
```
sid = sessionIdOf(sessionId); gid = trim(sessionGoalId)
if (!sid || !gid) return {ok:false, code:'link-invalid'}
rawTitle = collapseWhitespace(title); if (!rawTitle) return {ok:false, code:'title-required'}
titleText = cut(rawTitle, 200)
desc = check ? '会话目标的完成判据：' + cut(check, 500) : '由会话目标自动同步'
for attempt in [0,1]:
  view = readTasksView(ws)               # 唯一读函数
  if view.malformed: return {ok:false, code:'ledger-malformed'}
  existing = view.goals.find(g => g.sessionGoalId===gid && g.sessionId===sid)
  if existing: return {ok:true, existing:true, id:existing.id, rev:view.rev}   # 不写
  r = applyGoalCreate(ws, {title:titleText, description:desc, status:'进行中', source:'agent',
                          expectedRev:view.rev, sessionId:sid, actor:sid, sessionGoalId:gid})
  if !r.ok && r.code==='secret-suspected' && desc!==固定说明:
      r = applyGoalCreate(... description:'由会话目标自动同步' ...)     # 仅说明降级
  if r.ok: return {...r, existing:false}
  if r.code!=='rev-conflict': break
return lastFailure
```

### 3.2 `applyGoalCreate` 增量（既有写门内）

- 新可选 `sessionGoalId`：非空字符串，否则 `goal-invalid`；提供时必须有有效 `sessionId`；同对已存在返回 `ok({id, rev: pre.file.rev, status, path, existing:true})` 不写盘。
- 创建对象追加 `sessionGoalId` 与 `sessionId`（仅关联创建时）；`normalizeGoal` 仅在两者均非空时保留；`applyGoalUpdate` 的 spread 保留字段，不会改关联键。

### 3.3 `renderLedgerGoalsLine(view, opts)`

```
active = view.goals.filter(g => g.status === '进行中')
if active.empty: return opts.includeEmpty ? '工作台账目标：无进行中目标' : ''
sort active by updatedAt desc, id numeric asc
for g of active.slice(0, opts.maxGoals ?? 2):
  goalActive = view.tasks.filter(t => t.goalId===g.id && t.kind==='work' && t.status not in ['完成','卡住'])
  parts.push(g.id + '「' + cut(g.title, 40) + '」进行中 · ' + formatActiveBreakdown(goalActive))
line = '工作台账目标：' + parts.join('；') + (active.length > max ? '；等共 ' + active.length + ' 个进行中' : '')
return cut(line, opts.maxLine ?? 220)
```
- 后置：纯函数、不读写盘、不抛（非法 view 当空）；输出仅含 `进行中` 目标与 `在办` 三分明细。

### 3.4 `renderAntiDriftLine({..., ledgerGoalLine})`

- 前置/后置：旧调用不传该参数 ⇒ 输出与旧实现逐字一致；传入非空时将它作为独立行追加在欠账行后、审计句前；若既无宿主 goal/欠账也无 `ledgerGoalLine` ⇒ 仍返回空串。
- 无宿主 goal 而有 `ledgerGoalLine` 时占位改「（无会话执行目标）」/「（无会话判据——工作台账目标仅用于协作跟踪）」；超过 `LINE_MAX_CHARS=512` 按 §2 D4 次序裁剪（最后才缩短/放弃投影），最终兜底仍只留审计句。

### 3.5 `lib/index.mjs` context 回调顺序

- 唯一 `systemPrompt.context` 内：先解析 ledger 配置并 `readTasksView(ws)`（一次读盘）；`renderTaskDigest(view)` + 工程便签；再 `ledgerGoalLine=renderLedgerGoalsLine(view)`；再 `renderAntiDriftLine({... ledgerGoalLine})`；随后 `composeInjectionForMode(assembleInjection(adLine, taskLine), ...)` 与既有指令/lore/提醒组合不变。
- `ledger.mode=off` 时不读盘、不生成投影；adLine 走旧逻辑。

### 3.6 `lib/client.js` DriftBlock

- `ledgerGoalBrief(goals)`：过滤进行中 → updatedAt 降序 → 最多 2 个 `id「title(≤40)」进行中`，更多加 `等共 N 个进行中`；空 ⇒ `无进行中目标`。
- 摘要行：`防漂移状态区 · 会话执行目标：<goal或（无会话执行目标）> ｜ 工作台账目标：<brief> · 欠账：<…> · 推回 N`；展开行 `会话执行目标 / 判据 / 工作台账目标 / 欠账`。

## §4 状态与 schema

| 位置 | 变更 | 写者 | 读者 |
|---|---|---|---|
| `.thincoder/tasks.json` → `goals[]` | 可选 `sessionGoalId`、`sessionId`（成对，字符串）；无新顶层键、无版本升级 | `applyGoalCreate`（由 `ensureLedgerGoalForSessionGoal` 经 post-execute 调用）；人工/`goal_add` 不传 | `readTasksView` → `renderLedgerGoalsLine` / 侧栏 `goals` 行；旧读面忽略未知字段 |
| `goal-criteria.json` | 不变；仍只存判据/证据 | `goal_criteria`/`goal_verify`/`promotePending` | anti-drift 门与注入 |
| 宿主 goal 服务 / Timeline | **不写**（除原有 `create_goal`/`update_goal`）；不读 Timeline 私有数据 | 宿主工具 | goalViewOf / Timeline |
| `tasks.json` `events[]` | 自动创建的台账目标追加正常 `goal_created` 事件（source=agent） | `applyGoalCreate` 同一写门 | 时间脉络/报告 |

- 回滚/兼容：旧账本没有关联字段照常读；已创建的关联字段保留；不迁移旧目标；`applyGoalCreate` 旧调用方（`goal_add`/人工）不传 `sessionGoalId` ⇒ 行为不变。

## §5 UI / 交互决策（用户 2026-12-17 确认方向，按建议实施）

- 防漂移注入：保留 `[thincoder 目标]` 结构，增加 `工作台账目标：…` 行；无会话目标明确写「（无会话执行目标）」，不让模型把台账目标当完成门合同。
- 侧栏底部：固定两段标签『会话执行目标』与『工作台账目标』，中间用『｜』分隔；摘要单行 CSS ellipsis + title 可看全文；展开后逐项可读。
- 未实现（后续）：目标卡『设为会话执行目标』按钮；会话目标 update/complete 自动回写台账状态；自动给新任务挂默认 goalId。

## §6 防偏离与测试

- `test/tasks.test.mjs` 新增 T-51a：直接调 `ensureLedgerGoalForSessionGoal`（创建字段/check 说明/幂等命中不涨 rev/不同 host id 与不同 session 不串号/缺 title 零写），并走真实 `applyPlugin` 的 `tools/post-execute`：`create_goal` 成功自动建目标、`result.isError=true` 不同步、`ledger.mode=off` 不同步且不抛。
- 新增 T-51b：真实 v2 台账夹具（g-1 进行中挂 3 待办+5 在做、g-2 已归档、1 条未归属待办）断言 `renderLedgerGoalsLine` 输出精确字符串；`renderAntiDriftLine` 无宿主目标时占位与投影行/审计句；真实 `applyPlugin` context 注入包含该行且摘要仍在；真实 `renderClientBoard` 输出含『会话执行目标：（无会话执行目标）』与『工作台账目标：g-1「…」进行中』且不含已归档 g-2。
- 负控：`result.isError=true` 不写；`mode=off` 不写；无进行中目标时旧注入/旧 DriftBlock 文案不出现台账行；已归档目标不进摘要；未挂目标的在办不计入目标明细。
- 既有测试（85 条 anti-drift/planning-card/tasks 定向）先跑全绿；随后全量 `npm test` 与三闸随发版实跑。

## §7 边界与失败方向

- 台账关闭 `ledger.mode=off`：create_goal 不自动建目标；注入不读盘不投影；侧栏仍显示模式关闭说明。
- 无 cwd/相对 cwd：不写台账（`ledgerWsOf` 返回 null），仅跳过。
- 台账畸形：`ensure` 返回 `ledger-malformed`，只 warn，不覆盖/不修复畸形账本。
- 写门 rev 冲突：重读 rev 重试一次；仍冲突返回失败（warn）；不无限重试。
- objective 为空/取不到：跳过并 warn；不建空标题；标题截 200、check 500、投影标题 40/行 220，均有界。
- check 含疑似凭据：`applyGoalCreate` 拒写 `secret-suspected` ⇒ 自动退化为固定说明重试一次；标题仍含凭据形态则放弃并 warn。
- active 中有未知状态：`formatActiveBreakdown` 的『其他 N』兜底，分项和仍=总数。
- 多目标/多会话：投影只看工作区 `进行中` 目标（默认最多 2 个并标总数）；不判断会话活性（与既有待接手口径一致）；关联键含 sessionId 防串号。
- 子代理：无独立 cwd/不会正常调 create_goal；即便触发也因无有效 cwd 或非主流程跳过，不改宿主行为。

## §8 受影响文件

- `lib/tasks.mjs`：goal 可选项归一/校验/幂等；`renderLedgerGoalsLine`、`ensureLedgerGoalForSessionGoal`。
- `lib/anti-drift.mjs`：`renderAntiDriftLine` 可选 `ledgerGoalLine` 与占位/截断扩展。
- `lib/index.mjs`：import、`extractGoalObjective`、context 回调先读 view 并传入投影、post-execute `create_goal` 自动同步（fail-open）。
- `lib/client.js`：`ledgerGoalBrief`、`DriftBlock` 标签分列与两个调用点传 goals。
- `lib/tool-tasks.mjs`：`goal_add` 描述纠偏。
- `test/tasks.test.mjs`：T-51a/T-51b；`docs/test-lifecycle.md` 用例计数；`docs/2026-09-17-scope-alignment-design.md` 绑定计数。
- 新档：本需求/设计两档 + `docs/README.md` 登记；`README.md`/`CHANGELOG.md` 随发版更新。
