# 验收清单：DSH 重启后逐项核对（批 62–65 收口）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-13 · **对应批次**：批 62（设计）· 63（适配实现）· 64（只读两层）· 65（SQLite 证据面叶子模块）
- **用途**：重启 DSH 之后**照着跑一遍**就能判定这几批到底生效没有。**不需要读设计档**。
- **前置**：用户已重启 DSH（插件改动要重启才加载；代理不得自行重启）。

## §一 装配面（先看这一节，30 秒）

| # | 检查 | 命令 / 观察点 | 通过判据 |
|---|---|---|---|
| 1 | 插件装配了 | 启动日志里搜 `[thincoder-suite] active:` | 出现该行，且括号里有 `/advisor/eng/eng_coder` 与 `consult` |
| 2 | 没被平台拦下 | 启动日志里搜 `skipping profile bundle` 与 `disabling profile plugin` | **零命中**（命中 thincoder 那行 = peer 闸门仍拒载） |
| 3 | 版本与锁 | 调用只读工具 `contractWatch` | `platformVersion` 为实际运行版本；十条锁逐条 `ok:true` |
| 4 | 版本哨兵 | 搜 `平台版本哨兵` | 与本版验证基线一致 ⇒ **无该行**；不一致 ⇒ 恰一条（且指向 `contractWatch`） |

## §二 派发面（三条路各派一次；批 63 的 AC-3 / US-2）

| # | 检查 | 怎么触发 | 通过判据 |
|---|---|---|---|
| 5 | 会诊派发得出去 | 发起一次会诊（模型池已配 5 家） | 返回里带子会话 id；**不出现**「宿主子代理契约断层」。**注意**：0.2.2-rc.5 上 `spawn` 仍是老形状（`prepareContinuable`），所以这条验的是「没被改坏」，不是「新形状已生效」 |
| 6 | eng_coder 派发得出去 | 任一批次派一次 | 同上 |
| 7 | 飞刀派发得出去 | 派一次 escalate | 同上 |

## §三 只读面（批 64 的核心，也是唯一还没被证明过的一环）

| # | 检查 | 怎么取读数 | 通过判据 |
|---|---|---|---|
| 8 | 收窄是否真的下发 | 会诊派发后看 digest / 派发回复里的只读声明段 | 出现「已收窄」或「未收窄 + 原因」二者之一；**不许**静默 |
| 9 | **模型面是否真的被收窄**（AC-6） | 读子会话落盘日志的 `request/header` 事件（通道：`$DSH_HOME/sessions/<slug>/<childId>/session.v4.jsonl.zstd`） | 工具面 **⊆ 允许面**（不含 bash/pwsh/write/edit/str_replace_editor/subagent/workflow/ralph）**且 ⊇ 预期读侧核心**（read/glob/grep 一类）；**只测单向不够**——过收窄也是失败 |
| 10 | 沙箱只读是否生效（AC-7） | 派发后回读 `sandboxPolicy.overrideOf(childSession)` | 等于 `read-only`；若不等，digest 的如实声明段必须写出降级原因 |
| 11 | 免责声明是否被正确改写 | 看 `CONSULT_READONLY_DISCLAIMER` 在 digest 里的文本 | **只有**第 9 项拿到读数才允许改写；否则必须仍写「本部署无法保证只读」+ 追加「收窄已下发但模型面未验」 |

> **为什么第 9 项是重点**：这是唯一「代码落地了但还没被真机证明」的环节。`ctx.tools.restrict` 挂在 preset scope 上、PTC 的 SDK 由收窄后的集合生成——这条链条在源码层成立，但**没有任何一次真机读数**背书。**如果第 9 项失败**：不是致命（退回单层），但必须在设计档 §八 AC-6 记「未通过」，并且**不许**再对外宣称只读。

## §四 发版前（AC-9 与发布门）

| # | 检查 | 命令 | 通过判据 |
|---|---|---|---|
| 12 | **全量测试**（本轮被用户明令禁止跑，登记为发版前待办） | `npm test` | 全绿；读数回填 CHANGELOG 的死区计数行（**放死区**，别放首节） |
| 13 | 发布门 | `npm run release:check` | 七闸全过（G3 计数行两态定位已修，死区态不再恒红） |
| 14 | 兼容性矩阵与实现一致 | 读 `docs/compatibility-matrix.md` 的表头行 | 有「v0.43.39（待发 · 批 63）」行，peer 写 `>=0.2.1-rc.2 <0.4.0` |

## §五 单条失败时怎么定位（按症状）

| 症状 | 最可能的原因 | 下一步 |
|---|---|---|
| 启动日志零 `active` 行 + `disabling profile plugin` | peer 闸门仍判不满足 | 跑 `node -e` 用 semver 核实际平台版本是否落在 `>=0.2.1-rc.2 <0.4.0` |
| 三条派发全报「宿主子代理契约断层」 | provider 形状判据没匹配上 | 打印 `provider` 的键集合，看是 `start` / `prepareContinuable` / `continuable` 哪一种 |
| 会诊能跑但没有只读声明段 | 只读预设未注册或已 broken | 查 `agentPresets.list()` 里有没有 `thincoder-consult-ro` |
| 第 9 项收窄为 0（空集） | 名单取交集过窄 / 逐名调用 | 核对是否**单次** `restrict({deny})`、名单是否走了运行时现算 |
| `release:check` 的 G3 红 | 计数行不在死区也不在首节 | 把【计数行】移到 `# Changelog` 与首个 `## [` 之间 |
