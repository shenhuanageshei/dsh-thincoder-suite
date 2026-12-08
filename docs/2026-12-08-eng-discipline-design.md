# 设计：工程模式自动建单 + 派发硬闸 + 会诊工作区变更检测

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-08（第 3 稿；按设计评审第 1、2 轮修订）
- **状态**：**第 3 轮设计评审 PASS · 已实施**（批 50 · `v0.43.25`；实施期落档与偏差见 §十三）
- **评审第 2 轮 #12（会诊取证）**：**不适用** —— 方法论已于 2026-12-08 由用户裁定**取消「每批先会诊」为必经步骤**（`METHODOLOGY.md:94`，提交 `856d0f4`），会诊不再要求、亦不要求留痕豁免
- **批次**：批 50
- **需求档**：[2026-12-08-eng-discipline-requirements.md](./2026-12-08-eng-discipline-requirements.md)

## §一 背景

工程模式的「纪律」目前靠**提示词 + 告警**维持，缺两样东西：**自动建单**（看板会空）与**硬闸**（告警挡不住派发）；
另外会诊子会话能写工作树却**无人知晓**（本轮另一会话实测：需求档被 190→339 行重写）。

## §二 问题（现象 + 根因）

**2.1 看板为空**：全仓 grep `task_add` 只出现在工具注册处（`lib/index.mjs:2505`），**没有任何代码建单**。
工程模式做了三件事：渲染防漂移区、派发前打告警（`lib/planning-card.mjs:49`）、以及既有的写闸/令牌门 —— **但没有一件会往台账里写条目**。

**2.2 告警不是闸**：`PLANNING_GATE_WARNING` 只是字符串，`eng_coder` 的 execute 未消费它做拒绝。

**2.3 会诊会写工作树**：本部署 `danger-full-access`；Agent Preset 只遮蔽**自己贡献的那一层**
（平台语义：作用域注册只遮蔽全局），宿主全局注册的 `write`/`edit` 不受约束。

## §三 目标与非目标

**目标**：进入模式即有据可依（自动建单）、无据不可派发（硬闸）、副作用可见（变更检测）。
**非目标**：让子会话真正只读（属上游能力）；不改五态机；不自动补 check。

## §四 决策与理由

**D1 — 自动建单只建「一条骨架」，状态固定 `待办`，不猜内容**

- 做法：`eng enter` 时若**本会话**无「在做」条目，建一条：
  `title=工程模式批次（自动）`、`check=ENG_PLACEHOLDER_CHECK`（固定常量）、`kind=work`、`priority=0`、**`status=待办`**。
- **不直接建成「在做」**：五态机要求 `待办 → 已接手 → 在做` 的合法迁移，跳过它等于绕过台账闸；且「在做」正是硬闸判据 —— 
  自动置为在做会让**任何一次进入模式都自动放行派发**，把闸变成摆设。
- 为什么占位 check 可以接受：由 D2 的硬闸兜住（占位 = 派不出去），不会变成假证据。
- 否决：**B1 解析设计档表格自动建 N 条**（格式一变就崩，且此时还没设计档）；**B2 从会话标题猜任务名**；
  **B6 直接建「在做」**（理由见上）。

**D2 — 硬闸：仅在工程模式开启时，要求「在做 + check 非空且非占位」**

- 作用域：**只在 `engineering === true` 时生效**；工程模式关闭 ⇒ **不拦**（否则会误伤标准模式的 `eng_coder` 用法，与 D-? 的既有语义冲突）。
- 判据两条，**缺一即拒**：① 本会话存在「在做」条目；② 该条 `check` 非空且 ≠ `ENG_PLACEHOLDER_CHECK`。
- 失败方向：**拒发 = 零子代理、零 token 消耗**；返回文本给出可执行指引（`task_add` / `task_update` / `task_done to=已接手→在做`）。
- 多条「在做」时：**任一**该条 `check` 写实即放行（评审 #13：按「最近更新」单条判定会误拒）；全不可用时返回文本点名「本会话 N 条在做」。
- 否决：**B3 只挡「没有任务」不挡「占位 check」**（占位 = 假证据）；**B7 在标准模式也拦**（越界）。

**D3 — 变更检测：双读数（新增文件集 + 已脏文件再变），不用全树 mtime**

- 做法：会诊开始记 `git status --porcelain` 的**文件集合 + 每个已脏文件的 mtime/size**；结束时再记一次；
  digest 分两段报：**新增变化文件**（`after \\ before`，最多列 5 个）与 **会诊前已脏但再次变化的文件**（mtime/size 变了，最多列 5 个）。
- 为什么不能只做集合差（评审 #11）：会诊前 ` M`、会诊中再改仍是 ` M` ⇒ 集合差**看不见**；删除已脏文件同理。
- 时点：`before` = `consult_start` 派发**之前**；`after` = **settle 之前**（digest 组装前）。
- **所有 settle 路径都写该段**（正常完成 / 部分失败 / 超时 / `consult_stop` 墓碑），因为它记录的是**副作用**，与结果成功与否无关。
- 失败分类（评审 #7 残留）：`git` 不可用 / 非仓库 ⇒ 「无法检测（非 git 工作区）」；`git` **报错**（锁、超时）⇒ 「检测失败（原因）」；两者都**不失败**，但文案不同。
- 盲区如实写（评审 #7/#8 残留）：`.gitignore` 忽略的路径、以及批 49 的**隔离副本内**的写入，本机制**检测不到** —— digest 该段末尾固定附一句「检测范围：本工作区 git 可见变更」。
- 否决：**B4 mtime 全树扫描**（大仓慢且噪声大）；**B5 只报 `git status` 全量**（归因错误）。

## §五 方案（FR-x）

| FR | 内容 | 验收 |
|---|---|---|
| **FR-1** | `eng enter` 自动建骨架（幂等 · 状态 `待办`） | AG-9 |
| **FR-2** | `eng_coder` 派发硬闸（仅工程模式） | AG-10 |
| **FR-3** | 会诊工作区变更检测（双读数 · 全 settle 路径） | AG-11 / AG-11b |

## §六 机制伪代码与接口

```js
/** D1：进入工程模式时建骨架。@pre 台账可写 @post 至多建 1 条；已有在做则不建 */
function ensureEngTask(deps) {
  const mine = deps.tasks.listBySession(deps.sid)              // (sid) => Task[]
  // ★ 评审第 2 轮 🔴：判据不能只看「在做」——骨架固定为「待办」，
  //   只看「在做」会让第二次 eng enter 再建一条（违反 N-1 幂等）。
  //   正确判据：本会话已存在**未完成的自动骨架**（或已有在做条目）⇒ 不建。
  const hasSkeleton = mine.some((t) => t.title === ENG_SKELETON_TITLE && t.status !== "完成")
  if (hasSkeleton || mine.some((t) => t.status === "在做")) return null
  return deps.tasks.add({ title: ENG_SKELETON_TITLE,
    check: ENG_PLACEHOLDER_CHECK, kind: "work", priority: 0 })  // status 由 task_add 置「待办」
}

/** D2：派发硬闸。@post null = 放行；否则返回拒绝文本（零子代理） */
function engDispatchGate(deps) {
  if (deps.engineering !== true) return null                  // 作用域：仅工程模式
  let mine
  try { mine = deps.tasks.listBySession(deps.sid) } catch (e) {
    // ★ 评审 #2 残留：读失败 ⇒ **fail-closed 拒发**（工程模式下无法证明有在做 ⇒ 不派）
    return "Error: 台账读取失败（" + (e?.message ?? e) + "）—— 工程模式下 fail-closed，不派发"
  }
  const doing = mine.filter((t) => t.status === "在做")
  // ★ 评审 #13：**任一**在做且 check 写实即放行（旧稿按「最近更新」会误拒）
  const ok = doing.some((t) => t.check && t.check.trim() !== "" && t.check !== ENG_PLACEHOLDER_CHECK)
  if (ok) return null
  if (doing.length === 0) return "Error: 没有「在做」的台账任务 —— 先 task_add 登记并写 check，再 task_done 已接手→在做"
  return "Error: 本会话 " + doing.length + " 条「在做」任务的 check 仍是占位/为空 —— 先 task_update 写实（怎么算完成）"
}

/** D3：双读数快照。@post {added:[], touched:[]} | null（非 git） */
async function snapshotWorkspace(runGit) {
  const out = await runGit(["status", "--porcelain=v1", "-z"])   // -z：避开 C 风格转义与空格歧义
  if (out === null) return null
  return parsePorcelainZ(out)   // => Map<path, {code, mtimeMs, size}>
}
```

**依赖接口（全部落在**既有**模块；本批**不新建**台账写路）**

| 接口 | 签名 | 后置 |
|---|---|---|
| `listBySession` | `(sid) => Task[]`（`lib/tasks.mjs` 新增读面） | 只含本会话；含 `status`/`check`/`updatedAt` |
| `add` | **必须走既有唯一写门** `applyTaskCreate(ws, input)`（`lib/tasks.mjs:486`） | 不得旁路 rev / 归属（`createdBy`）/ 凭据闸；`status` 恒为「待办」 |
| `ENG_PLACEHOLDER_CHECK` | `string` 常量 | 单一字面量，硬闸按**全等**判 |
| `parsePorcelainZ` | `(raw) => Map<path,{code,mtimeMs,size}>` | 改名取新路径；目录折叠项展开为文件 |

## §七 状态与 schema

- 无新增持久化字段；骨架复用既有五态机与 `check` 字段。
- 占位 check 用**固定常量**（全等比较），不靠字符串包含判用户输入。

## §八 防偏离

| 锚 | 断言 | 变异（必须变红） |
|---|---|---|
| **AG-9** | `eng enter` 后本会话恰 1 条且 `status=待办`；再进一次仍是 1 条 | 去掉幂等判断 ⇒ 红；把状态改「在做」⇒ 红 |
| **AG-9b** | 台账不可写（建单失败）⇒ `eng enter` **仍成功**、回执带 ⚠ 行、**不抛**、盘上零台账（§九 边界「台账不可写」） | 让失败抛出 / 阻断进入模式 ⇒ 红；不写告警行 ⇒ 红 |
| **AG-10** | 无在做 / check 为占位 / 工程模式关闭三种情形各自：拒绝或放行**符合 §四 D2**，且拒绝时**零子代理** | 去掉闸 ⇒ 红；把作用域扩到标准模式 ⇒ 红 |
| **AG-10b** | **多条「在做」**：任一 `check` 写实 ⇒ 放行；全为占位或空 ⇒ 拒绝且文案点名「N 条」 | 改回「按最近更新单条」判 ⇒ 红（误拒）；文案不点名条数 ⇒ 红 |
| **AG-11** | 会诊前脏工作区 + 会诊中新增改动 ⇒ digest 只报**新增**；会诊中**未改动** ⇒ **不出现该段** | 改成报全量 ⇒ 红；去掉「无变化不出现」⇒ 红 |
| **AG-11b** | 会诊前已脏文件在会诊中**再次变化** ⇒ digest 在「已脏再变」段点名 | 只做集合差 ⇒ 红 |
| **AG-11c** | 非 git 工作区 ⇒ digest 写「无法检测（非 git 工作区）」且**不失败** | 改成抛错 ⇒ 红 |
| **AG-12** | 骨架建单**走既有写门**：`applyTaskCreate` 被调用恰 1 次，且 `rev` 递增、`createdBy` = 本会话 | 旁路写 `tasks.json` ⇒ 红 |

## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| 台账不可写 | 自动建单失败 ⇒ **告警但不阻断进入模式** |
| 模式跨回合/重启恢复 | 骨架建单**只在进入动作时**执行一次；恢复路径（预载 `state.engineering`）**不重复建单**（幂等判据同时覆盖它） |
| 既有「在做」条目 | 不建骨架（D1 幂等，作用域 = 本会话） |
| 工程模式关闭 | 硬闸**不生效**（D2 作用域） |
| 多条「在做」 | **任一**写实即放行；全不可用 ⇒ 拒绝并在文本点名条数 |
| 非 git 工作区 | 变更检测写「无法检测」，不失败 |
| 会诊前工作区已脏 | 只报新增 + 已脏再变（D3 双读数） |
| 旧告警去向 | `PLANNING_GATE_WARNING` **保留**（标准模式仍需要它），工程模式下由硬闸短路在前 |

## §十 图示

```mermaid
flowchart TD
  A["eng enter"] --> B{"本会话已有未完成自动骨架 或 在做条目?"}
  B -- 是 --> C["不建（幂等）"]
  B -- 否 --> D["建骨架（status=待办 · check=占位）"]
  E["eng_coder 派发"] --> F{"工程模式开启?"}
  F -- 否 --> G["直接派发（标准模式）"]
  F -- 是 --> H{"在做 + check 写实?"}
  H -- 否 --> R["拒绝：零子代理 + 指引"]
  H -- 是 --> G
  I["consult_start"] --> J["快照 before（集合 + mtime/size）"]
  J --> K["会诊运行"]
  K --> L["快照 after，算新增与已脏再变"]
  L --> M["digest 写「新增 N 个 / 已脏再变 M 个」"]
```

## §十一 受影响文件

| 文件 | 改什么 |
|---|---|
| `lib/eng.mjs` | `ensureEngTask`（进入模式时调用） |
| `lib/index.mjs` | `eng` / `eng_coder` 两个 execute 的挂接；硬闸 |
| `lib/planning-card.mjs` | 占位 check 常量与文案（旧告警保留） |
| `lib/tasks.mjs` | 新增读面 `listBySession`；骨架建单复用既有 `applyTaskCreate`（**不新增写路径**） |
| `lib/tool-tasks.mjs` | 常量 `ENG_PLACEHOLDER_CHECK` 与文案（工具面） |
| `lib/consult.mjs` | 会诊前后双读数快照 + digest 两段 |
| `test/eng-discipline.test.mjs`（新） | AG-9…AG-12 落点；**落地即登记** |
| 既有告警断言测试 | `PLANNING_GATE_WARNING` 文案不变 ⇒ 断言无需改；若有测试断言「告警即派发」需同步补「工程模式下硬闸在先」 |
| 主代理提示词（`lib/prompts/*`） | 补一句「工程模式派发前必须先把在做任务的 check 写实」——**本批未改**（stage 写域不含该目录）：同一句指引由 `eng` / `eng_coder` 的工具描述承载（模型可见面），见 §十三 |
| `README.md` · `CHANGELOG.md` | 同步本批行为（自动建单 / 硬闸 / 变更检测） |

## §十二 实施顺序

1. FR-1 自动建单 + AG-9。
2. FR-2 硬闸 + AG-10。
3. FR-3 双读数变更检测 + AG-11 / AG-11b。
4. 回归：既有 **826**（as-of `v0.43.24` / 2026-12-08）全绿；本批交付实测 **838/838**（基线 826 + 新增 12 腿，落点 `test/eng-discipline.test.mjs`）。

## §十三 实施落档（交付期，据实登记）

- **落地读数**：全量 `node --test` 实测 **838/838**（基线 826 + 本批新增 12 腿，落点 `test/eng-discipline.test.mjs`）；`test/test-lifecycle.test.mjs`（台账双射 + 逐档计数等值）与 `test/doc-hygiene.test.mjs` 同批绿。台账登记见 [`test-lifecycle.md`](./test-lifecycle.md) §三 与 §七。
- **偏差一（提示词层未改）**：§十一 的「主代理提示词补一句」落在 `lib/prompts/*`，不在本批任何 stage 的写域 ⇒ **未改**。同一句指引改由 `eng` / `eng_coder` 的**工具描述**承载（模型可见面同一层，且描述面与实现一致）。后续若要在提示词层加固，另开一行改一档即可。
- **偏差二（读面签名与字段）**：台账按**工作区**落盘 ⇒ `listBySession(ws, sid)` 是两参；§六 伪代码的 `listBySession(sid)` 由 `lib/eng.mjs` 的接线 helper 把 `ws` 闭进去（调用形等价）。§六 接口表写的 `updatedAt` 在台账 schema 中**不存在**，而 §七 明令「无新增持久化字段」⇒ 不伪造该字段；D2 用「任一在做写实」的全称判据，本就不需要排序时刻（见 §八 AG-10b）。
- **偏差三（preset 自动 enter 不建骨架）**：`lib/index.mjs` 的 preset 自动 enter 路径（`engineeringToggle(payload.agent, "enter")`）**不调用** `engEnterTaskNote`——该路径在会话启动时触发，性质等同 §九 的「恢复路径」，且其夹具以仓库自身为 cwd（会污染真实台账）。建单只发生在 `eng` 工具的 enter 动作上 ⇒ **US-1 的「进入模式即有骨架」在 preset 场景尚未兑现**，登记为后续候选（改法 = 该路径补一次调用 + 一条腿，在写域内可做）。
- **偏差四（D2 作用域的读法）**：§四 D2 的「工程模式关闭 ⇒ 不拦」只能读作「**本闸**不拦」——既有 `runEngCoder` 本就以 `Error: engineering mode is OFF` 拒绝标准模式调用。AG-10 的该腿断言的是**归因**（拒绝来自既有前置而非本闸），不是「标准模式能派发」。

**代码评审第 1 轮（PASS）后的偏差登记与处置**

| # | 级别 | 内容 | 处置 |
|---|---|---|---|
| 1 | 🟡 | 测试夹具 `makeWsAgent` 不返回 `home`，而调用点解构并使用它 ⇒ 「存储隔离到临时 home」实际靠进程级 `DSH_HOME=""` 兜底 | **已修**：补真实临时 `home` 并随 `finally` 清理；新档 12/12 复跑绿 |
| 2 | 🔵 | `settleFailureEnvelope`（settle 前 throw）不含工作区变更段 | **本批不修（已登记）**：D3 的枚举（正常/部分失败/超时/停）与该路径**字面一致**；异常面读数随 run 体崩溃丢失，属已知边界。若日后要覆盖，需在 envelope 的 try 内补一次快照 |
| 3 | 🔵 | AG-11c 用例注释与夹具事实不符（并非「不注入 execFile」） | **已修**：注释如实改口为「hasGitWorktree 先返回非 git ⇒ 注入的 execFile 不可达」 |
| 4 | 🔵 | §十一 未登记「硬闸谓词住 `lib/planning-card.mjs`」这一落点 | **已登记**：见本表；谓词与其他两面共用 `hasRealCheck` 判据 |
| 5 | 🔵 | 软门判据本批收紧（占位 check ⇒ 警告），而 N-5 要求非三条路径逐字不变 | **已登记**：行为等价性靠「占位常量是本批新引入的全等串、旧台账不可能命中」成立；已在 CHANGELOG 显式写明该耦合 |


**宿主独立变异复核（2026-12-08，父会话执行，非子代理自报）**

| 锚 | 变异手法 | 结果 |
|---|---|---|
| **AG-10** | 把 `lib/index.mjs:1745` 的 `engDispatchGate(...)` 调用改成 `null` | AG-10 两条腿（端到端 + 读面失败）**红**；还原后 12/12 绿 |
| **AG-11 / 11b / 11c** | 把 `lib/consult.mjs:217` 的变更段条件改成 `if (false)` | 三条腿**同时红**；还原后 12/12 绿 |
| **AG-9 / AG-12** | 去掉 `lib/eng.mjs:227` 的幂等主判据 | AG-9/AG-12 与 AG-9 接线腿**红**；还原后 12/12 绿 |

> 结论：本批三条核心锚**都能被变异打红**，不是恒真腿。

**CHANGELOG 声称 vs 代码实测（2026-12-08 父侧核对）**

| 声称 | 实测落点 | 判定 |
|---|---|---|
| 「进入工程模式 ⇒ 台账自动多一条骨架单」 | `lib/index.mjs:1664-1672`：`engineeringToggle` 后**仅在 `action==="enter"`** 调 `engEnterTaskNote(agent)` 并把返回文本追加到回执；helper 在 `lib/eng.mjs:257` | ✅ 成立（`exit` 与恢复路径不建单，与 §九 一致） |
| 「没写实 check ⇒ 派 eng_coder 直接被拒」 | `lib/index.mjs:1745` 的 `engDispatchGate(...)` 位于派发前 | ✅ 成立 |
| 「会诊期间工作区改动 ⇒ digest 点名」 | `lib/consult.mjs:217` 读取 `session.workspaceChange` 合成段 | ✅ 成立 |
| 「无变化不出现该段」 | 同上，条件为**非空字符串才 push** | ✅ 成立 |
| 计数 **838/838** | 交付期实测 838/838 | ✅ 成立 |

> 发现过程留痕：本轮第一次 grep 只搜 `ensureEngTask` 与 `engDispatchGate`，**误以为「自动建单没接线」**；实际接线点是 `engEnterTaskNote`（`lib/index.mjs:1671`）。**按名字搜不到 ≠ 不存在** —— 否定结论前必须换成「按行为搜」。
**硬闸谓词落点**：`lib/planning-card.mjs`（`hasRealCheck` + `engDispatchGate`），与软门、便签三面共用同一判据 —— 这是**刻意**的单一判据来源，常量本身住 `lib/tool-tasks.mjs`。
