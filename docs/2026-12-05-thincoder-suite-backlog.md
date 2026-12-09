# ThinCoder 待办与批次台账（活登记）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：活登记（LIVING，2026-12-05 起）· 批次号为**建议值**，antigravity 已占 49
> **来源**：2026-12-04 上游调研（`G:\Code\thincoder` @ `d0081fbc`，核心 0.12.1 / CLI 0.12.85）+ 同日会话讨论
> **用途**：把「讨论过但没落档」的待办集中到一处；每项都有可机检的完成条件，并与任务台账 t-1…t-6、当前 goal 对齐

---

## §一 批次顺序（建议）

| 批次 | 主题 | 状态 | 任务台账 |
|---|---|---|---|
| **49** | antigravity CLI runner | **已验收 + 已收口**（4 条 CRLF 已追认；t-9…t-36 全部合并，0.43.0–0.43.23 已发布；余下同型项见 t-37） | t-1 |
| **50** | advisor 评审修复包 | **已合并 main（`5e6121d`）；批 50 收口** | t-2 |
| **51** | 提示词纪律层精选 | **已合并 main（`db3a035`）；批 51 收口** | t-3 |
| **52** | 规划步轻量版 | **已合并 main（`0f49f47`，含尾巴）**；批 52 收口 | t-4 |
| — | lore repo_graph 交接 | **完成**（已转发 lore，2026-12-05） | t-5 |
| — | doc_check 评估 | **完成：不做**（2026-12-08，见 [2026-12-08-doc-check-evaluation.md](2026-12-08-doc-check-evaluation.md)） | t-6 |

> 批号说明：2026-12-04 调研原建议「49=advisor 修复包 / 50=纪律层 / 51=规划步」；随后 antigravity 先占了 49（需求/设计档已按 49 写），故 advisor 顺延到 50、纪律层 51、规划步 52。若决定改回原顺序，需同步改 antigravity 两档的批次字样。
>
> **批号别名（2026-12-09 用户裁定：不改历史编号，只加区分说明）**：`批 50` 这一个号被**两个不同批次**共用——① 上表的「50 · advisor 评审修复包」（2026-12-05 期）；② `0.43.25` 的「50 · 工程模式自动建单 + 派发硬闸 + 会诊工作区变更检测」（[2026-12-08-eng-discipline-design.md](2026-12-08-eng-discipline-design.md)，另一台机器所写，未在本表登记行）。**读到时以「日期 + 标题」区分**，不要按号认批次；历史编号不追溯改写。

---

## §二 逐项

### 批 49 · antigravity CLI runner（已交付）

- 需求：[2026-12-04-antigravity-runner-requirements.md](2026-12-04-antigravity-runner-requirements.md)（10 US / 10 N / R-49-1…R-49-5）
- 设计：[2026-12-04-antigravity-runner-design.md](2026-12-04-antigravity-runner-design.md)（D1–D15 / T49-1…T49-47 / AC-1…AC-16 / R-49-1…R-49-14）
- 范围：advisor / consult / escalate / eng_coder 四机制；只读 `--mode plan`、写默认；代理硬前置；失败诊断；改动检查；`agentsMdPolicy` 默认不读项目规则（干净根+链接，零拷贝）。
- **已交付**（goal phase=complete，2026-12-05）：设计评审 PASS；代码评审第二轮 PASS（deepseek-flash，无阻断缺陷）；worktree 724 测试 720 过，4 条 CRLF 与主仓 HEAD 同样复现（环境既存）。余 12 条非阻断建议在 t-7；4 条 CRLF 已由用户追认（环境既存）；t-7 的 12 条已全修，第三轮代码评审 **PASS**（4 🟡 + 6 🔵 非阻断，转 t-9）；宿主回执跑主仓 cwd 的缺陷仍在 backlog 记着。
- 完成条件：设计评审 PASS → `eng_coder` 交付 → 代码评审 PASS → worktree `node --test` 720/724（4 条既存 CRLF 豁免）→ 两档在 `docs/README.md` 登记。**已满足**。

### 批 50 · advisor 评审修复包

- 需求：[2026-12-05-advisor-review-fixes-requirements.md](2026-12-05-advisor-review-fixes-requirements.md)（5 US / 8 N / AC-R1…AC-R5）
- 设计：[2026-12-05-advisor-review-fixes-design.md](2026-12-05-advisor-review-fixes-design.md)（D1–D10 / T50-1…T50-20 / AC-1…AC-10 / R-50-1…R-50-5）

四项（前三项是现役缺陷，不只是新特性）：

1. **代码评审范围键（F42）**：现状只在类型切换/设计文档集变化时重置轮次与 prior（`lib/advisor.mjs:2142-2145`）；换 `paths` 的第二次代码评审仍被当修复轮。修法：范围键 = `paths ∪ documents` 归一排序去重；键变即新实例。
2. **报告剥离过程流水（11-25）**：现状 `finalize` 只决定是否存 prior（`lib/advisor.mjs:2260-2272`），返回父代理的仍是全文；上游实测 68,630 字符报告以 "I'll start by reading…" 开头。修法：从第一张结论表/VERDICT 起截取，保留计数。
3. **设计评审补背景与判据（11-30 P1-4）**：设计分支（`lib/advisor-msgs.mjs:336-380`）缺 `## Conversation Background` 与 `## Review Criteria`；代码分支有（`lib/advisor-msgs.mjs:396-399`）。
4. **期望一等化（F41）**：`lib/prompts/advisor-round1.md:32-34` 把期望标为 best-effort 且明说「看不见的期望不算 gap」；上游盘点三来源、报告 🟡 可见性缺口、强调转述≠原话。本仓来源①批档不存在，映射到当前任务书/设计档授权行。

可选同批：F38/F40「设计评审不加料/只判核心/先自审」，纯提示词。
完成条件：四条各有用例；设计评审 PASS；worktree `node --test` 全绿（4 条 CRLF 既存豁免）；两档登记。

### 批 51 · 提示词纪律层精选（六条）

- 需求：[2026-12-06-prompt-discipline-requirements.md](2026-12-06-prompt-discipline-requirements.md)（7 US / 6 N / AC-R1…AC-R5）
- 设计：[2026-12-06-prompt-discipline-design.md](2026-12-06-prompt-discipline-design.md)（D1–D7 / AC-1…AC-7 / R-51-1…R-51-5 / S1–S2）

放进 `lib/prompts/discipline.md` / `engineering.md`（纯提示词，无代码）：

1. 每个断言必须核过，否则标 `unverified`（来源+原话）。
2. 完整读文件，禁用 `bash` 切片读码。
3. 测试只跑这次改动相关的那一处，不跑全量。
4. 不用测试锁文本/位置/计数。
5. 声称派活必须有同轮 `status` 实读（派活回执）。
6. 文档写作用语义合并，不做追加式补丁。

完成条件：六条落地 + 提示词测试/评审证据。

### 批 52 · 规划步轻量版（先设计）

- 需求：[2026-12-07-engineering-ledger-planning-requirements.md](2026-12-07-engineering-ledger-planning-requirements.md)（5 US / 9 N / AC-R1…R5）
- 设计：[2026-12-07-engineering-ledger-planning-design.md](2026-12-07-engineering-ledger-planning-design.md)（v1 便签/FR-3/软门；T52-1…T52-16 / AC-1…AC-7 / R-52-1…R-52-5 / S1–S3）

上游 `plan_next` 约 740 行（11-27→12-01，8 批）；不照搬。轻量版 = 确定性触发（开局/评审结论/设计席交付/压缩后/连错/每 N 轮）+ 有界注入（4–8 行，≤1200 字符），零工具调用；是否加 `plan_next` 记录工具先设计。**2026-12-06 用户裁定：升级现有防漂移 + 吸收任务台账；v1 + 预留 v2 缝。**

- **已实施（2026-12-07，S1–S3）**：S1 = 便签纯函数 `lib/planning-card.mjs`（4 必需行 + 3 可选行 / ≤1200 / `check` ≤140 / 标题 ≤80 / 会话作用域 / v1 不调 `planningCall`）；S2 = `lib/index.mjs` 的既有 FR-3 单条 `systemPrompt.context` 分模式注入（标准模式逐字不变、工程模式只追加尾部且总 ≤1712）+ `eng_coder` 软门（只警告不拒绝）；S3 = `lib/prompts/engineering.md` 的 Task ledger discipline 小节 + 两档登记。机验腿 = `test/planning-card.test.mjs` 的 T52-1…T52-16（共 16 用例）；作用域与分模式注入两面分别折入 `test/tasks.test.mjs`（T-17）与 `test/anti-drift.test.mjs`（负控①），两档顶层计数不动。**宿主验收与代码评审待跑**。

完成条件：设计档 + 设计评审 PASS；触发面/上限/注入缝写清；实施后按设计 §9 的 AC-1…AC-7 验收（机验锚 = 上述腿）。

### lore · repo_graph 交接

- 交接稿：[../handoff/2026-12-04-lore-repo-graph-gap.md](../handoff/2026-12-04-lore-repo-graph-gap.md)（100 行，G1–G15 差距矩阵 + DSH 适配约束）。
- 结论：repo_graph 属 lore 知识层；thincoder-suite 不做知识图谱；两侧稳定后只考虑一句可选提示词。
- 完成条件：已由用户转发给 lore（2026-12-05）；不要求 docs 登记/回执。

### 可选 · doc_check

上游三项检查（长段落、行号锚、悬空指针）+ gate 模式；本仓 doc-hygiene 已覆盖一部分。先评估做/不做，结论落档。
完成条件：评估结论落档（做/不做 + 理由）。

---

## §三 不吸收清单

| 项 | 原因 |
|---|---|
| 收尾扫任务清单（11-29） | 上游 12-01 已整批撤回（制造额外模型轮与噪音） |
| pending-task 完成回推 | 11-19 已退役 |
| VERDICT 词表改成 pass/changes-required | 本仓 PASS/FAIL 被测试锁死，改则打穿契约 |
| T-ONLY 宿主面（UI 渲染/传输/浏览器池/SSH/模型选择器/批档工具/台账 SQLite/step fork/压缩/计时/ACP） | 宿主自有实现，搬过来是重复 |
| F41 的「批档 §1/§2」来源 | 本仓无批档概念，映射到任务书/设计档授权行 |

---

## §四 防漂移登记

| 台账 | 主题 | 完成条件（task_add 的 check） |
|---|---|---|
| t-1 | 批 49 antigravity | 设计评审 PASS + eng_coder 交付 + 全量测试绿 + 两档登记 |
| t-2 | 批 50 advisor 修复包 | 四条用例 + 全量测试绿 |
| t-3 | 批 51 纪律层 | 六条落地 + 提示词测试/评审证据 |
| t-4 | 批 52 规划步 | 设计档 + 设计评审 PASS |
| t-5 | lore repo_graph | 已由用户转发给 lore（2026-12-05） |
| t-6 | doc_check | **完成**：评估结论落档（不做；[2026-12-08-doc-check-evaluation.md](2026-12-08-doc-check-evaluation.md)） |
| t-7 | 批 49 代码评审建议 | 12 条已修；第三轮评审 PASS |
| t-9 | 批 49 第三轮评审建议 | 3 条关键修已完成 |
| t-10 | 批 49 第三轮评审剩余 | **完成**：#5–#9 已修并合并 main；第四轮 🔴 为陈旧/误报；9 条新发现转 t-12 |
| t-12 | 批 49 第四轮评审新发现 | **完成**：已合并 main（`627ff9f`）；#11 接受；第五轮 🔴/#2/#3/#4 为陈旧项 |
| t-13 | 批 49 第五轮评审新发现 | **完成**：9 条已修并合并 main；代码评审 PASS（6 条非阻断转 t-14） |
| t-14 | 批 49 t-13 代码评审新发现 | **完成**（6 条已修，随 0.43.1 发布） |
| t-35 | 批 49 t-34 代码评审剩余 | **完成**：`timer.unref` 空安全 + `fin` 无 pid 不写「可能残留」（随 0.43.22 发布） |
| t-36 | 批 49 t-35 代码评审剩余 | **完成**：代理门 adapter 侧上界 / T49-17 拆 a…e / 复位缝拆分 / 时钟统一（随 0.43.23 发布） |
| t-37 | 批 49 收尾（t-36 之后） | **完成**：codex 版本门改显式测试缝 + 无 pid 不写残留 + 两档状态行/backlog 批 49 行/台账 §七 七行补齐（`307c948`） |
| t-39 | 探测失败 TTL 到期瞬间的并发去重 | **完成**：single-flight in-flight 表 + L4 可红腿（codex 档 200 → 201），随 0.43.28 发布 |
| t-41 | codex-adapter 四条结构性收紧（评审 🔵 #3–#6） | **完成**：onAbort/计数声明前移 · 信封 runner.kind 不冒充 · globals+config 同传告警（L5 可红腿，codex 201 → 202），随 0.43.30 发布 |
| t-43 | 发版脚本分支护栏（HEAD 必须是 main） | **完成**：真实运行非 main（含 detached HEAD）⇒ 零写入 + 非零退出并指路主仓；`--dry-run` 只告警；`isReleasableBranch` 单测 6 向（含 trim / 大小写 / 前缀匹配三个变异方向），新档 13 → 14 腿，随 0.43.33 发布 |
| t-42 | 发版脚本自动避让（用户裁决：不靠喊话） | **完成**：`scripts/release.mjs`（fetch 取远端最大号自增 · 撞号改写首节与 package.json · push 被拒合并重算 ≤3 次 · 永不 force）· 新档 13 腿 · AGENTS.md §四 写入发版纪律，随 0.43.32 发布 |
| t-38 | 批 49 加固（codex 侧 6 条 + 文档项） | **完成**：错误 kind 两形态 fail-closed · idle 上下界单点 · 探测失败 30s TTL · watchdog 声明顺序 · globals 单点 · §10 矩阵到 T49-47 · backlog R-49-14；codex 200/200 + 文档闸 30/31（T4=CRLF 既存）——**随 0.43.27 发布**（原计划 0.43.26，因与另一台机器的 0.43.26 撞号而改号） |
| t-8 | 收口裁决 | 已裁决 5 项（2026-12-05） |

- 当前 goal：`goal-c4500155-17a4-48a4-a359-ce20683981f3` **phase=complete**（2026-12-05，revision 6）。**判据只进待绑槽**：`goal_criteria` 绑定到已存在 goal 被 store 拒绝（报「目标不存在」，工具缺陷）；`goal_verify` 已按无绑定记录路径落章 `passed`，看板仍显示「目标缺判据」。
- 台账文件：工作区 `tasks.json`（由 `task_list` 读同一份）。
- 说明：工程模式下 `anti_drift_config` 的开关不生效；goal/criteria 与任务台账仍可用。

---

## §五 已裁决（2026-12-05 弹窗）

1. 批号保持 **49 antigravity / 50 advisor / 51 纪律 / 52 规划**。
2. **4 条 CRLF 已追认**：环境既存，不计为本批失败。
3. **t-7 的 12 条全修**，修完跑第三轮代码评审。
4. 提交：**先看改动再决定**（当前未 commit / 未 push）。
5. 下一批：**批 50（advisor 评审修复包）**。

---

## §六 与既有文档的关系

- antigravity 需求/设计：见上两档。
- 上游调研的完整证据与逐项对比：2026-12-04 会话 event 687（调研结论）；本档只留结论与落点。
- 文档地图：[README.md](README.md)。
