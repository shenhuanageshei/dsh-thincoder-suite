// config-store.mjs — 全局 user 层配置的磁盘存储与合并（二期，docs/2026-09-02-settings-ui-design.md §2/§3.1）。
// 纯 fs helper（零新增依赖）：user 层 = $DSH_HOME/.thincoder/config.json（与 F10 token-store
// 同目录不同文件，实施确认项 6 已核对无并发冲突——设计-tokens.json 键控 sessionId，本文件
// 是单一整配置，写入互不接触）。语义：
// - base = 插件 cordis.patch.yml entry config（启动快照，apply 收到的 rawConfig）——本模块不动它；
// - user 层 = config.json 的 .config（UI 可编辑，字段级覆盖 base；缺失/损坏 → null = 无 user 层，
//   回落 base，N3 fail-safe）；
// - effective = mergeGlobalConfig(base, user)（字段级白名单合并）——所有 host 消费点经
//   effectiveGlobalConfig() 在每次评审/工具调用时读取合并（改动立即生效，U5）。
//
// 仿 token-store 的结构与惯例：
// - resolveConfigStorePath(dshHomeOverride, cwdHint)：路径解析注入缝（dshHomeOverride = 测试注入
//   的 DSH_HOME 目录；缺省 process.env.DSH_HOME → 从 cwdHint/process.cwd() 向上探测 profile 根
//   （同含 sessions/ 与 settings.yaml 的最近上级）→ 全缺 null（调用方各自 fail-safe）。
// - loadUserConfig：try/catch，缺失/损坏/非对象 → null（N3：损坏视为无 user 层，不崩溃）。
// - saveUserConfig：mkdir + tmp+rename 原子写（对齐 super-injector 惯例；rename 白名单错误有界
//   重试——批 20）+ try/catch warn 不抛。
// - clearUserConfig：删文件（缺失或已被并发删走均视为已清空；rename 走同一重试原语——批 20）。
// - mergeGlobalConfig(base, user)：字段级白名单浅合并（不动 base 对象）：
//     advisor.round1/convergence（组内字段级 provider/model/effort/timeoutMs/runner）、
//     advisor.includeProjectGuide、advisor.maxOutputTokens（R1 §3.6）、
//     advisor.contextTokens（批 5 FR-CB5——模型窗口手配键，语义 = 窗口非判死线）、
//     consultModels（整体替换）、engCoderMaxTokens/engCoderEffort、
//     dshBackgroundTimeoutMs（R5 §7.2）、consultTimeoutMs/engTokenTtlMs（D-29——本批由
//     「base 专属」移入白名单）、ledger（批 36：个人任务台账的开关与话术模板）、
//     antigravityCli（批 49 全局节——字段级白名单）；
//   未知字段不合并（白名单）；base 的非白名单键（engineering/legacy advisor.provider 等）
//   原样保留——合并只叠加 user 层，不改 entry base 语义。
// 文件格式：{ "version": 1, "config": { ... } }（§2 示例）。
// F12（docs/2026-09-02-session-state-stages-design.md §2.2）：路径解析抽公共 lib/dsh-home.mjs
// （与 token-store 各一份的重复实现单一化，行为零变化）；saveUserConfig 的 tmp+rename 原子写
// 抽为 dsh-home.writeFileAtomic 共用 helper（本文件原为三处 store 中唯一原子写的，现单一化）。
// R5 §7.2（D-27）：dsh 后台任务兜底截止 dshBackgroundTimeoutMs——插件全局配置（顶层字段，
// 三机制共享：advisor dsh 评审循环 / escalate background / eng background 的挂死兜底 deadline）。
// 值定义 + 运行时解析放本文件（生效全局配置访问域——effectiveGlobalConfig 的姊妹 helper；
// advisor/escalate/eng 三机制统一从这里读，单一事实源防 D-13 类三面漂移）。

import { chmodSync, constants as fsConstants, copyFileSync, existsSync, readFileSync, rmSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { basename, dirname, join } from "node:path"
import { pickDshHome, renameSyncWithRetry, writeFileAtomic } from "./dsh-home.mjs"

const STORE_VERSION = 1
const STORE_SUBDIR = ".thincoder"
const STORE_FILE = "config.json"

const warn = (m) => console.warn("[thincoder-suite] " + m)

// ————————————— D-29：两个「只存在于 entry base」的键进 user 层白名单 —————————————
// 缺口（2026-09-11 用户实测）：consultTimeoutMs（会诊各模型看门狗）与 engTokenTtlMs
// （design token 有效期）运行时都读得到配置，且都被本文件 mergeGlobalConfig 白名单排除
// ——结果是它们**只能**在 entry base（cordis.patch.yml）里改，设置页改不动。
// 用户侧实测后果：会诊里慢/挂的模型把整轮吊满缺省 600000（10min）；design token 每 1h
// 过期，而 token 只能在新一次设计评审里重铸 → 反复重评审。
// ↑ **历史叙事（D-29 时代，因果留档，勿据它推断现行语义）**：其中「token 只能在新一次
//   设计评审里重铸」这一半已被 **D-30 FR-T5 的续期路径消除**——过期时先重算设计文档集
//   指纹，**文档集未变则同一 uuid 自动续期**（零评审成本；实现在 eng.mjs 过期子分支 +
//   lib/doc-hash.mjs）。仍指向「重跑设计评审」的只剩：文档已变更（含文档不可读 → 按已变更
//   fail-closed）/ 评审未绑定指纹 / 记录不完整（有指纹缺 docPaths）/ 旧三段式令牌（一次性
//   升级代价）。上述「反复重评审」的痛点由此不再成立。
// 修法＝把两键补进 merge 白名单（值域校验与运行时回落共用本文件单一事实源，
// 对齐 dshBackgroundTimeoutMs 三面同步先例 N-5/US-10）：index.mjs PUT 校验 ⊕ 本文件
// mergeGlobalConfig 白名单 ⊕ 运行时读取（consult.mjs:115 / advisor.mjs:677）。
// 注意：缺省值本身未在 D-29 本批改动——consult 仍 600000、engTokenTtlMs 当时仍 3600000
//（改缺省属语义变更，走后续批次）；本批只让它们**可配**。
// D-30 已兑现上述「后续批次」（FR-T4）：design token 缺省改为 **7d**
//（实现在 advisor.mjs：TOKEN_TTL_DEFAULT_MS = 7*24*3600*1000；entry base 的
// cordis.patch.yml engTokenTtlMs 同步改为 604800000，决策 D11）。consultTimeoutMs 缺省
// 在 D-30 未变，仍为 600000。

/** consultTimeoutMs 只认 30000..3600000 的整数（30s..1h；与 dshBackgroundTimeoutMs 同域）。 */
export const CONSULT_TIMEOUT_MIN_MS = 30_000
export const CONSULT_TIMEOUT_MAX_MS = 3_600_000
// 缺省 600000（10min）——**移植远端分叉 7b6a845（v0.9.3）的真增量**：该提交与本仓 D-29
// 是同一件修复（consultTimeoutMs 用户层化）的两次独立实现。本仓只取它的**结构**——
// 把看门狗预算解析提到本文件单一事实源（resolveConsultTimeoutMs，见下方）；**值域不跟随**
// 远端：远端 MIN 选 60000 是它独立选的，抬到 60000 会让已发布并测试过的合法用户配置
// （30000..59999，批 1 / D-29 的 CONSULT_TIMEOUT_MIN_MS=30000）静默变非法而回落缺省
// ——那是行为回归。故 MIN/MAX 继续复用批 1 已发布的两常量，不重复声明。
export const CONSULT_TIMEOUT_DEFAULT_MS = 600_000

/** consultTimeoutMs 值域校验（PUT 白名单面与运行时回落共用单一事实源）。 */
export function isValidConsultTimeoutMs(v) {
  return typeof v === "number" && Number.isFinite(v) && Number.isInteger(v)
    && v >= CONSULT_TIMEOUT_MIN_MS && v <= CONSULT_TIMEOUT_MAX_MS
}

/** engTokenTtlMs 只认 600000..2592000000 的整数（10min..30d）。 */
export const ENG_TOKEN_TTL_MIN_MS = 600_000
export const ENG_TOKEN_TTL_MAX_MS = 2_592_000_000

/** engTokenTtlMs 值域校验（PUT 白名单面与运行时回落共用单一事实源）。 */
export function isValidEngTokenTtlMs(v) {
  return typeof v === "number" && Number.isFinite(v) && Number.isInteger(v)
    && v >= ENG_TOKEN_TTL_MIN_MS && v <= ENG_TOKEN_TTL_MAX_MS
}

// ————————————— R5 §7.2（D-27）：dsh 后台任务兜底截止（dshBackgroundTimeoutMs） —————————————
// 挂死兜底（设计 §7.2：覆盖全部三条后台 dsh 路径——advisor dsh 循环 / escalate background /
// eng background）：后台 dsh 任务有兜底 deadline（防子代理挂起 / llm.stream 挂起导致 job 永悬），
// 到点 abort（子代理 abort / 流 abort）+ 超时信封（partial 保留）。缺省 1_800_000（30min），
// 合法 60_000..3_600_000。三面白名单同步（N-5/US-10）：index.mjs PUT 校验 ⊕ 本文件
// mergeGlobalConfig 白名单 ⊕ 本文件 resolveDshBackgroundTimeoutMs 运行时读取（越界回落缺省+告警）。
export const DSHS_BACKGROUND_TIMEOUT_MIN_MS = 60_000
export const DSHS_BACKGROUND_TIMEOUT_MAX_MS = 3_600_000
export const DSHS_BACKGROUND_TIMEOUT_DEFAULT_MS = 1_800_000

/** dshBackgroundTimeoutMs 只认 60000..3600000 的整数（PUT 白名单面与运行时回落共用单一事实源）。 */
export function isValidDshBackgroundTimeoutMs(v) {
  return typeof v === "number" && Number.isFinite(v) && Number.isInteger(v)
    && v >= DSHS_BACKGROUND_TIMEOUT_MIN_MS && v <= DSHS_BACKGROUND_TIMEOUT_MAX_MS
}

/**
 * 运行时解析 dshBackgroundTimeoutMs（§7.2）：未配 → 缺省 1_800_000（30min）；非法 → 回落
 * 缺省并 console.warn 响亮告警（N4 先例：非法配置值不砖化后台派发，回落+可见）。
 * 运行时宽容正整数值域（对齐 resolveCodexBudgetCapMs 先例）：正整数值即生效——测试/手编
 * 小值可驱动兜底 deadline（PUT 面仍按 60000..3600000 收口用户可配范围）；非整数/非正 → 回落。
 * @param {object} config — 生效全局配置（effectiveGlobalConfig 输出）
 * @returns {number} 生效的后台 dsh 任务兜底截止（毫秒）
 */
export function resolveDshBackgroundTimeoutMs(config) {
  const raw = (config && typeof config === "object" && !Array.isArray(config))
    ? config.dshBackgroundTimeoutMs
    : undefined
  if (raw === undefined || raw === null) return DSHS_BACKGROUND_TIMEOUT_DEFAULT_MS
  if (Number.isInteger(raw) && raw > 0) return raw
  warn("dshBackgroundTimeoutMs " + JSON.stringify(raw)
    + " 非法（需要 " + DSHS_BACKGROUND_TIMEOUT_MIN_MS + ".." + DSHS_BACKGROUND_TIMEOUT_MAX_MS
    + " 的整数）——回落缺省 " + DSHS_BACKGROUND_TIMEOUT_DEFAULT_MS)
  return DSHS_BACKGROUND_TIMEOUT_DEFAULT_MS
}

/**
 * 运行时解析 consultTimeoutMs（会诊看门狗预算的单一事实源，consult.mjs startConsultChild 消费）：
 * 未配 → 缺省 600_000（10min）；非法 → 回落缺省并 console.warn 响亮告警（N4 / D-27 先例）。
 * 运行时宽容正整数值域（对齐 resolveDshBackgroundTimeoutMs 先例）：正整数值即生效——测试/手编
 * 小值可驱动看门狗；PUT 面仍按 30000..3600000 收口（isValidConsultTimeoutMs）。
 * 结构移植自远端分叉 7b6a845（v0.9.3，与 D-29 的同一修复并行实现）；值域沿用批 1 已发布常量。
 * @param {object} config — 生效全局配置（effectiveGlobalConfig 输出）
 * @returns {number} 生效的会诊看门狗超时（毫秒）
 */
export function resolveConsultTimeoutMs(config) {
  const raw = (config && typeof config === "object" && !Array.isArray(config))
    ? config.consultTimeoutMs
    : undefined
  if (raw === undefined || raw === null) return CONSULT_TIMEOUT_DEFAULT_MS
  if (Number.isInteger(raw) && raw > 0) return raw
  warn("consultTimeoutMs " + JSON.stringify(raw)
    + " 非法（需要 " + CONSULT_TIMEOUT_MIN_MS + ".." + CONSULT_TIMEOUT_MAX_MS
    + " 的整数）——回落缺省 " + CONSULT_TIMEOUT_DEFAULT_MS)
  return CONSULT_TIMEOUT_DEFAULT_MS
}

/** 组内可合并字段（与 mergeAdvisorGroup / advisor 解析链单一事实源同列；runner = 一期 codex-runner 扩展）。 */
const GROUP_FIELDS = ["provider", "model", "effort", "timeoutMs", "runner"]

/**
 * 存储路径解析。优先 dshHomeOverride（测试注入缝，语义 = DSH_HOME 目录），其次
 * process.env.DSH_HOME（宿主 web profile 进程实证可见），最后从 cwdHint/process.cwd()
 * 向上探测 profile 根（同含 sessions/ 与 settings.yaml，F10 token-store 同款）。
 * 实体在 lib/dsh-home.mjs（F12 抽公共模块，resolveConfigStorePath 保持原签名/行为）。
 * @param {string} [dshHomeOverride]
 * @param {string} [cwdHint] — 探测起点的会话 cwd
 * @returns {string|null} 完整存储文件路径
 */
export function resolveConfigStorePath(dshHomeOverride, cwdHint) {
  const home = pickDshHome(dshHomeOverride, cwdHint)
  return home ? join(home, STORE_SUBDIR, STORE_FILE) : null
}

/**
 * 读取 user 层配置对象（文件 .config）。缺失/损坏/非对象 → null（N3：无 user 层，
 * 回落 entry base；不崩溃）。
 * @param {string} [dshHomeOverride] — 测试注入缝
 * @param {string} [cwdHint]
 * @returns {object|null}
 */
export function loadUserConfig(dshHomeOverride, cwdHint) {
  const filePath = resolveConfigStorePath(dshHomeOverride, cwdHint)
  if (!filePath) return null
  try {
    const data = JSON.parse(readFileSync(filePath, "utf8"))
    const cfg = data && typeof data === "object" && !Array.isArray(data) ? data.config : null
    return cfg && typeof cfg === "object" && !Array.isArray(cfg) ? cfg : null
  } catch {
    return null // 缺失/损坏/不可读 → 无 user 层（fail-safe）
  }
}

/**
 * 写入/整体替换 user 层配置。writeFileAtomic（dsh-home 共用 helper）：mkdir(recursive)（环外）→
 * 环内 try「写同目录 tmp 文件（命名带 pid+时间戳避免并发写碰撞）→ rename 原子替换」，rename
 * 白名单错误（EPERM/EACCES/EBUSY，按 e.code）有界重试、耗尽向上抛。写盘失败仅 warn
 * 并返回 false，不抛（N3：写失败提示不崩溃，调用方保持原 user 层）。
 * @param {object} cfg 完整 user 层配置（白名单之外的键照存，merge 时忽略）
 * @param {string} [dshHomeOverride] — 测试注入缝
 * @param {string} [cwdHint]
 * @returns {boolean} 是否成功写盘
 */
export function saveUserConfig(cfg, dshHomeOverride, cwdHint) {
  const filePath = resolveConfigStorePath(dshHomeOverride, cwdHint)
  if (!filePath) {
    warn("config store path not resolvable (no DSH_HOME / profile root) — user-layer config not saved")
    return false
  }
  try {
    writeFileAtomic(filePath, JSON.stringify({ version: STORE_VERSION, config: cfg ?? {} }, null, 2) + "\n")
    return true
  } catch (e) {
    warn("failed to save user config to " + filePath + ": " + (e?.message ?? String(e)) + " — previous user layer kept")
    return false
  }
}

/**
 * 清空 user 层（恢复回落 entry base）。缺失文件视为已清空；TOCTOU（existsSync 与 rename 之间
 * 被别进程删走 ⇒ ENOENT）同样判「已清空」返回 true（幂等，D20-9）。rename 走 dsh-home 的
 * renameSyncWithRetry 重试原语（白名单错误有界重试；活文件不做重试间 unlink）。失败仅 warn 不抛。
 * @param {string} [dshHomeOverride] — 测试注入缝
 * @param {string} [cwdHint]
 * @returns {boolean}
 */
export function clearUserConfig(dshHomeOverride, cwdHint) {
  const filePath = resolveConfigStorePath(dshHomeOverride, cwdHint)
  if (!filePath) {
    // 评审 #6（批 20，父侧小修）：本分支原为静默 return false，而 DELETE /config 的 500 文案写
    // 「see console warn」⇒ 用户会去找一条不存在的 warn。对齐同档 saveUserConfig 的同分支（有 warn）。
    warn("config store path not resolvable (no DSH_HOME / profile root) — cannot clear user layer")
    return false
  }
  try {
    if (!existsSync(filePath)) return true
    // 原子删除先 rename 成 .del 再删：进程崩溃也不留半删状态（同 tmp+rename 惯例的尽力而为）；
    // rename 走 dsh-home 的 renameSyncWithRetry（FR-4/D20-9：与 writeFileAtomic 同一单一事实源，
    // 白名单错误有界重试；不传 write 钩子 ⇒ 本活文件在重试间绝不被 unlink）
    const dir = dirname(filePath)
    const delPath = join(dir, "." + STORE_FILE + ".del-" + process.pid + "-" + Date.now())
    renameSyncWithRetry(filePath, delPath)
    try { rmSync(delPath, { force: true }) } catch { /* 清理失败不阻塞（遗留 .del 无害） */ }
    return true
  } catch (e) {
    // TOCTOU（D20-9）：existsSync 与 rename 之间目标被别进程删走 ⇒ ENOENT ⇒ 判「已清空」（幂等）
    if (e && e.code === "ENOENT") return true
    warn("failed to clear user config at " + filePath + ": " + (e?.message ?? String(e)))
    return false
  }
}

// ————————————— 批 58（FR-1 / D1）：合并写（深合并 + null 删除）、四态探测、revision、排他备份 —————————————
//
// 背景（需求档 2026-12-09-config-safety-requirements.md §二）：设置页只发脏节，旧 PUT 用
// saveUserConfig(v.sanitized ?? {}) **整份替换** ⇒ 未发送的节（实测：antigravityCli 三次以上）
// 被静默删掉。本节的语义把「写入」拆成**补丁**：
//   · 缺席 = 保留现网 user 值；null = 删除该 user 层键（**唯一**的删除哨兵）；
//   · 空对象 = 零改动；数组 / 标量 = 整体替换；
//   · 只剪「本次实际删除导致非空变空」的父对象；既存空对象不被顺手清掉。
// 设计档：docs/2026-12-09-config-safety-design.md §四 D1 / §六 伪代码 / §八 AG-17…AG-32。

/** 原型键（任一层出现即拒：PUT 面 400；merge 面忽略——防御纵深）。 */
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"])

/**
 * 普通对象判定（排除 null / 数组 / 非普通原型——AG-32 的输入面）。
 * @param {unknown} v
 * @returns {boolean}
 */
export function isPlainObject(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/**
 * 补丁节点是否**递归地毫无实际内容**（每个叶子都是 null，或空对象，或只含这些的嵌套对象）。
 * 用途（批 58 客户端面）：设置页现在「清空即发 null」，于是每次保存都会带上两组形如
 * `{round1:{provider:null,model:null,…},convergence:{…}}` 的补丁——若目标截面**不存在**，
 * 直接递归会把它物化成 `advisor:{}`（「不物化空节」被破坏）。此谓词让这类补丁整棵跳过。
 */
function noopPatch(obj) {
  if (!isPlainObject(obj)) return false
  for (const v of Object.values(obj)) {
    if (v === null) continue
    if (isPlainObject(v)) { if (!noopPatch(v)) return false; continue }
    return false
  }
  return true
}

/**
 * 深合并一个节点（设计档 §六 的 mergeNode 伪代码 + 评审补丁）。
 *
 * 前置：incoming 已过白名单校验；existing 可为任意形态（非普通对象按空处理）。
 * 后置：返回 { value, deleted }——value 是新对象（不 mutate 入参）；deleted 表示本次
 * 真的删过键（调用方据此决定是否剪空父对象）；原型键被忽略（({}).polluted === undefined）。
 *
 * ★ runner 键特例（评审第 4/5 轮 🔴）：跨 kind 整替（mergeNode({}, v)，整替也剥 null 且不共享
 *   子对象），同 kind 递归合并 + null 删除。缺此分支 ⇒ codex-cli → antigravity-cli 会残留旧 kind
 *   专属字段（sandbox / executable / proxy），且 {kind:"antigravity-cli", model:null} 会把 null
 *   原样落盘。
 * @param {object} existing
 * @param {object} incoming
 * @returns {{value: object, deleted: boolean}}
 */
export function mergeNode(existing, incoming) {
  const out = isPlainObject(existing) ? { ...existing } : {}
  let deleted = false
  if (!isPlainObject(incoming)) return { value: out, deleted }
  for (const [k, v] of Object.entries(incoming)) {
    if (PROTOTYPE_KEYS.has(k)) continue // 防御纵深：绝不把原型键写进结果
    if (v === null) {
      if (hasOwn(out, k)) { delete out[k]; deleted = true }
      continue
    }
    if (k === "runner" && isPlainObject(v)) {
      const prev = isPlainObject(out[k]) ? out[k] : null
      const sameKind = !!(prev && typeof prev.kind === "string" && prev.kind === v.kind)
      out[k] = mergeNode(sameKind ? prev : {}, v).value
      continue
    }
    if (isPlainObject(v)) {
      const before = isPlainObject(out[k]) ? out[k] : null
      // ★ 递归空补丁（全 null / 空对象）⇒ 目标不存在时整棵跳过（不物化空节）；目标存在时只做删除。
      if (before === null && noopPatch(v)) continue
      const r = mergeNode(before ?? {}, v)
      if (r.deleted) {
        if (before && Object.keys(before).length > 0 && Object.keys(r.value).length === 0) delete out[k]
        else out[k] = r.value
        deleted = true
      } else if (!noopPatch(v)) out[k] = r.value
      continue
    }
    out[k] = v // 数组与标量整体替换
  }
  return { value: out, deleted }
}

/**
 * PUT /config 的合并写入口（补丁 ⊕ 现网 user 层）。
 * @param {object|null|undefined} existingUser — 现网 user 层（probe 的 cfg；missing/corrupt ⇒ {}）
 * @param {object|null|undefined} patch — 已过白名单校验的补丁（sanitized）
 * @returns {object} 合并后的完整 user 层（可安全交给 saveUserConfig）
 */
export function mergeForSave(existingUser, patch) {
  return mergeNode(isPlainObject(existingUser) ? existingUser : {}, isPlainObject(patch) ? patch : {}).value
}

/**
 * 读取并**四态区分** user 层配置（设计档 §四 D1 的「损坏与不可读」表）。
 *
 * 与 loadUserConfig 的分工：后者把「缺失 / 损坏 / 不可读」统一归一成 null（fail-safe，行为不变）；
 * PUT 面需要三种**相反**处置（missing ⇒ 按空合并 · corrupt ⇒ 先备份 · unreadable ⇒ 500 零写入），
 * 故必须分得开。
 * @param {string} [dshHomeOverride] — 测试注入缝
 * @param {string} [cwdHint]
 * @returns {{state: "missing"|"ok"|"corrupt"|"unreadable", cfg: object|null, raw: Buffer|null,
 *            path: string|null, error?: string}}
 *   后置：state === "ok" 时 cfg 是普通对象；corrupt 带 raw（供排他备份）；
 *   unreadable ⇒ 调用方必须 500 零写入；路径不可解析同样记 unreadable（设计档 §九）。
 */
export function probeUserConfig(dshHomeOverride, cwdHint) {
  const filePath = resolveConfigStorePath(dshHomeOverride, cwdHint)
  if (!filePath) {
    return {
      state: "unreadable", cfg: null, raw: null, path: null,
      error: "config store path not resolvable (no DSH_HOME / profile root)",
    }
  }
  let raw
  try {
    raw = readFileSync(filePath)
  } catch (e) {
    if (e && e.code === "ENOENT") return { state: "missing", cfg: null, raw: null, path: filePath }
    return {
      state: "unreadable", cfg: null, raw: null, path: filePath,
      error: (e && e.code ? e.code + ": " : "") + (e && e.message ? e.message : String(e)),
    }
  }
  let data
  try {
    data = JSON.parse(raw.toString("utf8"))
  } catch (e) {
    return { state: "corrupt", cfg: null, raw, path: filePath, error: "invalid JSON: " + (e && e.message ? e.message : String(e)) }
  }
  if (!isPlainObject(data)) {
    return { state: "corrupt", cfg: null, raw, path: filePath, error: "outer shape is not a plain object" }
  }
  if (!isPlainObject(data.config)) {
    return { state: "corrupt", cfg: null, raw, path: filePath, error: ".config is not a plain object" }
  }
  return { state: "ok", cfg: data.config, raw, path: filePath }
}

/**
 * 一次探测的 revision（原始文件字节 sha256；missing ⇒ 固定串 missing）。
 * @param {{state: string, raw: Buffer|null}|null|undefined} probe — probeUserConfig 的返回
 * @returns {string}
 */
export function revisionOfProbe(probe) {
  if (!probe || probe.state === "missing" || !Buffer.isBuffer(probe.raw)) return "missing"
  return createHash("sha256").update(probe.raw).digest("hex")
}

/**
 * 现网 user 层文件的 revision（GET /config 与 PUT 的乐观并发判据）。
 * @param {string} [dshHomeOverride]
 * @param {string} [cwdHint]
 * @returns {string} sha256 hex，或 missing（文件不存在 / 路径不可解析）
 */
export function userConfigRevision(dshHomeOverride, cwdHint) {
  return revisionOfProbe(probeUserConfig(dshHomeOverride, cwdHint))
}

/**
 * 语义别名（设计档 §十一 把这三件事分别叫 mergeForSave / probeUserConfig / revision · 排他备份）：
 * 同一实现、两个入口名，避免调用方/测试在命名上各写一份包装。
 */
export const revision = userConfigRevision
export const backupUserConfig = backupUserConfigFile

/** 排他备份的重试上限（同目录碰撞时序号递增；不覆盖任何既有文件）。 */
const BACKUP_MAX_ATTEMPTS = 64

/** 校验失败的备份文件**尽力删除**（删不掉不改变失败方向：调用方仍 500、原配置不动）。 */
function discardBackup(dest) {
  try { rmSync(dest, { force: true }) } catch { /* 尽力清理 */ }
}

/**
 * 损坏配置的**排他备份**（设计档 §四 D1「损坏与不可读」）。
 *
 * 顺序（任一步失败 ⇒ ok:false，调用方 500 且**不得保存**）：
 * 同目录 config.json.bak-<时间戳>-<pid>-<序号> → COPYFILE_EXCL 排他创建 →
 * 权限**不比原档宽** → 回读字节与原件完全一致。
 * @param {{path: string, raw: Buffer}|null|undefined} probe — state=corrupt 的探测结果
 * @param {{now?: number}} [opts]
 * @returns {{ok: boolean, path?: string, error?: string}}
 */
export function backupUserConfigFile(probe, opts) {
  const p = probe && typeof probe === "object" ? probe : null
  if (!p || typeof p.path !== "string" || !Buffer.isBuffer(p.raw)) {
    return { ok: false, error: "corrupt probe with raw bytes and a concrete path is required" }
  }
  const dir = dirname(p.path)
  const stem = basename(p.path)
  const stamp = String((opts && typeof opts.now === "number") ? opts.now : Date.now())
  let mode = null
  try { mode = statSync(p.path).mode & 0o777 } catch (e) {
    return { ok: false, error: "cannot stat the config file before backup: " + (e && e.message ? e.message : String(e)) }
  }
  for (let i = 0; i < BACKUP_MAX_ATTEMPTS; i++) {
    const dest = join(dir, stem + ".bak-" + stamp + "-" + process.pid + "-" + i)
    try {
      copyFileSync(p.path, dest, fsConstants.COPYFILE_EXCL)
    } catch (e) {
      if (e && e.code === "EEXIST") continue
      return { ok: false, error: "exclusive backup failed: " + (e && e.message ? e.message : String(e)) }
    }
    try {
      // 权限不比原档宽（超集即失败：宁可 500 也不留一份更宽的备份）。
      chmodSync(dest, mode)
      const backMode = statSync(dest).mode & 0o777
      if ((backMode & ~mode) !== 0) {
        discardBackup(dest)
        return { ok: false, error: "backup permissions are wider than the original (" + backMode.toString(8) + " vs " + mode.toString(8) + ")", path: dest }
      }
      const back = readFileSync(dest)
      if (!back.equals(p.raw)) {
        discardBackup(dest)
        return { ok: false, error: "backup read-back bytes differ from the original", path: dest }
      }
      return { ok: true, path: dest }
    } catch (e) {
      // ★ 修复轮 🟡#11：校验失败时必须清掉刚拷出的那一份——否则留下坏备份/过宽权限备份，
      //   与上方注释「宁可 500 也不留一份更宽的备份」自相矛盾。
      discardBackup(dest)
      return { ok: false, error: "backup verification failed: " + (e && e.message ? e.message : String(e)), path: dest }
    }
  }
  return { ok: false, error: "exclusive backup could not find a free file name after " + BACKUP_MAX_ATTEMPTS + " attempts" }
}

/** 组对象字段级浅合并（user 覆盖 base 同名字段；unknown 字段不合并）。 */
function mergeGroup(baseGroup, userGroup) {
  const out = { ...(baseGroup && typeof baseGroup === "object" && !Array.isArray(baseGroup) ? baseGroup : {}) }
  if (userGroup && typeof userGroup === "object" && !Array.isArray(userGroup)) {
    for (const key of GROUP_FIELDS) {
      const v = userGroup[key]
      if (v !== undefined && v !== null) out[key] = v
    }
  }
  return out
}

/**
 * 字段级白名单合并 base（entry base 快照）⊕ user（config.json user 层）→ 新对象（不 mutate 入参）。
 * - advisor：round1/convergence 组字段级（user 覆盖 base 同名字段；只认
 *   provider/model/effort/timeoutMs/runner）；includeProjectGuide 布尔覆盖；base advisor 的其余键
 *   （legacy advisor.provider/model 等一期兼容字段）原样保留；批 7 追加声明键
 *   standardsDoc / documentMapDoc，**批 13（R-6）追加第三键 criteriaDoc**——三个「项目文档」声明键
 *   （非空字符串即覆盖；空串 = 撤销声明 ⇒ 不合并）；
 * - consultModels：user 是数组 → 整体替换（增删列表语义）；否则保留 base；
 * - engCoderMaxTokens / engCoderEffort：user 定义（非 null）即覆盖；
 * - dshBackgroundTimeoutMs（R5 §7.2，D-27）：顶层全局——user 定义（非 null）即覆盖
 *   （后台 dsh 任务挂死兜底截止；运行时 resolveDshBackgroundTimeoutMs 校验/回落）；
 * - consultTimeoutMs / engTokenTtlMs（D-29）：顶层全局——user 定义（非 null）即覆盖
 *   （会诊看门狗 / design token 有效期；运行时读取点 consult.mjs:115 / advisor.mjs:677）；
 * - ledger（**批 36**，个人任务台账）：字段级白名单（`mode` / `docPaths` / `copyTemplate`）——
 *   运行时归一与默认值回落住 `lib/tasks.mjs` 的 `resolveLedgerConfig`（单一解析点）；数组字段浅拷贝
 *   （同 consultModels 先例：返回值归调用方只读，防原地改动污染 user 层）；
 * - 未知顶层/组内字段不合并（白名单）；base 的非白名单键（engineering 等）原样保留
 *   ——user 层只叠加白名单，不改 entry base 其他语义。
 * 语义层面不重复值校验（校验在 PUT config 端点与解析链的 N4 警告处——单一事实源），
 * 本函数只做「字段级」与「白名单」。
 * @param {object} [baseConfig]
 * @param {object|null} [userCfg] — loadUserConfig 的返回值（null = 无 user 层）
 * @returns {object} 合并后的全局生效配置
 */
export function mergeGlobalConfig(baseConfig, userCfg) {
  const base = (baseConfig && typeof baseConfig === "object" && !Array.isArray(baseConfig)) ? baseConfig : {}
  const user = (userCfg && typeof userCfg === "object" && !Array.isArray(userCfg)) ? userCfg : {}
  const out = { ...base }

  // advisor 组（字段级）+ includeProjectGuide + base advisor 其余键保留
  if (user.advisor && typeof user.advisor === "object" && !Array.isArray(user.advisor)) {
    const baseAdvisor = (base.advisor && typeof base.advisor === "object" && !Array.isArray(base.advisor))
      ? base.advisor
      : {}
    const mergedAdvisor = { ...baseAdvisor }
    for (const groupKey of ["round1", "convergence"]) {
      const mergedGroup = mergeGroup(baseAdvisor[groupKey], user.advisor[groupKey])
      // 只落有内容的组：base 未定义且 user 无字段（或净化为空）→ 不引入空组键，
      // 否则合并输出会带 { round1:{}, convergence:{} } 噪音
      if (baseAdvisor[groupKey] !== undefined || Object.keys(mergedGroup).length > 0) {
        mergedAdvisor[groupKey] = mergedGroup
      }
    }
    if (typeof user.advisor.includeProjectGuide === "boolean") {
      mergedAdvisor.includeProjectGuide = user.advisor.includeProjectGuide
    }
    // R1 §3.6（D-01 热修正式化）：merge 白名单面——advisor.maxOutputTokens（运行时
    // resolveAdvisorMaxOutputTokens 校验/回落；本层只做白名单透传，不重复值校验）
    if (user.advisor.maxOutputTokens !== undefined && user.advisor.maxOutputTokens !== null) {
      mergedAdvisor.maxOutputTokens = user.advisor.maxOutputTokens
    }
    // 批 5（FR-CB5）：merge 白名单面——advisor.contextTokens（语义 = 模型窗口；运行时
    // resolveAdvisorContextTokens 校验/下探；本层只做白名单透传，不重复值校验——
    // 与 maxOutputTokens 逐字同款）
    if (user.advisor.contextTokens !== undefined && user.advisor.contextTokens !== null) {
      mergedAdvisor.contextTokens = user.advisor.contextTokens
    }
    // 批 7（D-P4/J10）· 批 13（R-6/D13-18）：merge 白名单面——三个「项目文档」声明键
    // （advisor.standardsDoc / advisor.documentMapDoc / advisor.criteriaDoc：标准文档 · 文档地图 ·
    //  code 评审的判据正文——三类语义不同域，global-only；照抄 contextTokens 的 loose-scalar 先例。
    //  本层只做白名单透传，不重复值校验——非文档路径在 PUT 面被拒（J11）；
    //  空串/纯空白 = 撤销声明，**不合并**，故 user 层删键后 base/内置缺省重新显现）
    for (const key of ["standardsDoc", "documentMapDoc", "criteriaDoc"]) {
      if (typeof user.advisor[key] === "string" && user.advisor[key].trim() !== "") {
        mergedAdvisor[key] = user.advisor[key]
      }
    }
    out.advisor = mergedAdvisor
  }

  if (Array.isArray(user.consultModels)) {
    // 整体替换（增删列表语义）；评审 #11：浅拷贝——返回值归调用方只读，防原地改动污染 user 层
    out.consultModels = user.consultModels.map((r) => (r && typeof r === "object" ? { ...r } : r))
  }
  if (user.engCoderMaxTokens !== undefined && user.engCoderMaxTokens !== null) {
    out.engCoderMaxTokens = user.engCoderMaxTokens
  }
  if (user.engCoderEffort !== undefined && user.engCoderEffort !== null) {
    out.engCoderEffort = user.engCoderEffort
  }
  // codexCli（一期 codex-runner，docs/2026-09-03-codex-runner-research.md §5.2 + R2 D-14
  // maxConcurrent）：字段级白名单合并
  if (user.codexCli && typeof user.codexCli === "object" && !Array.isArray(user.codexCli)) {
    const CODEXCLI_FIELDS = ["executable", "proxyMode", "proxyUrl", "agentsMdPolicy", "model", "defaultTimeoutMs", "idleTimeoutMs", "engCoderRunner", "budgetCapMs", "maxConcurrent"]
    const baseCc = (base.codexCli && typeof base.codexCli === "object" && !Array.isArray(base.codexCli)) ? base.codexCli : {}
    const mergedCc = { ...baseCc }
    for (const k of CODEXCLI_FIELDS) {
      const v = user.codexCli[k]
      if (v !== undefined && v !== null) mergedCc[k] = v
    }
    out.codexCli = mergedCc
  }
  // 批 49（设计档 §4.1）：antigravityCli 全局节 —— 字段级白名单合并（与 codexCli 同款）。
  // 运行时解析/回落住 lib/antigravity-adapter.mjs 的 resolveAntigravityCliGlobals（单一事实源）；
  // 本层只做白名单透传，不重复值校验。
  if (user.antigravityCli && typeof user.antigravityCli === "object" && !Array.isArray(user.antigravityCli)) {
    // ★ 批 53（FR-5 / 设计档 §十一）：三处白名单**同时**加 `isolation`（本处 = 合并 ·
    //   `lib/antigravity-adapter.mjs` 的 ANTIGRAVITY_CLI_FIELDS = 运行时 ·
    //   `lib/index.mjs` 的 antigravityCli 校验 = 设置页网关）。只改一处会「能存不能用」或「能用存不进」。
    // ★ 批 58（FR-2/FR-3 · 设计档 §七）：三处白名单**同时**加四键（本处 = 合并 · adapter 的
    //   ANTIGRAVITY_CLI_FIELDS = 运行时 · index.mjs 的 PUT 校验 = 设置页网关）。只改一处即 AG-29 红。
    const ANTIGRAVITYCLI_FIELDS = ["executable", "proxyUrl", "proxyProbeTimeoutMs", "model", "effort", "defaultTimeoutMs", "idleTimeoutMs", "maxConcurrent", "strictReadOnly", "isolation", "agentsMdPolicy", "isolationMaxFiles", "isolationMaxBytes", "isolationExcludes", "isolationOverLimit"]
    const baseAg = (base.antigravityCli && typeof base.antigravityCli === "object" && !Array.isArray(base.antigravityCli)) ? base.antigravityCli : {}
    const mergedAg = { ...baseAg }
    for (const k of ANTIGRAVITYCLI_FIELDS) {
      const v = user.antigravityCli[k]
      if (v === undefined || v === null) continue
      // 数组字段浅拷贝（同 consultModels / ledger 先例：返回值归调用方只读，防原地改动污染 user 层）。
      mergedAg[k] = Array.isArray(v) ? v.slice() : v
    }
    out.antigravityCli = mergedAg
  }
  // R5 §7.2（D-27）：顶层全局 dshBackgroundTimeoutMs（merge 白名单面——运行时
  // resolveDshBackgroundTimeoutMs 校验/回落；本层只做白名单透传，不重复值校验）
  if (user.dshBackgroundTimeoutMs !== undefined && user.dshBackgroundTimeoutMs !== null) {
    out.dshBackgroundTimeoutMs = user.dshBackgroundTimeoutMs
  }
  // D-29：顶层全局 consultTimeoutMs / engTokenTtlMs（本批新增白名单——此前只在 entry base
  // 可改，设置页改不动；运行时读取点 consult.mjs:115 / advisor.mjs:677 零改动）
  if (user.consultTimeoutMs !== undefined && user.consultTimeoutMs !== null) {
    out.consultTimeoutMs = user.consultTimeoutMs
  }
  if (user.engTokenTtlMs !== undefined && user.engTokenTtlMs !== null) {
    out.engTokenTtlMs = user.engTokenTtlMs
  }
  // 批 36（个人任务台账，设计档 docs/2026-10-16-task-ledger-design.md §十四 的「既有配置面」行）：
  // `ledger` 节 —— 字段级白名单透传（`mode` / `docPaths` / `copyTemplate`）。
  // 三面同步：**本处**（白名单合并）· `lib/index.mjs` 的 PUT 校验（严格拒）· `lib/tasks.mjs` 的
  // `resolveLedgerConfig`（运行时归一 + 默认值回落）。本层只做白名单，不重复值校验（既有惯例）。
  if (user.ledger && typeof user.ledger === "object" && !Array.isArray(user.ledger)) {
    const LEDGER_FIELDS = ["mode", "docPaths", "copyTemplate"]
    const baseLedger = (base.ledger && typeof base.ledger === "object" && !Array.isArray(base.ledger)) ? base.ledger : {}
    const mergedLedger = { ...baseLedger }
    for (const k of LEDGER_FIELDS) {
      const v = user.ledger[k]
      if (v === undefined || v === null) continue
      // 数组字段浅拷贝：返回值归调用方只读，防原地改动污染 user 层（同 consultModels 先例）
      mergedLedger[k] = Array.isArray(v) ? v.map((x) => x) : v
    }
    out.ledger = mergedLedger
  }
  return out
}

/**
 * 读取 user 层并与 base 合并（host 每次评审/工具调用时调用的统一 helper，§3.6-1：
 * config 来源统一走这一处，避免各消费点各自 load/merge 的重复实现与漂移）。
 * @param {object} [baseConfig] — entry base（cordis.patch.yml 启动快照）
 * @param {{dshHomeOverride?: string, cwdHint?: string}} [opts] — 测试注入缝 / 探测起点
 * @returns {object} 生效全局配置（base ⊕ user）
 */
export function effectiveGlobalConfig(baseConfig, opts) {
  const o = opts && typeof opts === "object" ? opts : {}
  const user = loadUserConfig(o.dshHomeOverride, o.cwdHint)
  return mergeGlobalConfig(baseConfig, user)
}
