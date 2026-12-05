# lore 侧交接：ThinCoder repo_graph v2 → lore 知识图谱能力（2026-12-04）

> 来源：dsh-thincoder-suite 会话（lead）对上游 ThinCoder 的调研。上游 = `G:\Code\thincoder` @ `d0081fbc`（2026-12-03 发布：核心 0.12.1 / CLI 0.12.85）。
> 投递人：用户（owner 本人）。
> 目的：给 lore 侧评估"承接哪些、怎么接、先做什么"。**不是要求照搬上游**；上游很多默认值与 lore 已有口径不同。

## 0. 一句话建议

repo_graph 属于 lore 的"知识层"（代码地图/图谱/文档/检索），不属于 thincoder-suite 的"流程层"（评审/工程/会诊）。建议 lore 承接、分阶段做；thincoder-suite 不做知识图谱，只在两侧都稳定后考虑一句可选提示词。

## 1. 上游 repo_graph 的最小定义

- **一张静态关系图**，索引四类边：代码↔代码、文档↔代码、文档↔文档、测试↔代码。
- **单工具、六个只读动作**：
  - `context`：动笔前上下文包——归属需求/设计档 + 1–2 跳上游调用方 + 同级兄弟 + 下游依赖 + 关联测试，每档附行数与 1–2 跳关联测试；多候选时拒绝自动展开，返回候选清单。
  - `impact`：1–4 跳全仓影响面。
  - `overview`：全仓架构骨架、Hub 文件、目录级循环依赖；多仓父工作区列子仓。
  - `outline`：文档章节树/表头/按标题抽节；源码只出顶层导出签名，不展开函数体。
  - `refs`：单档出入引用与断链，支持 `edgeType` 过滤与 `offset` 翻页。
  - `symbol`：单个导出符号的定义档与全部引用方，按边 kind 分组；只认精确符号名。
- **增量**：按文件 mtime + size 懒同步；解析器自身改动用内容哈希识别；无需手工 scan、无常驻进程。
- **冷仓保护**：未索引文件 >2500 档时跳过自动建图，提示显式 `repo_graph(overview)`。
- **多仓**：未显式 target 时逐子仓扇出、按仓分组、空仓过滤、绝不跨仓建一张图；显式 target 指向父工作区同样扇出。
- **被动通道**：grep/glob/ls/code_search 真实命中后就地附注记；read 在正文前附"未读关联面"；搜索后、下一次模型执行前确定性注入未读清单；**注记 ≠ 已读**，只有默认整档 `read`（不带 offset/limit）才解除提醒；无开关、无条件生效。
- **约束**：静态解析、不向量、不 LLM 抽边、不常驻；输出有预算（图 ≤6000 字符）；证据只到"文件 + 符号"，**不写行号**（与 lore 的 2026-10-19 定案一致）。
- **规模**：11-28 → 12-03 约 20 批；光 doc-graph 模块约 6.7 千行（不含测试与工具文档）。

## 2. lore 现状（2026-12-04 实读）

- `lib/map.js`（922 行，P1 骨架，零 AI）：抽取器 → import 解析 → 模块聚合 → 拓扑 → 分层 → 入口 → 路线；缓存 `.lore/cache/extract.json`（键 = 相对路径 + size + mtime + 抽取器版本，corrupt 可降级）；模块粒度 = 源文件；`map.json` 含 `modules` / `edges` / `entryPoints` / `tour` / `unresolved`，模块带 `upstream` / `downstream` / `fanIn` / `fanOut` / `layer` / `layerName`。
- **抽取契约已含符号**（`lib/map.js` 注释 §159）：`extract(text) → { imports: [{ specifier, symbol }], symbols: [{ name, kind }], exports: [name] }`。JS/TS、Python、Go、Rust、Java 各有抽取器。
- `lib/graph.js`（80 行）：journal 原子 + wiki 页的节点/边（facet / refs_related）。
- `lib/mcp.js`（110 行）：已暴露 `lore_ask` / `lore_page` / `lore_neighbors`。
- 规格 `docs/superpowers/specs/2026-12-04-lore-wiki-redesign-design.md`：§5 右栏 = "这一页在哪（上下游小图）" + "改这里会影响谁"；§6 `map.json` 字段；§10 P1–P4 表（P1 抽取+拓扑+路线；P4 壳 + MCP 五工具）。
- 约束 C（同规格 §3）：多宿主可以砍，后端只留 dsh + mcode。
- 结论：repo_graph 的 `context` / `impact` / `overview` 已有**模块级骨架**；gap 集中在符号级反查、文档↔代码、refs/断链、测试边、被动通道、DSH 适配。

## 3. 差距矩阵（G1–G15）

| ID | 上游要什么 | lore 现状 | 差距 | 建议落点 | 验收（可机判） |
|---|---|---|---|---|---|
| G1 | `symbol`：导出符号定义档 + 全部引用方，按边 kind 分组；只认精确符号名 | 抽取器已出 `symbols`/`exports`，import 已带 `symbol` | 缺**反向引用索引**与查询动作 | map 之上加 `symbol-graph` 查询层（JS/TS 先行） | 夹具仓 `symbol("startAdvisor")` 返回定义档 + 全部 import 它的档；近似名不命中 |
| G2 | 文档↔代码边：真实路径 + 低歧义真符号（定义数 ≤3 才成边） | docs 轴已摄取 `docs/`；无结构化 doc→code 边 | 缺文档内路径/符号抽取与反查 | 复用 docs 轴产物，不重复扫盘 | 文档点名 `lib/x.js` 与符号 y 时 `context` 能带出该文档；泛词（`v2`/`docs`/`open`）不产生边 |
| G3 | 文档↔文档：链接、配对、断链标记 | wiki 内有链接；无断链边 | 缺 `missing` 边与候选提示 | 先在现有链接解析上加 missing 边，不做自动修复 | 断链在 refs 列出；不改原文 |
| G4 | `refs`：单档出入引用 + 断链 + `edgeType` + `offset` 翻页，截断报数 | `map.json` 有 edges；无按档查询 API | 缺查询层、分页、截断计数 | 在 map.json 之上加查询函数 | 长列表尾行带续读 offset；过滤只影响列示不影响总数 |
| G5 | `impact`：1–4 跳影响面 | 已有 1 跳 upstream/downstream 与 fanIn/fanOut | 缺多跳 BFS 与按跳分组 | 1–4 跳，默认 2 | 夹具 A→B→C：`impact(A)` 含 C 且标 2 跳 |
| G6 | `context`：归属文档 + 1–2 跳上游 + 兄弟 + 下游 + 关联测试，附行数 | map 有上下游；docs 轴有文档；无"归属/兄弟/测试"口径 | 缺归属判定、行数、测试边 | 先模块级 context；测试关联随后 | 对 `lib/hook.js` 返回归属文档 + 上下游 + 行数；找不到归属时明说，不猜 |
| G7 | `outline`：文档章节树/表头/抽节；源码顶层签名（不展开函数体） | docs 轴/manifest 有 section 索引；源码签名可从 `symbols` 派生 | 缺统一 outline 动作与批量不截断 | 文档部分复用；源码签名后置 | 抽节不越界；源码只出签名，不出函数体 |
| G8 | 测试↔代码：测试文件 import 源码的边 | 无 | 缺测试识别与边 kind | map 抽取时标 `test-import` | `lib/hook.js` 的 context 带 `test/hook.test.mjs`；间接测试不冒充直接测试 |
| G9 | 被动通道：搜索/read 后注记 + 未读注入；注记≠已读；整档 read 解除 | 无 DSH 插件；MCP 是主动调用 | 缺适配层 + 会话级 read-state | v1 只做"未读提醒注入"（不改工具输出） | 整档读后注入关联未读；再整档读该档后不再提醒；每路径最多 2 次 |
| G10 | 增量与冷仓：mtime/size 懒同步、解析器内容哈希、>2500 档跳过 | 缓存已有（键含版本与 corrupt 降级） | 缺多语言/符号层的缓存键与冷仓阈值 | 沿用现有缓存，新层分文件 | 改一个文件只重解析该文件；缓存损坏可重算且可见 |
| G11 | 多仓父工作区：逐子仓扇出、按仓分组、不跨仓建图 | 单仓 `.lore/`；多仓靠 portal 聚合 | 缺父工作区发现与逐仓查询 | 后置；先单仓 | 父目录两子仓各自 `map.json` 不混边 |
| G12 | （宿主差异）DSH 工具/注入 | 无 DSH 插件 | 缺 cordis 插件与宿主缝 | 见 §4 | 装上后出现 `lore_graph` 工具；卸载零残留 |
| G13 | 输出预算：图 ≤6000 字符、原始清单不折叠、失败可见降级行 | 无此口径 | 缺预算与降级行 | 工具输出统一预算 | 大仓输出不超预算且报截断数；解析失败有降级行且工具仍返回 |
| G14 | 解析语言：JS/TS、Python、C#、Go、Rust、SQL、Markdown | JS/TS、Python、Go、Rust、Java | 缺 C#/SQL；Java 是 lore 多出来的 | v1 只承诺 JS/TS + Markdown | 未支持文件进 unresolved/明文说明，不静默跳过 |
| G15 | 独立扫文档 | docs 轴已摄取 `docs/` | **优势，不是差距** | doc→code 边复用 docs 轴 | 同一文档的路径/符号抽取只有一处实现 |

## 4. DSH 适配层要点（给 lore 侧的实现约束）

- **形态**：cordis 插件（`package.json` 的 `dsh.bundle.patch` + `cordis.patch.yml`），与 thincoder-suite 并列安装；**不 import suite，不被 suite import**。
- **工具**：`ctx.tools.register`；建议工具名 `lore_graph`（或 `repo_graph`，见 §7）；v1 动作子集 = `context` / `impact` / `overview` / `refs`。
- **注入**：`ctx.systemPrompt.context` 每步一条（默认关闭或低频）；`agent.inject` 在搜索/读之后注入未读清单（suite 的 anti-drift 是同一缝的先例）。
- **read-state**：会话级集合；只有默认整档 `read`（无 offset/limit）才解除；窗口读不算。
- **工具后置钩子**：`ctx.on("tools/post-execute")` 可观测结果与决定；按 suite 的实测用法它**只记不拦**，能否改写工具输出文本**未验证**——被动通道请按"注入提醒"设计，别按"改输出"设计；若真能改写，再另议。
- **失败朝向**：图/缓存异常 fail-open（不影响宿主工具结果），并有可见降级行。
- **性能**：每次调用每项目根至多同步一次；冷仓阈值；超时保护。
- **配置面**：enabled、语言范围、注入开关、工具名、缓存路径、冷仓阈值。
- **发布**：独立 npm 包/本地链接；不进入 suite 的版本与契约锁。
- **兼容**：适配层探测宿主面（`ctx.tools?.register` / `ctx.systemPrompt?.context` / `ctx.on`），缺失则降级并**恰一行 warn**，不阻断装配（suite 先例）。

## 5. 建议实施顺序（lore 侧）

1. **Step 0**：定名与归属（`lore_graph` vs `repo_graph`；是否复用 MCP 五工具命名）。
2. **Step 1**：模块级 `context` / `impact` / `overview` + DSH 最小适配层（工具只读）。
3. **Step 2**：符号级 `refs` / `symbol`（JS/TS 先行）+ 文档↔代码配对（复用 docs 轴）。
4. **Step 3**：被动提醒（注入）+ read-state + 测试↔代码边。
5. **Step 4**：`outline`、断链候选、多仓扇出、C#/SQL。

## 6. 明确不做（避免范围膨胀）

- 不做向量检索 / LLM 抽边 / 常驻 watcher / 跨仓一张图。
- 不把图谱输出当"已读"或证据。
- 不复制 suite 的评审/台账/流程逻辑。
- 首版不承诺 7 种语言、不承诺六动作全量。
- 不改写宿主工具的输出（未验证的缝不依赖）。

## 7. 给 lore 侧的开放问题

1. 工具名与动作集：`lore_graph` 还是沿用 `repo_graph`？六动作裁剪成几项？
2. 符号级解析放哪：`map.js` 扩展 vs 新模块？`map.json` 合并 vs 分文件？
3. 文档↔代码边复用 docs 轴产物，还是独立扫 `docs/`？
4. DSH 适配层放 lore 仓还是独立插件包？发布与维护归谁？
5. 排期：先 P4 的 MCP 五工具，还是先 DSH 适配层？
6. 被动提醒默认开还是关？注入频率上限？

## 8. 参考坐标（可复核）

- 上游：`G:\Code\thincoder` @ `d0081fbc`；`docs/core/requirements/REPO-GRAPH.md`（F1–F9）；`docs/core/design/REPO-GRAPH.md`；`docs/batches/2026-11-28…2026-12-03`（约 20 批）。
- lore：`lib/map.js`（922 行）· `lib/graph.js`（80 行）· `lib/mcp.js`（110 行）· `docs/superpowers/specs/2026-12-04-lore-wiki-redesign-design.md` §5/§6/§10 · `docs/superpowers/plans/2026-12-04-lore-wiki-redesign.md`。
- suite：`lib/index.mjs`（`ctx.tools.register` / `systemPrompt` / hooks）· `lib/anti-drift.mjs`（`agent.inject` 先例）· `cordis.patch.yml`（插件装配先例）。
