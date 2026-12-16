# 2026-12-16 需求：dsh-lore 可选只读联动（工程模式提示）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：2026-12-16 用户确认；按会诊 #262 与设计评审 PASS 的 10 条建议修订（v2.1）；2026-12-16 用户批准实施，同日在当前工作树完成实现并通过定向/全量测试与文档三闸（真机验收见交接说明 t-39）。
> **关联**：设计见 [dsh-lore-optional-integration-design.md](2026-12-16-dsh-lore-optional-integration-design.md)；会诊纪要见 [consult #262](consult-minutes/2026-12-16-consult-262-minutes.md)。
> **触发**：用户询问是否值得与最新 dsh-lore（代码图、lore_map/lore_ask 等）联动；前提是**没有 dsh-lore 也不影响正常使用**；并要求先在本仓实跑 lore 再设计。

---

## 一、背景与实跑观察

### 1.1 本机插件面与实跑结果

- dsh-lore 只读注册 8 个工具：`lore_graph` / `lore_map` / `lore_tour` / `lore_page` / `lore_ask` / `lore_glossary` / `lore_context` / `lore_impact`；没有提供可让其他插件调用的 Cordis 服务；产物在 `.lore/`。
- 本仓已按用户授权跑完 lore（2026-12-16）：map、journal、wiki 与 home 均成功生成，lint 无 drift。**完整实跑读数、真实依赖核对与限制以设计档 §1.1/§1.2 为唯一权威**（本档不复述数字）；需特别记住：map 的 tests/docs 关联为空、docs 轴无产物、有术语 warning；fanIn/impact 只在配置源码根的静态 import 图口径内正确，另有测试导入方、运行时入口、动态/别名/函数调用不在图里；`lore_page` 可读决策史，`lore_ask` 命中依赖生成文本。

### 1.2 已知 extractor 缺口与一致性边界

- 本仓测试与顶层 docs 文档存在，但 map 的 tests/docs 关联为空、manifest 无 docs 页：`lib/map.js` 的 `listTestFiles` 只收 `.test.js`；`lib/docmap.js` 的模块路径正则只认 `.js` 结尾（本仓模块多为 `.mjs`）。
- 图谱只覆盖配置的 `code_roots`（本仓 `lib`、`scripts`）与静态相对 import；`test/`、docs、`package.json` main/exports、`cordis.patch.yml`、根目录 `release-check.mjs` 等入口/清单不在图里；非相对别名/动态拼接不建边；没有函数调用/运行时注册语义边。
- `lore_impact` 默认 depth=2、limit=50，可能截断；`lore_context.fanIn` 只数直接导入方、impact2 只给 2 跳 count+sample；不是运行时完整影响面。`lib/index.mjs` fanIn=0（包入口被 host 加载）、`lib/client.js` fanIn/out=0 即旁证。
- dsh-lore 的新鲜度守卫只比较 `map.generated.sha` 与 git `HEAD`：未提交工作树改动不会触发重建；无 git/sha 不重建；重建 10 秒超时/失败返回旧图。因此 fanIn/impact 是**可能过期、可能不完整的只读线索**，不能当门禁或自动决策依据。
- `lore_ask` 的 wiki 是生成物；manifest 存在也可能内容损坏/过期，工具会返回 notice/degradation；我们的探测只做 stat，不解析内容。

### 1.3 问题

- 工程模式缺少轻量机制让模型知道“当前有可用的 lore 只读工具与产物”；但也绝不能因为没装 dsh-lore、仓库未初始化或产物缺失而报错/阻塞。

---

## 二、目标与非目标

### 目标

1. **可选、只读线索、fail-open**：仅当工程模式主代理、当前 agent 工具作用域确实可见对应 lore 工具且当前工作区存在对应产物时，在既有唯一 context 中追加一段短提示。
2. **零硬依赖**：没有 dsh-lore / 没有 `.lore` / 探测异常/工具缺失时插件行为与现有一致；不扩 `inject`、不 import dsh-lore、不加依赖、不新增工具/section/context。
3. **逐工具可见性**：只提当前 agent 实际可见的工具及有产物支持的能力；不因 `lore_map` 可见就推荐被 deny 的 `lore_context`。
4. **如实限定**：提示是静态导入图初筛，可能过期/缺边；结论以源码、测试、git 工作树校验为准；不自动调用、不把内容塞进上下文、不做门禁。

### 非目标

- 不自动运行 `lore map/sync/ask`、不生成/刷新 `.lore`、不修上游 extractor。
- 不把完整 map/wiki 注入 prompt；不自动依据 lore 结果决定受影响文件、不阻断/自动写任务或设计。
- 不修改 advisor 的自定义只读工具集或 consult 的 deny 面；不新增 UI 面板。
- 不把本仓未入库 `.lore` 当自动化测试资产。

---

## 三、功能需求

### US-B1 · 可用性探测（当前 agent 作用域）

- 探测只发生在一个已有回调内：当前 agent 来自 `context.agent`；工具可见性只通过 `tools.get(name, agent)`（scope 传当前实际 agent）逐项查询；任何抛错/服务缺失视为不可见；**不得调用无参 `get` 或 `getAll` 回退**。
- 首版只支持 native 直接可见工具；PTC root 只暴露 `run_code` 时静默不出提示（不绕过作用域去 import/调用）。逐项工具：`lore_map` / `lore_context` / `lore_impact` / `lore_tour` / `lore_ask`。**有意排除** `lore_graph` / `lore_page` / `lore_glossary`：graph 与 map 同源，tour/context/impact/ask 已覆盖首版导航与历史检索；page/glossary 更细且依赖更多，留作后续按需扩展，不是漏报。
- 工作区根只取 `ledgerWsOf(agent)`（`agent.session.header.cwd`，非空绝对路径；**绝不用 `adHint` 的 `process.cwd()` 回落**）。只检查 `<cwd>/.lore/map.json` 与 `<cwd>/.lore/wiki/.manifest.json`，用 `statSync().isFile()` + `accessSync(R_OK)`（目录/不可读视作不存在；不解析内容；不跟随越界声明的强保证，不做 realpath containment 承诺）。
- **有意取保守子集**：首版不向上逐级找 `.lore`、不查 lore 注册表/配置 `loreRoot`；会话 cwd 在仓库子目录或只靠 registry 的仓不会得到提示（假阴性可接受，必须记入边界，不能宣称覆盖 lore 全部寻仓能力）。

### US-B2 · 能力分组与工程模式短提示（仅可用项）

- **地图组**：`map.json` 存在且至少一个地图类工具可见时，提示只列实际可见者：`lore_context(module)` 看模块周边、`lore_impact(module)` 看静态导入反向依赖、`lore_map` / `lore_tour` 全局导航；没被探测为可见的名字不得出现。
- **wiki 组**：`.lore/wiki/.manifest.json` 存在且 `lore_ask` 可见时，另加一句可用 `lore_ask` 查历史设计决策（“可尝试”，不保证命中/内容新鲜）；无 manifest 或 ask 不可见不提 `lore_ask`。两组相互独立，可只出现一组或同时出现。
- 提示固定说明：「只读线索，仅覆盖已配置源码根与静态图，可能因未提交改动/测试/文档/动态导入/运行时入口而缺失或过期；仅作初筛，结论以源码、测试与 git 工作树校验为准」。
- 提示总长不超过 `LORE_HINT_MAX_CHARS`（以任务设计 D-A8 / `lib/runtime-injection.mjs` 为唯一权威，本档不复述数字）；不写绝对路径/版本/时间戳；不包含自动调用或硬门禁语句；不因 `ledger.mode=off` 而关闭（lore 与个人台账开关独立；只受工程模式+主代理+可用性约束）。

### US-B3 · 缺失路径完全静默

- 未安装 dsh-lore、未初始化 `.lore`、无工具、非工程模式、普通主代理/子代理/无 agent：不出现任何 lore 字样与警告；探测异常静默；不要求安装或初始化。

### US-B4 · 只读与副作用边界

- 本插件探测只读：只做工具表查询、stat/access，不写文件/缓存/数据库、不启动进程、不联网、不解析地图内容。
- 实际调用 `lore_*` 可能触发 dsh-lore 自己的 map 重建或缓存写盘（`.lore` 内）；提示与文档不得宣称端到端零写。插件绝不代调用、不自动重建。

### US-B5 · 可测试的纯函数与场景

- 纯函数/可注入依赖便于临时目录与假 `tools` 测试：工具可见矩阵（map/context/impact/tour/ask 各缺一；只可见 ask；只有 map 文件类工具但无工具）、`get` 必须收到当前 agent 参数且无作用域 fallback 不被调用、PTC root 无提示、工具/fs 抛错静默、目录冒充文件/不可读不提示、cwd 缺失/相对不提示、map 损坏时按“仅 stat”仍可出现而工具自行 notice、提示长度/限定语/不泄露绝对路径。

---

## 四、非功能需求

- **N-B1 无硬依赖**：`package.json` 零新增依赖；`inject` 数组不扩；不 import dsh-lore。
- **N-B2 注册面不变**：不新增 `systemPrompt.section` / `systemPrompt.context` / `tools.register` 调用；复用唯一 context；共享任务设计的 A0 修线与新预算合并器（见任务设计 D-A0/D-A8）。
- **N-B3 fail-open**：所有探测/拼装 try/catch；失败不抛、不阻断会话/工具/工程流程；不改变 advisor/consult 既有策略。
- **N-B4 预算有界**：lore 提示上限与总上限以任务设计 D-A8（及 `lib/runtime-injection.mjs` 导出的常量）为唯一权威，本档不复述数字；由共享组合器追加为可选段，旧段不被挤压；提示缺失不占位。
- **N-B5 探测只读**：插件自身零文件写；实际 lore 工具调用可能有上游重建/缓存写，不把它算作本插件保证。
- **N-B6 安全**：只检查相对 cwd 固定文件名；不执行外部脚本/不读内容；不把工作区路径写入提示。
- **N-B7 不把线索当裁决**：插件不解析 map 内容做自动决策、不设门禁；提示必须含不确定性限定。

---

## 五、本批不做

- 不自动调用 lore / 不自动生成、刷新、修复 `.lore`；不修上游 extractor。
- 不向上寻找 `.lore`/不接 registry/loreRoot；不嵌入 wiki UI。
- 不改 advisor 自定义只读工具循环或 consult deny 面。
- 不写 CHANGELOG/版本；不提交 .lore 生成物；不改 .lore 文件。

---

## 六、验收方向

- **AC-B1**：矩阵断言提示只在对应工具可见 ∧ 对应产物存在 ∧ 工程模式主代理时出现；`tools.get(name, agent)` 被调用且未发生无作用域/`getAll` 回退；PTC root 无提示；不可见工具名不得出现；无工具/无文件/异常静默。
- **AC-B2**：`ledger.mode=off` 不阻断 lore 提示；提示长度不超过任务设计 D-A8 的 `LORE_HINT_MAX_CHARS`（测试从常量读取），含「静态导入图初筛 / 可能缺失或过期 / 以源码、测试、git 为准」限定语义；无绝对路径。
- **AC-B3**：本插件探测前后 `.lore` 文件哈希/mtime 不变（无写、无进程）；调用 lore 工具的上游副作用不在本插件保证内并已文档化。
- **AC-B4**：无 dsh-lore 环境全部现有测试/三闸通过；`inject`/工具注册面/section/context 计数不变；`package.json` 无新增依赖。自动化测试用临时夹具，不依赖本仓未入库的 `.lore`。
