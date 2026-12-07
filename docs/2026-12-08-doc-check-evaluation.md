# doc_check 评估（t-6）

<!-- doc-shape
count-marks: 项|处|条|档|值|步|腿
-->

> **状态**：评估结论——**不做**（不引入上游文档机检）
> **日期**：2026-12-08
> **触发**：backlog t-6（可选 · doc_check 评估）；用户 2026-12-08 明确 "t-13+t-6"
> **完成条件**（t-6）：`docs/` 下有评估结论（做/不做 + 理由）——本档即结论。

## §1 评估对象

上游 thincoder 的文档机检（doc check）面：文档宽度、引用可解析、TODO/台账、方法论布局等。其检查字面绑定上游的方法论档与工具名——其中若干字面在本仓**提示词六串锁**里是明令禁字（见 `lib/prompts/` 的禁字集与 `test/prompt-contract.test.mjs` 的静态锚）。

## §2 本仓现有面

- `test/doc-hygiene.test.mjs` T1–T4：U+FFFD 全仓、常设档 canary、六串负向 + 正向锚、失败后缀。
- `docs/test-lifecycle.md`：测试档登记、计数格、flake 表。
- `docs/README.md` 文档地图 + `doc-shape` 块 + `AGENTS.md` §五 文档卫生五条。
- 提示词六串锁：上游文档机检的若干检查字面在本仓是**禁字**，不能原样落地。

## §3 结论（不做）

1. **重叠**：宽度 / 引用 / TODO 类检查与本仓 doc-hygiene + README 地图 + test-lifecycle 重叠，边际收益低。
2. **撞锁**：上游文档机检的检查字面含本仓提示词禁字；引入要么撞锁、要么重写成另一套规则，成本 > 收益。
3. **依赖**：不新增脚本/依赖，保持本仓 doc-hygiene 为单一文档闸门。
4. **再评估条件**：若未来 docs 域扩展到自动检索/知识图谱，另开批次评估；当前不做。

## §4 验收

- 本档落 `docs/` 并在 `docs/README.md` 登记；`doc-hygiene` T1–T3 绿（T4 既存 CRLF）；t-6 完成。
