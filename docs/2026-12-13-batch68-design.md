# 设计：CUA 配置绕过 + 免责声明改写 + 基线上调 + SQLite 接线（批 68）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-13 · **批次**：批 68 · **状态**：**已实施 · 真机验证通过**（consult #6：工具面 **37 个**、`cua`/`cua_run_code` 均不在场、名单零泄漏、读侧仍在、夹具未变 ⇒ AC-68-1/2/3 通过；FR-68-2 免责声明已按真机读数改写；见回传档 §四-5）
- **需求档**：[2026-12-13-batch68-requirements.md](./2026-12-13-batch68-requirements.md)
- **关联**：批 67 设计 §十二-4 · 批 65 设计 §九 · 回传档 §四-5

## §一 背景

批 67 把只读会诊的工具面从 118 收窄到 38（102 名禁止名单生效），但 `cua_run_code` 例外：它是 CUA 插件**按 agent 作用域**注入的包含项，平台 restriction 语义下「自身/包含项豁免」⇒ 名单遮不住。用户裁定走**本机配置绕过**（不上游）。其余三项是收口遗留：免责声明与实测不符、版本基线未上调、批 65 的 SQLite 检测模块未接线。

## §二 问题（逐条证据）

1. **CUA 遮不住**：`packages/experimental/cua/src/tool-registration.ts:116`（`agentPreset === false` ⇒ raw `cua` 注册在 provider 上下文）· `:123-141`（其余 agent 在 `createScope(agent.ctx, agent)` 里 `include` PTC 注册表）· `:165-169`（注册表名 `cua_run_code`）· `src/config.ts:45`（`agentPreset` 默认 `ptc`）。真机：consult #5 探针 `verdict: fail`，`leaked: [cua_run_code]`。
2. **免责声明过时**：`lib/consult.mjs:1546-1551`（as-of 2026-12-13；批 68 落点）此前仍写「本部署无法保证只读（平台面无法收窄）」「实测 = [run_code] 单元素」。
3. **基线过时**：`lib/contract-baseline.mjs:49-57` 仍是 `0.2.2-rc.5`（批 47 记录）；0.3.0-rc.1 上十锁实测全绿 ⇒ 每次启动多一条告警，且 `contractWatch` 描述与现状不符（文档卫生第 5 条）。
4. **SQLite 证据面**：批 65 §九 已给接线点；`lib/session-log-evidence.mjs` 已导出 `detectPersistenceKind` / `evidenceOf` / `locateChildSessionLog` / `readModelSurface`（8/8 绿）。

## §三 目标与非目标

**目标**：按需求档 US-1…US-5、N-1…N-5 收口四项。
**非目标**：不写上游需求档；不改平台/CUA 源码；不处理 AC-7 沙箱；不动 `lib/eng.mjs` 的模型面捕获。

## §四 决策与理由

| # | 决策 | 理由 |
|---|---|---|
| **D68-1** | CUA 走 **profile 配置绕过**：`cua-windows` / `cua-macos` 两行patch `agentPreset: false` | 让 raw `cua` 变为**全局注册** ⇒ 可被已有名单（含 `cua`）遮蔽；不改平台代码、不改本仓运行时代码。代价：非 `ptc` 预设的 agent 从 `cua_run_code` 变 raw `cua`（用户已裁定接受） |
| **D68-2** | 免责声明**用证据改写**（两态纪律：有证据才改） | 现状与实测不符是**假声明**；按 FR-5/AC-8 的两态纪律，证据在 ⇒ 改写并写明读数来源 |
| **D68-3** | 基线常量上调 `0.3.0-rc.1`，**四处同批**（常量 + 工具描述 + 测试 + 文档） | 十锁在 0.3.0 全绿是实测事实；描述面与实现一致是仓库硬纪律 |
| **D68-4** | SQLite 接线**只接 consult 的证据面**（`lib/eng.mjs` 不动），三态如实、跳过声明改写 | 批 65 §九 既定；eng.mjs 的模型面捕获另有判据，不在本批 |

## §五 方案（FR-68-x）

### FR-68-1 profile 配置绕过（部署步骤，父侧执行）

在 `~/.dsh/profiles/desktop/cordis.patch.yml`（**仓外**）追加：

```yaml
- id: cua-windows
  name: "@deepseek-ai/dsh-cua-windows"
  config:
    agentPreset: false
- id: cua-macos
  name: "@deepseek-ai/dsh-cua-macos"
  config:
    agentPreset: false
```

- patch 语义（`cordis-plugin-include/src/patch.ts:147-181`）：按 id 定位、**逐键覆盖**（只换 `config`，保留 `name`/`inject`/`disabled`），`name` 不符只告警不生效；
- 生效后 `installCuaTools` 走 `config.agentPreset === false` 分支 ⇒ raw `cua` 注册在 provider 上下文（全局）；
- 本仓文档（`docs/2026-12-13-batch68-design.md` §五 + README 部署段）保存该片段，**换机器要重做**；
- 回滚：删掉这两条 patch 行即可。

### FR-68-2 免责声明改写（`lib/consult.mjs`）

把 `CONSULT_READONLY_DISCLAIMER`（现址 `:1546-1551`）改为「批 67/68 真机读数」版本，必须包含：

- 工具面已收窄：**118 → 37**（禁止名单 **102 名实际生效**；`read`/`glob`/`grep` 保留）；
- 声明以「**批 67/68 真机读数**」标明来源（AC-68-3 的机械腿锁该标记）；
- **沙箱仍 `danger-full-access`** ⇒ 只读是**工具面级**收窄，不是沙箱级强保证；
- CUA 的处置：`cua_run_code` 名单遮不住（agent 作用域包含项）⇒ 本机用配置绕过（raw `cua` 全局 + 名单含 `cua`）；
- 不再出现「[run_code] 单元素」旧句（那是主会话/PTC 读数，对只读子会话不成立）。

两态纪律：本批有真机证据，故改写；未来若读数变化（平台升级），按同一纪律再改。

### FR-68-3 版本基线上调（四处同批）

| 处 | 改动 |
|---|---|
| `lib/contract-baseline.mjs` | `PLATFORM_VERSION_BASELINE` → `0.3.0-rc.1`；`PLATFORM_VERSION_BASELINE_EVIDENCE` 改为「批 67/68：0.3.0-rc.1 上十锁全绿 + 真机派发」；`BASELINE_RECORDED_AT` 同步 |
| `lib/index.mjs` | `contractWatch` 工具描述里的「VERIFIED BASELINE…0.2.2-rc.5（记录于 2026-11-19）」改为新值（模型可见描述不得与代码矛盾） |
| `test/contract-baseline.test.mjs` | 若断言基线常量/哨兵行为 ⇒ 改期望；新增一条「基线 = 0.3.0-rc.1 时哨兵静默」的正向腿（并入既有块） |
| `docs/` | 适配档 §十-7/回传档相关行同步；README 兼容矩阵不动（那是 peer 声明面） |

注意：`0.2.2-rc.5` 在**历史记录**（回传档/适配档的时点读数）里保留，不改写历史；只改「当前基线」声明。

### FR-68-4 SQLite 接线（`lib/consult.mjs`）

- 在 consult 的子会话证据点（`:1182` 的 `readChildSessionLogText(deps, childId, cwd)`）接**模块的** `locateChildSessionLog(home, childId, cwdSlug)`（**别名导入**避免与 consult 同名私有函数冲突）+ `evidenceOf(located.dir ?? "")`；
- 三态分流（`evidenceOf` 返回 `{ ok, kind, reason, path }`，**不是字符串**）：
  - `kind === 'jsonl'` ⇒ **现有读法**（`readChildSessionLogText`，零回归）；
  - `kind === 'sqlite'` ⇒ 用模块导出的 `SQLITE_EVIDENCE_REASON` 作如实声明写进 digest；
  - `kind === 'unknown'` ⇒ `UNKNOWN_EVIDENCE_REASON` 同法；
- 「跳过免责声明改写」的**定义**：digest 输出 `CONSULT_READONLY_DISCLAIMER` 常量**原文** + 追加上述 reason；运行时**不做任何**基于证据面的动态改写（当前代码也无此路径，故本项是澄清不是新行为）；
- N-4「永不抛」的**胶水守卫**：目录定位/分流整段包 `try/catch`，任何异常 ⇒ 按 `unknown` 处理并追加 `UNKNOWN_EVIDENCE_REASON`，digest 照常产出；
- `readChildSessionLogText` 的既有导出与 `lib/eng.mjs:972` 的调用**不动**（本批不扩面）；
- 新增测试并入既有 consult 顶层块（零新增顶层 `test(`）：三态各一条 + jsonl 逐字回归腿 + 异常不抛腿。

## §六 机制伪代码（FR-68-4）

```js
// lib/consult.mjs 顶部（别名导入：consult 自己也有同名私有 locateChildSessionLog）
import { locateChildSessionLog as locateChildEvidenceDir, evidenceOf,
  SQLITE_EVIDENCE_REASON, UNKNOWN_EVIDENCE_REASON } from "./session-log-evidence.mjs"

function readChildEvidence(deps, childId, cwd) {
  try {
    const home = pickDshHome(deps?.dshHome, cwd)
    const located = locateChildEvidenceDir(home, childId, projectKeySlug(cwd))
    const ev = evidenceOf(located.dir ?? "")
    if (ev.kind !== "jsonl") return { kind: ev.kind, text: null, reason: ev.reason }
    return { kind: "jsonl", text: readChildSessionLogText(deps, childId, cwd), reason: null }
  } catch {
    return { kind: "unknown", text: null, reason: UNKNOWN_EVIDENCE_REASON }
  }
}
```

## §七 状态与 schema

零新增磁盘状态、零新增配置键（profile patch 属于部署层，不进仓）。

## §八 防偏离

### 验收标准

| # | 验收项 | 层 | 判据 |
|---|---|---|---|
| 1 | **AC-68-1** CUA 不可见 | T3 | 重启后 consult #6 探针：`cua` 与 `cua_run_code` 都不在工具面；`read`/`glob`/`grep` 仍在；夹具未变 |
| 2 | **AC-68-2** 主会话不受影响 | T3 | 重启后父侧三读数：① `plugin_manager` 读 `cua-windows` 行 config = `agentPreset:false`；② 主会话自身工具声明里 `cua` **仍在场**（读声明，**不实际调用** CUA）；③ consult 子会话工具面无 CUA（与 AC-68-1 同一份读数） |
| 3 | **AC-68-3** 声明与实测一致 | T2 | `grep` 断言：含「118 → 37」「102」「**批 67/68**」；不含「[run_code] 单元素」 |
| 4 | **AC-68-4** 基线 = 0.3.0-rc.1 | T1 | 常量断言 + 哨兵静默腿 + `contractWatch` 描述含新值 |
| 5 | **AC-68-5** SQLite 三态 | T2 | sqlite ⇒ reason 含「未验」；unknown ⇒ reason 含「未验」；jsonl ⇒ 与现状逐字一致 |
| 6 | **AC-68-6** 零回归 | T1 | 全量 `node --test` 绿；三文档闸 41/41 |

### 负向断言（必须能红）

1. 把声明改回旧句 ⇒ AC-68-3 红；
2. 把基线改回 `0.2.2-rc.5` ⇒ AC-68-4 红（常量断言 + 哨兵腿）；
3. 把 `evidenceOf` 三态压成两态 ⇒ AC-68-5 的 sqlite 腿红；
4. 删掉 profile 的两条 patch ⇒ AC-68-1 真机红（`cua_run_code` 回来）；
5. 删掉接线胶水的 `try/catch` ⇒ 「异常不抛」腿红。

### 锚（机械可检索）

| # | 锚 | 检索目标 | 期望 |
|---|---|---|---|
| 1 | `A68-1` | `lib/contract-baseline.mjs` 的 `PLATFORM_VERSION_BASELINE` | `0.3.0-rc.1` |
| 2 | `A68-2` | `lib/consult.mjs` 的 `CONSULT_READONLY_DISCLAIMER` | 含「118 → 37」与「danger-full-access」 |
| 3 | `A68-3` | `lib/consult.mjs` 的 `evidenceOf` 调用（接线点） | 恰一处 |

## §九 边界与失败方向

- profile 配置绕过**不可移植**：换机器必须重做；文档写明；回滚 = 删两条 patch；
- 基线上调后 0.2.2 机器会告警（可接受，文档写明）；
- SQLite 接线**不得**改变 jsonl 部署的任何输出（逐字回归腿兜住）；
- 声明改写**只在本批有证据时**发生；无证据场景由两态纪律约束（未来升级时按同一流程）。

## §十 受影响文件

| 文件 | 改动 |
|---|---|
| `~/.dsh/profiles/desktop/cordis.patch.yml`（仓外） | FR-68-1 两条 patch（父侧部署步骤） |
| `lib/consult.mjs` | FR-68-2 声明 + FR-68-4 证据面接线 |
| `lib/eng.mjs` | 跨档同源句同改（`renderModelSurfaceEvidence` 未验分支）+ `childFailureForensics` 的 `readChildTurnEndReason` 契约外溢（sqlite/unknown ⇒ 「未验」）——评审 #3 补登 |
| `lib/contract-baseline.mjs` | FR-68-3 常量与证据文本 |
| `lib/index.mjs` | FR-68-3 `contractWatch` 工具描述 |
| `test/consult.test.mjs` | FR-68-2 文案腿 + FR-68-4 三态腿（并入既有块） |
| `test/contract-baseline.test.mjs` | FR-68-3 常量与哨兵腿 |
| `docs/2026-12-13-batch68-requirements.md` / `-design.md` | 本批两档 |
| `docs/README.md` | 两档登记 + **部署片段收录**（FR-68-1 的可复制 patch 片段与回滚说明） |
| `docs/2026-12-12-dsh030-adapt-design.md` / `docs/2026-12-13-receipt-0.3.0-rc.1.md` / `docs/2026-12-13-sqlite-evidence-design.md` | 基线/接线/声明状态行同步（SQLite 档注明接法由批 68 细化为「前接 + 分流」） |
| `docs/2026-12-13-readonly-enforce-design.md` | §十二-4 加「批 68 已处置：profile 配置绕过」注记 |

## §十一 实施顺序与验收

1. **stage 1**：FR-68-1 配置（父侧部署）+ 重启 + consult #6 探针（AC-68-1/2）；
2. **stage 2**：FR-68-2 声明改写 + 文案腿（AC-68-3）；
3. **stage 3**：FR-68-3 基线上调（四处同批，AC-68-4）；
4. **stage 4**：FR-68-4 SQLite 接线 + 三态腿（AC-68-5）+ 全量/三闸（AC-68-6）。

stage 1 的「重启」由用户执行（本仓纪律：agent 不重启 DSH）；其余 stage 由 eng_coder 实施，父侧验收。

- **stage 2 的前置**：CUA 处置句（「本机用配置绕过」）**只在 stage 1 探针绿后写入**；stage 1 红 ⇒ 按 N-2 两态纪律删掉该句，只保留已有证据（118 → 37 与沙箱读数）。

## §十二 未解之谜 / 已知限制

1. 上游需求（restriction 能遮蔽 agent 自身包含项 / CUA 按预设退出）**未提出**（用户裁定「上游很难」）——残余方案是本机配置绕过；
2. CUA 绕过改变非 `ptc` 预设 agent 的 CUA 形状（`cua_run_code` → raw `cua`），属有意取舍；
3. SQLite 部署下 `ro-probe-read` 的 header 判据仍不可用（PTC/E5 盲区），本批只保证「读不到时如实说」。
