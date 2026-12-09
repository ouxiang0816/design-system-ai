# ICT领域PC端设计规范

ICT 基础设施通用 UI 规范 3.1.1，是 H Design 主规范之下的子规范扩展，面向企业级 PC 页面：数据表格管理页、指标看板与图表分析页、运维监控与告警处理页、详情 / 报告阅读页、配置表单与规则管理页、企业后台导航与工作台。默认画布 1920 × 1080，桌面端是主要适配范围。不用于营销官网、活动页、游戏界面和消费 App。

## 设计原则

- **清晰先于表现**：页面目的应在 3 秒内被理解，区分主要信息、次要信息、状态和操作。
- **有用、可信、克制**：每个视觉决策都要帮助用户理解、判断或完成任务；通过秩序、比例、对齐、留白和细节体现品质。
- **统一**：跨页面、跨设备、跨场景应像同一个系统；同类组件的结构、对齐、间距、状态表达保持一致。
- **只用 Token**：颜色、间距、字体、圆角、阴影都引用 design token 或组件 props，消费端不硬编码 Hex / RGB / rgba，也不用 `p-[...]` 这类任意值。
- **不只靠颜色表达含义**：重要状态同时配合文字、图标、形状或位置。

## 设计理念

- **色彩**：品牌蓝 `primary` 用于主操作、选中导航、焦点态和关键链接；大面积区域使用中性表面。语义色分 `error`、`success`、`warning`、`critical`、`info`，软状态背景用对应的 `*-container`，文字用配套的 `on-*` Token。
- **层级**：Level 0 画布用 `surface-container-lowest`，无阴影；Level 1 活跃容器（卡片、表格、导航、抽屉）用 `surface-container-highest` 搭配 `shadow-sm` 或 `shadow-card`；Level 2 内部区域用 `surface-variant`。有阴影的浮层不再叠加结构性边框，卡片和 Alert 不用彩色左边条。
- **边框**：`border-base` 只用于输入框等扁平、无海拔的外壳；列表、表格、卡片内部的分割线用 `border-divider`。
- **间距**：`inline`（8px）用于图标与文字，`stack`（12px）用于表单字段和列表项，`gutter`（16px）用于工具区和按钮组，`inset`（24px）用于卡片、抽屉、对话框内边距，`section`（16px）用于模块之间，`page`（32px）用于页面外边距。
- **字体**：中文主字体 HarmonyOS Sans SC；正文和表格用 Regular，标题、激活导航、关键指标用 Medium，少用 Bold；卡片标题用 `text-lg`，表格内容用 `text-md`；字距保持 0。
- **圆角**：小型控件 `rounded-sm`（2px），按钮、输入框等操作控件 `rounded-action`（4px），卡片、对话框等容器 `rounded-container` / `rounded-overlay`（8px）；圆角匹配组件尺寸，不统一改成大圆角。
- **阴影**：用于表达海拔，不是装饰。卡片 `shadow-card`，浮层 `shadow-popover`，对话框 `shadow-modal`。
- **桌面密度**：以 1920px 为基准（1rem = 16px），通过 REM 基准值随桌面宽度缩放（12 / 14 / 16 / 20px）。

## Do / Don't

### Do

- 背景 Token 搭配对应的 `on-*` 文本 Token。
- 表格放在 `surface-container-highest` 容器里，行内文字操作用 `types=link` 按钮。
- 每个操作区域最多一个 `filled + primary` 按钮，破坏性操作用 `danger` 并配合确认。
- 图标只用于导航锚点、工具操作、状态反馈和类别识别，图标按钮要有 tooltip 或 aria 名称。

### Don't

- 不在页面、组件实例中硬编码色值或任意尺寸。
- 不在表格外使用 `size=sm` 的按钮，不在 Table 内放 Badge。
- 不用营销页式构图、强光效、高饱和渐变、赛博感和重玻璃拟态。
- 不把组件当装饰元素，不为局部场景发明新的组件样式。
