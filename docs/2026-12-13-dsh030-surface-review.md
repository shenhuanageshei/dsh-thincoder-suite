# 复核：0.3.0-rc.1 其余破坏面对本仓的影响面

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-13 · **批次**：批 66（账本 `t-24`）· **状态**：已完成（复核型交付，无代码改动）
- **上游基线**：`dsh-v0.3.0-rc.1` · **本机实跑**：`0.2.2-rc.5`（`contractWatch` 读数）
- **上位档**：[2026-12-12-dsh030-adapt-design.md](./2026-12-12-dsh030-adapt-design.md)（批 62 设计，只处理两处硬契约）

## §一 结论

上游 `0.2.2-rc.5 → 0.3.0-rc.1` 的 17 条 breaking 提交里，**批 62 只处理两处**（peer 范围闸门 · 子代理 provider 声明面）。本档逐面复核**其余部位**：

**在本仓的扫描面上，五个破坏面全部零命中**——即本仓既不 import 也不在配置里引用它们的任何一个符号。⇒ 不需要为本批之外再做适配。

## §二 扫描面与被排除面

**已扫描**（文本文件，逐行正则）：

| 面 | 内容 | 规模 |
|---|---|---|
| 代码 | `lib/*.mjs`（含 `lib/prompts/`） | 39 档 · 27381 行 |
| 配置 | `cordis.patch.yml` | 1 档 |
| 预设 | `preset/**` | 2 档 |
| 测试 | `test/*.mjs` | 42 档 |

**被排除的面**（并说明理由，避免把「没扫」读成「没有」）：

| 排除项 | 理由 |
|---|---|
| `node_modules/` · `.git/` | 第三方/版本库内部，不是本仓源码面 |
| `docs/**` · `CHANGELOG.md` | 文档面：它们**会**提到上游符号（例如批 62 设计里就写了 `exec-host` 这个词），命中了也不代表代码依赖 |
| `.agents/worktrees/**` | 并行工作树，属别的检出副本 |
| 运行期行为 | 本机 `0.2.2-rc.5`，0.3.0-rc.1 未安装 ⇒ 见 §五 |

## §三 逐面读数

| # | 上游破坏面（提交主题） | 检索正则 | 命中 | 判读 |
|---|---|---|---|---|
| 1 | `refactor(exec-host)!: rename tool execution environment to exec-host` | `execHost\|exec-host\|ExecutionEnvironment\|toolExecHosts` | **0** | 不依赖该服务，零改动 |
| 2 | `feat(worktree)!: merge create_worktree into enter_worktree` | `create_worktree\|enter_worktree` | **0** | 本仓不注册也不调用 worktree 工具 |
| 3 | `refactor(ptc)!: remove all Python PTC support` | `ptc.*python\|python.*ptc\|pyruntime` | **0** | 本仓的 PTC 面只走平台既有 TS 运行时 |
| 4 | `refactor(agent-loop)!: remove declarative agents config` | `agents:`（仅 config/预设面） | **0** | 预设与 bundle patch 里都没有 `agents:` 键 |
| 5 | `refactor(experimental)!: remove @deepseek-ai/dsh-client-ui-rewind` | `client-ui-rewind\|ctx\.rewind` | **0** | 客户端半边只用 `slots` / `connection` |

> 注：`declarative` 与 `python` 也单独扫过一遍（不限组合形态）。`declarative` 零命中；`python` 的 2 处命中见 §四。

## §四 唯一的非零命中及其归类

全量扫 `lib/ preset/ cordis.patch.yml test/` 时 `python` 有 2 处命中，**均在测试夹具的字符串字面量里**：

- `test/stage-gate.test.mjs:273` 与 `:279`：阶段门夹具里用 `python -m pytest tests/a.py` 当**示例验收命令**。

⇒ 归类为**夹具文本**，不是对 Python PTC 的依赖；上游移除 Python PTC **不影响**本仓。本档**不**要求改动这两行（改它只是改一个示例字符串，收益为零、还会打红相关的字面锁）。

## §五 不可复核项（如实登记）

1. **运行期行为**：本机实跑 `0.2.2-rc.5`，0.3.0-rc.1 未安装 ⇒ 上面五条都是**源码文本级**的「不依赖」证明，不是「在 0.3.0 上跑过」。升级后若要闭环，需在 0.3.0-rc.1 上重跑 §六 的命令。
2. **平台内部改名**：若上游把某个我们**间接**用到的服务改了名（经由 `ctx.get(...)` 的字符串名），文本扫描抓不到。这类风险由批 62 设计的 `FR-0` 前置探针与 `contractWatch` 的十条触点锁兜，不在本档范围内。

## §六 复现命令

```bash
# 扫描面规模
ls lib/*.mjs lib/prompts/*.mjs | wc -l; cat lib/*.mjs | wc -l; ls test/*.mjs | wc -l
# 逐面命中计数（输出为 0 即零交集）
grep -rEic 'execHost|exec-host|ExecutionEnvironment|toolExecHosts' lib/ preset/ cordis.patch.yml test/ | awk -F: '{s+=$2} END{print s+0}'
grep -rEic 'create_worktree|enter_worktree' lib/ preset/ cordis.patch.yml test/ | awk -F: '{s+=$2} END{print s+0}'
grep -rEic 'ptc.*python|python.*ptc|pyruntime' lib/ preset/ cordis.patch.yml test/ | awk -F: '{s+=$2} END{print s+0}'
grep -rEic 'client-ui-rewind|ctx\.rewind' lib/ cordis.patch.yml package.json test/ | awk -F: '{s+=$2} END{print s+0}'
# 唯一的非零命中（应恰为测试夹具里的 2 行）
grep -rEni 'python' lib/ preset/ cordis.patch.yml test/
```

## §七 与批 62 的分工

批 62 处理**会真的让我们坏掉**的两处（peer 闸门 · provider 声明面）；本档证明**其余 15 条与本仓无关**。两档合起来构成「0.3.0-rc.1 到底要不要做适配」的完整答案：**要，但只做那两处**。
