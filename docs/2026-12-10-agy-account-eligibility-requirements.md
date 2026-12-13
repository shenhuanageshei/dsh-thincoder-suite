# 需求：agy 失败面区分（账号验证 / 代理 / 其他）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-10
- **状态**：待评审
- **批次**：批 59

## §一 总体目标

agy 失败时插件要能**说清是哪一类失败**，并把**用户能直接点开的修复入口**（Google 验证链接）抄进诊断 —— 而不是笼统「PROCESS_ERROR」。

## §二 背景（2026-12-10 真机）

| # | 事实 | 来源 |
|---|---|---|
| 1 | agy 报 `Verify your account to continue.`，插件回执是 `review failed (antigravity-cli PROCESS_ERROR)` | 真机 job 输出 |
| 2 | 真实原因是 Cloud Code API **403 `VALIDATION_REQUIRED`**，且响应里带 `validation_url`（Google 验证链接） | `agy --log-file` 日志第 81-96 行 |
| 3 | 该 403 与代理**无关**：死端口代理 / 不设代理 / 正常代理 三种情况报**同一句** | 当次三态对照实测 |
| 4 | 插件当前把这类失败统一成 `PROCESS_ERROR`，文案还写「常见：模型、鉴权、网络」 | `lib/antigravity-adapter.mjs:344` |
| 5 | 错误码表里**没有**「账号需验证」这一类 | `lib/antigravity-adapter.mjs:95-109` |

## §三 功能用户故事

| # | 用户故事 | 验收判据 |
|---|---|---|
| **US-1** | 账号需验证时，我**一眼看出**是账号问题（不是代理、不是模型） | 信封 code = `ACCOUNT_VALIDATION_REQUIRED`，文案含「账号」二字且**不含**「代理不通」 |
| **US-2** | 我能**直接点开**验证链接去修 | 诊断里出现 `validation_url=https://accounts.google.com/...` |
| **US-3** | 代理不可达时仍报**原错误码**（不被账号分类吞掉） | 死端口 ⇒ 仍是 `PROXY_UNREACHABLE`，零子进程 |
| **US-4** | 其它 CLI 失败保持 `PROCESS_ERROR` | 乱码 stderr ⇒ `PROCESS_ERROR` |

## §四 非功能标准

| # | 标准 |
|---|---|
| **N-1** | 判定**纯本地**（对已捕获文本做分类），**不新增网络调用、不新增子进程** |
| **N-2** | 分类逻辑是**纯函数**，可用固定文本夹具测试（零真实 agy、零出网） |
| **N-3** | 日志文件属于临时资产：任务结束即删；失败也只保留**提取出的 URL**，不留全量日志 |
| **N-4** | 既有测试不得因此变红（`antigravity-*` 三档 + `agy-cleanup`） |

## §五 非目标

1. 不自动打开浏览器、不代用户完成验证（凭据面，人类专属）。
2. 不改 `PROXY_NOT_CONFIGURED` / `PROXY_UNREACHABLE` 的既有语义。
3. 不做「账号合格性预检」（那需要真实调用，违背 N-1）。

## §六 边界

- 无法从日志提取 URL（agy 未写日志 / 格式变了）⇒ 仍报 `ACCOUNT_VALIDATION_REQUIRED`，URL 段写「未能提取，请运行 `agy usage --log-file …` 自查」。
- 日志里有多个 `validation_url` ⇒ 取**最后一条**（最新一次失败）。
- 日志写入失败（磁盘满/权限）⇒ 不影响判定：退回纯 stderr 文本分类。