// tasks.test.mjs — 批 36「个人任务台账 + 侧栏看板」机检腿（设计档 §九 = 权威腿定义）。
//
// 腿清单（**T-1…T-20 + v3-1…v3-7 ⇒ 共 28 条**；本档顶层 `test(` 数 = 28，与下方逐条一一对应。
// ★ 批36-补3 的 T-21/T-22 **并入既有块**（T-12 ④ 段 / T-4a ⑤ 段），**不新开顶层 `test(`** ⇒ 当时仍是 21 条；
//   ★ 批43 的 T-4c/T-4d/T-4e/T-4f 同样**并入既有块**（T-4b / T-5）⇒ 计数与枚举当时仍为 21 条，不新增顶层 `test(`）；
//   ★ 批44 的 T-9d/T-9e/T-9h/T-9f/T-9g 同样**并入 T-9 块** ⇒ 计数与枚举当时仍为 21 条，不新增顶层 `test(`）
//   T-1  无凭据 done ⇒ 拒且零写入（sha256 前后相同）
//   T-2  blocked 缺 reason / 缺 blockedBy ⇒ 拒且零写入
//   T-3  非法迁移被拒（**全表 25 组逐对**）＋ 同一道门的另一半：`applyTaskUpdate` 的可改字段**闭集**
//        （直接调写门）＋ **工具路径**同门（越界键 ⇒ 拒且零写入；旧实现在这里**静默丢弃**）
//   T-4a 看板 ≡ 工具读（逐条集合相等）＋ 看板侧零写盘 / 零自解析（N-1 的 grep 证明）
//        ＋ **源码级**自解析断言（两档都不得具备「定位并解析台账」的能力；定点修复 3）
//   T-4b 注入行 ⊆ 看板（有界摘要，**不要求全等**——§13.4 收紧后的口径）
//   T-5  `renderTaskDigest` 纯确定性（逐字节相同）· 无时间戳/百分比/步数 · 有界收尾 · 空集不出段
//   T-6  畸形 tasks.json ⇒ 读面不抛（fail-open）、写面拒（fail-closed）
//   T-7  `parseChecklistDoc`：列数不足 / 无状态列 ⇒ null（不部分解析）；实例验收表条数与状态分布
//        ＋ **读入口边界**：越出工作区的文档路径 ⇒ 拒读，且拒在**读之前**（定点修复 5）
//   T-8  无 better-sidebar ⇒ apply 不抛 + 设置页不受影响 + 会话内降级看板可用（输出由 readTasksView 派生；
//        ★ 判别力 = 载荷定型后改盘，后落的条目**不得**出现在渲染里 —— 定点修复 3）
//   T-9  `ledger.mode = off` ⇒ 个人台账分区消失、防漂移状态区**仍在**
//        ＋ 文档路径清单上限的**写面**：第 9 条 ⇒ 拒（定点修复 5）
//        ＋ ④ 的去重/上限三条腿（T-9a/T-9b/T-9c）与修复轮 3 补的两腿（稀疏数组不得绕过上限 ·
//          无 ToPrimitive 值不得抛）**都在本块**（不在 T-4a：那是看板块）
//        ＋ 批44（t-8）的**五条新腿**在本块：T-9d（规则源按去重后判）/ T-9e（读面先去重再截断）/
//          T-9h（文案 n、界面「已填 N / 8」与「文档清单 N 条」都钉去重后数字）/ T-9f·T-9g（源码片段锁）
//          ★ **第六条是既有 C-L4**（两侧逐夹具等值），它留在 `test/config-api.test.mjs` 的 U3c2 块，**不在本块**
//          （2026-10-19 代码评审 #3 订正：原写「六条腿也在本块」，与枚举不符）
//   T-10 evidence/reason 命中疑似凭据 ⇒ 拒写（**非打码**）
//   T-11 rev 冲突 ⇒ 拒且零写入 + fail-loud 文案（＋ 跨会话读回、落点与键控）
//   T-12 tab 注册不抛（有/无服务两态）＋ 点击载荷三要素（人话说明 / 文档清单 / 核验进度）
//   T-13 复制话术含默认模板句且**模板可配置**；两个复制按钮都在（含剪贴板失败退化路径）
//   T-14 决策分区**置顶**（在任务区之前）＋ 空集给明确空态（**不渲染空分区**）
//   T-15 零新增依赖 · 零宿主 import · 零 todo_write 调用点 · 零 todos 投影读取（**三形口径**：
//        引号字面 / 调用形 / **裸属性读**）· 客户端 inject 不变
//   —— 批 36-补（归属与交接 + 用户命令；设计档 §十六）——
//   T-16 `applyTaskClaim` **只改 owner/claimedFrom**（status/evidence/createdBy 逐字不变）
//   T-17 **两会话互不淹没**：本会话视图只看到自己的 · 待接手看到对方未完成的 · 接手按钮走同一道门
//   T-18 **旧台账兼容**：无 owner/createdBy ⇒ null，不抛、不迁移、不改写文件
//   T-19 命令面：缺 `commands` 服务 ⇒ 不抛/不注册/只 warn（工具与看板照常）；有则四条全注册
//   T-20 命令走**同一道写门**：`/task_done` 无凭据 ⇒ 拒且零写入（拒绝码由写门产出）
//   —— v3 工作台账（schema version 2 / 产品 v3；设计档 docs/2026-12-17-task-ledger-v3-workbench-design.md；新增 7 条顶层腿 21 → 28）——
//   v3-1  FR-1：v1 读不改写 / 首次成功写升 v2 / goal 门与归档拒绝零写 / goal_update no-op 拒绝
//   v3-2  FR-1/D2：进度加权递归汇总 / 非完成 99% 封顶 / 完成 100% / 空目标 null / 自环·环·深链读面守卫 / 确定性种子随机性质（权重缩放不变、全部完成 ⇔ 100）
//   v3-3  FR-1/D4：双时钟事件折叠 / 自动开停段 / 显式暂停继续 / 重开保留 / 时钟回拨拒写并 warn
//   v3-4  FR-1：任务归属/父子/权重/进度写门 / 父任务禁写自身进度 / 仅备注合法 / 全部拒绝零写
//   v3-5  FR-2/D5：报告纯函数本地自然日·周·自定义 / 跨午夜切分 / Markdown 稳定 / 只读不改盘 / 目标本期首末进度对比 / 下一步按最近活动倒序
//   v3-6  FR-2/FR-3：新工具与 onCommitted 仅确认写触发；只读工具与拒写不清零提醒 / 畸形台账下 task_report 与 HTTP 报告路由同语义（ok:false）
//        ＋ 部分畸形（malformed:true 且有可解析任务）透传 degraded/trace 到报告结果与 Markdown 警告行，工具与路由同语义
//   v3-7  FR-2/FR-3：POST /tasks/action 闭合集逐项委托写门 / 未知 action 拒写 / 缺 expectedRev ⇒ HTTP 400 零写 / 报告路由同源 / ?eventLimit= 空串回落 200
//   —— 批 36-补3（§18.4 / §19.9；**并入既有块，不新开顶层 test(**）——
//   T-21a 优先级徽标渲染（0 与负数不渲染）                          ⇒ 并入 T-12 块（④-a；文案面由批38 T-32 接管）
//   T-21b 优先级徽标源码面（渲染判据 priority>=1）                  ⇒ 并入 T-4a 块（⑤；档位映射由批38 T-32 接管）
//   环图腿 五态环图（从 ledger 行自己数 · 中心总数 · 图例 · 五段配色；总数 0 不渲染） ⇒ 并入 T-12 块（④-b）
//   默认展开腿 面板默认展开 · 折叠分支保留且可切换                  ⇒ 并入 T-12 块（③）
//   T-22 毛玻璃：变量必须 color-mix 派生 · 卡片级 backdrop-filter · 行/嵌套详情不模糊 · `.tc-` 内无硬编码白/黑底
//        ⇒ 并入 T-4a 块（⑤）
//   —— 批38（§21.2 / §21.4；同样**并入既有块** ⇒ 本档顶层 `test(` 数仍为 21）——
//   T-31 可滚动：内容区 overflow-y:auto + min-height:0 + 常显细滚动条 ⇒ 并入 T-4a 块（⑥）
//   T-32 优先级语义化：档位词（紧急/高/中/低）· 0/负数不渲染 · 台账仍存数字 ⇒ 并入 T-4a（源码）/ T-12（④-a）
//   T-33 全部展开/全部收起：两控件 · 收起态不渲染 meta 与按钮 · 默认展开 ⇒ 并入 T-12 块（④-c）
//   T-34 五态显眼：行色条 · 实心 pill · 分区色条 · 五态图例          ⇒ 并入 T-12 块（④-d）
//   —— 批42（t-4 七条 🔵 除尘；同样**并入既有块** ⇒ 本档顶层 `test(` 数仍为 21）——
//   ④ 文档路径清单：**去重后**判上限（含重复 ⇒ 通过 / 非字符串 ⇒ false 不抛 / 稀疏数组 `Array(9)`
//      与无 ToPrimitive 的值 ⇒ false **且不抛**〔修复轮 3〕）⇒ T-9a/T-9b/T-9c ＋ 两腿，并入 **T-9** 块
//   ⑥ task_update 契约文本锁（描述与 schema 都写 createdBy / owner / claimedFrom 只读）⇒ 并入 T-3 块
//   ⑦ 零写入包装器 withZeroWrite：旧的 assertRejectNoWrite 调用点**全部**改成「包装 + 独立拒绝码断言」
//      （旧 grep 命中 21 行 = 1 处定义 + 20 处调用点，20 处全改）；抛错分支自证 ⇒ 并入 T-1 块（⑦）
//   ⑧ T-7③ 真实档改「能解析才断言」+ diagnostic 留痕；**读档路径可注入**（套件内跑到 diagnostic 分支 +
//      真档缺失不红，③-b）；loader 注入的不可解析腿 ⇒ 并入 T-7 块（④-b）
//   ⑨ commandArgsOf 谓词逐字（只认 m[1] === name，无 startsWith 兜底）⇒ 并入 T-20 块（**谓词层 + handler 层**）
//   ⑩ 注入行成本注释（`lib/index.mjs`，**纯注释**、行为零变化）—— 无新腿（既有 T-15 注入点断言照旧）
//   ⑤ 无代码改动（`lib/client.js` 早已拆 propsScope / scopeKey）—— 无腿
//   —— 批43（台账 t-3：摘要预算标定；同样**并入既有块** ⇒ 本档顶层 `test(` 数仍为 21）——
//   T-4c Top-N 截断可见（30 条活任务 ⇒ 「…还有 25 项」）        ⇒ 并入 T-4b 块
//   T-4d 预算边界（**768 标定锁**：≤768 全列 / >768 出尾串）    ⇒ 并入 T-5 块
//   T-4e 注入合计上限（**1150 标定值**；四分支逐条）            ⇒ 并入 T-5 块
//        ＋ 修复轮 3：④ 贴顶守卫 · 边界三腿 · 空段三腿 · 尾串计入预算腿 · ① 加固（保留 ≥2 行）
//   T-4f 跨模块契约锁（合法最坏 512 + 768 = 1281 > 1150 仍被裁）⇒ 并入 T-5 块
//   —— 批44（台账 t-8：docPaths 的「去重」补齐规则源 + 浏览器镜像 + 读面；同样**并入既有块** ⇒ 顶层 `test(` 仍 21）——
//   T-9d 规则源草稿校验：9 行含 1 重复 ⇒ 不报上限；9 行互异 ⇒ 报            ⇒ 并入 **T-9** 块
//   T-9e 读面：9 项含 1 重复 ⇒ 先去重再 slice ⇒ 8 条唯一路径                ⇒ 并入 **T-9** 块
//   T-9h 数字锁：10 行含 1 重复 ⇒「（当前 9 条）」；界面「已填 9 / 8」/「已填 8 / 8」⇒ 并入 **T-9** 块
//   T-9f/T-9g 静态文本锁：规则源 + 浏览器镜像 + 两处展示都含去重调用（不 eval bundle）⇒ 并入 **T-9** 块
//
// ★ 每条腿都带「变异自证」注释：说明**去掉哪一处实现会让该腿变红**（本仓纪律：腿必须咬得住实现）。
// ★ 每条腿都带**阳性/阴性对照**（防「恒红断言」与「恒真空断言」两种假绿）。
// ★ 本档只 import 仓内相对模块与 `node:` 内建（零宿主依赖、零新增依赖面——腿 T-15 静态断言）。
// ★ 本档**不执行任何外部命令**：全部是进程内的纯函数 / 文件系统 / 组件渲染断言，零网络、零 spawn。
//   （客户端渲染用 `node:vm` 空载真实 bundle + 一套带状态的 hook 桩——断言的是 `lib/client.js`
//    的**真实渲染分支**，不是复制的第二份实现。）
import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createContext, runInContext } from "node:vm"
import {
  ALLOWED_MIGRATIONS, DEFAULT_COPY_TEMPLATE, DIGEST_MAX_CHARS, EVENT_TYPES, GOAL_STATUSES, LEDGER_FILE, LEDGER_SCHEMA_VERSION, LEDGER_SUBDIR, MAX_DOC_PATHS, REJECT_CODES,
  TASK_STATUSES, UPDATABLE_FIELDS, applyGoalCreate, applyGoalUpdate, applyTaskClaim, applyTaskCreate, applyTaskTransition, applyTaskUpdate, applyTaskWork,
  detectSecretShape, isClaimableBy, isOwnedBy, isValidDocPathList, ownerOf, parseChecklistDoc, readTasksView,
  renderTaskDigest, resolveLedgerConfig, resolveTasksPath, serializeLedger, tasksFileSha256, workspaceRootOf,
  ensureLedgerGoalForSessionGoal, renderLedgerGoalsLine, syncLedgerGoalStatusForHost, ledgerStatusForHostPhase,
} from "../lib/tasks.mjs"
import { renderAntiDriftLine, resolveAntiDriftConfig } from "../lib/anti-drift.mjs"
import { CONFIG_API_PREFIX, INJECT_TOTAL_MAX_CHARS, assembleInjection, apply as applyPlugin, makeApiHandler, resolveCurrentGoal } from "../lib/index.mjs"
import { sessionState, dropSession } from "../lib/state.mjs"
// 2026-12-16 设计 v2.1：预算常量唯一源 / 提醒状态机 / lore 可选提示（纯函数+注入行为测试）。
import {
  INJECT_TOTAL_MAX_CHARS_ENGINEERING, INJECT_TOTAL_MAX_CHARS_V2_STANDARD, INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING,
  TASK_DIRECTIVE_MAX_CHARS, TASK_REMINDER_MAX_CHARS, LORE_HINT_MAX_CHARS,
  composeRuntimeInjection, buildTaskDirective,
} from "../lib/runtime-injection.mjs"
import { createTracker, noteStep, noteCommitted, shouldRemind, reminderText } from "../lib/task-reminder.mjs"
import { probeLoreAvailability, buildLoreHint, loreHintFor } from "../lib/lore-hint.mjs"
// 批 52（设计 §13#14）：规划便签的**会话作用域**折入本档 T-17（台账作用域腿——「A 的在做不成为
// B 的当前」只能在同一份台账的多会话读数上验；本档已有两会话夹具，故不新开顶层用例）。
import { buildPlanningCard } from "../lib/planning-card.mjs"
import { buildTaskClaimResult, buildTasksBoardPayload, makeTaskTools, readChecklistDocs, renderBoardText, renderTaskListText } from "../lib/tool-tasks.mjs"
import { TASK_ACTION_SET, TASK_TOOL_NAMES, buildTaskActionRoute, buildTaskReportRoute, taskToolSchemas } from "../lib/tool-tasks.mjs"
import { effectiveMsOf, foldWorkSessions, leafRatio, rollupGoalProgress, rollupTaskProgress, wallMsOf } from "../lib/task-progress.mjs"
import { buildTaskReport, formatDuration, renderReportMarkdown, reportRange } from "../lib/task-report.mjs"
import { TASK_COMMAND_DEFINITION_PREFIX, TASK_COMMAND_NAMES, commandArgsOf, registerTaskCommands } from "../lib/task-commands.mjs"
// 批 44（台账 t-8）：规则源的草稿校验（上限按**去重后**条数）——T-9d/T-9h 直测它。
import { ledgerDraftErrors as lgDraftErrors } from "../lib/ledger-config-text.mjs"

const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")

// ————————————— 夹具助手（每个用例一个独立工作区；用完即删） —————————————

/** 新建一次性工作区根（**它就是**台账的键 —— `resolveTasksPath` 只认它）。 */
function freshWs() {
  return mkdtempSync(join(tmpdir(), "thincoder-tasks-"))
}

/** 直接落一份台账文件（**仅测试用**：绕过写门造前置态；写门自身的零写入用 sha256 断言）。 */
function seedLedger(ws, tasks, rev = 0) {
  const dir = join(ws, LEDGER_SUBDIR)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, LEDGER_FILE), serializeLedger({ version: 1, rev, tasks }), "utf8")
}

/** 直接写任意文本（畸形输入腿用）。 */
function seedRaw(ws, text) {
  const dir = join(ws, LEDGER_SUBDIR)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, LEDGER_FILE), text, "utf8")
}

/** 一条合法条目的最小形状（字段与 `lib/tasks.mjs` 的 schema 对齐）。 */
function task(id, over = {}) {
  return {
    id, kind: "work", title: id + " 标题", status: "待办", check: "跑 X 看到 Y（判据）",
    evidence: null, blockedReason: null, blockedBy: null, priority: 0, why: null,
    createdAt: "2026-10-17T00:00:00.000Z", doneAt: null, ...over,
  }
}

/**
 * **零写入包装器**（批 42 ⑦；替换旧 helper「先跑完再核对」的事后形态）。
 * @pre  `ws` = 会话工作区；`fn` = **会尝试写盘**的函数（同步或异步都吃；抛错也照测）
 * @post 返回 `fn()` 的结果（thenable 则 await 后的值）
 * @post 期间文件字节变了 ⇒ 抛断言错误（腿红）；**`fn` 抛错时同样先断言零写入再把错误抛出去**
 *       （否则抛错分支上的 sha 断言被整个跳过 ⇒ 假绿）
 * @post 判据是**期间不变**（先取 sha → 跑 → 再取），不是「跑完之后再比一次」
 * 变异自证：删掉任一分支里的 `assert.equal(tasksFileSha256(ws), before, …)` ⇒ 让某条拒绝路径
 * 真写一次即红（catch 分支的删除 ⇒ 本档 T-1 ⑦ 的「先写再抛」腿红）。
 */
const withZeroWrite = async (ws, fn) => {
  const before = tasksFileSha256(ws)
  try {
    let r = fn()
    if (r && typeof r.then === "function") r = await r
    assert.equal(tasksFileSha256(ws), before, "**拒绝路径必须零写入**（文件 sha256 期间相同）")
    return r
  } catch (e) {
    assert.equal(tasksFileSha256(ws), before, "**拒绝路径（抛错分支）同样必须零写入**")
    throw e
  }
}

/** 拒绝断言（零写入不在这里 —— 它由上面的包装器在**操作期间**结构性保证）。 */
function assertRejectCode(result, code) {
  assert.equal(result?.ok, false, "该操作必须被拒（实测 " + JSON.stringify(result) + "）")
  if (code) assert.equal(result.code, code, "拒绝码必须点名（实测 " + result?.code + "：" + result?.reason + "）")
  assert.ok(REJECT_CODES.includes(result.code), "拒绝码必须在闭集内（实测 " + result.code + "）")
  return result
}

/** 建一条走到 `在做` 的任务（三条腿公用的前置：待办 → 已接手 → 在做）。 */
function toDoing(ws) {
  const c = applyTaskCreate(ws, { kind: "work", title: "修登录", check: "跑 login.test 全绿", expectedRev: 0 })
  assert.equal(c.ok, true, "前置建单必须成功：" + JSON.stringify(c))
  let r = applyTaskTransition(ws, { id: c.id, to: "已接手", expectedRev: c.rev })
  assert.equal(r.ok, true, "待办 → 已接手：" + JSON.stringify(r))
  r = applyTaskTransition(ws, { id: c.id, to: "在做", expectedRev: r.rev })
  assert.equal(r.ok, true, "已接手 → 在做：" + JSON.stringify(r))
  return { id: c.id, rev: r.rev }
}

// ═══════════════ T-1：无凭据 done ⇒ 拒且零写入（US-2） ═══════════════

test("T-1（US-2）: 无凭据的 done 被拒且零写入；有凭据才放行", async () => {
  const ws = freshWs()
  try {
    const t = toDoing(ws)
    // 阴性：无凭据 ⇒ 拒（操作**整个**包进零写入包装器 ⇒ 断言覆盖「期间不变」，不是事后核对）
    const bad = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: t.id, to: "完成", expectedRev: t.rev }))
    assertRejectCode(bad, "evidence-required")
    assert.ok(bad.reason.includes("凭据"), "拒写文案必须指路「完成必须留凭据」：" + bad.reason)
    assert.equal(readTasksView(ws).tasks[0].status, "在做", "被拒后状态**不能**前进")

    // 阳性对照（防恒红）：同一调用补上凭据 ⇒ 放行
    const g = applyTaskTransition(ws, { id: t.id, to: "完成", evidence: "跑了 node --test test/login.test.mjs：12/12 绿", expectedRev: t.rev })
    assert.equal(g.ok, true, "有凭据必须放行（否则本腿是恒红断言）：" + JSON.stringify(g))
    const v = readTasksView(ws)
    assert.equal(v.tasks[0].status, "完成")
    assert.ok(v.tasks[0].evidence.includes("12/12"), "凭据必须落盘")
    assert.ok(v.tasks[0].doneAt, "完成时刻必须记下")

    // ⑦ 包装器自身的**抛错分支**自证（批 42 · 评审 #4）：`fn` **先写再抛** ⇒ 包装器必须先断言
    //   零写入、再把错误抛出去。变异：删掉 catch 里的那条断言 ⇒ 抛出去的是原始的 "boom" ⇒ 本段红。
    const wsThrow = freshWs()
    try {
      seedLedger(wsThrow, [task("t-1")], 0)
      await assert.rejects(
        async () => { await withZeroWrite(wsThrow, () => { seedRaw(wsThrow, "被写坏了"); throw new Error("boom") }) },
        /零写入/,
        "fn 抛错时必须**先断言零写入**（否则 sha 断言被跳过 = 假绿）",
      )
      assert.equal(readFileSync(resolveTasksPath(wsThrow), "utf8"), "被写坏了", "夹具自证：fn 确实写过盘（否则本段恒真空）")
    } finally { rmSync(wsThrow, { recursive: true, force: true }) }
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：删掉 `applyTaskTransition` 里的 `to === "完成" && evidence === ""` 分支 ⇒ 第一次调用返回 ok:true
// ⇒ 本腿的 assertRejectCode 当场红（且包装器的零写入断言同时红，因为文件被改写）。

// ═══════════════ T-2：blocked 缺 reason / 缺 blockedBy ⇒ 拒（US-3 / US-4） ═══════════════

test("T-2（US-3 · US-4）: blocked 缺 reason、缺/错 blockedBy 均被拒且零写入", async () => {
  const ws = freshWs()
  try {
    const c = applyTaskCreate(ws, { kind: "work", title: "等批 R 落地", check: "对端提交后复核形状", expectedRev: 0 })
    assert.equal(c.ok, true, JSON.stringify(c))
    // ① 缺 reason
    const noReason = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: c.id, to: "卡住", blockedBy: "external", expectedRev: c.rev }))
    assertRejectCode(noReason, "reason-required")
    // ② 有 reason 但 blockedBy 缺失 / 非法
    const noBy = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: c.id, to: "卡住", reason: "对端还没提交", expectedRev: c.rev }))
    assertRejectCode(noBy, "blockedby-required")
    const badBy = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: c.id, to: "卡住", reason: "对端还没提交", blockedBy: "somebody", expectedRev: c.rev }))
    assertRejectCode(badBy, "blockedby-required")
    assert.ok(badBy.reason.includes("external") && badBy.reason.includes("self"), "文案必须给出两个合法朝向：" + badBy.reason)
    // ③ 阳性对照：两个朝向都能落地（先 external）
    const g = applyTaskTransition(ws, { id: c.id, to: "卡住", reason: "对端还没提交", blockedBy: "external", expectedRev: c.rev })
    assert.equal(g.ok, true, "合法 blocked 必须放行：" + JSON.stringify(g))
    const v = readTasksView(ws)
    assert.equal(v.blocked.length, 1, "卡住区必须有这一条")
    assert.equal(v.blocked[0].blockedBy, "external")
    assert.equal(v.blocked[0].blockedReason, "对端还没提交")
    // ④ self 朝向同样合法（解卡后回流程）
    const back = applyTaskTransition(ws, { id: c.id, to: "在做", expectedRev: v.rev })
    assert.equal(back.ok, true, "卡住 → 在做 必须放行：" + JSON.stringify(back))
    assert.equal(readTasksView(ws).tasks[0].blockedReason, null, "离开卡住 ⇒ 清卡住原因（防板面显示陈旧原因）")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：删掉 `to === "卡住"` 的两条前置（reason / blockedBy）⇒ 前两次调用返回 ok:true ⇒ sha256 断言红。

// ═══════════════ T-3：非法迁移被拒（全表逐对） ═══════════════

test("T-3: 非法迁移被拒（25 组逐对断言 = 迁移表本身）＋ 工具路径同门（越界键拒且零写入）", async () => {
  const ws = freshWs()
  try {
    // 谓词自证（防「表读错」的假绿）：待办 → 完成 不在表里，待办 → 已接手 在表里
    assert.ok(!ALLOWED_MIGRATIONS["待办"].includes("完成"), "自证：待办 → 完成 必须不在迁移表")
    assert.ok(ALLOWED_MIGRATIONS["待办"].includes("已接手"), "自证：待办 → 已接手 必须在迁移表")

    let checked = 0
    for (const from of TASK_STATUSES) {
      for (const to of TASK_STATUSES) {
        // 每个组合用**干净的**一份台账（rev=0），避免前一次成功迁移污染后续判定
        seedLedger(ws, [task("t-1", { status: from })], 0)
        const legal = ALLOWED_MIGRATIONS[from].includes(to)
        const runMigration = () => applyTaskTransition(ws, { id: "t-1", to, evidence: "凭据", reason: "原因", blockedBy: "self", expectedRev: 0 })
        if (legal) {
          const r = runMigration()
          assert.equal(r.ok, true, "合法迁移 " + from + " → " + to + " 必须放行：" + JSON.stringify(r))
        } else {
          assertRejectCode(await withZeroWrite(ws, runMigration), "illegal-migration")
        }
        checked++
      }
    }
    assert.equal(checked, TASK_STATUSES.length * TASK_STATUSES.length, "全表必须逐对走满（实测 " + checked + " 组）")

    // 非法状态名也在同一道门前被拒（不是「静默当成合法值」）
    seedLedger(ws, [task("t-1")], 0)
    const junk = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: "t-1", to: "已经做完了", expectedRev: 0 }))
    assertRejectCode(junk, "status-invalid")

    // —— 同一道门的另一半：`applyTaskUpdate` 的可改字段**闭集**（设计档 §六 FR-3 的后置）——
    // 设计档 §九 没有为 `applyTaskUpdate` 单列腿；它的后置与状态迁移同住一道写门 ⇒ 并入本腿（同一判据域）。
    seedLedger(ws, [task("t-1", { status: "在做" })], 0)
    assert.deepEqual([...UPDATABLE_FIELDS].sort(), ["check", "goalId", "note", "parentId", "priority", "progress", "title", "weight", "why"].sort(), "可改字段闭集是契约本身（v3 扩展 progress/note/goalId/parentId/weight）")
    // ① 命中只读字段 ⇒ **拒**（不是静默忽略）
    const roPatch = await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: "t-1", patch: { status: "完成", evidence: "偷偷写凭据" }, expectedRev: 0 }))
    assertRejectCode(roPatch, "field-not-updatable")
    assert.ok(roPatch.reason.includes("status") && roPatch.reason.includes("可改字段闭集"), "文案必须点名不可改字段与可改闭集：" + roPatch.reason)
    // ② 空 patch ⇒ 拒（不空转 rev）
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: "t-1", patch: {}, expectedRev: 0 })), "no-fields")
    // ③ 空标题 / 空判据 ⇒ 拒
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: "t-1", patch: { title: "   " }, expectedRev: 0 })), "title-required")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: "t-1", patch: { check: "" }, expectedRev: 0 })), "check-required")
    // ④ 不存在的条目 ⇒ 拒
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: "t-404", patch: { title: "x" }, expectedRev: 0 })), "id-missing")
    // ⑤ 阳性对照：合法 patch ⇒ 放行且真的改了
    const up = applyTaskUpdate(ws, { id: "t-1", patch: { title: "改过的标题", priority: 7 }, expectedRev: 0 })
    assert.equal(up.ok, true, "合法 patch 必须放行：" + JSON.stringify(up))
    const after = readTasksView(ws).tasks[0]
    assert.equal(after.title, "改过的标题")
    assert.equal(after.priority, 7)
    assert.equal(after.status, "在做", "改单**不得**动状态（状态只能走迁移门）")
    assert.equal(up.rev, 1, "成功改单 ⇒ rev+1")

    // —— ⑥ **工具路径**上的同一道门（定点修复：此前这条检查在工具面**不可达**）——
    // 旧实现把工具入参按白名单搬运成 `patch` ⇒ 越界键被**静默丢掉**、然后**写入成功**
    // （调用方以为改了状态，盘上什么都没发生）。现在工具层先判越界键 ⇒ **拒**。
    seedLedger(ws, [task("t-1", { status: "在做", title: "原标题" })], 0)
    const tools = makeTaskTools({ wsOf: () => ws, configOf: () => ({}), driftOf: () => null })
    const exec = { agent: { session: { id: "s-1" } } }
    const beforeTool = tasksFileSha256(ws)
    // ⑥-a **混合入参**（宿主实测的原始复现形态：合法字段 + 只读字段同来）⇒ 整单拒、**零写入**：
    //     旧实现只搬 `title` ⇒ 会「改标题 + 静默吞掉 status」并返回成功。
    const toolMixText = await tools.task_update.execute({ id: "t-1", title: "被改的标题", status: "完成" }, exec)
    assert.ok(toolMixText.includes("拒写") && toolMixText.includes("没有写入任何内容"),
      "混合入参（合法 + 只读）⇒ 必须**整单拒**（不是「只改合法那个」）：" + toolMixText)
    assert.ok(toolMixText.includes("status"), "拒写文案必须点名越界字段：" + toolMixText)
    assert.equal(tasksFileSha256(ws), beforeTool, "**工具路径零写入**（文件 sha256 前后相同）")
    assert.equal(readTasksView(ws).tasks[0].title, "原标题", "被拒后**合法字段也不得落盘**（整单拒）")
    // ⑥-b 只给只读字段（含 `evidence` —— 它只能由完成迁移写）⇒ 同样拒且点名
    const toolRoText = await tools.task_update.execute({ id: "t-1", status: "完成", evidence: "偷偷写凭据" }, exec)
    assert.ok(toolRoText.includes("拒写") && toolRoText.includes("status") && toolRoText.includes("evidence")
      && toolRoText.includes("可改字段闭集"),
      "拒写文案必须**逐个点名**越界字段与可改闭集：" + toolRoText)
    assert.ok(toolRoText.includes("field-not-updatable"), "拒因必须点名拒绝码（与写门同码）：" + toolRoText)
    assert.equal(tasksFileSha256(ws), beforeTool, "**工具路径同样零写入**（文件 sha256 前后相同）")
    assert.equal(readTasksView(ws).tasks[0].status, "在做", "被拒后状态不得前进")
    // 阳性对照（防「凡工具调用必拒」的假绿）：只给合法字段 ⇒ 工具路径照常放行、且落盘
    const toolOkText = await tools.task_update.execute({ id: "t-1", title: "工具路径改的标题" }, exec)
    assert.ok(toolOkText.includes("已改 t-1"), "合法字段必须照常放行：" + toolOkText)
    assert.equal(readTasksView(ws).tasks[0].title, "工具路径改的标题")
    // ★ 2026-10-17 缺陷修复（用户实测触发）：`task_add` 的 schema 描述面逐字写着 `'work' (default)`，
    //   但工具层曾把 `args?.kind` 原样透传 ⇒ **按描述省略 kind 会被门以 `kind-invalid` 拒**（我第一次调用就撞上）。
    //   ⇒ 省略 kind 必须等价于显式 `kind: "work"`（默认值落在工具层；门仍保持严格枚举，那是设计意图）。
    const addNoKind = await tools.task_add.execute({ title: "省略 kind 的一条", check: "建成即可（默认 work）" }, exec)
    assert.ok(addNoKind.includes("已建"), "省略 kind 必须能建成（schema 承诺了默认值）：" + addNoKind)
    const added = readTasksView(ws).tasks.find((x) => x.title === "省略 kind 的一条")
    assert.ok(added, "省略 kind 的那条必须真的落盘")
    assert.equal(added.kind, "work", "省略 kind ⇒ 必须默认 work（描述面与实现一致）")

    // —— ⑥ **契约文本锁**（批 42 · 设计档 §八「⑥ 的契约文本锁」）——
    // 上面两条拒写断言证明「越界键确实被拒」；这里钉住**模型可见面**也说了同一件事
    // （描述面与实现一致）：描述必须含「只读」+ createdBy / owner / claimedFrom 三个字段名。
    // 变异自证：删掉 tool-tasks.mjs 里那句「createdBy / owner / claimedFrom 只读」⇒ 本段红。
    const updDesc = String(tools.task_update.description ?? "")
    for (const word of ["只读", "createdBy", "owner", "claimedFrom"]) {
      assert.ok(updDesc.includes(word), "task_update 的**描述**必须含「" + word + "」（只读字段声明）：" + updDesc)
    }
    assert.ok(updDesc.includes("createdBy / owner / claimedFrom 只读"),
      "描述必须**逐字**写明这三个字段只读、本工具不接受：" + updDesc)
    // schema 面同一句（parameters 的 description）—— 工具描述与 schema 不许各说一套
    const updParamDesc = String(tools.task_update.parameters?.description ?? "")
    for (const word of ["只读", "createdBy", "owner", "claimedFrom"]) {
      assert.ok(updParamDesc.includes(word), "task_update 的 **schema** 也必须含「" + word + "」：" + updParamDesc)
    }
    // v3 终审 finding 6：goalId 的 schema 描述必须明确「null 解绑、空串被拒」（与写门 goal-invalid 一致，不再留不确定问句）
    const goalIdSchema = tools.task_update.parameters?.properties?.goalId
    assert.ok(goalIdSchema && typeof goalIdSchema.description === "string", "task_update schema 必须含 goalId 描述")
    assert.equal(goalIdSchema.nullable, true, "task_update.goalId 必须声明 nullable:true（null 才能解绑）")
    assert.ok(goalIdSchema.description.includes('send null (not \"\") to detach') && goalIdSchema.description.includes("empty string is rejected"),
      "goalId 描述必须逐字写明 send null (not \"\") to detach 与 empty string is rejected：" + goalIdSchema.description)
    assert.ok(!goalIdSchema.description.includes("?"), "goalId 描述不得保留不确定问句：" + goalIdSchema.description)
    assert.equal(taskToolSchemas.task_update.properties.goalId.description, goalIdSchema.description, "导出 schema 与工具参数使用同一份 goalId 描述")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：删掉 `ALLOWED_MIGRATIONS` 校验（只留状态合法性与凭据门）⇒ 「待办 → 完成」等非法组合会返回 ok:true
// ⇒ 本腿在这 25 组里必然红。⑥ 的变异自证：把 `strayArgKeys` 换成恒空数组（即退回「白名单静默搬运」）⇒
// 工具路径那次调用会**写入成功** ⇒ 三条断言同时红（拒写文案 / sha256 零写入 / 状态未前进）。

// ═══════════════ T-6：畸形输入（读面 fail-open / 写面 fail-closed） ═══════════════

test("T-6: 畸形 tasks.json ⇒ 读面不抛（fail-open）、写面拒（fail-closed）", async () => {
  const ws = freshWs()
  try {
    const cases = [
      ["JSON 解析失败", "{ 这不是 JSON"],
      ["顶层是数组", "[1,2,3]"],
      ["tasks 不是数组", JSON.stringify({ version: 1, rev: 0, tasks: { a: 1 } })],
      ["条目缺 status", serializeLedger({ version: 1, rev: 1, tasks: [{ id: "t-1", kind: "work", title: "x" }] })],
      ["条目 id 重复", serializeLedger({ version: 1, rev: 1, tasks: [task("t-1"), task("t-1", { title: "另一个" })] })],
    ]
    for (const [label, text] of cases) {
      seedRaw(ws, text)
      let view = null
      assert.doesNotThrow(() => { view = readTasksView(ws) }, label + "：读面**绝不抛**（fail-open）")
      assert.ok(view && Array.isArray(view.tasks), label + "：读面必须返回结构")
      assert.equal(view.malformed, true, label + "：必须如实标 malformed（畸形不是静默降级）")
      assert.ok(typeof view.trace === "string" && view.trace.length > 0, label + "：必须有「一行痕」：" + JSON.stringify(view.trace))
      // 写面 fail-closed：拒绝，且**零写入**
      const r = await withZeroWrite(ws, () => applyTaskCreate(ws, { kind: "work", title: "新任务", check: "判据", expectedRev: view.rev }))
      assertRejectCode(r, "malformed")
      assert.equal(readFileSync(resolveTasksPath(ws), "utf8"), text, label + "：畸形文件必须**逐字节**保持原样")
    }
    // 阳性对照（防「恒判畸形」）：合法文件 ⇒ malformed=false 且写门放行
    seedLedger(ws, [task("t-1")], 0)
    const good = readTasksView(ws)
    assert.equal(good.malformed, false, "合法文件不得被判畸形")
    assert.equal(good.trace, null)
    assert.equal(applyTaskCreate(ws, { kind: "work", title: "新任务", check: "判据", expectedRev: 0 }).ok, true,
      "合法文件上的建单必须放行（写门不是恒拒）")
    // 空集边界：文件不存在 ⇒ 合法空账本（不是畸形）
    const ws2 = freshWs()
    try {
      const empty = readTasksView(ws2)
      assert.equal(empty.malformed, false, "文件不存在 ⇒ 合法空账本")
      assert.deepEqual(empty.tasks, [])
      assert.equal(empty.rev, 0, "空账本 rev=0（与设计档 §6 前置一致）")
    } finally { rmSync(ws2, { recursive: true, force: true }) }
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：让读面直接 `JSON.parse(text)` 不兜 try/catch（或把 malformed 恒置 false）⇒ 本腿第一个 case 的
// doesNotThrow / malformed 断言红；删掉写门的 `loaded.malformed` 分支 ⇒ 写门会真的落盘覆盖畸形文件
// ⇒ 包装器的零写入断言（sha256 期间相同）红。

// ═══════════════ T-10：疑似凭据 ⇒ 拒写（非打码） ═══════════════

test("T-10（N-7）: evidence/reason 命中疑似凭据 ⇒ 拒写（不是打码）", async () => {
  const ws = freshWs()
  try {
    // 谓词自证（正负两侧都要能判）
    assert.equal(detectSecretShape("token=abcdefghijklmnop").hit, true, "自证①：赋值形态必须命中")
    assert.equal(detectSecretShape("跑了 node --test：12/12 绿").hit, false, "自证②：正常凭据文本不得命中")
    assert.equal(detectSecretShape("sha256 前后相同 3f2a1b" + "0".repeat(58)).hit, false,
      "自证③：**裸 sha256** 不得命中（本仓工作流鼓励在 evidence 里写 sha，误拒代价高于漏检）")

    const t = toDoing(ws)
    const leak = detectSecretShape("sk-live-ABCDEFGHIJKLMNOPQRSTUVWX")
    assert.equal(leak.hit, true, "自证④：sk- 形态必须命中")
    const before = readFileSync(resolveTasksPath(ws), "utf8")
    const r = await withZeroWrite(ws, () => applyTaskTransition(ws, {
      id: t.id, to: "完成",
      evidence: "跑了 node --test 后把 sk-live-ABCDEFGHIJKLMNOPQRSTUVWX 贴进来了",
      expectedRev: t.rev,
    }))
    assertRejectCode(r, "secret-suspected")
    const after = readFileSync(resolveTasksPath(ws), "utf8")
    assert.equal(after, before, "拒写必须是**零写入**（打码会把疑似凭据留在盘上，本设计明令不做）")
    assert.ok(!after.includes("sk-live"), "盘上不得出现该串（连打码形态都不许出现）")
    assert.ok(r.reason.includes("拒写"), "文案必须说清是「拒写」不是「打码」：" + r.reason)

    // reason 字段同族（卡住原因也是自由文本）
    const b = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: t.id, to: "卡住", reason: "AKIAIOSFODNN7EXAMPLE 过期了", blockedBy: "external", expectedRev: t.rev }))
    assertRejectCode(b, "secret-suspected")

    // 阳性对照：正常凭据照常放行（门不是恒拒）
    const g = applyTaskTransition(ws, { id: t.id, to: "完成", evidence: "跑了 login.test：12/12 绿；sha256 前后相同", expectedRev: t.rev })
    assert.equal(g.ok, true, "正常凭据必须放行：" + JSON.stringify(g))
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：把 `firstSecretHit` 从「拒」改成「打码后写入」⇒ 本腿的 sha256 / 逐字节 / 文案三条断言同时红；
// 把 SECRET_PATTERNS 清空 ⇒ 第一次拒写变成 ok:true ⇒ 红。

// ═══════════════ T-11：rev 冲突（D5 / §13.3 必做项）+ 跨会话读回（N-3） ═══════════════

test("T-11（N-2 · N-3 · D5）: 陈旧 expectedRev ⇒ 拒且零写入 + fail-loud；合法 rev ⇒ 放行；跨会话读回", async () => {
  const ws = freshWs()
  try {
    // 两个会话各自读一次（同一 rev）—— 这正是真实部署的形态（用户原话：「还有别的会话在工作」）
    const sessionA = readTasksView(ws).rev
    const sessionB = readTasksView(ws).rev
    assert.equal(sessionA, sessionB, "两个会话冷读同一份空账本 ⇒ 同一 rev")

    const a = applyTaskCreate(ws, { kind: "work", title: "会话 A 建的单", check: "判据 A", expectedRev: sessionA })
    assert.equal(a.ok, true, JSON.stringify(a))
    const afterA = tasksFileSha256(ws)

    // B 拿**陈旧** rev 写 ⇒ 必须拒，且**一个字节都不能动**
    const b = await withZeroWrite(ws, () => applyTaskCreate(ws, { kind: "work", title: "会话 B 建的单", check: "判据 B", expectedRev: sessionB }))
    assertRejectCode(b, "rev-conflict")
    assert.equal(tasksFileSha256(ws), afterA, "冲突写必须零写入（原子写只防半文件，**不防丢更新**——D5）")
    assert.ok(b.reason.includes("其他会话"), "fail-loud 文案必须点名冲突来源：" + b.reason)
    assert.ok(b.reason.includes("你的 rev=" + sessionB), "文案必须给出「你的 rev」：" + b.reason)
    assert.ok(b.reason.includes("盘上 rev=1"), "文案必须给出「盘上 rev」（会话 A 写后 = 1）：" + b.reason)

    // 阳性对照（防「凡写必拒」的假绿）：B 重新读到最新 rev 后写 ⇒ 放行
    const b2 = applyTaskCreate(ws, { kind: "work", title: "会话 B 重试", check: "判据 B", expectedRev: readTasksView(ws).rev })
    assert.equal(b2.ok, true, "读到最新 rev 后必须放行：" + JSON.stringify(b2))

    // rev 号缺失 / 非法 ⇒ 同一族前置拒绝（不猜、不静默用盘上值）
    const noRev = await withZeroWrite(ws, () => applyTaskCreate(ws, { kind: "work", title: "x", check: "y" }))
    assertRejectCode(noRev, "expected-rev-invalid")

    // 跨会话 / 跨重启读回（N-3）：**新的一次读**（等价于另一个进程冷启动）必须看到同一份台账
    const fresh = readTasksView(ws)
    assert.deepEqual(fresh.tasks.map((t) => t.title).sort(), ["会话 A 建的单", "会话 B 重试"])
    assert.equal(fresh.rev, 2, "两次成功写 ⇒ rev 递增到 2（每次都 +1）")

    // 落点断言（设计档 §7.1「严禁照搬 goal-criteria 落点」的机器形态）：
    // 台账必须落在**工作区内**的 `.thincoder/tasks.json`，且**与 DSH_HOME 无关**（profile 根变了也不动）。
    const p = resolveTasksPath(ws)
    assert.equal(p, join(resolve(ws), LEDGER_SUBDIR, LEDGER_FILE), "落点必须是 <工作区根>/.thincoder/tasks.json")
    assert.ok(p.startsWith(resolve(ws)), "台账必须住在工作区内（绑工作区 ⇒ 跨会话/跨重启存活）")
    assert.equal(existsSync(p), true)
    const savedHome = process.env.DSH_HOME
    try {
      process.env.DSH_HOME = join(tmpdir(), "thincoder-not-a-profile-root")
      assert.equal(resolveTasksPath(ws), p, "★ DSH_HOME 变化**不得**影响台账落点（键控按工作区根，自建）")
      assert.equal(workspaceRootOf(ws), resolve(ws))
      assert.equal(workspaceRootOf("   "), null, "空 cwd ⇒ 不可解析（**不得**回落到 process.cwd()）")
      assert.equal(resolveTasksPath(null), null, "无工作区 ⇒ 路径为 null（写门随后拒 ws-unresolvable）")
    } finally {
      if (savedHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = savedHome
    }
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：删掉写门的 `loaded.file.rev !== expectedRev` 分支 ⇒ B 的陈旧写会成功、rev 变成 2 ⇒
// assertRejectCode 与包装器的零写入断言同时红；把键控改成读 DSH_HOME ⇒ 最后一段的 DSH_HOME 断言红。

// ═══════════════ T-4b：注入行 ⊆ 看板（US-5 ② / §13.4 收紧后的口径） ═══════════════

/** 从注入摘要里抽出「id[状态]」条目（摘要的自证形态：每条都自带 id 与状态，故可逐条比对）。 */
function digestEntries(text) {
  return [...String(text ?? "").matchAll(/(t-\d+)\[([^\]]+)\]/g)].map((m) => ({ id: m[1], tag: m[2] }))
}

test("T-4b（US-5 ②）: 注入摘要列出的每条 ∈ 看板集合且状态一致（**不要求全等**）", () => {
  const ws = freshWs()
  try {
    const seeded = []
    for (let i = 1; i <= 14; i++) {
      seeded.push(task("t-" + i, { kind: i % 3 === 0 ? "decision" : "work", title: "第 " + i + " 项：这一条的标题刻意写长一点，用来把注入摘要的预算顶出去", status: i % 4 === 0 ? "在做" : "待办" }))
    }
    seeded.push(task("t-20", { status: "卡住", blockedBy: "self", blockedReason: "手上有别的活", title: "等自己动手" }))
    seeded.push(task("t-21", { status: "完成", evidence: "跑了 12/12 绿", title: "已收口的一条" }))
    seedLedger(ws, seeded, 7)

    const view = readTasksView(ws) // ← **独立再读一次**（渲染用的那一份也是新读的，两者必须一致）
    const digest = renderTaskDigest(readTasksView(ws))
    const entries = digestEntries(digest)
    assert.ok(entries.length > 0, "夹具必须真的产出摘要行（否则本腿是恒真空断言）：" + JSON.stringify(digest))
    assert.ok(entries.length < view.tasks.length,
      "★ 摘要必须**有界**（⊆ 看板，不是全等——§13.4）：列出 " + entries.length + " 条 / 账本 " + view.tasks.length + " 条")

    const byId = new Map(view.tasks.map((t) => [t.id, t]))
    for (const e of entries) {
      const t = byId.get(e.id)
      assert.ok(t, "摘要列出的每条必须 ∈ 看板集合（编造 ⇒ 红）：" + e.id)
      assert.ok(e.tag === t.status || e.tag.startsWith(t.status + "/"),
        "状态必须与看板一致：" + e.id + " 摘要=" + JSON.stringify(e.tag) + " 看板=" + JSON.stringify(t.status))
    }
    // 变异自证（**可执行的负控**）：往摘要里编造一条看板没有的 ⇒ 同一谓词必须判红
    const faked = digest + "\n■ t-999[在做] 编造的任务（看板上没有这一条）"
    const stray = digestEntries(faked).filter((e) => !byId.has(e.id))
    assert.deepEqual(stray.map((e) => e.id), ["t-999"], "自证①：编造条目必须被同一谓词判红")
    // 自证②：把摘要里的状态标签改成与看板不符的值 ⇒ 同一谓词同样判红
    const mismatched = digestEntries(digest)
      .map((e) => ({ id: e.id, tag: "完成" }))
      .filter((e) => { const t = byId.get(e.id); return !(e.tag === t.status || e.tag.startsWith(t.status + "/")) })
    assert.ok(mismatched.length > 0, "自证②：状态错配必须被判红（该夹具里摘要列出的条目都不在『完成』态）")

    // ——— T-4c（批 43 / 台账 t-3 · FR-2/D-3）：**Top-N 截断必须可见**（并入本块，不新开顶层 test）———
    // 30 条活任务 ⇒ 列 5 条 + 「…还有 25 项」。旧口径 `listable = candidates.length`（= Top-N 后的 5）
    // ⇒ pending 恒 0 ⇒ 尾串消失（25 条静默丢失）⇒ 本段红。
    const thirty = []
    for (let i = 1; i <= 30; i++) thirty.push(task("t-" + i, { title: "第 " + i + " 条活任务" }))
    seedLedger(ws, thirty, 11)
    const capped = renderTaskDigest(readTasksView(ws))
    assert.ok(capped.includes("\n…还有 25 项"),
      "Top-N 之外的 25 条必须**可见**（不得静默消失）：" + JSON.stringify(capped.slice(-40)))
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：让 `renderTaskDigest` 不读 view 而自己编造条目（或把状态标签写成常量）⇒ 上面两条断言红。

// ═══════════════ T-5：摘要纯确定性 + 有界 + 空集不出段（N-5 / FR-4） ═══════════════

test("T-5（N-5）: renderTaskDigest 逐字节确定性、无时间戳/百分比/步数、超预算以『…还有 N 项』收尾", () => {
  const ws = freshWs()
  try {
    // 全序夹具：两条**同优先级**的决策项 t-9 / t-10 ⇒ 必须按 id **数值**升序（t-9 在 t-10 前）
    seedLedger(ws, [
      task("t-10", { kind: "decision", priority: 5, title: "第二决策" }),
      task("t-9", { kind: "decision", priority: 5, title: "第一决策" }),
      task("t-3", { kind: "decision", priority: 9, title: "高优先级决策" }),
      task("t-1", { status: "在做", title: "在办的一条" }),
      task("t-2", { status: "完成", evidence: "跑了 12/12 绿", title: "已完成的一条" }),
    ], 3)
    const v1 = readTasksView(ws)
    const a = renderTaskDigest(v1)
    const b = renderTaskDigest(v1)
    assert.equal(a, b, "同 view 连调两次必须**逐字节相同**")
    assert.equal(renderTaskDigest(readTasksView(ws)), a, "同盘内容的重读 ⇒ 同样输出（不依赖调用时刻）")

    // 禁项：时间戳 / 百分比 / 步数（批 34 A-6 同款口径）
    assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(a), "不得含 ISO 时间戳：" + a)
    assert.ok(!a.includes("%"), "不得含百分比")
    assert.ok(!/(第\s*\d+\s*步|\d+\s*步)/.test(a), "不得含步数")
    assert.ok(!/\b\d{2}:\d{2}\b/.test(a), "不得含时刻")

    // 全序：决策区内 t-3(优先级 9) → t-9 → t-10（同优先级按**数值** id 升序，不是字典序）
    const idsInOrder = [...a.matchAll(/◆ (t-\d+)\[/g)].map((m) => m[1])
    assert.deepEqual(idsInOrder, ["t-3", "t-9", "t-10"], "决策项全列且全序（priority 降序 → id 数值升序）：" + JSON.stringify(idsInOrder))

    // 有界 + 收尾尾巴
    const many = []
    for (let i = 1; i <= 40; i++) many.push(task("t-" + i, { kind: "decision", title: "第 " + i + " 条标题刻意写得足够长，好把 768 的预算顶出去，验证尾巴" }))
    seedLedger(ws, many, 9)
    const long = renderTaskDigest(readTasksView(ws))
    assert.ok(long.length <= DIGEST_MAX_CHARS, "必须有界（≤" + DIGEST_MAX_CHARS + " 实测 " + long.length + "）：" + long.slice(0, 80))
    assert.ok(/…还有 \d+ 项$/.test(long), "超预算必须以『…还有 N 项』收尾（不是截断半句）：" + long.slice(-40))
    const shown = digestEntries(long).length
    const claimed = Number(/…还有 (\d+) 项$/.exec(long)[1])
    assert.equal(shown + claimed, 40, "「列出 + 还有」必须等于总数（不许静默丢项）：" + shown + " + " + claimed)

    // ——— T-4d（批 43 · FR-1）：**768 是标定锁**（与 T-5 的「有界锁」<= DIGEST_MAX_CHARS 不是一回事）———
    // 边界两向都要：≤768 全列（无尾串）/ >768 出尾串。这里**有意写 768 字面量**：改常量必须同步改本腿。
    // 变异自证：把 DIGEST_MAX_CHARS 改回 512 ⇒ 恰好 768 的样本立刻出尾串 ⇒ 第一条断言红。
    /** 造一个输出恰好 target 字符的摘要视图（单条决策项，标题长度到输出长度是线性的）。 */
    const digestOfLength = (target) => {
      const baseView = (title) => ({
        tasks: [task("t-1", { kind: "decision", title })],
        decisions: [task("t-1", { kind: "decision", title })],
        active: [], blocked: [], done: [], rev: 0,
      })
      const probe = renderTaskDigest(baseView(""))
      const titleLen = target - probe.length
      assert.ok(titleLen >= 0, "目标长度不得小于摘要头（" + target + " < " + probe.length + "）")
      return renderTaskDigest(baseView("x".repeat(titleLen)))
    }
    const atCap = digestOfLength(768)
    assert.equal(atCap.length, 768, "标定锁：恰好 768 字符的样本必须原样全列（实测 " + atCap.length + "）")
    assert.ok(!atCap.includes("…还有"), "≤768 必须**全列**（不得出尾串）：" + atCap.slice(-40))
    const overCap = digestOfLength(769)
    assert.ok(/…还有 \d+ 项$/.test(overCap), ">768 必须以尾串收尾（768 是标定锁）：" + overCap.slice(-40))

    // ——— T-4f（批 43 · 副轨评审 #2）：**跨模块契约锁** —— 合法最坏组合 1281 > 1150 仍被裁剪 ———
    // 两侧硬顶：anti-drift `LINE_MAX_CHARS = 512`（`lib/anti-drift.mjs:820`，**未导出**）与摘要
    // `DIGEST_MAX_CHARS = 768`（本档已 import）。**两段都合法**时和 = 512 + 1 + 768 = 1281 > 1150
    // ⇒ 合计上限必须咬得住这个组合（512 只能在此复述字面量：对侧常量未导出）。
    // 变异自证：把 `INJECT_TOTAL_MAX_CHARS` 改回 1281 ⇒ 1281 不再超限、裁剪分支消失 ⇒ 本段红
    //   （夹具前提 1281 > 上限先报，其后的「长度 ≤ 1150」与「带尾串」两条也会各自红）。
    //   ★ 本段**排在最前**：变异①（1281）时它先报红，定位直接指向「合计上限没咬住两侧硬顶」。
    const adF = "F".repeat(512)
    const taskF = digestOfLength(768)
    assert.equal(adF.length, 512, "夹具锁：anti-drift 行硬顶 512（与 lib/anti-drift.mjs:820 同步）")
    assert.equal(taskF.length, 768, "夹具锁：摘要硬顶 768（与 DIGEST_MAX_CHARS 同步）")
    assert.ok(adF.length + 1 + taskF.length > INJECT_TOTAL_MAX_CHARS,
      "夹具前提：合法最坏组合必须超过合计上限（" + (adF.length + 1 + taskF.length) + " > " + INJECT_TOTAL_MAX_CHARS + "）")
    const rF = assembleInjection(adF, taskF)
    assert.ok(rF.length <= 1150, "合法最坏组合也必须被裁到 1150 内（实测 " + rF.length + " ≤ 1150）")
    assert.ok(rF.includes("（摘要已截断）"), "合法最坏组合必须触发裁剪并带尾串：" + JSON.stringify(rF.slice(-30)))

    // ——— T-4e（批 43 · FR-3 / D-4）：注入行合计上限 = **1150（标定值，非派生量）** ———
    // 为什么不是 768 + 512 + 1 = 1281：两段各有硬顶（adLine ≤ 512、摘要 ≤ 768）⇒ 合法和恒 ≤ 1281
    // ⇒ 以 1281 为上限时裁剪分支**生产永远不可达 = 假保护**（旧夹具只能用 896〔> 摘要硬顶〕才触发）。
    // 1150 才咬得住：adLine 512 时摘要可用 628；adLine 典型 245 时摘要仍可拿满 768；500 + 700 = 1201 > 1150。
    // ① 合法两段 500 + 700 = 1201 > 1150 ⇒ **真触发裁剪**（首行必留 · 不切半行 · 不跳行）+ 单行尾串；
    //   adLine 整行保留。★ 两段都合法（500 ≤ 512、700 ≤ 768）—— 副轨评审 #1 明令不得再用 896：
    //   896 > 摘要硬顶 768 是**非法输入**，那种腿只证明函数对非法输入可用。
    //   变异自证：把上限改回 1281 ⇒ 1201 不再超限 ⇒ 本段红（夹具前提先报，尾串断言其后也会红）。
    const adA = "A".repeat(500)
    const taskA = ["[摘要头]", ...Array.from({ length: 5 }, () => "y".repeat(138))].join("\n")
    assert.equal(taskA.length, 700, "夹具锁：摘要侧必须恰好 700 字符（实测 " + taskA.length + "）")
    assert.ok(adA.length + 1 + taskA.length > INJECT_TOTAL_MAX_CHARS,
      "夹具前提：500 + 1 + 700 = 1201 必须真的超过合计上限（实测 " + (adA.length + 1 + taskA.length) + "）")
    const rA = assembleInjection(adA, taskA)
    assert.ok(rA.length <= INJECT_TOTAL_MAX_CHARS, "合计必须 ≤" + INJECT_TOTAL_MAX_CHARS + "（实测 " + rA.length + "）")
    assert.ok(rA.startsWith(adA + "\n"), "adLine 必须**逐字完整**且排在最前（不砍 anti-drift 行）")
    assert.ok(rA.endsWith("\n…（摘要已截断）"), "裁剪后的摘要必须带单行尾串「（摘要已截断）」：" + JSON.stringify(rA.slice(-30)))
    const keptText = rA.slice(adA.length + 1).replace(/\n…（摘要已截断）$/, "")
    const keptLines = keptText.split("\n")
    const budgetA = INJECT_TOTAL_MAX_CHARS - adA.length - 1 - 1 - "…（摘要已截断）".length
    assert.equal(keptLines[0], "[摘要头]", "首行必须保留（rev/计数那行）")
    assert.ok(keptLines.length < 6, "必须真的裁掉至少一行（否则尾串就是假裁剪）：保留 " + keptLines.length + " / 6 行")
    // ★ 加固（修复轮 3 · 评审指出的测试盲区）：旧断言「只留首行」也全绿（1 < 6）⇒ 必须证明
    //   **真的按行装填**：保留 ≥2 行，且保留字符数落在 (首行长度, 扣尾串预算] 区间。
    //   变异自证：把裁剪循环退化成「只保留首行」⇒ 下面第一条立刻红；把预算放宽到 ≥ 两行的容量
    //   但仍只装首行 ⇒ 第二条红。
    assert.ok(keptLines.length >= 2,
      "必须真的按行装填（保留的行数 ≥ 2，不是退化到只留首行）：保留 " + keptLines.length + " 行")
    assert.ok(keptText.length > keptLines[0].length && keptText.length <= budgetA,
      "保留部分的字符数必须落在 (首行 " + keptLines[0].length + ", 预算 " + budgetA + "] 区间（实测 " + keptText.length + "）")
    for (const line of keptLines.slice(1)) assert.equal(line.length, 138, "不得切半行（每行都必须是完整的 138 字符）：" + line.length)
    // ② 反向腿（评审 #5）：575 + 400 ⇒ 976 ≤ 1150 **未超限** ⇒ 摘要部分与 renderTaskDigest 输出**逐字相同**
    //   （防裁剪器误伤正常路径）。变异自证：把上限改成 900 ⇒ 976 被误裁 ⇒ 本段红
    //   （上限 900 时 T-4f 与 ① 仍绿 ⇒ 红点正落在反向腿上，定位直接）。
    const adB = "B".repeat(575)
    const taskB = digestOfLength(400)
    assert.equal(taskB.length, 400, "反向腿夹具必须是 400 字符的真实摘要（实测 " + taskB.length + "）")
    const rB = assembleInjection(adB, taskB)
    assert.equal(rB, adB + "\n" + taskB, "未超限 ⇒ 必须**原样拼接**（逐字），裁剪器不得碰正常路径")
    assert.equal(rB.slice(adB.length + 1), taskB, "摘要部分必须与 renderTaskDigest 输出**逐字相同**")
    // ③ adLine 自身 ≥ 上限 ⇒ 输出**恰为 adLine**（不拼半行、不留残句）
    const adC = "C".repeat(INJECT_TOTAL_MAX_CHARS + 1) // 构造在上限之上（1150 时 = 1151 ≥ 1150）
    assert.ok(adC.length >= 1150, "夹具锁：adLine 长度必须 ≥ 1150（实测 " + adC.length + "）")
    assert.equal(assembleInjection(adC, digestOfLength(200)), adC, "adLine 自身超限 ⇒ 只返回 adLine")
    // ④ taskLine 首行就放不下 ⇒ 输出 = adLine + 单行「（摘要已截断）」（不带残行）
    const adD = "D".repeat(500)
    const taskD = "z".repeat(800) + "\n次行"
    assert.equal(assembleInjection(adD, taskD), adD + "\n…（摘要已截断）", "首行放不下 ⇒ adLine + 单行尾串")

    // ——— 修复轮 3（🔴 分支④ 贴顶仍超上限）：边界腿 · 空段腿 · 尾串预算腿 ———
    // 尾串逐字与 `lib/index.mjs` 的 `INJECT_CLIP_TAIL` 同步（该常量未导出）。
    const CLIP_TAIL = "…（摘要已截断）"
    // (a) **边界腿**：adLine ∈ [上限−8, 上限−1] 是危险区间 —— budget = 上限 − ad − sep − 1 − 尾串
    //   为负，旧实现分支④ 直接返回「ad + 换行 + 尾串」⇒ 总长 > 上限（1150 实测：1142→1151 / 1149→1158），
    //   违反函数头自己的 @post。新守卫：连「ad + 分隔 + 尾串」都超上限 ⇒ 直接返回 adLine。
    //   变异自证：删掉分支④ 的贴顶守卫 ⇒ 循环首次迭代的长度腿即红（三条上限−k 同构；断言中止于首条）。
    for (const back of [5, 8, 1]) {
      const adEdge = "E".repeat(INJECT_TOTAL_MAX_CHARS - back)
      const rEdge = assembleInjection(adEdge, digestOfLength(200))
      assert.ok(rEdge.length <= INJECT_TOTAL_MAX_CHARS,
        "贴顶 adLine（上限−" + back + " = " + adEdge.length + "）也必须 ≤ 上限（实测 " + rEdge.length + "）")
      assert.equal(rEdge, adEdge, "贴顶时宁可没有摘要，也不留超限串（上限−" + back + "）")
    }
    // (b) **空段腿**：不加分隔符、不留悬空换行（与旧 filter+join 注入点逐字相同）。
    //   变异自证：把空段处理改回无脑 `join("\n")` ⇒ 下面三条相等腿各自红。
    const taskEmpty = digestOfLength(120)
    assert.equal(assembleInjection("", taskEmpty), taskEmpty, "adLine 为空 ⇒ 直接返回 taskLine（无前导换行）")
    const adEmpty = "G".repeat(300)
    assert.equal(assembleInjection(adEmpty, ""), adEmpty, "taskLine 为空 ⇒ 直接返回 adLine（无尾随换行）")
    assert.equal(assembleInjection("", ""), "", "两段皆空 ⇒ 空串（不是换行）")
    // (c) **尾串预算腿**：budget **必须扣掉尾串**（上限 − ad − sep − 1 − 尾串长度）——
    //   夹具让「不扣尾串」会多保留一行（8 字符 = 尾串长度）：
    //   ad = 512 ⇒ 扣尾串预算 628 / 不扣尾串 636；「首行 1 + 第二行 300 + 第三行 330」= 633
    //   ⇒ 恰好落在 (628, 636] 窗口 ⇒ 扣尾串只留 2 行，不扣尾串会多留第三行。
    //   变异自证：budget 不扣尾串 ⇒ 本组必红（实测首个命中是总长断言：1155 > 1150）。
    const adH = "H".repeat(512)
    const hLine2 = "2".repeat(300)
    const hLine3 = "3".repeat(330)
    const taskH = ["R", hLine2, hLine3, "4".repeat(50)].join("\n")
    const budgetH = INJECT_TOTAL_MAX_CHARS - adH.length - 1 - 1 - CLIP_TAIL.length
    assert.equal(budgetH, 628, "夹具锁：ad=512 时扣掉尾串后的摘要预算 = 628（实测 " + budgetH + "）")
    assert.ok(adH.length + 1 + taskH.length > INJECT_TOTAL_MAX_CHARS,
      "夹具前提：512 + 1 + " + taskH.length + " 必须真的超过合计上限")
    const rH = assembleInjection(adH, taskH)
    const keptH = rH.slice(adH.length + 1).replace(/\n…（摘要已截断）$/, "")
    const keptHLines = keptH.split("\n")
    assert.ok(rH.length <= INJECT_TOTAL_MAX_CHARS, "尾串预算夹具也必须 ≤ 上限（实测 " + rH.length + "）")
    assert.equal(keptHLines.length, 2,
      "尾串必须计入预算：第三行按扣尾串预算（" + budgetH + "）放不下 ⇒ 只保留 2 行（实测 " + keptHLines.length + " 行；不扣尾串会多留一行）")
    assert.ok(keptH.length <= budgetH, "保留部分必须 ≤ 扣掉尾串后的预算（实测 " + keptH.length + " ≤ " + budgetH + "）")
    const threeLines = keptH.length + 1 + hLine3.length
    assert.ok(threeLines > budgetH && threeLines <= budgetH + CLIP_TAIL.length,
      "夹具判别力：三行合计必须落在 (" + budgetH + ", " + (budgetH + CLIP_TAIL.length) + "]（实测 " + threeLines + "）")
    // ★ 标定锁放最后：上面每条腿先按自己的机制报红（变异定位更准），本行再把数值钉死
    //   （只改数值不动机制 ⇒ 前面的腿可能全绿，例如 1100；本行必红 ⇒ 标定值不可漂移）。
    assert.equal(INJECT_TOTAL_MAX_CHARS, 1150, "合计上限必须是**标定值** 1150（派生量 1281 恒不可触发 = 假保护，见 D-4）")

    // 空集 / 关闭态 ⇒ 空串（该段**不出现**）
    assert.equal(renderTaskDigest({ tasks: [], decisions: [], active: [], blocked: [], done: [], rev: 0 }), "", "空集 ⇒ 空串")
    assert.equal(renderTaskDigest(null), "", "畸形入参 ⇒ 空串（fail-open）")
    assert.equal(renderTaskDigest(readTasksView(ws), { mode: "off" }), "", "ledger.mode=off ⇒ 该段不出现（US-9）")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：在摘要里混入 `Date.now()`（或百分比/步数）⇒ 前两条确定性/禁项断言之一立刻红；
// 把「…还有 N 项」改成硬 `slice(0, 512)`（截断半句）⇒ 尾巴正则与「列出+还有=总数」两条红。

// ═══════════════ T-15：零新增依赖面 + 零宿主复用（静态断言，FR-10） ═══════════════

/** 递归收集 `lib/` 下的代码档（.mjs / .js）——**代码**面；文档不在本腿域内。 */
function libCodeFiles(dir = join(PLUGIN_DIR, "lib"), out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name)
    if (e.isDirectory()) libCodeFiles(full, out)
    else if ([".mjs", ".js"].includes(extname(e.name))) out.push(full)
  }
  return out
}

test("T-15（N-6 · FR-10）: 零新增依赖、零宿主 import、零 todo_write 调用点、零 todos 投影读取、客户端 inject 不变", () => {
  // ① 依赖面逐字不变（本仓零依赖：`dependencies` 键必须**不存在**）
  const pkg = JSON.parse(readFileSync(join(PLUGIN_DIR, "package.json"), "utf8"))
  assert.equal(pkg.dependencies, undefined, "package.json 不得出现 dependencies（零新增运行时依赖，N-6）")
  // ★ 2026-12-09 补：批 57 新增了 `npm run release`（发版脚本自动避让），本锁的期望面同步
  //   —— 旧值 ["release:check","test"] 在加了 release 之后恒红（那是漏同步，不是真漂移）。
  assert.deepEqual(Object.keys(pkg.scripts).sort(), ["release", "release:check", "test"], "scripts 面不得漂移")

  // ② 宿主半边：批 36 触碰的档里，导入说明符只允许 `node:` 内建与仓内相对路径
  const hostFiles = [
    "lib/tasks.mjs", "lib/tool-tasks.mjs", "lib/index.mjs",
    // 2026-12-16 v2.1 新叶子：同受「仅 node: 内建与相对路径导入」静态面约束。
    "lib/runtime-injection.mjs", "lib/task-reminder.mjs", "lib/lore-hint.mjs",
  ]
  const bare = []
  for (const rel of hostFiles) {
    const src = readFileSync(join(PLUGIN_DIR, rel), "utf8")
    for (const m of src.matchAll(/^\s*import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gm)) {
      const spec = m[1]
      if (!spec.startsWith("node:") && !spec.startsWith(".")) bare.push(rel + " → " + spec)
    }
  }
  assert.deepEqual(bare, [], "宿主半边不得新增宿主/第三方 import 说明符（只许 node: 与相对路径）：" + JSON.stringify(bare))
  // 新叶子依赖方向与注册面静态约束（D-A8 / B1）：零环、零注册符号、零 getAll 回退。
  const leafSrc = (rel) => readFileSync(join(PLUGIN_DIR, rel), "utf8")
  const riSrc = leafSrc("lib/runtime-injection.mjs")
  const trSrc = leafSrc("lib/task-reminder.mjs")
  const lhSrc = leafSrc("lib/lore-hint.mjs")
  assert.ok(!/^\s*import\s/m.test(riSrc) && !/^\s*import\s/m.test(trSrc), "runtime-injection / task-reminder 必须零本地依赖（甚至零 import）")
  const lhImports = [...lhSrc.matchAll(/^\s*import\s[^"']*?["']([^"']+)["']/gm)].map((m) => m[1]).sort()
  assert.deepEqual(lhImports, ["./runtime-injection.mjs", "node:fs", "node:path"].sort(), "lore-hint 只允许 node:fs / node:path / runtime-injection 常量")
  for (const [label, src] of [["runtime-injection", riSrc], ["task-reminder", trSrc], ["lore-hint", lhSrc]]) {
    for (const banned of ["tools.register(", "systemPrompt.section(", "systemPrompt.context(", "getAll(", "ctx.on("]) {
      assert.ok(!src.includes(banned), label + " 不得出现注册/探测回退符号：" + banned)
    }
    assert.ok(!/from\s+["']\.\/(?:index|task-reminder|lore-hint)\.mjs["']/.test(src), label + " 不得反向导入入口/兄弟叶子形成环")
  }
  assert.ok(!riSrc.includes("from \"../lib/index.mjs\"") && !lhSrc.includes("index.mjs"), "叶子不得导入入口")
  const idxSrcForLeaves = leafSrc("lib/index.mjs")
  assert.ok(!/export\s+const\s+INJECT_TOTAL_MAX_CHARS\s*=/.test(idxSrcForLeaves), "index 不得保留旧预算上限第二份字面量")
  assert.ok(idxSrcForLeaves.includes("export { INJECT_TOTAL_MAX_CHARS, INJECT_TOTAL_MAX_CHARS_ENGINEERING }"), "index 必须 re-export 旧上限常量")
  // 谓词自证（防「正则写错 ⇒ 恒空」的假绿）
  assert.deepEqual([...'import x from "@deepseek-ai/dsh-tools"'.matchAll(/^\s*import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]),
    ["@deepseek-ai/dsh-tools"], "自证：裸说明符必须能被同一正则抓到")

  // ③④ 零宿主复用：**代码面**（lib/ 全部代码档）零 todo_write 调用点 / 零 todos 投影读取
  //   ★ 口径（**权威定义 = 设计档 §九 T-15**，三形并列；定点修复 6 补齐第三形）：
  //     ① **引号字面**（把工具名/投影键放进引号里写 = 注册点或投影键的形态）；
  //     ② **调用形**（名字后紧跟左括号）；
  //     ③ **裸属性读**（点号后直接跟名字、不经字符串 —— 旧口径的**漏检面**：点号形态的投影读取）；
  //     另加两个宿主投影面的**裸标识符**（它们本身就是投影面的名字，无引号也照抓）。
  //   散文里点名的裸词（软引导文案）不算调用点——这正是「描述 vs 调用」的差别（见 lib/tasks.mjs 注释）。
  const codeFiles = libCodeFiles()
  assert.ok(codeFiles.length >= 20, "扫描面非空（实测 " + codeFiles.length + " 档）")
  const hits = []
  for (const f of codeFiles) {
    const src = readFileSync(f, "utf8")
    const rel = f.slice(PLUGIN_DIR.length + 1).split("\\").join("/")
    if (/["'`]todo_write["'`]/.test(src)) hits.push(rel + " :: 引号字面 todo_write")
    if (/\btodo_write\s*\(/.test(src)) hits.push(rel + " :: todo_write( 调用")
    if (/["'`]todos["'`]/.test(src)) hits.push(rel + " :: 引号字面 todos（投影键）")
    if (/\.\s*todo_write\b/.test(src)) hits.push(rel + " :: .todo_write 裸属性读")
    if (/\.\s*todos\b/.test(src)) hits.push(rel + " :: .todos 裸属性读（宿主投影）")
    if (/\bsessionProjections\b/.test(src)) hits.push(rel + " :: sessionProjections（会话投影读取）")
    if (/\buseProjection\b/.test(src)) hits.push(rel + " :: useProjection（客户端订阅宿主投影）")
  }
  assert.deepEqual(hits, [], "本仓代码必须零 todo_write 调用点、零 todos 投影读取（FR-10）：" + JSON.stringify(hits))
  // 谓词自证：合成样本必须能命中（否则上面那条是恒真空）
  const probe = 'ctx.tools.register({ name: "todo_write" })'
  assert.ok(/["'`]todo_write["'`]/.test(probe), "自证：引号字面必须能被抓到")
  assert.ok(!/["'`]todo_write["'`]/.test("Use the host todo_write only as this turn's scratchpad."),
    "自证：散文裸词**不**算调用点（这一条是口径本身）")
  // ★ 自证 ③（定点修复 6 的新面）：**旧口径看不见**的裸属性读，必须被新谓词抓到 ——
  assert.ok(/\.\s*todos\b/.test("const list = ctx.todos") && /\.\s*todo_write\b/.test("await ctx.todo_write(args)"),
    "自证③：点号形态的宿主投影读取必须被新谓词抓到（旧口径只认引号字面与调用形 ⇒ 这里是漏检面）")
  assert.ok(!/\.\s*todos\b/.test("the platform clears its todos projection at every turn start"),
    "自证③的反面：散文里的裸词（无点号）不算读取 —— 谓词不得退化成「凡出现该词即红」")

  // ⑤ 客户端 inject 数组**逐字不变**（T-8① 的静态半）：把 betterSidebar 写进去 ⇒ 缺席时客户端半边永久 pending
  const client = readFileSync(join(PLUGIN_DIR, "lib", "client.js"), "utf8")
  const m = /var inject = \[([^\]]*)\]/.exec(client)
  assert.ok(m, "必须能定位客户端的 inject 数组（定位不到 ⇒ 本腿恒真空，必须红）")
  const names = m[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
  assert.deepEqual(names, ["slots", "connection"], "客户端 inject 不得因本批新增条目（可选依赖一律 ctx.get）：" + JSON.stringify(names))
})
// 变异自证：往 package.json 加一条 dependency ⇒ ① 红；把 `import { x } from "@deepseek-ai/dsh-tools"`
// 写进 tasks.mjs ⇒ ② 红；在 index.mjs 里写 `ctx.tools.register({name:"todo_write",…})` ⇒ ③ 红；
// 在读面加 `ctx.sessionProjections.get("todos")` ⇒ ③④ 红；把 "betterSidebar" 加进客户端 inject ⇒ ⑤ 红。
// ★ 定点修复 6 实测：在读面加一行**裸属性读** `ws.todos`（不经字符串）⇒ ③ 的 `.todos 裸属性读` 命中 ⇒ 红
//   （旧口径在这一形态上**恒绿**——这正是本修复补的漏检面；实测读数见交付报告，坏代码已回退）。

// ═══════════════ T-4a：看板 ≡ 工具读（US-5 ① 核心腿 / N-1 grep 证明） ═══════════════

/** 从**看板/工具文本**里抽「id [状态]」条目（两面共用同一渲染形态，故同一正则）。 */
function textEntries(text) {
  return [...String(text ?? "").matchAll(/(t-\d+) \[([^\]]+)\]/g)].map((m) => ({ id: m[1], tag: m[2] }))
}

/** 断言：一组条目的 (id → 状态) 映射与看板读数**逐条相等**（不是抽样）。 */
function assertSameTaskSet(entries, view, label) {
  const fromView = new Map(view.tasks.map((t) => [t.id, t.status]))
  const got = new Map(entries.map((e) => [e.id, e.tag.split("/")[0]]))
  assert.deepEqual([...got.keys()].sort(), [...fromView.keys()].sort(), label + "：任务集合必须逐条相等")
  for (const [id, status] of got) assert.equal(status, fromView.get(id), label + "：" + id + " 的状态必须一致")
}

/**
 * 「该档**自己定位并解析台账**」的静态形态判据（T-4a④ / T-8⑤ 的静态半；设计-D3 的结构保证）。
 *
 * 口径：① **台账定位 token** —— 出现台账文件名的**引号字面**，或三个台账路径面
 * （`LEDGER_FILE` / `LEDGER_SUBDIR` / `resolveTasksPath`）⇒ 该档**有办法定位台账文件**；
 * ② **解析调用形** —— `JSON.parse(` / `readFileSync(`。**判据取 ①：命中即违规**——
 * 定位不到那个文件，就不可能自解析它。
 *
 * ★ 为什么**不**直接禁 `JSON.parse` / `readFileSync`：那会造假阳性 —— `lib/client.js` 用
 *   `JSON.parse(JSON.stringify(x))` 做深拷贝，`lib/tool-tasks.mjs` 用 `readFileSync` 读
 *   **结构化文档源**（FR-8，与台账无关）。要咬的是「**针对台账文件**的解析」，不是「任何解析」。
 * @returns {string[]} 违规标签（空数组 = 该档不可能自解析台账）
 */
function ledgerSelfParseHits(src, label) {
  const hits = []
  if (/["'`]tasks\.json["'`]/.test(src)) hits.push(label + " :: 台账文件名的引号字面")
  if (/\bLEDGER_FILE\b/.test(src)) hits.push(label + " :: LEDGER_FILE（台账文件名常量）")
  if (/\bLEDGER_SUBDIR\b/.test(src)) hits.push(label + " :: LEDGER_SUBDIR（台账目录常量）")
  if (/\bresolveTasksPath\b/.test(src)) hits.push(label + " :: resolveTasksPath（台账路径解析）")
  return hits
}

/**
 * 从 `lib/client.js` 源码的 **STYLE_CSS 字符串字面量**里取一条规则的选择器体（`...{}` 里那段）。
 * 定位不到 ⇒ `null` —— 调用方必须断言非空，否则断言会退化成恒真空（本仓纪律：假腿要能红）。
 * ★ 用**源码**而不是运行时 `getComputedStyle`：node 里没有浏览器，且本仓既有静态腿同款口径。
 */
function styleBodyOf(src, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const m = new RegExp(esc + "\\{([^}]*)\\}").exec(src)
  return m ? m[1] : null
}

test("T-4a（US-5 ① · N-1）: 看板 ≡ 工具读（同一 ws 逐条相等）；看板侧零写盘、零自解析", async () => {
  const ws = freshWs()
  try {
    // ★ 批 36-补：夹具补 `owner` —— 看板自本批起有**归属维度**，默认区是「本会话」。
    //   这不是放宽判据，而是「世界变了」：看板的默认视图 = 本会话的活（设计档 §16.2）。
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-1", createdBy: "s-1", title: "在办的一条" }),
      task("t-2", { kind: "decision", owner: "s-1", createdBy: "s-1", title: "等你拍板的一条" }),
      task("t-3", { status: "卡住", blockedBy: "external", blockedReason: "等对端", owner: "s-1", createdBy: "s-1", title: "卡住的一条" }),
      task("t-4", { status: "完成", evidence: "跑了 12/12 绿", owner: "s-1", createdBy: "s-1", title: "已完成的一条" }),
    ], 4)
    const view = readTasksView(ws)

    // ① 看板面（host 载荷 = 浏览器 tab 拉取的那一份）
    const payload = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    assert.equal(payload.generatedFrom, "readTasksView", "载荷必须自证唯一读来源（设计-D3）")
    const boardEntries = ["decisions", "blocked", "active", "done"].flatMap((k) => (payload.ledger[k] || []).map((t) => ({ id: t.id, tag: t.status })))
    assertSameTaskSet(boardEntries, view, "看板载荷")

    // ② 工具面（跑**真实工具**：两种渲染模式）
    const tools = makeTaskTools({ wsOf: () => ws, configOf: () => ({}), driftOf: () => null })
    const listText = await tools.task_list.execute({}, { agent: { session: { id: "s-1" } } })
    const boardText = await tools.task_list.execute({ view: "board" }, { agent: { session: { id: "s-1" } } })
    assertSameTaskSet(textEntries(listText), view, "task_list（list 模式）")
    // ★ 2026-10-17 **取代关系**（用户实测「看板里只有待办、没有已完成，不是 5 态吗？」）：
    //   本单之前，「已完成」是 `countOnly` 分区 —— 只打一个数字、**不列条目**；
    //   用户指出那让完成态**看不见内容**（完成凭据本身就是这套机制的核心产物）⇒ 改为**正常分区**。
    //   ⇒ 这里的期望值随之从「board 模式的条目集 = 全部**减去**完成态」改为「= 全部」。
    //   **判据没有放宽**：仍是「看板渲染出的条目集与 `readTasksView` 逐条相等」。
    const boardEntriesFromText = textEntries(boardText)
    assertSameTaskSet(boardEntriesFromText, view, "task_list（board 模式）")
    // 「已完成」分区必须**真的列出**完成项（id + 标题 + 凭据），而不只是一个计数
    assert.ok(boardText.includes("已完成（1）"), "board 模式必须有「已完成」分区：\n" + boardText)
    assert.ok(boardText.includes("已完成的一条"),
      "完成项的**标题**必须看得见（不能只给一个数字）：\n" + boardText)
    assert.ok(boardText.includes("跑了 12/12 绿"),
      "完成项的**凭据**必须看得见 —— 完成凭据是这套机制的核心产物：\n" + boardText)

    // ③ N-1 的**grep 证明**：看板侧零写盘 / 零自解析（静态面）
    //    ★ 判据取**调用形态**（不是裸词）：注释里点名「不用 localStorage」不算违规，
    //      `localStorage.getItem(…)` 这种**调用**才算——两者的差别就是「描述 vs 调用」。
    const clientSrc = readFileSync(join(PLUGIN_DIR, "lib", "client.js"), "utf8")
    const banned = [
      [/readFileSync\s*\(/, "readFileSync( 读盘"],
      [/writeFileSync\s*\(/, "writeFileSync( 写盘"],
      [/createWriteStream\s*\(/, "createWriteStream( 写流"],
      [/localStorage\s*[.[]/, "localStorage 调用"],
      [/sessionStorage\s*[.[]/, "sessionStorage 调用"],
      [/indexedDB\s*[.[]/, "indexedDB 调用"],
      [/document\.cookie\s*=/, "document.cookie 写"],
      [/["'`]tasks\.json["'`]/, "台账文件名的**引号字面**（看板不得自己解析它）"],
    ]
    const staticHits = banned.filter(([re]) => re.test(clientSrc)).map(([, label]) => label)
    assert.deepEqual(staticHits, [], "看板侧必须零写盘、零自解析（N-1）：" + JSON.stringify(staticHits))
    // 谓词自证（防「正则写错 ⇒ 恒空」的假绿）
    assert.ok(/localStorage\s*[.[]/.test("localStorage.getItem('x')"), "自证：调用形必须被抓到")
    assert.ok(!/localStorage\s*[.[]/.test("// 本区块不用 localStorage/sessionStorage"), "自证：注释里的裸词不算调用")
    assert.ok(clientSrc.includes('"/tasks?sessionId="'), "看板侧的唯一数据通路 = host 的 /tasks 端点")

    // ④ **结构保证的静态半**（定点修复 3）：看板载荷与工具文本**只**经 `readTasksView()` 取数 ⇒
    //    这两个档**不得**具备「自己定位并解析 tasks.json」的能力（有 ⇒ 就能长出第二个真源）。
    //    ★ 旧写法（T-8⑤ 的 `boardText.includes("readTasksView")`）命中的是**渲染表头里的字面**，
    //      对「宿主载荷自己解析同一文件」这个变异**零判别力** ⇒ 本块把它换成源码级断言。
    const toolSrc = readFileSync(join(PLUGIN_DIR, "lib", "tool-tasks.mjs"), "utf8")
    const selfParse = [
      ...ledgerSelfParseHits(toolSrc, "lib/tool-tasks.mjs"),
      ...ledgerSelfParseHits(clientSrc, "lib/client.js"),
    ]
    assert.deepEqual(selfParse, [], "看板/工具侧不得自己定位并解析台账（设计-D3）：" + JSON.stringify(selfParse))
    assert.ok(toolSrc.includes("readTasksView(ws)"), "工具侧必须经唯一读函数取数（否则上一条是空断言）")
    // 谓词自证（**变异自证的常驻版**）：同一谓词对「自解析」形态必须报出、对无关形态不得误报。
    assert.ok(ledgerSelfParseHits('const raw = JSON.parse(readFileSync(join(root, ".thincoder", "tasks.json"), "utf8"))', "mutant").length > 0,
      "自证①：自解析形态必须被同一谓词抓到（临时把看板改成自解析 ⇒ 本腿必红，实测见交付报告）")
    assert.deepEqual(ledgerSelfParseHits('const d = JSON.parse(JSON.stringify(x)); const t = readFileSync(p, "utf8")', "probe"), [],
      "自证②：与台账无关的解析（深拷贝 / 读结构化文档源）不得被误报")

    // ⑤ 批36-补3（§十八 ② · T-22）：毛玻璃必须**从主题基底色 color-mix 派生**（绝不硬编码白/黑），
    //    卡片级元素才加 `backdrop-filter`，任务行**不加模糊**（长列表性能，§18.5）。
    //    变异自证：把 `.tc-tasks-sec` 的 `background:var(--tc-glass-bg)` 换成 `#ffffff` ⇒ 下面两条同时红
    //    （卡片毛玻璃断言 + `.tc-` 硬编码底色负向断言），实测报文见交付报告。
    const glassVars = styleBodyOf(clientSrc, ".tc-page,.tc-tasks")
    assert.ok(glassVars, "必须能定位毛玻璃变量块（定位不到 ⇒ 本段恒真空，必须红）")
    assert.ok(glassVars.includes("--tc-glass-bg:color-mix(in srgb, var(--dsw-alias-bg-base, #ffffff) 62%, transparent)"),
      "★ 底色必须 color-mix 从 --dsw-alias-bg-base 派生（深色主题随动）：" + glassVars)
    assert.ok(glassVars.includes("--tc-glass-brd:color-mix(in srgb, var(--dsw-alias-label-primary, #111111) 14%, transparent)"),
      "边框同样走 color-mix 派生：" + glassVars)
    assert.ok(glassVars.includes("--tc-glass-blur:blur(14px) saturate(1.08)"),
      "模糊强度必须逐字 = §18.3 ②：" + glassVars)
    // 2026-12-16 v2.1 有意取代旧 UI 决定：大环图（旧 .tc-tasks-donut）移除，概览卡片走同一毛玻璃层级。
    assert.ok(!clientSrc.includes("tc-tasks-donut"), "旧大环图选择器/CSS/组件必须移除（不保留假环图）")
    for (const sel of [".tc-card", ".tc-tasks-sec", ".tc-tasks-drift", ".tc-tasks-overview"]) {
      const body = styleBodyOf(clientSrc, sel)
      assert.ok(body, "必须能定位 " + sel + " 的规则（定位不到 ⇒ 断言恒真空）")
      assert.ok(body.includes("background:var(--tc-glass-bg)"), sel + " 的底色必须走毛玻璃变量：" + body)
      assert.ok(body.includes("backdrop-filter:var(--tc-glass-blur)"), sel + " 是卡片级元素，必须有 backdrop-filter：" + body)
    }
    const rowBody = styleBodyOf(clientSrc, ".tc-tasks-row")
    assert.ok(rowBody && rowBody.includes("background:var(--tc-glass-bg)"), "任务行用纯半透明底：" + rowBody)
    assert.ok(!String(rowBody).includes("backdrop-filter"), "★ 任务行**不得**加模糊（长列表掉帧，§18.5）")
    // 详情块：嵌在已模糊的分区里 ⇒ 用半透明底但**不重复模糊**（评审 #5 的文档张力在此落成明文断言）
    const detailBody = styleBodyOf(clientSrc, ".tc-tasks-detail")
    assert.ok(detailBody && detailBody.includes("background:var(--tc-glass-bg)"), "详情块用纯半透明底：" + detailBody)
    assert.ok(!String(detailBody).includes("backdrop-filter"),
      "★ 详情块嵌在已模糊的 section 内 ⇒ **不重复模糊**（§18.5 的性能口径）")
    // 负向断言：`.tc-` 规则里**不得**出现硬编码白/黑的**底色**（硬编码会在深色主题下变成刺眼白板）
    const hardcodedBg = (body) => /(^|;)background(?:-color)?:\s*(#fff(?:fff)?|white|#000(?:000)?|black)\b/i.test(String(body || ""))
    const tcRules = [...clientSrc.matchAll(/"(\.tc-[^"]*?)\{([^}]*)\}"/g)]
    assert.ok(tcRules.length >= 25, "提取面必须非空（否则下面那条是恒真空）：实测 " + tcRules.length + " 条 `.tc-` 规则")
    const bgHits = tcRules.filter((m) => hardcodedBg(m[2])).map((m) => m[1])
    assert.deepEqual(bgHits, [], "`.tc-` 选择器内不得把白/黑硬编码成卡片底色：" + JSON.stringify(bgHits))
    // 谓词自证（防「正则写错 ⇒ 恒空」的假绿）：合成样本必须命中；color-mix 里的 #ffffff **回退值**不得误报
    assert.ok(hardcodedBg("background:#ffffff"), "自证①：硬编码白底必须被同一谓词判红")
    assert.ok(hardcodedBg("border-radius:8px;background:#000"), "自证②：硬编码黑底必须被判红")
    assert.ok(!hardcodedBg(glassVars), "自证③：color-mix 里的 #ffffff 是回退值，不是硬编码底色 —— 不得误报")
    // v3 工作台视觉（有意取代 v2.1 的彩色优先级徽标/毛玻璃概览）：优先级的彩色 badge 与状态色条已移除，
    //   改为中性表面 + 单一强调色 + 语义变量（light-dark 跟随宿主明暗）；大环图/旧 Legend5 不保留。
    assert.ok(!clientSrc.includes("tc-tasks-donut"), "旧大环图必须移除")
    assert.ok(!clientSrc.includes("function PriorityBadge") && !clientSrc.includes('className: "tc-tasks-prio'), "v3 客户端不再渲染 v2.1 彩色优先级徽标")
    assert.ok(!clientSrc.includes("TASK_RING"), "v2.1 五态环图色板不保留")
    const v3Root = /"\.tc-tasks\{([^}]*--tc-canvas:light-dark[^}]*)\}"/.exec(clientSrc)
    assert.ok(v3Root, "必须能定位 v3 .tc-tasks 语义变量块（定位不到 ⇒ 本段恒真空）")
    for (const token of ["--tc-canvas:light-dark", "--tc-surface:light-dark", "--tc-text:light-dark", "--tc-accent:light-dark", "--tc-border:light-dark", "color-scheme:light dark"]) {
      assert.ok(v3Root[1].includes(token), "v3 语义令牌缺 " + token)
    }
    assert.ok(clientSrc.includes('role: "tablist"') || clientSrc.includes('role: "tablist",'), "三 tab 使用 role=tablist")
    assert.ok(clientSrc.includes('"aria-selected"'), "tab 使用 aria-selected")
    assert.ok(clientSrc.includes('"aria-expanded"'), "行头/折叠组使用 aria-expanded")
    assert.ok(clientSrc.includes("sidebar.right.pane.tab"), "原生挂载使用 sidebar.right.pane.tab 槽位")
    assert.ok(clientSrc.includes('ctx.get("sidebarRightTabs")'), "原生服务只经 ctx.get 运行时探测")

    // ⑥ 批38（§21.2 FR-1 · **T-31**）：看板**内容区**必须可滚动 + 常显细滚动条。
    //   ★ 两级断言：① 内容区自身 `overflow-y:auto` + `min-height:0`（弹性容器里没它滚不动）；
    //   ② 同一条链路里必须有 `scrollbar-width:thin`、`::-webkit-scrollbar` 9px、
    //      thumb `border:2px solid transparent` + `background-clip:padding-box`，且颜色走 light-dark（不硬编码）。
    //   变异自证：删掉内容区的 `overflow-y:auto` ⇒ 第一条红；去掉 `min-height:0` ⇒ 第二条红；
    //   把滚动条宽改成 0 / 去掉 thumb 的 padding-box ⇒ 对应断言红（实测报文见交付报告）。
    const scrollBody = styleBodyOf(clientSrc, ".tc-tasks-scroll")
    assert.ok(scrollBody, "必须能定位看板内容区 .tc-tasks-scroll（定位不到 ⇒ 本段恒真空，必须红）")
    assert.ok(scrollBody.includes("overflow-y:auto"),
      "内容区必须可纵向滚动（用户实测「任务超过 4 个就看不到」）：" + scrollBody)
    assert.ok(scrollBody.includes("min-height:0"),
      "★ 弹性子项必须有 min-height:0，否则内容撑高后滚不动：" + scrollBody)
    assert.ok(scrollBody.includes("scrollbar-width:thin"), "常显细滚动条（Firefox 面）：" + scrollBody)
    assert.ok(scrollBody.includes("scrollbar-color:light-dark("),
      "滚动条颜色必须走 light-dark()（深色主题随动，不许硬编码）：" + scrollBody)
    assert.ok(clientSrc.includes(".tc-tasks-scroll::-webkit-scrollbar{width:9px}"),
      "Chromium 侧滚动条宽必须 = 9px（§21.3）")
    assert.ok(/\.tc-tasks-scroll::-webkit-scrollbar-thumb\{[^}]*border:2px solid transparent/.test(clientSrc),
      "thumb 必须 border:2px solid transparent（视觉 5px 圆角条，§21.3）")
    assert.ok(/\.tc-tasks-scroll::-webkit-scrollbar-thumb\{[^}]*background-clip:padding-box/.test(clientSrc),
      "thumb 必须 background-clip:padding-box（§21.3）")
    // 根容器：撑满面板且**自己不滚**（滚动交给内容区）
    const tasksRoot = /"\.tc-tasks\{([^}]*)\}"/.exec(clientSrc)
    assert.ok(tasksRoot, "必须能定位 .tc-tasks 根规则（定位不到 ⇒ 本段恒真空，必须红）")
    assert.ok(tasksRoot[1].includes("flex:1 1 auto") && tasksRoot[1].includes("min-height:0"),
      "根容器必须 flex:1 1 auto + min-height:0（面板高度约束才能传到内容区）：" + tasksRoot[1])
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：让看板载荷自建一份任务（不经 readTasksView）⇒ ① 的集合比对红；让客户端读盘/自解析 ⇒ ③ 红；
// 把毛玻璃变量换成 #ffffff 字面量（或把 `.tc-tasks-sec` 的底色写死 #ffffff）⇒ ⑤ 红（实测报文见交付报告）。

// ═══════════════ 客户端空载夹具（T-8 / T-12 / T-13 / T-14 共用） ═══════════════

/**
 * **带状态的 hook 桩**（让**真实客户端组件**能在 node 里被渲染与交互）：
 *   · `useState` 的值住在逐槽的 store 里，setter 真的写回 ⇒ 点一下按钮、重渲染就看得见变化；
 *   · `useEffect` 每个槽**只执行一次**（与 React 的空依赖表同效）⇒ 组件挂载时的拉取会真的发起；
 *   · 定时器在沙箱里被换成 no-op（测试不留真定时器）。
 * 这不是"模拟一个 React"，而是**给同一份组件源码一套最小可观测宿主**——
 * 被断言的是 `lib/client.js` 的真实渲染分支，不是复制的第二份实现。
 */
function makeHookHarness() {
  const store = []
  let idx = 0
  const React = {
    createElement: function (type, props) {
      const children = Array.prototype.slice.call(arguments, 2)
      return { type, props: props || {}, children }
    },
    useState: (init) => {
      const i = idx++
      if (!(i in store)) store[i] = init
      return [store[i], (v) => { store[i] = typeof v === "function" ? v(store[i]) : v }]
    },
    useEffect: (cb) => {
      const i = idx++
      if (!(i in store)) { store[i] = "ran"; try { cb() } catch { /* 渲染期异常由断言捕获 */ } }
    },
    useCallback: (fn) => { idx++; return fn },
    useRef: (init) => { const i = idx++; if (!(i in store)) store[i] = { current: init }; return store[i] },
  }
  return { React, render: (comp, props) => { idx = 0; return comp(props) } }
}

/**
 * 空载 `lib/client.js`（浏览器 bundle）并取出 `exports`。
 * @param {{React?: object, fetchImpl?: Function}} opts 注入桩（React / fetch）
 */
function loadClientBundle(opts = {}) {
  const src = readFileSync(join(PLUGIN_DIR, "lib", "client.js"), "utf8")
  let captured = null
  const sandbox = {
    window: { __ModuleLoader__: { load: (m) => { captured = m } } },
    console: opts.console || console,
    // clipboard: null ⇒ 宿主**没有**剪贴板（用来验「退化为可选中区块」那条路径）
    navigator: opts.clipboard === null ? {} : { clipboard: { writeText: () => Promise.resolve() } },
    // 定时器全部 no-op：测试不留真定时器（生产面上它是 15s 的纯拉取）
    setTimeout: opts.setTimeout || ((fn) => 0), clearTimeout: opts.clearTimeout || (() => {}), setInterval: opts.setInterval || ((fn) => 0), clearInterval: opts.clearInterval || (() => {}),
    fetch: opts.fetchImpl || (() => Promise.resolve({ json: () => Promise.resolve({ ok: true }) })),
  }
  createContext(sandbox)
  runInContext(src, sandbox, { filename: "lib/client.js" })
  assert.ok(captured && typeof captured.factory === "function", "客户端 bundle 必须经 __ModuleLoader__.load 注册一个 factory")
  const react = opts.React || makeHookHarness().React
  const exportsObj = captured.factory((name) => (name === "react" ? react : {}))
  assert.equal(typeof exportsObj.apply, "function", "客户端 exports 必须有 apply")
  return { exports: exportsObj, src, id: captured.id }
}


/**
 * 渲染设置页的「个人任务台账」卡片（真实客户端组件；批 44 腿 T-9h 的「界面」半边）。
 *
 * ★ 手法与 `test/config-api.test.mjs` 的 `loadClientLedgerMirror` 同款：只在内存里于
 *   `exports.apply = apply;` 之前注入一行导出，**不改 `lib/client.js` 一个字节**。
 *   `ledgerCard()` 在每次 `ThincoderPage` 渲染时都会被调用（tab 内容先全部构建），把
 *   `activeTab` 预置为 `"ledger"` 后它的产物才进入返回树 ⇒ 能读到「已填 N / 8」那一行。
 * ★ 预置槽位（顺序 = `ThincoderPage` 顶部 hook 段，as-of 2026-12-05）：
 *   `0 = view` · `7 = draft` · `11 = activeTab`；其余槽走各自初值。锁定这个顺序是本腿的前提，
 *   页面的 hook 段一改就该重核本夹具。
 *   ★ 批 49 重核（2026-12-05）：antigravity 模型目录在 hook 段 5/6 插了两个 `useState`
 *     （`antigravityModels` / `antigravityLoading`），原 `5 = draft` / `9 = activeTab` **整体后移 2 位**。
 *     不重核的症状正是 T-9h 红：slot 5 被塞成 draft、slot 9 被塞成 "ledger" ⇒ draft 仍是 null
 *     ⇒ 页面停在「正在初始化表单…」。**断言与渲染面零改动**，只重核夹具的槽位契约。
 * @param {object} effective 全局 effective 层（`{ledger:{mode,docPaths,copyTemplate}}`）
 * @returns {string} 渲染出的**整页文本**（含台账卡片的「已填 N / 8」行）
 */
function renderSettingsLedger(effective) {
  const src = readFileSync(join(PLUGIN_DIR, "lib", "client.js"), "utf8")
  const ANCHOR = "exports.apply = apply;"
  assert.equal(src.split(ANCHOR).length - 1, 1, "工厂尾部导出锚唯一（注入点可定位）")
  const injected = src.replace(ANCHOR,
    "exports.__settingsProbe = { ThincoderPage: ThincoderPage, effectiveToDraft: effectiveToDraft };\n"
    + ANCHOR)
  let spec = null
  const sandbox = {
    window: { __ModuleLoader__: { load: (m) => { spec = m } } },
    console,
    navigator: {},
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    fetch: () => Promise.resolve({ json: () => Promise.resolve({ ok: true }) }),
  }
  createContext(sandbox)
  runInContext(injected, sandbox, { filename: "lib/client.js" })
  assert.ok(spec && typeof spec.factory === "function", "客户端 bundle 必须经 __ModuleLoader__.load 注册一个 factory")
  const store = {}
  let idx = 0
  const React = {
    createElement: function (type, props) {
      return { type, props: props || {}, children: Array.prototype.slice.call(arguments, 2) }
    },
    useState: (init) => {
      const i = idx++
      if (!(i in store)) store[i] = init
      return [store[i], (v) => { store[i] = typeof v === "function" ? v(store[i]) : v }]
    },
    // 组件挂载时的拉取会真的发起；异步落地不参与本次同步渲染（断言只读首屏）。
    useEffect: (cb) => { const i = idx++; if (!(i in store)) { store[i] = "ran"; try { cb() } catch { /* 异常由断言捕获 */ } } },
    useCallback: (fn) => { idx++; return fn },
    useRef: (init) => { const i = idx++; if (!(i in store)) store[i] = { current: init }; return store[i] },
  }
  const mod = spec.factory((name) => (name === "react" ? React : {}))
  const probe = mod.__settingsProbe
  assert.ok(probe && typeof probe.ThincoderPage === "function", "设置页探针导出成功（注入点存在）")
  const layer = effective && typeof effective === "object" ? effective : {}
  store[0] = { base: {}, user: {}, effective: layer }
  store[7] = probe.effectiveToDraft(layer)   // 批 49：5 → 7（antigravity 两个目录 hook 插在 5/6）
  store[11] = "ledger"                       // 批 49：9 → 11（同上）
  idx = 0
  return treeText(probe.ThincoderPage({ api: {}, sessions: null, useSessions: null })).join("\n")
}

/** 假客户端 ctx（`ctx.get` 是**函数**形态；`ctx.effect` 立即执行回调并交回 disposer）。 */
function fakeClientCtx(betterSidebar) {
  const calls = { slots: [], registered: null, tab: null, tabDisposed: 0, effectDispose: null, opened: [] }
  // 只有服务**真带 registerTab** 时才包一层（用于捕获 descriptor）；否则原样透传（保持"形状不认识"这一态）
  let sb = betterSidebar
  if (betterSidebar && typeof betterSidebar.registerTab === "function") {
    sb = Object.assign({}, betterSidebar, {
      registerTab: (d) => {
        calls.tab = d
        const inner = betterSidebar.registerTab(d)
        return () => { calls.tabDisposed++; if (typeof inner === "function") inner() }
      },
      // ★ 2026-10-17 缺口修复：`registerTab` 只注册**类型**（better-sidebar `:1415` 存进 Map），
      //   **不会**让任何东西出现在侧栏；真正摆出来的是 `openTab({type})`（同档 `:1516`）。
      //   夹具必须捕获它，否则「面板可见」这条永远是**空断言** —— T-12 当年就是这么漏的。
      openTab: (seed, scope) => { calls.opened.push({ seed, scope }) },
    })
  }
  const ctx = {
    get: (name) => (name === "connection" ? { api: null } : name === "betterSidebar" ? sb : undefined),
    slots: {
      inject: (slot, fn) => { calls.slots.push(slot); fn(); return () => {} },
      register: (desc) => { calls.registered = desc; return () => {} },
    },
    effect: (fn) => { calls.effectDispose = fn(); return () => {} },
  }
  return { ctx, calls }
}

/** 把桩 React 的元素树摊平成文本序列（函数组件就地求值——hook 全是静态桩）。 */
function treeText(node, out = []) {
  if (node === null || node === undefined || typeof node === "boolean") return out
  if (typeof node === "string" || typeof node === "number") { out.push(String(node)); return out }
  if (Array.isArray(node)) { for (const c of node) treeText(c, out); return out }
  if (typeof node === "object") {
    if (typeof node.type === "function") return treeText(node.type(node.props), out)
    for (const c of node.children || []) treeText(c, out)
    return out
  }
  return out
}

/**
 * 在元素树里按谓词收集元素（**与 `treeText` 同一套递归**：函数组件就地求值）。
 * 用于断言「某个元素渲染了 / 带什么 props」——`treeText` 只能给文本，给不了 className / stroke。
 */
function collectElements(node, pred, out = []) {
  if (node === null || node === undefined || typeof node === "boolean") return out
  if (Array.isArray(node)) { for (const c of node) collectElements(c, pred, out); return out }
  if (typeof node !== "object") return out
  if (typeof node.type === "function") return collectElements(node.type(node.props), pred, out)
  if (pred(node)) out.push(node)
  for (const c of node.children || []) collectElements(c, pred, out)
  return out
}

/** 按 className 的**某一个 token** 收集元素（例：`tc-tasks-prio`）。 */
function collectByClass(node, cls, out = []) {
  return collectElements(node, (el) => typeof el.props.className === "string"
    && el.props.className.split(/\s+/).includes(cls), out)
}

/** 按标签名收集元素（SVG 的 `circle` / `text` 等）。 */
function collectByTag(node, tag, out = []) {
  return collectElements(node, (el) => el.type === tag, out)
}

// ═══════════════ T-8：无 better-sidebar ⇒ 降级不崩 + 会话内看板可用（US-11） ═══════════════

test("T-8（US-11 · N-4）: 无 better-sidebar 时 apply 不抛、设置页不受影响；降级看板由 readTasksView 派生", () => {
  const ws = freshWs()
  try {
    const { exports: mod, src } = loadClientBundle()
    // ① 静态半：可选依赖**只能** ctx.get，**不得**进 inject（缺席时会让整个客户端半边永久 pending）
    //    ★ `[...mod.inject]` 的展开**不是**装饰：`mod` 由 `node:vm` 的 `runInContext` 求值得到 ⇒
    //      它的 Array 是**另一个 realm 的原型**，而本档用的是 `node:assert/strict`
    //      （`deepEqual` **就是** `deepStrictEqual`，**比原型**）⇒ 内容相同也会判不等
    //      （宿主实测：`actual` 与 `expected` 印出来一模一样却红）。展开只把值搬进本 realm，
    //      **不改断言强度**（既不换 `==`，也不降级成字符串比较）。
    assert.deepEqual([...mod.inject], ["slots", "connection"], "客户端 inject 必须逐字不变（T-8① / 设计档 §五末）")
    assert.ok(src.includes('ctx.get("betterSidebar")'), "可选服务必须用 ctx.get 取")

    // ② 无 better-sidebar：apply 不抛，设置页 slot 照常注册（机制本体零影响）
    const noSb = fakeClientCtx(undefined)
    assert.doesNotThrow(() => mod.apply(noSb.ctx), "没有 better-sidebar 时 apply **不得抛**")
    assert.deepEqual(noSb.calls.slots, ["settings.section"], "设置页 slot 必须照常注册（降级 ≠ 整体失效）")
    assert.equal(noSb.calls.tab, null, "没有服务 ⇒ 不注册 tab")

    // ③ 服务形状不认识（有对象但没 registerTab）⇒ 同样静默跳过
    const oddSb = fakeClientCtx({ something: true })
    assert.doesNotThrow(() => mod.apply(oddSb.ctx), "服务形状不认识时同样不得抛")

    // ④ registerTab 自己抛错 ⇒ 被吞（只 warn），不影响设置页
    const throwSb = fakeClientCtx({ registerTab: () => { throw new Error("boom") } })
    assert.doesNotThrow(() => mod.apply(throwSb.ctx), "registerTab 抛错必须被吞（不影响其它功能）")

    // ⑤ host 端降级渲染（US-11 的「会话内渲染」）：由 readTasksView 派生，且**不抛**
    seedLedger(ws, [task("t-1", { status: "在做", title: "在办的一条", check: "跑 X 看到 Y" })], 1)
    const payload = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    // ★ **判别力**（定点修复 3）：载荷**定型之后**再改盘。若渲染面自己去解析 tasks.json，盘上后落的
    //   t-9 就会出现在文本里 ⇒ 本腿红。旧写法断言 `boardText.includes("readTasksView")`，命中的是
    //   **渲染表头里的那个字面**——对「自己解析同一文件」这个变异零判别力（表头恒在）。
    seedLedger(ws, [task("t-9", { status: "在做", title: "盘上后落的另一条" })], 5)
    let boardText = ""
    assert.doesNotThrow(() => { boardText = renderBoardText(payload) }, "降级渲染不得抛")
    assert.ok(boardText.includes("t-1"), "降级渲染必须含**载荷里**的台账内容：\n" + boardText)
    assert.ok(!boardText.includes("t-9"),
      "★ 渲染面**不得**自己去解析 tasks.json（盘上后落的 t-9 不得出现）：\n" + boardText)
    assert.equal(payload.generatedFrom, "readTasksView", "载荷必须自证唯一读来源（T-8③）")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：把 "betterSidebar" 加进 inject ⇒ ① 红；让 apply 在服务缺席时抛（去掉 try 或必调 registerTab）⇒ ② 红；
// 让降级渲染自己解析 tasks.json（不认传入的载荷）⇒ ⑤ 的「t-9 不得出现」断言红（实测见交付报告：
// 临时改成自解析 ⇒ 该断言红，随即回退）。
//   ⑤ 的**判别力度**（定点修复 3）：断言的是「载荷定型后改盘，后落的那条**不得**出现在渲染里」——
//   它咬的是「渲染只认传入载荷」这条性质，而占位符式的 `includes("readTasksView")`（表头字面）咬不住任何东西。

// ═══════════════ T-12：tab 注册不抛 + 点击载荷三要素（US-6） ═══════════════

test("T-12（US-6 → v3 FR-4）: tab 注册不抛 + 点击载荷三要素 + 真实客户端目标卡/三 tab/行展开/筛选/时间脉络/报告/手动写与双挂载器", async () => {
  const ws = freshWs()
  const wsV2 = freshWs()
  const wsEmpty = freshWs()
  const wsUnowned = freshWs()
  const wsChips = freshWs()
  try {
    const { exports: mod, src } = loadClientBundle()
    // ① 有 better-sidebar：注册恰一次、descriptor 形状可用、openTab 打开一次
    const withSb = fakeClientCtx({ registerTab: () => () => {} })
    assert.doesNotThrow(() => mod.apply(withSb.ctx), "有服务时注册不得抛")
    const tabDesc = withSb.calls.tab
    assert.ok(tabDesc, "必须真的注册了 tab")
    assert.equal(tabDesc.id, "thincoder:tasks", "tab id 稳定")
    assert.equal(typeof tabDesc.component, "function", "tab 必须带组件（共享 TasksPanel）")
    assert.equal(tabDesc.single, true, "同一会话内单实例")
    assert.equal(typeof tabDesc.title, "function", "标题惰性求值")
    assert.equal(tabDesc.title(), "工作台账", "better 兼容入口标题 = 工作台账")
    assert.equal(withSb.calls.opened.length, 1, "注册后调用恰一次 openTab")
    assert.equal(withSb.calls.opened[0].seed.type, "thincoder:tasks", "openTab 按已注册 tab 类型打开")
    const noSb = fakeClientCtx(undefined)
    assert.doesNotThrow(() => mod.apply(noSb.ctx), "无服务时注册同样不得抛")
    // 客户端 inject 仍只有 slots/connection；绝不出现 betterSidebar；无 localStorage/sessionStorage 写入
    assert.deepEqual([...mod.inject], ["slots", "connection"], "inject 不变（原生/兼容服务均运行时 ctx.get）")
    assert.ok(!/localStorage|sessionStorage/.test(src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")), "客户端代码零 storage 访问")

    // ② 点任务的载荷三要素（host 侧产出；兼容旧点击载荷）
    seedLedger(ws, [task("t-1", { kind: "decision", title: "确认 OCR 方案", why: "识别率不达标", status: "在做", owner: "s-1", createdBy: "s-1" })], 1)
    const payload = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: { goal: null, criteria: null, debts: [], pushback: 0 } })
    const click = payload.ledger.decisions[0].click
    for (const k of ["plain", "docs", "progress"]) {
      assert.ok(Array.isArray(click[k]) ? click[k].length > 0 : String(click[k] ?? "").trim() !== "", "点击载荷非空 " + k)
    }
    assert.ok(click.docs.some((p) => p.endsWith("tasks.json")), "文档清单至少含台账真源路径")
    assert.ok(click.plain.includes("确认 OCR 方案"), "人话说明必须讲这一项本身")

    // ③ 真实客户端渲染（node:vm 加载真实 bundle；v2 账本经写门构造）
    let rev = 0
    const g = applyGoalCreate(wsV2, { title: "目标甲", description: "做完整工作台", source: "user", sessionId: "s-1", expectedRev: rev, now: "2026-12-17T01:00:00.000Z" }); rev = g.rev
    const c1 = applyTaskCreate(wsV2, { kind: "work", title: "在做的一条", check: "跑 X 看到 Y", goalId: g.id, progress: { done: 1, total: 2 }, sessionId: "s-1", expectedRev: rev, now: "2026-12-17T01:01:00.000Z" }); rev = c1.rev
    let tr = applyTaskTransition(wsV2, { id: c1.id, to: "已接手", expectedRev: rev, now: "2026-12-17T01:02:00.000Z" }); rev = tr.rev
    tr = applyTaskTransition(wsV2, { id: c1.id, to: "在做", expectedRev: rev, now: "2026-12-17T01:03:00.000Z" }); rev = tr.rev
    tr = applyTaskUpdate(wsV2, { id: c1.id, patch: { progress: { done: 1, total: 2 }, note: "已推进一半" }, sessionId: "s-1", expectedRev: rev, now: "2026-12-17T01:04:00.000Z" }); rev = tr.rev
    const c2 = applyTaskCreate(wsV2, { kind: "work", title: "已完成的一条", check: "写完就完成", goalId: g.id, sessionId: "s-1", expectedRev: rev, now: "2026-12-17T01:05:00.000Z" }); rev = c2.rev
    tr = applyTaskTransition(wsV2, { id: c2.id, to: "已接手", expectedRev: rev, now: "2026-12-17T01:06:00.000Z" }); rev = tr.rev
    tr = applyTaskTransition(wsV2, { id: c2.id, to: "在做", expectedRev: rev, now: "2026-12-17T01:07:00.000Z" }); rev = tr.rev
    tr = applyTaskTransition(wsV2, { id: c2.id, to: "完成", evidence: "跑了全部测试：通过", expectedRev: rev, now: "2026-12-17T01:08:00.000Z" }); rev = tr.rev
    const c3 = applyTaskCreate(wsV2, { kind: "work", title: "别人的待接手活", check: "接手后继续", goalId: g.id, sessionId: "s-other", expectedRev: rev, now: "2026-12-17T01:09:00.000Z" }); rev = c3.rev
    const pV2 = buildTasksBoardPayload({ ws: wsV2, sessionId: "s-1", config: {}, drift: null, now: "2026-12-17T01:30:00.000Z" })
    assert.ok(Array.isArray(pV2.goals) && pV2.goals.length === 1, "payload 带 goals")
    assert.equal(pV2.goals[0].progress.percent, 50, "目标进度按根任务权重汇总：(50% + 100% + 0%) / 3 = 50%")
    assert.ok(Array.isArray(pV2.events) && pV2.eventsTotal === pV2.events.length)
    const taskRow = pV2.tasks.find((t) => t.id === c1.id)
    for (const k of ["progress", "wallMs", "effectiveMs", "workOpen", "goalId", "parentId", "weight"]) assert.ok(k in taskRow, "payload 任务派生字段 " + k)

    const uiPosts = []
    const repFetch = (url, init) => {
      if (init && init.method === "POST") {
        uiPosts.push(JSON.parse(init.body))
        return Promise.resolve({ json: () => Promise.resolve({ ok: false, text: "拒写测试" }) })
      }
      const s = String(url)
      if (s.includes("/tasks/report")) {
        const u = new URL(s, "http://localhost")
        const q = new URLSearchParams()
        for (const k of ["period", "anchor", "from", "to"]) { const v = u.searchParams.get(k); if (v !== null) q.set(k, v) }
        if (!q.get("anchor")) q.set("anchor", "2026-12-17") // 固定报告日：不依赖运行当天的真实日期
        return Promise.resolve({ json: () => Promise.resolve(buildTaskReportRoute({ ws: wsV2, query: q })) })
      }
      return Promise.resolve({ json: () => Promise.resolve(pV2) })
    }
    const r = await renderClientBoard(pV2, { sessionId: "s-1", fetchImpl: repFetch })
    for (const token of ["工作台账", "目标甲", "当前目标", "挂钟跨度", "有效工时合计", "并行任务各自计，可能重叠", "任务", "时间脉络", "报告"]) {
      assert.ok(r.defaultText.includes(token), "默认渲染必须包含「" + token + "」：\n" + r.defaultText.slice(0, 500))
    }
    const tabs = collectElements(r.tree, (el) => el.type === "button" && el.props.role === "tab")
    assert.equal(tabs.length, 3, "三个原生 role=tab 按钮")
    assert.deepEqual(tabs.map((b) => b.props["aria-selected"]), ["true", "false", "false"], "默认选中任务 tab")
    const filters = collectByClass(r.tree, "tc-filter-btn")
    assert.equal(filters.length, 8, "八档筛选 chips")
    // v3 US-2 / 设计 §6.2：每个 chip 显示 label（当前目标 + 当前范围下的匹配计数），含 0。
    // wsV2 默认：目标甲 / 本会话 ⇒ scoped = {c1 在做, c2 完成}；计数由当前读面派生：全部2 未完成1 待决策0 待办0 待接手0 在做1 卡住0 完成1。
    assert.deepEqual(filters.map((b) => treeText(b).join("")), ["全部（2）", "未完成（1）", "待决策（0）", "待办（0）", "待接手（0）", "在做（1）", "卡住（0）", "完成（1）"])
    // 紧凑行：行头独立 button + aria-expanded=false；动作是兄弟（接手按钮存在但不在行头内）
    const row1 = rowById(r.tree, c1.id)
    assert.ok(row1, "必须渲染在做任务行")
    const head1 = collectByClass(row1, "tc-tasks-rowhead")[0]
    assert.equal(head1.type, "button")
    assert.equal(head1.props["aria-expanded"], "false", "默认紧凑 aria-expanded=false")
    assert.ok(r.defaultText.includes("50%"), "行内显示百分比")
    assert.ok(r.defaultText.includes("1/2"), "行内显示进度单位")
    assert.ok(r.defaultText.includes("挂钟") && r.defaultText.includes("有效"), "行内分列双时钟")
    assert.equal(collectByClass(row1, "tc-tasks-detail").length, 0, "默认不展开详情")
    assert.equal(collectByClass(head1, "tc-tasks-claim-compact").length, 0, "动作不是行头子按钮")
    // s-other 的任务在默认「本会话」scope 不出现；切到「待接手」scope 才显示紧凑行「接手」按钮
    const claimScopeBtn = collectByClass(r.tree, "tc-scope-btn").find((b) => treeText(b).join("").startsWith("待接手"))
    assert.ok(claimScopeBtn, "范围切换必须有「待接手」")
    claimScopeBtn.props.onClick()
    const treeClaim = r.rerender()
    const claimBtn = findButton(treeClaim, "接手")
    assert.ok(claimBtn, "待接手 scope 的紧凑行仍需显示「接手」")
    const rowOther = rowById(treeClaim, c3.id)
    assert.ok(rowOther, "待接手 scope 必须渲染别人的待接手任务")
    assert.ok(collectByClass(rowOther, "tc-tasks-claim-compact").length >= 1, "接手按钮是行内兄弟节点")
    const mineScopeBtn = collectByClass(treeClaim, "tc-scope-btn").find((b) => treeText(b).join("").startsWith("本会话"))
    assert.ok(mineScopeBtn, "范围切换必须有「本会话」")
    mineScopeBtn.props.onClick()
    const treeMine = r.rerender()
    // 已完成组默认折叠弱化；筛选「完成」自动展开
    assert.ok(r.defaultText.includes("已完成（1）"), "已完成组默认折叠但显示计数")
    assert.ok(!r.defaultText.includes("已完成的一条"), "已完成组默认折叠不渲染其行")
    clickRowHead(treeMine, c1.id)
    const treeExp = r.rerender()
    const textExp = treeText(treeExp).join("\n")
    const row1b = rowById(treeExp, c1.id)
    assert.equal(collectByClass(row1b, "tc-tasks-rowhead")[0].props["aria-expanded"], "true", "点行头后 aria-expanded=true")
    for (const token of ["验收标准", "跑 X 看到 Y", "有效累计", "当前工作段进行中", "暂停计时", "进展备注", "已推进一半", "记录进展", "记备注", "保存归属", "复制话术", "在侧边聊"]) {
      assert.ok(textExp.includes(token), "展开详情必须包含「" + token + "」：\n" + textExp.slice(0, 1200))
    }
    // 暂停/继续按钮发出正确 POST /tasks/action
    clickButton(treeExp, "暂停计时")
    for (let i = 0; i < 8; i++) await Promise.resolve()
    let afterClick = r.rerender()
    assert.equal(uiPosts.length, 1, "点暂停计时发出一次 POST")
    assert.equal(uiPosts[0].action, "task_work")
    assert.equal(uiPosts[0].id, c1.id)
    assert.equal(uiPosts[0].workAction, "pause")
    assert.equal(uiPosts[0].sessionId, "s-1")
    // 切筛选「完成」：只显示已完成项且完成组展开
    const filterDone = collectByClass(afterClick, "tc-filter-btn").find((b) => treeText(b).join("") === "完成（1）")
    filterDone.props.onClick()
    const treeDone = r.rerender()
    const textDone = treeText(treeDone).join("\n")
    assert.ok(textDone.includes("已完成的一条"), "筛选完成展开完成组")
    assert.ok(!textDone.includes("在做的一条"), "筛选完成不显示未完成项")
    clickRowHead(treeDone, c2.id)
    const treeDoneExp = r.rerender()
    assert.ok(treeText(treeDoneExp).join("\n").includes("跑了全部测试：通过"), "完成行展开可见凭据/进展")
    // 时间脉络 tab：按本地日期分组 + 事件 + 休止留白
    const tabTimeline = collectElements(r.rerender(), (el) => el.type === "button" && el.props.role === "tab").find((b) => treeText(b).join("") === "时间脉络")
    tabTimeline.props.onClick()
    const treeTl = r.rerender()
    const textTl = treeText(treeTl).join("\n")
    assert.ok(textTl.includes("时间脉络") && textTl.includes("进度更新") && textTl.includes("已推进一半"), "时间脉络显示事件与备注：\n" + textTl.slice(0, 1200))
    assert.ok(textTl.includes("开始计时") || textTl.includes("任务状态") || textTl.includes("状态变更"), "时间脉络显示计时/状态事件")
    // 报告 tab：日报/周报切换 + KPI + 分段 + 复制/导出按钮
    const tabReport = collectElements(treeTl, (el) => el.type === "button" && el.props.role === "tab").find((b) => treeText(b).join("") === "报告")
    tabReport.props.onClick()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    let treeRep = r.rerender()
    let textRep = treeText(treeRep).join("\n")
    for (const token of ["日报", "周报", "完成", "有进展", "卡住", "有效工时", "完成了", "有进展", "卡住 · 待决策", "下一步", "按目标汇总", "复制 Markdown", "导出 .md", "事实由台账事件即时计算"]) {
      assert.ok(textRep.includes(token), "报告视图必须包含「" + token + "」：\n" + textRep.slice(0, 1500))
    }
    assert.ok(textRep.includes("目标甲"), "报告含按目标汇总：目标甲")
    assert.ok(textRep.includes("本期进展 1/2 → 1/2（0 个百分点，1 次记录）"), "报告视图目标汇总显示本期进度对比：\n" + textRep.slice(-1000))
    clickButton(treeRep, "周报")
    for (let i = 0; i < 8; i++) await Promise.resolve()
    treeRep = r.rerender()
    textRep = treeText(treeRep).join("\n")
    assert.ok(textRep.includes("周报") && textRep.includes("目标甲"), "切周报后即时重算")
    // 复制 Markdown 无剪贴板 ⇒ 可选中文本回退
    const rClip = await renderClientBoard(pV2, { sessionId: "s-1", fetchImpl: repFetch, clipboard: null, clicks: ["报告", "复制 Markdown"] })
    assert.ok(rClip.text.includes("剪贴板不可用"), "复制失败时显示可选中文本块")
    assert.ok(rClip.text.includes("# 工作") || rClip.text.includes("## 完成了"), "回退块包含 Markdown 全文")

    // ④ 手动写：新建目标表单 → POST /tasks/action {action:"goal_create"}；失败行内提示不假装成功
    const actionCalls = []
    let livePayload = pV2
    const writeFetch = (url, init) => {
      if (init && init.method === "POST") {
        const body = JSON.parse(init.body)
        actionCalls.push({ url: String(url), body })
        const res = buildTaskActionRoute({ ws: wsV2, sessionId: body.sessionId, body, config: {}, drift: null })
        if (res.ok === true) livePayload = res
        return Promise.resolve({ json: () => Promise.resolve(res) })
      }
      if (String(url).includes("/tasks/report")) return Promise.resolve({ json: () => Promise.resolve(buildTaskReportRoute({ ws: wsV2, query: new URLSearchParams({ period: "day" }) })) })
      return Promise.resolve({ json: () => Promise.resolve(livePayload) })
    }
    const rForm = await renderClientBoard(pV2, { sessionId: "s-1", fetchImpl: writeFetch })
    clickButton(rForm.tree, "编辑目标")
    let treeForm = rForm.rerender()
    assert.ok(collectElements(treeForm, (el) => el.props["data-testid"] === "goal-form").length === 1, "点编辑目标出现目标表单")
    clickButton(treeForm, "取消")
    treeForm = rForm.rerender()
    // 打开目标菜单 → 新建目标 → 填标题 → 创建
    const pickBtn = collectByClass(treeForm, "tc-goalpick-btn")[0]
    pickBtn.props.onClick()
    treeForm = rForm.rerender()
    clickButton(treeForm, "＋ 新建目标")
    treeForm = rForm.rerender()
    const titleInput = collectElements(treeForm, (el) => el.type === "input" && el.props["aria-label"] === "目标标题")[0]
    assert.ok(titleInput, "新建目标表单有标题输入框")
    titleInput.props.onChange({ target: { value: "人工新目标" } })
    treeForm = rForm.rerender()
    clickButton(treeForm, "创建目标")
    for (let i = 0; i < 8; i++) await Promise.resolve()
    treeForm = rForm.rerender()
    assert.equal(actionCalls.length, 1, "点创建目标发出一次 POST /tasks/action")
    assert.equal(actionCalls[0].url, "/thincoder-suite/api/tasks/action")
    assert.equal(actionCalls[0].body.action, "goal_create")
    assert.equal(actionCalls[0].body.sessionId, "s-1")
    assert.equal(actionCalls[0].body.title, "人工新目标")
    assert.ok(treeText(treeForm).join("\n").includes("人工新目标"), "成功后用返回载荷刷新并选中新目标")
    assert.ok(readTasksView(wsV2).goals.some((gg) => gg.title === "人工新目标"), "写入真的落盘")
    // 拒写（陈旧 rev）⇒ 行内错误提示、不乐观假成功
    const staleFetch = (url, init) => {
      if (init && init.method === "POST") {
        const body = JSON.parse(init.body)
        actionCalls.push({ url: String(url), body })
        return Promise.resolve({ json: () => Promise.resolve(buildTaskActionRoute({ ws: wsV2, sessionId: body.sessionId, body: { ...body, expectedRev: 0 }, config: {}, drift: null })) })
      }
      return Promise.resolve({ json: () => Promise.resolve(readTasksView(wsV2) && buildTasksBoardPayload({ ws: wsV2, sessionId: "s-1", config: {}, drift: null })) })
    }
    const rStale = await renderClientBoard(buildTasksBoardPayload({ ws: wsV2, sessionId: "s-1", config: {}, drift: null }), { sessionId: "s-1", fetchImpl: staleFetch, clicks: ["编辑目标"] })
    clickButton(rStale.tree, "保存目标")
    for (let i = 0; i < 8; i++) await Promise.resolve()
    const staleTree = rStale.rerender()
    assert.ok(treeText(staleTree).join("\n").includes("写入被拒"), "拒写必须行内提示：\n" + treeText(staleTree).join("\n").slice(0, 400))
    assert.ok(treeText(staleTree).join("\n").includes("rev-conflict"), "提示含写门拒绝码")
    const staleAlerts = collectElements(staleTree, (el) => el.props && el.props.role === "alert" && String(el.props.className || "").includes("tc-msg error"))
    assert.ok(staleAlerts.some((el) => treeText(el).join("").includes("写入被拒") && treeText(el).join("").includes("rev-conflict")),
      "真实拒写（rev-conflict）仍必须用红色错误条 role=alert + tc-msg error")
    // v3 终审 finding 4：目标原样保存（无字段变化）→ 写门仍以 no-fields 拒绝且零写入（行为不变），界面显示中性提示、不是红色拒写错误
    {
      const payloadBeforeNoop = buildTasksBoardPayload({ ws: wsV2, sessionId: "s-1", config: {}, drift: null })
      const noopCalls = []
      const noopFetch = (url, init) => {
        if (init && init.method === "POST") {
          const body = JSON.parse(init.body)
          noopCalls.push(body)
          return Promise.resolve({ json: () => Promise.resolve(buildTaskActionRoute({ ws: wsV2, sessionId: body.sessionId, body, config: {}, drift: null })) })
        }
        if (String(url).includes("/tasks/report")) return Promise.resolve({ json: () => Promise.resolve(buildTaskReportRoute({ ws: wsV2, query: new URLSearchParams({ period: "day" }) })) })
        return Promise.resolve({ json: () => Promise.resolve(payloadBeforeNoop) })
      }
      const shaBeforeNoop = tasksFileSha256(wsV2)
      const viewBeforeNoop = readTasksView(wsV2)
      const rNoop = await renderClientBoard(payloadBeforeNoop, { sessionId: "s-1", fetchImpl: noopFetch, clicks: ["编辑目标"] })
      assert.equal(collectElements(rNoop.tree, (el) => el.props && el.props["data-testid"] === "goal-form").length, 1, "编辑目标表单打开")
      clickButton(rNoop.tree, "保存目标")
      for (let i = 0; i < 8; i++) await Promise.resolve()
      const noopTree = rNoop.rerender()
      const noopText = treeText(noopTree).join("\n")
      assert.equal(noopCalls.length, 1, "原样保存仍发出一次 POST（交由写门判定，写门行为不变）")
      assert.equal(noopCalls[0].action, "goal_update")
      assert.ok(noopText.includes("没有任何变化，已跳过写入"), "无变化保存必须显示中性提示：\n" + noopText.slice(0, 500))
      assert.ok(!noopText.includes("写入被拒"), "无变化保存不得显示红色拒写错误：\n" + noopText.slice(0, 500))
      const statusNodes = collectElements(noopTree, (el) => el.props && el.props.role === "status")
      const neutralNode = statusNodes.find((el) => treeText(el).join("").includes("没有任何变化，已跳过写入"))
      assert.ok(neutralNode, "中性提示必须是 role=status 的元素")
      assert.ok(!String(neutralNode.props.className || "").split(/\s+/).includes("error"), "中性提示不得带 error 类：" + neutralNode.props.className)
      const errorBanners = collectElements(noopTree, (el) => {
        const cls = typeof el.props.className === "string" ? el.props.className.split(/\s+/) : []
        return cls.includes("tc-msg") && cls.includes("error")
      })
      assert.equal(errorBanners.length, 0, "无变化保存后页面不得出现 tc-msg error 条：" + errorBanners.map((el) => treeText(el).join("")).join(" | "))
      assert.equal(tasksFileSha256(wsV2), shaBeforeNoop, "no-fields 拒绝零写入（写门行为不变）")
      const viewAfterNoop = readTasksView(wsV2)
      assert.equal(viewAfterNoop.rev, viewBeforeNoop.rev, "no-fields 拒绝不增 rev")
      assert.equal(viewAfterNoop.events.length, viewBeforeNoop.events.length, "no-fields 拒绝不追加事件")
    }
    // 空态：无目标无任务显示新建目标与空台账空态
    const emptyPayload = buildTasksBoardPayload({ ws: wsEmpty, sessionId: "s-1", config: {}, drift: null })
    const rEmpty = await renderClientBoard(emptyPayload, { sessionId: "s-1" })
    assert.ok(rEmpty.defaultText.includes("新建目标"), "无目标空态显示新建目标")
    assert.ok(rEmpty.defaultText.includes("台账还是空的"), "无任务空态明确")
    assert.ok(!rEmpty.defaultText.includes("已完成（0）"), "无完成项不得渲染已完成（0）")
    assert.ok(rEmpty.defaultText.includes("未归属"), "默认未归属目标卡")

    // 未归属 pseudo-goal 卡：百分比按根任务权重和（wp/sumW）汇总，挂钟跨度只取最早开始→最晚完成（不得混入权重和）
    {
      let revU = 0
      const uA = applyTaskCreate(wsUnowned, { kind: "work", title: "未归属待办", check: "看权重汇总", weight: 3, progress: { done: 2, total: 4 }, sessionId: "s-1", expectedRev: revU, now: "2026-12-17T00:00:00.000Z" })
      assert.equal(uA.ok, true, JSON.stringify(uA)); revU = uA.rev
      const uB = applyTaskCreate(wsUnowned, { kind: "work", title: "未归属已完成", check: "看挂钟跨度", weight: 1, sessionId: "s-1", expectedRev: revU, now: "2026-12-17T01:00:00.000Z" })
      assert.equal(uB.ok, true, JSON.stringify(uB)); revU = uB.rev
      let uTr = applyTaskTransition(wsUnowned, { id: uB.id, to: "已接手", expectedRev: revU, now: "2026-12-17T01:00:00.000Z" }); assert.equal(uTr.ok, true, JSON.stringify(uTr)); revU = uTr.rev
      uTr = applyTaskTransition(wsUnowned, { id: uB.id, to: "在做", expectedRev: revU, now: "2026-12-17T01:00:00.000Z" }); assert.equal(uTr.ok, true, JSON.stringify(uTr)); revU = uTr.rev
      uTr = applyTaskTransition(wsUnowned, { id: uB.id, to: "完成", evidence: "计时 59.999 秒后完成", expectedRev: revU, now: "2026-12-17T01:00:59.999Z" }); assert.equal(uTr.ok, true, JSON.stringify(uTr)); revU = uTr.rev
      const pU = buildTasksBoardPayload({ ws: wsUnowned, sessionId: "s-1", config: {}, drift: null, now: "2026-12-17T02:00:00.000Z" })
      assert.equal(pU.goals.length, 0, "未归属夹具没有目标")
      assert.equal(pU.tasks.find((t) => t.id === uA.id).goalId, null)
      assert.equal(pU.tasks.find((t) => t.id === uB.id).goalId, null)
      const rUnowned = await renderClientBoard(pU, { sessionId: "s-1" })
      assert.ok(rUnowned.defaultText.includes("未归属"), "无目标时默认选中未归属 pseudo-goal 卡")
      const pctEl = collectElements(rUnowned.tree, (el) => el.props && el.props["data-testid"] === "goal-percent")[0]
      assert.ok(pctEl, "未归属卡片必须渲染百分比")
      assert.equal(treeText(pctEl).join(""), "63%", "未归属进度 = (3×50% + 1×100%) / (3+1) = 62.5% → 63%（不得把挂钟毫秒当权重分母）")
      const statsEl = collectByClass(rUnowned.tree, "tc-goalcard-stats")[0]
      assert.ok(statsEl, "未归属卡片必须渲染时间统计")
      const statsText = treeText(statsEl).join("")
      assert.ok(statsText.includes("挂钟跨度 59s"), "未归属挂钟跨度 = 最早开始→最晚完成 = 59.999s → 59s（不得加上权重和 4ms 变成 1m）：" + statsText)
      assert.ok(!statsText.includes("挂钟跨度 1m"), "未归属挂钟跨度不得被权重和污染")
    }

    // ⑥ 筛选 chips 计数（v3 US-2 / 设计 §6.2 / §7）：真实 node:vm 渲染断言（非源码正则）。
    //    计数唯一来源 = 当前渲染的 scoped 快照（当前选中目标含未归属伪目标 × 当前范围 all/mine/claimable）
    //    + 与列表过滤同一个 taskMatchesFilter(t, key, sessionId) 谓词；不使用后端 statusCounts。
    //    夹具：两个真实目标 + 未归属伪目标，覆盖 待办/已接手/在做/卡住/完成 × work/decision × 本会话/他人。
    {
      let chipRev = 0
      const CHIP_NOW = Date.parse("2026-12-17T03:00:00.000Z")
      let chipTick = 0
      const chipNow = () => new Date(CHIP_NOW + (chipTick++) * 60000).toISOString()
      // 目标乙先建（01:00）、目标甲后建（02:00）⇒ 目标甲是最近更新的进行中目标（默认选中）
      const chipGoalB = applyGoalCreate(wsChips, { title: "目标乙", description: "另一个目标", source: "user", sessionId: "s-1", expectedRev: chipRev, now: "2026-12-17T01:00:00.000Z" })
      assert.equal(chipGoalB.ok, true, "夹具建目标乙必须成功：" + JSON.stringify(chipGoalB)); chipRev = chipGoalB.rev
      const chipGoalA = applyGoalCreate(wsChips, { title: "目标甲", description: "默认目标", source: "user", sessionId: "s-1", expectedRev: chipRev, now: "2026-12-17T02:00:00.000Z" })
      assert.equal(chipGoalA.ok, true, "夹具建目标甲必须成功：" + JSON.stringify(chipGoalA)); chipRev = chipGoalA.rev
      const chipTask = (over) => {
        const r = applyTaskCreate(wsChips, { kind: "work", title: "计数任务", check: "看 chip 计数", expectedRev: chipRev, now: chipNow(), ...over })
        assert.equal(r.ok, true, "夹具建单必须成功：" + JSON.stringify(r)); chipRev = r.rev; return r.id
      }
      const chipMove = (id, to, extra = {}) => {
        const r = applyTaskTransition(wsChips, { id, to, expectedRev: chipRev, now: chipNow(), ...extra })
        assert.equal(r.ok, true, "夹具迁移必须成功：" + JSON.stringify(r)); chipRev = r.rev; return id
      }
      const chipDoing = (id) => { chipMove(id, "已接手"); chipMove(id, "在做"); return id }
      const chipDone = (id) => { chipDoing(id); chipMove(id, "完成", { evidence: "夹具：跑完检查，通过" }); return id }
      const chipBlocked = (id) => { chipMove(id, "卡住", { reason: "等外部输入", blockedBy: "external" }); return id }
      // 目标甲：a1 待办己 · a2 决策待办己 · a3 他人待办 · a4 在做己 · a5 决策在做己 · a6 完成己
      chipTask({ goalId: chipGoalA.id, kind: "work", title: "甲-待办己", sessionId: "s-1" })
      chipTask({ goalId: chipGoalA.id, kind: "decision", title: "甲-决策待办己", sessionId: "s-1" })
      const a3 = chipTask({ goalId: chipGoalA.id, kind: "work", title: "甲-他人待办", sessionId: "s-other" })
      chipDoing(chipTask({ goalId: chipGoalA.id, kind: "work", title: "甲-在做己", sessionId: "s-1" }))
      chipDoing(chipTask({ goalId: chipGoalA.id, kind: "decision", title: "甲-决策在做己", sessionId: "s-1" }))
      chipDone(chipTask({ goalId: chipGoalA.id, kind: "work", title: "甲-完成己", sessionId: "s-1" }))
      // 目标乙：b1 待办己 · b2 决策完成己 · b3 卡住己 · b4 他人卡住 · b5 决策卡住己
      chipTask({ goalId: chipGoalB.id, kind: "work", title: "乙-待办己", sessionId: "s-1" })
      chipDone(chipTask({ goalId: chipGoalB.id, kind: "decision", title: "乙-决策完成己", sessionId: "s-1" }))
      chipBlocked(chipTask({ goalId: chipGoalB.id, kind: "work", title: "乙-卡住己", sessionId: "s-1" }))
      chipBlocked(chipTask({ goalId: chipGoalB.id, kind: "work", title: "乙-卡住他人", sessionId: "s-other" }))
      chipBlocked(chipTask({ goalId: chipGoalB.id, kind: "decision", title: "乙-决策卡住己", sessionId: "s-1" }))
      // 未归属伪目标：u1 待办己 · u2 完成己 · u3 决策他人待办 · u4 他人在做 · u5 卡住己
      chipTask({ kind: "work", title: "未-待办己", sessionId: "s-1" })
      chipDone(chipTask({ kind: "work", title: "未-完成己", sessionId: "s-1" }))
      chipTask({ kind: "decision", title: "未-决策他人待办", sessionId: "s-other" })
      chipDoing(chipTask({ kind: "work", title: "未-在做他人", sessionId: "s-other" }))
      chipBlocked(chipTask({ kind: "work", title: "未-卡住己", sessionId: "s-1" }))

      const CHIP_DEFS = [["all", "全部"], ["open", "未完成"], ["decision", "待决策"], ["todo", "待办"], ["claimable", "待接手"], ["doing", "在做"], ["blocked", "卡住"], ["done", "完成"]]
      const chipsOf = (tree) => collectByClass(tree, "tc-filter-btn")
      const chipByKey = (tree, key) => {
        const btns = chipsOf(tree)
        assert.equal(btns.length, 8, "八档筛选 chips 必须齐全（查找 " + key + "）")
        return btns[CHIP_DEFS.findIndex(([k]) => k === key)]
      }
      const assertChipBar = (tree, expected, activeKey) => {
        const btns = chipsOf(tree)
        assert.equal(btns.length, 8, "八档筛选 chips 必须齐全")
        assert.deepEqual(btns.map((b) => treeText(b).join("")), CHIP_DEFS.map(([k, label]) => label + "（" + expected[k] + "）"), "每个 chip 必须显示 label（当前目标+当前范围的匹配计数，含 0）")
        assert.deepEqual(btns.map((b) => b.props["aria-pressed"]), CHIP_DEFS.map(([k]) => (k === activeKey ? "true" : "false")), "aria-pressed 只标当前筛选")
        assert.deepEqual(btns.map((b) => b.props.className.split(/\s+/).includes("active")), CHIP_DEFS.map(([k]) => k === activeKey), "active 类只标当前筛选")
        assert.ok(btns.every((b) => typeof b.props.onClick === "function"), "每个 chip 保留 onClick")
        return btns
      }
      // 点遍八档 chip：点后渲染的 tc-tasks-row 行数必须逐档等于该 chip 显示的计数；每档 active/aria-pressed 随之切换。
      const clickEveryChip = (r, expected) => {
        let tree = r.rerender()
        let active = CHIP_DEFS.map(([k]) => k).find((k) => chipByKey(tree, k).props["aria-pressed"] === "true")
        assert.ok(active, "必须有一个 aria-pressed=true 的激活 chip")
        assert.equal(chipsOf(tree).filter((b) => b.props["aria-pressed"] === "true").length, 1, "激活 chip 必须唯一")
        assertChipBar(tree, expected, active)
        for (const [key, label] of CHIP_DEFS) {
          const before = chipByKey(tree, key)
          const shown = Number(treeText(before).join("").match(/（(\d+)）$/)[1])
          assert.equal(shown, expected[key], "chip 显示计数必须等于夹具期望：" + key)
          before.props.onClick()
          tree = r.rerender()
          assertChipBar(tree, expected, key)
          const clickedText = treeText(chipByKey(tree, key)).join("")
          assert.ok(clickedText.endsWith("（" + shown + "）"), "点后的 chip 仍显示同一计数：" + clickedText)
          const rows = collectByClass(tree, "tc-tasks-row")
          assert.equal(rows.length, shown, "点「" + clickedText + "」后渲染的任务行数必须等于其显示计数（实测 " + rows.length + " 行 / 计数 " + shown + "）")
          if (shown === 0) {
            assert.ok(clickedText.endsWith("（0）"), "零匹配 chip 必须显示（0）：" + clickedText)
            assert.equal(rows.length, 0, "零匹配时不得渲染任务行")
            assert.ok(expected.all > 0 && treeText(tree).join("\n").includes("当前筛选无匹配") && treeText(tree).join("\n").includes("没有符合「" + label + "」的任务"), "零匹配但 scoped 非空 ⇒ 显示筛选空态（不是无任务空态）")
          }
          const ids = rows.map((row) => row.props["data-task-id"])
          assert.equal(new Set(ids).size, ids.length, "同一任务不得重复成行")
          assert.ok(ids.every((id) => typeof id === "string" && id.length > 0), "每行必须带 data-task-id")
        }
        return tree
      }
      const clickScope = (r, title) => {
        const tree = r.rerender()
        const btn = collectByClass(tree, "tc-scope-btn").find((b) => treeText(b).join("").startsWith(title))
        assert.ok(btn, "范围切换必须存在「" + title + "」")
        btn.props.onClick()
        return r.rerender()
      }
      const clickGoal = (r, title) => {
        let tree = r.rerender()
        const pick = collectByClass(tree, "tc-goalpick-btn")[0]
        assert.ok(pick, "目标选择器必须存在")
        pick.props.onClick()
        tree = r.rerender()
        const item = collectByClass(tree, "tc-goalitem").find((b) => {
          const tt = collectByClass(b, "tc-goalitem-title")[0]
          return (tt ? treeText(tt).join("") : treeText(b).join("")) === title || treeText(b).join("") === title
        })
        assert.ok(item, "目标菜单必须列出「" + title + "」")
        item.props.onClick()
        return r.rerender()
      }

      const chipClaimCalls = []
      const chipFetch = (url, init) => {
        if (init && init.method === "POST") {
          const body = JSON.parse(init.body)
          chipClaimCalls.push({ url: String(url), body })
          const res = buildTaskClaimResult({ ws: wsChips, sessionId: body.sessionId, id: body.id, config: {}, drift: null })
          return Promise.resolve({ json: () => Promise.resolve(res) })
        }
        return Promise.resolve({ json: () => Promise.resolve(buildTasksBoardPayload({ ws: wsChips, sessionId: "s-1", config: {}, drift: null })) })
      }
      const chipIntervals = []
      const rChips = await renderClientBoard(buildTasksBoardPayload({ ws: wsChips, sessionId: "s-1", config: {}, drift: null }), {
        sessionId: "s-1", fetchImpl: chipFetch,
        setInterval: (fn) => { chipIntervals.push(fn); return chipIntervals.length }, clearInterval: () => {},
      })
      let treeChips = rChips.rerender()
      // t-55：默认目标视图 = 全部目标（跨目标+未归属）；先验证默认全目标视图，再切回目标甲继续既有目标内断言。
      const pickDefault = collectByClass(treeChips, "tc-goalpick-btn")[0]
      assert.ok(treeText(pickDefault).join("").includes("目标：全部目标"), "t-55：默认目标视图必须是全部目标")
      assert.ok(treeText(treeChips).join("\n").includes("全部目标视图"), "t-55：默认全部目标视图应有说明")
      assert.ok(!treeText(pickDefault).join("").includes("目标甲"), "默认不再被单个目标（且非当前会话）占满视图")
      treeChips = clickGoal(rChips, "目标甲")
      const pickInit = collectByClass(treeChips, "tc-goalpick-btn")[0]
      assert.ok(treeText(pickInit).join("").includes("目标甲"), "切到目标甲后显示目标甲（目标聚焦仍可用）")
      const activeScopeInit = collectByClass(treeChips, "tc-scope-btn").find((b) => b.props["aria-pressed"] === "true")
      assert.ok(activeScopeInit && treeText(activeScopeInit).join("").startsWith("本会话"), "默认范围 = 本会话")
      // 默认「全部」首渲染：已完成组仍默认折叠（既有行为不变），chip 计数仍含已完成任务
      const A_MINE = { all: 5, open: 4, decision: 2, todo: 2, claimable: 0, doing: 2, blocked: 0, done: 1 }
      assertChipBar(treeChips, A_MINE, "all")
      assert.equal(collectByClass(treeChips, "tc-tasks-row").length, 4, "默认 all：已完成组折叠，仅渲染未完成的 4 行")
      const initDoneToggle = collectByClass(treeChips, "tc-tasks-group-toggle")[0]
      assert.ok(initDoneToggle && initDoneToggle.props["aria-expanded"] === "false" && treeText(initDoneToggle).join("").includes("已完成（1）"), "默认已完成组折叠并显示已完成（1）")
      assert.ok(treeText(treeChips).join("\n").includes("待接手（0）") && treeText(treeChips).join("\n").includes("卡住（0）"), "计数为 0 的 chip 也必须显示（0）")
      assert.ok(Object.values(A_MINE).reduce((a, b) => a + b, 0) > A_MINE.all, "各档计数按谓词独立计数、可重叠（不要求相加等于全部，也不是后端 statusCounts）")
      // 目标甲 / 本会话：八档逐一点击 → 行数与显示计数一致（点「全部」也展开已完成组）
      clickEveryChip(rChips, A_MINE)
      // 切范围到「全部」：同一目标甲，计数随范围变化；点击逐档核对行数 == 计数
      clickScope(rChips, "全部")
      const A_ALL = { all: 6, open: 5, decision: 2, todo: 3, claimable: 1, doing: 2, blocked: 0, done: 1 }
      clickEveryChip(rChips, A_ALL)
      // 切范围到「待接手」：scope 切换把 activeFilter 重置为 all；可接手 = 他人未完成（a3）
      clickScope(rChips, "待接手")
      clickEveryChip(rChips, { all: 1, open: 1, decision: 0, todo: 1, claimable: 1, doing: 0, blocked: 0, done: 0 })
      // 切目标到目标乙（范围仍为待接手）：他人卡住的 b4 可接手；自己的待办/卡住/完成不计入
      clickGoal(rChips, "目标乙")
      clickEveryChip(rChips, { all: 1, open: 1, decision: 0, todo: 0, claimable: 1, doing: 0, blocked: 1, done: 0 })
      // 目标乙 / 本会话：待决策只算未完成的决策（b5 卡住的决策）；已完成的决策 b2 不进待决策
      clickScope(rChips, "本会话")
      clickEveryChip(rChips, { all: 4, open: 3, decision: 1, todo: 1, claimable: 0, doing: 0, blocked: 2, done: 1 })
      // 目标乙 / 全部
      clickScope(rChips, "全部")
      clickEveryChip(rChips, { all: 5, open: 4, decision: 1, todo: 1, claimable: 1, doing: 0, blocked: 3, done: 1 })
      // 切目标到未归属伪目标（范围仍为全部）：计数 = 仅未归属任务（goalId 为空）
      clickGoal(rChips, "未归属")
      clickEveryChip(rChips, { all: 5, open: 4, decision: 1, todo: 2, claimable: 2, doing: 1, blocked: 1, done: 1 })
      // 未归属 / 本会话
      clickScope(rChips, "本会话")
      clickEveryChip(rChips, { all: 3, open: 2, decision: 0, todo: 1, claimable: 0, doing: 0, blocked: 1, done: 1 })
      // 未归属 / 待接手：他人待办 u3 + 他人在做 u4 都可接手
      clickScope(rChips, "待接手")
      clickEveryChip(rChips, { all: 2, open: 2, decision: 1, todo: 1, claimable: 2, doing: 1, blocked: 0, done: 0 })

      // —— 写操作后计数自动更新（每次渲染从当前读面派生，不另存计数）——
      clickGoal(rChips, "目标甲")
      let treeClaimBefore = clickScope(rChips, "全部")
      assertChipBar(treeClaimBefore, A_ALL, "all")
      assert.equal(chipClaimCalls.length, 0, "接手前不得有写请求")
      const claimBtn = findButton(treeClaimBefore, "接手")
      assert.ok(claimBtn, "目标甲/全部范围里唯一可接手的 a3 必须渲染「接手」按钮")
      claimBtn.props.onClick()
      for (let i = 0; i < 8; i++) await Promise.resolve()
      assert.equal(chipClaimCalls.length, 1, "点「接手」发出一次 POST /tasks/claim")
      assert.equal(chipClaimCalls[0].url, "/thincoder-suite/api/tasks/claim")
      assert.equal(chipClaimCalls[0].body.id, a3, "接手的是 a3")
      assert.equal(readTasksView(wsChips).tasks.find((t) => t.id === a3).owner, "s-1", "接手必须真的落盘")
      chipRev = readTasksView(wsChips).rev // 接手经写门 rev+1：后续外部写用最新 rev
      let treeAfterClaim = rChips.rerender()
      const A_ALL_CLAIMED = { all: 6, open: 5, decision: 2, todo: 3, claimable: 0, doing: 2, blocked: 0, done: 1 }
      assertChipBar(treeAfterClaim, A_ALL_CLAIMED, "all")
      assert.ok(treeText(treeAfterClaim).join("\n").includes("待接手（0）"), "接手后「待接手」计数由 1 降为 0 并显示（0）")
      chipByKey(treeAfterClaim, "all").props.onClick()
      treeAfterClaim = rChips.rerender()
      assert.equal(collectByClass(treeAfterClaim, "tc-tasks-row").length, 6, "接手后点「全部（6）」渲染 6 行，与显示计数一致")
      // —— 轮询（15s load）：外部会话在目标甲新增一条待办 ⇒ tick 前仍显示旧计数，tick 拉取后计数自动更新 ——
      assert.ok(chipIntervals.length >= 1, "面板必须注册轮询定时器（setInterval）")
      const chipPollTick = chipIntervals[chipIntervals.length - 1]
      const pollAdded = applyTaskCreate(wsChips, { kind: "work", title: "甲-轮询新增", check: "看轮询刷新计数", goalId: chipGoalA.id, sessionId: "s-other", expectedRev: chipRev, now: chipNow() })
      assert.equal(pollAdded.ok, true, "夹具轮询新增必须成功：" + JSON.stringify(pollAdded)); chipRev = pollAdded.rev
      assertChipBar(rChips.rerender(), A_ALL_CLAIMED, "all")
      chipPollTick()
      for (let i = 0; i < 8; i++) await Promise.resolve()
      const treeAfterPoll = rChips.rerender()
      const A_ALL_POLLED = { all: 7, open: 6, decision: 2, todo: 4, claimable: 1, doing: 2, blocked: 0, done: 1 }
      assertChipBar(treeAfterPoll, A_ALL_POLLED, "all")
      assert.ok(treeText(treeAfterPoll).join("\n").includes("全部（7）") && treeText(treeAfterPoll).join("\n").includes("待办（4）") && treeText(treeAfterPoll).join("\n").includes("待接手（1）"), "轮询拉取后 chips 计数自动更新")
      // —— 刷新按钮：再外部新增一条本会话待办 ⇒ 点「刷新」后计数自动更新 ——
      const refreshAdded = applyTaskCreate(wsChips, { kind: "work", title: "甲-刷新新增", check: "看刷新按钮更新计数", goalId: chipGoalA.id, sessionId: "s-1", expectedRev: chipRev, now: chipNow() })
      assert.equal(refreshAdded.ok, true, "夹具刷新新增必须成功：" + JSON.stringify(refreshAdded)); chipRev = refreshAdded.rev
      assertChipBar(rChips.rerender(), A_ALL_POLLED, "all")
      clickButton(treeAfterPoll, "刷新")
      for (let i = 0; i < 8; i++) await Promise.resolve()
      const treeAfterRefresh = rChips.rerender()
      const A_ALL_FINAL = { all: 8, open: 7, decision: 2, todo: 5, claimable: 1, doing: 2, blocked: 0, done: 1 }
      assertChipBar(treeAfterRefresh, A_ALL_FINAL, "all")
      assert.ok(treeText(treeAfterRefresh).join("\n").includes("全部（8）") && treeText(treeAfterRefresh).join("\n").includes("未完成（7）"), "点「刷新」拉取后 chips 计数自动更新")
      assert.equal(collectByClass(treeAfterRefresh, "tc-tasks-row").length, 8, "刷新后「全部（8）」渲染 8 行，与显示计数一致")
    }

    // ⑤ 侧栏适配器矩阵（stub 服务 + 可控定时器）：默认 better；窗口内 better 出现只挂 better；否则一次性定案原生；都无降级；迟到不改挂；cleanup 注销
    function mountEnv(services, opts = {}) {
      const calls = { better: null, betterOpened: [], betterDisposed: 0, native: null, nativeDisposed: 0, slotRegs: [], slotInjected: [], warns: [] }
      let tickFn = null
      const { exports: m } = loadClientBundle({
        setInterval: (fn) => { tickFn = fn; return 1 }, clearInterval: () => { tickFn = null },
        console: { warn: (...a) => calls.warns.push(a.join(" ")) },
      })
      const sbSvc = services.better ? {
        registerTab: (d) => { calls.better = d; return () => { calls.betterDisposed++ } },
        openTab: (seed) => { calls.betterOpened.push(seed) },
      } : undefined
      const nativeSvc = services.native ? {
        register: (d) => { calls.native = d; return () => { calls.nativeDisposed++ } },
      } : undefined
      const ctx = {
        get: (name) => {
          if (services.dynamic && Object.prototype.hasOwnProperty.call(services.dynamic, name)) return services.dynamic[name]()
          if (name === "connection") return { api: null }
          if (name === "betterSidebar") return sbSvc
          if (name === "sidebarRightTabs") return nativeSvc
          return undefined
        },
        slots: {
          inject: (slot, fn) => {
            calls.slotInjected.push(slot)
            if (slot === "settings.section") { fn(); return () => {} }
            if (slot === "sidebar.right.pane.tab") {
              if (services.native && services.nativeThrowSlot) throw new Error("slot boom")
              const inner = fn(); calls.slotRegs.push(inner); return () => { if (typeof inner === "function") inner() }
            }
            return () => {}
          },
          register: (desc, comp) => { calls.slotRegs.push({ desc, comp }); return () => {} },
        },
        effect: (fn) => { calls.dispose = fn(); return () => {} },
      }
      if (services.native && services.nativeThrow) nativeSvc.register = () => { throw new Error("native boom") }
      let threw = null
      try { m.apply(ctx) } catch (e) { threw = e }
      if (opts.timers && typeof opts.timers.setInterval === "function") { /* not used */ }
      return { calls, tick: () => { if (tickFn) tickFn() }, hasTimer: () => typeof tickFn === "function", threw, exports: m }
    }
    // 同时有 better 与 native ⇒ 默认只挂 better，原生不注册
    const both = mountEnv({ better: true, native: true })
    assert.equal(both.threw, null)
    assert.ok(both.calls.better, "有 better ⇒ 挂 better")
    assert.equal(both.calls.better.title(), "工作台账")
    assert.equal(both.calls.betterOpened[0].type, "thincoder:tasks")
    assert.equal(both.calls.native, null, "有 better 不挂原生（不重复入口）")
    // 只有 native ⇒ 必须等有界窗口结束才定案；注册原生 tab + 同 id 槽位组件
    const nat = mountEnv({ native: true })
    assert.equal(nat.threw, null)
    assert.equal(nat.calls.native, null, "窗口未结束前不急着定案")
    for (let i = 0; i < 24; i++) nat.tick()
    assert.ok(nat.calls.native, "窗口结束 ⇒ 挂原生 sidebarRightTabs")
    assert.equal(nat.calls.native.id, "@dsh-external/dsh-thincoder-suite")
    assert.equal(nat.calls.native.kind, "thincoder-tasks")
    assert.equal(nat.calls.native.priority, "extension")
    assert.equal(nat.calls.native.title(), "工作台账")
    assert.ok(Array.isArray(nat.calls.native.guide) && nat.calls.native.guide.length === 1)
    assert.ok(nat.calls.slotInjected.includes("sidebar.right.pane.tab"), "通过 slots.inject 注册原生槽位")
    const slotReg = nat.calls.slotRegs.find((x) => x && x.desc && x.desc.name === "sidebar.right.pane.tab")
    assert.ok(slotReg, "sidebar.right.pane.tab 槽位已注册")
    assert.equal(slotReg.desc.key, "@dsh-external/dsh-thincoder-suite", "槽位 key 与 tab id 相同")
    assert.equal(typeof slotReg.comp, "function", "槽位组件是同一 TasksPanel 的包装")
    assert.equal(nat.calls.better, null)
    assert.ok(!nat.hasTimer(), "定案后清除重试定时器")
    // 窗口后迟到的 better：不改挂（直到重载/页面重开）
    const lateEnv = mountEnv({ dynamic: { betterSidebar: () => null, sidebarRightTabs: () => ({ register: (d) => { lateEnv.calls.native = d; return () => {} } }) } })
    for (let i = 0; i < 24; i++) lateEnv.tick()
    assert.ok(lateEnv.calls.native, "窗口结束定案原生")
    const regCountBefore = 1
    for (let i = 0; i < 30; i++) lateEnv.tick()
    assert.equal(lateEnv.calls.native ? 1 : 0, regCountBefore, "窗口后不再重试/不改挂")
    // 窗口内 better 出现 ⇒ 只挂 better，未挂原生
    const lateBetterServices = { better: true, native: true, dynamic: { betterSidebar: () => null } }
    // 手工构造：前 3 tick 无 better，然后变有；native 明明可用但窗口内 better 出现只挂 better
    let betterVisible = false
    const lateBetter = (() => {
      const calls = { better: null, betterOpened: [], native: null }
      let tick = null
      const { exports: m } = loadClientBundle({ setInterval: (fn) => { tick = fn; return 1 }, clearInterval: () => { tick = null } })
      const sb = { registerTab: (d) => { calls.better = d; return () => {} }, openTab: (s) => calls.betterOpened.push(s) }
      const nv = { register: (d) => { calls.native = d; return () => {} } }
      m.apply({
        get: (n) => n === "connection" ? { api: null } : n === "betterSidebar" ? (betterVisible ? sb : null) : n === "sidebarRightTabs" ? nv : undefined,
        slots: { inject: (slot, fn) => { if (slot === "sidebar.right.pane.tab") { fn(); return () => {} } return () => {} }, register: () => () => {} },
        effect: (fn) => { calls.dispose = fn(); return () => {} },
      })
      return { calls, tickOnce: () => tick && tick() }
    })()
    for (let i = 0; i < 3; i++) lateBetter.tickOnce()
    assert.equal(lateBetter.calls.native, null)
    betterVisible = true
    lateBetter.tickOnce()
    assert.ok(lateBetter.calls.better, "窗口内迟到的 better 仍会被选中")
    assert.equal(lateBetter.calls.native, null, "已挂 better 后不再挂原生")
    // 都无 ⇒ 不抛，窗口结束 warn 一次并保留会话内降级（不注册）
    const none = mountEnv({})
    assert.equal(none.threw, null, "二者都无不得抛")
    for (let i = 0; i < 24; i++) none.tick()
    assert.equal(none.calls.better, null)
    assert.equal(none.calls.native, null)
    assert.ok(none.calls.warns.some((w) => w.includes("task_list view=board")), "降级留痕 warn：" + JSON.stringify(none.calls.warns))
    // 服务抛错按不可用处理，不崩
    const nativeThrow = mountEnv({ native: true, nativeThrow: true })
    assert.equal(nativeThrow.threw, null, "原生服务抛错不得崩")
    for (let i = 0; i < 24; i++) nativeThrow.tick()
    assert.equal(nativeThrow.calls.native, null)
    const slotThrow = mountEnv({ native: true, nativeThrowSlot: true })
    for (let i = 0; i < 24; i++) slotThrow.tick()
    assert.equal(slotThrow.threw, null)
    assert.equal(slotThrow.calls.native, null)
    // cleanup 注销已挂入口与定时器
    const betterClean = mountEnv({ better: true })
    assert.ok(betterClean.calls.better)
    assert.equal(typeof betterClean.calls.dispose, "function")
    betterClean.calls.dispose()
    assert.equal(betterClean.calls.betterDisposed, 1, "cleanup 注销 better tab")
    const nativeClean = mountEnv({ native: true })
    for (let i = 0; i < 24; i++) nativeClean.tick()
    assert.ok(nativeClean.calls.native)
    nativeClean.calls.dispose()
    assert.equal(nativeClean.calls.nativeDisposed, 1, "cleanup 注销原生注册")
    // 原生槽位包装渲染同一 TasksPanel
    const pane = slotReg.comp({ sessionId: "s-1" })
    assert.equal(typeof pane.type, "function", "原生槽位组件返回 TasksPanel 元素")
  } finally {
    for (const d of [ws, wsV2, wsEmpty, wsUnowned, wsChips]) rmSync(d, { recursive: true, force: true })
  }
})
// 变异自证：去掉 buildTaskClickPayload 里的任一要素（如 docs 恒空数组）⇒ ② 红；组件不渲染某一段 ⇒ ③ 红；
// 把默认态改回折叠（`useState(false)`）⇒ ③ 的 `defaultText`（不点按钮）断言红；把「收起/展开」的切换删掉 ⇒
// 助手拿不到 collapsedText / 文本回不来 ⇒ 红。
// ④（T-32 优先级 / 环图 / T-33 收展 / T-34 五态）的变异自证见 ④-a / ④-b / ④-c / ④-d 四段的内联注
// （0 不显示 / 计数读 counts / 配色改动 / 默认改收起 / 删色条 都要能红）。

/**
 * 用**真实客户端组件**渲染看板：首渲染 → 放行 fetch 的微任务 → 记下**默认态** →
 * 显式「收起」再「展开」（验证折叠分支仍在、按钮仍可切换）→（可选）点某按钮 / 点「看详情」/ 点一串按钮。
 * ★ 设计档 §19.9「默认展开腿」：看板自批36-补3 起**默认展开**；折叠分支**保留**——本助手对这两面都取证。
 * @param {{detail?: boolean, clickLabel?: string, clipboard?: null, fetchImpl?: Function, clicks?: string[]}} [opts]
 *   `fetchImpl` 覆盖默认的「永远返回同一份载荷」（批 36-补：接手的 POST 要能落到真实 host 实现上）；
 *   `clicks` = 依次点击的按钮文案（每点一次都放行微任务并重渲染）。
 * @returns {Promise<{text, defaultText, collapsedText, tree, tab}>}
 *   `defaultText` = 数据落地后的**默认态**（不点任何按钮）；`collapsedText` = 显式点「收起」后的折叠态。
 */
async function renderClientBoard(payload, { detail = false, clickLabel = null, clipboard, fetchImpl, clicks, sessionId = "s-1", setInterval: setIntervalImpl, clearInterval: clearIntervalImpl } = {}) {
  const harness = makeHookHarness()
  const { exports: mod } = loadClientBundle({
    React: harness.React,
    fetchImpl: fetchImpl || (() => Promise.resolve({ json: () => Promise.resolve(payload) })),
    clipboard,
    setInterval: setIntervalImpl,
    clearInterval: clearIntervalImpl,
  })
  let tabDesc = null
  mod.apply(fakeClientCtx({ registerTab: (d) => { tabDesc = d; return () => {} } }).ctx)
  assert.ok(tabDesc && typeof tabDesc.component === "function", "必须先注册出可渲染的 tab descriptor")
  const props = { ctx: {}, scope: { sessionId }, tab: { id: "thincoder:tasks" }, visible: true }
  harness.render(tabDesc.component, props) // 挂载：effect 发起拉取（promise 尚未落地）
  for (let i = 0; i < 8; i++) await Promise.resolve() // 放行 fetch → json → setState 的微任务链
  let tree = harness.render(tabDesc.component, props)
  // ★ 默认态（§19.9「默认展开腿」：应为**展开**）—— 必须在任何点击之前取，才能证明「不用点就看得见」。
  const defaultText = treeText(tree).join("\n")
  // 兼容分支：若默认态是折叠（按钮文案「展开」），先点开再继续（本批之外的人改回折叠也不崩）。
  if (findButton(tree, "展开")) {
    clickButton(tree, "展开")
    tree = harness.render(tabDesc.component, props)
  }
  // 折叠分支必须仍在且可切换：显式「收起」取折叠态文本，再点回「展开」。
  let collapsedText = null
  if (findButton(tree, "收起")) {
    clickButton(tree, "收起")
    const collapsedTree = harness.render(tabDesc.component, props)
    collapsedText = treeText(collapsedTree).join("\n")
    clickButton(collapsedTree, "展开")
    tree = harness.render(tabDesc.component, props)
  }
  assert.ok(!treeText(tree).join("\n").includes("看板数据不可得"), "展开后不得是「数据不可得」态：" + treeText(tree).join("\n").slice(0, 200))
  if (detail) {
    // 2026-12-16 v2.1：默认紧凑行不显示动作按钮；detail 选项先「全部展开」再点「看详情」。
    if (!findButton(tree, "看详情")) {
      clickButton(tree, "全部展开")
      tree = harness.render(tabDesc.component, props)
    }
    clickButton(tree, "看详情")
    tree = harness.render(tabDesc.component, props)
  }
  if (clickLabel) {
    clickButton(tree, clickLabel)
    tree = harness.render(tabDesc.component, props)
  }
  for (const label of Array.isArray(clicks) ? clicks : []) {
    clickButton(tree, label)
    for (let i = 0; i < 8; i++) await Promise.resolve() // 放行 POST → 载荷 → setState
    tree = harness.render(tabDesc.component, props)
  }
  return {
    text: treeText(tree).join("\n"), defaultText, collapsedText, tree, tab: tabDesc,
    // 供新 UI 腿做连续、定向交互（每次点击后调用 rerender() 取最新树，内存 state 在同一 harness 内保留）。
    rerender: () => harness.render(tabDesc.component, props),
  }
}

/** 在元素树里按**可见文本**找按钮（找不到 ⇒ `null`；函数组件就地求值）。 */
function findButton(node, label) {
  if (node === null || node === undefined || typeof node === "boolean") return null
  if (Array.isArray(node)) { for (const c of node) { const r = findButton(c, label); if (r) return r } return null }
  if (typeof node !== "object") return null
  if (typeof node.type === "function") return findButton(node.type(node.props), label)
  const kids = node.children || []
  const own = kids.filter((c) => typeof c === "string").join("")
  if (node.type === "button" && own.trim() === label) return node
  for (const c of kids) { const r = findButton(c, label); if (r) return r }
  return null
}

/** 找到按钮并点它（找不到 ⇒ **断言失败**，绝不静默跳过）。 */
function clickButton(tree, label) {
  const btn = findButton(tree, label)
  assert.ok(btn, "必须存在按钮「" + label + "」（实测渲染文本：\n" + treeText(tree).join("\n").slice(0, 300) + "）")
  assert.equal(typeof btn.props.onClick, "function", "按钮「" + label + "」必须带 onClick")
  btn.props.onClick()
  return btn
}

/** 找某 id 的任务行外层元素（真实渲染树）。 */
function rowById(tree, id) {
  const rows = collectByClass(tree, "tc-tasks-row")
  return rows.find((r) => r.props && r.props["data-task-id"] === id) || rows.find((r) => collectByClass(r, "tc-tasks-id").some((e) => treeText(e).join("") === id)) || null
}
/** 点某行的行头 button（独立 button；aria-expanded 只切 expandedRowIds）。 */
function clickRowHead(tree, id) {
  const row = rowById(tree, id)
  assert.ok(row, "必须能定位任务行 " + id)
  const head = collectByClass(row, "tc-tasks-rowhead")[0]
  assert.ok(head && typeof head.props.onClick === "function", "任务行 " + id + " 必须有可点的行头 button")
  head.props.onClick()
  return head
}

// ═══════════════ T-13：复制话术（默认模板句 + 可配置，US-7） ═══════════════

test("T-13（US-7 → v3 FR-4）: 复制话术含默认模板句且模板可配置；展开行提供「复制话术」并在剪贴板缺席时退化为可选中文本", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { kind: "decision", title: "等你拍板的一条", owner: "s-1", createdBy: "s-1" }),
      task("t-2", { status: "在做", title: "在办的一条", owner: "s-1", createdBy: "s-1" }),
    ], 2)
    const dflt = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    const one = dflt.ledger.decisions[0]
    assert.ok(one.copyPrompt.includes(DEFAULT_COPY_TEMPLATE), "默认话术必须含默认模板句：" + one.copyPrompt.slice(0, 60))
    assert.ok(one.copyPrompt.includes("t-1") && one.copyPrompt.includes("等你拍板的一条"), "话术必须点名是哪一项")
    assert.ok(dflt.copyAllDecisions.includes(DEFAULT_COPY_TEMPLATE), "「复制全部待你决策的项」同样带模板句")
    assert.ok(dflt.copyAllDecisions.includes("t-1"), "全部话术必须逐条列出决策项")
    const custom = buildTasksBoardPayload({ ws, sessionId: "s-1", config: { ledger: { copyTemplate: "请用两句话讲清进度，并给出你的建议。" } }, drift: null })
    assert.ok(custom.ledger.decisions[0].copyPrompt.includes("请用两句话讲清进度"), "模板必须可配置")
    assert.ok(!custom.ledger.decisions[0].copyPrompt.includes(DEFAULT_COPY_TEMPLATE), "配置生效后不得再出现默认句")

    // v3 新 UI：展开行后出现「复制话术」；剪贴板缺席时回退为可选中文本块（仍含完整话术）
    const r = await renderClientBoard(dflt, { clipboard: null })
    clickRowHead(r.tree, "t-1")
    const treeExp = r.rerender()
    const btn = findButton(treeExp, "复制话术")
    assert.ok(btn, "展开行必须有「复制话术」按钮")
    btn.props.onClick()
    const treeClip = r.rerender()
    const textClip = treeText(treeClip).join("\n")
    assert.ok(textClip.includes("剪贴板不可用"), "剪贴板不可用时必须退化为可选中文本块：\n" + textClip.slice(-300))
    assert.ok(textClip.includes("要问的这一项：t-1 等你拍板的一条"), "退化区块必须含完整话术")
    assert.ok(textClip.includes("怎么算完成"), "话术含验收判据")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：把模板硬编码进 buildCopyPrompt（忽略入参）⇒ 「模板必须可配置」红；去掉 manual 回退分支 ⇒ 最后一段红。

// ═══════════════ T-14：决策区置顶 + 空集明确空态（US-8） ═══════════════

test("T-14（US-8 → v3 FR-4）: 决策筛选可用 + 空集给明确空态（不渲染空已完成组）", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { kind: "decision", title: "等你拍板的一条", owner: "s-1", createdBy: "s-1" }),
      task("t-2", { status: "在做", title: "在办的一条", owner: "s-1", createdBy: "s-1" }),
    ], 2)
    const payload = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    assert.equal(payload.sections[0].key, "decisions", "旧看板兼容载荷：决策分区仍置顶（sections[0]）")
    assert.equal(payload.sections[0].top, true)
    const r = await renderClientBoard(payload)
    // 默认目标（未归属）/ 本会话：t-1 待决策待办 + t-2 在做 ⇒ 待决策计数 1（随 chip 标签渲染）。
    const decChip = collectByClass(r.tree, "tc-filter-btn").find((b) => treeText(b).join("") === "待决策（1）")
    assert.ok(decChip, "八档筛选包含「待决策（1）」")
    decChip.props.onClick()
    const treeDec = r.rerender()
    const textDec = treeText(treeDec).join("\n")
    assert.ok(textDec.includes("等你拍板的一条"), "筛选待决策显示决策项")
    assert.ok(!textDec.includes("在办的一条"), "筛选待决策不显示普通在做任务")

    const ws2 = freshWs()
    try {
      const empty = buildTasksBoardPayload({ ws: ws2, sessionId: "s-1", config: {}, drift: null })
      const er = await renderClientBoard(empty)
      assert.ok(er.text.includes("台账还是空的"), "空账本明确空态：\n" + er.text)
      assert.ok(er.text.includes("新建目标"), "无目标空态显示新建目标")
      assert.ok(!er.text.includes("已完成（0）"), "无完成项不得渲染已完成（0）")
      // v3 终审 finding 5：读失败降级（malformed:true + trace）必须优先渲染可见警告，不得误报「台账还是空的」
      const degraded = buildTasksBoardPayload({ ws: null, sessionId: "s-1", config: {}, drift: null })
      assert.equal(degraded.malformed, true, "工作区不可解析 ⇒ 载荷 malformed:true")
      assert.ok(typeof degraded.trace === "string" && degraded.trace.length > 0, "载荷必须带读取 trace")
      const dr = await renderClientBoard(degraded)
      const drText = treeText(dr.tree).join("\n")
      const warnNodes = collectElements(dr.tree, (el) => el.props && el.props["data-testid"] === "malformed-warning")
      assert.equal(warnNodes.length, 1, "malformed 读失败必须渲染一条可见警告")
      const warnCls = String(warnNodes[0].props.className || "").split(/\s+/)
      assert.ok(warnCls.includes("tc-msg") && warnCls.includes("error"), "警告行复用 tc-msg error 样式：" + warnNodes[0].props.className)
      assert.ok(treeText(warnNodes[0]).join("").includes(degraded.trace), "警告行必须显示 data.trace：" + treeText(warnNodes[0]).join(""))
      assert.ok(drText.includes(degraded.trace), "渲染文本必须包含 trace")
      assert.ok(!drText.includes("台账还是空的"), "malformed 读失败不得落入空账本空态：\n" + drText.slice(0, 400))
      assert.ok(!drText.includes("让模型用 task_add 记一条"), "malformed 读失败不得提示去建任务")
      assert.ok(er.text.includes("台账还是空的") && !er.text.includes(String(degraded.trace)), "正常空账本仍保持原有空态（对照）")
      const ws3 = freshWs()
      try {
        seedLedger(ws3, [task("t-1", { status: "待办", owner: "s-1", createdBy: "s-1", title: "在办的一条", check: "看得到" })], 0)
        const one = buildTasksBoardPayload({ ws: ws3, sessionId: "s-1", config: {}, drift: null })
        const tr = await renderClientBoard(one)
        assert.ok(tr.text.includes("在办的一条"), "有任务时渲染任务行")
        assert.ok(!tr.text.includes("已完成（"), "没有已完成项时不渲染已完成分组（含 0）")
      } finally { rmSync(ws3, { recursive: true, force: true }) }
    } finally { rmSync(ws2, { recursive: true, force: true }) }
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：把决策分区排到任务区之后（sections 顺序对调）⇒ ① 红；空集也渲染分区壳 ⇒ ② 红。

// ── T-7③ 真实档读取的**可注入缝**（批 42 修复轮 ⑧；设计档 §八 T-7 / §九） ──
const REAL_DOC_PATH = join(PLUGIN_DIR, "docs", "2026-09-05-defect-registry.md")

/**
 * 读「真实验收档」并尝试解析 —— **路径可注入**（默认本仓真档），因此 diagnostic 分支能在套件内被跑到。
 * @pre  `path` 任意路径（不存在 / 不可读 / 不可解析文本都允许 —— 这不是错误前提）
 * @post 返回 `{ path, text, parsed, diagnostic }`：
 *        · 可解析 ⇒ `parsed` 非 null、`diagnostic === null`（调用方做条数断言 + 留痕）
 *        · 不可解析 / 文件缺失 ⇒ `parsed === null`、`diagnostic` 为**非空**说明串（含路径与原因）
 * @post **绝不抛**（ENOENT / 读失败 / 畸形文本都落到 diagnostic —— 设计档 §九「腿不红」）
 */
function readRealChecklist(path = REAL_DOC_PATH) {
  let text = null
  let readError = null
  try { text = readFileSync(path, "utf8") } catch (e) { readError = e }
  const parsed = readError === null && text !== null ? parseChecklistDoc(text) : null
  const diagnostic = parsed !== null ? null
    : "T-7③ 真实验收档**不可解析**（" + path
      + (readError !== null
        ? (readError.code === "ENOENT" ? "：文件不存在" : "：读取失败 " + String(readError.code ?? readError.message))
        : "：未找到 ≥4 列且含状态列的表格")
      + "）—— 条数断言按设计（D-3）跳过；诊断留痕见本条 diagnostic"
  return { path, text, parsed, diagnostic }
}

/**
 * 跑一条「真实验收档」腿（③ 与 ③-b 共用 —— **分支代码只有这一处**，注入路径复用的就是它）。
 * @param {(msg: string) => void} diag 诊断出口（真实腿传 `t.diagnostic`，注入腿传记录器）
 * @post 可解析 ⇒ 条数 / 守恒 / 列数三条断言生效，并经 diag 留痕；不可解析/缺档 ⇒ 经 diag 留痕，**不抛**
 * @post 返回 `{ path, text, parsed, diagnostic, branch }`，`branch ∈ "if" | "else"`（便于套件断言真的走到哪支）
 */
function runRealChecklistLeg(diag, path = REAL_DOC_PATH) {
  const real = readRealChecklist(path)
  if (real.parsed !== null) {
    assert.equal(real.parsed.rows.length, firstTableDataRows(real.text),
      "解析出的条数必须 == 独立数出的数据行数（两处不同算法互证）")
    assert.equal(real.parsed.counts.total, real.parsed.rows.length)
    // ★ 2026-10-17 交付评审 #5：原断言 (=="UNKNOWN 恰等于行数") 把这条腿**钉死在该档当前的列形状**上
    //   （状态列是中文长句 ⇒ 全部「未识别」）；该档将来把状态列改成英文枚举就会红 —— 那是
    //   「对**不属于本契约**的文档形状的依赖」（R4 脆弱测试形态）。改为**守恒式**：
    //   每一行必须恰好落进一个状态桶；UNKNOWN 作为**读数**打印，不再作断言。
    const bucketSum = ["TODO", "DOING", "BLOCKED", "PASS", "FAIL", "UNKNOWN"]
      .reduce((a, k) => a + (real.parsed.counts[k] ?? 0), 0)
    assert.equal(bucketSum, real.parsed.rows.length,
      "守恒式：各行必须恰好落进一个状态桶（桶和 == 行数）—— 实测桶和 " + bucketSum + " / 行数 "
      + real.parsed.rows.length + " / UNKNOWN = " + (real.parsed.counts.UNKNOWN ?? 0) + "（读数，不作断言）")
    assert.ok(real.parsed.columns.length >= 4, "列数 ≥4：实测 " + real.parsed.columns.length)
    diag("T-7③ 真实验收档可解析：" + real.path + " ⇒ 条数断言已生效（" + real.parsed.rows.length + " 条）")
    return { ...real, branch: "if" }
  }
  // 不可解析 / 档不存在：**留痕不静默**（批 42 ⑧ 的 diagnostic 分支；本节不得变成静默跳过）
  diag(real.diagnostic)
  return { ...real, branch: "else" }
}

// ═══════════════ T-7：结构化文档只读源（US-10 / D10「不猜、不部分解析」） ═══════════════

test("T-7（US-10 · D10）: parseChecklistDoc —— 列数不足/无状态列 ⇒ null；实例验收表解析出条数与状态分布", (t) => {
  // ① 阴性：不达标一律 null（**不部分解析**）
  assert.equal(parseChecklistDoc("| ID | 项目 | 证据 |\n|---|---|---|\n| 1 | a | b |"), null, "3 列 ⇒ null")
  assert.equal(parseChecklistDoc("| ID | 项目 | 说明 | 证据 |\n|---|---|---|---|\n| 1 | a | b | c |"), null, "4 列但**无状态列** ⇒ null")
  assert.equal(parseChecklistDoc("这是一段自由文本，没有表格。"), null, "无表格 ⇒ null")
  assert.equal(parseChecklistDoc(""), null, "空文本 ⇒ null")
  assert.equal(parseChecklistDoc(null), null, "非文本 ⇒ null")
  // 分隔线缺失（表头 + 直接数据行）也不认（形状不对 ⇒ 不猜）
  assert.equal(parseChecklistDoc("| ID | 项目 | 状态 | 证据 |\n| 1 | a | TODO | b |"), null, "缺分隔线 ⇒ null")

  // ② 阳性：**实例风格**的验收表（ID / 项目 / 状态 / 证据 ＋ 验收五件的列）
  const fixture = [
    "| ID | 项目 | 状态 | 证据 | 命令 | 预期 | 实际 | 基线 |",
    "|---|---|---|---|---|---|---|---|",
    "| A-1 | 登录流程 | TODO | — |  |  |  |  |",
    "| A-2 | 会话恢复 | doing | 已跑通 | node --test x | 12/12 | 12/12 | e4aae98 |",
    "| A-3 | 并发写 | BLOCKED | 等对端 | node --test y | 绿 | 红 | e4aae98 |",
    "| A-4 | 写门 | **PASS** | 前后 sha256 相同 | node --test z | 拒 | 拒 | e4aae98 |",
    "| A-5 | 冲突检测 | FAIL | 未实现 | node --test w | 拒 | 通过 | e4aae98 |",
    "| A-6 | 未知形态 | 待定 | 无 |  |  |  |  |",
  ].join("\n")
  const p = parseChecklistDoc(fixture)
  assert.ok(p, "实例风格的验收表必须被识别")
  assert.equal(p.rows.length, 6, "条数必须逐行数准")
  assert.deepEqual(p.counts, { TODO: 1, DOING: 1, BLOCKED: 1, PASS: 1, FAIL: 1, UNKNOWN: 1, total: 6 },
    "状态分布必须准确（`doing` 大小写不敏感 ⇒ DOING；`待定` 不认识 ⇒ UNKNOWN，**不猜**）")
  assert.equal(p.rows[3].status, "PASS", "`**PASS**` 去装饰后必须识别为 PASS")
  assert.equal(p.rows[5].status, null, "不认识的写法必须如实为 null（不猜）")
  assert.equal(p.rows[5].rawStatus, "待定", "原文必须保留（可读可查）")
  assert.equal(p.rows[1].piecesComplete, true, "五件齐全的行必须判「齐」")
  assert.equal(p.rows[0].piecesComplete, false, "有空格的行必须判「不齐」")
  assert.equal(p.rows[0].pieces.command, false, "空格子不算「有命令」（`—` 也不算）")
  assert.equal(p.rows[1].pieces.command, true)

  // ③ **真实验收档**（本仓实例）：**能解析才断言**（批 42 ⑧ / 设计档 §四 D-3）
  //    ★ 为什么改：原写法要求「本仓这份文档此刻恰好可解析」—— 档一变（哪怕只加一行）或导出环境里
  //      根本没有这份档，腿就红，且红的原因与本插件无关（R4 脆弱测试形态）。
  //    ⇒ 现在：可解析 ⇒ 条数必须与**独立数出的**数据行数相等（判据**没有**放宽）；
  //      不可解析/不存在 ⇒ **明确留痕**（t.diagnostic）而**不是**静默跳过（静默跳过 = 假腿）。
  //    ★ 辨析：diagnostic 只记录「这条腿这次没跑」，不是「通过」—— 留痕不等于断言。
  //    ★ 批 42 修复轮：读哪个档做成**可注入**（`readRealChecklist(path = REAL_DOC_PATH)`），
  //      ⇒ diagnostic 分支与「真档缺失」都能**在套件内**被真正跑到并断言（见 ③-b）。
  const realDiags = []
  const real = runRealChecklistLeg((m) => { realDiags.push(m); t.diagnostic(m) })
  assert.equal(realDiags.length, 1,
    "真实腿必须恰留一条 diagnostic（可解析/不可解析两支都留痕；静默跳过 = 假腿）")

  // ③-b（批 42 修复轮 ⑧ · **套件内**跑 diagnostic 分支 + 缺档不红）：
  //   同一注入缝喂两份坏输入 —— ① 临时文件里放**不可解析文本**；② **不存在的路径**（ENOENT）。
  //   两者都必须：不抛、parsed === null、diagnostic **非空且含关键信息**（路径 + 原因），
  //   并且照真实分支那样交给 `t.diagnostic`（留痕，不静默）。
  //   变异自证：把 `readRealChecklist` 的路径参数改回**写死真档** ⇒ 两份坏输入都会走 if 分支
  //   ⇒ 下面的 `branch === "else"` / parsed / text 断言红；把 diagnostic 改回 null / 空串 ⇒ 也红。
  const badDir = freshWs()
  try {
    const badPath = join(badDir, "unparseable.md")
    writeFileSync(badPath, "这是一段自由文本：没有 ≥4 列且含状态列的表格。", "utf8")
    const badDiags = []
    const bad = runRealChecklistLeg((m) => badDiags.push(m), badPath)
    assert.equal(bad.branch, "else", "注入不可解析文本 ⇒ 必须真的走 **else（diagnostic）分支**")
    assert.equal(bad.parsed, null, "注入不可解析文本 ⇒ parsed === null（不部分解析）")
    assert.equal(badDiags.length, 1, "else 分支必须恰留**一条** diagnostic（不许静默跳过 —— 静默 = 假腿）")
    assert.equal(badDiags[0], bad.diagnostic, "留痕内容必须就是 readRealChecklist 产出的诊断")
    assert.ok(typeof bad.diagnostic === "string" && bad.diagnostic.length > 0,
      "diagnostic 分支必须给出**非空**说明")
    assert.ok(bad.diagnostic.includes("不可解析") && bad.diagnostic.includes(badPath),
      "diagnostic 必须含关键信息（「不可解析」+ 注入的路径）：" + bad.diagnostic)
    t.diagnostic(bad.diagnostic)

    const missingPath = join(badDir, "does-not-exist.md")
    const missingDiags = []
    const missing = runRealChecklistLeg((m) => missingDiags.push(m), missingPath)
    assert.equal(missing.text, null, "真档缺失 ⇒ text 为 null（读取失败被吞成诊断，而不是抛）")
    assert.equal(missing.branch, "else", "缺档 ⇒ 同一注入路径走 else 分支（**不抛**）")
    assert.equal(missingDiags.length, 1, "缺档同样必须留痕（恰一条）")
    assert.ok(typeof missing.diagnostic === "string" && missing.diagnostic.includes("文件不存在"),
      "缺档必须留痕且原因明确（设计档 §九：腿不红）：" + missing.diagnostic)
    assert.ok(missing.diagnostic.includes(missingPath), "缺档诊断必须点名路径：" + missing.diagnostic)
    t.diagnostic(missing.diagnostic)
  } finally {
    rmSync(badDir, { recursive: true, force: true })
  }

  // ④ 文档**读入口**的边界（`readChecklistDocs`；定点修复 5 的安全型扩张，已登记设计档 §15.2）：
  //    **越出工作区的路径一律拒读** —— 配置不能变成任意文件读；且拒绝必须发生在**读之前**。
  const ws = freshWs()
  try {
    const seen = []
    const loader = (p) => { seen.push(p); return fixture }
    const outsideAbs = join(tmpdir(), "thincoder-outside-fixture.md")
    const got = readChecklistDocs({
      ws,
      docPaths: ["../escape.md", outsideAbs, "docs/in-workspace.md"],
      loader,
    })
    assert.equal(got.length, 3, "逐条给结果（不静默丢条目）")
    assert.equal(got[0].ok, false, "相对越界路径必须被拒：" + JSON.stringify(got[0]))
    assert.ok(got[0].error.includes("越出工作区"), "拒绝文案必须说清原因：" + got[0].error)
    assert.equal(got[1].ok, false, "**绝对路径越界**同样被拒：" + JSON.stringify(got[1]))
    assert.equal(got[2].ok, true, "工作区内的路径必须照常读（否则本腿是恒拒断言）：" + JSON.stringify(got[2]))
    assert.deepEqual(seen, [resolve(ws, "docs/in-workspace.md")],
      "★ 越界路径必须**在读之前**被拒（loader 只应看到工作区内那一条）：实测 " + JSON.stringify(seen))
    // 谓词自证（防「凡路径皆拒」的假绿）：把同一份内容放到工作区**内** ⇒ 解析成功且拿到要数
    assert.ok(got[2].counts && got[2].counts.total === 6, "工作区内那条必须真的解析出 6 条：" + JSON.stringify(got[2].counts))

    // ④-b（批 42 ⑧ · **套件内**跑 diagnostic 分支）：用 readChecklistDocs 的 **loader 注入缝**
    //   （lib/tool-tasks.mjs:31 第三个参数，已导出）喂一份**不可解析**的文本 ⇒ 必须 ok:false 且
    //   error 非空 —— **不许静默**（静默 = 不可解析的文档看起来像「没有待办」）。
    //   ★ 不需要临时目录：loader 就是那条可注入的读取口（设计档 §八 T-7 的「做成可注入路径」）。
    //   变异自证：把 if (!parsed) 分支写成「跳过该项」（不 push 结果）或回填 ok:true ⇒ 本段红。
    const unparseable = readChecklistDocs({
      ws,
      docPaths: ["docs/unparseable.md"],
      loader: () => "这是一段自由文本：没有 ≥4 列且含状态列的表格。",
    })
    assert.equal(unparseable.length, 1, "逐条给结果（不可解析也必须留下一条**结果项**，不能消失）")
    assert.equal(unparseable[0].ok, false, "不可解析 ⇒ ok:false（不许静默当作成功）：" + JSON.stringify(unparseable[0]))
    assert.ok(typeof unparseable[0].error === "string" && unparseable[0].error.length > 0,
      "不可解析 ⇒ error 必须非空（留痕，不许静默）：" + JSON.stringify(unparseable[0]))
    assert.equal(unparseable[0].rows, undefined, "不可解析 ⇒ **不部分解析**（不得回填空 rows 冒充成功）")
    // 阳性对照（防「凡注入必拒」的假绿）：同一注入缝换成可解析文本 ⇒ ok:true
    const okViaLoader = readChecklistDocs({ ws, docPaths: ["docs/ok.md"], loader: () => fixture })
    assert.equal(okViaLoader.length, 1, "逐条给结果")
    assert.equal(okViaLoader[0].ok, true, "同一注入缝喂可解析文本必须 ok:true：" + JSON.stringify(okViaLoader[0]))
    assert.equal(okViaLoader[0].counts.total, 6, "可解析时条数照常给出：" + JSON.stringify(okViaLoader[0].counts))
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：允许 3 列也解析（把 `columns.length < 4` 改成 `< 1`）⇒ ① 红；把不认识的写法猜成默认状态
// （如 `status = status ?? "TODO"`）⇒ ② 的 UNKNOWN 与 null 断言红；④ 把 `readChecklistDocs` 的越界
// 分支删掉（`continue` 换成直接读）⇒ 越界两条断言 + `seen` 那条同时红。
// ★ 批 42 ⑧：③ 改成「能解析才断言」后，**删掉真实档**或把它换成无表文档 ⇒ 本腿**不红**，
//   但会打印一条 diagnostic（留痕，不静默）；③-b 的注入腿（不可解析文本 / 缺档）在套件内**必红**
//   （branch / parsed / text / diagnostic 四条断言）；④-b 的 loader 注入腿仍**必红**（不可解析 ⇒ ok:false）。

/** 独立数法（与 `parseChecklistDoc` 不同的实现）：文档**第一张表**的数据行数（去掉表头与分隔线）。 */
function firstTableDataRows(doc) {
  const lines = String(doc).split(/\r?\n/)
  let start = -1
  let n = 0
  for (let i = 0; i < lines.length; i++) {
    const isRow = lines[i].trim().startsWith("|")
    if (!isRow) { if (start >= 0) break; continue }
    if (start < 0) { start = i; continue }
    if (i === start + 1) continue // 分隔线
    if (lines[i].trim().replace(/\|/g, "").trim() === "") continue // 空行
    n++
  }
  return n
}

// ═══════════════ T-9：ledger.mode = off（US-9） ═══════════════

test("T-9（US-9）: ledger.mode = off ⇒ 个人台账分区消失、**防漂移状态区仍在**", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-1", { kind: "decision", title: "等你拍板的一条" }),
      task("t-2", { status: "在做", title: "在办的一条" }),
    ], 2)
    const drift = { goal: { id: "g-1", objective: "把台账做出来" }, criteria: { criteria: "16 条腿全绿", check: "node --test test/tasks.test.mjs" }, debts: ["有未验证的产品代码改动"], pushback: 2 }
    const off = buildTasksBoardPayload({ ws, sessionId: "s-1", config: { ledger: { mode: "off" } }, drift })
    assert.equal(off.mode, "off", "mode 必须如实透出")
    assert.equal(off.ledger, null, "个人台账分区必须消失")
    assert.deepEqual(off.sections, [], "分区列表必须为空（不渲染空分区）")
    assert.ok(off.offNote && off.offNote.includes("ledger.mode=off"), "必须给关闭说明：" + off.offNote)
    assert.ok(off.drift && off.drift.goal && off.drift.criteria, "★ 防漂移状态区**仍在**（读数照旧送达）")

    // 渲染面：状态区在、台账分区不在（真实客户端组件 + host 降级渲染两处都验）
    const r = await renderClientBoard(off)
    assert.ok(r.text.includes("防漂移状态区"), "渲染面必须仍有防漂移状态区：\n" + r.text)
    assert.ok(r.text.includes("把台账做出来"), "状态区的读数必须真的渲染出来")
    assert.ok(r.text.includes("ledger.mode=off"), "必须显示关闭说明")
    for (const seg of ["待你决策（", "卡住（", "任务（"]) {
      assert.ok(!r.text.includes(seg), "关闭后不得渲染台账分区：" + seg)
    }
    const hostText = renderBoardText(off)
    assert.ok(hostText.includes("防漂移状态区") && !hostText.includes("待你决策（"), "host 降级渲染同样：状态区在、台账分区不在")
    assert.equal(renderTaskDigest(readTasksView(ws), { mode: "off" }), "", "注入行同批消失（US-9 的另一半）")

    // 反向自证（防「关了就什么都没了」的过度解释）：默认 standalone 时两段都在
    const on = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift })
    assert.ok(on.ledger && on.sections.length > 0, "默认 standalone ⇒ 台账分区照常")
    assert.ok(on.drift, "默认态也带状态区")

    // 配置面归一（单一解析点 `resolveLedgerConfig`）：非法值回落默认、数组去空、条数封顶、模板回落
    assert.equal(resolveLedgerConfig({}).mode, "standalone", "缺省 mode = standalone（US-9 的默认档）")
    assert.equal(resolveLedgerConfig({ ledger: { mode: "wat" } }).mode, "standalone", "非法 mode ⇒ 回落默认")
    assert.equal(resolveLedgerConfig({ ledger: { mode: "off" } }).mode, "off")
    assert.equal(resolveLedgerConfig({ ledger: { copyTemplate: "  " } }).copyTemplate, DEFAULT_COPY_TEMPLATE, "空模板 ⇒ 回落默认句")
    assert.deepEqual(resolveLedgerConfig({ ledger: { docPaths: ["a.md", "  ", "b.md"] } }).docPaths, ["a.md", "b.md"], "文档清单去空")
    assert.equal(resolveLedgerConfig({ ledger: { docPaths: Array.from({ length: 20 }, (_, i) => "d" + i + ".md") } }).docPaths.length,
      MAX_DOC_PATHS, "文档清单条数封顶（防把整仓 md 塞进看板）")
    // ★ 上限的**另一面**（定点修复 5 的安全型扩张，已登记设计档 §15.2）：读面是**截断**（fail-open，
    //   上面那条），**写面（配置 PUT 的校验器）是拒**（fail-closed）—— 两面朝向不同，必须分别钉住。
    assert.equal(isValidDocPathList(Array.from({ length: MAX_DOC_PATHS }, (_, i) => "d" + i + ".md")), true,
      "恰在上限（8 条）⇒ 放行")
    assert.equal(isValidDocPathList(Array.from({ length: MAX_DOC_PATHS + 1 }, (_, i) => "d" + i + ".md")), false,
      "**第 9 条 ⇒ 拒**（写面不是截断，是拒）")
    assert.equal(isValidDocPathList([]), true, "空清单合法（不设下限）")
    assert.equal(isValidDocPathList([""]), false, "空串项 ⇒ 拒（去空在读面做，写面只认合法形状）")
    // 批 42 ④（腿名 T-9a/T-9b/T-9c；**并入本 T-9 块** —— 与上面「写面是拒」的既有上限断言同块，
    //   修复轮 3 订正：原先误放在 T-4a（看板块）——设计档 §八 说「并入 T-9」）：文档路径清单 —— 判上限读**去重后**的条数
    //   T-9a：9 条但**含重复** ⇒ 去重后 ≤ MAX_DOC_PATHS ⇒ **通过**
    //     （旧实现先判 v.length=9 ⇒ 会拒 —— 这是本批**唯一**的用户可见放宽，设计档 §0-1 / §三-2）
    //   T-9b：数组含非字符串（42 / null）⇒ 返回 false **且不抛**
    //     （纯函数后置；String() 强转**只用于算去重**，合法性仍要求每项本身是非空字符串）
    //   T-9c：9 条**互不相同** ⇒ 仍拒（上限没被放宽；阴性对照，防「凡含重复必过」的过度放宽）
    //   变异自证：把 isValidDocPathList 改回「先判 v.length」⇒ T-9a 红；把 every 里的 typeof 判断删掉
    //   改成直接 p.trim() ⇒ T-9b 抛 TypeError ⇒ 红；删掉上限判断 ⇒ T-9c 红。
    const dup9 = ["a.md", "a.md", "b.md", "b.md", "c.md", "c.md", "d.md", "d.md", "e.md"]
    assert.equal(dup9.length, 9, "夹具自证：9 项（> 上限 " + MAX_DOC_PATHS + "）")
    assert.equal(new Set(dup9).size, 5, "夹具自证：去重后只有 5 个互异项")
    assert.equal(isValidDocPathList(dup9), true,
      "★ 9 条**含重复** ⇒ 去重后 5 条 ≤ 上限 ⇒ 必须**通过**（旧实现按 v.length=9 拒）")
    // T-9c 阴性对照（防「凡含重复必过」的过度放宽）：9 条**互异** ⇒ 仍拒（上限没被放宽）
    assert.equal(isValidDocPathList(Array.from({ length: MAX_DOC_PATHS + 1 }, (_, i) => "u" + i + ".md")), false,
      "9 条互异 ⇒ 仍拒（去重只免掉重复项的配额，上限不变）")
    // T-9b 非字符串元素：**不抛**且 false（不得因 String() 强转而变成合法项）
    assert.doesNotThrow(() => isValidDocPathList([42]), "非字符串元素 ⇒ 绝不抛（纯函数后置）")
    assert.equal(isValidDocPathList([42]), false, "数字项 ⇒ false（不抛）")
    assert.equal(isValidDocPathList([null]), false, "null 项 ⇒ false（不抛）")
    assert.equal(isValidDocPathList(["a.md", 42, "b.md"]), false, "混合数组里有一个非字符串 ⇒ false")
    // ★ 批 42 修复轮 3（交付代码评审 🔵 ×2）：同一片代码的**另外两个洞**，各自补一腿
    //   （不新增 T 编号 —— 设计档 §八 只定义 T-9a/T-9b/T-9c；这两腿挂在该组末尾、同处一个块）
    //   腿 A（稀疏数组绕过上限）：`Array(9)` 是 9 个**空洞**，`map`/`every` 都会跳过它们 ⇒ 旧写法
    //     「0 个互异项 + 真空真」= **true** ⇒ 上限被整个绕过（`Array(100)` 同理）。稠密化后空洞 =
    //     `undefined` ⇒ 逐项判据 false ⇒ 必须返回 false。
    //     变异自证：把 `const list = Array.from(v)` 换回直接用 `v`（去重与 every 都读 v）⇒ 本腿红。
    assert.equal(isValidDocPathList(Array(9)), false,
      "★ 9 个**空洞**的稀疏数组 ⇒ 必须 false（跳过空洞会让上限被整个绕过：旧形态在这里返回 true）")
    assert.equal(isValidDocPathList(Array(100)), false, "100 个空洞同样 ⇒ false（不是「恰 9 个」才特殊）")
    //   腿 B（`String(p)` 会抛）：`Object.create(null)` **没有 ToPrimitive** ⇒ 旧写法 `String(p)` 抛
    //     `TypeError`，推翻同段 JSDoc 的「纯函数不抛」与 T-9b 的「绝不抛」。
    //     变异自证：把 `typeof p === "string" ? p.trim() : null` 用回 `String(p).trim()` ⇒ 本腿红（抛错）。
    const nullProtoItem = Object.create(null)
    assert.doesNotThrow(() => isValidDocPathList([nullProtoItem]),
      "★ 无 ToPrimitive 的值 ⇒ **绝不抛**（纯函数后置；旧 `String(p)` 在这里抛 TypeError）")
    assert.equal(isValidDocPathList([nullProtoItem]), false, "无原型的对象项 ⇒ false（不抛）")
    // ————— 批 44（台账 t-8）：docPaths 的「去重」补齐镜像（设计档 docs/2026-10-19-t8-docpaths-mirror-design.md §八） —————
    // ★ 本批**五条新腿**（T-9d / T-9e / T-9h / T-9f / T-9g）并入本 T-9 块（不新增顶层 test(）。
    //   第六条是**既有的 C-L4**（两侧逐夹具等值），它留在 `test/config-api.test.mjs` 的 U3c2 块 ——
    //   ★ 2026-10-19 偏离审计 #2 订正：原注释写「六条腿全部并入本 T-9 块」，与实际位置不符。
    //   T-9f/T-9g 是**静态文本锁**：读 lib/client.js 源码字节断言片段 —— 锁的是**源码形状**；
    //   bundle 本身需 React/DOM 桩才能加载（同档 `loadClientBundle`、本块 T-9h 的
    //   `renderSettingsLedger` 都在 node 里用 React 桩加载执行）⇒ **行为面由 T-9h 与 C-L4 覆盖**。
    // ★ 夹具（9 项含 1 重复 ⇒ 去重后 8 条唯一；重复项放在第 2 位 —— 「先截后去重」会把 h.md 截掉）：
    const nineWithDup = ["a.md", "a.md", "b.md", "c.md", "d.md", "e.md", "f.md", "g.md", "h.md"]
    const nineDistinct = ["a.md", "b.md", "c.md", "d.md", "e.md", "f.md", "g.md", "h.md", "i.md"]
    const tenWithDup = ["a.md", "a.md", "b.md", "c.md", "d.md", "e.md", "f.md", "g.md", "h.md", "i.md"]
    assert.equal(nineWithDup.length, 9, "夹具自证：9 行（其中 1 行重复）")
    assert.equal(new Set(nineWithDup).size, 8, "夹具自证：去重后 8 条唯一")
    assert.equal(nineDistinct.length, 9, "夹具自证：9 行互异")
    assert.equal(tenWithDup.length, 10, "夹具自证：10 行（其中 1 行重复）")
    assert.equal(new Set(tenWithDup).size, 9, "夹具自证：去重后 9 条唯一（> 上限 " + MAX_DOC_PATHS + "）")
    const draftOf = (lines) => ({ ledger: { mode: "standalone", docPathsText: lines.join("\n"), copyTemplate: "话术" } })
    const hasCountError = (errs) => errs.some((e) => e.includes("最多 " + MAX_DOC_PATHS + " 条"))

    // T-9d（规则源草稿校验）：9 行含 1 重复 ⇒ 去重后 8 ⇒ **不报**「最多 8 条」；9 行互异 ⇒ **报**。
    //   变异自证：把 FR-1 的 dedupePaths(paths).length 改回 paths.length ⇒ 第一条断言红。
    const errsDup9 = lgDraftErrors(draftOf(nineWithDup))
    assert.ok(!hasCountError(errsDup9),
      "T-9d：9 行含 1 重复 ⇒ 去重后 8 条 ≤ 上限 ⇒ **不得**报「最多 8 条」（实测 " + JSON.stringify(errsDup9) + "）")
    const errsDistinct9 = lgDraftErrors(draftOf(nineDistinct))
    assert.ok(hasCountError(errsDistinct9),
      "T-9d：9 行互异 ⇒ 去重后 9 条 > 上限 ⇒ 必须报「最多 8 条」（实测 " + JSON.stringify(errsDistinct9) + "）")

    // T-9e（读面）：9 项含 1 重复 ⇒ 读面必须**先去重再截断**，保留 8 条**唯一**路径。
    //   变异自证：删掉 FR-4 的 Set 去重 ⇒ 实测 ["a.md","a.md","b.md",…]（长度仍是 8，但内容不等）⇒ 红。
    const resolved9 = resolveLedgerConfig({ ledger: { docPaths: nineWithDup } }).docPaths
    assert.equal(resolved9.length, MAX_DOC_PATHS, "T-9e：9 项含 1 重复 ⇒ 读面保留 8 条唯一路径")
    assert.deepEqual(resolved9, nineDistinct.slice(0, MAX_DOC_PATHS),
      "T-9e：读面必须等于**去重后的前 8 条唯一路径**（重复项不吃配额，也不挤掉第 8 条唯一路径）")

    // T-9h（数字也钉）：错误文案里的 n 与界面「已填 N / 8」都必须是**去重后**的条数。
    //   10 行含 1 重复 ⇒ 去重后 9 > 8 ⇒ 文案「（当前 9 条）」；旧口径（原始行数）会写 10。
    const errs10 = lgDraftErrors(draftOf(tenWithDup))
    assert.ok(errs10.some((e) => e.includes("（当前 9 条）")),
      "T-9h：10 行含 1 重复 ⇒ 去重后 9 ⇒ 文案必须含「（当前 9 条）」（实测 " + JSON.stringify(errs10) + "）")
    assert.ok(!errs10.some((e) => e.includes("（当前 10 条）")),
      "T-9h：不得再出现按**原始行数**的「（当前 10 条）」")
    assert.ok(errsDistinct9.some((e) => e.includes("（当前 9 条）")),
      "T-9h：9 行互异 ⇒ 文案同样「（当前 9 条）」（实测 " + JSON.stringify(errsDistinct9) + "）")
    // 界面半边（真实组件渲染）：9 行互异 ⇒ 已填 9 / 8（已超上限…）；9 行含 1 重复 ⇒ 已填 8 / 8（不劝退）。
    const uiDistinct9 = renderSettingsLedger({ ledger: { mode: "standalone", docPaths: nineDistinct, copyTemplate: "话术" } })
    assert.ok(uiDistinct9.includes("已填 9 / 8（已超上限——保存会被后端拒绝）"),
      "T-9h：9 行互异 ⇒ 界面必须显示「已填 9 / 8（已超上限——保存会被后端拒绝）」（实测尾部：" + uiDistinct9.slice(-400) + "）")
    const uiDup9 = renderSettingsLedger({ ledger: { mode: "standalone", docPaths: nineWithDup, copyTemplate: "话术" } })
    assert.ok(uiDup9.includes("已填 8 / 8"),
      "T-9h：9 行含 1 重复 ⇒ 界面必须按去重后显示「已填 8 / 8」（实测尾部：" + uiDup9.slice(-400) + "）")
    assert.ok(!uiDup9.includes("已填 8 / 8（已超上限"),
      "T-9h：重复项不占配额 ⇒ 界面**不得**再劝退（去重后 8 条未超上限）")
    // 同屏**第二处**数字（effective 面「文档清单 N 条」）必须同口径（批 44 修复轮 2 · 交付代码评审 #1）：
    //   旧形态读 `effPaths.length`（原始数组）⇒ 同一屏出现「已填 8 / 8」与「文档清单 9 条」，
    //   而看板实际只用 8 条 ⇒ 数字自相矛盾。
    //   变异自证：把 `effPaths` 改回原始数组 ⇒ 第二条断言红（实测出现「文档清单 9 条」）。
    assert.ok(uiDup9.includes("文档清单 8 条"),
      "T-9h：effective 面「文档清单 N 条」必须按去重后计数（9 行含 1 重复 ⇒ 8 条；实测尾部：" + uiDup9.slice(-400) + "）")
    assert.ok(!uiDup9.includes("文档清单 9 条"),
      "T-9h：同屏两个数字必须一致 —— 不得再按**原始** 9 条显示「文档清单 9 条」")

    // T-9f（静态文本锁）：浏览器镜像的上限判定必须**含去重调用**，且与规则源**同一口径**。
    //   变异自证：把 client.js 的 dedupePaths(paths).length 改回 paths.length ⇒ 第一条断言红。
    const clientSrc = readFileSync(join(PLUGIN_DIR, "lib", "client.js"), "utf8")
    const ruleSrc = readFileSync(join(PLUGIN_DIR, "lib", "ledger-config-text.mjs"), "utf8")
    assert.ok(clientSrc.includes("var n = dedupePaths(paths).length;"),
      "T-9f：浏览器镜像的上限判定必须按**去重后**计数（片段 var n = dedupePaths(paths).length; 不在 ⇒ 红）")
    assert.ok(/function dedupePaths\(paths\) \{/.test(clientSrc),
      "T-9f：镜像必须自带一份局部 dedupePaths（client.js 无法 import ESM，不是没实现）")
    assert.ok(clientSrc.includes("条（当前 \" + n + \" 条）"),
      "T-9f：镜像的错误文案里 n 必须是去重后的计数（与规则源同一模板）")
    assert.ok(ruleSrc.includes("const n = dedupePaths(paths).length"),
      "T-9f：规则源（单一源）同样按**去重后**计数")
    assert.ok(ruleSrc.includes("条（当前 \" + n + \" 条）"),
      "T-9f：规则源与浏览器镜像的错误模板必须逐字相同（C-L4 之外不再留一处漂移面）")
    assert.ok(clientSrc.includes("if (n > LEDGER_MAX_DOC_PATHS) {"),
      "T-9f：计数级判定读的必须是那个 n（改回 LEDGER_MAX_DOC_PATHS < paths.length 之类 ⇒ 红）")
    assert.ok(ruleSrc.includes("if (n > MAX_DOC_PATHS) {"),
      "T-9f：规则源的计数级判定同样读 n（与镜像同形）")

    // T-9g（静态文本锁）：pathsOver 与「已填 N / 8」必须都用**去重后**长度。
    //   变异自证：把 pathsOver 那行改回 pathsArr.length ⇒ 第一条断言红；把「已填」那行改回 ⇒ 第二条红。
    assert.ok(clientSrc.includes("var pathsOver = dedupePaths(pathsArr).length > LEDGER_MAX_DOC_PATHS;"),
      "T-9g：pathsOver 必须按去重后计数（改回 pathsArr.length ⇒ 红）")
    assert.ok(clientSrc.includes("\"已填 \" + dedupePaths(pathsArr).length + \" / \" + LEDGER_MAX_DOC_PATHS"),
      "T-9g：「已填 N / 8」必须用去重后计数（改回 pathsArr.length ⇒ 红）")
    assert.ok(clientSrc.includes("var tplOver = tpl.length > LEDGER_COPY_MAX_CHARS;"),
      "T-9g：话术模板超限（tplOver，原 :1841）属另一主题，必须保持原样（被误改 ⇒ 红）")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：把 `off` 分支改成整段返回（连 drift 一起丢）⇒ 状态区两条断言红；默认值改成 off ⇒ 反向自证红。

// ═══════════════ T-16：claim **只改 owner**（设计档 §16.4；交接 = 改归属不改状态） ═══════════════

test("T-16（§16.2 · §16.4）: applyTaskClaim 只改 owner/claimedFrom，status/evidence/createdBy 逐字不变", async () => {
  const ws = freshWs()
  try {
    // 夹具：一条「旧会话留在在做」的活 + 一条已完成（带凭据）的条目 —— 两条都要经得起 claim
    seedLedger(ws, [
      task("t-1", { status: "在做", owner: "s-old", createdBy: "s-old" }),
      task("t-2", { status: "完成", owner: "s-old", createdBy: "s-old", evidence: "跑了 12/12 绿", doneAt: "2026-10-17T01:00:00.000Z" }),
    ], 5)
    const before = readTasksView(ws).tasks

    // ① 阳性：接手 t-1（新会话 s-new）
    const r = applyTaskClaim(ws, { id: "t-1", sessionId: "s-new", expectedRev: 5 })
    assert.equal(r.ok, true, "合法接手必须放行：" + JSON.stringify(r))
    assert.equal(r.rev, 6, "接手是一次真实写 ⇒ rev+1（否则并发检测会失效）")
    assert.equal(r.owner, "s-new")
    assert.equal(r.claimedFrom, "s-old", "返回值必须回传旧 owner")

    const after = readTasksView(ws)
    const t1 = after.tasks.find((t) => t.id === "t-1")
    assert.equal(t1.owner, "s-new", "owner 必须改成接手方会话")
    assert.equal(t1.claimedFrom, "s-old", "claimedFrom 必须记下旧 owner")
    assert.equal(t1.createdBy, "s-old", "★ createdBy 是审计事实，**任何写路都不许改**")
    // ② 逐字不变：除 owner/claimedFrom 外的**每个字段**都必须与 claim 前完全相同
    const prev = before.find((t) => t.id === "t-1")
    const changedKeys = Object.keys(t1).filter((k) => JSON.stringify(t1[k]) !== JSON.stringify(prev[k])).sort()
    assert.deepEqual(changedKeys, ["claimedFrom", "owner"],
      "★ claim **只许动这两个字段**（实测动了：" + JSON.stringify(changedKeys) + "）")
    assert.equal(t1.status, "在做", "★ 接手**不改状态**（凭据门 / 五态 / rev 全不破）")
    assert.equal(t1.evidence, null, "接手**不得**写凭据（凭据只由完成迁移写）")
    // ③ 另一条（完成态）同样只改归属，evidence/doneAt 逐字不变
    assert.equal(applyTaskClaim(ws, { id: "t-2", sessionId: "s-new", expectedRev: after.rev }).ok, true)
    const t2 = readTasksView(ws).tasks.find((t) => t.id === "t-2")
    assert.equal(t2.owner, "s-new")
    assert.equal(t2.status, "完成", "完成态不会因接手而回退")
    assert.equal(t2.evidence, "跑了 12/12 绿", "evidence 逐字不变")
    assert.equal(t2.doneAt, "2026-10-17T01:00:00.000Z", "doneAt 逐字不变")

    // ④ 阴性（同一道门）：缺会话 id / 条目不存在 / 陈旧 rev ⇒ 拒且**零写入**
    const cur = readTasksView(ws).rev
    assertRejectCode(await withZeroWrite(ws, () => applyTaskClaim(ws, { id: "t-1", expectedRev: cur })), "owner-required")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskClaim(ws, { id: "t-404", sessionId: "s-new", expectedRev: cur })), "id-missing")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskClaim(ws, { id: "t-1", sessionId: "s-new", expectedRev: cur - 1 })), "rev-conflict")

    // ⑤ 归属只有 claim 一条路：改单 / 状态迁移**都不得**动 owner（含试图直接写）
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: "t-1", patch: { owner: "s-evil" }, expectedRev: cur })), "field-not-updatable")
    assert.equal(applyTaskTransition(ws, { id: "t-1", to: "完成", evidence: "跑完了", expectedRev: cur }).ok, true)
    const t1b = readTasksView(ws).tasks.find((t) => t.id === "t-1")
    assert.equal(t1b.owner, "s-new", "状态迁移**不**改归属")
    assert.equal(t1b.createdBy, "s-old", "createdBy 依然不变")

    // ⑥ 三区的谓词与写门同源（`isOwnedBy` / `isClaimableBy`）
    assert.equal(isOwnedBy(t1b, "s-new"), true, "本会话视图认 owner")
    assert.equal(isClaimableBy(t1b, "s-other"), false, "**完成**的条目不可接手（待接手区 = 未完成）")
    assert.equal(isClaimableBy({ ...t1b, status: "在做" }, "s-other"), true, "未完成 + 别人的 ⇒ 可接手")
    assert.equal(isClaimableBy({ ...t1b, status: "在做" }, null), false, "无会话 id ⇒ 不可接手（按钮点不动的东西不许算作可接手）")
    assert.equal(ownerOf({}), null, "缺 owner 字段 ⇒ null（旧台账语义）")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：让 `applyTaskClaim` 顺手把 status 推成「已接手」（把 `{ ...cur, owner }` 改成
// `{ ...cur, owner, status: "已接手" }`）⇒ ② 的 `changedKeys` 会变成 ["claimedFrom","owner","status"]
// ⇒ deepEqual 当场红；让 claim 沿用 `applyTaskTransition` 的凭据门 ⇒ ③ 的完成态那条被 `evidence-required` 拒 ⇒ 红；
// 删掉 `owner-required` 分支（缺会话 id 时落 null）⇒ ④ 第一条红。

// ═══════════════ T-17：两会话互不淹没（三区）＋ 待接手的「接手」按钮 ═══════════════

test("T-17（§16.2 · US-12）: 两会话各看各的（本会话 / 待接手 / 全部）＋ 接手按钮走同一道门", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      // t-53：侧栏任务行改为按最近活动时间倒序 → 给 t-1 最新、t-2 次之的 updatedAt，使各会话待接手区第一条仍分别是 t-2 / t-1（原按 id 升序的夹具前提）。
      task("t-1", { status: "在做", owner: "s-A", createdBy: "s-A", title: "A 会话的活", updatedAt: "2026-12-17T02:00:00.000Z" }),
      task("t-2", { status: "在做", owner: "s-B", createdBy: "s-B", title: "B 会话的活", updatedAt: "2026-12-17T01:00:00.000Z" }),
      task("t-3", { status: "完成", owner: "s-B", createdBy: "s-B", title: "B 会话做完的", evidence: "跑过了" }),
      task("t-4", { status: "待办", title: "旧台账里无归属的一条" }),
      // ★ 「待接手区不判会话活性」的直接证据：这个 owner **从未存在过**（没有这个会话），
      //   它照样出现在待接手列表里 —— 说明判据只看归属，不看谁还活着。
      task("t-5", { status: "在做", owner: "s-ghost", createdBy: "s-ghost", title: "上辈子会话留下的活" }),
    ], 3)
    const ids = (rows) => rows.map((r) => r.id).sort()

    // ① 两个会话各拿一份载荷：本会话视图**只看到自己的**
    const a = buildTasksBoardPayload({ ws, sessionId: "s-A", config: {}, drift: null })
    const b = buildTasksBoardPayload({ ws, sessionId: "s-B", config: {}, drift: null })
    const rowsOf = (p, scope) => (p.views[scope].sections || []).flatMap((s) => s.tasks || [])
    assert.deepEqual(ids(rowsOf(a, "mine")), ["t-1"], "A 的本会话视图只看到 t-1")
    assert.deepEqual(ids(rowsOf(b, "mine")), ["t-2", "t-3"], "B 的本会话视图只看到自己的两条（含已完成）")
    // ② 待接手 = 未完成 ∧ owner ≠ 当前会话（完成的不算；无归属的算；**不存在的会话留下的也算**）
    assert.deepEqual(ids(rowsOf(a, "claimable")), ["t-2", "t-4", "t-5"], "A 的待接手：B 的 + 无归属的 + 幽灵会话的")
    assert.deepEqual(ids(rowsOf(b, "claimable")), ["t-1", "t-4", "t-5"], "B 的待接手：A 的 + 无归属的 + 幽灵会话的")
    assert.ok(ids(rowsOf(a, "all")).length === 5, "全部区 = 整本账（5 条）")
    assert.equal(a.defaultScope, "mine", "默认区 = 本会话")
    assert.deepEqual(a.scopes.map((s) => [s.key, s.count]), [["mine", 1], ["claimable", 3], ["all", 5]], "三区计数由 host 给")
    // ③ 待接手行**带 canClaim**；本会话行不带（按钮只在能落地的地方出现）
    assert.ok(rowsOf(a, "claimable").every((r) => r.canClaim === true), "待接手区每条都可接手")
    assert.ok(rowsOf(a, "mine").every((r) => r.canClaim === false), "本会话区不显示接手")
    assert.equal(buildTasksBoardPayload({ ws, sessionId: null, config: {}, drift: null }).defaultScope, "all",
      "无会话 id ⇒ 默认「全部」（否则永远是空看板）")

    // ★ 批 52 / T52-15 折入（设计 §13#14 · 便签的**会话作用域**）：便签**只列不 claim**。
    //   A 的在做不得成为 B 的「当前」；它只进 B 的「待接手」；构造便签本身零写入（不改归属）。
    const planningView = readTasksView(ws)
    const shaBeforeCard = tasksFileSha256(ws)
    const cardA = buildPlanningCard({ tasksView: planningView, sessionId: "s-A" })
    const cardB = buildPlanningCard({ tasksView: planningView, sessionId: "s-B" })
    const curLineOf = (card) => card.split("\n").find((l) => l.startsWith("[规划] 当前：")) ?? ""
    assert.ok(curLineOf(cardA).includes("t-1"), "A 的当前 = 自己的在做：" + curLineOf(cardA))
    assert.ok(!curLineOf(cardA).includes("t-2"), "★ B 的在做不得成为 A 的当前：" + curLineOf(cardA))
    assert.ok(curLineOf(cardB).includes("t-2"), "B 的当前 = 自己的在做：" + curLineOf(cardB))
    assert.ok(!curLineOf(cardB).includes("t-1"), "★ A 的在做不得成为 B 的当前：" + curLineOf(cardB))
    const claimLineB = cardB.split("\n").find((l) => l.startsWith("待接手：")) ?? ""
    assert.ok(claimLineB.includes("t-1"), "A 的在做必须出现在 B 的「待接手」：" + claimLineB)
    assert.equal(tasksFileSha256(ws), shaBeforeCard, "★ 便签只列不 claim（盘上字节前后相同）")
    assert.equal(readTasksView(ws).tasks.find((t) => t.id === "t-1").owner, "s-A",
      "★ 构造便签不得改动归属（未自动接手）")

    // ④ 真实渲染面（`lib/client.js`）：默认显示本会话 → 点「待接手」切区 → 点「接手」调 `task_claim`
    const claimCalls = []
    const fetchImpl = (url, init) => {
      if (init && init.method === "POST") {
        const body = JSON.parse(init.body)
        claimCalls.push({ url: String(url), body })
        const r = buildTaskClaimResult({ ws, sessionId: body.sessionId, id: body.id, config: {}, drift: null })
        return Promise.resolve({ json: () => Promise.resolve(r) })
      }
      return Promise.resolve({ json: () => Promise.resolve(a) })
    }
    const r1 = await renderClientBoard(a, { fetchImpl, sessionId: "s-A" })
    assert.ok(r1.text.includes("A 会话的活"), "本会话区必须显示自己的活：\n" + r1.text)
    assert.ok(!r1.text.includes("B 会话的活"), "★ 别的会话的活**不得**出现在本会话区：\n" + r1.text)
    for (const label of ["本会话（共 1 条）", "待接手（共 3 条）", "全部（共 5 条）"]) {
      assert.ok(r1.text.includes(label), "三区切换按钮必须渲染「" + label + "」")
    }
    const r2 = await renderClientBoard(a, { fetchImpl, sessionId: "s-A", clicks: ["待接手（共 3 条）"] })
    assert.ok(r2.text.includes("B 会话的活"), "切到待接手后必须看到对方未完成的活：\n" + r2.text)
    assert.ok(r2.text.includes("接手"), "待接手区每条必须带「接手」按钮")
    assert.ok(!r2.text.includes("B 会话做完的"), "完成的条目不进待接手区")
    // 点「接手」⇒ 走 host 的 `/tasks/claim`（同一道写门），页面用**回来的新载荷**重渲染
    const r3 = await renderClientBoard(a, { fetchImpl, sessionId: "s-A", clicks: ["待接手（共 3 条）", "接手"] })
    assert.equal(claimCalls.length, 1, "点「接手」必须**真的**发出一次 claim 请求（实测 " + claimCalls.length + " 次）")
    assert.equal(claimCalls[0].url, "/thincoder-suite/api/tasks/claim", "请求必须打到看板写入口：" + claimCalls[0].url)
    assert.equal(claimCalls[0].body.sessionId, "s-A", "接手方 = 当前看板会话")
    assert.equal(claimCalls[0].body.id, "t-2", "接手的是被点的那一条")
    const claimed = readTasksView(ws).tasks.find((t) => t.id === "t-2")
    assert.equal(claimed.owner, "s-A", "★ 接手必须真的落盘（owner 改成当前会话）")
    assert.equal(claimed.claimedFrom, "s-B", "claimedFrom 记下旧 owner")
    assert.equal(claimed.status, "在做", "接手不改状态")
    assert.ok(r3.text.includes("待接手（共 2 条）"),
      "接手后必须用**回来的新载荷**重渲染（待接手从 3 掉到 2）：\n" + r3.text)
    assert.ok(!r3.text.includes("B 会话的活"), "已接手的 t-2 不再属于待接手区")

    // ⑤ 失败降级（如实，不假装成功）：写门拒绝 ⇒ 把等价命令交到用户手里，且**零写入**
    const shaBefore = tasksFileSha256(ws)
    const failing = (url, init) => {
      if (init && init.method === "POST") {
        return Promise.resolve({ json: () => Promise.resolve({ ok: false, code: "rev-conflict", text: "task_claim 拒写：账本已被其他会话改动" }) })
      }
      return Promise.resolve({ json: () => Promise.resolve(buildTasksBoardPayload({ ws, sessionId: "s-B", config: {}, drift: null })) })
    }
    const bNull = buildTasksBoardPayload({ ws, sessionId: "s-B", config: {}, drift: null })
    // 剪贴板缺席（`clipboard: null`）⇒ 走「可选中文本块」的降级面 ⇒ 断言才看得见那段话术
    const r4 = await renderClientBoard(bNull, { fetchImpl: failing, sessionId: "s-B", clipboard: null, clicks: ["待接手（共 4 条）", "接手"] })
    assert.ok(r4.text.includes("/task_claim t-1"), "失败时必须给出**等价命令**让用户自己走一遍：\n" + r4.text.slice(-400))
    assert.ok(r4.text.includes("账本已被其他会话改动"), "写门的拒绝原文必须原样送达（不吞、不改写）")
    assert.equal(tasksFileSha256(ws), shaBefore, "失败路径**零写入**")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：让三区筛选恒返回全部（`tasksInScope` 去掉 mine/claimable 分支）⇒ ① 的「只看到自己的」当场红；
// 把 `canClaim` 恒置 true ⇒ ③ 的「本会话区不显示接手」红；让看板的「接手」按钮改成只复制话术、
// 不发请求（删掉 claimTask 调用）⇒ ④ 的 claimCalls.length === 1 红；
// 让失败分支假装成功（照样 setState 成 payload）⇒ ⑤ 的「等价命令」与「拒绝原文」两条红。

// ═══════════════ T-18：旧台账向后兼容（无 owner ⇒ null，不抛、不迁移、不改写） ═══════════════

test("T-18（§16.1 向后兼容）: 无 owner/createdBy 的旧台账能读（=null）、不抛、不迁移、不改写；写后才补字段", () => {
  const ws = freshWs()
  try {
    // 旧的**原始**落盘形态（本批之前的 schema：没有归属三字段）
    const legacyText = JSON.stringify({
      version: 1,
      rev: 3,
      tasks: [{
        id: "t-1", kind: "work", title: "旧台账里的一条", status: "在做", check: "跑 X 看到 Y",
        evidence: null, blockedReason: null, blockedBy: null, priority: 0, why: null,
        createdAt: "2026-10-16T00:00:00.000Z", doneAt: null,
      }],
    }, null, 2) + "\n"
    seedRaw(ws, legacyText)
    const sha = tasksFileSha256(ws)

    // ① 读面：不抛、字段视 null、**不改写文件**（读是纯函数）
    let view = null
    assert.doesNotThrow(() => { view = readTasksView(ws) }, "旧台账**绝不许**让读面抛（T-18）")
    assert.equal(view.malformed, false, "缺归属字段**不是**畸形（旧台账是合法输入）")
    assert.equal(view.tasks.length, 1, "旧条目必须照常读出来")
    assert.equal(view.tasks[0].owner, null, "缺 owner ⇒ null（= 无归属）")
    assert.equal(view.tasks[0].createdBy, null, "缺 createdBy ⇒ null")
    assert.equal(view.tasks[0].claimedFrom, null, "缺 claimedFrom ⇒ null")
    assert.equal(tasksFileSha256(ws), sha, "★ 读面**不得改写文件**（不迁移、不回填）")
    // ② 三区判定对旧条目的行为（未完成 + owner=null ⇒ 不是任何人的 ⇒ 可被接手）
    assert.equal(isOwnedBy(view.tasks[0], "s-new"), false, "无归属的旧条目不属于任何会话")
    assert.equal(isClaimableBy(view.tasks[0], "s-new"), true, "无归属且未完成 ⇒ 出现在「待接手」")

    // ③ 旧条目**照常可写**（写门不是「见旧格式就拒」）：一次真实写成功后才补上归属字段
    const c = applyTaskCreate(ws, { kind: "work", title: "新会话建的一条", check: "建成就行", sessionId: "s-new", expectedRev: 3 })
    assert.equal(c.ok, true, "旧台账上建单必须放行：" + JSON.stringify(c))
    const after = readTasksView(ws)
    const legacy = after.tasks.find((t) => t.id === "t-1")
    const fresh = after.tasks.find((t) => t.id === c.id)
    assert.equal(legacy.owner, null, "★ 建单**不得**顺手把旧条目的归属改成当前会话（绝不自动改归属）")
    assert.equal(legacy.createdBy, null, "旧条目的 createdBy 也不许被编造")
    assert.equal(fresh.owner, "s-new", "新条目落在建单会话名下")
    assert.equal(fresh.createdBy, "s-new")

    // ④ 接手旧条目 ⇒ claimedFrom = null（旧 owner 真的是 null，不编造）
    const claim = applyTaskClaim(ws, { id: "t-1", sessionId: "s-new", expectedRev: after.rev })
    assert.equal(claim.ok, true, "旧条目必须能被接手：" + JSON.stringify(claim))
    const claimed = readTasksView(ws).tasks.find((t) => t.id === "t-1")
    assert.equal(claimed.owner, "s-new")
    assert.equal(claimed.claimedFrom, null, "旧 owner 是 null ⇒ claimedFrom 如实记 null（不编造一个假前任）")
    assert.equal(claimed.createdBy, null, "createdBy 仍是未知（审计事实不因接手而编造）")
    assert.equal(claimed.status, "在做", "接手不改状态")
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：让 `normalizeTask` 在缺 owner 时抛（或把缺字段判成畸形）⇒ ① 的 doesNotThrow / malformed 断言红；
// 让读面「顺手回填」归属（parse 后写回文件）⇒ ① 的 sha256 断言红；
// 让 `applyTaskCreate` 把同账本里其它条目的 owner 改成当前会话 ⇒ ③ 的「不得顺手改归属」断言红。

// ═══════════════ 命令面夹具（T-19 / T-20 共用） ═══════════════

/**
 * 假宿主 ctx（**只**提供 `get` 与 `effect`）。
 * `effect` 按官方形态执行**生成器**生命周期：收集它 yield 出来的 disposer（teardown 与四个 register 返回值）。
 */
function fakeCommandCtx(hasService = true) {
  const calls = { registered: [], effects: [], yielded: [] }
  const commands = hasService
    ? { register: (def) => { calls.registered.push(def); return () => { /* disposer */ } } }
    : undefined
  const ctx = {
    get: (name) => (name === "commands" ? commands : undefined),
    effect: (fn, label) => {
      calls.effects.push(label)
      if (typeof fn !== "function") return () => {}
      const it = fn()
      let step = it.next()
      while (!step.done) {
        calls.yielded.push(step.value)
        step = it.next()
      }
      return () => {}
    },
  }
  return { ctx, calls }
}

// ═══════════════ T-19：命令面的降级与注册（缺服务不抛；有则四条全注册） ═══════════════

test("T-19（§16.3）: 缺 commands 服务 ⇒ 不抛/不注册/只 warn（工具与看板照常）；有则四条全注册（名字逐字）", async () => {
  // ① 缺服务：**不抛**、**不注册**、连 effect 都不碰（也就不会留下半条生命周期）
  const warnMsgs = []
  const none = fakeCommandCtx(false)
  let r1 = null
  assert.doesNotThrow(() => {
    r1 = registerTaskCommands(none.ctx, { wsOf: () => null, warn: (m) => warnMsgs.push(m) })
  }, "缺 commands 服务时**绝不许抛**（否则整个插件装配会断）")
  assert.deepEqual(r1.registered, [], "缺服务 ⇒ 一条都没注册")
  assert.equal(r1.skipped, true)
  assert.equal(none.calls.effects.length, 0, "缺服务 ⇒ 不登记生命周期（避免留下空 effect）")
  assert.equal(none.calls.registered.length, 0)
  assert.ok(warnMsgs.length === 1 && warnMsgs[0].includes("commands"), "必须**留痕**（warn 一条，不静默）：" + JSON.stringify(warnMsgs))

  // ② 工具与看板照常：命令面缺席**不影响**台账本体（工具照旧可用）
  const ws = freshWs()
  try {
    seedLedger(ws, [task("t-1", { owner: "s-1", createdBy: "s-1", title: "命令面缺席也照常" })], 0)
    const tools = makeTaskTools({ wsOf: () => ws, configOf: () => ({}), driftOf: () => null })
    const text = await tools.task_list.execute({}, { agent: { session: { id: "s-1" } } })
    assert.ok(text.includes("t-1"), "缺命令服务时 task_list 工具必须照常（命令是附属面）：" + text)

    // ③ 有服务 ⇒ 四条**全**注册（名字 / definitionId 逐字 / handler / description）
    const { ctx, calls } = fakeCommandCtx(true)
    const r2 = registerTaskCommands(ctx, { wsOf: () => ws })
    assert.equal(r2.skipped, false)
    assert.deepEqual(r2.registered, ["task_list", "task_add", "task_done", "task_claim"], "四条必须**全**注册（名字逐字）")
    assert.deepEqual(calls.registered.map((d) => d.name), [...TASK_COMMAND_NAMES], "注册出去的就是那四条")
    assert.equal(calls.registered.length, 4)
    // 官方契约：register({ definitionId, name, description, handler })
    for (const def of calls.registered) {
      assert.equal(def.definitionId, TASK_COMMAND_DEFINITION_PREFIX + def.name,
        "definitionId 必须是**纯字符串** `" + TASK_COMMAND_DEFINITION_PREFIX + "<name>`（不 import 宿主品牌类型）")
      assert.equal(typeof def.definitionId, "string", "definitionId 运行时就是字符串")
      assert.equal(typeof def.handler, "function", "每条命令必须带 handler")
      assert.ok(typeof def.description === "string" && def.description.trim() !== "", "每条命令必须有描述")
    }
    // 生命周期：官方形态 = 先 yield teardown（函数），再 yield 四个 register 的返回值
    assert.equal(calls.effects.length, 1, "恰登记一次生命周期（ctx.effect(label)）")
    assert.ok(String(calls.effects[0]).includes("thincoder-suite"), "生命周期要带可辨识的 label：" + calls.effects[0])
    assert.equal(calls.yielded.length, 5, "1 个 teardown + 4 个 disposer（实测 " + calls.yielded.length + "）")
    assert.equal(typeof calls.yielded[0], "function", "第一个 yield 必须是 teardown（官方 /compact 同款）")
    // ④ 铁律 1：宿主的 inject 数组**一字不扩**（commands 只能 ctx.get）
    const hostSrc = readFileSync(join(PLUGIN_DIR, "lib", "index.mjs"), "utf8")
    const m = /export const inject = \[([^\]]*)\]/.exec(hostSrc)
    assert.ok(m, "必须能定位宿主半边的 inject 数组（定位不到 ⇒ 本腿恒真空）")
    const names = m[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
    assert.deepEqual(names, ["tools", "systemPrompt", "webServer", "llm", "subagents"],
      "★ 宿主 inject 不得因命令面而新增条目（声明了但宿主没注册的服务 ⇒ 整个插件永不激活）：" + JSON.stringify(names))
    // 服务**只**经 ctx.get 取（不得出现 `ctx.commands` 属性读——那会因白名单当场抛）
    // ★ 扫描面 = **代码行**（剥掉 `//` 注释）：本档头注里**逐字引用**了官方 `/compact` 源码，
    //   那段引用里本来就有 `ctx.commands.register(...)` —— 那是文档，不是属性读。
    const cmdSrc = readFileSync(join(PLUGIN_DIR, "lib", "task-commands.mjs"), "utf8")
    const cmdCode = cmdSrc.replace(/^\s*\/\/.*$/gm, "")
    assert.ok(!/ctx\.commands\b/.test(cmdCode), "命令服务不得用属性读（cordis 白名单会当场抛）：只许 ctx.get")
    assert.ok(/ctx\.commands\b/.test('const it = ctx.commands.register(def)'), "自证：代码里的属性读必须能被同一谓词抓到")
    assert.ok(/ctx\?\.get\?\.\("commands"\)/.test(cmdCode), "必须能定位到 `ctx.get(\"commands\")` 这一行（语义锚点）")

    // ⑤ ★ 2026-10-17 **独立审计 Q6/Q8 补的腿**：本单新增的**写入通道**
    //    `POST /thincoder-suite/api/tasks/claim` —— 之前**零机检**（T-17 只断言了 URL 字符串，
    //    而 fetch 是 stub ⇒ 真路由与信任栅栏只靠"结构上应该对"）。这里用**源码级结构断言**钉住两条：
    //    (a) 该路由的注册位置**必须在信任栅栏之后**（否则未鉴权就能改归属）；
    //    (b) 它的回调里**不得直接写盘**（判定全在写门）—— 用「回调体内零 writeFile/commit 直调」取证。
    const fenceIdx = hostSrc.search(/connection\s*\.\s*requestRejection|requestRejection\s*\(/)
    assert.ok(fenceIdx > 0, "必须能定位到信任栅栏（定位不到 ⇒ 下面两条是真空断言）：" + fenceIdx)
    const claimRouteIdx = hostSrc.search(/["'][^"']*\/tasks\/claim["']/)
    assert.ok(claimRouteIdx > 0, "必须能定位到 POST /tasks/claim 路由注册（定位不到 ⇒ 本腿恒真空）")
    assert.ok(claimRouteIdx > fenceIdx,
      "★ /tasks/claim 必须注册在**信任栅栏之后**（fence@" + fenceIdx + " vs route@" + claimRouteIdx + "）"
      + " —— 否则未鉴权就能改归属")
    // (b) 回调体：从路由串到下一个 `}` 的粗切片里，不得出现直写（writeFileAtomic / commit( / fs 写）
    const slice = hostSrc.slice(claimRouteIdx, claimRouteIdx + 900)
    assert.ok(!/writeFileAtomic\s*\(/.test(slice), "claim 回调不得直接写盘（判定必须在写门里）：\n" + slice.slice(0, 400))
    assert.ok(!/\bcommit\s*\(/.test(slice), "claim 回调不得直调内部 commit（那就是绕过写门）：\n" + slice.slice(0, 400))
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：把缺服务分支改成 `throw`（或直接 `commands.register(...)` 不判空）⇒ ① 的 doesNotThrow 当场红；
// 把 `commands` 加进宿主 inject 数组 ⇒ ④ 的 deepEqual 红；只注册三条 ⇒ ② 的 registered deepEqual 红。

// ═══════════════ T-20：命令走**同一道写门**（无凭据 ⇒ 拒且零写入） ═══════════════

test("T-20（§16.3 · 铁律 4）: /task_done 无凭据 ⇒ 写门拒且零写入；命令层不自己判状态机", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [task("t-1", { status: "在做", owner: "s-1", createdBy: "s-1", title: "命令要完成的活" })], 0)
    const { ctx, calls } = fakeCommandCtx(true)
    registerTaskCommands(ctx, { wsOf: () => ws, configOf: () => ({}), driftOf: () => null })
    const byName = new Map(calls.registered.map((d) => [d.name, d]))
    const agent = { session: { id: "s-1", header: { cwd: ws } } }
    const sha0 = tasksFileSha256(ws)

    // ★ 批 42 ⑨ **谓词逐字**（并入 T-20 命令块，不新开顶层用例）：commandArgsOf 只认首个捕获组
    //   逐字相等，**不再**有 startsWith("task_") 兜底。
    //   ① 名字匹配 ⇒ 仍正确剥出参数（回归；下面端到端的 ① 也依赖它）
    //   ② 名字**不匹配** ⇒ **不剥**（旧兜底会把 /task_add x 的 x 当成 /task_done 的参数 ⇒
    //      报出与用户输入无关的 id-missing，用户看不出是自己打错了命令）
    //   变异自证：把谓词改回 m[1] === name || m[1].startsWith("task_") ⇒ ② 红。
    assert.equal(commandArgsOf("task_done", "/task_done t-1"), "t-1", "① 名字匹配 ⇒ 必须剥出 t-1")
    assert.equal(commandArgsOf("task_done", "/task_add x"), "/task_add x",
      "② 名字不匹配 ⇒ **不剥**（原文整串交给写门去拒）")
    assert.equal(commandArgsOf("task_done", "t-1"), "t-1", "无命令名的裸参数 ⇒ 原样当参数")

    // ②-b（批 42 修复轮 ⑨ · **handler 层**断言；设计档 §八 T-20② 的例子就是走 handler，
    //   而不是只调谓词）：`rawInput: "/task_add x"` 交给 **task_done 的 handler** ⇒ 参数**保持原文**，
    //   写门按 id-missing 拒（回执里点名的是原文 `"/task_add x"`，不是被剥出来的 `x`）。
    //   第二例用**合法 id** 证明危害真实存在：`/task_add t-1 | <凭据>` 交给 task_done 的 handler
    //   ⇒ 新谓词保持原文 ⇒ id-missing 拒、t-1 仍「在做」；**旧兜底**会把 t-1 剥出来当 id，带凭据
    //   那次会**真的完成**它（kind=success / 状态前进 / sha 变化）⇒ 三条断言同时红。
    //   ★ 独立工作区夹具：不给主夹具加条目（本块后面按 `tasks[0]` 索引断言 t-1）。
    //   变异自证：把 handler 里的 `commandArgsOf("task_done", invocation?.rawInput)` 改成
    //   「自行剥命令名」/ 把谓词改回 startsWith 兜底 ⇒ 下面 kind / 原文 / t-1 仍「在做」/ 零写入必红；
    //   若 handler **完全不调用谓词**（直接透传 rawInput）⇒ 末尾**阳性对照**的 kind 红
    //   （匹配路径会把 "/task_done t-1" 整串当 id ⇒ id-missing）。
    const wsX = freshWs()
    try {
      seedLedger(wsX, [task("t-1", { status: "在做", owner: "s-1", createdBy: "s-1", title: "名字误配的自证夹具" })], 0)
      const { ctx: ctxX, calls: callsX } = fakeCommandCtx(true)
      registerTaskCommands(ctxX, { wsOf: () => wsX, configOf: () => ({}), driftOf: () => null })
      const doneX = new Map(callsX.registered.map((d) => [d.name, d]))
      const agentX = { session: { id: "s-1", header: { cwd: wsX } } }
      const shaBeforeWrongName = tasksFileSha256(wsX)
      const wrongName = await doneX.get("task_done").handler({ rawInput: "/task_add x", agent: agentX })
      assert.equal(wrongName.kind, "error", "名字不匹配 ⇒ 必须被写门拒：" + JSON.stringify(wrongName))
      assert.ok(wrongName.text.includes('"/task_add x"'),
        "②（handler 层）参数必须保持**原文**（旧兜底把 x 剥出来当 id，回执里就不会有这段原文）：" + wrongName.text)
      const wrongNameWithEvidence = await doneX.get("task_done").handler({ rawInput: "/task_add t-1 | 跑了 node --test：12/12 绿", agent: agentX })
      assert.equal(wrongNameWithEvidence.kind, "error",
        "名字不匹配 + 带凭据 ⇒ 仍必须拒（旧兜底会拿 t-1 当 id 而真的完成它）：" + JSON.stringify(wrongNameWithEvidence))
      assert.equal(readTasksView(wsX).tasks[0].status, "在做",
        "名字误配**不得**推进 t-1 的状态（旧兜底会把它完成）")
      assert.equal(tasksFileSha256(wsX), shaBeforeWrongName, "名字误配的两次调用都必须零写入")
      // 阳性对照（防「凡调用必拒」的假绿；同时锁住「handler 必须真的调用谓词」）：
      //   **匹配**路径仍要剥出 t-1 并放行 ⇒ 若 handler 完全不解析、直接透传 rawInput，
      //   id 会变成 "/task_done t-1" ⇒ id-missing ⇒ 本条的 kind / 状态断言红。
      const matched = await doneX.get("task_done").handler({ rawInput: "/task_done t-1 | 跑了 node --test：12/12 绿", agent: agentX })
      assert.equal(matched.kind, "success", "匹配路径必须照常放行（防恒拒假绿）：" + JSON.stringify(matched))
      assert.equal(readTasksView(wsX).tasks[0].status, "完成", "匹配路径必须真的完成 t-1")
    } finally {
      rmSync(wsX, { recursive: true, force: true })
    }

    // ① 无凭据 ⇒ **写门**拒（拒绝码 `evidence-required` 只有写门会产出 ⇒ 命令层确实把判定交出去了）
    const bad = await byName.get("task_done").handler({ rawInput: "/task_done t-1", agent })
    assert.equal(bad.kind, "error", "无凭据的完成必须失败：" + JSON.stringify(bad))
    assert.ok(bad.text.includes("evidence-required"), "拒绝码必须是**写门**的（命令层不得自己判）：" + bad.text)
    assert.ok(bad.text.includes("没有写入任何内容"), "回执必须说清零写入：" + bad.text)
    assert.equal(tasksFileSha256(ws), sha0, "**拒绝路径零写入**（文件 sha256 前后相同）")
    assert.equal(readTasksView(ws).tasks[0].status, "在做", "被拒后状态不得前进")

    // ② 带凭据 ⇒ 同一条路放行（阳性对照，防「凡命令必拒」的假绿）
    const g = await byName.get("task_done").handler({ rawInput: "/task_done t-1 | 跑了 node --test：12/12 绿", agent })
    assert.equal(g.kind, "success", "带凭据必须放行：" + JSON.stringify(g))
    const done = readTasksView(ws).tasks[0]
    assert.equal(done.status, "完成")
    assert.ok(done.evidence.includes("12/12"), "凭据必须落盘")

    // ③ 非法迁移同样由写门拒（命令层没有第二份状态机）
    const ill = await byName.get("task_done").handler({ rawInput: "/task_done t-1 | 再跑一次", agent })
    assert.equal(ill.kind, "error")
    assert.ok(ill.text.includes("illegal-migration"), "完成 → 完成 必须由迁移表拒：" + ill.text)

    // ④ `/task_add` 的 `|` 缺失 ⇒ 命令层只做**参数形态**提示（不写盘）
    const sha1 = tasksFileSha256(ws)
    const noPipe = await byName.get("task_add").handler({ rawInput: "/task_add 只有标题没有判据", agent })
    assert.equal(noPipe.kind, "error")
    assert.ok(noPipe.text.includes("怎么算完成"), "用法提示必须讲清「怎么算完成」：" + noPipe.text)
    assert.equal(tasksFileSha256(ws), sha1, "参数不合法 ⇒ 零写入")
    // 合法形态 ⇒ 与工具面同一个建单门（含归属）
    const created = await byName.get("task_add").handler({ rawInput: "/task_add 命令建的单 | 跑 node --test", agent })
    assert.equal(created.kind, "success", JSON.stringify(created))
    const fresh = readTasksView(ws).tasks.find((t) => t.title === "命令建的单")
    assert.ok(fresh, "命令建的条目必须真的落盘")
    assert.equal(fresh.owner, "s-1", "命令建单同样落归属（建单会话 = owner）")
    assert.equal(fresh.createdBy, "s-1")

    // ⑤ `/task_claim` 也走同一道门（只改 owner，不改状态）
    const claim = await byName.get("task_claim").handler({ rawInput: "/task_claim t-1", agent: { session: { id: "s-2", header: { cwd: ws } } } })
    assert.equal(claim.kind, "success", JSON.stringify(claim))
    const claimed = readTasksView(ws).tasks.find((t) => t.id === "t-1")
    assert.equal(claimed.owner, "s-2", "命令接手必须真的改归属")
    assert.equal(claimed.claimedFrom, "s-1")
    assert.equal(claimed.status, "完成", "接手不改状态（连完成态也不回退）")

    // ⑥ `/task_list` 只读：输出含三区，且**零写入**
    const sha2 = tasksFileSha256(ws)
    const listed = await byName.get("task_list").handler({ rawInput: "/task_list", agent })
    assert.equal(listed.kind, "success")
    assert.ok(listed.text.includes("本会话") && listed.text.includes("待接手"), "看板回执必须带三区：" + listed.text.slice(0, 200))
    assert.equal(tasksFileSha256(ws), sha2, "只读命令**零写入**")

    // ═══ 2026-12-16 设计 v2.1 新增覆盖（并入本既有顶层 test 块，保持顶层 test 计数 21）═══
    // A3 纯状态机 / 固定提醒文案 / 两版常驻指令
    {
      const tr = createTracker()
      assert.deepEqual(tr, { lastTurn: null, lastStep: null, stale: 0 })
      noteStep(tr, { turn: 1, step: 1 }); assert.equal(tr.stale, 1)
      noteStep(tr, { turn: 1, step: 1 }); assert.equal(tr.stale, 1, "同 (turn,step) 重试只计一次")
      noteStep(tr, { turn: 1, step: 2 }); assert.equal(tr.stale, 2)
      noteStep(tr, { turn: 2, step: 1 }); assert.equal(tr.stale, 3, "跨 turn 不清零")
      noteStep(tr, { turn: 2, step: 1 }); assert.equal(tr.stale, 3, "新 turn 的同对子仍去重")
      noteCommitted(tr); assert.equal(tr.stale, 0, "确认提交清零 stale"); assert.equal(tr.lastTurn, 2, "保留 lastTurn 去重键")
      noteStep(tr, { turn: 2, step: 1 }); assert.equal(tr.stale, 0, "同一 (turn,step) 提交后重评估仍去重，不重复计步")
      const baseRemind = { hasOpenTasks: true, ledgerOff: false, isMain: true, timelineVisible: false }
      assert.equal(shouldRemind({ ...baseRemind, state: { stale: 23 } }), false, "23 步不提醒")
      assert.equal(shouldRemind({ ...baseRemind, state: { stale: 24 } }), true, "24 步提醒")
      for (const [k, v] of [["hasOpenTasks", false], ["ledgerOff", true], ["isMain", false], ["timelineVisible", true]]) {
        assert.equal(shouldRemind({ ...baseRemind, state: { stale: 24 }, [k]: v }), false, "24 步但 " + k + "=" + v + " ⇒ 不提醒")
      }
      assert.equal(shouldRemind({ ...baseRemind, state: null }), false, "无 tracker ⇒ 不提醒")
      assert.equal(noteStep(null, { turn: 1, step: 1 }), null, "畸形 state 不抛")
      assert.equal(noteCommitted(null), null, "畸形 state 不抛")
      const rt = reminderText()
      assert.ok(rt.length <= TASK_REMINDER_MAX_CHARS, "提醒固定文案 ≤ 硬顶：" + rt.length)
      assert.equal(reminderText(), rt, "固定文案确定性")
      assert.ok(!/24/.test(rt), "固定文案不含阈值/计数数字")
      assert.ok(!rt.includes("一定存在未落账进展"), "提醒不作未落账进展断言")
      assert.ok(rt.includes("无需空写") || rt.includes("不需要空写"), "提醒明确无变化无需空写")
      const dStd = buildTaskDirective({ timelineVisible: false })
      const dTl = buildTaskDirective({ timelineVisible: true })
      assert.ok(dStd.length <= TASK_DIRECTIVE_MAX_CHARS && dTl.length <= TASK_DIRECTIVE_MAX_CHARS,
        "两版指令均 ≤ 硬顶：" + dStd.length + "/" + dTl.length)
      for (const tok of ["task_list", "task_add", "check", "kind=decision", "task_update", "task_done", "tasks.json", "跨会话"]) {
        assert.ok(dStd.includes(tok), "动作指令缺 " + tok)
      }
      for (const tok of ["Timeline", "tasks.json", "不要为每个 Timeline 叶子重复建 task", "交付收口", "无需空写"]) {
        assert.ok(dTl.includes(tok), "分工指令缺 " + tok)
      }
      assert.ok(!dStd.includes("Timeline") && !dTl.includes("开工先 task_list"), "两版指令按 Timeline 可见性切换")
      assert.ok(!dStd.includes("一定存在未落账进展") && !dTl.includes("一定存在未落账进展"), "两版均不作未落账断言")
      assert.notEqual(buildTaskDirective(), buildTaskDirective({ timelineVisible: true }), "默认与 Timeline 可见分支不同")
    }

    // A1 payload：决策按自身五态计入、unknown、空 scope percent=0、mode=off 路径不变
    {
      const wsA1 = freshWs()
      try {
        seedLedger(wsA1, [
          task("t-1", { kind: "decision", status: "待办", owner: "s-1", createdBy: "s-1", title: "等拍板" }),
          task("t-2", { kind: "work", status: "完成", evidence: "跑了", owner: "s-1", createdBy: "s-1", title: "做完了" }),
        ], 1)
        const pA1 = buildTasksBoardPayload({ ws: wsA1, sessionId: "s-1", config: {}, drift: null })
        const vA1 = pA1.views.mine
        assert.deepEqual(vA1.statusCounts, { "待办": 1, "已接手": 0, "在做": 0, "卡住": 0, "完成": 1, unknown: 0 },
          "decision 按自身五态计入，不另建集合")
        assert.deepEqual(vA1.progress, { done: 1, total: 2, percent: 50 })
        assert.equal(Object.values(vA1.statusCounts).reduce((a, b) => a + b, 0), vA1.count, "statusCounts 之和 = 行数")
        assert.equal(pA1.counts.decisions, 1, "旧 counts 字段不改")
        assert.deepEqual(pA1.views.claimable.progress, { done: 0, total: 0, percent: 0 }, "空 scope ⇒ total=0, percent=0")
        const pOff = buildTasksBoardPayload({ ws: wsA1, sessionId: "s-1", config: { ledger: { mode: "off" } }, drift: null })
        assert.equal(pOff.mode, "off"); assert.equal(pOff.ledger, null); assert.equal(pOff.sections.length, 0)
        assert.equal(Object.keys(pOff.views).length, 0, "mode=off 提前返回路径不变")
      } finally { rmSync(wsA1, { recursive: true, force: true }) }
    }

    // A3 makeTaskTools.onCommitted：四写工具仅 r.ok===true 调用；拒写/无 cwd/task_list 不调用；抛错不影响写结果
    {
      const wsA3 = freshWs()
      try {
        const calls = []
        const hookAgent = { session: { id: "s-A3", header: { cwd: wsA3 } } }
        const hookOther = { session: { id: "s-other2", header: { cwd: wsA3 } } }
        const toolset = makeTaskTools({
          wsOf: (a) => a?.session?.header?.cwd || null, configOf: () => ({}), driftOf: () => null,
          onCommitted: (agent, toolName, rev) => calls.push({ agent, toolName, rev }),
        })
        const rAdd = await toolset.task_add.execute({ title: "带 check 的", check: "跑 A 看 B" }, { agent: hookAgent })
        assert.ok(rAdd.includes("已建"), rAdd)
        assert.equal(calls.length, 1); assert.equal(calls[0].toolName, "task_add"); assert.equal(calls[0].agent, hookAgent); assert.equal(typeof calls[0].rev, "number")
        const beforeList = calls.length
        await toolset.task_list.execute({}, { agent: hookAgent })
        assert.equal(calls.length, beforeList, "task_list 成功不调用 onCommitted")
        const rBadAdd = await toolset.task_add.execute({ title: "缺 check" }, { agent: hookAgent })
        assert.ok(rBadAdd.includes("拒写"), "前置自证：缺 check 被写门拒写：" + rBadAdd)
        assert.equal(calls.length, beforeList, "拒写不调用 onCommitted")
        const rBadUpd = await toolset.task_update.execute({ id: "t-1", status: "完成" }, { agent: hookAgent })
        assert.ok(rBadUpd.includes("拒写"))
        assert.equal(calls.length, beforeList, "task_update 越界键拒写不调用")
        const rUpd = await toolset.task_update.execute({ id: "t-1", title: "改名了" }, { agent: hookAgent })
        assert.ok(rUpd.includes("已改"), rUpd)
        assert.equal(calls.length, beforeList + 1); assert.equal(calls[calls.length - 1].toolName, "task_update")
        await toolset.task_done.execute({ id: "t-1", to: "完成" }, { agent: hookAgent })
        assert.equal(calls.length, beforeList + 1, "缺凭据完成被拒 ⇒ 不调用")
        const rHand = await toolset.task_done.execute({ id: "t-1", to: "已接手" }, { agent: hookAgent })
        assert.ok(rHand.includes("已接手") || rHand.includes("→"), rHand)
        assert.equal(calls.length, beforeList + 2); assert.equal(calls[calls.length - 1].toolName, "task_done")
        await toolset.task_done.execute({ id: "t-1", to: "在做" }, { agent: hookAgent })
        assert.equal(calls.length, beforeList + 3); assert.equal(calls[calls.length - 1].toolName, "task_done")
        await toolset.task_done.execute({ id: "t-1", to: "完成" }, { agent: hookAgent })
        assert.equal(calls.length, beforeList + 3, "无 evidence 完成被拒 ⇒ 不调用")
        const rDone = await toolset.task_done.execute({ id: "t-1", to: "完成", evidence: "跑了 node --test 全绿" }, { agent: hookAgent })
        assert.ok(rDone.includes("完成"), rDone)
        assert.equal(calls.length, beforeList + 4); assert.equal(calls[calls.length - 1].toolName, "task_done")
        await toolset.task_add.execute({ title: "待接手", check: "接手后跑通" }, { agent: hookAgent })
        assert.equal(calls.length, beforeList + 5); assert.equal(calls[calls.length - 1].toolName, "task_add")
        await toolset.task_claim.execute({ id: "t-2" }, { agent: hookOther })
        assert.equal(calls.length, beforeList + 6); assert.equal(calls[calls.length - 1].toolName, "task_claim"); assert.equal(calls[calls.length - 1].agent, hookOther, "claim 由接手方 agent 触发回调")
        const rReclaim = await toolset.task_claim.execute({ id: "t-2" }, { agent: hookOther })
        assert.ok(rReclaim.includes("task_claim: t-2 已接手"), "再次接手（已归自己）按既有 applyTaskClaim 语义仍成功：" + rReclaim)
        assert.equal(calls.length, beforeList + 7, "第二次自接手成功（r.ok===true，rev+1）⇒ 触发 onCommitted")
        assert.equal(calls[calls.length - 1].toolName, "task_claim")
        assert.equal(calls[calls.length - 1].rev, calls[calls.length - 2].rev + 1, "自接手同样 rev+1")
        await toolset.task_add.execute({ title: "无 cwd", check: "x" }, { agent: { session: { id: "s-nocwd", header: {} } } })
        assert.equal(calls.length, beforeList + 7, "无 cwd 不调用")
        // 真正被拒的 claim：id 不存在（id-missing）与无 session id（owner-required）都不得触发 onCommitted。
        const rClaimMissing = await toolset.task_claim.execute({ id: "t-999" }, { agent: hookOther })
        assert.ok(rClaimMissing.includes("拒写") && rClaimMissing.includes("id-missing"), "不存在的 id 被写门拒：" + rClaimMissing)
        assert.equal(calls.length, beforeList + 7, "被拒的 claim（id-missing）不调用 onCommitted")
        const rClaimNoSid = await toolset.task_claim.execute({ id: "t-2" }, { agent: { session: { header: { cwd: wsA3 } } } })
        assert.ok(rClaimNoSid.includes("拒写") && rClaimNoSid.includes("owner-required"), "无 session id 的 claim 被写门拒：" + rClaimNoSid)
        assert.equal(calls.length, beforeList + 7, "被拒的 claim（owner-required）不调用 onCommitted")
        const throwing = makeTaskTools({ wsOf: () => wsA3, configOf: () => ({}), driftOf: () => null, onCommitted: () => { throw new Error("observer boom") } })
        const rThrow = await throwing.task_add.execute({ title: "回调抛错仍成功", check: "跑通" }, { agent: hookAgent })
        assert.ok(rThrow.includes("已建"), "onCommitted 抛错不影响写结果：" + rThrow)
        assert.equal(readTasksView(wsA3).tasks.some((t) => t.title === "回调抛错仍成功"), true, "写已落盘")
      } finally { rmSync(wsA3, { recursive: true, force: true }) }
    }

    // A3/A0 真实 apply 接线：pre-step 计步、24 步提醒、Timeline 可见性切换/暂停、拒写不清零、成功写清零
    {
      const wsInt = freshWs()
      const prevHomeInt = process.env.DSH_HOME
      const sidInt = "sess-v21-int"
      try {
        mkdirSync(join(wsInt, ".thincoder"), { recursive: true })
        writeFileSync(join(wsInt, ".thincoder", "tasks.json"), JSON.stringify({
          version: 1, rev: 1,
          tasks: [{
            id: "t-1", kind: "work", title: "跨 turn 的未完成项", status: "在做",
            check: "跑通", priority: 0, createdAt: "2026-12-16T00:00:00.000Z",
            owner: sidInt, createdBy: sidInt,
          }],
        }, null, 2) + "\n", "utf8")
        process.env.DSH_HOME = wsInt
        const visible = new Set()
        const toolCalls = []
        const registered = new Map()
        const events = {}
        const capturedInt = []
        let disposeEffect = null
        const agentMain = { session: { id: sidInt, header: { cwd: wsInt } } }
        const toolsSvc = {
          register(t) { registered.set(t.name, t); return () => {} },
          get(name, agent) {
            toolCalls.push({ name, agent, argc: arguments.length })
            return visible.has(name) ? { name } : undefined
          },
          getAll() { throw new Error("getAll must not be called") },
        }
        const fakeCtxInt = {
          on(ev, fn, opts) { (events[ev] ??= []).push({ fn, opts }); return () => {} },
          effect(fn) { const d = fn(); if (typeof d === "function") disposeEffect = d; return () => {} },
          systemPrompt: { section: () => () => {}, context(opts) { capturedInt.push(opts); return () => {} } },
          tools: toolsSvc,
          // n==="agent" 仅作旧无参回退夹具（真实主路径以回调 context.agent 为准）。
          get(n) { return n === "tools" ? toolsSvc : n === "agent" ? agentMain : null },
        }
        applyPlugin(fakeCtxInt, {})
        assert.equal(capturedInt.length, 1, "唯一 context 贡献")
        assert.equal(capturedInt[0].required, true)
        assert.equal(capturedInt[0].interpolate, false)
        const pre = events["agent/pre-step"] || []
        assert.equal(pre.length, 1, "agent/pre-step 监听唯一")
        assert.equal(pre[0].opts?.global, true, "pre-step 必须 {global:true} 传播到实际 agent")
        const stepHandler = pre[0].fn
        const rendered = () => capturedInt[0].text({ agent: agentMain })
        const d0 = rendered()
        assert.ok(d0.includes("[thincoder 任务台账指令]"), "主代理标准模式默认含动作指令")
        assert.ok(d0.includes("开工先 task_list"), "Timeline 不可见 ⇒ 动作指令")
        assert.ok(!d0.includes("[thincoder 任务台账提醒]"), "未计步不提醒")
        // Timeline 可见性只走公开工具表：可见时切分工句；不可见回到动作句。
        visible.add("timeline_tasks")
        const dTl = rendered()
        assert.ok(dTl.includes("不要为每个 Timeline 叶子重复建 task"), "Timeline 可见 ⇒ 切换分工句")
        assert.ok(!dTl.includes("开工先 task_list"), "Timeline 可见不再用无 Timeline 动作句")
        visible.delete("timeline_tasks")
        // pre-step：返回同一 decision、next 只调一次；同 (turn,step) 去重重试。
        const decisionObj = { kind: "enter", marker: {} }
        let nextCalls = 0
        const ret = await stepHandler({ agent: agentMain, turn: 1, step: 1, signal: { aborted: false } }, async () => { nextCalls++; return decisionObj })
        assert.equal(ret, decisionObj, "原样返回同一 decision 对象")
        assert.equal(nextCalls, 1, "next 只调用一次")
        await stepHandler({ agent: agentMain, turn: 1, step: 1, signal: { aborted: false } }, async () => decisionObj)
        // 非 enter / aborted / 子代理不计步。
        await stepHandler({ agent: agentMain, turn: 1, step: 99, signal: { aborted: true } }, async () => decisionObj)
        await stepHandler({ agent: agentMain, turn: 1, step: 98, signal: { aborted: false } }, async () => ({ kind: "skip" }))
        await stepHandler({ agent: { session: { id: "sess-worker-int", header: { cwd: wsInt, origin: "subagent" } } }, turn: 1, step: 97, signal: { aborted: false } }, async () => decisionObj)
        // next() 抛错必须原样传播（await next() 在 try 外）。
        const boom = new Error("downstream boom")
        await assert.rejects(
          () => stepHandler({ agent: agentMain, turn: 1, step: 2, signal: { aborted: false } }, async () => { throw boom }),
          (e) => e === boom, "next 异常必须原样传播")
        // 到此只计了 1 步：再计 22 步 = 23 步不提醒；第 24 步提醒。
        for (let s = 2; s <= 23; s++) await stepHandler({ agent: agentMain, turn: 1, step: s, signal: { aborted: false } }, async () => decisionObj)
        assert.ok(!rendered().includes(reminderText()), "23 步不提醒")
        assert.equal(rendered(), rendered(), "text 多次求值不改变提醒状态（确定性）")
        await stepHandler({ agent: agentMain, turn: 1, step: 24, signal: { aborted: false } }, async () => decisionObj)
        const d24 = rendered()
        assert.ok(d24.includes("\n" + reminderText()), "24 步追加固定提醒段")
        assert.equal(d24.split(reminderText()).length - 1, 1, "提醒只出现一次")
        assert.ok(d24.length <= INJECT_TOTAL_MAX_CHARS_V2_STANDARD, "标准模式提醒后总长 ≤ 派生新上限：" + d24.length)
        // 跨 turn 不清零：下一 turn 继续计数，提醒保持。
        await stepHandler({ agent: agentMain, turn: 2, step: 1, signal: { aborted: false } }, async () => decisionObj)
        assert.ok(rendered().includes(reminderText()), "跨 turn 后提醒仍在（跨 turn 不清零）")
        // Timeline 可见时本插件提醒暂停（保留分工指令）；移除后恢复。
        visible.add("timeline_tasks")
        const dPaused = rendered()
        assert.ok(!dPaused.includes(reminderText()), "Timeline 可见 ⇒ 本插件提醒暂停")
        assert.ok(dPaused.includes("不要为每个 Timeline 叶子重复建 task"), "暂停提醒时仍保留分工指令")
        visible.delete("timeline_tasks")
        assert.ok(rendered().includes(reminderText()), "Timeline 不可见后提醒恢复")
        // Timeline 探测异常按不可见处理 ⇒ 照常提醒，不冒泡。
        const origGet = toolsSvc.get
        toolsSvc.get = function (name, agent) { if (name === "timeline_tasks") throw new Error("tool table down"); return origGet.call(this, name, agent) }
        assert.ok(rendered().includes(reminderText()), "Timeline 探测抛错按不可见 ⇒ 提醒照常")
        toolsSvc.get = origGet
        // 拒写 / task_list 不清零；成功写（r.ok===true → onCommitted）清零。
        const addTool = registered.get("task_add")
        const listTool = registered.get("task_list")
        assert.ok(addTool && listTool, "apply 必须注册 task_add/task_list")
        const rejected = await addTool.execute({ title: "缺 check" }, { agent: agentMain })
        assert.ok(rejected.includes("拒写"), rejected)
        assert.ok(rendered().includes(reminderText()), "拒写不清零提醒")
        await listTool.execute({}, { agent: agentMain })
        assert.ok(rendered().includes(reminderText()), "task_list 成功不清零提醒")
        const wrote = await addTool.execute({ title: "新登记的持久事实", check: "跑通新检查" }, { agent: agentMain })
        assert.ok(wrote.includes("已建"), wrote)
        assert.ok(!rendered().includes(reminderText()), "成功写清零 ⇒ 提醒消失")
        // 无参旧调用兼容 / 显式空上下文 / 子代理 / 无 cwd / 相对 cwd。
        assert.equal(capturedInt[0].text(), rendered(), "无参旧调用兼容")
        assert.equal(capturedInt[0].text({}), "", "text({}) 空串")
        assert.equal(capturedInt[0].text({ agent: { session: { id: "w", header: { cwd: wsInt, origin: "subagent" } } } }), "", "子代理空串")
        assert.equal(capturedInt[0].text({ agent: { session: { id: "nc", header: {} } } }), "", "无 cwd 整条空串")
        assert.equal(capturedInt[0].text({ agent: { session: { id: "rel", header: { cwd: "rel/path" } } } }), "", "相对 cwd 整条空串")
        // 公开工具表探测只允许 tools.get(name, agent)：每次调用第二参 = 当前 agent，且无 getAll。
        assert.ok(toolCalls.length > 0)
        assert.ok(toolCalls.every((c) => c.argc === 2 && c.agent === agentMain), "可见性探测必须带当前 agent 第二参")
        assert.ok(toolCalls.some((c) => c.name === "timeline_tasks"), "确实探测了 timeline_tasks")
        // agent/disposed 清理：重新累积到提醒后触发 disposed ⇒ 提醒消失。
        for (let s = 1; s <= 24; s++) await stepHandler({ agent: agentMain, turn: 3, step: s, signal: { aborted: false } }, async () => decisionObj)
        assert.ok(rendered().includes(reminderText()), "重置后重新累积到 24 步提醒")
        const disposed = events["agent/disposed"] || []
        assert.ok(disposed.length >= 1, "必须注册 agent/disposed 清理")
        disposed[0].fn({ agent: agentMain })
        assert.ok(!rendered().includes(reminderText()), "agent/disposed 清理后提醒消失")
        // 插件销毁清空 taskTrackers：再累积到提醒后调用 effect disposer ⇒ 提醒消失。
        for (let s = 1; s <= 24; s++) await stepHandler({ agent: agentMain, turn: 4, step: s, signal: { aborted: false } }, async () => decisionObj)
        assert.ok(rendered().includes(reminderText()), "前置：销毁前提醒在场")
        assert.equal(typeof disposeEffect, "function", "前置：effect disposer 可调用")
        disposeEffect()
        assert.ok(!rendered().includes(reminderText()), "插件销毁清空 WeakMap ⇒ 提醒消失")
      } finally {
        try { dropSession(sidInt) } catch { /* 清理失败不阻塞 */ }
        if (prevHomeInt === undefined) delete process.env.DSH_HOME
        else process.env.DSH_HOME = prevHomeInt
        rmSync(wsInt, { recursive: true, force: true })
      }
    }


    // A3 提醒接线边界（审计缺口补齐，仍并入本既有顶层 test 块，保持顶层 test 计数不变）：
    // ① A/B 两个主代理 tracker 隔离（互不串累计/清零）；
    // ② ledger.mode=off 下真实驱动 24 步仍不出现提醒；
    // ③ hasOpenTasks 接线层：全完成 ⇒ 不提醒（改盘出现未完成即提醒，自证 stale 已计满）；仅 decision 未完成 ⇒ 仍提醒。
    {
      const makeReminderHarness = (ws, config = {}) => {
        const captured = []
        const events = {}
        const registered = new Map()
        const disposers = []
        const toolsSvc = {
          register(t) { registered.set(t.name, t); return () => {} },
          get() { return undefined },
          getAll() { throw new Error("getAll must not be called") },
        }
        const fakeCtx = {
          on(ev, fn, opts) { (events[ev] ??= []).push({ fn, opts }); return () => {} },
          effect(fn) { const d = fn(); if (typeof d === "function") disposers.push(d); return () => {} },
          systemPrompt: { section: () => () => {}, context(opts) { captured.push(opts); return () => {} } },
          tools: toolsSvc,
          get(n) { return n === "tools" ? toolsSvc : null },
        }
        applyPlugin(fakeCtx, config)
        const step = events["agent/pre-step"]?.[0]?.fn
        assert.equal(captured.length, 1, "边界夹具：唯一 context 贡献")
        assert.equal(typeof step, "function", "边界夹具：agent/pre-step 监听已注册")
        return {
          captured, events, registered, step,
          render: (agent) => captured[0].text({ agent }),
          dispose: () => { for (const d of disposers) { try { d() } catch { /* 清理失败不阻塞 */ } } },
        }
      }
      const driveSteps = async (h, agent, turn, from, to) => {
        const decision = { kind: "enter" }
        for (let s = from; s <= to; s++) {
          const ret = await h.step({ agent, turn, step: s, signal: { aborted: false } }, async () => decision)
          assert.equal(ret, decision, "pre-step 原样返回同一 decision")
        }
      }
      const withReminderHome = async (ws, fn) => {
        const prev = process.env.DSH_HOME
        process.env.DSH_HOME = ws
        try { return await fn() } finally {
          if (prev === undefined) delete process.env.DSH_HOME
          else process.env.DSH_HOME = prev
        }
      }

      // ① A/B 两个主代理 tracker 隔离：A 的累计/清零不得影响 B，反之亦然。
      {
        const wsAB = freshWs()
        const sidA = "sess-v21-boundary-a"
        const sidB = "sess-v21-boundary-b"
        await withReminderHome(wsAB, async () => {
          let h = null
          try {
            seedLedger(wsAB, [task("t-1", { status: "在做", title: "A/B 共享的未完成项", check: "跑共享检查", owner: sidA, createdBy: sidA })], 1)
            h = makeReminderHarness(wsAB)
            const agentA = { session: { id: sidA, header: { cwd: wsAB } } }
            const agentB = { session: { id: sidB, header: { cwd: wsAB } } }
            await driveSteps(h, agentA, 1, 1, 24)
            assert.ok(h.render(agentA).includes(reminderText()), "A 计满 24 步 ⇒ A 提醒")
            assert.ok(!h.render(agentB).includes(reminderText()), "A 的 24 步不得串到 B（B 独立 tracker）")
            await driveSteps(h, agentB, 1, 1, 23)
            assert.ok(!h.render(agentB).includes(reminderText()), "B 自身 23 步不提醒（A 已 24 步不计入 B）")
            await driveSteps(h, agentB, 1, 24, 24)
            assert.ok(h.render(agentB).includes(reminderText()), "B 自身计满 24 步 ⇒ B 提醒")
            const addTool = h.registered.get("task_add")
            assert.ok(addTool, "边界夹具：task_add 已注册")
            const wroteA = await addTool.execute({ title: "A 的持久事实", check: "检查 A" }, { agent: agentA })
            assert.ok(wroteA.includes("已建"), wroteA)
            assert.ok(!h.render(agentA).includes(reminderText()), "A 成功写 ⇒ 只清 A 的 tracker")
            assert.ok(h.render(agentB).includes(reminderText()), "A 清零不得清掉 B 的提醒")
            await driveSteps(h, agentA, 2, 1, 24)
            assert.ok(h.render(agentA).includes(reminderText()), "A 重新计满 24 步 ⇒ A 提醒恢复")
            const wroteB = await addTool.execute({ title: "B 的持久事实", check: "检查 B" }, { agent: agentB })
            assert.ok(wroteB.includes("已建"), wroteB)
            assert.ok(!h.render(agentB).includes(reminderText()), "B 成功写 ⇒ 只清 B 的 tracker")
            assert.ok(h.render(agentA).includes(reminderText()), "B 清零不得清掉 A 的提醒")
          } finally {
            try { h?.dispose() } catch { /* 清理失败不阻塞 */ }
            try { dropSession(sidA) } catch { /* 清理失败不阻塞 */ }
            try { dropSession(sidB) } catch { /* 清理失败不阻塞 */ }
            rmSync(wsAB, { recursive: true, force: true })
          }
        })
      }

      // ② ledger.mode=off：真实驱动 24 步仍不出现提醒（也不出现指令/摘要）。
      {
        const wsOff = freshWs()
        const sidOff = "sess-v21-boundary-off"
        await withReminderHome(wsOff, async () => {
          let h = null
          try {
            seedLedger(wsOff, [task("t-1", { status: "在做", title: "off 下的未完成项", check: "跑 off 检查", owner: sidOff, createdBy: sidOff })], 1)
            h = makeReminderHarness(wsOff, { ledger: { mode: "off" } })
            const agentOff = { session: { id: sidOff, header: { cwd: wsOff } } }
            await driveSteps(h, agentOff, 1, 1, 24)
            const dOff = h.render(agentOff)
            assert.ok(!dOff.includes(reminderText()), "ledger.mode=off 真实驱动 24 步仍不出现提醒")
            assert.ok(!dOff.includes("[thincoder 任务台账提醒]"), "mode=off 不输出提醒段")
            assert.ok(!dOff.includes("[thincoder 任务台账指令]"), "mode=off 不输出常驻指令")
            assert.ok(!dOff.includes("[thincoder 任务台账] rev="), "mode=off 不输出任务摘要")
          } finally {
            try { h?.dispose() } catch { /* 清理失败不阻塞 */ }
            try { dropSession(sidOff) } catch { /* 清理失败不阻塞 */ }
            rmSync(wsOff, { recursive: true, force: true })
          }
        })
      }

      // ③ hasOpenTasks 接线层：全完成 ⇒ 不提醒；同一 tracker 下出现未完成 ⇒ 提醒立即出现（自证 stale=24）。
      {
        const wsDone = freshWs()
        const sidDone = "sess-v21-boundary-done"
        await withReminderHome(wsDone, async () => {
          let h = null
          try {
            seedLedger(wsDone, [task("t-1", { status: "完成", evidence: "跑了 A 看到 B 全绿", title: "全完成夹具", check: "跑通", owner: sidDone, createdBy: sidDone })], 1)
            const viewDone = readTasksView(wsDone)
            assert.equal(viewDone.tasks.length, 1, "夹具自证：恰一条任务")
            assert.equal(viewDone.tasks.every((t) => t.status === "完成"), true, "夹具自证：全部完成")
            h = makeReminderHarness(wsDone)
            const agentDone = { session: { id: sidDone, header: { cwd: wsDone } } }
            await driveSteps(h, agentDone, 1, 1, 24)
            assert.ok(!h.render(agentDone).includes(reminderText()), "hasOpenTasks=false（全部完成）⇒ 计满 24 步也不提醒")
            // 不经过写工具（写成功会清零），直接改盘为未完成；stale 仍为 24 ⇒ 提醒应立即出现，
            // 证明上面的「不提醒」确由 hasOpenTasks=false 抑制，而不是 24 步没计上。
            seedLedger(wsDone, [task("t-1", { status: "在做", title: "全完成夹具改成在做", check: "跑通", owner: sidDone, createdBy: sidDone })], 2)
            assert.ok(h.render(agentDone).includes(reminderText()), "同一 tracker 下出现未完成项 ⇒ 提醒立即出现（自证 stale 已达 24）")
          } finally {
            try { h?.dispose() } catch { /* 清理失败不阻塞 */ }
            try { dropSession(sidDone) } catch { /* 清理失败不阻塞 */ }
            rmSync(wsDone, { recursive: true, force: true })
          }
        })
      }

      // ③ 仅 decision 未完成（其余全完成）：hasOpenTasks 含 decision 行 ⇒ 仍提醒。
      {
        const wsDec = freshWs()
        const sidDec = "sess-v21-boundary-dec"
        await withReminderHome(wsDec, async () => {
          let h = null
          try {
            seedLedger(wsDec, [
              task("t-1", { kind: "decision", status: "待办", title: "唯一未完成的决策项", check: "确认方案", owner: sidDec, createdBy: sidDec }),
              task("t-2", { status: "完成", evidence: "跑了决策外的活", title: "已完成的普通项", check: "跑通", owner: sidDec, createdBy: sidDec }),
            ], 1)
            const viewDec = readTasksView(wsDec)
            assert.equal(viewDec.decisions.length, 1, "夹具自证：恰有一条未完成决策项")
            assert.equal(viewDec.tasks.some((t) => t.status !== "完成" && t.kind === "decision"), true, "夹具自证：未完成项包含 decision")
            assert.equal(viewDec.tasks.some((t) => t.status !== "完成" && t.kind !== "decision"), false, "夹具自证：没有未完成的普通任务")
            h = makeReminderHarness(wsDec)
            const agentDec = { session: { id: sidDec, header: { cwd: wsDec } } }
            await driveSteps(h, agentDec, 1, 1, 23)
            assert.ok(!h.render(agentDec).includes(reminderText()), "仅 decision 未完成：23 步仍不提醒")
            await driveSteps(h, agentDec, 1, 24, 24)
            assert.ok(h.render(agentDec).includes(reminderText()), "仅 decision 未完成 ⇒ hasOpenTasks=true，计满 24 步仍提醒")
          } finally {
            try { h?.dispose() } catch { /* 清理失败不阻塞 */ }
            try { dropSession(sidDec) } catch { /* 清理失败不阻塞 */ }
            rmSync(wsDec, { recursive: true, force: true })
          }
        })
      }
    }
    // B1/B2 lore 可选只读提示：逐工具可见矩阵、固定路径 stat/access、零写、静默降级、工程模式接线
    {
      const wsLore = freshWs()
      const wsNoLore = freshWs()
      const wsDirSpoof = freshWs()
      const wsMapOnly = freshWs()
      const wsWikiOnly = freshWs()
      try {
        mkdirSync(join(wsLore, ".lore", "wiki"), { recursive: true })
        // map 内容故意损坏：探测只 stat 不解析，仍应提示（由 lore 工具自行 notice）。
        writeFileSync(join(wsLore, ".lore", "map.json"), "{ this is not valid json", "utf8")
        writeFileSync(join(wsLore, ".lore", "wiki", ".manifest.json"), "corrupt manifest", "utf8")
        mkdirSync(join(wsMapOnly, ".lore"), { recursive: true })
        writeFileSync(join(wsMapOnly, ".lore", "map.json"), "{}", "utf8")
        mkdirSync(join(wsWikiOnly, ".lore", "wiki"), { recursive: true })
        writeFileSync(join(wsWikiOnly, ".lore", "wiki", ".manifest.json"), "{}", "utf8")
        mkdirSync(join(wsDirSpoof, ".lore", "map.json"), { recursive: true })
        mkdirSync(join(wsDirSpoof, ".lore", "wiki", ".manifest.json"), { recursive: true })
        const agentL = { session: { id: "sess-lore", header: { cwd: wsLore } } }
        const ALL5 = ["lore_map", "lore_context", "lore_impact", "lore_tour", "lore_ask"]
        const recCalls = []
        const makeTools = (set) => ({
          get(name, agent) {
            recCalls.push({ name, agent, argc: arguments.length })
            return set.includes(name) ? { name } : undefined
          },
          getAll() { throw new Error("getAll must not be called") },
        })
        // 全员可见 + 两个产物（含损坏 map/manifest）：只做 stat/access，提示齐全。
        const prAll = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsLore })
        assert.deepEqual(prAll.tools, { map: true, context: true, impact: true, tour: true, ask: true })
        assert.deepEqual(prAll.files, { map: true, wiki: true }, "损坏但仍是可读普通文件 ⇒ stat 判存在")
        assert.equal(prAll.mapAvailable, true); assert.equal(prAll.wikiAvailable, true)
        assert.equal(recCalls.length, 5, "逐项探测 5 个工具")
        assert.deepEqual(recCalls.map((c) => c.name), ["lore_map", "lore_context", "lore_impact", "lore_tour", "lore_ask"])
        assert.ok(recCalls.every((c) => c.argc === 2 && c.agent === agentL), "tools.get 必须收到 (name, 当前 agent)")
        const hintFull = loreHintFor({ tools: makeTools(ALL5), agent: agentL, ws: wsLore })
        assert.ok(hintFull.startsWith("[dsh-lore] 可选只读线索"), "提示开头固定：[dsh-lore] 可选只读线索")
        assert.ok(hintFull.length <= LORE_HINT_MAX_CHARS, "提示长度 ≤ LORE_HINT_MAX_CHARS：" + hintFull.length)
        for (const tok of ["静态导入图初筛", "只覆盖配置源码根", "未提交改动", "测试", "文档", "动态导入", "运行时入口", "缺失或过期", "不替代源码/测试/git 检查"]) {
          assert.ok(hintFull.includes(tok), "限定语义缺 " + tok)
        }
        for (const tok of ["lore_context(module)", "lore_impact(module)", "lore_map", "lore_tour", "lore_ask"]) assert.ok(hintFull.includes(tok), "全可见应提 " + tok)
        for (const tok of ["lore_graph", "lore_page", "lore_glossary"]) assert.ok(!hintFull.includes(tok), "首版有意排除不应出现：" + tok)
        assert.ok(!hintFull.includes(wsLore), "提示不得写绝对工作区路径")
        assert.ok(!/[A-Za-z]:[\\/]/.test(hintFull), "提示不得含盘符绝对路径")
        assert.ok(!hintFull.includes("自动调用"), "提示不得暗示自动调用")
        // 逐工具可见矩阵：每个名字单独可见（两产物都在）⇒ 只提它；被 deny 的名字一律不出现。
        for (const name of ALL5) {
          const r1 = probeLoreAvailability({ tools: makeTools([name]), agent: agentL, ws: wsLore })
          const h1 = buildLoreHint({ tools: r1.tools, mapAvailable: r1.mapAvailable, wikiAvailable: r1.wikiAvailable })
          if (name === "lore_ask") {
            assert.equal(r1.mapAvailable, false); assert.equal(r1.wikiAvailable, true)
            assert.ok(h1.includes("lore_ask"), "仅 ask 可见 + manifest ⇒ wiki 组出现")
          } else {
            assert.equal(r1.mapAvailable, true); assert.equal(r1.wikiAvailable, false)
            assert.ok(h1.includes(name === "lore_context" ? "lore_context(module)" : name === "lore_impact" ? "lore_impact(module)" : name), "单工具可见 ⇒ 对应文案出现")
            assert.ok(!h1.includes("lore_ask"), "ask 不可见或 wiki 不可用 ⇒ 不出现 lore_ask")
          }
          for (const other of ALL5) if (other !== name) assert.ok(!h1.includes(other), name + " 单可见时不可见工具名不得出现：" + other)
        }
        // 只可见 lore_map 但两个文件都在？mapAvailable 由 map 文件决定；wiki 组需要 ask，故只有地图组。
        // 文件缺失完全静默（有工具无产物）。
        const pNoFiles = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsNoLore })
        assert.deepEqual(pNoFiles.files, { map: false, wiki: false })
        assert.equal(pNoFiles.mapAvailable, false); assert.equal(pNoFiles.wikiAvailable, false)
        assert.equal(loreHintFor({ tools: makeTools(ALL5), agent: agentL, ws: wsNoLore }), "", "无 .lore 产物 ⇒ 静默")
        assert.equal(loreHintFor({ tools: null, agent: agentL, ws: wsLore }), "", "无工具服务 ⇒ 静默")
        // 仅地图文件 / 仅 wiki manifest：两组独立。
        const pMapOnly = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsMapOnly })
        assert.equal(pMapOnly.files.map, true); assert.equal(pMapOnly.files.wiki, false); assert.equal(pMapOnly.wikiAvailable, false)
        const hMapOnly = buildLoreHint({ tools: pMapOnly.tools, mapAvailable: pMapOnly.mapAvailable, wikiAvailable: pMapOnly.wikiAvailable })
        assert.ok(hMapOnly.includes("lore_map") && !hMapOnly.includes("lore_ask"), "只有 map.json ⇒ 只有地图组，不提 ask")
        const pWikiOnly = probeLoreAvailability({ tools: makeTools(["lore_map", "lore_ask"]), agent: agentL, ws: wsWikiOnly })
        assert.equal(pWikiOnly.mapAvailable, false); assert.equal(pWikiOnly.wikiAvailable, true)
        const hWikiOnly = buildLoreHint({ tools: pWikiOnly.tools, mapAvailable: pWikiOnly.mapAvailable, wikiAvailable: pWikiOnly.wikiAvailable })
        assert.ok(hWikiOnly.includes("lore_ask"), "只有 manifest + ask 可见 ⇒ wiki 组独立出现")
        assert.ok(!hWikiOnly.includes("lore_map"), "无 map.json ⇒ 即使 lore_map 可见也不提地图工具")
        // 有工具但全是非 lore（PTC root 只暴露 run_code）⇒ 静默，且不绕过作用域。
        const ptcTools = { get(name, agent) { return name === "run_code" ? { name } : undefined }, getAll() { throw new Error("no getAll") } }
        const pPtc = probeLoreAvailability({ tools: ptcTools, agent: agentL, ws: wsLore })
        assert.equal(pPtc.mapAvailable, false); assert.equal(pPtc.wikiAvailable, false)
        assert.equal(loreHintFor({ tools: ptcTools, agent: agentL, ws: wsLore }), "", "PTC root 只暴露 run_code ⇒ 静默")
        // tools.get 抛错：逐项 false、不冒泡；某个工具抛错只影响该工具可见性。
        const throwingTools = { get() { throw new Error("tool table down") }, getAll() { throw new Error("no getAll") } }
        const pThrow = probeLoreAvailability({ tools: throwingTools, agent: agentL, ws: wsLore })
        assert.deepEqual(pThrow.tools, { map: false, context: false, impact: false, tour: false, ask: false })
        assert.equal(pThrow.mapAvailable, false); assert.equal(pThrow.wikiAvailable, false)
        assert.doesNotThrow(() => loreHintFor({ tools: throwingTools, agent: agentL, ws: wsLore }))
        assert.equal(loreHintFor({ tools: throwingTools, agent: agentL, ws: wsLore }), "", "全部探测抛错 ⇒ 静默")
        const partialThrow = { get(name, agent) { if (name === "lore_map") throw new Error("deny map"); return name === "lore_context" ? { name } : undefined }, getAll() { throw new Error("no getAll") } }
        const pPartial = probeLoreAvailability({ tools: partialThrow, agent: agentL, ws: wsLore })
        assert.equal(pPartial.tools.map, false); assert.equal(pPartial.tools.context, true)
        const hPartial = buildLoreHint({ tools: pPartial.tools, mapAvailable: pPartial.mapAvailable, wikiAvailable: pPartial.wikiAvailable })
        assert.ok(hPartial.includes("lore_context(module)") && !hPartial.includes("lore_map"), "单工具抛错按不可见，不连坐其他工具")
        // 无 agent：不调用 tools.get（没有作用域就静默）。
        const noAgentCalls = []
        const spyTools = { get() { noAgentCalls.push(arguments.length); return { name: "x" } }, getAll() { throw new Error("no getAll") } }
        const pNoAgent = probeLoreAvailability({ tools: spyTools, agent: null, ws: wsLore })
        assert.equal(noAgentCalls.length, 0, "无 agent 不得调用无作用域 get")
        assert.equal(pNoAgent.mapAvailable, false); assert.equal(pNoAgent.wikiAvailable, false)
        assert.equal(loreHintFor({ tools: spyTools, agent: null, ws: wsLore }), "")
        // cwd 缺失 / 相对 / 非字符串：不 stat/access、不回退 process.cwd；即使注入 stat 也不得被调用。
        let statCalls = 0
        const countingStat = () => { statCalls++; return { isFile: () => true } }
        for (const badWs of [undefined, null, "", "relative/path", 42]) {
          const pBadWs = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: badWs, statFile: countingStat, canRead: () => true })
          assert.equal(pBadWs.mapAvailable, false); assert.equal(pBadWs.wikiAvailable, false, "无效 ws 必须不可用")
        }
        assert.equal(statCalls, 0, "无效 cwd 不得触碰文件系统")
        assert.equal(loreHintFor({ tools: makeTools(ALL5), agent: agentL, ws: "relative/path" }), "", "相对 cwd ⇒ 静默")
        // 目录冒充文件 / 不可读 / stat 抛错：按不存在处理。
        const pDir = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsDirSpoof })
        assert.deepEqual(pDir.files, { map: false, wiki: false }, "目录冒充 map.json/.manifest.json 不得算文件")
        assert.equal(loreHintFor({ tools: makeTools(ALL5), agent: agentL, ws: wsDirSpoof }), "")
        const pUnreadable = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsLore, canRead: () => false })
        assert.deepEqual(pUnreadable.files, { map: false, wiki: false }, "不可读 ⇒ 视作不存在")
        const pCanReadThrow = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsLore, canRead: () => { throw new Error("EACCES") } })
        assert.deepEqual(pCanReadThrow.files, { map: false, wiki: false })
        const pStatThrow = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsLore, statFile: () => { throw new Error("ENOENT") } })
        assert.deepEqual(pStatThrow.files, { map: false, wiki: false }, "stat 抛错 ⇒ 静默不可用")
        // 只查两个固定路径（不向上、不 registry/loreRoot）。
        const seenPaths = []
        const pPaths = probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsLore, statFile: (p) => { seenPaths.push(p); return { isFile: () => true, isDirectory: () => false } }, canRead: () => true })
        assert.deepEqual(seenPaths, [join(wsLore, ".lore", "map.json"), join(wsLore, ".lore", "wiki", ".manifest.json")], "只检查 cwd 根下两个固定路径")
        assert.equal(pPaths.mapAvailable, true)
        // buildLoreHint 纯函数：支持 probe 短键形状与完整名形状；组独立；不调 tools/fs。
        const pureTools = { map: true, context: true, impact: true, tour: true, ask: true }
        assert.equal(buildLoreHint({ tools: pureTools, mapAvailable: false, wikiAvailable: false }), "", "无可用组 ⇒ 空串")
        assert.equal(buildLoreHint({ tools: { map: true, context: true, impact: true, tour: true, ask: true }, mapAvailable: true, wikiAvailable: false }).includes("lore_ask"), false, "wikiAvailable=false ⇒ 不提 ask")
        assert.equal(buildLoreHint({ tools: { ask: true }, mapAvailable: false, wikiAvailable: true }).includes("lore_map"), false, "mapAvailable=false ⇒ 不提地图工具")
        const fullNameShape = buildLoreHint({ tools: { lore_map: true, lore_context: false, lore_impact: false, lore_tour: false, lore_ask: true }, mapAvailable: true, wikiAvailable: true })
        assert.ok(fullNameShape.includes("lore_map") && fullNameShape.includes("lore_ask"), "兼容完整工具名形状")
        assert.ok(!fullNameShape.includes("lore_context") && !fullNameShape.includes("lore_tour") && !fullNameShape.includes("lore_impact"))
        // 探测零写：.lore 文件 hash 与 mtime 前后不变；目录条目不变。
        const mapPath = join(wsLore, ".lore", "map.json")
        const wikiPath = join(wsLore, ".lore", "wiki", ".manifest.json")
        const hashOf = (p) => createHash("sha256").update(readFileSync(p)).digest("hex")
        const beforeProbe = { mapSha: hashOf(mapPath), mapMtime: statSync(mapPath).mtimeMs, wikiSha: hashOf(wikiPath), wikiMtime: statSync(wikiPath).mtimeMs, entries: readdirSync(join(wsLore, ".lore")).sort() }
        for (let i = 0; i < 3; i++) {
          probeLoreAvailability({ tools: makeTools(ALL5), agent: agentL, ws: wsLore })
          loreHintFor({ tools: makeTools(ALL5), agent: agentL, ws: wsLore })
        }
        const afterProbe = { mapSha: hashOf(mapPath), mapMtime: statSync(mapPath).mtimeMs, wikiSha: hashOf(wikiPath), wikiMtime: statSync(wikiPath).mtimeMs, entries: readdirSync(join(wsLore, ".lore")).sort() }
        assert.deepEqual(afterProbe, beforeProbe, "探测零写：.lore 文件 hash/mtime 与目录条目前后完全一致")
      } finally {
        for (const d of [wsLore, wsNoLore, wsDirSpoof, wsMapOnly, wsWikiOnly]) rmSync(d, { recursive: true, force: true })
      }
    }

    // B2 工程模式主代理唯一 context 接线：普通模式/子代理/无 agent 不出现；ledger.mode=off 仍提示；PTC 静默；无产物静默
    {
      const wsB2 = freshWs()
      const prevHomeB2 = process.env.DSH_HOME
      const sidB2 = "sess-v21-lore"
      try {
        mkdirSync(join(wsB2, ".lore", "wiki"), { recursive: true })
        writeFileSync(join(wsB2, ".lore", "map.json"), "{}", "utf8")
        writeFileSync(join(wsB2, ".lore", "wiki", ".manifest.json"), "{}", "utf8")
        process.env.DSH_HOME = wsB2
        const agentB2 = { session: { id: sidB2, header: { cwd: wsB2 } } }
        const visible = new Set(["lore_map", "lore_ask"])
        const callsB2 = []
        const capturedB2 = []
        const toolsB2 = {
          register: () => () => {},
          get(name, agent) { callsB2.push({ name, agent, argc: arguments.length }); return visible.has(name) ? { name } : undefined },
          getAll() { throw new Error("getAll must not be called") },
        }
        const fakeB2 = {
          on: () => () => {},
          effect: (fn) => { fn(); return () => {} },
          systemPrompt: { section: () => () => {}, context(opts) { capturedB2.push(opts); return () => {} } },
          tools: toolsB2,
          get(n) { return n === "tools" ? toolsB2 : null },
        }
        applyPlugin(fakeB2, {})
        const renderB2 = () => capturedB2[0].text({ agent: agentB2 })
        // 普通模式（engineering=false）：即使工具可见 + 产物存在也不出现 lore 字样。
        const normal = renderB2()
        assert.ok(!normal.includes("dsh-lore"), "普通模式不得出现 lore 提示")
        assert.ok(!normal.includes("可选只读线索"))
        // 切工程模式：出现 lore 提示（只提实际可见的 lore_map/lore_ask），长度与限定齐全。
        sessionState(sidB2).engineering = true
        const eng = renderB2()
        assert.ok(eng.includes("[dsh-lore] 可选只读线索"), "工程模式主代理 + 可见工具 + 产物 ⇒ 出现 lore 提示：\n" + eng)
        assert.ok(eng.includes("lore_map") && eng.includes("lore_ask"), "只提实际可见工具")
        assert.ok(!eng.includes("lore_context") && !eng.includes("lore_impact") && !eng.includes("lore_tour"), "被 deny 的 lore 工具不得出现")
        assert.ok(eng.includes("[thincoder 任务台账指令]"), "工程模式仍含常驻台账指令")
        assert.ok(eng.length <= INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING, "工程模式含 lore 总长 ≤ 派生新上限：" + eng.length)
        assert.ok(eng.includes("静态导入图初筛") && eng.includes("不替代源码/测试/git 检查"), "lore 限定语义随段出现")
        // 子代理 / 无 agent ⇒ 空串（不含 lore）。
        assert.equal(capturedB2[0].text({ agent: { session: { id: "sess-worker-lore", header: { cwd: wsB2, origin: "subagent" } } } }), "", "子代理不出现 lore/台账注入")
        assert.equal(capturedB2[0].text({}), "", "无 agent 不出现")
        // PTC root：工具表只可见 run_code ⇒ 静默。
        visible.clear(); visible.add("run_code")
        const ptc = renderB2()
        assert.ok(!ptc.includes("dsh-lore"), "PTC root 只暴露 run_code ⇒ 静默")
        // 恢复工具可见但删除产物 ⇒ 静默（不缓存真假判据）。
        visible.add("lore_map"); visible.add("lore_ask")
        rmSync(join(wsB2, ".lore", "map.json"))
        rmSync(join(wsB2, ".lore", "wiki", ".manifest.json"))
        assert.ok(!renderB2().includes("dsh-lore"), "产物缺失后下一次求值即静默")
        // ledger.mode=off 不关闭 lore（与个人台账开关独立），但台账摘要/指令/提醒不出现。
        writeFileSync(join(wsB2, ".lore", "map.json"), "{}", "utf8")
        mkdirSync(join(wsB2, ".lore", "wiki"), { recursive: true })
        writeFileSync(join(wsB2, ".lore", "wiki", ".manifest.json"), "{}", "utf8")
        const capturedOff = []
        const fakeOff = {
          on: () => () => {},
          effect: (fn) => { fn(); return () => {} },
          systemPrompt: { section: () => () => {}, context(opts) { capturedOff.push(opts); return () => {} } },
          tools: toolsB2,
          get(n) { return n === "tools" ? toolsB2 : null },
        }
        applyPlugin(fakeOff, { ledger: { mode: "off" } })
        const offEng = capturedOff[0].text({ agent: agentB2 })
        assert.ok(offEng.includes("[dsh-lore] 可选只读线索"), "ledger.mode=off + 工程模式 ⇒ lore 提示仍在：\n" + offEng)
        assert.ok(!offEng.includes("[thincoder 任务台账指令]"), "mode=off ⇒ 不输出常驻台账指令")
        assert.ok(!offEng.includes("[thincoder 任务台账] rev="), "mode=off ⇒ 不输出任务摘要")
        assert.ok(!offEng.includes("[thincoder 任务台账提醒]"), "mode=off ⇒ 不输出提醒")
        // 工具表查询第二参始终是当前 agent，且未调用 getAll。
        assert.ok(callsB2.length > 0 && callsB2.every((c) => c.argc === 2 && c.agent === agentB2), "lore/timeline 探测必须带当前 agent")
      } finally {
        try { dropSession(sidB2) } catch { /* 清理失败不阻塞 */ }
        if (prevHomeB2 === undefined) delete process.env.DSH_HOME
        else process.env.DSH_HOME = prevHomeB2
        rmSync(wsB2, { recursive: true, force: true })
      }
    }
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})
// 变异自证：在 `/task_done` 的 handler 里自己先判 `evidence === ""` 并直接返回 error ⇒ ① 的
// `evidence-required` 断言红（拒绝码变成命令层自造的，写门的凭据门被绕过）；让命令层直接写盘
// （绕过 applyTaskTransition）⇒ ① 的 sha256 与状态两条同时红。

// ═══════════════ v3 工作台账（schema version 2 / 产品 v3）═══════════════

test("v3-1（FR-1）: v1 读取不改写、首次成功写升 schema v2 保留旧字段；goal 门与归档拒绝零写入", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [task("t-7", { owner: "s-old", createdBy: "s-old", createdAt: "2026-11-01T00:00:00.000Z" })], 3)
    const rawBefore = readFileSync(resolveTasksPath(ws), "utf8")
    const v1 = readTasksView(ws)
    assert.equal(v1.version, 1)
    assert.deepEqual(v1.goals, [])
    assert.deepEqual(v1.events, [])
    assert.equal(v1.tasks[0].goalId, null)
    assert.equal(v1.tasks[0].weight, 1)
    assert.deepEqual(v1.tasks[0].progress, { done: 0, total: 1 })
    assert.equal(readFileSync(resolveTasksPath(ws), "utf8"), rawBefore, "读 v1 不得改写文件")
    assert.equal(LEDGER_SCHEMA_VERSION, 2, "产品 v3 落盘 schema version = 2，绝不写 3")

    const beforeRev = v1.rev
    const g = applyGoalCreate(ws, { title: "工作台账 v3", description: "目标工作台", source: "user", sessionId: "u-1", expectedRev: beforeRev, now: "2026-12-17T01:00:00.000Z" })
    assert.equal(g.ok, true, JSON.stringify(g))
    assert.equal(g.id, "g-1")
    const disk = JSON.parse(readFileSync(resolveTasksPath(ws), "utf8"))
    assert.equal(disk.version, 2, "首次成功写升级为 version 2")
    assert.equal(disk.rev, beforeRev + 1)
    assert.equal(disk.tasks[0].id, "t-7")
    assert.equal(disk.tasks[0].owner, "s-old", "旧字段保留")
    assert.equal(disk.tasks[0].createdAt, "2026-11-01T00:00:00.000Z")
    assert.equal(disk.tasks[0].goalId, null)
    assert.deepEqual(disk.events.map((e) => e.type), ["goal_created"])
    assert.equal(disk.goals[0].status, "进行中")
    assert.equal(disk.goals[0].source, "user")

    // 目标状态：完成→归档需无未完成任务
    const t = applyTaskCreate(ws, { kind: "work", title: "子任务", check: "跑通", goalId: "g-1", expectedRev: disk.rev, sessionId: "u-1", now: "2026-12-17T01:01:00.000Z" })
    assert.equal(t.ok, true, JSON.stringify(t))
    const t2 = applyTaskCreate(ws, { kind: "work", title: "第二项", check: "跑通", goalId: "g-1", expectedRev: t.rev, sessionId: "u-1", now: "2026-12-17T01:01:30.000Z" })
    assert.equal(t2.ok, true)
    const sha = tasksFileSha256(ws)
    const openRev = readTasksView(ws).rev
    const arch = await withZeroWrite(ws, () => applyGoalUpdate(ws, { id: "g-1", patch: { status: "已归档" }, expectedRev: openRev }))
    assertRejectCode(arch, "goal-has-open-tasks")
    assert.equal(readTasksView(ws).rev, openRev, "拒绝不增 rev、不增事件")
    assert.equal(tasksFileSha256(ws), sha)

    // 非法目标字段/不存在目标/坏状态全部拒绝且零写
    assertRejectCode(await withZeroWrite(ws, () => applyGoalCreate(ws, { title: "   ", expectedRev: openRev })), "title-required")
    assertRejectCode(await withZeroWrite(ws, () => applyGoalCreate(ws, { title: "x", status: "乱写", expectedRev: openRev })), "goal-invalid")
    assertRejectCode(await withZeroWrite(ws, () => applyGoalUpdate(ws, { id: "g-404", patch: { title: "x" }, expectedRev: openRev })), "goal-missing")
    assertRejectCode(await withZeroWrite(ws, () => applyGoalUpdate(ws, { id: "g-1", patch: { status: "不存在" }, expectedRev: openRev })), "goal-invalid")
    const patchNote = await withZeroWrite(ws, () => applyGoalUpdate(ws, { id: "g-1", patch: { note: "放错层" }, expectedRev: openRev }))
    assertRejectCode(patchNote, "field-not-updatable")
    assert.ok(patchNote.reason.includes("顶层 note"), "patch.note 必须明确指路顶层 note：" + patchNote.reason)
    assertRejectCode(await withZeroWrite(ws, () => applyTaskCreate(ws, { kind: "work", title: "x", check: "y", goalId: "g-404", expectedRev: openRev })), "goal-missing")

    // 完成全部任务后可归档；goal_update 改名与说明
    const tA = applyTaskTransition(ws, { id: "t-8", to: "已接手", expectedRev: openRev, now: "2026-12-17T01:02:00.000Z" })
    let rev = tA.rev
    assert.equal(applyTaskTransition(ws, { id: "t-8", to: "在做", expectedRev: rev, now: "2026-12-17T01:02:01.000Z" }).ok, true)
    rev = readTasksView(ws).rev
    const done = applyTaskTransition(ws, { id: "t-8", to: "完成", evidence: "跑了 A 看到 B", expectedRev: rev, now: "2026-12-17T01:03:00.000Z" })
    assert.equal(done.ok, true, JSON.stringify(done))
    rev = done.rev
    assert.equal(applyTaskTransition(ws, { id: "t-9", to: "已接手", expectedRev: rev, now: "2026-12-17T01:03:01.000Z" }).ok, true)
    rev = readTasksView(ws).rev
    assert.equal(applyTaskTransition(ws, { id: "t-9", to: "在做", expectedRev: rev, now: "2026-12-17T01:03:02.000Z" }).ok, true)
    rev = readTasksView(ws).rev
    assert.equal(applyTaskTransition(ws, { id: "t-9", to: "完成", evidence: "跑了 C 看到 D", expectedRev: rev, now: "2026-12-17T01:04:00.000Z" }).ok, true)
    rev = readTasksView(ws).rev
    const upd = applyGoalUpdate(ws, { id: "g-1", patch: { title: "改名后的目标", description: "说明", status: "已完成" }, note: "收口", expectedRev: rev, now: "2026-12-17T01:05:00.000Z" })
    assert.equal(upd.ok, true, JSON.stringify(upd))
    assert.equal(upd.status, "已完成")
    const gv = readTasksView(ws, { now: "2026-12-17T01:06:00.000Z" }).goals[0]
    assert.equal(gv.title, "改名后的目标")
    assert.equal(gv.description, "说明")
    assert.equal(gv.progress.percent, 100, "全部完成 ⇒ 100%")
    assert.equal(gv.progress.doneTasks, 2)
    assert.equal(gv.progress.totalTasks, 2)
    // D-08：同 title/description/status 且无 note 的 goal_update 是 no-op ⇒ 拒绝、零写入、rev/事件不变
    {
      const cur = readTasksView(ws)
      const shaNoop = tasksFileSha256(ws)
      const noop = await withZeroWrite(ws, () => applyGoalUpdate(ws, { id: "g-1", patch: { title: cur.goals[0].title, description: cur.goals[0].description, status: cur.goals[0].status }, expectedRev: cur.rev }))
      assertRejectCode(noop, "no-fields")
      assert.equal(readTasksView(ws).rev, cur.rev, "no-op 拒绝不增 rev")
      assert.equal(readTasksView(ws).events.length, cur.events.length, "no-op 拒绝不追事件")
      assert.equal(tasksFileSha256(ws), shaNoop)
    }
    const arch2 = applyGoalUpdate(ws, { id: "g-1", patch: { status: "已归档" }, expectedRev: readTasksView(ws).rev, now: "2026-12-17T01:07:00.000Z" })
    assert.equal(arch2.ok, true, JSON.stringify(arch2))
    const all = readTasksView(ws)
    assert.equal(all.goals[0].status, "已归档")
    assert.equal(all.goals[0].archivedAt, "2026-12-17T01:07:00.000Z")
    const types = new Set(all.events.map((e) => e.type))
    for (const tpe of ["goal_created", "task_created", "task_status_changed", "work_started", "work_stopped", "goal_updated", "goal_status_changed"]) assert.ok(types.has(tpe), "缺少事件类型 " + tpe)
    for (const ev of all.events) assert.ok(EVENT_TYPES.includes(ev.type), "事件类型必须在闭集内")
    const ids = all.events.map((e) => Number(e.id.slice(3)))
    assert.deepEqual(ids, ids.slice().sort((a, b) => a - b), "事件 id 单调")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("v3-2（FR-1/D2）: 进度加权递归汇总、99% 封顶、完成 100%、空目标 null、坏环读面不栈溢出", () => {
  assert.equal(leafRatio({ status: "完成", progress: { done: 1, total: 5 } }), 1)
  assert.equal(leafRatio({ status: "在做", progress: { done: 3, total: 5 } }), 0.6)
  assert.equal(leafRatio({ status: "待办" }), 0, "旧任务缺省 0")
  assert.equal(leafRatio(null), 0, "缺失不抛")
  assert.equal(leafRatio({ status: "在做", progress: { done: 9, total: 5 } }), 1, "越界比例钳制")
  assert.equal(leafRatio({ status: "在做", progress: { done: 1, total: 0 } }), 0, "非法分母 ⇒ 0")

  const tasks = [
    { id: "t-1", goalId: "g-1", parentId: null, status: "在做", weight: 1, progress: { done: 0, total: 1 } },
    { id: "t-2", goalId: "g-1", parentId: "t-1", status: "在做", weight: 3, progress: { done: 2, total: 4 } },
    { id: "t-3", goalId: "g-1", parentId: "t-1", status: "待办", weight: 1, progress: { done: 4, total: 5 } },
    { id: "t-4", goalId: "g-1", parentId: null, status: "在做", weight: 2, progress: { done: 1, total: 2 } },
  ]
  const p1 = rollupTaskProgress("t-1", tasks)
  assert.equal(p1.hasChildren, true)
  assert.equal(p1.invalid, false)
  assert.equal(p1.ratio, (3 * 0.5 + 1 * 0.8) / 4, "子任务按权重加权")
  assert.equal(p1.percent, Math.round(p1.ratio * 100))
  assert.equal(p1.percent < 100, true)
  const g1 = rollupGoalProgress("g-1", tasks)
  const expectedRatio = (1 * p1.ratio + 2 * 0.5) / 3
  assert.equal(g1.percent, Math.round(expectedRatio * 100), "目标按根任务权重加权")
  assert.equal(g1.totalTasks, 4)
  assert.equal(g1.doneTasks, 0)
  assert.equal(rollupGoalProgress("g-empty", tasks).percent, null, "空目标 null 而非 0/100")
  assert.equal(rollupGoalProgress("g-missing", []).percent, null)

  // 非完成封顶 99：叶子 done=total 但未完成
  const cap = rollupTaskProgress("t-3", [{ id: "t-3", goalId: "g-1", parentId: null, status: "在做", progress: { done: 5, total: 5 } }])
  assert.equal(cap.ratio, 1)
  assert.equal(cap.percent, 99, "非完成项最高 99%")
  const done = rollupTaskProgress("t-6", [{ id: "t-6", goalId: "g-1", parentId: null, status: "完成", progress: { done: 2, total: 5 } }])
  assert.equal(done.percent, 100, "完成态强制 100%")
  const doneParent = rollupTaskProgress("t-1", [
    { id: "t-1", goalId: "g-1", parentId: null, status: "在做", weight: 1 },
    { id: "t-2", goalId: "g-1", parentId: "t-1", status: "完成", weight: 1, progress: { done: 1, total: 1 } },
  ])
  assert.equal(doneParent.percent, 100, "全部子任务完成 ⇒ 父项 100%")

  // —— 确定性种子随机性质测试（设计 §7：比例界 [0,1] / 全部完成 ⇔ 100 / 权重同乘常数不变）——
  const mulberry32 = (seed) => {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6D2B79F5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const completedByTree = (id, list, seen = new Set()) => {
    if (seen.has(id)) return false
    const t = list.find((x) => x.id === id)
    if (!t) return false
    if (t.status === "完成") return true
    const nextSeen = new Set(seen); nextSeen.add(id)
    const kids = list.filter((x) => x.parentId === id)
    return kids.length > 0 && kids.every((c) => completedByTree(c.id, list, nextSeen))
  }
  let propertySnapshots = 0
  for (let iter = 0; iter < 80; iter++) {
    const rand = mulberry32(0xC0FFEE + iter) // 固定种子：每次运行逐字节同一批快照
    const n = 1 + Math.floor(rand() * 9)
    const gen = []
    for (let i = 0; i < n; i++) {
      const id = "t-" + (i + 1)
      const parentId = i > 0 && rand() < 0.6 ? "t-" + (1 + Math.floor(rand() * i)) : null
      const total = 1 + Math.floor(rand() * 6)
      const done = Math.floor(rand() * (total + 1))
      const status = rand() < 0.25 ? "完成" : ["待办", "已接手", "在做"][Math.floor(rand() * 3)]
      const weight = [0.5, 1, 1.5, 2, 3, 4.25, 7][Math.floor(rand() * 7)]
      gen.push({ id, goalId: "g-prop", parentId, status, weight, progress: { done, total } })
    }
    const g = rollupGoalProgress("g-prop", gen)
    assert.equal(g.invalid, false)
    assert.equal(g.hasTasks, true)
    assert.ok(Number.isFinite(g.ratio) && g.ratio >= 0 && g.ratio <= 1, "快照 " + iter + " ratio 必须在 [0,1]，实测 " + g.ratio)
    const roots = gen.filter((t) => !t.parentId)
    const allCompleted = roots.every((t) => completedByTree(t.id, gen))
    assert.equal(g.percent === 100, allCompleted, "快照 " + iter + "：全部完成 ⇔ 100")
    assert.equal(g.completed, allCompleted)
    if (allCompleted) assert.equal(g.ratio, 1)
    else {
      assert.ok(g.percent <= 99, "未全部完成不得显示 100")
      assert.equal(g.percent, Math.min(99, Math.round(g.ratio * 100)))
    }
    // 阳性对照：全部标完成 ⇒ 必为 100
    const forced = gen.map((t) => ({ ...t, status: "完成" }))
    const gf = rollupGoalProgress("g-prop", forced)
    assert.equal(gf.ratio, 1)
    assert.equal(gf.percent, 100)
    assert.equal(gf.completed, true)
    // 权重缩放不变性：所有根/子任务权重同乘正常数 ⇒ ratio 与 percent 不变
    for (const c of [0.5, 2, 3.7, 10]) {
      const scaled = gen.map((t) => ({ ...t, weight: t.weight * c }))
      const gs = rollupGoalProgress("g-prop", scaled)
      assert.ok(Math.abs(gs.ratio - g.ratio) < 1e-12, "快照 " + iter + " 权重缩放 " + c + " 后 ratio 不变")
      assert.equal(gs.percent, g.percent)
      assert.equal(gs.completed, g.completed)
    }
    propertySnapshots += 1
  }
  assert.equal(propertySnapshots, 80, "确定性种子快照数固定 = 80")

  // 读面环守卫：自环 / 两节点环 / 深度超 64 ⇒ invalid:true 且绝不抛
  const selfLoop = [{ id: "t-1", goalId: "g-1", parentId: "t-1", status: "在做", progress: { done: 1, total: 2 } }]
  const rSelf = rollupTaskProgress("t-1", selfLoop)
  assert.equal(rSelf.invalid, true)
  assert.equal(rSelf.percent, 0)
  const pair = [
    { id: "t-1", goalId: "g-1", parentId: "t-2", status: "在做" },
    { id: "t-2", goalId: "g-1", parentId: "t-1", status: "在做" },
  ]
  assert.equal(rollupTaskProgress("t-1", pair).invalid, true)
  assert.equal(rollupGoalProgress("g-1", pair).percent, null, "全是环内节点 ⇒ 没有根，不伪造进度")
  const deep = []
  for (let i = 0; i < 70; i++) deep.push({ id: "t-" + i, goalId: "g-1", parentId: i === 0 ? null : "t-" + (i - 1), status: "在做", weight: 1 })
  assert.equal(rollupGoalProgress("g-1", deep.map((t, i) => ({ ...t, parentId: i === 0 ? null : t.parentId }))).invalid, true, "根下深度超 64 ⇒ 目标 invalid")
  const rDeep = rollupTaskProgress("t-0", deep)
  assert.equal(rDeep.invalid, true, "深度 >64 ⇒ invalid")
  assert.equal(typeof rDeep.percent, "number")

  // 损坏盘面（手改 v2 JSON）读面不崩、环处 invalid
  const ws = freshWs()
  try {
    const badTasks = []
    for (let i = 0; i < 67; i++) badTasks.push({ id: "t-" + i, kind: "work", title: "深链" + i, status: "在做", check: "x", goalId: "g-1", parentId: i === 0 ? null : "t-" + (i - 1) })
    const raw = { version: 2, rev: 1, goals: [{ id: "g-1", title: "坏目标", status: "进行中", source: "user" }], tasks: badTasks, events: [] }
    seedRaw(ws, JSON.stringify(raw))
    let v = null
    assert.doesNotThrow(() => { v = readTasksView(ws) })
    assert.equal(v.malformed, false)
    assert.equal(v.tasks[0].invalid, true)
    assert.equal(v.tasks[0].percent, 0)
    assert.equal(v.goals[0].progress.percent, 0)
    assert.equal(v.goals[0].progress.invalid, true)
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("v3-3（FR-1/D4）: 双时钟事件折叠、自动开停段、显式暂停继续、重开保留、拒绝零写零事件", async () => {
  const ws = freshWs()
  try {
    const t0 = "2026-12-17T01:00:00.000Z"
    const c = applyTaskCreate(ws, { kind: "work", title: "双时钟", check: "计时正确", expectedRev: 0, sessionId: "s-1", now: t0 })
    assert.equal(c.ok, true)
    let rev = c.rev
    let r = applyTaskTransition(ws, { id: "t-1", to: "已接手", expectedRev: rev, now: "2026-12-17T01:05:00.000Z" })
    assert.equal(r.ok, true); rev = r.rev
    // 进入在做 ⇒ startedAt + work_started（同一次写，先 work_started 后 status）
    r = applyTaskTransition(ws, { id: "t-1", to: "在做", expectedRev: rev, now: "2026-12-17T01:10:00.000Z" })
    assert.equal(r.ok, true, JSON.stringify(r)); rev = r.rev
    let v = readTasksView(ws, { now: "2026-12-17T01:20:00.000Z" })
    assert.equal(v.tasks[0].startedAt, "2026-12-17T01:10:00.000Z")
    assert.equal(v.tasks[0].workOpen, true)
    assert.equal(v.tasks[0].effectiveMs, 10 * 60000, "有效工时实时增长（打开段）")
    assert.equal(v.tasks[0].wallMs, 10 * 60000, "挂钟从首次开始算")
    const endTypes = v.events.slice(-2).map((e) => e.type)
    assert.deepEqual(endTypes, ["work_started", "task_status_changed"], "自动进入在做：先开段后状态事件")
    const ws0 = v.events.find((e) => e.type === "work_started")
    assert.ok(ws0.workId && ws0.taskId === "t-1" && ws0.at === "2026-12-17T01:10:00.000Z")

    // 手动暂停：有效停表，状态仍在做，挂钟继续；重复暂停拒绝零写
    const paused = applyTaskWork(ws, { id: "t-1", action: "pause", expectedRev: rev, now: "2026-12-17T01:15:00.000Z", sessionId: "s-1" })
    assert.equal(paused.ok, true, JSON.stringify(paused)); rev = paused.rev
    const shaPaused = tasksFileSha256(ws)
    const revPaused = readTasksView(ws).rev
    assertRejectCode(await withZeroWrite(ws, () => applyTaskWork(ws, { id: "t-1", action: "pause", expectedRev: revPaused })), "work-already-paused")
    v = readTasksView(ws, { now: "2026-12-17T01:30:00.000Z" })
    assert.equal(v.tasks[0].status, "在做")
    assert.equal(v.tasks[0].workOpen, false)
    assert.equal(v.tasks[0].effectiveMs, 5 * 60000, "暂停后有效工时停表")
    assert.equal(v.tasks[0].wallMs, 20 * 60000, "挂钟不受暂停影响")
    assert.equal(v.tasks[0].startedAt, "2026-12-17T01:10:00.000Z", "暂停不重置 startedAt")
    const stopEv = v.events.filter((e) => e.type === "work_stopped").pop()
    assert.equal(stopEv.reason, "paused")
    assert.equal(stopEv.durationMs, 5 * 60000)

    // 继续：新 workId，再次累加；重复继续拒绝
    const resumed = applyTaskWork(ws, { id: "t-1", action: "resume", expectedRev: rev, now: "2026-12-17T01:20:00.000Z", sessionId: "s-1" })
    assert.equal(resumed.ok, true, JSON.stringify(resumed)); rev = resumed.rev
    assertRejectCode(await withZeroWrite(ws, () => applyTaskWork(ws, { id: "t-1", action: "resume", expectedRev: rev })), "work-already-running")
    v = readTasksView(ws, { now: "2026-12-17T01:25:00.000Z" })
    assert.equal(v.tasks[0].effectiveMs, 10 * 60000, "已闭合 5m + 新打开段 5m")
    const starts = v.events.filter((e) => e.type === "work_started")
    assert.equal(starts.length, 2)
    assert.notEqual(starts[0].workId, starts[1].workId, "resume 开新 workId")

    // 离开在做（完成）自动收口 + progressAfter:100；完成后有效工时停止增长；doneAt 写入
    const done = applyTaskTransition(ws, { id: "t-1", to: "完成", evidence: "跑了计时测试：通过", expectedRev: rev, now: "2026-12-17T01:30:00.000Z" })
    assert.equal(done.ok, true, JSON.stringify(done)); rev = done.rev
    v = readTasksView(ws, { now: "2026-12-17T02:30:00.000Z" })
    assert.equal(v.tasks[0].workOpen, false)
    assert.equal(v.tasks[0].effectiveMs, 15 * 60000, "5m + 10m；完成后不增长")
    assert.equal(v.tasks[0].wallMs, 20 * 60000, "挂钟到 doneAt 为止")
    assert.equal(v.tasks[0].percent, 100)
    const doneEv = v.events.filter((e) => e.type === "task_status_changed").pop()
    assert.equal(doneEv.progressAfter, 100)
    assert.equal(doneEv.statusBefore, "在做")
    assert.equal(doneEv.statusAfter, "完成")
    const stopDone = v.events.filter((e) => e.type === "work_stopped").pop()
    assert.equal(stopDone.reason, "done")

    // 重开保留部分进度与 startedAt，旧工作段保留，再次开始累加
    const reopen = applyTaskTransition(ws, { id: "t-1", to: "待办", expectedRev: rev, now: "2026-12-17T03:00:00.000Z" })
    assert.equal(reopen.ok, true, JSON.stringify(reopen)); rev = reopen.rev
    v = readTasksView(ws, { now: "2026-12-17T03:10:00.000Z" })
    assert.equal(v.tasks[0].doneAt, null)
    assert.equal(v.tasks[0].startedAt, "2026-12-17T01:10:00.000Z", "重开不清 startedAt")
    assert.equal(v.tasks[0].effectiveMs, 15 * 60000, "重开保留旧工作段")
    assert.equal(v.tasks[0].percent, 0, "旧任务无部分进度，重开回到部分进度（0/1 ⇒ 0%）")
    r = applyTaskTransition(ws, { id: "t-1", to: "已接手", expectedRev: rev, now: "2026-12-17T03:11:00.000Z" }); rev = r.rev
    r = applyTaskTransition(ws, { id: "t-1", to: "在做", expectedRev: rev, now: "2026-12-17T03:12:00.000Z" }); rev = r.rev
    v = readTasksView(ws, { now: "2026-12-17T03:17:00.000Z" })
    assert.equal(v.tasks[0].effectiveMs, 20 * 60000, "重开后继续累加 15m + 5m")

    // 非在做任务不能 pause/resume；零写零事件
    const r2 = applyTaskCreate(ws, { kind: "work", title: "待办", check: "x", expectedRev: rev })
    assert.equal(r2.ok, true)
    const rev2 = readTasksView(ws).rev
    const sha2 = tasksFileSha256(ws)
    assertRejectCode(await withZeroWrite(ws, () => applyTaskWork(ws, { id: "t-2", action: "pause", expectedRev: rev2 })), "work-not-active")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskWork(ws, { id: "t-1", action: "bogus", expectedRev: rev2 })), "work-not-active")
    assert.equal(readTasksView(ws).rev, rev2)
    assert.equal(tasksFileSha256(ws), sha2)

    // D-09：时钟回拨（结束早于打开工作段开始）⇒ 写门拒绝负时长并 warn，零写入/rev/事件不变
    {
      const warns = []
      const origWarn = console.warn
      let pauseBack = null
      let doneBack = null
      try {
        console.warn = (...a) => { warns.push(a.map(String).join(" ")) }
        pauseBack = await withZeroWrite(ws, () => applyTaskWork(ws, { id: "t-1", action: "pause", expectedRev: rev2, now: "2026-12-17T03:00:00.000Z", sessionId: "s-1" }))
        doneBack = await withZeroWrite(ws, () => applyTaskTransition(ws, { id: "t-1", to: "完成", evidence: "回拨时不能完成", expectedRev: rev2, now: "2026-12-17T03:00:00.000Z" }))
      } finally { console.warn = origWarn }
      assertRejectCode(pauseBack, "clock-rollback")
      assertRejectCode(doneBack, "clock-rollback")
      assert.equal(warns.length, 2, "两次时钟回拨拒绝各 warn 一次")
      assert.ok(warns.every((w) => w.includes("时钟回拨")), "warn 必须点名时钟回拨：" + JSON.stringify(warns))
      assert.equal(readTasksView(ws).rev, rev2, "时钟回拨拒绝不增 rev")
      assert.equal(tasksFileSha256(ws), sha2, "时钟回拨拒绝零写入")
      assert.equal(readTasksView(ws).events.filter((e) => e.type === "work_stopped" && e.reason === "paused").length, 1, "回拨不得追加 work_stopped 事件")
    }

    // 事件折叠纯函数：乱序/未闭合/负时长防御
    const evs = [
      { id: "ev-1", at: "2026-12-17T01:00:00.000Z", type: "work_started", taskId: "t-1", workId: "w1" },
      { id: "ev-2", at: "2026-12-17T01:10:00.000Z", type: "work_stopped", taskId: "t-1", workId: "w1", durationMs: 600000 },
      { id: "ev-3", at: "2026-12-17T01:20:00.000Z", type: "work_started", taskId: "t-1", workId: "w2" },
    ]
    const folded = foldWorkSessions(evs, "t-1")
    assert.equal(folded.sessions.length, 2)
    assert.equal(folded.open.workId, "w2")
    assert.equal(effectiveMsOf(evs, "t-1", "2026-12-17T01:25:00.000Z"), 900000, "闭合 10m + 打开 5m")
    assert.equal(effectiveMsOf([{ id: "ev-1", at: "2026-12-17T01:00:00.000Z", type: "work_started", taskId: "t-1", workId: "w" }], "t-1", "2026-12-16T23:00:00.000Z"), 0, "时钟回拨钳 0")
    assert.equal(wallMsOf({ startedAt: "2026-12-17T01:00:00.000Z", status: "在做" }, "2026-12-16T23:00:00.000Z"), 0, "挂钟负值钳 0")
    assert.equal(effectiveMsOf(null, "t-1", 0), 0)
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("v3-4（FR-1）: 任务归属/父子/权重/进度写门；父任务禁写自身进度；仅备注合法；全部拒绝零写", async () => {
  const ws = freshWs()
  try {
    const g = applyGoalCreate(ws, { title: "目标一", expectedRev: 0, now: "2026-12-17T01:00:00.000Z" })
    const g2 = applyGoalCreate(ws, { title: "目标二", expectedRev: g.rev, now: "2026-12-17T01:00:01.000Z" })
    assert.equal(g2.ok, true)
    let rev = g2.rev
    const p = applyTaskCreate(ws, { kind: "work", title: "父", check: "x", goalId: "g-1", weight: 2, progress: { done: 0, total: 1 }, expectedRev: rev, now: "2026-12-17T01:01:00.000Z" })
    assert.equal(p.ok, true, JSON.stringify(p)); rev = p.rev
    const ch = applyTaskCreate(ws, { kind: "work", title: "子", check: "y", goalId: "g-1", parentId: p.id, weight: 3, progress: { done: 1, total: 3 }, expectedRev: rev, now: "2026-12-17T01:02:00.000Z" })
    assert.equal(ch.ok, true, JSON.stringify(ch)); rev = ch.rev
    assert.equal(rev, 4, "2 goal + 2 task creates ⇒ rev 4")

    let v = readTasksView(ws, { now: "2026-12-17T01:03:00.000Z" })
    const parent = v.tasks.find((t) => t.id === p.id)
    const child = v.tasks.find((t) => t.id === ch.id)
    assert.equal(parent.weight, 2)
    assert.equal(child.weight, 3)
    assert.equal(parent.hasChildren, true)
    assert.equal(parent.percent, 33, "父任务按子任务进度加权汇总（1/3）")
    assert.deepEqual(parent.progress, { done: 0, total: 1 }, "父任务自身 progress 存储值不被覆盖")
    assert.equal(v.goals[0].progress.percent, 33)
    assert.equal(v.goals[0].progress.doneTasks, 0)
    assert.equal(v.goals[0].progress.totalTasks, 2)

    let sha = tasksFileSha256(ws)
    let revNow = rev
    // 父任务写自身 progress ⇒ task-has-children
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: p.id, patch: { progress: { done: 1, total: 2 } }, expectedRev: revNow })), "task-has-children")
    // 进度越界/非整数
    for (const bad of [{ done: 4, total: 3 }, { done: -1, total: 2 }, { done: 1, total: 0 }, { done: 1.5, total: 3 }, { done: "1", total: 2 }]) {
      assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { progress: bad }, expectedRev: revNow })), "progress-invalid")
    }
    // 权重非法
    for (const bad of [0, -1, "1", null, NaN]) {
      assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { weight: bad }, expectedRev: revNow })), "weight-invalid")
    }
    // parentId 不存在 / 跨目标 / 父子必先有目标 / 自环 / 环
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { parentId: "t-404" }, expectedRev: revNow })), "parent-invalid")
    const other = applyTaskCreate(ws, { kind: "work", title: "目标二任务", check: "z", goalId: "g-2", expectedRev: revNow, now: "2026-12-17T01:04:00.000Z" })
    assert.equal(other.ok, true)
    let rv = other.rev
    // `other` 是一次成功写：后续「全部拒绝零写」的快照必须取在它之后
    sha = tasksFileSha256(ws)
    revNow = rv
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { parentId: other.id }, expectedRev: rv })), "parent-invalid")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { goalId: null }, expectedRev: rv })), "parent-invalid")
    // v3 终审 finding 6：goalId 解绑只接受 null；空串/空白串被写门拒为 goal-invalid（零写）
    for (const badGoalId of ["", "   "]) {
      assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: p.id, patch: { goalId: badGoalId }, expectedRev: rv })), "goal-invalid")
    }
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: p.id, patch: { parentId: ch.id }, expectedRev: rv })), "goal-cycle", "把父挂到自己的子 ⇒ 环拒绝")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: p.id, patch: { parentId: p.id }, expectedRev: rv })), "goal-cycle")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskCreate(ws, { kind: "work", title: "无目标挂父", check: "x", parentId: p.id, expectedRev: rv })), "goal-required")
    // 只读字段仍拒
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { status: "完成" }, expectedRev: rv })), "field-not-updatable")
    assert.equal(tasksFileSha256(ws), sha, "全部拒绝零写")
    assert.equal(readTasksView(ws).rev, revNow, "全部拒绝 rev 不变、事件不变")
    assert.equal(readTasksView(ws).events.length, 5, "2 goal + 3 task 创建事件")

    // 阳性：子任务写进度 + 备注 ⇒ task_progress 带 before/after/note；仅备注合法 ⇒ task_note
    const up = applyTaskUpdate(ws, { id: ch.id, patch: { progress: { done: 2, total: 3 }, note: "推进到 2/3" }, expectedRev: rv, sessionId: "s-1", now: "2026-12-17T01:05:00.000Z" })
    assert.equal(up.ok, true, JSON.stringify(up))
    rv = up.rev
    v = readTasksView(ws, { now: "2026-12-17T01:06:00.000Z" })
    let last = v.events[v.events.length - 1]
    assert.equal(last.type, "task_progress")
    assert.deepEqual(last.progressBefore, { done: 1, total: 3 })
    assert.deepEqual(last.progressAfter, { done: 2, total: 3 })
    assert.equal(last.note, "推进到 2/3")
    assert.equal(v.tasks.find((t) => t.id === ch.id).percent, 67)
    assert.equal(v.tasks.find((t) => t.id === p.id).percent, 67)
    const noteOnly = applyTaskUpdate(ws, { id: ch.id, patch: { note: "只记一条备注" }, expectedRev: rv, now: "2026-12-17T01:07:00.000Z" })
    assert.equal(noteOnly.ok, true, JSON.stringify(noteOnly))
    rv = noteOnly.rev
    v = readTasksView(ws)
    last = v.events[v.events.length - 1]
    assert.equal(last.type, "task_note")
    assert.equal(last.note, "只记一条备注")
    assert.deepEqual(v.tasks.find((t) => t.id === ch.id).progress, { done: 2, total: 3 })
    // 备注凭据形态拒写；空备注拒写；超长拒写
    const shaN = tasksFileSha256(ws)
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { note: "sk-1234567890abcdefgh" }, expectedRev: rv })), "secret-suspected")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { note: "  " }, expectedRev: rv })), "note-invalid")
    assertRejectCode(await withZeroWrite(ws, () => applyTaskUpdate(ws, { id: ch.id, patch: { note: "x".repeat(2001) }, expectedRev: rv })), "note-invalid")
    assert.equal(tasksFileSha256(ws), shaN)
    // 改权重 / 改父 / 改归属：阳性
    const w = applyTaskUpdate(ws, { id: ch.id, patch: { weight: 1 }, expectedRev: rv })
    assert.equal(w.ok, true); rv = w.rev
    const detach = applyTaskUpdate(ws, { id: ch.id, patch: { parentId: null }, expectedRev: rv })
    assert.equal(detach.ok, true, JSON.stringify(detach)); rv = detach.rev
    assert.equal(applyTaskUpdate(ws, { id: ch.id, patch: { goalId: "g-2" }, expectedRev: rv }).ok, true, "脱离父子后可改归属")
    // REJECT_CODES 集中常量包含新码
    for (const code of ["goal-required", "goal-missing", "goal-invalid", "goal-cycle", "goal-has-open-tasks", "progress-invalid", "weight-invalid", "parent-invalid", "task-has-children", "note-invalid", "work-not-active", "work-already-paused", "clock-rollback"]) {
      assert.ok(REJECT_CODES.includes(code), "REJECT_CODES 缺 " + code)
    }
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("v3-5（FR-2/D5）: 报告纯函数本地自然日/周/自定义、跨午夜切分、Markdown 稳定、只读不改盘", async () => {
  const ws = freshWs()
  try {
    const local = (d, h, m) => new Date(2026, 11, d, h, m, 0, 0).toISOString()
    assert.equal(formatDuration(0), "0ms")
    assert.equal(formatDuration(90 * 60000), "1h 30m")
    const dayR = reportRange("day", "2026-12-17", new Date(2026, 11, 17, 12, 0).getTime())
    assert.equal(dayR.ok, true)
    assert.equal(dayR.from, "2026-12-17")
    assert.equal(dayR.to, "2026-12-17")
    assert.equal(dayR.endMs - dayR.startMs, 24 * 3600000)
    const weekR = reportRange("week", "2026-12-17", new Date(2026, 11, 17, 12, 0).getTime())
    assert.equal(weekR.ok, true)
    assert.equal(weekR.from, "2026-12-14", "周一")
    assert.equal(weekR.to, "2026-12-20", "周日")
    assert.equal(weekR.endMs - weekR.startMs, 7 * 24 * 3600000)
    assert.equal(reportRange("week", "2026-12-20", 0).from, "2026-12-14", "周日属于同一自然周")
    assert.equal(reportRange("day", "2026-13-40", 0).ok, false, "非法日期明确报错，不编造")
    assert.equal(reportRange("custom", null, null, "2026-12-18", "2026-12-17").ok, false, "from>to 拒绝")
    const customR = reportRange("custom", null, null, "2026-12-17", "2026-12-18")
    assert.equal(customR.ok, true)
    assert.equal(customR.period, "custom")

    let rev = 0
    const g = applyGoalCreate(ws, { title: "报告目标", expectedRev: rev, sessionId: "user", now: local(17, 22, 0) }); rev = g.rev
    const c = applyTaskCreate(ws, { kind: "work", title: "跨午夜任务", check: "报告正确", goalId: g.id, expectedRev: rev, sessionId: "s-1", now: local(17, 23, 20) }); rev = c.rev
    let r = applyTaskTransition(ws, { id: c.id, to: "已接手", expectedRev: rev, now: local(17, 23, 25) }); rev = r.rev
    r = applyTaskTransition(ws, { id: c.id, to: "在做", expectedRev: rev, now: local(17, 23, 30) }); rev = r.rev
    r = applyTaskUpdate(ws, { id: c.id, patch: { progress: { done: 1, total: 2 }, note: "深夜推进" }, expectedRev: rev, now: local(17, 23, 50) }); rev = r.rev
    r = applyTaskWork(ws, { id: c.id, action: "pause", expectedRev: rev, now: local(18, 0, 30), sessionId: "s-1" }); rev = r.rev
    r = applyTaskTransition(ws, { id: c.id, to: "完成", evidence: "跑了报告测试：通过", expectedRev: rev, now: local(18, 0, 40) }); rev = r.rev
    // 第二个任务留未完成，进入在做未闭合（下一步/挂钟/有效工时实时）
    const c2 = applyTaskCreate(ws, { kind: "work", title: "未完成任务", check: "继续", goalId: g.id, expectedRev: rev, sessionId: "s-1", now: local(18, 1, 0) }); rev = c2.rev
    r = applyTaskTransition(ws, { id: c2.id, to: "已接手", expectedRev: rev, now: local(18, 1, 1) }); rev = r.rev
    r = applyTaskTransition(ws, { id: c2.id, to: "在做", expectedRev: rev, now: local(18, 1, 2) }); rev = r.rev

    const fileBefore = resolveTasksPath(ws)
    const sha = tasksFileSha256(ws)
    const mtime = statSync(fileBefore).mtimeMs
    const nowMs = new Date(2026, 11, 18, 2, 0).getTime()
    const view17 = readTasksView(ws, { now: nowMs })
    const rep17 = buildTaskReport({ view: view17, period: "day", anchor: "2026-12-17", now: nowMs })
    assert.equal(rep17.ok, true)
    assert.deepEqual(rep17.degraded, { malformed: false, trace: null }, "干净读面的报告 degraded 明确为未降级")
    assert.ok(!rep17.markdown.includes("台账读取降级"), "干净报告不得出现降级警告")
    assert.equal(rep17.summary.effectiveMs, 30 * 60000, "跨午夜段：17 日只计 23:30→24:00 的 30 分钟")
    assert.equal(rep17.summary.completedCount, 0, "17 日尚未完成")
    assert.equal(rep17.summary.progressedCount, 1)
    assert.equal(rep17.sections.progressed[0].taskId, c.id)
    assert.deepEqual(rep17.sections.progressed[0].before, { done: 0, total: 1 })
    assert.deepEqual(rep17.sections.progressed[0].after, { done: 1, total: 2 })
    assert.deepEqual(rep17.sections.progressed[0].notes, ["深夜推进"])
    assert.ok(rep17.sections.next.some((n) => n.taskId === c2.id), "下一步包含未完成任务")
    assert.equal(rep17.goals[0].title, "报告目标")
    assert.deepEqual(rep17.goals[0].periodProgress, { count: 1, tasks: 1, before: { done: 0, total: 1 }, after: { done: 1, total: 2 }, delta: 50 }, "目标汇总含本期首末进度对比（来自时间窗内 task_progress）")
    assert.ok(rep17.markdown.includes("本期进展 0/1 → 1/2（+50 个百分点，1 次记录）"), "Markdown 目标汇总含本期进度变化")

    const rep18 = buildTaskReport({ view: view17, period: "day", anchor: "2026-12-18", now: nowMs })
    assert.equal(rep18.ok, true)
    assert.equal(rep18.summary.effectiveMs, 88 * 60000, "18 日 = 跨午夜段 00:00→00:30 的 30m + 第二任务打开段 01:02→02:00 的 58m")
    assert.equal(rep18.summary.completedCount, 1)
    assert.equal(rep18.sections.completed[0].taskId, c.id)
    assert.equal(rep18.sections.completed[0].evidence, "跑了报告测试：通过")
    assert.deepEqual(rep18.goals[0].periodProgress, { count: 0, tasks: 0, before: null, after: null, delta: null }, "18 日窗口内无 task_progress ⇒ 目标本期进度为空（不是 0 个百分点）")
    assert.ok(rep18.markdown.includes("## 完成了") && rep18.markdown.includes("跨午夜任务") && rep18.markdown.includes("报告目标"))
    assert.equal(renderReportMarkdown(rep18), rep18.markdown, "Markdown 稳定可重渲染")
    const repWeek = buildTaskReport({ view: view17, period: "week", anchor: "2026-12-17", now: nowMs })
    assert.equal(repWeek.ok, true)
    assert.equal(repWeek.summary.completedCount, 1, "同周包含 18 日完成")
    const repCustom = buildTaskReport({ view: view17, period: "custom", from: "2026-12-17", to: "2026-12-17", now: nowMs })
    assert.equal(repCustom.summary.completedCount, 0)
    const repEmpty = buildTaskReport({ view: view17, period: "day", anchor: "2026-01-01", now: nowMs })
    assert.equal(repEmpty.ok, true)
    assert.equal(repEmpty.summary.completedCount, 0)
    assert.equal(repEmpty.summary.effectiveMs, 0)
    assert.ok(repEmpty.markdown.includes("（无）"), "空窗口明确空态，不编造活动")
    const repBad = buildTaskReport({ view: view17, period: "month", now: nowMs })
    assert.equal(repBad.ok, false)
    assert.equal(repBad.markdown, "")
    // 多任务/多事件按目标聚合本期首末进度；无事件目标为空；下一步按最近活动（updatedAt 与事件时刻取较大）倒序
    const synthView = {
      goals: [
        { id: "g-a", title: "目标甲", status: "进行中", progress: { percent: 50, doneTasks: 0, totalTasks: 3 }, wallSpanMs: 3600000, effectiveMsTotal: 600000 },
        { id: "g-b", title: "目标乙", status: "进行中", progress: { percent: 0, doneTasks: 0, totalTasks: 1 }, wallSpanMs: 0, effectiveMsTotal: 0 },
      ],
      tasks: [
        { id: "t-1", kind: "work", title: "进展一", status: "在做", goalId: "g-a", updatedAt: local(18, 1, 0), percent: 50, blockedReason: null },
        { id: "t-2", kind: "work", title: "进展二", status: "待办", goalId: "g-a", updatedAt: local(18, 1, 30), percent: 75, blockedReason: null },
        { id: "t-3", kind: "work", title: "事件更新更晚", status: "卡住", goalId: "g-a", updatedAt: local(18, 0, 30), percent: 10, blockedReason: "等外部" },
        { id: "t-4", kind: "work", title: "乙目标任务", status: "待办", goalId: "g-b", updatedAt: local(18, 2, 0), percent: 0, blockedReason: null },
      ],
      events: [
        { id: "ev-1", at: local(18, 0, 10), type: "task_progress", taskId: "t-1", goalId: "g-a", progressBefore: { done: 0, total: 2 }, progressAfter: { done: 1, total: 2 } },
        { id: "ev-2", at: local(18, 0, 20), type: "task_progress", taskId: "t-2", goalId: "g-a", progressBefore: { done: 1, total: 4 }, progressAfter: { done: 2, total: 4 } },
        { id: "ev-3", at: local(18, 0, 25), type: "task_progress", taskId: "t-2", goalId: "g-a", progressBefore: { done: 2, total: 4 }, progressAfter: { done: 3, total: 4 } },
        { id: "ev-4", at: local(18, 3, 0), type: "task_note", taskId: "t-3", goalId: "g-a", note: "很晚才有活动" },
      ],
    }
    const synth = buildTaskReport({ view: synthView, period: "day", anchor: "2026-12-18", now: local(18, 12, 0) })
    assert.equal(synth.ok, true)
    assert.deepEqual(synth.goals.find((x) => x.id === "g-a").periodProgress, { count: 3, tasks: 2, before: { done: 1, total: 6 }, after: { done: 4, total: 6 }, delta: 50 }, "多任务聚合：首末进度按目标合计，delta 为百分点")
    assert.deepEqual(synth.goals.find((x) => x.id === "g-b").periodProgress, { count: 0, tasks: 0, before: null, after: null, delta: null }, "本期无 progress 事件的目标为空对比")
    assert.deepEqual(synth.sections.next.map((n) => n.taskId), ["t-3", "t-4", "t-2", "t-1"], "下一步按最近活动倒序")
    assert.deepEqual(synth.sections.next.map((n) => n.lastActivityAt), [local(18, 3, 0), local(18, 2, 0), local(18, 1, 30), local(18, 1, 0)], "最近活动 = max(updatedAt, 最新事件时刻)")
    assert.ok(synth.markdown.includes("本期进展 1/6 → 4/6（+50 个百分点，3 次记录）"), "Markdown 按目标汇总含多任务聚合的本期进展")
    const nextPart = synth.markdown.split("## 下一步")[1].split("## 按目标汇总")[0]
    assert.ok(nextPart.indexOf("t-3") < nextPart.indexOf("t-4") && nextPart.indexOf("t-4") < nextPart.indexOf("t-2") && nextPart.indexOf("t-2") < nextPart.indexOf("t-1"), "Markdown 下一步按最近活动倒序")
    // 纯函数：同输入 + now 逐字稳定；不改 view；文件 hash/mtime 不变
    const snap = JSON.stringify(view17.tasks)
    const again = buildTaskReport({ view: view17, period: "day", anchor: "2026-12-18", now: nowMs })
    assert.equal(again.markdown, rep18.markdown, "同输入逐字稳定")
    assert.equal(JSON.stringify(view17.tasks), snap, "不写 view")
    assert.equal(tasksFileSha256(ws), sha, "报告前后 tasks.json 字节不变")
    assert.equal(statSync(fileBefore).mtimeMs, mtime, "报告前后 mtime 不变")
    // reportRoute 同源
    const route = buildTaskReportRoute({ ws, query: new URLSearchParams({ period: "day", anchor: "2026-12-18" }) })
    assert.equal(route.ok, true)
    // 时间依赖 now 的默认值：route 用真实 now，不比较具体计数；结构同源
    assert.ok(route.markdown.includes("## 完成了"))
    // 模型工具 task_report 与纯函数同源（相同参数下逐字一致）
    const tools = makeTaskTools({ wsOf: () => ws, configOf: () => ({}), driftOf: () => null })
    const trText = await tools.task_report.execute({ period: "day", anchor: "2026-12-18" }, { agent: { session: { id: "s-1" } } })
    const tr = JSON.parse(trText)
    assert.equal(tr.ok, true)
    assert.ok(Array.isArray(tr.sections.completed) && typeof tr.markdown === "string")
    assert.equal(tasksFileSha256(ws), sha, "task_report 只读")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("v3-6（FR-2/FR-3）: 新工具与 onCommitted 仅确认写触发；task_list/task_report/拒写不清零提醒", async () => {
  const ws = freshWs()
  try {
    assert.deepEqual([...TASK_TOOL_NAMES], ["task_add", "task_update", "task_done", "task_list", "task_claim", "goal_add", "goal_update", "task_work", "task_report"])
    const calls = []
    const tools = makeTaskTools({ wsOf: () => ws, configOf: () => ({}), driftOf: () => null, onCommitted: (agent, name, rev) => calls.push([name, rev]) })
    const exec = { agent: { session: { id: "s-tools" } } }
    const ga = await tools.goal_add.execute({ title: "工具目标", description: "来自模型" }, exec)
    assert.ok(ga.includes("已建目标 g-1"), ga)
    assert.deepEqual(calls.map((c) => c[0]), ["goal_add"])
    const gu = await tools.goal_update.execute({ id: "g-1", title: "工具目标改名", note: "备注" }, exec)
    assert.ok(gu.includes("已改目标 g-1"), gu)
    assert.deepEqual(calls.map((c) => c[0]), ["goal_add", "goal_update"])
    const ta = await tools.task_add.execute({ title: "工具任务", check: "跑通", goalId: "g-1", weight: 2, progress: { done: 0, total: 4 } }, exec)
    assert.ok(ta.includes("已建 t-1"), ta)
    const tu = await tools.task_update.execute({ id: "t-1", progress: { done: 2, total: 4 }, note: "一半了" }, exec)
    assert.ok(tu.includes("已改 t-1"), tu)
    const tn = await tools.task_update.execute({ id: "t-1", note: "仅备注" }, exec)
    assert.ok(tn.includes("已改 t-1"), tn)
    // 进度写到父任务：拒绝且不通知 onCommitted
    const tp = await tools.task_add.execute({ title: "子任务", check: "y", goalId: "g-1", parentId: "t-1" }, exec)
    assert.ok(tp.includes("已建 t-2"), tp)
    const countBeforeDeny = calls.length
    const badProg = await tools.task_update.execute({ id: "t-1", progress: { done: 1, total: 2 } }, exec)
    assert.ok(badProg.includes("拒写") && badProg.includes("task-has-children"), badProg)
    assert.equal(calls.length, countBeforeDeny, "拒写不触发 onCommitted")
    // task_list / task_report 不触发 onCommitted
    await tools.task_list.execute({}, exec)
    const rep = await tools.task_report.execute({ period: "day" }, exec)
    assert.equal(JSON.parse(rep).ok, true)
    assert.equal(calls.length, countBeforeDeny, "只读工具不触发 onCommitted")
    // 进入在做自动开段；task_work pause/resume 成功各触发一次
    await tools.task_done.execute({ id: "t-1", to: "已接手" }, exec)
    await tools.task_done.execute({ id: "t-1", to: "在做" }, exec)
    const pause = await tools.task_work.execute({ id: "t-1", action: "pause" }, exec)
    assert.ok(pause.includes("已暂停"), pause)
    const pauseAgain = await tools.task_work.execute({ id: "t-1", action: "pause" }, exec)
    assert.ok(pauseAgain.includes("拒写") && pauseAgain.includes("work-already-paused"), pauseAgain)
    const resume = await tools.task_work.execute({ id: "t-1", action: "resume" }, exec)
    assert.ok(resume.includes("已继续"), resume)
    const denyGoal = await tools.goal_update.execute({ id: "g-404", title: "x" }, exec)
    assert.ok(denyGoal.includes("拒写") && denyGoal.includes("goal-missing"), denyGoal)
    assert.deepEqual(calls.map((c) => c[0]), ["goal_add", "goal_update", "task_add", "task_update", "task_update", "task_add", "task_done", "task_done", "task_work", "task_work"], "只有确认写才触发 onCommitted")
    const v = readTasksView(ws)
    const task = v.tasks.find((t) => t.id === "t-1")
    assert.equal(task.status, "在做")
    assert.equal(task.workOpen, true)
    // 工具 schema/描述可被模型看到：新工具注册描述非空
    for (const name of TASK_TOOL_NAMES) {
      assert.equal(typeof tools[name].execute, "function")
      assert.ok(tools[name].description.length > 10)
      assert.equal(tools[name].parameters.type, "object")
    }
    // 畸形且无任何可解析任务：task_report 与 HTTP 报告路由同语义（ok:false + error/trace），不返回 ok:true 空报告
    const badWs = freshWs()
    try {
      seedRaw(badWs, "{ not valid json")
      const badSha = tasksFileSha256(badWs)
      const badCalls = []
      const badTools = makeTaskTools({ wsOf: () => badWs, configOf: () => ({}), driftOf: () => null, onCommitted: (a, n) => badCalls.push(n) })
      const badText = await badTools.task_report.execute({ period: "day" }, exec)
      let badReport = null
      assert.doesNotThrow(() => { badReport = JSON.parse(badText) }, "畸形时 task_report 仍返回结构化 JSON：" + badText)
      const badRoute = buildTaskReportRoute({ ws: badWs, query: new URLSearchParams({ period: "day" }) })
      assert.equal(badRoute.ok, false, "HTTP 报告路由畸形 ⇒ ok:false")
      assert.equal(badReport.ok, false, "task_report 畸形 ⇒ 与 HTTP 同语义 ok:false")
      assert.equal(badReport.error, badRoute.error, "error 与 HTTP 同文案（含 trace）")
      assert.equal(badReport.trace, badRoute.trace, "trace 字段同源")
      assert.ok(typeof badReport.error === "string" && badReport.error.includes("畸形"), "error 必须点明畸形：" + badReport.error)
      assert.equal(tasksFileSha256(badWs), badSha, "畸形台账下 task_report / 路由均只读")
      assert.equal(badCalls.length, 0, "task_report 不触发 onCommitted")
    } finally { rmSync(badWs, { recursive: true, force: true }) }
    // 部分畸形（malformed:true 但仍有可解析任务）：task_report 与 HTTP 报告路由同语义透传 degraded/trace，Markdown 带警告行；仍只读零通知
    const partialWs = freshWs()
    try {
      seedRaw(partialWs, JSON.stringify({
        version: 2, rev: 4,
        goals: [{ id: "g-1", title: "降级目标", description: "", status: "进行中", source: "user", createdBy: "s-1", createdAt: "2026-12-18T01:00:00.000Z", updatedAt: "2026-12-18T01:00:00.000Z", doneAt: null, archivedAt: null }],
        tasks: [
          { id: "t-1", kind: "work", title: "可解析任务", status: "完成", check: "跑通", evidence: "可解析凭据", priority: 0, createdAt: "2026-12-18T01:00:00.000Z", doneAt: "2026-12-18T02:00:00.000Z", createdBy: "s-1", owner: "s-1", claimedFrom: null, goalId: "g-1", parentId: null, weight: 1, progress: { done: 1, total: 1 }, startedAt: "2026-12-18T01:30:00.000Z", updatedAt: "2026-12-18T02:00:00.000Z" },
          { id: "t-bad" },
        ],
        events: [{ id: "ev-bad", at: "not-a-date", type: "task_note" }],
      }))
      const pView = readTasksView(partialWs)
      assert.equal(pView.malformed, true, "部分畸形读面必须标 malformed")
      assert.equal(pView.tasks.length, 1, "可解析任务仍保留（读面 fail-open）")
      assert.ok(typeof pView.trace === "string" && pView.trace.length > 0, "部分畸形读面必须有 trace")
      const pSha = tasksFileSha256(partialWs)
      const pCalls = []
      const pTools = makeTaskTools({ wsOf: () => partialWs, configOf: () => ({}), driftOf: () => null, onCommitted: (a, n) => pCalls.push(n) })
      const pArgs = { period: "day", anchor: "2026-12-18" }
      const pText = await pTools.task_report.execute(pArgs, exec)
      let pReport = null
      assert.doesNotThrow(() => { pReport = JSON.parse(pText) }, "部分畸形下 task_report 仍返回结构化 JSON：" + pText.slice(0, 200))
      const pRoute = buildTaskReportRoute({ ws: partialWs, query: new URLSearchParams(pArgs) })
      assert.equal(pRoute.ok, true, "部分畸形报告仍可基于可解析部分生成")
      assert.equal(pReport.ok, true)
      assert.deepEqual(pRoute.degraded, { malformed: true, trace: pView.trace }, "HTTP 报告必须透传 malformed/trace")
      assert.deepEqual(pReport.degraded, pRoute.degraded, "task_report 与 HTTP 同 degraded 语义")
      assert.equal(pReport.markdown, pRoute.markdown, "task_report 与 HTTP 报告 Markdown 同源")
      assert.ok(pRoute.markdown.includes("台账读取降级（畸形）"), "降级报告的 Markdown 必须带警告行")
      assert.ok(pRoute.markdown.includes(pView.trace.replace(/\s+/g, " ")), "Markdown 警告行包含 trace 痕迹")
      assert.deepEqual(pReport, pRoute, "task_report 与 HTTP 报告路由逐字段同语义")
      assert.equal(tasksFileSha256(partialWs), pSha, "部分畸形下 task_report / 路由均只读")
      assert.equal(pCalls.length, 0, "task_report 不触发 onCommitted")
      assert.deepEqual(buildTaskReport({ view: readTasksView(ws), period: "day", anchor: "2026-12-18" }).degraded, { malformed: false, trace: null }, "正常读面报告不得误报降级")
    } finally { rmSync(partialWs, { recursive: true, force: true }) }
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("v3-7（FR-2/FR-3）: POST /tasks/action 闭合集逐项委托写门、未知 action 拒写零写；报告路由同源", async () => {
  assert.deepEqual([...TASK_ACTION_SET], ["goal_create", "goal_update", "task_update", "task_progress", "task_note", "task_work"])
  const ws = freshWs()
  try {
    const sid = "s-ui"
    const rawCall = (body) => buildTaskActionRoute({ ws, sessionId: sid, body: { sessionId: sid, ...body }, config: {}, drift: null })
    // HTTP 调用方必须显式携带 expectedRev；测试 helper 只模拟客户端「每次从最新载荷取 rev 再提交」的行为
    const call = (body) => {
      const b = body && typeof body === "object" ? body : {}
      return rawCall(Object.prototype.hasOwnProperty.call(b, "expectedRev") ? b : { ...b, expectedRev: readTasksView(ws).rev })
    }
    let r = call({ action: "goal_create", title: "人工目标", description: "面板新建" })
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300))
    assert.equal(r.goalId ?? r.result.id, "g-1")
    assert.equal(r.goals[0].source, "user")
    r = call({ action: "goal_update", id: "g-1", title: "人工目标2", note: "改名" })
    assert.equal(r.ok, true)
    r = call({ action: "task_update", id: "t-404", title: "x" })
    assert.equal(r.ok, false)
    assert.equal(r.code, "id-missing")
    // 没有 task_add action：只能先由工具建，再人工改
    const tc = applyTaskCreate(ws, { kind: "work", title: "人工推进的任务", check: "看结果", goalId: "g-1", expectedRev: r.rev ?? readTasksView(ws).rev, sessionId: sid })
    assert.equal(tc.ok, true)
    const taskId = tc.id
    r = call({ action: "task_update", id: taskId, weight: 2, goalId: "g-1", note: "调整权重" })
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200))
    r = call({ action: "task_progress", id: taskId, progress: { done: 2, total: 5 }, note: "2/5" })
    assert.equal(r.ok, true)
    r = call({ action: "task_progress", id: taskId, note: "只记进展备注" })
    assert.equal(r.ok, true)
    r = call({ action: "task_note", id: taskId, note: "纯备注" })
    assert.equal(r.ok, true)
    // 未知 action / task_add / task_claim / delete 一律拒绝且零写
    const sha = tasksFileSha256(ws)
    const revNow = readTasksView(ws).rev
    for (const action of ["task_add", "task_claim", "delete", "goal_delete", "task_done", "", undefined]) {
      const res = call({ action })
      assert.equal(res.ok, false, "未知 action 必须拒绝：" + String(action))
      assert.equal(res.code, "action-not-allowed")
    }
    // 冲突 rev 拒写零写
    const stale = call({ action: "task_note", id: taskId, note: "过期", expectedRev: revNow - 1 })
    assert.equal(stale.ok, false)
    assert.equal(stale.code, "rev-conflict")
    assert.equal(tasksFileSha256(ws), sha, "拒绝路径零写入")
    assert.equal(readTasksView(ws).rev, revNow, "拒绝路径 rev 不增")
    // D-05：省略 expectedRev 不得由路由用当前 rev 兜底（HTTP 400 + expected-rev-invalid + 零写）
    const omitRev = rawCall({ action: "task_note", id: taskId, note: "省略 rev 的请求" })
    assert.equal(omitRev.ok, false)
    assert.equal(omitRev.code, "expected-rev-invalid")
    assert.equal(tasksFileSha256(ws), sha, "省略 rev 拒绝零写入")
    assert.equal(readTasksView(ws).rev, revNow, "省略 rev 拒绝不增 rev")
    {
      const handler = makeApiHandler({ get: () => undefined }, {
        baseConfig: {},
        tasksActionRoute: (body) => buildTaskActionRoute({ ws, sessionId: body?.sessionId, body, config: {}, drift: null }),
      })
      let status = 0
      let raw = ""
      const res = { writeHead: (c) => { status = c }, end: (t) => { raw = String(t) } }
      const bodyText = JSON.stringify({ sessionId: sid, action: "task_note", id: taskId, note: "HTTP 省略 rev" })
      const req = {
        url: "http://localhost" + CONFIG_API_PREFIX + "/tasks/action", method: "POST",
        [Symbol.asyncIterator]: async function* () { yield bodyText },
      }
      await handler(req, res, { id: "peer-test" })
      assert.equal(status, 400, "HTTP 省略 expectedRev ⇒ 400")
      const out = JSON.parse(raw)
      assert.equal(out.ok, false)
      assert.equal(out.code, "expected-rev-invalid")
      assert.equal(tasksFileSha256(ws), sha, "HTTP 省略 rev 拒绝零写入")
      assert.equal(readTasksView(ws).rev, revNow)
    }
    // task_work 需要任务在做：先经写门转状态
    let v = readTasksView(ws)
    let w = applyTaskTransition(ws, { id: taskId, to: "已接手", expectedRev: v.rev, sessionId: sid })
    assert.equal(w.ok, true)
    w = applyTaskTransition(ws, { id: taskId, to: "在做", expectedRev: w.rev, sessionId: sid })
    assert.equal(w.ok, true)
    r = call({ action: "task_work", id: taskId, workAction: "pause" })
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200))
    assert.equal(r.tasks.find((t) => t.id === taskId).workOpen, false)
    r = call({ action: "task_work", id: taskId, workAction: "resume" })
    assert.equal(r.ok, true)
    assert.equal(r.tasks.find((t) => t.id === taskId).workOpen, true)
    // 目标归档：有未完成 ⇒ 拒绝零写；完成后成功
    const shaArch = tasksFileSha256(ws)
    const revArch = readTasksView(ws).rev
    r = call({ action: "goal_update", id: "g-1", status: "已归档" })
    assert.equal(r.ok, false)
    assert.equal(r.code, "goal-has-open-tasks")
    assert.equal(tasksFileSha256(ws), shaArch)
    assert.equal(readTasksView(ws).rev, revArch)
    w = applyTaskTransition(ws, { id: taskId, to: "完成", evidence: "跑完", expectedRev: revArch })
    assert.equal(w.ok, true)
    r = call({ action: "goal_update", id: "g-1", status: "已归档" })
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200))
    assert.equal(r.goals[0].status, "已归档")
    // payload 扩展：goals / tasks derived / events window / eventsTotal / eventsTruncated
    assert.ok(Array.isArray(r.goals) && Array.isArray(r.tasks) && Array.isArray(r.events))
    const tt = r.tasks.find((t) => t.id === taskId)
    for (const k of ["goalId", "parentId", "weight", "progress", "wallMs", "effectiveMs", "workOpen"]) assert.ok(k in tt, "任务 payload 缺派生字段 " + k)
    assert.equal(tt.goalId, "g-1")
    assert.equal(tt.progress.percent, 100)
    assert.ok(r.eventsTotal >= r.events.length)
    assert.equal(typeof r.eventsTruncated, "boolean")
    const small = buildTasksBoardPayload({ ws, sessionId: sid, config: {}, drift: null, eventLimit: 2 })
    assert.equal(small.events.length, 2)
    assert.equal(small.eventsTruncated, true)
    assert.equal(small.eventsTotal, readTasksView(ws).events.length)
    assert.ok(small.events.at(-1).id === readTasksView(ws).events.at(-1).id, "事件窗口取最近 N 条")
    // ?eventLimit= 空串/空白/非法 ⇒ 回落默认 200（旧实现 Number("")=0 会把事件窗口清空）；"0" 仍是显式有效值；上限 1000
    const totalEvents = readTasksView(ws).eventsTotal
    assert.ok(totalEvents > 0, "前置：台账必须有事件")
    assert.equal(new URLSearchParams("eventLimit=").get("eventLimit"), "", "?eventLimit= 的 query 值就是空串")
    for (const badLimit of ["", "   ", "abc", "-1", "NaN", "Infinity", null, undefined]) {
      const p = buildTasksBoardPayload({ ws, sessionId: sid, config: {}, drift: null, eventLimit: badLimit })
      assert.equal(p.eventsLimit, 200, "eventLimit=" + JSON.stringify(badLimit) + " ⇒ 回落 200")
      assert.equal(p.events.length, Math.min(totalEvents, 200), "eventLimit=" + JSON.stringify(badLimit) + " ⇒ 不丢事件窗口")
      assert.equal(p.eventsTruncated, totalEvents > p.events.length)
    }
    for (const zeroLimit of ["0", 0]) {
      const z = buildTasksBoardPayload({ ws, sessionId: sid, config: {}, drift: null, eventLimit: zeroLimit })
      assert.equal(z.eventsLimit, 0, "显式 0 仍是有效窗口（eventLimit=" + JSON.stringify(zeroLimit) + "）")
      assert.equal(z.events.length, 0)
    }
    const capped = buildTasksBoardPayload({ ws, sessionId: sid, config: {}, drift: null, eventLimit: "99999" })
    assert.equal(capped.eventsLimit, 1000, "eventLimit 上限 1000")
    assert.equal(capped.events.length, Math.min(totalEvents, 1000))
    {
      // 经真实 HTTP GET /tasks?eventLimit= 走一遍 query → 载荷（空串不得清空事件窗口）
      const evHandler = makeApiHandler({ get: () => undefined }, {
        baseConfig: {},
        tasksRoute: (q) => buildTasksBoardPayload({ ws, sessionId: sid, config: {}, drift: null, eventLimit: q.get("eventLimit") ?? undefined }),
      })
      let evStatus = 0
      let evRaw = ""
      const evRes = { writeHead: (c) => { evStatus = c }, end: (t) => { evRaw = String(t) } }
      await evHandler({ url: "http://localhost" + CONFIG_API_PREFIX + "/tasks?sessionId=" + encodeURIComponent(sid) + "&eventLimit=", method: "GET" }, evRes, { id: "peer-test" })
      assert.equal(evStatus, 200)
      const evOut = JSON.parse(evRaw)
      assert.equal(evOut.eventsLimit, 200, "GET /tasks?eventLimit= ⇒ 200 条默认窗口")
      assert.equal(evOut.events.length, Math.min(totalEvents, 200), "GET /tasks?eventLimit= 不清空事件")
    }
    // 报告路由返回同源结构（含 goals/summary/sections/markdown）
    const rep = buildTaskReportRoute({ ws, query: new URLSearchParams({ period: "week" }) })
    assert.equal(rep.ok, true)
    assert.ok(rep.goals.some((g) => g.title === "人工目标2"))
    assert.ok(typeof rep.markdown === "string" && rep.markdown.includes("## 按目标汇总"))
    assert.ok(tasksFileSha256(ws) !== shaArch, "成功的 action 真实写盘（归档）")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═══════════════ T-50（下游反馈 2026-12-17）：在办 ≠ 在做；摘要/列表/看板/侧栏统一口径 ═══════════════

test("T-50: 在办 = 待办+已接手+在做（带明细），在做仅数在做；摘要/列表/看板/侧栏不再混淆", async () => {
  const ws = freshWs()
  try {
    // ① 对齐下游反馈的夹具：待办 3 + 在做 5（含 0 与明细），全部归本会话
    const seeded = []
    for (let i = 1; i <= 3; i++) seeded.push(task("t-10" + i, { status: "待办", owner: "s-1", createdBy: "s-1", title: "待办 " + i }))
    for (let i = 1; i <= 5; i++) seeded.push(task("t-20" + i, { status: "在做", owner: "s-1", createdBy: "s-1", title: "在做 " + i }))
    seedLedger(ws, seeded, 1)
    const v = readTasksView(ws)
    assert.equal(v.active.length, 8, "夹具前置：active 必须是 待办 3 + 在做 5 = 8")

    const digestHead = renderTaskDigest(v).split("\n")[0]
    assert.ok(digestHead.includes("待你决策 0·在办 8（待办 3·已接手 0·在做 5）·卡住 0·完成 0"),
      "摘要首行必须统一口径并带明细（实际：" + digestHead + "）")
    assert.ok(!digestHead.includes("在做 8"), "不得再把在办 8 写成在做 8：" + digestHead)

    const list = renderTaskListText(v, { mode: "on", sessionId: "s-1" })
    const listHead = list.split("\n")[0]
    assert.ok(listHead.includes("在办 8（待办 3·已接手 0·在做 5）"), "task_list 首行必须同口径同明细：" + listHead)
    assert.ok(!listHead.includes("在做 8"), "task_list 不得出现在做 8：" + listHead)
    assert.ok(list.includes("\n在办（8）\n"), "task_list 分组名应为「在办（8）」\n" + list.slice(0, 320))

    const payload = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    const board = renderBoardText(payload)
    assert.ok(board.includes("—— 本会话（共 8 条）——"), "scope 头必须标明总数（不是状态计数）：" + board.slice(0, 600))
    assert.ok(board.includes("—— 在办 8（待办 3·已接手 0·在做 5） ——"), "看板分区必须写清在办及三分明细：" + board.slice(0, 800))
    assert.ok(!board.includes("—— 任务（8）——") && !board.includes("—— 本会话（8）——"), "旧的模糊/混用标题不得残留")
    assert.ok(board.includes("本会话共 8 条 · 待接手 0 条 · 已完成 0 条 · 整本账共 8 条"), "底部汇总口径同步：" + board.slice(-420))

    const client = await renderClientBoard(payload, { sessionId: "s-1" })
    for (const label of ["本会话（共 8 条）", "全部（共 8 条）", "待办（3）", "在做（5）", "在办 8（待办 3·已接手 0·在做 5）"]) {
      assert.ok(client.text.includes(label), "侧栏必须显示 " + label + "：\n" + client.text.slice(0, 800))
    }

    // ② 第二夹具：加入 已接手 2 与一条「待办」决策项 ⇒ 决策只进待你决策；已接手归在办但不进「在做」
    const seeded2 = []
    for (let i = 1; i <= 3; i++) seeded2.push(task("t-11" + i, { status: "待办", owner: "s-2", createdBy: "s-2" }))
    for (let i = 1; i <= 2; i++) seeded2.push(task("t-12" + i, { status: "已接手", owner: "s-2", createdBy: "s-2" }))
    for (let i = 1; i <= 5; i++) seeded2.push(task("t-13" + i, { status: "在做", owner: "s-2", createdBy: "s-2" }))
    seeded2.push(task("t-199", { kind: "decision", status: "待办", owner: "s-2", createdBy: "s-2", title: "待拍板的决策" }))
    seedLedger(ws, seeded2, 2)
    const v2 = readTasksView(ws)
    const digest2 = renderTaskDigest(v2).split("\n")[0]
    assert.ok(digest2.includes("待你决策 1·在办 10（待办 3·已接手 2·在做 5）·卡住 0·完成 0"),
      "在办 = 3 待办 + 2 已接手 + 5 在做 = 10；决策项不计入在办；在做仍只数 5（实际：" + digest2 + "）")
    assert.ok(!digest2.includes("在做 10") && !digest2.includes("在做 8"), "不得把 10 或 8 写成在做：" + digest2)
    const list2 = renderTaskListText(v2, { mode: "on", sessionId: "s-2" }).split("\n")[0]
    assert.ok(list2.includes("在办 10（待办 3·已接手 2·在做 5）"), "task_list 同明细：" + list2)
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═══════════════ T-51（t-51 · 会话目标 ⇄ 台账目标只读投影与自动关联）═══════════════

test("T-51a（自动关联）: create_goal 成功 ⇒ 自动建关联台账目标（幂等/按会话命名空间/判据说明/失败不阻断）", async () => {
  const ws = freshWs()
  try {
    const sid = "sess-t51-link"
    const base = { ws, sessionId: sid, sessionGoalId: "host-g-42", title: "server-line-1130 收口：部署上线 + 报告链缺口清零", check: "部署上线并看到健康检查通过" }
    const r1 = ensureLedgerGoalForSessionGoal(base)
    assert.equal(r1.ok, true, "自动建台账目标必须成功：" + JSON.stringify(r1))
    assert.equal(r1.existing, false)
    let v = readTasksView(ws)
    assert.equal(v.goals.length, 1, "恰建一条关联台账目标")
    const g = v.goals[0]
    assert.equal(g.id, "g-1")
    assert.equal(g.title, base.title)
    assert.equal(g.status, "进行中")
    assert.equal(g.source, "agent", "自动同步来源记 agent")
    assert.equal(g.createdBy, sid, "createdBy = 当前会话")
    assert.equal(g.sessionGoalId, "host-g-42", "保存宿主会话目标 id（关联键）")
    assert.equal(g.sessionId, sid, "关联键带 sessionId（跨会话不串号）")
    assert.ok(g.description.includes("会话目标的完成判据：部署上线并看到健康检查通过"), "说明带 check：" + g.description)
    const ev = v.events.at(-1)
    assert.equal(ev.type, "goal_created")
    assert.equal(ev.source, "agent")

    // 幂等：同 session+host goal 重复触发（重试/多监听器）不再建第二条，也不加 rev/事件。
    const revBefore = v.rev
    const r2 = ensureLedgerGoalForSessionGoal(base)
    assert.equal(r2.ok, true)
    assert.equal(r2.existing, true, "第二次必须命中已有链接")
    assert.equal(r2.id, "g-1")
    v = readTasksView(ws)
    assert.equal(v.goals.length, 1, "幂等：不得重复建目标")
    assert.equal(v.rev, revBefore, "幂等命中不写盘")
    // 不同 host goal id / 不同会话 ⇒ 各建各的（不会误复用）。
    const r3 = ensureLedgerGoalForSessionGoal({ ...base, sessionGoalId: "host-g-43", title: "第二个会话目标" })
    assert.equal(r3.ok, true)
    assert.equal(r3.id, "g-2")
    const r4 = ensureLedgerGoalForSessionGoal({ ...base, sessionId: "sess-other", title: "别的会话同名目标" })
    assert.equal(r4.ok, true)
    assert.equal(r4.id, "g-3")
    // 缺 objective ⇒ 显式失败零写入（不建空标题目标）
    const rev2 = readTasksView(ws).rev
    const r5 = ensureLedgerGoalForSessionGoal({ ...base, sessionGoalId: "host-g-44", title: "   " })
    assert.equal(r5.ok, false)
    assert.equal(r5.code, "title-required")
    assert.equal(readTasksView(ws).rev, rev2, "缺 title 零写入")

    // 真实 apply 接线：post-execute create_goal 成功 ⇒ 自动同步；ledger.mode=off ⇒ 不同步且不抛。
    const mkCtx = () => {
      const events = {}
      const registered = new Map()
      const captured = []
      const tools = { register(t) { registered.set(t.name, t); return () => {}; }, get() { return undefined; }, getAll() { return [] } }
      const ctx = {
        on(ev, fn, opts) { (events[ev] ??= []).push({ fn, opts }); return () => {} },
        effect(fn) { const d = fn(); return () => {} },
        systemPrompt: { section: () => () => {}, context(o) { captured.push(o); return () => {} } },
        tools,
        get(n) { return n === "tools" ? tools : null },
      }
      applyPlugin(ctx, {})
      return { events, captured }
    }
    {
      const { events } = mkCtx()
      const sidHook = "sess-t51-hook"
      const agent = { session: { id: sidHook, header: { cwd: ws } } }
      const result = { isError: false, value: { goal: { id: "host-live-77", objective: "从结果里也能取到目标" } } }
      for (const h of events["tools/post-execute"] ?? []) {
        await h.fn({ agent, name: "create_goal", arguments: { objective: "托管收口目标" } }, result, async () => ({ kind: "accept" }))
      }
      v = readTasksView(ws)
      const hooked = v.goals.find((x) => x.sessionGoalId === "host-live-77" && x.sessionId === sidHook)
      assert.ok(hooked, "真实 post-execute 必须自动建关联台账目标：" + JSON.stringify(v.goals.map((x) => x.title)))
      assert.equal(hooked.title, "托管收口目标", "优先取 create_goal 入参 objective")
      assert.equal(hooked.source, "agent")
      // 失败的工具不触发自动同步（result.isError=true）
      const bad = { isError: true, value: { goal: { id: "host-live-bad" } } }
      for (const h of events["tools/post-execute"] ?? []) {
        await h.fn({ agent, name: "create_goal", arguments: { objective: "不应同步" } }, bad, async () => ({ kind: "accept" }))
      }
      assert.equal(readTasksView(ws).goals.some((x) => x.sessionGoalId === "host-live-bad"), false, "失败工具不得产生台账目标")
    }
    {
      // mode=off：不自动同步，且 listeners 不抛
      const eventsOff = {}
      const tools = { register() { return () => {} }, get() { return undefined; }, getAll() { return [] } }
      const ctxOff = {
        on(ev, fn, opts) { (eventsOff[ev] ??= []).push({ fn, opts }); return () => {} },
        effect(fn) { fn(); return () => {} },
        systemPrompt: { section: () => () => {}, context() { return () => {} } },
        tools,
        get(n) { return n === "tools" ? tools : null },
      }
      applyPlugin(ctxOff, { ledger: { mode: "off" } })
      const before = readTasksView(ws).goals.length
      const agent = { session: { id: "sess-t51-off", header: { cwd: ws } } }
      for (const h of eventsOff["tools/post-execute"] ?? []) {
        await h.fn({ agent, name: "create_goal", arguments: { objective: "关闭时不同步" } }, { isError: false, value: { goal: { id: "host-off-1" } } }, async () => ({ kind: "accept" }))
      }
      assert.equal(readTasksView(ws).goals.length, before, "ledger.mode=off ⇒ 不自动建台账目标")
      assert.equal(readTasksView(ws).goals.some((x) => x.sessionGoalId === "host-off-1"), false)
    }
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

test("T-51b（只读投影）: 台账目标自动显示在防漂移状态区/注入/侧栏底部，不写宿主会话目标", async () => {
  const ws = freshWs()
  const prevHome = process.env.DSH_HOME
  try {
    const sid = "sess-t51-view"
    process.env.DSH_HOME = ws
    const goalTitle = "server-line-1130 收口：部署上线 + 报告链缺口清零"
    // seedLedger 预置 goals？helpers 只在 tasks/events 写；直接写一份合法 v2 台账（含 3 待办 + 5 在做挂 g-1）
    const tasks = []
    for (let i = 1; i <= 3; i++) tasks.push({ id: "t-" + (800 + i), kind: "work", title: "待办 " + i, status: "待办", check: "c", priority: 0, owner: sid, createdBy: sid, goalId: "g-1", progress: { done: 0, total: 1 } })
    for (let i = 1; i <= 5; i++) tasks.push({ id: "t-" + (810 + i), kind: "work", title: "在做 " + i, status: "在做", check: "c", priority: 0, owner: sid, createdBy: sid, goalId: "g-1", progress: { done: 0, total: 1 }, startedAt: "2026-12-17T10:00:00.000Z" })
    // 未挂目标的在办不计入 g-1 明细
    tasks.push({ id: "t-899", kind: "work", title: "未归属待办", status: "待办", check: "c", priority: 0, owner: sid, createdBy: sid, progress: { done: 0, total: 1 } })
    mkdirSync(join(ws, ".thincoder"), { recursive: true })
    writeFileSync(join(ws, ".thincoder", "tasks.json"), JSON.stringify({
      version: 2, rev: 7,
      goals: [
        { id: "g-1", title: goalTitle, description: "来自会话目标", status: "进行中", source: "agent", createdBy: sid, sessionGoalId: "host-g-1", sessionId: sid, createdAt: "2026-12-17T09:00:00.000Z", updatedAt: "2026-12-17T09:00:00.000Z" },
        { id: "g-2", title: "已归档目标", description: "", status: "已归档", source: "user", createdBy: "user", createdAt: "2026-12-16T09:00:00.000Z", updatedAt: "2026-12-16T09:00:00.000Z", archivedAt: "2026-12-16T10:00:00.000Z" },
      ],
      tasks, events: [],
    }, null, 2) + "\n", "utf8")
    const view = readTasksView(ws)
    assert.equal(view.malformed, false, "夹具台账合法：" + view.trace)
    const gline = renderLedgerGoalsLine(view)
    assert.equal(gline, "工作台账目标：g-1「" + goalTitle + "」进行中 · 在办 8（待办 3·已接手 0·在做 5）", "只投影进行中目标，在办明细只算挂 g-1 的 work 项（不含未归属/已归档）")

    const adCfg = resolveAntiDriftConfig({})
    const ad = renderAntiDriftLine({ sessionId: sid, goal: null, config: adCfg, cwdHint: ws, ledgerGoalLine: gline })
    assert.ok(ad.includes("[thincoder 目标]"), "仍是既有 anti-drift 段")
    assert.ok(ad.includes("（无会话执行目标）"), "无宿主目标时与台账目标明确区分：" + ad)
    assert.ok(ad.includes(gline), "防漂移区必须自动带出台账目标投影：" + ad)
    assert.ok(ad.includes("审计句"), "审计句仍在")

    // 真实 apply：context 回调从 tasks.json 实时读取，无需宿主 goal 服务
    const captured = []
    const tools = { register() { return () => {} }, get() { return undefined; }, getAll() { return [] } }
    const ctx = {
      on() { return () => {} },
      effect(fn) { fn(); return () => {} },
      systemPrompt: { section: () => () => {}, context(o) { captured.push(o); return () => {} } },
      tools,
      get(n) { return n === "tools" ? tools : null },
    }
    applyPlugin(ctx, {})
    const injected = captured[0].text({ agent: { session: { id: sid, header: { cwd: ws } } } })
    assert.ok(injected.includes(gline), "唯一 context 注入必须含台账目标投影：\n" + injected.slice(0, 1200))
    assert.ok(injected.includes("[thincoder 任务台账]"), "既有摘要不得消失")

    // 侧栏底部 DriftBlock：会话执行目标与工作台账目标分列（真实客户端渲染）
    const payload = buildTasksBoardPayload({ ws, sessionId: sid, config: {}, drift: { goal: null, criteria: null, debts: [], pushback: 0 } })
    const client = await renderClientBoard(payload, { sessionId: sid })
    assert.ok(client.text.includes("会话执行目标：（无会话执行目标）"), "侧栏底部应写会话执行目标：\n" + client.text.slice(-700))
    assert.ok(client.text.includes("工作台账目标：g-1「" + goalTitle + "」进行中"), "侧栏底部应自动显示工作台账目标：\n" + client.text.slice(-700))
    assert.ok(!client.text.includes("工作台账目标：g-2"), "已归档目标不进摘要")
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prevHome
    rmSync(ws, { recursive: true, force: true })
  }
})

// ═══════════════ T-52（t-52 · 已完成/归档会话目标不算活跃目标）═══════════════

test("T-52（已完成会话目标过滤）: phase=complete/archived 不算活跃目标；注入/看板不再显示或报缺判据欠账，台账投影仍在", async () => {
  const ws = freshWs()
  const prevHome = process.env.DSH_HOME
  try {
    const sid = "sess-t52-terminal"
    process.env.DSH_HOME = ws
    const agent = { session: { id: sid, header: { cwd: ws } } }
    const mkGoalCtx = (g) => ({ get(name) { if (name !== "goals") return undefined; return { get(an) { return an === agent ? g : null } } } })
    assert.deepEqual(resolveCurrentGoal(mkGoalCtx({ id: "g-1", objective: "已完成目标", phase: "complete" }), agent), { ok: false, why: "no-goal" }, "phase=complete 不再算活跃当前目标")
    assert.deepEqual(resolveCurrentGoal(mkGoalCtx({ id: "g-1", objective: "已归档目标", phase: "archived" }), agent), { ok: false, why: "no-goal" }, "phase=archived 不再算活跃当前目标")
    assert.deepEqual(resolveCurrentGoal(mkGoalCtx({ id: "g-1", objective: "进行中", phase: "active" }), agent), { ok: true, id: "g-1" })
    assert.deepEqual(resolveCurrentGoal(mkGoalCtx({ id: "g-1", objective: "暂停", phase: "paused" }), agent), { ok: true, id: "g-1" }, "paused 仍显示（只有终态被过滤）")
    assert.deepEqual(resolveCurrentGoal(mkGoalCtx({ id: "g-1", objective: "阻塞", phase: "blocked" }), agent), { ok: true, id: "g-1" }, "blocked 仍显示")
    assert.deepEqual(resolveCurrentGoal(mkGoalCtx({ id: "g-1", objective: "旧夹具无 phase" }), agent), { ok: true, id: "g-1" }, "缺 phase 的旧夹具/旧宿主按活跃兼容")

    mkdirSync(join(ws, ".thincoder"), { recursive: true })
    writeFileSync(join(ws, ".thincoder", "tasks.json"), JSON.stringify({
      version: 2, rev: 1,
      goals: [{ id: "g-1", title: "验收夹具", description: "", status: "进行中", source: "user", createdBy: sid, createdAt: "2026-12-18T00:00:00.000Z", updatedAt: "2026-12-18T00:00:00.000Z" }],
      tasks: [], events: [],
    }, null, 2) + "\n", "utf8")
    const completedGoal = { id: "goal-done-1", objective: "已完成的验收临时目标", phase: "complete" }
    const captured = []
    const registered = new Map()
    const tools = { register(t) { registered.set(t.name, t); return () => {} }, get() { return undefined }, getAll() { return [] } }
    const events = {}
    const ctx = {
      on(ev, fn, opts) { (events[ev] ??= []).push({ fn, opts }); return () => {} },
      effect(fn) { const d = fn(); return () => {} },
      systemPrompt: { section: () => () => {}, context(o) { captured.push(o); return () => {} } },
      tools,
      get(n) {
        if (n === "tools") return tools
        if (n === "goals") return { get: (a) => (a === agent ? completedGoal : null) }
        if (n === "agents") return { get: (id) => (id === sid ? agent : null) }
        return null
      },
    }
    applyPlugin(ctx, {})
    const injected = captured[0].text({ agent })
    assert.ok(!injected.includes("已完成的验收临时目标"), "已完成目标不得出现在注入：\n" + injected)
    assert.ok(!injected.includes("目标缺判据"), "已完成目标不得再产生『目标缺判据』欠账：\n" + injected)
    assert.ok(injected.includes("（无会话执行目标）"), "无活跃会话目标时用正确占位：" + injected)
    assert.ok(injected.includes("工作台账目标：g-1「验收夹具」进行中 · 在办 0（待办 0·已接手 0·在做 0）"), "台账只读投影仍应出现：" + injected)
    const tl = registered.get("task_list")
    assert.ok(tl && typeof tl.execute === "function", "真实注册的 task_list 必须可调用")
    const board = await tl.execute({ view: "board" }, { agent })
    assert.ok(!board.includes("已完成的验收临时目标"), "看板防漂移区块不得显示已完成目标：\n" + board.slice(0, 600))
    assert.ok(!board.includes("目标缺判据"), "看板防漂移区块不得报缺判据欠账：\n" + board.slice(0, 600))
    assert.ok(board.includes("当前目标：（无活跃目标）"), "看板防漂移区块应回到无活跃目标：\n" + board.slice(0, 600))
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prevHome
    rmSync(ws, { recursive: true, force: true })
  }
})

// ═══════════════ T-53（t-53 · 任务行显示编号/在做强调 + 时间线排序）═══════════════

test("T-53（任务行可读性与排序）: 每行常显 t-xxx；在做有实心徽标与左侧强调条；侧栏按最近活动时间倒序（不按 priority）", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [
      task("t-459", { status: "待办", priority: 0, owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T03:32:10.643Z", createdAt: "2026-12-18T17:34:26.856Z", title: "待办高优先但较旧" }),
      task("t-456", { status: "在做", priority: -1, owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T06:54:19.686Z", createdAt: "2026-12-18T17:13:37.210Z", startedAt: "2026-12-18T21:04:22.716Z", title: "正在做的任务" }),
      task("t-458", { status: "待办", priority: -1, owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T03:32:10.557Z", createdAt: "2026-12-18T17:14:22.877Z", title: "另一个待办" }),
      task("t-462", { status: "完成", priority: 95, owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T03:32:10.776Z", createdAt: "2026-12-19T02:54:17.222Z", doneAt: "2026-12-19T03:31:37.138Z", evidence: "ok", title: "高优先完成但较早" }),
      task("t-451", { status: "完成", priority: 0, owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T03:32:09.978Z", createdAt: "2026-12-18T16:22:52.721Z", doneAt: "2026-12-18T20:25:55.897Z", evidence: "ok", title: "更早完成" }),
      task("t-455", { status: "完成", priority: -1, owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T06:52:36.280Z", createdAt: "2026-12-18T17:13:37.160Z", doneAt: "2026-12-19T06:52:36.280Z", evidence: "ok", title: "最近完成" }),
    ], 7)
    const p = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    const r = await renderClientBoard(p, { sessionId: "s-1" })
    const rows = collectByClass(r.tree, "tc-tasks-row")
    assert.deepEqual(rows.map((x) => x.props["data-task-id"]), ["t-456", "t-459", "t-458"],
      "未完成行按最近活动时间倒序：在做 t-456 最新排第一；priority=0 的 t-459 不得因优先级插到最前")
    for (const row of rows) {
      const id = row.props["data-task-id"]
      const idEl = collectByClass(row, "tc-tasks-id")[0]
      assert.ok(idEl, "每行必须有编号元素 t-53：" + id)
      assert.equal(treeText(idEl).join(""), id, "编号文案必须等于任务 id：" + id)
      const head = collectByClass(row, "tc-tasks-rowhead")[0]
      assert.ok(treeText(head).join(" ").includes(id), "编号必须在紧凑行头内可见（不是只在 title/aria/data 属性）：" + treeText(head).join(" "))
      const st = collectByClass(row, "tc-tasks-status")[0]
      assert.ok(st, "每行必须有状态胶囊：" + id)
    }
    const doingRow = rows.find((x) => x.props["data-task-id"] === "t-456")
    assert.ok(doingRow.props.className.split(/\s+/).includes("is-doing"), "在做行必须带 is-doing（左侧强调条/边框高亮）")
    const doingBadge = collectByClass(doingRow, "tc-tasks-status")[0]
    assert.ok(doingBadge.props.className.split(/\s+/).includes("is-doing"), "在做状态必须用强调胶囊 is-doing")
    assert.equal(treeText(doingBadge).join(""), "在做", "在做标识文案保持「在做」")
    const todoRow = rows.find((x) => x.props["data-task-id"] === "t-459")
    assert.ok(!todoRow.props.className.split(/\s+/).includes("is-doing"), "非在做行不得套用在做强调")
    assert.equal(treeText(collectByClass(todoRow, "tc-tasks-status")[0]).join(""), "待办")
    assert.ok(r.defaultText.includes("在办 3（待办 2·已接手 0·在做 1）"), "既有在办明细仍在：" + r.defaultText.slice(0, 800))

    // 已完成组：默认折叠；点「完成（3）」展开后同样按最近活动时间倒序（最新在前）
    const doneChip = collectByClass(r.tree, "tc-filter-btn").find((b) => treeText(b).join("") === "完成（3）")
    assert.ok(doneChip, "必须存在 完成（3） 筛选 chip")
    doneChip.props.onClick()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    const r2Tree = r.rerender()
    const doneRows = collectByClass(r2Tree, "tc-tasks-row")
    assert.deepEqual(doneRows.map((x) => x.props["data-task-id"]), ["t-455", "t-462", "t-451"],
      "已完成行也按最近活动时间倒序：t-455(06:52) → t-462(03:31 done / 03:32 updated) → t-451；不按 priority(95/0/-1)；实际树：" + treeText(r2Tree).join("\n").slice(-900))
    for (const row of doneRows) {
      assert.equal(treeText(collectByClass(row, "tc-tasks-id")[0]).join(""), row.props["data-task-id"], "已完成行也常显编号")
      assert.equal(treeText(collectByClass(row, "tc-tasks-status")[0]).join(""), "完成", "已完成行状态胶囊")
    }
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═══════════════ T-54（t-54 · 目标菜单任务数 + 空目标下的未归属任务提示）═══════════════

test("T-54（未归属可见性）: 目标菜单每个目标/未归属显示当前范围任务数；选中空目标时提示另有未归属任务并可一键查看", async () => {
  const ws = freshWs()
  try {
    mkdirSync(join(ws, ".thincoder"), { recursive: true })
    writeFileSync(join(ws, ".thincoder", "tasks.json"), JSON.stringify({
      version: 2, rev: 9,
      goals: [
        { id: "g-1", title: "旧目标（有任务）", description: "", status: "进行中", source: "user", createdBy: "s-1", createdAt: "2026-12-19T00:00:00.000Z", updatedAt: "2026-12-19T12:00:00.000Z" },
        { id: "g-2", title: "新目标（空）", description: "", status: "进行中", source: "agent", createdBy: "s-1", createdAt: "2026-12-20T00:50:00.000Z", updatedAt: "2026-12-20T01:00:00.000Z" },
        { id: "g-3", title: "已完成目标", description: "", status: "已完成", source: "user", createdBy: "s-1", createdAt: "2026-12-18T00:00:00.000Z", updatedAt: "2026-12-18T12:00:00.000Z", doneAt: "2026-12-18T12:00:00.000Z" },
      ],
      tasks: [
        task("t-1", { title: "旧目标下的任务", goalId: "g-1", status: "待办", owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-19T11:00:00.000Z" }),
        task("t-10", { title: "新登记的未归属任务", goalId: null, status: "在做", owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-20T01:05:00.000Z" }),
        task("t-11", { title: "未归属待办", goalId: null, status: "待办", owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-20T01:06:00.000Z" }),
        task("t-12", { title: "未归属已完成", goalId: null, status: "完成", owner: "s-1", createdBy: "s-1", updatedAt: "2026-12-20T01:07:00.000Z", doneAt: "2026-12-20T01:07:00.000Z", evidence: "跑过" }),
        task("t-13", { title: "别人的未归属", goalId: null, status: "待办", owner: "s-other", createdBy: "s-other", updatedAt: "2026-12-20T01:08:00.000Z" }),
      ],
      events: [],
    }, null, 2) + "\n", "utf8")
    const p = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null })
    const r = await renderClientBoard(p, { sessionId: "s-1" })
    // t-55：默认「全部目标」视图——本会话跨 g-1 与未归属的任务全部可见；卡片主目标仍取本会话最近更新的进行中目标 g-2
    const defText = r.defaultText
    assert.ok(defText.includes("目标：全部目标"), "默认目标视图必须是全部目标：\n" + defText.slice(0, 400))
    assert.ok(defText.includes("全部目标视图"), "默认视图必须说明全部目标/卡片关系：\n" + defText.slice(0, 600))
    assert.ok(defText.includes("新目标（空）"), "卡片默认显示本会话最近更新的进行中目标 g-2")
    assert.ok(defText.includes("新登记的未归属任务") && defText.includes("未归属待办") && defText.includes("旧目标下的任务"), "默认全部目标视图必须同时看到 g-1 与未归属任务：\n" + defText.slice(0, 1200))
    assert.ok(!defText.includes("别人的未归属"), "本会话 scope 仍不含他人未归属 t-13")
    assert.equal(collectByClass(r.tree, "tc-tasks-row").map((x) => x.props["data-task-id"]).includes("t-10"), true, "未归属 t-10 默认可见")

    // 目标菜单：每个目标项 / 未归属右侧显示当前范围任务数
    const itemTitle = (b) => treeText(collectByClass(b, "tc-goalitem-title")[0] || []).join("")
    const itemCount = (b) => treeText(collectByClass(b, "tc-goalitem-count")[0] || []).join("")
    const itemByTitle = (tree, title) => collectByClass(tree, "tc-goalitem").find((b) => itemTitle(b) === title)
    const openMenuCounts = (render, tree) => {
      const pick = collectByClass(tree, "tc-goalpick-btn")[0]
      assert.ok(pick, "目标选择器必须存在")
      pick.props.onClick()
      const mt = render.rerender()
      const g1 = itemByTitle(mt, "旧目标（有任务）")
      const g2 = itemByTitle(mt, "新目标（空）")
      const un = itemByTitle(mt, "未归属")
      const all = itemByTitle(mt, "全部目标")
      assert.ok(g1 && g2 && un && all, "菜单必须列出全部目标、进行中目标与未归属")
      return { all: itemCount(all), g1: itemCount(g1), g2: itemCount(g2), un: itemCount(un) }
    }
    assert.deepEqual(openMenuCounts(r, r.tree), { all: "4 条", g1: "1 条", g2: "0 条", un: "3 条" }, "本会话 scope 下：全部目标 4 条（g-1 的 t-1 + 未归属 t-10/t-11/t-12）、g-1 1 条、g-2 0 条、未归属 3 条（不含他人 t-13）")
    // 目标聚焦仍可用：从菜单选空目标 g-2 ⇒ 空态提示另有 3 条未归属任务，可一键切到未归属
    const rMenu = await renderClientBoard(p, { sessionId: "s-1" })
    collectByClass(rMenu.tree, "tc-goalpick-btn")[0].props.onClick()
    let treeMenu = rMenu.rerender()
    const g2Item = itemByTitle(treeMenu, "新目标（空）")
    assert.ok(g2Item, "菜单必须列出 g-2")
    g2Item.props.onClick()
    const treeG2 = rMenu.rerender()
    const hintEls = collectByClass(treeG2, "tc-unassigned-hint")
    assert.equal(hintEls.length, 1, "选中空目标 + 当前范围有未归属任务 ⇒ 必须渲染未归属提示")
    assert.equal(treeText(hintEls[0]).join("").replace(/查看未归属$/, ""), "当前目标在当前范围下暂无任务；另有 3 条未归属任务。", "提示必须写明未归属条数（按当前范围 + 当前筛选）")
    const hintBtn = findButton(treeG2, "查看未归属")
    assert.ok(hintBtn, "提示必须带「查看未归属」按钮")
    assert.equal(collectByClass(treeG2, "tc-tasks-row").length, 0, "选中空目标 g-2 时任务行应为 0")
    // 直接点 g-2 空态里的提示按钮 ⇒ 一键切到未归属（同一 harness 状态）
    hintBtn.props.onClick()
    const treeUn = rMenu.rerender()
    const txtUn = treeText(treeUn).join("\n")
    assert.ok(txtUn.includes("未归属待办") && txtUn.includes("新登记的未归属任务"), "点提示后必须切换到未归属并看到新登记任务：\n" + txtUn.slice(0, 900))
    assert.ok(!txtUn.includes("当前目标在当前范围下暂无任务"), "切到未归属后提示应消失")
    assert.equal(collectByClass(treeUn, "tc-unassigned-hint").length, 0, "未归属视图不再显示未归属提示")
    assert.deepEqual(collectByClass(treeUn, "tc-tasks-row").map((x) => x.props["data-task-id"]), ["t-11", "t-10"], "未归属未完成行按最近活动倒序：t-11 → t-10（已完成组默认折叠）")
    // 范围切到「全部」：未归属计数应含他人 t-13 → 4 条；目标 g-1 仍 1 条、g-2 仍 0 条
    const allScopeBtn = collectByClass(treeUn, "tc-scope-btn").find((b) => treeText(b).join("").startsWith("全部"))
    assert.ok(allScopeBtn, "必须存在全部 scope 按钮")
    allScopeBtn.props.onClick()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    const treeAll = rMenu.rerender()
    assert.deepEqual(openMenuCounts(rMenu, treeAll), { all: "5 条", g1: "1 条", g2: "0 条", un: "4 条" }, "scope=全部 时全部目标 5 条、未归属含他人 t-13 → 4 条；计数随范围更新")
    // 带任务的目标不显示未归属提示（g-1 有 1 条）：从菜单点 g-1
    const mt = rMenu.rerender()
    const g1Item = itemByTitle(mt, "旧目标（有任务）")
    assert.ok(g1Item, "菜单中应有旧目标（菜单已由 openMenuCounts 打开）")
    g1Item.props.onClick()
    const treeG1 = rMenu.rerender()
    const txtG1 = treeText(treeG1).join("\n")
    assert.ok(txtG1.includes("旧目标下的任务"), "切到 g-1 后应看到其任务")
    assert.equal(collectByClass(treeG1, "tc-unassigned-hint").length, 0, "目标自身有任务时不显示未归属提示")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═══════════════ T-55（t-55 · 默认全部目标会话视角 + 防漂移对齐 + 精简载荷/刷新）═══════════════

test("T-55a（会话视角）: 默认全部目标跨目标+未归属全部可见；卡片/底栏/注入与本会话防漂移目标对齐；compact 载荷去掉重复旧面", async () => {
  const ws = freshWs()
  const prevHome = process.env.DSH_HOME
  try {
    const sA = "session-aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"
    const sB = "session-bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb"
    const goal = (id, title, sid, hostId, updatedAt) => ({
      id, title, description: "", status: "进行中", source: "agent", createdBy: sid,
      sessionGoalId: hostId, sessionId: sid, createdAt: updatedAt, updatedAt,
    })
    mkdirSync(join(ws, ".thincoder"), { recursive: true })
    writeFileSync(join(ws, ".thincoder", "tasks.json"), JSON.stringify({
      version: 2, rev: 55,
      goals: [
        goal("g-4", "B 旧目标（全局可靠性）", sB, "host-old-B", "2026-12-19T18:20:50.570Z"),
        goal("g-5", "B 当前后续目标", sB, "host-B", "2026-12-20T15:10:51.863Z"),
        goal("g-6", "A 当前目标（全局最新）", sA, "host-A", "2026-12-20T15:16:15.566Z"),
        goal("g-2", "旧会话遗留目标", "session-old", "host-old", "2026-12-19T17:05:13.128Z"),
      ],
      tasks: [
        task("t-482", { title: "B-g4待办1", goalId: "g-4", status: "待办", owner: sB, createdBy: sB, priority: 3, updatedAt: "2026-12-20T14:00:00.000Z" }),
        task("t-483", { title: "B-g4待办2", goalId: "g-4", status: "待办", owner: sB, createdBy: sB, priority: 2, updatedAt: "2026-12-20T14:01:00.000Z" }),
        task("t-487", { title: "B-g5在做", goalId: "g-5", status: "在做", owner: sB, createdBy: sB, priority: 10, updatedAt: "2026-12-20T15:20:00.000Z" }),
        task("t-488", { title: "B-g5在做2", goalId: "g-5", status: "在做", owner: sB, createdBy: sB, priority: 9, updatedAt: "2026-12-20T15:19:00.000Z" }),
        task("t-489", { title: "B-g5待办", goalId: "g-5", status: "待办", owner: sB, createdBy: sB, priority: 8, updatedAt: "2026-12-20T15:18:00.000Z" }),
        task("t-900", { title: "B-未归属在做", goalId: null, status: "在做", owner: sB, createdBy: sB, updatedAt: "2026-12-20T15:18:30.000Z" }),
        task("t-464", { title: "B-g2已完成", goalId: "g-2", status: "完成", owner: sB, createdBy: sB, updatedAt: "2026-12-19T20:00:00.000Z", doneAt: "2026-12-19T20:00:00.000Z", evidence: "ok" }),
        task("t-470", { title: "A-g6待办", goalId: "g-6", status: "待办", owner: sA, createdBy: sA, priority: 60, updatedAt: "2026-12-20T15:17:00.000Z" }),
        task("t-486", { title: "A-g6在做", goalId: "g-6", status: "在做", owner: sA, createdBy: sA, priority: 70, updatedAt: "2026-12-20T15:18:00.000Z" }),
        task("t-901", { title: "他人-未归属待办", goalId: null, status: "待办", owner: "s-other", createdBy: "s-other", updatedAt: "2026-12-20T15:01:00.000Z" }),
      ],
      events: [],
    }, null, 2) + "\n", "utf8")
    const driftB = { goal: { id: "host-B", objective: "B 会话执行目标" }, criteria: null, debts: [], pushback: 0 }
    const driftA = { goal: { id: "host-A", objective: "A 会话执行目标" }, criteria: null, debts: [], pushback: 0 }
    const pB = buildTasksBoardPayload({ ws, sessionId: sB, config: {}, drift: driftB, compact: true })
    assert.equal(pB.goals.find((g) => g.id === "g-5").sessionGoalId, "host-B", "goalRows 必须暴露 sessionGoalId 供客户端对齐")
    assert.equal(pB.goals.find((g) => g.id === "g-5").sessionId, sB, "goalRows 必须暴露 sessionId 供客户端归属过滤")
    const rB = await renderClientBoard(pB, { sessionId: sB })
    const txtB = rB.defaultText
    assert.ok(txtB.includes("目标：全部目标"), "默认目标视图：全部目标")
    assert.ok(txtB.includes("B 当前后续目标"), "卡片必须取与防漂移 host-B 配对的台账目标 g-5（即使 g-6 全局更新更晚）")
    assert.ok(!txtB.includes("A 当前目标（全局最新）"), "卡片不得被其他会话全局更新的 g-6 抢占")
    assert.ok(txtB.includes("与防漂移状态区对齐") && txtB.includes("g-5"), "默认视图说明卡片与防漂移对齐：" + txtB.slice(0, 900))
    assert.ok(txtB.includes("本会话的目标以「本会话」徽标标注"), "t-56：全部目标视图说明必须标注本会话目标：" + txtB.slice(0, 900))
    // 默认卡片 g-5；列表包含 g-4、g-5 与未归属；行内显示所属目标
    const rowsB = collectByClass(rB.tree, "tc-tasks-row")
    const idsB = rowsB.map((x) => x.props["data-task-id"])
    for (const id of ["t-487", "t-488", "t-489", "t-482", "t-483", "t-900"]) assert.ok(idsB.includes(id), "默认全部目标视图必须显示本会话跨目标/未归属任务 " + id + "：" + JSON.stringify(idsB))
    assert.ok(!idsB.includes("t-470") && !idsB.includes("t-486") && !idsB.includes("t-901"), "本会话 scope 不混入其他会话未完成项")
    assert.ok(txtB.includes("在办 6（待办 3·已接手 0·在做 3）"), "在办明细跨目标+未归属累计：" + txtB.slice(0, 1200))
    assert.equal(treeText(collectByClass(rowById(rB.tree, "t-482"), "tc-tasks-goal")[0]).join(""), "g-4", "行内目标徽标 g-4")
    assert.equal(treeText(collectByClass(rowById(rB.tree, "t-487"), "tc-tasks-goal")[0]).join(""), "g-5", "行内目标徽标 g-5")
    assert.equal(treeText(collectByClass(rowById(rB.tree, "t-900"), "tc-tasks-goal")[0]).join(""), "未归属", "行内目标徽标 未归属")
    // t-56：全部目标视图下标注目标归属——本会话目标（g-4/g-5）带「本会话」徽标；未归属任务不带归属徽标
    const ownBadge = (row) => collectByClass(row, "tc-tasks-goal-own")[0]
    assert.equal(treeText(ownBadge(rowById(rB.tree, "t-482"))).join(""), "本会话", "g-4 属于会话 B ⇒ 本会话")
    assert.ok(ownBadge(rowById(rB.tree, "t-482")).props.className.includes("own"), "本会话徽标带 own 样式")
    assert.equal(treeText(ownBadge(rowById(rB.tree, "t-487"))).join(""), "本会话", "g-5 属于会话 B ⇒ 本会话")
    assert.equal(ownBadge(rowById(rB.tree, "t-900")), undefined, "未归属任务不标会话归属徽标")
    // 已完成组同样跨目标：筛选完成可见 g-2 下的 t-464
    const doneChipB = collectByClass(rB.tree, "tc-filter-btn").find((b) => treeText(b).join("") === "完成（1）")
    assert.ok(doneChipB, "本会话已完成 chip 计数 1（t-464）")
    doneChipB.props.onClick()
    const treeBdone = rB.rerender()
    const doneRow = rowById(treeBdone, "t-464")
    assert.ok(doneRow, "已完成组跨目标可见旧 g-2 的 t-464")
    assert.equal(treeText(collectByClass(doneRow, "tc-tasks-goal")[0]).join(""), "g-2")
    assert.equal(treeText(collectByClass(doneRow, "tc-tasks-goal-own")[0]).join(""), "其他会话", "旧 g-2 属旧会话，即使任务 owner 是 B 也标其他会话目标")
    // 底栏只投影本会话目标：B 含 g-5/g-4，不含 A 的 g-6
    assert.ok(txtB.includes("工作台账目标：g-5「B 当前后续目标」进行中；g-4「B 旧目标（全局可靠性）」进行中"), "B 底栏只列本会话进行中目标：" + txtB.slice(-600))
    assert.ok(!txtB.includes("g-6「A 当前目标"), "B 底栏不得混入 A 的 g-6")

    // 待接手 scope：不切目标，也能看到其他会话跨目标/未归属未完成项
    const rClaim = await renderClientBoard(pB, { sessionId: sB })
    const claimBtnScope = collectByClass(rClaim.tree, "tc-scope-btn").find((b) => treeText(b).join("").startsWith("待接手"))
    assert.ok(claimBtnScope, "存在待接手 scope")
    claimBtnScope.props.onClick()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    const treeClaim = rClaim.rerender()
    const txtClaim = treeText(treeClaim).join("\n")
    assert.ok(txtClaim.includes("A-g6在做") && txtClaim.includes("A-g6待办") && txtClaim.includes("他人-未归属待办"), "待接手视图无需切目标即可看到其他会话跨目标+未归属未完成项：\n" + txtClaim.slice(0, 1400))
    // 目标聚焦仍可用：选 g-5 只显示 g-5 三件
    const rFocus = await renderClientBoard(pB, { sessionId: sB })
    collectByClass(rFocus.tree, "tc-goalpick-btn")[0].props.onClick()
    let mtFocus = rFocus.rerender()
    const pickItem = (tree, title) => collectByClass(tree, "tc-goalitem").find((b) => treeText(collectByClass(b, "tc-goalitem-title")[0] || []).join("") === title)
    // t-56：目标菜单逐项标注归属（本会话 / 其他会话）
    const menuOwn = (b) => treeText(collectByClass(b, "tc-goalitem-own")[0] || []).join("")
    assert.equal(menuOwn(pickItem(mtFocus, "B 当前后续目标")), "本会话", "菜单 g-5 标注本会话")
    assert.equal(menuOwn(pickItem(mtFocus, "B 旧目标（全局可靠性）")), "本会话", "菜单 g-4 标注本会话（即使宿主已完成）")
    assert.equal(menuOwn(pickItem(mtFocus, "A 当前目标（全局最新）")), "其他会话", "菜单 g-6 标注其他会话")
    pickItem(mtFocus, "B 当前后续目标").props.onClick()
    const treeFocus = rFocus.rerender()
    assert.deepEqual(collectByClass(treeFocus, "tc-tasks-row").map((x) => x.props["data-task-id"]).sort(), ["t-487", "t-488", "t-489"], "目标聚焦 g-5 只显示 g-5 未完成任务")
    assert.ok(!treeText(treeFocus).join("\n").includes("全部目标视图"), "目标聚焦时不显示全部目标说明")
    const fRows = collectByClass(treeFocus, "tc-tasks-row")
    assert.equal(collectByClass(fRows[0], "tc-tasks-goal").length, 0, "单目标聚焦时行内省略冗余目标徽标")

    // 会话 A：卡片取 host-A 配对 g-6；底栏只列 A 的 g-6；不混入 B 的 g-5/g-4
    const pA = buildTasksBoardPayload({ ws, sessionId: sA, config: {}, drift: driftA, compact: true })
    const rA = await renderClientBoard(pA, { sessionId: sA })
    assert.ok(rA.defaultText.includes("A 当前目标（全局最新）"), "A 卡片取 g-6")
    assert.ok(!rA.defaultText.includes("B 当前后续目标」进行中") || rA.defaultText.includes("卡片显示与防漂移状态区对齐的当前会话执行目标（g-6）"), "A 卡片为 g-6")
    assert.ok(rA.defaultText.includes("工作台账目标：g-6「A 当前目标（全局最新）」进行中"), "A 底栏只列 own g-6：" + rA.defaultText.slice(-500))
    assert.ok(!rA.defaultText.includes("g-5「B 当前后续目标」进行中") && !rA.defaultText.includes("g-4「B 旧目标"), "A 底栏不混入 B 目标")

    // 服务端注入投影：同 view 按 sessionId 过滤（B 只投 g-5/g-4；A 只投 g-6）
    const view = readTasksView(ws)
    const lineB = renderLedgerGoalsLine(view, { sessionId: sB })
    assert.ok(lineB.includes("g-5「B 当前后续目标」进行中") && lineB.includes("g-4「B 旧目标（全局可靠性）」进行中"), "B 注入投影只列本会话进行中目标：" + lineB)
    assert.ok(!lineB.includes("g-6"), "B 注入投影不得含 A 的 g-6")
    const lineA = renderLedgerGoalsLine(view, { sessionId: sA })
    assert.ok(lineA.includes("g-6「A 当前目标（全局最新）」进行中") && !lineA.includes("g-5") && !lineA.includes("g-4"), "A 注入投影只列 own g-6：" + lineA)
    // 真实 applyPlugin context 注入走同一过滤（B 会话）
    if (prevHome === undefined) delete process.env.DSH_HOME
    process.env.DSH_HOME = ws
    const captured = []
    const tools = { register() { return () => {} }, get() { return undefined; }, getAll() { return [] } }
    const ctx = {
      on() { return () => {} }, effect(fn) { fn(); return () => {} },
      systemPrompt: { section: () => () => {}, context(o) { captured.push(o); return () => {} } }, tools,
      get(n) { return n === "tools" ? tools : n === "goals" ? { get: () => ({ id: "host-B", objective: "B 会话执行目标" }) } : n === "agents" ? { get: (id) => (id === sB ? { session: { id: sB, header: { cwd: ws } } } : null) } : null },
    }
    applyPlugin(ctx, {})
    const injected = captured[0].text({ agent: { session: { id: sB, header: { cwd: ws } } } })
    assert.ok(injected.includes("工作台账目标：g-5「B 当前后续目标」进行中") && !injected.includes("g-6「A 当前目标"), "真实注入只投影 B 自己的台账目标：" + injected.slice(0, 1000))

    // compact 载荷：保留新版所需字段，去掉 ledger/views/sections 重复旧面；旧调用默认仍完整
    const full = buildTasksBoardPayload({ ws, sessionId: sA, config: {}, drift: null })
    const lean = buildTasksBoardPayload({ ws, sessionId: sA, config: {}, drift: null, compact: true })
    assert.equal(lean.ledger, undefined, "compact 不含旧 ledger 大对象")
    assert.equal(lean.views, undefined, "compact 不含旧 views 三份重复行")
    assert.equal(lean.sections, undefined, "compact 不含旧 sections")
    assert.deepEqual(lean.scopes, full.scopes, "compact scopes 计数与完整载荷一致")
    assert.equal(lean.defaultScope, full.defaultScope)
    assert.deepEqual(lean.tasks.map((t) => t.id), full.tasks.map((t) => t.id), "compact tasks 同序同量")
    assert.ok(lean.goals.length === full.goals.length && lean.goals.every((g) => "sessionGoalId" in g && "sessionId" in g), "compact goals 含关联键字段")
    assert.ok(JSON.stringify(lean).length * 2 < JSON.stringify(full).length, "compact 体积必须显著小于完整旧载荷（实测 lean=" + JSON.stringify(lean).length + " full=" + JSON.stringify(full).length + "）")
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prevHome
    rmSync(ws, { recursive: true, force: true })
  }
})

test("T-55b（刷新）: 看板请求走 compact + no-store；刷新按钮立即发起新请求、显示刷新中并应用最新 rev；过期慢响应不覆盖新响应", async () => {
  const ws = freshWs()
  try {
    seedLedger(ws, [task("t-1", { status: "待办", owner: "s-1", createdBy: "s-1", title: "刷新测试任务" })], 0)
    const baseP = buildTasksBoardPayload({ ws, sessionId: "s-1", config: {}, drift: null, compact: true })
    const calls = []
    // 各请求捕获自己的 seq，用于返回对应 rev 并模拟乱序返回
    const makeResp = (seq) => Promise.resolve({ status: 200, json: () => Promise.resolve({ ...baseP, rev: 100 + seq }) })
    const fetchQueue = []
    const fetchImpl2 = (url, init) => {
      const seq = calls.length + 1
      calls.push({ url: String(url), init: init || {} })
      let resolve
      const p = new Promise((res) => { resolve = res })
      fetchQueue.push({ resolve, seq })
      return p.then(() => makeResp(seq))
    }
    let pollFn = null
    const r = await renderClientBoard(baseP, { sessionId: "s-1", fetchImpl: fetchImpl2, setInterval: (fn) => { pollFn = fn; return 1; }, clearInterval: () => {} })
    for (let i = 0; i < 30; i++) await Promise.resolve()
    assert.equal(calls.length, 1, "挂载时发起一次 /tasks 请求")
    assert.equal(calls[0].url, "/thincoder-suite/api/tasks?sessionId=s-1&compact=1", "GET /tasks 必须带 compact=1：" + calls[0].url)
    assert.equal(calls[0].init.method, "GET")
    assert.equal(calls[0].init.cache, "no-store", "GET 必须显式 no-store 绕过 HTTP 缓存")
    fetchQueue.shift().resolve()
    for (let i = 0; i < 30; i++) await Promise.resolve()
    let tree = r.rerender()
    assert.ok(treeText(tree).join("\n").includes("rev 101"), "首屏加载 rev 101：" + treeText(tree).join("\n").slice(0, 120))
    const refreshBtn = findButton(tree, "刷新")
    assert.ok(refreshBtn, "首屏加载完成后刷新按钮文案为「刷新」")
    refreshBtn.props.onClick()
    assert.equal(calls.length, 2, "点击刷新必须立即发起第二次请求（不等 15s 轮询/不依赖重开面板）")
    assert.equal(calls[1].url, "/thincoder-suite/api/tasks?sessionId=s-1&compact=1")
    tree = r.rerender()
    const busyBtn = findButton(tree, "刷新中…")
    assert.ok(busyBtn, "刷新进行中按钮必须显示「刷新中…」反馈")
    assert.equal(busyBtn.props.disabled, true, "刷新中按钮禁用，防重复点击")
    // 刷新请求（seq2）未回时，模拟 15s 轮询触发 seq3；让 seq3 先返回、seq2 后返回（乱序）⇒ 只应用 seq3 的 rev 103
    assert.equal(typeof pollFn, "function", "挂载后应注册轮询函数")
    pollFn()
    assert.equal(calls.length, 3, "轮询触发第三次请求")
    const q3 = fetchQueue.find((x) => x.seq === 3); const q2 = fetchQueue.find((x) => x.seq === 2)
    assert.ok(q2 && q3, "seq2 与 seq3 两个在飞请求都在队列")
    q3.resolve()
    for (let i = 0; i < 30; i++) await Promise.resolve()
    tree = r.rerender()
    assert.ok(treeText(tree).join("\n").includes("rev 103"), "新的 seq3 响应先到 ⇒ 显示 rev 103：" + treeText(tree).join("\n").slice(0, 150))
    assert.ok(findButton(tree, "刷新"), "刷新完成后按钮恢复为「刷新」")
    q2.resolve()
    for (let i = 0; i < 30; i++) await Promise.resolve()
    tree = r.rerender()
    const txtAfter = treeText(tree).join("\n")
    assert.ok(txtAfter.includes("rev 103") && !txtAfter.includes("rev 102"), "过期慢响应 seq2 必须被丢弃，不得回退/覆盖 rev103：" + txtAfter.slice(0, 150))
    assert.equal(findButton(tree, "刷新").props.disabled, false, "刷新完成后按钮恢复可点")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═══════════════ T-56（t-56 · 宿主目标完成/暂停/恢复自动回写台账目标状态）═══════════════

test("T-56（目标状态回写）: 宿主 update_goal 暂停/恢复/完成自动回写关联台账目标；幂等/失败不阻断/不越权/不改无关目标", async () => {
  const ws = freshWs()
  try {
    // 1) 纯映射 + 同步助手：新增台账状态「已暂停」，只更新已有链接目标，走唯一写门
    assert.equal(ledgerStatusForHostPhase("active"), "进行中", "active → 进行中")
    assert.equal(ledgerStatusForHostPhase("paused"), "已暂停", "paused → 已暂停")
    assert.equal(ledgerStatusForHostPhase("complete"), "已完成", "complete → 已完成")
    assert.equal(ledgerStatusForHostPhase("archived"), "已归档", "archived → 已归档")
    assert.equal(ledgerStatusForHostPhase("blocked"), null, "blocked 未定义映射 ⇒ 不写（不猜）")
    assert.ok(GOAL_STATUSES.includes("已暂停"), "台账 GOAL_STATUSES 包含已暂停")
    const sid = "sess-t56-helper"
    const ensured = ensureLedgerGoalForSessionGoal({ ws, sessionId: sid, sessionGoalId: "host-t56-1", title: "宿主状态同步测试" })
    assert.equal(ensured.ok, true)
    const gid = ensured.id
    const otherGoal = ensureLedgerGoalForSessionGoal({ ws, sessionId: sid, sessionGoalId: "host-t56-other", title: "无关目标" })
    assert.equal(otherGoal.ok, true)
    let v = readTasksView(ws)
    const rev0 = v.rev
    // 暂停：进行中 → 已暂停，写门事件/rev 原子递增
    let s = syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: "host-t56-1", hostPhase: "paused" })
    assert.equal(s.ok, true); assert.equal(s.changed, true); assert.equal(s.status, "已暂停"); assert.equal(s.goalId, gid)
    v = readTasksView(ws)
    assert.equal(v.goals.find((g) => g.id === gid).status, "已暂停")
    assert.equal(v.goals.find((g) => g.id === otherGoal.id).status, "进行中", "无关目标不得被改")
    assert.equal(v.rev, rev0 + 1, "状态变化恰递增一次 rev")
    const evPaused = v.events.at(-1)
    assert.equal(evPaused.type, "goal_status_changed")
    assert.equal(evPaused.goalId, gid); assert.equal(evPaused.statusBefore, "进行中"); assert.equal(evPaused.statusAfter, "已暂停")
    assert.ok(String(evPaused.note || "").includes("自动同步宿主目标状态：paused"), "事件 note 说明来自宿主 paused：" + evPaused.note)
    // 幂等：已暂停再 paused ⇒ 零写入（rev 不变、事件不增）
    const revPaused = v.rev; const evLen = v.events.length
    s = syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: "host-t56-1", hostPhase: "paused" })
    assert.equal(s.ok, true); assert.equal(s.changed, false)
    v = readTasksView(ws)
    assert.equal(v.rev, revPaused, "同状态重复同步不写盘")
    assert.equal(v.events.length, evLen, "同状态重复同步不追加事件")
    // 恢复：已暂停 → 进行中
    s = syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: "host-t56-1", hostPhase: "active" })
    assert.equal(s.ok, true); assert.equal(s.changed, true); assert.equal(s.status, "进行中")
    v = readTasksView(ws); assert.equal(v.goals.find((g) => g.id === gid).status, "进行中")
    // 完成：进行中 → 已完成，写 doneAt
    s = syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: "host-t56-1", hostPhase: "complete" })
    assert.equal(s.ok, true); assert.equal(s.changed, true); assert.equal(s.status, "已完成")
    v = readTasksView(ws)
    const doneGoal = v.goals.find((g) => g.id === gid)
    assert.equal(doneGoal.status, "已完成"); assert.ok(doneGoal.doneAt, "完成同步写 doneAt")
    // 拒绝/跳过方向：未知 phase、错会话、无链接目标均零写入
    const revEnd = v.rev
    s = syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: "host-t56-1", hostPhase: "blocked" })
    assert.equal(s.ok, true); assert.equal(s.changed, false); assert.equal(s.skipped, true); assert.equal(s.code, "phase-not-mapped")
    s = syncLedgerGoalStatusForHost({ ws, sessionId: "sess-other", sessionGoalId: "host-t56-1", hostPhase: "paused" })
    assert.equal(s.ok, true); assert.equal(s.changed, false); assert.equal(s.code, "goal-not-linked", "错会话不得改别人的关联目标")
    s = syncLedgerGoalStatusForHost({ ws, sessionId: sid, sessionGoalId: "host-no-such", hostPhase: "paused" })
    assert.equal(s.ok, true); assert.equal(s.changed, false); assert.equal(s.code, "goal-not-linked", "不自动新建目标")
    assert.equal(readTasksView(ws).rev, revEnd, "所有跳过/拒绝分支零写入")

    // 2) 真实 applyPlugin post-execute 接线：update_goal pause/resume/complete 成功 ⇒ 回写；失败工具不回写
    const sidHook = "sess-t56-hook"
    const hookGoal = ensureLedgerGoalForSessionGoal({ ws, sessionId: sidHook, sessionGoalId: "host-live-t56", title: "Hook 同步目标" })
    assert.equal(hookGoal.ok, true)
    const hostGoal = { id: "host-live-t56", objective: "Hook 同步目标", phase: "active" }
    const events = {}
    const tools = { register() { return () => {}; }, get() { return undefined; }, getAll() { return [] } }
    const ctx = {
      on(ev, fn, opts) { (events[ev] ??= []).push({ fn, opts }); return () => {}; },
      effect(fn) { fn(); return () => {}; },
      systemPrompt: { section: () => () => {}, context() { return () => {}; } },
      tools,
      get(n) { if (n === "tools") return tools; if (n === "goals") return { get: () => hostGoal }; return null; },
    }
    applyPlugin(ctx, {})
    const agent = { session: { id: sidHook, header: { cwd: ws } } }
    const runPost = async (name, args, result) => {
      for (const h of events["tools/post-execute"] ?? []) await h.fn({ agent, name, arguments: args }, result, async () => ({ kind: "accept" }))
    }
    const linked = () => readTasksView(ws).goals.find((g) => g.sessionGoalId === "host-live-t56")
    assert.equal(linked().id, hookGoal.id)
    // pause：不带 goal_id、结果也无 id ⇒ 执行前宿主当前 goal id 兜底；台账状态自动变已暂停
    await runPost("update_goal", { action: "pause" }, { isError: false, value: {} })
    assert.equal(linked().status, "已暂停", "真实 update_goal pause 成功后自动回写已暂停")
    // resume：显式 goal_id
    await runPost("update_goal", { action: "resume", goal_id: "host-live-t56" }, { isError: false, value: {} })
    assert.equal(linked().status, "进行中", "真实 update_goal resume 成功后自动回写进行中")
    // complete：无 goal_id，结果带 id（extractGoalId 二级回落）
    await runPost("update_goal", { action: "complete" }, { isError: false, value: { goal: { id: "host-live-t56", phase: "complete" } } })
    assert.equal(linked().status, "已完成", "真实 update_goal complete 成功后自动回写已完成")
    assert.ok(linked().doneAt, "完成回写写 doneAt")
    // 失败的 update_goal（isError=true）不触发回写
    const revBeforeBad = readTasksView(ws).rev
    await runPost("update_goal", { action: "pause", goal_id: "host-live-t56" }, { isError: true, value: {} })
    assert.equal(linked().status, "已完成", "失败工具不改台账状态")
    assert.equal(readTasksView(ws).rev, revBeforeBad, "失败工具零写入")
    // ledger.mode=off：不自动回写
    const eventsOff = {}
    const ctxOff = {
      on(ev, fn, opts) { (eventsOff[ev] ??= []).push({ fn, opts }); return () => {}; },
      effect(fn) { fn(); return () => {}; },
      systemPrompt: { section: () => () => {}, context() { return () => {}; } },
      tools,
      get(n) { if (n === "tools") return tools; if (n === "goals") return { get: () => hostGoal }; return null; },
    }
    applyPlugin(ctxOff, { ledger: { mode: "off" } })
    const revBeforeOff = readTasksView(ws).rev
    for (const h of eventsOff["tools/post-execute"] ?? []) await h.fn({ agent, name: "update_goal", arguments: { action: "pause", goal_id: "host-live-t56" } }, { isError: false, value: {} }, async () => ({ kind: "accept" }))
    assert.equal(readTasksView(ws).rev, revBeforeOff, "ledger.mode=off 时宿主工具不触发台账写")
    assert.equal(linked().status, "已完成", "mode=off 不改状态")
  } finally { rmSync(ws, { recursive: true, force: true }) }
})

// ═══════════════ 腿部收口（37 条 = T-1…T-20 整 20 条 + T-4 拆 a/b 多出 1 条 = 21 + v3-1…v3-7 共 7 条 = 28 + T-50 口径回归 1 条 = 29 + T-51a/T-51b 目标桥接 2 条 = 31 + T-52 终态目标过滤 1 条 = 32 + T-53 行编号/在做强调/时间线排序 1 条 = 33 + T-54 未归属可见性 1 条 = 34 + T-55a/T-55b 会话视角/刷新 2 条 = 36 + T-56 目标状态回写 1 条 = 37；**T-19 未拆**；批 43 的 T-4c/T-4d/T-4e/T-4f 并入 T-4b/T-5，批 44 的 T-9d/T-9e/T-9h/T-9f/T-9g 并入 T-9，均不新增顶层 `test(`） ═══════════════
