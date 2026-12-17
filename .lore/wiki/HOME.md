---
title: Home
summary: 五屏讲清这个项目：是什么 / 业务图 / 整体架构 / 为什么这么设计 / 怎么达成
last_updated: 2026-12-17
code_sha: cdcaa3d
atoms: 537
commits: 537
---

# @dsh-external/dsh-thincoder-suite

> **首页介绍已过期**（变了：readme / version / modules） —— 跑 `lore home` 或点页面上的「现在刷新」。

## 1 这是什么

**thincoder 四功能移植：advisor 评审收敛 / 工程模式 eng / 飞刀 escalate / 会诊 c**

解决谁的什么痛点：thincoder 四功能移植：advisor 评审收敛 / 工程模式 eng / 飞刀 escalate / 会诊 consult（纯 JS 免构建；host + 设置页 client）

谁在用：第一次读这个仓库的人 / 维护这个仓库的开发者

AI 段未生成（跑 `lore home` 生成）。

## 2 业务图

### 用户视角（谁 → 什么场景 → 得到什么）

1. **打开首页** — 先看一句话定位与它解决的痛点。
2. **读前 3 步** — 顺着阅读路线建立全局印象。
3. **点模块** — 在分层地图里看它用谁、谁用它。
4. **查决策** — 需要「为什么」时看决策史与锚点。

### 数据视角（一条提交怎么变成一页）

1. **提交代码** — 一次 commit 触发决策捕获。
2. **记账本** — 决策原子追加进 journal。
3. **画地图** — 扫描源码算出模块、依赖与路线。
4. **AI 写四段** — 每个模块只写四小段人话。
5. **引擎拼页** — 程序把四段拼进 8 个编号节。
6. **浏览器读** — 壳按五屏讲故事渲染首页。

## 3 整体架构

### 入口层（共 5 个模块 · 通常是发起命令、对外接口）

- [[lib/client.js]] · 扇入 `0`
- [[lib/index.mjs]] · 扇入 `0`
- [[lib/ledger-config-text.mjs]] · 扇入 `0`

### 编排层（共 25 个模块 · 通常是承载业务流程）

- [[lib/codex-adapter.mjs]] · 扇入 `8`
- [[lib/tasks.mjs]] · 扇入 `6`
- [[lib/advisor.mjs]] · 扇入 `5`

### 基础层（共 19 个模块 · 通常是可复用的底座）

- [[lib/dsh-home.mjs]] · 扇入 `8`
- [[lib/effort-resolve.mjs]] · 扇入 `5`
- [[lib/abort-provenance.mjs]] · 扇入 `4`

为什么这么分层：按依赖深度分——最浅的一层是入口（发起命令、对外接口），中间层承载业务流程，最深的一层是可复用的底座；层号小 = 离入口近。

### 路线（从哪读起：前 3 步足够建立全局印象）

1. [[lib/index.mjs]] — 入口层 · 扇入 0 · 从这里顺着依赖读
2. [[lib/codex-adapter.mjs]] — 编排层 · 扇入 8 · 依赖深度第 2 层
3. [[lib/tasks.mjs]] — 编排层 · 扇入 6 · 依赖深度第 2 层
4. [[lib/advisor.mjs]] — 编排层 · 扇入 5 · 依赖深度第 2 层
5. [[lib/antigravity-adapter.mjs]] — 编排层 · 扇入 5 · 依赖深度第 2 层
6. [[lib/session-store.mjs]] — 编排层 · 扇入 5 · 依赖深度第 2 层
7. [[lib/config-store.mjs]] — 编排层 · 扇入 4 · 依赖深度第 2 层
8. [[lib/path-kind.mjs]] — 编排层 · 扇入 4 · 依赖深度第 2 层
9. [[lib/prompts.mjs]] — 编排层 · 扇入 4 · 依赖深度第 2 层
10. [[lib/state.mjs]] — 编排层 · 扇入 4 · 依赖深度第 2 层
11. [[lib/tool-tasks.mjs]] — 编排层 · 扇入 4 · 依赖深度第 2 层
12. [[lib/agent-route.mjs]] — 编排层 · 扇入 3 · 依赖深度第 2 层
13. [[lib/child-process.mjs]] — 编排层 · 扇入 3 · 依赖深度第 2 层
14. [[lib/consult.mjs]] — 编排层 · 扇入 3 · 依赖深度第 2 层
15. [[lib/escalate.mjs]] — 编排层 · 扇入 2 · 依赖深度第 2 层

## 4 为什么这么设计

（还没有带证据的决策：每条决策要有 why 与「符号 @ 文件」锚点才会出现在这里。）

## 5 怎么达成的

1. **扫描** — 程序读源码，抽出模块与依赖边（零 AI）。
2. **画地图** — 算深度 / 扇入扇出 / 分层 / 入口 / 阅读路线，写进 `map.json`。
3. **讲人话** — AI 只写每页四小段与首页两屏文案；其余由引擎组装。

### 统计数字

- 页面 `49`
- 模块 `49`
- 路线步数 `15`
- 术语 `0`

<!-- LORE_HOME_STATUS:START -->
## 状态

- 代码版本 `cdcaa3d` · 最后更新 `2026-12-17` · 模块 `49` · 依赖边 `124`
<!-- LORE_HOME_STATUS:END -->
