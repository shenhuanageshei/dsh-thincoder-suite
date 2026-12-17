# 2026-12-17 需求：会话目标 ⇄ 工作台账目标自动桥接（t-51 / 0.43.46）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：2026-12-17 已实施并发布 0.43.46（用户确认「可以，按你建议」：先做自动创建关联台账目标 + 防漂移/侧栏只读投影，显式升级按钮列为后续）。
> **配套设计**：[2026-12-17-session-ledger-goal-bridge-design.md](2026-12-17-session-ledger-goal-bridge-design.md)。

## 三句话结论

1. 现在会话级目标（`create_goal`，驱动防漂移 / 自动续跑 / DSH Timeline）与工作台账目标（`goal_add` / 侧栏「目标」，存工作区 `tasks.json`）是两套账；截图中的会话先用前者做执行，后来才被提醒补后者，导致用户看到两个『目标』不联动。
2. 本批只做两件自动事：**`create_goal` 成功 ⇒ 自动建一条关联工作台账目标**（不再靠人提醒 `goal_add`）；**台账目标变化 ⇒ 自动只读投影到防漂移注入和侧栏底部**（标清「工作台账目标」，不冒充会话执行目标）。
3. 不合并存储、不做双向镜像、不自动改旧任务归属、不从台账目标自动启动自动续跑或完成门；显式『升级为会话执行目标』留后续。

## 一、背景与问题

- 用户 2026-12-17 观察（附下游 `server-line-1130` 截图）：会话做完目标相关动作后，防漂移状态区 / 工作台账目标没有自动同步，直到用户提醒才补了 `goal_add`。
- 两套现状：`create_goal` / `update_goal` 是宿主 goal 工具，目标写宿主 goal 服务；插件的 `renderAntiDriftLine` 读宿主 goal 服务生成 `[thincoder 目标]`，`goal_criteria` 判据与 `goal_verify` 证据也绑定该目标 id。工作台账目标存 `.thincoder/tasks.json` 的 `goals[]`，由 `goal_add` / `goal_update` / 侧栏人工表单维护，用于挂任务、汇总进度与协作可见。
- 两者之间没有任何自动接线：`create_goal` 后侧栏目标清单仍为空；`goal_add` 或侧栏新建后 `[thincoder 目标]` 仍显示无活跃目标，侧栏底部仍写『目标：（无活跃目标）』。

## 二、目标与非目标

### 目标

- 用户或模型通过宿主 `create_goal` 建立会话目标的成功时刻，**无需再提醒 `goal_add`**，当前工作区台账自动出现语义等价的关联目标。
- 工作台账新增/更新目标后，下一回合防漂移注入与侧栏底部自动显示「工作台账目标」读数；用户能一眼分辨『会话执行目标』与『工作台账目标』。
- 保持既有判据门、可见性探测、注入预算、台账写门与旧数据兼容不变。

### 非目标

- 不合并且不替换两份存储；不把台账目标自动写成宿主会话目标，不从人工建的台账目标自动触发自动续跑或完成门。
- 不自动把已有任务挂到新同步的台账目标上，不自动完成/归档台账目标（后续显式升级与同步收口另议）。
- 不改 DSH Timeline 私有数据；不调用 Timeline 插件接口；不新增工具、HTTP 路由或 npm 依赖。
- 不在本批实现侧栏『设为会话执行目标』按钮（设计已留出该后续方向）。

## 三、用户故事与功能要求

### US-1 · 会话目标自动出现在工作台账目标清单（agent / 人工两者都受益）

- **FR-1 自动创建关联台账目标**：宿主 `create_goal` 工具成功（非错误返回且能识别 goal id）时，若 `ledger.mode !== "off"` 且当前会话有绝对 cwd，`ensureLedgerGoalForSessionGoal` 在当前工作区台账建一条目标：
  - `title` = 会话 goal 的 objective（clean whitespace，上限 200 字符）；
  - `description` = 若待绑判据有 check 则『会话目标的完成判据：<check>』（check 上限 500 字符），否则『由会话目标自动同步』；若写门因 check 疑似凭据拒绝则退化为固定说明重试一次；
  - `status` = `进行中`、`source` = `agent`、`createdBy` = 当前会话 id；
  - 关联元数据 `sessionGoalId`（宿主 goal id）与 `sessionId`（当前会话 id）；
  - 同 `(sessionId, sessionGoalId)` 幂等：重复 create_goal 通知/重试不建第二条；不同会话同宿主 id 不互串。
- **FR-2 失败不阻断**：自动建台账目标任何失败（台账畸形、缺 objective、写门拒绝、rev 冲突重试后仍失败、异常）只打一行 `console.warn`，**不改 `create_goal` 的结果/决定**。

### US-2 · 台账目标自动出现在防漂移区域，同时不混淆两层身份

- **FR-3 服务端只读投影** `renderLedgerGoalsLine(view)`：从同一份 `readTasksView(ws)` 读数取 `goals` 中 `status === "进行中"` 的目标（按 updatedAt 降序，默认最多 2 个），每个输出 `g-<n>「title」进行中 · 在办 N（待办 a·已接手 b·在做 c）`；无进行中目标返回空串（不占注入预算）；未知 active 状态按既有『其他』兜底。
- **FR-4 注入接线**：`renderAntiDriftLine` 新增可选参数 `ledgerGoalLine`；实时从 `tasks.json` 读取并拼入 `[thincoder 目标]` 段。无宿主目标但存在台账目标时，会话占位写『（无会话执行目标）』，判据占位写『（无会话判据——工作台账目标仅用于协作跟踪）』；有宿主目标时原 `[thincoder 目标]` 内容保持，附加 `工作台账目标：…` 行。台账关闭（`mode=off`）或无进行中目标时该行不出现，旧输出保持。
- **FR-5 侧栏底部投影**：`DriftBlock` 改为『防漂移状态区 · 会话执行目标：… ｜ 工作台账目标：… · 欠账：… · 推回 N』；摘要显示进行中台账目标（最多 2 个，标题上限 40 字符），展开项也分列『会话执行目标 / 判据 / 工作台账目标 / 欠账』；无进行中台账目标显示『无进行中目标』。由 `data.goals` 派生，不新增写盘。
- **FR-6 工具描述纠偏**：`goal_add` 描述明确『只写工作台账；不改 DSH 会话执行目标；create_goal 成功后会自动建关联台账目标』，模型不再误以为两者互替。

### FR-7 · 数据兼容

- `goals[]` 仅增可选的 `sessionGoalId` / `sessionId` 两个字符串字段（成对出现，仅自动桥接写入或内部显式调用）；旧台账缺字段时读面不补 null、不改写；旧手工/模型 `goal_add` 行为不变。

## 四、非功能需求

- 纯确定性：`renderLedgerGoalsLine` 同 view 同输出；注入行不引入时间戳/随机数。
- 有界：投影默认最多 2 个目标、标题 40 字符、整行 220 字符上限；注入仍受既有 512 字符 anti-drift 与总预算约束，超长按既定截断次序（最后才缩短/放弃投影，审计句永不截断）。
- 幂等与并发：同 `(sessionId, sessionGoalId)` 只建一条；rev 冲突重试一次；不覆盖人工内容。
- 安全：自动创建的标题/说明仍经 `applyGoalCreate` 的凭据形态检查与写门；不绕过 `ledger.mode=off`、不写宿主 goal 服务。

## 五、验收方向

- **AC-1**：`create_goal` 成功（带 objective 与待绑 check）⇒ 台账新增 g-1，`source=agent`、`createdBy=sessionId`、`sessionGoalId/sessionId` 正确、description 含 check；重复触发不新增、不涨 rev。
- **AC-2**：真实 `apply()` 的 `tools/post-execute` 接线：成功调用自动同步；`result.isError=true` 不同步；`ledger.mode=off` 不同步且不抛；无 cwd/缺 objective 不建空目标。
- **AC-3**：台账有 g-1（进行中，3 待办+5 在做）与已归档 g-2 时：`renderLedgerGoalsLine` 只投影 g-1 且明细 `在办 8（待办 3·已接手 0·在做 5）`；防漂移注入含该行且无宿主目标时占位为『（无会话执行目标）』；侧栏底部显示 `会话执行目标：（无会话执行目标） ｜ 工作台账目标：g-1「…」进行中`，不含已归档目标。
- **AC-4**：旧调用不传 `ledgerGoalLine` 的 `renderAntiDriftLine` 输出与既有测试一致；全量测试与文档三闸通过（发布批实测见 CHANGELOG）。
