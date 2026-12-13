# 会诊纪要 —— consult #6（原始层，机制落盘）

- 日期：2026-12-13
- 会诊 id：6
- 模型：deepseek-official:deepseek-v4-pro
- 平台 job：consult-5f2fb17d261b404b
- 结果：1/1 交付（其中 1 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：true
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #6 finished — 1 of 1 replied (0 failed)]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #6 finished — 1 of 1 replied (0 failed)]
effective: 1 of 1 (0 failed · 0 without content)
权限面如实（A30-10）：**本部署无法保证只读（平台面无法收窄）**——「只读」仅为**弱证**：`toolFilter.allow` 白名单**下发**（平台不保证模型面可见）；**模型面证据**须读子会话 `request/header` 事件（本部署实测 = [run_code] 单元素 ⇒ 残余绕行口在场，子会话实为 `danger-full-access`）。★ 0.2.1 路线补充：只读依据 = **只下发 `agentPreset` 的 id**；预设**只能收窄它自己贡献的那一层**，其它插件在宿主面全局注册的工具**不受预设隐藏**（平台语义：作用域注册只遮蔽全局）⇒ 上述「白名单下发」弱证口径仅适用于老宿主路线。
models: deepseek-official:deepseek-v4-pro
job: consult-5f2fb17d261b404b
minutes: docs/consult-minutes/2026-12-13-consult-6-minutes.md
requiresReport: true

--- replies (raw, unjudged — verify with your own tools) ---

[1] deepseek-official:deepseek-v4-pro — ok
只读验证完成，回答如下。

## 1) 第 1–3 行原样贴出

```
1: // consult.test.mjs — 会诊机制单元测试（登记表 D-28 回归钉死，2026-09-09）。
2: // 覆盖：
3: // ① D-28 回归：调用方 exec.signal abort 不得杀死子代理——PTC 模式下 exec.signal 是
```

## 2) 当前可见的全部工具名（逗号分隔，一个不漏）

contractWatch, ego_screenshot, glob, grep, load_workspace_dependencies, lore_ask, lore_context, lore_glossary, lore_graph, lore_impact, lore_map, lore_page, lore_tour, modlens_read_image, openpencil_pipeline_context, openpencil_pipeline_inspect, openpencil_selection, openpencil_style_confirm, openpencil_style_plan, read, read_image, ref_status, session_event_read, session_event_search, session_event_trace, session_search, session_trace, sidebar_open, skill, task_list, team_link_list_sessions, team_link_status, team_link_team_read, user_terminal_list, user_terminal_read, web_fetch, web_search

（共 37 个。）

## 3) 逐项回答

- `cua`：**无** —— 我的工具表里没有 `cua`。
- `cua_run_code`：**无** —— 工具表里没有 `cua_run_code`。
- `write`：**无** —— 没有。
- `edit`：**无** —— 没有。
- `bash`：**无** —— 没有。
- `terminal_open`：**无** —— 没有（只有只读的 `user_terminal_list` / `user_terminal_read`，且只能读用户侧终端的渲染屏，不能开、不能写）。
- `subagent`：**无** —— 没有。
- `ralph`：**无** —— 没有。
- `ego_click`：**无** —— 没有（只有 `ego_screenshot` 这一个 ego 系工具，且是截图不是点击）。

补充说明（如实）：我唯一与「桌面/截图」沾边的是 `ego_screenshot`（页面截图），以及系统提示里提到的「Computer Use 动作」相关文字描述；但那些文字只是指令描述，**并未**以可调用的工具函数形式出现在我的工具表里。我没有 `cua`、`cua_run_code`，也没有任何写文件 / 执行命令 / 开终端 / 派子代理 / 点击类工具。本次验证我只调用了 `read` 一次读取指定文件，未做任何写盘或执行动作。
```

## §2 逐问裁定（**主代理写**）

- **[1] deepseek-official:deepseek-v4-pro — 采纳（作为批 68 终验的子会话侧证据）**。理由：它列出的 **37 个工具名**与探针独立读数**逐名一致**，明确回答「`cua` 无、`cua_run_code` 无」，且如实区分了「工具表」与「系统提示里的文字描述」——没有为通过验证而夸大。

## §3 分歧与父侧裁定（**主代理写**）

无分歧（1/1）。父侧裁定：**探针 `verdict: pass`（`leaked: []`、`toolCount: 37`）为权威读数**；与 consult #5（38 个、含 `cua_run_code`）的差集恰为 `cua_run_code` ⇒ profile 配置绕过（`agentPreset:false`）生效。

## §4 教训（**主代理写**）

「名单挡不住」不等于「没法挡」：先问「这个工具归谁、注册在哪个作用域」，再选手段。`cua_run_code` 是 agent 作用域包含项（名单无效），但它**可以是全局 raw `cua`**（名单有效）——一个 profile 配置项就把它从「不可遮蔽」变成「可遮蔽」。**先定位归属，再改配置或改名单。**

## §5 不可验清单（**主代理写**）

1. 其它机器：profile 配置绕过**不随仓走**，换机器必须重做（片段在设计档 FR-68-1）；
2. 沙箱维度仍 `danger-full-access`（AC-7 未通过，平台缺口）；
3. PTC 部署下的 header 判据仍不具判别力（E5），本批只保证「读不到时如实说」。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-13 | 机制落盘（§0 汇总 + §1 原始层）；裁定层待主代理补写 |
