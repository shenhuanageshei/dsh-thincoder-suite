# 设计：goal_criteria 目标识别修复

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-12 · **批次**：批 60 · **状态**：待评审
- **需求档**：[2026-12-12-goal-criteria-requirements.md](./2026-12-12-goal-criteria-requirements.md)

## §一 背景

`goal_criteria set` 对**存在**的目标报「不存在」，导致判据无法绑定、目标无法完成（实测复现见需求档 §二）。

## §二 问题（现象 + 根因）

**根因（一行）**：`hasGoal` 把目标 id 传给一个「取当前目标」的接口。

- 现状：`lib/index.mjs:2449`（as-of v0.43.35）`return Boolean(ctx.get?.("goals")?.get?.(gid))`
- 正确用法见同档 `goalViewOf`：`lib/index.mjs:459-467` `goals.get(agent) ?? goals.get()`（**不带 id**）
- 连带影响：`lib/anti-drift.mjs` 的 `setCriteria({ hostHasGoal })` 依赖它 ⇒ 判据永远绑不上 ⇒ `goal_verify` 无合法 proofRef ⇒ `update_goal(complete)` 永被拒。

## §三 目标与非目标

**目标**：当前目标能被识别；三种拒写情形文案可分；服务缺席仍 fail-closed。
**非目标**：按 id 查任意历史目标（平台不支持）；改 store 语义；硬依赖 goals 服务。

## §四 决策与理由

**D1 — 判定改为「取当前目标 + id 字符串比对」**

- 做法：`resolveCurrentGoal(agent)` ⇒ `{ok:true, id} | {ok:false, why}`；`hostHasGoal(gid)` = `resolveCurrentGoal(agent).id === gid`。
- 为什么：与 `goalViewOf` 同源（已验证可用的读法），不猜平台 API。
- 否决：**B1 再试 `goals.get({id})` 等未知形状**（赌接口，失败面不可控）；**B2 直接放开校验**（会铸出指向不存在目标的绑定，破坏 fail-closed）。

**D2 — 三种拒写情形分别成文（N-3）**

| 情形 | 判据 | 文案 |
|---|---|---|
| 服务读不到 | `ctx.get("goals")` 抛错 / 无 `get` | `goal_criteria 拒写：宿主 goal 服务不可用（fail-closed，未铸绑定）` |
| 无当前目标 | `get()` 返回 null/非对象 | `goal_criteria 拒写：当前会话没有活跃目标；先用 create_goal 建目标，或省略 goal_id 写入待绑槽` |
| 非当前目标 | 当前目标 id ≠ 传入 id | `goal_criteria 拒写：只支持绑定当前目标（当前目标 = <cur>；传入 = <gid>）` |

## §五 方案（FR-x）

**US-4 的落点（评审 🟡#1）**：看板「欠账：目标缺判据」读的就是同一个 criteria store（`goal_criteria` 绑成功即消失）⇒ **无需改看板代码**，由 FR-1 派生；AG-48 通过即视为 US-4 满足。

| FR | 内容 | 验收 |
|---|---|---|
| **FR-1** | `resolveCurrentGoal(agent)` + `hostHasGoal(gid)` 重写（D1） | AG-48 |
| **FR-2** | 三种拒写文案（D2），`setCriteria` 的拒绝理由透传 | AG-49 / AG-50 |

## §六 机制伪代码

```js
/** @post 不抛；服务缺席/形状未知 ⇒ {ok:false, why} */
function resolveCurrentGoal(agent) {
  let goals
  try { goals = ctx.get?.("goals") } catch { return { ok: false, why: "service-error" } }
  if (!goals || typeof goals.get !== "function") return { ok: false, why: "service-missing" }
  let g
  try { g = goals.get(agent) ?? goals.get() } catch { return { ok: false, why: "service-error" } }
  if (!g || typeof g !== "object") return { ok: false, why: "no-goal" }
  const id = g.id ?? g.goalId ?? null
  if (!id) return { ok: false, why: "shape" }
  return { ok: true, id: String(id) }
}
```

**`agent` 来源（评审 🔵#4）**：与 `goalViewOf` 同款 —— 调用点传 `exec?.agent`（`lib/index.mjs` 的 `goal_criteria` handler 已持有 `agent`），不在 helper 内重新取。

| 函数 | 前置 | 后置 |
|---|---|---|
| `resolveCurrentGoal` | 任意 agent | 恒返回对象；不抛 |
| `hostHasGoal(gid)` | gid 非空字符串 | 仅当当前目标 id 严格相等才 `true` |

## §七 状态与 schema

无新增持久化字段（只改判定来源）。`criteria` store 形状不变。

## §八 防偏离

| 锚 | 断言 | 变异（必须变红） |
|---|---|---|
| **AG-48** | 假 goals 服务返回 `{id:"g-1"}` + `set goal_id="g-1"` ⇒ **绑定成功** | 回到传 id 给 `get` ⇒ 红 |
| **AG-49** | 当前目标 `g-1`、传入 `g-2` ⇒ 拒绝且文案含「只支持绑定当前目标」+ 两个 id | 文案回「不存在」⇒ 红 |
| **AG-50** | goals 服务缺席 ⇒ 拒写、store 零写入、文案含「服务不可用」 | 服务缺席时放行 ⇒ 红 |
| **AG-51** | 无活跃目标（`get()` 返回 null）⇒ 拒写、文案含「没有活跃目标」 | 当成服务缺席或放行 ⇒ 红 |
| **AG-52** | 目标对象缺 `id` 字段 ⇒ 拒写、文案含「形状异常」 | 当成不存在 ⇒ 红（三情形须可分） |
| **AG-53** | `goals.get(agent)` 抛错 ⇒ 同 AG-50（服务不可用），不抛给调用方 | 异常外泄 ⇒ 红 |

## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| 形状缺 id | 拒写，文案含「形状异常」 |
| `get(agent)` 抛错 | 同服务不可用 |
| 判据已存在且目标匹配 | 允许覆盖（既有语义） |

## §十 图示

```mermaid
flowchart TD
  A["goal_criteria set(goal_id)"] --> B["resolveCurrentGoal"]
  B -- 服务不可用 --> C["拒写：服务不可用"]
  B -- 无当前目标 --> D["拒写：先建目标"]
  B -- 有当前目标 --> E{"id 相等?"}
  E -- 是 --> F["绑定成功"]
  E -- 否 --> G["拒写：只支持当前目标"]
```

## §十一 受影响文件

| 文件 | 改什么 |
|---|---|
| `lib/index.mjs` | `resolveCurrentGoal` + `hostHasGoal` 重写；三种文案 |
| `lib/anti-drift.mjs` | 拒写理由透传（如需） |
| `test/anti-drift.test.mjs` | AG-48…AG-50 |
| `CHANGELOG.md` | 修复说明 |

## §十二 实施顺序与验收

1. FR-1 + AG-48；2. FR-2 + AG-49…AG-53；3. 定向验收（**不跑全量**）。

> **关于「不跑全量」的裁定理由（评审 🟡#3）**：用户 2026-12-12 明令「不允许跑全量 test 和可能导致本机 OOM 的测试」——本批遵守，并在交付报告里如实声明「未跑全量」。代价是跨档回归只有定向覆盖；由收口批按用户指示另行决定。


```bash
node --test test/anti-drift.test.mjs test/tasks.test.mjs
node --test test/doc-hygiene.test.mjs test/test-lifecycle.test.mjs
```