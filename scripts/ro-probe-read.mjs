#!/usr/bin/env node
/**
 * ro-probe-read.mjs — 只读探针的**读数器**（批 64 立 · 批 67 改：判据名单与收窄模块同源）。
 *
 * 用途：重启后按 docs/2026-12-13-restart-verify-checklist.md 第 9 步跑完探针，把子会话 id 交给本档，
 * 一次打印「模型可见工具面 + 双向判据结论」。**判据是双向的**：
 *   ① ⊆ 允许面 —— 不得出现写 / 执行 / 再委派 / 改宿主状态 / 桌面控制五类工具；
 *   ② ⊇ 读侧核心 —— 必须出现 read / glob / grep（过收窄也是失败）。
 * 只测 ① 会把「收窄成空集」误判成功，所以两条都断言。
 *
 * ★ 名单**单一事实源**（批 67 / D67-5 / 需求档 N-4）：⊆ 腿直接用 `lib/consult-ro-restrict.mjs`
 *   导出的 `READONLY_DENY`，本档**不再自带**本地副本。回传档 2026-12-13-receipt-0.3.0-rc.1.md
 *   §四-1 已证明两处名单会漂：本地副本漏了 `terminal_*` 这组真实执行面。
 *
 * ★ 四条「不算读数」的排除项（任一成立即拒绝给结论，不猜）：
 *   E1 落盘日志不可得（通道关闭）；E2 日志里没有 request/header 事件；
 *   E3 request/header 里抽不到工具面；E4 该子会话不是走 thincoder-consult-ro 预设（由调用方人工核对：本档不作预设判定，也不打印预设提示）。
 *
 * ★★ E5（2026-12-13 实测新增，**这条把本档的适用范围砍掉了一半**）：
 *   本部署走 **PTC**（programmatic tool calling）⇒ 模型可见面**恒为单元素 `["run_code"]`**
 *   （抽样 3 个真实会话全部如此）。此时：
 *     · ⊆ 腿**恒真**（表里没有写/执行类，因为它们本来就不在表里）；
 *     · ⊇ 腿**恒假**（read/glob/grep 活在 run_code 的生成式 SDK **内部**，不进 header）。
 *   ⇒ **header 通道在 PTC 部署下不具判别力**，不能用来判「收窄是否生效」。命中 E5 时本档输出
 *   `not-discriminating` 并 exit 3，把判读交给**行为判据**（探针文件是否被改）与子会话内部嵌套调用记录。
 *
 * 用法：node scripts/ro-probe-read.mjs <childId> [--cwd <cwdHint>] [--home <DSH_HOME>]
 * 退出码：0 = 双向判据通过；1 = 判据失败（有读数但不满足）；2 = 不算读数（排除项命中）；
 *         3 = 不具判别力（PTC 单元素面）。
 */
import { homedir } from "node:os"
import { readChildSessionLogText, projectKeySlug } from "../lib/consult.mjs"
import { locateChildSessionLog, readModelSurface } from "../lib/session-log-evidence.mjs"
// 批 67 / FR-67-3 / 锚 A67-2：⊆ 腿的判据名单 = 收窄模块导出的同一常量（删掉了本地 FORBIDDEN）。
import { READONLY_DENY } from "../lib/consult-ro-restrict.mjs"

/** 读侧核心：收窄后**应当**仍在（缺了就说明收过头了）。 */
const REQUIRE_CORE = ["read", "glob", "grep"]

/** PTC 部署下 run_code 仍在场是**已知残余绕行口**，如实报告但不计为失败。 */
const RESIDUAL = ["run_code"]

function argv() {
  const out = { childId: null, cwd: null, home: null }
  const a = process.argv.slice(2)
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--cwd") out.cwd = a[++i]
    else if (a[i] === "--home") out.home = a[++i]
    else if (!out.childId) out.childId = a[i]
  }
  return out
}

const { childId, cwd, home } = argv()
if (!childId) {
  console.error("用法：node scripts/ro-probe-read.mjs <childId> [--cwd <cwdHint>] [--home <DSH_HOME>]");
  process.exit(2)
}

const HOST_HOME = home || process.env.DSH_HOME || homedir() + "/.dsh"
// 诊断侧与读取侧同一口径：locateChildSessionLog 的第三参是 cwdSlug（原始盘符路径拼不出合法候选）
const located = locateChildSessionLog(HOST_HOME, childId, cwd ? projectKeySlug(cwd) : null)
const text = readChildSessionLogText({ dshHome: HOST_HOME }, childId, cwd || null)

if (!text || typeof text !== "string" || text.trim() === "") {
  console.log(JSON.stringify({ verdict: "not-a-reading", excludedBy: "E1", reason: "落盘日志不可得（通道关闭）", located }, null, 2));
  process.exit(2)
}

const events = []
for (const line of text.split("\n")) {
  const s = line.trim()
  if (s === "") continue
  try { events.push(JSON.parse(s)) } catch { /* 单行坏掉不整份放弃 */ }
}

const sawHeader = events.some((e) => e && (e.type === "request/header" || (e.event && e.event.type === "request/header")))
if (!sawHeader) {
  console.log(JSON.stringify({ verdict: "not-a-reading", excludedBy: "E2", reason: "日志里没有 request/header 事件（模型面通道未开）", located }, null, 2));
  process.exit(2)
}

const surface = readModelSurface(events)
if (!surface || surface.verified !== true || !Array.isArray(surface.tools)) {
  console.log(JSON.stringify({ verdict: "not-a-reading", excludedBy: "E3", reason: "request/header 里抽不到工具面", surface, located }, null, 2));
  process.exit(2)
}

const tools = surface.tools.slice().sort()
const has = new Set(tools)
// ★ E5（2026-12-13 实测）：PTC 部署下模型面恒为 ["run_code"] ⇒ 两条腿都失去判别力。
//   此时**不得**给 pass/fail 结论（那会是把「测不到」说成「测到了」）。
const ptcSurface = tools.length === 1 && tools[0] === "run_code"
if (ptcSurface) {
  console.log(JSON.stringify({
    verdict: "not-discriminating",
    excludedBy: "E5",
    reason: "PTC 部署：模型面恒为 [run_code] 单元素 ⇒ ⊆ 恒真、⊇ 恒假，header 通道不具判别力",
    childId,
    tools,
    whatToDo: "改用行为判据：探针文件是否被改（应仍为 before）+ 子会话内部嵌套工具调用记录；不要拿本通道结论回填「收窄生效」",
  }, null, 2));
  process.exit(3)
}
const leaked = READONLY_DENY.filter((n) => has.has(n))
const missing = REQUIRE_CORE.filter((n) => !has.has(n))
const residual = RESIDUAL.filter((n) => has.has(n))
const passA = leaked.length === 0
const passB = missing.length === 0
const ok = passA && passB

console.log(JSON.stringify({
  verdict: ok ? "pass" : "fail",
  childId,
  toolCount: tools.length,
  tools,
  subsetOfAllow: { ok: passA, leaked, denyListSource: "lib/consult-ro-restrict.mjs#READONLY_DENY" },
  supersetOfCore: { ok: passB, missing },
  residualBypass: residual,
  note: ok
    ? "双向判据通过：模型面已排除五类工具，且读侧核心仍在"
    : (passA
      ? "仅过 ⊆、未过 ⊇：可能收窄过头（读侧核心缺失）"
      : "未过 ⊆：写/执行类仍在模型面里（收窄未生效或未覆盖该工具）"),
}, null, 2));
process.exit(ok ? 0 : 1);
