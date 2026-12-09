---
name: spec-skill-to-design-system-v8
description: Use when the user hands over a UI spec / design-spec skill package (zip or folder) and wants it turned into a design system for Octo — a 设计系统预览网站 + data/ for review, and an 导入包 (<id>.dsimport, format octo-dsimport/1) that the design-system back office imports; Octo builds the Agent package itself at publish time. Also when they ask to 把规范 skill 转成设计系统、转化规范、生成导入包、导出导入包、用 v8 转化.
---

# 规范 skill → 设计系统（v8）

> v8 与 v7 的转化脚本、导入包格式相同，只精简了本文、加了一键校验脚本 `run_checks.py`；`scripts/kit/` 工具包和后台、Octo 用的是同一份，随正本一起更新。版本变化见 `CHANGELOG.md`；各阶段的原理和细则在 `references/阶段细节.md`，做到对应阶段时读那一节。

输入一份设计规范 skill 包，输出一个结构固定的设计系统：**`data/` 数据**（design.md、token.json、token.css、组件、Pattern）+ **动态预览网站**（`index.html`，打开时从 data/ 读取，改了 data/ 刷新即变）+ 转化报告 + 过程记录；默认再导出一个 **导入包**（阶段 8），交给设计系统管理后台导入，之后在 Octo 里维护和发布。

分工：**模型读懂源规范、做规划、写 design.md 和组件预览；Token 值和出处由脚本从源文件读取，校验和网站生成也由脚本完成。**

开始前先读：`references/token字段标准.md`（token.json 每个字段的含义和在网站上的位置）、`references/plan字段.md`、`references/组件与预览.md`。

**失败案例库 `references/失败案例.md`**：转化中真实踩过的坑，按「现象 → 根因在哪一层 → 通用解法 → 防线」记录。遇到问题先在里面按现象找；解决了新问题后追加一条（同时把能自动查的写成校验，写进「防线」）。

## 原则

1. **忠于源规范，不编造。** 值、分组、页签、用途说明都来自源规范原文。源规范没写的留空，网站显示灰字「源规范未说明」。源规范自身的问题（同名、冲突、缺文件）只记进 `plan.sourceIssues`，不偷偷修。
2. **结构固定。** 输出目录、字段、网站 8 个栏目（概览、颜色、字体、间距、圆角、阴影、组件、Pattern）对每份规范都一样。分组和页签取源规范的章节标题，不另起名字。不做暗色模式（深色值存 `dark` 字段，网站不展示），不做布局与适配。
3. **中文书写，标识符不改。** 说明文字用中文；Token 名、组件英文名、变体值保持源写法。
4. **值由脚本算，不由模型写。** 模型抄值容易出错，Token 的 value 一律由脚本从源 CSS 解析或从源表格读取。
5. **验证要诚实。** 脚本校验之外，还要在浏览器里实际打开网站看过才算完成；汇报时说清楚看了什么。
6. **用户掌握节奏。** 一次只转用户点名的那一份；不改源包，不改其他版本的 skill。

## 产出结构

```
<W>/                       工作目录 = 最终交付的文件夹（如 v4-GTS设计系统/）
├─ index.html              设计系统预览网站（样式与脚本内嵌，数据不内嵌）
├─ 预览.command            双击启动本机预览服务并打开浏览器
├─ data/
│  ├─ design.md            模型写的总述，网站「概览」直接渲染
│  ├─ token.json           全部 Token（字段见 token字段标准.md）
│  ├─ token.css            Token 的 CSS 变量（唯一源头，打包时按需内联进预览 html）
│  ├─ preview.css          组件预览的样式表（唯一源头，打包时按需内联进预览 html）
│  ├─ components/          index.json + <分组>/<英文名>/{spec.json, <中文名>-<英文名>.html, preview.json}
│  │                       每个组件只有一个预览 html：预览 + 变体 / 状态切换条，样式内联，可直接双击打开
│  └─ patterns/            index.json + 同上（源规范没给 Pattern 分类时不补分组，直接 <英文名>/；没有 Pattern 时为空）
├─ 转化报告.md
├─ _src/                   源包解压（只读；交付时不带）
└─ _trace/                 inventory、plan、sources、check、manifest 等过程记录
```

交付时带上 `index.html`、`预览.command`、`data/`、`转化报告.md`、`_trace/`（不含 `_src/`），`_trace/scripts/` 里放本次自己写（或从示例改写）的提取脚本，再把本 skill 的公共脚本 `scripts/` 也复制进去，保证别人拿到包能从头重跑。

阶段 8 默认还会产出（与 `<W>` 平级的交付根目录 `<OUT>` 下）：

```
<OUT>/
├─ <id>.dsimport/          导入包（格式 octo-dsimport/1），交给设计系统管理后台导入
│  ├─ manifest.json           格式版本、设计系统 id 和名称、转化 Skill 版本、源规范、内容哈希、组件 / Pattern 清单、自检结果
│  ├─ source/                 标准格式来源：system.json、tokens.json、guides/、styles/、components/、patterns/
│  ├─ 导入报告.md              组件与 Pattern、自动处理、推断待审核、处理不了的
│  └─ trace/                  本次的 _trace/（规划、出处、盘点、处理记录），后台存档
└─ <领域>-预览站/           <W> 原样（去掉 _src、_agent），即阶段 0–7 的全部产出，给人审阅
```

`S` 指本 skill 的 `scripts/` 目录。Python 脚本一律 `python3 -I` 运行；`s6_render.js` 需要 Node + Playwright；`S/kit/ds-kit.mjs` 需要 Node 20+（有 Playwright 时多做渲染检查和像素对比，没有时报告里写明「未做」）。

## 怎么做：输出和校验固定，提取路径自己判断

源规范的写法每份都不一样（Markdown 表格、列表、JSON、CSS 变量、React 组件库 + Storybook……），**本 skill 不按写法分配方**。固定不变的是：

- **输出契约**：`token.json`（`references/token字段标准.md`）、`spec.json` 和预览格（`references/组件与预览.md`）、出处文件 `_trace/sources.*.json`（每条 `{file, line, quote}`，file 相对源包根目录）。
- **公共脚本**（`S/`，不随源规范改）：`s0_intake.py` 盘点、`s5_preview.js` 预览格出图、`s5b_pack.js` 预览打包（s5 结束时自动运行）、`s6_check.py` 通用校验、`s6_render.js` 渲染检查、`s6_check_preview.py` 预览格校验、`s6_state_sheet.js` 状态一览图、`s7_site.py` 网站、`s8_report.py` + `s8_preview.py` 报告、`capture_stories.js` 抓 Storybook；`run_checks.py` 把阶段 5–7 串成一条命令。
- **必须全部通过的校验**（见阶段 5）。

**由模型判断、自己写的**：读完源包后，决定 Token 怎么取、组件说明怎么写、预览用哪种方式出图，把提取脚本写在 `<W>/_trace/scripts/` 里（交付时随包带走，保证可复现）。动手前先看 `references/示例/` 里最接近的案例，能直接复用就复制过来改：

| 案例 | 源规范写法 | 提取脚本（`references/示例/<案例>/scripts/`） |
|---|---|---|
| GTS | Token 在 md 表格里；组件是一篇篇 md，小标题统一 | `s2_tokens_md.py`、`s3_components_md.py`、`gts_recipes.py` |
| ICT | Token 在 md 的 JSON 代码块和「- \`名称\`: 值」列表里；组件 md 只有使用规则 | `s2_tokens_list.py`、`s3_components_md.py`（同 GTS，兼容平铺目录）、`ict_recipes.py`（示意预览） |
| 鸿蒙 | Token 在源 CSS 变量里，foundations/*.md 给章节和用途；组件沿用 v2 标准模型 | `s2_tokens.py`、`s3_assets.py`、`hm_recipes.py` |
| 能源 | React 组件库：Token 在分节注释的 tokens.css + manifest；组件有注册表、spec.md、Storybook | `s2_tokens_energy.py`、`s3_components_energy.py`、`energy_recipes.py` |

案例脚本里写死了各自源包的路径和章节名，复制后按新源包改。改写不需要先问用户；但**提取方式和案例差别很大时**（比如源包里根本没有 Token 定义、需要从别处补），先告诉用户再做。

写提取脚本时守住三条，校验会逐条查：
1. **值从源文件读，不手写**；需要换算（rem → px、行高倍数 → px、`#hex / 30%` → rgba）时，换算结果放 `value`，原写法放 `raw`。
2. **每条 Token、分组、组件说明都带出处**，出处原文必须逐字出现在源文件那一行。
3. **在 plan 里声明独立的「源规范清单」**：`tokenInventory`（用另一种方式扫源文件得到所有 Token 名，例如对 CSS 扫 `--名称:`、对 md 扫表格第一列）和 `componentInventory`（源规范列出的组件 / 页面）。校验拿它们和产出对照，遗漏就不通过。清单里确实不是 Token 的，写进 `tokenInventoryExclude` 并写明原因。

源包是 Storybook 组件库但没带 `storybook-static` 时：在源包里装依赖并构建（`pnpm install` 或 `npm install`，再 `npx storybook build -o storybook-static`）。构建需要内网依赖、在这里装不上时，停下来把命令告诉用户，请用户在能访问内网的电脑上构建后把 `storybook-static` 一起打包，不要跳过预览。

源包只是使用说明（如工作流 skill），设计系统本体（Token、组件源码、Storybook）在别处（如内网仓库）时，直接告诉用户缺什么、去哪拿，不要用说明文字硬转。

## 阶段 0：接收与盘点（脚本）

`python3 -I S/s0_intake.py <源zip> <W>` → 解压到 `<W>/_src/`（Mac 压缩的中文文件名自动纠正，`__MACOSX` 不解），写 `_trace/inventory.json`（每个文件的路径、类型、大小、md 标题）。

## 阶段 1：阅读与规划（模型）→ `_trace/plan.json`

先读源包入口（SKILL.md、README、索引），再按 inventory 浏览全部文档。写 plan.json（通用字段见 `references/plan字段.md`，各案例的完整 plan 在 `references/示例/<案例>/plan.json`）：

- 规范名称、Token 在哪、各类 Token 对应的源章节（**章节标题原样照抄**）、组件分组（**取源规范自己的分类和顺序**，没有就留空）。
- `tokenInventory`、`componentInventory`：独立的源规范清单。
- `demoCss`：源包自带的展示页、文档站、Storybook 外壳的样式文件（页面底色、拼板网格、说明标签……），它们不是规范，不进 preview.css。**看文件内容判断**（文件头注释、选择器是不是组件 / Pattern 的），不按目录判断；同一个目录里可能两类都有。确属规范的 html / body 页面样式写进 `pageStyleKeep`。见失败案例 1。
- `sourceIssues`：读源时发现的源规范问题（是什么、怎么处理的）；`notDone`、`notes`：本次没做的内容和需要说明的处理方式，写进报告。
- 你自己的提取脚本需要的其他字段，随便加，在 `notes` 里说清楚。

## 阶段 2：提取 Token（你写的脚本）→ `data/token.json`、`data/token.css`、`_trace/sources.tokens.json`

Token 归入 color / typography / spacing / radius / shadow 五大类（分组 = 源章节），放不进五大类的进 `other`（网站不展示）。`token.css` 由 token.json 生成，只供预览渲染。看一眼各类数量是否合理。

## 阶段 3：组件与 Pattern（你写的脚本）→ `data/components/`、`data/patterns/`、`_trace/sources.assets.json`

每个组件 / Pattern 一个目录：`spec.json` + 一份可独立打开的预览 html。字段和规则见 `references/组件与预览.md`。源规范没有分类时不补分组，目录直接是 `<英文名>/`。

- 源文档小标题统一（如 GTS）：可以由脚本逐节读取；**不统一时必须由模型读全文写说明**（`_trace/specs.src/<id>.json`，每条 `{t, q}`，脚本把 q 定位成出处；能源案例），脚本只负责定位出处和核对。按标题抽取在标题不统一时会静默漏掉大部分内容。
- 说明是写给设计师的中文；不写转换过程、验证记录、Pixso 节点号、`NOT_DEFINED` 这类开发核对信息（校验会查）。

## 阶段 3b：组件预览格（模型写配置，脚本出图并打包）→ `data/components/<分组>/<英文名>/preview.json` + 组件预览 html

预览格 = 上方预览 + 变体行 + 状态行；**每个组件只有一个预览 html**，所有「变体 + 状态」组合和切换条都打包在里面。格式和规则见 `references/组件与预览.md`「预览格」。

1. 模型为每个组件写 `_trace/preview.src/<英文名>.json`：变体和状态的取值**用源规范原词**，每个轴带 `f`/`q` 出处（f 相对 `_src/`）。出图方式按源包里有什么选：源码有渲染函数用 `js`（鸿蒙），有 Storybook 用 `story` + `args`（能源），只有文档用 `renders[{when, html}]`（GTS、ICT）。**选之前读 `references/阶段细节.md`「阶段 3b」**，其中文档连外观参数都没有时（ICT），先问用户要不要画示意预览。可以用脚本批量生成（放 `_trace/scripts/`，参考各案例的 `*_recipes.py`）；源包列出了「设计稿画过的组合」时（如能源的 `*_DEFINED_VARIANTS`），直接读它写 `only`，不要自己猜。
2. 在 plan.json 写 `preview`（见 plan字段.md）。
3. `node S/s5_preview.js <W> [Storybook 地址]`（有 Storybook 时先在 storybook-static 目录起 `python3 -m http.server`，把地址传进来）。结束时自动运行 `s5b_pack.js`（阶段 3c）。**输出的「出处问题」必须为 0**；「变体取值不同但外观完全一样」几乎都是配置写错（参数没传进去），回去改配置，确实只在部分状态才有区别的用 `only` 限定并写明原因。

## 阶段 3c：预览打包（脚本，s5 结束时自动运行）

`node S/s5b_pack.js <W>`。**手改了 token.css / preview.css 后重跑它**；改 token.json 不用重跑。规则见 `references/阶段细节.md`「阶段 3c」。

## 阶段 4：写 design.md（模型）→ `data/design.md`

一页总述，网站「概览」栏目原样渲染（支持 `#`/`##`/`###` 标题、段落、`-` 列表、`**粗体**`、`` `代码` ``）。写：规范是什么、面向什么产品、设计原则、设计理念（主色、间距基数、阴影层级等用 Token 名引用）、Do / Don't。只总结源规范说过的内容。示例：`references/示例/GTS/design.md`。

## 阶段 5–7：校验、网站、报告（一条命令）

```bash
python3 -I S/run_checks.py <W> [Demo目录]
```

按原顺序运行 `s6_check.py` → `s6_render.js` → `s6_check_preview.py` → `s6_state_sheet.js` → `kit/ds-kit.mjs check-frame` → `s7_site.py` → `s8_report.py` → `s8_preview.py`，产出 `_trace/check.json`、`index.html`、`预览.command`、`data/*/index.json`、`转化报告.md`、`_trace/manifest.json`，最后打印汇总。退出码 0 = 全部通过，1 = 有不通过的项，2 = 某个脚本出错。也可以照这个顺序逐条运行，结果一样。

**必须为 0 的项**（汇总里列出不为 0 的）：出处真实、Token 覆盖、分组有据、引用可解析、值一致、结构完整、说明可读、只取组件本身；预览空白、横向溢出、竖向溢出；预览格（组合都已打包、默认组合存在、每个轴有出处、取值都有组合、出处问题为 0）；预览格契约全部通过。每项查什么、不通过怎么查，见 `references/阶段细节.md`「阶段 5」。

- 有不通过的项就回到对应阶段修正（改提取脚本、改 plan、改预览片段），重跑到全部通过。确实是源规范的问题、无法通过的，写进 `plan.sourceIssues` 并在报告里说明。
- 预览格契约不通过时改的是框架（`site/preview_runtime.js`、`s5b_pack.js` 的隔离样式），不是去删设计系统的样式（失败案例 11–13）。
- 汇总列出「视口高度」规则时，要在网站里看一眼这些预览外观是否正常，并写进转化报告。
- 没有 Playwright 时，渲染检查、状态一览图、预览格契约记为「未做」，汇报时照实写。

**脚本之后，两件事必须由模型亲自做，不能省：**
1. **逐张看 `_trace/state-sheets/sheet-N.png`**：该不同的确实不同、状态只加在该加的那一个上、没有压扁或空白。自动校验发现不了「变了，但变得不对」。
2. **在浏览器里看网站**：必须通过 `预览.command`（或在 `<W>` 下起本机服务）打开，用 Playwright 逐个栏目截图（每个页签都点一下），确认没有报错、组件预览都出来了。网站怎么读数据、为什么不能双击打开，见 `references/阶段细节.md`「阶段 6–7」。

向用户汇报：产出在哪、怎么打开（双击 预览.command）、各栏目数量、校验结果、源规范问题、需要人看一眼的地方。

## 阶段 8：导出导入包（默认做；用户说「只要预览网站」时跳过）→ `<OUT>/<id>.dsimport/`、`<OUT>/<领域>-预览站/`

把阶段 0–7 的产出转成标准格式的来源，打成导入包。格式见 `references/导入包.md`。**转化 Skill 不碰设计系统仓库**，只产出导入包；导入、编辑、发布都在后台和 Octo 里做。

1. **写 `_trace/agent.json`（模型）**：id（小写字母开头，只含小写字母、数字和连字符，就是设计系统 id）、name、short（类名前缀）、summary、intro、问答 / 生成 / 专项示例句、源 Skill 工作流。字段含义见 `references/Agent版.md` 第 1 步；`dirName`、`cssFile`、`tokenUsage` 这些只给旧导出用的字段可以不写。
2. **写 `_agent/`（模型）**，源规范没写的一律标「*（推断）*」：
   - `README.md` 设计手册（Agent 每次生成前读）：气质、颜色角色、字号层级、间距与布局、圆角阴影、内容状态、Do/Don't。
   - `patterns/<id>/`：`README.md`（`# 标题`、`来源 Pattern：…`、`适用：…`、`## 结构` 编号列表、`## 规则` 列表）+ `template.html`（整页骨架，类名带 `<short>-` 前缀，主区元素的类为 `<short>-main`，它就是内容区）。
   - **网站上的每个 Pattern 都要有骨架。** 导入包只收骨架，`data/patterns/` 里没有骨架的 Pattern 导入后就没了。按源规范的样例逐个做，一个 Pattern 一个骨架，不挑几个做；README 写 `来源 Pattern：<英文名>`（一个骨架对应几个 Pattern 时用、隔开）。整页样例做整页骨架；只有一段的局部样例（如组件级的筛选组合）照样做骨架，不套页面外框、不写 `<short>-main`，整段就是内容区。骨架的分类跟着来源 Pattern 的分类走。导出时对不上的写进导入报告「Pattern 没有骨架」，汇报前要么补上，要么在报告里写清楚为什么不做。
   - `components.extra.css`（可选）：页面骨架类、表格 / 表单 / 空态等页面级样式、让片段可交互的补充。类名带前缀，导入时去前缀进基础样式。
3. **导出**：`node S/kit/ds-kit.mjs export-v6 <W> <OUT>/<id>.dsimport --spec "<源规范名>" [--spec-version <版本>] --via "规范 Skill 包" --trace <W>/_trace`。脚本自动处理（模型不参与）：从组合推出组件模板、样式拆分与覆盖关系、**源规范写死的尺寸原样保留（不转 Token、不补造）**、缺的状态写成范式豁免、去掉不生效的预览定格规则、骨架转区域树（骨架里的组件写法自动改为组件节点）、给 Agent 的片段剥掉预览外框。所以骨架外框可以直接照抄源规范的整页样例，组件标记可以照常用预览外框。细节见 `references/阶段细节.md`「阶段 8」。
4. **自检**：`node S/kit/ds-kit.mjs check-package <OUT>/<id>.dsimport` 必须显示「可以导入」。`SCHEMA_INVALID`、`REF_*`、`ID_*` 会被后台拒绝，必须回到对应阶段修；`RENDER_OVERFLOW`、`RENDER_EMPTY`、`PARADIGM_*` 不阻止导入但发布前必须修。有 Playwright 时再做像素对比（`migrate-v6` + `compare-v6`），要求每个组合都和阶段 3b 的预览逐像素一致。命令和判断规则见 `references/阶段细节.md`「阶段 8」。
5. **在浏览器里看**：`node S/kit/ds-kit.mjs build <OUT>/<id>.dsimport/source <临时目录> --version 0.0.0`，打开组件预览页和 Pattern 骨架 1440 宽截图，再跑 `check.mjs` 和 `check-frame`，都应 0 错误（步骤见 `references/阶段细节.md`「阶段 8」）。
6. **预览站**：把 `<W>` 去掉 `_src`、`_agent` 后复制为 `<OUT>/<领域>-预览站/`。
7. **汇报**：导入包在哪、组件 / Pattern / 组合数量、自检结果、新增了哪些 Token、范式豁免了哪些组件（要设计确认）、处理不了的。交付方式：把 `<id>.dsimport/`（或压成 zip）交给后台导入。

**Tailwind 来源**（`data/preview.css` 开头是 tailwindcss，或 agent.json 的 `styleMode` 为 tailwind）：同样用 `export-v6`，工具包自动识别，规则见 `references/阶段细节.md`「Tailwind 来源」。

## 修改已有产出时

改网站、公共脚本或产出结构时，**先给旧版截图做基线**，改完逐张对比；数据文件应逐字节一致；改公共脚本后用 `references/示例/` 的四个案例各重跑一遍。完整做法见 `references/阶段细节.md` 最后一节。

## 常见错误

（带根因和解法的完整记录见 `references/失败案例.md`。）

- 把源包整份样式包当成 preview.css：展示页、文档站的外壳样式会一起进来，网站预览发灰、多出外框和标签。按 `plan.demoCss` 排除。

- 只读了部分文档就写 plan：先把源包读全，章节标题照抄原文。
- 分组、页签自己起名：一律用源章节名（英文章节写成「中文 English」）。
- 模型手写 Token 值：值只能由脚本读出来。
- 预览里写死颜色或用源包没有的变量：只用 token.json 里有的 Token，校验会查。
- 把快速索引、调用约定这类非 Token 表算进覆盖率：清单扫描的范围收窄，确实扫到了的写进 `plan.tokenInventoryExclude` 并写明原因。
- 用产出反推清单（先提取再照着 token.json 写 tokenInventory）：清单必须是对源文件的独立扫描，否则覆盖率检查形同虚设。
- 只跑了校验没在浏览器里看：校验通过不等于页面正常。
- 把注册表里的开发备注原样搬进说明（`NOTE: …`、`(demo switch, not API)`、英文 notes）：说明是给设计师看的中文。
- 挑预览只看 story 名字：名字相近的 story 内容可能完全不同，挑之前看一眼抓到的文字。
- 预览格配置里给渲染函数传「空」（`undefined`）让它自己取默认值：很多渲染函数会套上默认图标或默认文字，结果「默认」和「带图标」长得一样。不想要的部分要明确传 `null` / `false`。
- 预览格只把状态名写进配置、没传给渲染函数：错误态没传错误文字、搜索框的变体没传对应参数，图就和默认一样。逐个对照渲染函数的参数表写。
- 默认状态也去覆盖 `data-state`：会把变体自带的选中、错误等状态冲掉。默认状态保留渲染函数写的值（s5 已这样处理，自己写出图逻辑时也要注意）。
- 弹出层（对话框、菜单、气泡）的「展开」状态要在页面里点开才看得到：静态预览用 `exclude` 去掉，并写明原因，不要放一张看不出展开的图。
- 只看 s5 和 s6_check_preview 的数字就交付：数字为 0 只说明「没有明显错误」，必须看完 s6_state_sheet 的一览图。
- 手改导入包里的 `source/` 或 `manifest.json`：内容哈希会对不上，后台直接拒绝。要改就改 `<W>` 里的产出后重跑第 3 步。
- 在导入包里放 Agent 包（SKILL.md、check.mjs、snippets）：Agent 包由 Octo 发布时构建，导入包只放来源。
- 为了让校验通过去补造源规范没有的状态或参数：用范式豁免（脚本会自动写），在汇报里列出来请设计确认。
- 骨架表格改了列不改 `<table style="min-width">`：源样例的 min-width 是原列宽之和，不同步改会把右侧列挤进横向滚动区。
