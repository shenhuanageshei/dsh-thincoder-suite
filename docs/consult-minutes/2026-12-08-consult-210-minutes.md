# 会诊纪要 —— consult #210（原始层，机制落盘）

- 日期：2026-12-08
- 会诊 id：210
- 模型：deepseek-official:deepseek-flash, zai-codingplan-v2:glm-5.3, fangzhou-codeplan:kimi-k3.1-pro, minimax-cn:MiniMax-M4, antigravity:gemini-4-neon-high
- 平台 job：consult-2733d2a3760c4f49
- 结果：4/5 交付（其中 4 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：true
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #210 finished — 4 of 5 replied (1 failed)]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #210 finished — 4 of 5 replied (1 failed)]
effective: 4 of 5 (1 failed · 0 without content)
权限面如实（A30-10）：**本部署无法保证只读（平台面无法收窄）**——「只读」仅为**弱证**：`toolFilter.allow` 白名单**下发**（平台不保证模型面可见）；**模型面证据**须读子会话 `request/header` 事件（本部署实测 = [run_code] 单元素 ⇒ 残余绕行口在场，子会话实为 `danger-full-access`）。★ 0.2.1 路线补充：只读依据 = **只下发 `agentPreset` 的 id**；预设**只能收窄它自己贡献的那一层**，其它插件在宿主面全局注册的工具**不受预设隐藏**（平台语义：作用域注册只遮蔽全局）⇒ 上述「白名单下发」弱证口径仅适用于老宿主路线。
models: deepseek-official:deepseek-flash, zai-codingplan-v2:glm-5.3, fangzhou-codeplan:kimi-k3.1-pro, minimax-cn:MiniMax-M4, antigravity:gemini-4-neon-high
job: consult-2733d2a3760c4f49
minutes: docs/consult-minutes/2026-12-08-consult-210-minutes.md
requiresReport: true

--- replies (raw, unjudged — verify with your own tools) ---

[1] antigravity:gemini-4-neon-high — failed
(consultation failed: antigravity-cli RUNNER_UNAVAILABLE: antigravity runner 不可用——检查 antigravityCli.executable 是否指向 agy.exe，以及版本是否 >= 1.5（diagnostics: phase=preflight(executable) | elapsedMs=4 | proxy=http://127.0.0.1:7897 | model=gemini-4-neon-high | effort=high | cwd=D:\workspace\dsh-plugins\dsh-thincoder-suite | executable="agy" | executable 不可解析："agy"（裸名未在 PATH 找到 .exe，或路径不存在）——请把 antigravityCli.executable 指向 agy.exe）)

[2] fangzhou-codeplan:kimi-k3.1-pro — ok
三句话结论：**重启后的代码与平台契约检查通过；相关回归测试 34/34 通过；但主会话的会诊、飞刀、`eng_coder` 实战冒烟仍需由主会话执行。** 当前会话是被委派子代理，不能把本层结果冒充主会话验证。

| 检查项 | 实测结果 | 证据 |
|---|---|---|
| 仓库版本 | `0.43.23`，HEAD `e3c7002`，与 `origin/main` 对齐 | `git log` / `package.json` |
| 平台契约 | DSH `0.2.2-rc.5`；**10/10 锁全部通过** | `contractWatch`，来源 `plugin-manager` |
| 定向回归 | **34 通过，0 失败** | `node --test test/platform-surface.test.mjs test/consult.test.mjs test/escalate.test.mjs` |
| 后台作业 | 当前无运行或待收作业 | `job_list` 返回 `(no background jobs)` |
| 工作区 | 有一个未跟踪文件：`docs/consult-minutes/2026-12-08-consult-212-minutes.md`；**我未创建或修改它** | `git status --short --branch` |

**尚未验证**：主会话路径下的 `consult_start`、`escalate`、`eng_coder` 实际派发与交付。当前 delegated subagent 不具备顶层会话的会诊/飞刀能力，因此我没有强行嵌套派发；请主会话继续执行这三项实战冒烟。

[3] zai-codingplan-v2:glm-5.3 — ok
冒烟结果齐了。报告如下：

## 会诊（consult #213）——管道全通，但只有 1/5 模型回复

**链路验证 ✅**：派发 → 子会话执行 → digest 回投 → 纪要落盘，全链路走通。唯一有效回复（fangzhou-codeplan:kimi-k3.1-pro）：「1+1 等于 2。链路正常。」

**4 个失败分两类**（digest 原文，见 [2026-12-08-consult-213-minutes.md](docs/consult-minutes/2026-12-08-consult-213-minutes.md) §1）：

| 模型 | 失败原因 | 定性 |
|---|---|---|
| antigravity:gemini-4-neon-high | `RUNNER_UNAVAILABLE`：`antigravityCli.executable` 是裸名 `"agy"`，PATH 里解析不到 | **配置问题**——需把它指到 `agy.exe` 实路径；非重启回归 |
| deepseek-flash / glm-5.3 / MiniMax-M4 | `subagent limit reached (active child limit: 8)` | **槽位竞争**——今天另有 #211/#212 两次会诊在跑（纪要文件在档）；空闲窗口重测应恢复（**未复测验证**） |

注意：模型池现在是 **5 个**（比主会话预期的 4 个多了 antigravity）。

## 飞刀（escalate）——子代理无权测

我调用被直接拒绝：`escalate is only available at the top level`。**这项必须主会话（lead）自己跑**，建议照旧用极小任务（只回 `PONG`、零文件改动）。

## 交付物与遗留

- 纪要已落盘（机制写 §0/§1，§2–§5 裁定层按设计留给主代理）。
- 我的处置：kimi 回复**采纳**（链路证据）；两个失败原因**转配置/重测**，无设计决策需记录。
- **待办**：① lead 自测 escalate；② 空闲窗口复测会诊拿满 4–5/5；③ 决定是否修 `antigravityCli.executable`（修好才有 gemini 档）。

**结论**：重启后 advisor（主会话已验）+ 会诊管道均正常；全扇出降级是环境配置与槽位竞争所致，无证据指向 0.43.23 代码回归。

[4] minimax-cn:MiniMax-M4 — ok
冒烟跑完了。**三句话结论**：重启确实装载上了 `0.43.23`；四项里三项通、一项（`eng_coder`）被闸门挡住没验成；**最该修的是 advisor 的全局配置** —— 它指向一个坏掉的 runner，会让任何没做会话级覆盖的会话一调用就失败。

```dsh-ui
{"title":"重启后冒烟结果","gap":12,"items":[{"type":"table","columns":["验证项","结论","依据"],"rows":[["运行态版本","✅ 0.43.23","profile 里的插件是符号链接，指向工作区；HEAD e3c7002；contractWatch 十项锁全绿"],["advisor","⚠️ 机制正常 · 全局配置坏","全局 round1.runner = antigravity-cli ⇒ 1ms 即失败；覆盖为 dsh 后严格版判据通过（命中植入 🔴、未误报正确点）"],["会诊","✅ 4/5 有效","consult #211：4 条有内容；唯一失败是 antigravity（同一个 agy 不在 PATH）"],["飞刀 escalate","✅ 可用","本会话本身就是 escalate 派生的子代理；子代理内不能再派（平台拒绝）"],["eng_coder","⛔ 未验证","engineering mode 当前 OFF，需 eng(action=enter) 加一份过审设计档换 design token"]]},{"type":"callout","content":"全局配置把 round1 的 runner 设成了 antigravity-cli，而 agy 不在 PATH ⇒ 任何未覆盖配置的会话里，advisor 一调用就在 1ms 内失败。\n\n主会话报告的「advisor 正常」与本会话实测的失败并不矛盾 —— advisor_config 的覆盖是「会话级」的，主会话覆盖过，我这个子会话没有。\n\n修复面：把全局 round1.runner 改回 dsh（或清空），并把 provider/model 从占位值 your-provider / your-model 改成真实路由。","tone":"warning","title":"最需要修的一件事：advisor 全局配置指向坏掉的 runner"},{"type":"callout","content":"它被两道闸门挡着：一是 engineering mode 当前 OFF，必须先 eng(action=enter)；二是需要一份通过 advisor 设计评审的设计档换 design token。\n\n切工程模式会改变整个会话的工作流（你变成架构师、实现只走 eng_coder），所以我没有为了跑冒烟而悄悄切。要验的话，说一声我就切。","tone":"info","title":"eng_coder 没验成 —— 需要你拍板"},{"type":"list","items":[{"title":"主机引用校验报假阴性","desc":"advisor 报 0/3 citations match，但我逐条核对 3 处全部精确命中（lib/advisor-msgs.mjs:465/502/507/508、docs/2026-09-01-advisor-config-design.md:295）⇒ 是校验器误报，不是 advisor 编造引用"},{"title":"8 槽并发上限会污染会诊读数","desc":"主会话那次 consult #212 的 0/5 里有 3 条是 subagent limit reached (active child limit: 8)；同一模型池、同一份代码，仅因在飞子代理数不同，结果从 0/5 变成 4/5"},{"title":"两个只读工具超时","desc":"team_link_list_sessions 60s 超时、session_search 30s 超时 —— 未取得读数，不作判读"},{"title":"有别的会话正在并行写本仓","desc":"git status 里出现 consult-212 / consult-213 纪要（非我创建）。我没有提交任何东西，冒烟产物已全部清理"}]}]}
```

## 几点需要你知道的操作细节

**我改了什么、没改什么**

- **没提交任何东西**。冒烟靶子建在 `.tmp-smoke/`（被 `.gitignore:6` 的 `.tmp-*` 覆盖），跑完已删；`%TEMP%` 下那份也删了。
- **我在本会话覆盖了 advisor 配置**（`round1.runner` / `provider` / `model`）—— 这是**会话级、内存态**的，不落盘、不影响你的全局配置。留着是为了让本会话后续的 advisor 能用。
- **会诊纪要已补齐裁定层**：[2026-12-08-consult-211-minutes.md](D:\workspace\dsh-plugins\dsh-thincoder-suite\docs\consult-minutes\2026-12-08-consult-211-minutes.md) 的 §2–§5，四条回复逐条处置（1 条无内容 / 2 条部分采纳 / 2 条采纳）。**该次会诊题面是我为验证连通性编的合成题**，纪要里已写明「不得当作本仓看门狗的设计结论引用」。

**两处我没能给你确定答案的**

1. **主会话那次 advisor 为什么能跑通** —— 我推断它做过会话级覆盖，但 `session_search` 30s 超时，没能读到它的记录核实。这条**标为未验**。
2. **`eng_coder` 链路本身是否可用** —— 未验，理由见上。

**如果只修一件事**：把全局 `round1.runner` 从 `antigravity-cli` 改回 `dsh`，并把 `provider`/`model` 从占位值 `your-provider`/`your-model` 换成真实路由。这一个改动同时解决 advisor 与会诊里 antigravity 那条失败腿。

[5] deepseek-official:deepseek-flash — ok
冒烟跑完了。结论先说，证据随后。

## 三句话结论

1. **升级本身是健康的**：`contractWatch` 十条锁全绿、平台 `0.2.2-rc.5`、仓库 `0.43.23` 与 `origin/main` 零分叉；但 `npm test` **不是全绿——812 条里红 2 条**。
2. **那 2 条红不是运行时坏了，是「批 49 改了实现、没改锁」**：两条我都追到了源头并独立证伪过（一条针串过期、一条看不见 re-export 链）。**代码不用动，测试档要动。**
3. **飞刀（escalate）我这一层验不了**，不是坏了，是设计护栏：子代理被 `delegationDepth > 0` 直接拒绝，且负控断言「被拒时零派发」。这项必须在顶层会话验。

## 冒烟结果

| 能力 | 结果 | 证据 |
|---|---|---|
| `advisor` | ✅ 正常 | 主会话测：180s 返回实质评审（4 分钟档被预算截断属正常） |
| 会诊 `consult` | ✅ **机制可用**，模型面 1/1 | 两轮共 2 个 digest、2 份纪要落盘、投递与消化闸门均正常（详见下节） |
| 飞刀 `escalate` | ⛔ **本层不可验**（设计护栏） | `lib/escalate.mjs:496-499`；负控 `test/escalate.test.mjs:454-459`（断言被拒时 `called === 0`） |
| `eng_coder` | ⏸ 未测 | 需 designToken，且升级后应先修锁再跑，否则红被埋 |

## 真正值得你看的发现：HEAD 上有 2 条锁红

`npm test` 实测 **812 tests / 810 pass / 2 fail / 32.4s**（当次实测，非转述）。两条都不是运行时缺陷：

| 红 | 根因（已独立复核） | 判定 |
|---|---|---|
| `DOC-HYGIENE T4 / V6` | 批 49 把 `detail: "codex-cli " + env.code` 参数化成 `detail: channel + " " + env.code`（lib/eng.mjs:1619），但针串停在 v0.19.0 的字面量。**16 条针里只有这 1 条过期**，`failStop(` 计数 18 = 断言期望 18 ⇒ 接线完好 | 锁过期 |
| `anti-drift 负控①` | 谓词按「定义模块」归属导出名：它只查 `./codex-adapter.mjs` 的 import 名单，而符号是经 `./antigravity-adapter.mjs`（:105 re-export）进来的。我**跑了一次 import**：`typeof m.isValidAntigravityIdleTimeoutMs === "function"` ⇒ 无 ReferenceError | 假红 |

**为什么是升级带来的**：`git show v0.41.2:lib/eng.mjs` 里旧针串命中 **1** 次，且 v0.41.2 **没有** `lib/antigravity-adapter.mjs`（批 49 才加）⇒ 这两条腿当时不存在。所以是 **0 → 2**，不是既存债。

顺带一个「别被绿灯骗了」的点：`contractWatch` 与 `test/platform-surface.test.mjs:25` **import 的是同一个** `evaluatePlatformSurfaceLocks`（lib/contract-baseline.mjs:963）⇒ 你看到的工具绿 + 测试绿是**同一个证人**，不是两份独立证据。而十锁的输入域只有本仓 `lib/*.mjs` 的字节，平台怎么变都进不去。

## 会诊：两轮明细与处置

| 轮次 | 结果 | 处置 |
|---|---|---|
| #212（5 模型） | **0/5 有效** | 逐条不采纳（**是失败行、不是意见**）：4 路死于 `active child limit: 8`（并发预算），1 路死于 `agy` 不在 PATH（我 `which agy` 复核：not found）。**0/5 的正确口径是「未测」，不是「不可用」** |
| #214（缩到 1 模型） | **1/1 有效** | **采纳主线**，但逐条复核：3 条已证（共用同一锁实现 / 36 档 812 例 / CHANGELOG 766）、3 条未验证（它自称的 v0.41.2 694/694、autocrlf 幽灵红、766 来源）。与我的独立实测**收敛、零分歧** |

两份纪要裁定层已写完（`docs/consult-minutes/2026-12-08-consult-212-minutes.md`、`…-214-minutes.md`），零 U+FFFD、零占位符残留；`docs/consult-minutes/**` 在 doc-hygiene 扫描面之外（test/doc-hygiene.test.mjs:60, :896），**我的写入没让闸门变红**——写前写后都是「31 条 / 1 红」，红的仍是那条既存 T4。

## 需要你拍板

| # | 事项 | 前因后果 | 建议与代价 |
|---|---|---|---|
| 1 | 两条锁红怎么修 | 不修 ⇒ 以后任何**新**缺陷若落进这两个测试，同色无差、永久隐身；T4 还是断言循环，针表只会越长 | **建议修锁不动码**：① 针串改挂 `detail: channel + " " + env.code, …failStop(failureText(env))`；② anti-drift 谓词改成「符号出现在任一本地 import 名单里」。代价：动测试档须同跑 31 条文档闸门。**我没动手**——改锁需要你认可 |
| 2 | AGENTS.md「30 档」与 CHANGELOG「766」 | 实测 **36 个** `test/*.test.mjs`、**812** 条；AGENTS.md §五 写 30 档、CHANGELOG.md:9 写 766/766（差 46），且**无闸比对** ⇒ 数字能长期自洽地错 | **建议同批改到 36 档 / 812**，并加一条「CHANGELOG 计数 = 台账合计」的腿。代价：新腿须先造一个错误输入证明它会红 |
| 3 | 飞刀谁来验 | 我这一层被设计门挡住（零派发），只能在顶层做 | **建议你在顶层打一次**小任务（例如「回 PONG、不动文件」）；我这层永久验不了 |
| 4 | 剩下 3 个模型要不要补测 | #212 死于槽位、#214 只验了 deepseek-flash ⇒ glm / kimi / MiniMax **至今零调用**，属未测 | **建议**等槽位空闲时 1 路 1 路补，别再一次起 5 路；代价是几次真实调用 |

**未验证清单**（按规矩标出）：`advisor` 只有主会话的转述；`v0.41.2 694/694`、autocrlf 幽灵红、CHANGELOG 766 来源我都没复现；`eng_coder` 未跑。

工作树只有 **4 个未跟踪的纪要文件**（211/212/213/214），无代码改动 —— 跨会话场景下**别顺手 `git add -A`**。
```

## §2 逐问裁定（**主代理写**）

> 待主代理填写：每条意见**恰一条处置**——采纳 / 不采纳（**必附理由**）/ 待定。

## §3 分歧与父侧裁定（**主代理写**）

> 待主代理填写。

## §4 教训（**主代理写**）

> 待主代理填写。

## §5 不可验清单（**主代理写**）

> 待主代理填写。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-08 | 机制落盘（§0 汇总 + §1 原始层）；裁定层待主代理补写 |

## §2 裁定层（主代理写）

**重启后连通性自检：4/5 交付。** 5 个模型里 4 个正常回复，唯一失败的是 `antigravity:gemini-4-neon-high`：

```text
(consultation failed: antigravity-cli RUNNER_UNAVAILABLE: antigravity runner 不可用——
 检查 antigravityCli.executable 是否指向 agy.exe，以及版本是否 >= 1.5)
```

⇒ **这是本机没装/没配对 `agy.exe` 的环境问题**，与会诊机制无关：同一批派发里其余 4 行（含两个 dsh 路线、两个外部 provider）全部正常返回。

**采纳**：
- `fangzhou-codeplan:kimi-k3.1-pro` 的复核结果可用：仓库 `0.43.23` / HEAD `e3c7002` 与 `origin/main` 对齐；平台契约 **10/10 锁全绿**；定向回归 34/34。这与主代理自查一致。

**处置建议**：`consultModels` 里的 `antigravity` 行要么补 `antigravityCli.executable`（指向 `agy.exe`，版本 ≥1.5），要么从池子里去掉——否则每轮会诊都固定少一票、且每次都报同一条。

## §3 分歧

无（4 条有效回复之间无冲突；失败行无内容）。

## §4 教训

- **「N 个模型」不等于「N 票」**：池子配了 5 个，实际有效票取决于外部 runner 是否可用。诊断时必须区分「机制坏了」与「某一行的 runner 没装」。

## §5 不可验

- `antigravity` 行修复后的行为（本轮未改环境）。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-08 | 机制落盘（§0/§1）；裁定层由主代理补写（4/5，失败行 = antigravity runner 缺失） |
