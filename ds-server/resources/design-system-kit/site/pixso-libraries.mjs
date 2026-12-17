/* 订阅的 Pixso 组件库列表（组件库接入方案 1.1）：设计系统网站编辑组件时「从组件库选择」用它列出可选的库。
 *
 * 现在是写死的快照（本地演示数据：多个领域、子分组、同名不同版本的库；fileKey 对应 admin-console/scripts/mock-pixso-library.json 里的组件明细），直接返回。
 * 【内网对接替换点】正式环境替换这个文件：把函数体换成真实请求，函数名、签名和返回结构不变。
 * 替换后设计系统网站会自动重新生成（这个文件参与网站外壳的版本计算）。
 *
 * 用到它的地方：编辑组件「从组件库选择」、组件区块「关联设计组件」（选库自动匹配）。
 *   关联设计组件的左栏「领域」= 树的第一层分组；右栏是该领域下的库，更深的分组可展开 / 收起；第一层直接是库的归到「其他」。
 *
 * 返回结构：
 *   { fetchedAt: ISO 时间, tree: [节点…] }
 *   节点有 children = 分组节点，只展示、不能选；没有 children = 库（叶子），可选。层级深度不固定。
 *   库的字段：id、name（显示名）、version、componentCount、icon（图标 key）、
 *            fileKey（取组件明细的入参）、libraryName（库名，选中后存进关联的 library）
 */
export async function fetchSubscribedLibraries() {
  return {
    fetchedAt: "2026-12-16T10:00:00+08:00",
    tree: [
      { name: "ICT基础设施", children: [
        { name: "ICT领域组件库", children: [
          { name: "ICT UI_v3.1.1", children: [
            { id: "ict-ui-l4", name: "ICT UI_v3.1.1_智慧运维L4体验设计组件库", version: "3.1.1", componentCount: 19, icon: "ict", fileKey: "8mM_mVuB2jY7d4T0oqFCTg", libraryName: "ICT UI_v3.1.1" },
          ] },
          { name: "ICT UI_v3.0.0", children: [
            { id: "ict-ui-l4-300", name: "ICT UI_v3.0.0_智慧运维L4体验设计组件库", version: "3.0.0", componentCount: 3, icon: "ict", fileKey: "ICTv300oldLibKey0000001", libraryName: "ICT UI_v3.0.0" },
          ] },
        ] },
        { id: "ict-dc", name: "数据中心能源组件库", version: "1.4.0", componentCount: 3, icon: "dc", fileKey: "ICTdcLibKey00000000001", libraryName: "数据中心能源组件库" },
      ] },
      { name: "终端", children: [
        { name: "手机", children: [
          { id: "hmos-500", name: "HarmonyOS 设计组件库", version: "5.0.0", componentCount: 6, icon: "hm", fileKey: "HMOS500LibKey000000001", libraryName: "HarmonyOS 设计组件库" },
          { id: "hmos-410", name: "HarmonyOS 设计组件库", version: "4.1.0", componentCount: 3, icon: "hm", fileKey: "HMOS410LibKey000000001", libraryName: "HarmonyOS 设计组件库" },
        ] },
        { name: "穿戴", children: [
          { id: "wear", name: "Wear 手表组件库", version: "2.0.0", componentCount: 2, icon: "wr", fileKey: "WEARLibKey000000000001", libraryName: "Wear 手表组件库" },
        ] },
      ] },
      { name: "华为云", children: [
        { id: "hwc-devui", name: "华为云 DevUI 组件库", version: "2.3.0", componentCount: 8, icon: "dev", fileKey: "HWCDevUILibKey00000001", libraryName: "华为云 DevUI 组件库" },
        { id: "hwc-console", name: "华为云控制台框架组件库", version: "1.0.2", componentCount: 3, icon: "hwc", fileKey: "HWCConsoleLibKey000001", libraryName: "华为云控制台框架组件库" },
      ] },
      { name: "BP&IT", children: [
        { id: "bpit", name: "BP&IT 企业应用组件库", version: "3.2.0", componentCount: 4, icon: "bp", fileKey: "BPITLibKey000000000001", libraryName: "BP&IT 企业应用组件库" },
      ] },
      { name: "数字能源", children: [
        { id: "de-fusion", name: "FusionSolar 数字能源组件库", version: "1.1.0", componentCount: 3, icon: "de", fileKey: "DEFusionLibKey00000001", libraryName: "FusionSolar 数字能源组件库" },
      ] },
      { name: "半导体", children: [
        { id: "hisi", name: "芯片工具组件库", version: "0.9.0", componentCount: 2, icon: "chip", fileKey: "HiSiLibKey000000000001", libraryName: "芯片工具组件库" },
      ] },
      { name: "GTS", children: [
        { id: "gts", name: "GTS 交付组件库", version: "2.0.1", componentCount: 3, icon: "gts", fileKey: "GTSLibKey0000000000001", libraryName: "GTS 交付组件库" },
      ] },
      { name: "H Design", children: [
        { id: "hd-base", name: "H Design 基础组件库", version: "1.2.0", componentCount: 5, icon: "hd", fileKey: "HDBaseLibKey0000000001", libraryName: "H Design 基础组件库" },
        { name: "业务组件", children: [
          { id: "hd-biz", name: "H Design 业务组件库", version: "1.0.0", componentCount: 2, icon: "hd", fileKey: "HDBizLibKey00000000001", libraryName: "H Design 业务组件库" },
        ] },
      ] },
    ],
  }
}
