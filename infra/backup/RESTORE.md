# 本机正式环境恢复说明

本目录是一份正式环境恢复集。`manifest.json` 中的 `restore_verified` 表示正式 postgres dump 已在独立受限 PostgreSQL 容器中完整恢复并核对业务数据，随后清理了容器及临时数据目录；不表示曾覆盖正式环境。

## 内容

- `database/icao-*.dump`：正式业务数据库；`_supabase.dump`：Supabase 内部数据库；`roles.sql`：角色及权限（包含敏感认证信息）。
- `storage.tar`：全部正式 Storage 文件及其 xattrs／ACL。不是测试文件副本。
- `configuration-and-files.tar`：正式运行配置、必要源码和其他业务文件、被引用的 compose 文件、Docker 命名卷配置和系统服务配置。排除活动 PostgreSQL 数据目录和历史发布目录。
- `containers.private.json`：恢复当时的正式容器镜像、环境、挂载和网络设置。包含密钥，只能 root 读取，不可复制到日志或聊天。
- `manifest.json`：文件大小、SHA-256、完成时间及 Docker 恢复镜像引用。镜像由同机 Docker 的 `icao-backup:*` 标签保留，与运行镜像共享文件层，不另存一套镜像包。

## 恢复顺序

1. 先核实清单全部文件 SHA-256，检查清单内所有镜像 ID 在本机仍存在。备份只有服务器本机副本，不能保证磁盘损坏后的恢复。
2. 在隔离目录解包验证，GNU tar 必须带 `--xattrs --acls --numeric-owner`。不直接对运行中的正式目录解包。`configuration-and-files.tar` 中路径以主机根目录为基准；`storage.tar` 中路径以正式 Storage 根目录为基准。
3. 使用匹配的 Supabase PostgreSQL 镜像，在独立集群恢复 `icao-*.dump`。现有 `restore-isolated.sh` 经 `isolated-postgres.py` 创建无外网、无映射端口的临时容器，完整加载 `roles.sql` 后恢复，不省略 owner 或 ACL。源镜像与 ICU locale 必须匹配；验证容器使用与源一致的 OID 10 bootstrap 角色及私有 loopback trust，不读取或传入正式数据库明文密码。角色脚本中唯一的 `CREATE ROLE supabase_admin;` 替换为同名 OID 10 / SUPERUSER 断言，其余属性、密码哈希、配置及 GRANT / GRANTED BY 完整原样执行，并记录原始及实际重放脚本 SHA-256；不得忽略重复角色或其他 SQL 错误。
4. 验证 `_supabase` 库、角色权限、Storage 对象引用及代表性音频／文件。角色脚本涉及 Supabase 内置角色，恢复到新集群前检查已有角色，不能在运行集群盲目重复执行。
5. 只有明确需要正式恢复并已确认恢复时间点，才安排维护窗口，停止业务写入并按当时 compose、配置、镜像 ID 恢复正式库、文件和服务。不能向运行中的 PostgreSQL 数据目录覆盖 dump 或复制其活动物理文件。
6. `/opt/icao/runtime` 等旧路径是兼容入口；恢复到新目录布局时先核对链接、挂载与配置路径。所有运行服务必须指向同一套恢复数据。
7. 验证数据库、登录、API、Storage Range 请求和业务记录。确认测试环境仍独立。恢复后重新设置下一次备份时间，不能盲用快照里旧的 systemd 截止时间。

恢复集只保留最近一次成功结果。新备份验证完成后才替换旧备份；失败不覆盖上一次恢复集。

## 验证容器的资源与证据

当前工具绑定本机已核实的 PostgreSQL 镜像、ICU 排序规则及 `/dev/vda` 父设备。PostgreSQL 上限 3 GiB、API 检查客户端 512 MiB，各限 1 CPU 且禁止 swap；磁盘读写限速分别 32/24 MiB/s、800/400 IOPS。独立 systemd transient watchdog 上限 128 MiB / 0.1 CPU，禁止 swap，并核对其 cgroup 不隶属于父备份服务。每个实例启动前保留至少 5 GiB 主机内存及磁盘余量；运行时监督余量、所属进程身份及最长运行时间。资源上限是保守起点，不能代替实际吞吐及正式服务健康观察。

`/opt/icao/maintenance/isolated-postgres/<run-id>/state.json` 留下内核限额、退出、OOM、资源及清理证据；故障日志仅存同目录 `diagnostic-*.log`，每份最多 64 KiB、最多 8 份，权限 0600。日志可能含数据库敏感信息，不可复制到聊天或 Git。验证失败、OOM、超时或无法确认清理时不得发布新恢复集。更换正式 PostgreSQL 镜像、locale 或磁盘布局后，必须先更新并实测对应资源契约，不能绕过检查。

`pg_net` 为完整扩展恢复预加载，但后台 worker 固定连接独立集群空白管理库 `postgres`、batch_size=0；恢复目标始终为 `icao_*`，并保留无网络边界。`pg_cron` 的任务执行关闭。不会把正式环境全部 preload 插件无差别搬入验证进程。

默认 SQL statement 超时为 20 分钟；演练 before/after 两次指纹连接各为 45 分钟，因为单个 DO 包含所有表的累计扫描。隔离任务总期限为 3 小时，超时后精确清理；watchdog 额外保留 100 秒清理余量。预算记录在 state/演练证据中，资源硬限额不变。超过预算仍失败，不跳过表、摘要或恢复验证。
