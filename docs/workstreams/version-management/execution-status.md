# 版本管理实施记录

## 历史入口、加载恢复与正式发布准备：2026-12-11

本轮实现已通过 PR [#455](https://github.com/XIciA/icao-app/pull/455) 整合 develop。业务候选精确提交 `1d9041e05a9085f97dbb410df38518249f203d63`；原主目录旧 develop `21461210` 的未提交修改及独立 8081 UI 服务保持不变。

### 实现与检查

- AI 对练首页、进行中练习/模考、结束报告统一右上角历史入口；历史查看使用独立只读数据，不切换当前会话 owner，防止晚到请求和删除结果覆盖当前练习。
- 共享错误链保留 HTTP 状态和业务错误，分别处理登录、明确会员不足、其他权限、网络/超时、繁忙、内容不存在、正常空态及未知异常。登录/会员/重试按钮接入现有真实入口，导航前保存已有输入和录音，保存失败留页；未知异常指向现有意见反馈。实际模块、平台变体和验证边界见[覆盖清单](release-readiness-20261211/error-coverage.md)。
- Antigravity 实际 `/teamwork` 启动 Gemini 4 Neon High 的研究与客户端实施；后续界面切换为 Neon Extra High、Hydrogen High。Codex 独立审查 diff，定向要求修正并补齐语音错误 cause、资源恢复、原生文章 hook 与晚到历史请求保护。容量代理限定负责语音连接和上传准入，最终整合部署由 Codex 串行执行；Gemini 已结束写入。
- [PR CI](https://github.com/XIciA/icao-app/actions/runs/48612954019) 和 [develop CI](https://github.com/XIciA/icao-app/actions/runs/48614570134) 均成功。最终客户端 346 套件 / 2,469 测试，API 105 文件 / 967 测试通过，保留原有 1 文件 / 3 测试跳过；类型、lint、环境隔离、数据库权限合同和 EdgeOne 导出通过。
- main `e895534bee576260414e1e700e7c51976de9dbb9` 的短信、运营数据、存储/备份及宣传课程有效业务变化已在候选有等价实现；漏入的 `59ac5d15` 已验证备份复用修复定向补入，4 项回归通过。没有整分支覆盖、复制正式配置或将候选合入 main。

### 测试环境与真实业务

- 统一交付源码：`/Users/zhouyide/Desktop/icao-learning-upgrade/.generated/testing-delivery`，构建时干净且与实时 origin/develop 一致的 `1d9041e0`。网页 [8085](http://127.0.0.1:8085)、受保护工作台 [48327](http://127.0.0.1:48327)、后台 [8301](http://127.0.0.1:8301) 均可访问。工作台网页版本 `1d9041e05a`，API `testing-1d9041e05a90`；现有 70 个测试身份保留。
- LaunchAgent `com.icao.teaching-workbench` 从上述源码启动并保活工作台、网页和测试后台；受保护入口沿用 `~/.config/icao-private/teaching-workbench` 的现有代理。重启电脑后由现有 LaunchAgent 恢复，不需要启动原主目录的旧源码。[运行证据](release-readiness-20261211/runtime-delivery.json) 含进程工作目录及健康检查。
- 测试 API 镜像 `sha256:04119d998be0390bf656af84f82488d6d2b050b105dfb8bf51d54090ff9dc7fa`，发布归档 SHA-256 `39f0599cd6fb8a6def3a1308333aee4d22fb5fa5483d9512ce733af7251af023`。测试迁移 67 条，pending/drift 均为 0；此次未新增迁移。身份、数据库和存储保持独立测试归属。
- [真实业务验证](release-readiness-20261211/business-live.json) 通过：五题库分页、普通/有效/到期会员、非会员型 403、401/404、历史持久化及跨账号隔离、私有录音上传/同步/签名播放、教学问答及幂等、作业、社区撤回恢复、反馈回复和权限。
- 第一次业务脚本因缺少管理员审批 reason 被 API 正确拒绝；只修正隔离验证脚本后重跑成功。两批合计清理 3 个临时账号；成功批次 2 个账号和 3 个私有音频对象已清理，原有工作台账号未改动。[清理证据](release-readiness-20261211/business-cleanup.json)；真实 AI 验证另由原脚本清理临时数据。
- 浏览器实查：旧历史报告展开无编辑/分析/重答操作，返回后当前对练仍为原空闲状态；有效账号可进入热点学习，普通账号跳到带原学习返回地址的会员页；后台、工作台加载正常。截图保存在交付源码 `.generated/readiness-20261211/history-readonly.jpg` 与 `membership-return.jpg`。未以浏览器结果替代用户真机录音/通话验收。

### TestFlight

**1.3.3 / 3596186 已可安装**，测试环境，精确业务源码 `1d9041e05a9085f97dbb410df38518249f203d63`，Bundle ID `com.readyoufife.ios`。2026-12-11 02:43（北京时间）Apple 回读 `VALID / IN_BETA_TESTING`，现有内部“测试”组 `hasAccessToAllBuilds=true`，未过期；[Apple 证据](release-readiness-20261211/apple-status.json)。没有提交外部 Beta 或 App Store 正式审核。

归档、导出、签名、环境、隐私/SDK 审计和 Apple 校验/上传均成功；[制品证据](release-readiness-20261211/testflight-candidate.json)、[归档审计](release-readiness-20261211/ios-archive-audit.json)。IPA SHA-256：`4c70b271f518af83e257bdc6b9b972a59af1ed9405a10094e59a31da320ccd22`。Apple 唯一非阻断提示为 2027 年 4 月起要求 iOS 27 SDK，当前 iOS 26.2 SDK 构建已接收；后续跨到该期限的发布需升级构建环境。

测试 annotated tag：`release/ios-testflight/v1.3.3-b3596186-testing`，固定上述业务提交。安装入口是已加入内部组用户 iPhone 上的 TestFlight → Read You 5 → 1.3.3（3596186）。用户真机重点验收通话中打开历史再返回、录音保存/回放、权限跳转返回及断网恢复；不得以 Apple 可安装替代用户确认。

### 容量、费用与正式发布准备

- 本机 100 路/60 秒 289,800 分片；服务器无外网、1 CPU/768 MiB 的 100 路/65 秒 321,900 分片全部返回，无提前断线，P95 15.52 ms，RSS 113 MiB。真实本机 PostgreSQL 100 账号/5 连接/耐久开启，35 秒 1,200 次结算、100 次续检及 8 项账本断言通过。[容量审查](release-readiness-20261211/capacity-audit.md) 明确区分模拟供应商与真实数据库。
- **100 人真实供应商语音未验证。** 当前服务器 4 vCPU/16 GiB、公网峰值 100 Mbps；100 路持续 PCM/base64 的理论出口约 85.3 Mbps，余量不足以保证真实体验。供应商账号并发额度尚无法读取；默认 10 路保护保留。服务器真实钱包混合压力、20 分钟耐久及 100 路真实供应商不在已证明范围内，不因模拟通过自动提额。
- [真实 AI 检查](release-readiness-20261211/ai-live-usage.json) 已通过：6.59 秒 ASR 一次，语法点评/润色各一次；DeepSeek 总计输入 430、输出 206 token，无追加重试。按官方价格保守估算合计不超过 **0.04 元**，不是结算账单；一次性预算预留 9 元，总授权上限 20 元。[费用证据与价格来源](release-readiness-20261211/paid-test-cost.json)。未充值或购买资源。
- [发布准备](release-readiness-20261211/release-plan.md) 已记录组件、精确业务候选、正式配置差异、旧客户端边界、61→67 迁移演练、当次备份、发布顺序和失败处理。最终候选迁移与 12 月 9 日演练版本相同；当前正式数据继续保留，不使用测试库覆盖。正式实时语音开关和凭据需在正式授权后定向补齐。
- [正式组件只读前后核对](release-readiness-20261211/production-unchanged.json)：API、Ops API/Web、网关、数据库、身份、存储共 7 个组件的容器 ID、镜像及启动时间均未改变。没有正式配置写入、迁移、部署或 App Store 提交。

状态：代码检查通过；develop 整合完成；测试环境部署与真实业务验证完成；TestFlight 已可安装；**用户验收尚未完成，正式发布未执行**。用户验收后下一条明确上线指令可进入已准备流程，但仍需当日备份、正式配置构建与平台处理；现有迁移包含短暂写入排空，不承诺未经验证的零中断。

更新时间：2026-11-28（北京时间）

## 与需求讨论任务的分工

用户最新明确：另一条任务负责需求讨论，可以只读审查代码，但只修改需求文档；本任务负责已确认方案的代码、配置、验证和清理。
本任务不再编辑共享的《icao-app版本管理需求文档.md》。此后的执行状态只写本实施记录。
`requirements.md` 是实施开始时的 V1.5 快照，不与另一任务竞争维护；新的需求以用户确认后的当前需求文档为准。
本任务不把另一任务的文档修改当作源码冲突，也不覆盖其更新。
尝试使用任务列表接口定位另一任务时接口报错；尚未实际发出协调消息，不能声称已经通知对方。

## 已完成的本地工作

- 基于核实的远端 main `7207bb90` 创建独立干净副本；本地 main / develop 同点起步。
- 实施分支 `feature/version-management`，当前提交 `ac9241f360e62874533073625118d1dac57a167a`。
- 分支规则、CI 范围、测试环境选择与正式候选校验已完成本地修改。
- 15 项针对性测试、发布配置检查、TestFlight 合同检查、shell 语法检查和差异格式检查通过。
- 清理 16 项已过时的 APK / IPA / Xcode 归档，合计 2,106,009,305 字节；保留源码补丁、验收材料及正式资源。
- 完整副本、可应用补丁和 Git bundle 已保存；原目录业务代码与 Git 元数据未重置。

## 交付位置

- 源码：`.generated/version-management-20261127/source/`
- 补丁：`.generated/version-management-20261127/version-management.patch`
- Git bundle：`.generated/version-management-20261127/version-management.bundle`
- 基线、校验摘要与提交记录：本目录 `handoff.json`、`production-baseline.json`、`local-cleanup.json`。

源码副本中只有 main、develop、feature/version-management 三条本地分支；没有伪造远端 develop 跟踪引用。
远端权限可用后，先读取真实 main 和其他任务的新修改，再正常整合补丁/分支，不能直接覆盖需求文档或强推。

## 尚未完成

- 服务器 SSH 连接被执行环境拦截：Operation not permitted。
- GitHub 插件无写权限；已通过本机 gh 创建远端 develop。实施分支仍因缺少 workflow scope 未推送。
- 原目录的 Git 元数据为只读；未对原 main 强制重置。
- 尚未部署独立测试 API / Supabase / 数据库，尚未核实或整理服务器备份，尚未清理服务器或原目录历史分支。
- 尚需完成客户端缓存和待同步记录的环境隔离，以及在线验收脚本的环境选择。测试发布暂时停止，不能自动落回正式服务。
- 未上传测试包、未执行全量 CI、未部署正式版本或修改正式数据库。

用户已给予执行授权；以上是当前会话实际访问能力与未完成工程项，不是等待用户重复确认。


## 权限排查与远端进展（2026-11-27，后续）

- 已确认本机 gh 登录 XIciA，仓库权限含 push / admin；原 GitHub 插件 403 不代表账号无写权限。
- 已通过本机 gh 成功创建远端 develop，指向 7207bb90775f9e91d7c0943c6af39af5770cbc6e，与远端 main 同点起步。
- feature/version-management 推送被 GitHub 拒绝：现有 OAuth 登录缺 workflow scope，不能更新 .github/workflows/ci.yml。此次推送未成功，未合并代码。
- 曾启动 gh auth refresh 官方设备授权流程；交接时已取消旧等待进程，最后核实仍缺 workflow scope。新会话需要时重新启动授权，不复用旧验证码。
- SSH 仍报 Operation not permitted；受支持的 require_escalated 请求也被执行器拒绝，明确原因是 sandbox_approval=false、request_permissions=false。
- 只读检查发现用户本机 config.toml 默认已经是 danger-full-access / never，但当前任务的有效执行策略仍是 workspace-write / restricted network；两者不一致。未修改客户端安全配置。
- 已查官方权限文档：桌面客户端的会话权限入口在输入框下方；可用选项取决于当前模式与策略。需要用户在受支持的界面调整当前任务权限，不能通过聊天文本授权或工具绕过当前限制。


## 已完成本地会话交接

用户决定新开本地会话。完整交接见 `LOCAL-SESSION-HANDOFF.md`；实施提交、补丁和 bundle 都已保存并校验，交接副本另存 `handoff-artifacts/`。再次核实远端 main 与 develop 均为 7207bb90，远端 feature/version-management 尚不存在。原会话不继续编辑共享需求文档。

## 本地接续：2026-11-27 19:00 北京时间

- 已通过密钥 SSH 连通 `readyoufife-prod-01`；生产 API / Ops / Supabase 容器健康，未重启。
- 用户完成 GitHub 官方授权，`gh auth status` 已确认 `workflow` scope；已有两个实施提交已推送到 `origin/feature/version-management`。main/develop 仍是 `7207bb90`。
- 备份 timer 最近一次 03:43 成功；另外生成本次迁移快照 `/opt/icao/backups/version-management-20261127/icao-20261127T105039Z-3021373.dump` 及 SHA-256 文件。
- 阿里云已新增 `test-api.readyoufife.com` / `test-cloud.readyoufife.com` A 记录，指向现有 ECS；原生产记录未改。域名配置截图在 `.generated/version-management-20261127/dns-testing.jpg`。
- `/opt/icao/testing` 已创建独立密钥、Compose、内部隔离网络及独立数据库容器；其余服务尚未启动，正在准备完整快照恢复和独立文件复制。
- 在现有 feature 副本完成客户端 SQLite、IndexedDB、Keychain、录音、会员内容文件目录的 testing 命名空间改动（尚未提交）；正式名字保持兼容。初步切换与清理测试、相关存储/认证/录音测试通过；类型检查通过。
- 完整 `pnpm check:ci` 已在独立副本启动，结果待核实。未生成 TestFlight、未发布正式版。

## 本地接续：2026-11-27 19:30 北京时间

- SSH 及 GitHub workflow scope 均已实测恢复；实施提交已推送 `feature/version-management`，草稿 PR #375 指向 `develop`。`main` 仍为 `7207bb90`，正式产品未发布。
- 独立测试栈已从正式快照 `/opt/icao/backups/version-management-20261127/icao-20261127T105039Z-3021373.dump` 恢复，SHA-256 校验通过。快照含 647 个 Auth 用户、18,053 条学习记录、118,379 条卡片状态及 61 条迁移账本。文件独立复制，无正式目录复用或硬链接。
- 测试 API `https://test-api.readyoufife.com`、测试 Auth/Storage `https://test-cloud.readyoufife.com` 均已配置 DNS 和有效 HTTPS。正式网关原内容完整保留，只追加两个测试虚拟主机并平滑 reload。
- 测试容器使用独立内网 `172.30.244.0/24`，固定测试 API `.10:3101`、Kong `.11:8000`；无对外路由。初始化角色密码、角色授权及内网入口已按实机结果修正。
- 真实测试号码登录、账号身份、会员查询、文档/学习记录/卡片状态同步、公开文件读取、测试令牌被正式 API 拒绝、正式库无测试标记、正式四个核心容器 ID 与启动时间不变均通过。证据 `/opt/icao/testing/verification.json`。
- 客户端 SQLite、Web IndexedDB、Keychain、录音、离线内容和更新清单已分环境；切换后的待同步数据不会共用。测试离线签名公私钥独立。
- 测试副作用限制：没有复制正式外部供应商密钥；真实短信、支付、第三方登录、付费 AI 关闭。新增测试数据环境后台任务停用保护，8 个生命周期测试通过。不能把这些关闭的能力写成真实功能验收通过，关键能力发布门禁仍保留。
- 第一轮 GitHub 全量 CI（319e57f2，run 45989011709）成功：本地客户端 289 套件 / 2,054 测试，API 90 个文件 / 837 测试通过。最新实机修正 620bc62d 正在跑 CI；未合并、未执行 develop 精确提交部署。
- 已删除 7 个确认无运行引用的旧 API 镜像，保留当前 API 和最近两个回滚镜像；未删卷、正式数据、正式存储或定期备份。记录 `/opt/icao/testing/obsolete-api-images-cleanup.json`。
- 原项目和旧 linked worktree 仍有历史未提交材料，未 reset/clean；64 个需求文件及附件已做保留清单。另一条任务需求文档未改写。下一步在 CI 成功后合并、部署测试提交，再迁入原项目入口并封存旧工作目录。

### 19:34 补充验证

独立摘要密钥要求同步重建恢复账号的身份映射，已新增仅连接测试容器的 rekey 脚本，重建 543 条身份，未缺失可恢复主体。恢复的已有会员账号通过真实密码登录、同账号 ID 和有效会员权益查询；验证期间只临时调整测试副本密码，随后恢复原测试密码摘要。正式账号未修改。测试文件、学习记录和卡片状态读写均已通过；TestFlight 与真机验收仍未执行。

## 迁移收尾：2026-11-27 19:50 北京时间

以下状态取代本文件前文的“尚未合并 / 尚未部署 / 原入口待迁入”等阶段性待办。

- **远端整合已完成：** PR [#375](https://github.com/XIciA/icao-app/pull/375) 经最终 [CI 45992015150](https://github.com/XIciA/icao-app/actions/runs/45992015150) 成功后合入 develop，提交 `3e7a64e6f86b7b82100eb6b4595908851cf654fe`；实施 feature 分支已删除。main 仍为 `7207bb90775f9e91d7c0943c6af39af5770cbc6e`。
- **测试部署已完成：** 从干净 origin/develop 归档，SHA-256 `6ad202ed07e59fa0869fa22db6909986c5e942da00a4af5e448f80d335959f4e`；镜像 `sha256:2fb0fa75422b92287acc2893f17168fb4ff2aa00fb7a8bfcb2ccf84df4fd99cb`。测试库候选迁移前后均为 `applied=61 pending=0 drift=0`，迁移命令成功，没有新增结构变更。
- **部署后验证已完成：** 新测试号码登录、恢复会员的账号/权益、学习记录/卡片/文档同步、公开文件、私有文件上传/签名读取/清理、正式库无测试标记、测试 token 不可用于正式 API、禁止外联和宿主机主动连接均通过。新测试 API 没有启动后台任务。服务 HTTPS 响应标识 `testing-3e7a64e6f86b`。
- **客户端构建已验证：** 测试配置的 Expo Web 导出成功，产物包含测试域名及测试存储命名空间。全量 CI 和环境单测不代替原生真机切换验收。
- **本地入口已迁入：** 当前 `/Users/zhouyide/Desktop/icao-app` 为原独立副本。64 个需求文件及附件原件迁回当前路径，摘要逐一核对未变；原代码、index/refs/reflog、旧 linked worktree 和独有历史材料封存于 `/Users/zhouyide/Desktop/icao-app-pre-migration-20261127`。未将旧实验整批提交，也未覆盖另一任务的需求。
- **清理已完成：** 活动工作树只保留当前项目；移除两个旧依赖目录（各约 1.1 GiB，可按锁文件重装），原始音频和资源保留。原先 16 项旧安装包约 2.11 GB 的删除记录继续保留。服务器删除 7 个已确认无运行引用的旧 API 镜像和本轮临时测试构建镜像/上下文；保留当前正式镜像、回滚目标、全部正式卷和备份。
- **正式服务复查正常：** 正式 API、网站、公开文件均 HTTP 200；生产 API、DB、Auth、Storage 容器 ID 和启动时间与本轮基线一致；原库 61 条迁移记录不变，647 个 Auth 用户保持。正式网关仅追加测试虚拟主机并平滑 reload。
- **后续限制明确：** 没有提升版本/build，没有 TestFlight 上传、App Store 审核或新正式产品发布。测试付费 AI、真实短信、支付与第三方登录仍关闭，缺少真实关键能力证据时构建交付门禁仍生效。后续正式发布仍由用户明确发令。

机器可读结果见 [verification-20261127.json](verification-20261127.json)。测试环境凭据仍只在服务器 `/opt/icao/testing` 和本地 0600 环境文件；不得提交。
当前项目保留另一任务的两份已跟踪需求修改，以及三组未跟踪需求资料，这些是有意保留的文档工作，不作为本次代码遗漏。历史开放 PR 和归属未确认的远端旧分支没有擅自删除；其本地历史已封存。


## 完整测试环境迁移收尾：2026-11-28

用户收敛本轮范围：复用现有完整代码及账号配置，保持功能一致及正式数据隔离；不再安排真实短信、付费 AI、真实付款、真机联调或 TestFlight 构建上传。以下状态取代前文“测试外部能力关闭”的阶段结论。

- PR [#377](https://github.com/XIciA/icao-app/pull/377) 已合入 develop，测试部署精确提交 `4f186e3036e583791a6d39c36dbd8fa4d4fb6d0a`，API 标识 `testing-4f186e3036e5`。本地 `pnpm check:ci` 和 [GitHub CI](https://github.com/XIciA/icao-app/actions/runs/45999846822) 通过；客户端 2054 项、API 848 项测试通过（API 原有 3 项跳过）。测试库迁移检查 `applied=61 pending=0 drift=0`。
- 测试 API 使用 `NODE_ENV=production` 运行完整业务与后台任务，`ICAO_DATA_ENVIRONMENT=testing` 标记独立数据。AI、阿里云短信、Apple/微信登录、Apple 内购及微信支付复用现有账号配置，已逐项对比配置值一致；不重写业务实现。
- 数据库、存储、会话 JWT、内容签名及 Apple 凭据加密保持独立。为保留 155 个已恢复微信账号的身份映射，复用身份摘要配置并重建测试账号摘要。先备份并清除测试快照中的可重放支付尝试、通知队列及旧认证流程数据，避免历史操作重放；正式数据未写入。
- 短信移除固定验证码，启用真实短信 hook；内部 hook 只指向测试 API。微信支付使用测试通知地址。Apple 沙盒通知改为 `https://test-api.readyoufife.com/v1/commerce/apple/notifications/v2`，正式通知地址及版本核对未变。
- API/Auth 拥有受控公网出口；测试数据网络仍独立。宿主机隔离脚本保留启动时持久化，并兼容在 Docker 启动前创建其用户防火墙链。
- 已核对全部测试服务运行、完整配置解析通过、测试公网健康正常、正式服务健康正常；生产 API、DB、Auth、Storage 等原容器 ID 和启动时间均与迁移基线一致。正式 main 及正式产品未发布，另一任务需求文档未覆盖。
- 按最新指令未执行真实短信、付费 AI、付款、真机登录或测试包上传，不将“配置迁移完成”记作这些业务已经实测通过。前一阶段已预留 build `3596177`，本轮未生成或上传对应包。

精确制品及核对结果见 [full-runtime-20261128.json](full-runtime-20261128.json)。服务器保留 `/opt/icao/testing/full-runtime.json`、`full-runtime-verification.json` 和启用前的受保护备份。后续正常开发使用同一套业务代码；正式发布仍由用户明确发令，并保留正式环境持续产生的数据。

## 上线准备实施中：2026-12-09

用户授权：补齐独立测试配套、正式快照隔离迁移演练、完整业务验证；正式环境不改动。正式实时对练采用有效会员＋现有 AI 点数，测试仍为所有已登录用户开放且实时通话免扣点。录音/共学视觉优化由另一独立任务负责，尚未包含在本候选中。

本轮功能分支 `feature/release-readiness`，基线 `3d441dff`，预留 iOS 1.3.3 / 3596185，尚未交付。

- 实时对练默认 20 点/分钟（每 3 秒预付 1 点），后台现有 AI 规则可改为 1–120 点/分钟，同时显示每秒折算。每次通话锁定用户确认的费率；旧客户端未确认费率不能被扣费。
- 连接建立后开始计费；静音仍占通话时间，不足一个计费段按一段计。失败连接不开始扣点；结束、余额不足或会员失效停止。按服务端时钟计量，钱包幂等与会员检查在事务内执行，点评预留余额不会被实时对练重复占用。
- 通话次数/时长按一次会话记录，不将每次扣点算作一次 AI 调用。供应商实际金额尚未接入，保持未知，不按点数虚构成本。
- 服务端默认上限 10 路活动通话，可通过 `ICAO_VOICE_MAX_CONCURRENT_SESSIONS` 配置 1–200；这是本应用的保护上限，不代表供应商已开通的额度。超过上限直接提示稍后重试，不扣费。
- 测试监控使用独立状态文件、容器名单和探测地址，并校验环境标记；共享 CPU/内存/磁盘明确标识宿主机口径。测试每日数据库备份保留最近两份，带摘要、空间和执行时限保护，仅处理自身命名的备份。
- 已完成 API 全套检查（952 通过、3 原有跳过）、相关客户端回归、后台构建及监控单测。新增钱包并发/取消回滚验证已通过。
- 本机模拟音频转发：10 路/15 秒和 50 路/30 秒均无丢片或提前断线。50 路 71,900 个分片，RTT P95 5.57ms、峰值 RSS 154MiB。模拟供应商与钱包延迟，不能代替真实推理、供应商配额、真机或正式服务器容量结论。
- 已从正式库只读生成 2026-12-09 快照，并恢复至独立容器 `icao-rehearsal-20261209-db` 和内部网络；正式库、当前测试库均未被覆盖。快照压缩大小 3,727,114,711 字节；SHA-256 `3c6c319bf61c963029c763025bfbbcdc26aaaa6433a672e4e7eaa64fe06c98c9`。迁移与原表数据指纹复核仍在执行，未宣称通过。

待收尾：隔离迁移证据、真实测试业务链路、服务器隔离并发验证、develop 整合、测试服务/后台更新及 TestFlight 交付。豆包充值和语音控制台已为用户打开；充值是否到账及账号并发配额尚无验证证据。


### 隔离演练与业务验证结果

- 迁移从 `61/6/0` 完成至 `67/0/0`；旧有 101 张表行数与逐行摘要汇总不变。78 张 public 表完整分类、没有未验证约束或意外客户端授权。演练使用既有不可变 API 镜像 `e21b98f92747` 的迁移文件；与本候选 `services/api/drizzle` 逐文件比较无差异。通过后已移除演练容器、网络、数据副本和临时 dump，保留脱敏证据；服务器释放至约 20 GiB 可用。
- 当前测试 API 的真实链路验证通过：新账号登录与协议、申请待审、管理员审核/分配教师、学生共享、五库及分页、私有音频上传/签名读取/越权拒绝、问答跟进幂等、课时/作业、匿名共学撤回、反馈提交/后台回复/归属隔离。仅操作本轮新建测试账号，不修改个人账号。
- 服务器独立容器（无外网、1 CPU、768 MiB）50 路模拟双向音频转发 30 秒：74,550 个分片全收全发，0 提前断线，RTT P95 7.98ms、P99 11.98ms、峰值 RSS 90MiB。钱包与供应商为模拟，结论仅适用于转发层；供应商并发额度、真实推理及手机网络仍需单独验收。
- 首轮 CI 发现 OPI 入口测试仍缺少新费率读取的前提，已补真实形式的费率确认回归（保留未同意前不能启动麦克风的断言），4 项通过，重新运行 CI。

证据见 [release-readiness-20261209](release-readiness-20261209/)。下一步为 develop 整合、测试部署及候选包交付；不得把上述结果写成正式已上线或真机已验收。

### 长通话连续性补充

复核发现原先每 30 秒授权续检期间直接丢弃音频消息。候选改为共用有界转发队列，在授权和点数许可均有效时才转发；失败关闭并清空。10 路模拟通话连续 35 秒，授权校验人为延迟 120ms，16,390 个分片全收全发，覆盖每路至少一次续检。相应 28 项后端回归通过；此结果仍不是手机真实收音或供应商质量验收。

### 2026-12-09 测试服务与真实链路验证

- PR #442 已合入 develop `35548f8417f0bc221205771948271ab4cc06e621`，独立测试 API 已部署 `testing-35548f8417f0`；测试监控与定时备份已安装，正式服务未部署或修改。
- 测试后台费率经过真实浏览器 20→30→20 的预览、发布与读取，其他规则保持原值；测试实时对练继续免费。证据：[后台](release-readiness-20261209/admin-browser.json)。
- 两路真实豆包连接各持续 43 秒，每路两次音频输入及转写，跨越 30 秒权限续验均收到 AI 音频，无异常断开、无点数扣减。证据：[真实通话](release-readiness-20261209/voice-live.json)。服务器 10 路模拟续验测试无丢帧：[模拟容量](release-readiness-20261209/server-auth-renewal-capacity.json)；不代表供应商真实配额或手机验收。
- 新测试 API 下再次通过五题库、私有录音及教师共享、问答、课时作业、共学撤回恢复、反馈回复与已读、越权隔离验证：[业务验证](release-readiness-20261209/business-after-deploy.json)。临时验证账户待精确清理。
- TestFlight 3596185 发布前发现测试夹具只支持默认 SQLite 实例，录音目录断言写死正式命名；补齐命名实例 mock、按实际数据环境构造夹具路径。testing 与 production 两种单元测试配置各 208 项录音相关测试通过；没有修改业务存储逻辑。3596185 尚未交付，不标记 Apple 可用。
