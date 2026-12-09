# 数字能源设计系统 · 设计手册

能源行业设计规范 1.0（源包 `energy-design-system`），面向能源行业 PC 桌面 B2B 产品：电站 / 充电站运营、设备管理、告警、财务等。1920 设计画布，不做平板和移动端；仅浅色、中文交付。规范以 React 组件库的形式提供（22 个组件、4 个区块、2 个典型页面）；原型阶段用本包的 `energy.css` + 片段，样式就是源组件库编译出来的样式。

标注 *（推断）* 的内容是源规范没写明、由模型按规范上下文补充的，可被设计师修订。

## 气质

- 数据密集、克制：浅灰页面底 `--dpdesign-bg-page-secondary` 上放白色圆角面板，蓝色只用于交互、选中和焦点。
- 每个页面都是同一个壳层：顶部导航（48）+ 侧边导航（收起 64 / 展开 240）+ 内容列（四周内距 24）。
- 数据面板 = 表格区：筛选 → 表格 → 分页，表格不裸放。
- 只用设计已定义的组合，没有定义的记为缺口，不自行补齐。

## 颜色角色

| 角色 | Token | 说明 |
| --- | --- | --- |
| 页面底色 | `--dpdesign-bg-page-secondary` | 浅灰整页背景（壳层内容列） |
| 面板、卡片、表格区 | `--dpdesign-bg-container` | 白色容器 |
| 顶部导航、下拉面板 | `--dpdesign-bg-container-2` | 下拉配 `--dpdesign-shadow-s` |
| 弹窗 / 遮罩 | `--dpdesign-bg-modal` / `--dpdesign-mask` | |
| 表头底色 | `--dpdesign-bg-table` | 表格表头行 |
| 强调（交互） | `--dpdesign-color-accent` / `-hover` / `-click` / `-disable` | 链接、选中文字、焦点描边 |
| 强调底色 | `--dpdesign-bg-accent1-regular` / `-hover` / `-click` / `-disable` | 主按钮、选中菜单项、当前页码；上面的文字用 `--dpdesign-color-primary-inverse` |
| 浅强调底 | `--dpdesign-bg-accent2-*` | 浅蓝底的选中、标签 |
| 控件底色 | `--dpdesign-bg-white-*`（输入框、次要按钮）、`--dpdesign-bg-gray-*`（灰底控件、标签）、`--dpdesign-bg-transparent-*`（文字按钮、图标按钮） | 每组都有 regular / hover / click / disable |
| 文字与图标 | `--dpdesign-color-primary` / `-secondary` / `-tertiary` / `-fourth` | 一级正文 / 二级说明 / 三级占位 / 四级禁用、描边 |
| 分割线、描边 | `--dpdesign-divider` | 表格行线、面板分隔、控件描边 |
| 语义色（前景） | `--dpdesign-semantic-urgent` 错误/紧急、`-warning` 警告/危急、`-secondary` 次要警告、`-tips` 提示、`-success` 积极/成功、`-neutral` 中性 | 状态圆点、告警数字 |
| 语义色（浅底） | `--dpdesign-bg-semantic-*` | 状态标签浅底 |
| 告警按钮 / 错误描边 | `--dpdesign-bg-danger-regular` / `-hover` / `-click` | 危险按钮、输入框错误态描边 |
| 分类色 | `--dpdesign-red-50` … `--dpdesign-mint-50` | 图表系列、分类标记；不用于控件 *（推断）* |

规则：

- 告警等级在样例里对应：紧急 `semantic-urgent`、重要 `semantic-warning`、次要 `semantic-secondary`、提示 `semantic-tips` *（据「电站概览」样例）*。
- 状态同时用文字表达，不只靠颜色（样例的状态列是“圆点 + 文字”）。
- 分类色、语义色不能取代强调蓝做交互高亮 *（推断）*。

## 字号层级

源规范文字样式 17 级，分 number（数字）、medium（中粗 700）、regular（常规 400）三组；每级在 CSS 里拆成 `--dpdesign-text-<级>-font-family / -font-size / -font-weight / -line-height / -letter-spacing` 五个变量，要一起用。

| 用途 | 样式 | 字号 / 行高 |
| --- | --- | --- |
| 正文、表格、表单、按钮（最常用） | `regular-6` | 14 / 22 |
| 辅助文字、小号控件、标签 | `regular-7` | 12 / 18 |
| 表头、卡片标题、描述列表标签 | `medium-6` | 14 / 22 |
| 页面标题 | `medium-4` | 20 / 30 |
| 指标数字（卡片大数） | `number-1` / `number-2` | 32 / 48、24 / 36 *（推断：样例指标卡用的是 number 组）* |

字体只有一套：`"Microsoft YaHei", "PingFang SC", "HarmonyOS Sans SC", …`（各级 `-font-family` 变量值相同）。

## 尺寸、间距与布局

- 源规范没有单独的「间距」章节，间距、内边距、尺寸统一用「通用尺寸」`--dpdesign-size-*`（4px 一档：`size-1` 4、`size-2` 8、`size-3` 12、`size-4` 16、`size-5` 20、`size-6` 24 …）。控件高度：`size-mini` 24 / `size-regular` 32 / `size-large` 40。
- 壳层几何（模块常量，不要改）：顶部导航高 48；侧边导航展开 240 / 收起 64，菜单行高 40；内容列四周内距 24。
- 区块之间 16：指标卡行的行距、指标卡与表格区之间、表格区内筛选 / 表格 / 分页之间 *（据样例与「表格区」规格）*。
- 面板（卡片、表格区）：圆角 `--dpdesign-radius-l` 12，内边距上下 20、左右 24。
- 指标卡高度由页面决定：128 单数据小卡 / 200 多数据中卡 / 376 复杂图表大卡；一行最多 4 张，按卡片数平分宽度。
- 宽表格靠横向滚动兜底，不让整页横向滚动；150% 缩放下组件随容器收缩。
- 1920 是设计画布，不是最小宽度；页面高度由内容决定。

## 圆角、描边与阴影

- `--dpdesign-radius-m` 8：输入框、按钮、下拉、菜单行（选中 / 悬停）。
- `--dpdesign-radius-l` 12：卡片、表格区、描述列表、下拉菜单面板。
- `--dpdesign-radius-xs` 4：小按钮、页码、下拉菜单行；`--dpdesign-radius-xxs` 2：多选框方框；`--dpdesign-radius-circle`：头像、开关、状态圆点。
- 描边宽 `--dpdesign-border-s` 1px，颜色 `--dpdesign-divider` 或 `--dpdesign-color-fourth`（控件默认描边）。
- 阴影 3 档：`--dpdesign-shadow-s` 下拉 / 选择器面板；`--dpdesign-shadow-m` 弹窗等更高层级 *（推断）*；`--dpdesign-shadow-xs` 向左投影 *（推断：固定列 / 侧边浮层）*。普通面板不加阴影。

## 内容状态 *（推断）*

源规范没有单独的内容状态章节，下面按通用 B2B 惯例补写，文案可被设计师修订：

| 情况 | 文案 | 操作 |
| --- | --- | --- |
| 成功但零条 | 暂无数据 | 保留表头、筛选和分页位置 |
| 筛选无结果 | 未找到符合条件的结果 | 保留条件，给“重置”（表格区筛选里已有重置按钮） |
| 请求失败 | 加载失败，请重试 | 给“重试”，错误文字用 `--dpdesign-semantic-urgent` |
| 加载中 | 按钮用「加载中」片段；表格区保留结构 | |

空态放在表格区内，说明文字用 `--dpdesign-color-secondary`。

## 数据格式

- 数字用 `zh-CN` 千分位，带单位（kW、kWh、元）；日期统一 `YYYY-MM-DD`。
- 长文本单元格截断加省略号（样例的地址列）。

## Do / Don't

**Do**

- 壳层只用一个应用外壳（骨架里现成的），菜单选中规则：有二级菜单时选中态落在二级项上（蓝底白字），一级项只蓝字；只有一级菜单时一级项蓝底白字；只有一级菜单有图标。
- 数据面板放进表格区；表格写 `<caption>`（可视隐藏），供读屏使用。
- 设计画了但组件包没有的图标按钮，用占位 `data-slot="page-pending"` 标出。
- 只用颜色过渡做交互反馈，尊重 `prefers-reduced-motion`。

**Don't**

- 不要拆开顶部导航 / 侧边导航自己拼壳层。
- 不要裸放表格。
- 不要手画 `<svg>` 图标。
- 不要新写或拼接 Tailwind 类名；只用片段里的整串类名。
- 不要补设计没有定义的变体组合，不要写死颜色和像素字号。

## 文件

| 要做什么 | 看哪里 |
| --- | --- |
| 生成页面的步骤和禁止事项 | `SKILL.md` |
| 选页面骨架、区块 | `patterns/index.md` |
| 选组件、复制片段 | `components/index.md` → `components/<英文名>/README.md`、`snippets.html` |
| 查 Token | `tokens/tokens.md`（变量定义在 `tokens/tokens.css`） |
| 自检 | `node scripts/check.mjs <页面.html>` |
