# 设计：DSH 0.3.0-rc.1 适配（装得上 · 三条派发不断 · 会诊只读分层）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-12 · **批次**：批 62 · **状态**：待复审（设计评审轮 1 `VERDICT: PASS`，本版为其后的一轮修订）
- **需求档**：[2026-12-12-dsh030-adapt-requirements.md](./2026-12-12-dsh030-adapt-requirements.md)
- **上游只读需求档**：[2026-12-12-dsh-subagent-readonly-requirement.md](./ops/2026-12-12-dsh-subagent-readonly-requirement.md)（批 61 定稿；本设计只把它当**根治**引用，不重述）
- **上游目标**：`dsh-v0.3.0-rc.1`（本仓已验证基线 `0.3.0-rc.2`〔**批 69 上调**；批 68 曾为 `0.3.0-rc.1`，单一事实源见 [contract-baseline](../lib/contract-baseline.mjs)〕；**批 62 时点**本机为 `0.2.2-rc.5`——历史读数保留不改写）

## §一 背景

上游 `0.2.2-rc.5 → 0.3.0-rc.1` 共 13184 个文件变更、17 条 breaking 提交。逐条核对后，**只有两处**真正打在我们要害上：版本闸门（`^0.2.1-rc.2` 判 `0.3.0-rc.1` 为不满足 ⇒ 整行被禁）与子代理 provider 声明面（`prepareContinuable` 被 `continuable: true` 取代）。其余（SQLite 持久化、exec-host 改名、worktree 合并、Python PTC 移除、declarative agents 移除）与本仓零交集或非即时。

平台在这版还把**作用域级工具收窄**讲清楚了：`ctx.tools.restrict()` 过滤该 scope **继承**来的工具，且 **PTC 的 SDK 由收窄后的集合决定**。

**定位（本版新增，必须读）**：会诊只读的**根治**是上游给 `SubagentStartRequest` 加一个文件系统策略字段（批 61 的需求档已定稿并转上游）。本设计的 FR-3 / FR-4 是**过渡手段**——在今天的平台上把工具面与文件效应尽量收窄，**不宣称**达到了上游判据的全部口径（详见 FR-4 的「定位如实」）。

## §二 问题（现象 + 根因）

| # | 现象 | 根因（file:line） |
|---|---|---|
| 1 | 升级后四功能全消失，stderr 出现 `disabling profile plugin` | peer 范围 `^0.2.1-rc.2` 在 semver 下是 `>=0.2.1-rc.2 <0.3.0`。闸门 `packages/boot/app-boot/src/plugin-compatibility.ts:51-52` 用 `includePrerelease` 判定，命中后 `compatibility-preflight.ts:120-124` 置 `row.disabled = true` |
| 2 | 会诊 / eng_coder / 飞刀（spawn）三条路同时报「宿主子代理契约断层」 | `lib/subagent-dispatch.mjs:82-99` 的可用判据是 `typeof provider.start === "function"` **或** `typeof provider.prepareContinuable === "function"`；上游 `types.ts:294-331` 已把后者删除，`subagent-spawn-in-process/src/index.ts:34-45` 只有 `continuable = true` ⇒ 两判据皆假 ⇒ route 解析为 null |
| 3 | 会诊子会话仍能写工作区（现状已登记为弱证） | preset 只**省略**自己那层模块，全局注册的工具照旧被继承；本部署 PTC 呈现下模型面是 `[run_code]`，程序里能调到全部工具。`lib/consult.mjs:1436` 的 `CONSULT_READONLY_DISCLAIMER` 是这条现状的如实登记 |
| 4 | 子会话沙箱模式**不可由调用方指定** | 派发时只继承父会话的显式 override（`child-agent.ts:262-275` 的 `captureDelegatedPolicyOverrides` 只读 parent）；`SubagentStartRequest` 没有沙箱字段（`types.ts:152-195`） |
| 5 | **原设计的收窄形态根本跑不通**（评审轮 1 #1 打穿后重核） | ① 限制**取交集**（`packages/core/tools/src/index.ts:263` / `docs/subsystems/tools.md:240`）⇒ 逐名多次调用收成空集；② `allow` 只收**继承来的**名字（同上；基线版明文 `@0.2.2-rc.5` 的 `packages/core/tools/src/index.ts:157` 写 scope-local names fail）⇒ preset 自有的 `read`/`glob`/`grep` 写不进 allow；③ 未知名校验两版不对称：rc.1 只校验 allow（`:291`），基线版 deny 也校验（`:182`） |

## §三 目标与非目标

**目标**：同一份代码在 `0.2.2-rc.5` 与 `0.3.0-rc.1` 上都装配、都派发得出去；会诊子会话的工具面被收窄、文件效应尽量只读，且**没有实测证据时不许改写免责声明**。

**非目标**：SQLite 迁移（批 65 / `t-23`）、其余破坏面复核（批 66 / `t-24`）、只读需求口径与上游诉求（批 61 / `t-19`）、codex 与 antigravity 适配器。

## §四 决策与理由

| # | 决策 | 理由 | 被否决的备选（否决理由） |
|---|---|---|---|
| **D62-1** | peer 范围改 `>=0.2.1-rc.2 <0.4.0` | 实测两版本都 `true`（`0.2.2-rc.5` / `0.3.0-rc.1`），语义直观、上下界一眼可读 | ① 用或号拼两个 caret：等价但更容易被误改；② 直接抬到 `^0.3.0-rc.1`：现网 0.2.2 机器立刻装不上，而桌面版是自动更新的 |
| **D62-2** | 派发判据**增加** `provider.continuable === true`，不改 `startActivation` 的优先序 | 加形状而非改语义：老宿主的 `start` / `prepareContinuable` 判据原样保留；两版同时成立 | ① 版本嗅探：与 N-1 冲突；② 只留 `continuable`：断掉老宿主 |
| **D62-3** | 工具面收窄放**独立 preset 行**（新叶子模块），不改主 `apply` | preset 行随预设分发、作用域天然隔离；主 `apply` 改动面为零 | ① 在主 `apply` 里按 agent 名判断：易误伤；② 只靠 preset 省略模块（现状）：全局工具收不到 |
| **D62-4** | 子会话沙箱只读**落在 `lib/subagent-dispatch.mjs`**（派发成功后按预设 id 触发），**不改 `lib/consult.mjs`** | 跨会话边界裁定：对方正在改 consult。落在派发助手 ⇒ **调用方零改动**，且 eng / escalate 带别的预设时自动 no-op | ① 在 `startConsultChild` 里 append：与对方在飞文件撞车（**本项为协商后更正**）；② 临时把父会话切只读：污染用户会话；③ 不做这层：用户裁定要两层 |
| **D62-5** | 免责声明**只在取得 `request/header` 实测后**改写，并写明读数来源与时间 | 无实测就改文案 = 把弱证升级成断言，违反证据纪律 | ① 收窄代码落地即改写：无证据；② 完全不动文案：收窄生效了也看不到 |
| **D62-6** | `PEER_FLOOR` 与 `PLATFORM_VERSION_BASELINE` **分开表述**，抬基线必须同批更新证据串 | 批 45 已踩过「两个值分开后旧文案拿基线拼只支持某某」的坑 | 合成一个常量：会让「支持范围」与「复核到哪」再次混淆 |
| **D62-7** | 收窄形态用**单次 `deny`**，不用 `allow` | 见 §二-5 的三条硬事实：`allow` 收不了 preset 自有名字，逐名调用会收成空集 | ① 单次 `allow` 继承名：继承面因部署而异，名字猜不出；② 循环 `restrict`：交集语义下必错 |
| **D62-8** | 名单**运行时现算**（候选集 ∩ 平台实际注册名），探针降级为 **AC-6 的验证闸门** | 候选集写死（哪些是写/执行类是我们判定的），**存在性**在运行时问平台：rc.1 用 `ctx.tools.getAll()`、基线版用 `ctx.tools.definitions()`（同一能力的两个名字，同 D62-2 的「加形状不改语义」）。这样**不怕部署差异**，也不会因一个不认识的名字让整次调用被拒 | ① 纯静态名单：基线版会因不存在的名字整次抛错 ⇒ 静默 no-op；② 名单由人工探针产出后写死：探针必须在真机跑，把 FR-3 卡在人工步骤上 |

> **取代注记（批 67 · 2026-12-13）**：0.3.0 形态的「先 `getAll()` 求交集」已被 [2026-12-13-readonly-enforce-design.md](./2026-12-13-readonly-enforce-design.md) §四 **D67-2** 取代——rc.1 的 `deny` **接受任意名字**，且**无参** `getAll()` 读的是**未作用域视图**、preset 又在注册期就挂载 ⇒ 交集恒空、一次都没注册（回传档 [2026-12-13-receipt-0.3.0-rc.1.md](./2026-12-13-receipt-0.3.0-rc.1.md) §四-1）。现 0.3.0 形态**不取名字表、直接单次 deny 全名单**；「候选 ∩ 已注册名」**只保留给 0.2.2 基线**（只有 `definitions` 的形态，D67-3）。本行的其余判据（候选集写死 + 探针作为 AC-6 闸门）不变。

## §五 方案（FR-x 交付单元）

### FR-0 前置探针（先于 FR-3 / FR-4，决定二者是否下发）

- 在 **`0.2.2-rc.5`** 上跑（`restrict` 在基线版已存在，见附录证据），不必等升级。
- 产出三件事：① 该 scope 的**可拒绝继承工具名集合**；② `deny` 与 `allow` 在**本版本**的未知名行为（是否抛、抛什么）；③ 子会话 `request/header` 的模型面是否随 restriction 变化。
- **一红一绿夹具**（跨会话约定的判据形态）：同一夹具只翻转一个变量（restriction 在 / 不在），两边必须**一红一绿**；两边同色 ⇒ 探针测的不是这件事。
- 探针结果回填：本档 §八 AC-6 的读数、以及批 61 上游档的「待验候选路径」处。
- **门控（本版订正）**：探针**不再决定 FR-3 是否下发**（名单已改为运行时现算，见 D62-8）；它现在只决定 **AC-6 是否可判**——探针失败 ⇒ AC-6 停在 T3「未验」，**不得**据此宣称只读已生效。FR-4 的两个 API 面探不通 ⇒ FR-4 判降级并回拍本设计。

### FR-1 装得上：peer 门双版本

- 改 `package.json#peerDependencies["@deepseek-ai/dsh"]` 为 `>=0.2.1-rc.2 <0.4.0`。
- 同步 `lib/contract-baseline.mjs` 的 `PEER_FLOOR`（声明副本），其静态互锁腿（`test/contract-baseline.test.mjs`）必须同批改红→绿。
- **复合范围的解析修复（实现前发现）**：`lib/contract-baseline.mjs` 的 `peerFloorVersion()` 现在把**整串** `PEER_FLOOR` 归一（`^0.2.1-rc.2` 时代够用）；换成复合范围后它会得到 `"0.2.1-rc.2 <0.4.0"` 这类**非版本串**，下游 `compareVersionTokens` 会拿它当 prerelease 比较 ⇒ 必须改为**取复合范围的下限**（首个完整版本号），并补夹具：对 `">=0.2.1-rc.2 <0.4.0"` 返回 `"0.2.1-rc.2"`。
- **判据**：`semver.satisfies` 对两版本同为真；`peerFloorVersion()` 取下限正确；互锁腿绿。

### FR-2 派发不断：provider 声明面双形状

- `resolveSubagentRoute` 的可用判据从「`start` 或 `prepareContinuable`」扩为「再加 `continuable === true`」。
- `supportOf` 的 `agentPreset` 能力位：新宿主读 `provider.capabilities.agentPreset`（不变；spawn 为 `true`）。
- **不新增**任何版本嗅探分支。
- **判据**：夹具给出三种 provider 形状（老 `prepareContinuable` / 新 `continuable` / 外部 `start`），route 都是 `startActivation`；四形状皆缺时仍落「契约断层」。

### FR-3 只在只读会诊里收窄工具面

```mermaid
flowchart TD
  A["父会话派发会诊子代理<br/>startActivation({agentPreset: thincoder-consult-ro})"] --> B["presets.mount(childCtx, id)"]
  B --> C["preset 行 consult-ro-restrict<br/>单次 ctx.tools.restrict({ deny: [...] })"]
  C --> D["restriction 注册在 preset scope"]
  D --> E["子 agent scope（reparent 到 preset scope）"]
  E --> F["继承来的写/执行类工具被剔除"]
  F --> G["PTC: SDK 只绑定剔除后剩下的工具"]
  F --> H["native: 模型面只看到剩下的工具"]
  F --> I["preset 自有读工具（scope-local）不受影响"]
```

- 新增叶子模块 `lib/consult-ro-restrict.mjs`，导出 `apply(ctx)`；`package.json#exports` 增子路径 `./consult-ro-restrict`。
- `cordis.patch.yml` 的 `preset-thincoder-consult-ro` 增一行该模块。
- **形态 = 单次调用 + deny 名单**（D62-7 / D62-8，三条硬事实见 §二-5）。循环调用与 `allow` 两条路都已排除。
- **名单来源 = 候选集 ∩ 平台实际注册名**（不猜、也不吃部署差异）：先在运行时取已注册工具名——rc.1 走 `ctx.tools.getAll()`、基线版（`0.2.2-rc.5`）走 `ctx.tools.definitions()`（rc.1 已把后者改名为前者；按形状二选一，零版本嗅探）——再与写死候选集取交集，得到本次真正能下的 deny 名单。取不到名字表 ⇒ 判「未收窄」（不猜名字）。
  - **（批 67 取代）**：0.3.0 形态**不再取名字表**，直接下发**全名单**；交集仅留 `definitions` 形态——见 [2026-12-13-readonly-enforce-design.md](./2026-12-13-readonly-enforce-design.md) §四 D67-2 / D67-3 与 §五 FR-67-1。
- 失败面：单次调用抛错（老版本上名单含本部署没有的名字）⇒ **不注册 + 响亮告警**，判「未收窄」。**绝不**逐名重试（交集语义下重试只会把面收窄到空）。
- **代价如实登记**：`deny` 是黑名单，方向 fail-open——平台将来新增的写类工具**不会被挡**（`docs/subsystems/tools.md:240`「A deny-only filter admits later unlisted inherited tools」）。这是被 §二-5 的 ①② 逼出来的；根治归上游 `filePolicy`。
- `CONSULT_READONLY_MODULES`（`lib/preset-readonly-guard.mjs`）与 `test/consult.test.mjs` 的 T-42 静态锁**同批**增加该模块名，否则内容漂移守卫会把新行当成「多出来的模块」判红。
- **判据**：T-42 绿；子会话 `request/header` 的模型面**不含**写/执行类工具**且包含**预期读侧工具（双向，见 AC-6）。

### FR-4 子会话文件效应只读（尽力而为 · 落点在派发助手）

```mermaid
sequenceDiagram
  participant C as 调用方（consult）
  participant D as subagent-dispatch.mjs
  participant S as ctx.subagents
  participant A as 子 Agent 的 Session
  C->>D: dispatchSubagent(ctx, kind, request)
  Note over D: request.agentPreset === thincoder-consult-ro ?
  D->>S: startActivation(spec)
  S-->>D: receipt { childId }
  Note over S: setup() 内已写入 delegation 的 sandbox/mode（父的显式值）
  D->>A: append('sandbox/mode', { mode: 'read-only' })  ← 后者胜
  D->>A: 回读 sandboxPolicy.overrideOf(session)
  A-->>D: 'read-only' | 其它
  D-->>C: 原样返回 receipt（调用方零改动）
```

- **落点 = `lib/subagent-dispatch.mjs`，不改 `lib/consult.mjs`**（D62-4）。
- 触发：`dispatchSubagent()` 成功后，若 `request.agentPreset === 'thincoder-consult-ro'` ⇒ 按只读意图处理；其它预设一律 no-op。
- 动作：`ctx.agents.get(childId)`（`packages/core/agent/src/index.ts:648`）→ `agent.session.append('sandbox/mode', ...)`（写路径见 `packages/sandbox/sandbox-policy/src/session-mode.ts:53` 的 `setSandboxMode`）→ **回读** `sandboxPolicy.overrideOf(session)`（`packages/sandbox/sandbox-policy/src/index.ts:288`）。
- 回读不等于 `read-only` ⇒ 记一条降级原因，进 digest 的如实声明段。
- **顺序依据**：delegation 事件在 `packages/subagent/subagent/src/manager.ts:1016-1031` 的 `setup` 里写入（早于 `startActivation` 返回），我们这条在之后 ⇒ 折叠取最后一条，我们胜。
- **运行期合法性已核（两版都成立）**：`sandbox/mode` 在 `packages/core/session/src/known-event-types.ts` 的已知事件表里——**基线 `0.2.2-rc.5` 与 `0.3.0-rc.1` 各有一行**（rc.5 第 54 行 / rc.1 第 55 行）⇒ 这是**登记过的事件类型**，不是我们私造的；`Session.append` 的运行期守卫只看「是否 store-owned 且已宣告」，**不校验跨 agent 归属** ⇒ 父侧替子会话追加是合法的。
- **定位如实**：本层是过渡手段。它能做到「写被沙箱拒」，**做不到**上游判据里「父侧必然可读到拒绝原因」那一条——那一条仍是未验（见 §十）。
- **判据**：回读相等；负向：把 append 摘掉，回读必须变回父会话的值。

### FR-5 证据面与免责声明

- 证据来源沿用既有通道：子会话落盘日志的 `request/header` 事件（即模型可见工具面）。
- 只有取到「模型面 ⊆ 允许面」的实测读数，才允许把 `CONSULT_READONLY_DISCLAIMER` 改写为「工具面已收窄（证据：某次 request/header 读数）」。
- 取不到 ⇒ 文案**逐字不变**，并追加一行「收窄已下发但模型面未验」。
- **判据**：有/无证据两条路径的文案可区分；无证据路径的文案与今天逐字相同。

### FR-6 状态行与文档同步

- `lib/contract-baseline.mjs` 的基线常量与证据串、`README.md` 的能力声明：随 FR-1 同批改。
- `CHANGELOG.md`：**新增一节，不改既有节**；且按仓规把【计数行】写在**死区**（`AGENTS.md` §四「发版」段 2026-12-12 新增纪律）。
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

// ── FR-3：只读收窄行（住 preset 的 scope；单次 deny，名单来自 FR-0 探针）──
// @pre  ctx 必须已带 agent scope（否则 ctx.tools.restrict 会抛，这是平台的防御）
// @post 成功 ⇒ 注册一条 restriction；失败 ⇒ 零注册 + 一条告警 + 返回 false（判未收窄）
export const READONLY_DENY = [/* FR-0 探针产出，写死；不在源码里猜 */]
export function apply(ctx) {
  if (!ctx?.tools || typeof ctx.tools.restrict !== "function") return false
  if (READONLY_DENY.length === 0) return false        // 空名单 = 显式失败，不是 no-op
  try {
    ctx.tools.restrict({ deny: [...READONLY_DENY] })  // ★ 只调一次：限制取交集
    return true
  } catch (e) {
    console.warn("[thincoder-suite] 只读收窄未生效（名单被拒）：" + String(e?.message ?? e))
    return false                                       // 不逐名重试（交集语义下只会更窄）
  }
}

// ── FR-4：派发成功后给只读预设的子会话补一条只读沙箱（尽力而为 + 回读）──
// @pre  receipt.childId 是刚派发成功的子会话 id；request.agentPreset 已校验
// @post 返回 { ok, mode, reason }；永不抛；绝不修改父会话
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

- `resolveSubagentRoute` 新增判据**只放宽形状识别**：原先能派的三条路一条不少；两个旧判据皆假且 `continuable` 不是 `true` 的形态仍然判断层。
- `apply` 的失败**不抛**（preset 行抛错会让整个子 agent 创建失败，比只读没做上更糟）；但**空名单必须显式返回 false**，不许当 no-op 静默通过。
- `seedReadOnlySandbox` 的失败**不阻断会诊**（与现状的失败方向一致：收窄没做上仍继续，但如实标注）；它绝不修改父会话。

## §七 状态与 schema

| 面 | 字段 / 值 | 谁写 | 谁读 |
|---|---|---|---|
| 会话日志事件 `sandbox/mode` | `{ mode: 'read-only' }`（平台既有事件，本批只是多一个写入者） | FR-4 的 `seedReadOnlySandbox` | `sandboxPolicy.resolve()`（每次受限调用）、`overrideOf()`（回读） |
| 会话日志事件 `agent-preset/selected` | `{ agentPreset: 'thincoder-consult-ro' }`（平台既有） | 平台（`manager.ts` 的 setup） | 只读预设核验、冷恢复 |
| preset scope 的 restriction 层 | 平台内部 `CompiledToolRestriction`（非我们的持久化状态） | FR-3 的 `apply`（`ctx.tools.restrict`） | 工具注册表每次装配 |
| `READONLY_DENY` | **候选**名字数组（写死在源码，只回答「哪些算写/执行类」）；**实际下发的名单按宿主形态**：0.3.0 = 全名单（D67-2）· 0.2.2 基线 = 候选 ∩ 已注册名（D67-3） | FR-3 模块（候选集）+ 平台（存在性，`getAll` / `definitions`） | FR-3 的 `apply` |
| `CONSULT_READONLY_MODULES` | 模块名数组（新增一个元素） | 本批（`lib/preset-readonly-guard.mjs`） | `verifyReadonlyPresetContent`、T-42 静态锁 |
| 派发结果的只读账目 | `{ ok, mode, reason }`（**加性**字段，只进 digest，不落盘） | FR-4 | `settleAndDeliver` 的如实声明段 |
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
| 6 | AC-6 收窄**双向** | T3 | 子会话 `request/header` 的模型面 **⊆ 允许面**（不含写/执行类）**且 ⊇ 预期读侧核心**（读到 `read`/`glob`/`grep` 一类）。**只测单向会漏掉「过收窄」**。**2026-12-13 真机读数：未通过**（子会话面 118 工具、`ralph` 泄漏；见 [回传档](./2026-12-13-receipt-0.3.0-rc.1.md) §四-1）。**批 67 修复**：根因（交集恒空 ⇒ `restrict` 一次都没注册）已由 [2026-12-13-readonly-enforce-design.md](./2026-12-13-readonly-enforce-design.md) §四 D67-2 修掉；**真机复测待重启后由父侧执行 ⇒ 本项仍是「未通过 / 未验」**，不得按「已修」宣称通过（回传档 §四-5） |
| 7 | AC-7 沙箱回读 | T2 | 回读等于 `read-only`；摘掉 append ⇒ 回读变回父会话值。**2026-12-13 真机读数：未通过**（子会话 `sandbox/mode` = `danger-full-access`，无 read-only 追加；见 [回传档](./2026-12-13-receipt-0.3.0-rc.1.md) §四-2） |
| 8 | AC-8 文案两态可分 | T2 | 有证据 / 无证据两条路径的文案可区分；无证据时与今天逐字相同 |
| 9 | AC-9 老平台不回归 | T1 | `0.2.2-rc.5` 上全量 `node --test` 绿 |
| 10 | AC-10 空名单显式失败 | T2 | `apply` 在 `READONLY_DENY` 为空时返回 `false`（不是静默通过） |

**层标语义**：T1 = 本机可机械跑；T2 = 需要夹具或静态锁；T3 = 需要真机派发（本轮**不可**完成，如实登记）。

### 负向断言（必须能红）

- 删掉 FR-2 的 `continuableNew` 判据 ⇒ AC-3 的「新 `continuable`」形态必须变红（证伪「这条夹具恒绿」）。
- 删掉 FR-4 的 append ⇒ AC-7 的回读断言必须变红。
- 把 `READONLY_DENY` 置空 ⇒ **AC-10 必须变红**（锚在 `apply` 显式返回 false 的夹具用例上；不再拿 AC-5 冒充——AC-5 是清单在场性，空名单不会让它红，评审轮 1 #6）。
- 把 FR-3 改回逐名循环调用 ⇒ AC-6 的「⊇ 预期读侧核心」必须变红（交集语义下会收成空集）。

### 锚（机械可检索）

| # | 锚 | 检索目标 | 期望 |
|---|---|---|---|
| 1 | 锚 A1 | `resolveSubagentRoute` 函数体的 `continuableNew` 标识符 | 恰一处定义、恰一处出现在 if 条件里 |
| 2 | 锚 A2 | `package.json` 的 `@deepseek-ai/dsh` peer 字面 | 恰一处，且值等于 `PEER_FLOOR` |
| 3 | 锚 A3 | `CONSULT_READONLY_MODULES` 数组内 `consult-ro-restrict` | 恰一次 |
| 4 | 锚 A4 | `seedReadOnlySandbox` 的 `overrideOf` 调用点 | 恰一处 |
| 5 | 锚 A5 | `ctx.tools.restrict(` 的调用点 | **恰一处**（多处即撞交集语义） |
| 6 | 锚 A6 | `READONLY_DENY` 的非空断言 | 恰一处（空数组即 AC-10 红） |

## §九 边界

| 情形 | 行为 | 方向 |
|---|---|---|
| `ctx.tools` 不存在（老宿主无该服务） | 收窄行返回 false，不注册 | fail-open（老宿主本来没有这条通道） |
| `restrict()` 抛错（名单被拒） | **零注册** + 响亮告警，返回 false | 不阻断，如实标注 |
| `READONLY_DENY` 为空 | 返回 false（显式失败，不是 no-op） | fail-closed（不许悄悄变成「收窄了」） |
| preset 行 `apply` 抛错 | 内部全 catch，绝不冒泡到子 agent 创建 | fail-open（保护派发本身） |
| `ctx.agents.get(childId)` 返回 undefined | 记 `{ok:false, reason:子会话不可达}`，继续 | 不阻断 |
| 回读不是 `read-only` | 记降级原因并入 digest | 不阻断，如实标注 |
| `request/header` 读不到 | 免责声明**逐字不变** + 追加「收窄已下发但模型面未验」 | fail-closed（不许冒充只读） |
| FR-0 探针失败 | FR-3 不下发（无名单可用）；FR-4 照常 | 退化为单层，并在档里如实降级 |
| 同一会话重复派发 | 每子会话独立 append 一条事件；互不影响 | 幂等 |
| 升级后旧会话重放 | `sandbox/mode` 在日志里 ⇒ 重放保留 | 与平台语义一致 |
| 与批 61 的并发改档 | 本批不动对方在飞的文件；`docs/README.md` 只追加登记行 | 见需求档 §七 |

## §十 不可真机验证项（如实登记）

1. **AC-6（收窄真的收）**：本机是 `0.2.2-rc.5`、0.3.0-rc.1 未安装 ⇒ 本批只给判据与读数口径，**实测留到升级后**。但 `restrict` 在基线版已存在（附录证据），AC-6 **可以也应当先在 `0.2.2-rc.5` 上探针**。**2026-12-13 已在 0.3.0-rc.1 真机取到读数：未通过**（子会话面 118 工具 / `ralph` 泄漏 / 沙箱 `danger-full-access`）——见 [回传档](./2026-12-13-receipt-0.3.0-rc.1.md) §四。
2. **AC-7 的竞态**：append 与子会话首回合之间平台不保证顺序。本批定位 = 纵深防御 + 回读断言，**不宣称**是可证明的强保证。
3. **FR-4 的服务面**：`ctx.agents.get` 与 `sandboxPolicy.overrideOf` 已给上游 file:line（`packages/core/agent/src/index.ts:648` / `packages/sandbox/sandbox-policy/src/index.ts:288`），但**运行期可用性只有真机能证** ⇒ 列入 FR-0 的前置探针；探不通则 FR-4 判降级。
4. **US-1 / US-2 的真机验收**（启动 `active` 行 / 三条派发各成功一次）：属 **0.3.0-rc.1 侧**，升级后补测；本轮只能给判据，登记为**延后探针**。这与 AC-1 的静态判据是两件事，别混为一谈。
5. **升级后的路线**：0.3.0-rc.1 的 `startActivation` 仍要求活父代理（`packages/subagent/subagent/src/index.ts:283-285` 的 `UNAUTHORIZED`），与本仓批 47 的双形状 spec 兼容，但只有真机能证。
6. **上游判据 2 的「父侧可读拒绝原因」**：沙箱拒绝会在子会话侧留下 EACCES/EPERM 文本，父侧能否读到取决于它是否落进子会话日志——**未验**，本层不承诺。
7. **0.3.0 的 WebServer 授权前移**（2026-12-13 真机发现）：`WebRoute.auth` 缺省 `required`，宿主在路由准入判定并把已鉴权 `peer` 交给 handler；`connection.requestRejection` 在 0.3.0 已不存在 ⇒ 旧栅栏恒 503（设置页 + 侧栏看板双失）。修法（handler 接受 `peer` + ps8 锁改序）见回传档 §九。

## §十一 与需求档的偏离

无偏离。需求档 §五 的三项非目标全部登记为账本待办（`t-23` / `t-24` / `t-19`），未在本设计里扩范围。

**评审轮 1 的九条处置**（全部承认，逐条落在本版）：

| # | 处置 | 落点 |
|---|---|---|
| 1 | 收窄形态改**单次 deny**（不止「单次」，allow 整条路线作废） | §二-5 · D62-7 · FR-3 · §六 |
| 2 | AC-6 补正向腿（⊆ 且 ⊇） | §八 AC-6 |
| 3 | US-1 / US-2 登记为延后探针 | §十-4 |
| 4 | 补 `agents.get` / `overrideOf` 的 file:line + 前置探针 | §十-3 · FR-4 · FR-0 |
| 5 | 补第二张图（FR-4 时序） | FR-4 sequenceDiagram |
| 6 | 负向断言三改锚到 AC-10 | §八 负向断言 |
| 7 | `restrict` 未知名行为**分版本**进事实表 | 需求档 §二 · §二-5 ③ |
| 8 | N-5 的 glob 换点名 · `t-21` 补指代 | 需求档 §四 N-5 · §五 |
| 9 | FR-6 收窄为「新增一节，不改既有节」 | FR-6 |
| 注 | **实现前发现**（不在评审版内，已加入 FR-1）：`peerFloorVersion()` 在复合范围下会取到非版本串 ⇒ 必须解析下限 | FR-1 |
| 注2 | **实现前发现 2**（不在评审版内，已加入 D62-8 / FR-0 / FR-3）：平台两版的「列已注册工具」方法是**两个名字**（rc.1 `getAll` / 基线 `definitions`）⇒ 名单改为**运行时现算**，探针降级为 AC-6 的验证闸门，不再阻塞 FR-3 下发 | D62-8 · FR-0 · FR-3 |

## §十二 交付与评审落档（批 63）

- **代码评审轮 1**：`VERDICT: FAIL`，1 🔴 + 3 🟡 + 2 🔵。处置见下表（全部 Closed）。
- **两条实现前发现**（不在评审版内）：`peerFloorVersion()` 的复合范围下限（FR-1）· 名单改为运行时现算（D62-8）。

| # | 评审条目 | 处置 |
|---|---|---|
| 1 🔴 | AC-1 无机械腿（回退 peer 后全套件仍绿） | **已修**：`test/contract-baseline.test.mjs` 增测试本地极小 range 判定器 + 五条行为腿 + 两条谓词自证（含「回退即红」锚）；上界 `<0.4.0` 首次有断言 |
| 2 🟡 | README 两处与现实矛盾（验证声明滞后；把基线版本列为会告警） | **已修**：:201 对齐 `PLATFORM_VERSION_BASELINE = 0.2.2-rc.5` / 批 47 / 692/692；:207 例子换成 `0.2.1-rc.2` 并明写「基线本身 match ⇒ 零告警」 |
| 3 🟡 | `release-check.mjs` 不在确认的改动文件面内 | **补授权登记（本条）**：该改动是 FR-6「计数行写死区」新约定的**必要收口**——否则发布门 G3 在死区态恒红（2026-12-13 在 `eda0527` 上实测复现过）。**授权范围**：只改 `changelogDeadZone` + `parseChangelogCountLine` 两态定位，其余不动；配套腿见 `test/release-check.test.mjs` 的 G-常驻3 三条两态腿 |
| 4 🟡 | AC-9（0.2.2-rc.5 全量）未跑 | **Deferred（用户约束）**：本轮显式禁止跑全量。**登记为发版前待办**：批 63 收口（`npm run release` / `release:check`）前补跑全量并在交付记录回填读数 |
| 5 🔵 | `release-check.mjs` 两态定位的夹具覆盖无法核实 | **已修**：G-常驻3 增三条腿（死区态读死区 · 首节态回落且行为逐字一致 · 两态同存死区胜） |
| 6 🔵 | 锚 A1 无 occurrence-count 静态锁（可选） | **Deferred（可选）**：行为腿 + 变异自证注释已实质覆盖；加静态锁会引入「注释里出现该标识符即假红」的风险，收益不抵 |

## §十三 交付与评审落档（批 64）

- **交付面**：`lib/consult-ro-restrict.mjs`（新叶子模块，139 行，as-of 2026-12-13 实测）· `package.json` exports 子路径 · `cordis.patch.yml` preset 行 · `lib/preset-readonly-guard.mjs`（`CONSULT_READONLY_MODULES` 9→10）· `lib/subagent-dispatch.mjs`（`seedReadOnlySandbox` + 只读预设触发）· `test/consult.test.mjs`（夹具 a–e **+ 自审 S1/S2 + 评审 #6 的 legacy.start 夹具**，顶层用例仍 16 ⇒ 台账计数不变）。
- **实现相对设计的加性补充（已核，非偏离）**：① `inject = ["tools"]`——保证 tools 服务就绪后再 `apply`，避免早期判一次「未收窄」后不再重试；② `apply(ctx, candidates)` 的第二参**只在数组形态时采用**（否则回落默认候选集），防 cordis 传 `{}` 被误判为空名单而静默 no-op。
- **实跑**（逐档，未跑全量）：consult 16/16 · contract-baseline 11/11 · doc-hygiene 25/25 · test-lifecycle 6/6 · guard-e 25/25 · session-log-evidence 8/8 · release-check 9/9。
- **未验（如实）**：AC-6（模型面 ⊆/⊇）与 AC-7 的**运行时可用性**仍属 §十 的未验项——需重启 DSH 后按 `docs/2026-12-13-restart-verify-checklist.md` 第 9/10 项取读数。**2026-12-13 已取读数：AC-6 / AC-7 均未通过**（见 [回传档](./2026-12-13-receipt-0.3.0-rc.1.md) §四）——本行不再只是「待验」。
- **父侧补核（上游源码，2026-12-13）**：FR-4 依赖「派发句柄里拿得到 childId」与「展开句柄不丢方法」两条。实测上游 `manager.ts` 的 `receipt()` 返回的是**对象字面量**（`childId` / `name` / `result` 为 Promise / `dispose` 为箭头函数，**全是自有属性**）⇒ `{ ...receipt, id: childId }` 与 `{ ...handle, readonlySandbox }` 两处展开都**不会丢 `dispose`**。若它是类实例（原型方法），这两处展开会静默丢 disposer——这条就是为此而核的。

### 父侧自审（2026-12-13 · 代码评审三连超时期间的替代证据）

> 背景：批 64 的代码评审**三轮均整段预算零产出**（6 档 / 6 档收窄 / 2 档），故由父侧做逐行自审并把结论固化在这里。**这不是替代评审的正当理由，只是把「已经查过什么」留成可复核的记录。**

**已核，无缺陷**：

| # | 检查 | 结论 |
|---|---|---|
| 1 | 单次 `restrict`（不循环） | 源码恰一处调用；行为快检实测调用次数 = 1 |
| 2 | 名单 = 候选 ∩ 运行时名 | 快检：运行时 `['bash','write','read','glob']` ⇒ deny 恰 `['bash','write']`，`read/glob` 正确排除 |
| 3 | 空名单显式失败（AC-10 / §九） | `apply(ctx, [])` ⇒ `false`，零注册 |
| 4 | 整段不抛 | `apply(null)` / `apply({})` ⇒ `false`；catch 内连 `console.warn` 都有内层 try |
| 5 | 句柄展开不丢 `dispose` | 上游 `receipt()` 是对象字面量（自有属性）⇒ 两处展开安全 |
| 6 | 只读预设触发面 | `attachReadonlySandbox` 只对 `thincoder-consult-ro` 生效；其余预设原样返回 |
| 7 | 不改 `lib/consult.mjs` | git status / git log 均零改动（跨会话边界） |

**自审发现的两处改善项（非缺陷，尚未修）**：

| # | 位置 | 现象 | 建议 |
|---|---|---|---|
| S1 | `apply` 的 `deny.length === 0` 分支 | 语义上等于「本部署一个写/执行类工具都没匹配上 ⇒ 未收窄」，但此路径**无告警**（只有 catch 分支有）。设计档 §九 要求「未收窄要响亮」 | 该分支加一条 `console.warn`，文案点明「交集为空 ⇒ 未收窄」 |
| S2 | `seedReadOnlySandbox` 的回读分支 | `sandboxPolicy` 服务**缺席**时 `back === null`，落进「回读不是 read-only（可能已被覆盖）」——把「服务不存在」误说成「被覆盖」，归因错误 | 先判服务缺席，给独立文案（「`sandboxPolicy` 服务不可用 ⇒ 无法回读」） |

两条都只影响**可诊断性**，不影响只读本身是否生效。**2026-12-13 已修并为每条补了能红的腿**（见下）。

**S1 / S2 的修复与变异自证**（`test/consult.test.mjs` 内，未新增顶层 `test(` ⇒ 台账用例数不变）：

| 编号 | 修复 | 腿 | 变异自证（实跑） |
|---|---|---|---|
| S1 | `deny.length === 0` 分支补 `console.warn`（点明「零交集 ⇒ 未收窄」） | 零交集 ⇒ `false` 且**恰一条**告警、文案含「未收窄」 | 把该 `console.warn` 删掉 ⇒ **红**（实测 `AssertionError: 自审 S1：未收窄必须恰一条告警…实得 []`） |
| S2 | 先判 `sandboxPolicy` 服务是否可用，缺席给独立文案；回读不符改为「可能是先前的显式覆盖」 | 服务缺席 ⇒ `/服务不可用/` 且**不出现**「覆盖」 | 退回旧 `?? null` 单句写法 ⇒ **红**（实测 `自审 S2：文案必须点明是「服务缺席」…`） |

**评审窗口结论（订正 · 2026-12-13）**：第三轮评审 `advisor-dsh-5960b09f27bf4a4c` **最终交付了**（我先按止损线收口，它在之后才落盘）——`VERDICT: FAIL`，1🔴×2 + 🟡 + 🔵×3。其 #1/#2 是**读到中间态**的误报：它在我做变异自证的窗口里读文件（当时 `lib/` 被临时写成变异体），而修复在 `c0783c2` 已落地、`consult` 16/16 绿。**评审 #6 是真发现**：`{ ...handle }` 只复制自有属性，而 `agentPreset` 按 JSDoc **不属于被拦字段、原样透传** ⇒ 外部调用方能在 `legacy.start` 路线手带它，那条路线的句柄是类实例时 `dispose` 会被静默丢掉 —— 已修（非字面量**原样返回**，fail-safe）并补能红的腿。按父侧止损线**不再开第四次**；替代证据 = 上表七项逐行自审 + 四次行为快检 + 上游形状补核 + 六档 129 条断言（其中 S1/S2 两条腿已用变异证明能红）。**这不等于评审通过**：本批的正确性证据是「父侧自审 + 机械腿」，不是「独立评审」。

## 附录：本轮勘察的关键命令

```bash
# 版本与契约面
node -e "require('<profile>/node_modules/semver').satisfies('0.3.0-rc.1','^0.2.1-rc.2',{includePrerelease:true})"   # false
git -C /d/workspace/deepseek-harness diff --name-only dsh-v0.2.2-rc.5..dsh-v0.3.0-rc.1 | wc -l      # 13184
git -C /d/workspace/deepseek-harness log --oneline dsh-v0.2.2-rc.5..dsh-v0.3.0-rc.1 --no-merges | grep -icE "breaking|!:"   # 17
# provider 声明面
grep -n "continuable" /d/workspace/deepseek-harness/packages/subagent/subagent-spawn-in-process/src/index.ts
# 收窄面的三条硬事实（交集 / allow 只收继承名 / 未知名两版不对称）
grep -n "Restrictions intersect" /d/workspace/deepseek-harness/packages/core/tools/src/index.ts            # :263
grep -n "known inherited tools" /d/workspace/deepseek-harness/packages/core/tools/src/index.ts             # :291-294（只校验 allow）
git show dsh-v0.2.2-rc.5:packages/core/tools/src/index.ts | grep -n "scope-local names\|unknown global tool"   # :157 / :182（两版差异）
# FR-4 的三个服务面
grep -n "get(id: SessionId)" /d/workspace/deepseek-harness/packages/core/agent/src/index.ts                # :648
grep -n "overrideOf(session" /d/workspace/deepseek-harness/packages/sandbox/sandbox-policy/src/index.ts     # :288
grep -n "export function setSandboxMode" /d/workspace/deepseek-harness/packages/sandbox/sandbox-policy/src/session-mode.ts   # :53
```
