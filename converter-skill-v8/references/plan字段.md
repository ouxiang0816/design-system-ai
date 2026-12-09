# plan.json 字段

plan.json 由模型在阶段 1 读完源包后写在 `<W>/_trace/plan.json`。它分两部分：

- **通用字段**：公共脚本（s5 预览格、s6 校验、s7 网站、s8 报告）读取，任何源规范都按这里写。
- **提取字段**：只给本次 `_trace/scripts/` 里的提取脚本用，字段名和写法由提取脚本决定。照搬示例脚本时沿用示例的字段（见文末「示例脚本用到的字段」）；自己写提取脚本时可以自定字段，但要在脚本开头注释里写清楚。

不管哪部分，**章节标题、列名、文件路径必须和源文件一字不差**，脚本只按它取数，不做判断。四个完整示例：`示例/<GTS|ICT|鸿蒙|能源>/plan.json`。

## 通用字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| name | 是 | 设计系统名称，写进 token.json 和网站标题 |
| note | 否 | 给人看的备注：这份规范的 Token 从哪来，写进 manifest.tokenSource |
| componentGroups | 是 | 组件分组，按源规范的分类和顺序；网站组件栏目按这个顺序排。源规范没有分类时写 `[]`，组件按英文名排 |
| patternShortNames | 否 | Pattern 英文名 → 中文短名（网站显示用），没有 Pattern 写 `{}` |
| logoColor | 否 | 旧版网站头部的 logo 底色；网站已去掉头部，此字段保留但不再显示 |
| typeSample | 否 | 字体栏目的示例文字；默认「鸿蒙设计 HarmonyOS Aa 123」 |
| sourceIssues | 否 | 源规范本身的问题：`[{ "what": "…", "why": "…（怎么处理的）" }]`，写进报告 |
| notDone | 否 | 本次没做的内容（字符串数组），写进报告 |
| notes | 否 | 需要向读者说明的处理方式（字符串数组），写进报告；以「推定 · 」开头的条目在报告里缩进成上一条的子项，用来逐条列出推定的数值 |
| preview | 否 | 预览格配置，见下文「预览格」 |

## 校验清单字段（s6_check 读取，必填）

这几项是「源规范里到底有哪些东西」的**独立清单**：在阶段 1 读源包时就写好，直接从源文件扫描，**不能从产出反推**。s6_check 用它核对产出有没有漏。

| 字段 | 说明 |
| --- | --- |
| tokenInventory | Token 名称清单，按扫描规则列出：`[{ "files": "glob（相对源包根目录）", "pattern": "正则，第 1 组是 Token 名", "from": "可选，从以此开头的行开始", "to": "可选，到以此开头的行为止" }, …]`。名称带不带 `--` 都可以，对照时会去掉。扫描结果写到 `_trace/token.inventory.json` |
| tokenInventoryExclude | 扫描规则误收、但其实不是 Token 的名称：`[{ "names": [...], "why": "…" }]`，原因写进报告「Token 清单的说明」 |
| componentInventory | 组件 / 页面清单：`{ "names": [...] }` 直接列出，或 `{ "scan": [{ "files", "pattern" }] }` 从源文件扫描（第 1 组是名称），可加 `"how": "清单从哪来"`。与 spec.json 的 name 或 title 对照（忽略大小写和符号）。源规范没有组件时省略 |
| demoCss | 源包里展示页 / 文档站 / Storybook 外壳的样式文件（不是规范）：`[{ "files": ["相对源包根目录，可用 * 通配"], "why": "…（引用文件头注释等依据）" }]`。拼 preview.css 时排除；s6_check 查 preview.css 里没有它们、预览里没有只在它们里面定义的类 |
| pageStyleKeep | 确属规范的 html / body 页面样式（背景、尺寸、边距、滚动）所在文件：`[{ "files": [...], "why": "…" }]`。不写时，preview.css 里这类规则一律不通过 |
| undefinedVarsInSource | 源包自己引用了却没定义的 CSS 变量：`[{ "names": [...], "why": "…" }]`。只在核实确是源包的问题后写，写进报告「源规范本身的问题」 |

示例：ICT `"tokenInventory": [{"files": "references/design_system.md", "from": "## 1.", "to": "## 2.", "pattern": "^-\\s+`([\\w-]+)`\\s*:\\s"}]`；能源 `"componentInventory": {"scan": [{"files": "energy-design-system/registry/components.json", "pattern": "^\\s{6}\"name\":\\s*\"([^\"]+)\""}]}`。

## 预览格（通用，s5_preview 读取）

`plan.preview`：

| 字段 | 说明 |
| --- | --- |
| method | 预览片段怎么来的，写进报告，如「调用源渲染函数」「模型按组件文档的「类型」「交互状态」逐个重建（只用源 Token）」 |
| root | 源渲染模块所在目录（相对 `_src/`），没有渲染函数时为空 |
| modules | 要加载的 ES 模块（相对 root），支持一层 `*` 目录通配，如 `packages/components-html/src/*/index.js`；具名导出合并进 `js` 表达式的作用域，每个模块另按目录名放在 `C[目录名]` 下 |
| frameCss | 组合页面额外的样式（如模型自写预览片段里的说明文字 `.cap{display:none}`）；出图测量时同样生效。**不要用它藏源展示页的外框和标签**：那是出图调用错了函数，改 `js` |
| maxCombos | 没有 `only` 时最多生成的组合数，默认 64（超出时只保留默认值和每次只改一项的组合） |

示例：鸿蒙 `{"method":"调用源渲染函数","root":"text-to-ui-html","modules":["packages/components-html/src/index.js","packages/components-html/src/gallery.js","packages/components-html/src/*/index.js"]}`；GTS `{"method":"模型按组件文档的「类型」「交互状态」逐个重建（只用源 Token）","root":"","modules":[],"frameCss":".cap{display:none!important}"}`。

## 示例脚本用到的字段（参考）

下面是四个示例的提取脚本各自读的字段。照搬某个示例脚本时按它写；自己写提取脚本时不必遵守。

### GTS 示例：Token 在 Markdown 表格里（s2_tokens_md / s3_components_md）

所有 `heading` 都是源 md 里的章节标题原文（含编号，如 `2.2 间距参数`）；`*Col` 是表格表头原文。

| 字段 | 说明 |
| --- | --- |
| tokenSource | 固定 `"md"` |
| tokenMd | Token 所在的 md 文件（相对源包根目录） |
| color.palette | 基础色阶：`heading`、`nameCol`、`valueCol`、`families`（`[[前缀, 中文名], …]`，按前缀把 Token 归入色阶） |
| color.semantic[] | 语义色分组，一项一个分组：`heading`、`valueCol`（浅色列）、`darkCol`、`descCol`、可选 `label`（不写则取 heading 去编号）、`subtree`（true = 收该标题下所有子表，子表标题作为 subgroup）、`table`（同标题下有多张表时取第几张）、`variantOf`（同名 Token 的另一套方案，值为主方案 label） |
| spacing[] / radius[] | 一项一个页签：`heading`、`tab`、`valueCol`、`unit`、可选 `descCol`、`alt`（`[列名, 显示名]`，另一套配置如紧凑）。场景表加 `usage: true`、`nameCol`、`refCol` |
| typography.families | 字体家族表：`heading`、`valueCol`、`descCol` |
| typography.styles | 字号样式表：`heading`、`tab`、`sizeCol`、`lhCol`、`lhTokenCol`、`descCol`、`unit` |
| typography.weights | 字重表：`heading`、`tab`、`valueCol`、`descCol` |
| shadow | `heading`（参数表）、`usageHeading`（用途表）、`usageCol`、`levelCol`、`x`、`y`、`blur`、`spread`、`alpha`、`darkAlpha`（列名）、`rgb`（阴影颜色的 r, g, b） |
| other[] | 放不进五大类的表：`heading`、`id`、`label`、`valueCol`、可选 `descCol`、`darkCol`、`table`、`series`（true = 源规范只给了系列名） |
| nonTokenTables | 表头含 “Token” 但不是 Token 定义的表，覆盖率检查跳过：`[[heading, 同标题下第几张表], …]` |
| componentDir | 组件文档目录，下面一个分组一个子目录 |
| componentIndex | 组件索引 md；脚本从 `[中文 English](<分组/文件.md>)` 或 `[English 中文](./文件.md)` 链接里取英文名 |
| missingFields | 可选：`{ spec 字段: 中文小节名 }`，各组件小标题不统一时按字段统计「源文档缺少的小节」 |
| previewNote | 可选：写进 spec.preview.note 的说明（如「示意预览」） |
| componentSections | 组件文档小标题 → spec 字段：`summary` / `parts` / `variants` / `use` / `states` / `visual` / `dont` |

### 鸿蒙示例：Token 在 CSS 里、组件有渲染函数（s2_tokens / s3_assets）

| 字段 | 说明 |
| --- | --- |
| tokenCss | 源 CSS 文件列表；Token 值从这里解析（沿 `var()` 解析到底），并原样拼成 token.css |
| foundations | `{ color, typography, spacing, radius, shadow }` 各自对应的 md，分组和用途从这些文档的章节和表格来 |
| colorFamilies | 基础色阶：`[[色阶名, Token 前缀], …]` |
| colorSections | colors.md 里作为语义色分组的章节标题 |
| labelsZh | 英文章节名 → 中文名；分组显示为「中文 English」 |

鸿蒙示例脚本里还写死了鸿蒙源包的章节名（`Core families`、`Font Family Tokens`、`Semantic Type Styles`、`Projection Usage Policy` 等），用于别的 CSS 规范前要在 `_trace/scripts/` 里改写。

### 能源示例：有 Storybook 和注册表（s2_tokens_energy / s3_components_energy）

| 字段 | 说明 |
| --- | --- |
| packageRoot | 源包根目录（注册表里的路径相对它），如 `energy-design-system/` |
| tokenCss | Token CSS；章节注释格式 `/* ======== 章节（N 条）======== */` |
| tokenManifest | Token 清单（`variable` / `label` / `section` / `consumedBy`）；label 不是 LESS 名时作为 desc |
| tokenSections | 源章节 → 网站类别：`color` / `spacing` / `radius` / `shadow` / `other` 为 `[[章节名, 分组 id], …]`，`typography` 为字体章节名 |
| componentRegistry / blockRegistry / pageRegistry / patternRegistry | 组件、区块、页面、页面模式的注册表 JSON |
| storybook | storybook-static 目录 |
| componentGroups / patternGroups | 组件分类、Pattern 分类（取 Storybook 标题的「分类/」部分，按源出现顺序；有页面模式时加上 pagePatternGroup） |
| previewStories | 组件 / 区块 / 页面 id → 用作预览的 story id 列表（模型挑选；只选展示外观的 story） |
| pagePatternGroup | 可选：页面模式（patterns 注册表里的条目）放在哪个 Pattern 分类，如 `"页面模式"`；需同时写进 patternGroups |
| nonComponentStories | Storybook 里不是组件的标题（如 Token 演示页），结构检查跳过 |

组件说明不在 plan 里，在 `_trace/specs.src/<id>.json`（见 SKILL.md 阶段 3，示例 `示例/能源/specs.src/`）。

### ICT 示例：Token 写在 md 的 JSON 代码块和列表里（s2_tokens_list / s3_components_md）

| 字段 | 说明 |
| --- | --- |
| tokenMd | Token 所在的 md 文件 |
| tokenRange | `[起始行前缀, 结束行前缀]`，只在这段里找 Token，如 `["## 1.", "## 2."]` |
| tokenLists | `{ 类别: [{ "heading": 小节标题, "id", "label", 可选 "nonColorTo": { "id", "label" } }] }`；类别为 color / spacing / radius / shadow / typography / other。小节里混有颜色和尺寸时用 nonColorTo 把尺寸拆进 other |
| remBase | rem 换算依据：`{ "file", "quote" }`，quote 是源文档里写明换算的原句；没有就不换算 |
| fontFamily / typeUses / typeUseLabels | 字体家族出处、点名字号用途的句子 |
| componentDir / componentIndex / componentSections / missingFields / previewNote | 同 GTS 示例 |

