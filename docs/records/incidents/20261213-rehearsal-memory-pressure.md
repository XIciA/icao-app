# 2026-12-13 迁移演练内存压力与恢复记录

本记录保存本轮事实与验证边界，不增加长期规则。

## 影响与当前状态

本轮 1.3.3 正式发布前的迁移演练，在与正式数据库相同的 PostgreSQL 集群中建立临时恢复库，并执行完整数据指纹检查。该演练查询消耗了约 10.9 GiB RSS，宿主机内存和交换空间接近耗尽，正式与测试服务访问发生中断。

2026-12-13 05:24:57（北京时间）正式 API 的数据库就绪检查恢复正常，05:25:17 公网检查返回 200。05:34 再次检查，正式网页、运营后台页面及就绪检查均与事故前状态一致。正式登录服务健康检查也返回 200。

本轮正式迁移和部署均未开始。正式迁移账本仍为 61 条；API 继续运行 `sms-login-20261210-e895534b`，运营后台继续运行 `operations-data-20261201-59ac5d15`。没有用备份或测试库覆盖正式库。

## 已确认事实

- 发布工具源码：`f0211764dea58c094983a6d3c3374104367070c4`。
- 03:59 开始发布前准备。新完整备份于 04:26 完成，已通过恢复验证；该备份保留。
- 04:49 正式 API 仍健康。04:57 前后开始观察到 HTTPS TLS、SSH banner 及已有数据库隧道超时；实际影响开始时间只能确定在这两次观测之间。
- 05:10 的延迟返回指标显示：宿主机总内存 15,066 MiB、可用约 204 MiB；2,047 MiB 交换空间已全部使用；一分钟负载约 140。
- 进程检查确认，本轮隔离库的指纹 `DO` 后台进程 PID 3376359 占用 11,446,820 KiB RSS。其内核栈位于 `swap_readpage` / `swapin_readahead`，状态为磁盘等待。
- 对精确匹配本轮隔离库身份的进程先发送 SIGINT，再发送 SIGTERM。远端确认信号已发送，但进程未及时退出、内存未释放。
- 经再次核验完整进程标题和 RSS 后，仅对该演练后台进程发送 SIGKILL。没有杀死 postmaster、重启容器或重启整台服务器。
- 随后服务器恢复响应，数据库完成原地恢复；该进程消失，可用内存回升至约 11 GiB，`pg_is_in_recovery()` 返回 false。
- 05:32 在取得原演练互斥锁、确认无连接及容器引用后，删除本轮临时恢复库、临时源码与环境文件及未被引用的演练镜像。清理结果已验证，磁盘可用空间约 24.7 GB。

本次强制终止可能使同一 PostgreSQL 集群的现有会话断开，未提交事务回滚。健康检查恢复不能证明中断期间没有用户请求失败；不得把本记录表述为用户体验全程未受影响。

## 根因判断与复现边界

已确认的发布工具缺陷是：临时数据库只有数据名称隔离，没有独立 PostgreSQL 进程、内存上限和故障影响范围；指纹查询的大量内存分配因此影响了正式服务。`work_mem=4MB` 未能限制这类内存分配。正式镜像的 `pg_jit_available()` 为 false，不能归因于 LLVM JIT。

本机使用经校验的 PostgreSQL 17.6 官方源码构建，进行了受限合成验证。单条高压缩嵌套 JSON 的存储大小约 0.49 MB、规范文本约 16 MB，旧逐行 JSON 对象重建路径达到约 905 MiB RSS 后被保护阈值终止。该实验确认大量 JSON 节点的单行重建可以造成显著内存放大；没有证明正式查询的全部 10.9 GiB 来自同一个分配点，也没有复现正式用户数据。

逐列生成相同规范 JSON 文本的原型，将同一合成样本的峰值从约 663 MiB 降至 222 MiB，已完成变体的汇总 MD5 一致；8,210 次类型和 JSON 边界对照无差异。当前实现已接入原有 0042 / 0045 / 0050 批准转换规则，并通过相应正反例；之后另行完成了下文所列真实完整备份恢复与迁移保持性验证，不以合成结果替代整链证据。降低内存使用也不能代替独立实例的硬资源限制。

## 隔离修复的实测进展

首轮合成实测使用的 `isolated-postgres.py` SHA-256 为 `091173e0d173dba555a350ed3c1a6c7d46bfa79ce2baf8ed6a9278d89891130a`；以下各轮按实际源码分别记录，均未安装为正式备份工具。使用与正式一致的不可变 PostgreSQL 镜像启动独立 postmaster 和临时数据目录；不连接正式容器网络、不发布端口、不挂载正式 PGDATA/WAL，备份只读挂载。

- 06:00，真实容器的角色及 ICU 语言环境核对、三行合成数据完整 dump/restore 和摘要一致性通过。API 镜像客户端只能访问共享的私有 loopback，`db` 指向 `127.0.0.1`。
- 内核证据确认 PostgreSQL 内存上限 3 GiB、swap 上限 0、CPU 1 核；磁盘读取 32 MiB/s、写入 24 MiB/s、读取 800 IOPS、写入 400 IOPS。客户端内存上限 512 MiB，启动前还保留宿主内存及磁盘余量。
- 06:08 前后，分别主动触发客户端 OOM、独立 PostgreSQL 后台 OOM，命令均失败且被记录，资源清理验证为 true；停止入口拒绝把失败运行记为成功。PostgreSQL 场景的内核 `memory.events` 记录 `oom_kill=1`，swap 保持 0。
- 父进程直接退出场景中，监护进程约 2 秒后清理精确标记的实例。三个故障场景后的正式 API 检查均返回 200，版本仍为旧正式版；这只证明各次观测结果，不等于完整业务验收。
- 此轮普通父进程退出未覆盖 `systemd` 服务整组终止。后续改用独立 transient service，并另行进行了整组 SIGKILL 实测，结果见下节。

上述合成验证不是完整正式快照恢复。真实完整备份恢复及迁移前后全表指纹校验的结果分别记录；未完成前不进行正式切换。

### 已完成的生命周期与恢复验证

后续真实主机故障矩阵使用 helper `b40d57aa610cc943fdb374ffa8dc85bcfee7ff04c72c02a4e75039b2a4a83c1e`，不能将该批结果表述为之后每个版本均已重复执行。

- 独立 systemd watchdog 的 cgroup 已核验；向专用合成父 unit 整组发送 SIGKILL 后，watchdog 继续运行并按 `owner_exited` 清理，`cleanup_verified=true`、无 OOM。
- 客户端 OOM、独立 PG backend OOM、普通 owner exit 三个场景均通过；OOM 被记录，CLI 拒绝将失败运行标成成功。owner exit 约 3 秒后完成清理；各次正式 API 观测均为 200，版本保持 `sms-login-20261210-e895534b`。
- 07:13:41，完整 `_supabase` 备份恢复通过，数据库 owner 为 `supabase_admin`；清理验证为 true、无 OOM，原备份未改动。
- 测试备份于 07:15:58 至 07:36:56 完成独立完整恢复，07:37:13 完成检查及私有输入清理。原备份身份保留，未删除原备份。该次角色快照来自当时测试集群，不能证明其与 05:32 备份瞬间的角色目录完全一致；数据检查为恢复快照内的非空汇总，没有与稍后仍在变化的在线行数作等同判断，也不是正式迁移前后指纹验证。

### 首次完整快照验证的超时与最小预算修正

helper `9aeb9ad80864920d19166894b4482de8be235c9fa38207fa660d476c02c63a08`、rehearsal `2aca35f7c2ada9a30fa18bded16c7d378c91b2896c4834b7a8df8849bb2c4143`、SQL helper `60741b1957a33a663861ba87cfab5df6112d7654c579fa92de87653e4afce76e` 的首轮完整正式快照验证：

- 06:17:43 至 06:47:14 完成完整恢复。
- 06:47:17 至 07:07:17 的 before 多表指纹 `DO` 达到 `statement_timeout=1200000`。私有诊断确认由 statement timeout 取消，当时执行关系为 `public.sync_mutations`；不能据此判断全部 20 分钟均消耗在该表，也没有据此确认扫描或排序的具体占比。
- 此次没有 OOM 或 swap 使用，`cleanup_verified=true`，正式 API 仍返回 200。完整演练状态为失败：恢复阶段成功不能替代迁移和最终 before/after 指纹通过。

提交 `d9ceba8deebd2d320c0fcd88698af78984ad2cad` 仅调整时间预算：before/after 两次指纹连接各 45 分钟，因为每个 `DO` 会累计扫描全部待保持表；隔离实例内的普通 SQL 仍默认 20 分钟。隔离实例从启动起总期限为 3 小时，watchdog 另留 100 秒清理余量。内存、禁用 swap、CPU、I/O、临时文件与宿主余量限制均未调整，完整数据、owner/ACL、schema、批准转换及原摘要算法未简化。

该预算补丁本地 Python 57 项通过；Node 103 项中 102 项通过、1 项既有大 payload opt-in 压力测试未重复（此前已经通过且本次未改摘要实现）。本机已有 PG17.6 的缩比测试证明专用连接超时不污染后续普通查询。完整 CI run `49039100668` / job `150840954332` 通过。该预算随后通过下述完整快照实测；这是本次数据规模与资源限额下的结果，不保证未来更大快照仍有相同耗时。

### 新预算下的完整验证结果

07:40 启动新一轮完整验证，使用 helper `d3f0df5e63db3999311045673acbf2a55347100e687e4d3495ffd21fde5bbe12`、rehearsal `052414be6a3bcc5acb361bdeed267a84ca2ce3902b37eac9d67d2b8428761bc2`、SQL helper `60741b1957a33a663861ba87cfab5df6112d7654c579fa92de87653e4afce76e`、一次性 harness `4ecf955ada5df19e8f4d2ac8aeb08df38ff2a98f5bad063681385ebd2321f353`。

本轮最终结果为 `verified`，实际读取下载后的 `full-d3-result.json`、`full-d3-cleanup.json` 与 `full-d3-verification.txt` 核对：

- 07:40:10 至 08:10:16 完成完整快照恢复，约 30 分 6 秒。
- 08:10:16 至 08:49:24 完成原脚本的 before 指纹、实际隔离迁移、after 指纹及其余 schema/数据契约检查，合计约 39 分 8 秒。隔离计划由 `61:6:0` 变为 `67:0:0`；这是隔离恢复库结果，正式库没有执行迁移。
- 101 张原有表全部保持；缺失原表、指纹差异、缺失 schema 契约、未验证约束及不应存在的 device digest 列均为 0。未跳过表或放宽批准转换、原摘要与 owner/ACL 校验。
- 08:49:24.677 完成清理，`cleanup_reason=normal`、`cleanup_verified=true`，没有本次目标容器残留；无 OOM、swap 为 0。实例记录的总期限为 10,800 秒，watchdog 上限 10,900 秒。
- 全过程约 69 分 24 秒。64 次按分钟记录均观察到正式 API 200、旧正式版本不变；这证明观测时点的可用性，不等于所有用户业务请求均经过验收。

本轮实际验证已覆盖完整快照恢复、真实候选增量迁移、前后全表保持性与精确清理。故障矩阵使用先前 b40 版本，新 d3 只增加时间预算，未将其描述为故障矩阵重跑；d3 完整链验证包含新的独立 watchdog 启动与正常清理。资源隔离修复通过验证不代表正式工具已安装、正式迁移已执行或 App 已发布。

## 发布与恢复义务

- 原自动正式迁移入口在维护窗口结束前被冻结，随后于 05:21 终止，不能在恢复后自动继续正式切换。
- iOS 与 Android 1.3.3（3596187）候选已保留；截至本记录阶段，未上传 Apple、未提交审核、未替换官网正式 APK，正式网页也未更新。
- 04:36 为减少并发 I/O 暂停了测试备份 timer，保留之前有效备份。05:32:42 在清理完成后补跑一次测试备份；新备份的目录读取、SHA 计算及发布全部成功，日志、校验文件与文件大小一致。05:42:29 恢复 timer，状态为 enabled / active / waiting，下次执行时间为 2026-12-14 04:33:25。没有遗留 partial 文件，测试备份恢复义务已完成。
- 后续演练必须先完成本轮资源隔离修复及相应验证，再按用户授权时间执行正式切换。本条仅记录本任务后续工作，不是新增长期审批或发布规则。

## 证据位置

本机发布证据目录：`/Users/zhouyide/Desktop/icao-learning-upgrade/.generated/testing-delivery/.generated/audio-final/`。

- `availability-incident-20261213.json`：故障、信号、恢复观测。
- `production-window-apply-abort.json`：正式自动切换入口已终止。
- `production-rehearsal-cleanup-20261213.json`：临时资源精确清理。
- `production-public-recovery-20261213.json`：恢复后的公网状态与旧版本标识。
- `testing-backup-resume-20261213.json`：补跑备份成功与定时器恢复。
- `production-current-backup-manifest.json`：保留的完整备份与恢复验证清单。

合成实验报告位于 `/Users/zhouyide/Desktop/icao-migration-fingerprint/.generated/fingerprint-performance/`，包括 `pg17-report.md`、`large-nested-report.md` 和 `low-memory-report.md`。这些报告不含正式用户内容。

隔离实测证据：`.generated/audio-final/isolation-smoke/result-091173e0-69ea1448.json`、`failure-result-091173e0-16324b23.json`；远端只读备份验证材料保存在 `/opt/icao/maintenance/evidence/`，不将正式用户内容或角色密码导出到仓库。

后续隔离证据也位于上述本机发布目录的 `isolation-smoke/`：

- `systemd-parent-b40-result.json`：父 unit 整组 SIGKILL 后的独立监护与精确清理。
- `failure-b40-result.json`：客户端 OOM、PG backend OOM、owner exit 及各次正式健康观测。
- `internal-b40-result.json`：内部数据库 owner 与完整恢复、原备份未改动。
- `testing-backup-b40-result.json`：测试备份完整恢复及角色/行数验证边界。
- `full-20261213-0620-result.json`、`full-20261213-0620-cleanup.json`：首次完整恢复后指纹超时的失败与清理证据。

新预算全量验证的远端私有证据目录为 `/opt/icao/maintenance/evidence/isolation-full-20261213-0740/`；最终 `result.json` 为 `verified`，清理证据确认正常完成。对应下载文件为 `isolation-smoke/full-d3-result.json`、`full-d3-cleanup.json`、`full-d3-resources.jsonl`、`full-d3-verification.txt`。私有 SQL 日志、角色信息及用户内容不进入本记录或 Git。
