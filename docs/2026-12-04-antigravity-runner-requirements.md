# 批 49 需求：antigravity CLI 作为可选 runner（advisor / consult / escalate / eng_coder）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：需求档（2026-12-04）· 设计档已写（2026-12-04）· 设计评审 PASS（2026-12-05）· 用户已签字（2026-12-05）· **已验收（v0.42.0，2026-12-05；4 条 CRLF 已追认；设计+代码评审 PASS）** · t-13…t-36 全部合并（0.43.0–0.43.23）；批 49 收口（后续批次见 backlog：agy 可用性 0.43.24、工程纪律 0.43.25）
> **日期**：2026-12-04
> **触发**：用户 2026-12-04 需求——本机已装并登录 antigravity CLI（`agy` 1.5.24），希望它作为 advisor / consult / escalate / eng_coder 的可选可配置 runner，与 codex 同形；并追加三条硬约束：**无代理不启动**、**失败必须带原因且不能等到超时才知道**、**改动检查要加但不因并发会话判失败**。
> **相关先例**：本仓既有 codex runner 面（[2026-09-03-codex-runner-research.md](2026-09-03-codex-runner-research.md)）与失败面口径（[2026-11-07-failure-diagnostics-requirements.md](2026-11-07-failure-diagnostics-requirements.md)）。

---

## §一 总目标（不变式）

> **多一条可选的 CLI runner，默认零变化、无代理不启动、失败可诊断、评审只读可核。**

1. **默认零变化**：未配置 `antigravityCli`、未选择 antigravity runner 时，dsh 与 codex 两条路径的配置合并、路由选择、提示词与工具描述逐字节不变。
2. **无代理不启动**：antigravity 的每次调用以代理可达为硬前置；不可达 ⇒ 本次调用失败且**零子进程**，不做自动回落、不提供无代理开关。
3. **只读用 plan、写用默认**：advisor / consult 必须 `--mode plan`；escalate / eng_coder 才用写模式。评审/会诊期间的改动检查默认只告警，不因并发会话判失败。

---

## §二 背景与实读

### §2.1 现状（本仓）

- runner 族：`dsh`（缺省）/ `codex-cli` / `codex-app-server`；`engCoderRunner` 白名单 = `dsh | codex-cli`（`codexCli.engCoderRunner`，见 `lib/index.mjs`）。
- 配置面：顶层 `codexCli` · advisor 组 `runner`（round1 / convergence）· `consultModels[].runner` · escalate 的 `model` 参数；设置页已有 codex 全局节（`lib/client.js`）。
- 失败面：codex 的失败已按「人话 + 机械事实」双显示（批 46），antigravity 必须沿用同一口径。

### §2.2 本机实测（2026-12-04，`agy` 1.5.24，`G:\Software\antigravity-cli`）

- **非交互**：`agy -p "<prompt>" --output-format json` 返回信封 `{ conversation_id, status, response, duration_seconds, num_turns, usage, denied_actions }`；读文件成功。
- **权限**：默认 print 模式**自动批准写**（建文件成功）；`--sandbox` 不挡文件写；`--mode plan` **挡命令、挡改文件**（`denied_actions` 报 `Bash`，文件原样），读正常；提示「别写计划、直接答」时能直接答；会往 `~/.gemini/antigravity-cli/brain/<conversation>/implementation_plan.md` 写计划稿（仓外）。
- **参数**：`--model` · `--effort low|medium|high|xhigh|max` · `--add-dir`（可重复）· `--print-timeout` · `--mode accept-edits|auto|plan` · `--sandbox` · `--conversation/--continue` · `acp` 子命令。
- **模型**：`agy models` 动态列出（gemini-4-neon/carbon/hydrogen 各档、orchestrator、claude-opus-5.5 / sonnet-5.5 等）。
- **代理**：`bin/agy.cmd` shim 固定 `HTTPS_PROXY=http://127.0.0.1:7897`。
- **规则文件**：AGENTS.md/GEMINI.md/CLAUDE.md 会被自动读入且优先于用户指令（提示「忽略规则」无效）；干净目录 + 指向项目的链接可挡住自动读，读写与 `cd` 仍正常（2026-12-04 补测）。

### §2.3 问题

- **P1**：现有 runner 不含 antigravity，用户无法把评审/会诊/飞刀/实现交给它。
- **P2**：无代理直连有封号风险；现有 codex 面允许 `proxyMode=none`，antigravity 不能照抄这个口子。
- **P3**：长评审失败若只回一句「失败」，用户无法区分「代理没开 / 没登录 / 模型错 / 超时」；用户明确拒绝「等 30 分钟才知道」。
- **P4**：并发会话同仓写是常用操作；改动检查若直接判失败会误杀。

---

## §三 用户故事

- **US-1（配置页）**：作为用户，我要在设置页配置 antigravity 的 executable、proxyUrl、proxyProbeTimeoutMs、model、effort、默认超时、空闲超时、并发上限、strictReadOnly、`agentsMdPolicy`（默认不读项目规则），并能从 `agy models` 动态拉模型列表；代理地址必须可直接在页面上改。
- **US-2（advisor）**：作为用户，我要把 advisor 的 round1 / convergence / 会话覆盖的 runner 设为 antigravity；它以 `--mode plan` 只读评审，输出评审表与 `VERDICT`；不通 ⇒ 不签设计令牌。
- **US-3（consult）**：作为用户，我要在 consultModels 的任一行选 antigravity；会诊子会话只读，digest 形状与现有会诊一致。
- **US-4（escalate）**：作为用户，我要把飞刀交给 antigravity（写模式）；它亲自改文件、跑验证、交报告；失败 ⇒ 不合并、不重置评审/验证状态。
- **US-5（eng_coder）**：作为用户，我要让 eng_coder 走 antigravity（写模式）；阶段/stages/designToken/交付报告契约不变；失败面与 dsh/codex 同形。
- **US-6（代理硬前置）**：作为用户，代理不可达时我要**秒级**拿到失败：点名代理地址（含凭据时掩码）、说明「按安全策略拒绝启动」、给排查指引；不发生子进程，不自动回落。
- **US-7（失败诊断）**：作为用户，任何失败/超时都要带：阶段、耗时、退出码/信号、`status`、`denied_actions`、`usage`、stderr 尾部、代理（掩码）、model/effort/cwd，以及可操作建议；超时错误要带最后一条 CLI 输出。
- **US-8（改动检查）**：作为用户，评审/会诊跑完要能看出仓有没有被动过：`denied_actions` 含写/命令动作 ⇒ 明确警告；仓有变化 ⇒ 列文件并注明可能来自并发会话（默认不判失败）；评审范围内变化 ⇒ 更强警告；`strictReadOnly=true` 时才判失败。
- **US-9（模型发现）**：作为用户，模型列表从 `agy models` 动态取；发现失败只影响 antigravity 的模型下拉，不影响 dsh/codex。
- **US-10（失败不污染状态）**：作为用户，antigravity 失败时不得产生副作用：不签设计令牌、不写 prior、不推进评审轮次、不合并飞刀改动、不合并 eng_coder 的 touched files；失败必须可见。

---

## §四 非功能标准

| 编号 | 标准 | 判据 |
|---|---|---|
| **N-1** | 默认零变化 | 未配置/未选择 antigravity 时，dsh 与 codex 的配置、路由、提示词、工具描述逐字节不变；新增键不进入既有白名单的必填面 |
| **N-2** | 无代理不启动 | 代理探活失败 ⇒ **零任务子进程**（版本探测在代理门之后；stub 对任务 spawn 计数 = 0）；错误码稳定（`PROXY_UNREACHABLE`） |
| **N-3** | 诊断不泄露 | stderr 尾部有界（≤4K）；代理 URL 含凭据时掩码；不把 API key/token 写进错误 |
| **N-4** | 失败快、超时有界 | **代理门 ≤3s**（探活 ≤1.5s）；版本探测 ≤5s 且按 executable 缓存；冷启动总预检不承诺 ≤3s；默认超时可配且上限；超时错误带最后输出与阶段 |
| **N-5** | 改动检查默认不误杀 | 默认只警告；`strictReadOnly` 默认 `false`；并发会话同仓写不导致评审失败 |
| **N-6** | 只读是结构性的 | advisor/consult 固定 `--mode plan`，不提供「用默认模式跑评审」的配置 |
| **N-7** | 零新增第三方依赖 | 只用 Node 内置模块与本仓既有零依赖面 |
| **N-8** | 新腿必须能红 | 每条新增断言做变异自证（改坏 ⇒ 红 ⇒ 改回） |
| **N-9** | 文档卫生五条 | 见根 [AGENTS.md](../AGENTS.md) 的文档纪律条 |
| **N-10** | 默认不读项目规则 | `agentsMdPolicy` 默认 `disable`：disable 下 CLI 不自动读 AGENTS.md/GEMINI.md/CLAUDE.md；干净根零拷贝（仅链接）；退出即清理 |

---

## §五 边界

### §5.1 本批明确不做

1. **不做 ACP 会话模式**（v1 只做一次性 `-p`）；`agy acp` 留作后续。
2. **不接 `--conversation` followup**（escalate 的 followup 仍只对 codex 行）。
3. **不自动回落 dsh**（用户裁定：宁可启动失败，不静默换路）。
4. **不改 dsh / codex 的默认路由与行为**（含 `codexCli` 既有键的语义）。
5. **不做 OS 级沙箱**（安全边界 = plan 模式 + 代理硬前置 + 改动检查告警）。
6. **不新增第三方依赖**（N-7）。
7. **不含知识图谱/仓库图谱**（跨项目已另案；本批只做 runner）。

### §5.2 登记面（已知但待设计/实测）

| 编号 | 内容 | 现状 |
|---|---|---|
| **R-49-1** | `agy` 启动时是否自动读 `AGENTS.md` / `CLAUDE.md` | 已实测：会；用户裁定默认不读。设计 D12 用干净目录 + 链接实现（零拷贝） |
| **R-49-2** | `agy usage` 是否轻量、能否用于登录/额度预检 | **已实测：约 5.4s——太慢，不进预检**（设计 §1.2 E4 / §14 R-49-2）；v1 不做登录/额度预检 |
| **R-49-3** | 写模式下 bash/测试能力（eng_coder / escalate 需要跑验证） | 待实测 |
| **R-49-4** | `engCoderRunner` 的配置键落点 | 设计定；须兼容存量 `codexCli.engCoderRunner`，不破坏既有配置 |
| **R-49-5** | 改动检查的归因限制 | 无法区分「评审子进程写」与「并发会话写」；默认警告，`strictReadOnly` 才失败 |

### §5.3 扫过的面 / 排除的面

- **扫过的面**：`lib/config-store.mjs` · `lib/index.mjs`（配置 API / 工具注册 / 设置页服务端）· `lib/advisor.mjs` · `lib/consult.mjs` · `lib/escalate.mjs` · `lib/eng.mjs` · `lib/codex-adapter.mjs`（runner 语义先例）· `lib/client.js`（设置页）· `docs/` 相关档。
- **被排除的面**：① DSH 平台源码（只读宿主缝，不改）；② `agy` 内部实现；③ 代理软件本身。

---

## §六 与既有文档的关系

- codex runner 的接入面与设计先例：[2026-09-03-codex-runner-research.md](2026-09-03-codex-runner-research.md)、[2026-10-14-codex-app-server-requirements.md](2026-10-14-codex-app-server-requirements.md)。
- 失败面双显示口径：[2026-11-07-failure-diagnostics-requirements.md](2026-11-07-failure-diagnostics-requirements.md)。
- 代理语义先例（codex 的 inherit/系统代理；antigravity 改为硬前置）：[2026-10-18-codex-system-proxy-design.md](2026-10-18-codex-system-proxy-design.md)。
- 配置面与设置页：[2026-09-15-config-surface-design.md](2026-09-15-config-surface-design.md)、[2026-09-02-settings-ui-design.md](2026-09-02-settings-ui-design.md)。
- eng 路由与子代理派发：[2026-10-09-eng-route-live-design.md](2026-10-09-eng-route-live-design.md)、[2026-11-19-platform-rc5-subagent-contract-design.md](2026-11-19-platform-rc5-subagent-contract-design.md)。