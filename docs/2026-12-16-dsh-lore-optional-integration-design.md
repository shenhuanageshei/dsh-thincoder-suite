# 2026-12-16 设计：dsh-lore 可选只读联动（工程模式提示 · v2）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：初稿 2026-12-16 获用户确认；按会诊 #262 与设计评审 PASS 的 10 条建议修订为 v2.1；2026-12-16 用户批准实施，同日在当前工作树完成实现并通过定向/全量测试与文档三闸（真机验收见交接说明 t-39）。
> **需求**：[dsh-lore-optional-integration-requirements.md](2026-12-16-dsh-lore-optional-integration-requirements.md) · **纪要**：[consult #262](consult-minutes/2026-12-16-consult-262-minutes.md) · **共享前置**：任务设计 [task-ledger-timeline-enhancement-design.md](2026-12-16-task-ledger-timeline-enhancement-design.md) §D-A0/A8。

---

## §0 白话结论

**我们不调用 lore，只在工程模式里给模型一张“可能过期、可能缺页的索引卡”，并且没有插件/没有地图时完全闭嘴。** 提示按当前 agent 的作用域逐工具判断可见性；只提真正可见且有产物支持的工具；文件只看会话 cwd 根，保守不漏报错误；不设门禁、不自动调用。

```mermaid
flowchart LR
  E["工程模式主代理的 text(context)"] --> A{"有 context.agent 且非 subagent?"}
  A -- "否" --> N["无 lore 提示"]
  A -- "是" --> T["tools.get(name, agent) 逐项探测（无 scope 回退）"]
  T --> F{"<cwd>/.lore/map.json 或 wiki/.manifest.json 为可读普通文件?"}
  F -- "否" --> N
  F -- "是" --> G["按可见子集拼 short hint（地图组/ wiki 组独立）"]
  G --> H["传给共享 composeRuntimeInjection（上限见任务设计 D-A8）"]
  H --> I["并入唯一 systemPrompt.context"]
```

---

## 问题

- 工程模式主代理缺少轻量机制知道当前有可用的 dsh-lore 只读工具与产物；若只靠文件存在或无条件推荐会误报/漏报，且未安装、未初始化或探测异常绝不能阻塞现有流程（详见需求档 §1.3）。

## 目标与非目标

- **目标**：仅工程模式主代理、按当前 agent 作用域逐工具可见且对应产物存在时，在既有唯一 context 追加一段短限定提示；无 dsh-lore/无产物/异常时完全静默、fail-open、零硬依赖。
- **非目标**：不自动调用/不生成/不修上游；不解析/不注入 map/wiki 内容；不做门禁或自动决策；不改 advisor/consult 工具面；不新增 context/section/tool/依赖（详见需求档 §二）。

---

## §1 本仓实跑记录与一致性边界（作为设计输入）

### 1.1 实跑最终读数（2026-12-16）

- 初始化：`node /d/workspace/lore/lib/init.js D:/workspace/dsh-plugins/dsh-thincoder-suite`；`.lore/config.yml` 设 `resident: false`，未改 `AGENTS.md` / `.mcp.json`；`code_roots: [lib, scripts]`；docs 轴配置 `docs/**/*.md`。init 追加了 `.gitignore` 运行态忽略项、新建 `.gitattributes` 并装本地 post-commit hook（版本控制策略见 t-37）。
- map：`44 modules · 117 edges · 0 tests · 0 docs · 44 entries · 15 tour steps · 0 unresolved`；`map.json` ~372 KB；`generated.sha=9015cf0`。
- journal：扫描 542 提交，新增 535 commit 原子，0 pitfalls；46 个 journal 文件（约 937 KB）。
- wiki：44/44 AI component 页成功（5 页/批，writer 实际为 mcode / DeepSeek-Flash）；`finalize` 输出「已终装 44 页」；`home` 步骤成功（2 次调用）生成 AI 首页；最终 `.lore/wiki` 46 个 Markdown（HOME + INDEX + 44 component），manifest 46 页（HOME/INDEX/component；**无 docs 轴页面**）。
- lint：`node lib/lint.js .lore` → `lore lint: clean (no drift)`；gates 为 26 warnings · 26 unhandled · 0 blocked（未解释术语：Windows/CLI/DSH 等）；glossary 初跑 0 候选被跳过。
- 实测：`lore_context("lib/tool-tasks.mjs")` fanIn=4、upstream 4、downstream=`lib/tasks.mjs`；`lore_impact("lib/tasks.mjs", depth=2, limit=10)` 6 个上游（全是 1 跳）；`lore_page` 能读 `lib/tool-tasks.mjs` 的 `07 决策史`；`lore_ask("防漂移 任务台账 planning card")` 命中 planning-card/task-commands/tasks，`lore_ask("lore graph wiki 联动")` 为空、较宽查询只回低分标题，说明 ask 质量依赖生成页文本与关键词。

### 1.2 一致性边界（必须原样传入提示与设计）

1. **范围**：只在配置的 `code_roots`（本仓 `lib` + `scripts`）建静态相对 import 图；测试/docs/根目录脚本/`package.json` 入口/main/exports、`cordis.patch.yml`、运行时注册/回调、函数调用/数据流都不在图里。
2. **本仓两个数字核对**：`lore_context("lib/tool-tasks.mjs").fanIn=4` 对应 `lib/index.mjs`、`lib/task-commands.mjs`、`lib/eng.mjs`、`lib/planning-card.mjs` 4 个生产导入方；另有 `test/tasks.test.mjs`、`test/eng-discipline.test.mjs` 2 个测试导入方未计入。`lore_impact("lib/tasks.mjs")` 6 个上游对应 `lib/index.mjs`、`lib/tool-tasks.mjs`、`lib/eng.mjs`、`lib/task-commands.mjs`、`lib/planning-card.mjs`、`lib/ledger-config-text.mjs`；另有 4 个测试导入方未计入。`lib/index.mjs` fanIn=0 但由 `package.json` `main` 加载，`lib/client.js` fanIn/out=0 但由 host 客户端清单加载。
3. **extractor 已知缺口**：测试发现只收 `.test.js`（`lib/map.js` `listTestFiles`；本仓全是 `.test.mjs` → tests=0）；文档匹配的模块路径正则只认 `.js` 结尾（`lib/docmap.js` `MODULE_TOKEN_RE`；本仓模块多为 `.mjs` → docs=0、docs 轴未落地）；轻量词法提取不追踪动态拼接/变量 import、非相对别名/tsconfig/workspace 映射（一律 external）、运行时回调/字符串/工具注册。
4. **新鲜度**：dsh-lore 的 `createMapFreshnessGuard` 只比对 `map.generated.sha` 与 git HEAD（10s 超时、5s 缓存）：未提交工作树改动不触发重建；无 git/无 sha 不重建；重建失败/超时返回旧 map。
5. **口径**：`fanIn`/上游是直接静态反向导入数量；`lore_context.impact2` 只是 2 跳 count+前 5 样例；`lore_impact` 默认 depth=2、limit=50，可能 `truncated`；环按 visited 去重，不代表运行时调用链/数据流/完整影响面。
6. **wiki/ask**：manifest 存在只说明“可能可用”；损坏/过期内容由 lore 工具返回 notice/degradation；`lore_ask` 可能无命中或只返回标题。

**结论**：lore 只作“可能过时、可能缺边的初筛线索”；提示必须含限定，要求模型用源码、测试、`git status/diff` 复核；插件不解析 map 内容、不据此自动改代码/任务/设计、不设门禁。提示与测试不宣称完整可用性。

---

## §2 决策与理由

### D-B1 · 用当前 agent 的公开工具表 + 文件存在性探测；逐工具，不 fallback

- dsh-lore 未提供 Cordis 服务；DSH `ToolsService.get(name, scope?)` 的 scope 传当前观察者 agent；不传是无作用域视图；`getAll` 在作用域有重名时会抛 `ToolCompositionError`，也不采用。只调 `tools.get(name, agent)`，抛错/缺失 ⇒ false。**否决**无参 `get`、`getAll`、只看文件存在或只探测 `lore_map` 一个名字。
- 只支持 native 直接可见工具：PTC root 下 `get` 只返回 program entry，lore 工具不可见 ⇒ 静默（可接受边界，不绕过限制）。
- 文件用 `statSync().isFile()` + `accessSync(R_OK)` 检查 `<cwd>/.lore/map.json` / `<cwd>/.lore/wiki/.manifest.json`；`cwd` 仅来自 `ledgerWsOf(agent)`（非空绝对路径；绝不回退 `process.cwd()` / `adHint`）。不解析内容；map 损坏仍可能被判定存在而提示出现，由 lore 工具自行 notice；不声称“损坏则提示不出现”。
- 首版有意只查会话 cwd 根下 `.lore`；不向上找、不查 registry/loreRoot；会话 cwd 在仓子目录时保守漏报（不提示），文档写明。

### D-B2 · 只在工程模式主代理提示；与个人台账开关独立

- 位置：现有唯一 `systemPrompt.context` 回调内（A0 修线后通过 `context.agent` 取当前 agent），仅 `engineering === true` 且非 subagent；不新增 context/section/工具。普通模式不出现。
- `ledger.mode=off` 不关闭 lore 提示（两者独立；工程模式+可用性条件成立即可）；提示只在有可用组时出现，组独立。
- 只提示工具名与用法，不把 map/wiki 正文注入；不自动调用任何 `lore_*`；不阻挡任何工具/流程；提示保留限定句。
- **否决**：自动调用 lore 注入结果（开销/外部依赖/时效）；通用模式常驻（噪音）；在 advisor 自定义工具循环里接 lore（本批不改）。

### D-B3 · 共享预算：由任务设计 D-A8 的组合器追加 lore 段

- 旧唯一 context 的 base/card 仍由旧函数产生；lore 提示作为新可选段交给 `lib/runtime-injection.mjs` 的 `composeRuntimeInjection`（与台账指令/提醒同一出口，A/B 不各自追加）；旧段不因 lore 被裁；无 lore 不占位。**lore 段上限、总上限及数值以任务设计 D-A8 与 `runtime-injection.mjs` 导出常量为唯一权威，本档不复述数字**；构建器按可见工具子集生成并保证不超过导出常量，不在会话中半截截断免责声明。
- 提示只写相对路径语义，不写绝对 cwd/版本/时间戳；不读内容。

### D-B4 · 探测/构建纯函数化、全捕获、零写入

- 新叶子 `lib/lore-hint.mjs` 只依赖 `node:fs` / `node:path`，并可从 `lib/runtime-injection.mjs` 导入上限常量（不得导入 `lib/index.mjs` / `lib/task-reminder.mjs`）；不导入 dsh-lore；不出现被禁的注册字符串（T-15/ps7）。导出：
  - `probeLoreAvailability({ tools, agent, ws, statFile, readable? })`：返回 `{ tools: {map,context,impact,tour,ask}, files: {map,wiki}, mapAvailable, wikiAvailable }`；所有异常捕获为 false；`tools.get(name, agent)` 逐项调用，不调用 `getAll`/不带 scope 的 `get`。
  - `buildLoreHint({ tools, mapAvailable, wikiAvailable })`：长度不超过 `runtime-injection` 导出的 `LORE_HINT_MAX_CHARS`；只提可见且对应的工具；没有 map 类可用且没有 wiki/ask 可用 ⇒ `""`。
  - `loreHintFor({ tools, agent, ws })`：组合探测与构建；仅返回字符串。
- 不解析文件内容、不写盘、不起子进程/网络；每次 context 求值可重复调用 5 次 `get`+2 次 stat（成本小；缓存优化留后续，不缓存真假判据）。

### D-B5 · 不碰 advisor / consult 工具面

- advisor 自带 `lib/readonly-tools.mjs` read/glob/grep/ls，不接入 DSH 工具表；本批不扩它的面；consult `READONLY_DENY` 未禁只读 lore 工具，保持；不修改 `lib/prompts/engineering.md` 硬编码 lore 工具名；动态提示避免无 lore 环境出现无效工具名。

---

## §3 方案（FR 单元）

### FR-B1 · 探测与提示构建（`lib/lore-hint.mjs`）

```js
// 示意；实施遵循仓库风格与可测注入
export function probeLoreAvailability({ tools, agent, ws, statFile, canRead } = {}) {
  const names = ["lore_map", "lore_context", "lore_impact", "lore_tour", "lore_ask"];
  const visible = {};
  for (const n of names) {
    let ok = false;
    try { ok = Boolean(agent && tools && typeof tools.get === "function" && tools.get(n, agent)); }
    catch { ok = false; }
    visible[n] = ok;
  }
  if (typeof ws !== "string" || !ws.trim() || !isAbsolute(ws.trim())) {
    return { tools: visible, files: { map: false, wiki: false }, mapAvailable: false, wikiAvailable: false };
  }
  const root = ws.trim();
  const isRegularReadable = p => { try { return statFile(p).isFile() && canRead(p); } catch { return false; } };
  const files = {
    map: isRegularReadable(join(root, ".lore", "map.json")),
    wiki: isRegularReadable(join(root, ".lore", "wiki", ".manifest.json")),
  };
  const mapTools = visible["lore_map"] || visible["lore_context"] || visible["lore_impact"] || visible["lore_tour"];
  return { tools: visible, files, mapAvailable: files.map && mapTools, wikiAvailable: files.wiki && visible["lore_ask"] };
}

export function buildLoreHint({ tools, mapAvailable, wikiAvailable } = {}) {
  if (!mapAvailable && !wikiAvailable) return "";
  // 只拼接 mapAvailable && tools[name] 的工具短句；wikiAvailable 时加“可尝试 lore_ask…”一句
  // 固定加不确定性限定；总长不超过 runtime-injection 导出的 LORE_HINT_MAX_CHARS；模板以单测长度断言覆盖所有组合。
}
```

- 实际文案模板（约定语义，测试不锁逐字完整文案）：开头 `[dsh-lore] 可选只读线索`；地图组按可见工具只列 `lore_context(module)` / `lore_impact(module)` / `lore_map` / `lore_tour` 中实际可见者；wiki 组 `lore_ask`；限定句明确「静态导入图初筛，只覆盖配置源码根，可能因未提交改动/测试/文档/动态导入/运行时入口而缺失或过期；不替代源码/测试/git 检查」。不含绝对路径/版本/自动调用指令。
- 上限使用 `runtime-injection` 导出的 `LORE_HINT_MAX_CHARS`（数值与唯一权威见任务设计 D-A8；本档不复述数字）；如模板超限，构建器必须缩短可选句并保持限定句完整（测试以最长组合断言）。

### FR-B2 · 工程模式接线（`lib/index.mjs`）

- 在 A0 改造后的唯一 context `text(context)` 中：`const agent = context.agent;` 若缺失/子代理/非工程模式 → 不构造 lore 提示；否则 `ws = ledgerWsOf(agent)`（不调用 `adHint`）；`tools = ctx.get("tools") ?? null`；调用 `probeLoreAvailability` + `buildLoreHint`；把 `loreHint` 传给 `composeRuntimeInjection` 的可选段（排在旧 base/card 之后、与台账指令/提醒共用一次合并；由组装顺序决定）。
- `ledger.mode=off` 时仍可输出 loreHint（只要工程模式+可用）；异常 catch ⇒ `""`；不改变 `renderAntiDriftLine` / `renderTaskDigest` / `planningCard` 的原语义；无可用 lore 时输出与未加 B 的旧结果逐字一致。无新 context/section/tool 注册。
- 不修改 `readonly-tools.mjs`、`consult-ro-restrict.mjs`、`reg.js` 等；不改 advisor。

### FR-B3 · 测试与文档

- 在既有测试档（同任务设计 A0/A1 的新测试）加矩阵测试，不依赖本仓未入库 `.lore`（用临时目录/假 fs/假 tools）；若需新测试档/顶层 test()，按生命周期三处登记并跑三闸。
- 必须覆盖：每个工具名单独 deny/visible 的提示包含/排除；`tools.get` 收到 `(name, agent)`（用记录桩断言第二参是当前 agent；无参/`getAll` 调用为 0）；PTC fixture（只返回 `run_code`）无提示；`ledger.mode=off` 工程模式仍有提示；普通模式/子代理/无 agent/file 缺失/目录冒充/不可读/相对 cwd/异常静默；map 损坏存在时按 stat 仍提示（不解析）；最长模板不超过 runtime-injection 导出常量 + 限定语义 + 无绝对路径；探测前后临时 .lore 文件哈希/mtime 不变；静态检查无新 `inject`/依赖/注册面/`getAll` 调用。真实本仓有/无 .lore 的双向验收归 t-39（真机/手动，不要求重启本轮）。
- 更新本档/需求档状态与 `docs/README.md` 登记；不写 `package.json`/版本/CHANGELOG。

---

## §4 状态与数据流

- **无新持久化状态**。探测结果只在一次 context 渲染存活；不写 `.lore`/`tasks.json`/缓存。实际调用 lore 工具上游可能自动重建/cache 写（不在本插件保证内）。
- 输入：`context.agent`、`ctx.get("tools")`（只读 get(name, agent)）、`agent.session.header.cwd`（经 ledgerWsOf）、固定路径 `.lore/` 产物存在性（stat/access）。
- 输出：唯一 context 字符串中的一个可选段（上限取 runtime-injection 导出常量）；无新 JSON/Schema/API。

---

## §5 防偏离与边界

### V-B 可失败测试

- **V-B1**：`tools.get` 对 `lore_map` 抛错 ⇒ 对应可见 false、整段可空且不冒泡。
- **V-B2**：有工具无 map 文件 ⇒ 地图组空；仅有 map 文件但 map 类工具全被 deny ⇒ 无地图提示；只有 `lore_ask` 可见且 wiki manifest 存在 ⇒ 仅出现 ask 句（独立组）；反方向也覆盖。
- **V-B3**：任一被 deny 的名字不得出现在提示中；`get` 桩记录参数必须带当前 agent；`getAll` 与无 scope `get` 调用次数 0；PTC 根无提示。
- **V-B4**：工程模式关闭、子代理、无 agent 不出现；`ledger.mode=off` + 工程模式仍出现；旧三参 `composeInjectionForMode` 输出不变；新增 `composeRuntimeInjection` 在 lore 空时与其他段一致。
- **V-B5**：静态检查无新 `inject` 项/无 section/context/tool 注册/`package.json` 无 lore 依赖；全部现有测试通过。
- **V-B6**：临时目录夹具验证探测前后文件 hash/mtime 不变；真实本仓 fixture 双向验证留给 t-39（不在本轮强依赖本地 .lore）。
- **V-B7**：插件不解析 `map.json` 内容/不做自动决策/不做门禁（源码断言无 JSON.parse 该文件、无自动调用）；提示文本含限定语义、长度不超过 runtime-injection 导出常量、无绝对路径。

### 5.2 边界

- 未安装 dsh-lore / 未初始化 `.lore` / 工具被 deny / PTC root / 非工程 / 子代理：无提示、无异常、现有行为不变。
- cwd 在本仓子目录/仅 registry/loreRoot 命中：首版保守不提示（有意子集），不声称覆盖；后续若扩展需另立设计与安全测试。
- cwd 缺失/相对/非字符串/目录冒充文件/不可读/stat 抛错：按不可用处理；不拼接、不回退 `process.cwd()`。
- map/manifest 损坏/过期/部分工具可见：外部工具自行 notice/degradation；我们只做存在性 + 可见性，提示含限定；不吞工具错误、不自动重建。
- 访问真实工具会触发上游 map 重建/缓存写：本插件探测零写；提示/文档分开陈述，不承诺端到端只读行为。
- 并发/热增卸载工具表：每次求值用当前 agent 查询；get 抛错按不可用；不做缓存（性能可后续优化）。
- **有意排除的工具**：首版不探测/不提示 `lore_graph` / `lore_page` / `lore_glossary`——graph 与 map 同源，tour/context/impact/ask 已覆盖导航与历史检索；page/glossary 更细且依赖更多，留后续按需扩展，不作为漏报修复。
- 上游 extractor 的 .mjs 测试/文档缺口、docs 轴缺失、lint 26 警告：已知限制，不阻塞本批可选提示；t-40 可独立反馈 upstream。

---

## §6 影响文件（实施预计）

- 新增 `lib/lore-hint.mjs`（纯探测/构建；仅 node:fs/path，可从 `lib/runtime-injection.mjs` 导入上限常量；不导入 index/task-reminder，不导入 dsh-lore）。
- **共享叶子归属（与任务设计 D-A8/FR-A0 一致）**：`lib/runtime-injection.mjs` 是预算常量唯一源与 `composeRuntimeInjection` 所在；`lib/index.mjs` 只做接线并 re-export 旧上限常量；`lib/task-reminder.mjs` 不参与 lore 常量；依赖方向 index→leaves，lore-hint→runtime-injection（只取常量），无环。
- `lib/index.mjs`（A0 context 接线内调用并传入共享预算组合器）。
- `test/tasks.test.mjs` / `test/anti-drift.test.mjs`（或登记过的新测试档）加矩阵；`docs/README.md`/本档/需求档状态更新。
- 不改 `package.json`、`cordis.patch.yml`、`lib/readonly-tools.mjs`、`lib/consult-ro-restrict.mjs`、dsh-lore 文件、`.lore/` 生成物。
