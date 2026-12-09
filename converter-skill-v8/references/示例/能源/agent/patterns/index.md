# 数字能源页面骨架与区块

源规范给了两个**页面模式**（总览页、列表管理页，状态都是「待负责人确认」）和四个**区块**。骨架取自源包 Storybook 中对应样例页面的渲染结果（表格只保留 3 行），是整页起点：复制后只改内容区。

## 页面骨架

| 骨架 | 适用 | 文件 |
| --- | --- | --- |
| 总览页 | 一批对象（充电站、充电网络、设备群）的概览、运行状况、告警统计：标题 + 指标卡行 + 带筛选的表格区。侧边导航收起（64） | [overview-page/README.md](overview-page/README.md) |
| 列表管理页 | 先定位到一个实体，再管理它下属的一批记录（单站设备管理、充电枪清单、定价设置）：通栏页头（面包屑 + 标题行 + 页签）+ 表格区。侧边导航展开（240） | [list-page/README.md](list-page/README.md) |

两者的区别：页头是**指标卡行**、没有面包屑和页签 → 总览页；页头是**面包屑 + 标题 + 页签** → 列表管理页。都不像时（如单个实体的详情、表单页），从更接近的骨架起步，内容区用卡片、描述列表、表单组件组合 *（推断）*。

## 区块（在骨架里已经用到；单独拼装时到这里复制）

| 区块 | 中文 | 是什么 | 文件 |
| --- | --- | --- | --- |
| AppShell | 应用外壳 | 顶部导航 + 侧边导航 + 内容列；每页恰好一个 | [blocks/AppShell/README.md](blocks/AppShell/README.md) |
| PageHeader | 页面头部 | 详情页通栏页头：面包屑、标题行、页签 | [blocks/PageHeader/README.md](blocks/PageHeader/README.md) |
| StatCardRow | 指标卡行 | 一行平分给 1–4 张卡片 | [blocks/StatCardRow/README.md](blocks/StatCardRow/README.md) |
| TableSection | 表格区 | 白色面板：标题（可选）、筛选、表格、分页 | [blocks/TableSection/README.md](blocks/TableSection/README.md) |
