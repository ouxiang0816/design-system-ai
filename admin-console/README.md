# 设计系统网页：管理台 + 设计系统页

> **12-09 解耦方案 v3**：这个工程产出两个独立网页，都能在浏览器里直接打开，也都调同一个后端 ds-server：
> - **管理台**（`index.html`，部署在 `/admin/`，接口 `/admin-api/`）：导入、上架管理、人员管理、操作记录，只给平台管理员。
> - **设计系统页**（`portal.html`，部署在 `/ds/`，接口 `/api/`、`/ws/`）：原来 Octo 里的设计系统页（卡片列表 + 设计系统网站），
>   在 Octo 里以 iframe 嵌入，和宿主用 postMessage 通信（`src/portal/host.ts`）。
> - 身份（按《设计系统接入统一登录门户方案》）：两个网页共用 `src/utils/auth.ts`，只从 `localStorage.userInfo` 读身份；
>   有身份时每个请求的查询串带 `account`（工号）、`name`（姓名），后台不鉴权。管理台入口有登录守卫（没登录整页跳同域的
>   `/signIn/index.html`，可退出登录）；设计系统页不要求登录，匿名照常浏览。设计系统页在 Octo 里嵌入时，宿主把 `userInfo`
>   通过 postMessage 给本页，本页写进自己的 localStorage 后照常读（`src/portal/host.ts`）。
>   本机联调：`npm run dev`、`npm run serve:dist` 自带假登录页 `/signIn/index.html`（`scripts/mock-signin.html`）。单测：`bun test test`。
> - 头像：按工号直接拼 `https://w3.huawei.com/w3lab/rest/yellowpage/face/{工号去掉第一个字符}/120` 作为 `<img src>`，加载失败换默认头像（只换一次）。
>
> 下面是管理台原来的说明（W13）。

# 设计系统管理后台（本地版，W13）

负责**导入**设计系统、**上架管理**（封面、名称、作者、介绍、启用 / 停用、默认、每个设计系统的管理员）、**人员管理**（姓名 + 工号的名单，指定管理员时从这里选）和**操作记录**。
设计系统的内容（Token、组件、规范）在 Octo 的设计系统页编辑和发布，这里不改。

React + TypeScript + Tailwind + Vite。数据都来自工具包服务（`ds-server/ds-kit`，admin 角色），和 Octo 共用同一个设计系统仓库。

## 运行

```bash
npm install
npm run dev          # 起工具包服务（admin 角色）+ Vite，打开 http://127.0.0.1:5181
```

环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `DS_STORE` | `admin-console/.ds-store` | 设计系统仓库目录。可指向 Octo 本机用的那一个，或一份拷贝 |
| `DS_KIT` | `../ds-server/ds-kit/dist/ds-kit.mjs` | 工具包命令行；改了工具包后先在工具包里 `bun run bundle` |
| `DS_PORT` | `4381` | 工具包服务端口（只监听本机） |

工具包服务的令牌由 `scripts/dev.mjs` 每次随机生成，只交给 Vite 代理；浏览器拿不到令牌，图片和预览也走代理。

## 页面

| 页面 | 内容 |
| --- | --- |
| 设计系统管理 `#/systems` | 默认列表，可切换成封面卡片（选择记在浏览器里）：状态（已发布 / 未发布 / 已停用）、当前版本、作者、最近导入、管理员；「编辑上架信息」「删除」（输入标识确认，文件移到服务器数据目录的 ds-trash/） |
| 设计系统详情 `#/systems/:id` | 上架信息、版本列表、导入历史、当前发布版本的只读预览（组件的全部组合） |
| 导入 `#/import`（设计系统管理右上角「导入设计系统」进入） | 选择 `.dsimport`（zip）→ 检查报告（拒绝原因 / 待修复 / 提醒、统计、来源规范和转化信息）+ 只读预览 → 确认导入；草稿在上次导入后被 Octo 改过时，列出会被覆盖的修改和文件，再确认一次 |
| 人员管理 `#/people` | 姓名 + 工号的名单：新增、改姓名、删除（还是某个设计系统的管理员时不能删）；显示每人管理的设计系统、是否平台管理员。头像按工号拼 w3 地址 |
| 操作记录 `#/oplog` | 操作时间、操作人、操作类型、设计系统、编辑详情（点一行展开）；按类型、设计系统、操作人筛选。记录管理台的导入、上架信息、封面、人员变更，以及 Octo 设计系统页的发布、回滚 |

上架信息说明：

- **停用**：Octo 的设计系统列表里不再出现，Make 里的 Agent 包被卸下（内容保留）；重新启用后装回。停用期间发布新版本仍保持停用。
- **管理员**：暂无账号体系，按名字匹配 Octo 的 `ds-kit/permissions.json` 里的 `currentUser`（`superAdmin: false` 时生效）。没有这个文件时当前用户是超级管理员。
- **封面**：PNG / JPG / WebP，不超过 2 MB，存放在仓库 `<id>/cover.*`，Octo 列表优先显示。

## 目录

```
scripts/dev.mjs          启动工具包服务 + Vite
src/api/client.ts        工具包服务的调用
src/types/api.ts         返回的数据结构
src/constants/           文案、格式
src/hooks/               数据读取、路由、提示
src/components/          控件、上架信息抽屉、组件预览、拖放上传、问题列表
src/pages/               设计系统列表、详情、导入、人员管理、操作记录
```

## 用到的工具包接口（admin 角色）

`GET /api/systems` · `GET /api/systems/:id` · `GET /api/systems/:id/imports` · `PATCH /api/systems/:id/listing` ·
`PUT|GET /api/systems/:id/cover` · `POST /api/inspect`（只检查）· `GET /api/inspect/:previewId/site/*` ·
`POST /api/import[?confirm=1]` · `GET /api/systems/:id/releases/current/site/*`

## 内网部署（服务器版）

前端不进 Docker 构建，直接构建出静态文件作为交付物：

```bash
npm ci
npm run build:server     # 产出 dist-server/：管理台挂在 /admin/，接口走 /admin-api/
npm run build:portal     # 产出 dist-portal/：设计系统页挂在 /ds/，接口走 /api/ 和 /ws/
```

- `dist-server/`、`dist-portal/` 交给同一个官方 nginx 容器托管（挂载为只读目录），配置见 `deploy/nginx/default.conf.template`。
- nginx 把 `/admin-api/`、`/api/`、`/ws/`、`/pixso/` 都转发到**后端 ds-server**（12-09 起管理台后端合并进 ds-server，不再单独部署 ds-admin-server）。
- 本机联调不装 nginx 时：`npm run serve:dist`（托管两个网页，接口转发到 `DS_SERVER_URL`，默认 `http://127.0.0.1:4390`），打开 `http://127.0.0.1:5182/ds/` 或 `/admin/`。

## 检查

```bash
npx tsc -b && npx oxlint src && npx vite build && VITE_ENTRY=portal npx vite build && bun test test
```

2026-11-27 在仓库拷贝上走通：列表 → 编辑上架信息（含封面上传）→ 详情只读预览 → 导入检查报告 → 覆盖确认 → 导入 → 导入历史。
