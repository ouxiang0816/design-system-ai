---
name: {{{dirName}}}
description: {{{skillDescription}}}
version: {{{version}}}
---

# {{{name}}}

{{{intro}}}本包只管“长什么样”，交付物是 **HTML 原型**。

下文的“本包”指加载本 Skill 时给出的 Skill directory（绝对路径），文件路径都相对于它。

## 第一步：先判断用户这句话要做什么

本 Skill 可能因为用户选中了设计系统而被自动加载。被加载不代表这句话要生成页面。同一会话里用户可能中途换了设计系统：以最近一条带设计系统 Skill 引用的消息为准；消息里说明“从这条消息起不使用设计系统 X 的规范”时，之后不再按它生成。

先判断，再决定读多少：

{{{intentRules}}}

## 读取顺序（只在生成或修改时，按需读，不要一次全读）

1. `README.md`：风格、颜色角色、字号层级、布局、内容状态与 Do/Don't。每次生成前读。
   `principles.md`：通用设计原则（很短），规范没写到的地方按它。每次生成前读。
{{#hasPatterns}}2. `patterns/index.md`：按页面类型选骨架，骨架是整页起点。
{{/hasPatterns}}3. `components/index.md`：挑出这次要用的组件。
4. 只打开选中组件的 `components/<英文名>/README.md`，复制里面的代码片段；其他类型与状态到同目录 `snippets.html` 里按 `id` 找对应 section，不要通读。
5. 需要查某个 Token 时，搜 `tokens/tokens.md`，不要通读。
6. `layout/README.md`：排版积木（`lay-` 类）和本设计系统的间距 Token。每次生成前读。

## 生成步骤

本 Skill 对产物有明确约束：**产物写成文件（按第 3、7 步），不用 `<artifact>` 输出 HTML 全文**，这样才能跑自检。

1. 判断页面类型（列表、表单、详情、总览、弹窗……）和主要任务，列出要用的组件。
2. 准备样式和交互脚本：把本包的 `tokens/tokens.css`、`layout/layout.css`、`components/{{{cssFile}}}` 和 `components/{{{interactFile}}}` 复制到产物目录（前端注入的 `[Artifact Folder]`）下的 `{{{assetDir}}}/` 子目录。**每次生成前先看 `<Artifact Folder>/{{{assetDir}}}/tokens.css` 的第一行**：和 `{{{stamp}}}` 完全相同才跳过；文件不存在或版本不同（设计系统发布了新版本），就用下面的命令重新复制、覆盖旧文件。这个会话里已有的页面引用的是同一份文件，会一起换成新版本的样式：
   ```bash
   mkdir -p "<Artifact Folder>/{{{assetDir}}}" && cp "<本包>/tokens/tokens.css" "<本包>/layout/layout.css" "<本包>/components/{{{cssFile}}}" "<本包>/components/{{{interactFile}}}" "<Artifact Folder>/{{{assetDir}}}/"
   ```
{{#hasTemplates}}3. 从骨架起步：用 `cp` 把 `patterns/<骨架>/template.html` 复制到 `<Artifact Folder>/<kebab-case 名称>.html`（骨架较大，**不要读完再重写**），然后把 `<head>` 里的样式和脚本引用改成下面四行，`<body>` 保留 `class="{{{rootClass}}}"`。只编辑 `<!-- ===== 内容区开始 … -->` 到 `<!-- ===== 内容区结束 ===== -->` 之间，不要整页重写。
{{/hasTemplates}}{{#noTemplates}}3. 从骨架模板起步（有对应页面类型时，复制 `patterns/<骨架>/template.html`），页面 `<head>` 引入下面四行，根元素加 `class="{{{rootClass}}}"`。
{{/noTemplates}}   ```html
   <link rel="stylesheet" href="{{{assetDir}}}/tokens.css">
   <link rel="stylesheet" href="{{{assetDir}}}/layout.css">
   <link rel="stylesheet" href="{{{assetDir}}}/{{{cssFile}}}">
   <script src="{{{assetDir}}}/{{{interactFile}}}" defer></script>
   ```
{{#prefixMode}}4. 组件优先用片段原样拼装，只改文字、数据和数量；片段不够时用 `{{{cssFile}}}` 已有类组合。
{{/prefixMode}}{{#tailwindMode}}4. 组件用片段原样拼装：类名是源组件库的 Tailwind 类，**整串复制，不改写、不拆分、不拼接**；片段里的 `style="…"` 尺寸是组件几何，一并保留。只改文字、数据和数量。
{{/tailwindMode}}{{#nativeInputs}}   **表单要能输入**：本设计系统的{{{inputNames}}}片段只是外观（用 div / span 画的框）。拼进页面时，在外观框里放原生控件：单行用 `<input>`，多行用 `<textarea>`，下拉选择可用 `<select>`；用它替换片段里显示占位文字或值的那个 `<span>`，占位文字写在 `placeholder`，已有值写在 `value`。外观框的类名、图标、单位、计数照旧保留。样式文件已经给这些原生控件做了外观重置（透明背景、无边框、继承字体和颜色），不用自己写样式；自检会查输入类组件里有没有原生控件。外观里已经画了日历、清除等图标时，不要再依赖浏览器自带的图标：日期、时间、数字、搜索这几类原生输入自带的日历图标、上下按钮、清除按钮，样式文件已经隐藏（日期类点输入框仍能弹出浏览器日历），保留外观里画的图标即可，不要为了显示自带图标去掉外观图标或另写样式。
{{/nativeInputs}}5. 页面的排列（几列、横排竖排、对齐、贴底、滚动、浮层位置）用 `layout/README.md` 里的 `lay-` 积木，间距用 `--lay-gap` 指定本设计系统的间距 Token。顺序：骨架 → 设计系统自己的组件和布局 → 排版积木 → 都没有时才在页面 `<style>` 里写，私有类用 `page-` 前缀。**不要给卡片、面板这类容器写固定高度或 `height:100%` 来对齐**，等高交给栅格。颜色、圆角、阴影、字号、行高、间距一律写 `var(--token)`；找不到合适 Token 时选最接近的语义 Token，并在页面末尾注释里说明。
6. 用真实感的业务数据（中文、带单位、数量合理），包括状态：空、加载、失败按 README 的「内容状态」处理。表格、列表这类重复内容写 5–8 条有代表性的数据就够了，不要堆很多条。
{{{dataRules}}}
{{#hasTemplates}}7. 页面文件就是第 3 步复制出来的骨架文件：用**一次 edit** 把内容区里的占位内容整段换成页面内容，页面自己的 `<style>`、`<script>` 也在这次或紧接的一次 edit 里写好。**不要用 write 整页重写**（会把骨架改坏），也不要一小段一小段地改。修改已有页面时用 edit 改 `[Existing artifacts in this session]` 里的文件。
{{/hasTemplates}}{{#noTemplates}}7. 用 write 写到 `<Artifact Folder>/<kebab-case 名称>.html`；修改已有页面时用 edit 改 `[Existing artifacts in this session]` 里的文件。
{{/noTemplates}}8. 按下面「交付前自查与补全」逐条检查页面，发现缺的直接补上。
9. 自检：`node "<本包>/scripts/check.mjs" "<页面绝对路径>"`，按报告修到 0 个错误。脚本里含**排版检查**（用无界面浏览器打开页面，查元素超出、重叠、横向滚动、文字被裁），报的是哪个元素、超出多少，照着改；报「排版检查跳过」时在回复里说明。运行环境没有 node 时跳过这步，在回复里说明“未自检”。
   自检**只跑这一个脚本**：不要用浏览器（Chrome 等）打开页面截图、看截图来检查或反复调整。脚本 0 个错误、第 8 步查完，就进入第 10 步回复；用户要求看效果或指出问题时再改。
10. 回复：先用 2-4 句话说明做了什么和关键设计决策；第 8 步补了东西的，再用一句话说明补了哪些（例如「设计系统的按钮没有定义悬停效果，页面里按统一做法补上了」），方便设计师以后正式加进设计系统。最后用 `<artifact type="text/link">页面路径</artifact>` 返回文件路径。

## 交付前自查与补全

设计系统的数据可能有遗漏（某些组件没定义悬停效果、组件放进容器后文字被带成别的颜色）。页面写完后按下面几点自查，发现问题**在页面 `<style>` 里补上**，不改本包的文件。补的样式集中写在一处，开头加注释 `/* 页面补充：设计系统未定义 */`；只能用 Token 和 `currentColor`，不写颜色字面量。

1. **能点的都要有反馈**：按钮、链接、选项、页签、分页、菜单项等能点的元素，先查设计系统有没有给它定义悬停效果：`grep -c "<类名>[^{]*:hover" "<本包>/components/{{{cssFile}}}"`，结果是 0 就是没定义。没定义的按下面的**固定做法**补，不要自己设计别的样子（禁用的元素不加）：
   ```css
   /* 页面补充：设计系统未定义 */
   <选择器>:not(:disabled):hover{box-shadow:inset 0 0 0 999px color-mix(in srgb, currentColor 8%, transparent)}
   <选择器>:not(:disabled):active{box-shadow:inset 0 0 0 999px color-mix(in srgb, currentColor 14%, transparent)}
   <选择器>:focus-visible{outline:2px solid var(<README 颜色角色里的聚焦色或品牌主色 Token>);outline-offset:2px}
   ```
   文字链接（没有背景、只有文字的）悬停改为加下划线：`<选择器>:hover{text-decoration:underline}`。
   **选项类**（复选、单选、开关等带文字标签的选项）：悬停、按下只作用于**指示器**（复选方块、单选圆点、开关），**不要给整行、整个选项（标签加指示器的外层）加底色或阴影**，否则放在栅格里会整行变灰。设计系统没定义的，样式文件已经按这个做法给指示器补好了（上面的 grep 查选项类名会不为 0），不用再写。
2. **文字颜色要对**：组件放进对话框、抽屉、卡片、表格等容器后，选项文字（单选、复选、开关的标签）、输入内容、正文应该是 README 颜色角色里的主文字色。容器把它们带成了次要文字色的，给这一块补上主文字色 Token。
3. **片段别拼丢**：拼组件时，片段里自带的类名和 `style="…"` 不要删；已经删了的，从片段重新复制。
4. **补了什么要说**：按第 10 步在回复里说明。设计系统本身已经有的效果不要重复补，也不要改写。

## 交互

页面引入了 `{{{assetDir}}}/{{{interactFile}}}`（第 3 步那四行），常见交互就已经能用，**不用自己写脚本**。它按本包 `components/interactions.json` 的对照表切换设计系统已有的类名（对照表是从片段的不同状态算出来的）。本设计系统登记的交互：

{{{interactSummary}}}

- 直接用片段拼装就能点：勾选 / 取消、开关、单选组互斥、页签和分页切换选中项、下拉和折叠展开收起；原生 `checkbox` / `radio` 也会同步外观。
- 全选：表格表头（`th` / `thead`）里的复选框自动控制本表各行，部分选中时显示半选（设计系统有半选样式时）。其他位置的全选项加 `data-ds-all` 属性，它控制同一父元素里（或最近的带 `data-ds-group` 的容器里）的同类复选框。
- 下拉 / 折叠：把展开态片段里的浮层写进页面，脚本在点击触发元素时切换展开类并显示 / 隐藏浮层，点外面收起。
- 页签要切换内容时：选项加 `aria-controls="面板 id"`，面板加 `id`，未选中的面板加 `hidden`。
{{#prefixMode}}- 设计系统定义了悬停、按下效果的组件，样式文件已经自带（真实的 `:hover` / `:active`），不用写；没定义的按「交付前自查与补全」第 1 条补。
{{/prefixMode}}- 对照表里没有的交互（如步骤条前进），用户要求时再在页面里写一小段 `<script>`。**只切换类名，不写新样式**（「交付前自查与补全」里的补充除外）：切换后的样子必须是设计系统里已有的。打开该组件的 `components/<英文名>/snippets.html`，对比同一组件不同状态的片段，多出来的类名就是要切换的类。不要在脚本里改颜色、边框等行内样式；不同状态只差在行内样式、找不到可切换的类时，整段替换成对应状态的片段 HTML。

## 不能做的事

- 不要写任何十六进制、rgb/hsl 颜色字面量，不要用 Token 以外的颜色（`currentColor` 和基于它的 `color-mix` 可以用）。
{{#prefixMode}}- 不要发明 `{{{prefix}}}` 前缀的新类名（自检会报错）；页面私有类用别的前缀，如 `page-`。
- 不要在页面里手写 `{{{prefix}}}hover` / `{{{prefix}}}focus` / `{{{prefix}}}active`，这三个是给预览定格用的。
{{/prefixMode}}{{#tailwindMode}}- **不要新写 Tailwind 工具类**（如 `p-[18px]`、`bg-blue-500`）：页面没有 Tailwind 编译，只有 `{{{cssFile}}}` 里已有的类会生效，自检会报错。需要新样式就写 `page-` 私有类。
- 不要手画 `<svg>` 图标：图标从片段和骨架里复制。不要给自己的元素加 `data-{{{short}}}-source`。
{{/tailwindMode}}{{{extraRules}}}
- 不要引入其他 UI 框架（Element、Ant、Tailwind CDN 等）的样式。
- 不要用渐变、玻璃拟态、发光、营销页式大图来“提升质感”。
- 不要读 `examples/` 以外的成品页面去照抄；`examples/` 只在不确定整体效果时参考。
