/* fetch-subscribe.js —— 设计系统网站取「订阅的 Pixso 组件库」相关数据的唯一入口。
 *
 * 【内网替换点】内网用自己的 fetch-subscribe.js（整合了多个请求）整个替换这个文件即可：
 *   - 不需要重新生成设计系统网站、不改工具包版本号：网站每次打开组件库弹窗时按地址 <后台地址>/fetch-subscribe.js 现取这个文件
 *     （浏览器直接打开、门户里的设计系统页、Octo 本机编辑页都从后台同一个地址取，本机编辑页经本机预览服务转给后台）。
 *   - 部署：把文件放到 $BASE_DIR/conf/fetch-subscribe.js，重跑 docker-deploy/2-start-server.sh（见 deploy.env.example 里的说明）；
 *     或在后台配置 ds-server.json 写 "fetchSubscribeFile": "<文件路径>"，或环境变量 DS_FETCH_SUBSCRIBE。都没配时用这个默认文件（本地演示数据）。
 *
 * 【接口约定】ES module（浏览器里 import() 加载，可以再 import 别的同源模块）。所有函数都可以是 async。
 *   ctx（网站传进来的工具，可用可不用）：
 *     ctx.relayFetch(url, as?)  经外层页面（门户 / Octo 编辑页）中继发请求，带上外层页面的登录信息；url 是网关相对地址（如 /main/…）。
 *                              as 不填返回响应文本，"dataurl" 返回图片的 data: 地址。请求失败时 reject（Error.message 会显示给用户）。
 *     ctx.host                 外层页面的 { origin, host }（拿不到时为 null），用于按环境选域名。
 *
 *   必须导出：
 *   1) fetchSubscribedLibraries(ctx) → { fetchedAt?: ISO 时间, tree: 节点[] }
 *      节点有 children = 分组（只展示、不能选）；没有 children = 组件库（叶子，可选）。层级深度不固定。
 *      第一层分组 = 弹窗左栏的「领域」；第一层直接是库的归到「其他」。
 *      组件库字段：fileKey（必填，取组件明细的入参）、name（显示名，必填）、id、version、componentCount、icon、
 *                 libraryName（库名，选中后存进关联数据的 library；不填用 name）
 *   2) fetchLibraryComponents(fileKey, ctx) → 组件明细，以下三种形式都可以：
 *      - 网关原样的响应文本（JSON 字符串，content 字段可以是再套一层的 JSON 字符串）
 *      - 解析后的对象 { content: {...} | "<JSON 字符串>" }
 *      - 解包后的 { file_key, components: { <guid>: { name, node_id, component_key, thumbnail_url, min_node_width, min_node_height,
 *                                                      containing_frame: { name, pageName, containingStateGroup?: { nodeId, name } } } } }
 *
 *   可选导出（不导出就用网站自带的默认做法）：
 *   3) pixsoDesignUrl(fileKey, nodeId, ctx) → 打开 Pixso 设计稿的地址（字符串）。默认按外层页面域名映射到对应的 Pixso 地址。
 *   4) thumbnailUrl(thumb, ctx) → 缩略图地址（字符串）。默认 http(s) 地址原样用，相对地址拼成 <外层页面 origin>/api/<thumb>。
 *
 *   出错约定：取不到时抛 Error（或返回 rejected Promise），message 写给用户看的原因，网站会显示「读取组件库失败：<message>」并给「重试」。
 *
 * 本文件是本地演示版：库树是写死的快照（fileKey 对应 admin-console/scripts/mock-pixso-library.json 的组件明细），
 * 组件明细经外层页面中继请求网关 /main/rest.root/workspace/pixsoFile/library?fileKey=…（本地由组件库接口替身提供）。
 */

const DEMO_TREE = [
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
];

export async function fetchSubscribedLibraries(ctx) {
  return { fetchedAt: "2026-12-16T10:00:00+08:00", tree: DEMO_TREE }
}

const LIB_DETAIL = "/main/rest.root/workspace/pixsoFile/library"
export async function fetchLibraryComponents(fileKey, ctx) {
  if (!ctx || typeof ctx.relayFetch !== "function") throw new Error("网站没有提供请求中继，取不到组件明细")
  return ctx.relayFetch(`${LIB_DETAIL}?fileKey=${encodeURIComponent(fileKey)}`)
}
