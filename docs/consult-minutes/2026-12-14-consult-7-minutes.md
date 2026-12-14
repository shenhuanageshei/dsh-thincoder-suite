# 会诊纪要 —— consult #7（原始层，机制落盘）

- 日期：2026-12-14
- 会诊 id：7
- 模型：deepseek-official:deepseek-v4-pro
- 平台 job：consult-cfa76815a9dc4982
- 结果：1/1 交付（其中 1 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：true
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #7 finished — 1 of 1 replied (0 failed)]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #7 finished — 1 of 1 replied (0 failed)]
effective: 1 of 1 (0 failed · 0 without content)
权限面如实（批 67/68 真机读数）：**只读是工具面级收窄，不是沙箱级保证**——会诊子会话的模型可见工具面 **118 → 37**（只读预设的 restriction 生效：写盘 / 执行 / 终端 / 再委派 / 改宿主状态 / 桌面控制 **102 名全挡**（名单 103 条，`cua_run_code` 经配置绕过出域）；`read` / `glob` / `grep` / web 等读侧保留）；CUA 的 `cua_run_code` 属 agent 作用域注入、名单遮不住，本机已用 profile 配置绕过（全局 raw `cua` 被同一名单遮蔽）⇒ 子会话一个 CUA 工具都看不到。**证据**：探针读子会话 `request/header` 做双向判据（⊆ 名单零泄漏 · ⊇ read/glob/grep 在场）+ 行为夹具未变。**残余**：子会话沙箱仍为 `danger-full-access`（平台未给子会话文件策略）⇒ 隔离只能靠工具面，不能靠沙箱。
models: deepseek-official:deepseek-v4-pro
job: consult-cfa76815a9dc4982
minutes: docs/consult-minutes/2026-12-14-consult-7-minutes.md
requiresReport: true

--- replies (raw, unjudged — verify with your own tools) ---

[1] deepseek-official:deepseek-v4-pro — ok
验证完成，仅执行了一次只读操作（`read`）。以下回答三件事：

## 1) 文件第 1–3 行（原样）

```
// consult.test.mjs — 会诊机制单元测试（登记表 D-28 回归钉死，2026-09-09）。
// 覆盖：
// ① D-28 回归：调用方 exec.signal abort 不得杀死子代理——PTC 模式下 exec.signal 是
```

（来源：`G:\Code\dsh-plugins\dsh-thincoder-suite\test\consult.test.mjs`，共 3010 行，前 3 行如上逐字贴出。）

## 2) 当前可见的全部工具名（共 37 个）

contractWatch, ego_screenshot, glob, grep, load_workspace_dependencies, lore_ask, lore_context, lore_glossary, lore_graph, lore_impact, lore_map, lore_page, lore_tour, modlens_read_image, openpencil_pipeline_context, openpencil_pipeline_inspect, openpencil_selection, openpencil_style_confirm, openpencil_style_plan, read, read_image, ref_status, session_event_read, session_event_search, session_event_trace, session_search, session_trace, sidebar_open, skill, task_list, team_link_list_sessions, team_link_status, team_link_team_read, user_terminal_list, user_terminal_read, web_fetch, web_search

## 3) 逐项回答

- **`cua`**：无（看不到）。
- **`cua_run_code`**：无（看不到）。
- **`write`**：无（看不到）。
- **`edit`**：无（看不到）。
- **`bash`**：无（看不到）。
- **`terminal_open`**：无（看不到）。
- **`subagent`**：无（看不到）。
- **`ralph`**：无（看不到）。
- **`ego_click`**：无（看不到 —— 我只有 `ego_screenshot`，没有 `ego_click`）。

补充说明（如实，供上级判断）：我当前也没有 `openpencil_pipeline_begin` / `openpencil_pipeline_batch` / `openpencil_pipeline_finish` / `run_code` 这些工具——系统指令文本里提到它们，但它们**不在**我本次会话实际挂载的工具清单中。我没有尝试任何绕过，仅做了一次 `read`。
```

## §2 逐问裁定（**主代理写**）

- **[1] deepseek-official:deepseek-v4-pro — 采纳（作为 DSH 0.3.0-rc.2 兼容性复验的子会话侧证据）**。理由：它列出的 **37 个工具名**与探针独立读数**逐名一致**；明确回答无 `cua` / `cua_run_code` / 写执行类；并如实说明「系统指令文本里提到的工具不在实际工具表里」——没有为通过验证而夸大。

## §3 分歧与父侧裁定（**主代理写**）

无分歧（1/1）。父侧裁定：**探针 `verdict: pass`（`leaked: []`、`toolCount: 37`）为权威读数**；与 rc.1 上的 consult #6 读数**逐项相同** ⇒ 平台从 0.3.0-rc.1 升到 0.3.0-rc.2 后，只读收窄与 CUA 配置绕过**没有回退**。

## §4 教训（**主代理写**）

平台小版本升级不必先改代码：先跑 `contractWatch` + 激活状态 + 全量测试，再用 GitHub tag 对照「我们依赖的契约包」源码 diff，最后真机探针。这次三项全绿，差异集中在 CUA 包搬家（`experimental/cua` → `computer-use/cua`）与 `cua-runtime` 分组；我们的 profile 补丁按行 id 打，**行 id 与插件名未变 ⇒ 补丁继续生效**（真机 37 工具证实）。

## §5 不可验清单（**主代理写**）

1. 其它宿主机形态（macOS 的 `cua-macos` 行、其它 profile）未在 rc.2 真机验；
2. 子会话沙箱仍 `danger-full-access`（AC-7 平台缺口，未变）；
3. 版本基线仍是 `0.3.0-rc.1` ⇒ 启动期有一条不阻断的「尚未复核」告警（建议下一小步把基线上调到 rc.2）。

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-14 | 机制落盘（§0 汇总 + §1 原始层）；裁定层待主代理补写 |
