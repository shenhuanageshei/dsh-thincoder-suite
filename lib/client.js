// client.js — thincoder-suite 设置页「Thincoder」全局配置编辑器（二期，docs/2026-09-02-settings-ui-design.md §3.3）。
// 手写 CJS bundle（零构建）：以 dsh-client-modules 契约的 wrapper 形态注册（实施确认项 3 实证：
// 对照 dsh-super-injector 产物头部——window.__ModuleLoader__.load({id, factory})，factory(require)
// 返回 { inject, apply }）。React 经模块表 seed（web 壳 staticModules：react / react/jsx-runtime，
// dsh-web-frontend dist 实证）require——手写 React 组件零 tsdown。
//
// - inject = 服务名声明（apply 用到的 ctx 服务：slots / connection —— 与 ui-settings-models 的
//   exports.inject 形态一致；connection.api 提供官方 RPC llm.providers/llm.models（实施确认项 5：
//   不可用时降级文本输入 + 提示））。会话 id **不在 inject 里**：走宿主 props 的 `props.sessions` /
//   `props.useSessions` kit hook（主源，缺席降级——见 ThincoderPage 的注释；实施确认项 4）；
//   取不到 → 「复制 advisor_config 命令」文本框降级。
// - 注册：ctx.slots.inject('settings.section', () => ctx.slots.register({name, id:'thincoder',
//   order:40, label:()=> 'Thincoder', inject: () => ({ api, sessions })}, ThincoderPage))。
// - 页面数据流：进入 fetch('/thincoder-suite/api/config') → 表单（base/user/effective 来源标注）；
//   保存 PUT /config（校验内联报错）；恢复默认 DELETE /config；会话视图 GET /session?sessionId=，
//   应用到当前会话 POST /apply-session，恢复会话默认 DELETE /session。
// - 样式极简：只加一块 scoped <style>（thincoder-settings 前缀），继承设置面板容器。

window.__ModuleLoader__.load({
	id: "@dsh-external/dsh-thincoder-suite",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		//#region 依赖（seed 词，见 dsh-web-frontend staticModules：react）
		var React = require("react");
		var useState = React.useState;
		var useEffect = React.useEffect;
		var useCallback = React.useCallback;
		var useRef = React.useRef;
		//#endregion

		var API = "/thincoder-suite/api";
		var EFFORTS = ["off", "low", "medium", "high", "max"];
		var CODEX_PROXY_MODES = ["inherit", "none", "url"];
		var CODEX_AGENTSMD = ["respect", "disable", "clean-cwd"];
		var GROUP_KEYS = ["round1", "convergence"];
		var GROUP_LABEL = { round1: "Round 1（首次全量评审）", convergence: "收敛轮（Round 2+）" };
		var TIMEOUT_MIN = 1000;
		var TIMEOUT_MAX = 3600000;
		// R1 §3.6（D-01）：单次 LLM 输出预算合法区间（与后端 PUT 校验/运行时回落同规则）
		var MAX_OUTPUT_TOKENS_MIN = 4096;
		var MAX_OUTPUT_TOKENS_MAX = 65536;
		// 批 5（FR-CB5）：评审上下文窗口（contextTokens）合法区间——语义 = 模型窗口，
		// 不是判死线（与后端 lib/advisor.mjs 的 ADVISOR_CONTEXT_TOKENS_MIN/MAX 同源同值）
		var CONTEXT_TOKENS_MIN = 16384;
		var CONTEXT_TOKENS_MAX = 4194304;
		// R5 §7.2（D-27 / UI-5）：dsh 后台任务挂死兜底截止合法区间（与后端 PUT 校验同规则）
		var DSHS_BG_TIMEOUT_MIN = 60000;
		var DSHS_BG_TIMEOUT_MAX = 3600000;
		// D-29：两键此前只在 entry base 可改（设置页改不动）——本批并入白名单 + 表单字段。
		// 区间与 lib/config-store.mjs 的 isValidConsultTimeoutMs / isValidEngTokenTtlMs 同规则。
		var CONSULT_TIMEOUT_MIN = 30000;
		var CONSULT_TIMEOUT_MAX = 3600000;
		var ENG_TTL_MIN = 600000;
		var ENG_TTL_MAX = 2592000000;
		// 批 7（D-P4/D-P15）· 批 13（R-6）：三个「项目文档」声明键
		// （advisor.standardsDoc / advisor.documentMapDoc / advisor.criteriaDoc）。
		// 值是**字符串文档路径**，无「合法区间」语义 ⇒ **不加** min/max 常量（对齐既有无区间
		// 标量先例 engCoderMaxTokens）。
		var PROJECT_DOC_KEYS = ["standardsDoc", "documentMapDoc", "criteriaDoc"];
		// 批 36-补2（设计档 docs/2026-10-16-task-ledger-design.md §十七）：个人任务台账三键的表单常量。
		// ★ 这是**浏览器镜像**（形态与理由见下方 ledgerDraftErrors 的档内注释）：本 bundle 无法 import
		//   `lib/tasks.mjs` 的导出谓词（宿主只给 browser 静态模块表：react 等）⇒ 这四个值在后端有**同一
		//   份事实源**，由 `test/config-api.test.mjs` 的 C-L4 腿做**逐夹具行为等值锁 + 字面互锁**
		//   （两边一漂就红）。改这里必须同时看 `lib/tasks.mjs`：
		//   LEDGER_MODE_OPTIONS ⇄ LEDGER_MODES · LEDGER_MAX_DOC_PATHS ⇄ MAX_DOC_PATHS ·
		//   LEDGER_COPY_MAX_CHARS ⇄ isValidCopyTemplate 的长度上限 · LEDGER_DEFAULT_COPY_TEMPLATE ⇄ DEFAULT_COPY_TEMPLATE
		var LEDGER_MODE_OPTIONS = ["standalone", "off"];
		var LEDGER_MODE_LABEL = { standalone: "standalone（启用个人台账）", off: "off（关闭台账分区）" };
		var LEDGER_DEFAULT_MODE = "standalone";
		var LEDGER_MAX_DOC_PATHS = 8;
		var LEDGER_COPY_MAX_CHARS = 500;
		var LEDGER_DEFAULT_COPY_TEMPLATE = "说人话大白话，说清楚前因后果，给建议。";
		// 批36-补4（设计档 docs/2026-10-16-task-ledger-design.md §十九 §19.3）：设置页 4 个 tab。
		// ★ 顺序即展示顺序；首屏 = 常用（用户最常改的模型 / 档位 / 超时都在这里）。
		// ★ 组件 SettingsTabs 是**纯函数**（不持状态）——T-24 在测试里直接调用它断言
		//   「4 个 button[role=tab] + aria-selected 恰一个 true」，无需渲染整页。
		var SETTINGS_TABS = [
			{ id: "common", label: "常用" },
			{ id: "consult", label: "会诊" },
			{ id: "ledger", label: "任务台账" },
			{ id: "advanced", label: "高级" },
		];
		// 批36-补4（§19.5 / 腿 T-25）：时间字段的**单位表**（降序：挑单位时从大到小找第一个能整除的）。
		// 草稿里恒存**毫秒**（与既有校验 / 载荷 / busy 合并保留同一口径）；单位只影响显示与输入换算。
		var TIME_UNITS_SMH = [
			{ key: "h", label: "小时", ms: 3600000 },
			{ key: "m", label: "分钟", ms: 60000 },
			{ key: "s", label: "秒", ms: 1000 },
		];
		var TIME_UNITS_MHD = [
			{ key: "d", label: "天", ms: 86400000 },
			{ key: "h", label: "小时", ms: 3600000 },
			{ key: "m", label: "分钟", ms: 60000 },
		];

		function h(type, props) {
			var children = Array.prototype.slice.call(arguments, 2);
			return React.createElement.apply(React, [type, props || null].concat(children));
		}

		// ★ 批 58（FR-1 / 设计档 §四 D1「409 响应体与客户端契约」）：旧实现只回 body、**丢掉 HTTP status**
		//   ⇒ 客户端无法把 409 CONFIG_STALE 与普通业务失败分开。现在返回 { status, body }。
		function fetchJson(path, init) {
			return fetch(API + path, {
				headers: { "content-type": "application/json" },
				...init,
			}).then(function (r) {
				return r.json().catch(function () { return {}; }).then(function (body) { return { status: r.status, body: body }; });
			});
		}

		/** 同源请求 + 状态/错误归一（body 原样返回，附 status 供 409 判别；机器判别用 body.code）。 */
		function apiCall(method, path, body) {
			return fetchJson(path, body === undefined ? { method: method } : { method: method, body: JSON.stringify(body) })
				.then(function (r) {
					var b = (r && r.body && typeof r.body === "object") ? r.body : { ok: false };
					if (b.status === undefined) b.status = r ? r.status : 0;
					return b;
				})
				.catch(function (err) { return { ok: false, status: 0, error: String(err && err.message ? err.message : err) }; });
		}

		//#region 来源标注（U2：字段来源 = user 层字段定义 → 全局覆盖；base → entry base；否则回落默认）
		function hasPath(obj, parts) {
			var cur = obj;
			for (var i = 0; i < parts.length; i++) {
				if (!cur || typeof cur !== "object") return false;
				if (!(parts[i] in cur)) return false;
				cur = cur[parts[i]];
			}
			return true;
		}
		function fieldSource(base, user, parts) {
			if (hasPath(user, parts)) return "全局覆盖";
			if (hasPath(base, parts)) return "内置默认";
			return "默认";
		}
		//#endregion

		//#region 批 36-补2：个人任务台账三键的「文本 ↔ 数组」纯函数（设计档 §十七 §17.4 / §17.5 C-L3）
		//
		// ★★ 为什么这里是**镜像**而不是 import（**如实登记的设计缺口**）：本档是手写 CJS bundle，
		//    在浏览器里由 `window.__ModuleLoader__.load({factory})` 装载，factory 收到的 `require`
		//    只认宿主静态模块表（react / react-jsx-runtime 等）——**没有相对路径解析** ⇒ 无法 import
		//    `lib/ledger-config-text.mjs`（同档在 ENG_APP_SERVER_RUNNER_REFUSAL 处已写死这条事实：
		//    「浏览器 bundle 无法 import lib 的 mjs，故此处保留一份字面——两处必须同时改」）。
		//    ⇒ 规则的可执行单一源在 `lib/ledger-config-text.mjs`；这里是它的浏览器镜像，
		//      **行为等值由腿 C-L4 逐夹具机械锁死**（两边任一漂移 ⇒ 该腿红），常量字面亦互锁。
		// ★ 最终裁决永远是后端 PUT（本片段只产出「提前提示」，§17.3 决策 4）。

		/** 路径数组 ⇒ 多行文本（一行一个；空数组 ⇒ 空串）。 */
		function docPathsToText(paths) {
			var arr = Array.isArray(paths) ? paths.filter(function (p) { return typeof p === "string"; }) : [];
			return arr.join("\n");
		}

		/** 多行文本 ⇒ 路径数组（按 \r\n / \n 切、逐行 trim、去空行、保持顺序）。 */
		function textToDocPaths(text) {
			if (typeof text !== "string") return [];
			return text.split(/\r\n|\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
		}

		/**
		 * 路径清单的「保序去重」（批 44 / 台账 t-8；设计档 docs/2026-10-19-t8-docpaths-mirror-design.md §六）。
		 * ★ 本档是手写 CJS bundle，**无法 import** `lib/ledger-config-text.mjs`（宿主只给 react 等
		 *   静态模块表）⇒ 这里是规则源 `dedupePaths` 的**浏览器镜像**：`Array.from` 稠密化 → 只取字符串
		 *   → trim → 丢空 → **保序去重**（重复项只留首次出现）。改这里必须同改规则源
		 *   （腿 C-L4 行为等值 + T-9f 静态片段锁）。
		 */
		function dedupePaths(paths) {
			var src = Array.isArray(paths) ? Array.from(paths) : [];
			var out = [];
			var seen = new Set();
			for (var i = 0; i < src.length; i++) {
				var p = src[i];
				if (typeof p !== "string") continue;
				var t = p.trim();
				if (t === "") continue;
				if (seen.has(t)) continue;
				seen.add(t);
				out.push(t);
			}
			return out;
		}

		/** 前端**提前提示**（与后端同规则、不同朝向：这里只提示，后端才是裁决）。 */
		function ledgerDraftErrors(draft) {
			var d = draft && typeof draft === "object" && !Array.isArray(draft) ? draft : {};
			var ledger = d.ledger && typeof d.ledger === "object" && !Array.isArray(d.ledger) ? d.ledger : null;
			if (!ledger) return [];
			var errors = [];
			if (LEDGER_MODE_OPTIONS.indexOf(ledger.mode) === -1) {
				// ★ 文案里的闭集按**后端 `LEDGER_MODES` 的顺序**写（`off|standalone`），而**下拉选项**
				//   按「默认值在前」排（`standalone` / `off`，§17.4）——两者顺序不同是**有意的**：
				//   提示语必须与 `lib/ledger-config-text.mjs` 的同一条逐字相同（腿 C-L4 逐夹具比输出）。
				errors.push("ledger.mode 必须是 off|standalone（当前为 " + JSON.stringify(ledger.mode) + "）");
			}
			var paths = typeof ledger.docPathsText === "string" ? textToDocPaths(ledger.docPathsText) : ledger.docPaths;
			if (paths !== undefined && paths !== null) {
				// ★ 批 44（台账 t-8）FR-2：与规则源 `lib/ledger-config-text.mjs` 的 FR-1 **逐字同义** ——
				//   ① 非数组 ⇒ 独立文案；② 计数级（去重后）与 ③ 逐项级走**同一条 `else if` 链**。
				// ★ 为什么 ②/③ 必须短接（修复轮实测）：超上限时规则源的 `isValidDocPathList` 同样判 false
				//   ⇒ 两条独立 `if` 会**同时报两条**（单一源 2 条、镜像 1 条 ⇒ C-L4 红）。
				//   逐项判据用 `Array.from(paths)` **稠密化**：稀疏数组的空洞不得被 `every` 跳过
				//   （与规则源 `isValidDocPathList` 同口径；设计档 §九「稀疏数组 ⇒ 合法性拒」）。
				// ★ 逐项级（③）的**可达面**只有数组侧（批 44 修复轮 2 · 交付代码评审 #4）：文本形态先过
				//   `textToDocPaths`（逐行 trim + 去空行）⇒ 全空白文本得到 `[]` ⇒ 计数 0 且这是**合法**的
				//   ⇒ **0 条错误**；`[" "]` / `[42]` / 稀疏 `Array(9)` 这类不经 `textToDocPaths` 的数组才会到这里。
				if (!Array.isArray(paths)) {
					errors.push("ledger.docPaths 必须是路径清单（一行一个）");
				} else {
					var n = dedupePaths(paths).length;
					if (n > LEDGER_MAX_DOC_PATHS) {
						errors.push("ledger.docPaths 最多 " + LEDGER_MAX_DOC_PATHS + " 条（当前 " + n + " 条）");
					} else if (!(Array.from(paths).every(function (p) { return typeof p === "string" && p.trim() !== ""; }))) {
						errors.push("ledger.docPaths 的每一条都必须是非空路径（不要留只有空白的行）");
					}
				}
			}
			var tpl = ledger.copyTemplate;
			if (!(typeof tpl === "string" && tpl.trim() !== "" && tpl.length <= LEDGER_COPY_MAX_CHARS)) {
				var cur = typeof tpl === "string" ? tpl : "";
				errors.push("ledger.copyTemplate 不能为空且不得超过 " + LEDGER_COPY_MAX_CHARS + " 字（当前 " + cur.length + " 字）");
			}
			return errors;
		}

		/** 草稿 ledger 节 ⇒ PUT 载荷（纯形态转换；非法值**不静默修正**——交给后端拒）。 */
		function ledgerDraftToPayload(ledger) {
			var lg = ledger && typeof ledger === "object" && !Array.isArray(ledger) ? ledger : {};
			return {
				mode: lg.mode,
				docPaths: typeof lg.docPathsText === "string"
					? textToDocPaths(lg.docPathsText)
					: (Array.isArray(lg.docPaths) ? lg.docPaths.map(function (p) { return typeof p === "string" ? p.trim() : p; }) : []),
				copyTemplate: typeof lg.copyTemplate === "string" ? lg.copyTemplate : "",
			};
		}

		/** user 层 ledger 节 ⇒ 表单草稿（缺省/非法 ⇒ 内置默认，§17.4「空态」）。 */
		function ledgerToDraft(src) {
			var lg = src && typeof src === "object" && !Array.isArray(src) ? src : {};
			return {
				mode: LEDGER_MODE_OPTIONS.indexOf(lg.mode) !== -1 ? lg.mode : LEDGER_DEFAULT_MODE,
				docPathsText: Array.isArray(lg.docPaths)
					? docPathsToText(lg.docPaths.filter(function (p) { return typeof p === "string" && p.trim() !== ""; }))
					: "",
				copyTemplate: typeof lg.copyTemplate === "string" && lg.copyTemplate.trim() !== ""
					? lg.copyTemplate
					: LEDGER_DEFAULT_COPY_TEMPLATE,
			};
		}
		//#endregion

		//#region 内联校验（U3，与 host validateGlobalUserConfig 同规则；不重复后端实现）
		// 批 33（FR-1）：codex 行有两族 kind —— `codex-cli`（本地 CLI 子进程，可写）与
		// `codex-app-server`（平台 provider 的 app-server 传输面，**只读**）。二者在 UI 面的「免
		// provider/model 成对」「model/effort 走 codex 下拉」等判定上同族 ⇒ **判定族字面单点化**：
		// 凡「是不是 codex 行」一律经本函数（此前 9 处各写各的 `=== "codex-cli"`）。
		var CODEX_RUNNER_KINDS = ["codex-cli", "codex-app-server"];
		function isCodexRunnerKind(k) { return CODEX_RUNNER_KINDS.indexOf(k) !== -1; }
		// 批 49：antigravity CLI 行（隔离副本 + 写模式；isolation:"none" 才回旧档＝真实工作区 + 事后判定；免 provider/model 成对）。
		var ANTIGRAVITY_RUNNER_KIND = "antigravity-cli";
		var ANTIGRAVITY_EFFORTS = ["off", "low", "medium", "high", "xhigh", "max"];
		function isCliRunnerKind(k) { return isCodexRunnerKind(k) || k === ANTIGRAVITY_RUNNER_KIND; }
		function validateDraft(draft) {
			var errors = [];
			var advisor = draft.advisor || {};
			GROUP_KEYS.forEach(function (gk) {
				var g = advisor[gk] || {};
				// 一期 codex-runner / 批 33 / 批 49：CLI 族的组免 provider/model 成对（model 走对应下拉）
				if (isCliRunnerKind(g.runnerKind)) {
					if (g.runnerKind === ANTIGRAVITY_RUNNER_KIND && g.codexEffort && ANTIGRAVITY_EFFORTS.indexOf(g.codexEffort) === -1) {
						errors.push(gk + ".effort 必须是 " + ANTIGRAVITY_EFFORTS.join("|") + "（antigravity）");
					}
					return;
				}
				// 成对语义与解析链一致：只填一半 = 非法；都不填 = 该组回落（合法）；
				// 清空字段由 draftToPayload 发 null（删除 user 覆盖），此处只拦「只填一半」。
				if ((g.provider && !g.model) || (!g.provider && g.model)) {
					errors.push(gk + " 组：provider/model 必须成对填写（都不填则跟随解析链）");
				}
				if (g.effort && EFFORTS.indexOf(g.effort) === -1) errors.push(gk + ".effort 必须是 off|low|medium|high|max");
				if (g.timeoutMs !== "" && g.timeoutMs !== undefined && g.timeoutMs !== null) {
					var t = Number(g.timeoutMs);
					if (!Number.isFinite(t) || t < TIMEOUT_MIN || t > TIMEOUT_MAX || !Number.isInteger(t)) {
						errors.push(gk + ".timeoutMs 必须是 " + TIMEOUT_MIN + "~" + TIMEOUT_MAX + " 的整数（毫秒）");
					}
				}
			});
			if (draft.advisor && draft.advisor.includeProjectGuide !== undefined && typeof draft.advisor.includeProjectGuide !== "boolean") {
				errors.push("includeProjectGuide 必须是布尔值");
			}
			// R1 §3.6：maxOutputTokens 内联校验（与后端 PUT 校验同规则：4096..65536 整数）
			if (draft.advisor && draft.advisor.maxOutputTokens !== "" && draft.advisor.maxOutputTokens !== undefined && draft.advisor.maxOutputTokens !== null) {
				var mo = Number(draft.advisor.maxOutputTokens);
				if (!Number.isFinite(mo) || mo < MAX_OUTPUT_TOKENS_MIN || mo > MAX_OUTPUT_TOKENS_MAX || !Number.isInteger(mo)) {
					errors.push("advisor.maxOutputTokens 必须是 " + MAX_OUTPUT_TOKENS_MIN + "~" + MAX_OUTPUT_TOKENS_MAX + " 的整数（token）");
				}
			}
			// 批 5（FR-CB5）：contextTokens 内联校验（与后端 PUT 校验同规则：16384..4194304 整数；
			// 非法不静默丢——表单内联报错）
			if (draft.advisor && draft.advisor.contextTokens !== "" && draft.advisor.contextTokens !== undefined && draft.advisor.contextTokens !== null) {
				var cw = Number(draft.advisor.contextTokens);
				if (!Number.isFinite(cw) || cw < CONTEXT_TOKENS_MIN || cw > CONTEXT_TOKENS_MAX || !Number.isInteger(cw)) {
					errors.push("advisor.contextTokens 必须是 " + CONTEXT_TOKENS_MIN + "~" + CONTEXT_TOKENS_MAX + " 的整数（模型窗口 tokens）");
				}
			}
			// 批 7（D-P4/J11）· 批 13（R-6）：三个声明键都是**字符串文档路径**（无区间——D-P15）。
			// ★批 58：空串不是删除哨兵（PUT 会 400）；清空由 draftToPayload 发 null。这里只校验类型。
			PROJECT_DOC_KEYS.forEach(function (k) {
				var v = draft.advisor ? draft.advisor[k] : undefined;
				if (v !== undefined && v !== null && typeof v !== "string") {
					errors.push("advisor." + k + " 必须是文档路径字符串（相对会话 cwd）");
				}
			});
			(draft.consultModels || []).forEach(function (row, i) {
				// 一期 codex-runner / 批 33 / 批 49：CLI 族的行免 provider/model 成对
				if (isCliRunnerKind(row.runnerKind)) {
					if (row.runnerKind === ANTIGRAVITY_RUNNER_KIND && row.codexEffort && ANTIGRAVITY_EFFORTS.indexOf(row.codexEffort) === -1) {
						errors.push("模型池第 " + (i + 1) + " 行：effort 必须是 " + ANTIGRAVITY_EFFORTS.join("|") + "（antigravity）");
					}
					return;
				}
				// 半行（只填 provider 或 model）报错；全空行（刚「+ 添加模型」）静默跳过
				if ((row.provider && !row.model) || (!row.provider && row.model)) {
					errors.push("模型池第 " + (i + 1) + " 行：provider/model 必须成对（全空行保存时忽略）");
				}
				if (row.effort && EFFORTS.indexOf(row.effort) === -1) errors.push("模型池第 " + (i + 1) + " 行：effort 非法");
			});
			// codexCli 全局节（codex-cli 的行/组实际使用这些全局值；批 33：codex-app-server 行
			// **不消费**本节任何字段——它走平台 provider，只有 model/effort 入展示标签）
			if (draft.codexCli) {
				var cc = draft.codexCli;
				if (cc.proxyMode === "url") {
					var u = cc.proxyUrl || "";
					if (u.indexOf("http://") !== 0 && u.indexOf("https://") !== 0) errors.push("codexCli.proxyUrl 必须是 http(s) 开头的 URL（proxyMode=url 时必填）");
				}
				if (cc.defaultTimeoutMs !== "" && cc.defaultTimeoutMs !== undefined && cc.defaultTimeoutMs !== null) {
					var ct = Number(cc.defaultTimeoutMs);
					if (!Number.isFinite(ct) || ct < 30000 || ct > 3600000 || !Number.isInteger(ct)) {
						errors.push("codexCli.defaultTimeoutMs 必须是 30000~3600000 的整数（毫秒）");
					}
				}
				if (cc.idleTimeoutMs !== "" && cc.idleTimeoutMs !== undefined && cc.idleTimeoutMs !== null) {
					var it = Number(cc.idleTimeoutMs);
					if (!Number.isFinite(it) || it < 15000 || it > 3600000 || !Number.isInteger(it)) {
						errors.push("codexCli.idleTimeoutMs 必须是 15000~3600000 的整数（毫秒）");
					}
				}
				// UI-4（R2 §4.5/D-14，DP-3 默认 8）：全局 codex 并发上限
				if (cc.maxConcurrent !== "" && cc.maxConcurrent !== undefined && cc.maxConcurrent !== null) {
					var mc = Number(cc.maxConcurrent);
					if (!Number.isFinite(mc) || mc < 1 || mc > 64 || !Number.isInteger(mc)) {
						errors.push("codexCli.maxConcurrent 必须是 1~64 的整数");
					}
				}
				if (cc.engCoderRunner && cc.engCoderRunner !== "dsh" && cc.engCoderRunner !== "codex-cli" && cc.engCoderRunner !== "antigravity-cli") {
					// ★ 批 33（设计档 §8 负向腿 / §9 守卫行）：具名拒绝只读通道——与 host 侧 PUT 的
					// 拒绝文案**同一句语义**（`lib/index.mjs` 的 ENG_APP_SERVER_RUNNER_REFUSAL；
					// 浏览器 bundle 无法 import lib 的 mjs，故此处保留一份字面——两处必须同时改）。
					if (cc.engCoderRunner === "codex-app-server") {
						errors.push("codexCli.engCoderRunner 不接受 codex-app-server：本通道只读、不可用于写任务（平台无人值守对审批一律拒绝/cancel）——eng_coder 请改回 codex-cli（本地 Codex CLI 写沙箱）或 dsh");
					} else {
						errors.push("codexCli.engCoderRunner 必须是 dsh|codex-cli|antigravity-cli");
					}
				}
			}
			if (draft.engCoderMaxTokens !== "" && draft.engCoderMaxTokens !== undefined && draft.engCoderMaxTokens !== null) {
				var mt = Number(draft.engCoderMaxTokens);
				if (!Number.isFinite(mt) || mt <= 0 || !Number.isInteger(mt)) errors.push("engCoderMaxTokens 必须是正整数");
			}
			// 批 49：antigravityCli 全局节（与后端 PUT 校验同规则；前端只做镜像，最终裁决是后端）
			// 结构纠正（第三轮代码评审 🟡 #1）：本块**不得**嵌在上面的 engCoderMaxTokens 条件里——
			// 该字段为空时（用户清空 / base 未设）也必须执行，否则非法 proxyUrl 等值会被前端放行。
			if (draft.antigravityCli) {
				var ag = draft.antigravityCli;
				if (ag.executable && /[&|;<>()^%!?`*\"]/.test(ag.executable)) {
					errors.push("antigravityCli.executable 不得含 shell 元字符（需指向 agy.exe）");
				}
				if (ag.proxyUrl && ag.proxyUrl.indexOf("http://") !== 0 && ag.proxyUrl.indexOf("https://") !== 0) {
					errors.push("antigravityCli.proxyUrl 必须是 http(s) 开头的 URL");
				}
				if (ag.proxyProbeTimeoutMs !== "" && ag.proxyProbeTimeoutMs !== undefined && ag.proxyProbeTimeoutMs !== null) {
					var apt = Number(ag.proxyProbeTimeoutMs);
					if (!Number.isFinite(apt) || apt < 200 || apt > 3000 || !Number.isInteger(apt)) errors.push("antigravityCli.proxyProbeTimeoutMs 必须是 200~3000 的整数");
				}
				if (ag.defaultTimeoutMs !== "" && ag.defaultTimeoutMs !== undefined && ag.defaultTimeoutMs !== null) {
					var adt = Number(ag.defaultTimeoutMs);
					if (!Number.isFinite(adt) || adt < 30000 || adt > 3600000 || !Number.isInteger(adt)) errors.push("antigravityCli.defaultTimeoutMs 必须是 30000~3600000 的整数（毫秒）");
				}
				if (ag.idleTimeoutMs !== "" && ag.idleTimeoutMs !== undefined && ag.idleTimeoutMs !== null) {
					var ait = Number(ag.idleTimeoutMs);
					if (!Number.isFinite(ait) || ait < 0 || (ait !== 0 && ait < 15000) || ait > 3600000 || !Number.isInteger(ait)) errors.push("antigravityCli.idleTimeoutMs 必须是 0（关）或 15000~3600000 的整数");
				}
				if (ag.maxConcurrent !== "" && ag.maxConcurrent !== undefined && ag.maxConcurrent !== null) {
					var amc = Number(ag.maxConcurrent);
					if (!Number.isFinite(amc) || amc < 1 || amc > 64 || !Number.isInteger(amc)) errors.push("antigravityCli.maxConcurrent 必须是 1~64 的整数");
				}
				if (ag.effort && ANTIGRAVITY_EFFORTS.indexOf(ag.effort) === -1) errors.push("antigravityCli.effort 必须是 " + ANTIGRAVITY_EFFORTS.join("|"));
				// 修复轮 #4（第 1 轮代码评审 🟡 #4）：`isolation` 是后端闭集（copy|none），前端只做提前提示，
				// 最终裁决仍是后端 PUT；空串 = 未设（保存时发 null 删除 user 覆盖，回落默认 copy）。
				if (ag.isolation && ag.isolation !== "copy" && ag.isolation !== "none") errors.push("antigravityCli.isolation 必须是 copy|none");
				if (ag.agentsMdPolicy && ag.agentsMdPolicy !== "respect" && ag.agentsMdPolicy !== "disable") errors.push("antigravityCli.agentsMdPolicy 必须是 respect|disable");
			}
			if (draft.engCoderEffort && EFFORTS.indexOf(draft.engCoderEffort) === -1) {
				errors.push("engCoderEffort 必须是 off|low|medium|high|max");
			}
			// UI-5（R5 §7.2/D-27）：dsh 后台任务挂死兜底截止（与后端 PUT 校验同规则：60000..3600000 整数）
			if (draft.dshBackgroundTimeoutMs !== "" && draft.dshBackgroundTimeoutMs !== undefined && draft.dshBackgroundTimeoutMs !== null) {
				var dt = Number(draft.dshBackgroundTimeoutMs);
				if (!Number.isFinite(dt) || dt < DSHS_BG_TIMEOUT_MIN || dt > DSHS_BG_TIMEOUT_MAX || !Number.isInteger(dt)) {
					errors.push("dshBackgroundTimeoutMs 必须是 " + DSHS_BG_TIMEOUT_MIN + "~" + DSHS_BG_TIMEOUT_MAX + " 的整数（毫秒）");
				}
			}
			// D-29：consultTimeoutMs（会诊看门狗）/ engTokenTtlMs（design token 有效期）
			if (draft.consultTimeoutMs !== "" && draft.consultTimeoutMs !== undefined && draft.consultTimeoutMs !== null) {
				var ct = Number(draft.consultTimeoutMs);
				if (!Number.isFinite(ct) || ct < CONSULT_TIMEOUT_MIN || ct > CONSULT_TIMEOUT_MAX || !Number.isInteger(ct)) {
					errors.push("consultTimeoutMs 必须是 " + CONSULT_TIMEOUT_MIN + "~" + CONSULT_TIMEOUT_MAX + " 的整数（毫秒）");
				}
			}
			if (draft.engTokenTtlMs !== "" && draft.engTokenTtlMs !== undefined && draft.engTokenTtlMs !== null) {
				var et = Number(draft.engTokenTtlMs);
				if (!Number.isFinite(et) || et < ENG_TTL_MIN || et > ENG_TTL_MAX || !Number.isInteger(et)) {
					errors.push("engTokenTtlMs 必须是 " + ENG_TTL_MIN + "~" + ENG_TTL_MAX + " 的整数（毫秒）");
				}
			}
			return errors;
		}

		/** 草稿 → PUT /config 载荷（深合并：未触碰的键省略 = 保留；清除 = 发 null；池行按 poolDirty 显式表达）。 */
		/** 组/池行 → runner 字段（draft 扁平字段 runnerKind/codexModel/codexEffort → schema 形态）。 */
		function runnerFromDraft(g) {
			// 批 33：app-server 行也走 codex 下拉（model/effort **只入展示标签**——后端 FR-4 会如实
			// 告知「本通道不消费」；此处保留字段是为了**往返不丢**用户在 codex-cli 行上已配的值）。
			if (isCliRunnerKind(g.runnerKind)) {
				var runner = { kind: g.runnerKind };
				if (g.codexModel) runner.model = g.codexModel;
				if (g.codexEffort) runner.effort = g.codexEffort;
				return runner;
			}
			if (g.runnerKind === "dsh") return "dsh";
			return undefined;
		}

		function draftToPayload(draft) {
			var advisor = {};
			GROUP_KEYS.forEach(function (gk) {
				var g = draft.advisor[gk] || {};
				var out = {};
				// ★ 批 58（FR-1 / 设计档 §四 UI 契约表）：清空一栏 = 发 **null**（删除该 user 层键、回落 base），
				//   不再是「空字段不发送」（深合并下不发 = 保留旧值，用户永远清不掉）。null 的透传层级 =
				//   advisor.<组>.<字段> 与 advisor.<组>.runner.<子键>（服务端逐层放行，其余层级 400）。
				if (isCliRunnerKind(g.runnerKind)) {
					var runner = runnerFromDraft(g) || { kind: g.runnerKind };
					// CLI 行内两键同样发嵌套 null（清空 = 删除 runner.model / runner.effort）。
					runner.model = g.codexModel ? g.codexModel : null;
					runner.effort = g.codexEffort ? g.codexEffort : null;
					out.runner = runner;
					// 切到 CLI 前若曾配过 provider/model，一并删除（否则残留旧路由值）。
					out.provider = null;
					out.model = null;
				} else if (g.runnerKind === "dsh") {
					// ★ AG-34：切回 dsh 必须**真的发出去**（服务端 sanitizeGroup 已放行 "dsh"）。
					out.runner = "dsh";
					out.provider = g.provider ? g.provider : null;
					out.model = g.model ? g.model : null;
				} else {
					out.runner = null;
					out.provider = g.provider ? g.provider : null;
					out.model = g.model ? g.model : null;
				}
				out.effort = g.effort ? g.effort : null;
				out.timeoutMs = (g.timeoutMs === "" || g.timeoutMs === undefined || g.timeoutMs === null) ? null : Number(g.timeoutMs);
				// 组对象**总是**发出：全空 = 全 null 补丁（服务端递归空补丁 ⇒ 零改动，不物化空节）。
				advisor[gk] = out;
			});
			if (draft.advisor && typeof draft.advisor.includeProjectGuide === "boolean") advisor.includeProjectGuide = draft.advisor.includeProjectGuide;
			// R1 §3.6 / 批 5（FR-CB5）：maxOutputTokens / contextTokens（★ 批 58：清空 = null 删除 user 键；
			//   数字 0 不在值域内，不需要区分「0 与空」）
			advisor.maxOutputTokens = (!draft.advisor || draft.advisor.maxOutputTokens === "" || draft.advisor.maxOutputTokens === undefined || draft.advisor.maxOutputTokens === null) ? null : Number(draft.advisor.maxOutputTokens);
			advisor.contextTokens = (!draft.advisor || draft.advisor.contextTokens === "" || draft.advisor.contextTokens === undefined || draft.advisor.contextTokens === null) ? null : Number(draft.advisor.contextTokens);
			// 批 7（J11/AC-P12c）· 批 13（R-6）：三个声明键——★ 批 58：清空发 **null**（删除该 user 键），
			//   空串已不再是删除哨兵（服务端对空串 400）。只有**纯空白**跳过（§6.7 面⑥：纯空白 = 否，
			//   不是撤销；服务端也会以「非文档路径」400 拒它——客户端先滤掉）。
			PROJECT_DOC_KEYS.forEach(function (k) {
				var v = draft.advisor ? draft.advisor[k] : undefined;
				if (typeof v !== "string") return;
				// ★ 批 58（AG-36，语义翻案）：清空发 **null**（删除该 user 键）；空串已不再是删除哨兵
				//   （服务端对空串 400）——旧写法「空串照发」会得到一个必然失败的保存。
				if (v === "") advisor[k] = null;            // 清空 = 删除 user 覆盖
				else if (v.trim() !== "") advisor[k] = v;   // 纯空白跳过（既非声明也不是清空）
			});
			var config = {};
			if (Object.keys(advisor).length > 0) config.advisor = advisor;
			// 评审 #4：池被用户动过（增/删/改）才发——完整行过滤后整体替换；全删 = 显式清空 []
			if (draft.poolDirty) {
				config.consultModels = (draft.consultModels || []).filter(function (r) {
					if (isCliRunnerKind(r.runnerKind)) return true;
					return r.provider && r.model;
				}).map(function (r) {
					var out = {};
					var runner = runnerFromDraft(r);
					if (runner !== undefined) out.runner = runner;
					if (!isCliRunnerKind(r.runnerKind)) {
						out.provider = r.provider;
						out.model = r.model;
					}
					if (r.effort) out.effort = r.effort;
					return out;
				});
			}
			// ★ 批 58（FR-1 / 设计档 §四 UI 契约表）：顶层数值/枚举键**清空 = null**（删除该 user 键、回落
			//   base/内置缺省）。旧写法「空字段不发送」在整份替换时代等效于删除；深合并下它等于「保留旧值」，
			//   用户永远清不掉。数字 0 / 字符串 "0" 仍是合法值（idleTimeoutMs: 0 = 关，不是空）。
			config.engCoderMaxTokens = (draft.engCoderMaxTokens === "" || draft.engCoderMaxTokens === undefined || draft.engCoderMaxTokens === null) ? null : Number(draft.engCoderMaxTokens);
			config.engCoderEffort = draft.engCoderEffort ? draft.engCoderEffort : null;
			// UI-5（R5 §7.2）：dsh 后台任务挂死兜底截止
			config.dshBackgroundTimeoutMs = (draft.dshBackgroundTimeoutMs === "" || draft.dshBackgroundTimeoutMs === undefined || draft.dshBackgroundTimeoutMs === null) ? null : Number(draft.dshBackgroundTimeoutMs);
			// D-29：consultTimeoutMs / engTokenTtlMs
			config.consultTimeoutMs = (draft.consultTimeoutMs === "" || draft.consultTimeoutMs === undefined || draft.consultTimeoutMs === null) ? null : Number(draft.consultTimeoutMs);
			config.engTokenTtlMs = (draft.engTokenTtlMs === "" || draft.engTokenTtlMs === undefined || draft.engTokenTtlMs === null) ? null : Number(draft.engTokenTtlMs);
			// codexCli 全局节：被编辑过（codexDirty）才发
			if (draft.codexDirty && draft.codexCli) {
				var cc = draft.codexCli;
				var ccOut = {};
				// ★ 批 58：本节 dirty ⇒ 逐字段发（清空 = null 删除 user 覆盖；未触碰字段由深合并保留）。
				ccOut.executable = cc.executable ? cc.executable : null;
				ccOut.model = cc.model ? cc.model : null;
				ccOut.proxyMode = cc.proxyMode ? cc.proxyMode : null;
				ccOut.proxyUrl = cc.proxyUrl ? cc.proxyUrl : null;
				ccOut.agentsMdPolicy = cc.agentsMdPolicy ? cc.agentsMdPolicy : null;
				ccOut.defaultTimeoutMs = (cc.defaultTimeoutMs === "" || cc.defaultTimeoutMs === undefined || cc.defaultTimeoutMs === null) ? null : Number(cc.defaultTimeoutMs);
				ccOut.budgetCapMs = (cc.budgetCapMs === "" || cc.budgetCapMs === undefined || cc.budgetCapMs === null) ? null : Number(cc.budgetCapMs);
				ccOut.idleTimeoutMs = (cc.idleTimeoutMs === "" || cc.idleTimeoutMs === undefined || cc.idleTimeoutMs === null) ? null : Number(cc.idleTimeoutMs);
				// UI-4（R2 §4.5/D-14）：全局 codex 进程上限
				ccOut.maxConcurrent = (cc.maxConcurrent === "" || cc.maxConcurrent === undefined || cc.maxConcurrent === null) ? null : Number(cc.maxConcurrent);
				ccOut.engCoderRunner = cc.engCoderRunner ? cc.engCoderRunner : null;
				if (Object.keys(ccOut).length > 0) config.codexCli = ccOut;
			}
			// 批 49：antigravityCli 全局节（antigravityDirty = 只提交被编辑过的字段；与 codex 节同款）
			if (draft.antigravityDirty && draft.antigravityCli) {
				var ag = draft.antigravityCli;
				var agOut = {};
				// ★ 批 58：本节 dirty ⇒ 逐字段发（清空 = null 删除 user 覆盖；未触碰字段由深合并保留）。
				agOut.executable = ag.executable ? ag.executable : null;
				agOut.proxyUrl = ag.proxyUrl ? ag.proxyUrl : null;
				agOut.model = ag.model ? ag.model : null;
				agOut.effort = ag.effort ? ag.effort : null;
				agOut.agentsMdPolicy = ag.agentsMdPolicy ? ag.agentsMdPolicy : null;
				agOut.proxyProbeTimeoutMs = (ag.proxyProbeTimeoutMs === "" || ag.proxyProbeTimeoutMs === undefined || ag.proxyProbeTimeoutMs === null) ? null : Number(ag.proxyProbeTimeoutMs);
				agOut.defaultTimeoutMs = (ag.defaultTimeoutMs === "" || ag.defaultTimeoutMs === undefined || ag.defaultTimeoutMs === null) ? null : Number(ag.defaultTimeoutMs);
				agOut.idleTimeoutMs = (ag.idleTimeoutMs === "" || ag.idleTimeoutMs === undefined || ag.idleTimeoutMs === null) ? null : Number(ag.idleTimeoutMs);
				agOut.maxConcurrent = (ag.maxConcurrent === "" || ag.maxConcurrent === undefined || ag.maxConcurrent === null) ? null : Number(ag.maxConcurrent);
				if (typeof ag.strictReadOnly === "boolean") agOut.strictReadOnly = ag.strictReadOnly;
				// ★ 修复轮 #4（第 1 轮代码评审 🟡 #4）：`isolation` 必须进**写盘**字段表——旧实现漏了它，
				// 用户只要在设置页保存一次（本节 dirty ⇒ 逐字段发补丁），手配的 isolation 就被抹掉。
				agOut.isolation = ag.isolation ? ag.isolation : null; // ★ 批 58：清空 = 删除（回落默认 copy）
				if (Object.keys(agOut).length > 0) config.antigravityCli = agOut;
			}
			// 批 36-补2（设计档 §十七 §17.4）：个人任务台账三键 —— **只有被用户动过（ledgerDirty）才发**。
			// 沿用本函数既有纪律（codexDirty / poolDirty 同款）：user 层原本没有 `ledger` 时，
			// 「什么都没改就保存」**不得**把内置默认物化进 user 层——那会把「未在 user 配置中显式设置」
			// 变成「显式设置」，本卡片的空态标注随之变成一句谎（§17.4「空态」）。
			// ★ `ledger` 已在服务端 `topAllowed` 白名单内（U3c2 的「可产出键 ⊆ 白名单」锁盯着这一行）。
			if (draft.ledgerDirty && draft.ledger) {
				config.ledger = ledgerDraftToPayload(draft.ledger);
			}
			return config;
		}

		/** effective → 表单草稿（空 = 未设/回落，供用户补全）。 */
		function effectiveToDraft(effective) {
			var a = effective && effective.advisor ? effective.advisor : {};
			function group(g) {
				g = g || {};
				return {
					provider: typeof g.provider === "string" ? g.provider : "",
					model: typeof g.model === "string" ? g.model : "",
					effort: typeof g.effort === "string" ? g.effort : "",
					timeoutMs: typeof g.timeoutMs === "number" ? String(g.timeoutMs) : "",
					// 评审 C1：runner 契约允许字符串简写（"dsh"/"codex-cli"/"codex-app-server"）——
					// 归一化两种形态，否则字符串形态加载时显示为默认 dsh、保存时丢失 codex 行
					runnerKind: (function () {
						var rk = g.runner ? (typeof g.runner === "string" ? g.runner : g.runner.kind) : "";
						return (isCliRunnerKind(rk) || rk === "dsh") ? rk : "";
					})(),
					codexModel: g.runner && typeof g.runner === "object" && typeof g.runner.model === "string" ? g.runner.model : "",
					codexEffort: g.runner && typeof g.runner === "object" && typeof g.runner.effort === "string" ? g.runner.effort : "",
				};
			}
			var ccSrc = (effective && effective.codexCli && typeof effective.codexCli === "object") ? effective.codexCli : {};
			// 批 49：antigravityCli 节的草稿来源（空 = 未设/回落内置默认）。
			var agSrc = (effective && effective.antigravityCli && typeof effective.antigravityCli === "object") ? effective.antigravityCli : {};
			return {
				advisor: {
					round1: group(a.round1),
					convergence: group(a.convergence),
					includeProjectGuide: typeof a.includeProjectGuide === "boolean" ? a.includeProjectGuide : false,
					// R1 §3.6：单次 LLM 输出预算（D-01 空响应治理——推理型模型烧光输出预算的独立旋钮）
					maxOutputTokens: typeof a.maxOutputTokens === "number" ? String(a.maxOutputTokens) : "",
					// 批 5（FR-CB5）：上下文窗口（空串 = 未配 → 评审时自动跟随模型；非数字同样视为未配）
					contextTokens: typeof a.contextTokens === "number" ? String(a.contextTokens) : "",
					// 批 7（D-P4）· 批 13（R-6）：三个声明键（字符串路径；缺省 = 未声明 → 注入器走显式降级句）
					standardsDoc: typeof a.standardsDoc === "string" ? a.standardsDoc : "",
					documentMapDoc: typeof a.documentMapDoc === "string" ? a.documentMapDoc : "",
					criteriaDoc: typeof a.criteriaDoc === "string" ? a.criteriaDoc : "",
				},
				// 池行扁平化：runner 对象/字符串 → runnerKind/codexModel/codexEffort 草稿字段（评审 C1 同源）
				consultModels: (Array.isArray(effective && effective.consultModels) ? effective.consultModels : []).map(function (r) {
					var rk = r && r.runner ? (typeof r.runner === "string" ? r.runner : r.runner.kind) : "";
					var flat = {
						provider: r && typeof r.provider === "string" ? r.provider : "",
						model: r && typeof r.model === "string" ? r.model : "",
						effort: r && typeof r.effort === "string" ? r.effort : "",
						runnerKind: (isCliRunnerKind(rk) || rk === "dsh") ? rk : "", codexModel: "", codexEffort: "",
					};
					if (isCliRunnerKind(rk) && r.runner && typeof r.runner === "object") {
						flat.codexModel = typeof r.runner.model === "string" ? r.runner.model : "";
						flat.codexEffort = typeof r.runner.effort === "string" ? r.runner.effort : "";
					}
					return flat;
				}),
				engCoderMaxTokens: effective && effective.engCoderMaxTokens !== undefined ? String(effective.engCoderMaxTokens) : "",
				engCoderEffort: effective && typeof effective.engCoderEffort === "string" ? effective.engCoderEffort : "",
				// UI-5（R5 §7.2）：dsh 后台任务挂死兜底截止（顶层全局字段——effective 数字 → 表单串）
				dshBackgroundTimeoutMs: effective && effective.dshBackgroundTimeoutMs !== undefined ? String(effective.dshBackgroundTimeoutMs) : "",
				// D-29：consultTimeoutMs / engTokenTtlMs（顶层全局字段——effective 数字 → 表单串）
				consultTimeoutMs: effective && effective.consultTimeoutMs !== undefined ? String(effective.consultTimeoutMs) : "",
				engTokenTtlMs: effective && effective.engTokenTtlMs !== undefined ? String(effective.engTokenTtlMs) : "",
				codexCli: {
					executable: typeof ccSrc.executable === "string" ? ccSrc.executable : "",
					model: typeof ccSrc.model === "string" ? ccSrc.model : "",
					proxyMode: typeof ccSrc.proxyMode === "string" ? ccSrc.proxyMode : "",
					proxyUrl: typeof ccSrc.proxyUrl === "string" ? ccSrc.proxyUrl : "",
					agentsMdPolicy: typeof ccSrc.agentsMdPolicy === "string" ? ccSrc.agentsMdPolicy : "",
					defaultTimeoutMs: typeof ccSrc.defaultTimeoutMs === "number" ? String(ccSrc.defaultTimeoutMs) : "",
					budgetCapMs: typeof ccSrc.budgetCapMs === "number" ? String(ccSrc.budgetCapMs) : "",
					idleTimeoutMs: typeof ccSrc.idleTimeoutMs === "number" ? String(ccSrc.idleTimeoutMs) : "",
					// UI-4（R2 §4.5/D-14）：全局 codex 并发上限（缺省 8）
					maxConcurrent: typeof ccSrc.maxConcurrent === "number" ? String(ccSrc.maxConcurrent) : "",
					engCoderRunner: typeof ccSrc.engCoderRunner === "string" ? ccSrc.engCoderRunner : "",
				},
				antigravityCli: {
					executable: typeof agSrc.executable === "string" ? agSrc.executable : "",
					proxyUrl: typeof agSrc.proxyUrl === "string" ? agSrc.proxyUrl : "",
					proxyProbeTimeoutMs: typeof agSrc.proxyProbeTimeoutMs === "number" ? String(agSrc.proxyProbeTimeoutMs) : "",
					model: typeof agSrc.model === "string" ? agSrc.model : "",
					effort: typeof agSrc.effort === "string" ? agSrc.effort : "",
					defaultTimeoutMs: typeof agSrc.defaultTimeoutMs === "number" ? String(agSrc.defaultTimeoutMs) : "",
					idleTimeoutMs: typeof agSrc.idleTimeoutMs === "number" ? String(agSrc.idleTimeoutMs) : "",
					maxConcurrent: typeof agSrc.maxConcurrent === "number" ? String(agSrc.maxConcurrent) : "",
					strictReadOnly: agSrc.strictReadOnly === true,
					// ★ 修复轮 #4（第 1 轮代码评审 🟡 #4）：`isolation` 必须进**草稿播种**——否则手配值在
					// UI 里不可见，任何一次保存都会把它整体替换掉（空串 = 未设，回落默认 copy）。
					isolation: (agSrc.isolation === "copy" || agSrc.isolation === "none") ? agSrc.isolation : "",
					agentsMdPolicy: typeof agSrc.agentsMdPolicy === "string" ? agSrc.agentsMdPolicy : "",
				},
				// 批 36-补2（设计档 §十七 §17.4）：个人任务台账三键。**从传入的层播种**——本函数在
				// refreshView 里的实参就是 `user` 层（评审 #8：base 值不预填，避免「无改动保存把 base
				// 快照进 user 层」）；user 层没有 `ledger` ⇒ 显示**内置默认**（§17.4 空态，标注在卡片上）。
				ledger: ledgerToDraft(effective && effective.ledger),
				// 没动过就不发（见 draftToPayload 的同名注释）
				ledgerDirty: false,
				codexDirty: false,
				antigravityDirty: false,
			};
		}

		/** UI-3（R4/D-12）：保存后草稿合并——未触碰字段重放服务端新值（seeded），busy 窗口内
		 *  触碰的字段保留用户值（cur）。touched = 路径表：
		 *  - 标量字段按点路径：如 "advisor.round1.provider" / "advisor.includeProjectGuide" /
		 *    "engCoderEffort" / "dshBackgroundTimeoutMs"（R5 UI-5）/ "codexCli.proxyUrl" / "codexCli"（整节——结构上 codexCli 无增删行，
		 *    整节触碰仅防御性保留）；
		 *  - 池（consultModels）按整池保留：行字段（runnerKind/provider/model/effort/…）结构互相关联
		 *    （runner 切换隐藏 dsh 字段、保存侧净化会过滤空行重排索引），按行索引逐字段保留会在
		 *    行序漂移时错位——整池保留 + poolDirty=true（未触碰行的值本就等于保存值，行为等价）。
		 *  保留任何 codexCli/池字段时同步置 codexDirty/poolDirty（否则下次保存静默不发该节，
		 *  保留的编辑永远落不了盘）。
		 *  组字段的派生重置（provider 变更清 model、codexModel 变更清 codexEffort）在触碰记录侧
		 *  一并标记（见 setGroupField）——保留用户 provider 而重放服务端 model 会拼出不匹配对。
		 */
		function mergeDraftPreservingTouched(seeded, cur, touched) {
			if (!cur || typeof cur !== "object") return seeded;
			var next = JSON.parse(JSON.stringify(seeded));
			var curOf = function (parts, fallback) {
				var v = cur;
				for (var i = 0; i < parts.length; i++) {
					if (!v || typeof v !== "object") return fallback;
					v = v[parts[i]];
				}
				return v === undefined ? fallback : v;
			};
			var setOf = function (parts, value) {
				var v = next;
				for (var i = 0; i < parts.length - 1; i++) {
					if (!v[parts[i]] || typeof v[parts[i]] !== "object") v[parts[i]] = {};
					v = v[parts[i]];
				}
				v[parts[parts.length - 1]] = value;
			};
			GROUP_KEYS.forEach(function (gk) {
				["provider", "model", "effort", "timeoutMs", "runnerKind", "codexModel", "codexEffort"].forEach(function (f) {
					if (touched["advisor." + gk + "." + f]) {
						setOf(["advisor", gk, f], curOf(["advisor", gk, f], ""));
					}
				});
			});
			if (touched["advisor.includeProjectGuide"]) {
				setOf(["advisor", "includeProjectGuide"], !!curOf(["advisor", "includeProjectGuide"], false));
			}
			if (touched["advisor.maxOutputTokens"]) {
				setOf(["advisor", "maxOutputTokens"], curOf(["advisor", "maxOutputTokens"], ""));
			}
			// 批 5（FR-CB5）：清空 = 删除该键（回落自动跟随模型窗口——与既有 touched/setOf 机制一致）
			if (touched["advisor.contextTokens"]) {
				setOf(["advisor", "contextTokens"], curOf(["advisor", "contextTokens"], ""));
			}
			// 批 7（D-P4/J11）· 批 13（R-6）：三个声明键——清空 = 撤销声明（下一次保存发 null ⇒ 服务端删键）
			PROJECT_DOC_KEYS.forEach(function (k) {
				if (touched["advisor." + k]) {
					setOf(["advisor", k], curOf(["advisor", k], ""));
				}
			});
			if (touched["engCoderMaxTokens"]) next.engCoderMaxTokens = curOf(["engCoderMaxTokens"], "");
			if (touched["engCoderEffort"]) next.engCoderEffort = curOf(["engCoderEffort"], "");
			if (touched["dshBackgroundTimeoutMs"]) next.dshBackgroundTimeoutMs = curOf(["dshBackgroundTimeoutMs"], ""); // R5 UI-5：busy 窗口内的编辑保留
			if (touched["consultTimeoutMs"]) next.consultTimeoutMs = curOf(["consultTimeoutMs"], ""); // D-29：busy 窗口内的编辑保留
			if (touched["engTokenTtlMs"]) next.engTokenTtlMs = curOf(["engTokenTtlMs"], "");         // D-29：同上
			var ccTouched = touched["codexCli"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("codexCli.") === 0; });
			if (ccTouched) {
				if (touched["codexCli"]) {
					next.codexCli = JSON.parse(JSON.stringify(cur.codexCli || {}));
				} else {
					["executable", "model", "proxyMode", "proxyUrl", "agentsMdPolicy", "defaultTimeoutMs", "budgetCapMs", "idleTimeoutMs", "maxConcurrent", "engCoderRunner"].forEach(function (f) {
						if (touched["codexCli." + f]) next.codexCli[f] = curOf(["codexCli", f], "");
					});
				}
				next.codexDirty = true; // 保留的编辑必须随下次保存发出（否则永远落不了盘）
			}
			var agTouched = touched["antigravityCli"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("antigravityCli.") === 0; });
			if (agTouched) {
				if (touched["antigravityCli"]) {
					next.antigravityCli = JSON.parse(JSON.stringify(cur.antigravityCli || {}));
				} else {
					// ★ 修复轮 #4：busy 窗口保留清单与上面两张字段表**同一份**（漏一项 = 编辑被服务端值覆盖）。
					["executable", "proxyUrl", "proxyProbeTimeoutMs", "model", "effort", "defaultTimeoutMs", "idleTimeoutMs", "maxConcurrent", "strictReadOnly", "isolation", "agentsMdPolicy"].forEach(function (f) {
						if (touched["antigravityCli." + f]) next.antigravityCli[f] = curOf(["antigravityCli", f], "");
					});
				}
				next.antigravityDirty = true;
			}
			if (touched["consultModels"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("consultModels") === 0; })) {
				next.consultModels = JSON.parse(JSON.stringify(Array.isArray(cur.consultModels) ? cur.consultModels : []));
				next.poolDirty = true; // 同上：整池保留 → 下次保存显式整体替换
			}
			// 批 36-补2（设计档 §十七 §17.4）：台账三键整节保留（与 codexCli 同款：结构无增删行，
			// 整节保留即等价）——保留的编辑必须随下次保存发出，否则落不了盘（ledgerDirty = true）。
			if (touched["ledger"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("ledger.") === 0; })) {
				next.ledger = JSON.parse(JSON.stringify(cur.ledger || ledgerToDraft(null)));
				next.ledgerDirty = true;
			}
			return next;
		}
		//#endregion

		//#region 输入控件（catalog 可用 → select；不可用 → 文本输入 + 提示，实施确认项 5）

		/** provider 下拉/文本。catalog: {ok, providers: [{id,name}], byId}；draftValue 未出现在目录时补一行。
		 *  disabled（UI-3/D-12）：busy 窗口内禁用——保存竞态防护（表单输入全禁，非仅按钮）。 */
		function ProviderInput(props) {
			var catalog = props.catalog, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			if (catalog && catalog.ok && catalog.providers.length > 0) {
				var ids = catalog.providers.map(function (p) { return p.id; });
				var extra = value && ids.indexOf(value) === -1 ? [value] : [];
				return h("select", {
					className: "tc-field",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}, [
					h("option", { key: "", value: "" }, "（未设——跟随解析链）"),
					extra.map(function (v) {
						return h("option", { key: "x" + v, value: v }, v + "（未在注册表）");
					}),
					catalog.providers.map(function (p) {
						return h("option", { key: p.id, value: p.id }, p.id + (p.name && p.name !== p.id ? " — " + p.name : ""));
					}),
				]);
			}
			// 降级分支（§19.2 第 4 条 / 腿 T-26a）：必须**显式告知**「目录没拉到、请手填」并给警示描边，
			// 否则用户会以为「这个字段本来就只能手填」。
			return h("div", { className: "tc-stack" }, [
				h("input", {
					className: "tc-field tc-warn", type: "text", placeholder: "服务商路由键（目录没拉到，请手填）",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}),
				h("div", { className: "tc-help tc-warn-help" }, "没能拉取模型目录，这里请手动填写，注意拼写（" + ((catalog && catalog.note) || "原因未知") + "）"),
			]);
		}

		function ModelInput(props) {
			var catalog = props.catalog, provider = props.provider, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			var modelIds = [];
			if (catalog && catalog.ok && provider) {
				var group = catalog.byGroup[provider];
				if (group && Array.isArray(group.models)) modelIds = group.models.map(function (m) { return m.id; });
			}
			if (catalog && catalog.ok && modelIds.length > 0) {
				var extra = value && modelIds.indexOf(value) === -1 ? [value] : [];
				return h("select", {
					className: "tc-field",
					value: value || "",
					disabled: !provider || disabled,
					onChange: function (e) { onChange(e.target.value); },
				}, [
					h("option", { key: "", value: "" }, provider ? "（未设——跟随解析链）" : "（先选 provider）"),
					extra.map(function (v) {
						return h("option", { key: "x" + v, value: v }, v + "（未在注册表）");
					}),
					modelIds.map(function (mid) {
						return h("option", { key: mid, value: mid }, mid);
					}),
				]);
			}
			// 降级分支（与 ProviderInput 同款；腿 T-26a：提示文案 + 警示描边缺一即红）。
			return h("div", { className: "tc-stack" }, [
				h("input", {
					className: "tc-field tc-warn", type: "text", placeholder: "模型 id（目录没拉到，请手填）",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}),
				h("div", { className: "tc-help tc-warn-help" }, "没能拉取模型目录，这里请手动填写，注意拼写（先选服务商后目录才联动）"),
			]);
		}

		/** 推理档 effort：目录含该模型的 reasoningEfforts 时按模型档位（null 档不进下拉）；
		 *  UI-1（R1）：无确定模型上下文但目录可用时 → 目录档位并集（dsh 目录数据源，运行时 L1 兜底）；
		 *  目录不可用才回落静态枚举。当前值不在选项中时补一行「未在该模型档位」（防切换模型后丢失）。
		 *  disabled（UI-3/D-12）：busy 窗口内禁用。 */
		function EffortInput(props) {
			var catalog = props.catalog, provider = props.provider, model = props.model;
			var value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			var efforts = null;
			var unionMode = false;
			if (catalog && catalog.ok && provider && model) {
				var group = catalog.byGroup[provider];
				var m = group && Array.isArray(group.models) ? group.models.filter(function (x) { return x.id === model; })[0] : null;
				if (m && Array.isArray(m.efforts) && m.efforts.length > 0) efforts = m.efforts;
			}
			if (!efforts && catalog && catalog.ok && Array.isArray(catalog.providers)) {
				// UI-1（engCard dsh 后端）：目标模型 = 父代理路由（设置页不可知）→ 全目录档位并集
				//（收敛到 dsh 档位枚举域——目录里的越界档位保存必被校验拒，不下拉陷阱值）
				var seen = {};
				var union = [];
				(catalog.providers || []).forEach(function (p) {
					var g = catalog.byGroup && catalog.byGroup[p.id];
					(g && Array.isArray(g.models) ? g.models : []).forEach(function (mm) {
						(Array.isArray(mm.efforts) ? mm.efforts : []).forEach(function (e) {
							if (e && EFFORTS.indexOf(e) !== -1 && !seen[e]) { seen[e] = true; union.push(e); }
						});
					});
				});
				if (union.length > 0) {
					// 稳定排序：枚举序
					union.sort(function (a, b) { return EFFORTS.indexOf(a) - EFFORTS.indexOf(b); });
					efforts = union;
					unionMode = true;
				}
			}
			var list = efforts ?? EFFORTS;
			var inList = efforts ? efforts.indexOf(value) !== -1 : true;
			var extra = value && !inList ? [h("option", { key: "x" + value, value: value }, value + "（未在该模型档位）")] : [];
			return h("select", {
				className: props.narrow ? "tc-field narrow" : "tc-field",
				value: value || "",
				disabled: disabled,
				onChange: function (e) { onChange(e.target.value); },
			}, [
				h("option", { key: "", value: "" }, efforts
					? (unionMode ? "（不设——适配器默认；目标模型运行时校验）" : "（不设——模型默认）")
					: "（不设——适配器默认）"),
			].concat(extra, list.map(function (v) {
				return h("option", { key: v, value: v }, v);
			})));
		}

		/**
		 * runner 类型选择（一期 codex-runner / 批 33 增 app-server）：未设/dsh/codex-cli/codex-app-server。
		 * disabled（UI-3/D-12）：busy 窗口内禁用。
		 */
		function RunnerSelect(props) {
			return h("select", {
				className: "tc-field",
				value: props.value || "",
				disabled: !!props.disabled,
				onChange: function (e) { props.onChange(e.target.value); },
			}, [
				h("option", { key: "", value: "" }, "跟着当前会话（默认——DSH 模型路由）"),
				h("option", { key: "dsh", value: "dsh" }, "dsh（显式——DSH 模型路由）"),
				h("option", { key: "codex-cli", value: "codex-cli" }, "codex-cli（本地 Codex CLI 子进程）"),
				h("option", { key: "codex-app-server", value: "codex-app-server" }, "codex-app-server（平台 codex provider · 只读）"),
				h("option", { key: "antigravity-cli", value: "antigravity-cli" }, "antigravity-cli（本机 agy · 评审只读 / 写任务默认档）"),
			]);
		}

		/**
		 * 批 33（FR-4 · 设置页提示面）：`codex-app-server` 行的**能力边界与配置告知**（N-6 明写）。
		 * 与 `lib/codex-app-server.mjs` 的 CODEX_APP_SERVER_MODEL_EFFORT_NOTE 同义（浏览器 bundle
		 * 无法 import lib 的 mjs ⇒ 保留一份字面，两处必须同时改）。
		 */
		var APP_SERVER_HINT = "codex-app-server = 平台自带 codex provider 的 app-server 传输面：**只读定位**"
			+ "（无人值守对审批一律拒绝/cancel，不要用于写任务——写任务请选 codex-cli）；"
			+ "本通道不消费 model/effort，模型由本机 Codex 配置决定（这两个下拉只用于展示标签）；超时与 consult/advisor 预算照旧生效。";

		/** codex 模型下拉（GET /codex/models 动态发现；失败降级手输）。disabled（UI-3/D-12）：busy 窗口内禁用。 */
		function CodexModelInput(props) {
			var cat = props.catalog, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			var noun = props.noun || "codex";
			if (cat && cat.ok && cat.models && cat.models.length > 0) {
				// 评审 C2：hide 模型默认折叠——仅当前已选中的 hide 值保留显示（否则还原时丢失）
				var visible = cat.models.filter(function (m) { return m.visibility !== "hide"; });
				var known = cat.models.some(function (m) { return m.slug === value; });
				var valueHidden = value && cat.models.some(function (m) { return m.slug === value && m.visibility === "hide"; });
				var extra = value && !known ? [h("option", { key: "x" + value, value: value }, value + "（未在目录）")] : [];
				return h("div", { className: "tc-stack" }, [
					h("select", {
						className: "tc-field",
						value: value || "",
						disabled: disabled,
						onChange: function (e) { onChange(e.target.value); },
					}, [
						h("option", { key: "", value: "" }, "（未设——用 " + noun + " 自身默认模型）"),
					].concat(extra, visible.map(function (m) {
						return h("option", { key: m.slug, value: m.slug }, m.slug + "（effort: " + m.efforts.join("/") + "）");
					}), valueHidden ? [h("option", { key: "h" + value, value: value }, value + "（hide）")] : [])),
					h("div", { className: "tc-hint" }, "目录来源：" + cat.source + " · " + (cat.fetchedAt || "").slice(0, 19).replace("T", " ") + " UTC"),
				]);
			}
			return h("div", { className: "tc-stack" }, [
				h("input", {
					className: "tc-field", type: "text", placeholder: noun + " 模型 slug（目录发现失败——手动输入）",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}),
				h("div", { className: "tc-hint" }, "模型目录发现失败：" + ((cat && cat.error) || "未知错误") + "——已降级手动输入。"),
			]);
		}

		/** codex effort 下拉：随所选模型联动（目录可用时），否则手输（透传）。disabled（UI-3/D-12）：busy 窗口内禁用。 */
		function CodexEffortInput(props) {
			var cat = props.catalog, model = props.model, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			if (cat && cat.ok && cat.models && cat.models.length > 0) {
				var m = cat.models.filter(function (x) { return x.slug === model; })[0];
				var efforts = m && Array.isArray(m.efforts) ? m.efforts : [];
				if (efforts.length > 0) {
					var inList = efforts.indexOf(value) !== -1;
					var extra = value && !inList ? [h("option", { key: "x" + value, value: value }, value + "（未在目录）")] : [];
					return h("select", {
						className: "tc-field",
						value: value || "",
						disabled: !model || disabled,
						onChange: function (e) { onChange(e.target.value); },
					}, [
						h("option", { key: "", value: "" }, model ? "（未设——模型默认 " + m.defaultEffort + "）" : "（先选模型）"),
					].concat(extra, efforts.map(function (v) { return h("option", { key: v, value: v }, v); })));
				}
			}
			return h("input", {
				className: "tc-field", type: "text", placeholder: "effort（透传，如 low/high/xhigh）",
				value: value || "",
				disabled: disabled,
				onChange: function (e) { onChange(e.target.value); },
			});
		}
		//#endregion

		//#region 批36-补4（设计档 §十九）：字段三层 / 时间字段 / 4 tab 的按钮条
		//
		// 本区三个组件都是**纯函数**（TimeField 只用 useState/useEffect 做「显示单位」的本地态）：
		//   · field()        —— §19.4 的三层字段：主标签（人话）· 技术键（灰小字）· 说明（影响什么）；
		//   · TimeField      —— §19.5 / T-25 的 `[数字输入] [分钟/小时▾]` 两段式（草稿值恒为毫秒串）；
		//   · SettingsTabs   —— §19.3 / T-24 的 `button[role=tab]` 条（选中值由页面传入）。
		// ★ 都不引入任何第三方库（本仓免构建硬约束；§19.8）。

		/** 毫秒 → 人话短串（生效值汇总 / 会话摘要用；不参与控件换算）。 */
		function formatDuration(ms) {
			var v = Number(ms);
			if (!Number.isFinite(v) || v <= 0) return "—";
			if (v % 3600000 === 0) return (v / 3600000) + " 小时";
			if (v % 60000 === 0) return (v / 60000) + " 分钟";
			if (v % 1000 === 0) return (v / 1000) + " 秒";
			return v + " 毫秒";
		}

		/** 数字显示：去掉浮点尾巴（0.5 保留，30.0 → 30）。 */
		function trimNumber(n) {
			var v = Math.round(Number(n) * 1000) / 1000;
			return String(v);
		}

		/** 从「降序」单位表里挑第一个能整除的值 → 单位 key；都不整除 ⇒ 最小单位（显示小数）。 */
		function pickTimeUnit(ms, units) {
			// 空值 ⇒ 选「第二个单位」（SMH = 分钟；MHD = 小时）——比「小时」更符合手填习惯，
			// 也与 §19.5 的 `[ 10 ] [分钟 ▾]` 示例一致。
			if (!Number.isFinite(ms) || ms <= 0) return (units.length > 1 ? units[1] : units[0]).key;
			for (var i = 0; i < units.length; i++) {
				if (ms % units[i].ms === 0) return units[i].key;
			}
			return units[units.length - 1].key;
		}

		function timeUnitOf(units, key) {
			for (var i = 0; i < units.length; i++) if (units[i].key === key) return units[i];
			return null;
		}

		/**
		 * TimeField 回调父级的载荷：**与原生 input 事件同形**（`e.target.value` = 毫秒串）。
		 * ★ 这不是装饰：`test/codex-runner.test.mjs` 的 D-29 静态腿断言设置页仍有
		 *   `setField([...], e.target.value)` 这条**真实接线**——复合控件必须保持同一调用形，
		 *   否则那条腿会把「换控件」误判成「接线丢失」。
		 */
		function msEvent(ms) { return { target: { value: ms } }; }

		/**
		 * 时间字段（§19.5 / 腿 T-25）：`[数字输入] [单位下拉]` 两段式，**不是纯下拉**。
		 * @param {object} props { value（毫秒串）, units, disabled, onChange(e) }
		 * @pre  props.value ∈ { "", 数字串 } —— 非法值按「未设」渲染（不抛错）。
		 * @post 用户改数字 ⇒ onChange 收到 `{target:{value:"<整数毫秒>"}}`；清空 ⇒ `""`（= 不设/跟随默认）。
		 * @post 换单位**只换显示**：毫秒值不变，也不触发规则校验（后端仍是唯一裁决）。
		 */
		function TimeField(props) {
			var units = props.units || TIME_UNITS_SMH;
			var raw = props.value;
			var ms = raw === "" || raw === undefined || raw === null ? null : Number(raw);
			if (!Number.isFinite(ms)) ms = null;
			var [unitKey, setUnitKey] = useState(function () { return pickTimeUnit(ms, units); });
			var unit = timeUnitOf(units, unitKey) || units[0];
			var derived = ms === null ? "" : trimNumber(ms / unit.ms);
			var [text, setText] = useState(derived);
			var lastMs = useRef(ms);
			var lastUnit = useRef(unitKey);
			// ★ 外部值变了（首次加载 / 保存后刷新）才重放文本；**用户自己的输入不回灌**
			//   （否则输入 "1." 这类中间态会被规范化掉，小数点输不进去）。
			useEffect(function () {
				var external = lastMs.current !== ms;
				if (!external && lastUnit.current === unitKey) return;
				lastMs.current = ms;
				lastUnit.current = unitKey;
				if (external && ms !== null) {
					var best = pickTimeUnit(ms, units);
					if (best !== unitKey) { setUnitKey(best); return; }
				}
				setText(ms === null ? "" : trimNumber(ms / (timeUnitOf(units, unitKey) || units[0]).ms));
			}, [ms, unitKey, units]);
			return h("div", { className: "tc-time" }, [
				h("input", {
					className: "tc-field tc-time-num", type: "number", min: 0, step: "any", inputMode: "decimal",
					value: text,
					disabled: props.disabled,
					onChange: function (e) {
						var next = e.target.value;
						setText(next);
						if (next.trim() === "") { lastMs.current = null; props.onChange(msEvent("")); return; }
						var n = Number(next);
						if (!Number.isFinite(n)) return;
						var out = String(Math.round(n * unit.ms));
						lastMs.current = Number(out);
						props.onChange(msEvent(out));
					},
				}),
				h("select", {
					className: "tc-field tc-time-unit",
					value: unit.key,
					disabled: props.disabled,
					onChange: function (e) { setUnitKey(e.target.value); },
				}, units.map(function (u) {
					return h("option", { key: u.key, value: u.key }, u.label);
				})),
			]);
		}

		/**
		 * 一个字段（§19.4 三层）：主标签（人话）+ 技术键（灰小字）+ 控件 + 说明（它影响什么）。
		 * ★ 主标签**不得**是配置键原文（腿 T-23：设置页不得再出现裸键名当标签）。
		 */
		function field(title, key, control, help) {
			return h("div", { className: "tc-fieldbox" }, [
				h("div", { className: "tc-fieldhead" }, [
					h("span", { className: "tc-fieldname" }, title),
					key ? h("span", { className: "tc-fk" }, key) : null,
				]),
				control,
				help ? h("div", { className: "tc-help" }, help) : null,
			]);
		}

		/**
		 * 4 个 tab 的按钮条（§19.3 / 腿 T-24）：真 `<button role="tab">` + `aria-selected`。
		 * @post 恰有一个 tab 的 `aria-selected` 为 true（= 传入的 active）。
		 */
		function SettingsTabs(props) {
			var tabs = props.tabs || SETTINGS_TABS;
			var active = props.active;
			var onSelect = props.onSelect;
			return h("div", { className: "tc-tabs", role: "tablist" }, tabs.map(function (t) {
				var selected = active === t.id;
				return h("button", {
					key: t.id, type: "button", role: "tab",
					id: "tc-tab-" + t.id,
					"aria-selected": selected,
					"aria-controls": selected ? "tc-panel-" + t.id : undefined,
					tabIndex: selected ? 0 : -1,
					className: "tc-tab" + (selected ? " active" : ""),
					onClick: function () { if (onSelect) onSelect(t.id); },
				}, t.label);
			}));
		}
		//#endregion

		//#region 会话视图（U4：当前会话生效摘要 + apply/reset；无会话 → 复制命令降级）

		function copyText(text) {
			try {
				if (navigator.clipboard && navigator.clipboard.writeText) {
					navigator.clipboard.writeText(text).then(function () {}, function () {});
					return true;
				}
			} catch (e) { /* fall through */ }
			return false;
		}

		function routeLine(label, r) {
			var name = label === "round1" ? "Round 1" : "收敛轮";
			if (!r || r.ok === false) return name + "：无完整路由（回落主代理 / 未配置）";
			return name + "：" + r.provider + " · " + r.model
				+ " · 想得多细 " + (r.effort || "默认")
				+ " · 一次最多等 " + formatDuration(r.timeoutMs)
				+ "\n   来源：模型 " + r.pairSource + " · 推理档 " + (r.effortSource || "—") + " · 超时 " + (r.timeoutSource || "—");
		}

		function SessionCard(props) {
			var sessionId = props.sessionId;
			var summary = props.summary; // describeSessionView 结果（override + effective）或 null
			var busy = props.busy;
			var onApply = props.onApply;
			var onReset = props.onReset;
			var onRefresh = props.onRefresh;
			var hasOverride = !!(summary && summary.override);

			// ★ T-26b（§19.5 / §19.10）：**只有拿不到会话 id** 时才渲染那个复制输入框。
			if (!sessionId) {
				var cmd = 'advisor_config request={"action":"get"}';
				return h("div", { className: "tc-card", key: "session" }, [
					h("h4", { className: "tc-sec-title" }, "当前会话"),
					h("div", { className: "tc-help" }, "没能自动识别会话，把下面这行复制到对话里发给我："),
					h("div", { className: "tc-row" }, [
						h("textarea", {
							className: "tc-field tc-cmd", readOnly: true, rows: 2,
							value: cmd,
							onFocus: function (e) { e.target.select(); },
						}),
						h("button", {
							className: "tc-btn ghost", type: "button",
							onClick: function () { copyText(cmd); },
						}, "复制命令"),
					]),
				]);
			}

			// —— 已识别（正常态）：这里不得出现复制输入框 ——
			var eff = summary && summary.effective ? summary.effective : null;
			return h("div", { className: "tc-card", key: "session" }, [
				h("h4", { className: "tc-sec-title" }, [
					"当前会话",
					h("span", { className: "tc-badge " + (hasOverride ? "on" : "") }, hasOverride ? "有会话覆盖" : "无覆盖（会话默认）"),
				]),
				h("div", { className: "tc-identified" }, "✓ 当前会话已识别 " + sessionId.slice(0, 20) + (sessionId.length > 20 ? "…" : "")),
				h("div", { className: "tc-help" }, "生效优先级：会话覆盖 > 全局自定义 > 内置默认。"),
				h("pre", { className: "tc-summary" }, [
					eff ? routeLine("round1", eff.round1) : "…",
					"\n",
					eff ? routeLine("convergence", eff.convergence) : "…",
					"\n项目记忆：" + (eff && eff.includeProjectGuide ? (eff.includeProjectGuide.value ? "读" : "不读") + "（来源 " + eff.includeProjectGuide.source + "）" : "不读（默认）"),
				]),
				h("div", { className: "tc-row" }, [
					h("button", {
						className: "tc-btn", type: "button", disabled: busy,
						onClick: onApply,
					}, "应用到当前会话（表单 advisor 值）"),
					h("button", {
						className: "tc-btn ghost danger", type: "button", disabled: busy,
						onClick: onReset,
					}, "恢复会话默认"),
					h("button", {
						className: "tc-btn ghost", type: "button", disabled: busy,
						onClick: onRefresh,
					}, "刷新"),
				]),
			]);
		}
		//#endregion

		//#region 主页面

		function ThincoderPage(props) {
			var api = props.api;              // connection.api（可为空对象）
			var sessions = props.sessions;    // sessions 服务（可为空；useSessions kit hook 为主源）
			var useSessions = props.useSessions; // root 标准 kit：读取当前会话 id（owner {close} 本页不必须）

			var snap = useSessions ? useSessions(function (s) { return s; }) : null;
			var currentSessionId = snap && snap.current ? String(snap.current) : "";

			// —— 全局配置视图（GET /config 快照，供来源标注与表单基线） ——
			var [view, setView] = useState(null); // {base, user, effective}
			// —— 会话视图（GET /session） ——
			var [summary, setSummary] = useState(null);
			// —— provider/model 目录（connection.api.llm.*；失败降级文本输入） ——
			var [catalog, setCatalog] = useState(null); // {ok, providers, byGroup} | {ok:false}
			// —— codex 模型目录（GET /codex/models 动态发现；失败降级手输） ——
			var [codexModels, setCodexModels] = useState(null); // {ok, source, fetchedAt, models} | {ok:false, error}
			var [codexLoading, setCodexLoading] = useState(false);
			// —— 批 49：antigravity 模型目录（GET /antigravity/models；失败只影响本下拉） ——
			var [antigravityModels, setAntigravityModels] = useState(null);
			var [antigravityLoading, setAntigravityLoading] = useState(false);
			// —— 草稿 ——
			var [draft, setDraft] = useState(null);
			// —— UI ——
			var [msg, setMsg] = useState(null);   // {kind:'ok'|'error'|'info', text}
			var [busy, setBusy] = useState(false);
			var [errors, setErrors] = useState([]);
			// 批36-补4（§19.3）：当前 tab（首屏 = 常用）。★ 必须在任何 early-return 之前声明，
			// 否则 loading 态与就绪态的 hook 顺序不同（React 会报 hooks 数量变化）。
			var [activeTab, setActiveTab] = useState("common");
			// UI-3（R4/D-12）保存竞态防护：
			// - busyRef = busy 的同步镜像（ref 即时生效——setBusy 触发的重渲染落地前发生的事件
			//   也能读到 true，消除 state 闭包陈旧窗口）；
			// - busyTouchedRef = busy 窗口内被触碰的草稿字段路径表（enterBusy 起算）——保存成功后
			//   refreshView 只重放未触碰字段，触碰字段保留用户值并出提示条（防静默覆盖）。
			var busyRef = useRef(false);
			var busyTouchedRef = useRef({});
			// ★ 批 58（FR-1 / D1 乐观并发）：最近一次 GET /config 的 revision——保存时随 PUT 发回，
			//   基于旧版本的保存会得到 409 CONFIG_STALE（另一客户端已改），页面刷新后重试。
			var configRevisionRef = useRef(null);
			function enterBusy() {
				busyRef.current = true;
				busyTouchedRef.current = {}; // 自保存/操作发起时起算（此前的编辑已进本次载荷）
				setBusy(true);
			}
			function exitBusy() {
				busyRef.current = false;
				setBusy(false);
			}
			/** busy 窗口内的草稿编辑 → 记录触碰路径（refreshView 合并保留的依据）。 */
			function touchDuringBusy(paths) {
				if (!busyRef.current) return;
				for (var i = 0; i < paths.length; i++) busyTouchedRef.current[paths[i]] = true;
			}

			var refreshView = useCallback(function () {
				return apiCall("GET", "/config").then(function (d) {
					if (!d || d.ok !== true) { setMsg({ kind: "error", text: "config API 不可用：" + ((d && d.error) || "未知错误") }); return { response: null, preserved: false }; }
					var user = d.user && typeof d.user === "object" ? d.user : {};
					configRevisionRef.current = typeof d.revision === "string" ? d.revision : null;
					setView({ base: d.base || {}, user: user, effective: d.effective || {} });
					// 评审 #8：草稿从 user 层播种（base 值不预填——避免「无改动保存把 base 快照进 user 层」；
					// 生效值已在各组卡片「当前生效基线」行展示，来源标注齐全）
					var seeded = effectiveToDraft(user);
					// ★ 批 58 修复轮（代码评审 🔴#7 / US-1）：**不要**因 user 层已有池就强置 poolDirty。
					//   PUT 已是深合并——保存时省略 consultModels 即保留它；强置会让「只改 advisor.round1
					//   点保存」也整份提交池，抹掉手编的 runner.sandbox / timeoutMs / executable / proxy 等
					//   未触碰字段。poolDirty 只由用户实际增/删/改池行时置位（setPoolRow/addPoolRow/removePoolRow）。
					// UI-3（R4/D-12）：busy 窗口内有触碰 → 不整体替换草稿——未触碰字段重放新值、
					// 触碰字段保留用户值（preserved 返回给调用方附提示条文案）；无触碰 → 现行整体播种。
					var touched = busyTouchedRef.current || {};
					var preserved = false;
					for (var k in touched) {
						if (Object.prototype.hasOwnProperty.call(touched, k)) { preserved = true; break; }
					}
					busyTouchedRef.current = {};
					if (preserved) {
						setDraft(function (cur) { return mergeDraftPreservingTouched(seeded, cur, touched); });
					} else {
						setDraft(seeded);
					}
					return { response: d, preserved: preserved };
				});
			}, []);

			var refreshSession = useCallback(function (sid) {
				if (!sid) { setSummary(null); return; }
				return apiCall("GET", "/session?sessionId=" + encodeURIComponent(sid)).then(function (d) {
					setSummary(d && d.ok === true ? d : null);
					if (d && d.ok === false && d.reason) setMsg({ kind: "info", text: "会话视图：" + d.reason });
				});
			}, []);

			// 目录加载（评审修复：服务端 /catalog 优先——直读 llm-pi-ai settings 注册表，不依赖
			// 客户端 RPC；RPC 降级次之；都失败 → 手输，且失败原因渲染可见，不再静默）
			function loadCatalogViaRpc(cb) {
				var cat = { ok: false, providers: [], byGroup: {} };
				function finish() {
					if (cat.providers.length > 0) cat.ok = true;
					cb(cat);
				}
				if (!api || typeof api.llm !== "object" || api.llm === null) { cat.note = "connection.api.llm 不可用"; finish(); return; }
				var jobs = [];
				try {
					if (typeof api.llm.providers === "function") {
						jobs.push(Promise.resolve(api.llm.providers({})).then(function (r) {
							var val = r && r.result ? r.result : r;
							if (val && val.ok === false) throw new Error((val.error && val.error.message) || "providers RPC failed");
							var list = (val && val.ok === true ? val.value : val) || {};
							var arr = Array.isArray(list.providers) ? list.providers : [];
							arr.forEach(function (p) { if (p && p.provider) cat.providers.push({ id: p.provider, name: p.displayName || p.provider }); });
						}).catch(function (e) { cat.note = String(e && e.message ? e.message : e); }));
					}
					if (typeof api.llm.models === "function") {
						jobs.push(Promise.resolve(api.llm.models({})).then(function (r) {
							var val = r && r.result ? r.result : r;
							if (val && val.ok === false) throw new Error((val.error && val.error.message) || "models RPC failed");
							var list = (val && val.ok === true ? val.value : val) || {};
							var groups = Array.isArray(list.groups) ? list.groups : [];
							groups.forEach(function (g) {
								if (g && g.id && Array.isArray(g.models)) cat.byGroup[g.id] = { models: g.models };
							});
						}).catch(function (e) {
							if (!cat.note) cat.note = String(e && e.message ? e.message : e);
						}));
					}
				} catch (e) {
					cat.note = String(e && e.message ? e.message : e);
				}
				if (jobs.length === 0) { cat.note = "RPC 方法不存在"; finish(); return; }
				Promise.all(jobs).then(finish, finish);
			}

			useEffect(function () {
				var cancelled = false;
				function merge(settings, rpc) {
					if (cancelled) return;
					var pm = {};
					var bg = {};
					function add(id, name, models, src) {
						if (!id || pm[id]) return;
						pm[id] = { id: id, name: name || id };
						bg[id] = {
							models: (models || []).map(function (m) {
								return { id: m.id, name: m.name, efforts: m.efforts };
							}).filter(function (m) { return m.id; }),
							source: src,
						};
					}
					// settings 覆盖层优先（模型/effort 完整，含 reasoningEfforts 富化）
					(settings && settings.ok ? settings.providers : []).forEach(function (p) {
						add(p.id, p.displayName || p.id, p.models || [], "settings");
					});
					// RPC 运行时目录补充内置路由（如 deepseek-official——不在 settings 覆盖层）
					(rpc && rpc.ok ? rpc.providers : []).forEach(function (p) {
						if (!p.id || pm[p.id]) return;
						var g = rpc.byGroup && rpc.byGroup[p.id];
						add(p.id, p.name || p.id, (g && g.models) || [], "rpc");
					});
					var providers = Object.keys(pm).map(function (k) { return pm[k]; });
					if (providers.length === 0) {
						setCatalog({ ok: false, note: "provider/model 目录不可用（" + ((settings && settings.error) || "catalog 无数据") + "；" + ((rpc && rpc.note) || "RPC 亦不可用") + "）" });
						return;
					}
					setCatalog({ ok: true, providers: providers, byGroup: bg, source: "merged" });
				}
				// 宿主 /catalog（settings 兜底目录，模型/effort 权威）→ RPC（运行时全量目录）
				// → 合并；两者皆败才降级手输。settings 目录已含模型的 provider 保留 settings 侧
				// 数据，RPC 只补 settings 缺失的内置路由。
				apiCall("GET", "/catalog").then(function (d) {
					if (cancelled) return;
					var settings = (d && d.ok === true && Array.isArray(d.providers) && d.providers.length > 0)
						? { ok: true, providers: d.providers }
						: { ok: false, error: (d && d.error) || "catalog 端点无数据" };
					loadCatalogViaRpc(function (rpc) {
						if (cancelled) return;
						merge(settings, rpc);
					});
				}).catch(function (e) {
					if (cancelled) return;
					loadCatalogViaRpc(function (rpc) {
						if (cancelled) return;
						merge({ ok: false, error: String(e && e.message ? e.message : e) }, rpc);
					});
				});
				return function () { cancelled = true; };
			}, [api]);

			// codex 模型目录加载（5.6 发现 API；失败 → CodexModelInput 内联降级手输）。
			// 评审 C3：executable 参数透传——草稿里改了 executable 后立即刷新也用新值。
			var loadCodexModels = useCallback(function (refresh, executable) {
				setCodexLoading(true);
				var qs = [];
				if (refresh) qs.push("refresh=1");
				if (executable) qs.push("executable=" + encodeURIComponent(executable));
				return apiCall("GET", "/codex/models" + (qs.length > 0 ? "?" + qs.join("&") : "")).then(function (d) {
					setCodexModels(d && d.ok === true ? d : { ok: false, error: (d && d.error) || "发现失败" });
					return d;
				}).finally(function () { setCodexLoading(false); });
			}, []);

			// 批 49：antigravity 模型目录加载（失败 → 本卡片内联降级手输，不影响 dsh/codex）
			var loadAntigravityModels = useCallback(function (refresh, executable) {
				setAntigravityLoading(true);
				var qs = [];
				if (refresh) qs.push("refresh=1");
				if (executable) qs.push("executable=" + encodeURIComponent(executable));
				return apiCall("GET", "/antigravity/models" + (qs.length > 0 ? "?" + qs.join("&") : "")).then(function (d) {
					if (d && d.ok === true) {
						// 目录 → 与 CodexModelInput 同形的选择项（slug/efforts）；antigravity 的 effort 是固定枚举。
						setAntigravityModels({
							ok: true, source: d.source, fetchedAt: d.fetchedAt,
							models: (Array.isArray(d.models) ? d.models : []).map(function (m) {
								var id = m && (m.id || m.slug);
								return id ? { slug: id, displayName: (m && m.name) || id, efforts: ANTIGRAVITY_EFFORTS, defaultEffort: "medium", visibility: "list" } : null;
							}).filter(Boolean),
						});
					} else {
						setAntigravityModels({ ok: false, error: (d && (d.error || d.code)) || "发现失败" });
					}
					return d;
				}).finally(function () { setAntigravityLoading(false); });
			}, []);

			// 初始加载
			useEffect(function () {
				refreshView();
				loadCodexModels(false);
				loadAntigravityModels(false);
			}, [refreshView, loadCodexModels, loadAntigravityModels]);
			useEffect(function () {
				refreshSession(currentSessionId);
			}, [currentSessionId, refreshSession]);

			function setField(parts, value) {
				setDraft(function (d) {
					if (!d) return d;
					var next = JSON.parse(JSON.stringify(d));
					var cur = next;
					for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
					cur[parts[parts.length - 1]] = value;
					return next;
				});
				setErrors([]);
				touchDuringBusy([parts.join(".")]); // UI-3（R4/D-12）：busy 窗口内的编辑记触碰（合并保留依据）
			}

			// 批 36-补2（设计档 §十七 §17.4）：台账三键的草稿写入。**改动即置 ledgerDirty**
			// （否则这次编辑永远发不出去——user 层原本没有 ledger 时默认不发送，见 draftToPayload）。
			function setLedgerField(field, value) {
				setDraft(function (d) {
					if (!d) return d;
					var next = JSON.parse(JSON.stringify(d));
					if (!next.ledger) next.ledger = ledgerToDraft(null);
					next.ledger[field] = value;
					next.ledgerDirty = true;
					return next;
				});
				setErrors([]);
				touchDuringBusy(["ledger." + field]); // busy 窗口内的编辑同样要保留（合并依据）
			}

			// 评审 C5：codex 模型变更 → 清 effort（旧 effort 对新模型可能非法，留空回落模型默认）
			function setGroupField(gk, field, value) {
				setDraft(function (d) {
					if (!d) return d;
					var next = JSON.parse(JSON.stringify(d));
					if (!next.advisor) next.advisor = {};
					if (!next.advisor[gk]) next.advisor[gk] = { provider: "", model: "", effort: "", timeoutMs: "" };
					next.advisor[gk][field] = value;
					if (field === "provider") next.advisor[gk].model = ""; // provider 变更重置 model
					if (field === "codexModel") next.advisor[gk].codexEffort = ""; // 模型变更重置 effort（枚举随模型）
					return next;
				});
				setErrors([]);
				// UI-3（R4/D-12）：派生重置的字段一并记触碰——合并保留用户 provider 而重放服务端
				// model 会拼出不匹配对（合并必须维持「provider 变更清 model」的表单不变式）
				var touched = ["advisor." + gk + "." + field];
				if (field === "provider") touched.push("advisor." + gk + ".model");
				if (field === "codexModel") touched.push("advisor." + gk + ".codexEffort");
				touchDuringBusy(touched);
			}

			function saveGlobal() {
				// 批 36-补2（§17.4 / §17.5）：台账三键的**提前提示**与既有内联校验合并成一处
				// （前端校验只用 `ledgerDraftErrors`——规则不在这里重写；最终裁决仍是后端 PUT）。
				var errs = validateDraft(draft).concat(ledgerDraftErrors(draft));
				if (errs.length > 0) { setErrors(errs); return; }
				enterBusy();
				setMsg(null);
				// ★ 批 58（D1 乐观并发）：带上最近一次 GET 的 revision。409 的判别用 **body.code**
				//   （CONFIG_STALE），不靠 HTTP status 文案——机器判别只看 code。
				var putPayload = { config: draftToPayload(draft) };
				if (typeof configRevisionRef.current === "string") putPayload.expectedRevision = configRevisionRef.current;
				apiCall("PUT", "/config", putPayload).then(function (d) {
					if (d && d.status === 409 && d.code === "CONFIG_STALE") {
						// 另一客户端刚保存过：刷新草稿（拿到新值与新 revision），提示用户重试。
						return refreshView().then(function (r) {
							// ★ 修复轮 🟡#15②：refreshView 失败（response=null）时不能说「已刷新」——如实报
							// 双事实：本次未写入 + 刷新失败（refreshView 自己已设置错误信息，这里追加）。
							if (!r || !r.response) {
								setMsg(function (m) {
									return { kind: "error", text: (m && m.text ? m.text + "\n" : "") + "配置已被其他会话修改，本次未写入任何字段；但刷新视图失败，请手动刷新页面后重试" };
								});
								return;
							}
							setMsg({ kind: "error", text: "配置已被其他会话修改，已刷新，请重试（本次未写入任何字段）" });
						});
					}
					if (!d || d.ok !== true) {
						var list = (d && Array.isArray(d.errors) ? d.errors : []);
						setMsg({ kind: "error", text: list.length > 0 ? "保存失败：" + list.join("；") : ("保存失败：" + ((d && d.error) || "未知错误")) });
						return;
					}
					// ★ 修复轮 🟡#15③：PUT 成功返回新 revision ⇒ **先**同步到 ref 再刷新视图。旧实现只在
					// refreshView 成功时更新；刷新失败后用户重试会用旧 revision ⇒ 误报 409。
					if (typeof d.revision === "string") configRevisionRef.current = d.revision;
					// UI-3（R4/D-12）：保存后刷新——若 busy 窗口内有触碰（表单被编辑），合并保留 +
					// 提示条；无触碰 → 常规整体播种（现行行为）。刷新失败时错误信息由 refreshView
					// 设置（不覆盖——下方分支在其后追加「保存已生效」info 行，双事实如实呈现）。
					return refreshView().then(function (r) {
						if (!r || !r.response) {
							// R4 收尾 #3（code review 跟进）：保存成功但刷新失败——refreshView 已
							// 设置错误信息（不覆盖），经 functional setMsg 在其后追加 info 行，双事实
							// 如实呈现（保存已生效 + 刷新视图失败）。functional 更新取到 refreshView
							// 先入队的最新 msg（闭包里的 msg 是陈旧 state 值，不可读）。
							setMsg(function (m) {
								return { kind: (m && m.kind) || "info", text: (m && m.text ? m.text + "\n" : "") + "保存已生效，但刷新视图失败" };
							});
							return;
						}
						var note = r.preserved ? "；保存期间有编辑，已保留你的修改" : "";
						setMsg({ kind: "ok", text: "已保存——写入自定义配置，无需重启，下次评审/工具调用即生效" + ((d.notes && d.notes.length > 0) ? "；注意：" + d.notes.join("；") : "") + note });
					});
				}).finally(function () { exitBusy(); });
			}

			function restoreGlobal() {
				if (typeof window !== "undefined" && window.confirm
					&& !window.confirm("恢复默认会删除你在本页保存的全部自定义配置，回落到插件内置默认。确定继续？")) {
					return;
				}
				enterBusy();
				setMsg(null);
				apiCall("DELETE", "/config").then(function (d) {
					if (!d || d.ok !== true) {
						setMsg({ kind: "error", text: "恢复默认失败：" + ((d && d.error) || "未知错误") });
						return;
					}
					return refreshView().then(function (r) {
						if (!r || !r.response) return; // 刷新失败：错误信息由 refreshView 设置（不覆盖）
						var note = r.preserved ? "；保存期间有编辑，已保留你的修改" : "";
						setMsg({ kind: "ok", text: "已恢复默认——自定义配置已删除，回落到内置默认（cordis.patch.yml 里的配置需重启 DSH 才重新读取）" + note });
					});
				}).finally(function () { exitBusy(); });
			}

			function applySession() {
				if (!currentSessionId) return;
				var errs = validateDraft(draft);
				if (errs.length > 0) { setErrors(errs); return; }
				var advisor = {};
				GROUP_KEYS.forEach(function (gk) {
					var g = draft.advisor[gk] || {};
					// D-13（R4 注释修正，登记表 D-23 残项）：服务端 sanitizeSessionAdvisor 一期即接受
					// runner 字段（validateAdvisorGroup/sanitizeGroup 归一化保留 codex-cli 行）——旧注释
					// 「不收 runner」与事实相反。本页「应用到会话」仍只发 provider/model/effort/timeoutMs
					// 是有意的 UX 取舍：runner/codex 模型属全局配置面（Codex CLI 卡片），会话级 runner
					// 覆盖走 advisor_config 工具 set roundN.runner（R4 后三面均接受）。
					// 批 33：app-server 组同款（它同样不经 provider/model 路由）。
					if (isCliRunnerKind(g.runnerKind)) return;
					var out = {};
					if (g.provider) out.provider = g.provider;
					if (g.model) out.model = g.model;
					if (g.effort) out.effort = g.effort;
					if (g.timeoutMs !== "" && g.timeoutMs !== undefined && g.timeoutMs !== null) out.timeoutMs = Number(g.timeoutMs);
					if (Object.keys(out).length > 0) advisor[gk] = out;
				});
				if (draft.advisor && typeof draft.advisor.includeProjectGuide === "boolean") advisor.includeProjectGuide = draft.advisor.includeProjectGuide;
				enterBusy();
				apiCall("POST", "/apply-session", { sessionId: currentSessionId, advisor: advisor }).then(function (d) {
					if (!d || d.ok !== true) {
						var list = (d && Array.isArray(d.errors) ? d.errors : []);
						setMsg({ kind: "error", text: "应用到会话失败：" + (list.length > 0 ? list.join("；") : ((d && d.reason) || (d && d.error) || "未知错误")) });
						return;
					}
					setMsg({ kind: "ok", text: "已应用到当前会话（advisorOverride 更新）" });
					return refreshSession(currentSessionId);
				}).finally(function () { exitBusy(); });
			}

			function resetSession() {
				if (!currentSessionId) return;
				enterBusy();
				apiCall("DELETE", "/session?sessionId=" + encodeURIComponent(currentSessionId)).then(function (d) {
					if (!d || d.ok !== true) {
						setMsg({ kind: "error", text: "恢复会话默认失败：" + ((d && d.reason) || (d && d.error) || "未知错误") });
						return;
					}
					setMsg({ kind: "ok", text: "已恢复会话默认（advisorOverride 清除）" });
					return refreshSession(currentSessionId);
				}).finally(function () { exitBusy(); });
			}

			if (!view || !draft) {
				// 评审 #7：加载失败（config API 不可用等）时错误可见 + 可重试，而非永久 loading
				return h("div", { className: "tc-page" }, [
					msg ? h("div", { className: "tc-msg " + msg.kind }, msg.text) : null,
					h("p", { className: "tc-hint" }, view ? "正在初始化表单…" : "加载 Thincoder 配置…"),
					msg && msg.kind === "error"
						? h("button", { className: "tc-btn", type: "button", onClick: function () { setMsg(null); refreshView(); } }, "重试")
						: null,
				]);
			}

			var base = view.base;
			var user = view.user;

			// —— 每张组的当前生效基线（读视图快照，含来源标注：U2） ——
			function baseline(gk) {
				var effG = view.effective.advisor && view.effective.advisor[gk] ? view.effective.advisor[gk] : {};
				var parts = ["advisor", gk];
				var cells = [
					{ label: "用哪家的模型", value: effG.provider, src: fieldSource(base, user, parts.concat(["provider"])) },
					{ label: "具体用哪个模型", value: effG.model, src: fieldSource(base, user, parts.concat(["model"])) },
					{ label: "想得多细", value: effG.effort, src: fieldSource(base, user, parts.concat(["effort"])) },
					{ label: "一次最多等多久", value: effG.timeoutMs === undefined ? undefined : formatDuration(effG.timeoutMs), src: fieldSource(base, user, parts.concat(["timeoutMs"])) },
				];
				return cells.map(function (c) {
					var val = c.value === undefined || c.value === null ? "—" : String(c.value);
					return c.label + "：" + val + "（" + c.src + "）";
				}).join("  ·  ");
			}

			function groupCard(gk) {
				var g = draft.advisor[gk] || {};
				var desc = gk === "round1"
					? "第一次全量评审用这组模型——建议旗舰模型，预算给足（大范围审查最慢）。"
					: "复审（Round 2+）核销用这组——建议快档模型 + 低推理档，提速不降协议。";
				// §19.5 的两条说明逐字：R1「越细越慢。首次全量评审建议 high。」· 收敛「复审不追求深度，建议 low。」
				var effortHelp = gk === "round1" ? "越细越慢。首次全量评审建议 high。" : "复审不追求深度，建议 low。";
				// §19.5：R1「范围 1 秒 ~ 1 小时，超出会被拒。」· 收敛「比 Round 1 短些，卡住能早点收手。」
				// ★ 时间字段的上限必须写在字段下方（§19.5 / 实施要求 4）：收敛行补同一句上限。
				var timeoutHelp = gk === "round1"
					? "范围 1 秒 ~ 1 小时，超出会被拒。"
					: "比 Round 1 短些，卡住能早点收手。上限同样 1 小时，超了会被拒。";
				var isCodex = isCliRunnerKind(g.runnerKind);
				var gridChildren = isCodex ? [
					field("用哪个 Codex 模型", "runner.model", h(CodexModelInput, {
						// 批 49：antigravity 行用 /antigravity/models 的目录；codex 族仍用 codex 目录
					catalog: g.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, noun: g.runnerKind === ANTIGRAVITY_RUNNER_KIND ? "antigravity" : "codex", value: g.codexModel, disabled: busy,
						onChange: function (v) { setGroupField(gk, "codexModel", v); },
					}), "目录里只列真实可用的模型。"),
					field("想得多细", "runner.effort", h(CodexEffortInput, {
						catalog: g.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, model: g.codexModel, value: g.codexEffort, disabled: busy,
						onChange: function (v) { setGroupField(gk, "codexEffort", v); },
					}), "跟着上面的模型档位联动。"),
					field("一次最多等多久", "timeoutMs", h(TimeField, {
						value: g.timeoutMs, units: TIME_UNITS_SMH, disabled: busy,
						onChange: function (e) { setGroupField(gk, "timeoutMs", e.target.value); },
					}), timeoutHelp),
				] : [
					field("用哪家的模型", "provider", h(ProviderInput, {
						catalog: catalog, value: g.provider, disabled: busy,
						onChange: function (v) { setGroupField(gk, "provider", v); },
					}), "下拉里只有真实存在的服务商，选不出错。"),
					field("具体用哪个模型", "model", h(ModelInput, {
						catalog: catalog, provider: g.provider, value: g.model, disabled: busy,
						onChange: function (v) { setGroupField(gk, "model", v); },
					}), "列表跟着上面的服务商联动。"),
					field("想得多细", "effort", h(EffortInput, {
						catalog: catalog, provider: g.provider, model: g.model,
						value: g.effort, disabled: busy,
						onChange: function (v) { setGroupField(gk, "effort", v); },
					}), effortHelp),
					field("一次最多等多久", "timeoutMs", h(TimeField, {
						value: g.timeoutMs, units: TIME_UNITS_SMH, disabled: busy,
						onChange: function (e) { setGroupField(gk, "timeoutMs", e.target.value); },
					}), timeoutHelp),
				];
				return h("div", { className: "tc-card", key: gk }, [
					h("h4", { className: "tc-sec-title" }, GROUP_LABEL[gk]),
					h("div", { className: "tc-help" }, desc + " 留空则跟随当前会话模型 / 默认值。"),
					g.runnerKind === "codex-app-server" ? h("div", { className: "tc-help" }, APP_SERVER_HINT) : null,
					h("div", { className: "tc-grid" }, [
						field("谁来执行", "runner", h(RunnerSelect, {
							value: g.runnerKind, disabled: busy,
							onChange: function (v) { setGroupField(gk, "runnerKind", v); },
						}), "没特殊情况就选「跟着当前会话」。"),
					].concat(gridChildren)),
					h("div", { className: "tc-baseline" }, "当前生效： " + baseline(gk)),
				]);
			}

			function consultPoolCard() {
				var rows = draft.consultModels || [];
				var effSrc = fieldSource(base, user, ["consultModels"]);
				return h("div", { className: "tc-card", key: "pool" }, [
					h("h4", { className: "tc-sec-title" }, [
						"会诊模型池",
						h("span", { className: "tc-fk" }, "consultModels"),
					]),
					h("div", { className: "tc-help" }, "至少两家才叫交叉——只配一家就是普通提问，没有分歧可比。会诊（多模型并行分析）与飞刀（交给更强模型改代码）共用此池；第一行是飞刀默认。增删行后点「保存全局默认」。来源：" + effSrc + "。"),
					rows.some(function (r) { return r.runnerKind === "codex-app-server"; })
						? h("div", { className: "tc-help" }, APP_SERVER_HINT) : null,
					h("div", { className: "tc-colhead" }, [
						h("span", null, "谁来执行"),
						h("span", null, "服务商 / Codex 模型"),
						h("span", null, "模型 / 想得多细"),
						h("span", { style: { textAlign: "right" } }, ""),
					]),
					rows.map(function (row, i) {
						var rowCodex = isCliRunnerKind(row.runnerKind);
						return h("div", { className: "tc-row pool", key: "row" + i }, [
							h(RunnerSelect, {
								value: row.runnerKind || "", disabled: busy,
								onChange: function (v) { setPoolRow(i, "runnerKind", v); },
							}),
							rowCodex
								? h(CodexModelInput, {
									catalog: row.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, noun: row.runnerKind === ANTIGRAVITY_RUNNER_KIND ? "antigravity" : "codex", value: row.codexModel, disabled: busy,
									onChange: function (v) { setPoolRow(i, "codexModel", v); },
								})
								: h(ProviderInput, {
									catalog: catalog, value: row.provider, disabled: busy,
									onChange: function (v) { setPoolRow(i, "provider", v); },
								}),
							rowCodex
								? h(CodexEffortInput, {
									catalog: row.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, model: row.codexModel, value: row.codexEffort, disabled: busy,
									onChange: function (v) { setPoolRow(i, "codexEffort", v); },
								})
								: h("div", { className: "tc-stack" }, [
									h(ModelInput, {
										catalog: catalog, provider: row.provider, value: row.model, disabled: busy,
										onChange: function (v) { setPoolRow(i, "model", v); },
									}),
									// UI-1（R1）：dsh 行 effort 下拉按行 provider+model 从 /catalog 取档位（替换静态枚举）
									h(EffortInput, {
										catalog: catalog, provider: row.provider, model: row.model, narrow: true,
										value: row.effort, disabled: busy,
										onChange: function (v) { setPoolRow(i, "effort", v); },
									}),
								]),
							h("button", {
								className: "tc-btn ghost danger", type: "button", disabled: busy,
								onClick: function () { removePoolRow(i); },
							}, "删"),
						]);
					}),
					h("button", {
						className: "tc-btn ghost", type: "button", disabled: busy,
						onClick: addPoolRow,
					}, "+ 添加模型"),
				]);
			}

			function setPoolRow(i, field, value) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.poolDirty = true; // 评审 #4：池被编辑 → 保存时显式整体替换
					var rows = next.consultModels || (next.consultModels = []);
					if (!rows[i]) rows[i] = { provider: "", model: "", effort: "", runnerKind: "", codexModel: "", codexEffort: "" };
					rows[i][field] = value;
					if (field === "provider") rows[i].model = "";
					if (field === "runnerKind" && isCliRunnerKind(value)) rows[i].model = ""; // 切到 CLI 族（codex/antigravity）：清 dsh model
					if (field === "codexModel") rows[i].codexEffort = ""; // 评审 C5：模型变更重置 effort
					return next;
				});
				setErrors([]);
				// UI-3（R4/D-12）：池按整池保留（行结构互相关联 + 保存侧净化可能重排索引——见 merge 注释）
				touchDuringBusy(["consultModels"]);
			}
			function addPoolRow() {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.poolDirty = true;
					var rows = next.consultModels || (next.consultModels = []);
					if (rows.length >= 5) return d;
					rows.push({ provider: "", model: "", effort: "", runnerKind: "", codexModel: "", codexEffort: "" });
					return next;
				});
				setErrors([]);
				touchDuringBusy(["consultModels"]); // 结构性变更：整池保留
			}

			function codexCliCard() {
				var cc = draft.codexCli || {};
				var effSrc = fieldSource(base, user, ["codexCli"]);
				var catInfo = codexModels && codexModels.ok
					? "模型目录已拉取：" + codexModels.models.length + " 个模型（来源 " + codexModels.source + " · " + (codexModels.fetchedAt || "").slice(0, 19).replace("T", " ") + " UTC）"
					: "模型目录未拉取：" + ((codexModels && codexModels.error) || "…");
				return h("div", { className: "tc-card", key: "codex" }, [
					h("h4", { className: "tc-sec-title" }, "Codex 通道（codex-cli 后端）"),
					h("div", { className: "tc-help" }, "当「谁来执行」选了 codex-cli 时，从这里取程序位置 / 代理 / AGENTS.md 策略 / 超时。全部可留空（内置默认：codex · inherit · disable · 600000）。当前来源：" + effSrc + "。"),
					h("div", { className: "tc-help" }, "选 codex-app-server 的行不读本节（走平台 provider，只读；见上方池 / 组内提示）。"),
					h("div", { className: "tc-help" }, catInfo),
					h("div", { className: "tc-grid" }, [
						field("Codex 程序在哪", "executable", h("input", {
							className: "tc-field", type: "text", placeholder: "默认直接找 PATH 里的 codex（装了两份时填绝对路径）",
							value: cc.executable,
							disabled: busy,
							onChange: function (e) { setCodexField("executable", e.target.value); },
						}), "默认直接找 PATH 里的 codex；装了两份时建议填绝对路径。"),
						field("没指定模型时用哪个", "model", h(CodexModelInput, {
							catalog: codexModels, value: cc.model || "", disabled: busy,
							onChange: function (v) { setCodexField("model", v); },
						}), "Codex 侧默认模型；行里选了模型就以行为准。"),
						field("走不走代理", "proxyMode", h("select", {
							className: "tc-field",
							value: cc.proxyMode || "",
							disabled: busy,
							onChange: function (e) { setCodexField("proxyMode", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 inherit：先看环境变量，没有则用 Windows 系统代理）"),
							CODEX_PROXY_MODES.map(function (v) { return h("option", { key: v, value: v }, v); }),
						]), "只有把上一项选成 url（自定义地址）才会出现下面的地址框。"),
						cc.proxyMode === "url" ? field("代理地址", "proxyUrl", h("input", {
							className: "tc-field", type: "text", placeholder: "http://127.0.0.1:7897",
							value: cc.proxyUrl,
							disabled: busy,
							onChange: function (e) { setCodexField("proxyUrl", e.target.value); },
						}), "以 http:// 或 https:// 开头。") : null,
						field("读不读 Codex 的 AGENTS.md", "agentsMdPolicy", h("select", {
							className: "tc-field",
							value: cc.agentsMdPolicy || "",
							disabled: busy,
							onChange: function (e) { setCodexField("agentsMdPolicy", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 disable 防行为链劫持）"),
							CODEX_AGENTSMD.map(function (v) { return h("option", { key: v, value: v }, v); }),
						]), "默认 disable，防止行为链被劫持。"),
						field("一次最多等多久", "defaultTimeoutMs", h(TimeField, {
							value: cc.defaultTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setCodexField("defaultTimeoutMs", e.target.value); },
						}), "上限 1 小时（60 分钟），超了会被拒。"),
						field("总共最多跑多久", "budgetCapMs", h(TimeField, {
							value: cc.budgetCapMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setCodexField("budgetCapMs", e.target.value); },
						}), "必须小于 Codex 的总时限。上限 1 小时（60 分钟），超了会被拒。"),
						field("多久没动静算卡死", "idleTimeoutMs", h(TimeField, {
							value: cc.idleTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setCodexField("idleTimeoutMs", e.target.value); },
						}), "二期功能，现在不影响使用。上限 1 小时（60 分钟），超了会被拒。"),
						field("最多同时开几个", "maxConcurrent", h("input", {
							className: "tc-field", type: "number", min: 1, max: 64, step: 1,
							placeholder: "默认 8（全机制叠加共享；超限 fail-fast 不排队）",
							value: cc.maxConcurrent,
							disabled: busy,
							onChange: function (e) { setCodexField("maxConcurrent", e.target.value); },
						}), "开太多会抢内存。"),
						field("eng_coder 用哪条通道", "engCoderRunner", h("select", {
							className: "tc-field",
							value: cc.engCoderRunner || "",
							disabled: busy,
							onChange: function (e) { setCodexField("engCoderRunner", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "dsh（默认——DSH 实现子代理）"),
							h("option", { key: "dsh", value: "dsh" }, "dsh（显式）"),
							h("option", { key: "codex-cli", value: "codex-cli" }, "codex-cli（本地 Codex CLI 写任务）"),
				h("option", { key: "antigravity-cli", value: "antigravity-cli" }, "antigravity-cli（本机 agy · 写模式）"),
						]), "写代码任务的执行后端；只读通道不在选项里。"),
					]),
					h("div", { className: "tc-row" }, [
						h("button", {
							className: "tc-btn ghost", type: "button", disabled: busy || codexLoading,
							onClick: function () {
								// 评审 C3/C4：刷新带草稿 executable；结果按 ok/error 分别反馈
								loadCodexModels(true, (draft.codexCli && draft.codexCli.executable) || "").then(function (d) {
									if (d && d.ok === true) setMsg({ kind: "ok", text: "模型目录已刷新：" + d.models.length + " 个模型（来源 " + d.source + "）" });
									else setMsg({ kind: "error", text: "模型目录刷新失败：" + ((d && d.error) || "未知错误") + "——下拉已降级手输" });
								});
							},
						}, codexLoading ? "刷新中…" : "刷新模型目录"),
					]),
				]);
			}

			function antigravityCliCard() {
				var ag = draft.antigravityCli || {};
				var effSrc = fieldSource(base, user, ["antigravityCli"]);
				var catInfo = antigravityModels && antigravityModels.ok
					? "模型目录已拉取：" + antigravityModels.models.length + " 个模型（来源 " + antigravityModels.source + " · " + (antigravityModels.fetchedAt || "").slice(0, 19).replace("T", " ") + " UTC）"
					: "模型目录未拉取：" + ((antigravityModels && antigravityModels.error) || "…");
				return h("div", { className: "tc-card", key: "antigravity" }, [
					h("h4", { className: "tc-sec-title" }, "Antigravity 通道（agy 后端）"),
					h("div", { className: "tc-help" }, "当「谁来执行」选了 antigravity-cli 时，从这里取程序位置 / 代理 / 模型 / 超时。可留空的项各有内置默认（executable 默认 agy · defaultTimeoutMs 默认 600000 · agentsMdPolicy 默认 disable）；proxyUrl 必须填——未配即拒跑（PROXY_NOT_CONFIGURED、零任务子进程）。当前来源：" + effSrc + "。"),
					h("div", { className: "tc-help" }, "代理是硬前置：每次调用先探活；探不到就秒失败、不创建任务子进程、不自动回落。评审/会诊默认在隔离副本里跑（结构性只读；isolation:none 回落真实工作区 + 事后判定），飞刀/eng_coder 用写模式。"),
					h("div", { className: "tc-help" }, catInfo),
					h("div", { className: "tc-grid" }, [
						field("agy.exe 在哪", "executable", h("input", {
							className: "tc-field", type: "text", placeholder: "默认找 PATH 里的 agy.exe（装了两份时填绝对路径）",
							value: ag.executable || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("executable", e.target.value); },
						}), "必须指向 agy.exe；.cmd shim / shim-only 发行版会被拒绝（RUNNER_UNAVAILABLE）。"),
						field("代理地址", "proxyUrl", h("input", {
							className: "tc-field", type: "text", placeholder: "http://127.0.0.1:7897",
							value: ag.proxyUrl || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("proxyUrl", e.target.value); },
						}), "以 http:// 或 https:// 开头。代理不可达 = PROXY_UNREACHABLE（零任务子进程）。"),
						field("代理探活等多久", "proxyProbeTimeoutMs", h("input", {
							className: "tc-field", type: "number", min: 200, max: 3000, step: 100,
							placeholder: "默认 1500（200~3000）",
							value: ag.proxyProbeTimeoutMs,
							disabled: busy,
							onChange: function (e) { setAntigravityField("proxyProbeTimeoutMs", e.target.value); },
						}), "代理门 ≤ 该值 + 连接耗时；默认 1500ms。"),
						field("没指定模型时用哪个", "model", h(CodexModelInput, {
							catalog: antigravityModels, noun: "antigravity", value: ag.model || "", disabled: busy,
							onChange: function (v) { setAntigravityField("model", v); },
						}), "来自 agy models 的模型 id；行里选了模型就以行为准。"),
						field("默认 effort", "effort", h("select", {
							className: "tc-field",
							value: ag.effort || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("effort", e.target.value); },
						}, [h("option", { key: "", value: "" }, "（未设——CLI 默认）")].concat(ANTIGRAVITY_EFFORTS.map(function (v) { return h("option", { key: v, value: v }, v); }))), "off ⇒ 不传 --effort。"),
						field("一次最多等多久", "defaultTimeoutMs", h(TimeField, {
							value: ag.defaultTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setAntigravityField("defaultTimeoutMs", e.target.value); },
						}), "30000~3600000ms（30s~1h）。"),
						field("多久没动静算卡死", "idleTimeoutMs", h(TimeField, {
							value: ag.idleTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setAntigravityField("idleTimeoutMs", e.target.value); },
						}), "写路径的空闲判定；只读路径恒关。0 = 关。"),
						field("最多同时开几个", "maxConcurrent", h("input", {
							className: "tc-field", type: "number", min: 1, max: 64, step: 1,
							placeholder: "默认 8（超限 fail-fast 不排队）",
							value: ag.maxConcurrent,
							disabled: busy,
							onChange: function (e) { setAntigravityField("maxConcurrent", e.target.value); },
						}), "所有机制叠加共享的全局上限。"),
						field("评审期间仓变化时", "strictReadOnly", h("label", { className: "tc-help" }, [
							h("input", {
								type: "checkbox", checked: ag.strictReadOnly === true, disabled: busy,
								onChange: function (e) { setAntigravityField("strictReadOnly", e.target.checked); },
							}), " 判失败（默认只告警——并发会话同仓写是常用操作）",
						]), "默认不勾：有变化只告警；勾上则只读评审在有仓变化时按失败处理（不签令牌/不合并）。"),
						// ★ 修复轮 #4（第 1 轮代码评审 🟡 #4）：设置页此前没有 isolation 控件 ⇒ 手配值既看不见、
						// 保存一次还会被整体替换写盘清掉。三档语义与后端闭集一致（空串 = 未设，回落默认 copy）。
						field("只读评审怎么隔离", "isolation", h("select", {
							className: "tc-field",
							value: ag.isolation || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("isolation", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 copy：隔离工作副本，结构性只读）"),
							h("option", { key: "copy", value: "copy" }, "copy（默认：真拷贝到临时副本，真实工作区零写入）"),
							h("option", { key: "none", value: "none" }, "none（真实工作区 + 强制事后判定；正文标注「只读降级」）"),
						]), "默认 copy：评审/会诊在隔离副本里以写模式跑，真实工作区从物理上不在写入路径上。none 回落旧行为——只读靠 strictReadOnly 事后判定，且返回正文会标注「只读降级」。"),
						field("读不读项目规则", "agentsMdPolicy", h("select", {
							className: "tc-field",
							value: ag.agentsMdPolicy || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("agentsMdPolicy", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 disable：不自动读 AGENTS.md/GEMINI.md/CLAUDE.md）"),
							h("option", { key: "disable", value: "disable" }, "disable（干净根 + repo 链接；零拷贝）"),
							h("option", { key: "respect", value: "respect" }, "respect（cwd = 项目根，自动读项目规则）"),
						]), "默认 disable：项目规则优先于用户指令（实测），故默认不加载。"),
					]),
					h("div", { className: "tc-row" }, [
						h("button", {
							className: "tc-btn ghost", type: "button", disabled: busy || antigravityLoading,
							onClick: function () {
								loadAntigravityModels(true, (draft.antigravityCli && draft.antigravityCli.executable) || "").then(function (d) {
									if (d && d.ok === true) setMsg({ kind: "ok", text: "antigravity 模型目录已刷新：" + d.models.length + " 个模型（来源 " + d.source + "）" });
									else setMsg({ kind: "error", text: "antigravity 模型目录刷新失败：" + ((d && (d.error || d.code)) || "未知错误") + "——下拉已降级手输" });
								});
							},
						}, antigravityLoading ? "刷新中…" : "刷新模型目录"),
					]),
				]);
			}

			function setAntigravityField(field, value) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.antigravityDirty = true;
					if (!next.antigravityCli) next.antigravityCli = {};
					next.antigravityCli[field] = value;
					return next;
				});
				setErrors([]);
				touchDuringBusy(["antigravityCli." + field]);
			}

			function setCodexField(field, value) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.codexDirty = true;
					if (!next.codexCli) next.codexCli = {};
					next.codexCli[field] = value;
					return next;
				});
				setErrors([]);
				touchDuringBusy(["codexCli." + field]); // UI-3（R4/D-12）：busy 窗口内的编辑记触碰
			}
			function removePoolRow(i) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.poolDirty = true;
					next.consultModels = (next.consultModels || []).filter(function (_, idx) { return idx !== i; });
					return next;
				});
				setErrors([]);
				touchDuringBusy(["consultModels"]); // 结构性变更：整池保留
			}

			function engCard() {
				var effSrcMax = fieldSource(base, user, ["engCoderMaxTokens"]);
				var effSrcEff = fieldSource(base, user, ["engCoderEffort"]);
				var effMax = view.effective.engCoderMaxTokens;
				var effEff = view.effective.engCoderEffort;
				// UI-1（R1）：engCoderEffort 下拉目录化——eng_coder 后端随 codexCli.engCoderRunner 联动：
				// codex-cli 后端 → 目标模型 = codexCli.model（codex models catalog 档位联动）；
				// dsh 后端 → 目标模型 = 父代理路由（设置页不可知）→ dsh 目录档位并集（运行时 L1 兜底）。
				var engCodexRunner = !!(draft.codexCli && (draft.codexCli.engCoderRunner === "codex-cli" || draft.codexCli.engCoderRunner === "antigravity-cli"));
				var engAntigravity = !!(draft.codexCli && draft.codexCli.engCoderRunner === "antigravity-cli");
				var engEffortControl = engCodexRunner
					? h(CodexEffortInput, {
						catalog: engAntigravity ? antigravityModels : codexModels, model: engAntigravity ? ((draft.antigravityCli && draft.antigravityCli.model) || "") : ((draft.codexCli && draft.codexCli.model) || ""),
						value: draft.engCoderEffort, disabled: busy,
						onChange: function (v) { setField(["engCoderEffort"], v); },
					})
					: h(EffortInput, {
						catalog: catalog, value: draft.engCoderEffort, disabled: busy,
						onChange: function (v) { setField(["engCoderEffort"], v); },
					});
				return h("div", { className: "tc-card", key: "eng" }, [
					h("h4", { className: "tc-sec-title" }, "eng_coder 子代理"),
					h("div", { className: "tc-help" }, "实现子代理的输出预算与推理档。当前生效：一次最多输出 " + (effMax === undefined ? "65536（默认）" : effMax) + "（" + effSrcMax + "） · 想得多细 " + (effEff || "low（默认）") + "（" + effSrcEff + "）"),
					h("div", { className: "tc-help" }, engCodexRunner
						? "后端 codex-cli：档位取 codex 模型目录（随 Codex 通道的默认模型联动）。"
						: "后端 dsh：档位取本机 dsh 模型目录并集（实际目标模型 = 父代理路由，保存后由运行时按模型校验 / 回落）。"),
					h("div", { className: "tc-grid" }, [
						field("一次最多输出多少", "engCoderMaxTokens", h("input", {
							className: "tc-field", type: "number", min: 1, step: 1024,
							placeholder: "默认 65536",
							value: draft.engCoderMaxTokens,
							disabled: busy,
							onChange: function (e) { setField(["engCoderMaxTokens"], e.target.value); },
						}), "调小会把预算留给正文，但复杂改动可能被截断。"),
						field("想得多细", "engCoderEffort", engEffortControl, "写代码建议保持 high。"),
					]),
				]);
			}

			// —— 批36-补4（§19.5 / §19.9）：原「会诊看门狗 / design token 有效期」一张卡**拆成两张** ——
			//   `consultTimeoutMs` 归会诊 tab（T-25 的上限提示住在这里）；`engTokenTtlMs` 归高级 tab。
			//   不拆就无法把两个不同 tab 的字段正确归位（设计档 §19.9 明写）。

			/** 会诊 tab：看门狗（单个模型的超时上限；T-25 断言本函数的数字输入 + 单位下拉 + 上限提示）。 */
			function consultWatchdogCard() {
				return h("div", { className: "tc-card", key: "consultwd" }, [
					h("h4", { className: "tc-sec-title" }, "看门狗"),
					h("div", { className: "tc-grid" }, [
						field("会诊看门狗", "consultTimeoutMs", h(TimeField, {
							value: draft.consultTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setField(["consultTimeoutMs"], e.target.value); },
						}), "上限 60 分钟（1 小时），超了会被拒；到点强制交付已有回答（只影响该模型，不终止整轮）。"),
					]),
					h("div", { className: "tc-baseline" }, "当前生效："
						+ (effConsultTo === undefined ? "以 base 配置为准" : formatDuration(effConsultTo)) + "（" + consultToSource + "）"),
				]);
			}

			/** 高级 tab：设计令牌有效期（§19.5「评审通过后给实现用的授权凭证，过期要重评」）。 */
			function engTokenTtlCard() {
				return h("div", { className: "tc-card", key: "engttl" }, [
					h("h4", { className: "tc-sec-title" }, "设计令牌"),
					h("div", { className: "tc-grid" }, [
						field("设计令牌有效期", "engTokenTtlMs", h(TimeField, {
							value: draft.engTokenTtlMs, units: TIME_UNITS_MHD, disabled: busy,
							onChange: function (e) { setField(["engTokenTtlMs"], e.target.value); },
						}), "评审通过后给实现用的授权凭证，过期要重评。最长 30 天，超了会被拒。"),
					]),
					h("div", { className: "tc-help" }, "过期后 eng_coder 会拒绝该 token，但有两条出路（D-30 / FR-T5）：设计文档集自评审通过起未变更（路径 + 内容指纹一致）时自动续期——同一 uuid 顺延有效期并回传新令牌串，无需重跑评审；只有文档集已变更、或该次评审未绑定文档集 / 记录来自旧版本插件时才需要重新发起设计评审。设得过短会提高续期与重评频率。"),
					h("div", { className: "tc-baseline" }, "当前生效："
						+ (effEngTtl === undefined ? "以 base 配置为准" : formatDuration(effEngTtl)) + "（" + engTtlSource + "）"),
				]);
			}

			// —————————— 批 36-补2（设计档 docs/2026-10-16-task-ledger-design.md §十七）：个人任务台账 ——————————
			// 三个键各一个控件，**逐条对齐 §17.4**：
			//   · `mode`  ⇒ 下拉（standalone / off）——合法值是闭集两元素，自由文本只会制造非法态；
			//   · `docPaths` ⇒ 多行文本域，**一行一个路径**（行序即数组序；split/join 双向无损）；
			//   · `copyTemplate` ⇒ 文本域（高 3 行）+ **实时字数 / 上限**提示。
			// 数据面：读 = `view.base/user/effective` 三栏口径（user 面可编辑、effective 面实际生效）；
			// 写 = 既有 `PUT /config`（不新增第二个写盘点）；恢复默认 = 既有 `DELETE /config`（整节恢复）。
			// 空态（§17.4）：`user.ledger` 不存在 ⇒ 控件显示**默认值**，并标注「未在 user 配置中显式设置」。
			function ledgerCard() {
				var lg = (draft && draft.ledger) || ledgerToDraft(null);
				var effLg = view.effective && view.effective.ledger && typeof view.effective.ledger === "object"
					? view.effective.ledger
					: {};
				var userHasLedger = hasPath(user, ["ledger"]);
				var lgSource = userHasLedger ? ("来源 " + fieldSource(base, user, ["ledger"])) : "未在 user 配置中显式设置 ⇒ 当前用内置默认";
				var tpl = typeof lg.copyTemplate === "string" ? lg.copyTemplate : "";
				var pathsArr = textToDocPaths(typeof lg.docPathsText === "string" ? lg.docPathsText : "");
				var effMode = typeof effLg.mode === "string" ? effLg.mode : LEDGER_DEFAULT_MODE;
				var effPaths = dedupePaths(Array.isArray(effLg.docPaths) ? effLg.docPaths : []); // 批 44 修复轮2（交付评审 #1）：去重口径 —— 与下方「已填 N / 8」同一口径，同屏两个数字不再打架
				var effTpl = typeof effLg.copyTemplate === "string" && effLg.copyTemplate.trim() !== ""
					? effLg.copyTemplate
					: LEDGER_DEFAULT_COPY_TEMPLATE;
				var tplOver = tpl.length > LEDGER_COPY_MAX_CHARS;
				var pathsOver = dedupePaths(pathsArr).length > LEDGER_MAX_DOC_PATHS;
				return h("div", { className: "tc-card", key: "ledger" }, [
					h("h4", { className: "tc-sec-title" }, "个人任务台账（ledger）"),
					h("div", { className: "tc-help" }, "任务台账的三个配置键：开关 · 结构化文档路径清单 · 复制话术模板。不改这三个键也能用——缺省即内置默认。"),
					h("div", { className: "tc-help" }, lgSource
						+ " · 当前生效（effective 面）：开不开 " + (effMode === "off" ? "关" : "开")
						+ " · 文档清单 " + effPaths.length + " 条"
						+ " · 话术 " + effTpl.length + " 字"),
					h("div", { className: "tc-grid" }, [
						field("开不开", "ledger.mode", h("select", {
							className: "tc-field",
							value: lg.mode,
							disabled: busy,
							onChange: function (e) { setLedgerField("mode", e.target.value); },
						}, LEDGER_MODE_OPTIONS.map(function (v) {
							return h("option", { key: v, value: v }, LEDGER_MODE_LABEL[v] || v);
						})), "关掉后看板消失，但「防漂移状态」照常显示。"),
						field("问任务时开头加什么话", "ledger.copyTemplate", h("textarea", {
							className: "tc-field tc-cmd",
							rows: 3,
							placeholder: "默认即「" + LEDGER_DEFAULT_COPY_TEMPLATE + "」",
							value: lg.copyTemplate,
							disabled: busy,
							onChange: function (e) { setLedgerField("copyTemplate", e.target.value); },
						}), "点「问这一项」会把这句 + 任务内容一起复制好。上限 500 字。"),
					]),
					h("div", { className: "tc-help" }, "话术模板字数：" + tpl.length + " / " + LEDGER_COPY_MAX_CHARS
						+ (tplOver ? "（已超上限——保存会被后端拒绝）" : "")
						+ " · 模板就是「问这一项」复制出来那句话的开头，后面会自动接上「要问的这一项 / 当前状态 / 怎么算完成」"),
					field("要盯住的文档", "ledger.docPaths", h("textarea", {
						className: "tc-field tc-cmd",
						rows: 4,
						placeholder: "一行一个路径（相对工作区根）；留空 = 不看板渲染文档勾选态",
						value: lg.docPathsText,
						disabled: busy,
						onChange: function (e) { setLedgerField("docPathsText", e.target.value); },
					}), "一行一个。看板会把它们的验收表读成「核验进度」。最多 8 条。"),
					h("div", { className: "tc-help" }, "已填 " + dedupePaths(pathsArr).length + " / " + LEDGER_MAX_DOC_PATHS
						+ (pathsOver ? "（已超上限——保存会被后端拒绝）" : "")
						+ " 条 · 行序即清单顺序；空行自动忽略"),
					h("div", { className: "tc-help" }, "恢复默认：用页面底部的「恢复默认（删除自定义配置）」——它与本页其它键共用一条整节恢复通道（不新增单键重置）。"),
				]);
			}

			var effIpg = view.effective.advisor;
			var ipgValue = effIpg && typeof effIpg.includeProjectGuide === "boolean" ? effIpg.includeProjectGuide : false;
			var ipgSource = fieldSource(base, user, ["advisor", "includeProjectGuide"]);
			var effMaxOut = effIpg && typeof effIpg.maxOutputTokens === "number" ? effIpg.maxOutputTokens : undefined;
			var maxOutSource = fieldSource(base, user, ["advisor", "maxOutputTokens"]);
			// 批 5（FR-CB5）：上下文窗口当前生效回显 = **仅配置层**（复用 fieldSource；不显示
			// runtime/fallback——那是评审时才知道的运行时事实，设置页进程取不到，故不新增 GET 载荷）
			var effCtxWin = effIpg && typeof effIpg.contextTokens === "number" ? effIpg.contextTokens : undefined;
			var ctxWinSource = fieldSource(base, user, ["advisor", "contextTokens"]);
			// 批 7（D-P4）· 批 13（R-6）：三个声明键的当前生效回显（仅配置层，复用 fieldSource；U2 来源标注）
			var effStdDoc = effIpg && typeof effIpg.standardsDoc === "string" ? effIpg.standardsDoc : undefined;
			var stdDocSource = fieldSource(base, user, ["advisor", "standardsDoc"]);
			var effMapDoc = effIpg && typeof effIpg.documentMapDoc === "string" ? effIpg.documentMapDoc : undefined;
			var mapDocSource = fieldSource(base, user, ["advisor", "documentMapDoc"]);
			var effCritDoc = effIpg && typeof effIpg.criteriaDoc === "string" ? effIpg.criteriaDoc : undefined;
			var critDocSource = fieldSource(base, user, ["advisor", "criteriaDoc"]);
			// UI-5（R5 §7.2 / D-27）：dsh 后台任务挂死兜底截止——当前生效 + 来源标注（U2）
			var effDshBg = view.effective.dshBackgroundTimeoutMs;
			var dshBgSource = fieldSource(base, user, ["dshBackgroundTimeoutMs"]);
			// D-29：会诊看门狗 / design token 有效期（两键此前只在 entry base 可改）
			var effConsultTo = view.effective.consultTimeoutMs;
			var consultToSource = fieldSource(base, user, ["consultTimeoutMs"]);
			var effEngTtl = view.effective.engTokenTtlMs;
			var engTtlSource = fieldSource(base, user, ["engTokenTtlMs"]);

			// —— 批36-补4（§19.3）：4 个 tab 的内容。源码顺序 = 面板内从上到下 ——
			// ★ 为什么拆成 advancedTop / advancedRest 并在中间定义 consultTab：
			//   `test/path-kind.test.mjs` 的 T-PK13 用「projectdocs 卡片 → consultPoolCard()」的
			//   源码切片界定「一张卡片三个文本框」；保持这两个锚点相邻（中间只有 projectdocs
			//   自己的三个输入框），那条既有腿零改动即继续成立。
			var advancedTop = [
				h("div", { className: "tc-card", key: "ipg" }, [
					h("h4", { className: "tc-sec-title" }, "评审记忆"),
					h("label", { className: "tc-switchline" }, [
						h("input", {
							type: "checkbox",
							checked: !!(draft.advisor && draft.advisor.includeProjectGuide),
							disabled: busy,
							onChange: function (e) { setField(["advisor", "includeProjectGuide"], e.target.checked); },
						}),
						h("span", { className: "tc-fieldhead" }, [
							h("span", { className: "tc-fieldname" }, "评审时读不读项目记忆"),
							h("span", { className: "tc-fk" }, "includeProjectGuide"),
						]),
					]),
					h("div", { className: "tc-help" }, "打开后评审会参考 AGENTS.md 里的项目约定；默认关闭，只认你显式给的文档。当前生效："
						+ ipgValue + "（来源 " + ipgSource + "）"),
				]),
				h("div", { className: "tc-card", key: "maxout" }, [
					h("h4", { className: "tc-sec-title" }, "评审输出预算"),
					h("div", { className: "tc-grid" }, [
						field("评审最多输出多少", "maxOutputTokens", h("input", {
							className: "tc-field", type: "number", min: MAX_OUTPUT_TOKENS_MIN, max: MAX_OUTPUT_TOKENS_MAX, step: 1024,
							placeholder: "默认 16384",
							value: draft.advisor.maxOutputTokens,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "maxOutputTokens"], e.target.value); },
						}), "推理型模型 high / max 档会先烧推理再出正文——预算不足时评审会以空响应收场。"),
					]),
					h("div", { className: "tc-help" }, "当前生效："
						+ (effMaxOut === undefined ? "16384（默认）" : effMaxOut) + "（" + maxOutSource + "）· 合法区间 " + MAX_OUTPUT_TOKENS_MIN + "~" + MAX_OUTPUT_TOKENS_MAX + "。"),
				]),
				h("div", { className: "tc-card", key: "ctxwin" }, [
					h("h4", { className: "tc-sec-title" }, "评审上下文窗口（contextTokens）"),
					h("div", { className: "tc-grid" }, [
						field("模型窗口有多大", "contextTokens", h("input", {
							className: "tc-field", type: "number", min: CONTEXT_TOKENS_MIN, max: CONTEXT_TOKENS_MAX, step: 1024,
							placeholder: "留空 = 评审时自动跟随模型",
							value: draft.advisor.contextTokens,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "contextTokens"], e.target.value); },
						}), "照抄模型规格页上的窗口大小；留空 = 评审时自动跟随模型。"),
					]),
					h("div", { className: "tc-hint" }, "口径 = 模型窗口（照抄模型规格页，不是判死线）：评审的压缩触发与判死线由它按 0.8／0.8 派生。"
						+ "留空 = 评审时自动跟随（运行时解析该路由的适配器窗口；不可得则保守兜底 131072，并在评审尾部注明原因）。"
						+ "合法区间 " + CONTEXT_TOKENS_MIN + "~" + CONTEXT_TOKENS_MAX + "。"
						+ "注意：若把上面的 maxOutputTokens 调得很大而本键窗口较小，20% 头寸可能盖不住输出预算——此时放宽本键或调低输出预算。"
						+ "当前生效（配置层）：" + (effCtxWin === undefined ? "未设置" : effCtxWin) + "（来源 " + ctxWinSource + "）。"),
				]),
				// 批 7（D-P4/D-P8/J8/J11）· 批 13（R-6）：三个「项目文档」声明键——一张卡片三个文本框。
				// 键 = advisor.standardsDoc（项目标准文档）· advisor.documentMapDoc（文档地图）·
				// advisor.criteriaDoc（code 评审的判据正文）。
				// 三者都是字符串文档路径（相对会话 cwd；无合法区间 ⇒ 无 min/max，D-P15）。
				// 撤销语义（AC-P12c / 锚 B11；批 58 翻案 AG-36）：清空文本框 = 发送 null（= 删除该 user 键）
				// （见 draftToPayload）；空串现在会被服务端 400，「空字段不发送」则会把用户锁死在已声明态。
				// 注：本切片落在既有 T-CB9 的静态锁范围内（该锁断言渲染串零 markdown 强调泄漏）。
				h("div", { className: "tc-card", key: "projectdocs" }, [
					h("h4", { className: "tc-sec-title" }, "项目文档声明"),
					h("div", { className: "tc-hint" }, "这三个键把「评审按什么判」交给项目自己声明（不再写死任何文件名，故插件可移植）。留空/清空 = 未声明：注入器走显式降级句（不是静默跳过）。路径必须是文档文件（服务端用与写门禁同一个判据 isDocPath 预检）；是否可读在评审时判——声明了却读不到会响亮点名该配置键。"),
					h("div", { className: "tc-grid" }, [
						field("项目标准文档", "advisor.standardsDoc", h("input", {
							className: "tc-field", type: "text",
							placeholder: "path/to/standards.md（相对会话 cwd；清空=撤销声明）",
							value: draft.advisor.standardsDoc,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "standardsDoc"], e.target.value); },
						}), "设计评审的「标准符合性」维度据它评判；两个评审面 round1 都注入。"),
						field("文档地图", "advisor.documentMapDoc", h("input", {
							className: "tc-field", type: "text",
							placeholder: "path/to/doc-map.md（相对会话 cwd；清空=撤销声明）",
							value: draft.advisor.documentMapDoc,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "documentMapDoc"], e.target.value); },
						}), "设计评审的「文档归属」维度据它评判；只在设计评审 round1 注入。"),
						field("代码评审判据文档", "advisor.criteriaDoc", h("input", {
							className: "tc-field", type: "text",
							placeholder: "path/to/criteria.md（相对会话 cwd；清空=撤销声明）",
							value: draft.advisor.criteriaDoc,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "criteriaDoc"], e.target.value); },
						}), "代码评审的判据正文；未声明时走遗留链（探 .thincoder/advisor.md → 内置五条判据）。"),
					]),
					h("div", { className: "tc-hint" }, "standardsDoc = 项目标准文档（设计评审的「标准符合性」维度据它评判；两个评审面 round1 都注入，与工程模式开关无关）。当前生效（配置层）："
						+ (effStdDoc === undefined ? "未声明" : effStdDoc) + "（来源 " + stdDocSource + "）。"),
					h("div", { className: "tc-hint" }, "documentMapDoc = 文档地图（设计评审的「文档归属」维度据它评判；只在设计评审 round1 注入，代码评审无此段）。当前生效（配置层）："
						+ (effMapDoc === undefined ? "未声明" : effMapDoc) + "（来源 " + mapDocSource + "）。"),
					h("div", { className: "tc-hint" }, "criteriaDoc = 判据正文（代码评审 round1 的「Review Criteria」段、设计评审 round1 的「Review Criteria (project)」段都用它）。未声明时：代码面走遗留链（探 .thincoder/advisor.md → 内置五条判据），设计面用设计向缺省判据（legacy 不参与）。当前生效（配置层）："
						+ (effCritDoc === undefined ? "未声明" : effCritDoc) + "（来源 " + critDocSource + "）。"),
				]),
			];
			var consultTab = [
				consultPoolCard(),
				consultWatchdogCard(),
			];
			var advancedRest = [
				codexCliCard(),
				antigravityCliCard(),
				engCard(),
				h("div", { className: "tc-card", key: "dshbg" }, [
					h("h4", { className: "tc-sec-title" }, "后台任务"),
					h("div", { className: "tc-grid" }, [
						field("后台任务超时", "dshBackgroundTimeoutMs", h(TimeField, {
							value: draft.dshBackgroundTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setField(["dshBackgroundTimeoutMs"], e.target.value); },
						}), "作业跑太久会被判定挂死。上限 1 小时（60 分钟），超了会被拒。"),
					]),
					h("div", { className: "tc-help" }, "覆盖三条后台 dsh 路径：advisor 评审预算超 codexCli.budgetCapMs 自动派发的 job、escalate / eng_coder 传 background=true 派发的 job。到点 abort（子代理 abort / llm 流 abort）+ 超时信封（partial 保留），防挂起导致 job 永悬。"),
					h("div", { className: "tc-baseline" }, "当前生效："
						+ (effDshBg === undefined ? formatDuration(1800000) + "（默认）" : formatDuration(effDshBg)) + "（" + dshBgSource + "）"),
				]),
				engTokenTtlCard(),
			];
			var commonTab = [
				h(SessionCard, {
					key: "session",
					sessionId: currentSessionId, summary: summary, busy: busy,
					onApply: applySession, onReset: resetSession,
					onRefresh: function () { refreshSession(currentSessionId); },
				}),
				groupCard("round1"),
				groupCard("convergence"),
			];
			var ledgerTab = [ledgerCard()];
			var tabBodies = {
				common: commonTab,
				consult: consultTab,
				ledger: ledgerTab,
				advanced: advancedTop.concat(advancedRest),
			};
			var activeBody = tabBodies[activeTab] || commonTab;

			// —— 底部生效值汇总（§19.6：一条；tabular-nums）——
			var effRound1 = view.effective.advisor && view.effective.advisor.round1 ? view.effective.advisor.round1 : {};
			var effectiveLine = "现在实际生效："
				+ (effRound1.provider || "跟随当前会话") + " · "
				+ (effRound1.model || "跟随当前会话") + " · "
				+ (effRound1.effort || "默认档") + " · "
				+ (effRound1.timeoutMs === undefined ? "默认超时" : formatDuration(effRound1.timeoutMs));

			return h("div", { className: "tc-page" }, [
				h("h3", { className: "tc-heading" }, "Thincoder 全局配置"),
				h("div", { className: "tc-help" }, "这里改的是评审 / 会诊 / 任务台账的全局默认值。留空 = 跟随当前会话或内置默认；保存后立即生效，不用重启。"),
				msg ? h("div", { className: "tc-msg " + msg.kind }, msg.text) : null,
				errors.length > 0
					? h("div", { className: "tc-errors" }, errors.map(function (e, i) {
						return h("div", { key: i, className: "tc-errline" }, "✕ " + e);
					}))
					: null,
				// §19.3：真 button[role=tab]（不是折叠区）；首屏 = 常用。
				h(SettingsTabs, { tabs: SETTINGS_TABS, active: activeTab, onSelect: setActiveTab }),
				h("div", {
					className: "tc-panel", role: "tabpanel",
					id: "tc-panel-" + activeTab,
					"aria-labelledby": "tc-tab-" + activeTab,
				}, activeBody),
				h("div", { className: "tc-effective" }, effectiveLine),
				h("div", { className: "tc-actions" }, [
					h("button", {
						className: "tc-btn primary", type: "button", disabled: busy,
						onClick: saveGlobal,
					}, "保存全局默认"),
					h("button", {
						className: "tc-btn ghost danger", type: "button", disabled: busy,
						onClick: restoreGlobal,
					}, "恢复默认（删除自定义配置）"),
				]),
			]);
		}

		//#endregion

		//#region apply / 注册（settings.section slot；样式一次性注入并在 dispose 时移除）

		var STYLE_ID = "thincoder-suite-settings-style";
		// 样式对齐宿主设置面板（v0.5）：全部使用宿主语义 token（--dsw-alias-*，主题随动）；
		// 正文 ≥13px、提示 ≥12px（UX 审查）。
		// ★ 批36-补3（设计档 §十八 ②）：卡片面自本批起是**毛玻璃**（半透明 + 模糊），不再是
		//   不透明表面 bg-layer-1 —— 保住用户的壁纸皮肤（那是他的选择，不是缺陷）。
		var STYLE_CSS = [
			// 批36-补3（§十八 ②）：毛玻璃的**唯一变量源**（面板与设置页共用）。
			// ★★ 底色**必须**用 color-mix 从主题基底色派生，**绝不硬编码白/黑**：
			//    `--dsw-alias-bg-base` 在深色主题下是深色，写死 #ffffff 会变成一块刺眼的白板。
			// ★ 62% 的不透明度是刻意的：既保住壁纸，又让文字比「全透明」清楚（可接受降级）。
			".tc-page,.tc-tasks{--tc-glass-bg:color-mix(in srgb, var(--dsw-alias-bg-base, #ffffff) 62%, transparent);--tc-glass-brd:color-mix(in srgb, var(--dsw-alias-label-primary, #111111) 14%, transparent);--tc-glass-blur:blur(14px) saturate(1.08)}",
			".tc-stack{display:flex;flex-direction:column;gap:10px}",
".tc-page{display:flex;flex-direction:column;gap:12px;max-width:820px;padding:2px 0 20px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary)}",
			// §19.6 三级字号：标题 17/700 · 节标题 12.5/700 · 正文与控件 12 · 说明 11
			".tc-heading{margin:0;font-size:17px;font-weight:700;color:var(--dsw-alias-label-primary)}",
			".tc-card{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:9px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-card-title{font-weight:600;font-size:13.5px;display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-primary)}",
			".tc-badge{font-size:11px;font-weight:400;padding:1px 8px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}",
			".tc-badge.on{background:transparent;border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}",
			".tc-hint{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1.6}",
			// §19.4 说明层：11px / muted / 行高 1.6（说明它影响什么）
			".tc-help{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1.6}",
			".tc-baseline{font-size:11px;color:var(--dsw-alias-label-secondary);background:transparent;border-left:2px solid var(--dsw-alias-border-l2);border-radius:0;padding:2px 0 2px 9px}",
			".tc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:13px 14px}",
			".tc-fieldbox{display:flex;flex-direction:column;gap:4px;min-width:0}",
			// §19.4 三层：主标签 12/600 前景 · 技术键 9.5/400 muted · 说明 11 muted
			".tc-fieldhead{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}",
			".tc-fieldname{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}",
			".tc-fk{font-size:9.5px;font-weight:400;color:var(--dsw-alias-label-caption);font-family:ui-monospace,monospace}",
			".tc-field{box-sizing:border-box;width:100%;min-width:0;font:inherit;font-size:12px;padding:6px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary)}",
			".tc-field:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}",
			".tc-field.narrow{width:auto;min-width:110px}",
			// 警示描边（§19.5 目录降级；腿 T-26a）
			".tc-field.tc-warn{border-color:var(--dsw-alias-state-error-primary)}",
			".tc-warn-help{color:var(--dsw-alias-state-error-primary)}",
			// §19.6：下拉 appearance:none + 自绘箭头（两个 5×5 线性渐变拼三角）
			"select.tc-field{appearance:none;-webkit-appearance:none;padding-right:26px;background-image:linear-gradient(45deg,transparent 50%,var(--dsw-alias-label-secondary) 50%),linear-gradient(135deg,var(--dsw-alias-label-secondary) 50%,transparent 50%);background-position:calc(100% - 14px) calc(50% - 1px),calc(100% - 9px) calc(50% - 1px);background-size:5px 5px,5px 5px;background-repeat:no-repeat}",
			// §19.5 / T-25：时间字段两段式（数字输入 + 单位下拉）
			".tc-time{display:flex;gap:6px;align-items:center;min-width:0}",
			".tc-time-num{flex:1 1 auto;width:auto;min-width:0}",
			".tc-time-unit{flex:0 0 92px;width:92px}",
			// §19.3 / T-24：4 tab 按钮条；§19.6：一张整体面板 + 内部细分隔线（不再每块套卡片）
			".tc-tabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:0 2px}",
			".tc-tab{font:inherit;font-size:12.5px;padding:7px 14px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;margin-bottom:-1px;border-radius:8px 8px 0 0}",
			".tc-tab:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".tc-tab.active{color:var(--dsw-alias-label-primary);font-weight:600;border-bottom-color:var(--dsw-alias-brand-primary)}",
			".tc-panel{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:12px;padding:16px;backdrop-filter:var(--tc-glass-blur);display:flex;flex-direction:column}",
			// 面板内的节：不再各自套卡片——扁平、靠 1px 分隔线分节（§19.6）
			".tc-panel .tc-card{background:transparent;border:0;border-radius:0;padding:0;backdrop-filter:none;gap:13px}",
			".tc-panel>.tc-card+.tc-card{border-top:1px solid var(--dsw-alias-border-l1);padding-top:14px;margin-top:14px}",
			".tc-sec-title{margin:0;font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary)}",
			// 底部生效值汇总（§19.6）
			".tc-effective{font-variant-numeric:tabular-nums;font-size:11.5px;color:var(--dsw-alias-label-secondary);border-top:1px dashed var(--dsw-alias-border-l1);padding-top:9px}",
			".tc-identified{font-size:12px;color:var(--dsw-alias-state-success-primary)}",
			".tc-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}",
			".tc-row.pool{display:grid;grid-template-columns:1fr 1fr 150px 58px;gap:6px;align-items:center}",
			".tc-colhead{display:grid;grid-template-columns:1fr 1fr 150px 58px;gap:6px;font-size:11px;color:var(--dsw-alias-label-caption);padding:0 2px}",
			".tc-cmd{font-family:ui-monospace,monospace;font-size:11.5px;resize:vertical;color:var(--dsw-alias-label-primary)}",
			".tc-summary{margin:0;white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:11.5px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:7px 10px;max-height:150px;overflow:auto;color:var(--dsw-alias-label-secondary)}",
			".tc-btn{font:inherit;font-size:12.5px;padding:5px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer}",
			".tc-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}",
			".tc-btn.primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}",
			".tc-btn.primary:hover{background:var(--dsw-alias-button-primary-hover)}",
			".tc-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:transparent}",
			".tc-btn.danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}",
			".tc-btn:disabled{opacity:.5;cursor:not-allowed}",
			".tc-btn:disabled:hover{background:transparent}",
			".tc-field:disabled{opacity:.55;cursor:not-allowed}",
			".tc-switchline{display:flex;gap:9px;align-items:center;cursor:pointer}",
			".tc-msg{padding:7px 11px;border-radius:8px;font-size:12.5px;white-space:pre-wrap}",
			".tc-msg.ok{background:transparent;border:1px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}",
			".tc-msg.error{background:transparent;border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}",
			".tc-msg.info{background:transparent;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}",
			".tc-errors{background:transparent;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;padding:7px 11px;font-size:12.5px;color:var(--dsw-alias-state-error-primary)}",
			".tc-errline{margin:1px 0}",
			".tc-actions{display:flex;gap:9px}",
			// 批 36：任务台账看板（只读面）——沿用本档既有变量与半径，不引入新依赖
			// ★ 2026-10-17 视觉修复（父会话用 Win32 截图实证）：面板**没有底色** ⇒ 壁纸直接透过文字，
			//   折叠时整个正文区就是一块空壁纸（用户说的"样式不太对"主要来源）。
			//   better-sidebar 的 tab 容器本身不画底 ⇒ 由内容自画；变量用同档在用的 bg-base。
			// ★ 2026-10-17 视觉修复 v2（父会话 Win32 截图 + 读 better-sidebar 自身 CSS 取证）：
			//   v1 写的 `min-height:100%` 在 **flex 父容器**里会塌成内容高度 ⇒ 只有文字那条有底色，
			//   下面仍是壁纸（用户实测「切了 tab 还是不行」）。正确形态看 better-sidebar 自己的面板：
			//     .nArs4W_pane{background:var(--dsw-alias-bg-base); flex:1; min-height:0; ...}
			//     .bdiHEa_root{background:var(--dsw-alias-bg-base); height:100%; min-height:0; ...}
			//   ⇒ `flex:1 1 auto` + `height:100%` + `min-height:0`（批38 起根容器**不自己滚**，
			//      滚动交给下面的 `.tc-tasks-scroll` —— 设计档 §21.2 FR-1）。
			// 批38（设计档 §21.2 FR-1）：根容器**撑满面板但自己不滚** —— 滚动交给 `.tc-tasks-scroll`。
			//   ★ `min-height:0` 必须与 `flex:1 1 auto` 同时在场：弹性子项默认 `min-height:auto`，
			//     内容撑高后**滚不动**（用户实测「任务超过 4 个就看不到下面的」）。
			".tc-tasks{display:flex;flex-direction:column;gap:8px;padding:10px;font-size:12.5px;color:var(--dsw-alias-label-primary);flex:1 1 auto;height:100%;min-height:0;box-sizing:border-box}",
			// 顶栏固定（不随内容滚走）：摘要 + 全部展开 / 全部收起 / 刷新 / 收起面板
			".tc-tasks-head{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;flex:0 0 auto}",
			// ★ FR-1 的内容区：唯一滚动容器 + **常显细滚动条**。深色主题走 light-dark()，不许硬编码。
			//   滚动条宽 9px、thumb `border:2px solid transparent` + `background-clip:padding-box` ⇒ 视觉 5px 圆角条。
			".tc-tasks-legendwrap{padding:8px 10px 2px}",
".tc-tasks-scroll{display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:light-dark(rgba(0,0,0,.28),rgba(255,255,255,.3)) transparent;padding-right:2px}",
			".tc-tasks-scroll::-webkit-scrollbar{width:9px}",
			".tc-tasks-scroll::-webkit-scrollbar-track{background:transparent}",
			".tc-tasks-scroll::-webkit-scrollbar-thumb{border-radius:999px;border:2px solid transparent;background-clip:padding-box;background-color:light-dark(rgba(0,0,0,.26),rgba(255,255,255,.28))}",
			".tc-tasks-scroll::-webkit-scrollbar-thumb:hover{background-color:light-dark(rgba(0,0,0,.42),rgba(255,255,255,.45))}",
			// ★ 2026-10-17 缺陷修复：原为 `break-all` ⇒ Windows 长路径会在词中断字（用户实测 `tasks.j n`）；
			//   改成按词断，并在组件层把路径缩短成末两段（全文进 title）。
			".tc-tasks-meta{font-size:11.5px;color:var(--dsw-alias-label-caption);word-break:break-word;font-family:ui-monospace,monospace}",
			// ★ 长文本（目标 / 判据可达数百字）**只显示 2 行**，全文在 title 里
			".tc-tasks-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;text-overflow:ellipsis}",
			// 批36-补3（§十八 ②）：卡片级元素套毛玻璃（概览 / 分区 / 防漂移区）；**行不套模糊**（性能）。
			".tc-tasks-drift{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:7px 10px;display:flex;flex-direction:column;gap:3px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-tasks-drift-summary{display:flex;align-items:center;gap:8px;min-width:0}",
			".tc-tasks-drift-summary-text{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-drift-toggle{flex:0 0 auto;padding:2px 9px;font-size:11.5px}",
			".tc-tasks-drift-body{display:flex;flex-direction:column;gap:3px}",
			".tc-tasks-kv{font-size:11.5px;color:var(--dsw-alias-label-secondary);word-break:break-word}",
			// 2026-12-16 v2.1：紧凑总览（scope 切换 + 五态计数/分段进度条）取代旧大环图主视觉。
			".tc-tasks-overview{display:flex;flex-direction:column;gap:8px;background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:10px 12px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-tasks-counts{display:flex;gap:6px 10px;flex-wrap:wrap;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-count-item{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-variant-numeric:tabular-nums}",
			".tc-tasks-progress{display:flex;flex-direction:column;gap:4px}",
			".tc-tasks-progress-track{display:flex;width:100%;height:8px;border-radius:999px;overflow:hidden;background:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)}",
			".tc-tasks-progress-seg{display:block;height:100%;flex:0 0 auto}",
			".tc-tasks-progress-cap{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
			".tc-tasks-filters{display:flex;gap:5px;flex-wrap:wrap;align-items:center}",
			".tc-tasks-filter{padding:3px 9px;font-size:11.5px;border-radius:999px}",
			".tc-tasks-body{display:flex;flex-direction:column;gap:10px}",
			// 分区 = 卡片级（毛玻璃 + 模糊）；分区标题 12px / 正文 12.5px（§十八 ③ 两级字号）
			".tc-tasks-sec{display:flex;flex-direction:column;gap:6px;background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:10px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-tasks-h{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-sec-toggle{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;font:inherit;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);background:transparent;border:0;padding:0;cursor:pointer;text-align:left}",
			".tc-tasks-sec-toggle:hover{color:var(--dsw-alias-label-primary)}",
			// 批38（§21.2 FR-4 ③）：分区标题前的状态色条（3×11 圆角，颜色由组件按分区语义给）
			".tc-tasks-secbar{display:inline-block;flex:0 0 auto;width:3px;height:11px;border-radius:2px}",
			// 批38（§21.2 FR-4 ④）：看板顶部的**五态图例行**（五个色点 + 名字；色值与五态色板同源）
			".tc-tasks-legend5{display:flex;gap:6px 10px;flex-wrap:wrap;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-legend5-item{display:flex;align-items:center;gap:4px;white-space:nowrap}",
			".tc-tasks-legend5-dot{display:inline-block;flex:0 0 auto;width:8px;height:8px;border-radius:50%}",
			// ★ 任务行只给**半透明底**，刻意**不加** backdrop-filter（§18.5：长列表上每行一次模糊会掉帧）。
			// 批38（§21.2 FR-4 ①）：行 = **4px 状态色条** + 正文（视觉稿 viz/visualization-9ea5610b.html 的结构）。
			".tc-tasks-row{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;display:flex;flex-direction:row;overflow:hidden}",
			".tc-tasks-stripe{display:block;flex:0 0 auto;width:4px}",
			".tc-tasks-rowbody{display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-width:0;padding:7px 10px}",
			// 默认紧凑单行：行头是独立 button（aria-expanded），详情/动作由组件层按状态决定是否渲染。
			".tc-tasks-title{display:flex;gap:6px;align-items:center;flex-wrap:nowrap;min-width:0}",
			".tc-tasks-rowhead{display:flex;gap:6px;align-items:center;flex:1 1 auto;min-width:0;font:inherit;color:inherit;background:transparent;border:0;padding:0;cursor:pointer;text-align:left;overflow:hidden}",
			".tc-tasks-rowhead:hover .tc-tasks-name{text-decoration:underline}",
			".tc-tasks-rowhead:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:4px}",
			".tc-tasks-name{min-width:0;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".tc-tasks-blockreason{flex:0 1 auto;min-width:0;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-state-error-primary)}",
			".tc-tasks-claim-compact{flex:0 0 auto;padding:2px 10px;font-size:11.5px}",
			".tc-tasks-id{font-family:ui-monospace,monospace;font-size:11.5px;color:var(--dsw-alias-label-caption)}",
			// 批38（§21.2 FR-4 ②）：状态从**淡描边**改**实心彩色 pill（白字）**；
			//   与优先级徽标的分工：优先级 = 软底 + 同色描边 + 同色字（轻），状态 = 实心（重）⇒ 不靠色相区分。
			".tc-tasks-status{display:inline-block;font-size:10.5px;line-height:1.5;padding:1px 7px;border-radius:999px;font-weight:700;letter-spacing:.02em;color:#FFFFFF;white-space:nowrap}",
			".tc-st-todo{background:#94A3B8}",
			".tc-st-claim{background:#6366F1}",
			".tc-st-doing{background:#0EA5E9}",
			".tc-st-block{background:#EF4444}",
			".tc-st-done{background:#22C55E}",
			// 批38（§21.2 FR-2 / §21.3）：优先级徽标**不再显示裸数字**，改档位词（紧急/高/中/低）。
			//   ≥9 紧急 #DC2626 · 6..8 高 #EA580C · 3..5 中 #D97706 · 1..2 低 #64748B；
			//   `0` 与负数**仍不渲染任何元素**（T-21a 继续生效）。台账里存的仍是数字（排序零改动）。
			".tc-tasks-prio{display:inline-block;font-size:11px;line-height:1.5;padding:1px 6px;border-radius:999px;border:1px solid currentColor;font-weight:600;letter-spacing:.02em;white-space:nowrap}",
			".tc-prio-urgent{color:#DC2626;background:color-mix(in srgb,#DC2626 12%,transparent)}",
			".tc-prio-high{color:#EA580C;background:color-mix(in srgb,#EA580C 12%,transparent)}",
			".tc-prio-mid{color:#D97706;background:color-mix(in srgb,#D97706 12%,transparent)}",
			".tc-prio-low{color:#64748B;background:color-mix(in srgb,#64748B 12%,transparent)}",
			// 2026-12-16 v2.1：旧大环图及其图例已按新决定移除，由分段进度条取代。
			".tc-tasks-check{font-size:11.5px;color:var(--dsw-alias-label-secondary);word-break:break-word}",
			".tc-tasks-actions{display:flex;gap:6px;flex-wrap:wrap}",
			".tc-tasks-detail{border:1px solid var(--tc-glass-brd);background:var(--tc-glass-bg);border-radius:10px;padding:6px 8px;display:flex;flex-direction:column;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-note{font-size:11.5px;color:var(--dsw-alias-label-caption)}",
			".tc-tasks-empty{font-size:12px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-manual{display:flex;flex-direction:column;gap:6px}",
		].join("\n");

		function ensureStyle() {
			if (typeof document === "undefined") return null;
			var old = document.getElementById(STYLE_ID);
			// ★★ 2026-10-17 **实证出来的 bug**：原来这里写 `if (old) return old;` —— **只复用标签、从不更新内容**。
			//   后果：插件模块重载了（JS 是新的）而 `<style>` 还是旧的 ⇒ 用户实测「按钮变了、底色没变」。
			//   ⇒ 存在即**用新 CSS 覆盖**（幂等，代价是一次字符串赋值）。
			if (old) { old.textContent = STYLE_CSS; return old; }
			var tag = document.createElement("style");
			tag.id = STYLE_ID;
			tag.dataset.plugin = "@dsh-external/dsh-thincoder-suite";
			tag.textContent = STYLE_CSS;
			document.head.appendChild(tag);
			return tag;
		}

		//#region 批 36：个人任务台账看板 tab（**只读渲染面**）
		//
		// 设计依据：docs/2026-10-16-task-ledger-design.md FR-5 / FR-7 / FR-11 · §7.3 · §7.4。
		// 四条硬约束（逐条对应腿）：
		//   ① **可选依赖一律 `ctx.get`，绝不写进 `inject`**：把 betterSidebar 声明进 inject ⇒
		//      没装该插件的部署上**整个客户端半边永久 pending**（连设置页一起死）——设计档 §五末的
		//      「可选依赖怎么表达」注 + 腿 T-8①；
		//   ② **零存储**（N-1）：本区块不写盘、不用 localStorage/sessionStorage、不落任何持久态；
		//      tab 的展开与选中由 better-sidebar 自己按会话管（§7.3）；
		//   ③ **数据只来自 host 的 `/tasks` 端点**——而那一端由 `readTasksView()` 派生（设计-D3 三面同源）。
		//      本区块**不解析 tasks.json**、不持有第二份任务状态；
		//   ④ **看板不可写**（设计-D9）：没有打勾、没有改进度——完成必须带凭据，写入口只有工具/对话。
		//
		// ★ U-1（「点一下就在侧边开一个会话」）**未经端到端实测** ⇒ 本批走设计档明写的**降级路径**：
		//   点任务 = **点开看详情（三要素）+ 一键复制话术**（不假装支持"点开就能聊"）。

		var TASKS_TAB_ID = "thincoder:tasks";
		var TASKS_POLL_MS = 15000; // 展开且可见时的拉取间隔（纯拉取，无推送——§7.4 C-2）

		// ★★ 2026-10-17 **缺口修复**（用户实测「重启后找不到面板」）：`betterSidebar.registerTab` 只是把
		//   **tab 类型**存进一个 Map（better-sidebar `lib/client.js:1415-1425`），**它不会让任何东西出现在侧栏**；
		//   内置面板同样走这条注册路、但各自另有**打开**入口 ⇒ 只注册不打开 = 「存在但不可见」。
		//   真正摆出来的动作是 `openTab({type})`（同档 `:1516`；别的插件写法见 `:24045`）。
		//   ★ 护栏用**纯内存标志**（本页面生命周期内只自动开一次）—— **刻意不用 sessionStorage**：
		//     N-1「看板零存储」的腿把任何 storage 写都计入违规（T-4a），而 better-sidebar 自己会持久化
		//     已打开的 tab ⇒ 无需我们记任何东西。打开失败只 warn，不连累设置页。
		var tasksAutoOpened = false;

		/** apply() 时捕获的 better-sidebar 服务（看板组件在 factory 层，拿不到 apply 里的 ctx）。 */
		var tasksSidebar = null;

		/**
		 * 打开一个**侧边会话**。★ U-1 实测结论（2026-10-17，回答「点任务能不能在侧边开个会话」）：
		 *   - `sidechat` 是 better-sidebar 的**内置 tab 类型**（其 `lib/client.js:24747`），
		 *     `openTab({ type: "sidechat" })` 可以打开（别的插件也这么用，见同档 `:24045`）；
		 *   - 但它的种子 `consumeSidechatSeed()`（`:23363-23372`）**只携带 threadId**，
		 *     **没有任何预填正文的通道** ⇒ **能开、不能预填**。
		 *   ⇒ 所以本面板的形态是「**复制话术 + 打开侧边会话**」，用户粘一下即可。
		 * @returns {boolean} 是否真的尝试打开了（false ⇒ 调用方**不要**声称"已打开"）
		 */
		function openSideChatTab() {
			try {
				if (tasksSidebar && typeof tasksSidebar.openTab === "function") {
					tasksSidebar.openTab({ type: "sidechat" });
					return true;
				}
			} catch (e0) { /* 打开失败 ⇒ 如实降级成"只复制" */ }
			return false;
		}

		/** 拉取看板载荷（GET /thincoder-suite/api/tasks；栅栏在 host 侧，本处只管取）。 */
		function fetchTasks(sessionId) {
			return apiCall("GET", "/tasks?sessionId=" + encodeURIComponent(sessionId || ""));
		}

		/**
		 * **接手**（批 36-补 · 设计档 §16.2 的交接动作）：`POST /tasks/claim`。
		 * ★ 这条路**不自己写盘、不自己判归属**：host 侧先 `readTasksView()` 拿 rev、再把请求送进
		 *   **同一道写门** `applyTaskClaim`（只改 owner/claimedFrom），然后把**刷新后的整份载荷**回给本页
		 *   ⇒ 本组件仍然只是「渲染 host 给的载荷」（零状态机、零第二份真源）。
		 */
		function claimTask(sessionId, id) {
			return apiCall("POST", "/tasks/claim", { sessionId: sessionId || "", id: String(id || "") });
		}

		/** 复制（复用既有 copyText：成功 true；失败 ⇒ 调用方把文本显示在可选中区块里）。 */
		function copyOrShow(text, setManual) {
			if (copyText(text)) return true;
			setManual(text);
			return false;
		}

		/** 台账路径的**显示用**短形式：只给末两段（全文在 `title` 里；路径本身一个字符都不改）。 */
		function shortLedgerPath(p) {
			var s = String(p || "");
			if (!s) return "（无路径）";
			var sep = s.indexOf("\\") >= 0 ? "\\" : "/";
			var parts = s.split(/[\\/]+/).filter(function (x) { return x !== ""; });
			if (parts.length <= 2) return s;
			return "…" + sep + parts.slice(-2).join(sep);
		}

		/**
		 * 漂移区的一行。★ 2026-10-17 缺陷修复：`goal.objective` 与 `criteria.check` 可能是**几百字**
		 * （用户实测：面板被一条 500 字的目标原文占满）⇒ **面板只给 2 行**，全文放 `title`（悬停可读）。
		 * 截断是**显示层**的，不改任何读数。
		 */
		function DriftLine(props) {
			var text = String(props.text == null ? "" : props.text);
			return h("div", { className: "tc-tasks-kv tc-tasks-clamp", title: props.label + "：" + text },
				props.label + "：" + text);
		}

		/**
		 * 防漂移状态区（FR-11；读数全部由 host 给，本区块零计算）。
		 * 2026-12-16 v2.1：默认折叠为一行摘要（可展开），不再一上来铺多行。
		 */
		function DriftBlock(props) {
			var d = props.drift;
			var expanded = props.expanded === true;
			if (!d) return h("div", { className: "tc-tasks-drift" }, "防漂移状态区：读数不可得（不影响任务台账）");
			var goalText = (d.goal && d.goal.objective) || "（无活跃目标）";
			var critText = (d.criteria && d.criteria.check) || "（无判据记录）";
			var debtText = (d.debts && d.debts.length) ? d.debts.join(" · ") : "无";
			var pushText = String(d.pushback || 0);
			var summary = "防漂移状态区 · 目标：" + goalText + " · 判据：" + critText + " · 欠账：" + debtText + " · 推回 " + pushText;
			return h("div", { className: "tc-tasks-drift" + (expanded ? " expanded" : " collapsed") },
				h("div", { className: "tc-tasks-drift-summary" },
					h("span", { className: "tc-tasks-drift-summary-text", title: summary }, summary),
					typeof props.onToggle === "function"
						? h("button", { type: "button", className: "tc-btn tc-tasks-drift-toggle", "aria-expanded": expanded ? "true" : "false", onClick: props.onToggle }, expanded ? "收起摘要" : "展开摘要")
						: null),
				expanded ? h("div", { className: "tc-tasks-drift-body" },
					h(DriftLine, { label: "当前目标", text: goalText }),
					h(DriftLine, { label: "判据", text: critText }),
					h(DriftLine, { label: "欠账", text: debtText }),
					h(DriftLine, { label: "本回合被推回次数", text: pushText })) : null);
		}

		//#region 批36-补3（设计档 §十八）：优先级徽标 + 五态色板 / 2026-12-16 v2.1 概览筛选与紧凑行（**纯渲染，零计算真源**）
		//
		// ★ 数据面零改动：`boardRowOf` 早已把 `priority` 传进载荷（lib/tool-tasks.mjs:166 一带）——
		//   本区块只负责把既有读数**露出来**，不新增任何状态字段、不写盘。

		/**
		 * 优先级**档位**（§21.2 FR-2 / §21.3 ①；2026-10-18 用户裁定：徽标不再显示裸数字）。
		 *   ≥9 紧急 #DC2626 · 6..8 高 #EA580C · 3..5 中 #D97706 · 1..2 低 #64748B。
		 * @post 只决定**档位词与类名**；`0 / 负数` 不进本函数（调用方先判 `< 1`，T-21a 继续生效）。
		 */
		function priorityTierOf(p) {
			if (p >= 9) return { cls: "tc-prio-urgent", label: "紧急" };
			if (p >= 6) return { cls: "tc-prio-high", label: "高" };
			if (p >= 3) return { cls: "tc-prio-mid", label: "中" };
			return { cls: "tc-prio-low", label: "低" };
		}

		/**
		 * 行首优先级徽标（§21.2 FR-2；取代 §18.3 ① 的 `P{priority}` 裸数字形态）。
		 * @post `priority >= 1` ⇒ 渲染一个 span；**0 / 缺省 / 负数 / 非法 ⇒ 返回 null（不渲染任何元素）**
		 *       ——「满屏 P0」是噪音，用户明确裁定不显示（负数与 0 同待遇）。
		 * @post 文案 = **档位词**（紧急 / 高 / 中 / 低）；台账里存的仍是数字，排序零改动。
		 */
		function PriorityBadge(props) {
			var p = Number(props && props.priority);
			if (!isFinite(p) || p < 1) return null;
			var tier = priorityTierOf(p);
			return h("span", { className: "tc-tasks-prio " + tier.cls }, tier.label);
		}

		/**
		 * 五态色板（用户裁定；腿见设计档 §19.9「环图腿」/ §21.2 FR-4：待办 / 已接手 / 在做 / 卡住 / 完成）。
		 * 顺序即环图分段顺序、图例顺序与状态色条取色顺序。
		 */
		var TASK_RING = [
			{ status: "待办", color: "#94A3B8" },
			{ status: "已接手", color: "#6366F1" },
			{ status: "在做", color: "#0EA5E9" },
			{ status: "卡住", color: "#EF4444" },
			{ status: "完成", color: "#22C55E" },
		];

		// ★ 批38：五态 → 行色条色值 / 状态 pill 实心色类。**单一真源仍是 TASK_RING**（不另抄色板）。
		var TASK_STATUS_COLOR = {};
		var TASK_STATUS_CLASS = {};
		(function initTaskStatusMaps() {
			var suffixes = ["todo", "claim", "doing", "block", "done"];
			for (var i = 0; i < TASK_RING.length; i++) {
				TASK_STATUS_COLOR[TASK_RING[i].status] = TASK_RING[i].color;
				TASK_STATUS_CLASS[TASK_RING[i].status] = "tc-st-" + suffixes[i];
			}
		})();

		/**
		 * 分区 → 状态色（§21.2 FR-4 ③：分区标题带状态色条）。
		 * `decisions` 用「待办」灰（这批项还没动，等用户拍板）；其余按分区语义取五态色。
		 */
		var SECTION_STATUS = { decisions: "待办", blocked: "卡住", active: "在做", done: "完成" };

		/** 分区标题色条的颜色；未知分区 ⇒ 待办灰（不抛、不返回空串）。 */
		function sectionColorOf(key) {
			var st = SECTION_STATUS[key];
			return TASK_STATUS_COLOR[st] || "#94A3B8";
		}

		/** 五态图例行（§21.2 FR-4 ④）：五个色点 + 名字，放在看板正文顶部。 */
		function StatusLegend() {
			return h("div", { className: "tc-tasks-legend5" },
				TASK_RING.map(function (s) {
					return h("span", { key: s.status, className: "tc-tasks-legend5-item" },
						h("span", { className: "tc-tasks-legend5-dot", style: { background: s.color } }),
						s.status);
				}));
		}

		/** 未知状态的中性色（不借五态任何一色，避免把 unknown 当完成/待办）。 */
		var TASK_UNKNOWN_COLOR = "#A8A29E";

		/** 2026-12-16 v2.1：总览始终由图例 + 文字计数组成（不只靠颜色）；计数由 host 派生。 */
		var TASK_FILTERS = [
			{ key: "all", label: "全部" },
			{ key: "open", label: "未完成" },
			{ key: "decision", label: "待决策" },
			{ key: "todo", label: "待办" },
			{ key: "claim", label: "已接手" },
			{ key: "doing", label: "在做" },
			{ key: "blocked", label: "卡住" },
			{ key: "done", label: "完成" },
		];
		var TASK_GROUP_KEYS = ["decisions", "blocked", "active", "done"];

		/** 八档筛选谓词：待决策 = kind==="decision" && status!=="完成"（与五态可重叠）；未完成 = status!=="完成"。 */
		function matchesTaskFilter(t, filterKey) {
			var task = t || {};
			switch (filterKey) {
				case "open": return task.status !== "完成";
				case "decision": return task.kind === "decision" && task.status !== "完成";
				case "todo": return task.status === "待办";
				case "claim": return task.status === "已接手";
				case "doing": return task.status === "在做";
				case "blocked": return task.status === "卡住";
				case "done": return task.status === "完成";
				default: return true;
			}
		}

		/** 旧载荷缺字段/形状非法 ⇒ null（隐藏进度条与分布，不把缺失当 0、不在前端重算）。 */
		function validStatusCounts(sc) {
			if (!sc || typeof sc !== "object") return null;
			for (var i = 0; i < TASK_RING.length; i++) {
				var n = sc[TASK_RING[i].status];
				if (typeof n !== "number" || !isFinite(n) || n < 0 || Math.floor(n) !== n) return null;
			}
			var u = sc.unknown;
			if (typeof u !== "number" || !isFinite(u) || u < 0 || Math.floor(u) !== u) return null;
			return sc;
		}
		function validProgress(pg) {
			if (!pg || typeof pg !== "object") return null;
			var done = pg.done, total = pg.total, percent = pg.percent;
			if (typeof done !== "number" || !isFinite(done) || done < 0 || Math.floor(done) !== done) return null;
			if (typeof total !== "number" || !isFinite(total) || total < 0 || Math.floor(total) !== total) return null;
			if (typeof percent !== "number" || !isFinite(percent) || percent < 0 || percent > 100 || Math.floor(percent) !== percent) return null;
			if (done > total) return null;
			return pg;
		}

		/** 当前 scope 的分区（老载荷回落顶层字段）。 */
		function scopeViewOf(data, activeScope) {
			var d = data || {};
			return (d.views && d.views[activeScope]) || d;
		}
		/** 当前 scope 的有效分区键（用于「全部收起」折叠所有组）。 */
		function groupKeysOf(data, activeScope) {
			var view = scopeViewOf(data, activeScope);
			var keys = [];
			var sections = (view && Array.isArray(view.sections)) ? view.sections : [];
			for (var i = 0; i < sections.length; i++) if (sections[i] && sections[i].key) keys.push(sections[i].key);
			return keys.length > 0 ? keys : TASK_GROUP_KEYS.slice();
		}
		/** 当前 scope 全部渲染行的 id（含折叠的完成组；「全部展开」用）。 */
		function allTaskIdsOf(data, activeScope) {
			var view = scopeViewOf(data, activeScope);
			var ids = [];
			var sections = (view && Array.isArray(view.sections)) ? view.sections : [];
			for (var i = 0; i < sections.length; i++) {
				var list = (sections[i] && Array.isArray(sections[i].tasks)) ? sections[i].tasks : [];
				for (var j = 0; j < list.length; j++) if (list[j] && list[j].id != null) ids.push(list[j].id);
			}
			return ids;
		}
		/** 某筛选命中所在的分区键（选中筛选时把这些组自动展开）。 */
		function groupKeysWithMatches(data, activeScope, filterKey) {
			var view = scopeViewOf(data, activeScope);
			var keys = [];
			var sections = (view && Array.isArray(view.sections)) ? view.sections : [];
			for (var i = 0; i < sections.length; i++) {
				var s = sections[i];
				if (!s) continue;
				var list = Array.isArray(s.tasks) ? s.tasks : [];
				var hit = false;
				for (var j = 0; j < list.length; j++) if (matchesTaskFilter(list[j], filterKey)) { hit = true; break; }
				if (hit && s.key) keys.push(s.key);
			}
			return keys;
		}
		/** 紧凑行的短阻断原因（纯显示层截断；全文放 title 悬停可读）。 */
		function shortBlockedReason(reason) {
			var s = String(reason == null ? "" : reason).replace(/\s+/g, " ").trim();
			if (s.length <= 36) return s;
			var head = s.slice(0, 35);
			if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1);
			return head + "…";
		}
		function hasInSet(set, key) {
			return Boolean(set && typeof set.has === "function" && set.has(key));
		}
		//#endregion

		/**
		 * 单条任务行（**没有状态写操作**：详情 / 问这一项 / 在侧边聊 ＋「接手」只改归属）。
		 * 2026-12-16 v2.1：默认紧凑单行；行头是独立 button（aria-expanded，只切换 expandedRowIds），
		 * 详情由独立 detailId 控制；claimable 紧凑行始终显示紧凑「接手」兄弟按钮（不嵌套 button）。
		 */
		function TaskRow(props) {
			var t = props.task;
			var onDetail = props.onDetail;
			var onCopy = props.onCopy;
			var onSideChat = props.onSideChat;
			var onClaim = props.onClaim;
			var onToggleRow = props.onToggleRow;
			var expanded = props.expanded === true;
			var detailOpen = props.detailOpen === true;
			var statusCls = TASK_STATUS_CLASS[t.status] || "tc-st-todo";
			var statusColor = TASK_STATUS_COLOR[t.status] || "#94A3B8";
			var blocked = t.blockedReason ? String(t.blockedReason) : "";
			return h("div", { className: "tc-tasks-row" + (expanded ? " expanded" : " compact") },
				// 批38（§21.2 FR-4 ①）：行左侧 **4px 状态色条**（五态一眼可见）
				h("span", { className: "tc-tasks-stripe", style: { background: statusColor } }),
				h("div", { className: "tc-tasks-rowbody" },
					h("div", { className: "tc-tasks-title" },
						h("button", {
							type: "button",
							className: "tc-tasks-rowhead",
							"aria-expanded": expanded ? "true" : "false",
							title: expanded ? "收起这一行" : "展开这一行",
							onClick: function () { if (typeof onToggleRow === "function") onToggleRow(t.id); },
						},
							h(PriorityBadge, { priority: t.priority }),
							h("span", { className: "tc-tasks-id" }, t.id),
							h("span", { className: "tc-tasks-status " + statusCls }, t.statusTag),
							h("span", { className: "tc-tasks-name" }, " " + t.title),
							blocked ? h("span", { className: "tc-tasks-blockreason", title: "卡在哪：" + blocked }, " · " + shortBlockedReason(blocked)) : null),
						// 紧凑行直接可见的「接手」：行头 button 的**兄弟**按钮（绝不嵌套），仅由 host 的 canClaim 决定
						t.canClaim && onClaim
							? h("button", { type: "button", className: "tc-btn primary tc-tasks-claim-compact", onClick: function () { onClaim(t); } }, "接手")
							: null),
					expanded ? h("div", { className: "tc-tasks-check" }, "怎么算完成：" + (t.check || "（未写）")) : null,
					expanded ? h("div", { className: "tc-tasks-note" },
						"归属：" + (t.owner ? t.owner : "无归属")
						+ (t.claimedFrom ? "（接手自 " + t.claimedFrom + "）" : "")
						+ (t.createdBy && t.createdBy !== t.owner ? " · 建单人：" + t.createdBy : "")) : null,
					expanded ? h("div", { className: "tc-tasks-actions" },
						h("button", { type: "button", className: "tc-btn", onClick: function () { onDetail(t); } }, detailOpen ? "收起详情" : "看详情"),
						h("button", { type: "button", className: "tc-btn", onClick: function () { onCopy(t.copyPrompt); } }, "问这一项"),
						onSideChat ? h("button", { type: "button", className: "tc-btn", onClick: function () { onSideChat(t); } }, "在侧边聊") : null) : null,
					(detailOpen && t.click) ? h("div", { className: "tc-tasks-detail" },
						h("div", { className: "tc-tasks-h" }, "人话说明"),
						h("div", null, t.click.plain),
						h("div", { className: "tc-tasks-h" }, "相关文档"),
						h("ul", null, (t.click.docs || []).map(function (p, i) { return h("li", { key: i }, p); })),
						h("div", { className: "tc-tasks-h" }, "核验进度"),
						h("ul", null, (t.click.progress || []).map(function (p, i) { return h("li", { key: i }, p); })),
						h("div", { className: "tc-tasks-note" },
							"（U-1 已实测：能打开侧边会话，但它的种子只携带 threadId、没有预填正文的通道 ⇒ "
							+ "本面板是「复制话术 + 打开侧边会话」，粘一下即可。）")) : null));
		}

		/**
		 * 看板正文（**纯渲染**：只吃 host 给的载荷；本函数即腿 T-14 的渲染面）。
		 * 分区顺序 = `data.sections` 给的顺序（host 侧保证**决策区置顶**）；**空分区不渲染**。
		 * ★ 批 36-补：**三区**（本会话 / 待接手（N）/ 全部）由 host 载荷的 `scopes` ＋ `views` 决定；
		 *   本组件只负责切换与渲染，**不算归属**（`canClaim` 也由 host 给）。
		 */
		function TasksBoardBody(props) {
			var data = props.data || {};
			var onDetail = props.onDetail;
			var onCopy = props.onCopy;
			var onCopyAll = props.onCopyAll;
			var onSideChat = props.onSideChat;
			var onClaim = props.onClaim;
			var activeScope = props.activeScope;
			var onScope = props.onScope;
			var activeFilter = props.activeFilter || "all";
			var expandedRowIds = props.expandedRowIds;
			var collapsedGroups = props.collapsedGroups;
			var detailId = props.detailId == null ? null : props.detailId;
			var onToggleRow = props.onToggleRow;
			var onToggleGroup = props.onToggleGroup;
			var onFilter = props.onFilter;
			var onToggleDrift = props.onToggleDrift;
			var driftExpanded = props.driftExpanded === true;
			var nodes = [];
			var driftNode = h(DriftBlock, { key: "drift", drift: data.drift, expanded: driftExpanded, onToggle: onToggleDrift });
			// 账本 rev/路径降为次级信息（放到底部）；off 模式保持 防漂移 + 关闭说明 + 次级 meta。
			var metaNode = h("div", { key: "meta", className: "tc-tasks-meta", title: data.path || "" },
				"账本 rev=" + String(data.rev || 0) + " · " + shortLedgerPath(data.path)
				+ (data.malformed ? " · ⚠ 文件畸形（写面已 fail-closed）" : ""));
			if (data.offNote) {
				nodes.push(driftNode);
				nodes.push(h("div", { key: "off", className: "tc-tasks-note" }, data.offNote));
				nodes.push(metaNode);
				return h("div", { className: "tc-tasks-body" }, nodes);
			}
			var view = scopeViewOf(data, activeScope);
			var statusCounts = validStatusCounts(view && view.statusCounts);
			var progress = validProgress(view && view.progress);
			// —— 顶部紧凑总览：scope 切换 + 五态计数 + 分段进度条（claimable 隐藏进度条，只显示分布/计数）——
			var scopes = Array.isArray(data.scopes) ? data.scopes : [];
			var overviewChildren = [];
			if (scopes.length > 0 && typeof onScope === "function") {
				overviewChildren.push(h("div", { key: "scopes", className: "tc-tasks-actions tc-tasks-scopes" },
					scopes.map(function (s) {
						return h("button", {
							key: s.key,
							type: "button",
							className: "tc-btn" + (s.key === activeScope ? " primary" : ""),
							"aria-pressed": s.key === activeScope ? "true" : "false",
							onClick: function () { onScope(s.key); },
						}, s.title + "（" + (s.count || 0) + "）");
					})));
			}
			if (statusCounts) {
				var countItems = [];
				for (var ci = 0; ci < TASK_RING.length; ci++) {
					var cst = TASK_RING[ci].status;
					countItems.push(h("span", { key: "count-" + cst, className: "tc-tasks-count-item" },
						h("span", { className: "tc-tasks-legend5-dot", style: { background: TASK_RING[ci].color } }),
						cst + " " + statusCounts[cst]));
				}
				if (statusCounts.unknown > 0) {
					countItems.push(h("span", { key: "count-unknown", className: "tc-tasks-count-item tc-tasks-count-unknown", title: "未识别的状态以中性色计入总数" },
						h("span", { className: "tc-tasks-legend5-dot", style: { background: TASK_UNKNOWN_COLOR } }),
						"未知 " + statusCounts.unknown));
				}
				overviewChildren.push(h("div", { key: "counts", className: "tc-tasks-counts" }, countItems));
			}
			// 分段进度条只在 host 字段有效且非 claimable 时渲染；旧载荷缺字段/形状非法 ⇒ 整块隐藏。
			if (statusCounts && progress && activeScope !== "claimable") {
				var segNodes = [];
				var totalForBar = progress.total;
				for (var pi = 0; pi < TASK_RING.length; pi++) {
					var pst = TASK_RING[pi].status;
					var pn = statusCounts[pst];
					var pw = totalForBar > 0 ? ((pn / totalForBar) * 100) : 0;
					segNodes.push(h("span", {
						key: "seg-" + pst,
						className: "tc-tasks-progress-seg",
						"data-status": pst,
						title: pst + " " + pn,
						style: { width: pw + "%", background: TASK_RING[pi].color },
					}));
				}
				if (statusCounts.unknown > 0) {
					var uw = totalForBar > 0 ? ((statusCounts.unknown / totalForBar) * 100) : 0;
					segNodes.push(h("span", {
						key: "seg-unknown",
						className: "tc-tasks-progress-seg",
						"data-status": "unknown",
						title: "未知 " + statusCounts.unknown,
						style: { width: uw + "%", background: TASK_UNKNOWN_COLOR },
					}));
				}
				overviewChildren.push(h("div", { key: "progress", className: "tc-tasks-progress" },
					h("div", {
						className: "tc-tasks-progress-track",
						role: "progressbar",
						"aria-label": "完成进度",
						"aria-valuemin": "0",
						"aria-valuemax": "100",
						"aria-valuenow": String(progress.percent),
					}, segNodes),
					h("div", { className: "tc-tasks-progress-cap" }, "完成 " + progress.done + "/" + progress.total + " · " + progress.percent + "%")));
			}
			if (overviewChildren.length > 0) nodes.push(h("div", { key: "overview", className: "tc-tasks-overview" }, overviewChildren));
			nodes.push(driftNode);
			// host 空态（当前 scope 真的没有任务）与「当前筛选无匹配」严格区分。
			if (view && view.emptyState) {
				nodes.push(h("div", { key: "empty", className: "tc-tasks-empty" }, view.emptyState));
				nodes.push(metaNode);
				return h("div", { className: "tc-tasks-body" }, nodes);
			}
			// —— 八档筛选 chips（只过滤列表，不改上方总览）——
			var filterNodes = TASK_FILTERS.map(function (f) {
				return h("button", {
					key: f.key,
					type: "button",
					className: "tc-btn tc-tasks-filter" + (activeFilter === f.key ? " primary" : ""),
					"aria-pressed": activeFilter === f.key ? "true" : "false",
					onClick: function () { if (typeof onFilter === "function") onFilter(f.key); },
				}, f.label);
			});
			nodes.push(h("div", { key: "filters", className: "tc-tasks-filters", role: "group", "aria-label": "按状态筛选" }, filterNodes));
			var sections = (view && Array.isArray(view.sections)) ? view.sections : [];
			var filteredSections = [];
			for (var i = 0; i < sections.length; i++) {
				var s = sections[i];
				if (!s) continue;
				if (s.countOnly) {
					if ((s.count || 0) === 0) continue;
					filteredSections.push({ section: s, countOnly: true, tasks: [] });
					continue;
				}
				var list = Array.isArray(s.tasks) ? s.tasks : [];
				if (list.length === 0) continue; // 空分区不渲染
				var filtered = activeFilter === "all" ? list.slice() : list.filter(function (t) { return matchesTaskFilter(t, activeFilter); });
				if (filtered.length === 0) continue;
				filteredSections.push({ section: s, countOnly: false, tasks: filtered });
			}
			if (filteredSections.length === 0) {
				var filterLabel = activeFilter;
				for (var fi = 0; fi < TASK_FILTERS.length; fi++) if (TASK_FILTERS[fi].key === activeFilter) filterLabel = TASK_FILTERS[fi].label;
				nodes.push(h("div", { key: "filter-empty", className: "tc-tasks-empty" }, "当前筛选无匹配：没有符合「" + filterLabel + "」的任务。"));
			}
			filteredSections.forEach(function (fs) {
				var sec = fs.section;
				if (fs.countOnly) {
					nodes.push(h("div", { key: sec.key, className: "tc-tasks-sec" },
						h("div", { className: "tc-tasks-h" },
							h("span", { className: "tc-tasks-secbar", style: { background: sectionColorOf(sec.key) } }),
							"—— " + sec.title + "（" + (sec.count || 0) + "）——")));
					return;
				}
				var collapsed = hasInSet(collapsedGroups, sec.key);
				var listForSec = fs.tasks;
				var secChildren = [];
				secChildren.push(h("div", { key: "head", className: "tc-tasks-h" },
					h("button", {
						type: "button",
						className: "tc-tasks-sec-toggle",
						"aria-expanded": collapsed ? "false" : "true",
						onClick: function () { if (typeof onToggleGroup === "function") onToggleGroup(sec.key); },
					},
						h("span", { className: "tc-tasks-secbar", style: { background: sectionColorOf(sec.key) } }),
						sec.title + "（" + listForSec.length + "）" + (sec.top ? " · 置顶" : ""))));
				if (sec.key === "decisions" && view.copyAllDecisions) {
					secChildren.push(h("div", { key: "copyall", className: "tc-tasks-actions" },
						h("button", { type: "button", className: "tc-btn primary", onClick: function () { onCopyAll(view.copyAllDecisions); } }, "复制全部待你决策的项")));
				}
				if (!collapsed) {
					var rowNodes = listForSec.map(function (t) {
						return h(TaskRow, {
							key: t.id,
							task: t,
							expanded: hasInSet(expandedRowIds, t.id),
							detailOpen: detailId === t.id,
							onToggleRow: onToggleRow,
							onDetail: onDetail,
							onCopy: onCopy,
							onSideChat: onSideChat,
							onClaim: onClaim,
						});
					});
					secChildren = secChildren.concat(rowNodes);
				}
				nodes.push(h("div", { key: sec.key, className: "tc-tasks-sec" }, secChildren));
			});
			nodes.push(h("div", { key: "readonly", className: "tc-tasks-note" },
				"看板不能打勾/改进度——完成必须带凭据；唯一的归属写入是「接手」（只改 owner，不改状态）。"));
			// FR-8 / US-10：结构化文档只读源（勾选态 + 「验收五件齐没齐」；**不可写**）
			var docs = data.docs || [];
			if (docs.length > 0) {
				var docNodes = [h("div", { key: "docsh", className: "tc-tasks-h" }, "结构化文档（只读）")];
				for (var d = 0; d < docs.length; d++) {
					var doc = docs[d];
					if (!doc.ok) {
						docNodes.push(h("div", { key: "d" + d, className: "tc-tasks-check" }, doc.path + "：⚠ " + doc.error));
						continue;
					}
					var c = doc.counts || {};
					docNodes.push(h("div", { key: "d" + d, className: "tc-tasks-check" },
						doc.path + "：共 " + (c.total || 0) + " 条 · TODO " + (c.TODO || 0) + " · DOING " + (c.DOING || 0)
						+ " · BLOCKED " + (c.BLOCKED || 0) + " · PASS " + (c.PASS || 0) + " · FAIL " + (c.FAIL || 0)
						+ " · 未识别 " + (c.UNKNOWN || 0)));
					var rows = (doc.rows || []).slice(0, 12);
					for (var r = 0; r < rows.length; r++) {
						docNodes.push(h("div", { key: "d" + d + "r" + r, className: "tc-tasks-kv" },
							"  [" + (rows[r].status || "—") + "] " + rows[r].id + " " + rows[r].title
							+ (rows[r].piecesComplete ? " · 五件齐" : " · 五件不齐")));
					}
					if ((doc.rows || []).length > rows.length) {
						docNodes.push(h("div", { key: "d" + d + "more", className: "tc-tasks-note" }, "  …还有 " + ((doc.rows || []).length - rows.length) + " 条"));
					}
				}
				nodes.push(h("div", { key: "docs", className: "tc-tasks-sec" }, docNodes));
			}
			nodes.push(metaNode);
			return h("div", { className: "tc-tasks-body" }, nodes);
		}

		/** 状态栏文案（折叠时也可见：用户不用展开就知道有没有待决策的项）。 */
		function tasksSummary(data, err) {
			// ★ 交付评审 #5：error 置位后 data 仍为 null ⇒ 原实现**折叠态永远显示「加载中…」**，与真实状态不符。
			if (!data) return err ? "任务台账：数据不可得（接口异常）" : "任务台账：加载中…";
			if (data.mode === "off") return "任务台账：已关闭（ledger.mode=off）";
			var c = data.counts || {};
			// ★ 2026-10-17 标签更正：`counts.active` 是 **待办+已接手+在做** 三态的合计，
			//   原标成「在做」会与行上的 `[待办]` 打架（用户实测截图就撞上了）⇒ 改「在办」。
			// ★ 批 36-补：折叠态也把「待接手」显示出来 —— 换了新会话时，**不展开也知道有前任留下的活**。
			var claimable = 0;
			var scopes = data.scopes || [];
			for (var si = 0; si < scopes.length; si++) { if (scopes[si].key === "claimable") claimable = scopes[si].count || 0; }
			return "任务台账：待你决策 " + (c.decisions || 0) + " · 在办 " + (c.active || 0)
				+ " · 卡住 " + (c.blocked || 0) + " · 完成 " + (c.done || 0)
				+ " · 待接手 " + claimable + " · rev " + String(data.rev || 0);
		}

		/**
		 * 侧栏 tab 组件（**默认展开**——用户定调；腿见设计档 §19.9「默认展开腿」：
		 * 打开就看到五态环图与任务，不用先点一下；折叠分支与「收起/展开」按钮**保留**，随时可切）。
		 */
		function TasksTab(props) {
			// ★ 2026-10-18 评审 #4：props 的 scope 与「当前选中的区」曾**同名 `var scope`**（后者遮蔽前者）——
			//   第二个声明之后任何人读 `scope.sessionId` 都会拿到字符串态。这里一拆为二：propsScope / scopeKey。
			var propsScope = (props && props.scope) || {};
			var sessionId = propsScope.sessionId || null;
			var visible = !(props && props.visible === false);
			var st = useState({ loading: true, data: null, error: null });
			var state = st[0], setState = st[1];
			var ex = useState(true);
			var expanded = ex[0], setExpanded = ex[1];
			var mn = useState("");
			var manual = mn[0], setManual = mn[1];
			// ★ 交付评审 #2：接手失败的**屏上可见反馈**（与 manual 分离：后者只在剪贴板不可用时出块）。
			var nt = useState("");
			var notice = nt[0], setNotice = nt[1];
			// ★ 批 36-补：三区切换（初值 null ⇒ 用 host 给的 `defaultScope`：有会话 = mine，无会话 = all）
			var sc = useState(null);
			var scopeKey = sc[0], setScopeKey = sc[1];
			// 2026-12-16 v2.1（D-A3/D-A4）：四个独立内存态；默认紧凑单行、详情关闭、仅 done 组折叠、筛选全部。
			// 全部只活在组件内（useState），不写 localStorage/sessionStorage；轮询刷新保留、切 scope 重置。
			var af = useState("all");
			var activeFilter = af[0], setActiveFilter = af[1];
			var er = useState(new Set());
			var expandedRowIds = er[0], setExpandedRowIds = er[1];
			var di = useState(null);
			var detailId = di[0], setDetailId = di[1];
			var cg = useState(new Set(["done"]));
			var collapsedGroups = cg[0], setCollapsedGroups = cg[1];
			var dx = useState(false);
			var driftExpanded = dx[0], setDriftExpanded = dx[1];
			var load = useCallback(function () {
				fetchTasks(sessionId).then(function (d) {
					if (d && d.ok !== false) setState({ loading: false, data: d, error: null });
					else setState({ loading: false, data: null, error: (d && d.error) || "配置 API 不可用" });
				}, function (e) {
					setState({ loading: false, data: null, error: String((e && e.message) || e) });
				});
			}, [sessionId]);
			var onCopy = useCallback(function (text) { copyOrShow(String(text || ""), setManual); }, []);
			var onCloseManual = useCallback(function () { setManual(""); }, []);
			// ★ 2026-10-17 U-1 实测后新增：**先复制话术，再打开侧边会话**。
			//   打不开也照样复制（复制是主收益）；能打开就省掉一次手动开 tab。
			var onSideChat = useCallback(function (t) {
				onCopy(t && t.copyPrompt);
				openSideChatTab();
			}, [onCopy]);
			// ★ 批 36-补：**接手**（交接那一下）。成功 ⇒ 用 host 回来的**刷新后载荷**直接重渲染；
			//   失败 ⇒ **如实降级**：把等价命令 `/task_claim <id>` ＋ 写门的拒绝原文交到用户手里
			//   （写门那侧已经保证零写入，这里绝不假装「已接手」）。
			var onClaim = useCallback(function (t) {
				if (!t || !t.id) return;
				claimTask(sessionId, t.id).then(function (d) {
					if (d && d.ok !== false && d.generatedFrom === "readTasksView") {
						setState({ loading: false, data: d, error: null });
						return;
					}
					var why = String((d && (d.text || d.error)) || "接手失败");
					setNotice("接手被拒：" + why + "（等价命令已准备好）");
					copyOrShow("/task_claim " + t.id + " —— " + why, setManual);
				}, function (e) {
					var why2 = String((e && e.message) || e);
					setNotice("接手被拒：" + why2 + "（等价命令已准备好）");
					copyOrShow("/task_claim " + t.id + " —— " + why2, setManual);
				});
			}, [sessionId]);
			useEffect(function () { if (visible) load(); }, [visible, sessionId]);
			useEffect(function () {
				if (!visible) return undefined;
				var t = setInterval(load, TASKS_POLL_MS);
				return function () { clearInterval(t); };
			}, [visible, sessionId]);
			var data = state.data;
			// 当前区（未选过 ⇒ 用 host 的 defaultScope；再没有 ⇒ mine）
			var activeScope = scopeKey || (data && data.defaultScope) || "mine";
			// 「全部展开」：打开所有分组和行，但不主动打开 detailId（保留既有 detailId）。
			var expandAllRows = function () {
				setCollapsedGroups(new Set());
				setExpandedRowIds(new Set(allTaskIdsOf(data, activeScope)));
			};
			// 「全部收起」：清空 expandedRowIds 与 detailId、折叠所有组（同时关闭已打开详情，不打开新详情）。
			var collapseAllRows = function () {
				var keys = groupKeysOf(data, activeScope);
				setCollapsedGroups(new Set(keys));
				setExpandedRowIds(new Set());
				setDetailId(null);
			};
			var head = h("div", { className: "tc-tasks-head" },
				h("span", null, tasksSummary(data, state.error)),
				h("button", { type: "button", className: "tc-btn", onClick: expandAllRows }, "全部展开"),
				h("button", { type: "button", className: "tc-btn", onClick: collapseAllRows }, "全部收起"),
				h("button", { className: "tc-btn", onClick: load }, "刷新"),
				h("button", { className: "tc-btn", onClick: function () { setExpanded(!expanded); setDetailId(null); } }, expanded ? "收起" : "展开"));
			if (!expanded) return h("div", { className: "tc-tasks" }, head);
			// ★★ 2026-10-17 **止血 + 可见化**：用户实测「重启后面板 tab 在、内容全白」。
			//   若看板正文在渲染时抛错，React 会把整块吞掉 ⇒ 用户只看到空白，**连错都看不到**。
			//   `TasksBoardBody` 是**纯函数（零 hook，已核）** ⇒ 就地调用并用 try/catch 兜住，
			//   把异常变成**屏幕上可见的一行**（既止血又留下诊断线索）。
			var boardBody = null
			if (data) {
				try {
					boardBody = TasksBoardBody({
						data: data,
						activeScope: activeScope,
						activeFilter: activeFilter,
						expandedRowIds: expandedRowIds,
						collapsedGroups: collapsedGroups,
						detailId: detailId,
						driftExpanded: driftExpanded,
						onScope: function (k) {
							// scope 切换重置 activeFilter / expandedRowIds / detailId / collapsedGroups 到默认值。
							setScopeKey(k);
							setActiveFilter("all");
							setExpandedRowIds(new Set());
							setDetailId(null);
							setCollapsedGroups(new Set(["done"]));
						},
						onFilter: function (key) {
							setActiveFilter(key);
							// 筛选命中时自动展开有命中的分组（尤其「完成」）。
							if (key !== "all") {
								var nextCollapsed = new Set(collapsedGroups);
								var hitGroups = groupKeysWithMatches(data, activeScope, key);
								for (var gi = 0; gi < hitGroups.length; gi++) nextCollapsed.delete(hitGroups[gi]);
								setCollapsedGroups(nextCollapsed);
							}
						},
						onToggleRow: function (id) {
							// 行头 button：只切换 expandedRowIds，绝不改 detailId。
							var nextExpanded = new Set(expandedRowIds);
							if (nextExpanded.has(id)) nextExpanded.delete(id); else nextExpanded.add(id);
							setExpandedRowIds(nextExpanded);
						},
						onToggleGroup: function (key) {
							var nextCollapsed = new Set(collapsedGroups);
							if (nextCollapsed.has(key)) nextCollapsed.delete(key); else nextCollapsed.add(key);
							setCollapsedGroups(nextCollapsed);
						},
						onToggleDrift: function () { setDriftExpanded(!driftExpanded); },
						onDetail: function (t) {
							var id = t && t.id;
							setDetailId(detailId === id ? null : id);
						},
						onCopy: onCopy,
						onCopyAll: onCopy,
						onSideChat: onSideChat,
						onClaim: onClaim,
					})
				} catch (rendErr) {
					boardBody = h("div", { className: "tc-msg error" },
						"看板渲染失败（已兜住，面板不再空白）：" + (rendErr && rendErr.message ? rendErr.message : String(rendErr)))
				}
			}
			return h("div", { className: "tc-tasks" },
				head,
				// ★ 交付评审 #1：五态图例钉在**固定层**（不随内容滚走）—— 它是下面状态色条的图例，滚走了就没用。
				(data && data.mode !== "off") ? h("div", { key: "legend5", className: "tc-tasks-legendwrap" }, h(StatusLegend, {})) : null,
				// ★ 交付评审 #2：失败**必须有屏上可见反馈**（原实现只在剪贴板不可用时才显示）。
				notice ? h("div", { className: "tc-msg error" }, notice) : null,
				state.error ? h("div", { className: "tc-msg error" }, "看板数据不可得：" + state.error) : null,
				// ★ 批38（§21.2 FR-1）：**唯一可滚动的内容区**；顶栏固定、正文（含手动复制块）在这里滚。
				h("div", { className: "tc-tasks-scroll" },
					boardBody,
					manual ? h("div", { className: "tc-tasks-manual" },
						h("div", { className: "tc-tasks-note" }, "剪贴板不可用：下面是可选中文本，请手动复制。"),
						h("pre", { className: "tc-cmd" }, manual),
						h("button", { className: "tc-btn", onClick: onCloseManual }, "知道了")) : null));
		}
		//#endregion

		var inject = ["slots", "connection"];

		function apply(ctx) {
			// 评审 #9：style 生命周期跟踪——effect dispose 时移除（注释与实现一致）
			var styleTag = ensureStyle();
			var connection = null;
			try { connection = ctx.get("connection"); } catch (e) { connection = null; }
			var api = (connection && connection.api) || null;
			ctx.effect(function () {
				var disposeSlot = ctx.slots.inject("settings.section", function () {
					return ctx.slots.register({
						name: "settings.section",
						id: "thincoder",
						order: 40,
						label: function () { return "Thincoder"; },
						inject: function () { return { api: api }; },
					}, ThincoderPage);
				});
				// —— 批 36：任务台账看板 tab（**可选依赖**：better-sidebar 缺席 ⇒ 静默跳过、绝不抛）——
				// ★ 用 `ctx.get` 取服务，**不写进 `inject`**（声明的服务在宿主缺席 ⇒ 整个客户端半边永久
				//   pending，连设置页一起死——设计档 §五末的注 + 腿 T-8①）。
				// ★ 注册失败（服务形状不认识 / registerTab 抛错）⇒ 只 warn，**不影响**设置页与其它功能。
				var disposeTab = null;
				// ★★ 2026-10-17 **真实事故修复**（DSH 0.2.0-rc.2 → 0.2.1-rc.2 更新后侧栏面板消失）：
				//   原实现**只取一次** `ctx.get("betterSidebar")`，拿不到就静默跳过注册 ⇒
				//   tab 的**描述符**还从持久化恢复着（标签条上仍有名字），但**渲染器没注册**
				//   ⇒ better-sidebar 显示「这类内容还没有可用的查看方式。」**且零 console 报错**。
				//   实测证据（父会话用 DevTools）：模块**已加载**（Sources 的 plugins/@dsh-external 下有我们），
				//   但 `thincoder` 在 Console 里 **0 条**（不是崩了，是根本没走到注册）。
				//   ⇒ 改成**有界重试**：服务在上层插件装配完才 provide，apply 时机可能更早。
				var tabRetryTimer = null;
				var tabRetries = 0;
				var TAB_RETRY_MAX = 24;      // 24 × 250ms = 6s 上限
				var TAB_RETRY_MS = 250;
				function registerTasksTab() {
					var betterSidebar = null;
					try { betterSidebar = ctx.get("betterSidebar"); } catch (e2) { betterSidebar = null; }
					tasksSidebar = betterSidebar; // 供「在侧边聊」按钮用（组件在 factory 层，拿不到这里的 ctx）
					if (!betterSidebar || typeof betterSidebar.registerTab !== "function") {
						tasksSidebar = null;
						return false;
					}
					disposeTab = betterSidebar.registerTab({
						id: TASKS_TAB_ID,
						title: function () { return "Thincoder 任务"; },
						description: function () { return "个人任务台账看板（只读）：待你决策的项置顶 · 卡住 · 在办 · 完成计数"; },
						order: 55,
						single: true,
						component: TasksTab,
					});
					// ★ 注册之后**必须再 openTab 一次**，否则类型已注册但侧栏里什么都不出现（缺口修复，见上方长注释）。
					try {
						if (typeof betterSidebar.openTab === "function" && !tasksAutoOpened) {
							tasksAutoOpened = true;
							betterSidebar.openTab({ type: TASKS_TAB_ID });
						}
					} catch (e6) {
						try { console.warn("[thincoder-suite] 任务看板 openTab 失败（tab 类型仍已注册，可由侧栏手动打开）：" + (e6 && e6.message ? e6.message : e6)); } catch (e7) { /* noop */ }
					}
					return true;
				}
				try {
					if (!registerTasksTab()) {
						// 服务还没就绪 ⇒ 有界重试（成功一次即停；上限到了只 warn 一条，不刷屏）
						tabRetryTimer = setInterval(function () {
							tabRetries += 1;
							var okNow = false;
							try { okNow = registerTasksTab(); } catch (e8) { okNow = false; }
							if (okNow || tabRetries >= TAB_RETRY_MAX) {
								if (tabRetryTimer) { clearInterval(tabRetryTimer); tabRetryTimer = null; }
								if (!okNow) {
									try { console.warn("[thincoder-suite] betterSidebar 服务在 " + (TAB_RETRY_MAX * TAB_RETRY_MS) + "ms 内未就绪 ⇒ 任务看板 tab 未注册（设置页与工具不受影响）"); } catch (e9) { /* noop */ }
								}
							}
						}, TAB_RETRY_MS);
					}
				} catch (e3) {
					disposeTab = null;
					try { console.warn("[thincoder-suite] better-sidebar tab 注册失败（已跳过，看板降级为会话内渲染）：" + (e3 && e3.message ? e3.message : e3)); } catch (e4) { /* noop */ }
				}
				return function () {
					try { if (tabRetryTimer) { clearInterval(tabRetryTimer); tabRetryTimer = null; } } catch (e0) { /* noop */ }
					try { if (typeof disposeTab === "function") disposeTab(); } catch (e5) { /* already disposed */ }
					try { disposeSlot(); } catch (e) { /* already disposed */ }
					if (styleTag && styleTag.parentNode) styleTag.parentNode.removeChild(styleTag);
				};
			}, "thincoder-suite: settings page");
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
