// child-process.mjs — 子进程可执行解析与进程树终止（批 49 / D13 从 codex-adapter 抽出）。
//
// 为什么抽出来：antigravity adapter 与 codex adapter 需要**同一套**「裸名 → 可执行文件」与
// 「杀整棵进程树」实现。D13：同一机制两处实现必漂；codex 侧改为 import + 重新导出，公开 API
// 与行为零变（test/codex-runner.test.mjs 从 codex-adapter 导入 resolveExecutableFile）。
//
// 边界（逐字沿用 codex-adapter 原实现）：
// - 无 shell：可执行名拒绝 shell 元字符；Windows 裸名先扫 .exe，再找 .cmd shim 并解析 JS 入口
//   后用 node 直启（全程无 shell）。
// - killTree：Windows `taskkill /PID <pid> /T /F`；POSIX `process.kill(-pid, SIGKILL)`
//   （detached 进程组）；失败 false，由调用方升级 CLEANUP_FAILED。
import { spawn as nodeSpawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"

/** shell 元字符（反引号以 \x60 转义表示，避免本注释/正则字面被误读）。 */
export const SHELL_META = /[&|;<>()^%!?`*"]/

/** PATH 列表拆分（与 codex-adapter 原实现逐字一致：分号分隔——行为零变，D13）。 */
function splitPathList(deps) {
  const env = deps.env ?? process.env
  const rawList = env.PATH ?? env.Path ?? ""
  return rawList.split(";").filter(Boolean)
}

function findOnPath(deps, name) {
  for (const dir of splitPathList(deps)) {
    const p = join(dir.trim(), name)
    if (existsSync(p)) return p
  }
  return null
}

/** 从 npm cmd-shim 内容提取 JS 入口路径：扫全部含 dp0 的带引号 .js 引用，取最后一个
 *  （npm shim 有 %~dp0 与 %dp0% 两种形态；node.exe 引用因不以 .js 结尾被天然排除）。 */
function jsTargetFromCmdShim(content) {
  const re = /"([^"]*dp0[^"]*\.js)"/gi
  let rel = null
  let m
  while ((m = re.exec(content)) !== null) rel = m[1]
  return rel
}

/**
 * 裸名/路径 → { file, prefixArgs }（无 shell）。Windows：含分隔符或 .exe 结尾 → 直接用
 * （须存在）；裸名 → PATH 扫 .exe → 找 .cmd shim 解析 JS 入口 → node 直启。
 * 非 Windows：PATH 精确名；找不到原样返回（spawn ENOENT → RUNNER_UNAVAILABLE）。
 * @param {object} deps — 注入缝 { platform?, env? }
 * @param {string} executable
 * @returns {{file: string, prefixArgs: string[]}|null}
 */
export function resolveExecutableFile(deps, executable) {
  const platform = deps.platform ?? process.platform
  const raw = String(executable ?? "").trim()
  if (raw === "" || SHELL_META.test(raw)) return null
  if (platform === "win32") {
    const hasSep = raw.indexOf("/") >= 0 || raw.indexOf("\\") >= 0
    const endsExe = raw.slice(-4).toLowerCase() === ".exe"
    if (hasSep || endsExe) {
      const p = isAbsolute(raw) ? raw : resolve(raw)
      return existsSync(p) ? { file: p, prefixArgs: [] } : null
    }
    const exeName = endsExe ? raw : raw + ".exe"
    const exe = findOnPath(deps, exeName)
    if (exe) return { file: exe, prefixArgs: [] }
    const cmdName = raw.slice(-4).toLowerCase() === ".cmd" ? raw : raw + ".cmd"
    const cmdPath = findOnPath(deps, cmdName)
    if (cmdPath) {
      try {
        const rel = jsTargetFromCmdShim(readFileSync(cmdPath, "utf8"))
        if (rel) {
          // 剥掉前导 %~dp0\ 或 %dp0%\ 占位（shim 的 dp0 = cmd 文件所在目录）
          const cleaned = rel.replace(/^%~?dp0%?[\\/]/, "")
          const jsPath = join(dirname(cmdPath), cleaned)
          if (existsSync(jsPath)) return { file: process.execPath, prefixArgs: [jsPath] }
        }
      } catch { /* shim 不可读 → null */ }
    }
    return null
  }
  if (raw.indexOf("/") >= 0) {
    const p = isAbsolute(raw) ? raw : resolve(raw)
    return existsSync(p) ? { file: p, prefixArgs: [] } : null
  }
  return { file: findOnPath(deps, raw) ?? raw, prefixArgs: [] }
}

/**
 * 终止整棵进程树（codex/antigravity 共用）。
 * @param {object} deps — { spawn?, platform? }
 * @param {object} child — 子进程句柄（需有 pid/kill）
 * @returns {Promise<boolean>} true = 已发出终止且命令成功
 */
export function killTree(deps, child) {
  return new Promise((resolveDone) => {
    try {
      if (!child || typeof child.pid !== "number") return resolveDone(false)
      const platform = deps.platform ?? process.platform
      if (platform === "win32") {
        // 与 codex-adapter 原实现同一回落：未注入 spawn 时用真 spawn（生产路径就是这个）。
        const spawn = deps.spawn ?? nodeSpawn
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true })
        let done = false
        const fin = (ok) => { if (!done) { done = true; resolveDone(ok) } }
        killer.on("exit", (code) => fin(code === 0))
        killer.on("error", () => fin(false))
        setTimeout(() => fin(false), 8000).unref?.()
      } else {
        try { process.kill(-child.pid, "SIGKILL"); resolveDone(true) }
        catch { try { child.kill("SIGKILL"); resolveDone(true) } catch { resolveDone(false) } }
      }
    } catch { resolveDone(false) }
  })
}
