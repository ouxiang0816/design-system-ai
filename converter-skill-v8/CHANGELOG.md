# 变更记录

## 2026-12-21：预览页的「禁止整页滚动」不进基础样式

- 导出导入包（`export-v6`）时，预览样式里写在 `html` / `body` / `:root` 上的 `overflow:hidden`（或 `clip`）不再收进 `styles/base.json`：它只是预览页用的，进了基础样式会让 Octo 生成的真实页面超出一屏就滚不动（GTS 告警管理页实测）。去掉了哪些写进迁移报告的 `scrollLocksDropped`。
- 只改了 `scripts/kit/ds-kit.mjs` 里迁移的这一段，工具包其余部分不变；网站预览框本来就自己处理滚动，组件预览不受影响。
- 预览画廊按格拆开：没有按类型拆出 renders 的组件，预览里并列的 `pv-item` 每格作为一种类型（`cap` 是类型名），`pv-gallery` / `pv-item` 外壳和格标题不再进片段（之前 GTS 有 11 个组件的片段带着「基础对话框 · 遮罩 · shadow-6」这类说明文字）。报告里记「拆开预览画廊」「去掉预览外壳」。
- 新增报告项「片段和骨架不是同一套写法」：基础样式里已有 `.<组件id>` 规则、页面骨架也在用，预览片段却一处没用（如表格用 div 栅格另画了一套）。只报告，不替模型改；预览怎么写见 `references/组件与预览.md` 第 5、6 条。

## 2026-12-09：配合解耦方案 v3

- 转化流程和产出（导入包 .dsimport）不变，管理台照常导入。
- `scripts/kit` 已同步到最新工具包（Skill 名按 id 生成 `design-system-<id>`、发布时打 Skill zip、SKILL.md 不再依赖插件注入）。
- `_trace/agent.json` 的 `dirName` 不再决定 Octo Skill 名；`references/Agent版.md` 相应更新。

## 2026-12-07：v8 并入正本

- 正本是 `01_内网迁移包（主线）/work/converter-skill-v8`（原 `converter-skill-v7` 文件夹改名）。`02_转化skill/规范转化skill-v8` 是 12-03 的快照，已移到 `99_归档/转化skill旧版本/`。
- 文档（SKILL.md、`references/阶段细节.md`、本文件）和 `scripts/run_checks.py` 取自 v8；`scripts/kit/` 是正本里最新的工具包 0.4.2，比 12-03 快照多了：
  - 网站 Pattern 预览页在 iframe 里按 iframe 宽度显示，并上报设计宽度和内容高度（只影响网站预览）；
  - 给 Agent 的生成规则：有骨架时复制骨架后一次 edit 写内容区、自检只跑检查脚本不用浏览器截图、重复数据写 5–8 条（只影响发布时生成的 Agent 包）。
- 转化脚本、导入包格式不变。

## v8 相对 v7

- 基线：`01_内网迁移包（主线）/work/converter-skill-v7`（2026-12-03 16:55 的快照，含当天的 Pattern 骨架、尺寸保留原值、预览外框、覆盖关系等规则和新版工具包）。
- 只精简文档、加一键脚本，**公共脚本、工具包与基线完全相同**，导入包（`<id>.dsimport`）与基线一致。
- SKILL.md 只留主线：每阶段做什么、跑什么、什么算通过；各阶段的原理和细则原文移到 `references/阶段细节.md`，版本说明移到本文件。
- 新增 `scripts/run_checks.py`：阶段 5–7 的 8 条命令按原顺序一键运行，最后汇总「必须为 0」的项和没做的浏览器检查。
- 导入包 manifest 里的转化 Skill 版本仍是工具包默认的 7.0.0（工具包未改，保证导入包与 v7 一致）。

v7 相对 v6 的变化（设计系统独立成模块后）：
- **阶段 8 改为「导出导入包」**：产出 `<id>.dsimport/`（`manifest.json` + `source/` 标准格式来源 + `导入报告.md` + `trace/`），交给设计系统管理后台导入；**不再导出 Agent 版包**，Agent 包由 Octo 在发布时用同一个工具包构建。
- 新增 `scripts/kit/`：设计系统工具包 octo-ds-kit 的单文件版（`ds-kit.mjs`，只需要 Node 20+），和后台、Octo 用的是同一份校验器、渲染器、构建器。
- 删除 `scripts/agent/`（v5–v6 的 s9 导出脚本）。阶段 0–7 与 v6 完全相同；阶段 8 的第 1、2 步（写 `_trace/agent.json`、`_agent/`）也照旧，它们是导入包的输入。


v6 相对 v5 的变化（来自第三期 alpha 端到端验证）：
- 网站多了「管理模式」：被 Octo「设计系统」页嵌入（地址带 `#token=`）时显示详情头部、组件表的「设计组件」列、编辑组件弹窗和发布入口，读写都走 Octo 本机服务；单独打开网站时行为和 v5 完全一样。新增 `scripts/site/manage.css`，`s7_site.py` 会一并打进 index.html。
- 导出 Agent 版时读取 `data/pixso/mappings.json`（管理员在 Octo 里关联的 Pixso 设计组件）：已关联组件的「识别类」所在元素（片段、页面骨架、示例、其他组件里的同类组件）统一加 `data-ds-component`、`data-pixso-*` 属性，包里写 `mappings.json`（含识别类），SKILL.md 多一条必须保留关联的规则；`check.mjs` 会对「用了已关联组件的类却没有关联属性」报错。没有 mappings.json 时导出结果与 v5 一致（只有 check.mjs 多了这段不生效的检查）。
- 细节见 `references/Agent版.md`「Pixso 设计组件关联」和项目 `02_规范文档/12-第三期alpha端到端验证.md`。

v5 相对 v4 的变化：新增最后一个阶段「阶段 8：导出 Agent 版」（默认做，用户说只要预览网站时跳过），把 data/ 导出成可直接装进 Octo 的设计系统包；预览网站整体放到包外的 `<领域>-预览站/`。阶段 0–7 与 v4 完全相同。新增脚本在 `scripts/agent/`，说明见 `references/Agent版.md`。

v4 相对 v3 的变化：每个组件只有一个预览 html（预览 + 变体 / 状态切换条都在里面，网站单元格直接加载它），token.css / preview.css 在打包时按需内联进预览 html（新增 `scripts/s5b_pack.js`，见阶段 3c）。
