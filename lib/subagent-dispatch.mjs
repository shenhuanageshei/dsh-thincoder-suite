/**
 * subagent-dispatch.mjs — 子代理派发的**单一入口**（批 37 / 设计档 2026-10-16-task-ledger-design.md §二十）。
 *
 * 背景（2026-10-18 父侧读平台源码 + 本批实测）：
 *   · DSH `0.2.1-rc.2` **移除了** `ctx.subagents.start(kind, opts)`（`SubagentRuntime` 只剩
 *     `startActivation` / `getProvider` / `prepareContinuable`）。
 *   · 但**不是**「provider 层一律还有 Promise 句柄」：实测 `spawn` provider（装机
 *     `@deepseek-ai/dsh-subagent-spawn-in-process@0.2.1-rc.2`）**没有 `start`**，只有
 *     `prepareContinuable()`；它的 Promise 面在 `startActivation(...)` 的 receipt 上
 *     （`{ childId, result, dispose }` —— 与旧 run 句柄同形，`result` 解 `{ output, stopReason }`）。
 *   · 外部 provider（如 `codex`）仍实现可选 `start?(request)`，但 0.2.1 的
 *     `startActivation` 会替调用方解析 cwd / 校验能力再调它——所以**新宿主优先走
 *     `startActivation`**，裸 `provider.start` 只作没有发布面时的兜底。
 *
 * 三档回退（顺序即证据顺序）：
 *   ① `getProvider(kind)` 拿得到 provider（有 `start`、有 `prepareContinuable`，**或** `continuable === true`）
 *      且 `ctx.subagents.startActivation` 是函数 ⇒ `startActivation`（0.2.1 起的发布面，本地/外部统一）；
 *      ★ 批 63 / FR-2（DSH 0.3.0-rc.1 适配）：0.3.0 把 `prepareContinuable` 从 provider 契约里删掉，改用
 *        **声明位** `continuable?: true`（装机 spawn provider 只有 `capabilities` + `continuable = true`）
 *        ⇒ 可用判据增加这一形状。**只加形状、不改语义**：老宿主的 `start` / `prepareContinuable` 判据原样保留，
 *        不为版本嗅探（需求档 N-1）。
 *   ② 只有老宿主 `ctx.subagents.start(kind, request)` ⇒ 原样回退（0.1.x：内含 descriptor / 能力校验）；
 *   ③ 只有裸 `provider.start(request)`（宿主既无 `startActivation` 也无 `start`）⇒ 直接调用；
 *   ④ 三档都没有 ⇒ 抛**可读错误**（含 `getProvider` 与 `subagents.start` 字样 + 「宿主子代理契约断层」），
 *      绝不把裸 `TypeError` 当文案。
 *
 * 组合字段（`persona` / `toolFilter`）的安全语义：
 *   · 0.2.1 的 `SubagentStartRequest` / `SubagentActivationSpec.request` **不含**这两个字段
 *     （本批运行时读 `typert.host.js` 的声明字符串实证），`startLocal` 只组合 `agentPreset`；
 *     `SubagentCapabilities` 也只有 `agentOptions/agentPreset/outputSchema/depthLimit`。
 *   · 因此本助手默认 **fail-closed**：请求里出现 `persona` / `toolFilter` 而当前路线不声明支持
 *     ⇒ 抛错（除非调用方显式传 `allowUnsupportedComposition: true` 表示「我知道并接受降级」）。
 * ★ 批 64 / FR-4（设计档 2026-12-12-dsh030-adapt-design.md §五 FR-4 / D62-4）：
 *   只读会诊预设（`thincoder-consult-ro`）派发成功后，按父侧只读意图给**子会话**补一条
 *   `sandbox/mode` 事件（`{ mode: "read-only" }`）并**回读** sandboxPolicy 的显式覆盖值 ⇒
 *   结果挂到返回句柄的**加性字段** `readonlySandbox`（`{ ok, mode, reason }`）。
 *   其它预设一律 no-op；`seedReadOnlySandbox` **永不抛**、绝不修改父会话。
 *   （批 64 的 FR-3 工具面收窄住独立叶子模块 `consult-ro-restrict.mjs`，与本助手无关。）
 *
 *   · caller 侧的只读/禁名单保证（consult / escalate）必须在派发**之前**用
 *     `subagentDispatchSupport()` 判：老宿主看 `toolFilter`；0.2.1 看 `agentPreset`（见下条）。
 *     拿不到对应保证就拒绝运行（见两档实现）。
 *   · ★ 批 39 / 设计档 §二十二：0.2.1 的**替代品**是 Agent Preset —— `request.agentPreset` 是
 *     `SubagentStartRequest` 的**既有字段**，`startActivation` 原样交给 `startLocal` →
 *     `applyChildComposition` → `agentPresets.mount`。本助手**不剥离**它（`activationRequestOf`
 *     只删 label/signal/persona/toolFilter）⇒ caller 用它拿「预设的工具面」当只读保证；
 *     拿什么判「预设真的注册了」是 caller 的事（consult 用 `agentPresets.list()`，缺失即 fail-closed）。
 *
 * @module subagent-dispatch
 */

/** 契约断层的统一标识（可读错误与测试都按它断言）。 */
export const SUBAGENT_CONTRACT_GAP = "宿主子代理契约断层"

/** 可读错误里的三档指引（同时含 getProvider 与 subagents.start，测试按这两个词断言）。 */
const CONTRACT_GAP_HINT = "新宿主需 ctx.subagents.getProvider(name).start(request) 或 "
  + "getProvider(name).prepareContinuable（0.2.x）或 provider.continuable === true（0.3.0 起）"
  + " + ctx.subagents.startActivation；老宿主需 ctx.subagents.start(name, request)"

/** 组装契约断层的可读错误文案（绝不裸崩）。 */
function contractGapMessage(kind, detail) {
  return "[thincoder-suite] " + SUBAGENT_CONTRACT_GAP + "：无法派发子代理（provider \""
    + String(kind) + "\"）——" + CONTRACT_GAP_HINT + "；"
    + (detail ? String(detail) + "；" : "")
    + "三档均不可用 ⇒ 拒绝派发（fail-closed）"
}

/** 取 `ctx.subagents` 服务（缺省/畸形 ⇒ null）。 */
function subagentService(ctx) {
  const svc = ctx && typeof ctx === "object" ? ctx.subagents : undefined
  if (svc === undefined || svc === null) return null
  return (typeof svc === "object" || typeof svc === "function") ? svc : null
}

/** 安全地读 provider（`getProvider` 不存在/抛错 ⇒ undefined，由断层文案兜底）。 */
function providerOf(svc, kind) {
  if (!svc || typeof svc.getProvider !== "function") return undefined
  try { return svc.getProvider(kind) } catch { return undefined }
}

/**
 * 解析一次派发应走哪一档（**只读**，不派发）。
 * @param {object|null|undefined} ctx 插件上下文（只读 `ctx.subagents`）
 * @param {string} kind provider 名（`"spawn"` / `"codex"` …）
 * @returns {{route: "startActivation"|"legacy.start"|"provider.start"|null, provider: object|null, reason: string|null}}
 *   `route:null` ⇒ 契约断层，`reason` 是可读归因（会拼进 `dispatchSubagent` 的错误）。
 */
export function resolveSubagentRoute(ctx, kind) {
  const svc = subagentService(ctx)
  if (!svc) {
    return { route: null, provider: null, reason: "ctx.subagents 服务缺失（宿主既无 getProvider 也无 subagents.start）" }
  }
  const provider = providerOf(svc, kind)
  const providerStartable = provider !== undefined && typeof provider.start === "function"
  const providerContinuable = provider !== undefined && typeof provider.prepareContinuable === "function"
  // ★ 批 63 / FR-2（设计档 2026-12-12-dsh030-adapt-design.md §五 FR-2 / D62-2）：0.3.0-rc.1 的
  //   spawn / fork provider 把「可续用」改成**声明位** `continuable === true`（`prepareContinuable`
  //   已被上游删除）。这是**加形状**而不是改语义：两个旧判据原样保留，不新增版本嗅探。
  const continuableNew = provider !== undefined && provider.continuable === true
  // ① 0.2.1 起的发布面：startActivation（本地/外部统一；返回 {childId,result,dispose}）
  if (provider !== undefined && (providerStartable || providerContinuable || continuableNew)
    && typeof svc.startActivation === "function") {
    return { route: "startActivation", provider, reason: null }
  }
  // ② 老宿主的发布面：subagents.start(kind, request)（0.1.x 内含 descriptor / 能力校验）
  if (typeof svc.start === "function") return { route: "legacy.start", provider: provider ?? null, reason: null }
  // ③ 只有裸 provider.start：仍可救（但调用方需自行承担 cwd / 描述面缺失）
  if (providerStartable) return { route: "provider.start", provider, reason: null }
  // ④ 断层
  const detail = typeof svc.getProvider !== "function"
    ? "ctx.subagents.getProvider 不是函数"
    : (provider === undefined
      ? "getProvider(\"" + String(kind) + "\") 未返回 provider"
      : "provider 的 start / prepareContinuable 都不是函数，且 continuable 不是 true")
  return { route: null, provider: null, reason: detail }
}

/** 由 route 解析结果派生能力判据（单一实现；`subagentDispatchSupport` 与派发共用）。 */
function supportOf(resolved) {
  if (resolved.route === null) {
    return { ...resolved, dispatchable: false, toolFilter: false, persona: false, agentPreset: false }
  }
  // 老宿主 `subagents.start`：0.1.x 的 provider 契约声明并应用 persona/toolFilter（spawn provider
  // capabilities = { toolFilter: true, persona: true }），故按**契约**记为遵守。
  // 0.1.x **没有** Agent Preset 这套选择面 ⇒ agentPreset 恒 false（不假装它可用）。
  if (resolved.route === "legacy.start") {
    return { ...resolved, dispatchable: true, toolFilter: true, persona: true, agentPreset: false }
  }
  // 0.2.1 的 `startActivation` 路线：`SubagentStartRequest` / `ActivationSpec.request` 不含这两个
  // 字段，本助手的适配层也**剥离**它们 ⇒ 无论能力位怎么写，本路线都**不遵守**（不猜、不降级放行）。
  // ★ 批 39：`agentPreset` 在 0.2.1 是**被接受**的字段（provider.capabilities.agentPreset = true，
  //   `startActivation` 交给 `startLocal` → `applyChildComposition` → `agentPresets.mount`）⇒ 能力位
  //   逐字取自 provider 声明（spawn provider 为 true；其它 provider 由它自己的 capabilities 说了算）。
  if (resolved.route === "startActivation") {
    const caps = resolved.provider && resolved.provider.capabilities ? resolved.provider.capabilities : null
    return {
      ...resolved,
      dispatchable: true,
      toolFilter: false,
      persona: false,
      agentPreset: caps !== null && caps.agentPreset === true,
    }
  }
  // 裸 provider.start：能力位来自 provider 自己的 capabilities 声明（0.1.x 的 spawn provider
  // 声明 toolFilter/persona=true；0.2.1 的 SubagentCapabilities 没有这两项 ⇒ 恒 false）。
  const caps = resolved.provider && resolved.provider.capabilities ? resolved.provider.capabilities : null
  return {
    ...resolved,
    dispatchable: true,
    toolFilter: caps !== null && caps.toolFilter === true,
    persona: caps !== null && caps.persona === true,
    agentPreset: caps !== null && caps.agentPreset === true,
  }
}

/**
 * 派发前的**能力判据**（不派发、不抛）：route 是否可派，以及 `persona` / `toolFilter` / `agentPreset`
 * 是否被该路线遵守。
 * @param {object|null|undefined} ctx 插件上下文
 * @param {string} kind provider 名
 * @returns {{route: string|null, provider: object|null, reason: string|null, dispatchable: boolean,
 *   toolFilter: boolean, persona: boolean, agentPreset: boolean}}
 */
export function subagentDispatchSupport(ctx, kind) {
  return supportOf(resolveSubagentRoute(ctx, kind))
}

/** 是否至少有一条可派路线（供后台派发前的服务可用性守卫用；不判别组合字段）。 */
export function subagentDispatchAvailable(ctx, kind) {
  return subagentDispatchSupport(ctx, kind).dispatchable
}

/** 请求里是否**实质**带了组合字段（值为 undefined 视同没带）。 */
function wantsComposition(request) {
  return request.persona !== undefined || request.toolFilter !== undefined
}

/** 从请求里剥掉新契约不接受的组合字段 + label/signal（`startActivation` 把它们放在 spec 顶层）。 */
function activationRequestOf(request) {
  const out = { ...request }
  delete out.label
  delete out.signal
  delete out.persona
  delete out.toolFilter
  return out
}

/**
 * 把 `startActivation` 的 receipt 适配成旧 run 句柄（`{ id, result, dispose }`）：
 * `id` ← `childId`（eng 的 seq 主腿 / consult 的落盘取证都按 `run.id` 读）；
 * `localAgent` 尽力从 `ctx.agents.get(childId)` 取（本地 provider 才有；取不到不伪造）。
 */
function adaptActivationReceipt(ctx, receipt) {
  if (!receipt || typeof receipt !== "object") return receipt
  const childId = typeof receipt.childId === "string" && receipt.childId !== "" ? receipt.childId : null
  if (childId === null) return receipt
  const out = { ...receipt, id: childId }
  if (out.localAgent === undefined) {
    try {
      const agents = ctx && typeof ctx === "object" ? ctx.agents : undefined
      if (agents && typeof agents.get === "function") {
        const live = agents.get(childId)
        if (live !== undefined && live !== null) out.localAgent = live
      }
    } catch { /* 读不到就不暴露（不伪造 localAgent） */ }
  }
  return out
}

/** 只读会诊预设的 id（与 cordis.patch.yml / lib/consult.mjs 的预设 id 逐字一致）。 */
const CONSULT_READONLY_AGENT_PRESET = "thincoder-consult-ro"

/**
 * 给刚派发成功的**只读会诊子会话**补一条只读沙箱事件，并回读核验（批 64 / FR-4）。
 *
 * 依据（设计档 §五 FR-4）：delegation 的 `sandbox/mode` 在平台的 setup 里写入（早于
 * startActivation 返回），本函数在其后追加 ⇒ 折叠取最后一条，我们胜。
 * `sandbox/mode` 是两版都登记过的**既有事件类型**，`Session.append` 不校验跨 agent 归属
 * ⇒ 父侧替子会话追加是合法的。
 *
 * @pre  childId 是刚派发成功的子会话 id（取不到按「子会话不可达」处理，不猜）
 * @post 返回 `{ ok, mode, reason }`（**永不抛**）：
 *       回读 === 'read-only' ⇒ `{ ok:true, mode:'read-only', reason:null }`；
 *       回读为其它值 ⇒ `ok:false` 且 reason 记降级原因；
 *       服务面不可用 / append 抛错 ⇒ `ok:false` 且 reason 带原文。
 *       ★ 只写**子会话**；绝不修改父会话。
 * @param {object|null|undefined} ctx 插件上下文（读 `ctx.agents` / `ctx.get`）
 * @param {string|undefined} childId 子会话 id
 * @returns {{ok: boolean, mode: string|null, reason: string|null}}
 */
export function seedReadOnlySandbox(ctx, childId) {
  try {
    const child = ctx?.agents?.get?.(childId)
    if (!child || !child.session) return { ok: false, mode: null, reason: "子会话不可达" }
    child.session.append("sandbox/mode", { mode: "read-only" })
    // ★ 父侧自审 S2（2026-12-13）：**服务缺席**与**被覆盖**是两件事，不得用同一句文案。
    //   原来 `ctx.get("sandboxPolicy")?.overrideOf?.(...) ?? null` 把两者压成 `null`，
    //   于是「平台没有这个服务」被说成「可能已被覆盖」——排查的人会朝错方向找。
    const policy = typeof ctx?.get === "function" ? ctx.get("sandboxPolicy") : undefined
    if (!policy || typeof policy.overrideOf !== "function") {
      return { ok: false, mode: null, reason: "sandboxPolicy 服务不可用 ⇒ 无法回读（未验；不代表未生效）" }
    }
    const back = policy.overrideOf(child.session) ?? null
    return back === "read-only"
      ? { ok: true, mode: back, reason: null }
      : { ok: false, mode: back, reason: "回读到的模式不是 read-only（可能是先前的显式覆盖）" }
  } catch (e) {
    return { ok: false, mode: null, reason: String(e?.message ?? e) }
  }
}

/**
 * 把只读沙箱的核验结果挂成派发句柄的**加性字段**（批 64 / FR-4）。
 * @pre  handle 可为任意值（非对象原样返回）
 * @post 仅当 `request.agentPreset === 'thincoder-consult-ro'` 时返回带 `readonlySandbox` 的
 *       **新**句柄；其它预设 / 无 agentPreset ⇒ **原样**返回（no-op，不加字段、不改原对象）
 */
function attachReadonlySandbox(ctx, request, handle) {
  if (handle === null || typeof handle !== "object") return handle
  if (request.agentPreset !== CONSULT_READONLY_AGENT_PRESET) return handle
  const childId = typeof handle.id === "string" && handle.id !== ""
    ? handle.id
    : (typeof handle.childId === "string" && handle.childId !== "" ? handle.childId : undefined)
  // ★ 评审 #6（2026-12-13）：`{ ...handle }` **只复制自有属性**——句柄必须先是对象字面量。
  //   `startActivation` 路线已核安全（平台 `receipt()` 返回字面量，见设计档 §十三 父侧补核）；
  //   但本函数是**导出入口**的必经点，外部调用方可在 `legacy.start` 路线手带 `agentPreset`，
  //   若那条路线的句柄是**类实例**（`dispose` 在原型上），展开会**静默丢 disposer**。
  //   处置：非字面量 ⇒ **原样返回**（宁可少一个读数，也绝不悄悄丢 disposer）——fail-safe。
  const proto = Object.getPrototypeOf(handle)
  if (proto !== null && proto !== Object.prototype) return handle
  return { ...handle, readonlySandbox: seedReadOnlySandbox(ctx, childId) }
}

/**
 * 0.2.1 发布面 `startActivation(spec)` → 适配后的 run 句柄。
 *
 * ★ 批 47（平台 0.2.2-rc.5 契约漂移）：`SubagentActivationSpec` 被**压平**了——
 *   · 0.2.2-rc.1 及更早：`{ provider, label, childId?, request: Omit<SubagentStartRequest,'label'|'signal'>, signal, delivery }`
 *     （任务/父代理藏在 `spec.request` 里）；
 *   · 0.2.2-rc.5：`interface SubagentActivationSpec extends Omit<SubagentStartRequest,'label'|'signal'>`
 *     ⇒ `parent` / `prompt` / `cwd` / `agentPreset` / `agentOptions` 全在**顶层**，`spec.request` **不存在**。
 *   平台实现随即读 `spec.parent.id`（`lib/index.js`：`agents.get(spec.parent.id) !== spec.parent` ⇒ UNAUTHORIZED）；
 *   旧形状下 `spec.parent` 是 `undefined` ⇒ 抛裸 `Cannot read properties of undefined (reading 'id')`，
 *   会诊 / eng_coder / escalate 三条路**同时全灭**（实测 0/4 会诊行失败）。
 *
 * 兼容策略：**同一份 spec 同时给出两种形状**——顶层平铺（新宿主读）+ `request`（老宿主读）。
 * 两侧都只读自己认识的键，未知键被忽略 ⇒ 一个 spec 同时满足新旧，无需版本嗅探。
 */
async function startViaActivation(ctx, kind, request) {
  const svc = subagentService(ctx)
  if (!svc || typeof svc.startActivation !== "function") {
    throw new Error(contractGapMessage(kind, "ctx.subagents.startActivation 在解析后被移除"))
  }
  const label = typeof request.label === "string" && request.label.trim() !== "" ? request.label : String(kind)
  const rawSignal = request.signal
  const signal = rawSignal && typeof rawSignal === "object" && typeof rawSignal.addEventListener === "function"
    ? rawSignal
    : new AbortController().signal
  const inner = activationRequestOf(request)
  const receipt = await svc.startActivation({
    ...inner,          // 新宿主（rc.5+）：parent/prompt/cwd/agentPreset/agentOptions 读顶层
    provider: kind,
    label,
    signal,
    delivery: "caller",
    request: inner,    // 老宿主（≤rc.1）：仍读 spec.request
  })
  return adaptActivationReceipt(ctx, receipt)
}

/**
 * **唯一派发入口**：按宿主契约选档并把请求送出去，返回旧式 run 句柄（`{ id, result, dispose }`）。
 *
 * @pre   `request` 是对象；`parent` / `prompt` / `signal` 等既有字段**原样透传**（本助手不改写值）。
 * @pre   带 `persona` / `toolFilter` 时，当前路线必须声明支持二者——否则默认抛错（fail-closed）；
 *        调用方显式传 `options.allowUnsupportedComposition === true` 才允许剥离后继续（必须自行留痕）。
 *        `agentPreset` **不属于**这两个组合字段（0.2.1 的既有字段，原样透传；0.1.x 路线不认它，
 *        caller 需自己用 `subagentDispatchSupport().agentPreset` 判，不要假设它被遵守）。
 * @post  成功 ⇒ 返回带 `result`（Promise<{output, stopReason}>）与 `dispose()` 的句柄；
 *        只读会诊预设（`thincoder-consult-ro`）额外带**加性字段** `readonlySandbox`（批 64 / FR-4）。
 * @post  失败 ⇒ 抛 Error；契约断层时文案含 `getProvider` 与 `subagents.start`，**不含**裸 TypeError 文案。
 * @param {object|null|undefined} ctx 插件上下文（只读 `ctx.subagents` / `ctx.agents`）
 * @param {string} kind provider 名
 * @param {object} request 子代理请求（旧口径字段）
 * @param {{allowUnsupportedComposition?: boolean}} [options] 组合字段降级的显式授权
 * @returns {Promise<{id?: string, childId?: string, result: Promise<object>, dispose?: Function}>}
 */
export async function dispatchSubagent(ctx, kind, request, options) {
  const req = request && typeof request === "object" ? request : {}
  const resolved = resolveSubagentRoute(ctx, kind)
  if (resolved.route === null) throw new Error(contractGapMessage(kind, resolved.reason))

  const support = supportOf(resolved)
  if (wantsComposition(req) && (!support.persona || !support.toolFilter)) {
    const dropped = [req.persona !== undefined ? "persona" : null, req.toolFilter !== undefined ? "toolFilter" : null]
      .filter(Boolean).join(" / ")
    if (options && options.allowUnsupportedComposition === true) {
      // 显式降级：只 warn、不静默（调用方通常还会自己再发一条带名域来源的告警）。
      console.warn("[thincoder-suite] 子代理派发降级：provider \"" + String(kind) + "\" 的当前路线（"
        + resolved.route + "）不遵守 " + dropped + " —— 已按调用方显式授权剥离后派发（S2 由 Agent Preset 补位）")
    } else {
      throw new Error("[thincoder-suite] 子代理派发被拒：provider \"" + String(kind) + "\" 的当前路线（"
        + resolved.route + "）不遵守 " + dropped + " —— 无法保证组合面（persona / 工具面），拒绝派发（fail-closed）")
    }
  }

  let run
  if (resolved.route === "startActivation") run = await startViaActivation(ctx, kind, req)
  else if (resolved.route === "legacy.start") run = await ctx.subagents.start(kind, req)
  else run = await resolved.provider.start(req)
  // 批 64 / FR-4：只读会诊预设 ⇒ 派发成功后补只读沙箱并回读；其它预设 no-op。
  return attachReadonlySandbox(ctx, req, run)
}
