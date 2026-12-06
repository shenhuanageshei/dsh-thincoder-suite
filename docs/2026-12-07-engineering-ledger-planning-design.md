# 批 52 设计：工程模式台账绑定 + 规划便签（v1；v2 缝）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：设计初稿（2026-12-07）· 设计复评 PASS；#5/#8/#14/#15/#16 已补；待用户签字实施 · 未实施
> **需求**：[2026-12-07-engineering-ledger-planning-requirements.md](2026-12-07-engineering-ledger-planning-requirements.md)
> **来源**：backlog 批 52（上游 `plan_next` 约 740 行，不照搬）+ 用户 2026-12-06 裁定（v1 + 预留 v2 缝；升级防漂移 + 吸收任务台账）。
> **基线**：`e05f0f0`（批 49 t-10 已合并）。

---

## §0 白话结论

一句话：**台账是账本，现有的 FR-3 每步注入行是看板，规划便签是看板上的“下一步”；v1 不叫模型，v2 只留一个可插的调用缝。**

- 工程提示词不再让模型“用 todo 跟踪”，而是把台账动作写进需求/设计/评审/派活/交付每个阶段。
- 每步注入行（不新开通道）多 4–8 行：当前在做、下一步、卡住/待决策、完成线、别做。
- 派 `eng_coder` 时没有在做任务，不拒绝，只警告。
- v2 将来可以在“评审 FAIL / 压缩后 / 连错 2 次”调用一次小模型写 4–8 行计划；v1 只留 `planningCall` 参数，不调用。

```mermaid
flowchart TD
  L["工作区任务台账<br/>tasks.json / task_* 工具"] --> V["readTasksView<br/>active / decisions / blocked / done / check"]
  V --> C["buildPlanningCard<br/>4–8 行 / ≤1200 字符 / 纯函数"]
  S["会话状态<br/>engineering / 最近评审或交付 / 触发"] --> C
  C --> I["既有 FR-3 每步注入行<br/>systemPrompt.context 单条贡献"]
  I --> M["工程模式下的模型"]
  G["eng_coder 派发"] --> W["软门：无在做任务 ⇒ 警告不拒绝"]
  C -. "v2 缝：可选 planningCall（v1 不传）" .-> P["有界规划调用（默认关闭）"]
```

---

## §1 需求与证据

- 需求档：US-1…US-5、N-1…N-8、AC-R1…AC-R5。
- 现状（as-of `e05f0f0`）：
  - `lib/prompts/engineering.md:207`：“Track progress with the session's task-list (**todo**) tool.”——指向临时 todo，不是工作区台账。
  - `lib/tasks.mjs:349` `readTasksView`：唯一读函数，返回 `active/decisions/blocked/done` 与 `check/rev/counts`。
  - `lib/index.mjs:1712` 的 FR-3 每步注入行、`:1726` 单条 `systemPrompt.context`；`:2171` 明写“不新开注入通道”，任务摘要已并入这一行。
  - `lib/anti-drift.mjs:1080-1130` 的“开工接管”只在 startup/resume 注入一次；它是横幅，不是每步看板。
  - `lib/index.mjs:1393` `eng_coder` 工具注册点；当前无台账检查。
  - 用户观察：台账/防漂移已不错，但模型不更新、不用；工程模式也不使用。

---

## §2 v1 设计

### 2.1 工程提示词的台账纪律

把 `engineering.md:207` 的一行 todo 指令替换为“Task ledger discipline (durable)”小节（英文，与档内一致）：

- `todo_write` 只是本轮草稿纸；工作区任务台账（`task_add`/`task_update`/`task_done`/`task_list view=board`/`task_claim`）是计划与账。
- 需求：`task_add` 带具体 `check`；要用户裁决的用 `kind=decision`。
- 设计/评审：当前项转“在做”；评审 FAIL 转“待办/卡住”并写原因。
- 派 `eng_coder` 前：当前项必须在“在做”，`check` 是验收判据。
- 交付后：`task_done` 带证据；失败转“卡住” + 原因 + 等谁。
- 每轮开局：先 `task_list view=board` 再决定。
- 每条需求/批次对应一个台账项。

**无新增测试锁**：这条是提示词文本变更，由设计评审/交付报告的一次性证据核对；不写断言正文的测试（US-4/N-7）。

### 2.2 规划便签（纯函数）

新模块 `lib/planning-card.mjs`：

```js
export const PLANNING_CARD_MAX_LINES = 8      // 硬上限（4–8 行）
export const PLANNING_CARD_MAX_CHARS = 1200   // 硬上限
export function buildPlanningCard({ tasksView, signal = null, planningCall = null }) { ... }
```

- 输入：`readTasksView(ws)` 的结果；`signal` = { lastReview: "PASS|FAIL|...", lastDelivery: "...", trigger: "start|review|delivery|compaction|errors|interval" }（可空）；`planningCall` 仅 v2 使用。
- 输出：字符串（4–8 行，≤1200 字符）；无数据时也**至少 4 行**（当前/下一步/卡住/完成线）。
- 行模板（优先级从高到低）：
  1. `[规划] 当前：<id> <title>（<status>）`；无在做项 ⇒ `[规划] 没有在做任务——先 task_add 登记并写 check`；
  2. `下一步：<下一个待办>` 或 `下一步：没有待办`；
  3. `卡住/待决策：<blocked/decision 列表>` 或 `卡住/待决策：无`；
  4. `完成线：<当前项 check>`（无 check ⇒ `完成线：未写 check（先补）`）；
  5. `待接手：<其他会话 claimable 列表>`（可选；只列不 claim）；
  6. `别做：<signal 的未闭合提醒>`（可选）；
  7. `台账 rev <n>；active <n> / blocked <n> / decisions <n>`（可选）。
- 1–4 是必需行（当前/下一步/卡住/完成线），5–7 可选；超限丢行顺序 **7 → 6 → 5**，1–4 永不丢，必要时截断 check/标题；最终 4–8 行、≤1200。
- 纯函数、零 IO、零 LLM；v1 永不调用 `planningCall`（即使传入也仅在 v2 开关下使用）。

### 2.3 FR-3 注入面

`lib/index.mjs` 的既有 FR-3 每步注入行（`systemPrompt.context` 单条贡献）在**工程模式**下追加便签：

- 仅在 `state.engineering === true`（或配置默认工程）时追加；标准模式逐字不变（N-6）。
- 位置：现有任务摘要之后、行尾之前；仍是同一次 `systemPrompt.context` 调用（N-4），不新开 section/context。
- `signal` 由既有会话状态派生（最近评审 PASS/FAIL、最近 eng 交付、压缩/连错标记）；v1 只取已有字段，不新增持久化。
- 便签为空/标准模式 ⇒ 原注入行逐字不变。

### 2.4 软门（eng_coder）

`lib/index.mjs` 的 `eng_coder` 执行体（`:1393` 附近）在派发前读 `readTasksView(ws)`：

- 有“在做”项且 `check` 非空 ⇒ 零警告。
- 无“在做”项或缺 `check` ⇒ **不拒绝**，在工具回执末尾追加一条警告：`⚠️ 当前没有“在做”的台账任务（或缺 check）——先 task_add/task_update 登记再派`；同时让便签的“当前”行显示同一事实。
- 授权/令牌/在飞/stage 语义零改（N-5）。

---

## §3 v2 缝（设计写清，v1 不启用）

- 接口：`planningCall({ tasksView, signal, trigger }) => Promise<string|null>`；返回 4–8 行、≤1200 字符；失败/超限 ⇒ 返回 null（回落到 v1 便签）。
- 触发：评审 FAIL、压缩后、连续错误 2 次（v1 只记录这些 signal，不调用）。
- 调用约束：当前 provider、`toolChoice:"none"`、禁调工具、每次运行上限 1 次/冷却 N 轮；默认关闭（v2 再加配置键，v1 不加）。
- 接入点：`buildPlanningCard` 的 `planningCall` 参数；v1 传 `null`，测试断言“传了也不调用”（v2 才在开关下调用）。
- 成本：只在上述三个高价值触发点；不搬上游 740 行/配置/UI。

---

## §4 合同

### 4.1 `buildPlanningCard`

- 签名：`buildPlanningCard({ tasksView, signal = null, planningCall = null }) -> string`。
- 不抛：畸形 `tasksView`（malformed/空）⇒ 4 行兜底（“没有在做任务/没有待办/卡住无/完成线未写”）。
- 行数/字符：先按优先级拼，超 8 行/1200 字符按 §2.2 丢行；最终 4–8 行、≤1200。
- 纯函数：不写盘、不改模块状态、不调 `planningCall`（v1）。

### 4.2 注入行

- `lib/index.mjs` 的 `systemPrompt.context` 单条贡献：标准模式逐字不变；工程模式在既有任务摘要后追加 `
` + 便签。
- 便签不进入工具返回、不进入用户消息、不进入 prior/评审输入；只进模型可见的每步注入。

---

## §5 触发与数据源

| 触发 | v1 行为 | 数据 |
|---|---|---|
| 每步/开局 | 便签按台账实时刷新 | `readTasksView` |
| 评审 PASS/FAIL | FAIL ⇒ 写“别做：先处理评审未闭合项”；PASS ⇒ 省略该行 | 会话状态 `advisorRound/lastAdvisorOutput`（只读） |
| eng 交付 | `signal.lastDelivery` 更新 | 既有交付状态（只读） |
| 压缩后 | `signal.trigger="compaction"` | 既有会话状态 |
| 连续错误 2 次 | `signal.trigger="errors"` | 既有错误计数 |
| 每 N 轮 | `signal.trigger="interval"` | 既有轮次 |

v1 的“触发”只影响 `signal` 行，不新开调度；便签本身在工程模式每步可见（这是“想不起来看台账”的直接解）。

---

## §6 边界

- 台账文件不存在/畸形 ⇒ 4 行兜底，不抛；提示先 `task_add`。
- 没有 active、只有 decision ⇒ 当前“没有在做任务”，卡住/待决策列 decision；下一步提示“先处理决策或登记新任务”。
- 全部完成 ⇒ 当前“没有在做任务”，下一步“没有待办”，完成线“—”。
- 标题超长 ⇒ 截断到 80 字符并加 `…`；总字符仍 ≤1200。
- 标准模式 ⇒ 便签不拼、注入行逐字不变（N-6）。
- 工程模式但台账为空 ⇒ 便签仍 4 行（当前/下一步/卡住/完成线），明确“先登记”。
- `eng_coder` 工作区不可解析 ⇒ 软门跳过（fail-open），不阻断派发。
- v1 传了 `planningCall` ⇒ 不调用；v2 开关未实现前不生效。

---

## §7 测试矩阵

| ID | 层 | 场景 | 断言 |
|---|---|---|---|
| T52-1 | unit | 有在做任务 | 当前行含 id/标题/在做；完成线含 check |
| T52-2 | unit | 有下一个待办 | 下一步含该 id |
| T52-3 | unit | 有 decision/blocked | 卡住/待决策行列出 |
| T52-4 | unit | 无在做任务 | 当前行提示 task_add；仍 4–8 行 |
| T52-5 | unit | 台账畸形/空 | 4 行兜底、不抛 |
| T52-6 | unit | 超长标题/多决策/超长 check | ≥4 且 ≤8 行、≤1200；check ≤140、标题 ≤80；保留当前与完成线 |
| T52-7 | unit | 标准模式 | 输出不含任何 `[规划]` 行（行为/段落断言） |
| T52-8 | unit | 工程模式 | 以原任务摘要段开头、只在尾部多出便签；单条 context |
| T52-9 | unit | 无在做任务派 eng_coder | 回执含警告、不拒绝 |
| T52-10 | unit | 有在做任务派 eng_coder | 零警告 |
| T52-11 | unit | v1 传 planningCall | 不被调用（spy 0 次） |
| T52-12 | unit | 便签纯函数 | 调用前后 tasksView/状态不变 |
| T52-13 | integration | FR-3 单通道 | 标准模式不含 `[规划]`；工程模式只多便签（行为断言） |
| T52-14 | meta | 登记与计数 | 新档/计数/test-lifecycle 新档行 + guard-e 计数格同步 |
| T52-15 | unit | 双会话作用域 | A 的在做不显示为 B 的当前；claimable 进“待接手”；不自动接手 |
| T52-16 | unit | 团队黑板边界 | 便签只读 `task_*`；不读/不混 `team/<队名>/tasks.md` |

---

## §8 受影响文件

| 档 | 改动 |
|---|---|
| `lib/prompts/engineering.md` | 替换 `:207` 的 todo 指令为 Task ledger discipline 小节 |
| `lib/planning-card.mjs`（新） | `buildPlanningCard` + 上限常量；纯函数 |
| `lib/index.mjs` | FR-3 注入行追加便签（工程模式）；eng_coder 软门警告 |
| `test/planning-card.test.mjs`（新） | T52-1…T52-16 |
| `test/tasks.test.mjs` / `test/anti-drift.test.mjs` | 纳入：台账作用域断言 / FR-3 分模式注入断言 |
| `docs/test-lifecycle.md` / `test/guard-e.test.mjs` | 新档登记；登记锚 = test-lifecycle 新档行 + guard-e 计数格 |
| `docs/README.md` / backlog | 批 52 两档登记与状态 |

不改：`lib/tasks.mjs` 的读函数（复用 `readTasksView`）、`lib/anti-drift.mjs` 的开工接管、工具 schema、标准模式注入行、eng_coder 授权/令牌语义。

---

## §9 验收标准（AC）

- **AC-1**：工程提示词含阶段台账表 + “todo 仅草稿纸”（US-1）。
- **AC-2**：便签 4–8 行/≤1200，含当前/下一步/卡住/完成线；无在做项提示登记（US-2，T52-1..6）。
- **AC-3**：便签只并入既有 FR-3 单条 context；标准模式逐字不变（N-4/N-6，T52-7/8/13）。
- **AC-4**：软门有/无两态，不拒绝、不改授权（US-3，T52-9/10）。
- **AC-5**：v1 不调用 `planningCall`；设计档含 v2 触发/上限/默认关闭（US-4，T52-11）。
- **AC-6**：纯函数、畸形不抛、超限丢行保当前/完成线（N-1/N-2，T52-5/6/12）。
- **AC-7**：新档登记、计数同步、无新文本锁（N-7/N-8，T52-14）。

---

## §10 风险

| 编号 | 风险 | 处理 |
|---|---|---|
| **R-52-1** | 每步便签增加 token/噪音 | 4–8 行/1200 硬上限；标准模式零变；工程模式才拼 |
| **R-52-2** | 台账本身不更新 ⇒ 便签显示旧数据 | 工程提示词阶段表 + 软门 + “没有在做任务”提示；v2 才做模型规划 |
| **R-52-3** | 三套状态漂移 | 台账唯一源；便签只读；不新建 plan 存储/工具 |
| **R-52-4** | 软门变硬门 | 只追加警告、不拒绝；授权/令牌零改 |
| **R-52-5** | 为测试锁便签正文 | N-7：纯函数/行为断言，不锁正文/位置/计数 |

---

## §11 实施顺序

1. **S1 便签纯函数**：`lib/planning-card.mjs` + T52-1..6/11/12。
2. **S2 注入与软门**：`lib/index.mjs` FR-3 追加 + eng_coder 软门 + T52-7..10/13。
3. **S3 提示词与登记**：`engineering.md` 台账纪律；`docs/test-lifecycle.md`/`test/guard-e.test.mjs`/README/backlog；T52-14；全量测试。

设计评审 PASS 后由 `eng_coder` 实施（设计令牌）。

---

## §13 复评修订（2026-12-07，按 a 全修；本节覆盖前述冲突句）

1. **#1 预算（🔴）**：保持**同一条 FR-3 单条 `systemPrompt.context`** 通道。标准模式整串 ≤ **512**（逐字不变）；工程模式 = 原 512 部分 + 规划便签（≤1200，含分隔符），总 ≤ **1712**；工程模式下原 512 部分为空串时，贡献 = 便签本身；标准模式空串语义不变。防漂移设计档 §5 FR-3 后置条件与腿 A-6 已同批改为分模式断言，该档列入 §8 受影响文件。
2. **#2 非目标**：防漂移档非目标 1 已加交叉引用——本批便签是 `readTasksView` 单一台账的**投影**，不是第二份 tracking；依据用户 2026-12-06 裁定。
3. **#3 下限**：新增 `PLANNING_CARD_MIN_LINES = 4`；1–4 必需行永不丢；超限只丢可选 7→6→5；T52-6 断言 ≥4 且 ≤8。
4. **#4 截断**：`check` ≤ **140** 字符、标题 ≤ **80**，超限加 `…`；T52-6 覆盖超长 check 仍 ≤1200 且保留完成线。
5. **#5 signal**：v1 只使用**有来源**的字段——`lastReview`（会话状态 `advisorRound/lastAdvisorOutput`）、`lastDelivery`（既有交付状态）、`compaction`（既有压缩标记）、`interval`（既有轮次）；无来源 ⇒ **省略该行，不造数**。`errors`（连续错误 2 次）在 v1 **不启用**（本仓无已证实的错误计数），仅列为 v2 触发设计。“别做”行只有 `signal` 存在时才出：`lastReview = "FAIL"` ⇒ 固定写“先处理评审未闭合项”；`lastReview = "PASS"` ⇒ **省略该行**（不写无信息句）；`lastDelivery` 只在失败/未闭合时出。
6. **#6 v2 缝**：`buildPlanningCard` 保持**同步纯函数**；`planningCall` 是 async，必须在渲染路径**之外**异步预计算（结果落会话状态），便签同步读缓存。v2 启用需加“预计算 + 缓存 + 触发调度”三处改造；不声称零重构。
7. **#7 软门**：在 `lib/index.mjs` 的 `eng_coder` 执行体返回分支实现（注册点 `:1393` 之后）；回执为现有字符串 + 既有 stages 结构，**不改 stages**；`ws` 取该会话的 agent cwd/工作区；解析失败 ⇒ 跳过（fail-open），不阻断派发。警告追加在回执末尾，T52-9 断言“含警告且仍成功”。
8. **#8 当前项选择**：本会话 owner 的在做/已接手指账项，多条时取最近 claim 的 id；**台账目前没有 claim 时间戳（只有 createdAt/doneAt），不可派生 ⇒ 确定性兜底按 id 升序**；若未来补 claim timestamp 再改用“最近 claim”。无则“先 task_add 登记”。T52-1 覆盖。
9. **#9 测试断言**：T52-7/8/13 改为**行为/段落断言**——标准模式输出不含任何 `[规划]` 行；工程模式输出以原任务摘要段开头、只在尾部多出便签；不做整串快照（N-7）。
10. **#10 测试文件**：`test/tasks.test.mjs` 与 `test/anti-drift.test.mjs` **纳入**（分别折入台账作用域、FR-3 分模式注入断言），不留“若需”。
11. **#11 登记锚**：不用未定义的 T-E19；登记锚 = `docs/test-lifecycle.md` 新档行 + `test/guard-e.test.mjs` 的既有计数格。
12. **#12 内容口径**：需求固定“**四类必需（当前/下一步/卡住/完成线）+ 别做可选（有 signal 才出）**”；便签 4–8 行含可选行。
13. **#13 as-of**：实施前按实读重核 `task_list view=board`/`task_claim`/`kind=decision` 与 `readTasksView` 四分区；基线仍为 `e05f0f0`，实现后更新 as-of。
14. **多会话（用户 2026-12-07 追加）**：`buildPlanningCard({ tasksView, sessionId, signal, planningCall })`；当前/下一步/完成线只看**本会话 owner**；其他会话 claimable 进“待接手”行，**不自动 claim**；决策项为工作区级、可列；软门只看本会话；团队黑板 `team/<队名>/tasks.md` 是另一套账，便签**不读、不混、不同步**；并发写由台账 rev fail-closed 处理。新增 T52-15（双会话作用域）与 T52-16（团队黑板边界）。
15. **测试矩阵**：T52-1…T52-16（原 14 条 + 双会话 + 团队边界），T52-6 加最小行/超长 check，T52-7/8/13 改行为断言；全量实施实测。
16. **受影响文件**：`lib/prompts/engineering.md`、`lib/planning-card.mjs`（新）、`lib/index.mjs`、`test/planning-card.test.mjs`（新）、`test/tasks.test.mjs`、`test/anti-drift.test.mjs`、`docs/test-lifecycle.md`、`test/guard-e.test.mjs`、`docs/README.md`、backlog、本档、需求档、**`docs/2026-10-14-anti-drift-design.md`**（§5/A-6/非目标 1）。

## §12 与既有文档的关系

- 需求：[2026-12-07-engineering-ledger-planning-requirements.md](2026-12-07-engineering-ledger-planning-requirements.md)
- 台账读面：[2026-09-12-review-protocol-design.md](2026-09-12-review-protocol-design.md) / `lib/tasks.mjs`（task 台账）
- 防漂移：[2026-10-14-anti-drift-design.md](2026-10-14-anti-drift-design.md)（开工接管/FR-3 注入）
- 工程模式：`lib/prompts/engineering.md`；批 52 只补台账纪律与便签
