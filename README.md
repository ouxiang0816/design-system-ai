# 设计系统 AI 化

设计系统平台的前后端代码（已与 Octo Agent 剥离）。

| 目录 | 内容 |
| --- | --- |
| `admin-console/` | 前端：设计系统页 `portal.html`（部署在 `/ds/`，在 Octo 里以 iframe 内嵌）和后台管理台 `index.html`（部署在 `/admin/`） |
| `ds-server/` | 后端：设计系统数据服务。Octo 和设计系统页走 `/api/`、`/ws/`，管理台走 `/admin-api/`（导入、解析、上架、人员管理、操作记录）。`ds-server/ds-kit/` 是设计系统工具包源码 |
| `converter-skill-v8/` | 转化 Skill：把设计规范转成设计系统导入包（独立能力） |
| `docker-deploy/` | 内网 Docker 部署脚本。`deploy.env.example` 复制为 `deploy.env` 后填写，`deploy.env` 不要提交 |

各目录的运行、测试方法见各自的 README。
