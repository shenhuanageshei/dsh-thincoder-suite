/**
 * consult-ro-restrict.mjs — 批 64 立（台账 t-22 / 设计档 2026-12-12-dsh030-adapt-design.md §五 FR-3）；
 * **批 67 重写分流与名单**（设计档 docs/2026-12-13-readonly-enforce-design.md FR-67-1 / FR-67-2 ·
 * D67-2…D67-5 · 需求档 N-1…N-5）。
 *
 * 它是只读会诊预设的**工具面收窄行**（preset 作用域里的那一条 restriction）。
 * 为什么住独立叶子模块（D62-3）：预设行随预设分发、作用域天然隔离；主 apply 的改动面为零。
 *
 * ★ 形态 = **单次调用 + deny 名单**（D62-7 / N-1）。两条平台事实逼出这个形态：
 *   ① 多条 restriction **取交集** ⇒ 逐名循环调用会把工具面收窄到空集；
 *   ② allow 只收该 scope **继承来的**名字 ⇒ 本预设自有的 read / glob / grep（scope-local）
 *      写不进 allow，基线版会整次拒绝。
 *
 * ★★ 批 67 的根因订正（回传档 2026-12-13-receipt-0.3.0-rc.1.md §四-1）：
 *   0.3.0-rc.1 的 `restrict()` **只有 allow 校验未知名，deny 接受任意名字**
 *   （`packages/core/tools/src/index.ts:266-295`）。本模块原先对 deny 也取「候选 ∩ 已注册名」，
 *   而那次取的 `ctx.tools.getAll()`（**无参**）是**未作用域视图**、preset 又在**注册期**就挂载 ⇒
 *   交集恒空 ⇒ 一次都没注册。现按**宿主形态**分流：
 *     · 有 `getAll`（0.3.0）⇒ **不取名字表、不算交集**，直接单次 `restrict({ deny: 全名单 })`（D67-2）；
 *     · 只有 `definitions`（0.2.2 基线，deny 也校验未知名）⇒ 保留交集（D67-3）；
 *     · 取名字方法**都没有** ⇒ 判「取不到名字表」返回 false（不猜名字）。
 *   ★ 名单是**单一事实源**（D67-5 / N-4）：`scripts/ro-probe-read.mjs` 直接 import 本档 export，
 *     两处名单不再各写一份（回传档 §四-1 已证明会漂：探针漏了 `terminal_*`）。
 *
 * ★ 失败方向（设计档 §九 / N-5）：整段**不抛**（preset 行抛错会让整个子 agent 创建失败，比收窄
 *   没做上更糟）；服务缺席 / 方法缺席 / 名单为空 / 取不到名字表 / 零交集 / restrict 抛错一律
 *   **零注册 + 恰好一条可读告警 + 返回 false**（显式失败，不是静默 no-op）。
 *
 * @module consult-ro-restrict
 */

/**
 * cordis 注入声明：等 tools 服务就绪后再跑 apply（子 agent 创建早期 ctx.tools 可能尚未挂上；
 * 缺了它，apply 可能在服务就绪前就被调用一次、判「未收窄」而不再重试）。
 */
export const inject = ["tools"]

/**
 * 五类**候选**工具名（D67-4：平台无通配 ⇒ 逐名枚举；D67-5：名单单一事实源）。
 *
 * ★ 三类刻意**不进**名单（写清理由，防后来者「补全」时踩平台的拒绝面）：
 *   · run_code —— 平台明确禁止把它写进 restriction 名单（`index.ts:287-289`，保留给 PTC 呈现
 *     传输；它的收窄由 restriction 作用于 PTC 程序内部绑定的工具）；
 *   · read / read_image / glob / grep / skill / web_search / web_fetch —— 本预设**自有**的
 *     scope-local 读侧工具：restriction 只作用于**继承**工具，本来就挡不到它们（写进 deny 也
 *     无害，但会让「名单 = 要挡的继承工具」这层语义变糊，见设计档 FR-67-2 注）；
 *   · 只读的团队 / 台账 / 目标 / 调度**查询**面（`task_list` · `team_link_read` · `schedule_list` …）
 *     同样不写进来 —— 它们不改宿主状态。
 *
 * ★ 已知限制（需求档 §六 · 设计档 §九）：平台无通配 ⇒ 这只是一份**截至本批**的名单；平台将来
 *   新增的写 / 执行类工具不会自动被挡，由探针 ⊆ 腿与告警兜住，后续按需扩表。
 *
 * @type {readonly string[]}
 */
export const READONLY_DENY = Object.freeze([
  // A 写盘（含会诊外的产出类工具：OpenPencil / 歸藏作品库与语气档案 / RE 框架落地 / 跨会话导出）
  "write",
  "edit",
  "apply_patch",
  "str_replace_editor",
  "openpencil_new",
  "openpencil_create",
  "openpencil_edit",
  "openpencil_render",
  "openpencil_pipeline_begin",
  "openpencil_pipeline_batch",
  "openpencil_pipeline_agent_run",
  "openpencil_pipeline_finish",
  "openpencil_pipeline_abort",
  "guizang_library_add",
  "ref_init",
  "ref_install",
  "ref_merge_index",
  // 批 67 审计补表（用户裁定「补全 7 个」）：导出写 `.dsh-exports/`、语气档案的 save/note 覆盖本机档案
  "team_link_export",
  "guizang_voice",
  // B 执行（shell / 终端 / 长跑回路 / 桌面控制入口）
  "bash",
  "pwsh",
  "terminal_open",
  "terminal_send",
  "terminal_signal",
  "terminal_close",
  "terminal_read",
  "terminal_list",
  "ralph",
  "workflow",
  "cua",
  // 批 67 真机补表（用户裁定「补」）：真机探针仍在子会话面看到它（平台暴露名与 cua 不同）
  "cua_run_code",
  // C 再委派（含会诊 / 飞刀 / 工程 / 顾问 / 跨会话投递）
  "subagent",
  "subagent_fork",
  "consult_start",
  "consult_stop",
  "escalate",
  "eng_coder",
  "eng",
  "advisor",
  "send_message",
  "team_link_send",
  // D 改宿主状态（任务台账 / 目标 / 调度 / 团队名册与换届 / 配置与插件管理 / git worktree / 计划树）
  "task_add",
  "task_claim",
  "task_done",
  "task_update",
  // v3 工作台账新增写工具（goal_add / goal_update / task_work）同属改宿主状态，必须一并收窄；
  // task_report 是只读报告工具，**不进** deny（与 task_list 同口径）。
  "goal_add",
  "goal_update",
  "task_work",
  "create_goal",
  "update_goal",
  "goal_criteria",
  "goal_verify",
  "schedule_create",
  "schedule_edit",
  "team_link_roster",
  "team_link_rotate",
  "team_link_recover",
  "team_link_watch",
  "team_link_block",
  "team_link_team_append",
  "team_link_team_archive",
  "anti_drift_config",
  "advisor_config",
  "job_kill",
  "plugin_manager",
  // 批 67 审计补表（同一条裁定）：git worktree 建 / 切，以及计划树写入（timeline_*）
  "enter_worktree",
  "exit_worktree",
  "timeline_tree",
  "timeline_tasks",
  "timeline_reply",
  // E 桌面 / 浏览器控制（本部署工具面的整组 ego_*，逐名枚举）
  "ego_auth_flush",
  "ego_captcha",
  "ego_cdp",
  "ego_check",
  "ego_cli",
  "ego_click",
  "ego_dialog",
  "ego_doctor",
  "ego_download",
  "ego_drag",
  "ego_fill",
  "ego_help",
  "ego_hover",
  "ego_http",
  "ego_js",
  "ego_key",
  "ego_login_import",
  "ego_navigate",
  "ego_page_info",
  "ego_read_element",
  "ego_replay",
  "ego_script",
  "ego_scroll",
  "ego_select",
  "ego_snapshot",
  "ego_space_close",
  "ego_space_open",
  "ego_status",
  "ego_tabs",
  "ego_upload",
  "ego_verify",
  "ego_wait",
  "ego_wait_for_human",
  "ego_wait_for_response",
  "ego_wait_for_selector",
  "ego_wait_for_url",
])

/**
 * 读 0.2.2 基线（只有 `definitions` 的宿主）的已注册工具名。
 *
 * @pre  tools 可为任意值（非对象 / 方法缺失 / 抛错 ⇒ null，不抛）
 * @post 返回名字数组（字符串或带 name 的声明对象都能读）；契约上 `definitions` 既可以是
 *       函数也可以是数组；两个形态都取不到 ⇒ null（语义 = 「取不到名字表」⇒ 调用方判未收窄）
 * @param {object|null|undefined} tools ctx.tools
 * @returns {string[]|null}
 */
function definedToolNames(tools) {
  const list = tools !== null && typeof tools === "object" ? tools : null
  if (list === null) return null
  const defs = list.definitions
  try {
    const listed = typeof defs === "function" ? defs.call(list) : defs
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
 * 恰好一条可读告警（告警本身失败也**不冒泡**：preset 行绝不能抛）。
 * @param {string} reason 原因（已含平台原文时不要重复包装）
 */
function warn(reason) {
  try {
    console.warn("[thincoder-suite] 只读收窄未生效（" + reason + "）⇒ 判未收窄，不注册 restriction")
  } catch {
    /* 告警失败也不冒泡 */
  }
}

/**
 * preset 行入口：注册**一条**只读收窄 restriction。
 *
 * @pre  ctx 可为任意值；真实部署里它是 preset scope 的 cordis Context（带 ctx.tools）
 * @post 成功 ⇒ 恰好调用一次 restrict（单次 deny 过滤器），返回 true
 *       失败（无 ctx.tools / 无 restrict / 名单为空 / 取不到名字表 / 零交集 / restrict 抛错）
 *       ⇒ **零注册 + 恰好一条可读告警 + 返回 false**（显式失败，不是静默 no-op）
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
    if (tools === null || typeof tools !== "object") {
      warn("ctx.tools 服务缺失")
      return false
    }
    if (typeof tools.restrict !== "function") {
      warn("ctx.tools.restrict 不是函数")
      return false
    }
    const candidatesList = Array.isArray(candidates) ? candidates : READONLY_DENY
    // 去重对 deny 语义无行为差异（重复条目是幂等的），但注入面少一个例外：
    // 生产面只喂冻结常量 READONLY_DENY（本无重复），夹具注入的名单也不再有重复面。
    const wanted = [...new Set(candidatesList
      .filter((n) => typeof n === "string" && n.trim() !== "")
      .map((n) => n.trim()))]
    // AC-67-8：空名单 = 显式失败（不许悄悄变成「收窄了」）。
    if (wanted.length === 0) {
      warn("名单为空")
      return false
    }
    let deny = wanted
    // ★ D67-2 / D67-3：**按宿主形态分流**（零版本嗅探，只看形状）。
    //   0.3.0 有 getAll ⇒ deny 接受任意名字 ⇒ 不取名字表、不算交集（无参 getAll 是未作用域视图，
    //   交集恒空；preset 又在注册期就挂载，此刻宿主面工具可能尚未注册）。
    //   0.2.2 基线只有 definitions ⇒ 该版 deny 也校验未知名 ⇒ 保留交集（否则整次调用被拒）。
    if (typeof tools.getAll !== "function") {
      const registered = definedToolNames(tools)
      if (registered === null) {
        warn("取不到本平台已注册工具名表")
        return false
      }
      const have = new Set(registered)
      const intersected = []
      for (const name of wanted) if (have.has(name) && !intersected.includes(name)) intersected.push(name)
      // 交集为空 = 本部署一个写 / 执行类工具都没匹配上 ⇒ 未收窄（响亮，不静默）。
      if (intersected.length === 0) {
        warn("候选集与本部署已注册工具零交集：候选 " + wanted.length + " 个，无一匹配")
        return false
      }
      deny = intersected
    }
    // ★ 只调一次：多条 restriction 取交集，逐名循环会把工具面收成空集（N-1 / 锚 A5）。
    tools.restrict({ deny: [...deny] })
    return true
  } catch (e) {
    warn("名单被拒：" + String(e?.message ?? e))
    return false
  }
}
