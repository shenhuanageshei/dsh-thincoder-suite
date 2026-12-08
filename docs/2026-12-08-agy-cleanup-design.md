# 设计：agy 收口四项 + 会话失败信封补全

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-08
- **状态**：已通过设计评审（2026-12-09）；已交付实施，待 `v0.43.26` 发版
- **批次**：批 54（此前 `v0.43.24` 记作批 53、`v0.43.25` 记作批 50，**编号曾倒挂**；本批取 54 以避免继续倒挂，历史编号不回溯改）
- **需求档**：[2026-12-08-agy-cleanup-requirements.md](./2026-12-08-agy-cleanup-requirements.md)

## §一 背景

`v0.43.24` 与 `v0.43.25` 的代码评审各自留了「后续收口」的 🔵 项。它们**不影响正确性**，但都与本仓两条纪律直接冲突：
**「描述面与实现一致」**（历史注释说只读 plan，实际已不是）与 **「副作用必须是可见读数」**（副本删不掉、崩溃前的工作区变更都看不见）。

## §二 问题（现象 + 根因）

**2.1 副本销毁失败不可见**：`dispose` 分支只 `console.warn`（`lib/antigravity-adapter.mjs` 的隔离副本清理分支），结果信封没有任何字段记录 ⇒ 用户只看到「成功」。
根因：**清理副作用没有被建模进返回值**，它只被当成日志。

**2.2 只读入口两套配置输入**：入口读 `o.config`，内层 `makePreflight` 仍认 `o.globals`。同一份配置经不同调用形态可解析出不同值。
根因：D1「唯一解析入口」只统一了**函数**，没统一**入口契约**。

**2.3 settle 前抛错的信封缺变更段**：`settleFailureEnvelope`（`lib/consult.mjs`）只写失败文本；而成功面的变更段由 `lib/consult.mjs:217` 的 `session?.workspaceChange` 合成，失败面**到不了那里**。
根因：批 50 的 D3 枚举了 4 条 settle 路径，**漏了「settle 之前 run 体抛错」**这条。

**2.4 历史注释失真**：`lib/client.js` 与 adapter 的注释仍描述「advisor/consult 只读 plan」。
根因：批 53 改动行为面时，把注释列为「非行为面」推迟了 —— 而本仓纪律要求描述面与实现**同批**一致。

## §三 目标与非目标

**目标**：四处「看不见/说错」变成「看得见/说得对」。
**非目标**：不改隔离语义；不改失败判据；不改历史档的史料叙述。

## §四 决策与理由

**D1 — 清理失败进 `diagnostics` 固定前段，不判失败**

- 做法：`dispose` 失败时在信封 diagnostics **前段**写入 `isolation=copy-destroy-failed（<原因>）`（与批 53 的 `isolation=skipped-link` 同一机制、同一位置）。
- 为什么：清理失败**不影响本次结果的有效性**（副本残留可被启动清扫兜住），但用户必须知情；放前段是为了不被诊断预算截断（批 53 已踩过这个坑）。
- 否决：**B1 判为任务失败**（把可恢复的清理问题升级成结果失败，代价过大）；**B2 只写日志**（现状，正是要修的）。

**D2 — 只读入口只认合并后的 config，`o.globals` 形态在只读路径上关闭**

- 做法：`runReadOnlyAntigravityTask` 只接受 `config`；若调用方同时传 `globals` ⇒ **忽略并告警**（不静默），与 N-2「行为契约不变」一致（此前也没有调用方依赖它）。
- 为什么：两套输入 = 两种结果，是最难排查的一类偏差（批 53 FR-0 实测过「advisor 读得到、consult 读不到」）。
- 否决：**B3 保留两套但写文档**（文档挡不住漂移）；**B4 改成只认 globals**（改动面更大且调用方已统一传 config）。

**D3 — 失败信封补变更段（只补读数，不改判据）**

- 做法（**与实现一致**：`lib/consult.mjs` 的 `failureWorkspaceChange(session)`，不新起子进程）：判据三条 —— ① `session.workspaceChange` 已写入且非空 ⇒ **原样复用**（与成功面同格式）；② 已写入 `null` ⇒ 那是「无变化」⇒ **不出段**；③ 未写入（崩溃早于双读数 / 无 before 快照）⇒ 如实写「无法检测」+ 检测范围说明。
- 为什么：批 50 的立论是「该段记录副作用，与成功与否无关」；崩溃正是最需要知道「刚刚动了什么」的时刻。
- 否决：**B5 用 `before` 快照直接 `git status` 现算**（崩溃路径最脆弱，正是要避免再起子进程的地方）——改用**已捕获的 before 与缓存读数**，取不到就如实写。

**D4 — 注释与实现同批改口**

- 做法：把描述「只读 plan」的现存注释改为「隔离副本 + 写模式（`isolation:\"none\"` 才回旧档）」；**历史档不改**。

## §五 方案（FR-x）

| FR | 内容 | 验收 |
|---|---|---|
| **FR-1** | 清理失败进诊断前段（D1） | AG-13 |
| **FR-2** | 只读入口配置源唯一（D2） | AG-14 |
| **FR-3** | 失败信封补变更段（D3） | AG-15 |
| **FR-4** | 注释改口（D4） | AG-16（静态扫：现存描述不再含「只读 plan」） |

## §六 机制伪代码

```js
/** D1：@post 清理失败只附加诊断，不改 ok/code */
try { await ws.dispose() } catch (e) {
  env.diagnostics = prefixEnvelopeDiagnostics(env.diagnostics, "isolation=copy-destroy-failed（" + brief(e) + "）")
}

/** D2：@pre config 已合并 @post globals 形态被忽略并告警 */
async function runReadOnlyAntigravityTask(o) {
  if (o.globals) console.warn("[thincoder-suite] 只读路径只认合并后的 config；o.globals 已忽略")
  const rt = resolveAntigravityRuntime(o.config ?? {}, o.override)   // o.override：行级覆盖（runner 里显式指定的 exe/model），可空
}

/** D3：失败信封补读数（实现名 = failureWorkspaceChange）@post 永不抛；null = 无变化不出段 */
function failureWorkspaceChange(session) {
  try {
    const recorded = session?.workspaceChange
    if (recorded === null) return null                     // ② 无变化 ⇒ 不出段
    if (typeof recorded === "string" && recorded !== "") return recorded   // ① 复用成功面同格式读数
    return "[workspace change] 无法检测（③ 崩溃早于双读数 / 无 before 快照）"
  } catch (e) { return "[workspace change] 无法检测（读数异常：" + String(e?.message ?? e) + "）" }
}
```

| 函数 | 前置 | 后置 |
|---|---|---|
| dispose 包装 | ws 已创建 | 失败**不抛**、只追加诊断 |
| `runReadOnlyAntigravityTask` | — | 仅 `o.config` 影响结果 |
| `settleFailureEnvelope` | 有/无 before 快照 | 永不抛；无读数时写「无法检测」 |

## §七 状态与 schema

无新增持久化字段；无新增配置键。新增的只有**诊断词**：`isolation=copy-destroy-failed`。

## §八 防偏离

| 锚 | 断言 | 变异（必须变红） |
|---|---|---|
| **AG-13** | 注入一个必失败的 dispose ⇒ 结果仍 `ok`，且 diagnostics 前段含 `copy-destroy-failed` | 只 `console.warn` ⇒ 红 |
| **AG-14** | 同一次调用分别传 `config` 与 `{config, globals}` ⇒ 解析出的 `executable` 相同 | 让 globals 覆盖 ⇒ 红 |
| **AG-15** | settle 前抛错 + 工作区有变化 ⇒ 失败信封含变更段；无变化 ⇒ 不含 | 删掉该段 ⇒ 红 |
| **AG-15b** | 崩溃路径**取不到 before 快照**（或非 git）⇒ 失败信封写「无法检测」且**永不抛** | 改成抛错或留空 ⇒ 红 |
| **AG-16** | 静态扫**与 US-4 同口径的表面**（`lib/**` 全扩展名 + `README.md`）：**现存行为描述**不含「只读 plan」；命中处须是带 as-of 的历史叙述 | 改回旧注释 ⇒ 红 |

## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| dispose 失败 | 附加诊断，任务仍成功（fail-open，清理尽力而为） |
| 只读路径传 `globals` | 忽略 + 告警（不静默） |
| 崩溃路径无 before 快照 | 变更段写「无法检测」 |
| 非 git 工作区 | 同上 |

## §十 图示

```mermaid
flowchart TD
  A["只读任务"] --> B["代理门"]
  B --> C["打开隔离副本"]
  C --> D["运行任务"]
  D --> E{"dispose 成功?"}
  E -- 是 --> F["返回结果"]
  E -- 否 --> G["诊断前段追加 copy-destroy-failed"] --> F
  H["run 体抛错"] --> I["settleFailureEnvelope"]
  I --> J["取工作区变更读数（不抛）"] --> K["失败正文 + 变更段"]
```

## §十一 受影响文件

| 文件 | 改什么 |
|---|---|
| `lib/antigravity-adapter.mjs` | dispose 包装进诊断；只读入口只认 config；历史注释改口 |
| `lib/consult.mjs` | `settleFailureEnvelope` 补变更段 |
| `lib/client.js` | 注释改口 |
| `test/agy-cleanup.test.mjs`（新） | AG-13…AG-16；**落地即登记** |

## §十一·补 落点实测（2026-12-08 预检，供实施直接对照）

| FR | 实测落点 | 现状 | 改法要点 |
|---|---|---|---|
| **FR-1** | `lib/antigravity-adapter.mjs:746-750`（`runReadOnlyAntigravityTask` 的 `finally`） | `const disposeErr = await ws.dispose()` 后只有 `console.warn`；`dispose()` 本身已返回「失败原因字符串 / null」（`:627-633`）⇒ **不需要改 dispose** | 把 `disposeErr` 提到 `try` 之外声明 → `finally` 里赋值 → 紧接 `:755-756` 的注解链按 **skipped → copy-destroy-failed → degraded** 顺序追加 |
| **FR-2** | `lib/antigravity-adapter.mjs:649` 起（只读唯一入口） | 调 `resolveAntigravityRuntime(o.config ?? {})`；未检查 `o.globals` | 入口处判 `o.globals` 存在 ⇒ `console.warn` 一条并忽略（**不静默**） |
| **FR-3** | `lib/consult.mjs:786` `settleFailureEnvelope(session, e, deps)`（调用点 `:1958`） | 只拼失败文本；`session.workspaceChange` 由成功面 settle 前双读数写入（`:217` 读取它拼 digest） | 优先复用 `session.workspaceChange`（若已写入）；为空则写「无法检测」；**不新起子进程** |
| **FR-4** | 实测命中：`lib/client.js` **1 处**；`lib/advisor.mjs` **3 处**（`:45` 带 as-of 的历史叙述、`:46` 记录批 53 变更、`:2737` 解释 argv 不再含该参数）；`README.md` **0 处** | 见左 | 只改**行为描述**那处；带 as-of 的历史叙述保留 |

> 预检结论：**四处落点全部真实存在**（不是上一批那种引用不存在模块的情形）；`dispose` 已具备返回失败原因的能力 ⇒ FR-1 只需在调用侧接住。

## §十二 实施顺序

1. FR-1 + AG-13 → 2. FR-2 + AG-14 → 3. FR-3 + AG-15 / AG-15b → 4. FR-4 + AG-16 → 5. 回归 **838**（as-of `v0.43.25` / 2026-12-08）全绿。