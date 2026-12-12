# 实时对练容量审查与必要保护

核查日期：2026-12-11（北京时间）。本文件是本轮任务证据，不新增长期规则。
审查基线：`228673f29e44c6e51ab51a0b939387315aaa833a`；心跳与媒体准入修复已通过 PR #455 整合。
最终测试部署业务提交：`1d9041e05a9085f97dbb410df38518249f203d63`，运行配置与交付状态见上级实施记录。

## 结论

**100 个账号同时实际实时语音对练：未验证。** 当前应用默认保护上限仍为 10，未擅自提升上限、购买并发额度或增加实例。
已确认的实现是单实例转发、按账号唯一活动连接、钱包事务幂等与有界缓冲。
本轮修复了静默断网后继续占用连接/计费的缺口，以及并发录音上传对内存和数据库池的冲击。
已分别通过本机/服务器 100 路合成转发及本机 100 账号真实 PostgreSQL 钱包负载；这些分段证据不等于供应商、服务器出口、服务器真实钱包及录音点评整链已支持 100 人。

## 已有证据及适用范围

| 证据 | 已证明 | 不能证明 |
| --- | --- | --- |
| [12 月 9 日服务器模拟转发](../release-readiness-20261209/server-capacity.json) | 独立无外网容器、1 CPU/768 MiB，50 路合成双向音频，30 秒、74,550 分片全部返回，RTT P95 7.98 ms | 真实供应商推理/配额、正式外网带宽、真实钱包、录音上传与点评 |
| [授权续检模拟](../release-readiness-20261209/server-auth-renewal-capacity.json) | 10 路模拟调用跨过 30 秒授权续检，转发没有丢帧 | 100 人、真实 DB 等待和供应商稳定性 |
| [真实测试通话](../release-readiness-20261209/voice-live.json) | 当时测试版本 2 路豆包连接、每路两次音频输入/转写、跨越续检 | 当前候选真机体验、供应商 100 路配额；测试免费对练不能证明正式计费吞吐 |
| [本轮本机 100 路模拟转发](local-capacity-100.json) | 100 路、60 秒，289,800 分片全部返回、0 提前断开、超量保护有效，RTT P95 7.88 ms、RSS 峰值 230 MiB | 钱包是回调模拟，没有供应商调用与真实网络 |
| [本轮服务器 100 路模拟转发](server-capacity-100.json) | 1 CPU/768 MiB 无外网容器、100 路、65 秒，321,900 分片全部返回、0 提前断开，RTT P95 15.52 ms、RSS 峰值 113 MiB | 不能证明真实钱包、外网出口、供应商或录音保存整链；该 JSON 的 scope 沿用探针名称，host/container 字段标识服务器运行 |
| [本轮本机真实钱包与续检](wallet-capacity-local.json) | 100 合成会员、5 连接、耐久开启，35 秒 1,200 次真实扣点结算及 100 次续检，0 失败；逐账号余额、结算和 meter 计数一致，8 项异常/幂等断言通过 | 无音频传输、供应商、JWT 验签、Storage、点评；本机硬件不能替代服务器生产负载，未测 120 点/分钟或 20 分钟耐久 |

上述为已有证据复核，没有重新运行其中的付费调用。本子任务额外供应商测试费用为 **0 元**。
本轮所有其他执行者的费用由主负责人统一汇总，不能以本文件代替总预算台账。

## 调用链审查

| 范围 | 实现、保护与剩余边界 |
| --- | --- |
| 连接与账号所有权 | `voice-study.service.ts` 的票据和活动连接均为进程内 Map。票据 30 秒、单次消费；同账号新连接替换旧连接，旧连接关闭不能清除新连接。多实例会导致票据落错实例 401、全局上限/同账号替换失效；当前不得直接通过增加副本宣称扩容完成。 |
| 并发保护 | `ICAO_VOICE_MAX_CONCURRENT_SESSIONS` 允许配置 1–200，默认 10。超量连接收到 `voice_service_busy` 并结束，不连接供应商、不扣点。配置的 100 不代表经过验证的 100。 |
| 时长与异常释放 | 连接建立超时 20 秒、单通话上限 20 分钟；原实现依赖 socket close/error，缺少静默断网探测。本轮每 10 秒协议 ping，下一次检查仍无匹配 pong 即统一关闭并停止计费；故障检测上界约 20 秒（不包含进程严重阻塞），供应商关闭握手最多再等待 5 秒后强制释放。 |
| 静音与兼容 | 心跳与录音活动独立，静音仍可正常保活。旧浏览器/原生 WebSocket 自动回应协议 pong，无需新增客户端业务事件。已在合成 WebSocket 客户端验证；物理 iPhone 的网络切换与后台恢复仍须最终 TestFlight 验收。 |
| 背压 | 客户端入口帧上限 40,000 字节，每连接每秒输入 160,000 字节；供应商帧上限 2 MiB；授权/扣点等待共享缓冲上限 512,000 字节；目标 socket 排队分别以客户端 1 MiB、供应商 256,000 字节作为关闭阈值。阈值检查不等于精确最大 RSS，单帧及解析副本仍占内存。 |
| 长通话授权 | 每 30 秒续检，最长等待 5 秒；等待时暂停转发并有界缓存。权限失败关闭，迟到结果不能重开。不是每个音频分片访问数据库。 |
| 计费与隔离 | `VoiceBillingService.charge` 在同一事务 reserve/settle；operation ID 为服务端会话 UUID + 序号，重复调用重放；仍连接检查、账号锁和钱包余额保护保留。每个计费周期费用由既有规则确定，本轮未变更会员或计费规则。 |
| 数据库压力 | `DatabaseService` 全局池上限 5。20 点/分钟配置下，100 路约 33.3 次扣点事务/秒；可配置最高 120 点/分钟时约 200 次/秒，每事务含多条查询与写入。本轮本机 20 点/分钟真实 PostgreSQL 验证通过：1,200 次结算、100 次续检，扣点最大 300 ms、续检最大 67 ms，均低于 5 秒截止。服务器硬件/数据库往返及存储保存交错仍未覆盖；120 点/分钟只是频率计算。 |
| 录音上传 | 原两个 multipart 入口各允许完整缓冲 32 MiB，无总并发准入；100 请求最坏仅请求体就约 3.125 GiB。共享 `CollaborationMediaService` 的存储上传/签名在事务内，以保障删除、代次与对象归属，慢存储可占满 5 连接。本轮两个入口在读取 multipart 前共用 2 槽准入，超量立即 503 `media_upload_busy`；无内存排队。原有事务/幂等/代次不改；存储请求通过同一个 Supabase client 的 fetch 设置 10 秒超时并保留调用方取消。 |
| 上传体验边界 | 正常短请求释放槽位后立即接纳，无额外冷却。100 人同时提交录音时仍会有繁忙提示与稍后重试，不能写成全部同时成功。客户端必须保留录音草稿与已有回答；分类及页面恢复由本轮公共错误任务验证。 |
| 点评与转写 | `DeepSeekReviewProviderService` 已有并发 owner（配置默认 50）、15 秒等待超时、生成超时与最多两次格式恢复；不能再给同一供应商增加另一套独立队列。对练单题与总评使用既有幂等 operation，真实点评排队和供应商配额仍需隔离验证。实时转写来自语音供应商事件；独立录音转写供应商的配额不能代替实时语音额度。 |
| 监控与费用 | 现有用量日志记录结束通话、时长、点数，钱包账本仍为扣费依据；它不是实时活动连接仪表，也不是供应商人民币账单。需交付前核实当前实际并发、busy/断线/心跳超时、事件循环延迟、RSS、出口带宽、DB 等待及点评排队证据。 |

## 本轮改动与验证

- `services/api/src/voice-study/voice-study.service.ts`：协议心跳与统一关闭中的供应商有界释放。
- `services/api/src/learning-collaboration/media.service.ts`：唯一媒体 owner 的共享上传准入与存储 fetch 超时。
- `services/api/src/learning-collaboration/collaboration.controller.ts`、`services/api/src/voice-study/practice.controller.ts`：在 body 缓冲前进入同一准入；finally 覆盖成功、失败与取消。
- `services/api/test/voice-study/voice-liveness.test.ts`：真实 localhost WebSocket、合成供应商；自动 pong 的静音客户端存活、不 pong 后停止扣点/释放槽位、供应商不确认关闭后强制断开。
- `services/api/test/media-upload-admission.spec.ts`：100 同时请求只准入 2，其余 98 在 parts/toBuffer 前返回 503；失败/取消后槽位可复用；100 个两两交错短请求全部完成；存储超时与调用方取消保留。这是控制器/服务模拟回归，不是 HTTP 上传容量实测。

运行结果：

```text
pnpm --filter @icao/api exec vitest run test/media-upload-admission.spec.ts test/voice-study
6 files / 36 tests passed

pnpm --filter @icao/api typecheck
passed

pnpm --filter @icao/api exec eslint <本轮六个源码和测试文件>
passed

pnpm --filter @icao/api exec vitest run test/learning-collaboration.database.spec.ts test/ai-weekly-allowance.database.spec.ts
2 files / 65 tests passed
```

数据库测试自建临时 PostgreSQL、合成账号和模拟存储，使用随机本机端口；覆盖旧录音与报告、越权、删除/代次、重复操作与取消扣点，未连接现存数据库或付费供应商。

### 独立真实钱包探针方法

新增 `services/api/scripts/voice-wallet-capacity-probe.ts`。它不读取环境文件或连接现存数据库；自行建立随机本机端口的临时 PostgreSQL，执行当前迁移，保持 `fsync`、`synchronous_commit`、`full_page_writes` 开启及 5 连接池。100 个账号、认证主体、会员订单、AI 同意状态均为本地合成夹具。

探针调用实际 `VoiceMeter`、`VoiceBillingService`、钱包 reserve/settle 和 `VoiceAuthorizationMonitor`，按 20 点/分钟持续 35 秒，跨过 30 秒续检。逐账号余额、结算记录和表内计数必须一致；停表后继续观察，验证没有后续扣点。额外验证重复 operation 只扣一次、事务取消回滚、等待账号锁时断开不扣点、余额不足停止，以及会话撤销和 AI 同意撤销被拒绝。余额耗尽通过真实账本操作构造，没有禁用守恒触发器。

这里的短连接/断开是实际 `VoiceMeter.stop()` 与正在等待的真实 DB 事务交错，未建立真实 WebSocket；socket 层心跳与关闭另由上述 liveness 测试覆盖。JWT 验签、供应商、录音 Storage 和点评均不在本探针范围。该文件是显式运行的容量工具，不进入常规 CI；普通 API typecheck 不包含 scripts，需另外对该文件执行 TypeScript 检查。

本轮结果：[wallet-capacity-local.json](wallet-capacity-local.json)。实际迁移 67 个 SQL 文件；1,200 次扣点和 100 次续检、0 失败，扣点延迟 P50 41.55 ms / P95 149.36 ms / P99 275.08 ms / 最大 300 ms；续检 P95 66.52 ms / 最大 67 ms。负载阶段共 51,100 条 Drizzle 语句（未计驱动隐式 BEGIN/COMMIT），Node CPU 5,439 ms、RSS 峰值 330 MiB、事件循环 P99 11.6 ms。RSS 包含本地测试进程与夹具阶段，CPU 不含 PostgreSQL 子进程；不能与服务器转发探针内存直接相加推算整链资源。独立 TypeScript 检查及完整探针退出码均为 0，临时数据库已停止并移除。该探针外部调用 0 次，费用 0 元。

复现命令（需本机 `initdb` / `pg_ctl`，无需供应商密钥）：

```text
pnpm --filter @icao/api exec tsx scripts/voice-wallet-capacity-probe.ts ../../docs/workstreams/version-management/release-readiness-20261211/wallet-capacity-local.json
```

## 100 人放量前的最小验证路径

1. 本轮已完成本机 100 路 60 秒、服务器隔离容器 100 路 65 秒合成转发（见上述证据）。这些数据继续标注模拟钱包和供应商；候选或运行配置变化时评估是否需要复测。
2. 本机真实钱包 100 账号负载已经通过；下一步在服务器隔离实例复现，并加入最多 2 个存储保存占用事务的混合负载，记录池等待和 5 秒截止。仍需长时运行及高计费频率验证，不能用本机 35 秒结果代表 20 分钟耐久或不同服务器资源。
3. 核实既有供应商账号对应实时语音模型的实际并发/限流/会话期限，以及当前服务器出口限制；不得将 TTS、ASR 或 RTC 的公开配额当作本实时模型账号额度。
4. 按当前 PCM 格式做保守预算：输入 16 kHz/16-bit 单声道为 32 kB/s，输出 24 kHz/16-bit 为 48 kB/s；若 100 路同时持续全双工，base64 后 API 的供应商转发与客户端转发合计约 10.67 MB/s，即每方向约 85.3 Mbps（未计 TLS/JSON/协议头）。真实发言占空比可以降低流量，但必须实测；同机存储与其他业务也占出口。
5. 只有在已核实配额及资源余量后，才能提高应用保护上限；若无法在 20 元总预算内控制真实压测费用，继续标注“100 人真实链路未验证”，先按已验证保护范围交付，不自动充值、扩容或购买订阅。

## 协议与供应商资料

- [RFC 6455 §5.5.2/5.5.3](https://www.rfc-editor.org/rfc/rfc6455.html)：协议 ping/pong 不要求应用层音频活动，pong 回复携带相同数据。
- [SocketRocket 原生实现](https://github.com/facebookincubator/SocketRocket/blob/main/SocketRocket/SRWebSocket.m)：`_handlePingWithData` 自动发送 pong；源码兼容性依据，不替代当前 TestFlight 真机测试。
- [火山引擎模型价格与并发说明](https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh)：不同模型有不同计费和并发项目，实际默认额度以控制台为准。公开文档不能证明本账号已获 100 路实时语音额度。
