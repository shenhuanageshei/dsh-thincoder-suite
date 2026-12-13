/**
 * consult-ro-restrict.mjs — 批 64（台账 t-22 / 设计档 2026-12-12-dsh030-adapt-design.md §五 FR-3）：
 * 只读会诊预设的**工具面收窄行**（preset 作用域里的那一条 restriction）。
 *
 * 为什么住独立叶子模块（D62-3）：预设行随预设分发、作用域天然隔离；主 apply 的改动面为零。
 *
 * ★ 形态 = **单次调用 + deny 名单**（D62-7）。三条平台硬事实逼出这个形态：
 *   ① 多条 restriction **取交集** ⇒ 逐名循环调用会把工具面收窄到空集；
 *   ② allow 只收该 scope **继承来的**名字 ⇒ 本预设自有的 read / glob / grep（scope-local）
 *      写不进 allow，基线版会整次拒绝；
 *   ③ 未知名校验两版不对称：基线版对 **deny** 也校验，一个本部署没有的名字就会让整次调用抛错。
 *
 * ★ 名单 = 候选集（本档写死的写 / 执行 / 再委派类继承工具）∩ 平台**运行时实际注册名**（D62-8）：
 *   候选集回答「哪些算写 / 执行类」，存在性由平台回答 ⇒ 不吃部署差异，也不因一个不认识的名字
 *   让整次调用被拒。取名方法**两版两个名**：0.3.0-rc.1 叫 ctx.tools.getAll()，基线 0.2.2-rc.5
 *   叫 ctx.tools.definitions() —— 按**形状**二选一（typeof），零版本嗅探（需求档 N-1）。
 *   取不到名字表 ⇒ 判「未收窄」返回 false（不猜名字）。
 *
 * ★ 失败方向（设计档 §九）：整段**不抛**（preset 行抛错会让整个子 agent 创建失败，比收窄
 *   没做上更糟）；空名单 / 取不到名字表 / restrict 抛错一律**零注册 + 返回 false**（显式失败，
 *   不是静默 no-op）。
 *
 * @module consult-ro-restrict
 */

/**
 * cordis 注入声明：等 tools 服务就绪后再跑 apply（子 agent 创建早期 ctx.tools 可能尚未挂上；
 * 缺了它，apply 可能在服务就绪前就被调用一次、判「未收窄」而不再重试）。
 */
export const inject = ["tools"]

/**
 * 写 / 执行 / 再委派类**候选**工具名（D62-8 的候选集；apply 会与平台实际注册名取交集）。
 *
 * ★ 两类刻意**不进**名单（写清理由，防后来者「补全」时踩平台的拒绝面）：
 *   · run_code —— 平台明确禁止把它写进 restriction 名单（保留给 PTC 呈现传输）；
 *   · read / glob / grep —— 本预设**自有**的 scope-local 读工具；基线版会把它们判成
 *     「未知全局工具」并整次拒绝（它们本来也不该被挡）。
 *
 * @type {readonly string[]}
 */
export const READONLY_DENY = [
  "bash",
  "pwsh",
  "write",
  "edit",
  "str_replace_editor",
  "subagent",
  "subagent_fork",
  "workflow",
  "ralph",
]

/**
 * 读平台**实际注册**的工具名（**按形状二选一**，零版本嗅探）。
 *
 * @pre  tools 可为任意值（非对象 / 两个方法都没有 ⇒ null，不抛）
 * @post 返回名字数组（字符串或带 name 的声明对象都能读）；方法缺失 / 抛错 / 非数组 ⇒ null
 *       （null 的语义 = 「取不到名字表」⇒ 调用方判未收窄，不猜名字）
 * @param {object|null|undefined} tools ctx.tools
 * @returns {string[]|null}
 */
function registeredToolNames(tools) {
  const list = tools !== null && typeof tools === "object" ? tools : null
  if (list === null) return null
  const read = typeof list.getAll === "function"
    ? list.getAll
    : (typeof list.definitions === "function" ? list.definitions : null)
  if (read === null) return null
  try {
    const listed = read.call(list)
    if (!Array.isArray(listed)) return null
    const names = []
    for (const item of listed) {
      const name = typeof item === "string"
        ? item
        : (item !== null && typeof item === "object" && typeof item.name === "string" ? item.name : "")
      if (typeof name === "string" && name.trim() !== "") names.push(name.trim())
    }
    return names
  } catch {
    return null
  }
}

/**
 * preset 行入口：注册**一条**只读收窄 restriction。
 *
 * @pre  ctx 可为任意值；真实部署里它是 preset scope 的 cordis Context（带 ctx.tools）
 * @post 成功 ⇒ 恰好调用一次 restrict（单次 deny 过滤器），返回 true
 *       失败（无 ctx.tools / 无 restrict / 名单为空 / 名字表取不到 / restrict 抛错）
 *       ⇒ **零注册** + 返回 false（显式失败，不是静默 no-op；restrict 抛错时另有一条可读告警）
 *       ★ 整段**不抛**：preset 行抛错会让子 agent 创建失败
 * @param {object|null|undefined} ctx preset scope 上下文
 * @param {readonly string[]|object} [candidates] 候选名单（默认 READONLY_DENY）。
 *       ★ 只有**数组**形态才被采用（夹具注入空集用）；cordis 把行 config 作为第二参传进来
 *       （无 config 时是空对象）⇒ 非数组一律按默认名单处理，绝不因此退化成「名单为空」。
 * @returns {boolean} 是否真的注册了收窄
 */
export function apply(ctx, candidates) {
  try {
    const tools = ctx !== null && typeof ctx === "object" ? ctx.tools : null
    if (tools === null || typeof tools !== "object") return false
    if (typeof tools.restrict !== "function") return false
    const candidatesList = Array.isArray(candidates) ? candidates : READONLY_DENY
    const wanted = candidatesList
      .filter((n) => typeof n === "string" && n.trim() !== "")
      .map((n) => n.trim())
    // AC-10：空名单 = 显式失败（不许悄悄变成「收窄了」）——设计档 §六 该分支直接返回 false。
    if (wanted.length === 0) return false
    const registered = registeredToolNames(tools)
    if (registered === null) return false
    const have = new Set(registered)
    const deny = []
    for (const name of wanted) if (have.has(name) && !deny.includes(name)) deny.push(name)
    // ★ 父侧自审 S1（2026-12-13）：交集为空 = **本部署一个写/执行类工具都没匹配上 ⇒ 未收窄**。
    //   设计档 §九 要求「全被拒 / 未收窄 ⇒ 响亮告警」，这条路径原来静默返回 false ⇒ 补告警。
    //   （与 catch 分支的区别：那里是**被平台拒绝**，这里是**名单与部署对不上**。）
    if (deny.length === 0) {
      try {
        console.warn("[thincoder-suite] 只读收窄未生效（候选集与本部署已注册工具零交集）：候选 "
          + wanted.length + " 个，无一匹配 ⇒ 判未收窄，不注册 restriction")
      } catch {
        /* 告警失败也不冒泡（preset 行绝不能抛） */
      }
      return false
    }
    // ★ 只调一次：多条 restriction 取交集，逐名循环会把工具面收成空集（D62-7 / 锚 A5）。
    ctx.tools.restrict({ deny: [...deny] })
    return true
  } catch (e) {
    try {
      console.warn("[thincoder-suite] 只读收窄未生效（名单被拒）：" + String(e?.message ?? e))
    } catch {
      /* 告警失败也不冒泡（preset 行绝不能抛） */
    }
    return false
  }
}
