# 会诊纪要 —— consult #216（原始层，机制落盘）

- 日期：2026-12-08
- 会诊 id：216
- 模型：antigravity:gemini-4-neon-high
- 平台 job：consult-f4be7f2a836c4a92
- 结果：0/1 交付（其中 0 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：true
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #216 finished — 0 of 1 replied (1 failed)]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #216 finished — 0 of 1 replied (1 failed)]
effective: 0 of 1 (1 failed · 0 without content)
权限面如实（A30-10）：**本部署无法保证只读（平台面无法收窄）**——「只读」仅为**弱证**：`toolFilter.allow` 白名单**下发**（平台不保证模型面可见）；**模型面证据**须读子会话 `request/header` 事件（本部署实测 = [run_code] 单元素 ⇒ 残余绕行口在场，子会话实为 `danger-full-access`）。★ 0.2.1 路线补充：只读依据 = **只下发 `agentPreset` 的 id**；预设**只能收窄它自己贡献的那一层**，其它插件在宿主面全局注册的工具**不受预设隐藏**（平台语义：作用域注册只遮蔽全局）⇒ 上述「白名单下发」弱证口径仅适用于老宿主路线。
models: antigravity:gemini-4-neon-high
runner config warnings: 1
  · runner(kind=antigravity-cli) 忽略 codex 专属字段: executable（本 runner 只消费 model/effort/timeoutMs/idleTimeoutMs）
job: consult-f4be7f2a836c4a92
minutes: docs/consult-minutes/2026-12-08-consult-216-minutes.md
requiresReport: true

--- replies (raw, unjudged — verify with your own tools) ---

[1] antigravity:gemini-4-neon-high — failed
(consultation failed: antigravity-cli RUNNER_UNAVAILABLE: antigravity runner 不可用——检查 antigravityCli.executable 是否指向 agy.exe，以及版本是否 >= 1.5（diagnostics: phase=preflight(executable) | elapsedMs=2 | proxy=http://127.0.0.1:7897 | model=gemini-4-neon-high | effort=high | cwd=D:\workspace\dsh-plugins\dsh-thincoder-suite | executable="agy" | executable 不可解析："agy"（裸名未在 PATH 找到 .exe，或路径不存在）——请把 antigravityCli.executable 指向 agy.exe）)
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

## §2 裁定层（主代理写 · 第二次实验：行级 executable 同样未生效）

**结论：本次会诊 0/1 交付，失败原因为 `antigravity-cli RUNNER_UNAVAILABLE`。**

诊断读数：`phase=preflight(executable) | elapsedMs=2 | executable="agy"` —— 即**仍按默认裸名解析**，
而本机 `agy` 只以 `.cmd` 包装脚本存在于 PATH，插件只认 `.exe`。

实验记录：
1. 全局 `antigravityCli.executable` 指向 `D:/SoftWare/antigravity-cli/bin/agy.exe` ⇒ **consult 未读到**（advisor 同一配置读到了）。
2. 把 `executable` 直接写进会诊那一行的 `runner` ⇒ **仍未生效**，报同一个 `executable="agy"`。
⇒ consult 的 antigravity 路径读的是**启动期配置快照**，不随用户层配置更新；这与 advisor（每次调用重读 `effectiveGlobalConfig`）不同。

## §3 分歧

无（0 条有效回复）。

## §4 教训

- **同一份配置，两条消费路径不一致**：config.json 改了以后 advisor 立刻生效、consult 不生效 ⇒ 排查时必须**分别验证**，
  不能因为 A 路生效就推断 B 路也生效。
- 即便修好配置读取，consult 仍传 `--mode plan`，而 agy 1.5.25 的 plan 是**规划器**语义（实测返回「I have created the implementation plan…」而非任务结果）
  ⇒ 会诊拿到空输出。这是**第二道、独立的**障碍。

## §5 不可验

- 「配置读取修复后 consult 是否可用」：本轮未改代码，无法验证。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-08 | 机制落盘（§0/§1）；裁定层由主代理补写（配置读取失效 + plan 语义双重障碍） |
