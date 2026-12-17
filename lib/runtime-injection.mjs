// runtime-injection.mjs — 2026-12-16 设计 v2.1 · D-A8 共享预算底座（零本地依赖叶子）
//
// 唯一权威：预算常量只在本档出现一份字面量；lib/index.mjs 只导入并 re-export 旧上限。
// 旧 assembleInjection / composeInjectionForMode 语义保留；本档提供新段（常驻指令 / lore 提示 /
// 24 步提醒）的唯一显式合并出口 composeRuntimeInjection，以及常驻指令构建器 buildTaskDirective。
// 禁止本档导入 index / task-reminder / lore-hint（依赖方向固定：index → 三个叶子，杜绝入口环）。

/** 旧版标准模式注入总上限（assembleInjection 的既有标定值，保持原语义）。 */
export const INJECT_TOTAL_MAX_CHARS = 1150

/** 旧版工程模式注入总上限（base + 规划便签的既有标定值，保持原语义）。 */
export const INJECT_TOTAL_MAX_CHARS_ENGINEERING = 1712

/** 常驻任务台账动作指令的硬顶（两版文案都必须 ≤ 本值；超限测试红，不做半截裁剪）。 */
export const TASK_DIRECTIVE_MAX_CHARS = 600

/** 24 步停滞提醒固定文案的硬顶。 */
export const TASK_REMINDER_MAX_CHARS = 240

/** dsh-lore 可选只读线索提示的硬顶。 */
export const LORE_HINT_MAX_CHARS = 500

/** 新总上限（标准模式）= 旧标准上限 + 指令 + 提醒 + 两个分隔符，由常量派生。 */
export const INJECT_TOTAL_MAX_CHARS_V2_STANDARD =
  INJECT_TOTAL_MAX_CHARS + TASK_DIRECTIVE_MAX_CHARS + TASK_REMINDER_MAX_CHARS + 2

/** 新总上限（工程模式）= 旧工程上限 + 指令 + lore + 提醒 + 三个分隔符，由常量派生。 */
export const INJECT_TOTAL_MAX_CHARS_V2_ENGINEERING =
  INJECT_TOTAL_MAX_CHARS_ENGINEERING + TASK_DIRECTIVE_MAX_CHARS + LORE_HINT_MAX_CHARS + TASK_REMINDER_MAX_CHARS + 3

/**
 * 常驻任务台账指令（D-A5 / FR-A3）。标准模式与工程模式共用同一份动作指令；
 * 仅当当前 agent 的公开工具表可见 timeline_tasks 时切换为分工句。
 * 文案约束：不出现「一定存在未落账进展」之类断言；明确无变化无需空写；长度 ≤ TASK_DIRECTIVE_MAX_CHARS。
 * @param {{timelineVisible?: boolean}} [opts]
 * @returns {string}
 */
export function buildTaskDirective(opts = {}) {
  const timelineVisible = opts === true || Boolean(opts && opts.timelineVisible === true)
  if (timelineVisible) {
    return [
      "[thincoder 任务台账指令] 分工：Timeline（timeline_tasks）管本轮/会话执行计划与细步骤；",
      "tasks.json 是跨会话持久账本，管跨会话持久事实、决策、阻塞、证据与交接。",
      "不要为每个 Timeline 叶子重复建 task；只在持久事实变化或交付收口时更新本台账",
      "（必要时 task_list / task_add / task_update / task_done）。",
      "目标/进度/计时用 goal_add / goal_update / task_update / task_work；只读报告 task_report。",
      "若持久事实有变化请记录；无变化无需空写。",
    ].join("")
  }
  return [
    "[thincoder 任务台账指令] tasks.json 是跨会话持久账本。开工先 task_list 查阅旧账；",
    "需要登记时用 task_add 写明具体 check（怎么算完成；等用户裁决用 kind=decision）。",
    "检查点用 task_update / task_done 记录进展、阻塞与决策；目标/进度/计时用 goal_add / goal_update / task_update / task_work；只读报告用 task_report；完成答复前先 task_list 核对。",
    "若持久事实有变化请及时记录；无变化无需空写。",
  ].join("")
}

/**
 * 显式预算合并（D-A8）：旧 base 原样保留；新段按 base → directive → loreHint → reminder 顺序，
 * 仅追加非空字符串，每段前加一个换行；缺席段不占分隔符。
 * 每个可选段若超过自己的硬顶 ⇒ fail-safe 省略整段（绝不切半截；构建器自身亦保证不超限）。
 * @param {{base?: string, directive?: string, loreHint?: string, reminder?: string}} [parts]
 * @returns {string}
 */
export function composeRuntimeInjection(parts = {}) {
  const p = parts && typeof parts === "object" ? parts : {}
  let out = typeof p.base === "string" ? p.base : ""
  const segments = [
    [p.directive, TASK_DIRECTIVE_MAX_CHARS],
    [p.loreHint, LORE_HINT_MAX_CHARS],
    [p.reminder, TASK_REMINDER_MAX_CHARS],
  ]
  for (const [seg, max] of segments) {
    if (typeof seg !== "string" || seg === "") continue
    if (seg.length > max) continue
    out = out === "" ? seg : out + "\n" + seg
  }
  return out
}
