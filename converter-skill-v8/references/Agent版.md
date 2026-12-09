> **v7 说明：** 本文的第 1 步（`_trace/agent.json`）和第 2 步（`_agent/` 的 README、骨架、extra 样式）仍是导入包的输入；第 3 步以后（s9 导出脚本、Agent 包结构、check 规则）已不再使用：Agent 包改由 Octo 发布时用工具包构建。导入包见 `导入包.md`。

# 阶段 8：导出 Agent 版

把转化好的 data/ 导出成 Agent（Octo Agent 的 Make 会话）能直接用的设计系统包。来源：GTS（11-18，普通 preview.css）和能源（11-18，编译好的 Tailwind）两次手工试跑，v5 把两次的脚本合并成 `scripts/agent/s9_agent_pack.py`，把手写文件做成 `scripts/agent/templates/`。

## 分工

| 部分 | 谁做 | 放在哪 |
| --- | --- | --- |
| tokens.css、tokens.md 的表格 | 脚本 | 从 data/token.css、token.json 生成 |
| Token 用途 | 源规范的说明 → 源 CSS 的「used by」注释 → 「场景」分组反查 → 模型补写（`tokenUsage`，标推断） | agent.json |
| 组件样式 | 脚本（prefix 加前缀 + 生成交互态；tailwind 原样） | components/<css> |
| 补充样式（根样式、骨架类、让片段可交互） | 模型写，标推断 | `_agent/components.base.css`、`components.extra.css` |
| 组件 README、snippets.html、index.md | 脚本（spec.json + 预览格组合） | components/ |
| 页面骨架 | 源有样例页：脚本按 `patternTemplates` 裁剪；没有：模型写 template.html | patterns/ |
| 骨架说明、patterns/index.md | 模型写 | `_agent/patterns/` |
| 区块片段 | 脚本（`blockGroups` 里的 Pattern 分组） | patterns/blocks/ |
| 设计手册 README.md | 模型写 | `_agent/README.md` |
| SKILL.md、OCTO_DESIGN_SYSTEM.json、check.mjs | 模板渲染（参数来自 agent.json） | templates/ |
| 示例页 | 模型按生成好的 SKILL.md 做（可选） | `_agent/examples/` |
| 预览网站 | 脚本复制 `<W>`（去掉 _src、_agent） | `<OUT>/<siteName>-预览站/` |

意图规则（闲聊不读、问规范只读 README、生成读 SKILL.md、专项任务交给源 Skill）**只在 Octo 插件里**，包里不要有 system-prompt.md。SKILL.md 开头那段「先判断用户这句话要做什么」是给老版本 Octo（选中后首条消息自动 @skill）的兜底。

## agent.json 字段

必填：

| 字段 | 说明 | GTS / 能源 |
| --- | --- | --- |
| id | 登记文件 id | `gts` / `digital-power` |
| name | 显示名（Octo 下拉框、插件提示里用） | `GTS 设计系统` / `数字能源设计系统` |
| short | 短名：类名前缀 `<short>-`、根类 `<short>-root`、产物子目录 `<short>/`、自检属性 `data-<short>-*` | `gts` / `dp` |
| dirName | 旧导出用。12-09 起 Octo Skill 名固定为 `design-system-<id>`（后台发布时按 id 生成，SKILL.md 的 name 同名），这里写了也不生效 | —（如 id 为 gts 时 Skill 名是 `design-system-gts`） |
| version、domain、summary | 登记文件同名字段；summary 一两句话：领域、主色、底色、壳层等 | |
| skillDescription | SKILL.md frontmatter 的 description：什么时候用、什么时候只查不生成、什么时候不要用 | |
| intro | SKILL.md 标题下第一段（不含「本包只管…」那句，模板会补） | |
| askExamples、makeExamples、specialExamples | 问规范 / 生成 / 专项任务的示例句，用顿号分隔 | |

可选：

| 字段 | 说明 |
| --- | --- |
| shortName | 文档标题里用的简称，默认 name 去掉「设计系统」 |
| siteName | 预览站目录名前缀，默认 shortName |
| cssFile | 组件样式文件名，默认 `<short>.css`（能源用 `energy.css`） |
| styleMode | `auto`（默认）/ `prefix` / `tailwind` |
| prefix、rootClass、assetDir | 默认 `<short>-`、`<short>-root`、`<short>` |
| frozenStates、disabledClasses | prefix 模式：定格状态类 → 伪类（默认 hover/hov→:hover、focus→:focus-visible、active→:active）；生成交互态时排除的禁用类（默认 disabled、dis） |
| themeNote | tokens.css 头注释里的主题说明 |
| tokensKeepSourceHeader | true 时保留源 token.css 的文件头注释（能源） |
| tokenUsage | `{Token 名: 用途}`，源规范没写用途的补写，统一加「*（推断）*」 |
| tokenUsageDefault | `{family 或分组 label: 兜底用途}` |
| sceneGroups | 「常用场景」这类分组：表格单列，并反查给被引用的 Token 作用途 |
| tokenHeading | `family-label`（GTS：`## color · 高亮色`）或默认 `## 高亮色` |
| paletteNote、paletteHeader | 色板说明与表头 |
| fontFamilyVars | 单独列出的字体家族变量 |
| tokenNotesTop、tokenNotesBottom | tokens.md 开头 / 结尾补充说明（行数组） |
| snippetPageCss、snippetH1Style | snippets.html 页面自身的排版 |
| blockGroups | data/patterns 里哪些分组导出为区块片段（能源 `["区块"]`） |
| patternTemplates | 由源样例页裁出的骨架，见下 |
| workflows | 源 Skill 工作流，见下 |
| extraRules | 追加到 SKILL.md「不能做的事」的领域规则 |
| dataRules | 追加到 SKILL.md 生成步骤「业务数据」下的格式要求 |
| source、octoNote | 登记文件 source 字段、octo.note |

### patternTemplates

```json
{"slug": "overview-page", "from": "页面模式/OverviewPage", "title": "总览页骨架", "keepRows": 3,
 "contentSlot": "app-shell-content", "placeholderBg": "--dpdesign-bg-gray-regular",
 "notes": {"header": "顶部导航：…", "nav": "侧边导航：…"},
 "replace": [["var(--旧)", "var(--新)", "原因（标推断）"]]}
```

脚本取 `data/patterns/<from>/` 预览 html 里第一个 story 的渲染 DOM：去掉 `data-pv-*`；每个 `<tbody>` 只留前 `keepRows` 行；超过 5 KB 的内嵌图片换成同尺寸占位块；在 `data-slot=<contentSlot>` 元素内侧加「内容区开始 / 结束」标记；按 `notes` 在第一个 `<header>` / `<nav>` 前加注释；按 `replace` 修正源样例的已知问题（同时记进推断）。不依赖 bs4，属性顺序和 SVG 大小写保持源写法。

### workflows（源 Skill）

```json
{"id": "standalone-react-page", "by": "source-skill", "skill": "energy-design", "level": "L3",
 "when": "用户明确要…时", "source": "源包路径（name: …）", "requires": "安装位置 / 前提", "note": "它的流程"}
```

- 读源包里每个 SKILL.md（和 agents/*.yaml）弄清它实际做什么、要什么前提，再登记；不要登记没跑通的能力。
- `skill` 写它在 Octo 里加载用的名称（SKILL.md frontmatter 的 name）。不能和本包的 Skill 名（`design-system-<id>`）同名。
- 默认的页面生成走本包（L2），`when` 写窄：只有用户明确要源 Skill 的产物时才转过去。
- 源规范没有源 Skill 时可以留一条 `skill` 以 `<` 开头的示意条目（插件会跳过），或不写。

## 两种样式模式

| | prefix（GTS） | tailwind（能源） |
| --- | --- | --- |
| 判断 | preview.css 是普通 CSS | 文件头有 `tailwindcss v…`，或有 `@layer utilities` / 转义类名 |
| 组件样式 | 选择器里的类统一加前缀；`*` 收进根类；`.x.hover` 另生成 `.x:not(禁用):hover` | 原样，末尾接 extra |
| 片段 | 类名加前缀；去掉 pv- 类、预览画廊排版类（只出现在 pv- 规则里或没有规则的类）、data-pv-* | 只去掉 pv- 类、data-pv-*；彩色源图标标 data-<short>-source |
| check.mjs | 只查前缀类是否存在；定格类给提醒 | 所有类必须在组件样式或页面 `<style>` 里；新写的 Tailwind 工具类报错；私有类建议 page- 前缀 |
| SKILL.md | 不发明前缀类、不手写定格类 | 整串复制类名、不新写 Tailwind 类、从骨架 cp 起步只改内容区 |

两种模式共有：去掉定格属性后完全一样的组合合并为一段；`var(--x)` 必须在 tokens.css、组件样式或页面里定义；不能写死颜色；必须引入 tokens.css 和组件样式。

## 装进 Octo

12-09 起不再手工复制：导入包在管理台导入、发布后，后台打出 Skill zip（`design-system-<id>`），Octo 按后台列表自动下载安装并登记到 Make 的设计系统下拉；不再有插件注入说明，SKILL.md 自带全部生成规则。

## Pixso 设计组件关联（v6）

管理员在 Octo「设计系统」页里把原型组件关联到 Pixso 设计组件后，关联保存在工作目录的 `data/pixso/mappings.json`：

```json
{ "通用类/Button": { "url": "https://pixso.cn/app/design/<fileKey>?item-id=2:820", "fileKey": "<fileKey>", "nodeId": "2:820",
                    "componentKey": "<组件或组件集 key>", "designName": "Button", "library": "pixso组件", "nodeType": "COMPONENT_SET",
                    "variantCount": 40, "previewUrl": "/pixso/previews/<sha256>.png", "readAt": "…" } }
```

键是 `data/components/` 下的组件目录（分类/目录名）。s9 导出时：

1. **识别类**：取该组件第一段片段里第一个带前缀的类。类在片段根元素上（按钮 `gts-btn`）→ 给带这个类的元素加属性；类只在子元素上（页签的每一项 `gts-tb`）→ 给这些子元素的父元素加属性。
2. **统一加属性**：导出完成后，对包里所有 html（组件片段、页面骨架、区块、示例）和组件 / 骨架 README 按识别类加：
   `data-ds-component="<组件目录名>" data-pixso-file-key data-pixso-node-id data-pixso-component-key data-pixso-name`。已带 `data-ds-component` 的元素不重复加。所以别的组件里用到的按钮（如对话框底部按钮）也会带上按钮的关联。
3. **包里多出 `mappings.json`**：键为组件目录名，值为关联信息加 `signature`（识别类）。
4. **SKILL.md 规则**：多一条「设计组件关联（必须遵守）」：用到这些组件时复制完整片段（含根元素属性），只改文字和数量。
5. **check.mjs**：读包里的 `mappings.json`。页面用了某个已关联组件的识别类、却没有任何 `data-ds-component="<组件>"` 元素 → 报错；带了属性但 `node-id` / `file-key` 与关联不一致 → 报错。

为什么要强制检查：alpha 第一次验证时，只在 SKILL.md 写规则，Agent 读了规则和片段，却照页面骨架和自己写的外层拼页面，关联全部丢失；加上统一加属性和自检报错后，同类需求生成的页面 7 处组件都保留了关联，自检 0 错误。
