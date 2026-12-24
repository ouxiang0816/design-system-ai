# 设计系统网页：管理台 + 设计系统页

> **前端 monorepo（12-10）**：两个网页拆成互不依赖的两个包，各自构建，入口都是 `index.html`；共用代码放在 `packages/shared`。
>
> | 包 | 内容 | 构建产物 | 部署位置 |
> | --- | --- | --- | --- |
> | `packages/admin`（`@ds-web/admin`） | **管理台**：导入、上架管理、人员管理、操作记录 | `packages/admin/dist/index.html` | `/designAssets/designSystemAdmin/` |
> | `packages/portal`（`@ds-web/portal`） | **设计系统页**：卡片列表 + 设计系统网站；在 Octo 里以 iframe 嵌入，和宿主用 postMessage 通信（`src/host.ts`） | `packages/portal/dist/index.html` | `/designAssets/designSystem/` |
> | `packages/shared`（`@ds-web/shared`） | 两边共用的身份读取（`auth`）、头像（`avatar`），只有源码，不单独构建 | — | — |
>
> - 后端：两个网页调同一个 ds-server，接口都在 **`/design-system-server/`** 前缀下（内网域名下挂了很多服务，避免重名）：
>   管理台 `/design-system-server/admin-api/*`，设计系统页 `/design-system-server/api/*`、`/design-system-server/ws/*`。
> - 登录校验和权限：**这一期不开**。管理台的登录守卫、退出登录按钮默认关（构建时 `VITE_AUTH=true` 才打开）；后端权限判断默认关
>   （配置 `"auth": true` 或环境变量 `DS_AUTH=on` 才打开）。逻辑都保留，没登录的请求后端记为 `anonymous`。
> - 身份（按《设计系统接入统一登录门户方案》）：只从 `localStorage.userInfo` 读；有身份时每个请求的查询串带 `account`（工号）、`name`（姓名）。
>   设计系统页在 Octo 里嵌入时，宿主把 `userInfo` 通过 postMessage 给本页，本页写进自己的 localStorage 后照常读。
>   本机联调：`npm run dev:admin`、`npm run serve:dist` 自带假登录页 `/signIn/index.html`（`scripts/mock-signin.html`）。
> - 头像：按工号直接拼 `https://w3.huawei.com/w3lab/rest/yellowpage/face/{工号去掉第一个字符}/120` 作为 `<img src>`，加载失败换默认头像（只换一次）。
>
> 常用命令（在本目录）：
>
> ```bash
> npm install              # 一次装好三个包的依赖（npm workspaces）
> npm run dev:admin        # 管理台本机开发（工具包服务 + Vite，http://127.0.0.1:5181）
> npm run dev:portal       # 设计系统页本机开发（Vite，http://127.0.0.1:5183，接口转发到 DS_SERVER_URL，默认 http://127.0.0.1:4390）
> npm run build            # 两个都构建；也可以 build:admin / build:portal 单独构建
> npm run typecheck && npm run lint && npm test
> ```
>
> 下面是管理台原来的说明（W13）。

# 设计系统管理后台（本地版，W13）

负责**导入**设计系统、**上架管理**（封面、名称、作者、介绍、启用 / 停用、默认、每个设计系统的管理员）、**人员管理**（姓名 + 工号的名单，指定管理员时从这里选）和**操作记录**。
设计系统的内容（Token、组件、规范）在 Octo 的设计系统页编辑和发布，这里不改。

React + TypeScript + Tailwind + Vite。数据都来自工具包服务（`ds-server/ds-kit`，admin 角色），和 Octo 共用同一个设计系统仓库。

## 运行

```bash
npm install
npm run dev:admin    # 起工具包服务（admin 角色）+ Vite，打开 http://127.0.0.1:5181
```

环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `DS_STORE` | `admin-console/packages/admin/.ds-store` | 设计系统仓库目录。可指向 Octo 本机用的那一个，或一份拷贝 |
| `DS_KIT` | `ds-server/ds-kit/dist/ds-kit.mjs` | 工具包命令行；改了工具包后先在工具包里 `bun run bundle` |
| `DS_PORT` | `4381` | 工具包服务端口（只监听本机） |

工具包服务的令牌由 `scripts/dev.mjs` 每次随机生成，只交给 Vite 代理；浏览器拿不到令牌，图片和预览也走代理。

## 页面

| 页面 | 内容 |
| --- | --- |
| 设计系统管理 `#/systems` | 默认列表，可切换成封面卡片（选择记在浏览器里）：状态（已发布 / 未发布 / 已停用）、当前版本、作者、最近导入、管理员；「编辑上架信息」「删除」（输入标识确认，文件移到服务器数据目录的 ds-trash/） |
| 设计系统详情 `#/systems/:id` | 上架信息、版本列表、导入历史、当前发布版本的只读预览（组件的全部组合） |
| 导入 `#/import`（设计系统管理右上角「导入设计系统」进入） | 选择 `.dsimport`（zip）→ 检查报告（拒绝原因 / 待修复 / 提醒、统计、来源规范和转化信息）+ 只读预览 → 确认导入；草稿在上次导入后被 Octo 改过时，列出会被覆盖的修改和文件，再确认一次 |
| 人员管理 `#/people` | 姓名 + 工号的名单：新增（输入姓名或工号搜索人员后选中，姓名、工号以搜索结果为准，不能手填）、改姓名、删除（还是某个设计系统的管理员时不能删）；显示每人管理的设计系统、是否平台管理员。头像按工号拼 w3 地址 |
| 操作记录 `#/oplog` | 操作时间、操作人、操作类型、设计系统、编辑详情（点一行展开）；按类型、设计系统、操作人筛选。记录管理台的导入、上架信息、封面、人员变更，以及 Octo 设计系统页的发布、回滚 |

上架信息说明：

- **停用**：Octo 的设计系统列表里不再出现，Make 里的 Agent 包被卸下（内容保留）；重新启用后装回。停用期间发布新版本仍保持停用。
- **管理员**：暂无账号体系，按名字匹配 Octo 的 `ds-kit/permissions.json` 里的 `currentUser`（`superAdmin: false` 时生效）。没有这个文件时当前用户是超级管理员。
- **封面**：PNG / JPG / WebP，不超过 2 MB，存放在仓库 `<id>/cover.*`，Octo 列表优先显示。

## 目录

```
package.json                     npm workspaces 根：统一的 dev / build / typecheck / lint / test 命令
scripts/serve-dist.mjs           不装 nginx 时托管两个网页的构建产物 + 转发接口
scripts/mock-signin.html         假登录页（统一登录门户的替身，只用于本机联调）
scripts/mock-user-search.mjs     假人员搜索接口 /user-search?account=（规范 USER_SEARCH_API_URL 的替身，数据在 mock-people.json，只用于本机联调）
deploy/nginx/                    正式部署的 nginx 配置
packages/shared/src/             auth.ts（身份）、avatar.ts（头像）
packages/admin/scripts/dev.mjs   启动工具包服务 + Vite
packages/admin/src/api/client.ts 后台接口调用
packages/admin/src/types/api.ts  返回的数据结构
packages/admin/src/constants/    文案、格式
packages/admin/src/hooks/        数据读取、路由、提示
packages/admin/src/components/   控件、上架信息抽屉、组件预览、拖放上传、问题列表
packages/admin/src/pages/        设计系统列表、详情、导入、人员管理、操作记录
packages/portal/src/             设计系统页：PortalApp、PixsoImport、api、host（与 Octo 通信）、local-draft（本机草稿）
```

## 用到的工具包接口（admin 角色）

`GET /api/systems` · `GET /api/systems/:id` · `GET /api/systems/:id/imports` · `PATCH /api/systems/:id/listing` ·
`PUT|GET /api/systems/:id/cover` · `POST /api/inspect`（只检查）· `GET /api/inspect/:previewId/site/*` ·
`POST /api/import[?confirm=1]` · `GET /api/systems/:id/releases/current/site/*`

## 内网部署（服务器版）

前端不进 Docker 构建，直接构建出静态文件作为交付物：

```bash
npm ci
npm run build            # 产出 packages/admin/dist/（挂在 /designAssets/designSystemAdmin/）和 packages/portal/dist/（挂在 /designAssets/designSystem/），入口都是 index.html
```

- 两个 `dist/` 交给同一个官方 nginx 容器托管（挂载为只读目录），配置见 `deploy/nginx/default.conf.template`。
- nginx 把 `/design-system-server/` 整段原样转发到**后端 ds-server**（后端所有接口都在这个前缀下）。
- 构建时可用的环境变量：`VITE_AUTH=true`（打开管理台登录守卫）、`VITE_API_BASE`（管理台接口地址，默认 `/design-system-server/admin-api`）、
  `VITE_DS_SERVER`（设计系统页的后端前缀，默认 `/design-system-server`）、`VITE_BASE`（页面挂载路径，默认 `/designAssets/designSystemAdmin/`、`/designAssets/designSystem/`）、
  `VITE_USER_SEARCH_API_URL`（新增人员时搜索人员用的接口，即规范的 USER_SEARCH_API_URL，和管理台同域名，前端调 `<地址>?account=`，带 cookie 和 `uiplusToken` 请求头；不填调同源 `/user-search`，只有本机 mock）。
- 登录过期：打开 `VITE_AUTH=true` 后，管理台按 `localStorage.userInfo.expireTime`（毫秒时间戳）判断，过期就清掉 `userInfo`、跳登录页，登录后回到原页面。进入页面、发请求前、切回页面时检查，另外每 15 秒查一次。
- 本机联调不装 nginx 时：`npm run serve:dist`（托管两个网页，接口转发到 `DS_SERVER_URL`，默认 `http://127.0.0.1:4390`），打开 `http://127.0.0.1:5182/ds/` 或 `/designAssets/designSystemAdmin/`。

## 检查

```bash
npm run typecheck && npm run lint && npm run build && bun test packages
```

2026-11-27 在仓库拷贝上走通：列表 → 编辑上架信息（含封面上传）→ 详情只读预览 → 导入检查报告 → 覆盖确认 → 导入 → 导入历史。
