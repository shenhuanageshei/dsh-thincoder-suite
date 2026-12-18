# 2026-12-18 设计：终态会话目标不再当作活跃目标（t-52 / 0.43.47）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

- **日期**：2026-12-18
- **状态**：已实施（用户「确认」后修复）；发布 0.43.47，需用户决定重启 DSH 时机后真机生效
- **需求档**：[2026-12-18-terminal-goal-filter-requirements.md](2026-12-18-terminal-goal-filter-requirements.md)

## §0 三句话结论

1. 问题不是目标没结束，而是插件读目标时没看 `phase`：已完成的目标被当成活跃目标继续展示、继续算欠账。
2. 修法只在两个读取入口加终态过滤（`goalViewOf`、`resolveCurrentGoal`），展示、推回、判据绑定等下游自动一致。
3. 只过滤 `complete/completed/archived/cancelled/canceled`；`active/paused/blocked` 和无 phase 的旧夹具保持原行为，无 schema 改动。

## §1 背景与问题

- **真机实证（2026-12-18）**：v0.43.46 验收中实际创建宿主目标 `goal-fb7da0b6-e831-4a71-8549-512b82c8767a`，`goal_verify(passed)` 后调用 `update_goal(action:"complete")` 返回 `revision:2, phase:"complete", activation:"disarmed"`；`get_goal` 同样返回 `phase:"complete"`。
- 但同一会话随后系统注入仍显示该完成目标的 objective，并多出 `欠账：目标缺判据`；侧栏底部仍写『会话执行目标：真机验收：v0.43.46 会话目标自动关联工作台账目标』。
- **根因**：`lib/index.mjs` 的 `goalViewOf` 从宿主 `ctx.get("goals").get(agent)` 取到对象后只读 `id/objective`，不检查 `phase`；`resolveCurrentGoal` 同样只检查 id。`lib/index.mjs` 的 `driftStatusOf` 调 `goalViewOf` 喂侧栏/看板，注入与推回/开工接管也调 `goalViewOf`；`lib/anti-drift.mjs` 的 `outstandingDebts` 看到非空 goalId 且没有 bound 判据（update_goal complete 后 `clearCriteria` 已清）就产生 `criteriaMissing`。
- 历史背景：`docs/2026-12-05-thincoder-suite-backlog.md` 已记录过『当前 goal phase=complete 但看板仍显示目标缺判据』，本次为真机再次复现并正式修复。

## §2 目标与非目标

### 目标

- 终态目标从所有『活跃会话目标』读取面消失：注入、开工接管、回合推回、侧栏底部、看板防漂移区、`goal_criteria` 当前目标校验。
- 终态后不再出现该目标的 `criteriaMissing` 欠账；t-51 台账目标投影仍正常。

### 非目标

- 不改宿主 goal 服务/Timeline，也不尝试删除或修改宿主已完成目标。
- 不把 `paused`/`blocked` 当终态；不改变活跃目标判据门/完成门；不改 `goal-criteria.json`、`tasks.json` schema；不新增强制清理命令。

## §3 决策与理由

### D1 · 读面按终态 phase 过滤（选定）

- 终态集合：`complete | completed | archived | cancelled | canceled`（trim + lowercase 比对）；取值依次看 `g.phase ?? g.state?.phase ?? g.status`。
- 为什么：宿主服务对已完成目标仍返回该对象，这是平台事实；插件无权删除它，只能不把它识别为活跃目标。两个读取函数是既有所有下游的唯一入口，改这里最小且一致。
- 被否决：
  - **B1 在渲染层单独隐藏 objective/欠账**：`goal_criteria set`、推回、开工接管等仍会把完成目标当活跃目标；修标不修本。
  - **B2 过滤所有非 `active`（含 paused/blocked）**：会改变既有暂停/阻塞目标的展示与判据行为，超出 t-52 范围；没有用户裁定。
  - **B3 在 `update_goal complete` 后写某种本地『已结束』缓存**：重启/多实例/状态同步易漂移，且不如每次直读宿主 phase 可靠；不引入新状态。
  - **B4 要求宿主删除/清理完成目标**：跨仓改动、无法保证版本可用，且 Timeline 仍需展示完成历史。

### D2 · 缺 phase 按活跃兼容（旧夹具/旧宿主）

- 现有测试夹具与旧版宿主可能只有 `{id, objective}`；缺失/非字符串 phase 视为非终态，避免把旧宿主全部目标误判为无目标。

## §4 方案（FR-x）

- **FR-1** `lib/index.mjs` 新增内部 `TERMINAL_HOST_GOAL_PHASES` 与 `isTerminalHostGoal(g)`（不导出，纯函数）。
- **FR-2** `goalViewOf(ctx, agent)` 在读到对象后、取 id 前：终态立即返回 `null`；非终态保持原 `{id, objective}`。
- **FR-3** `resolveCurrentGoal(ctx, agent)` 在形状检查后：终态返回 `{ok:false, why:"no-goal"}`；下游 `makeHostHasGoal` 走既有 NO-GOAL 拒写文案。
- **FR-4** 所有既有调用点自动继承：`renderAntiDriftLine`（注入）、`onTurnStopping`（推回）、`onAgentCreated`（开工接管）、`driftStatusOf`（侧栏 + 看板/HTTP 载荷）、`goal_criteria` 当前目标校验。

```mermaid
flowchart LR
  H["宿主 goals.get(agent)\nactive/paused/blocked/complete..."] --> G["goalViewOf / resolveCurrentGoal"]
  G --> Q{"phase 是终态?\ncomplete/completed/archived/\ncancelled/canceled"}
  Q -- "是" --> N["null / no-goal"]
  N --> I["注入：无会话目标\n（无活跃目标）或（无会话执行目标）\n不再产生 criteriaMissing"]
  N --> D["driftStatusOf：goal=null\n侧栏/看板不再显示已完成目标"]
  N --> C["goal_criteria set：拒写『没有活跃目标』"]
  N --> T["推回/开工接管：goalId=null，不触发"]
  Q -- "否（含缺 phase）" --> A["原行为：{id, objective} / ok:true"]
```

## §5 机制伪代码

```js
const TERMINAL_HOST_GOAL_PHASES = new Set(["complete", "completed", "archived", "cancelled", "canceled"])

/** @pre 任意；@post 纯布尔、不抛；非对象/缺 phase ⇒ false（按活跃兼容） */
function isTerminalHostGoal(g) {
  if (!g || typeof g !== "object") return false
  const raw = g.phase ?? g.state?.phase ?? g.status
  if (typeof raw !== "string") return false
  return TERMINAL_HOST_GOAL_PHASES.has(raw.trim().toLowerCase())
}

/** @pre ctx 任意、agent 可为 null；@post 不抛；终态/无 id/读失败 ⇒ null；否则 {id:String, objective:string} */
function goalViewOf(ctx, agent) {
  try {
    const g = ctx?.get?.("goals")?.get?.(agent) ?? ctx?.get?.("goals")?.get?.()
    if (!g || typeof g !== "object" || isTerminalHostGoal(g)) return null
    const id = g.id ?? g.goalId ?? null
    return id ? { id: String(id), objective: g.objective ?? g.text ?? "" } : null
  } catch { return null }
}

/** @pre 同上；@post 不抛；终态返回 {ok:false, why:"no-goal"}；服务缺席/异常/形状错仍按原 why 区分 */
function resolveCurrentGoal(ctx, agent) {
  // 原读取与 service-missing/service-error 判定不变
  const g = /* goals.get(agent) ?? goals.get() */
  if (!g || typeof g !== "object") return { ok: false, why: "no-goal" }
  if (isTerminalHostGoal(g)) return { ok: false, why: "no-goal" }
  const id = g.id ?? g.goalId ?? null
  return id ? { ok: true, id: String(id) } : { ok: false, why: "shape" }
}
```

- 后置：`goalViewOf` 对所有终态返回 `null`，因此 `renderAntiDriftLine` 的 `goal` 为 null、`goalId` 为 null；`outstandingDebts` 不会走 `criteriaMissing`（该分支必须 `goalId` 非空）。若台账有进行中目标，t-51 投影仍在；若结算域有未验证/未评审改动，仍照常显示。

## §6 状态与 schema

| 位置 | 变更 | 说明 |
|---|---|---|
| `lib/index.mjs` 读函数 | 新增内部常量/纯函数 + 两处读取过滤 | 无持久化字段 |
| `goal-criteria.json` / `tasks.json` / 宿主 goal | 无 schema 变更 | 已完成宿主目标原样保留（Timeline 仍可显示历史） |
| 注入/侧栏/看板/推回/目标校验 | 派生结果变化 | 全部经 `goalViewOf`/`resolveCurrentGoal` 自动生效 |

## §7 防偏离与测试

- `test/tasks.test.mjs` 新增顶层 **T-52**：
  - `resolveCurrentGoal`：`phase=complete`/`archived` ⇒ `{ok:false,why:"no-goal"}`；`active`/`paused`/`blocked`/缺 phase ⇒ `{ok:true,id:"g-1"}`（证明不是一刀切过滤）。
  - 真实 `applyPlugin` 假宿主：`goals.get` 返回 `{id:"goal-done-1",objective:"已完成的验收临时目标",phase:"complete"}` + 台账 g-1 进行中；捕获唯一 context 注入断言**不含**已完成 objective、**不含**『目标缺判据』、**含**『（无会话执行目标）』与 `工作台账目标：g-1「验收夹具」进行中 · 在办 0（…）`。
  - 真实注册 `task_list.execute({view:"board"})` 断言防漂移区不含已完成目标/缺判据欠账、维护 `当前目标：（无活跃目标）`。
- **负控/变异**：删掉 `goalViewOf` 的终态过滤 ⇒ 注入与看板断言红（已完成目标重新出现且产生 criteriaMissing）；删掉 `resolveCurrentGoal` 的过滤 ⇒ complete/archived 两条断言红；把过滤改成『只认 active』⇒ paused/blocked/缺 phase 断言红。
- 既有 AG-48…AG-53 夹具无 phase 继续绿；全量 `npm test` 与文档三闸在发布批实跑（935 + T-52 = 936）。

## §8 边界

- `paused`/`blocked`：不当终态，继续按既有行为显示/读取；`blocked` 清判据后的已有行为不在本批改变。
- 缺 phase / 非字符串 phase：按活跃兼容（旧宿主/旧夹具）；`status` 若为 `complete` 等字符串也会被识别（仅作为兜底）。
- 读服务抛错：`goalViewOf` 仍返回 null（fail-open）；`resolveCurrentGoal` 仍返回 `{ok:false,why:"service-error"}`，不抛给调用方。
- 宿主未来新增终态名字：未列入集合的未知 phase 按非终态处理，避免误伤新活跃状态；后续按宿主契约增量登记。
- 重启：无缓存无新状态，重启后直接按当前宿主 phase 读数；修复需重启 DSH 后生效（由用户决定时机）。

## §9 受影响文件

- `lib/index.mjs`：终态判断 + `goalViewOf` / `resolveCurrentGoal` 过滤。
- `test/tasks.test.mjs`：T-52。
- `docs/test-lifecycle.md`、`docs/2026-09-17-scope-alignment-design.md`：用例计数同步（tasks 31→32，全套 935→936）。
- 新档：本需求/设计两档 + `docs/README.md` 登记；`README.md` / `CHANGELOG.md` 随发版更新。
