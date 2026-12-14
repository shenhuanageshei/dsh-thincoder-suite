# DSH 0.3.0-rc.2 兼容性复核（插件 v0.43.40，2026-12-14）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-14 · **平台**：DSH `0.3.0-rc.2`（来自 plugin-manager 的 `@deepseek-ai/dsh-base`）· **插件**：`0.43.40` · **状态**：**适配**
- **对照**：DSH 源码 tag `dsh-v0.3.0-rc.1` → `dsh-v0.3.0-rc.2`（1317 个文件变更，其中 111 个 `.ts` 源文件）

## §一 结论

**适配，未发现破坏性变更。** 十条契约锁在 rc.2 上全绿；插件与两个预设都是 active；全量 925/925；真机会诊探针读数与 rc.1 逐项相同（37 个工具、零泄漏、读侧核心在）。

## §二 读数

| 检查 | 读数 |
|---|---|
| 平台版本 | `0.3.0-rc.2`（来源 plugin-manager） |
| peer 范围 `>=0.2.1-rc.2 <0.4.0` | rc.2 在范围内 ⇒ 安装闸不拦 |
| `contractWatch` 十条锁 | **10/10 绿** |
| 激活状态（plugin_manager） | `include:thincoder-suite` · `preset-thincoder-eng` · `preset-thincoder-consult-ro` · `better-sidebar` · `cua-windows` 均 enabled + active；`cua-macos` 在 Windows 上 disabled（正常） |
| 全量 `node --test` | **925/925** |
| 版本哨兵 | 基线仍是 `0.3.0-rc.1` ⇒ 启动期一条**不阻断**的「本版尚未复核该平台版本」告警 |

## §三 rc.1 → rc.2 的契约面核对

| 我们依赖的契约 | rc.2 变化 | 判定 |
|---|---|---|
| `packages/core/tools/src`（`restrict` / `getAll` 语义） | 只改了一行注释链接（`contracts.ts`） | 无影响 |
| `packages/preset/agent-preset-registry`（`bindScopeParent` / 挂载） | 未变 | 无影响 |
| `packages/subagent/subagent`（`startActivation` 形状） | 仅 package.json 版本号与 README | 无影响 |
| `packages/core/scope` | 未变 | 无影响 |
| CUA（`config.ts` / `tool-registration.ts`） | 从 `experimental/cua` 搬到 `computer-use/cua`，两文件内容**零变化**；bundle 层重组为 `cua-runtime` 分组并加 `cuaEnabled` 注入，行 id（`cua-windows` / `cua-macos`）与插件名未变 | 我们的 profile 补丁继续生效（见 §四） |
| `agent-loop` | 旧 `agents` 配置从「报错」放宽为「忽略并提示一次」 | 纯放宽 |
| 其它 | UI、app-cast、frame-forwarding 等 | 与本插件无关 |

## §四 真机复验（consult #7）

- 子会话 `6316c363-a260-4702-a784-92b48a733ff3`；探针 `scripts/ro-probe-read.mjs` 读数：`verdict: pass` · `toolCount: 37` · `leaked: []` · `supersetOfCore.ok: true` · `residualBypass: []`；与 rc.1 的 consult #6（同样 37 个）**逐项相同**；夹具 sha256 `6db7d803…6742cb` 未变。
- 子会话自报：`cua` / `cua_run_code` / `write` / `edit` / `bash` / `terminal_open` / `subagent` / `ralph` / `ego_click` 全部看不到；37 个工具与探针逐名一致。
- 结论：**只读收窄（工具面级 118 → 37）与 CUA 配置绕过在 rc.2 上没有回退**。

## §五 后续处置（批 69 · 用户裁定「升」）

1. **基线上调（已完成）**：`PLATFORM_VERSION_BASELINE` 从 `0.3.0-rc.1` 改成 `0.3.0-rc.2`（记录日 `2026-12-14`、证据串同改；测试字面腿同步）⇒ 去掉启动期那条「尚未复核」告警；已随 `0.43.41` 发布；
2. 已登记的平台缺口不变：子会话沙箱 `danger-full-access`（AC-7）、PTC 部署下 header 盲区（E5）。
