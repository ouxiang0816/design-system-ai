/* fetch-subscribe.js —— 组件库接入方案 1.1「组件库列表」：ESM 模块导出的 fetchSubscribedLibraries()（不是 HTTP 接口）。
 *
 * 【内网替换点】内网用自己的 fetch-subscribe.js（整合了多个请求）整个替换这个文件即可：
 *   - 不需要重新生成设计系统网站、不改工具包版本号：网站每次打开组件库弹窗时按地址 <后台地址>/fetch-subscribe.js 现取这个文件
 *     （浏览器直接打开、门户里的设计系统页、Octo 本机编辑页都从后台同一个地址取，本机编辑页经本机预览服务转给后台）。
 *   - 部署：把文件放到 $BASE_DIR/conf/fetch-subscribe.js，第一次放时重跑 docker-deploy/2-start-server.sh（见 deploy.env.example）；
 *     或在后台配置 ds-server.json 写 "fetchSubscribeFile": "<文件路径>"，或环境变量 DS_FETCH_SUBSCRIBE。都没配时用这个默认文件（本地演示数据）。
 *
 * 【接口约定】ES module，浏览器里 import() 加载（可以再 import 同一地址下的其它模块）。
 *   export async function fetchSubscribedLibraries(ctx) → { fetchedAt?: ISO 时间, tree: 节点[] }
 *     有 fileKey 的节点 = 组件库（叶子，可选；带 children 也算库，children 不展开）；没有 fileKey 的节点 = 分组（只展示、不能选），
 *     网站递归它的 children 找库，一个库都不含的分组不显示。层级深度不固定。
 *     第一层分组 = 弹窗左栏的「领域」；第一层直接是库的归到「其他」。
 *     组件库字段：fileKey（必填，取组件明细的入参）、name（显示名，必填）、id、version、componentCount、icon、
 *                libraryName（库名，选中后存进关联数据的 library；不填用 name）
 *     出错时抛 Error（或返回 rejected Promise），message 写给用户看的原因，网站显示「读取组件库列表失败：<message>」。
 *
 *   ctx（网站传入；不用可以不理，无参写法照样能用）：
 *     ctx.portalOrigin  门户域名，如 "https://octo-beta.hdesign.huawei.com"（Octo 本机编辑页也是门户的正式域名，不是 127.0.0.1）
 *     ctx.portalHost    门户主机名，如 "octo-beta.hdesign.huawei.com"
 *     ctx.fetch(url, init?)  用法同浏览器 fetch，返回 Response（res.ok / res.status / res.headers.get() / await res.json() / await res.text()）。
 *         请求由门户代发：门户和网关同域，自动带 uiplusToken 请求头和 cookie，脚本拿不到也不用管登录信息；
 *         url 写门户域名下的路径（"/main/…"）或门户域名的完整地址，不能请求别的域名；
 *         init 支持 method（GET / POST）、headers（普通请求头；Cookie、uiplusToken 由门户加，传了会被丢掉）、
 *         body（字符串；普通对象会转成 JSON 并加 content-type: application/json）。
 *         地址要在门户的放行名单里：部署时在 deploy.env 配 DS_RELAY_ALLOW_PATHS（逗号分隔的路径前缀），没配的地址会报「不允许的地址」。
 *     （另有 ctx.relayFetch、ctx.host 是旧接口，留着兼容。）
 *   内网原来的写法改两处即可：
 *     export async function fetchSubscribedLibraries(ctx) {
 *       const res = await ctx.fetch("/main/…/xxx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ … }) })
 *       …（原来的 fetch( 换成 ctx.fetch(，其余不变）
 *     }
 *
 *   组件明细不在这个文件里：是 1.2 的 HTTP 接口 GET /main/rest.root/workspace/pixsoFile/library?fileKey={fileKey}，
 *   由统一网关提供，网站经门户代发、带上登录信息（这个地址内置放行，不用配）。
 *
 * 本文件是本地演示版：库树是写死的快照，fileKey 对应 admin-console/scripts/mock-pixso-library.json（本地组件明细接口替身的数据）。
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
      { id: "wear", name: "Wear 手表组件库", version: "2.0.0", componentCount: 2, icon: "wr", fileKey: "WEARLibKey000000000001", libraryName: "Wear 手表组件库", children: [] },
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
  // 联调用：打出网站传来的门户域名（演示版不发请求，直接返回快照）
  if (ctx && typeof console !== "undefined") console.debug("[fetch-subscribe] portalOrigin =", ctx.portalOrigin, "portalHost =", ctx.portalHost)
  return { fetchedAt: "2026-12-16T10:00:00+08:00", tree: DEMO_TREE }
}

