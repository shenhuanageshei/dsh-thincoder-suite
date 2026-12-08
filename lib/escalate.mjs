// escalate.mjs — 飞刀（把实现任务交给更强模型亲自操刀）。移植自 thincoder escalate.mjs。
// 同步工具：await 子代理 → 术后病历（改动/理由/验证 + Touched files）。
// 护栏：① 不能再飞刀（delegationDepth>0 拒 + maxDepth:1 双保险）② eng 模式 fail-closed
// 指向 eng_coder ③ dsh 子代理路径（批 21 / FR-1② 三态：省略 ⇒ 派后台 job〔kind
// escalate-dsh，免墙钟，dshBackgroundTimeoutMs 兜底防挂死〕——默认后台，与 eng_coder dsh
// 路径同款；显式 background=false ⇒ DP-1 同步快路径〔R2 方案 A budgetCap 内部截止，受
// 平台墙钟约束，到点 abort + 响亮告警〕；jobs 缺失/派发失败 ⇒ 告警〔批 21 FR-3 双通道：
// console.warn + 随工具返回文本可见〕+ 回落同步）；codex 路径（T2.1）为子进程，带
// wall-clock watchdog + idle 活性信号（B9——进程会变孤儿，必须可杀）。
// R2 §4.1（D-03/D-04）：codex 行预算 > budgetCap 且 ctx.jobs 可用 → jobs 后台派发（owner
// 绑定 agent、cancel 走 ctrl.abort、run() 内自有 watchdog——jobs 免疫平台墙钟）；≤ cap 或
// jobs 缺失 → 同步钳制 + 响亮告警。首次与 followup 同链预算解析（D-04：followup 不再
// 绕过 budgetCap 零余量撞墙）。D-20：交付簿记（touchedFiles 合并 + codexThreads 记录）
// 在任务完成回调的成功分支恰好一次；失败分支只输出诊断 + partial 的 advisory touched
// 提示（D-11：截断杀路径追加回滚指引）。
// R3 §5.4 补丁轮（D-06 同步路径单飞扩展）：机制入口（护栏之后、任何 spawn/runCodexTask
// 之前）checkInFlightJob——同会话 escalate 在飞（>cap job 或任何已占位形态）期间任何新
// 调用（followup 续轮/≤cap 同步/dsh 子代理路径）被拒；jobs 派发点二次检查保留。
// T2.4：codex 行交付后 threadId 存本模块内存 Map（B14 不落盘），followup 续轮消费。
import { ESCALATE_PERSONA } from "./prompts.mjs"
// R4 收尾微修复轮（code review 跟进 #2）：本文件不直接消费 sessionState（state 经
// deps.state 注入——runEscalate 的 { ctx, agent, config, state, signal } 解构），死 import 移除。
import { engEffective } from "./state.mjs"
import { saveSessionState } from "./session-store.mjs"
// ★ t-38 代码评审 round 2 🟡 #2：idle 下界只有一个数值来源（codex-adapter 的 RUNNER_IDLE_MIN_MS）——
// 本档的 `idleOf` 钳制消费同一个常量，不再内联 15000（否则改常量时行校验/antigravity 跟着变、本档静默停在旧值）。
import { normalizeRunnerValue, runCodexTask, codexRowLabel, resolveCodexCliGlobals, CODEX_TASK_PREAMBLE, failureDetail, RUNNER_IDLE_MIN_MS, CODEX_TIMEOUT_MAX_MS } from "./codex-adapter.mjs"
// 批 33（设计档 §9 守卫行）：app-server 通道的展示标签 + 只读守卫（该通道只读 ⇒ 不进写任务）
import { codexAppServerRowLabel } from "./codex-app-server.mjs"
// 批 49（D1/D6）：antigravity CLI 写档（默认模式；失败不合并 touched / 不写簿记）。
import {
  runAntigravityTask, resolveAntigravityCliGlobals, antigravityRowLabel, normalizeAntigravityRepoPath,
  ANTIGRAVITY_IDLE_DEFAULT_MS, ANTIGRAVITY_TIMEOUT_MIN_MS,
  ANTIGRAVITY_TIMEOUT_MAX_MS, ANTIGRAVITY_WRITE_DEFAULT_TIMEOUT_MS,
  // t-16 #11（t-15 代码评审 🔵 #11）：idle 值域判定只有 adapter 一处权威（本档不再内联）。
  isValidAntigravityIdleTimeoutMs,
} from "./antigravity-adapter.mjs"
import { resolveSupportedEffort, resolveCodexRowEffort } from "./effort-resolve.mjs"
import { resolveCodexBudgetCapMs, getJobsService, jobsDispatchReply, codexJobsDispatchReply, checkInFlightJob, setInFlightJob, clearInFlightJob, sessionStateViewWithGeneration, resolveDshBackgroundTimeoutMs, PLATFORM_RUN_CODE_WALL_MS } from "./advisor.mjs"
// D-42：jobs.start 的 owner 判据单一事实源（0.1.7 起平台按 id 查活代理，传对象必查空）
import { ownerIdOf } from "./job-owner.mjs"
// D-46（0.1.7 输出环契约）：outcome 的单点收口（append + result/output 别名）——见 lib/job-outcome.mjs
import { jobOutcome } from "./job-outcome.mjs"
// 批 6（FR-AP5/FR-AP6）：死亡溯源唯一词汇表（trigger/layer 字面只在该模块定义——N-3）
import { abortError, timeoutError, annotateAbort, deathLine, abortTag, hostAbortSource } from "./abort-provenance.mjs"
// 批 37 / 设计档 §二十：子代理派发单一入口（0.2.1 契约迁移 + deny 工具面 fail-closed 判据）
import { dispatchSubagent, subagentDispatchSupport, subagentDispatchAvailable } from "./subagent-dispatch.mjs"
// 批 42（看门狗硬结算 · 设计档 docs/2026-10-22-forced-settle-design.md §五 FR-4 / §六 6.3）：
// abort 之后的**宽限截止**住叶子模块 —— 本文件的 `setTimeout` 字面被 **T-AP7(c)** 冻结为
// `["backstopMs", "budgetCap"]` 两条，计时器因此**不得**落在这里。
import { createForcedSettle, raceForced, FORCED_SETTLE_NOTE } from "./settle-deadline.mjs"

// T2.4 线程连续性：threadId 只存进程内存（B14——禁止进持久化配置/日志），abort/完成即弃。
// 键 = DSH 会话 id（统一 String 归一——评审 #5：与 clearCodexThread 对称，防泄漏）；
// escalate codex 行成功交付时写入（评审 #3：失败/中止即删；followup 成功刷新），followup 消费。
// 评审 #4：会话销毁经 clearCodexThread 清理（index.mjs session/disposed 接线），防进程级滞留。
const codexThreads = new Map()
// 批 49 修复（🟡 #4）：antigravity 行不占 codex 的线程槽——它没有可续轮的线程，只记「本会话
// 跑过 antigravity」这一事实。此前成功路径把 codexThreads 的同一键改写成 antigravity 标记，
// 会**覆盖已有 codex threadId**，让之后的 codex followup 失效（连带改变既有 codex 语义）。
const antigravityThreads = new Set()
const threadKeyOf = (id) => String(id ?? "")

/** 会话销毁清理（index.mjs session/disposed 接线）。 */
export function clearCodexThread(sessionId) {
  const key = threadKeyOf(sessionId)
  codexThreads.delete(key)
  antigravityThreads.delete(key)
}

/** 从术后报告解析 Touched files（任务书约定最后一行 "Touched files: a, b, c"）。
 *  评审 #2：哨兵值 "none"/"n/a"（无改动）不是路径——过滤掉，防止污染 touchedFiles 审计范围。
 *  评审 #9：容忍尾随标点/说明（"None."、"n/a (nothing)"）——按词边界匹配前缀即可。 */
export function parseTouchedFiles(report) {
  const text = String(report ?? "")
  const lines = text.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^Touched files:\s*(.+)$/i)
    if (m) {
      return m[1].split(",").map(s => s.trim()).filter(Boolean)
        .filter(s => !/^(none|n\/a)\b/i.test(s))
    }
  }
  return []
}

/**
 * D-11/D-20 失败分支提示（escalate/eng codex 共用）：partial 输出内 Touched 行作 advisory
 * 解析（提示可见但不并入 touchedFiles 审计范围）；截断杀路径（TIMEOUT/ABORTED/
 * CLEANUP_FAILED——进程树被 watchdog/abort 强杀，写任务可能半途残留）追加回滚指引。
 * @param {{text?: string, code?: string}} env — codex envelope（或同形状对象）
 * @returns {string} 追加到失败文本尾部的提示（无内容 → 空串）
 */
export function codexFailureAdvisory(env) {
  const parts = []
  const touched = parseTouchedFiles(env?.text)
  if (touched.length > 0) {
    parts.push("partial 输出含 Touched 行（advisory 解析，未并入审计范围）: " + touched.join(", "))
  }
  if (env && (env.code === "TIMEOUT" || env.code === "ABORTED" || env.code === "CLEANUP_FAILED")) {
    parts.push("半途写入可能残留：对照 partial 输出与 Touched 提示检查工作区，必要时 git 回滚。")
  }
  return parts.length > 0 ? "\n[thincoder-suite] " + parts.join("\n[thincoder-suite] ") : ""
}

/**
 * D-20 成功分支簿记：Touched files 并入父级评审范围（对齐 thincoder mergeChildMutations
 * 语义：advisor 的 touchedFiles 兜底必须看到飞刀的改动）+ 置 mutatedThisRun。
 */
function mergeEscalateTouched(state, touched) {
  if (touched.length > 0) {
    const merged = new Set([...(state.touchedFiles ?? []), ...touched])
    state.touchedFiles = [...merged]
    state.mutatedThisRun = true
  }
}

/** 飞刀任务书（对齐 thincoder：goal/constraints/entry files/acceptance + Touched files 约定）。 */
function buildTaskBrief(task) {
  return [
    "# Task (flown-in expert engagement)",
    task,
    "",
    "You have WRITE access and do the work yourself — read, edit, verify. Work independently; the parent only sees your final report.",
    "",
    "Your last message IS the post-op report the parent reads. Make it complete:",
    "1. What you changed and why",
    "2. How you verified (commands run, tests, with results)",
    "3. Any caveats or follow-ups",
    "",
    "END the report with one line exactly in this format (comma-separated relative paths, or 'none'):",
    "Touched files: <paths>",
  ].join("\n")
}

/**
 * 批 49 修复（🟡 #4/#6）：antigravity 写路径的 idle 值域 = 0（关）或
 * ANTIGRAVITY_IDLE_MIN_MS..ANTIGRAVITY_TIMEOUT_MAX_MS；非法值（含缺上界的大数）回落
 * ANTIGRAVITY_IDLE_DEFAULT_MS。与 antigravityCli 全局节 / runner 行同一值域（常量单一事实源）。
 * @param {object} rawAg — 原样 config.antigravityCli（可能是数组/非对象）
 * @returns {number}
 */
export function resolveEscalateAntigravityIdleMs(rawAg) {
  const v = rawAg && typeof rawAg === "object" && !Array.isArray(rawAg) ? rawAg.idleTimeoutMs : undefined
  // 修复（🟡 #6）/ t-16 #11：值域判定单一事实源 = antigravity-adapter 导出的谓词
  // （本档此前内联了一份同域表达式——与 eng.mjs 的副本一样是漂移源）。
  if (isValidAntigravityIdleTimeoutMs(v)) return v
  return ANTIGRAVITY_IDLE_DEFAULT_MS
}

/**
 * 批 49：escalate antigravity 行统一执行（**写模式**：不传 --mode；changeCheck=false）。
 * 语义与 codex 行同款：预算 > budgetCap 或显式 background=true 且 ctx.jobs 可用 → jobs 后台；
 * 否则同步钳制。簿记（touched 合并 / 可选 F12 落盘）**只在成功分支恰好一次**；失败/超时不合并。
 * ★ t-17 #4（t-16 代码评审 🔵 #4）：落盘**按路径分叉**，与 codex 行逐字同语义——
 *   jobs 路径（persist=true）在完成回调里自查落盘；同步路径（persist=false）只写内存态，
 *   落盘交 advisor 下一次 finalize（F12 写点）。旧实现两路共用无参落盘 ⇒ 同步路径**即刻**
 *   落盘，与 codex 同步分支的「只写内存」刻意不对称（未声明的行为差异）。
 */
async function runEscalateAntigravity(deps, p) {
  const { agent, config, state, signal } = deps
  const { tag, runner, taskText, effNote, background, defaultTimeoutMs, idleTimeoutMs } = p
  const threadKey = threadKeyOf(agent.session?.id)
  const cwd = agent.session?.header?.cwd || process.cwd()
  // 第四轮修复（🔵 #6）：touched 归一需要生效的 agentsMdPolicy（respect ⇒ 不做绝对路径换算）。
  const agGlobals = resolveAntigravityCliGlobals(config).globals
  const budgetCap = resolveCodexBudgetCapMs(config)
  const baseTimeout = Number.isInteger(runner.timeoutMs) && runner.timeoutMs > 0
    ? runner.timeoutMs
    : (Number.isInteger(defaultTimeoutMs) ? defaultTimeoutMs : ANTIGRAVITY_WRITE_DEFAULT_TIMEOUT_MS)
  const idleMs = Number.isInteger(idleTimeoutMs) ? idleTimeoutMs : ANTIGRAVITY_IDLE_DEFAULT_MS
  const warnPrefix = effNote ? String(effNote).replace(/^\n+/, "") + "\n\n" : ""
  // ★ 批 53（FR-1）：写模式同样走 adapter 的唯一解析入口（resolveAntigravityRuntime）——
  //   executable / proxyUrl 只解析一处，本档只传合并后的 config。
  // 第四轮修复（🟡 #2）：runnerOverride 让**同步路径**能剥掉行级 timeoutMs——adapter 的优先级是
  // runner.timeoutMs > 机制显式值，把行级值原样交进去会让 budgetCap 截断（effTimeout）被完全忽略。
  const runTask = (timeoutMs, sig, runnerOverride) => runAntigravityTask(deps, {
    taskText,
    cwd,
    mode: "write",
    timeoutMs,
    idleTimeoutMs: idleMs,
    runner: runnerOverride ?? runner,
    config,
    signal: sig,
    changeCheck: false,
  })
  // 批 49（R-49-12）/ 第四轮修复（🔵 #6）：disable 模式下子代理按 ./repo 相对形态报 touched；
  // 共享 helper 覆盖 repo/ · ./repo/ · repo\ · 前导 ./ 与（disabled 下）项目根内的绝对路径。
  const stripRepoPrefix = (p) => normalizeAntigravityRepoPath(p, {
    cwd,
    disabled: agGlobals.agentsMdPolicy === "disable",
  })
  /**
   * 成功分支簿记（恰好一次）。persist 语义与 codex 行同源：
   * - jobs 路径传 true：后台完成晚于工具返回，advisor 的 F12 写点不会为它再跑 ⇒ 必须自查落盘；
   * - 同步路径传 false：只写内存态（touchedFiles / mutatedThisRun / antigravity marker），
   *   落盘由 advisor 的下一次 finalize（persistSessionState）兜底——与 codex 同步分支一致。
   * @param {boolean} persist — 是否在簿记后立即落盘
   */
  const successBookkeeping = (persist) => {
    mergeEscalateTouched(state, parseTouchedFiles(lastText).map(stripRepoPrefix))
    // v1 不做续轮（§5.4）：只记独立 marker（followup 明确报错），conversationId 不落盘（§9）。
    // 修复（🟡 #4）：绝不写 codexThreads——那条槽位属于 codex 的 resume 线程。
    antigravityThreads.add(threadKey)
    if (persist) {
      // F12（§2.3 写点）：jobs 路径交付簿记后落盘（与 codex jobs 分支同款 fail-safe）。
      try { saveSessionState(agent.session.id, sessionStateViewWithGeneration(state), undefined, agent.session?.header?.cwd) } catch { /* N3 fail-safe */ }
    }
  }
  let lastText = ""

  if (baseTimeout > budgetCap || background === true) {
    const jobs = getJobsService(deps)
    if (jobs && typeof jobs.start === "function") {
      const inFlight = checkInFlightJob(threadKey, "escalate")
      if (inFlight) return inFlight
      const ctrl = new AbortController()
      try {
        const started = jobs.start({
          kind: "escalate-antigravity",
          label: "escalate antigravity (" + tag + ", " + Math.round(baseTimeout / 1000) + "s)",
          outputLimitBytes: 131072,
          owner: ownerIdOf(agent),
          run: (handle) => {
            const jobPersistOpts = { cwdHint: agent.session?.header?.cwd }
            const done = runTask(baseTimeout, ctrl.signal).then((env) => {
              clearInFlightJob(threadKey, "escalate")
              lastText = env.text || ""
              if (env.ok) {
                // t-17 #4：后台完成晚于工具返回 ⇒ 自查落盘（与 codex jobs 路径同语义）。
                successBookkeeping(true)
                return jobOutcome(handle, {
                  status: "completed",
                  detail: "escalate delivered",
                  output: "escalate (" + tag + ") post-op report:\n" + (env.text || "(empty report)") + effNote,
                }, jobPersistOpts)
              }
              // 修复（🟡 #4）：失败只清 antigravity marker，**绝不动** codex 的线程槽。
              antigravityThreads.delete(threadKey)
              const partial = env.text ? "\nPartial output:\n" + env.text.slice(0, 2000) : ""
              return jobOutcome(handle, {
                status: "failed",
                detail: "antigravity-cli " + env.code,
                output: "escalate (" + tag + ") ended: antigravity-cli " + env.code + " — "
                  + failureDetail(env, "unknown") + partial + codexFailureAdvisory(env) + effNote,
              }, jobPersistOpts)
            }, (e) => {
              clearInFlightJob(threadKey, "escalate")
              antigravityThreads.delete(threadKey)
              return jobOutcome(handle, {
                status: "failed",
                detail: String(e?.message ?? e),
                output: "escalate (" + tag + ") error: " + (e?.message ?? String(e)),
              }, jobPersistOpts)
            })
            done.catch(() => { /* 观察者兜底 */ })
            return { cancel: (reason) => { try { ctrl.abort(reason) } catch { /* noop */ } }, done }
          },
        })
        setInFlightJob(threadKey, "escalate", started)
        return warnPrefix + codexJobsDispatchReply({ prefix: "escalate", jobId: started, budgetMs: baseTimeout, budgetCapMs: budgetCap, detail: tag })
      } catch (e) {
        console.warn("[thincoder-suite] ctx.jobs 派发失败（" + (e?.message ?? String(e)) + "）——escalate antigravity 回落同步执行"
          + (baseTimeout > budgetCap ? "（预算按 budgetCap 截断）" : ""))
      }
    } else {
      console.warn("[thincoder-suite] ctx.jobs 不可用——escalate antigravity "
        + (background === true && baseTimeout <= budgetCap
          ? "background=true 请求后台但 jobs 缺失——回落同步执行（预算 " + baseTimeout + "ms 未超 budgetCap，不截断）"
          : "预算 " + baseTimeout + "ms 截为 " + budgetCap + "ms 同步执行"))
    }
  }

  const effTimeout = Math.min(baseTimeout, budgetCap)
  const capNote = baseTimeout > budgetCap
    ? "\n[thincoder-suite] warning: escalate 预算 " + baseTimeout + "ms 超过 codexCli.budgetCapMs=" + budgetCap
      + "ms——已截断同步执行（平台 run_code 墙钟内；装配 dsh-jobs 可走后台全预算派发）"
    : ""
  // 第四轮修复（🟡 #2）：同步路径必须让 budgetCap **真正**生效——adapter 先看 runner.timeoutMs，
  // 行级值（= baseTimeout）> cap 时 effTimeout 完全被忽略（既突破 N-4 墙钟，又与 capNote 的
  // 「已截断同步执行」自相矛盾）。剥掉行级值，让机制显式值 effTimeout 成为权威。
  const syncRunner = { ...runner }
  delete syncRunner.timeoutMs
  try {
    const env = await runTask(effTimeout, signal, syncRunner)
    lastText = env.text || ""
    if (env.ok) {
      // t-17 #4：同步路径只写内存态（与 codex 同步分支一致）——落盘交 advisor 下一次 finalize。
      successBookkeeping(false)
      return "escalate (" + tag + ") post-op report:\n" + (env.text || "(empty report)") + capNote + effNote
    }
    antigravityThreads.delete(threadKey)
    const partial = env.text ? "\nPartial output:\n" + env.text.slice(0, 2000) : ""
    return "escalate (" + tag + ") ended: antigravity-cli " + env.code + " — " + failureDetail(env, "unknown")
      + partial + capNote + codexFailureAdvisory(env) + effNote
  } catch (e) {
    antigravityThreads.delete(threadKey)
    if (signal?.aborted) {
      return deathLine(annotateAbort(new Error("escalate (" + tag + ") aborted."), signal, "settle", "caller signal abort"), signal) + capNote
    }
    return "escalate (" + tag + ") error: " + (e?.message ?? String(e)) + capNote
  }
}

/**
 * R2 §4.1：escalate codex 行统一执行（首次 + followup 同链）。
 * 预算解析：runner.timeoutMs → cliCfg.defaultTimeoutMs → 600000（D-04：followup 与首次
 * 同链——不再把 runner.timeoutMs 原样透传绕过 budgetCap）；预算 > budgetCap 或显式
 * background=true（R5 §7.2：followup 续轮往往更长，强制后台）且 ctx.jobs 可用 → jobs
 * 派发（run() 内全预算 + 自有 watchdog；cancel 走 ctrl.abort）；否则（≤ cap / jobs 缺失/
 * 派发抛错）→ 同步执行（> cap 时钳制 budgetCap + 响亮告警）。D-20：簿记在 done 成功
 * 分支恰好一次。
 * @param deps — runEscalate 的 deps（ctx/agent/config/state/signal + spawn 注入缝）
 * @param p { cliCfg, tag, runner, sandbox, taskText, resumeThreadId, effNote, background? }
 */
async function runEscalateCodex(deps, p) {
  const { agent, config, state, signal } = deps
  const { cliCfg, tag, runner, sandbox, taskText, resumeThreadId } = p
  const effNote = p.effNote ?? ""
  const background = p.background === true // R5 §7.2：强制后台（无视预算，长续轮显式请求）
  const threadKey = threadKeyOf(agent.session?.id)
  const cwd = agent.session?.header?.cwd || process.cwd()
  const resumeTag = resumeThreadId ? ", resume" : ""
  const budgetCap = resolveCodexBudgetCapMs(config)
  // 预算链（值域校验对齐 adapter 常量：defaultTimeoutMs 30000..3600000——手编 config 的
  // 垃圾值不进 watchdog 毫秒级误杀）
  const validDefTimeout = Number.isInteger(cliCfg.defaultTimeoutMs) && cliCfg.defaultTimeoutMs >= 30000 && cliCfg.defaultTimeoutMs <= 3600000
  const timeoutWarnings = []
  if (!validDefTimeout && cliCfg.defaultTimeoutMs !== undefined && cliCfg.defaultTimeoutMs !== null) {
    timeoutWarnings.push("codexCli.defaultTimeoutMs 非法，回落 600000ms")
  }
  const defTimeout = validDefTimeout ? cliCfg.defaultTimeoutMs : 600000
  const baseTimeout = Number.isInteger(runner.timeoutMs) && runner.timeoutMs > 0 ? runner.timeoutMs : defTimeout
  // 下界 = 共享常量 RUNNER_IDLE_MIN_MS；上界 = CODEX_TIMEOUT_MAX_MS（t-38 round 3 🔵 #7：与 codex 超时
  // 上界是**同一个**唯一定义点，不再内联 3600000——否则上界调整时这里会静默停在旧值）。
  const idleOf = (v) => (Number.isInteger(v) && v >= RUNNER_IDLE_MIN_MS && v <= CODEX_TIMEOUT_MAX_MS ? v : null)
  const runnerIdle = idleOf(runner.idleTimeoutMs)
  const configIdle = idleOf(cliCfg.idleTimeoutMs)
  if (runner.idleTimeoutMs !== undefined && runnerIdle === null) timeoutWarnings.push("runner.idleTimeoutMs 非法，回落 300000ms")
  if (runnerIdle === null && cliCfg.idleTimeoutMs !== undefined && configIdle === null) timeoutWarnings.push("codexCli.idleTimeoutMs 非法，回落 300000ms")
  const idleTimeoutMs = runnerIdle ?? configIdle ?? 300000
  const timeoutNote = timeoutWarnings.length > 0 ? "\n\n[thincoder-suite] " + timeoutWarnings.join("\n[thincoder-suite] ") : ""
  const effectiveEffNote = effNote + timeoutNote
  // R6 code review 跟进（对齐 advisor.mjs R4 收尾 #4 先例 + eng.mjs 同款点）：后台派发返回并入
  // 配置告警（effectiveEffNote = effort/global/timeout 值回落警告——此前只附着在 job 完成文本，
  // 句柄先返回、告警被推迟到 job 完成才可见）。前缀形态：去头部空行 + 空行分隔；无告警时行为不变。
  const warnPrefix = effectiveEffNote ? effectiveEffNote.replace(/^\n+/, "") + "\n\n" : ""

  // —— 预算 > budgetCap 或显式 background=true（R5 §7.2）且 ctx.jobs 可用 → 后台派发
  //（advisor 先例整体复制；background=true = 长续轮等场景的强制后台通道，无视预算）——
  if (baseTimeout > budgetCap || background) {
    const jobs = getJobsService(deps)
    if (jobs && typeof jobs.start === "function") {
      // D-06（§4.3）：single-flight 派发前检查（复合键 sessionId+mechanism——escalate 槽位）
      const inFlight = checkInFlightJob(threadKey, "escalate")
      if (inFlight) return inFlight
      const ctrl = new AbortController()
      try {
        const started = jobs.start({
          kind: "escalate-codex",
          label: "escalate codex (" + tag + ", " + Math.round(baseTimeout / 1000) + "s" + resumeTag + ")",
          outputLimitBytes: 131072,
          owner: ownerIdOf(agent),
          run: (handle) => {
            // 批 27 / US-5（D27-4 · A27-8）：落盘 home 探测透传会话 cwd——可选，缺省行为逐字不变
            const jobPersistOpts = { cwdHint: agent.session?.header?.cwd }
            const done = runCodexTask(deps, {
              taskText,
              cwd,
              sandbox,
              timeoutMs: baseTimeout, // jobs 免疫平台墙钟：全预算生效（run() 内自有 watchdog）
              idleTimeoutMs,
              runner,
              config,
              signal: ctrl.signal, // cancel → hooks.cancel → ctrl.abort
              ...(resumeThreadId ? { resumeThreadId } : {}),
            }).then((env) => {
              clearInFlightJob(threadKey, "escalate")
              // D-20：簿记在 done 回调成功分支恰好一次（失败不并 touched/不置 mutated）
              if (env.ok) {
                mergeEscalateTouched(state, parseTouchedFiles(env.text))
                // T2.4：成功交付记录/刷新 threadId（内存态 B14；失败/中止即弃——下方 delete）
                if (env.threadId) codexThreads.set(threadKey, { threadId: env.threadId, runner, label: tag })
                // 修复（🟡 #4）：最近一次成功的是 codex ⇒ 清掉 antigravity marker（followup 走 codex）
                antigravityThreads.delete(threadKey)
                // F12（§2.3 写点）：交付簿记后落盘（工具返回早于簿记发生；fail-safe 仅 warn）。
                // R3 §5.4 注：落盘语义与同步/dsh 路径刻意不对称（jobs 路径落盘、sync/dsh
                // 内存由 advisor finalize 兜底——完整说明见下方同步路径成功分支注释）。
                try {
                  saveSessionState(agent.session.id, sessionStateViewWithGeneration(state), undefined, agent.session?.header?.cwd)
                } catch { /* N3 fail-safe */ }
                // D-46：正文经 jobOutcome 收口（handle.append 进 0.1.7 输出环 + result/output 双字段别名）
                return jobOutcome(handle, {
                  status: "completed",
                  detail: "escalate delivered",
                  output: "escalate (" + tag + resumeTag + ") post-op report:\n" + (env.text || "(empty report)") + effectiveEffNote,
                }, jobPersistOpts)
              }
              codexThreads.delete(threadKey)
              const partial = env.text ? "\nPartial output:\n" + env.text.slice(0, 2000) : ""
              return jobOutcome(handle, {
                status: "failed",
                detail: "codex-cli " + env.code,
                output: "escalate (" + tag + ") ended: codex-cli " + env.code + " — "
                  + failureDetail(env, "unknown") + partial + codexFailureAdvisory(env) + effectiveEffNote,
              }, jobPersistOpts)
            }, (e) => {
              clearInFlightJob(threadKey, "escalate")
              codexThreads.delete(threadKey)
              return jobOutcome(handle, {
                status: "failed",
                detail: String(e?.message ?? e),
                output: "escalate (" + tag + ") error: " + (e?.message ?? String(e)),
              }, jobPersistOpts)
            })
            done.catch(() => { /* 观察者兜底：reject 已转为 outcome */ })
            return { cancel: (reason) => { try { ctrl.abort(reason) } catch { /* noop */ } }, done }
          },
        })
        // D-06：登记槽位（settle 时经 done 回调清除）；D-05：branded string 直接渲染；
        // D-16：budgetCapMs ≥ 600000 时附不变式提醒（共享 codexJobsDispatchReply）；
        // R6 code review 跟进：配置告警（warnPrefix）并入派发返回——后台派发即时可见。
        setInFlightJob(threadKey, "escalate", started)
        return warnPrefix + codexJobsDispatchReply({ prefix: "escalate", jobId: started, budgetMs: baseTimeout, budgetCapMs: budgetCap, detail: tag + (resumeThreadId ? " (resume)" : "") })
      } catch (e) {
        console.warn("[thincoder-suite] ctx.jobs 派发失败（" + (e?.message ?? String(e)) + "）——escalate 回落同步执行"
          + (baseTimeout > budgetCap ? "（预算按 budgetCap 截断）" : ""))
      }
    } else {
      // jobs 缺失降级（响亮告警——绝不无声）；background=true 且预算 ≤cap 时不截断（预算本就合规）
      console.warn("[thincoder-suite] ctx.jobs 不可用——escalate codex "
        + (background && baseTimeout <= budgetCap
          ? "background=true 请求后台但 jobs 缺失——回落同步执行（预算 " + baseTimeout + "ms 未超 budgetCap，不截断）"
          : "预算 " + baseTimeout + "ms 截为 " + budgetCap + "ms 同步执行")
        + "（建议装配 dsh-jobs-local + dsh-tool-jobs 走后台全预算派发）")
    }
  }

  // —— ≤ budgetCap 或 jobs 缺失/派发失败：同步执行（> cap 时钳制 + 尾部告警，绝不无声）——
  const effTimeout = Math.min(baseTimeout, budgetCap)
  const capNote = baseTimeout > budgetCap
    ? "\n[thincoder-suite] warning: escalate 预算 " + baseTimeout + "ms 超过 codexCli.budgetCapMs=" + budgetCap
      + "ms——已截断同步执行（平台 run_code 墙钟内；装配 dsh-jobs 可走后台全预算派发）"
    : ""
  try {
    const env = await runCodexTask(deps, {
      taskText,
      cwd,
      sandbox,
      timeoutMs: effTimeout,
      idleTimeoutMs,
      runner,
      config,
      signal,
      ...(resumeThreadId ? { resumeThreadId } : {}),
    })
      if (env.ok) {
      // D-20：成功分支簿记（同步路径与 done 回调同语义）。
      // R3 §5.4 注（簿记落盘语义——与 jobs 路径刻意不对称）：jobs 路径在 done 回调内
      // 簿记后即 saveSessionState 落盘（后台完成晚于工具返回，advisor 的 F12 写点不会
      // 再跑，必须自查落盘）；本同步/dsh 路径簿记只写内存态（state.touchedFiles /
      // mutatedThisRun），落盘由 advisor 的下一次 finalize（F12 写点 persistSessionState）
      // 兜底——同回合后续评审/收敛轮完成时一并带出。
      mergeEscalateTouched(state, parseTouchedFiles(env.text))
      // T2.4：仅成功交付记录 threadId（评审 #3：ABORTED/TIMEOUT 等失败即弃）；内存态 B14 不落盘
      if (env.threadId) codexThreads.set(threadKey, { threadId: env.threadId, runner, label: tag })
      // 修复（🟡 #4）：最近一次成功的是 codex ⇒ 清掉 antigravity marker（followup 走 codex）
      antigravityThreads.delete(threadKey)
      return "escalate (" + tag + resumeTag + ") post-op report:\n" + (env.text || "(empty report)") + capNote + effectiveEffNote
    }
    codexThreads.delete(threadKey)
    const partial = env.text ? "\nPartial output:\n" + env.text.slice(0, 2000) : ""
    return "escalate (" + tag + ") ended: codex-cli " + env.code + " — " + failureDetail(env, "unknown")
      + partial + capNote + codexFailureAdvisory(env) + effectiveEffNote
  } catch (e) {
    codexThreads.delete(threadKey)
    if (signal?.aborted) {
      // 批 6 FR-AP5：前缀 "escalate (tag) aborted." 逐字保留，仅追加溯源后缀（layer settle = 宿主面信号）
      return deathLine(annotateAbort(new Error("escalate (" + tag + ") aborted."), signal, "settle", "caller signal abort"), signal) + capNote
    }
    return "escalate (" + tag + ") error: " + (e?.message ?? String(e)) + capNote
  }
}

/**
 * 执行一次飞刀。
 * @param deps { ctx, agent, config, state, signal }
 * @param task — 任务书（goal/constraints/acceptance）
 * @param model — 候选 'provider:model'（缺省 pool[0]）
 * @param followup — codex 行续轮（延续本会话已保存的 codex thread）
 * @param background — 批 21（FR-1②）三态：省略/true ⇒ dsh 行派后台 job（kind
 *        escalate-dsh，免平台墙钟，dshBackgroundTimeoutMs 兜底防挂死）——省略即后台
 *        （默认翻转）；显式 false ⇒ 强制同步快路径（DP-1：budgetCap 内部截止）。codex 行/
 *        followup 仅显式 true 强制后台派发（无视预算——该判定零改动）。
 * @returns 术后病历文本（background 派发时 = job 句柄 + UI-2 接续指令）
 */
export async function runEscalate(deps, task, model, followup, background) {
  const { ctx, agent, config, state, signal } = deps

  // 护栏 1：深度（子代理不能再飞刀）
  const depth = agent.session?.header?.delegationDepth ?? 0
  if (depth > 0) {
    return "Error: escalate is only available at the top level (a flown-in expert's work cannot be delegated again)."
  }
  // 护栏 2：工程模式 fail-closed
  if (engEffective(state, deps.configDefaultEngineering)) {
    return "Error: engineering mode is ON — escalate is unavailable (it spawns a coder sub-agent, which engineering mode forbids). Use eng_coder with a designToken from advisor(type='design') instead."
  }

  // R3 §5.4（D-06 同步路径单飞扩展，补丁轮）：single-flight 检查提前到 escalate 机制全部
  // 入口（followup 续轮 / codex ≤cap 同步 / dsh 子代理路径）——同会话 escalate 后台 job
  // 在飞（>cap job 或任何已占位形态）期间任何新调用被拒（R2 同款拒绝文本，含在飞 job id
  // 与接续指引），关闭轮次/prior 双写窗口。派发点二次检查保留（runEscalateCodex jobs 分支）：
  // 入口 → jobs.start 之间的 await 窗口（effort 解析等）内仍可能被他方派发占位。
  const inFlightAtEntry = checkInFlightJob(threadKeyOf(agent.session?.id), "escalate")
  if (inFlightAtEntry) return inFlightAtEntry

  // 评审 #6：codex 行标签带全局 codexCli.model 兜底（与 consult.mjs 一致——否则
  // 会诊回复里显示的标签与 escalate 候选列表对不上，用户点名会落空）。
  // 批 15（FR-2）：原文点名的是 consult 的**读取面**工具；该工具已随投递改造退役（digest 自动投递），
  // 故此处改指仍在位的会诊入口，语义（标签必须与候选列表同一命名）零改动。
  const cliCfg = (config && typeof config === "object" && config.codexCli
    && typeof config.codexCli === "object") ? config.codexCli : {}
  // 批 33：codex 族两条通道各自带通道名（app-server 行不再显示成 "undefined:undefined"）；
  // codex-cli 的那一支**逐字未动**（零漂移）。
  const labelOf = (m) => {
    // 修复（🟡 #1）：先归一化再判 kind——设计档 §4.2 的字符串简写（runner: "antigravity-cli"）
    // 与对象形态等价；旧实现在 kind 分支前不归一 ⇒ 简写行落到 provider:model ⇒ "undefined:undefined"。
    // 与 consult（:589）/ advisor 同款口径。
    const nr = m && m.runner !== undefined && m.runner !== null ? normalizeRunnerValue(m.runner) : null
    const kind = nr && nr.ok ? nr.runner.kind : null
    if (kind === "codex-cli") return codexRowLabel(nr.runner, cliCfg)
    // 批 49：antigravity 行标签 = antigravity:<model|default>（候选列表与交付文案同源）
    if (kind === "antigravity-cli") return antigravityRowLabel(nr.runner, resolveAntigravityCliGlobals(config).globals)
    if (kind === "codex-app-server") return codexAppServerRowLabel(nr.runner, cliCfg)
    return m.provider + ":" + m.model
  }
  // 评审 #5：线程键统一 String 归一（set/get/delete/clear 四处对称）。
  const threadKey = threadKeyOf(agent.session?.id)

  // —— T2.4：followup 优先走交付时保存的 runner/label/线程（评审 #5：省略 model 的
  // followup 用保存行而非 pool[0]；评审 #8：不依赖池——池清空后已存线程仍可续轮）——
  if (followup) {
    const prev = codexThreads.get(threadKey)
    // 修复（🟡 #4）：codex 线程优先——antigravity 跑过**不覆盖**既有 codex 线程（独立 marker）。
    // 只有「没有 codex 线程、且本会话跑过 antigravity」时才报 antigravity 不支持续轮。
    if (!prev && antigravityThreads.has(threadKey)) {
      // 批 49 §5.4：antigravity 行不支持 followup（v1 不做续轮——没有线程表/不落 conversationId）
      return "Error: antigravity rows do not support followup in v1 — antigravity escalate runs are one-shot (no thread is kept). Re-run escalate without followup."
    }
    if (!prev || !prev.threadId) {
      return "Error: no codex escalate thread in this session — run a codex escalate task first (followup continues that thread)."
    }
    // 评审 #3：followup 沙箱沿用交付时配置——显式 danger-full-access 续轮保留（D3 一致性），
    // 其余固定 workspace-write（B5：read-only 不作实现沙箱）。
    // D-02（R1）：followup 复用首次交付时已解析的 runner（effort 已按 codex 目录校验回落，
    // 不重复解析——避免 followup 平添目录依赖；语义由回归用例锁死）。
    // D-04（R2 §4.1）：followup 预算与首次同链解析（runner.timeoutMs → budgetCap 钳制/
    // jobs 判定）——不再把 runner.timeoutMs 原样透传（零余量撞墙）。
    const sandbox = prev.runner && prev.runner.sandbox === "danger-full-access" ? "danger-full-access" : "workspace-write"
    return runEscalateCodex(deps, {
      cliCfg,
      tag: prev.label,
      runner: prev.runner,
      sandbox,
      taskText: buildTaskBrief(task),
      resumeThreadId: prev.threadId,
      effNote: "",
      background: background === true, // R5 §7.2：followup 同参数语义（续轮任务往往更长）
    })
  }

  const pool = Array.isArray(config.consultModels) ? config.consultModels : []
  if (pool.length === 0) {
    return "Error: no escalate candidates — configure at least one consult model (consultModels) in the plugin config."
  }

  const wanted = typeof model === "string" ? model.replace(/\s+\([^)]*\)\s*$/, "").trim() : model
  const pick = wanted ? pool.find(m => labelOf(m) === wanted) : pool[0]
  if (!pick) {
    return "Error: \"" + model + "\" is not a consult candidate. Available: " + pool.map(labelOf).join(", ")
  }
  const tag = labelOf(pick)

  // —— T2.1：codex-cli 行走子进程写任务（D3 显式全权 + 来源日志；idle watchdog）——
  // 评审 #1：escalate 语义 = 写任务——read-only 被拒/纠正为 workspace-write（B5），
  // danger-full-access 仅显式配置时许可并留痕（T2.5/D3）。
  const nr = normalizeRunnerValue(pick.runner)
  // 批 49 第四轮修复（🟡 #8）的运行时半：行级 runner 归一化的告警（antigravity 行上被丢弃的 codex
  // 专属字段 / dsh 行上被忽略的 runner 字段）必须随交付文本可见——手编 config 绕过 PUT 的 notes
  // 时不再静默。文案与 PUT notes 同源（normalizeRunnerValue 的 warnings），不改写语义。
  const runnerWarnNote = (nr.warnings ?? []).length > 0
    ? "\n\n[thincoder-suite] " + nr.warnings.join("\n[thincoder-suite] ") : ""
  // ★ 批 33（设计档 §9 守卫行 / §8 负向腿）：app-server 通道**只读**（平台无人值守对审批一律
  // 拒绝/cancel）⇒ 写任务必须**本地具名 fail-closed 拒绝**——不派发、不消耗预算、不写工作区
  //（与 B2/B3 同款纪律：绝不静默换后端）。指引 = 改回 codex-cli，或另选一行。
  if (nr.ok && nr.runner.kind === "codex-app-server") {
    return "Error: runner.kind=codex-app-server ——**本通道只读、不可用于写任务**"
      + "（平台无人值守对审批一律拒绝/cancel）——escalate 需要写沙箱。请把该行 runner 改回 codex-cli"
      + "（本地 Codex CLI 子进程，workspace-write），或点选别的候选行（当前候选：" + pool.map(labelOf).join(", ") + "）。"
  }
  // —— 批 49：antigravity 行（写模式）——
  if (nr.ok && nr.runner.kind === "antigravity-cli") {
    const globalRes = resolveAntigravityCliGlobals(config)
    const globalNote = (globalRes.warnings ?? []).length > 0
      ? "\n\n[thincoder-suite] " + globalRes.warnings.join("\n[thincoder-suite] ") : ""
    const rawAg = (config && typeof config === "object" && config.antigravityCli && typeof config.antigravityCli === "object") ? config.antigravityCli : {}
    const defaultTimeoutMs = Number.isInteger(rawAg.defaultTimeoutMs) && rawAg.defaultTimeoutMs >= ANTIGRAVITY_TIMEOUT_MIN_MS && rawAg.defaultTimeoutMs <= ANTIGRAVITY_TIMEOUT_MAX_MS
      ? rawAg.defaultTimeoutMs : ANTIGRAVITY_WRITE_DEFAULT_TIMEOUT_MS
    // 修复（🟡 #4/#6）：补上界 ANTIGRAVITY_TIMEOUT_MAX_MS（此前只判下界 ⇒ 99999999 会透传）。
    const idleTimeoutMs = resolveEscalateAntigravityIdleMs(rawAg)
    return runEscalateAntigravity(deps, {
      tag,
      runner: nr.runner,
      taskText: buildTaskBrief(task),
      effNote: globalNote + runnerWarnNote,
      background: background === true,
      defaultTimeoutMs,
      idleTimeoutMs,
    })
  }
  if (nr.ok && nr.runner.kind === "codex-cli") {
    const runner = nr.runner
    let sandbox = "workspace-write" // B5：escalate 默认且最低写沙箱
    if (runner.sandbox === "danger-full-access") {
      // T2.5/D3：全权沙箱必须显式配置；来源（哪一行）随日志留痕
      sandbox = "danger-full-access"
      console.warn("[thincoder-suite] escalate codex runner sandbox=danger-full-access explicitly configured (source: consultModels row \"" + tag + "\")")
    } else if (runner.sandbox && runner.sandbox !== "workspace-write") {
      console.warn("[thincoder-suite] escalate codex runner sandbox=" + runner.sandbox + " ignored — escalate requires workspace-write (B5)")
    }
    // D-02 L1（R1）：codex 行 effort 统一走 resolveCodexRowEffort（codex models catalog；
    // 同名→保持 / 非法→最近支持档（等距向上取）/ off→不传 / 目录未命中→透传+告警）。
    // 交付后保存已解析 runner（followup 复用，见上）。
    // R1 code review 折入（R2 §4.5）：effort-note 前缀统一 "\n\n[thincoder-suite] "。
    const globalRes = resolveCodexCliGlobals(config)
    const globalNote = (globalRes.warnings ?? []).length > 0
      ? "\n\n[thincoder-suite] " + globalRes.warnings.join("\n[thincoder-suite] ") : ""
    const effRes = await resolveCodexRowEffort(deps, runner, runner.effort, globalRes.globals)
    const effNote = globalNote + runnerWarnNote + (effRes.note ? "\n\n[thincoder-suite] " + effRes.note : "")
    // off → null（不传，codex 无 off）——effort 解析结果整体写回 runner（off 必须被清掉）
    const effRunner = { ...runner, effort: effRes.effort ?? undefined }
    return runEscalateCodex(deps, {
      cliCfg,
      tag,
      runner: effRunner,
      sandbox,
      taskText: CODEX_TASK_PREAMBLE + "\n\n" + buildTaskBrief(task),
      resumeThreadId: null,
      effNote,
      background: background === true, // R5 §7.2：codex 行同样接受 background（强制后台）
    })
  }

  // D-02 L1（R1）：dsh 行 effort 按行自身 provider/model 解析（不是父代理路由）——
  // 非法档 → 最近支持档回落 + note；元数据不可得 → fail-open 透传 + 响亮告警。
  const effRes = await resolveSupportedEffort(deps.ctx?.llm ?? null, pick.provider, pick.model, pick.effort ?? undefined)
  // R1 code review 折入（R2 §4.5）：effort-note 前缀统一 "\n\n[thincoder-suite] "（与其余消费点对齐）
  const effNote = runnerWarnNote + (effRes.note ? "\n\n[thincoder-suite] " + effRes.note : "")

  // 子代理请求（signal 因执行形态而异——同步路径 = budgetCap 内部截止 + 父级 abort 汇入；
  // background=true = job 的 ctrl（cancel → abort / 兜底 deadline abort），spawn 时注入）
  const request = {
    prompt: [{ type: "text", text: buildTaskBrief(task) }],
    parent: agent,
    persona: ESCALATE_PERSONA,
    label: "escalate " + tag,
    agentOptions: effRes.effort
      ? { provider: pick.provider, model: pick.model, reasoningEffort: effRes.effort }
      : { provider: pick.provider, model: pick.model },
    maxDepth: 1, // 防套娃双保险：飞刀的子代理不能再派子代理
    toolFilter: { deny: ["escalate", "consult_start", "consult_stop", "eng", "eng_coder"] },
  }

  // ★ 批 48（**用户 2026-11-19 裁定 A**）：deny 工具面闸门由「硬拒」降为「尽力收窄 + 自身硬护栏」。
  //   背景：0.2.1+ 的 `SubagentStartRequest` / `SubagentActivationSpec` **不含** toolFilter，
  //   `startLocal` 只组合 `agentPreset` ⇒ 宿主根本不执行这条名单（批 37 判据仍成立）。
  //   批 37 当初选择「拿不到就硬拒」；后果是 dsh 路线**永久不可用**，只剩 codex ——
  //   而用户本机 codex 不可用 ⇒ 整个飞刀功能被废。
  //   裁定 A 的依据：**真正的递归护栏不依赖平台工具面** ——
  //     ① 本函数开头的 `delegationDepth > 0` 判据：子代理**调不到** escalate（我们自己的代码）；
  //     ② `maxDepth: 1`：平台侧防套娃第二道。
  //   故未下发的 deny 名单只影响「子代理能否自行开会诊 / 进工程模式」（成本面子，且这些工具
  //   只作用于**它自己的**会话），不再值得为它硬拒整个功能。
  //   ★ 诚实边界：Agent Preset **挡不住宿主全局注册的工具**（与会诊只读同为「弱证」）⇒
  //     本路线**不提供** deny 名单的保证，只提供上述两道递归护栏；据此**响亮告警**、绝不假装。
  const dispatchSupport = subagentDispatchSupport(deps.ctx, "spawn")
  if (!dispatchSupport.dispatchable) {
    return "Error: escalate (" + tag + ") 拒绝运行 —— 没有可用的子代理派发路线"
      + "（reason=" + (dispatchSupport.reason ?? "unknown") + "）。"
      + "本次未派发任何子代理；fail-closed。"
  }
  const honorsToolFilter = dispatchSupport.toolFilter === true
  let toolFaceNote = ""
  if (!honorsToolFilter) {
    // 宿主不遵守 ⇒ 不递：递了反而会在「组合字段 fail-closed」处被拦（wantsComposition 判据）
    delete request.toolFilter
    // ★ 同一约束也命中 `persona`（批 48 实测：只剩 toolFilter 时后台 job 仍以
    //   「不遵守 persona ⇒ 拒绝派发」失败）。persona 是飞刀的**角色提示词**，不能凭空丢掉 ⇒
    //   **改为并入 prompt 正文**（内容逐字保留，只换承载位置），随后从请求里移除。
    if (request.persona !== undefined && dispatchSupport.persona !== true) {
      const personaText = typeof request.persona === "string" ? request.persona : String(request.persona ?? "")
      if (personaText.trim() !== "") {
        request.prompt = [{ type: "text", text: personaText + "\n\n" + buildTaskBrief(task) }]
      }
      delete request.persona
    }
    toolFaceNote = "[thincoder-suite] escalate (" + tag + ") 未下发 deny 工具面：本宿主不支持 toolFilter"
      + "（route=" + (dispatchSupport.route ?? "none") + "）；persona 已并入 prompt 正文（内容未丢，只换承载位置）。"
      + "递归防护仍有效 —— delegationDepth 判据（子代理调不到 escalate）+ maxDepth:1。"
    console.warn(toolFaceNote)
  }

  // —— R5 §7.2（D-27）：background=true → dsh 子代理后台 job 派发（免平台墙钟）——
  // run() 闭包内 dispatchSubagent + await run.result（ctx 引用在 job 生命周期内有效——
  // session 优雅销毁 → job cancel → abort 传递）；dshBackgroundTimeoutMs 兜底 deadline 到点
  // abort（挂起子代理不永悬 job）+ 超时信封（partial 保留）；簿记（touchedFiles 合并 + F12
  // 落盘——后台完成晚于工具返回，必须自查落盘）在 done 成功分支恰好一次（D-20）；失败/中止
  // 不簿记；cancel 传播：job kill → hooks.cancel → ctrl.abort → 子代理 abort。派发抛错 /
  // ctx.subagents 缺失 → 同步 + budgetCap 内部截止 + 响亮告警降级（现状路径）。
  const budgetCap = resolveCodexBudgetCapMs(config)
  // 批 26 搭车①（A26-5）：显式 background=false 指定同步快路径，且预算已达平台 run_code 墙钟
  // ⇒ 预算注定跑不完，文案点明「本路会白等」（US-5：同步派发的墙钟陷阱在派发时说清；
  // 回落形态〔background 省略但 jobs 缺失〕不在此列——eng.mjs 同名前置告警已覆盖它）。
  if (background === false && budgetCap >= PLATFORM_RUN_CODE_WALL_MS) {
    console.warn("[thincoder-suite] escalate background=false 指定同步快路径，且 codexCli.budgetCapMs=" + budgetCap
      + "ms 已达平台 run_code 墙钟 " + PLATFORM_RUN_CODE_WALL_MS + "ms——本路会白等：超过墙钟的预算部分注定被截断"
      + "（如需全预算请走后台 job 或 codex runner）")
  }
  // 批 21（FR-3 / D-32-6）：回落告警双通道——console.warn（既有字面，逐字节不变）+ 工具
  // 返回文本（本批新增；此前只 console ⇒ 翻转后默认走后台，父代理会以为派了后台、傻等一个
  // 不会来的通知 = 静默失败）。与 eng.mjs 同款**尾部后缀**并入下方同步路径的全部返回点
  //（回落分支不 return，落同步路径续行；advisor「回落 note 是后缀」先例同形——不破坏
  // 返回文本首段）。行为仍是回落同步、文案逐字节不变（D-32-5 硬约束）。
  // 批 48（裁定 A）：未下发 deny 名单的诚实说明随同步返回文本一起出现（后台 job 走下方 detail）
  let dshFallbackNote = toolFaceNote
  const fallbackSuffix = () => (dshFallbackNote ? "\n\n" + dshFallbackNote : "")
  // 批 21（FR-1② / D21-1）：三态判定——省略 ⇒ 派后台 job（新默认，与 eng_coder dsh 路径
  // 同款）；显式 false ⇒ 强制同步快路径（DP-1 方案 A 保留）；非布尔且非 false ⇒ 仍后台
  // （fail-safe，N-9/AC-15）。codex 行判定（runEscalateCodex 内 === true）不动——零漂移（AC-6）。
  if (background !== false) {
    const jobs = getJobsService(deps)
    // Preflight only checks jobs. The subagent service is checked inside run(); once a
    // handle is returned, an unavailable service is a terminal diagnostic failure.
    if (jobs && typeof jobs.start === "function") {
      // D-06（§4.3）：single-flight 派发前二次检查（入口检查之后到 jobs.start 之间的 await
      // 窗口——effort 解析等——内仍可能被他方派发占位；escalate 槽位与同步入口共用）
      const inFlight = checkInFlightJob(threadKey, "escalate")
      if (inFlight) return inFlight
      const ctrl = new AbortController()
      let settled = false
      let slotReady = false
      const settle = () => {
        settled = true
        if (slotReady) clearInFlightJob(threadKey, "escalate")
      }
      try {
        // R5 §7.2 挂死兜底：dshBackgroundTimeoutMs 到点 abort（挂起的子代理不永悬 job）——
        // 超时信封（partial 保留）附在 outcome；取消经 hooks.cancel → ctrl.abort
        const backstopMs = resolveDshBackgroundTimeoutMs(config)
        const started = jobs.start({
          kind: "escalate-dsh",
          label: "escalate dsh (" + tag + ", background)",
          outputLimitBytes: 131072,
          owner: ownerIdOf(agent),
          run: (handle) => {
            // 批 27 / US-5（D27-4 · A27-8）：落盘 home 探测透传会话 cwd——可选，缺省行为逐字不变
            const jobPersistOpts = { cwdHint: agent.session?.header?.cwd }
            let backstopTimer = null
            let backstopFired = false
            // ★★ 批 42（FR-4 / 锚 A-1 的第 5 个回调）：宽限截止对象——**只**在下面这一处
            //   **既有**兜底回调里武装（本文件零新增中止写点：计数恒 5；零新增 setTimeout 字面）。
            let forcedSettled = false
            const forced = createForcedSettle(deps.forcedSettleOpts)
            // 强制结算的来源说明：**仅强制路径非空** ⇒ 正常/既有失败路径的信封逐字不变
            const forcedNote = () => (forcedSettled ? "\n" + FORCED_SETTLE_NOTE : "")
            if (Number.isFinite(backstopMs) && backstopMs > 0) {
              backstopTimer = setTimeout(() => {
                backstopFired = true
                console.warn("[thincoder-suite] escalate dsh 后台子代理超兜底截止（dshBackgroundTimeoutMs="
                  + backstopMs + "）——abort 子代理（job 永悬防护，R5 §7.2）")
                // ★ 批 42：**先武装、再发中止**（中止写点仍是下面这一处既有 ctrl.abort）
                forced.armAfterAbort()
                try { ctrl.abort(timeoutError("escalate dsh background backstop deadline reached", "agent", "dshBackgroundTimeoutMs")) } catch { /* already aborted */ }
              }, backstopMs)
              backstopTimer.unref?.()
            }
            const timeoutEnvelope = (outputText) => {
              const partial = outputText ? "\nPartial output:\n" + outputText.slice(0, 2000) : ""
              return jobOutcome(handle, {
                status: "failed",
                detail: "dshBackgroundTimeoutMs backstop",
                output: "escalate (" + tag + ") ended: dsh 后台子代理超兜底截止（dshBackgroundTimeoutMs="
                  + backstopMs + "）到点，子代理已 abort——job 永悬防护（R5 §7.2，partial 保留）。"
                  + partial + codexFailureAdvisory({ text: outputText, code: "ABORTED" }) + effNote + forcedNote(),
              }, jobPersistOpts)
            }
            const done = (async () => {
              let sub
              try {
                if (!subagentDispatchAvailable(ctx, "spawn")) {
                  return jobOutcome(handle, { status: "failed", detail: "ctx.subagents unavailable", output: "escalate (" + tag + ") failed: ctx.subagents is unavailable inside background job (cannot recover after dispatch)" }, jobPersistOpts)
                }
                sub = await dispatchSubagent(ctx, "spawn", { ...request, signal: ctrl.signal })
                // ★★ 批 42（FR-4 / AC-10 / 锚 A-2）：等待点由**裸 await** 改为 **race** ——
                //   平台在 abort 之后既不 resolve 也不 reject 时，本 job 不再无界悬挂（到点必落账）。
                const raced = await raceForced(sub.result, forced)
                forcedSettled = raced.forced
                const result = raced.value
                const outputText = (result?.output ?? [])
                  .filter(b => b?.type === "text").map(b => b.text ?? "").join("\n").trim()
                // 竞态分支：兜底 deadline abort 与 run.result 正常返回的竞态（子代理可能以
                // stopReason=aborted 正常返回而非 reject）——backstopFired 后不再按成功处理
                if (backstopFired) return timeoutEnvelope(outputText)
                const stopReason = result?.stopReason ?? "unknown"
                if (stopReason !== "completed") {
                  // D-20：失败/中止不簿记——partial 内 Touched 行仅 advisory（D-11）
                  const diag = result?.diagnostic ? " — " + result.diagnostic : ""
                  const partial = outputText ? "\nPartial output:\n" + outputText.slice(0, 2000) : ""
                  return jobOutcome(handle, {
                    status: "failed",
                    detail: stopReason,
                    output: "escalate (" + tag + ") ended: " + stopReason + diag
                      + partial + codexFailureAdvisory({ text: outputText, code: null }) + effNote,
                  }, jobPersistOpts)
                }
                // D-20：簿记在 done 成功分支恰好一次（codex jobs done 同语义——后台完成晚于
                // 工具返回，advisor 的 F12 写点不会再跑，必须自查落盘；fail-safe 仅 warn）
                mergeEscalateTouched(state, parseTouchedFiles(outputText))
                try {
                  saveSessionState(agent.session.id, sessionStateViewWithGeneration(state), undefined, agent.session?.header?.cwd)
                } catch { /* N3 fail-safe */ }
                return jobOutcome(handle, {
                  status: "completed",
                  detail: "escalate delivered",
                  output: "escalate (" + tag + ") post-op report:\n" + (outputText || "(empty report)") + effNote,
                }, jobPersistOpts)
              } catch (e) {
                // 兜底 deadline / cancel 的 reject 兜底；start 抛错（不可达等）同落此
                if (backstopFired) return timeoutEnvelope("")
                if (ctrl.signal.aborted || e?.name === "AbortError") {
                  // 批 6 FR-AP5/FR-AP6：detail 由纯丢失形态 "aborted" 换成机器短标签（D-AP6）；
                  // output 前缀逐字保留 + 溯源后缀。
                  // 批 6 修复轮（审计 #3 / D-AP3 + §5.1 图 1 W2）：本控制器另一写者是**宿主 job kill**
                  //（cancel 回调，reason 未打标）——该面归 `cancel@settle`，不是 `unknown@agent`。
                  const hostSrc = hostAbortSource(ctrl.signal)
                  const src = hostSrc ?? (ctrl.signal.aborted ? ctrl.signal : e)
                  const layer = hostSrc ? hostSrc.abortInfo.layer : "agent"
                  return jobOutcome(handle, {
                    status: "failed",
                    detail: abortTag(hostSrc ?? e, ctrl.signal, "agent") ?? "aborted",
                    output: deathLine(annotateAbort(new Error("escalate (" + tag + ") aborted."), src, layer, "dsh subagent abort"), src),
                  }, jobPersistOpts)
                }
                return jobOutcome(handle, { status: "failed", detail: String(e?.message ?? e), output: "escalate (" + tag + ") failed to start: " + (e?.message ?? String(e)) }, jobPersistOpts)
              } finally {
                if (backstopTimer) clearTimeout(backstopTimer)
                // ★ 批 42（§6.3 后置 / AC-12）：成功 / 既有失败 / 强制三条路径都在这里清宽限计时器
                forced.disarm()
                settle()
                if (forcedSettled) {
                  // D6：强制路径上 dispose 只 **fire-and-forget**（dispose 自己也可能挂住）
                  try { void sub?.dispose?.().catch(() => {}) } catch { /* 同步抛错同样不得升级 */ }
                } else {
                  try { if (sub) await sub.dispose() } catch { /* already disposed */ }
                }
              }
            })()
            done.catch(() => { /* 观察者兜底：reject 已转为 outcome */ })
            return { cancel: (reason) => { try { ctrl.abort(reason) } catch { /* noop */ } }, done }
          },
        })
        // D-06：登记槽位（settle 时经 done finally 清除）；D-05：branded string 直接渲染；
        // UI-2（D-09）：句柄 + 接续指令——完成通知只含一行指针，全文经 job_output 读取
        setInFlightJob(threadKey, "escalate", started)
        slotReady = true
        if (settled) clearInFlightJob(threadKey, "escalate")
        return jobsDispatchReply({
          prefix: "escalate",
          jobId: started,
          budgetMs: backstopMs, // dsh 后台任务的到期视界 = 挂死兜底截止（免墙钟；同步钳制不适用）
          detail: tag + " · dsh 子代理后台执行（挂死兜底 dshBackgroundTimeoutMs）"
            + (toolFaceNote ? " · 未下发 deny 工具面（见返回正文）" : ""),
        }) + (toolFaceNote ? "\n\n" + toolFaceNote : "")
      } catch (e) {
        // R5 §7.2 派发降级：jobs.start 抛错 → 同步 + 内部截止 + 响亮告警（不静默吞）
        dshFallbackNote = "[thincoder-suite] ctx.jobs 派发失败（" + (e?.message ?? String(e))
          + "）——escalate background=true 回落同步执行（budgetCap 内部截止）"
        console.warn(dshFallbackNote)
      }
    } else {
      // jobs / ctx.subagents 缺失 → 同步降级（budgetCap 内部截止，响亮告警——绝不无声）
      dshFallbackNote = "[thincoder-suite] escalate background=true 不可用（"
        + (jobs && typeof jobs.start === "function" ? "ctx.subagents 缺失" : "ctx.jobs 缺失")
        + "）——回落同步执行（budgetCap 内部截止）"
      console.warn(dshFallbackNote)
    }
  }

  // DP-1 方案 A（R2 §4.2）：dsh 子代理路径内部截止——await run.result 此前无界等待（600s
  // 墙钟下超限会被静默截断且无术后报告）。到点 abort + 响亮告警。批 21（FR-1②）后本同步
  // 快路径只在两种形态到达：显式 background=false（短任务逃生口）与 jobs 缺失/派发失败
  // 回落（FR-3 告警已随返回文本可见）；长任务默认已后台，回落态请装 dsh-jobs-local +
  // dsh-tool-jobs（或改走 codex runner / 拆分 stages）。
  const dshCtrl = new AbortController()
  let dshTimedOut = false
  // ★ 批 42（FR-4 / 锚 A-1 的第 6 个回调）：同步路径的宽限截止对象——只在本回调里武装
  let forcedSettled = false
  const forced = createForcedSettle(deps.forcedSettleOpts)
  const forcedNote = () => (forcedSettled ? "\n" + FORCED_SETTLE_NOTE : "")
  const dshTimer = setTimeout(() => {
    dshTimedOut = true
    console.warn("[thincoder-suite] escalate dsh 子代理路径超内部截止（budgetCapMs=" + budgetCap
      + "）——abort 子代理（dsh 路径受平台墙钟约束；如需长任务请走 codex runner 或拆分 stages）")
    // ★ 批 42：**先武装、再发中止**（中止写点仍是下面这一处既有 dshCtrl.abort）
    forced.armAfterAbort()
    try { dshCtrl.abort(timeoutError("escalate dsh subagent deadline reached", "agent", "budgetCapMs")) } catch { /* already aborted */ }
  }, budgetCap)
  dshTimer.unref?.()
  // 批 6 FR-AP5：中继写点补 reason（只加载荷，不改触发条件/时长）——layer agent（我方中继）
  const forwardSignal = () => { try { dshCtrl.abort(abortError(signal, "agent", "parent signal relayed")) } catch { /* already aborted */ } }
  if (signal) {
    if (signal.aborted) forwardSignal()
    else signal.addEventListener("abort", forwardSignal, { once: true })
  }

  let run
  try {
    run = await dispatchSubagent(ctx, "spawn", { ...request, signal: dshCtrl.signal }) // 截止 + 父级 abort 二合一（父 signal 经 forwardSignal 汇入）
  } catch (e) {
    clearTimeout(dshTimer)
    forced.disarm() // 批 42（代码评审 🔵2）：spawn 期抛错同样清宽限计时器（§6.3 后置）
    return "escalate (" + tag + ") failed to start: " + (e?.message ?? String(e)) + fallbackSuffix()
  }

  let result
  try {
    // ★★ 批 42（FR-4 / AC-10 的同步腿 / 锚 A-2 的第 5 个等待点）：同样改成 **race**
    const raced = await raceForced(run.result, forced)
    forcedSettled = raced.forced
    result = raced.value
  } catch (e) {
    if (dshTimedOut) {
      return "escalate (" + tag + ") ended: dsh 子代理路径超内部截止（budgetCapMs=" + budgetCap
        + "）到点，子代理已 abort——dsh 子代理路径受平台墙钟约束，超限任务被终止；如需长任务请走 codex runner 或拆分 stages。" + fallbackSuffix()
    }
    if (signal?.aborted || e?.name === "AbortError") {
      // 批 6 FR-AP5：归因源优先级——dshCtrl（我方：budgetCap 截止 / 父信号中继）→ 调用方信号 → 错误
      const src = dshCtrl.signal.aborted ? dshCtrl.signal : (signal?.aborted ? signal : e)
      const layer = dshCtrl.signal.aborted ? "agent" : (signal?.aborted ? "settle" : "agent")
      return deathLine(annotateAbort(new Error("escalate (" + tag + ") aborted."), src, layer, "dsh subagent abort"), src) + fallbackSuffix()
    }
    return "escalate (" + tag + ") error: " + (e?.message ?? String(e)) + fallbackSuffix()
  } finally {
    clearTimeout(dshTimer)
    // ★ 批 42（§6.3 后置 / AC-12）：成功 / 既有失败 / 强制三条路径都在这里清宽限计时器
    forced.disarm()
    if (forcedSettled) {
      // D6：强制路径上 dispose 只 **fire-and-forget**（dispose 挂死也不得拖回无界等待）
      try { void run?.dispose?.().catch(() => {}) } catch { /* 同步抛错同样不得升级 */ }
    } else {
      try { await run.dispose() } catch { /* already disposed */ }
    }
  }

  const stopReason = result?.stopReason ?? "unknown"
  const outputText = (result?.output ?? [])
    .filter(b => b?.type === "text").map(b => b.text ?? "").join("\n").trim()

  if (dshTimedOut) {
    // R3 code review 收尾 ②（R4 折入，设计 §6.5）：竞态分支（截止 abort 与 run.result 正常
    // 返回的竞态——上方 throw 分支未触发）补 codexFailureAdvisory，与 eng 同形态：
    // partial 内 Touched 行 advisory 解析（提示可见但不并入审计范围，D-11/D-20）。
    // ★ 批 42（FR-5 / 审计 F1）：**强制分支不得沿用「超限任务被终止」**——我们无法终止子代理，
    //   那句旧话是假声明，与紧随其后的诚实来源说明（forcedNote）自相矛盾。
    //   强制分支改用诚实措辞（未响应 abort / 无法终止 / 可能仍在后台运行）；
    //   **非强制分支（既有超时路径）逐字不动**（AC-2）。
    const deadlineLine = forcedSettled
      ? "escalate (" + tag + ") ended: dsh 子代理路径超内部截止——内部截止值取自 codexCli.budgetCapMs=" + budgetCap
        + "，到点后已向子代理发出 abort，但它未响应（插件无法终止子代理：它可能仍在后台运行）；如需长任务请走 codex runner 或拆分 stages。"
      : "escalate (" + tag + ") ended: dsh 子代理路径超内部截止（budgetCapMs=" + budgetCap
        + "）到点，子代理已 abort——dsh 子代理路径受平台墙钟约束，超限任务被终止；如需长任务请走 codex runner 或拆分 stages。"
    return deadlineLine
      + "\nPartial output:\n" + outputText.slice(0, 2000) + codexFailureAdvisory({ text: outputText, code: null }) + effNote + fallbackSuffix() + forcedNote()
  }

  if (stopReason !== "completed") {
    // D-20：失败交付不簿记（不并 touched/不置 mutated）——partial 内 Touched 行仅 advisory
    const diag = result?.diagnostic ? " — " + result.diagnostic : ""
    return "escalate (" + tag + ") ended: " + stopReason + diag
      + "\nPartial output:\n" + outputText.slice(0, 2000) + codexFailureAdvisory({ text: outputText, code: null }) + effNote + fallbackSuffix()
  }
  // D-20：成功分支簿记——飞刀改动并入父级评审范围（advisor 的 touchedFiles 兜底必须看到）
  mergeEscalateTouched(state, parseTouchedFiles(outputText))
  return "escalate (" + tag + ") post-op report:\n" + (outputText || "(empty report)") + effNote + fallbackSuffix()
}
