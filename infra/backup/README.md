# 生产环境本机完整备份

长期规则见 [服务器存储与备份](../../docs/rules/server-storage-and-backup.md)。2026-12-01 用户确认每 20 天自动备份一次，仅保留一份有效恢复集。

- `backup-postgres.sh` 是兼容现有发布／迁移流程的统一入口，实际由 `backup-production.py` 创建完整备份。
- `/opt/icao/backup/latest` 指向唯一已验证快照；其中包含正式 PostgreSQL 与 `_supabase` 数据库、角色、业务文件、配置、容器恢复信息和校验清单。快照和私密配置仅 root 可读。
- `/opt/icao/backups/postgres` 是 `latest/database` 的硬链接兼容视图，共用同一文件 inode，不额外占用一份数据库空间；保留真实目录以满足迁移安全校验。
- 实际运行镜像使用 `icao-backup:<内容摘要前缀>` 固定引用，仍由 Docker 共享保存；不复制镜像层。恢复时必须同时保留清单中的镜像。
- 每次成功后，把“完成时刻 + 20 天”的 UTC 日期写入 systemd timer 的 `20-day-schedule.conf`。这是跨月份、跨重启的实际截止时间。开机仅检查是否到期，不提前备份；关机错过的截止时间由 `Persistent=true` 补执行。
- 失败保留旧备份，systemd 一小时后重试；并发操作由原有备份锁排他保护。空间预检包含新文件副本、数据库 dump、隔离恢复库和 5 GiB 运行余量。
- 新备份必须通过校验和、文件归档检查、Storage 内容和扩展属性对比、正式数据库隔离恢复验证，才切换 `latest` 并删除前一代。隔离恢复不覆盖正式库。
- Storage 归档保留 `user.supabase.cache-control`、`user.supabase.content-type` 等扩展属性。恢复使用 GNU tar 的 `--xattrs --acls --numeric-owner`，且先在隔离目录检查文件和权限。
- `containers.private.json` 包含私密运行配置，只可在服务器内受保护地用于恢复，不能输出到聊天或普通日志。
- 主机部署路径、恢复步骤和实测容量见当次存储整理记录。备份不包含测试库，也不启动异机同步。
- 同盘备份不能抵御系统盘损坏、实例误释放或账号不可用；数据恢复点最多落后接近 20 天。

## 正式生产迁移

- 正式迁移只使用已经合入且完全等于干净 `origin/main` 的源码。先运行
  `./scripts/rehearse-production-migrations.sh`；该演练会备份生产数据库、从生产 migration ledger 只读取得
  实际 `applied:pending:drift` 起点，并仅在隔离恢复库执行候选迁移。把演练输出的实际起点显式设置为
  `ICAO_PRODUCTION_MIGRATION_EXPECTED_PRE_PLAN`。
  随后运行 `./scripts/apply-production-migrations.sh --print-confirmation` 获取与完整提交 SHA、实际起点及
  当前提交 Drizzle journal 唯一终点绑定的一次性确认文本；确认文本必须原样放入受控的
  `ICAO_PRODUCTION_MIGRATION_CONFIRM` 环境变量后才允许正式执行。
- `./scripts/apply-production-migrations.sh` 在接触生产迁移前会自动重新执行同一提交的完整隔离演练：
  新建生产备份、校验 SHA-256、恢复到唯一隔离数据库、应用候选迁移、比对既有表指纹并清理隔离资源。
  备份或演练证据超过30分钟、预期计划不一致、来源改变、目录或文件所有者/权限异常、符号链接、并发
  备份/演练/发布，以及任何证据不完整都会失败关闭。
- 脚本没有默认迁移计划，也不接受手工覆盖迁移终点。生产实际起点必须来自同一候选提交的只读 ledger
  计划；终点由该提交的 `services/api/drizzle/meta/_journal.json` 动态推导，并要求
  `applied + pending = journal.entries.length`、`drift = 0`。生产状态发生变化时必须重新演练、重新读取
  起点并重新生成确认文本，不得沿用旧确认。
- 成功或失败证据以 root-only 的原子文件写入
  `/opt/icao/runtime/production-migrations/evidence`。成功必须同时满足迁移账本已是当前版本、隐私和商业
  schema 合约通过，以及本轮临时文件和镜像清理完成。代表性业务行数和认证用户数只作为并发活动下的
  非权威观察值；数据保持性的权威证据来自隔离演练对迁移前既有表的指纹比对。
- 正式迁移开始后的失败绝不自动把备份覆盖回生产。先按失败证据给出的 `restore-isolated.sh` 命令再次
  验证备份可恢复，再由单独授权选择向前修复或正式恢复；正式恢复必须另行制定、审计和确认目标，不能
  把隔离恢复命令改成生产数据库目标。
- 确认文本不是密码，但生产数据库密码、签名密钥、证书和环境文件仍只保存在受保护环境中，不进入命令
  参数、仓库、日志、证据或聊天。
