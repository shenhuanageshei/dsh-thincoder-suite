// proxy-probe.mjs — 代理 URL 解析 + TCP 探活 + 凭据掩码（批 49，设计档 §6.2）。
//
// 纯函数 + 一个 TCP 连接，不依赖 adapter（D4：代理是 antigravity 的**硬前置**：探不到就
// 零任务子进程、不自动回落、无 proxyMode none 档）。
//
// 边界：
// - 只认 http/https；默认端口 80/443；host 可解析（IPv6 去方括号）。
// - 凭据掩码：//user:pass@ → //***@（只用于人话/诊断面，绝不回显原文凭据）。
// - 探活只证明「有进程在监听」，不证明代理可用；代理可用性由 CLI 的实际请求失败暴露
//   （进 PROCESS_ERROR/TIMEOUT 诊断）。
import { connect as netConnectDefault } from "node:net"

/** query 里视为凭据的键（与掩码正则同源；新增键只改这一份名单）。 */
const SENSITIVE_QUERY_KEY = /([?&](?:access_token|api[_-]?key|token|password|passwd|secret)=)[^&#]*/gi

/**
 * 凭据掩码（单一事实源）：userinfo + 敏感 query 键。
 * ★ 必须**不依赖 URL 可解析**——「URL 无法解析」分支也要用它（N-3：不可解析的值同样不得
 *   把 token / apiKey / password 原样写进诊断）。parseProxyUrl 与适配器的不可解析分支同源调用。
 * @param {unknown} raw
 * @returns {string}
 */
export function maskProxyUrl(raw) {
  let masked = String(raw ?? "").replace(/\/\/[^/@]*@/, "//***@")
  masked = masked.replace(SENSITIVE_QUERY_KEY, "$1***")
  return masked
}

/**
 * 解析代理 URL。
 * @param {string} raw
 * @returns {{ok: true, host: string, port: number, masked: string, protocol: string}
 *          |{ok: false, error: string}}
 */
export function parseProxyUrl(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, error: "proxyUrl 必须是非空字符串" }
  const trimmed = raw.trim()
  let u
  try { u = new URL(trimmed) } catch (e) { return { ok: false, error: "proxyUrl 无法解析：" + (e?.message ?? String(e)) } }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, error: "proxyUrl 只支持 http/https（got " + JSON.stringify(u.protocol) + "）" }
  }
  const host = u.hostname.replace(/^\[|\]$/g, "")
  if (!host) return { ok: false, error: "proxyUrl 缺少 host" }
  const port = u.port ? Number(u.port) : (u.protocol === "https:" ? 443 : 80)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return { ok: false, error: "proxyUrl 端口非法：" + u.port }
  // 凭据掩码：userinfo 段 + query 里的敏感键（token/apikey/password/secret）都要掩。
  // 修复（🔵 #14 / 第三轮评审 🟡 #3）：与不可解析分支共用 maskProxyUrl（单一事实源）。
  return { ok: true, host, port, masked: maskProxyUrl(trimmed), protocol: u.protocol }
}

/**
 * TCP 探活（有界）。失败/超时 ⇒ {ok:false,error}；成功立即 destroy。
 * @param {{host: string, port: number, timeoutMs?: number, netConnect?: Function}} opts
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
export function probeProxy(opts) {
  const o = opts ?? {}
  const host = String(o.host ?? "")
  const port = Number(o.port)
  const timeoutMs = Number.isFinite(o.timeoutMs) && o.timeoutMs > 0 ? o.timeoutMs : 1500
  const connect = typeof o.netConnect === "function" ? o.netConnect : netConnectDefault
  return new Promise((resolveDone) => {
    let settled = false
    let socket = null
    let timer = null
    const fin = (ok, error) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      try { socket?.destroy?.() } catch { /* noop */ }
      resolveDone(ok ? { ok: true } : { ok: false, error: error ?? "unknown" })
    }
    try {
      socket = connect({ host, port })
    } catch (e) {
      return fin(false, "connect 抛错：" + (e?.message ?? String(e)))
    }
    timer = setTimeout(() => fin(false, "timeout（" + timeoutMs + "ms）"), timeoutMs)
    if (timer.unref) timer.unref()
    socket?.once?.("connect", () => fin(true))
    socket?.once?.("error", (e) => fin(false, (e && (e.code || e.message)) || "connect error"))
  })
}
