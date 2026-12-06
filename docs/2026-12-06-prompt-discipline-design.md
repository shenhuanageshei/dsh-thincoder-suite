# 批 51 设计：提示词纪律层精选（六条）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：设计初稿（2026-12-06）· 设计复评 PASS（2026-12-06）· 用户已签字（2026-12-06）· 实施完成（2026-12-06；worktree 746/742；4 条 CRLF 既存）· 代码评审 PASS；已合并 main（`db3a035`）；批 51 收口
> **需求**：[2026-12-06-prompt-discipline-requirements.md](2026-12-06-prompt-discipline-requirements.md)
> **来源**：[2026-12-05-thincoder-suite-backlog.md](2026-12-05-thincoder-suite-backlog.md) §三 批 51；当前提示词与 `AGENTS.md` §五。
> **定位**：纯提示词；零代码行为改动；不删既有测试；不推翻项目硬门槛。

---

## §0 白话结论

一句话：**把六条纪律写成一份权威提示词（`discipline.md`），工程模式只留一行指针；凡与项目硬门槛冲突，硬门槛优先。**

为什么这样放：

- `discipline.md` 在工程模式与标准模式都注入，是「跨模式纪律」的自然落点；六条全文只写一次。
- `engineering.md` 是工程模式专属，只加一行「六条在本模式同样强制」的指针，避免两份全文漂移。
- `coder.md` 已有「跑相关测试，全量只在核心基础设施」的近似规则，本批不动它；`AGENTS.md` 的 doc-hygiene/test-lifecycle/全量门优先。
- 不为六条新增任何锁提示词正文/位置/计数的测试（那正是第 4 条禁止的形态）；用一次性锚点清点 + 设计评审 + 既有 prompt-contract 作为证据。

```mermaid
flowchart TD
  D["lib/prompts/discipline.md<br/>Work discipline (all modes)<br/>六条全文（唯一权威）"] --> R[六条规则]
  E["lib/prompts/engineering.md<br/>Hard Rules 一行指针"] --> D
  C["lib/prompts/coder.md<br/>既有 relevant-test 规则"] -. 对齐 .-> R3[US-3 测试范围]
  A["AGENTS.md §五<br/>doc-hygiene / test-lifecycle / 全量门"] --> P[优先级：项目硬门槛优先]
  P --> R3
  P --> R4[US-4 不新增文本锁]
```

---

## §1 需求与证据

- 需求档：US-1…US-7、N-1…N-6、AC-R1…AC-R5。
- 现状（本仓实测）：
  - `lib/prompts/discipline.md` 19 行：评审纪律（response table / 收敛 / 文档卫生五条），无工作纪律六条。
  - `lib/prompts/engineering.md` 255 行：角色、强制流程、委派、硬规则；无完整读文件/测试范围/断言核实/派活回执/语义合并条款。
  - `lib/prompts/eng-coder.md`（`ENG_CODER_PERSONA`，`lib/prompts.mjs:30`）已有「Run relevant tests」类条款；`lib/prompts/coder.md`（`ESCALATE_PERSONA`，`lib/prompts.mjs:34`，飞刀 persona）也有「run tests relevant to your changes; full suite only if you changed core infrastructure」——两者都是 US-3 的子代理侧先例。
  - advisor 三档提示词已有 `unverified`（引用核验）——US-1 的部分先例，但只覆盖引用，不覆盖「每个断言」。
  - `AGENTS.md` §五：改档必跑 `doc-hygiene`/`test-lifecycle`；全量 `npm test`。与 US-3/US-4 有张力。
  - 既有测试：test-lifecycle 计数锁、guard-e 静态锚、prompt-contract 指纹——US-4 的边界；本批不删。

---

## §2 落点与措辞

### 2.1 `lib/prompts/discipline.md`：新增「Work discipline (all modes)」段

放在「Review discipline」与「文档卫生五条」之间（评审纪律 → 工作纪律 → 文档卫生），六条全文只此一份：

（段首 lead-in，不计入六条）**Project hard gates (`AGENTS.md` §五) override these rules; say so when following the gate.**

1. **Assertions verified, else `unverified`** — every claim in a report/response must be checked against a source; if not checked, mark it `unverified` and state the source. If the claim rests on what the user said, quote the user's original words; otherwise give file:line or another concrete source. Never present an unchecked claim as fact. (Extends the advisor citation convention to all claims.)
2. **Read whole files** — for code comprehension read the whole file; do not use `bash`/`sed`/`head`/`tail` slices as a substitute; use `read` (large files: read in full chunks, do not judge from a slice).
3. **Narrowest test that can red** — default to the one relevant test; run the full suite only when (a) the project's hard gate requires it (e.g. `AGENTS.md` doc-hygiene/test-lifecycle on doc changes, release/host acceptance), or (b) you changed core infrastructure (agent loop, provider protocol, config schema, tool execution, memory schema). This is not a license to skip verification.
4. **No text/position/count locks** — do not add tests that lock prompt/doc text, line positions, or counts for new behaviour; prefer behavioural assertions. Keep existing locks; do not delete them. Existing locks are debt, not precedent; do not use them to justify new locks. A test that cannot red when the behaviour breaks is a fake test.
5. **Delegation receipt** — before claiming a delegation/subagent/job result, read its status in the same turn (`job_output`/`list_agents`/job status); without a receipt do not claim it — mark pending/unverified.
6. **Semantic doc merge** — merge docs into the owning section by meaning; no append-only patches, no duplicate sections; update counts, pointers, and status lines in the same edit.

段级适用性（评审 #8）：`Review discipline` 保留 `standard mode only` 标注；本段标题明确 `all modes`；文档卫生五条保留；写入后整档回读。

### 2.2 `lib/prompts/engineering.md`：一行指针

在 Hard Rules 末尾加一行：

> - **Work discipline (six rules)** — the six rules in the `Work discipline (all modes)` section (`lib/prompts/discipline.md`) are mandatory in this mode too. They do not override project hard gates; when a gate requires a full run or an existing test lock, follow the gate and say so.

放在 `engineering.md` 的 Hard Rules 列表末尾（Review timing 之后、非成功状态段之前），不复制六条全文（N-2）。

### 2.3 不动 `coder.md`

它的「relevant tests; full only core infrastructure」与 US-3 同向。**代码路径核对（2026-12-06）**：`DISCIPLINE` 只在 `lib/index.mjs:1224` 作为主 agent 的 `thincoder:discipline` section 挂载；eng-coder/escalate 子代理只传 `ENG_CODER_PERSONA`/`ESCALATE_PERSONA`（`lib/eng.mjs:1855`/`:2065`、`lib/escalate.mjs:624`），未传 `DISCIPLINE`。故 coder 不加载主 agent 的 discipline 段，本批不改 `coder.md`；若未来子代理装配继承根 section，再加一行指针（登记边界）。

---

## §3 决策

| # | 决策 | 理由 | 否决 |
|---|---|---|---|
| **D1** | 六条全文只放 `discipline.md`；`engineering.md` 只放指针 | 单一权威、跨模式可用、无两份漂移 | 两份全文（必漂移） |
| **D2** | 项目硬门槛优先（`AGENTS.md` §五） | 本仓已有全量/doc-hygiene 门；纪律不能变相放水 | 六条覆盖硬门槛（破坏发布门） |
| **D3** | US-3 的「相关测试」带三个例外（项目硬门槛/核心基础设施/发布验收） | 与 `coder.md` 既有规则同向；避免「少跑测试」被读成跳过 | 无条件只跑一处（与硬门槛冲突） |
| **D4** | US-4 只约束**新增**测试；既有锁不删、不当作新锁理由 | 本仓有大量既有锁；本批不是还债批 | 删既有锁（越界、破坏门） |
| **D5** | US-1 扩展 advisor 的 `unverified` 约定到「每个断言」 | 已有先例、用词一致、可读 | 新造词（第二套口径） |
| **D6** | US-5 的「同轮」指同一 assistant turn 内读过 status；没有就标 pending/unverified | 与 `Dispatched` 的「ownership ≠ resolution」同精神 | 允许跨轮口述（无法核验） |
| **D7** | US-6 与文档卫生五条并存：五条管计数/指针/状态，六条管语义合并 | 两条线不冲突、各管一面 | 合并成一条（丢语义） |

---

## §4 与既有提示词/硬门槛的关系

- `discipline.md` 的「Review discipline (standard mode only…)」保留；新段标题明确「all modes」，避免与「standard mode only」混淆。
- 文档卫生五条保留；US-6 是它的补充（语义合并），不重写五条。
- `AGENTS.md` §五不改；US-3/US-4 的例外与优先级在提示词里写明。
- 既有测试（test-lifecycle 计数锁、guard-e 静态锚、prompt-contract 指纹）**不删不改**；US-4 是「不为新改动再加」的前向规则。
- 不改 `lib/prompts.mjs` 注入、不新建提示词文件、不改工具描述。

### 4.1 与既有层的交叉检查（评审 #7）

- **US-2 vs 批 5 上下文预算**：批 5 的预算管评审上下文与压缩，不禁止完整读文件；US-2 是理解方法（完整读、分块读），不是「一次读入无限上下文」。无冲突。
- **US-6 vs 批 11 doc-discipline**：批 11 的提示词级文档卫生五条管计数/指针/回读/状态/描述面；US-6 只加「语义合并、禁追加式补丁」。互补，不重复。
- **coder 注入**：见 §2.3 的代码路径核对；不改 `coder.md`。

---

## §5 验证与证据

**不为六条新增测试**（US-4 自身）。验证分三层：

1. **一次性映射清点**（非测试）：按下方「规则 → 需求验收句 → 提示词片段」表逐行核对；结果记入实施报告。这张表是机械清点，不是测试锁。

| # | 需求验收句（需求档） | 提示词片段（`discipline.md`） |
|---|---|---|
| 1 | US-1「每个断言必须核过；未核过 ⇒ `unverified` + 来源；涉用户陈述才引原话」 | `Assertions verified, else unverified` 段 |
| 2 | US-2「完整读文件；禁用 `bash` 切片读码；用 read」 | `Read whole files` 段 |
| 3 | US-3「默认只跑能变红的测试；全量只在硬门槛/核心基础设施/发布验收」 | `Narrowest test that can red` 段 |
| 4 | US-4「不为新改动加锁文本/位置/计数的测试；既有锁不删」 | `No text/position/count locks` 段 |
| 5 | US-5「声称派活必须有同轮 status 实读」 | `Delegation receipt` 段 |
| 6 | US-6「文档语义合并，不追加式补丁」 | `Semantic doc merge` 段 |

2. **测试（按硬门槛，评审 #1/#5）**：本批改 `lib/prompts/*.md`、`docs/README.md`、backlog ⇒ 触发 `AGENTS.md` §五 的文档改动门；按 D2/N-3 跑**全量** `node --test`，不申请豁免。改前基线（2026-12-06 实测）：worktree 全量 **746/742**（4 条 CRLF 既存）；main 全量 **741/746**（4 条 CRLF + `T49-20` 已知 flake，test-lifecycle §五 已登记）；`doc-hygiene` T1–T3 绿、T4 红（既存）；`prompt-contract` 58/58。改后同口径对照：仍 746/742、T1–T3 绿、T4 既存；不新增锁。
3. **设计评审**：本批设计评审（用户点火）即「提示词评审证据」；PASS 后作为设计令牌依据。

**不做的验证**：不写锁六条正文的测试；不把「六条是否存在」变成新的计数锁；不改 prompt-contract 指纹。

---

## §6 受影响文件

| 档 | 改动 |
|---|---|
| `lib/prompts/discipline.md` | 新增「Work discipline (all modes)」段 + 六条全文 |
| `lib/prompts/engineering.md` | Hard Rules 末尾一行指针（不复制全文） |
| `docs/2026-12-06-prompt-discipline-requirements.md` | 需求档 |
| `docs/2026-12-06-prompt-discipline-design.md` | 本档 |
| `docs/README.md` | 批 51 两档登记 |
| `docs/2026-12-05-thincoder-suite-backlog.md` | 批 51 状态/决策同步 |
| `docs/2026-12-06-prompt-discipline-requirements.md` / `-design.md` 状态行 | 评审/实施状态同步（N-6/AC-5） |

**交付面前置（评审 #6）**：实施前把批 51 两档 + backlog/README 提交并快进 main，保证声明的 `docs/` 路径在主树存在；worktree 只是评审/交付的同一份内容。

不改：代码、测试、`AGENTS.md`、`lib/prompts.mjs`、`coder.md`、`main.md`。

---

## §7 验收标准（AC）

- **AC-1**：US-1..US-6 六条在 `discipline.md` 各有一个明确锚点，语义与需求档一致。
- **AC-2**：六条全文只出现一次；`engineering.md` 只有指针（N-2）。
- **AC-3**：US-3 的三个例外、US-4 的「既有锁不删」、US-7 的优先级声明在提示词里可读（D2/D3/D4）。
- **AC-4**：无新增锁提示词正文/位置/计数的测试；`prompt-contract` 未改（N-4）。
- **AC-5**：文档登记、计数、状态行同步；回读无 U+FFFD（N-5/N-6）。
- **AC-6**：全量 `node --test` **746/742**（4 条 CRLF 既存）；`prompt-contract` 58/58；`doc-hygiene` T1–T3 绿、T4 既存；改前基线记录并对照（N-3，评审 #1/#5）。
- **AC-7**：设计评审 PASS 后，实施轮按本档落点只改上表两档提示词 + 文档。

---

## §8 风险登记

| 编号 | 风险 | 处理 |
|---|---|---|
| **R-51-1** | 六条变成第二份与 `coder.md`/`AGENTS.md` 冲突的规则 | D2/D3 优先级；§4 关系表；不复制 |
| **R-51-2** | US-3/US-4 被读成「可以少验证/锁测试」 | 例外与「不是放水」措辞；设计评审核对 |
| **R-51-3** | 提示词不可强制执行，行为仍可能复发 | 设计评审 + 一次性清点；不假装有代码强制 |
| **R-51-4** | 六条与文档卫生五条重复 | US-6 只补语义合并，五条原样；§4 分工 |
| **R-51-5** | 为验证六条又加了文本锁 | N-4/AC-4；一次性清点，不进测试 |

---

## §9 实施顺序（stages）

1. **S1 提示词**：`discipline.md` 新增六条段；`engineering.md` 指针一行；回读。
2. **S2 文档与证据**：两档登记 docs/README；backlog 批 51 状态；一次性映射清点；跑**全量 `node --test`**（§5/AC-6 强制，worktree 746/742）+ `prompt-contract` + `doc-hygiene`/`test-lifecycle`（T4 既存）。

本批纯提示词；设计评审 PASS 后由 **`eng_coder`** 实施（设计令牌），不走主 agent 手改。

---

## §10 与既有文档的关系

- 需求：[2026-12-06-prompt-discipline-requirements.md](2026-12-06-prompt-discipline-requirements.md)
- 来源：[2026-12-05-thincoder-suite-backlog.md](2026-12-05-thincoder-suite-backlog.md) §三 批 51
- 既有纪律：`lib/prompts/discipline.md` 的 Review discipline + 文档卫生五条；`AGENTS.md` §五
- 先例：`coder.md` 的相关测试规则；advisor 三档的 `unverified`
