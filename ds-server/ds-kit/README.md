# octo-ds-kit · Octo 设计系统工具包

> **2026-12-09 起归入 ds-server**：源码在 `ds-server/ds-kit/`，只服务后台；`scripts/sync-kit.sh` 只同步到 `ds-server/resources/design-system-kit/v2`。转化 Skill 是独立能力，自带一份工具包，不从这里同步。

技术方案：[Octo 设计系统 · 技术方案与数据结构标准](https://claude.ai/artifact/3VHkYUqgTLcXP4v4CryXgR)。**格式以 `schema/` 里的 JSON Schema 为准**，技术方案同步更新。

## 当前进度：里程碑 1、2（W1–W14）代码完成，待 alpha 实机回归（2026-11-27）

| 内容 | 位置 | 状态 |
| --- | --- | --- |
| 13 种格式的 JSON Schema | `schema/` | 完成 |
| 类型定义 | `src/core/types.ts` | 完成 |
| 模板引擎 octo-tpl/1 | `src/core/tpl.ts` | 完成 |
| 组合展开（多变体维度、例外、排除、集合、插槽） | `src/core/combos.ts` | 完成 |
| Token 解析、循环检测、CSS 输出 | `src/core/tokens.ts` | 完成 |
| 校验器 | `src/core/validate.ts` | 完成（见下表） |
| 迁移器：原型 → 标准格式（Token、文字规范） | `src/migrate/fromPrototype.ts` | 完成 |
| 全量迁移器：v6 → 标准格式（51 个组件、页面骨架） | `src/migrate/fromV6.ts` | W4 完成 |
| v6 像素回归 | `src/migrate/compareV6.ts` | W4 完成 |
| 渲染器：组合、根元素关联属性、插槽、类名前缀、CSS 输出 | `src/core/render.ts` | W2 完成 |
| Pattern 渲染（区域树 → HTML，内容区标记） | `src/core/pattern.ts` | W2 完成 |
| 预览页（组件：切换栏 + 全部组合；Pattern：整页） | `src/core/preview.ts` | W2 完成 |
| 浏览器渲染检查 | `src/core/renderCheck.ts` | W2 完成 |
| 构建器：source → `site/` + `agent/` | `src/build/build.ts` | W3 完成 |
| 写盘（原子、增量、清理）、来源哈希、`release.json` | `src/build/write.ts` | W3 完成 |
| Agent 包模板：`SKILL.md`、登记文件、`check.mjs` | `templates/` | W3 完成 |
| 仓库：锁、修订号、原子写、草稿、发布、回滚、会话绑定、整体导入 | `src/store/store.ts`、`src/store/fsx.ts` | W5 完成 |
| 本地 HTTP 服务（后台、Octo 两种角色） | `src/store/service.ts` | W5 完成 |
| 导入包：写包、打开（文件夹 / zip）、后台检查 | `src/package/package.ts` | W6 完成 |
| v6 迁移改为函数，可不依赖原型来源 | `src/migrate/v6.ts`、`prototype.ts`、`compare.ts` | W6 完成 |
| 单文件版（Node 20+，转化 Skill 内置） | `dist/ds-kit.mjs`（`bun run bundle`） | W6 完成 |
| 命令行 | `src/cli/ds-kit.ts` | `validate`、`build`、`store …`、`serve`、`migrate-v6`、`pack`、`export-v6`、`check-package`、`compare-v6` |
| 测试夹具：GTS Button、Tabs | `test/fixtures/gts/source/` | 校验 0 错误 0 提醒 |

## 格式

| 文件 | `$schema` | Schema |
| --- | --- | --- |
| `system.json` | `octo-design-system/1` | `system.schema.json` |
| `tokens.json` | `octo-tokens/2` | `tokens.schema.json` |
| `components/<分类>/<id>/component.json` | `octo-component/1` | `component.schema.json` |
| `patterns/<分类>/<id>/pattern.json` | `octo-pattern/1` | `pattern.schema.json` |
| `guides/index.json` | `octo-guides/1` | `guides.schema.json` |
| `styles/base.json` | `octo-styles/1` | `styles.schema.json`（`$defs.rule` 供组件、Pattern 复用） |
| `components/index.json`、`patterns/index.json` | `octo-index/1` | `index.schema.json` |
| `draft.json` | `octo-ds-draft/1` | `draft.schema.json` |
| `pointer.json` | `octo-ds-pointer/1` | `pointer.schema.json` |
| `releases/<rid>/release.json` | `octo-ds-release/1` | `release.schema.json` |
| `bindings.json` | `octo-ds-bindings/1` | `bindings.schema.json` |
| `registry.json` | `octo-ds-registry/1` | `registry.schema.json` |
| 导入包 `manifest.json` | `format: octo-dsimport/1` | `dsimport.schema.json` |

## 校验器错误码与测试

| 错误码 | 级别 | W1 | 测试 |
| --- | --- | --- | --- |
| `SCHEMA_INVALID` | 错误 | ✓ | 缺字段、格式版本不支持 |
| `ID_DUPLICATE` / `ID_FORMAT` | 错误 | ✓ | uid 重复；id 与目录不一致 |
| `REF_TOKEN_MISSING` / `REF_CYCLE` / `REF_TYPE` | 错误 | ✓ | 样式和 Token 引用；循环；类型不一致 |
| `REF_COMPONENT_MISSING` / `REF_PROP_VALUE` | 错误 | ✓ | Pattern 引用；条件和变体取值 |
| `INDEX_MISMATCH` | 错误 | ✓ | 索引与文件不一致 |
| `PARADIGM_LITERAL_COLOR` / `PARADIGM_LITERAL_SIZE` | 错误 | ✓ | hex、rgb、px、行内样式 |
| `PARADIGM_DATA_MISSING` / `PARADIGM_STATES` / `PARADIGM_DOCS` | 错误 | ✓ | |
| `PARADIGM_CLASS_UNDEFINED` / `PARADIGM_CLASS_BORROWED` | 错误 | ✓ | 组件与 Pattern 原始 HTML |
| `PARADIGM_DOMAIN_RULE` | 错误或提醒 | ✓ | `forbidClass`、`forbidValue` |
| `RENDER_TEMPLATE` | 错误 | ✓ | 语法错误；多个根元素 |
| `TOKEN_TIER` / `COMBO_DUPLICATE` / `TEXT_LITERAL_EQUALS_TOKEN` | 提醒 | ✓ | |
| `RENDER_EMPTY` / `RENDER_OVERFLOW` | 错误 | W2 ✓ | 隐藏元素；超出 600px |
| `RENDER_SKIPPED` | 提醒 | W2 ✓ | 环境里没有浏览器 |
| `PUBLISH_INVALID` / `PUBLISH_UNCHANGED` / `PUBLISH_VERSION` / `PUBLISH_CHECK_FAILED` / `PUBLISH_BUILD_FAILED` | 错误 | W5 ✓ | 草稿有错、没有修改、版本号不递增、Agent 包自检失败、构建或改名失败 |
| `LOCKED` / `REVISION_CONFLICT` / `ROLE_FORBIDDEN` | 错误 | W5 ✓ | 锁等待超时、修订号不一致、角色不允许 |
| `PUBLISH_RENDER_FAILED` / `PUBLISH_RENDER_UNAVAILABLE` | 错误 | ✓ | 发布前渲染检查不通过（不可见、溢出、浏览器异常）；没有可用浏览器 |
| `IMPORT_FORMAT` / `IMPORT_MANIFEST` / `IMPORT_KIT_VERSION` / `IMPORT_HASH` / `IMPORT_INVALID` / `IMPORT_OVERWRITE` / `IMPORT_ID_MISMATCH` | 错误 | W6 ✓ | 格式版本、清单、工具包主版本、内容哈希、结构或引用错误、覆盖在 Octo 里改过的草稿、id 不一致 |

另外：最小验证的 10 种错误修改全部被拒；夹具渲染的 40 个组合和原型逐字一致。

**W2 等价性：** 只用新渲染器（`renderCombos` + `tokensCss` + `rulesCss`）出的 Button 25 个、Tabs 15 个组合，与 v6 预览站逐像素一致（2 倍分辨率，阈值 0，40/40）。

## 用法

```bash
bun install
bun test                                        # 160 个测试（浏览器测试没有 Chromium 时跳过；迁移测试没有 alpha 工作目录时跳过）
bun src/cli/ds-kit.ts validate <source 目录>    # 有错误时退出码 1；--json 输出结构化结果；--render 做浏览器渲染检查
bun src/cli/ds-kit.ts build <source 目录> <输出目录> --version 2.3.0 [--only button,tabs]
bun src/migrate/fromV6.ts <原型 source> <v6/alpha 工作目录> <输出 source>   # 全量迁移
bun src/migrate/compareV6.ts <v6/alpha 工作目录> <source> <v6-baseline.json> <报告目录>   # 逐组合像素对比
```

## W1 中定下的细节（已同步到技术方案）

- **类的归属：** 一个类属于某组件，当且仅当它是该组件某条选择器的第一个类（`btn`、`tb`、`seg`）。修饰 / 状态类（`primary`、`hover`、`sel`）不属于任何组件，可以复用。
- **领域规则的机器检查：** `check.kind` 支持 `forbidClass`（模板里不能出现的类）和 `forbidValue`（样式值不能匹配的正则，可限定属性）。
- **迁移时补的内容：** 基础样式里图标的 16px 补为 `size-icon-md`；`design.md` 里的 `#0067D1` 改为 `{color-brand}`；字体族和行高 Token 归入「字号与行高」分组。

## W2 中定下的细节（已同步到技术方案）

- **关联属性只加在组件根元素上：** `data-ds-component="<id>"`，有 Pixso 关联时再加 `data-pixso-file-key / node-id / component-key / name`，有 `variantMap` 时加 `data-pixso-variant="类型=主要, 状态=悬停"`。Pattern 里的原始 HTML 不打标，所以不会再出现按类名误标（Pagination 那次 194 处误标）。
- **类名前缀：** Agent 产出可带前缀（`gts-btn`），HTML 的 class 和 CSS 选择器同步加。
- **真实交互：** 状态类是「冻结」的（`.hover`，用于预览）；`rulesCss` 传 `pseudo` 时为每条状态规则多生成一条真实伪类规则（`:hover` / `:active` / `:focus-visible`），并排除禁用（`:not(.disabled):not(.dis):not([disabled])`）。`pseudoMap` 从带 `interaction` 的状态自动推出。
- **渲染检查：** 每个组合放进 600px 宽的舞台；根元素宽或高小于 1px 报 `RENDER_EMPTY`，横向溢出报 `RENDER_OVERFLOW`。浏览器查找顺序：`DS_KIT_CHROMIUM` → Playwright 缓存。找不到时报 `RENDER_SKIPPED`（提醒），不会静默通过。Playwright、pngjs、pixelmatch 是可选依赖。**发布时更严格**（见下文「发布安全」）：没有浏览器就不能发布。
- **预览页：** 单文件、自包含；切换栏在 Shadow DOM 里，不受设计系统样式影响；`#type=primary&state=hover` 打开指定组合，`#all` 看全部。

## W3 验收结果

- **全部由渲染器生成：** 不再调用 v6 导出脚本；夹具构建 26 个文件，用时约 17ms。
- **可复现：** 同一份 source 构建两次逐字节一致；产物里没有时间戳，时间只写在 `release.json`。
- **增量：** 写盘只重写内容变了的文件。改一个圆角 Token 只重写 6 个文件；`--only` 只重建指定组件 / Pattern 的单项文件，用于管理员改完一个组件后的快速预览。
- **Agent 包自检 0 错误：** 用产出的 `scripts/check.mjs` 检查全部片段和骨架，0 个错误。反向测试确认能拦住：写死颜色、不存在的 Token、不存在的类、改动关联属性、组件根元素丢了关联属性。
- **现有详情页不用改：** 把 `site/` 放到 v6 预览站的 `data/` 下打开，概览、颜色、字体、组件都正常显示，控制台 0 报错。

## W3 中定下的细节（已同步到技术方案）

- **`data-ds-component` 的值是组件 id**（如 `button`），不再是英文名。原因：id 稳定，英文名管理员可以改。alpha 导入 Pixso 只读 `data-pixso-*`，不受影响。
- **`mappings.json` 以组件 id 为键**，每条多了 `rootClass`（组件归属类加前缀，如 `gts-btn`）和 `folder`（Agent 包里的目录名）。
- **`check.mjs` 由工具包生成**，取代 alpha 的模板。它内置本版本的类名、Token、关联清单。「用了组件却丢了关联」的判断按组件根类，不再按通用识别类，所以不会重演 Pagination 误标。
- **根类 `<prefix>-root`：** 基础样式里的 `body` 规则同时作用于 `.gts-root`，所以页面嵌在别的应用里也有正确的排版。
- **详情页的文字样式：** `font-size-x` 和 `font-line-height-x` 配成一条（同 v6）；`typography` 类型的 Token 直接成一条。
- **预览页上报高度：** 预览页用 `postMessage({pvHeight})` 告诉详情页自己的高度，详情页据此设置 iframe 高度。

## W4 验收结果

详见 [`../10_GTS全量迁移/迁移报告.md`](../10_GTS全量迁移/迁移报告.md)。

- 51 个组件、350 个组合，只用新渲染器出图，和 v6 **逐像素一致 350 / 350**；列表页、表单页骨架和 r5 整页一致。
- 校验 0 错误、18 提醒（11 条范式豁免，分布在 10 个组件；7 条 v6 里变体渲染相同）。浏览器渲染检查 0 问题；Agent 包自检 53 / 53 页为 0 错误。
- 写死的尺寸 1203 处全部换成 Token，新增 46 个，放在「尺寸（导入补全）」分组。

## W4 中定下的细节（已同步到技术方案）

- **类的归属（迁移规则）：** v6 样式规则的第一个类被多个组件共用的，作为基础样式（公共原语）；只被一个组件用的，归该组件。选择器列表拆开后各归各的。
- **组件根类：** 每个组件有自己的根类（组件 id，撞名时加 `-box`），Pixso 关联靠它判断，不靠通用类。
- **CSS 自定义属性：** 样式里可以声明 `--xxx`（如状态色组 `.st-error{--st:…}`），`var()` 可以引用它们；值本身仍要用 Token。
- **范式豁免 `waivers`：** 组件可以列出要豁免的 `PARADIGM_*` 问题，每条写原因；校验时降为提醒。用于源规范本身缺的东西，不补造。
- **行内样式也查 Token 引用：** 模板渲染结果和 Pattern 原始 HTML 里的 `style`，`var()` 必须是已有 Token 或已声明的自定义属性。
- **修了两个校验器问题：** 颜色词误伤 `white-space`；不同文件的相同问题被合并成一条（豁免提醒少报了 7 条）。

## W4 补丁：Pixso 识别类（2026-11-26）

W4 迁移后，Button 自己的根类是 `button`，按钮的公共样式类是 `btn`。导致骨架和对话框里的按钮不带关联属性，Agent 自己写的 `gts-btn` 按钮也查不出来，导入 Pixso 时还原不成 Button。修复：

- **格式：** `design.pixso.identityClass`（识别类）。带这个类的元素就是这个组件。GTS 的 Button 设为 `btn`。
- **校验 `PIXSO_IDENTITY`：** 识别类必须出现在该组件每个组合的根元素上（错误）；两个已关联组件不能共用识别类（错误）；列出这个类还出现在哪些组件 / 骨架里（提醒），由管理员确认。`row` 这类通用类在第一条就过不去。
- **渲染：** 凡是带识别类的元素都打标。没有 `data-ds-component` 的（对话框里的按钮、骨架里的按钮）加上 Button 的全部关联属性；别的组件的根元素（Dropdown、Loading 的按钮形态）保留自己的 `data-ds-component`，补上 Button 的 `data-pixso-*`；自己关联了 Pixso 的根元素不动。
- **自检 `check.mjs`：** 页面里带 `gts-btn` 却没有关联属性的元素报错，Agent 自己写的按钮也查得到。
- **结果：** Agent 包里指向 Button 设计组件的元素 90 处（r5 为 85 处，差别是 r5 的 `examples/` 示例页尚未迁移、Button README 多了变体片段）；350 个组合像素不变；Agent 包自检 53 / 53 为 0 错误。

## W5 验收结果

| 验收项（技术方案第 15 节） | 结果 |
| --- | --- |
| 双服务并发写入无半写文件 | 两个进程各写 10 次：修订号 21，变更记录 1–21 连续，没有残留临时文件和锁。去掉跨进程锁后这个测试 3 次全失败，说明测试有效 |
| 发布失败指针不变 | 改名前失败：没有新版本目录、没有 `.building` 残留；改指针前失败：指针和会话仍是旧版本；草稿有错：`PUBLISH_INVALID` |
| 并发解析不报错 | 两个进程同时各解析 30 个会话：60 个绑定一个不少；锁被占用时解析照常返回最新版本，只是不记绑定 |
| GTS 全量（51 组件）走一遍 | 导入 → 发布 r1（约 1 秒，自检 53 页 0 错误）→ 绑会话 → 改主色 → 发布 r2（建议版本 2.3.1）→ 旧会话仍 r1、新会话 r2 → 升级 → 回滚 |

用法：

```bash
bun src/cli/ds-kit.ts store import  <store> gts <source 目录>            # 后台角色：整体导入
bun src/cli/ds-kit.ts store publish <store> gts --note "说明" [--version 2.3.0]
bun src/cli/ds-kit.ts store resolve <store> <会话 id> gts
bun src/cli/ds-kit.ts serve --store <store> --role octo                   # 输出 { url, token }
```

## W5 中定下的细节（已同步到技术方案）

- **服务用 `node:http`**，这样 Octo 桌面端（Electron 主进程）可以直接嵌入，不依赖 Bun。
- **锁的顺序：** 先锁设计系统（`<id>/.lock`），再锁仓库（`.lock`，管 `registry.json`、`bindings.json`）；同一进程内同一把锁先排队，再抢文件锁；失效判定：超过 60 秒，或持有进程已不在。
- **写来源：** 在临时副本上应用改动后整体校验，通过才写；新组件 / Pattern 自动加进索引，改分类会移目录并更新索引。
- **发布：** 从来源快照构建；构建后用本版本自己的 `check.mjs` 自检全部片段和骨架；`release.json` 记录本次发布以来的变更（按草稿修订号）和自检结果；草稿与当前版本完全相同时拒绝发布。
- **版本号：** 有删除 / 改名 → 主版本；有新增或导入 → 次版本；其他 → 修订号。手填的版本号必须大于已发布的最大版本。
- **会话解析：** 记录绑定失败（例如仓库锁被占）只写日志，本次按最新版本返回，不影响生成。
- **导入（后台角色）：** 整体替换来源；校验错误不阻止导入，写进 `draft.needsFix`；已存在的设计系统要 `confirm` 才覆盖。导入包格式和 `imports/` 记录在 W6。
- **还没有的接口：** `POST /api/import`（W6）、Agent 工具（MCP，W7 接入 Octo 时提供，命令行可先用 `store get/put`）。

## W6 验收结果

| 验收项 | 结果 |
| --- | --- |
| GTS 导入包 → 导入 → 构建，和 W4 一致 | `export-v6` 出包 → 后台导入（文件夹和 zip 都试过）→ 发布 r1：`site/`、`agent/` 和 W4 构建**逐字节一致**（只多一个 `release.json`） |
| 最小验证的 7 项导入测试 | 全部通过：合格包、被改动的包、不支持的格式、引用不存在的 Token、写死颜色（可导入、不能发布、可预览）、改过后再导入（不确认不写、确认后覆盖）、没改过的再导入 |
| 转化 Skill v7 | `02_转化skill/规范转化skill-v7/`（另有 zip）：阶段 0–7 同 v6；阶段 8 改为「导出导入包」，内置单文件工具包 |
| 不依赖原型来源 | 只用 v6 产物迁移 GTS：校验 0 错误、19 条提醒（与 W4 相同），350 个组合和 v6 逐像素一致 |
| Node 运行 | 单文件版在 Node 25 下跑通 validate、export-v6、build、store import-package、compare-v6 |

## W6 中定下的细节（已同步到技术方案）

- **导入的分级：** 结构和引用错误（`SCHEMA_INVALID`、`ID_*`、`REF_*`、`INDEX_MISMATCH`）拒绝导入；范式和渲染问题照常导入，按组件 uid 记进 `draft.needsFix`，修好前不能发布，但可以预览。
- **写来源的规则调整：** 写入只要「不新增错误」就允许（以前是「写完后整体 0 错误」）。否则导入后有多个待修复组件时，一个也改不了。`needsFix` 每次写入后重算。
- **再次导入：** 草稿自上次导入后在 Octo 里改过，才需要确认（`IMPORT_OVERWRITE`，附将被覆盖的文件和修改记录）；没改过可以直接覆盖。导入记录 `imports/<时间>/` 保存清单、报告、trace、来源快照和结果。
- **`POST /api/import`：** JSON `{ path, confirm }`（本机的包），或直接把 zip 作为请求体；`?confirm=1` 确认覆盖。`GET /api/systems/:id/imports` 列出导入记录。
- **工具包可在 Node 下运行：** 用 `import.meta.url` 定位 `schema/`、`templates/`（也可用环境变量 `DS_KIT_ROOT`）。Playwright 按 `playwright-core`、`playwright` 的顺序找，找不到就明确说「未做」。
- **没有原型来源时：** 系统文案取自 `_trace/agent.json`（主色色值改为 `{color-brand}` 引用），Token 的值和引用取自 `data/token.json`，设计手册取自 `_agent/README.md`。注意：最小验证里人工做的 5 处「蓝色 Token 关联主色」只在有原型来源时才有；只用 v6 产物时这 5 个 Token 是独立色值。
- **暂不支持：** 组件样式来自编译好的 Tailwind（vendored）的源规范，Skill 里写明遇到时停在阶段 7。

## W7：Octo alpha 接入（代码完成，待实机回归）

| 改动 | 位置 |
| --- | --- |
| 库版工具包 `dist/ds-kit-lib.mjs`（`bun run bundle` 同时产出），放进桌面端资源 | `UXAI/packages/desktop/resources/design-system-kit/v2/` |
| 管理页后端改接 ds-store（新模块，不依赖 electron） | `UXAI/packages/desktop/src/main/design-system-store.ts`（5 个测试） |
| `design-system-manager.ts`：页面接口不变，内部换成上面的模块；Pixso 授权、导入 Pixso 不变 | 同目录 |
| 管理页只改一处：发布弹窗的「本次发布为 V…」用服务给的 `nextVersion` | `resources/design-system-kit/site/site.js` |
| 插件：设计系统在仓库里时，所有会话（包括进行中的）都用最新发布版本（2026-11-26 决定）；会话刚切到新版本的那一轮提醒模型先刷新样式文件；工具包加载失败或不在仓库里时回到旧逻辑 | `UXAI/packages/opencode/src/agent/octo-design-system.ts`（新增 3 个测试，原有 10 个照常通过） |
| alpha 仓库 | `~/.octo-alpha/.config/octo/ds-store/`：GTS 由导入包导入，已发布 r1 = 3.0.0、r2 = **3.0.1**（样式文件带版本号） |
| Agent 包样式文件第一行写设计系统名和版本；SKILL.md 第 2 步比对产物目录里那份的第一行，不同就重新复制覆盖 | `src/build/build.ts`、`templates/SKILL.md.tpl` |

运行方式：
- **工具包加载：** 桌面端启动时把工具包装到 `<配置目录>/ds-kit/`，插件也从那里加载，不依赖构建打包。
- **skill 目录同步：** 启动时和每次发布后，把当前版本装到 `skill/<skillName>/`，旧目录移到 `ds-kit/replaced/`。用 `.ds-release` 标记当前装的是哪个版本，没变化时不重装。
- **管理页数据：**
  - **网站外壳：** 由 `s7_site.py` 为每个设计系统生成一次，缓存在 `ds-kit/site-shell/`，网站资源一改自动重建。
  - **网站数据：** 读草稿的试构建 `ds-store/<id>/preview/site/`。
  - **关联 Pixso：** 写进组件定义的 `design.pixso`，每个组件一次带修订号的写入。
  - **发布：** 走工具包的发布流程。管理页没有修改时也能「重新发布」（生成一个修订号版本），和改接前一致。

与技术方案的差异：
- **Octo 没有另起工具包 HTTP 服务：** 管理页沿用 alpha 已有的本机服务和接口，插件直接用库。两边都按「octo 角色」写同一个仓库，靠文件锁和修订号协调。
- **管理后台（admin 角色）的服务：** 在里程碑 2 用。

## 里程碑 2 · W8：Agent 工具（MCP）

| 内容 | 位置 |
| --- | --- |
| MCP 服务（stdio JSON-RPC，无额外依赖）：`ds-kit mcp --store <仓库> --tools read\|admin` | `src/mcp/server.ts` |
| 读取工具 9 个（所有 Make 会话）：`ds_list_systems`、`ds_get_guide`、`ds_search_tokens`、`ds_list_components`、`ds_get_component`、`ds_list_patterns`、`ds_get_pattern`、`ds_install_assets`、`ds_check_page` | 同上 |
| 管理工具 3 个（管理会话）：`ds_get_source`、`ds_validate`、`ds_propose` | 同上 |
| 待确认：`Store.propose` / `pendingList` / `acceptPending` / `rejectPending`；Agent 只能提交，管理员接受后才写入草稿（变更记为 `accept`） | `src/store/store.ts` |
| Octo 接入：桌面端装工具包时写 `ds-kit/mcp.json`（用 Octo 自带的 Electron 当 Node 运行，用户不用装 Node）；opencode 据此登记内置 MCP `octo-design-system`（读取）和 `octo-design-system-admin`（管理）；`octo_make` 可用读取工具；插件在提示里说明可用工具 | `UXAI/packages/desktop/src/main/design-system-*.ts`、`opencode/src/config/builtin-mcp.ts`、`agent/agent.ts`、`agent/octo-design-system.ts` |

验收：
- **测试：** 10 个，用真实子进程走 MCP 协议，覆盖读取、管理、待确认、普通会话调不到管理工具、读取总是当前发布版本。
- **端到端：** 用 Electron 当 Node、按 `mcp.json` 的命令启动，在 alpha 仓库副本上 9 个读取工具都能用。
- **桌面端、opencode：** 类型检查通过，原有测试照常通过。

说明：
- **版本：** 会话都用最新版本，所以工具不按会话解析版本，读的就是当前发布版本。
- **`ds_link_pixso` 放到 W9：** 它要用桌面端的 Pixso 授权。
- **首次启动：** 第一次装上工具包后，如果 opencode 先于桌面端读完配置，需要再重启一次 alpha，Make 会话才能看到设计系统工具。

## Alpha 质量修复 · 0.4.1（2026-11-26）

- **发布渲染门槛：** `Store.publish` 从来源快照执行全部组件组合的浏览器检查；不可见、溢出、浏览器不可用或检查异常都会阻止发布，旧指针不变。成功版本记录 `checks.render`。默认用 Playwright；桌面端注入 Electron 离屏浏览器并复用同一个检查器，不新增用户端安装要求。
- **提案冲突：** 新提案记录单个目标的 `baseHash`；接受、复检、写入、移除待确认和记录变更在同一把锁中执行。目标后续变化时报 409 并保留提案，无关条目变化不影响接受；旧提案按基础修订号保守处理。
- **测试边界：** 存储、MCP 和桌面端适配测试显式注入渲染结果，测试渲染失败是否真正阻止发布；真实浏览器检测另有集成测试。不能把测试注入当作浏览器实测通过。
- **本轮验证：** 工具包 157 通过、1 跳过；桌面端 8 通过；插件 13 通过；三处类型检查通过。真实浏览器受沙箱限制未执行，Electron 实机验证待补。
- **交付位置：** `dist/` 和 Alpha 的 `resources/design-system-kit/v2/` 已同步；没有更新运行实例或重新发布 GTS。完整约定和验证记录见 `../Spec/14-Alpha发布与提案安全.md`。

## 里程碑 2 · W9：管理 Skill 与管理会话

| 内容 | 位置 |
| --- | --- |
| 管理员权限：`ds-kit/permissions.json` 的 `currentUserIsAdmin`；没有该文件时当前用户是超级管理员（暂不做账号，2026-11-26 决定）；文件写坏时一律不授权 | `src/store/permissions.ts`，桌面端 `design-system-store.ts` 同一规则 |
| 四层拦截：① 桌面端接口（保存、发布、接受、拒绝返回 403）；② 网站（非管理员看不到编辑、用 Agent 编辑、发布、待确认）；③ Make 页（非管理员打不开、发不了管理会话）；④ 管理工具（MCP 每次调用都检查） | 各处 |
| `ds_link_pixso`：经桌面端已有的 Pixso 授权读取组件，生成 `design.pixso`（保留识别类），提交待确认 | `src/mcp/server.ts` |
| 管理 agent `octo_ds_admin`：只有管理工具，不能改文件、写文件或跑命令；管理 Skill 写在它的提示里 | `opencode/src/agent/agent.ts`、`prompt/octo_ds_admin.txt` |
| 插件：管理会话注入管理的是哪个设计系统、当前版本、草稿修订号、待确认数量 | `opencode/src/agent/octo-design-system.ts` |
| 网站：头部「用 Agent 编辑」「N 项待确认」；待确认弹窗逐条列出改了哪些字段（原来 / 改为），接受或拒绝；每 4 秒检查草稿，有变化自动刷新；在管理会话里打开时隐藏返回和「用 Agent 编辑」 | `desktop/resources/design-system-kit/site/site.js` |
| Make 页：从设计系统页进入时打开（或新建）这个设计系统的管理会话，标题「管理 · <名称>」，每个设计系统一个；右侧打开网站草稿预览；在其中发送的消息用 `octo_ds_admin` | `app/octoapp/pages/make/index.tsx`、`make/utils/ds-admin.ts`、`design-system/index.tsx` |

测试：工具包 MCP 13 个（新增：非管理员被拒、Pixso 关联、无桌面端时的说明），桌面端 11 个（新增：待确认的字段差异与接受 / 拒绝、普通成员全部 403），插件 14 个；桌面端、app 类型检查通过。

模拟普通成员：在 `~/.octo-alpha/.config/octo/ds-kit/permissions.json` 写 `{ "currentUserIsAdmin": false }`，重启 alpha；删掉这个文件恢复管理员。

## 发布安全（2026-11-26 补充）

| 规则 | 说明 |
| --- | --- |
| 发布前强制渲染检查 | 发布时从来源快照对每个组合做浏览器渲染检查：有 `RENDER_EMPTY` / `RENDER_OVERFLOW` 报 `PUBLISH_RENDER_FAILED`；没有可用浏览器（`RENDER_SKIPPED`）报 `PUBLISH_RENDER_UNAVAILABLE`。两种情况都不发布，指针不变、不留半成品目录。成功时把结果写进 `release.json` 的 `checks.render`（组件数、组合数、提醒） |
| 浏览器从哪来 | Octo：桌面端用自带 Electron 的离屏窗口渲染（`desktop/src/main/design-system-render.ts`），通过 `Store` 的 `render` 选项传入，用户不用装任何东西。命令行和本地服务：用 Playwright Chromium（或 `DS_KIT_CHROMIUM`），没有就不能发布。校验命令 `validate --render` 仍是没有浏览器时报提醒 |
| 过期提案不能覆盖 | Agent 提交提案时记下目标（某个 Token 或组件 / Pattern / 文字规范）的内容哈希 `baseHash`。接受时目标已被改过就拒绝（`REVISION_CONFLICT`，提示让 Agent 重新读取草稿后再提交），提案保留，管理员可以拒绝它。改的是别的目标时照常接受。没有 `baseHash` 的旧提案退回比较草稿修订号 |
| 同一提案只写一次 | 接受在设计系统锁内完成：写入草稿、记一条 `accept` 变更、移出待确认是同一步，并发接受只有一次成功 |
| 测试 | `test/publish-safety.test.ts`；其他测试用 `test/helpers/store.ts` 注入「渲染通过」，与本机有没有浏览器无关，另有一个真实浏览器用例。全量 GTS（51 个组件、350 个组合）渲染检查约 0.6 秒 |

还没实机验证：Octo 里用 Electron 离屏窗口渲染这条路径，需要在 alpha 管理页发布一次确认。

## 里程碑 2 · W10：表单编辑、变更与回滚（2026-11-27）

| 内容 | 位置 |
| --- | --- |
| `putBatch(id, edits[], expectedRevision)`：一次保存多项修改（只能改已有的 Token / 组件 / Pattern / 文字规范），整批按「不新增错误」规则校验，全部通过才写入，草稿修订号只加一，每项各记一条变更；`changesSince(id)` 给出当前版本以来的变更 | `src/store/store.ts`，`test/batch.test.ts` |
| 桌面端：`GET /api/ws/:id/draft`（表单数据：Token 的值 / 引用 / 解析值 / 说明 / 用量，组件的样式声明和文案）、`PUT /edits`（Token、组件样式和文案、Pixso 关联一起保存；修订号不对 409，校验不过 422 并列出问题）、`POST /rollback`（回到某个历史版本，重装 skill 目录） | `desktop/src/main/design-system-store.ts`、`design-system-manager.ts` |
| state 新增 `changes`（自当前版本以来的变更）和每个版本的变更列表 | 同上 |
| 网站编辑模式：颜色、字体、间距、圆角、阴影每行有「编辑」，可改为引用 Token 或直接写值、改说明，弹窗里显示用到它的组件 / Token 数量；组件编辑弹窗分「样式参数」（只能选同类型 Token，非 Token 值只读）、「文案」（是什么 / 怎么用 / 不要）、「设计组件（Pixso）」三个页签；头部「编辑中 · N 处修改」；点「完成」整批保存 | `desktop/resources/design-system-kit/site/site.js`、`manage.css` |
| 头部「变更 N」「版本历史」：版本历史列出每个版本的说明和变更，管理员可「回滚到此版本」（只移动指针，草稿不变，所有会话下一次生成起使用该版本） | 同上 |
| 发布弹窗列出本次包含的变更、删除 / 改名数量和影响、仍待确认的 Agent 修改数量 | 同上 |
| 待确认弹窗里的组件提案可「查看组件」定位到组件 | 同上 |

测试：工具包 160 个 + `batch.test.ts` 4 个，桌面端 13 个（新增：表单批量保存 / 409 / 422、发布后回滚、普通成员编辑和回滚 403），插件 4 个；桌面端类型检查通过；本地服务 + 浏览器走通「改 Token → 改组件样式和文案 → 完成 → 发布 V3.0.1 → 版本历史 → 回滚到 V3.0.0」。

浏览器检查中修的问题：字体行没有「编辑」按钮（改为按 `data-copy` 识别 Token）；表单行用 `hidden` 属性隐藏不生效（改为直接设 `display`）；保存或检测到草稿变化后刷新页面会丢掉 `#token=`，网站退出管理模式（W9 的自动刷新也有这个问题，统一改为保留令牌刷新）；只改内容不改关联时头部仍显示「已发布」；版本历史弹窗底部显示 `undefined`。

已知限制（已在 2026-11-27 修复）：回滚后头部现在显示「有未发布的修改」，发布弹窗说明当前是回滚后的旧版本；复合值（阴影等）可以按 JSON 直接写值。

## 里程碑 2 · W11：改名与删除防护（2026-11-27）

| 内容 | 位置 |
| --- | --- |
| `renameToken(id, from, to, rev)`：Token 改名，所有引用（Token 引用、组件 / 骨架 / 基础样式里的 `var(--…)`、文字规范的 `{…}`）一起改；旧名记在 `tokens.json` 的 `aliases`，构建时输出 `--旧名: var(--新名)` | `src/store/store.ts`、`src/core/aliases.ts` |
| `renameComponentClass(id, 组件, from, to, rev)`：组件类名改名（模板、样式、数据、骨架里的类一起改）；旧类名记在组件的 `aliases`，构建时旧类名和新类名共用样式 | 同上 |
| 旧名保留期：改名时的「当前主版本 + 2」之前（例：3.x 时改名 → 4.x 仍可用，5.0.0 起不再输出）；改名属于主版本变更 | `aliasUntil` |
| `setComponentStatus(…, "deprecated" / "stable")`：停用组件 = 样式保留（旧页面显示不变），Agent 目录、片段、MCP 组件列表里不再出现；停用是次版本变更 | `src/build/build.ts`、`src/mcp/server.ts` |
| `deleteComponent`：只能删「已停用且停用已发布」的组件，还被骨架使用时拒绝（`DELETE_NEEDS_DEPRECATE` / `DELETE_IN_USE`）；删除是主版本变更 | `src/store/store.ts` |
| 自检：新页面用旧 Token、旧类名报「已改名为…」，用已停用组件报「已停用」 | `templates/check.mjs` |
| 校验：`ALIAS_CONFLICT`（旧名又被用作 Token）、`ALIAS_TARGET_MISSING`；骨架用了已停用组件提醒 `COMPONENT_DEPRECATED_USED` | `src/core/validate.ts` |
| 桌面端 `POST /api/ws/:id/structure`（rename-token / rename-class / status / delete）；网站：Token 编辑弹窗「改名」，组件编辑弹窗新页签「改名与停用」（停用 / 恢复 / 删除），组件列表「已停用」标记；发布弹窗按改名 / 删除说明影响 | `desktop/…/design-system-store.ts`、`site.js` |

测试：`test/rename.test.ts`（4）、桌面端 1 个；浏览器走通类名改名 → 停用 → 发布弹窗 V4.0.0。

## 里程碑 2 · W12：模板整理（2026-11-27）

| 内容 | 位置 |
| --- | --- |
| `unifyComponent`：把机器推出的「多形态」模板（`{{#shape1}}…{{/shape1}}{{#shape2}}…`）合成一个结构：按组合的渲染结果对齐 DOM 树，不同的类名 / 文字 / 属性变成变量，只在部分组合出现的元素变成可选段；再拆成 data / propData / stateData / overrides。**每个组合渲染出的 DOM 必须和原来一致才采用** | `src/migrate/unify.ts` |
| `ds-kit tidy-templates <source> [--write] [--only a,b]` | `src/cli/ds-kit.ts` |
| GTS：31 个多形态组件全部整理成一个结构（多形态组件 31 → 0），模板总长约减半；51 个组件 350 个组合与 v6 **逐像素一致**（compare-v6）；表单页骨架的按钮改为组件节点（带 Pixso 关联），骨架截图逐像素一致 | alpha 仓库草稿修订 2（未发布；整理前的来源备份在 `10_GTS全量迁移/备份-W12前/`） |

测试：`test/unify.test.ts`（3，含 GTS 全量）。

## 里程碑 2 · W13：管理后台本地版（2026-11-27）

后台项目在 `11_设计系统管理后台/`（React + TS + Tailwind + Vite，见其 README）。工具包新增：

| 内容 | 位置 |
| --- | --- |
| `inspectPackage`：导入前检查（不写入）：包检查、校验、会覆盖哪些 Octo 修改、统计；构建只读预览到 `.inspect/<id>/site` | `src/store/store.ts` |
| 上架信息 `updateListing`（名称、作者、介绍、启用 / 停用、默认、管理员）、封面 `setCover`（PNG / JPG / WebP ≤ 2 MB，校验文件头）；停用的设计系统发布新版本后仍是停用 | 同上，`schema/registry.schema.json` |
| 服务接口（admin 角色）：`POST /api/inspect`、`GET /api/inspect/:id/site/*`、`PATCH /api/systems/:id/listing`、`PUT|GET /api/systems/:id/cover`；`serve` 支持 `--token`、`--by` | `src/store/service.ts` |
| 按设计系统的管理员：`permissions.json` 写 `currentUser` 且 `superAdmin: false` 时，只能管理 `admins` 里有他的设计系统（桌面端、网站、管理工具同一规则） | `src/store/permissions.ts` |
| Octo：列表用后台的名称、作者、介绍、封面；停用的设计系统不出现，Agent 包卸下（重新启用后装回） | `desktop/…/design-system-store.ts`、`design-system-manager.ts`、`app/…/design-system/index.tsx` |
| 预览页在隔离的 iframe 里 `history.replaceState` 会报错 → 改为忽略（只影响地址栏的组合参数） | `src/core/preview.ts` |

测试：`test/admin.test.ts`（4）、桌面端 1 个；后台在仓库拷贝上浏览器走通全部流程。

## 里程碑 2 · W14：编译好的 Tailwind（vendored）（2026-11-27）

| 内容 | 位置 |
| --- | --- |
| 迁移：v6 tailwind 模式（预览取自源包 Storybook、样式是编译好的 Tailwind）自动识别；编译样式原样放进 `assets/<cssFile>`（`system.assets.vendoredCss`），组件 `styles.mode: "vendored"`；模板从 `combos/*.html` 的渲染结果推出（W12 的合成），每个组合必须和源预览 DOM 一致；没画的组合变成 `exclude`；骨架从故事页面取出 | `src/migrate/storybook.ts` |
| 源组件库自己的行内几何、标记类、缺用途说明 → 组件豁免（带原因）；源预览里不存在的变量 → 删去这条声明（浏览器本就忽略，显示不变），写进例外；源包自带的彩色图形标 `data-ds-source`，自检不查它的颜色 | 同上，`templates/check.mjs` |
| 构建：vendored 组件不加前缀；页面骨架 / 片段里属于编译样式的类保留原名，其余照常加前缀；编译样式放在 Agent 包 `<prefix>.css` 的最前面、详情页 `preview.css`、预览页和渲染检查里；SKILL.md 用 Tailwind 模式的说法；自检：页面里新写的 Tailwind 类（不在编译样式里）报错 | `src/build/build.ts`、`src/core/render.ts`、`src/core/preview.ts`、`src/core/renderCheck.ts` |
| 组件 `preview.width`：预览和渲染检查的舞台宽度（默认 600；Storybook 来源 1440） | `schema/component.schema.json` |
| 编译样式里的类名按 CSS 转义还原（`cssClassesOf`）；HTML 里的类名按实体还原 | `src/core/css.ts` |
| `compare-v6` 自动识别 Storybook 来源，和 `combos/*.html` 逐像素对比 | `src/migrate/compareStorybook.ts` |
| 迁移的源规范名取自 `_trace/manifest.json`（或 `--spec`），不再写死 GTS | `src/migrate/prototype.ts` |

验收（能源设计系统，`04_早期转化产出/…/能源-预览站`）：转化 22 个组件、8 个骨架，校验 0 错误；**281 个组合与源预览逐像素一致**；导出 → 后台检查 → 导入 → 发布 V1.0.0（真实浏览器渲染检查 22 个组件 281 个组合通过，Agent 包自检 30 页 0 错误）→ 用 MCP 工具按 SKILL.md 生成「充电桩列表」页，页面自检 0 错误，截图正常。

测试：`test/vendored.test.ts`（3，含能源全量）。

## 2026-11-27 全量回归

工具包 178 通过、1 跳过（13 个文件）；桌面端 15；插件 4；工具包、桌面端、插件、app、后台类型检查通过；后台 oxlint、构建通过。
W4 基线（`10_GTS全量迁移/build`）因本轮有意的改动刷新了两类文件，均逐行确认只有预期差异：`check.mjs`（改名 / 停用 / Tailwind / 源图形规则）、51 个组件预览页（`replaceState` 容错）。

还要在 alpha 实机确认：W7–W14 的界面流程（见各节），以及发布时 Electron 离屏渲染检查。

## ICT 试跑修复（2026-11-30）

ICT 规范（纯 Markdown、没有组件分类）第一次转化时，阶段 8 导出要靠绕行脚本。现在工具包直接支持，绕行脚本（ICT 工作目录 `_trace/scripts/s9_export_copy.py`）不再需要：

| 问题 | 修复 |
| --- | --- |
| 没有组件分类时导出崩溃 | 组件统一归入「组件」分类，报告里记一条「统一分类」 |
| 只有一种外观的组件（renders 没写 when）崩溃 | 缺省为默认组合 |
| `@keyframes` 被拆坏 | 基础样式新增 `keyframes`（`styles.schema.json`），预览、渲染检查、Agent 包、网站样式都输出；其他嵌套 @ 规则记为「未迁移」 |
| 不带引号的 `class=x` / `style=x` 被漏算 | 迁移前补引号 |
| rem 没换成 Token | 按 `remBase`（默认 16）换算成 px 再换成尺寸 Token |
| 公共规则挪进基础样式后被同权重的组件规则盖住 | 原来靠后、同权重、改同一属性的公共规则，重复一个自身类名提高权重（匹配的元素不变），报告记「提高权重」 |

另外：时长（`1s`、`200ms`）不再算写死的尺寸；像素对比截图时冻结动画。
验证：ICT 直接导出 0 待修复、0 提醒，222 个组合与转化预览逐像素一致；GTS 350 个组合逐像素一致（基础样式 10 条规则提高了权重，W4 基线已刷新）。
同步：`bun run bundle && bash scripts/sync-kit.sh`（alpha 桌面端 + 转化 Skill v7）。

## 没有 Token 名的值不再静默丢失（2026-11-30）

ICT 字体栏示意空白的根因：源规范把行高写在字号后面（`text-sm: 12px / 1.6`）、字体家族写在说明里，转化 Skill 正确提取了这些值，但它们没有 Token 名；迁移只收有名字的条目，静默丢掉了；校验也不提醒；网站把缺失的行高算成 0，示意被裁掉。

| 层 | 修复 |
| --- | --- |
| 迁移 | `normalizeV6Tokens`（两条迁移路径共用）：字号上的行高 / 字重生成 `font-line-height-<后缀>` / `<字号>-font-weight`；无名字体家族生成 `font-family-<名字>`；用法条目（「按钮之间 → space-size-16」）写进被引用 Token 的说明「常用：…」（网站和 Agent 的 Token 速查都看得到）；其余放不进去的列入迁移报告「未迁移」 |
| 规则 | `textStylesOf`（core/tokens.ts）：哪些是字号、行高怎么配对，网站数据和校验共用；字重只认明确配对的 `<字号>-font-weight` |
| 校验 | `TYPOGRAPHY_INCOMPLETE`（提醒）：有字号没行高、没有字体家族 |
| 网站 | 行高缺失用浏览器默认，无单位倍数原样用，示意不再被裁掉；没有字体家族不报错 |

验证：ICT 12 级字号都有行高、1 个字体家族，网站示意正常；GTS 只多了 5 个间距 Token 的「常用」说明（W4 基线已刷新）。测试 191 个通过。
