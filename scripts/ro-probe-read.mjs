#!/usr/bin/env node
/**
 * ro-probe-read.mjs — 只读探针的**读数器**（批 64 · AC-6 判据的机械出口）。
 *
 * 用途：重启后按 docs/2026-12-13-restart-verify-checklist.md 第 9 步跑完探针，把子会话 id 交给本档，
 * 一次打印「模型可见工具面 + 双向判据结论」。**判据是双向的**：
 *   ① ⊆ 允许面 —— 不得出现写 / 执行 / 再委派类（FORBIDDEN 九个）；
 *   ② ⊇ 读侧核心 —— 必须出现 read / glob / grep（过收窄也是失败）。
 * 只测 ① 会把「收窄成空集」误判成功，所以两条都断言。
 *
 * ★ 四条「不算读数」的排除项（任一成立即拒绝给结论，不猜）：
 *   E1 落盘日志不可得（通道关闭）；E2 日志里没有 request/header 事件；
 *   E3 request/header 里抽不到工具面；E4 该子会话不是走 thincoder-consult-ro 预设（由调用方人工核对，本档打印提示）。
 *
 * 用法：node scripts/ro-probe-read.mjs <childId> [--cwd <cwdHint>] [--home <DSH_HOME>]
 * 退出码：0 = 双向判据通过；1 = 判据失败（有读数但不满足）；2 = 不算读数（排除项命中）。
 */
import { homedir } from "node:os"
import { readChildSessionLogText } from "../lib/consult.mjs"
import { locateChildSessionLog, readModelSurface } from "../lib/session-log-evidence.mjs"

/** 写 / 执行 / 再委派类：收窄后**不应**出现在模型面里。 */
const FORBIDDEN = [
  "bash", "pwsh", "write", "edit", "str_replace_editor",
  "subagent", "subagent_fork", "workflow", "ralph",
]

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
const located = locateChildSessionLog(HOST_HOME, childId, cwd || null)
const text = readChildSessionLogText({}, childId, cwd || null)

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
const leaked = FORBIDDEN.filter((n) => has.has(n))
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
  subsetOfAllow: { ok: passA, leaked },
  supersetOfCore: { ok: passB, missing },
  residualBypass: residual,
  note: ok
    ? "双向判据通过：模型面已排除写/执行类，且读侧核心仍在"
    : (passA
      ? "仅过 ⊆、未过 ⊇：可能收窄过头（读侧核心缺失）"
      : "未过 ⊆：写/执行类仍在模型面里（收窄未生效或未覆盖该工具）"),
}, null, 2));
process.exit(ok ? 0 : 1);
