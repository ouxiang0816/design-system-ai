# 排版积木

页面的**排列**（几列、横排竖排、对齐、贴底、滚动、浮层位置）用这里的 `lay-` 积木，不要自己写 `display:grid`、`height:100%` 这类排版样式。积木只管排列，颜色、字号、圆角、阴影、边框全部来自设计系统；同一元素上设计系统的样式优先。

**使用顺序**：骨架 → 设计系统自己的组件和布局 → 排版积木 → 都没有时再写 `page-` 私有样式（私有样式同样要过自检的排版检查）。

## 间距：用 `--lay-gap` 指定

积木不带间距，在积木上写 `style="--lay-gap: var(--间距 Token)"`，从下面「本设计系统的间距 Token」里按用途选。不写就是 0。`--lay-gap` 只对写它的那个积木生效，不会传给里面的积木。

## 积木

| 类名 | 作用 |
| --- | --- |
| `lay-stack` | 竖排 |
| `lay-row` | 横排，放不下自动换行 |
| `lay-between` | 两端对齐：左边标签 / 标题，右边数值 / 操作 |
| `lay-grid` + `lay-cols-2` / `-3` / `-4` / `-2-1` / `-1-2` | 栅格，等分或 2:1、1:2；**同一行的格子自动等高，不要再给格子写高度** |
| `lay-grid lay-cols-auto` + `--lay-min` | 按最小宽度自动排列几列，例如 `style="--lay-gap: …; --lay-min: 20rem"` |
| `lay-span-2` / `lay-span-all` | 栅格里的格子跨 2 列 / 整行 |
| `lay-head` > `lay-head-main` + `lay-head-actions` | 页头：左边标题和说明，右边操作 |
| `lay-toolbar` | 工具栏：左边页签 / 标题，右边搜索、筛选、按钮（右边一组用 `lay-row` 包起来） |
| `lay-card` | 卡片内部竖排（加在设计系统的卡片 / 面板上） |
| `lay-fill` / `lay-push` | 在竖排里：撑满剩余空间 / 推到最底部（卡片底部的「查看更多」用 `lay-push`） |
| `lay-item` > 前置 + `lay-item-main` + `lay-item-side` | 列表行：圆点或图标 + 主体 + 右侧附加 |
| `lay-ellipsis` | 单行文字放不下时显示省略号 |
| `lay-scroll-x` | 表格外面包一层：表格太宽时横向滚动，不撑破卡片 |
| `lay-scroll-y` | 抽屉、对话框的内容区：内容多时竖向滚动 |
| `lay-overlay` + `lay-overlay-center` / `-end` / `-top` | 浮层定位：居中对话框 / 右侧抽屉 / 顶部提示。只管位置，遮罩、对话框、抽屉用设计系统的组件 |

## 例子

```html
<!-- 页头 -->
<div class="lay-head" style="--lay-gap: var(<间距>)">
  <div class="lay-head-main">标题、说明</div>
  <div class="lay-head-actions" style="--lay-gap: var(<间距>)">按钮…</div>
</div>

<!-- 三张等高卡片，底部链接贴底 -->
<section class="lay-grid lay-cols-3" style="--lay-gap: var(<间距>)">
  <div class="<设计系统的卡片/面板类> lay-card" style="--lay-gap: var(<间距>)">
    <div class="lay-between">卡片标题 … 标签</div>
    <div class="lay-fill">卡片内容</div>
    <a class="lay-push">查看更多</a>
  </div>
  …
</section>

<!-- 键值：栅格 + 竖排 -->
<div class="lay-grid lay-cols-2" style="--lay-gap: var(<间距>)">
  <div class="lay-stack"><span>字段</span><span>值</span></div>
</div>

<!-- 表格区块 -->
<div class="lay-toolbar" style="--lay-gap: var(<间距>)">页签 <div class="lay-row" style="--lay-gap: var(<间距>)">搜索 筛选 按钮</div></div>
<div class="lay-scroll-x"><table>…</table></div>
<div class="lay-between">共 N 条 … 分页</div>

<!-- 右侧抽屉（hidden 控制显示） -->
<div class="lay-overlay lay-overlay-end" hidden>
  <div class="<设计系统的抽屉类>"><div>标题</div><div class="lay-scroll-y">内容</div><div>底部按钮</div></div>
</div>
```

## 本设计系统的间距 Token

__SPACING__
