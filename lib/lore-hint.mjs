// lore-hint.mjs — 2026-12-16 设计 v2.1 · B1/B2：dsh-lore 可选只读提示（零硬依赖叶子）
//
// 依赖方向：仅 node:fs / node:path，并从 ./runtime-injection.mjs 取 LORE_HINT_MAX_CHARS；
// 不导入 index / task-reminder / dsh-lore，不读写任何 .lore 内容，只做固定路径的 stat + access。
// 工具可见性只走 tools.get(name, agent) 逐项查询；绝不调用 getAll 或无 scope 的 get。
import { accessSync, constants, statSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { LORE_HINT_MAX_CHARS } from "./runtime-injection.mjs"

/** 首版只探测/提示这 5 个工具；有意排除 lore_graph / lore_page / lore_glossary。 */
const PROBED_TOOLS = ["lore_map", "lore_context", "lore_impact", "lore_tour", "lore_ask"]

/** 默认可读性检查：accessSync(R_OK)（失败抛出 ⇒ 按不可读处理）。 */
function defaultCanRead(p) {
  accessSync(p, constants.R_OK)
  return true
}

/**
 * 可用性探测（B1）。
 * @param {{tools?: any, agent?: any, ws?: string, statFile?: Function, canRead?: Function}} [opts]
 * @returns {{tools: {map: boolean, context: boolean, impact: boolean, tour: boolean, ask: boolean}, files: {map: boolean, wiki: boolean}, mapAvailable: boolean, wikiAvailable: boolean}}
 */
export function probeLoreAvailability(opts = {}) {
  const o = opts && typeof opts === "object" ? opts : {}
  const tools = o.tools
  const agent = o.agent
  const visible = {}
  for (const name of PROBED_TOOLS) {
    let ok = false
    try {
      ok = Boolean(agent && tools && typeof tools.get === "function" && tools.get(name, agent))
    } catch { ok = false }
    visible[name] = ok
  }
  const toolsView = {
    map: visible.lore_map === true,
    context: visible.lore_context === true,
    impact: visible.lore_impact === true,
    tour: visible.lore_tour === true,
    ask: visible.lore_ask === true,
  }
  // 工作区只认非空绝对路径（与 ledgerWsOf 同语义；绝不回退 process.cwd()）。
  let root = null
  try {
    if (typeof o.ws === "string") {
      const t = o.ws.trim()
      if (t !== "" && isAbsolute(t)) root = t
    }
  } catch { root = null }
  const statFile = typeof o.statFile === "function" ? o.statFile : statSync
  const canRead = typeof o.canRead === "function" ? o.canRead : typeof o.readable === "function" ? o.readable : defaultCanRead
  const readableRegularFile = (p) => {
    try {
      const st = statFile(p)
      if (!st || typeof st.isFile !== "function" || !st.isFile()) return false
      const ok = canRead(p)
      return ok !== false
    } catch { return false }
  }
  let files = { map: false, wiki: false }
  if (root !== null) {
    try {
      files = {
        map: readableRegularFile(join(root, ".lore", "map.json")),
        wiki: readableRegularFile(join(root, ".lore", "wiki", ".manifest.json")),
      }
    } catch { files = { map: false, wiki: false } }
  }
  const mapTools = toolsView.map || toolsView.context || toolsView.impact || toolsView.tour
  return {
    tools: toolsView,
    files,
    mapAvailable: Boolean(files.map && mapTools),
    wikiAvailable: Boolean(files.wiki && toolsView.ask),
  }
}

const HINT_HEAD = "[dsh-lore] 可选只读线索（仅工程模式）："
const HINT_LIMITATION = "静态导入图初筛，只覆盖配置源码根，可能因未提交改动/测试/文档/动态导入/运行时入口而缺失或过期；不替代源码/测试/git 检查。"
const HINT_WIKI = "可尝试 lore_ask 查历史设计决策（不保证命中或内容新鲜）。"
const MAP_TOOL_SENTENCES = [
  ["context", "lore_context", "lore_context(module) 看模块周边"],
  ["impact", "lore_impact", "lore_impact(module) 看静态导入反向依赖"],
  ["map", "lore_map", "lore_map 全局导航"],
  ["tour", "lore_tour", "lore_tour 全局导航"],
]

/** 从 probe 的短键形状或完整工具名形状读取可见性（仅显式真值）。 */
function toolOn(tools, shortKey, fullName) {
  if (!tools || typeof tools !== "object") return false
  return Boolean(tools[shortKey] || tools[fullName])
}

/**
 * 按实际可见工具与实际可用产物拼提示（B2）。纯函数，不触发探测/fs/工具调用。
 * 地图组与 wiki 组相互独立；只提实际可见的工具；总长 ≤ LORE_HINT_MAX_CHARS（不切半截）。
 * @param {{tools?: object, mapAvailable?: boolean, wikiAvailable?: boolean}} [opts]
 * @returns {string}
 */
export function buildLoreHint(opts = {}) {
  const o = opts && typeof opts === "object" ? opts : {}
  const tools = o.tools
  const mapParts = []
  if (o.mapAvailable === true) {
    for (const [shortKey, fullName, sentence] of MAP_TOOL_SENTENCES) {
      if (toolOn(tools, shortKey, fullName)) mapParts.push(sentence)
    }
  }
  const wikiOn = o.wikiAvailable === true && toolOn(tools, "ask", "lore_ask")
  const base = HINT_HEAD + HINT_LIMITATION
  if (mapParts.length === 0 && !wikiOn) return ""
  // 先尝试完整模板；超硬顶时只省略可选句（保持限定句完整），绝不从中间截断。
  const build = (parts, wiki) => base
    + (parts.length > 0 ? "\n地图：" + parts.join("；") + "。" : "")
    + (wiki ? "\n" + HINT_WIKI : "")
  let parts = mapParts.slice()
  let wiki = wikiOn
  let out = build(parts, wiki)
  if (out.length > LORE_HINT_MAX_CHARS) {
    wiki = false
    out = build(parts, wiki)
    while (out.length > LORE_HINT_MAX_CHARS && parts.length > 0) {
      parts = parts.slice(0, -1)
      out = build(parts, wiki)
    }
  }
  if (out.length > LORE_HINT_MAX_CHARS) return ""
  return out
}

/**
 * 组合探测与构建（每次 context 求值调用；不缓存真假判据）。任何异常静默返回空串。
 * @param {{tools?: any, agent?: any, ws?: string, statFile?: Function, canRead?: Function}} [opts]
 * @returns {string}
 */
export function loreHintFor(opts = {}) {
  try {
    const probe = probeLoreAvailability(opts)
    return buildLoreHint({
      tools: probe.tools,
      mapAvailable: probe.mapAvailable,
      wikiAvailable: probe.wikiAvailable,
    })
  } catch { return "" }
}
