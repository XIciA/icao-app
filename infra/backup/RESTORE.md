# 本机正式环境恢复说明

本目录是一份正式环境恢复集。`manifest.json` 中的 `restore_verified` 表示正式 postgres dump 已在唯一临时数据库完整恢复并核对业务数据，随后删除了临时库；不表示曾覆盖正式环境。

## 内容

- `database/icao-*.dump`：正式业务数据库；`_supabase.dump`：Supabase 内部数据库；`roles.sql`：角色及权限（包含敏感认证信息）。
- `storage.tar`：全部正式 Storage 文件及其 xattrs／ACL。不是测试文件副本。
- `configuration-and-files.tar`：正式运行配置、必要源码和其他业务文件、被引用的 compose 文件、Docker 命名卷配置和系统服务配置。排除活动 PostgreSQL 数据目录和历史发布目录。
- `containers.private.json`：恢复当时的正式容器镜像、环境、挂载和网络设置。包含密钥，只能 root 读取，不可复制到日志或聊天。
- `manifest.json`：文件大小、SHA-256、完成时间及 Docker 恢复镜像引用。镜像由同机 Docker 的 `icao-backup:*` 标签保留，与运行镜像共享文件层，不另存一套镜像包。

## 恢复顺序

1. 先核实清单全部文件 SHA-256，检查清单内所有镜像 ID 在本机仍存在。备份只有服务器本机副本，不能保证磁盘损坏后的恢复。
2. 在隔离目录解包验证，GNU tar 必须带 `--xattrs --acls --numeric-owner`。不直接对运行中的正式目录解包。`configuration-and-files.tar` 中路径以主机根目录为基准；`storage.tar` 中路径以正式 Storage 根目录为基准。
3. 使用匹配的 Supabase PostgreSQL 镜像，在隔离数据库恢复 `icao-*.dump`。现有 `restore-isolated.sh` 会创建唯一临时库并执行完整恢复检查。使用服务器内的受保护密码环境，不把密码放入命令参数。
4. 验证 `_supabase` 库、角色权限、Storage 对象引用及代表性音频／文件。角色脚本涉及 Supabase 内置角色，恢复到新集群前检查已有角色，不能在运行集群盲目重复执行。
5. 只有明确需要正式恢复并已确认恢复时间点，才安排维护窗口，停止业务写入并按当时 compose、配置、镜像 ID 恢复正式库、文件和服务。不能向运行中的 PostgreSQL 数据目录覆盖 dump 或复制其活动物理文件。
6. `/opt/icao/runtime` 等旧路径是兼容入口；恢复到新目录布局时先核对链接、挂载与配置路径。所有运行服务必须指向同一套恢复数据。
7. 验证数据库、登录、API、Storage Range 请求和业务记录。确认测试环境仍独立。恢复后重新设置下一次备份时间，不能盲用快照里旧的 systemd 截止时间。

恢复集只保留最近一次成功结果。新备份验证完成后才替换旧备份；失败不覆盖上一次恢复集。
