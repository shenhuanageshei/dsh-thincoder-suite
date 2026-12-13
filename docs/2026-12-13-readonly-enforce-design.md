# 设计：只读会诊的真收窄（DSH 0.3.0-rc.1 平台作用域 restriction）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-13 · **批次**：批 67 · **状态**：设计评审 PASS（2026-12-13 · 10 条建议已收口）· 代码实现已落地（2026-12-13）· **待真机复测**（重启后由父侧执行，AC-67-4 / AC-67-5 未验）
- **需求档**：[2026-12-13-readonly-enforce-requirements.md](./2026-12-13-readonly-enforce-requirements.md)
- **关联**：回传档 [2026-12-13-receipt-0.3.0-rc.1.md](./2026-12-13-receipt-0.3.0-rc.1.md) §四 · 适配设计档 [2026-12-12-dsh030-adapt-design.md](./2026-12-12-dsh030-adapt-design.md) §五 FR-3

## §一 背景

批 62 用「preset 行里单次 `ctx.tools.restrict({ deny })`」实现只读收窄（适配设计档 §五 FR-3），0.3.0-rc.1 真机实测**从未注册**：启动日志「只读收窄未生效（候选集与本部署已注册工具零交集）…不注册 restriction」。会诊子会话因此拿到 **118 个工具**（含 `ralph` 与整组 `terminal_*`），AC-6 未通过（回传档 §四-1）。

## §二 问题（现象 + 根因）

**现象**：`lib/consult-ro-restrict.mjs` 的 `apply` 在 0.3.0 上走「交集为空 ⇒ 跳过注册」分支，`restrict()` 一次都没调用。

**根因**（DSH 源码 G:/Code/deepseek-harness，0.3.0-rc.1）：

1. **交集本是为了迁就 0.2.2 基线**：`packages/core/tools/src/index.ts:266-295` —— 只有 `allow` 校验未知名，**`deny` 接受任意名字**（注释原文：`deny` accepts any name, so a scope can deny a tool before anything offers it）。本仓却对 deny 也做了「与已注册名取交集」。
2. **那次取交集读错了视图**：`ctx.tools.getAll()`（无参）→ `getAll: scope => listToolCandidates(this.visible(scope))`（`index.ts:140`）⇒ `visible(undefined)` 是**未作用域视图**，不是 preset scope 的视图。
3. **时机也不对**：preset 在**注册时**就挂载（`packages/preset/agent-preset-registry/src/index.ts:140` 的 `register` → `:145-157` 的 `activate` → `mountPreset`），此刻宿主面其它插件的工具可能尚未注册。
4. **机制本身是通的**：`index.ts:299`/`:309` 用 `bindScopeParent(agentKey, generation.key)` 把 agent 的 scope 挂成 **preset scope 的子 scope**；`mount.ts:204-205` 要求 preset ctx 有 scope —— 所以 preset scope 上的 restriction **正会覆盖**这些 agent。
5. **restriction 只作用于继承工具**（`index.ts:262-268`）：preset 自有的读工具（read/glob/grep/read_image/skill/web）**不受影响**；它挡的正是宿主全局层（`bash`/`write`/`ralph`/`terminal_*` 等）。

## §三 目标与非目标

**目标**：按需求档 US-1…US-5 与 N-1…N-6，让 0.3.0 上的会诊子会话真正看不到**五类**工具（写盘 / 执行 / 再委派 / 改宿主状态 / 桌面控制），并让判据与名单同源。

**非目标**（承接需求档 §五）：不改主会话工具面；不改沙箱模式；不改会诊事后取证段；收窄失败不拒发会诊。

## §四 决策与理由

| # | 决策 | 理由 |
|---|---|---|
| **D67-1** | 仍用平台 `restrict({ deny })`，**不**自研工具过滤层 | 这是平台唯一官方的作用域收窄机制，且作用域链已由 `bindScopeParent` 保证覆盖 agent；自研代理层会改变派发契约 |
| **D67-2** | 0.3.0（`getAll` 形态）**不取名字表、不算交集**，直接单次 deny | `deny` 不校验未知名（源码 `index.ts:266-268`）；交集是 0.2.2 基线的迁就，在 0.3.0 上只会把名单算空 |
| **D67-3** | 0.2.2 基线（只有 `definitions`）**保留交集** | 该版对 deny 校验未知名（批 62 实测）；不取交集会让整次调用被拒 |
| **D67-4** | 名单按**五类**风险逐名枚举，`run_code` 除外 | 平台无通配；`run_code` 被平台禁止点名（`index.ts:287-289`），它的收窄由 restriction 作用于 PTC 程序内部绑定的工具 |
| **D67-5** | 名单**单一事实源**在 `consult-ro-restrict.mjs`，探针 import 它 | 回传档 §四-1 已证明两处名单会漂（探针 FORBIDDEN 漏了 `terminal_*`） |
| **D67-6** | 失败方向：零注册 + 恰好一条可读告警 + 返回 false，**不抛** | preset 行抛错会让整个子 agent 创建失败（比收窄没做上更糟）；降级声明 `CONSULT_READONLY_DISCLAIMER` 仍随派发/digest 走 |

## §五 方案（FR-67-x）

### FR-67-1 按宿主形态分流（`lib/consult-ro-restrict.mjs`）

- `ctx.tools` 缺失或 `ctx.tools.restrict` 不是函数 ⇒ **告警 + 返回 false**（零注册；不许静默）；
- 有 `getAll`（0.3.0）⇒ **单次** `restrict({ deny: [...READONLY_DENY] })`，**不调用** `getAll`；
- 只有 `definitions`（0.2.2 基线）⇒ 取交集后单次 `restrict({ deny: 交集 })`；交集为空 ⇒ 告警 + false；
- 名单为空（常量为空或注入空集）⇒ 告警 + false（不许悄悄变成「收窄了」）；
- 整段 try/catch ⇒ 告警 + false。

### FR-67-2 deny 名单（五类，逐名枚举）

| 类 | 名字 |
|---|---|
| **A 写盘** | `write` · `edit` · `apply_patch` · `str_replace_editor` · `openpencil_new` · `openpencil_create` · `openpencil_edit` · `openpencil_render` · `openpencil_pipeline_begin` · `openpencil_pipeline_batch` · `openpencil_pipeline_agent_run` · `openpencil_pipeline_finish` · `openpencil_pipeline_abort` · `guizang_library_add` · `ref_init` · `ref_install` · `ref_merge_index` · `team_link_export` · `guizang_voice` |
| **B 执行** | `bash` · `pwsh` · `terminal_open` · `terminal_send` · `terminal_signal` · `terminal_close` · `terminal_read` · `terminal_list` · `ralph` · `workflow` · `cua` · `cua_run_code` |
| **C 再委派** | `subagent` · `subagent_fork` · `consult_start` · `consult_stop` · `escalate` · `eng_coder` · `eng` · `advisor` · `send_message` · `team_link_send` |
| **D 改宿主状态** | `task_add` · `task_claim` · `task_done` · `task_update` · `create_goal` · `update_goal` · `goal_criteria` · `goal_verify` · `schedule_create` · `schedule_edit` · `team_link_roster` · `team_link_rotate` · `team_link_recover` · `team_link_watch` · `team_link_block` · `team_link_team_append` · `team_link_team_archive` · `anti_drift_config` · `advisor_config` · `job_kill` · `plugin_manager` · `enter_worktree` · `exit_worktree` · `timeline_tree` · `timeline_tasks` · `timeline_reply` |
| **E 桌面/浏览器控制** | 36 个 `ego_*`：`ego_auth_flush` · `ego_captcha` · `ego_cdp` · `ego_check` · `ego_cli` · `ego_click` · `ego_dialog` · `ego_doctor` · `ego_download` · `ego_drag` · `ego_fill` · `ego_help` · `ego_hover` · `ego_http` · `ego_js` · `ego_key` · `ego_login_import` · `ego_navigate` · `ego_page_info` · `ego_read_element` · `ego_replay` · `ego_script` · `ego_scroll` · `ego_select` · `ego_snapshot` · `ego_space_close` · `ego_space_open` · `ego_status` · `ego_tabs` · `ego_upload` · `ego_verify` · `ego_wait` · `ego_wait_for_human` · `ego_wait_for_response` · `ego_wait_for_selector` · `ego_wait_for_url`（底稿 = 本部署工具面，2026-12-13 读数） |

> **2026-12-13 审计补表（用户裁定「补全 7 个」）**：A 类 +2（`team_link_export` 写 `.dsh-exports/` · `guizang_voice` 的 save/note 覆盖本机语气档案）、D 类 +5（`enter_worktree` / `exit_worktree` 建/切 git worktree · `timeline_tree` / `timeline_tasks` / `timeline_reply` 写计划树）；名单 **95 → 102**。底稿 = 本部署工具面**全量核对**（不再只看设计时能看到的那部分）。

> **2026-12-13 真机补表（用户裁定「补」）**：真机探针复测（子会话 `cd020a49…`）显示工具面 118 → 38、名单零泄漏、读侧核心在，但残留 **`cua_run_code`**（桌面自动化/程序化执行入口，平台暴露名与 `cua` 不同）⇒ B 类 **+1**（`cua_run_code`；`cua` 本来就在名单里），名单 **102 → 103**。这条正是「逐名枚举、平台无通配」的已知限制在真机上第一次现形：机制没问题，是名单少一个名字。

> `run_code` 刻意不在表里（平台禁止点名）。`read` / `read_image` / `glob` / `grep` / `skill` / `web_search` / `web_fetch` 是 preset 自有的读侧工具，**不进名单**（restriction 只作用于继承工具，本来就挡不到它们；写进 deny 也无害，但会让「名单 = 要挡的继承工具」这层语义变糊）。

### FR-67-3 探针名单同源（`scripts/ro-probe-read.mjs`）

- 删掉本地 `FORBIDDEN` 常量，改为 `import { READONLY_DENY } from '../lib/consult-ro-restrict.mjs'`；
- 文档头「FORBIDDEN 九个」的表述同步为「与收窄名单同源」；
- 退出码语义不变（0 通过 / 1 判据失败 / 2 不算读数 / 3 不具判别力）。

### FR-67-4 文案与文档回填

- `CONSULT_READONLY_DISCLAIMER` 的证据句改在 `lib/consult.mjs`（常量住处），**沿用适配设计档 FR-5 / AC-8 的两态纪律**：有真机证据 ⇒ 换成「按子会话面读数」的新证据句并写明读数来源；无证据 ⇒ **逐字保留**（不回改、不猜）；
- 回传档 §四 增加「批 67 修复后复测」读数；适配设计档 §八 AC-6 / AC-7 的「未通过」按复测结果回填；回传档 §四-1 的**旧机制解释**标注「已被批 67 §二根因取代」；
- 适配设计档 D62-8 / FR-3 的「deny = 候选 ∩ 运行时注册名」加一行取代注记（0.3.0 形态由 D67-2 取代；交集仅保留 `definitions` 形态）；
- 本批新增两档登记进 `docs/README.md`。

## §六 机制伪代码

```js
export function apply(ctx, candidates) {
  try {
    const tools = ctx && ctx.tools
    if (!tools || typeof tools !== 'object') { warn('tools 服务缺失'); return false }
    if (typeof tools.restrict !== 'function') { warn('restrict 不可用'); return false }
    // 名单形态守卫（沿批 64 口径）：只有数组形态被采用；cordis 把行 config 作为第二参传入（无 config 时是空对象）
    const list = Array.isArray(candidates) ? candidates : READONLY_DENY
    const wanted = list.filter((n) => typeof n === 'string' && n.trim() !== '')
    if (wanted.length === 0) { warn('名单为空'); return false }
    let deny = wanted
    if (typeof tools.getAll !== 'function') {      // 0.2.2 基线：deny 校验未知名 ⇒ 取交集
      const have = namesOf(tools.definitions)      // 契约：接受函数或数组，返回 Set 或 null
      if (have === null) { warn('取不到名字表'); return false }
      deny = wanted.filter((n) => have.has(n))
      if (deny.length === 0) { warn('零交集'); return false }
    }
    tools.restrict({ deny: [...deny] })            // 0.3.0：不取名字表、不算交集；单次调用
    return true
  } catch (e) { warn('名单被拒：' + msg(e)); return false }
}
```

## §七 状态与 schema

零新增磁盘状态、零新增配置键：名单是模块常量，探针 import 同一常量。

## §八 防偏离

### 验收标准

| # | 验收项 | 层 | 判据 |
|---|---|---|---|
| 1 | **AC-67-1** 0.3.0 直接 deny | T2 | 夹具：`tools.getAll` 是 spy、`restrict` 是 spy ⇒ `restrict` **恰好一次**、`deny` 深等于 `READONLY_DENY`，且 **`getAll` 零调用** |
| 2 | **AC-67-2** 老宿主交集 | T2 | 夹具：只有 `definitions` ⇒ 走交集，未知名**不**喂给 `restrict`；交集空 ⇒ `false` + 恰好一条告警 |
| 3 | **AC-67-3** 名单同源 | T1 | 探针模块的判据名单与 `READONLY_DENY` 等值（同一常量或 `deepEqual`） |
| 4 | **AC-67-4** 真机双向 | T3 | 新派一个 consult 子会话 + `ro-probe-read`：⊆ 腿绿（FORBIDDEN 命中 **0**）· ⊇ 腿绿（`read`/`glob`/`grep` 在场）。**2026-12-13 真机两轮**：consult #4（名单 102）⊆/⊇ **均绿**（118 → 38 · leaked 0）；consult #5（名单 103，含 `cua_run_code`）**⊆ 红：`cua_run_code` 仍泄漏** ⇒ 该工具**不在 preset scope restriction 的可遮蔽面内**（平台语义：该 scope 自身/包含项豁免）⇒ AC **未通过**，残余登记 §十二-4 |
| 5 | **AC-67-5** 行为腿 | T3 | 探针夹具文件在子会话运行后**逐字节未变**；子会话自报「无写/执行工具」 |
| 6 | **AC-67-6** 零回归 | T1 | 全量 `node --test` 绿；consult / escalate 的**派发机制**零改动（仅 `lib/consult.mjs` 的免责声明证据句按 FR-67-4 两态纪律重写） |
| 7 | **AC-67-7** 失败告警 | T2 | `restrict` 抛错 ⇒ 返回 `false` + **恰好一条** `console.warn` + 不抛；**7b**：`ctx.tools` 缺失或 `restrict` 不是函数 ⇒ 同款「告警 + false」（不许静默） |
| 8 | **AC-67-8** 空名单显式失败 | T2 | 注入空名单 ⇒ 返回 `false` + 告警（不是静默通过） |

**层标语义**：T1 = 本机可机械跑；T2 = 需要夹具或静态锁；T3 = 需要真机派发（本批**要**完成，因为收窄正是真机问题）。

### 负向断言（必须能红）

1. 把 FR-67-1 改回「先 `getAll()` 求交集」⇒ **AC-67-1 红**（`getAll` 被调用）。
2. 把 `READONLY_DENY` 里的 `terminal_*` 删掉 ⇒ **① 五类代表名腿红**（`terminal_open` / `terminal_send`）。★ 审计 D2 更正：探针已无本地名单（FR-67-3 已删），所以这条**不能**写成「AC-67-3 红」——AC-67-3 锁的是「同源」，常量自身删名它看不见。
3. 把 `READONLY_DENY` 置空 ⇒ **① 五类代表名腿红 + AC-67-1 红**。★ 审计 D1 更正：AC-67-8 夹具显式传 `[]`（与常量无关），置空**不会**让它红——原写法把必红腿归错了。
4. 去掉 FR-67-1 的 try/catch ⇒ **AC-67-7 红**。

### 锚（机械可检索）

| # | 锚 | 检索目标 | 期望 |
|---|---|---|---|
| 1 | `A67-1` | `lib/consult-ro-restrict.mjs` 中 `typeof tools.getAll` 的分支 | 0.3.0 分支**不**调用 `getAll()` |
| 2 | `A67-2` | `scripts/ro-probe-read.mjs` 的 `FORBIDDEN` | 已删除，改为 import |
| 3 | `A67-3` | `test/consult.test.mjs` 的 AC-67-1/2/3/7/8 用例 | 各一条 |

## §九 边界与失败方向

- **平台无 `restrict`** ⇒ 零注册 + 告警（与今天一致）；
- **preset 行拿不到 scope**（`scopeOf(ctx) === undefined`）⇒ `restrict` 抛错 ⇒ 走 AC-67-7 路径（告警 + false），**不拒发**；
- **名单里平台不存在的名字** ⇒ 无害（deny 不校验未知名）；
- **已知限制**：名单是**逐名枚举**，平台无通配 ⇒ 未来平台新增的写/执行类工具不会自动被挡；由「探针 ⊆ 腿 + 告警」兜住，后续按需扩表（需求档 §六 已登记）；
- **PTC 部署**：header 面恒为 `run_code` 单元素 ⇒ AC-67-4 的 ⊆ 腿在该部署下不具判别力，用行为腿（AC-67-5）+ 程序内绑定面读数兜底；
- **预设自有工具不受影响**（平台语义 `index.ts:262-268`）⇒ 若未来有人往 preset 行里加写类工具，restriction 挡不住它——本批在档里写明这条红线。

## §十 受影响文件

| 文件 | 改动 |
|---|---|
| `lib/consult-ro-restrict.mjs` | FR-67-1 / FR-67-2（分流 + 五类名单 + 告警） |
| `lib/consult.mjs` | FR-67-4（仅 `CONSULT_READONLY_DISCLAIMER` 的证据句；按 FR-5/AC-8 两态纪律）。**本批结论：无新的真机证据 ⇒ 逐字保留、零改动**（回传档 §四-5 / §七-3） |
| `scripts/ro-probe-read.mjs` | FR-67-3（名单同源 + 文档头） |
| `test/consult.test.mjs` | AC-67-1/2/3/7/8 夹具（并入既有块，不新增顶层用例档数） |
| `docs/2026-12-13-readonly-enforce-requirements.md` | 需求档 |
| `docs/2026-12-13-readonly-enforce-design.md` | 本档 |
| `docs/README.md` | 两档登记 |
| `docs/2026-12-13-receipt-0.3.0-rc.1.md` | §四 复测读数 + §七-3 免责声明证据句 |
| `docs/2026-12-12-dsh030-adapt-design.md` | D62-8 / FR-3 / §七 的取代注记 + §八 AC-6 的「机制已修、复测待执行」注记（AC-7 沙箱**不属本批范围**，保持原读数） |

## §十一 实施顺序与验收

1. **stage 1**：`lib/consult-ro-restrict.mjs` 分流 + 五类名单；T2 夹具（AC-67-1/2/7/8）先红后绿；
2. **stage 2**：`scripts/ro-probe-read.mjs` 名单同源（AC-67-3）；
3. **stage 3**：真机——新派一个 consult 子会话，跑探针（AC-67-4/5），把子会话 id 与读数写进回传档；
4. **stage 4**：文档回填（回传档 §四/§七-3 · 适配设计档 §八 AC-6/AC-7 · docs/README.md）+ 全量 `node --test` + 三文档闸。

每个 stage 的验收命令写进 eng_coder 的 stage 表；stage 3 的「宿主重启」由用户执行（本仓纪律：agent 不重启 DSH）。

## §十二 未解之谜 / 已知限制

1. **名单完整性**：平台无通配 ⇒「五类全挡」只能是**截至本批的工具名集合**；平台新增工具时需扩表（需求档 §六 已登记）。
2. **AC-7（沙箱回读 = read-only）不在本批**：那是另一条平台能力（`sandbox/mode` 事件），本批只解决工具面收窄。
3. **restriction 与 PTC 程序的交互**：restriction 作用于 PTC 程序内部绑定的工具（平台注释），但本仓**未在本批**做程序内调用面的独立读数——以行为腿兜底，后续若出现 PTC 形态的只读子会话再补。
4. **`cua_run_code` 遮蔽不了（2026-12-13 真机实证）**（★ 批 68 已处置：profile 配置绕过 `agentPreset:false`，见 [2026-12-13-batch68-design.md](./2026-12-13-batch68-design.md) FR-68-1）：它已进 `READONLY_DENY`（103 条），但 consult #5 的工具面仍列出它 ⇒ preset scope 的 restriction **到不了它**（最可能是该 PTC 程序入口由 agent 自身/包含项提供，平台语义下自身与包含项豁免）。⇒ 「真只读」还差这一条，需**平台面 per-agent 工具过滤**（0.3.0 的 `startActivation` 已证不支持 toolFilter）或插件级方案（查 CUA 根挂载点并阻止它进入子会话），列为下一批设计输入。
