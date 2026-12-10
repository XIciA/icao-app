# Ops Console 生产交付

`https://api.readyoufife.com/admin/` 是完整内部运营后台，复用现有域名与证书，无需新增 DNS。浏览器访问同源 `/admin/v1/admin/*`，由 ECS 去掉 `/admin` 前缀后
网关转发到专用 Ops API，数据库连接只存在于该服务端容器。普通用户 API 不注册管理路由，Ops
发布失败或回滚不会替换普通 API 镜像。

本目录不属于冻结的 Vercel 用户 Web，也不生成或发布 EdgeOne 用户 Web 产物。正式执行入口是
仓库根目录的 `scripts/deploy-ops-release.sh`；不得手工从任务分支复制文件上线。

## 首次部署前的外部准备

下列事实不会由仓库猜测，缺一项时发布会在切换流量前失败：

1. 代码及所需数据库 migration 已审查、合入 `origin/main`，生产 migration 账本与仓库完全一致。
   发布脚本只做只读 `--require-current` 检查，绝不应用 migration。
2. `api.readyoufife.com` 的 DNS A 记录已指向当前 ECS 公网 IPv4；执行时必须通过
   `ICAO_OPS_EXPECTED_PUBLIC_IP` 再次明确该地址。Caddy 复用现有 80/443 入口自动申请和续期 TLS，
   脚本会在切换前验证 DNS 和现有 `api.readyoufife.com` TLS，在切换后验证 Ops 主机证书、HSTS、
   页面和健康接口。
3. `/opt/icao/runtime/ops-api/.env` 是 root 所有、权限 `0600` 的普通文件，并严格使用
   `ops-api.env.example` 中的键；未知键和重复键都会被拒绝。`DATABASE_URL`、账号身份散列密钥和三个
   Ops 专用秘密只从服务器秘密管理流程写入，不进入 Git、终端历史、部署参数或聊天。
4. `/opt/icao/runtime/gateway/.env` 是 root 所有、权限 `0600` 的普通文件，只包含
   `OPS_TRUSTED_PROXY_SHARED_SECRET`。其值必须与 Ops API 文件中的同名值一致；网关覆盖浏览器提供的
   `X-Ops-Client-IP` 和 `X-Ops-Proxy-Secret`，不会把该秘密发给浏览器。
5. 当前生产备份工具、timer、`supabase_default` 网络和 `icao-gateway` 容器正常。发布会以只读事务
   确认 `ops_staff_accounts` 至少有一个未禁用 `admin`；缺失时立即停止，部署脚本绝不创建或修改账号。
   首次管理员仍按 PR37 的 `ops:staff:provision` 一次性交付流程另行创建。
6. Ops 发布没有数据库迁移时，复用统一入口最近 20 天内已验证的唯一完整备份。发布前校验
   manifest 的恢复完成证据、时间、文件权限、兼容路径硬链接身份和 dump SHA-256；共享备份锁
   保持快照稳定。不新建全量备份、不重复恢复整库，不更改 20 天调度。备份缺失、过期或损坏时
   明确失败，交由统一备份入口处理，不能删除唯一有效备份或静默忽略验证。
7. 镜像构建前保留原有空间检查；切换前至少保留 1 GiB 运行余量。仅保存当前 Ops 镜像、环境和
   网关配置供本次切换回滚；这些小型发布快照不复制数据库或业务文件。
8. ECS 在取得 Ops 发布锁后会清理超过 24 小时的陈旧上传；本次上传及校验文件始终排除，锁忙时
   不执行清理，上传根目录本身或其条目遇到链接、非真实目录或非普通文件时均拒绝继续。

## 运行时结构

- `icao-ops-api`：`127.0.0.1:3102`，只加入 `supabase_default`，使用最小 Ops 环境白名单。
- `icao-ops-web`：`127.0.0.1:4180`，只提供已构建静态文件。
- `icao-gateway`：唯一公网入口；仅 Ops 域名的 `/v1/admin/*` 和 `/health/*` 到 `3102`，其余到
  `4180`。普通 `api.readyoufife.com` 仍只到 `3101`。
- 两个 Ops 容器使用独立镜像、只读文件系统、最小 capabilities 和健康检查；不存在浏览器到
  PostgreSQL 的网络配置或凭据。

## 正式执行

必须先获得本次生产部署授权，并在干净、最新的 `main == origin/main` worktree 中运行：

```sh
ICAO_OPS_PRODUCTION_CONFIRM=api.readyoufife.com \
ICAO_OPS_EXPECTED_PUBLIC_IP=<当前 ECS 公网 IPv4> \
./scripts/deploy-ops-release.sh deploy
```

脚本从 `git archive HEAD` 生成确定性源码包并校验 SHA-256，在 ECS 构建两个候选镜像。切换前依次
验证秘密文件和白名单、DNS、现有 TLS 网关、普通 API 管理路由隔离、候选生产配置、只读 migration
账本、现存管理员、Caddy/Compose、已验证备份证据及 dump 完整性。随后保存当前镜像、环境和网关配置，并在
任何运行时或网关切换前原子发布 release 根目录唯一的 `ops-active-rollback` 指针，启动 Ops，最后才
更新公网网关。该全局指针只允许当前切换或当前已部署 release 的手工入口使用，旧 release 不得覆盖
新 release。切换后失败
会自动回滚；只有恢复验证全部通过后才消费快照。自动回滚本身若失败，指针保持有效，供同一
`release-id` 的正式手工入口重试。消费身份保存在各 attempt 自己的 `rollback-used`；同一正式构建
可以在前一次失败并成功回滚后建立新 attempt，已消费 attempt 则不能再次使用。

成功后，服务器保存 root-only 的源码、回滚快照和 `deployment-evidence.json`；同一份无秘密证据会
复制到 `.generated/ops-release/<release-id>/deployment-evidence.json`。证据包含 commit、压缩包摘要、
镜像 ID、备份文件名、migration/已有备份验证/本地健康/公网 TLS 结果和回滚快照路径，不包含环境值、密码、
数据库 URL 或代理秘密。完成后按仓库正式发布规则为该 commit 创建经确认命名的 annotated tag，
并把 tag、commit 和证据路径写入人工发布记录；部署脚本不会自行创建或推送 Git tag。

## 手工回滚

自动回滚之外，如需在已成功发布后恢复该次发布前的状态，必须再次获得生产授权，在干净的最新
`origin/main` 上执行一次性回滚：

```sh
ICAO_OPS_PRODUCTION_CONFIRM=api.readyoufife.com \
ICAO_OPS_ROLLBACK_CONFIRM=<release-id> \
./scripts/deploy-ops-release.sh rollback <release-id>
```

回滚恢复服务器保存的 Ops 环境/Compose、上一组不可变镜像和原网关配置；若已有旧版本，只有公网
Ops 的 HTTPS、HSTS、页面、健康接口和旧 `x-icao-api-version` 标识全部验证通过，才会生成成功证据并
消费指针。若这是首次部署，则移除两个 Ops 容器并恢复没有 Ops 主机的网关，并连续确认两个容器
均不存在、Ops 公网页面和健康接口均不可访问。快照成功使用后会被标记，不能重复消费；回滚证据复制到
本机对应 `.generated` 目录。回滚不逆向数据库 migration，因此正式部署门禁要求 production
schema 在部署前已经正确进入当前状态。

线上入口使用账号、密码及动态验证码登录，无注册入口。现有本地后台继续在根路径工作，页面、权限和正式数据来源不变。可选配置 `OPS_FEEDBACK_STORAGE_URL` 与 `OPS_FEEDBACK_STORAGE_READ_TOKEN` 用于反馈附件读取，秘密只保存在服务器。

词库管理使用 `vocabulary_releases`（迁移0056），与App API读取同一活跃版本。Ops镜像必须包含 `content/vocabulary` 及内嵌live基线。启用MP3上传还需可选 `OPS_VOCABULARY_STORAGE_WRITE_TOKEN`，仅授予词库资源存储写入权限；不配置时仍可查看/编辑已具备录音的词条，但不能上传。`OPS_FEEDBACK_STORAGE_URL` 是同一存储API地址，`OPS_FEEDBACK_STORAGE_READ_TOKEN` 负责试听读取。凭据仅存服务器私有环境文件，本机连接配置也须显式配置上传密钥，不从只读token推断写权限。上传不覆盖原对象，验证成功后才登记新资源；词库发布在同一事务提交文本与累计退役关系。新增/修改英文时会重新统计已发布五个题库的频次，缺语料或缺录音拒绝发布。生产配置、迁移及发布须遵守本轮明确授权。
