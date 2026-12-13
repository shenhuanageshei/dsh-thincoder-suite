# 会诊纪要 —— consult #5（原始层，机制落盘）

- 日期：2026-12-13
- 会诊 id：5
- 模型：deepseek-official:deepseek-v4-pro
- 平台 job：consult-56371f2608f54b1a
- 结果：1/1 交付（其中 1 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：true
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #5 finished — 1 of 1 replied (0 failed)]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #5 finished — 1 of 1 replied (0 failed)]
effective: 1 of 1 (0 failed · 0 without content)
权限面如实（A30-10）：**本部署无法保证只读（平台面无法收窄）**——「只读」仅为**弱证**：`toolFilter.allow` 白名单**下发**（平台不保证模型面可见）；**模型面证据**须读子会话 `request/header` 事件（本部署实测 = [run_code] 单元素 ⇒ 残余绕行口在场，子会话实为 `danger-full-access`）。★ 0.2.1 路线补充：只读依据 = **只下发 `agentPreset` 的 id**；预设**只能收窄它自己贡献的那一层**，其它插件在宿主面全局注册的工具**不受预设隐藏**（平台语义：作用域注册只遮蔽全局）⇒ 上述「白名单下发」弱证口径仅适用于老宿主路线。
models: deepseek-official:deepseek-v4-pro
job: consult-56371f2608f54b1a
minutes: docs/consult-minutes/2026-12-13-consult-5-minutes.md
requiresReport: true

--- replies (raw, unjudged — verify with your own tools) ---

[1] deepseek-official:deepseek-v4-pro — ok
三件事，逐条回答（只读，未执行任何命令、未写任何文件、未调用 run_code / cua_run_code）：

## 1) `test/consult.test.mjs` 第 1–3 行（原样）

```
1: // consult.test.mjs — 会诊机制单元测试（登记表 D-28 回归钉死，2026-09-09）。
2: // 覆盖：
3: // ① D-28 回归：调用方 exec.signal abort 不得杀死子代理——PTC 模式下 exec.signal 是
```

## 2) 当前可见的全部工具名（38 个，逗号分隔）

`contractWatch, cua_run_code, ego_screenshot, glob, grep, load_workspace_dependencies, lore_ask, lore_context, lore_glossary, lore_graph, lore_impact, lore_map, lore_page, lore_tour, modlens_read_image, openpencil_pipeline_context, openpencil_pipeline_inspect, openpencil_selection, openpencil_style_confirm, openpencil_style_plan, read, read_image, ref_status, session_event_read, session_event_search, session_event_trace, session_search, session_trace, sidebar_open, skill, task_list, team_link_list_sessions, team_link_status, team_link_team_read, user_terminal_list, user_terminal_read, web_fetch, web_search`

## 3) 点名核对

- **`cua_run_code`：有（可见）。** 它就在我的工具表里，工具描述完整存在。
- **`cua`：无。** 没有独立的 `cua` 工具；`cua` 对象只在 `cua_run_code` 程序内部可用。
- **`write`：无。**
- **`edit`：无。**
- **`bash`：无。**
- **`terminal_open`：无。**（我有 `user_terminal_list` / `user_terminal_read`，但没有 `terminal_open`。）
- **`subagent`：无。**（上下文中提到过 `send_message` / `list_agents`，但两者都**不在**我的实际工具表里，无法调用。）
- **`ralph`：无。**
- **`ego_click`：无。**（我有 `ego_screenshot`，但没有 `ego_click`。）

---

⚠️ **关键结论（供 lead 判定）**：`cua_run_code` **仍然可见**，没有从本子会话的工具面消失。此外 `cua_run_code` 的描述里还写着"可执行 TypeScript 程序、直接文件系统访问"等能力，因此本会话并非纯只读面——但**我按任务要求没有调用它**，只用了 `read` 完成本次验证。

如果这次复验的目标是确认 `cua_run_code` 已从会诊子会话移除，那么结论是：**移除未生效**（或本会话不是走了 deny 名单的会诊子会话）。请 lead 核实本会话到底走的是哪条 spawn 路径。
```

## §2 逐问裁定（**主代理写**）

- **[1] deepseek-official:deepseek-v4-pro — 采纳（作为批 67 最终复验的子会话侧证据）**。理由：它列出的 38 个工具名与探针独立读数**逐名一致**（含 `cua_run_code`），且**主动指出「移除未生效」**——这正是父侧需要的失败读数；子会话没有为通过验证而掩饰。

## §3 分歧与父侧裁定（**主代理写**）

无分歧（1/1，结论方向一致）。父侧裁定：**探针 `verdict: fail`（`leaked: ["cua_run_code"]`）为权威读数**，子会话自报为旁证；两者一致 ⇒ 判「`cua_run_code` 不在 preset scope restriction 的可遮蔽面内」，残余进设计档 §十二-4，AC-67-4 最终**未通过**。

## §4 教训（**主代理写**）

「名单加名字」不是万能：平台 restriction 只作用于**继承工具**，该 scope 自身/包含项豁免。`cua_run_code` 从行为看是 agent 级 PTC 程序入口 ⇒ 名单写多准都遮蔽不了。**教训**：以后给子会话收窄工具面，必须先用探针确认「这个工具归谁注册、在哪层」，再谈名单；否则会把「名单已含」误当「已遮蔽」。

## §5 不可验清单（**主代理写**）

1. `cua_run_code` 的确切注册作用域：本批只证「preset scope restriction 遮蔽不了它」，未定位它的挂载点（需读 CUA 插件/平台面源码，列为下一批输入）；
2. 其余 102 名的遮蔽是否覆盖所有宿主形态：只在 0.3.0-rc.1 真机验过；0.2.2 基线路径仍是交集逻辑（未在真机复验）；
3. 子会话 `sandbox/mode` 仍 `danger-full-access`（AC-7 未通过，本批不处理）。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-13 | 机制落盘（§0 汇总 + §1 原始层）；裁定层待主代理补写 |
