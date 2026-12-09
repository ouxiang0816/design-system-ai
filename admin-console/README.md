# 设计系统网页：管理台 + 设计系统页

> **12-09 解耦方案 v3**：这个工程产出两个独立网页，都能在浏览器里直接打开，也都调同一个后端 ds-server：
> - **管理台**（`index.html`，部署在 `/admin/`，接口 `/admin-api/`）：导入、上架管理，只给平台管理员。
> - **设计系统页**（`portal.html`，部署在 `/ds/`，接口 `/api/`、`/ws/`）：原来 Octo 里的设计系统页（卡片列表 + 设计系统网站），
>   在 Octo 里以 iframe 嵌入，和宿主用 postMessage 通信（`src/portal/host.ts`）。
> - 身份：两个网页共用 `src/utils/user.ts`（按内网《用户信息获取逻辑》：读门户写的 `userInfo` / `uiplusToken`，过期后向宿主握手刷新；
>   不做登录、不写 localStorage）。有 `uiplusToken` 时请求带 `Authorization: Bearer`。单测：`bun test test`。
> - 头像：按工号直接拼 `https://w3.huawei.com/w3lab/rest/yellowpage/face/{工号去掉第一个字符}/120` 作为 `<img src>`，加载失败换默认头像（只换一次）。
>
> 下面是管理台原来的说明（W13）。

# 设计系统管理后台（本地版，W13）

只负责两件事：**导入**设计系统和**上架管理**（封面、名称、作者、介绍、启用 / 停用、默认、每个设计系统的管理员）。
设计系统的内容（Token、组件、规范）在 Octo 的设计系统页编辑和发布，这里不改。

React + TypeScript + Tailwind + Vite。数据都来自工具包服务（`09_设计系统工具包`，admin 角色），和 Octo 共用同一个设计系统仓库。

## 运行

```bash
npm install
npm run dev          # 起工具包服务（admin 角色）+ Vite，打开 http://127.0.0.1:5181
```

环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `DS_STORE` | `~/.octo-alpha/.config/octo/ds-store` | 设计系统仓库（Octo alpha 用的那一个）。试用时可指向一份拷贝 |
| `DS_KIT` | `../09_设计系统工具包/dist/ds-kit.mjs` | 工具包命令行；改了工具包后先在工具包里 `bun run bundle` |
| `DS_PORT` | `4381` | 工具包服务端口（只监听本机） |

工具包服务的令牌由 `scripts/dev.mjs` 每次随机生成，只交给 Vite 代理；浏览器拿不到令牌，图片和预览也走代理。

## 页面

| 页面 | 内容 |
| --- | --- |
| 设计系统 `#/systems` | 封面卡片：状态（已发布 / 未发布 / 已停用）、当前版本、作者、最近导入、管理员；「编辑上架信息」 |
| 设计系统详情 `#/systems/:id` | 上架信息、版本列表、导入历史、当前发布版本的只读预览（组件的全部组合） |
| 导入 `#/import` | 选择 `.dsimport`（zip）→ 检查报告（拒绝原因 / 待修复 / 提醒、统计、来源规范和转化信息）+ 只读预览 → 确认导入；草稿在上次导入后被 Octo 改过时，列出会被覆盖的修改和文件，再确认一次 |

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
src/pages/               设计系统列表、详情、导入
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
