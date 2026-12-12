# 设计：会诊变更检测加强 + 平台只读需求成文

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-12 · **批次**：批 61 · **状态**：待评审
- **需求档**：[2026-12-12-consult-watch-requirements.md](./2026-12-12-consult-watch-requirements.md)

## §一 背景

会诊子会话在本部署**无法真只读**（D-60），现状只能事后取证；而取证段每段只列 5 个文件、无分布汇总，改动多时读数成本高。

## §二 问题（现象 + 根因）

| # | 现象 | 根因（file:line，as-of v0.43.35） |
|---|---|---|
| 1 | 只列 5 个文件名 | `lib/consult.mjs:277` `CONSULT_WS_CHANGE_LIST_MAX = 5`；`renderChangeList`（`:363-372`）按它截断 |
| 2 | 无规模/分布感知 | `workspaceChangeSegment`（`:381+`）只拼两段清单，无汇总 |
| 3 | 语义未点明「只检测不阻止」 | 段末只有 `WS_CHANGE_SCOPE_NOTE`（`:279`）讲检测范围，未讲**能做什么/不能做什么** |

## §三 目标与非目标

**目标**：清单上限 5→20；超限给汇总；新增目录分布行；点明「只检测不阻止」；产出平台需求档。
**非目标**：归因；阻止写入；改快照口径。

## §四 决策与理由

**D1 — 上限 5 → 20，超限给「另有 N 个」，不截断半句**

- 为什么 20：digest 已有总预算（`DIGEST_MAX_CHARS` 类），20 行 ≈ 1.2KB，仍可控；5 太小、常用改动（docs+lib+test）一次就超。
- 否决：**B1 无限列**（digest 会爆）；**B2 保持 5 只加汇总**（信息量仍不足）。

**D2 — 新增「目录分布」行（纯函数推导，三层内）**

- 规则：取**一级目录**（`docs/a.md` ⇒ `docs`；`x.txt` ⇒ `（根）`）；按计数降序、同数按名升序（确定性）。
- 为什么：改动多时读者先看「重灾区在哪」，比逐行读文件名快。
- 否决：**B3 只报总数**（无方向感）；**B4 全路径统计**（深层路径刷屏）。

**D3 — 段末固定补一句「只检测不阻止」**

- 文案（**逐字含锚要的三个词**）：`本段只检测、不阻止、不归因（PTC 部署下父侧与子侧写入不可区分）`。
- 为什么：避免读者把「检测到」误解成「已挡住」。

**D4 — 平台需求档落 `docs/ops/2026-12-12-dsh-subagent-readonly-requirement.md`**

- 结构照对方档（现象 / 复现 / 根因 file:line / 影响 / 建议修法 / 可失败判据）。
- 内容要点：`SubagentStartRequest` 需支持 `filePolicy: "read-only"`（或等价 `sandbox`）；插件侧接线点 = `lib/subagent-dispatch.mjs` 的 activationRequestOf；判据 = 子会话写工作区必须失败且父侧看得到拒绝原因。
- 否决：**B5 只写在 issue 里**（无档不可转述）；**B6 我们自己伪造只读**（假安全）。

## §五 方案（FR-x）

| FR | 内容 | 验收 |
|---|---|---|
| **FR-1** | 上限 20 + 超限汇总行（D1） | AG-54 / AG-55 |
| **FR-2** | 目录分布行（D2） | AG-56 |
| **FR-3** | 段末「只检测不阻止」+ 非 git 原因说明（D3） | AG-57 |
| **FR-4** | 平台需求档（D4） | AG-58（档存在且六节齐全） |

## §六 机制伪代码

```js
/** @post 确定性：计数降序、同数按名升序；键 = 一级目录（或「（根）」） */
function summarizeDirs(paths) {
  const m = new Map()
  for (const p of paths) {
    const seg = String(p).split("/")
    const key = seg.length >= 2 ? seg[0] : "（根）"
    m.set(key, (m.get(key) ?? 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
}
```

| 函数 | 前置 | 后置 |
|---|---|---|
| `summarizeDirs` | ✕  | 恒返回数组；空输入 ⇒ `[]` |
| `renderChangeList` | rows 数组 | 最多 20 行 + 一行「另有 N 个」 |

## §七 状态与 schema

无新增持久化字段；只改 digest 文本段。`CONSULT_WS_CHANGE_LIST_MAX` 由 5 改 20（导出常量，测试按它断言）。

## §八 防偏离

| 锚 | 断言 | 变异（必须变红） |
|---|---|---|
| **AG-54** | 改动 20 个 ⇒ **全部列出**（无「另有」行） | 回到 5 ⇒ 红 |
| **AG-55** | **单段**（如「新增」）25 个 ⇒ 该段列 20 + 「另有 5 个」（**每段各自封顶**，不是总数） | 截断不报剩余 ⇒ 红 |
| **AG-56** | `docs/a.md` ×2 + `lib/b.mjs` ×1 + `x.txt` ⇒ 分布行含 `docs 2` · `lib 1` · `（根）1`，顺序确定 | 顺序不定/缺根 ⇒ 红 |
| **AG-57** | 任何出段情形 ⇒ 段末含「只检测」「不阻止」「不归因」三词 | 缺任一 ⇒ 红 |
| **AG-58** | `docs/ops/2026-12-12-dsh-subagent-readonly-requirement.md` 存在且含六节标题（锚落 `test/doc-hygiene.test.mjs` 的清单，或 `test/test-lifecycle.test.mjs`） | 缺节 ⇒ 红 |

## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| 30 个改动 | 20 行 + 汇总（有界） |
| 全是根文件 | 分布行只出「（根）N」 |
| 非 git | 保持「无法检测」+ 补「本段只检测不阻止」一句 |
| digest 预算吃紧 | 汇总行**优先于明细**（先保汇总） |

## §十 图示

```mermaid
flowchart TD
  A["before/after 快照"] --> B["diffWorkspaceSnapshots"]
  B --> C["新增 / 已脏再变"]
  C --> D["renderChangeList（≤20 + 另有N）"]
  C --> E["summarizeDirs → 分布行"]
  D --> F["workspaceChangeSegment"]
  E --> F
  F --> G["digest（含 只检测不阻止 一句）"]
```

## §十一 受影响文件

| 文件 | 改什么 |
|---|---|
| `lib/consult.mjs` | 上限 20；`summarizeDirs`；分布行；段末语义句 |
| `test/eng-discipline.test.mjs` | AG-54…AG-57（该档已承载 AG-11/11b/11c 的变更检测锚） |
| `docs/ops/2026-12-12-dsh-subagent-readonly-requirement.md`（新） | 平台需求档 |
| `docs/README.md` / `docs/test-lifecycle.md` | 同步登记 |

## §十二 实施顺序与验收

1. FR-1/2/3 + AG-54…AG-57；2. FR-4 文档 + AG-58；3. 定向验收（**不跑全量**，用户明令）：

```bash
node --test test/eng-discipline.test.mjs
node --test test/doc-hygiene.test.mjs test/test-lifecycle.test.mjs
```