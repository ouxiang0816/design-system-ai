# 设计系统 AI 化

设计系统平台的前后端代码（已与 Octo Agent 剥离）。

| 目录 | 内容 |
| --- | --- |
| `admin-console/` | 前端 monorepo（npm workspaces）：`packages/portal` 设计系统页（部署在 `/ds/`，在 Octo 里以 iframe 内嵌）、`packages/admin` 管理台（部署在 `/admin/`），两个包互不依赖、各自构建，入口都是 `index.html`；共用代码在 `packages/shared` |
| `ds-server/` | 后端：设计系统数据服务，所有接口都在 `/design-system-server/` 前缀下。Octo 和设计系统页走 `…/api/`、`…/ws/`，管理台走 `…/admin-api/`（导入、解析、上架、人员管理、操作记录）。登录校验和权限这一期默认关（`DS_AUTH=on` 打开）。`ds-server/ds-kit/` 是设计系统工具包源码 |
| `converter-skill-v8/` | 转化 Skill：把设计规范转成设计系统导入包（独立能力） |
| `docker-deploy/` | 内网 Docker 部署脚本。`deploy.env.example` 复制为 `deploy.env` 后填写，`deploy.env` 不要提交 |

**内网替换点：组件库列表脚本 `fetch-subscribe.js`**。设计系统网站的组件库列表（组件库接入方案 1.1）是这个 ESM 脚本导出的 `fetchSubscribedLibraries()`（默认版本在 `ds-server/resources/design-system-kit/site/fetch-subscribe.js`，演示数据；文件开头写了接口约定）；组件明细（1.2）是网关接口 `GET /main/rest.root/workspace/pixsoFile/library?fileKey=…`，不在这个脚本里。内网把自己的 `fetch-subscribe.js` 放到部署目录的 `conf/fetch-subscribe.js` 即可，步骤见 `docker-deploy/deploy.env.example`。网站运行时按 `<后台地址>/design-system-server/fetch-subscribe.js` 现取这个文件，替换后不用重新生成网站、不用重启。网站调用时传入 `ctx`：`ctx.portalOrigin` / `ctx.portalHost` 是门户域名，`ctx.fetch(url, init)` 用法同 `fetch`、由门户代发并自动带登录信息（地址前缀要在 `deploy.env` 的 `DS_RELAY_ALLOW_PATHS` 里放行）。

各目录的运行、测试方法见各自的 README。
