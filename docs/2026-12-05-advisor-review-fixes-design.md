# 批 50 设计：advisor 评审修复包（F42 范围键 / 报告定形 / 设计背景判据 / F41）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：设计评审 PASS（2026-12-05）· 用户已签字（2026-12-05）· **已合并 main（`0e2f992`；worktree 746/742；main 741/746 = 4 条 CRLF + `T49-20` 已知 flake，登记 test-lifecycle §五）；t-11 + 第三轮 7 条已修；**已合并 main（`5e6121d`）；批 50 收口**
> **需求**：[2026-12-05-advisor-review-fixes-requirements.md](2026-12-05-advisor-review-fixes-requirements.md)
> **上游来源**：`G:\Code\thincoder` @ `d0081fbc` 的四份批档（见需求档 §四）。
> **本仓基线**：批 49 提交 `a4f323b`；行号 as-of。

---

## §0 白话结论

一句话：**代码评审按「被审范围」认领实例，报告从第一张结论表开始，设计评审带上最近对话和判据，需求契合把用户原话当一级证据。**

四个问题与四个修法：

1. **F42**：现在同一会话第二次代码评审换了 `paths`，仍拿上一批的结论表当 prior。修法 = 给代码轨加一把与设计轨同式的范围键（`paths` ∪ `documents` 归一排序去重）；同键续跑、换键新实例。
2. **报告定形**：现在 `finalize` 把模型原文直接交给 prior/返回，开头常是 "I'll start by reading…"。修法 = 在 report 定形处加纯函数剥离：从第一个结论锚点（结论表/VERDICT/宿主失败行）起保留，无锚点原样返回；签发判定仍读原文。
3. **设计背景/判据**：设计 round1 消息只有文档清单和七条判据。修法 = 补 `## Conversation Background`（既有最近 3 轮提取）与 `## Review Criteria`（既有 `criteriaDoc`），删 `scope (appropriate?)`，改 `Do NOT run git diff` 措辞。
4. **F41**：round1 的 (b) 明写「尽力而为 / 看不见的期望不是缺口」。修法 = (b) 升一等检查面：三来源盘点（任务书/设计档授权行 → Project Guide 需求文档 → 最近对话）；看得见没做到 = 🔴；三处都盘过仍看不见 = 🟡「期望可见性缺口」；优先用户最初原话，转述不算原话。

**三条风险**：剥离切太狠（用闭集锚点 + 无锚点 fail-open，签发读原文）；范围键因写法差异误开新实例（归一化 + 显式/回退面分离）；F41 让评审变吵（保留证据纪律，🟡 可见性缺口不阻断）。

```mermaid
flowchart TD
  A[advisor 请求] --> B{reviewType}
  B -->|design| C[designDocKey]
  B -->|code| D[codeReviewScopeKey<br/>显式 paths ∪ documents]
  D --> E{键变?}
  C --> F{键变?}
  E -->|是| G[重置 round/prior/代际 + 落盘]
  F -->|是| G
  E -->|否| H[续跑：round+prior]
  F -->|否| H
  G --> I[run review]
  H --> I
```

```mermaid
flowchart LR
  R[模型原文] --> P[解析 VERDICT / 批准码 / 阻塞行]
  R --> S[stripProcessNarration]
  S --> A[appendCitationReport]
  A --> Q[prior + 返回文本]
  P --> T[签发 / 撤销 / 轮次判定]
  Q --> U[宿主追加结算/失败后缀<br/>不再剥离]
```

```mermaid
flowchart TD
  D[Documents to Review] --> M[design round1 消息]
  H[最近 3 轮对话] --> M
  C[criteriaDoc] --> M
  G[Project Guide / Standards / Document Map] --> M
  M --> I[Instructions<br/>无 scope (appropriate?)]
```

---

## §1 需求与证据

- 需求档：US-1…US-5、N-1…N-8、AC-R1…AC-R5（[需求档](2026-12-05-advisor-review-fixes-requirements.md)）。
- 上游证据（逐份读过的要点）：
  - F42：代码轨 `openCodeRun(agent)` 取最新 OPEN 实例，不看范围；`docSetKey` 硬编码 null；换 `paths` 被读成上一批的修复轮。修法 = `codeReviewScopeKey(paths, documents, cwd)` + `openCodeRun(agent, scopeKey)`；显式 `paths` 才入键，回退面用 `<implicit>`。
  - 报告定形：`renderTimeline` 是全部出口唯一收拢点；`stripProcessNarration` 按行扫描、围栏内不参与、只看块首行，锚点 = `|` / `VERDICT:` / 宿主不完整前缀；无锚点或锚点在首行 ⇒ 原样返回。
  - 设计背景/判据：`messages.mjs` 的 design 分支补 `## Conversation Background` 与 `## Review Criteria`（`loadAdvisorMd`）；删 `scope (appropriate?)`；改 `Do NOT run git diff` 措辞。
  - F41：round1「需求契合」段 (b) 升一等；三来源；看不见 = 🟡 可见性缺口；「优先追用户最初的原话，转述不是原话」。
- 本仓现状（as-of `a4f323b`）：
  - `lib/advisor.mjs:146` `designDocKey`；`:2152-2199` 只有 `typeSwitched`/`chainKeyChanged`（design）；`:2312` 存 `lastAdvisorOutput`；`:2300-2318` `finalize` 原文直通。
  - `lib/advisor-msgs.mjs:335-377` design 分支无背景/判据；`:396-403` code 分支有。
  - `lib/prompts/advisor-round1.md:27-35` (b) 尽力而为 + 已知限制。
  - 既有测试：`test/advisor-config.test.mjs`、`test/design-review-guard.test.mjs`、`test/session-state.test.mjs` 覆盖轮次/prior；新腿另立档。

---

## §2 模块与改动面

| 模块 | 改动 |
|---|---|
| `lib/advisor.mjs` | 新增 `codeReviewScopeKey`（纯函数，住 `designDocKey` 邻位）；状态字段 `lastCodeScopeKey` 与视图白名单；重置谓词合并 code 范围键；新增 `stripProcessNarration`；`finalize` 接剥离（raw 解析、结论面 prior/返回） |
| `lib/state.mjs` | `restoreSessionState` 恢复 `lastCodeScopeKey`；条件字段在 `lib/advisor.mjs` 的 `sessionStateViewWithGeneration`（同 `lastDesignDocKey` 先例） |
| `lib/session-store.mjs` | 持久化白名单/条件键：`lastCodeScopeKey` 只存哈希（D-1/D-5） |
| `lib/advisor-msgs.mjs` | design round1 补背景/判据；删 `scope (appropriate?)`；改 `Do NOT run git diff` 措辞；不碰 code 分支 |
| `lib/prompts/advisor-round1.md` | F41：需求契合段 (b) 升一等 + 三来源 + 可见性缺口 + 原话优先 |
| `lib/prompts/advisor-design.md` / `lib/prompts/verdict-contract.md` | D-6（后续）：git diff 句只禁 git diff、允许读清单文档与判据；契约快照同句同步 |
| `test/advisor-review-fixes.test.mjs`（新） | T50-1…T50-20 |
| `docs/test-lifecycle.md` / `test/guard-e.test.mjs` | 新档登记与 T-E19 计数（实施时实测） |
| `docs/README.md` | 批 50 两档登记 |

不改：codex/dsh 路由、digest 注入器、VSC 渲染、token/轮次生命周期（除范围键重置）、既有测试期望（除已登记订正项）。

**#4 证据（2026-12-05 实现期订正，代码评审核对）**：设计初稿说「白名单在 advisor.mjs、没有 state/session-store」是**错的**；实现拆分是——`restoreSessionState` 在 `lib/state.mjs` 恢复；条件字段的视图在 `lib/advisor.mjs` 的 `sessionStateViewWithGeneration`（同 `lastDesignDocKey` 先例）；持久化白名单在 `lib/session-store.mjs`。三处都进 §2/§9。

---

## §3 决策

| # | 决策 | 理由 | 否决 |
|---|---|---|---|
| **D1** | 范围键 = `paths` ∪ `documents` 归一为绝对路径、分隔符统一 `/`、剥尾分隔符、win32 小写、排序去重后序列化；空 ⇒ `null` | 与上游 `codeReviewScopeKey` 同式；写法差异不误建实例 | 只按 `paths.join`（顺序/相对绝对/大小写误建） |
| **D2** | 显式 `opts.paths` 才入键；回退面 `_touchedFiles` 用共享 `<implicit>`；`documents` 显式时入键（即使 paths 回退） | 回退表逐次变化，入键会让修复轮永远新实例、丢收敛；上游同判 | 回退值入键（收敛丢失） |
| **D3** | 状态字段 `lastCodeScopeKey` 进会话状态视图白名单；**存 `sha256Hex(scopeKey)`，不存原始路径**；键变 ⇒ `advisorRound=0 / lastAdvisorOutput=null / advisorGeneration+1 / 落盘`；类型切换照旧合并同一 `needReset` | 与设计轨 `lastDesignDocKey` 同一条纪律；单一重置谓词避免两处各重置；AC-20 不绑路径 | 另立第二条重置分支（双写漂移） |
| **D4** | 旧状态无 `lastCodeScopeKey` 但有 prior ⇒ 视为首次/迁移，重置一次再写键；无 prior 不重置；**排除**本次请求会被收敛上限拒绝的路径（不改 cap 文案读到的 prior），且仅 `lastReviewType === "code"` 的链触发迁移 | 防止批 50 前遗留 prior 跨范围串台；新会话零副作用；既有 cap/retry 测试不被误伤 | 无键一律不重置（遗留 prior 串台）；在 cap 拒绝前也重置（改掉旧断言读取的 prior） |
| **D5** | `stripProcessNarration` 按行扫描；围栏内不参与；块首行（首行或上一行空）命中锚点：`^\s*\|`、`^\s*(?:\*\*)?VERDICT\s*:`（宿主失败以 `Advisor:` 开头 ⇒ completed=false，不进剥离）；锚点在第 i 行且 i>0 ⇒ 自第 i 行起；i=0/无锚点 ⇒ 原样 | 闭集可机判；无锚点 fail-open 不丢结论；缩进表也可锚（比上游 col0 更稳） | 启发式「哪句像叙述」（切错丢结论）；按 col0 判（缩进表漏锚） |
| **D6** | 剥离在 `finalize` 内：**raw 原文**先做 VERDICT/批准码/阻塞行判定；剥离后的文本用于 `appendCitationReport`、prior、返回；宿主在定形后追加的失败/结算后缀不再剥离；**宿主路由/配置告警 `warnPrefix` 是前缀例外**（不属模型流水，T50-7 折入断言） | 签发不能受剥离影响；prior 只要结论面；宿主后缀不是模型流水 | 先剥离再解析（可能切掉批准码/VERDICT） |
| **D7** | 设计 round1 在文档清单之后、Instructions 之前插入 `## Conversation Background (recent turns)`（既有 `extractConversationBackground(history)`，最近 3 轮）与 `## Review Criteria (project)`（`criteriaDoc` 存在时 `loadAdvisorMd`；缺失时用**设计向缺省判据**，不回落到代码向 `DEFAULT_CRITERIA`；**legacy `.thincoder/advisor.md` 只对 code 面探测，design 面跳过**） | 复用既有提取/加载，不新增存储；避免“设计评审请审代码”的自相矛盾；避免 legacy 代码向判据污染设计评审 | 新写一套背景提取；缺失时沿用代码向缺省（评审员被误导） |
| **D8** | design 分支删 `scope (appropriate?)`；`Do NOT run git diff or look for code changes` 改为「不要跑 git diff；这是设计评审，只读清单文档与上方判据」。**D-6（后续）**：同一句也住在 `lib/prompts/advisor-design.md` 的 Important 段与 `lib/prompts/verdict-contract.md` §③ 的 design 快照里，同批订正；`test/prompt-contract.test.mjs` 的 design 判定块指纹随之可见更新（N-7 允许的既有断言订正，判定字面零改）。**系统提示 `advisor-design.md:14` 的 Scope 维度保留**：消息面的 `scope (appropriate?)` 是“只审清单”的误导项；系统面的 Scope 是设计评审的正当维度，两者不是同一句，保留并在此登记理由 | 上游 P1-4；消除「只读清单」与「读判据」的自相矛盾 | 保留原文（评审员被禁止读判据）；连系统 Scope 维度一起删（丢失正当维度） |
| **D9** | F41 改写 `advisor-round1.md` 需求契合段：三来源盘点、可见未做到=🔴、全盘过无可见=🟡 可见性缺口、优先最早原话、转述≠原话；本仓无批档，来源① = 当前任务书/设计档授权行 | 上游 F41 定案 + 本仓事实映射；不引入第二套判据 | 只加一句「注意期望」（退回尽力而为） |
| **D10** | 新增 `test/advisor-review-fixes.test.mjs` **22 腿**；登记 test-lifecycle + T-E19；不改既有断言（除已登记订正项） | 四条各有正常/边界/负控；可变异自证 | 塞进既有档（计数与归属混乱） |

---

## §4 数据合同

### 4.1 `codeReviewScopeKey(paths, documents, cwd, platform = process.platform)`

- 入参：`paths` 可空数组；`documents` 可空数组；`cwd` 绝对基座。
- 归一：`Array.isArray` 守卫 → 非空字符串 trim → `path.resolve(cwd, p)` → 分隔符 `/` → 剥尾 `/` → `platform === "win32"` 时 `toLowerCase` → 去重 → 排序。`platform` 可注入（测试传 `"win32"` 强制折叠；默认 `process.platform`）。
- 序列化：`paths.join("\n") + "\n--\n" + documents.join("\n")`；两边都空 ⇒ `null`。
- 调用方：代码轨 `documents` 取 `opts.documents`（与消息面同一实参）；只传显式 `opts.paths`；回退面不入键；**显式 `paths: []` 与未传同义**（均走回退面）；回退且无 documents ⇒ 键 = `<implicit>`（常量）。
- 存储：`state.lastCodeScopeKey = sha256Hex(scopeKey)`（string|null），随会话状态视图落盘；会话镜像只存哈希，不存原始路径（AC-20）；`<implicit>` 也哈希。

### 4.2 `stripProcessNarration(text)`

- 输入：模型报告原文；输出：剥离后的文本。
- 行扫描；围栏（三个反引号）内的行不参与锚定；块首 = 第 0 行或上一行 trim 为空。
- 锚点（块首）：`^\s*\|`（表头）· `^\s*(?:\*\*)?VERDICT\s*:`（判词）。宿主失败文本以 `Advisor:` 开头 ⇒ completed=false，不进剥离（不设第三个锚点）。
- 命中第 i 行且 i>0 ⇒ `lines.slice(i).join("\n").trimEnd()`；i=0 或无锚点 ⇒ 原文。
- 只剥模型原文一次；结算/失败后缀在 finalize 之后追加，不再过剥离。
- `finalize` 的 `looksLikeReview` 启发式读 **raw 原文**（不是剥离后的文本）：剥离只影响**存什么**
  （prior 仍是结论面），不影响**是否存**——长叙述 + 无表格 + 仅 `VERDICT:` 行的评审不得因剥离后
  变短而丢掉 prior（否则轮次照增而 prior 丢失，下轮 `hasPrior=false` 清零轮次、收敛链断裂）。
  机检：T50-11 折入腿（2026-12-05 代码评审核对 #1）。

### 4.3 设计 round1 消息

在 `## Documents to Review`（或无文档提示）之后追加：

- `## Conversation Background (recent turns)` + `extractConversationBackground(history)`（非空才加）。
- `## Review Criteria (project)` + `loadAdvisorMd(cwd, criteriaDoc, DESIGN_DEFAULT_CRITERIA, { allowLegacy: false })`；`criteriaDoc` 缺失时用设计向缺省判据（不是代码向 `DEFAULT_CRITERIA`），legacy `.thincoder/advisor.md` 不参与 design 面。
- 不新增 requirement-fit 附加判据；设计分支只补背景 + 判据（US-3 最小面）。
- 删除检查项里的 `scope (appropriate?)`；`Do NOT run git diff` 句改为只禁 git diff，允许读文档/判据。

---

## §5 流程与状态

**代码评审**：请求 → `reviewType` → 范围键（显式 paths ∪ documents；回退面 sentinel）→ 与 `lastCodeScopeKey` 比 → 变则重置/写键/落盘，不变则续跑 → 路由/轮次/prior → 生成消息 → 运行。

**设计评审**：请求 → `designDocKey` → 既有链键比较（不变）→ 消息补背景/判据 → 运行。

**报告定形**：`runAdvisorToolLoop` 返回原文 → `finalize`：raw 解析 VERDICT/批准码/阻塞行 → `stripProcessNarration` → `appendCitationReport` → prior/返回 → 宿主追加结算/失败后缀。

**宿主后缀（剥离之后追加，不进 strip、不进 prior）**：changeCheck/`denied_actions` 告警、ABORTED `"Advisor: interrupted."` + 死亡溯源、批准码/令牌文案、结算/失败后缀。各后缀的位置在 finalize 返回前、`appendCitationReport` 之后；T50-12 用这批真实后缀。

**宿主前缀例外**：路由/配置告警 `warnPrefix` 是 finalize 返回前的**前缀**拼接（有告警时报告以 `⚠️` 开头），不属模型流水，剥离只作用模型正文；T50-7 补折入断言（有告警时正文仍以结论面开头）。

**范围键状态**：`lastReviewType` / `lastDesignDocKey` / `lastCodeScopeKey` / `advisorRound` / `lastAdvisorOutput` / `advisorGeneration`；类型切换与任一链键变化合并为单一 `needReset`，各动作只执行一次并落盘。

---

## §6 边界与失败

- 显式 `paths` 传字符串/非数组 ⇒ 键函数 `Array.isArray` 守卫，退化为 `null`（再走 sentinel），不抛 TypeError。
- 相对/绝对/顺序/重复/尾分隔符/win32 大小写 ⇒ 同键；空数组 ⇒ 空。
- 无显式范围、回退面 `_touchedFiles` 变化 ⇒ 仍 `<implicit>` 同实例（收敛不丢）；显式范围与回退面不共实例。
- 设计轨无 `lastCodeScopeKey` 写点；切回 code 时若范围键变化照常重置。
- 旧状态无 `lastCodeScopeKey` 但有 prior ⇒ 首次迁移重置一次；仅 `lastReviewType === "code"` 触发；本次请求若会被收敛上限拒绝则不迁移（D4）。
- **macOS 边界**：范围键大小写折叠只在 win32 生效；macOS 默认 APFS 大小写不敏感，同一文件两种写法可能开两个实例（登记边界，本批不修）。
- 剥离：无锚点/锚点在首行/整篇围栏内 ⇒ 原样；缩进结论表可锚；**叙述末句后紧贴结论表（无空行）不剥离**（块首判据的 fail-open，T50-7 覆盖有/无空行两种）；批准码若在锚点之前会被剥离，但签发早已在 raw 上完成，宿主 token 文案随后追加。
- **被拒的发起一律零变更**（2026-12-05 代码评审核对 #2）：无范围、路由/配置失败、三振、
  非法文档这些纯拒绝路径必须在任何重置/键写/落盘**之前**返回——尤其不能因为一次空实参 code 调用
  以 `<implicit>` 键「换范围」就把在途链的 round/prior/代际清掉再拒绝。路由解析因此前移到重置之前
  （组键 = 本次若被接受会用的轮次）。**唯一例外 = cap 拒绝**（D4 既有语义：键照写、迁移不触发，
  故 cap 分支仍在重置/键写之后）。机检：T50-6 折入腿。
- 设计评审 `documents` 空/非法仍走既有拒绝（本批不改）。
- 背景为空 ⇒ 不加该段（不输出空标题）；判据档缺失 ⇒ 沿用同一 `loadAdvisorMd` 降级机制（响亮句不变；legacy 链**只在 code 面**不变——design 面按 D7 跳过，见 §4.3），但缺省判据**按面切换**：design ⇒ `DESIGN_DEFAULT_CRITERIA`（设计向），code ⇒ `DEFAULT_CRITERIA`（逐字节不变）。
- 既有 4 条 CRLF 失败与本批无关，不动。

---

## §7 测试矩阵

| ID | 层 | 场景 | 断言 | 变异自证 |
|---|---|---|---|---|
| T50-1 | unit | 同范围代码评审两连发 | 同实例、round 2、prior 注入；D-5：落盘为 `sha256Hex(scopeKey)`（镜像零原始路径）且写→读往返后仍匹配 | 去掉键比较 / 改回存原始键 ⇒ 红 |
| T50-2 | unit | 换范围 | round 1、prior 空 | 去掉键比较 ⇒ 红 |
| T50-3 | unit | 写法差异（相对/绝对、顺序、重复、尾分隔符、大小写） | 同键 | 去归一化 ⇒ 红 |
| T50-4 | unit | 回退面与显式面 | 回退面共用 `<implicit>`（落盘为 sha256，哨兵原文不入镜像）；显式不共；显式 `paths: []` 与未传同义 | 回退入键 ⇒ 红 |
| T50-5 | unit | 设计评审 | 仍按 `designDocKey`；不加 code 键 | 改设计轨 ⇒ 红 |
| T50-6 | unit | 类型切换 code ↔ design | 重置轮次/prior/键（code 键落盘为 sha256）；被拒的空/路由失败调用零变更（修复 #2 折入） | 去掉类型切换 ⇒ 红 |
| T50-7 | unit | 叙述 + 工具行 + 结论表（有空行 / 无空行紧贴两种） | 剥离后首非空白为 `|`（无空行紧贴按 fail-open 原样） | 去掉剥离 ⇒ 红 |
| T50-8 | unit | 结论表 + VERDICT + 批准码 | 表行/VERDICT/批准码逐字保留 | 切太早 ⇒ 红 |
| T50-9 | unit | 无锚点 / 锚点在首行 / 首行 `Advisor:` | 原样返回（completed=false 不进剥离） | 无锚点也切 ⇒ 红 |
| T50-10 | unit | 围栏内表行 | 不参与锚定 | 围栏不跳 ⇒ 红 |
| T50-11 | unit | raw 解析 + prior 存结论面 | 签发/撤销读 raw；prior 不含叙述；长叙述 + 无表格 + VERDICT 仍存 prior（修复 #1 折入） | 先剥后解析 ⇒ 红 |
| T50-12 | unit | 宿主失败/结算后缀 | 后缀在剥离后追加、不再被剥 | 后缀先于剥离 ⇒ 红 |
| T50-13 | unit | design 消息背景 | 含最近 3 轮段 | 删背景 ⇒ 红 |
| T50-14 | unit | design 消息判据 | 含 `## Review Criteria (project)` 与 `criteriaDoc` 内容；legacy `.thincoder/advisor.md` 不参与 | 删判据/legacy 注入 ⇒ 红 |
| T50-15a | unit | design 消息措辞：删 scope (appropriate?) | 检查项不含该词 | 保留 ⇒ 红 |
| T50-15b | unit | design 消息 + 两处系统提示词的 git diff 句 | 只禁 git diff，允许读文档/判据（消息面与系统面一致） | 改回旧句 ⇒ 红 |
| T50-16 | prompt | F41 三来源 | 提示词含三来源与顺序 | 删来源 ⇒ 红 |
| T50-17a | prompt | F41 可见未做到 | 判为 🔴 并要证据 | 退回尽力而为 ⇒ 红 |
| T50-17b | prompt | F41 全盘过无可见 | 报 🟡 可见性缺口并点名来源 | 静默放行 ⇒ 红 |
| T50-18 | prompt | 原话优先 | 含「最早原话 / 转述不是原话 / 原话未见」 | 删句 ⇒ 红 |
| T50-19 | integration | 默认零变化 | 既有 advisor/design/code 测试除已登记订正项（design round1 新段、scope (appropriate?)、git diff 句）与计数外全绿 | 改默认 ⇒ 红 |
| T50-20 | meta | 登记与计数 | test-lifecycle/T-E19/README 与实测一致 | 漏登记 ⇒ 红 |

---

## §8 防偏离对照

| 不变量 | 机检锁定 | 变异自证 |
|---|---|---|
| 同范围续跑、换范围新实例 | T50-1/T50-2 | 去掉键 ⇒ 红 |
| 写法不误建 | T50-3 | 去归一化 ⇒ 红 |
| 回退面不丢收敛 | T50-4 | 回退入键 ⇒ 红 |
| 设计轨零变 | T50-5 | 改设计轨 ⇒ 红 |
| 报告结论面优先、不丢结论 | T50-7/T50-8/T50-9 | 去剥离/切太早 ⇒ 红 |
| 签发读 raw | T50-11 | 先剥后解析 ⇒ 红 |
| 设计消息有背景/判据 | T50-13/T50-14 | 删段 ⇒ 红 |
| F41 不静默放行 | T50-17a/T50-17b | 退回尽力而为 ⇒ 红 |
| 默认零变化 | T50-19 | 改默认 ⇒ 红 |
| 登记与计数 | T50-20 | 漏登记 ⇒ 红 |

---

## §9 受影响文件

| 档 | 改动 |
|---|---|
| `lib/advisor.mjs` | `codeReviewScopeKey`、`lastCodeScopeKey` 状态/视图、重置谓词、`stripProcessNarration`、`finalize` 接线 |
| `lib/state.mjs` | `restoreSessionState` 恢复 `lastCodeScopeKey`；视图条件字段在 `lib/advisor.mjs` 的 `sessionStateViewWithGeneration`（同 `lastDesignDocKey`） |
| `lib/session-store.mjs` | 持久化白名单/条件键；只存哈希（D-1/D-5） |
| `lib/advisor-msgs.mjs` | design round1 背景/判据；删 `scope (appropriate?)`；git diff 措辞 |
| `lib/prompts/advisor-round1.md` | F41 需求契合段 |
| `test/advisor-review-fixes.test.mjs`（新） | T50-1…T50-20 |
| `lib/prompts/advisor-design.md` | D-6（后续）：Important 段 git diff 句只禁 git diff |
| `lib/prompts/verdict-contract.md` | D-6（后续）：§③ design 快照随同句订正（双向锁组件①） |
| `test/prompt-contract.test.mjs` | D-6（后续）：design 判定块指纹 `BLOCK_SHA256` 同批可见更新（N-7 订正，不删腿） |
| `test/path-kind.test.mjs` | T-PK11 既有断言同批订正（design round1 也消费 loadAdvisorMd；N-7 授权） |
| `test/codex-runner.test.mjs` | R2 D-10 夹具随「被拒发起零变更」改写（合法路由 + 失败 stream；断言不变） |
| `docs/test-lifecycle.md` | 新档登记与用例数 |
| `test/guard-e.test.mjs` | T-E19 登记 |
| `docs/README.md` | 批 50 两档登记 |
| `CHANGELOG.md` | 发版时同步（本批不预写状态句） |
| 本档 + 需求档 | 设计/需求 |

---

## §10 验收标准（AC）

- **AC-1**：同范围代码评审续跑（round 2、prior 注入）；换范围新实例（round 1、prior 空）。机检：T50-1/T50-2。
- **AC-2**：写法差异同键；回退面共用 `<implicit>` 且与显式面区分。机检：T50-3/T50-4。
- **AC-3**：设计评审仍按 `designDocKey`；类型切换照旧重置。机检：T50-5/T50-6。
- **AC-4**：报告剥离后首非空白属于结论面；结论表/VERDICT/批准码不丢。机检：T50-7/T50-8。
- **AC-5**：无锚点/锚点在首行/围栏内原样；签发判定读 raw；prior 存结论面。机检：T50-9/T50-10/T50-11。
- **AC-6**：宿主后缀在剥离后追加，不再被剥。机检：T50-12。
- **AC-7**：design round1 含背景与判据；无 `scope (appropriate?)`；git diff 措辞只禁 git diff。机检：T50-13/T50-14/T50-15a/T50-15b。
- **AC-8**：F41 三来源/🔴/🟡/原话优先四条在提示词。机检：T50-16/T50-17a/T50-17b/T50-18。
- **AC-9**：既有默认行为零变化（除登记计数）。机检：T50-19。
- **AC-10**：新档登记、计数实测同步。机检：T50-20。

---

## §11 风险登记

| 编号 | 风险 | 处理 |
|---|---|---|
| **R-50-1** | 剥离切太狠（批准码/VERDICT 被切） | 闭集锚点 + i=0/无锚点 fail-open；raw 先解析；T50-8/T50-9 |
| **R-50-2** | 范围键写法差异误建实例 | 归一化（分隔符/尾/大小写/排序/去重）；T50-3 |
| **R-50-3** | 回退面入键导致修复轮永远新实例 | 显式/回退分离 + `<implicit>`；T50-4 |
| **R-50-4** | F41 让评审变吵/误报 🔴 | 保留证据纪律；可见性缺口只 🟡；T50-17a/T50-17b |
| **R-50-5** | 新档登记/计数漏 | T50-20 + 实施实测 |

---

## §12 实施顺序（stages）

1. **S1 范围键**：`codeReviewScopeKey` + 状态字段/视图 + 重置谓词 + 落盘；T50-1…T50-6。
2. **S2 报告定形**：`stripProcessNarration` + `finalize` 接线（raw 解析、prior、宿主后缀）；T50-7…T50-12。
3. **S3 设计消息 + F41 + 收口**：`advisor-msgs.mjs` 背景/判据/措辞；`advisor-round1.md` F41；T50-13…T50-20；**前置预检**：grep `test/` 的 `scope (appropriate?)` / `Do NOT run git diff` / design round1 消息形状，命中项列入受影响文件并允许同批订正；登记 test-lifecycle/T-E19/README/CHANGELOG。

每阶段失败两次即停，报告现场（沿用 eng_coder 纪律）。

---

## §13 与既有文档的关系

- 需求：[2026-12-05-advisor-review-fixes-requirements.md](2026-12-05-advisor-review-fixes-requirements.md)。
- 上游：`docs/batches/2026-12-01-advisor-code-scope.md` · `2026-11-25-advisor-report-narration-strip.md` · `2026-11-30-advisor-review-fixes.md` · `2026-11-30-advisor-expectation-firstclass.md`（上游仓 `G:\Code\thincoder`）。
- 既有批 49 设计：[2026-12-04-antigravity-runner-design.md](2026-12-04-antigravity-runner-design.md)（同会话，advisor 面先例）。
- 轮次/prior/令牌机制仍以 [2026-09-12-review-protocol-design.md](2026-09-12-review-protocol-design.md) 与 [2026-09-13-design-review-guard-design.md](2026-09-13-design-review-guard-design.md) 为准；本批只加范围键与报告定形。
- 批 34 的 advisor 落章消费者（[2026-10-14-anti-drift-design.md](2026-10-14-anti-drift-design.md) FR-2）仍读 raw 裁决；D6 的 raw-先解析即为该消费面提供保证。
- 测试台账：[test-lifecycle.md](test-lifecycle.md)。
