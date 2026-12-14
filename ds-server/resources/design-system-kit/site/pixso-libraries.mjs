/* 订阅的 Pixso 组件库列表（组件库接入方案 1.1）：设计系统网站编辑组件时「从组件库选择」用它列出可选的库。
 *
 * 现在是写死的快照，直接返回。正式环境替换这个文件：把函数体换成真实请求，函数名、签名和返回结构不变。
 * 替换后设计系统网站会自动重新生成（这个文件参与网站外壳的版本计算）。
 *
 * 返回结构：
 *   { fetchedAt: ISO 时间, tree: [节点…] }
 *   节点有 children = 分组节点，只展示、不能选；没有 children = 库（叶子），可选。层级深度不固定。
 *   库的字段：id、name（显示名）、version、componentCount、icon（图标 key）、
 *            fileKey（取组件明细的入参）、libraryName（库名，选中后存进关联的 library）
 */
export async function fetchSubscribedLibraries() {
  return {
    fetchedAt: "2026-11-20T10:00:00+08:00",
    tree: [
      { name: "ICT基础设施", children: [
        { name: "ICT领域组件库", children: [
          { name: "ICT UI_v3.1.1", children: [
            {
              id: "ict-ui-l4",
              name: "ICT UI_v3.1.1_智慧运维L4体验设计组件库",
              version: "3.1.1",
              componentCount: 10,
              icon: "ict",
              fileKey: "8mM_mVuB2jY7d4T0oqFCTg",
              libraryName: "ICT UI_v3.1.1",
            },
          ] },
        ] },
      ] },
    ],
  }
}
