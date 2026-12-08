# 批 49 设计：antigravity CLI runner（advisor / consult / escalate / eng_coder）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：设计评审 PASS（2026-12-05）· 用户已签字（2026-12-05）· **已验收（v0.42.0，2026-12-05；4 条 CRLF 已追认；设计+代码评审 PASS）** · t-13…t-36 全部合并（0.43.0–0.43.23）；批 49 收口（后续批次见 backlog：agy 可用性 0.43.24、工程纪律 0.43.25）
> **日期**：2026-12-04
> **需求**：[2026-12-04-antigravity-runner-requirements.md](2026-12-04-antigravity-runner-requirements.md)
> **一句话**：给插件加第四个 runner——antigravity CLI（`agy`）。评审/会诊用只读档，飞刀/eng_coder 用写档；启动前强制检查代理，代理不通秒失败；失败带结构化原因；评审期间的仓变化只告警（可开严格模式）。

---

## §0 给用户的结论（先读这一节）

### 0.1 会发生什么

- **配置页多一栏「Antigravity」**：代理地址、可执行文件、模型、effort、超时、并发上限、`strictReadOnly` 都在页面上改，不用手编配置文件。
- **四个机制都能选它**：advisor（round1 / convergence / 会话覆盖）、consultModels 行、escalate、eng_coder。
- **只读写死**：advisor / consult 固定 `--mode plan`（实测挡命令、挡改文件）；escalate / eng_coder 用写模式（实测可建文件、可跑命令）。
- **默认不读项目规则**：和 codex 一样，默认不把仓库里的 AGENTS.md/GEMINI.md/CLAUDE.md 自动塞进上下文；想读时把开关打开。做法是把它放在一个干净临时目录里、只放一个指向项目的链接——**不拷贝项目文件**，临时目录几乎不占空间。
- **没有代理就不启动**：每次调用先探代理（默认 `http://127.0.0.1:7897`）；探不到就秒失败、**不创建子进程**、不自动切回 dsh。
- **失败能看懂**：代理、版本、模型、超时、CLI 的 `status` / `error` / `denied_actions`、stderr 尾部都进错误文本。
- **评审期间仓变了只告警**：并发会话照常工作，不误杀；`strictReadOnly` 打开才判失败。

### 0.2 一张图

```mermaid
flowchart LR
  A[选 runner=antigravity-cli] --> B{预检}
  B -- 代理/版本/配置失败 --> F[失败信封<br/>零任务子进程]
  B -- 通过 --> C[启动 agy.exe<br/>stdin 送任务]
  C --> D[stream-json 事件]
  D --> E{result 事件}
  E -- SUCCESS --> G[改动检查<br/>只告警]
  G --> H[成功交付]
  E -- ERROR/超时/abort --> F
```

### 0.3 不变的东西

- dsh 与 codex 两条路：配置合并、路由、提示词、工具描述**逐字节不变**。
- antigravity 失败**不**自动回落 dsh；本次调用就是失败，错误里给出切换 runner 或修代理的指引。
- 不改既有 `codexCli` 键语义；新键单独一节 `antigravityCli`。

---

## §1 需求与实读

### 1.1 需求摘要（原话见需求档）

四条硬约束来自用户：**四机制都接** · **无代理宁可启动失败** · **失败必须带原因、不能等 30 分钟才知道** · **改动检查要加但不因并发会话判失败**。需求档另有 `proxyUrl` 必须能在配置页改。

用户原话（2026-12-04）：

> 「我装了一个antigravity cli，也登录了，我希望可以把它作为thincoder-suite的评审/会诊/飞刀的可选可配置项之一，就跟codex一样。」
>
> 「eng_coder 也接吧。」
>
> 「重要的是跟codex一样，必须保证是有代理的情况下启动，没有代理宁可启动失败，不然可能会被封号」
>
> 「失败需要显示返回错误和问题，我不希望我工程模式写代码评审时等30分钟然后告诉我不知道为什么antigravity这一路失败了」
>
> 「改动检查，加，但是别并发会话同时改同一仓判失败。。并发会话同时改同一个仓是常用操作」
>
> 「代理地址应该可以在配置页配置吧？」

### 1.2 本机实测（`agy` 1.5.24，2026-12-04）

| # | 实测 | 结果 |
|---|---|---|
| E1 | `agy --version` | stdout `1.5.24`，exit 0 |
| E2 | `agy -p "..." --output-format json` | 返回 JSON 信封（`status`/`response`/`usage`/`denied_actions`） |
| E3 | `agy models` | stdout 为 `id<TAB>Name` 行；stderr 打 `Fetching available models...` |
| E4 | `agy usage` | 约 5.4s——**太慢，不进预检** |
| E5 | 默认 print 模式建文件 | 成功——默认模式**自动批准写** |
| E6 | `--sandbox` 下建文件 | 成功——**sandbox 不挡文件写** |
| E7 | `--mode plan` 下删/改文件 | 被拒（`denied_actions` 报 `Bash`），文件原样；读正常 |
| E8 | plan 模式 + 「别写计划、直接答」 | 直接回答，不写计划稿 |
| E9 | `agy -p -` 从 stdin 读 prompt | **不支持**（把 `-` 当 prompt） |
| E10 | `-p= --input-format stream-json` + NDJSON stdin | **支持**；输入形 `{"event":"user","message":{"role":"user","content":"..."}}`；content 可为字符串或 text-part 数组 |
| E11 | stream-json 输出 | `init` / `step_update` / `result` 三类 NDJSON；`result` 内是完整信封 |
| E12 | 非法模型 | exit **0**、stdout 为 `result{status:"ERROR",error:"..."}`（json 模式则是非 JSON 文本 + stderr） |
| E13 | 写模式跑 bash | 成功（`node -e ...` 输出被读回），可建文件 |
| E14 | AGENTS.md | 仓库内 `AGENTS.md` 的 magic word 能被正确答出——**项目说明会被消费** |
| E15 | `agy models` 的 `--model` | 用 ID（如 `gemini-4-neon-high`），不是展示名 |
| E16 | 干净 cwd + `--add-dir <项目>` | 仍直接答出 ZEBRA-42（无工具调用）——add-dir 目录也会被规则扫描 |
| E17 | 提示词明确「忽略项目规则」 | 仍只回 BANANA——项目规则优先于用户消息 |
| E18 | 干净 cwd + 根下 `repo` 链接 | 不自动读项目规则（答 UNKNOWN）；`repo/package.json` 可读、`repo/` 可写、`cd repo && node ...` 可跑；绝对路径读写也可用 |
| E19 | `resolveExecutableFile({env:process.env, platform:"win32"}, "agy")` | 解析到 `G:\Software\antigravity-cli\agy.exe`；exe 存在；PATH 同时含 bin 与根 |
| E20 | `--print-timeout 10s` | 被接受；result SUCCESS（PT-OK）——格式已验证 |

结论：**输入走 stdin 的 stream-json**（绕开 Windows 32K 命令行限制）· **输出走 stream-json**（拿 result 事件与活动信号）· **只读 = plan 模式** · **写 = 默认模式** · **失败判定以 result 事件为准，exit code 不可信**。

---

## §2 总体结构

### 2.1 新模块与既有缝

```mermaid
flowchart TB
  subgraph 机制
    AD[advisor]
    CO[consult]
    ES[escalate]
    EN[eng_coder]
  end
  subgraph 新模块
    AA[lib/antigravity-adapter.mjs<br/>预检/argv/stdin/解析/envelope]
    PP[lib/proxy-probe.mjs<br/>URL 解析 + TCP 探活 + 掩码]
    WF[lib/workspace-fingerprint.mjs<br/>git/fs 快照与 diff]
    CP[lib/child-process.mjs<br/>executable 解析 + 进程树终止]
  end
  CFG[config-store / index / client.js]
  AD --> AA
  CO --> AA
  ES --> AA
  EN --> AA
  AA --> PP
  AA --> WF
  AA --> CP
  CFG --> AA
```

### 2.2 职责边界

- `antigravity-adapter.mjs`：全局配置解析、runner 值校验、预检、argv 组装、stdin 协议、stream 解析、超时/空闲/abort、并发准入、模型发现。
- `proxy-probe.mjs`：纯函数解析 URL（含凭据掩码）+ TCP 探活，不依赖 adapter。
- `workspace-fingerprint.mjs`：只读快照与 diff，供只读机制做改动检查。
- `child-process.mjs`：从 `codex-adapter.mjs` 抽出 `resolveExecutableFile` 与 `killTree`（codex 侧改 import + 重新导出，行为零变）。
- 四个机制的既有分支：只在「选 runner → 调 adapter → 结算」三处加 antigravity 支路，不改评测/台账逻辑。

---

## §3 决策记录

| # | 决策 | 否决的备选 | 理由 |
|---|---|---|---|
| **D1** | 新 runner kind `antigravity-cli`，一次性 `-p` print 模式；v1 不接 ACP | 用 `agy acp` 做会话通道 | ACP 协议面新、版本易漂；四机制都是一次性任务，够用；ACP 留到 v2 |
| **D2** | 任务文本走 **stdin NDJSON**（`--input-format stream-json`） | 把 prompt 放 argv | Windows 命令行约 32K；顾问提示 + 项目指南 + 文档很容易超；实测 stdin 支持 |
| **D3** | 只读用 `--mode plan`，写用默认模式 | 用 `--sandbox` 当只读 | 实测 `--sandbox` 不挡文件写；plan 模式实测挡命令/挡改文件 |
| **D4** | 代理硬前置：解析 `agy.exe`、自设 `HTTPS_PROXY`、TCP 探同一 URL；失败零 spawn、不回落、无 `none` 档 | 照抄 codex 的 `proxyMode: inherit/none/url` | 用户裁定「无代理宁可启动失败」；shim 会把代理写死，实测必须绕开 shim 才能保证预检地址与运行时一致 |
| **D5** | 失败判定以 stream `result` 事件为准 | 看 exit code | 实测非法模型 exit 0；只看 exit 会把它当成功 |
| **D6** | 内部 envelope 与 codex 同形，加 `conversationId` / `runner.label` / `changeCheck`；错误码扩两枚 | 新建一套互不兼容的信封 | 四个机制的消费面已经按 `ok/code/text/diagnostics` 写；同形改动最小 |
| **D7** | 墙钟 + `--print-timeout` 双保险；空闲用 stream 事件判定 | 只靠 CLI 自己的 timeout | CLI 超时行为未实测；活动信号能区分「跑得久」与「假死」 |
| **D8** | 并发超限 fail-fast（不排队） | 排队 | 与 codex 既有裁定一致；排队会藏背压、调用方在墙钟内空等 |
| **D9** | 改动检查三层（denied_actions / 仓变化 / 范围变化），默认警告；`strictReadOnly` 才失败 | 有变化就判失败 | 并发会话同仓写是常用操作，用户明确拒绝误杀 |
| **D10** | 模型列表走 `agy models`，5 分钟内存缓存 + `/antigravity/models`；预检只在缓存命中时校验模型 | 预检时联网拉模型 | `agy models` 需网络且慢；缓存命中时能秒杀拼写错误，冷缓存交给 CLI 报错 |
| **D11** | `engCoderRunner` 继续住 `codexCli.engCoderRunner`，值集加 `antigravity-cli` | 新增顶层 `engCoder.runner` 并迁移 | 兼容存量配置与设置页；改名留作独立批次（登记 R-49-6） |
| **D12** | 加 `agentsMdPolicy`（`respect` / `disable`，默认 `disable`）：`disable` = 干净临时根 + 指向项目的链接目录运行；不自动读项目规则，项目文件仍可读写 | 照旧让 CLI 自动读；或只靠提示词让它忽略 | 实测 CLI 会把 AGENTS.md/GEMINI.md/CLAUDE.md 自动注入且优先于用户指令（「忽略规则」无效，E17）；`--settings`/flag 无关闭项；链接目录方案实测不加载规则，读写与 `cd` 均正常（E16–E18） |
| **D13** | 抽 `lib/child-process.mjs` 复用可执行解析与进程树终止 | 在 antigravity adapter 里复制一份 | 同一机制两处实现必漂；codex 侧重新导出保 API |
| **D14** | 失败/交付文案用 `env.runner.label`，不再硬编码 `codex-cli` | 每个机制各写 if/else | 标签必须与候选列表同一命名（既有会话标签纪律） |
| **D15** | 设置页新增 Antigravity 节，`proxyUrl` 可编辑并镜像后端校验 | 只给配置文件 | 用户明确要求配置页可改代理地址 |

---

## §4 数据合同

### 4.1 顶层配置 `antigravityCli`

| 键 | 类型 | 缺省 | 校验 | 消费面 |
|---|---|---|---|---|
| `executable` | string | `"agy"` | 非空；不得含 shell 元字符；解析后必须是 `agy.exe`（拒绝 `.cmd` shim） | 预检 / spawn |
| `proxyUrl` | string | `"http://127.0.0.1:7897"` | 非空、`http://` 或 `https://` 开头、可解析 host（PUT 与运行时都复用 `parseProxyUrl`；不可解析 ⇒ PUT 400 / 运行时 warn + 回落默认） | 预检 / 子进程 env |
| `proxyProbeTimeoutMs` | int | `1500` | 200..3000 | 预检 |
| `model` | string/null | `null` | 非空字符串或 null | CLI `--model` |
| `effort` | string/null | `null` | `off/low/medium/high/xhigh/max` 或 null | CLI `--effort`（`off` ⇒ 不传 + note） |
| `defaultTimeoutMs` | int | `600000` | 30000..3600000 | 墙钟 |
| `idleTimeoutMs` | int | `300000` | 15000..3600000（0 = 关） | 写路径空闲判定；只读路径强制 0 |
| `maxConcurrent` | int | `8` | 1..64 | 并发准入 |
| `strictReadOnly` | bool | `false` | boolean | 只读机制的改动检查 |
| `agentsMdPolicy` | string | `"disable"` | `respect` / `disable` | 启动目录：respect=项目根；disable=干净根+链接 |

合并语义与 `codexCli` 相同：用户层逐键覆盖 base 层；未知键拒绝（config API）或忽略 + warn（运行时读）。
运行时读（`resolveAntigravityCliGlobals`）对每个未知键追加一条 warning（含合法键清单），
由 advisor / escalate / eng_coder 既有的 `warnings` 循环上浮——手编配置的拼写错误（如
`proxyURL` / `executabl`）不再静默不生效；PUT 面则直接 400。

### 4.2 runner 值

- 合法 kind 闭集：`dsh | codex-cli | codex-app-server | antigravity-cli`。
- `antigravity-cli` 行允许字段：`model` · `effort` · `timeoutMs` · `idleTimeoutMs`。
- codex 专属字段（`sandbox` / `proxy` / `agentsMd` / `executable`）出现在 antigravity 行 ⇒ 丢弃 + warn（与 app-server 同款纪律）。
- 字符串简写 `"antigravity-cli"` 等价于 `{ kind: "antigravity-cli" }`。

### 4.3 执行面

| 机制 | mode | 超时缺省 | 空闲缺省 | 并发 |
|---|---|---|---|---|
| advisor | `plan` | 600000 | 0（关） | 全局 8 |
| consult（每个子会话） | `plan` | 600000 | 0（关） | 全局 8 |
| escalate | 默认（写） | 1800000 | 300000 | 全局 8 |
| eng_coder | 默认（写） | 1800000 | 300000 | 全局 8 |

超时优先级：runner.timeoutMs > 机制显式值 > `antigravityCli.defaultTimeoutMs` > 机制缺省。
`--print-timeout` 传 `ceil(timeoutMs/1000)` 秒（CLI 侧第二道）；墙钟是权威。
**consult 的硬界是机制看门狗（到点 abort）**：`runner.timeoutMs` 按上述优先级仍可赢过机制显式值，
因此 consult 不做 `Math.min(机制值, runner 值)` 这类无效压缩——只传机制预算，由 adapter 解算。

### 4.4 CLI 调用合同

argv（无 shell，数组）：

```text
[-p=]
--input-format stream-json
--output-format stream-json
--mode plan                      # 只读；写路径不传 --mode（默认）
--model <id>                     # 仅 model 非空
--effort <low|medium|high|xhigh|max>   # 仅 effort 非空且不是 off
--print-timeout <N>s
```

stdin：一行 NDJSON，然后立即 end：

```json
{"event":"user","message":{"role":"user","content":"<task text>"}}
```

子进程：`cwd` 由 `agentsMdPolicy` 决定（见下）；`env` 显式带
`HTTPS_PROXY` / `HTTP_PROXY` = `proxyUrl`，`NO_PROXY=localhost,127.0.0.1,::1`；
`windowsHide: true`；POSIX `detached`（与 codex 同款，便于杀进程组）。

工作目录：`respect` ⇒ `cwd` = 项目根（CLI 自动读项目规则）；`disable` ⇒ `cwd` = 干净临时根，根下建 `repo` 链接指向项目。**两种策略都不传 `--add-dir`**：respect 下 cwd 已是项目根（传了冗余）；disable 下 add-dir 会把项目根纳入规则扫描（E16）。任务前置语补一句：项目根是 `./repo`，跑项目命令先 `cd repo`。绝对路径读写仍可用（实测），但提示语统一用 `repo/` 相对形态以减少歧义。

### 4.5 stream-json 输出合同

每行一个 JSON；按 `event` 分派：

| event | 用途 |
|---|---|
| `init` | 记录 `cwd`/`tools`/`permission_mode`；诊断用 |
| `step_update` | 活动信号（空闲判定）；`text_delta` 可拼最终文本（result 缺失时兜底） |
| `result` | 权威结果：`status`（`SUCCESS`/`ERROR`）、`response`、`error`、`usage`、`denied_actions`、`finished_reason` |

解析规则：

- 逐行解析，坏行跳过并计数；最后一条 `result` 为准。
- `status === "SUCCESS"` 且 `response` 非空（或有文本块）⇒ 成功；`SUCCESS` 但 `response` trim 为空且无文本块 ⇒ `NO_OUTPUT`；`status === "ERROR"` ⇒ 失败（`error` 进诊断）。
- 收尾时**没有** `result` ⇒ `PROTOCOL_ERROR`（附 stdout/stderr 尾部；若有 `text_delta` 作为 partial）。
- exit code 只进诊断，不参与成功判定（E12）。
- 结算是 stdio `close` 驱动：`result` 到达后 500ms 宽限内 `close` 即结算；宽限到点仍未退出 ⇒ `killTree` 后结算；尾部 `lineBuffer` 在结算前消费（防 result 被 exit 抢先吞掉）。

### 4.6 内部 envelope

```ts
{
  ok: boolean,
  code: "OK" | "RUNNER_UNAVAILABLE" | "PROXY_UNREACHABLE" | "MODEL_INVALID"
      | "PROCESS_ERROR" | "NO_OUTPUT" | "PROTOCOL_ERROR" | "TIMEOUT"
      | "ABORTED" | "STRICT_READ_ONLY" | "CLEANUP_FAILED" | "CONCURRENCY_LIMIT"
      | "INVALID_MODE",
  text: string,                    // 成功时的最终答复（advisor 评审全文）
  conversationId: string | null,   // agy 会话 id（v1 不续轮，仅诊断）
  threadId: null,                  // 与 codex envelope 同形占位
  usage: object | null,
  durationMs: number | null,
  numTurns: number | null,
  diagnostics: string,             // 机械事实（有界）
  userMessage: string,             // 人话
  runner: { kind: "antigravity-cli", label: "antigravity-cli", version: string | null },
  changeCheck: object | null       // 只读机制才有（§8）
}
```

`diagnostics` 有界 ≤4000 字符；内容 = 阶段 · 耗时 · exit/signal · `status` · `denied_actions` · 代理（掩码） · model/effort/cwd · stderr 尾部。

### 4.7 错误码与行动建议

| code | 人话 | 可操作建议 |
|---|---|---|
| `PROXY_UNREACHABLE` | 代理不可达，按安全策略拒绝启动 | 起代理 / 改 `antigravityCli.proxyUrl` / 换 runner |
| `RUNNER_UNAVAILABLE` | antigravity runner 不可用 | 检查 executable / 版本（≥1.5） |
| `MODEL_INVALID` | 模型不在缓存目录 | 刷新模型 / 改 `model` |
| `INVALID_MODE` | mode 不是 `plan`/`write`（漏传 / 拼错 / `readonly`） | 传 `plan`（只读）或 `write`（写）；未知值 fail-closed、零子进程 |
| `PROCESS_ERROR` | CLI 返回 ERROR | 看 `error` 文本（常见：模型、鉴权、网络） |
| `PROTOCOL_ERROR` | 输出无法解析 | 看 stdout/stderr 尾部；确认版本 |
| `TIMEOUT` | 超时，进程树已终止 | 调大超时 / 缩小任务 / 看最后事件 |
| `ABORTED` | 已取消 | 无 |
| `STRICT_READ_ONLY` | strictReadOnly：评审期间仓变化，或快照失败/被截断（partial）无法判断（**宿主侧判定，非 CLI 错误**——CLI 可以已成功；不复用 `PROCESS_ERROR`） | 复核并发会话改动 / 关掉 strictReadOnly / 重跑 |
| `CLEANUP_FAILED` | 进程终止/清理失败 | 检查残留进程 |
| `CONCURRENCY_LIMIT` | 并发上限 | 等任务完成 / 调大 `maxConcurrent` |

### 4.8 模型列表

`agy models`：stdout 每行 `<id>\t<display>`；stderr 的 `Fetching...` 不算错误。
缓存：模块级 Map（key=executable），TTL 5 分钟；`/antigravity/models` 可 `?refresh=1` 强刷。
失败时返回 `{ ok:false, code, error }`（与端点 / 设置页消费的键一致），设置页显示错误但不影响其他 runner。
`?executable=` 覆盖走**白名单**：只接受与生效配置相等、或经 `resolveAntigravityExecutable` 解析到
**真实存在**的可执行文件；否则回落到生效值并 warn（不静默、不把任意 HTTP 字符串交给 spawn）。
`/codex/models` 同口径（判定逻辑单点，两处各留一个 resolver）。
代理不可达 ⇒ `code:"PROXY_UNREACHABLE"` 且**零子进程**（与任务路径同一条代理硬前置）；
`proxyUrl` 不可解析在配置解析阶段就 warn + 回落默认（§4.1），不会以「每次调用才失败」的形态进入模型发现。

### 4.9 consultModels 行与选择

- **antigravity 行免 provider/model**（与 codex 行同款豁免）：`{ runner: { kind:"antigravity-cli", model?, effort?, timeoutMs?, idleTimeoutMs? }, effort? }`。
- 行上同时带 provider/model：忽略并 warn（标签以 runner 为准），不静默改写。PUT 面在
  `notes` 里逐行告警；落库前的 sanitize 仍丢弃 provider/model——丢弃行为可见，不是静默。
- **标签** = `antigravity:<model>`；model 缺省用 `antigravityCli.model`，再缺省 `default`。escalate 的 `model` 参数按标签匹配；候选列表与标签同源。
  标签判定**先归一化 runner 再判 kind**：字符串简写 `"antigravity-cli"` 与对象形态得到同一标签。
- **池注册**：带 antigravity runner 的行即使没有 provider/model 也算候选——三处同改：`validateConsultModels`（免 provider/model）· `sanitizeConsultRow`（保留 runner）· `appliedCfg` 候选过滤。
- **advisor 组持久化**：`sanitizeGroup` 的 runner 白名单加 `antigravity-cli`（否则 PUT 后被静默丢弃）。

### 4.10 设置页字段

| 字段 | 控件 | 校验 | 备注 |
|---|---|---|---|
| executable | 文本 | 非空、无 shell 元字符 | 需指向 agy.exe |
| proxyUrl | 文本 | 非空、http(s)、可解析 host（后端 PUT 复用 `parseProxyUrl`；设置页镜像当前仍是前缀校验——UI 同步登记为后续项） | **用户要求可在页面改** |
| proxyProbeTimeoutMs | 数字 | 200..3000 | |
| model | 下拉（动态）+ 可手输 | 非空或空 | 模型列表来自 `/antigravity/models` |
| effort | 下拉 | off/low/medium/high/xhigh/max | off ⇒ 不传 |
| defaultTimeoutMs | 数字 | 30000..3600000 | |
| idleTimeoutMs | 数字 | 15000..3600000 | 0 = 关 |
| maxConcurrent | 数字 | 1..64 | |
| strictReadOnly | 勾选 | boolean | 默认不勾 |
| agentsMdPolicy | 下拉（读/不读） | respect / disable | 默认 disable；与 codex 同名 |
| 刷新模型 | 按钮 | — | 预检失败时显示原因 |

保存语义与 codex 节相同：只提交被编辑过的字段（`antigravityDirty`）；非法值前后端同一套错误文案。

---

## §5 状态机与执行流程

### 5.1 状态机

```mermaid
stateDiagram-v2
  [*] --> Preflight
  Preflight --> Failed: 版本/代理/可执行/缓存模型校验失败
  Preflight --> Spawning: 通过
  Spawning --> Running: 子进程已启动
  Spawning --> Failed: spawn 失败
  Running --> Settling: 收到 result 事件或子进程退出
  Running --> Killing: 墙钟/空闲/abort
  Killing --> Failed: 已终止（kill 失败 ⇒ CLEANUP_FAILED）
  Settling --> Success: status=SUCCESS
  Settling --> Failed: status=ERROR / 无 result
  Success --> ChangeCheck: 只读机制
  ChangeCheck --> Success2: 无 strict 违规（有变化 ⇒ 附告警）
  ChangeCheck --> Failed: strictReadOnly 且仓已变化
  Success2 --> [*]
  Failed --> [*]
```

### 5.2 预检（顺序固定）

入口第一步是 **mode 单点裁决**：只接受闭集 `plan|write`；未知值 ⇒ `INVALID_MODE`（固定错误码、
零子进程；**不默认 plan、不默认 write**）。`buildAntigravityArgs` 保留第二道防线（不可达时仍 fail-closed）。

1. **并发准入**：活跃数 ≥ maxConcurrent ⇒ `CONCURRENCY_LIMIT`（fail-fast，不 spawn）。
2. **可执行解析**：`resolveExecutableFile`；必须落到 `agy.exe`；`.cmd` ⇒ `RUNNER_UNAVAILABLE`（提示配 exe 路径）。
3. **代理探活**：`parseProxyUrl(proxyUrl)` → `net.connect(host, port)`，`proxyProbeTimeoutMs`；失败 ⇒ `PROXY_UNREACHABLE`。此前只有并发准入与路径解析，**均无子进程**。
4. **版本探测**：`agy --version`（5s 超时，按 executable 缓存）；低于 1.5 或失败 ⇒ `RUNNER_UNAVAILABLE`。这是**探测子进程**，不是任务子进程；代理门失败时它不会发生。
5. **模型缓存校验**：缓存命中且 `model` 不在列表 ⇒ `MODEL_INVALID`；缓存冷 ⇒ 跳过（不联网）。
6. **工作目录准备**：`disable` ⇒ `mkdtemp` 干净根 + 建 `repo` 链接；`respect` ⇒ 项目根。链接创建失败 ⇒ `RUNNER_UNAVAILABLE`（不静默退回项目根，否则规则会被自动读）。

代理/可执行/模型缓存失败：零子进程；版本探测失败：仅探测本身；已创建的干净根立即清理。

### 5.3 只读机制（advisor / consult）

- 调用 adapter：`mode:"plan"`、`idleTimeoutMs:0`、`changeCheck:true`。
- 成功：text = result.response；若 `denied_actions` 非空或 `changeCheck.changed` ⇒ 在返回文本**末尾**追加告警（不进 prior、不进设计令牌判定）。
- `strictReadOnly` 且（`changeCheck.changed` 非空，或快照 `partial`/失败而无法判断）⇒ 按失败处理
  （不签令牌、不写 prior、不推进轮次）。
- 失败：走既有失败分支（人话 + 机械事实），不 finalize、不签发、不结算。
- 用户中止（`ABORTED`）是例外：返回 `"Advisor: interrupted."` + 死亡溯源后缀（与 dsh 路径同形；
  结算归 `interrupted`、不计振），不渲染成 `"review failed (... ABORTED)"`。
- `strictReadOnly` 判失败用 `code:"STRICT_READ_ONLY"`，并在 `diagnostics` 明示「宿主侧判定，非 CLI 错误」。
- **jobs 分流**：与 codex 同款——评审预算超 `budgetCap` 或显式后台 ⇒ 走既有 jobs 派发，adapter 在 job 内跑；短评审走同步。
- **consult 聚合**：每个子会话各自返回 `changeCheck`；consult 在 digest 里合并成一段（文件去重、点名受影响的子会话），不逐子会话刷屏；`strictReadOnly` 时该子会话按其改动判失败。

### 5.4 写机制（escalate / eng_coder）

- 调用 adapter：默认模式、`idleTimeoutMs:300000`、`changeCheck:false`。
- 成功：按既有成功分支合并 touched files / 交付簿记（各自既有函数，不改语义）。
- 失败/超时/abort：不合并、不推进评审预算；交付报告带失败信封。
- **后台/预算**：沿用既有 codex 分支的 `budgetCap` 与 jobs 判定；adapter 在 job 内跑，输出落既有 D-45 通道。
- followup：antigravity 行不支持，明确报错（v1 不做续轮）。「本会话跑过 antigravity」
  用**独立的内存 marker**（Set）承载，绝不占用 codex 的线程槽；既有 codex 线程不被覆盖，
  codex followup 继续可用（只有「无 codex 线程且跑过 antigravity」才报不支持）。

### 5.5 超时、空闲、中止

- 墙钟到点：`killTree` → `TIMEOUT`；诊断含最后事件、stderr 尾部、部分文本。
- 空闲：距最后一次 stream 事件超过 `idleTimeoutMs` ⇒ 同上，code 用 `TIMEOUT`，人话写「空闲超时」。
- abort signal：`killTree` → `ABORTED`；kill 失败 ⇒ `CLEANUP_FAILED`。
- 终止标记：与 codex 同款 `terminating` 旗标，防止 kill 期间的 exit 事件把超时抢报成成功。

---

## §6 代理与可执行文件

### 6.1 为什么必须绕开 shim

`bin/agy.cmd` 会把 `HTTPS_PROXY` 写死为 `http://127.0.0.1:7897`。若我们用 shim 并在外层配了别的 `proxyUrl`，预检的地址与运行时实际用的地址会不一致。因此：

- 默认 `executable: "agy"` 解析为 **`agy.exe`**（PATH 扫描或绝对路径）；本机实测（E19）：`resolveExecutableFile` 解析到 `G:\Software\antigravity-cli\agy.exe`，PATH 同时含 `bin` 与根，`.cmd` 被跳过。
- 找到 `.cmd` 不算合格：`RUNNER_UNAVAILABLE` + 指引「把 executable 指向 agy.exe」。shim-only 发行版（只有 `.cmd`、无 exe）同样 fail-closed，不解析 shim（R-49-13）。
- 由 adapter 自己设置 `HTTPS_PROXY`/`HTTP_PROXY`，预检与运行同一 URL。

### 6.2 探活算法

```text
parseProxyUrl(url) -> {host, port, masked}
  - 仅 http/https；默认端口 80/443
  - 凭据掩码：//user:pass@ -> //***@
probeProxy({host, port, timeoutMs}) -> Promise<{ok, error?}>
  - net.connect；超时/错误 destroy；成功 destroy 返回 ok
```

探活只证明「有进程在监听」，不证明代理可用；代理可用性由 CLI 的实际请求失败来暴露（进 PROCESS_ERROR/TIMEOUT 诊断）。

### 6.3 为什么用链接目录（而不是 add-dir 或提示词）

- **add-dir 不行**：干净 cwd + `--add-dir <项目>` 时，项目里的 AGENTS.md 仍被自动读（E16：无工具调用、直接答出 magic word）。
- **提示词不行**：项目规则优先于用户消息；明确写「忽略项目规则」仍按文件回答（E17：只回 BANANA）。
- **链接目录可行**：干净 cwd + 根下 `repo` 链接（指向项目），不传 add-dir ⇒ 不自动读项目规则（E18：答 UNKNOWN）；同时 `repo/package.json` 可读、`repo/` 可写、`cd repo && node ...` 可跑（E18）。
- **不拷贝**：干净根里只有这一个链接，项目文件一个字节都不复制；链接本身只是文件系统里的一个指针。所以跑很多次也不会因为「拷贝」占满磁盘。
- **清理顺序**：先删链接（`rmdir` 链接本身），再删干净根；实测目标项目完好。反序递归删除有删到真实项目的风险，禁止。
- **绝对路径**：干净 cwd 下读写项目绝对路径也可用（实测），但统一用 `repo/` 相对形态更稳（跨卷/权限差异小）。

---

## §7 失败与诊断

### 7.1 失败路径清单

| 阶段 | 触发 | code | 子进程 |
|---|---|---|---|
| 并发 | 活跃数超限 | CONCURRENCY_LIMIT | 无 |
| 可执行 | 解析失败 / .cmd | RUNNER_UNAVAILABLE | 无 |
| 代理 | 探活失败 | PROXY_UNREACHABLE | **无** |
| 版本 | --version 失败/过低 | RUNNER_UNAVAILABLE | 仅探测 |
| 模型 | 缓存命中且不在列表 | MODEL_INVALID | 无 |
| spawn | 抛错 | RUNNER_UNAVAILABLE | 无 |
| 运行 | result.status=ERROR | PROCESS_ERROR | 有 |
| 运行 | SUCCESS 但 response 空 | NO_OUTPUT | 有 |
| 运行 | 无 result | PROTOCOL_ERROR | 有 |
| 运行 | 墙钟/空闲 | TIMEOUT | 有 |
| 运行 | abort | ABORTED | 有 |
| 终止 | kill 失败 | CLEANUP_FAILED | 有 |

### 7.2 诊断内容（`diagnostics`）

固定字段：`phase` · `elapsedMs` · `exitCode`/`signal` · `status` · `denied_actions` · `usage`（result 事件里有则带） · `proxy`（掩码） · `model`/`effort` · `cwd` · `stderrTail`（≤2000） · `stdoutTail`（≤1000）。总长 ≤4000。

### 7.3 呈现面

- advisor：工具返回文本（失败分支已有「人话 · 机械事实」格式）。
- consult：子会话结算文本 + digest 行。
- escalate / eng_coder：交付报告 / 失败文本 / jobs 输出。
- 设置页：模型发现失败只显示在该节。

**不自动回落**：advisor 的智能回落仅对 codex kind 生效；antigravity 失败按失败返回（调用方自己决定是否换 runner）。

---

## §8 改动检查

### 8.1 快照

| 环境 | 方法 | 有界 |
|---|---|---|
| git 仓 | `git status --porcelain=v1 -z --untracked-files=all`；对脏/未跟踪档补 `stat(size,mtime)` | 5s 超时；脏档上限 2000 |
| 非 git | 遍历 cwd，跳过 `.git`/`node_modules`，记 `path -> {size, mtimeMs}` | 上限 5000 档；超限标 `partial` |

两路快照读取都用**异步** I/O：git 腿用异步 `execFile`（同一 5s 超时），非 git 腿用
`fs.promises` 的 `readdir`/`stat`（可经 `deps.fs` 注入；**源码不留任何** `readdirSync`/`statSync`），
避免 consult 并行子会话里同步遍历阻塞宿主事件循环。`partial` 只在**确实存在第 maxFiles+1 个
候选**时置位（恰好收满 maxFiles 不算截断）。

### 8.2 对比与分层

- `changed`：快照 diff 非空（新增/修改/删除）。
- `scopeChanged`：变化文件落在评审范围（`paths` ∪ `documents` 解析后的路径/目录）内。
- `deniedActions`：result 事件里的 `denied_actions`（plan 模式被拦的动作）。
- 默认：任何一层命中都只**告警**，不判失败。
- **partial（任一侧快照被截断）⇒ 增删不可判定**：`diff` 不产出 `changed`（被截掉的路径会被误判成
  `A`/`D`），只标 `partial`；默认告警「无法完整判断」。
- `strictReadOnly=true`：`changed` 非空，或 `partial`/快照失败导致**无法判断** ⇒ 该次评审失败
  （不签令牌/不写 prior/不推进——`partial` 不得被当作「无变化」放行）。
- 归因说明：无法区分评审子进程写与并发会话写；因此默认只告警（用户裁定）。

### 8.3 告警文本

```text
[thincoder-suite] 评审期间工作区发生变化（可能来自并发会话，未判失败）：
  M lib/advisor.mjs
  ?? scratch.txt
评审范围内变化：1 档 —— 若并发会话未改这些文件，请复核本次评审是否被写入污染。
```

---

## §9 崩溃窗口与副作用

| 窗口 | 盘上/内存状态 | 恢复语义 |
|---|---|---|
| 预检前/失败 | 无子进程、无文件 | 无残留；下次调用重试 |
| spawn 后、result 前宿主崩溃 | 子进程可能成为孤儿（Windows 无 detach；POSIX 进程组） | 无持久状态；登记 R-49-7；不自动重派 |
| result 已收、结算前崩溃 | envelope 只在内存 | 调用方无副作用；重启后可安全重试 |
| 结算中崩溃 | 设计令牌/prior/轮次/touched 的写点各自既有原子性 | 与 codex 同款窗口；antigravity 不新增状态 |
| 后台 job | 既有 D-45 落盘（job 输出） | 完成通知读全文；失败文本含诊断 |
| consult 在飞崩溃 | 既有孤儿 ledger 行提示 | 不新增 antigravity 状态 |
| 干净根/链接残留 | 宿主崩溃时临时目录与链接可能残留（链接指向真实项目） | 启动清扫：只清本插件的干净根；**先删链接再删目录**；不递归删链接目标（R-49-11） |

**antigravity 不新增任何持久状态**：`disable` 的干净根是**每次运行的临时目录**（退出清理、崩溃由启动清扫），不算持久状态；任务走 stdin、没有线程表、没有 token 镜像。conversationId 只进 envelope，不落盘；escalate 的「本会话跑过 antigravity」也只是进程内存 Set（与 codex 线程槽互不覆盖，见 §5.4）。

---

## §10 测试矩阵

| ID | 层 | 场景 | 断言 | 变异自证 |
|---|---|---|---|---|
| T49-1 | unit | proxy URL 解析 + 掩码 | 端口缺省/非法/凭据掩码 | 改解析器 ⇒ 红 |
| T49-2 | unit | 代理探活成功/失败 | ok / 超时 | 改超时 ⇒ 红 |
| T49-3 | unit | 代理失败 ⇒ 零任务子进程 | 任务 spawn 计数 = 0；代理门 ≤3s | 去掉预检 ⇒ 红 |
| T49-4 | unit | 版本探测失败 | RUNNER_UNAVAILABLE、零任务 spawn | 去掉探测 ⇒ 红 |
| T49-5 | unit | 只读 argv / 写 argv | mode/model/effort/print-timeout 逐项；add-dir 缺席（两策略都断言） | 改顺序/漏项 ⇒ 红 |
| T49-6 | unit | stdin NDJSON | event/message/content 形 | 改字段 ⇒ 红 |
| T49-7 | unit | result SUCCESS 解析 | text/usage/conversationId | 改键名 ⇒ 红 |
| T49-8 | unit | result ERROR + exit 0 | PROCESS_ERROR + error 文本 | 以 exit 判成功 ⇒ 红 |
| T49-9 | unit | 无 result | PROTOCOL_ERROR + 尾部 | 静默成功 ⇒ 红 |
| T49-10 | unit | 墙钟超时 | kill + TIMEOUT + 最后事件 | 去掉墙钟 ⇒ 红 |
| T49-11 | unit | 空闲超时 | 活动后静默触发 | 去掉 idle ⇒ 红 |
| T49-12 | unit | abort | kill + ABORTED | 忽略 signal ⇒ 红 |
| T49-13 | unit | 并发上限 | 超限 fail-fast | 去掉计数 ⇒ 红 |
| T49-14 | unit | 改动检查 git/fs | changed/scope/denied 三层 | 去掉 diff ⇒ 红 |
| T49-15 | unit | strictReadOnly | 失败且无副作用 | 关 strict 仍失败 ⇒ 红 |
| T49-16 | unit | 缓存模型校验 | 命中且非法 ⇒ MODEL_INVALID、零 spawn | 去掉校验 ⇒ 红 |
| T49-17 | unit | 模型列表解析 + 缓存 | id/name、TTL、失败面 | 解析错 ⇒ 红 |
| T49-18 | integration | advisor 只读成功 | 返回评审文本、无令牌/prior | 用写模式 ⇒ 红 |
| T49-19 | integration | advisor 失败 | 不签令牌、不推进轮次 | 失败后 finalize ⇒ 红 |
| T49-20 | integration | consult 行 | 子会话结算 + digest 形状 | 标签错 ⇒ 红 |
| T49-21 | integration | escalate 成功/失败 | 合并/不合并 touched | 失败合并 ⇒ 红 |
| T49-22 | integration | eng_coder 分支 | checkMode=subagent、交付簿记一次 | 缺簿记 ⇒ 红 |
| T49-23 | integration | 默认零变化 | 未配 antigravity 时既有测试全绿 | 改默认路由 ⇒ 红 |
| T49-24 | integration | 配置面 | 白名单/合并/PUT 校验/设置页镜像/agentsMdPolicy | 漏键 ⇒ 红 |
| T49-25 | unit | agentsMdPolicy 默认 disable | disable 不自动读；respect 可读 | 改默认 ⇒ 红 |
| T49-26 | unit | 干净根/链接生命周期 | 创建、清理顺序、目标不被删、干净根内无项目副本（仅链接） | 反序删除 ⇒ 红；出现副本 ⇒ 红 |
| T49-27 | integration | disable 下 advisor includeProjectGuide | 显式注入仍生效，不靠自动读 | 关掉注入 ⇒ 红 |
| T49-28 | integration | antigravity 失败不触发智能回落 | 返回失败、codex 回落计数不变 | 打开回落 ⇒ 红 |

**t-16…t-38 补登记的后续锚（矩阵只列到 T49-28；以下为后续批次新增/拆分的机检锚，权威计数以 `docs/test-lifecycle.md` §三 的实测格为准）**：

- **拆分**：T49-14a…g · T49-15a…f · T49-17a…e · T49-21a/b/c · T49-22a…d · T49-24a…f · T49-26a…f（含 b1/b2/b3）
- **T49-29** 代理 env 逐键一致（`ALL_PROXY`/大小写代理键同 URL；任务 / 模型发现 / 版本探测三条路径）· **T49-30** 诊断尾部配额（长 stderr + 墙钟超时下最后一条 CLI 输出与 `timeoutMs=` 存活）· **T49-31** exe 解析（`.exe` + basename 双重判定）· **T49-32** 版本探测失败 ⇒ 零任务 spawn（含注入计时器形态）
- **T49-33** 简写标签（字符串 runner 与对象等价）· **T49-34** codex 线程槽（antigravity 行不覆盖 followup 线程）· **T49-35** budgetCap（同步墙钟取 cap）· **T49-36** idle 值域（只接受 0 或 15000..3600000，与共享常量同源）
- **T49-37** `NO_OUTPUT`（SUCCESS + 空白 response + 无 text_delta）· **T49-38** `CLEANUP_FAILED`（保住已结算失败码 / 诊断有界 / 无 pid 不写残留）· **T49-39** 预检计时器注入（`--version` 5s 与 `agy models` 15s 走 `deps.setTimeout`）· **T49-40** wiring 抛错兜底（先 dispose 再 killTree、`phase=running(wiring)`、`tree kill failed` 可见）
- **T49-41** 行缓冲有界（无换行超长行丢弃不 OOM）· **T49-42** stdin 异步 `error`（EPIPE）兜底监听 · **T49-43** 预检入口 abort（零子进程、不占并发槽）· **T49-44** 缓存键归一（同一 exe 的不同写法共享模型/版本缓存）
- **T49-45** 无条目可清时不解析清扫面 · **T49-46** `deps.snapshotFs` 非对象 fail-closed · **T49-47** 模型缓存 TTL 走注入时钟

**登记同步（实施必做）**：新增 `test/antigravity-runner.test.mjs` 的顶层用例数要同步 `docs/test-lifecycle.md` §三 + `test/guard-e.test.mjs` 的 T-E19 清单；计数以实测为准（既有 T-LC1/T-LC2/T-LC4 会红）。

---

## §11 防偏离对照

| 不变量 | 机检锁定 | 变异自证 |
|---|---|---|
| 默认零变化 | 既有 codex/dsh 测试全绿；新增键不在必填面 | 改默认 kind ⇒ T49-23 红 |
| 无代理不启动 | T49-3：spawn 计数 0 | 去掉预检 ⇒ 红 |
| 只读是结构性的 | T49-5/T49-18：只读 argv 必含 `--mode plan` | 删 mode ⇒ 红 |
| 失败不判成成功 | T49-8：exit 0 + ERROR ⇒ 失败 | 以 exit 判 ⇒ 红 |
| 失败不污染状态 | T49-19/T49-21/T49-22 | 失败后 finalize/合并 ⇒ 红 |
| 改动检查不误杀 | T49-14：默认 changed 只告警 | 改成失败 ⇒ 红 |
| 标签不硬编码 | T49-20：antigravity 行显示 antigravity 标签 | 硬编码 codex-cli ⇒ 红 |
| 不自动回落 | T49-28：antigravity 失败不触发 codex 回落 | 触发了 ⇒ 红 |
| 默认不读项目规则 | T49-25：disable 下无自动读；respect 下可读 | 改默认 ⇒ 红 |

---

## §12 受影响文件

| 档 | 改动 |
|---|---|
| `lib/antigravity-adapter.mjs`（新） | globals/runner 校验/预检/argv/stdin/stream 解析/envelope/并发/模型发现/agentsMdPolicy 干净根+链接 |
| `lib/proxy-probe.mjs`（新） | URL 解析 + TCP 探活 + 掩码 |
| `lib/workspace-fingerprint.mjs`（新） | git/fs 快照 + diff + scope |
| `lib/child-process.mjs`（新） | 从 codex-adapter 抽 `resolveExecutableFile`/`killTree` |
| `lib/codex-adapter.mjs` | 扩 `CODEX_RUNNER_KINDS` 与行字段校验；import 共享 helper 并重新导出 |
| `lib/advisor.mjs` | 路由分支、执行分支、标签、改动检查告警、禁回落 |
| `lib/consult.mjs` | 子会话分支、标签、告警、失败结算 |
| `lib/escalate.mjs` | 行选择、写分支、标签、失败不合并 |
| `lib/eng.mjs` | `engCoderRunner=antigravity-cli` 分支、checkMode、预算/后台/簿记 |
| `lib/config-store.mjs` | `antigravityCli` 合并 |
| `lib/index.mjs` | 白名单/校验/GET-PUT/`/antigravity/models`/工具描述 |
| `lib/client.js` | 设置页 Antigravity 节（proxyUrl 可编辑）+ 校验镜像 |
| `test/antigravity-runner.test.mjs`（新） | T49-1…T49-17、T49-25…T49-28 及集成腿 |
| `test/codex-runner.test.mjs` | runner kind 闭集与字段校验新腿；AC-6/A4 静态锁 2→3（antigravity 写分支合法透传） |
| `test/config-api.test.mjs` | 配置白名单/合并/PUT；T49-24 主腿在 `test/antigravity-runner.test.mjs`（本档只做 topAllowed 22→23 计数锁） |
| `test/death-provenance.test.mjs` | T-AP7：escalate `.abort(` 写点 5→6（antigravity 写分支） |
| `test/dsh017-compat.test.mjs` | D-42b / D-46-static：jobs.start 7→8（antigravity 派发点） |
| `test/platform-surface.test.mjs` | #2/#3 派生锁 7→8 |
| `test/job-persistence.test.mjs` | A27-8 cwdHint 派发点 7→8 |
| `test/guard-e.test.mjs` | T-E17/T-E18 CRLF 归一化；T-E19 注册计数 8 |
| `test/path-kind.test.mjs` | T-PK8 CRLF 归一化 |
| `test/tasks.test.mjs` | T-9h 设置页夹具 hook 槽 7/11 |
| `lib/contract-baseline.mjs` | ps2/ps3 派生锁 7→8 |
| `cordis.patch.yml` | 预设白名单散文面补 `antigravityCli` |
| `test/stage-gate.test.mjs` | T-SG4 子进程执行面基线随设计更新（agy / git / child-process 迁移） |
| `package.json` | 版本号同步（发版时） |
| `test/scope-alignment.test.mjs`（b17） | 新文件/新 spawn 面纳入 b17 计数（批 40 先例） |
| `docs/2026-12-04-antigravity-runner-design.md` | 本档 |
| `docs/README.md` / `docs/test-lifecycle.md` / `test/guard-e.test.mjs` | 登记与计数同步 |
| `README.md` | runner 闭集 / 配置示例 / `codexCli` 节补 antigravity 口径（与实现同批） |
| `CHANGELOG.md` | 发版时同步（本批设计不预写状态句） |

---

## §13 验收标准（AC）

- **AC-1**：未配置 `antigravityCli` 时，既有全量测试全绿；配置合并结果与改动前逐字节同（除新节）。机检：T49-23 + 既有配置测试。
- **AC-2**：代理不可达 ⇒ envelope.code=`PROXY_UNREACHABLE`，**任务子进程** spawn 0 次（版本探测在代理门之后）。机检：T49-3。
- **AC-3**：只读机制 argv 必含 `--mode plan`；写机制不含 `--mode plan`。机检：T49-5。
- **AC-4**：任务文本经 stdin NDJSON 传送；超长任务（>32K）可完成且 argv 不含任务正文。机检：T49-6 + 长文本夹具。
- **AC-5**：`status:SUCCESS` ⇒ ok；`status:ERROR`（即使 exit 0）⇒ 失败。机检：T49-7/T49-8。
- **AC-6**：超时/空闲/abort 均杀进程树并给出对应 code 与诊断。机检：T49-10…T49-12。
- **AC-7**：只读机制失败不签令牌、不写 prior、不推进轮次、不合并改动。机检：T49-19/T49-21/T49-22。
- **AC-8**：改动检查默认只告警；`strictReadOnly` 才失败。机检：T49-14/T49-15。
- **AC-9**：配置页可编辑 `proxyUrl` 等字段；非法值被前后端一致拒绝。机检：T49-24。**（部分达成：后端已一致拒绝；设置页 `proxyUrl` 镜像校验为 `R-49-14` 登记的后续项，前端同源待下一批。）**
- **AC-10**：模型列表动态取、缓存 5 分钟、失败不影响其他 runner。机检：T49-17。
- **AC-11**：并发超限 fail-fast，不排队。机检：T49-13。
- **AC-12**：失败/交付文案显示 antigravity 标签，不冒充 codex。机检：T49-20。
- **AC-13**：antigravity 失败不自动回落 dsh/codex。机检：T49-28。
- **AC-14**：新增测试档登记同步，T-LC 系列全绿。
- **AC-15**：`agentsMdPolicy` 默认 `disable`：disable 下 CLI 不自动读项目规则（T49-25），respect 下可读；advisor 的 includeProjectGuide 显式注入不受影响（T49-27）。
- **AC-16**：disable 模式**零拷贝**：干净根内只有 `repo` 链接、无项目文件副本；每次运行退出后清理干净根，崩溃残留由启动清扫回收（T49-26）。

---

## §14 登记面与风险

| 编号 | 内容 | 处理 |
|---|---|---|
| **R-49-1** | `AGENTS.md`/`CLAUDE.md` 会被自动读 | 实测（E14）；已改为 `agentsMdPolicy` 默认 `disable`（D12） |
| **R-49-2** | `agy usage` 太慢（5.4s） | 不进预检；v1 不做登录/额度预检 |
| **R-49-3** | 写模式 bash/测试 | 已实测可跑（E13） |
| **R-49-4** | `engCoderRunner` 键落点 | 沿用 `codexCli.engCoderRunner`，值集加 `antigravity-cli`（D11） |
| **R-49-5** | 改动检查归因限制 | 默认告警；`strictReadOnly` 才失败 |
| **R-49-6** | `codex-adapter` 名字与通用 runner 值面不符 | 本批不动名，登记为命名债；后续独立批改名 |
| **R-49-7** | 宿主崩溃可能留孤儿子进程 | 与 codex 同款风险；不新增持久状态；不自动重派 |
| **R-49-8** | `AGENTS.md` 规则优先于用户指令 | 实测（E17）；已由 D12 的 disable（干净根+链接）规避 |
| **R-49-9** | CLI 版本漂移（stream-json 字段） | `--version` 下限 1.5；解析失败报 PROTOCOL_ERROR 并带原始行 |
| **R-49-10** | 干净根祖先目录也可能有规则文件（如用户主目录） | 实测干净根下未加载主目录规则（UNKNOWN）；不同版本可能变化，预检可扫描祖先并告警 |
| **R-49-11** | 干净根/链接残留与误删风险 | 清理顺序固定：先删链接再删目录；崩溃残留由启动清扫处理；绝不递归删链接目标；干净根无项目副本，磁盘风险仅来自代理在根内写的草稿 |
| **R-49-12**（**`repo/` 前缀归一仅 disable 模式**：respect 下项目真有 `repo/` 子目录时不得改写） | disable 下路径多一层 `repo/` | 提示语统一用 `repo/`；写机制的 touched files 由宿主按真实项目根归一——单点 helper `normalizeAntigravityRepoPath` 覆盖 `repo/` · `./repo/` · `repo\` · 前导 `./` 与（disable 下）项目根内的绝对路径；respect 模式不做绝对路径换算 |
| **R-49-13** | shim-only 发行版（只有 .cmd、无 agy.exe） | 明确 fail-closed：RUNNER_UNAVAILABLE + 指引配绝对路径；不解析 shim（E19 本机有 exe） |
| **R-49-14** | 设置页 `proxyUrl` 镜像仍是前缀校验 | 后端/运行时已用 `parseProxyUrl`；UI 同源为后续项（见 §4.10） |

---

## §15 实施顺序（stages）

1. **S1 地基**：`child-process.mjs` 抽取（codex 重新导出）· `proxy-probe.mjs` · `antigravity-adapter.mjs` 预检/argv/stdin/解析/envelope/并发/`agentsMdPolicy` 干净根+链接 · T49-1…T49-17、T49-25…T49-28。
2. **S2 只读机制**：advisor 路由与执行分支 · consult 子会话分支 · `workspace-fingerprint.mjs` + 改动检查 · T49-14/T49-15/T49-18/T49-19/T49-20。
3. **S3 写机制**：escalate 分支 · eng_coder 分支（checkMode/预算/后台/簿记）· T49-21/T49-22。
4. **S4 配置与 UI**：config-store/index/client · `/antigravity/models` · T49-24。
5. **S5 收口**：docs 登记 · test-lifecycle/T-E19 计数 · CHANGELOG/README · 全量回归。

每阶段失败两次即停，报告现场（沿用 eng_coder 既有纪律）。

---

## §16 与既有文档的关系

- 需求：[2026-12-04-antigravity-runner-requirements.md](2026-12-04-antigravity-runner-requirements.md)。
- codex runner 先例：[2026-09-03-codex-runner-research.md](2026-09-03-codex-runner-research.md)、[2026-10-14-codex-app-server-design.md](2026-10-14-codex-app-server-design.md)。
- 失败面：[2026-11-07-failure-diagnostics-requirements.md](2026-11-07-failure-diagnostics-requirements.md)、[2026-11-07-failure-diagnostics-design.md](2026-11-07-failure-diagnostics-design.md)。
- 代理：[2026-10-18-codex-system-proxy-design.md](2026-10-18-codex-system-proxy-design.md)（antigravity 为硬前置，不沿用 inherit/none）。
- 配置面/设置页：[2026-09-15-config-surface-design.md](2026-09-15-config-surface-design.md)、[2026-09-02-settings-ui-design.md](2026-09-02-settings-ui-design.md)。
- 测试台账：[test-lifecycle.md](test-lifecycle.md)。
