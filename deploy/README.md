# SIDM 部署说明

## 模型中心

发布包含 `20261012_01_model_center.sql` 的版本后，管理员进入“基础设置 → 模型中心”，新增模型、测试连接、启用并设为默认。API密钥加密保存在数据库，不需修改环境变量或重启后端。尚未创建任何页面配置时兼容原 `DEEPSEEK_API_KEY` / `DEEPSEEK_MODEL`；创建页面配置后必须选择启用的默认模型，不再回退旧配置。

安装脚本为服务准备 `/opt/pmis/shared/model-secrets`（700），服务首次保存密钥时生成 `llm.key`（600），由 `PMIS_MODEL_KEY_FILE` 指向。主密钥不放入发布包，跨版本保留。自定义应用根目录时脚本同步调整路径；手工安装 systemd 服务前也应建立此目录并授予服务账号读写权限。

迁移服务器或恢复数据库时，须同时安全备份并恢复该主密钥文件，保持服务账号所有权和600权限。主密钥丢失则需要重新录入已有模型的API密钥；不能只迁移数据库密文，也不能把主密钥提交Git、暴露给前端或存入日志。模型请求限定公共HTTPS地址并禁止重定向，首版支持 Chat Completions 协议。

本文档用于部署项目管理系统基建模板。

## Linux 一键构建并启动

当前正式服务器在拉取最新代码后，直接执行：

```bash
cd /home/project-manage-system
git pull
bash deploy/release.sh
```

`release.sh` 自动使用服务器 `/opt/node-v22.23.1` 下的 Node.js 22，并保留现有 HTTPS、端口和 Nginx 配置。旧服务不需要手工停止；脚本会在新版本构建和数据库备份完成后切换发布目录，再重启同一个 `pmis-backend` 服务。

服务器已安装 Node.js 22、PostgreSQL 16、Nginx 和 systemd，并已创建数据库及访问账号后，先按下方环境变量说明准备 `backend/.env`，然后在项目根目录执行：

```bash
sudo bash deploy/install-and-start.sh
```

首次部署也可以明确指定环境文件和域名：

```bash
sudo bash deploy/install-and-start.sh --env-file /secure/path/backend.env --server-name sidm.example.com
```

脚本自动完成环境检查、独立发布目录准备、锁定依赖安装、前端构建、数据库初始化或备份与迁移、systemd 配置、Nginx 配置、服务启动和健康检查。已有数据库不会重复初始化；已有版本会在迁移前备份，启动或 Nginx 检查失败时自动恢复上一版本。

服务器已经单独维护 HTTPS、端口或反向代理配置时，使用 `--skip-nginx`，脚本不会改动 Nginx：

```bash
sudo bash deploy/install-and-start.sh --skip-nginx
```

## 1. 环境要求

- Node.js >= 22.18
- PostgreSQL 16
- Nginx
- systemd

CentOS 7 不能直接运行 Node.js 22 官方二进制包，也没有 PostgreSQL 16 官方仓库包。生产机采用源码安装到独立目录，不替换系统组件：

- Node.js：`/opt/node-v22.23.1`
- PostgreSQL：`/opt/postgresql-16`
- PostgreSQL 数据：`/var/lib/pgsql/16/data`
- PostgreSQL 仅监听 `127.0.0.1:5433`

Node.js 22.23.1 在 CentOS 7 上使用 GCC 11 编译前，需要按顺序应用兼容补丁：

```bash
cd /path/to/node-v22.23.1
patch -p1 < /path/to/PMIS/deploy/patches/node-v22-centos7-cares-sys-random.patch
patch -p1 < /path/to/PMIS/deploy/patches/node-v22-centos7-gcc11-wasm-union.patch
```

两个补丁分别处理旧内核缺少 `sys/random.h` / `getrandom`，以及 GCC 11 编译 V8 WebAssembly 匿名联合体时的兼容问题。

## 2. 拉取代码

```bash
cd /path/to/apps
git clone <PMIS_REPOSITORY_URL>
cd PMIS
```

## 3. 配置数据库

生产数据库使用 PostgreSQL。配置后端环境变量：

```bash
cd backend
cp .env.example .env
vi .env
```

示例：

```env
PORT=3103
DB_HOST=localhost
DB_PORT=5432
DB_USER=pms
DB_PASSWORD=你的密码
DB_NAME=pmis
JWT_SECRET=请替换为随机密钥
ALLOWED_ORIGIN=https://你的域名或IP
PUBLIC_APP_ORIGIN=https://你的域名或IP
FILE_URL_SIGNING_SECRET=独立的32字节以上随机密钥
CONTRACT_ATTACHMENT_OSS_UPLOAD_URL=http://OSS上传服务/oss/file/upload
CONTRACT_ATTACHMENT_OSS_FILE_ORIGIN=http://OSS文件服务

# 企业微信工作台单点登录
WECOM_CORP_ID=企业ID
WECOM_AGENT_ID=自建应用AgentId
WECOM_SECRET=自建应用Secret
WECOM_USER_ID_URL=http://内部服务/shr/person/getWxUserId
WECOM_CALLBACK_URL=https://你的域名或IP/api/auth/wecom/callback
WECOM_FRONTEND_URL=https://你的域名或IP
```

环境文件包含数据库密码和 JWT 密钥，创建后必须限制为仅部署账号可读写：

```bash
chmod 600 backend/.env
```

### 企业微信工作台配置

在企业微信管理后台创建或选择一个自建应用，并完成以下配置：

- 应用主页填写 `https://你的域名或IP/api/auth/wecom/start`。
- 网页授权可信域名必须与 `WECOM_CALLBACK_URL` 的域名和端口完全一致；地址带端口时，可信域名也必须登记同一端口。
- 应用可见范围包含所有需要使用 PMIS 的成员。
- 调用企业微信接口的生产服务器出口 IP 加入应用可信 IP。
- 正式服务器必须能够访问 `WECOM_USER_ID_URL`；该内部接口接收企微 `UserId`，成功时返回 `{ "code": 100, "msg": "success", "data": "账号" }`。
- 内部接口返回的 `data` 必须与 PMIS 用户的 `employee_no` 完全一致；不存在或停用的 PMIS 账号会拒绝登录。

`WECOM_SECRET` 只能保存在 `/opt/pmis/shared/backend.env`，不要写入 Nginx、前端环境变量、部署包或 Git。修改企微配置后重启后端：

```bash
sudo systemctl restart pmis-backend
```

工作台单点使用企业微信静默授权；现有工号/手机号密码登录继续保留。企微登录不会修改数据库中的 `first_login`，但本次企微会话可直接进入业务页面；以后使用密码登录时仍执行首次改密规则。

新环境执行 `backend/db/init/001_schema.sql` 初始化 PostgreSQL 后，只登记已包含在初始化脚本中的迁移基线：

```bash
cd backend
npm run db:migrate -- --baseline
```

`--baseline` 只用于当前初始化脚本新建的空白环境。已有业务数据库仍应在用户确认表结构后按顺序检查并执行增量迁移：

```bash
cd backend
npm run db:migrate -- --check
npm run db:migrate -- --apply --user-approved
```

本次文件统一迁移在结构迁移完成后执行。先只读检查，再执行迁移：

```bash
cd backend
npm run files:migrate-oss
npm run files:migrate-oss -- --apply --user-approved
```

该脚本迁移历史合同附件、阶段交付文件、头像，以及需求、任务、BUG、工单和操作历史中的富文本内嵌图片。每条记录只有在 OSS 上传成功后才更新数据库；失败时保留原记录。首次上线验证完成前不要删除 `/opt/pmis/shared/uploads` 和 `/opt/pmis/shared/private-uploads` 中的历史文件。

## 4. 安装依赖

后端：

```bash
cd /path/to/apps/PMIS/backend
npm ci --omit=dev
```

前端：

```bash
cd /path/to/apps/PMIS/frontend
npm ci
```

## 5. 构建 React 前端

```bash
cd /path/to/apps/PMIS/frontend
npm run build
```

构建产物位于：

```txt
frontend/dist
```

## 6. 配置 systemd

生产配置保存在 `/opt/pmis/shared/backend.env`，权限必须为 `600`。安装服务文件：

```bash
sudo cp deploy/postgresql-16.service /etc/systemd/system/
sudo cp deploy/pmis-backend.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now postgresql-16 pmis-backend
```

应用使用不可变发布目录和 `current` 软链接：

```bash
sudo mkdir -p \
  /opt/pmis/releases \
  /opt/pmis/shared/uploads \
  /opt/pmis/shared/private-uploads/project-contracts \
  /opt/pmis/shared/private-uploads/project-plan-deliveries
sudo chown -R pmis:pmis /opt/pmis/shared/uploads /opt/pmis/shared/private-uploads
sudo bash /opt/pmis/releases/<release>/deploy/retain-previous-frontend-assets.sh \
  /opt/pmis/current/frontend/dist \
  /opt/pmis/releases/<release>/frontend/dist
# 发布目录必须允许 Nginx 逐级进入；否则前端入口和静态资源会返回 403。
sudo chmod 755 /opt/pmis/releases/<release>
sudo ln -sfn /opt/pmis/releases/<release> /opt/pmis/current
```

保留脚本只把上一版本构建自身的哈希资源补入新版本，不覆盖新构建同名文件，也不会继续传递更早版本已经保留的资源。这样已打开的旧页面在发布切换期间仍能加载原分包，同时避免静态资源无限累积。首次发布或不存在上一版本目录时，脚本会直接跳过。

Nginx 必须对 `index.html` 使用 `no-store`，对 `/assets/` 下的 Vite 哈希资源使用一年 `immutable` 缓存。前端还会在旧分包确实无法加载时自动刷新一次；一分钟内不会循环刷新。

新上传的合同附件、阶段计划交付文件、头像和富文本图片统一写入 OSS。`/opt/pmis/shared/uploads` 与 `/opt/pmis/shared/private-uploads` 仅用于历史迁移兼容；历史迁移和业务抽查通过前必须保留。

查看状态：

```bash
systemctl status pmis-backend postgresql-16
journalctl -u pmis-backend -n 100 --no-pager
namei -l /opt/pmis/current/frontend/dist/index.html
```

## 7. 配置 Nginx

### Vertex 附件暂存

`deploy/vertex-attachment-staging/` 提供独立服务和两段 Nginx 路由。服务以不可登录的系统用户 `sidm-vertex-stage` 运行，仅监听正式 SIDM 主机的 `127.0.0.1:18443`，供现有 Nginx 反向代理访问。以 `sidm-vertex-stage:sidm-vertex-stage` 创建 `/opt/pmis/shared/vertex-attachment-staging`，权限设为 `0700`。服务脚本安装到 `/opt/pmis/vertex-attachment-staging/server.cjs`，由 root 持有，运行环境与 SIDM 后端使用同一 Node 22 安装路径。服务读取 root 持有且权限为 `0600` 的 `/opt/pmis/shared/vertex-attachment-staging.env`。在环境文件中设置 `SIDM_VERTEX_STAGE_DOWNLOAD_ORIGIN` 为现有回环 HTTPS 下载站点的 Origin，例如 `https://sidm-attachments.example.com:8443`，需与 SIDM 附件白名单对应。Node 依赖的服务器专用库路径也可通过环境文件配置。`SIDM_VERTEX_STAGE_TOKEN` 使用独立的 32 字节随机值，以 base64url 编码。通过受保护文件将同一凭据交给 Vertex 后端，勿写入仓库或日志。

在现有 SIDM HTTPS 虚拟主机只加入 `upload.nginx` 的精确 POST 路由。在下载 Origin 对应的回环 HTTPS 虚拟主机用 `download.nginx` 替换旧 `/r/` 转发，保留已配置证书。原 HTTPS 端口仍用于 SIDM，既有下载源白名单继续复用。暂存文件存放 5 分钟，单个上限 20 MiB，累计 400 MiB，最多 100 份及 4 个并行上传。

切换前备份两处网关配置。启动 `sidm-vertex-attachment-staging.service` 并核对仅监听回环地址，执行 `nginx -t` 后平滑重载。用合成文件验证授权上传 `201`、未授权 `401`、仅本机下载 `200` 且摘要一致，以及 SIDM Action 独立预检。回滚时恢复两处配置、校验并重载，再停用暂存进程。证书、原有业务记录及公网防火墙无需调整。

### 通用站点配置

复制配置：

```bash
sudo cp deploy/nginx.conf /etc/nginx/conf.d/PMIS.conf
```

编辑配置：

```bash
sudo vi /etc/nginx/conf.d/PMIS.conf
```

必须修改：

- `server_name`
- `root`

仓库配置使用 `client_max_body_size 25m`。PMIS 业务层仍按单文件最大
20MB 校验；Nginx 额外预留 multipart 请求开销，避免合规文件在到达后端和
OSS 前被网关以 HTTP 413 拒绝。正式环境不得继续保留旧的 8MB 上限。

检查并重载：

```bash
sudo nginx -t
sudo nginx -s reload
```

## 8. 验证

健康检查：

```bash
curl http://localhost:3103/api/health
```

登录接口：

密码登录必须携带图形验证码。先从同一客户端获取验证码，查看返回的 `data.image` 图片，记录 `data.captcha_id`，再提交图片中的字符。验证码不区分大小写，2 分钟有效，每次提交后失效；登录失败时重新获取。接口不返回答案，禁止在部署脚本中绕过校验。

```bash
curl http://localhost:3103/api/auth/captcha
```

```bash
curl http://localhost:3103/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"account":"admin","password":"填写当前密码","captcha_id":"填写本次验证码凭证","captcha_code":"填写图片中的字符"}'
```

验证码获取接口每 IP 每分钟最多 300 次，密码登录请求每 IP 每分钟最多 120 次；两者是短窗口高频保护，超限返回 429 和 `Retry-After`，成功登录不清空请求额度。验证码响应设置 `Cache-Control: no-store`。验证码缺失、错误、过期或重放均在查询用户、校验密码前拒绝，不消耗账号密码失败额度，避免伪造账号或输错验证码牵连其他人。

密码失败按实际用户 ID 统计，工号和手机号共用额度、切换 IP 不重置；不存在的账号按输入独立统计且使用独立容量。15 分钟滚动窗口内 5 次失败锁定该账号 15 分钟，不再将同一出口 IP 下的全部用户一起锁定。锁定到期完全重置，锁定期间重试不延长锁定；成功登录只清除本人失败计数。并发请求在密码校验前同步预留剩余额度，异常在结束时释放；在途校验占满额度时仅提示短暂重试，不虚报 15 分钟锁定。停用账号仍拒绝登录，并计入该账号失败额度。

验证码与限流缓存均有数量上限并清理过期记录；答案不返回给浏览器、不写日志，访问日志记录失败原因及账号级限制。图片由后端栅格化为 PNG，不向客户端暴露可直接匹配答案的 SVG 字形路径；后端依赖安装需保留 `@resvg/resvg-js` 的平台可选包。当前保护使用单进程内存，服务重启清空状态；多实例部署前必须改用共享存储和原子消费/预留。能解出验证码并连续提交错误密码的请求仍可触发目标账号保护，账号锁定并不代表账号已被攻破。

后端仅信任回环地址的反向代理，生产 Nginx 必须通过本机回环地址连接后端，并保留真实来源转发头；不能将外部代理直接接入后端后盲目信任其转发头。防火墙只对外开放 Nginx 入口，不公开后端端口。

首次改密窗口关闭、按 Esc 或点击“退出登录”时立即清除本地登录，并携带原会话令牌注销服务端会话；改密完成前仍禁止访问业务接口。网络异常时会提示服务端注销可能未完成。旧会话请求延迟返回 401 不会清除之后建立的新会话；提交期间禁止重复提交、关闭和退出。

当前验证码和登录限流使用单进程内存：重启后旧验证码失效，用户重新获取即可；当前部署使用单个 Node.js 进程。若改为多进程或多实例，必须先将验证码和限流迁入共享存储，并确保一次性消费是原子操作。企业微信登录沿用原授权流程。

浏览器访问：

```txt
https://你的域名或IP/
```

React 使用 history 路由，Nginx 必须保留 `try_files $uri $uri/ /index.html;`，否则刷新业务页面会返回 404。

## 9. 常用命令

```bash
systemctl status pmis-backend postgresql-16
systemctl restart pmis-backend
journalctl -u pmis-backend -n 100 --no-pager
sudo nginx -t
sudo nginx -s reload
```

## 10. 注意事项

- 后端端口使用 `3103`
- 前端生产访问由 Nginx 提供
- 数据库为 PostgreSQL，不使用 MySQL
- 不要占用 `3001`、`3002`
- 每个项目实例必须使用独立 `DB_NAME`
- `backend/.env` 不得提交
- 默认账号为 `admin / vv123456`
- 生产数据迁移后沿用旧系统账号和密码哈希，不再使用初始化默认密码
- PostgreSQL 备份脚本为 `deploy/backup-postgresql.sh`，生产凭据通过 `.pgpass` 提供

## 标准本体Query运行环境

发布包会从 `artifacts/sidm-ontology` 仅复制执行源文件到 `backend/ontology`，不会带入真实采集、登录凭据、教材、本机Java或虚拟环境。启用标准本体查询前需在服务器准备Python与Java17，并按[本体Query接入说明](../artifacts/sidm-ontology/standard/Query-MCP接入说明.md)配置 `SIDM_ONTOLOGY_PYTHON`、`SIDM_ONTOLOGY_JAVA` 和稳定的 `SIDM_ONTOLOGY_ENVIRONMENT`。依赖使用 `requirements.lock.txt` 锁定清单。未准备运行环境时工具返回明确的 `MCP_ONTOLOGY_UNAVAILABLE`，不会用旧JSON或快照代替。

正式发布前除健康检查外，要用实际员工身份完成本体工具发现、成功查询、权限拒绝、参数错误与审计回读；服务器安装和HTTP凭据握手不能以本机SDK验证代替。本轮仅准备代码与说明，未执行生产部署。
