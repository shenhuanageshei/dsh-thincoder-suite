# 设计：DSH 0.3.0-rc.1 适配（装得上 · 三条派发不断 · 会诊只读分层）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-12 · **批次**：批 62 · **状态**：待评审
- **需求档**：[2026-12-12-dsh030-adapt-requirements.md](./2026-12-12-dsh030-adapt-requirements.md)
- **上游目标**：`dsh-v0.3.0-rc.1`（本仓已验证基线 `0.2.2-rc.5`，本机当前也是 `0.2.2-rc.5`）

## §一 背景

上游 `0.2.2-rc.5 → 0.3.0-rc.1` 共 13184 个文件变更、17 条 breaking 提交。逐条核对后，**只有两处**真正打在我们要害上：版本闸门（`^0.2.1-rc.2` 判 `0.3.0-rc.1` 为不满足 ⇒ 整行被禁）与子代理 provider 声明面（`prepareContinuable` 被 `continuable: true` 取代）。其余（SQLite 持久化、exec-host 改名、worktree 合并、Python PTC 移除、declarative agents 移除）与本仓零交集或非即时。

同时，平台在这版把**作用域级工具收窄**讲清楚了：`ctx.tools.restrict()` 过滤该 scope **继承**来的工具，且 **PTC 的 SDK 由收窄后的集合决定**——这正是「会诊只读」缺的那一块。

## §二 问题（现象 + 根因）

| # | 现象 | 根因（file:line） |
|---|---|---|
| 1 | 升级后四功能全消失，stderr 出现 `disabling profile plugin` | peer 范围 `^0.2.1-rc.2` 在 semver 下是 `>=0.2.1-rc.2 <0.3.0`。闸门 `packages/boot/app-boot/src/plugin-compatibility.ts:51-52` 用 `includePrerelease` 判定，命中后 `compatibility-preflight.ts:120-124` 置 `row.disabled = true` |
| 2 | 会诊 / eng_coder / 飞刀（spawn）三条路同时报「宿主子代理契约断层」 | `lib/subagent-dispatch.mjs:82-99` 的可用判据是 `typeof provider.start === "function"` **或** `typeof provider.prepareContinuable === "function"`；上游 `types.ts:294-331` 已把后者删除，`subagent-spawn-in-process/src/index.ts:34-45` 只有 `continuable = true` ⇒ 两判据皆假 ⇒ route 解析为 null |
| 3 | 会诊子会话仍能写工作区（现状已登记为弱证） | preset 只**省略**自己那层模块，全局注册的工具照旧被继承；本部署 PTC 呈现下模型面是 `[run_code]`，程序里能调到全部工具。`lib/consult.mjs:1436` 的 `CONSULT_READONLY_DISCLAIMER` 是这条现状的如实登记 |
| 4 | 子会话沙箱模式**不可由调用方指定** | 派发时只继承父会话的显式 override（`child-agent.ts:262-275` 的 `captureDelegatedPolicyOverrides` 只读 parent）；`SubagentStartRequest` 没有沙箱字段（`types.ts:152-195`） |

## §三 目标与非目标

**目标**：同一份代码在 `0.2.2-rc.5` 与 `0.3.0-rc.1` 上都装配、都派发得出去；会诊子会话的工具面被确定性收窄、文件效应尽量只读，且**没有实测证据时不许改写免责声明**。

**非目标**：SQLite 迁移（批 65 / `t-23`）、其余破坏面复核（批 66 / `t-24`）、只读需求口径（批 61 / `t-19`）、codex 与 antigravity 适配器。

## §四 决策与理由

| # | 决策 | 理由 | 被否决的备选（否决理由） |
|---|---|---|---|
| **D62-1** | peer 范围改 `>=0.2.1-rc.2 <0.4.0` | 实测两版本都 `true`（`0.2.2-rc.5` / `0.3.0-rc.1`），语义直观、上下界一眼可读 | ① 用或号拼两个 caret：等价但更容易被误改；② 直接抬到 `^0.3.0-rc.1`：现网 0.2.2 机器立刻装不上，而桌面版是自动更新的，会造出一段谁都装不上的窗口 |
| **D62-2** | 派发判据**增加** `provider.continuable === true`，不改 `startActivation` 的优先序 | 这是**加形状**而不是改语义：老宿主的 `start` / `prepareContinuable` 判据原样保留，新宿主按 `continuable` 声明识别；两版同时成立 | ① 版本嗅探（读平台版本再分支）：与 N-1 冲突，且本仓批 47 已被「源码文本锁全绿 ≠ 运行时契约不变」教育过；② 只留 `continuable`：断掉 0.1.x / 0.2.x 老宿主 |
| **D62-3** | 工具面收窄放**独立 preset 行**（新叶子模块），不改主 `apply` | preset 行随预设分发、只在只读会诊子会话的作用域内生效，作用域天然隔离；主 `apply` 改动面为零 | ① 在主 `apply` 里按 agent 名判断再 restrict：要读 agent 身份、易误伤；② 只靠 preset 省略模块（现状）：全局工具收不到 |
| **D62-4** | 子会话沙箱只读用 **startActivation 返回后 append + 回读断言** | 平台没有调用方旋钮；append 的 `sandbox/mode` 事件在 delegation 事件**之后**写入 ⇒ 按「最后一条胜」的折叠语义，我们的值生效 | ① 临时把父会话切成 read-only 再派发：污染用户会话、并发下不可接受；② 改上游 `captureDelegatedPolicyOverrides`：不是我们的仓；③ 不做沙箱层：用户已裁定要两层 |
| **D62-5** | 免责声明**只在取得 `request/header` 实测后**改写，并写明读数来源与时间 | 现状是「如实登记弱证」；没有实测就改文案 = 把弱证升级成断言，违反本轮证据纪律 | ① 收窄代码落地即改写文案：无证据；② 完全不动文案：收窄生效了用户也看不到 |
| **D62-6** | `PEER_FLOOR` 与 `PLATFORM_VERSION_BASELINE` **分开表述**，抬基线必须同批更新证据串 | 本仓批 45 已经踩过「两个值分开后旧文案拿基线拼只支持某某」的坑 | 合成一个常量：会让「支持范围」与「复核到哪」再次混淆 |

## §五 方案（FR-x 交付单元）

### FR-1 装得上：peer 门双版本

- 改 `package.json#peerDependencies["@deepseek-ai/dsh"]` 为 `>=0.2.1-rc.2 <0.4.0`。
- 同步 `lib/contract-baseline.mjs` 的 `PEER_FLOOR`（声明副本），其静态互锁腿（`test/contract-baseline.test.mjs`）必须同批改红→绿。
- **判据**：`semver.satisfies` 对两版本同为真；互锁腿绿。

### FR-2 派发不断：provider 声明面双形状

- `resolveSubagentRoute` 的可用判据从「`start` 或 `prepareContinuable`」扩为「再加 `continuable === true`」。
- `supportOf` 的 `agentPreset` 能力位：新宿主读 `provider.capabilities.agentPreset`（不变；spawn 为 `true`）。
- **不新增**任何版本嗅探分支。
- **判据**：夹具给出三种 provider 形状（老 `prepareContinuable` / 新 `continuable` / 外部 `start`），route 都是 `startActivation`；四形状皆缺时仍落「契约断层」。

### FR-3 只在只读会诊里收窄工具面

```mermaid
flowchart TD
  A["父会话派发会诊子代理<br/>startActivation({agentPreset: thincoder-consult-ro})"] --> B["presets.mount(childCtx, id)"]
  B --> C["preset 行: consult-ro-restrict<br/>ctx.tools.restrict({allow: [...]})"]
  C --> D["restriction 注册在 preset scope"]
  D --> E["子 agent scope（reparent 到 preset scope）"]
  E --> F["继承来的全局工具被过滤"]
  F --> G["PTC: SDK 只绑定 allow 内的工具"]
  F --> H["native: 模型面只看到 allow 内的工具"]
```

- 新增叶子模块 `lib/consult-ro-restrict.mjs`，导出 `apply(ctx)`；`package.json#exports` 增子路径 `./consult-ro-restrict`。
- `cordis.patch.yml` 的 `preset-thincoder-consult-ro` 增一行该模块。
- 允许名单**先探后收**：名字平台不认识时 `restrict()` 会抛 ⇒ 逐名 try，抛的名字丢进告警、其余照收；**全部被拒**才降级为「未收窄」并响亮标注。
- `CONSULT_READONLY_MODULES`（`lib/preset-readonly-guard.mjs`）与 `test/consult.test.mjs` 的 T-42 静态锁**同批**增加该模块名，否则内容漂移守卫会把新行当成「多出来的模块」判红。
- **判据**：T-42 绿；子会话 `request/header` 的模型面不含写/执行类工具。

### FR-4 子会话文件效应只读（尽力而为）

- 在 `startConsultChild` 拿到 `childId` 后：`ctx.agents.get(childId)` → `agent.session.append('sandbox/mode', { mode: 'read-only' })` → **回读** `sandboxPolicy.overrideOf(session)`。
- 回读不等于 `read-only` ⇒ 记一条降级原因，并进 digest 的如实声明段。
- **顺序依据**：delegation 事件在 `manager.ts:1016-1031` 的 `setup` 里写入（早于 `startActivation` 返回），我们这条在之后 ⇒ 折叠取最后一条，我们胜。
- **判据**：回读相等；负向：把 append 摘掉，回读必须变回父会话的值（证明这条不是恒真）。

### FR-5 证据面与免责声明

- 证据来源沿用既有通道：子会话落盘日志的 `request/header` 事件（即模型可见工具面）。
- 只有取到「模型面 ⊆ 允许名单」的实测读数，才允许把 `CONSULT_READONLY_DISCLAIMER` 从「本部署无法保证只读」改写为「工具面已收窄（证据：某次 request/header 读数）」。
- 取不到 ⇒ 文案**逐字不变**，并追加一行「收窄已下发但模型面未验」。
- **判据**：有/无证据两条路径的文案可区分；无证据路径的文案与今天逐字相同。

### FR-6 状态行与文档同步

- `lib/contract-baseline.mjs` 的基线常量与证据串、`README.md` 的能力声明、`CHANGELOG.md` 首节，三处同批改。
- `docs/README.md` 同批登记本批两档。
- **判据**：`test/contract-baseline.test.mjs` 与 `test/doc-hygiene.test.mjs` 全绿。

## §六 机制伪代码

```js
// ── FR-2：派发路线解析（加形状，不改语义）──────────────────────────────
// @pre  ctx 可为 null；kind 是非空字符串
// @post 返回 { route, provider, reason }；route 取 startActivation / legacy.start / provider.start / null
export function resolveSubagentRoute(ctx, kind) {
  const svc = subagentService(ctx)
  if (!svc) return { route: null, provider: null, reason: "ctx.subagents 服务缺失" }
  const provider = providerOf(svc, kind)
  const startable       = provider !== undefined && typeof provider.start === "function"
  const continuableOld  = provider !== undefined && typeof provider.prepareContinuable === "function"
  const continuableNew  = provider !== undefined && provider.continuable === true   // 本批新增
  if (provider !== undefined && (startable || continuableOld || continuableNew)
      && typeof svc.startActivation === "function") {
    return { route: "startActivation", provider, reason: null }
  }
  if (typeof svc.start === "function") return { route: "legacy.start", provider: provider ?? null, reason: null }
  if (startable) return { route: "provider.start", provider, reason: null }
  return { route: null, provider: null, reason: "getProvider 未返回可派 provider" }
}

// ── FR-3：只读收窄行（住 preset 的 scope）─────────────────────────────
// @pre  ctx 必须已带 agent scope（否则 ctx.tools.restrict 会抛，这是平台的防御）
// @post 单个名字不被认识 ⇒ 只少那一个 + 一条告警；全部被拒 ⇒ 返回 null（判未收窄）
export function apply(ctx) {
  const wanted = ["read", "read_image", "glob", "grep", "web_search", "web_fetch", "skill"]
  const accepted = []
  for (const name of wanted) {
    try { ctx.tools.restrict({ allow: [name] }); accepted.push(name) }   // 探名：不认就抛
    catch { console.warn("[thincoder-suite] 只读收窄：工具名不被平台认识 -> " + name) }
  }
  return accepted.length === 0 ? null : true
}

// ── FR-4：给子会话补一条只读沙箱（尽力而为 + 回读）──────────────────────
// @pre  childId 是刚派发成功的子会话 id
// @post 返回 { ok, mode, reason }；永不抛
export function seedReadOnlySandbox(ctx, childId) {
  try {
    const child = ctx.agents?.get?.(childId)
    if (!child?.session) return { ok: false, mode: null, reason: "子会话不可达" }
    child.session.append("sandbox/mode", { mode: "read-only" })
    const back = ctx.get("sandboxPolicy")?.overrideOf?.(child.session) ?? null
    return back === "read-only"
      ? { ok: true, mode: back, reason: null }
      : { ok: false, mode: back, reason: "回读不是 read-only（可能已被覆盖）" }
  } catch (e) { return { ok: false, mode: null, reason: String(e?.message ?? e) } }
}
```

**前置/后置条件汇总**：

- `resolveSubagentRoute` 新增判据**只放宽形状识别**：原先能派的三条路一条不少，原先判「断层」的老形态（两个旧判据皆假且 `continuable` 不是 `true`）仍然判断层。
- `seedReadOnlySandbox` 的失败**不阻断会诊**（与现状的失败方向一致：收窄没做上仍继续，但如实标注）；它绝不修改父会话。
- `apply`（收窄行）的失败**不抛**：preset 行抛错会让整个子 agent 创建失败，那比只读没做上更糟。

## §七 状态与 schema

| 面 | 字段 / 值 | 谁写 | 谁读 |
|---|---|---|---|
| 会话日志事件 `sandbox/mode` | `{ mode: 'read-only' }`（平台既有事件，本批只是多一个写入者） | FR-4 的 `seedReadOnlySandbox` | `sandboxPolicy.resolve()`（每次受限调用）、`overrideOf()`（回读） |
| 会话日志事件 `agent-preset/selected` | `{ agentPreset: 'thincoder-consult-ro' }`（平台既有） | 平台（`manager.ts` 的 setup） | 只读预设核验、冷恢复 |
| preset scope 的 restriction 层 | 平台内部 `CompiledToolRestriction`（非我们的持久化状态） | FR-3 的 `apply`（`ctx.tools.restrict`） | 工具注册表每次装配 |
| `CONSULT_READONLY_MODULES` | 模块名数组（新增一个元素） | 本批（`lib/preset-readonly-guard.mjs`） | `verifyReadonlyPresetContent`、T-42 静态锁 |
| 会诊会话对象上的只读结果 | `{ ok, mode, reason }`（本批新增的**加性**字段，只进 digest，不落盘） | FR-4 | `settleAndDeliver` 的如实声明段 |
| `PEER_FLOOR` | `">=0.2.1-rc.2 <0.4.0"` | FR-1 | 版本哨兵、`contractWatch`、`test/contract-baseline.test.mjs` |

**不新增**任何磁盘文件、任何 `$DSH_HOME` 下的新状态。

## §八 防偏离

### 验收标准

| # | 验收项 | 层 | 判据 |
|---|---|---|---|
| 1 | AC-1 peer 双版本 | T1 | `semver.satisfies` 对 `0.2.2-rc.5` 与 `0.3.0-rc.1` 同为真（实跑，非推断） |
| 2 | AC-2 互锁腿 | T1 | `node --test test/contract-baseline.test.mjs` 绿 |
| 3 | AC-3 四形状派发 | T1 | 新增夹具：老 `prepareContinuable` / 新 `continuable` / 外部 `start` / 裸 `provider.start` 四形态各得预期 route |
| 4 | AC-4 断层不消失 | T2 | 四形态皆缺 ⇒ 仍抛「宿主子代理契约断层」（负向断言：证明放宽没放宽到 fail-open） |
| 5 | AC-5 收窄行在位 | T2 | T-42 静态锁绿，且 `compositionInventory()` 的行里出现该模块名 |
| 6 | AC-6 收窄真的收 | T3 | 子会话 `request/header` 的模型面不含写/执行类工具（真机读数，写进本节） |
| 7 | AC-7 沙箱回读 | T2 | 回读等于 `read-only`；摘掉 append ⇒ 回读变回父会话值 |
| 8 | AC-8 文案两态可分 | T2 | 有证据 / 无证据两条路径的文案可区分；无证据时与今天逐字相同 |
| 9 | AC-9 老平台不回归 | T1 | `0.2.2-rc.5` 上全量 `node --test` 绿 |

**层标语义**：T1 = 本机可机械跑；T2 = 需要夹具或静态锁；T3 = 需要真机派发（本轮**不可**完成，如实登记）。

### 负向断言（必须能红）

- 把 FR-2 的 `continuableNew` 判据删掉 ⇒ AC-3 的「新 `continuable`」形态必须变红（证伪「这条夹具恒绿」）。
- 把 FR-4 的 append 删掉 ⇒ AC-7 的回读断言必须变红。
- 把 FR-3 的 `allow` 名单换成空数组 ⇒ AC-5/AC-6 必须变红（平台会拒绝空过滤器，`apply` 必须把这次拒绝变成显式失败）。

### 锚（机械可检索）

| # | 锚 | 检索目标 | 期望 |
|---|---|---|---|
| 1 | 锚 A1 | `resolveSubagentRoute` 函数体的 `continuableNew` 标识符 | 恰一处定义、恰一处出现在 if 条件里 |
| 2 | 锚 A2 | `package.json` 的 `@deepseek-ai/dsh` peer 字面 | 恰一处，且值等于 `PEER_FLOOR` |
| 3 | 锚 A3 | `CONSULT_READONLY_MODULES` 数组内 `consult-ro-restrict` | 恰一次 |
| 4 | 锚 A4 | `seedReadOnlySandbox` 的 `overrideOf` 调用点 | 恰一处 |

## §九 边界

| 情形 | 行为 | 方向 |
|---|---|---|
| `ctx.tools` 不存在（老宿主无该服务） | 收窄行直接返回，不注册 | fail-open（老宿主本来就没有这条通道） |
| `restrict()` 全部名字被拒 | 返回 null + 响亮告警；会诊继续但标注「未收窄」 | 不阻断，如实标注 |
| preset 行 `apply` 抛错 | 内部全 catch，绝不把异常冒泡到子 agent 创建 | fail-open（保护派发本身） |
| `ctx.agents.get(childId)` 返回 undefined | 记 `{ok:false, reason:子会话不可达}`，继续 | 不阻断 |
| 回读不是 `read-only` | 记降级原因并入 digest | 不阻断，如实标注 |
| `request/header` 读不到 | 免责声明**逐字不变** + 追加「收窄已下发但模型面未验」 | fail-closed（不许冒充只读） |
| 同一会话重复派发 | 每子会话独立 append 一条事件；互不影响 | 幂等 |
| 升级后旧会话重放 | `sandbox/mode` 在日志里 ⇒ 重放保留 | 与平台语义一致 |
| 与批 61 的并发改档 | 本批不动对方在飞的文件；`docs/README.md` 只追加登记行，冲突时以对方为准后 rebase | 见需求档 §七 |

## §十 不可真机验证项（如实登记）

1. **AC-6（收窄真的收）**：本机是 `0.2.2-rc.5`，而 0.3.0-rc.1 未安装 ⇒ 本批只能给出判据与读数口径，**实测留到升级后**。由于 `restrict` 在基线版同样存在，AC-6 可以**先在 0.2.2-rc.5 上做探针**（这也是本设计选它的关键理由）。
2. **AC-7 的竞态**：append 与子会话首回合之间平台不保证顺序。本批的定位是「纵深防御 + 回读断言」，**不宣称**它是可证明的强保证。
3. **升级后的路线**：0.3.0-rc.1 的 `startActivation` 仍要求活父代理（`index.ts:283-285` 的 `UNAUTHORIZED`），与本仓批 47 的双形状 spec 兼容，但只有真机能证。

## §十一 与需求档的偏离

无偏离。需求档 §五 的三项非目标全部登记为账本待办（`t-23` / `t-24` / `t-19`），未在本设计里偷偷扩范围。

## 附录：本轮勘察的关键命令

```bash
# 版本与契约面
node -e "require('<profile>/node_modules/semver').satisfies('0.3.0-rc.1','^0.2.1-rc.2',{includePrerelease:true})"   # false
git -C /d/workspace/deepseek-harness diff --name-only dsh-v0.2.2-rc.5..dsh-v0.3.0-rc.1 | wc -l      # 13184
git -C /d/workspace/deepseek-harness log --oneline dsh-v0.2.2-rc.5..dsh-v0.3.0-rc.1 --no-merges | grep -icE "breaking|!:"   # 17
# provider 声明面
grep -n "continuable" /d/workspace/deepseek-harness/packages/subagent/subagent-spawn-in-process/src/index.ts
# 工具面收窄
grep -rn "restrict(filter" /d/workspace/deepseek-harness/packages/core/tools/src/index.ts
```
