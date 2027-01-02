# 项目管理概览与产品状态

2027-01-02 听你五个 2.1.1 已在[中国区 App Store](https://apps.apple.com/cn/app/id6800583111)、[安卓官网](https://readyoufife.com/download)及[正式网页](https://readyoufife.com/)上线。两端构建号均为 3596201，旧版可跳过更新。正式 API 和网页沿用 1 月 1 日版本。[发布与回退记录](../../records/releases/20270101-2.1.1.md)记录了覆盖安装、跨版本验证与真机验收范围。

2027 年 1 月 1 日 19:56（北京时间），[Gift 活动后台](https://gift.readyoufife.com/admin)已上线元旦单海报、圣诞历史和跨活动去重统计。[独立测试版 5cb38fce](https://github.com/XIciA/icao-app/pull/573) 与[正式版 905e8021](https://github.com/XIciA/icao-app/pull/574)的 Gift 编译目录一致。正式标签 `release/gift/20270101-905e8021`，制品清单 SHA-256 为 `a0a20b7497b1b8c0252d195587750458411f4acb787ee1af97da0998cb73d7d4`，可回退至 `a1e59be3`。沿用 002，未执行迁移。已核对正式站资源、匿名访问拦截、只读汇总与每日到账，管理交互在本地隔离数据上通过 Chromium 和 WebKit 验证。未用真实用户或管理员账号操作。

2027 年 1 月 1 日 19:42（北京时间），[Gift 正式页](https://gift.readyoufife.com/)已发布[手机音乐和海报排版](https://github.com/XIciA/icao-app/pull/570)及[iOS 中文字体](https://github.com/XIciA/icao-app/pull/571)补丁，标签 `release/gift/20270101-a1e59be3`。未迁移数据库，客户端包、发现页及主站版本不变。正式站已验证音频分段、发现页至领券表单及圣诞查券入口，iOS 26.3 模拟器允许自动播放时音频与动效同时运行。WebKit 受限首播、主动静音及微信就绪事件在本地验证，真机微信扫码尚未验证，浏览器可能要求首次点按。

2027 年 1 月 1 日 19:01（北京时间），[元旦红包](https://gift.readyoufife.com/) 与 App、Web [发现页首卡](https://readyoufife.com/discover) 已上线。1 月 1 日至 7 日每账号可免费领取一张 7 天券，全年可兑。[圣诞旧券和预约](https://gift.readyoufife.com/christmas)继续有效。[测试候选 6164d4c2](https://github.com/XIciA/icao-app/pull/566) 与[正式候选 f8d84d73](https://github.com/XIciA/icao-app/pull/568) 的独立 Gift 制品已核对，发布标签 `release/gift/20270101-f8d84d73`。后台只轮换首卡内容，主站及客户端包保持原版本。两次隔离迁移演练与生产旧数据核对通过，正式网页已验证至手机号输入和历史查券入口。未使用真实账号发短信或兑券，用户真机验收待确认。

2027-01-01 [正式网页](https://readyoufife.com/)已发布 2.1.1，iOS 2.1.1（3596201）在既有 TestFlight 内部组可安装，均连接正式环境。七项补丁涵盖模考历史、视频、统计字号和师生课程。App Store 与 Android 保持 2.1.0，待用户真机验收。[发布记录](../../records/releases/20270101-2.1.1.md)

2026-12-30 [发现页「3 分钟上手」](https://readyoufife.com/app-guide/index.html)已更新为六章、25 节的演示。iOS、Android 和 Web 2.1.0 共用此入口。[正式发布记录](../../records/releases/20261229-2.1.0.md#12-月-30-日发现页指南)

2026-12-29 [产品 Web 2.1.0](https://readyoufife.com/) 已修复 Safari 缩放时页面两侧大幅留白和旋转后题库卡片偏移。正式提交 `520a8e0c`，移动客户端和后台保持原版。[发布与验收记录](../../records/releases/20261229-2.1.0.md#12-月-29-日手机网页缩放修复)

2026-12-29 正式 API 已上线[评分修复 0681fe6f](https://github.com/XIciA/icao-app/pull/556)。OPI、陆空通话和故事复述等题型在生成反馈时按问题类型强制提供必填引用。网页和 App 共用，客户端无需升级。[测试账号新作答、旧报告恢复及上线核验](../../records/releases/20261229-2.1.0.md)

2026-12-29 iOS 2.1.0（3596198）、官网 Android 2.1.0（3596200）和产品 Web 2.1.0 已正式上线。两端更新提示均可跳过。安卓已完成模拟器覆盖升级，真机与实际支付待用户验收。[发布记录与验证范围](../../records/releases/20261229-2.1.0.md)

2026-12-29 [产品 Web 2.1.0](https://readyoufife.com/) 已修复模拟训练交卷后浏览器拦截本地录音的问题。[补丁 #547](https://github.com/XIciA/icao-app/pull/547) · [版本 fe049aa3](https://github.com/XIciA/icao-app/releases/tag/release%2Fweb%2F2.1.0-fe049aa3) · EdgeOne 部署 `dpwen6te6201`，回退 `dpp1ltmhniwl`。已核对正式站 5 个页面入口、旧版脚本及语音目录。Chrome 在原安全策略下读回本地录音并生成上传表单，字节一致。未对真实账号发起付费评分，用户验收待确认。本补丁仅更新网页。

2026 年 12 月 26 日 00:07（北京时间），[Gift 活动页](https://gift.readyoufife.com/) 和[会员券管理](https://gift.readyoufife.com/admin) 已上线自助开通与预约。[正式版 cfbd7704](https://github.com/XIciA/icao-app/pull/522) 与 [开发版 3ec535cb](https://github.com/XIciA/icao-app/pull/523) 的文件一致。[功能开发](https://github.com/XIciA/icao-app/pull/521)与独立测试环境运行版本 22eea138 一致，之后仅调整隔离演练脚本。Gift 使用原会员账本，管理入口仍独立。已有会员自动顺延，暂停时只记入时长。2026 年 12 月 31 日结束领券与好友助力，已兑换用户也能追加助力。自助开通或预约最晚至 2027 年 12 月 31 日。未重发主站、原后台或客户端。已用 2026 年 12 月 25 日 20:06 的正式快照在隔离库验证 002 迁移、重复发放拦截和事务回滚，正式站已核对公开页面、资源和匿名权限，未代用户收短信或兑换。

2026 年 12 月 25 日 01:24（北京时间），[Gift 正式站](https://gift.readyoufife.com/) 已上线单信封入口、自适应登机牌航线与七版同款渠道海报。[正式提交 d3f0b2c3](https://github.com/XIciA/icao-app/pull/519) 与[开发候选 cc1ca2c8](https://github.com/XIciA/icao-app/pull/518) 文件树一致，标签为 `release/gift/20261225-d3f0b2c3`。后台「推广渠道」可按来源下载海报，用户邀请海报和复制链接均标记为 `invite`，以同一浏览器首次访问归因。公网领券状态、15 个文件、七个渠道入口和海报扫码内容已核对。短信收码与实际账号登录仍待本人验收。本次未改主站、数据库或短信配置。

2026 年 12 月 24 日 20:21（北京时间），[Gift 正式站](https://gift.readyoufife.com/) 已发布登机牌和邀请页精修、拆信转场及可静音的圣诞配乐。正式提交 [88970922](https://github.com/XIciA/icao-app/pull/516) 与 [开发候选 5fd63423](https://github.com/XIciA/icao-app/pull/515) 源码一致，标签为 `release/gift/20261224-88970922`。网页资源、正式域名播放、注册和验证入口已检查，服务返回 `claim`。真实收码和微信真机保存待本人验收。可回退至 `8858b699`。未改主站、会员后台、数据库结构、短信配置或管理员权限。

2026-12-19 听你五个 2.0.1（3596194）已通过苹果审核。[中国区 App Store](https://apps.apple.com/cn/app/id6800583111)、[官网安卓下载](https://readyoufife.com/download)和内部 TestFlight 均可用。[正式网页](https://readyoufife.com/discover)、iOS 和 API 基于 `6c070231`，安卓使用仅修复封面显示的 `f4b733d3`。两个正式渠道已开启可选更新。正式词库 v10、App Content v63 和 OPI v56 已核对。用户本轮免真机验收。[交付与回退记录](../../workstreams/apple-ui-redesign/migration-2.0.md#delivery-3596194)

2026-12-18 [产品网页](https://readyoufife.com/discover)与 iOS TestFlight 2.0.0（3596192）已按同一正式提交 `5cd0ceef` 交付。更新学习结束返回、题库工具栏、AI 口语对练与配图。App Store 正式包、Android、API、数据库、词库 v9 保持原版本。[验证与回退记录](../../workstreams/apple-ui-redesign/migration-2.0.md#delivery-3596192)

2026-12-16 [本地 Web 发现页](http://localhost:8083/discover)的「飞猪 ICAO」海报打开[飞猪 ICAO 原版宣传页](http://localhost:8083/discover-courses.html)，卡片和详情保留课时、隐藏价格。「我的」保留教学入口。[浏览器核对结果与原生范围](../../workstreams/apple-ui-redesign/migration-2.0.md#发现页飞猪-icao-课程入口)。用户验收待完成，本次未上传 TestFlight 或更新正式站点。

2026-12-16 iOS 2.0.0（3596190）已开放内部测试。会员学习权限按服务端确认结果生效。中国大陆三档价格不变，美国已按 Apple 自动价格开放同三档商品。App Store 正式安装包未更新。[交付与验证](../../workstreams/apple-ui-redesign/migration-2.0.md#ios-中美商店与会员访问修复)

2026-12-16 产品 Web 2.0.0 已更新 49 张配图，含题库 31 张和发现页 18 张。[陆空通话目录](https://readyoufife.com/question-bank/radiotelephony)已核对。正式提交 `2dde427a`，部署 `dp0ybmfte1lh`，回退部署 `dpgb93r52ji8`。[发布记录](https://github.com/XIciA/icao-app/pull/486) · [发布标签](https://github.com/XIciA/icao-app/releases/tag/release%2Fweb%2F2.0.0-2dde427a)。仅更新网页，未改 API、数据库或移动端渠道。图片终审单独记录。

2026-12-14 晚间已发布管理后台、后台 API 和产品 API。十个工作台更新布局，管理员可以在用户详情的权益设置里暂停或恢复会员。[发布记录](../../records/releases/20261214-ops-membership-pause.md)

2026-12-14 正式交付：1.3.3（3596187）已通过 Apple 审核并在中国区 App Store 上架；正式API、产品Web、官网Android及Ops/教学后台已更新并完成各自发布核验。用户免除真机验收，但未记录真机通过；iOS 和安卓正式更新清单均为 1.3.3。[本轮发布记录](../../records/releases/20261214-audio-reliability-1.3.3.md)。

2026-12-10 测试 Web 补充：录音回放、共学隐私设置、三个学习开关与答疑分流已通过 PR #444 交付；用户本轮反馈的连续高亮已由 PR #451 修复并同步到原本机工作台 48327／后台 8301。当前本项交付网页 `f06103237d`，测试 API 保留主线 `testing-dbfcdb2ccadb`；自动检查及实际浏览器回归通过，用户体验待验收。未更新 TestFlight，正式环境不变。[交付与验证边界](../../workstreams/recording-collaboration-preview/delivery.md)。

核对日期：2026-12-14（北京时间；更新音频可靠性、正式API/Web/Android及Apple送审状态；其余历史交付按各自记录保留）

本页汇总管理所需的产品状态、交付和待验事项。依据是仓库实现与已保存的发布证据，
各渠道按各自最近证据更新；本轮正式交付见下表，早前批次中的“未发布”“待验收”保留其当时语境，不替代最新渠道状态；
“已发布”均指对应记录中的结果。

2026-12-06 补充：教学测试后台按 PR #434 整理学生监控、档案分栏与记录层次；21 份报名日期测试补录、9 位虚拟学生后台零学号及保全核对已完成。与专项训练 #433／#435／#436 一起保留，用户体验待验；正式渠道不变。[本轮验收内容](../../workstreams/feizhu-courses/web-delivery.md#2026-12-06-测试后台整理pr-434)。

2026-12-10 补充：短信登录排查确认“已发送但提前超时、结果查询无权限”的故障链。经用户确认，生产短信账号已增加 QuerySendDetails，历史失败记录通过实际生产核对函数验证。超时与脱敏诊断修复已由 PR #446 合入 develop `97ffdd8b`，最小正式候选 #447 经用户授权部署，当时发布的正式 API 为 `sms-login-20261210-e895534b`，生产健康与两条历史短信核对通过。[正式发布记录](../../records/releases/20261210-sms-login.md)。41 条云端标注与 12 月 1 日备份比对无缺失，更多恢复需原手机快照。[事故与验证记录](../../records/20261210-sms-login-and-annotations.md)。

## 产品与运行链路

听你五个（Read You 5）面向 ICAO 英语学习与训练，覆盖题库学习、音频训练、录音与转写、
AI 反馈、学习记录、热点与资源浏览。iOS、Android 和产品 Web 使用同仓 React Native、Expo、TypeScript。

| 产品 / 站点 | 定位与实现 |
| --- | --- |
| iOS / Android | 正式包分别为 `com.readyoufife.ios`、`com.readyoufife.app`；账号、学习同步和联网能力连接 ECS API 与 Supabase |
| `readyoufife.com` | EdgeOne 产品 Web，复用正式账号、API、题库与学习同步；浏览器录音原件留在本机 |
| `feizhuicao.com` | 香港 Nginx 静态宣传站，页面来源为 `public/promo/`，不提供旧邀请码题库服务 |
| 旧 Vercel 体验站 | 10 月 20 日迁移记录确认退役；10 月 24 日已撤销冻结规则与门禁，残留兼容源码不构成交付端 |

域名、运行时选择与服务边界统一见[运行时拓扑](runtime-topology.md)，不在本页重复维护部署细节。

## 最近交付与验收

版本按渠道分别记录，不用某一个展示版本推断所有平台的实际安装包或服务版本。

| 渠道 / 服务 | 最近有证据的交付 | 验收边界 / 证据 |
| --- | --- | --- |
| Android 正式版 | **1.3.3 / 3596187**，源码 `ebd0f330`，12月14日02:44完成官网发布 | 正式包名/旧签名连续性、公开完整APK大小和SHA、清单回读通过；其它channels未改。用户免除真机验收，无覆盖安装通过结论。[记录](../../records/releases/20261214-audio-reliability-1.3.3.md) |
| App Store | **1.3.3 / 3596187** 于 12 月 14 日 13:22 发布 | 中国区公开商店已核实，13:29 更新 iOS 正式清单并回读。[记录](../../records/releases/20261214-audio-reliability-1.3.3.md) |
| Android 提前体验 | 官网测试入口已按用户要求移除，主下载改为正式 3596176 | 历史同身份体验包 3596175 保留记录；独立 `.test` 渠道 3596173 未改，不卸载或清数据。[记录](../../records/releases/20261104-targeted-mobile-fixes-1.3.1.md) |
| iOS TestFlight | **2.0.0 / 3596190**，源码 `93ae5d3f`，测试环境。12 月 16 日 Apple `VALID / IN_BETA_TESTING`，1 个既有内部组可用 | XS Max 开发版在商店无商品时已验证有效会员可进入模拟练习。用户验收待完成，未实付、未提审。[交付与验证](../../workstreams/apple-ui-redesign/migration-2.0.md#ios-中美商店与会员访问修复) |
| EdgeOne 产品 Web | 源码 `ebd0f330`，deployment `dpf69833jzxt`，12月14日已上线 | 02:40正式首页、下载页HTML和主JS逐字节匹配本次制品，正式API可达；宣传站未动。[记录](../../records/releases/20261214-audio-reliability-1.3.3.md) |
| 宣传站 | 11 月 28 日上线 ICAO 4 复考包过班和冲刺班更新，源码 `58cf780f` | 包过班 6999 元／无限课时，冲刺班 3600 元／12 节课＋1 次模拟测试。两个入口的跳转、卡片和详情均通过桌面与手机尺寸复查。[本轮发布记录](../../records/releases/20261128-promo-icao4-retake-course-alignment.md)／[基础班发布记录](../../records/releases/20261128-promo-icao4-retake-foundation.md) |
| ECS API | `api-5a02376dc1a4`，源码 `5a02376d`，12 月 14 日，标签 `release/api/20261214-5a02376d` | 暂停、恢复和后续交易共用会员时长计算。无新迁移，账本保持 `67:0:0`，内容 v38 保留。公网就绪检查通过。[发布记录](../../records/releases/20261214-ops-membership-pause.md) |
| 题库 | 正式 OPI、陆空通话仍 v29；OPI v30 已导入为不激活测试候选 | 237→223 话题、443 卡迁移；2365 卡内容/ID、最全/精选/冲刺及免费范围、图片题保持。无用户表改写，正式 active 仍 v29；本轮新 Web 与 iOS 候选按已有请求头使用 v30 预览，其他题库版本不变；目录及旧数据体验待用户验收。[记录](../../records/2026-11-02-opi-directory-v30.md) |
| 基础监控 | 10 月 22 日部署 `74d1d5d4`，五分钟采集 CPU、内存、磁盘及服务状态，余额缓存读取正常 | 自动定时运行验证通过，告警仅留服务器；部署后磁盘可用约 14 GiB，未删除回滚与备份。[记录](../../records/20261022-stability-dashboard.md) |
| 运营后台 | `ops-5a02376dc1a4`，源码 `5a02376d`，12 月 14 日，标签 `release/ops/20261214-5a02376d` | 十个工作台统一布局，用户权益可暂停和恢复。公网资源、TLS、服务隔离和历史记录标识核验通过，用户体验待验。[发布记录](../../records/releases/20261214-ops-membership-pause.md) |
| 独立测试 API／词库 | 测试 API `testing-4484910b7b20`，独立数据库 | 会员权益场景在测试事务中验证并回滚。词库和本地网页沿用各自交付记录。[发布记录](../../records/releases/20261214-ops-membership-pause.md) |
| 本地测试 Web | 专用入口 `http://127.0.0.1:48327`、教学后台 `http://127.0.0.1:8301`；干净 develop `b9e4cc2298`，PR #428／#429 已整合 | 直接提问、师生未读小点、消息展示层次及三类管理员预警；删除作业截止与逾期。原 64 身份／65 档案／30 条记录核对保留，AI 报告已优化层次和阅读宽度，发音／流利度使用文字初评；旧报告可主动更新，原音继续回放。真实表格导入及明确标注的预警演示身份见[教学交付](../../workstreams/feizhu-courses/web-delivery.md)。用户最终体验待验，未更新移动包或正式服务。 |

## 当前关注与下一步

- [Gift 元旦活动](https://gift.readyoufife.com/)独立发布，支持自助兑换、预约及[历史圣诞券查询](https://gift.readyoufife.com/christmas)。[管理后台](https://gift.readyoufife.com/admin)按活动分开查看。

- **1.3.3正式发布收口（12月14日）**：随身听续播与AI原生输出生命周期修复已随正式API、Web、官网Android交付，iOS 已上架，Ops/教学后台也已完成部署核验。教学名单尚缺可核实真实账号映射，0正式写入；不影响已发布渠道。[发布与验证边界](../../records/releases/20261214-audio-reliability-1.3.3.md)。

- **AI 对练交互接入（2026-12-10）**：已确认视觉参考接入真实题库和现有语音/报告业务，新增三档字幕、悬浮本轮记录和层级选题。仅开发网页候选，正式与 TestFlight 不动；真实麦克风通话仍待用户浏览器验收。[实现与验证边界](../../workstreams/voice-practice-visual-integration/README.md)。

- **AI 对练网页反馈（12 月 6 日）**：PR #429 已交付测试网页及后端，完整 CI 通过。按用户新要求取消额外听音分析，发音从疑似错词、流利度从重复及填充词做有限文字初评；报告排版与“我说完了”按钮已简化。真实 AI 样例、旧报告升级／原音保留／权限及浏览器布局验证通过，用户体验待验收。此前字幕与自动接话修订保留；本轮未更新 TestFlight 或正式环境。

- **飞猪教学统一验收（12 月 5 日）**：PR #428 已更新独立测试 API、本地网页与教学后台。当前重点验收直接提问、作业／答疑双向未读小点、正文与时间层次、无截止时间表单及仅三类管理员预警；此前工作台和档案能力保留。原账号数据保留，真实学生资料与虚构预警演示分开；最终视觉与操作体验待用户确认。[交付说明](../../workstreams/feizhu-courses/web-delivery.md)

- **本轮学习／共学／飞猪教学升级（12 月 1 日）**：PR #398 已进入 develop，测试 API 与本地 Web 已更新，TestFlight 1.3.3（3596181）已完成 Apple 处理并对内部测试组可用。新功能包括学习设置、听力答题恢复、当前题卡定位、原文例句朗读、新 AI 通话界面、共学及师生学习空间／答疑／课程作业；旧 Agent 语音操控已移除。已通过的高亮／标签流畅度、范围练习、多选及九百句分类体验保持用户原确认状态；App／Web 同步、登录续接和本轮新功能仍需最终候选验收，不自动标记通过。[交付状态](../../workstreams/next-round-2026-11-26/implementation-plan.md)

- **更新提示（12月14日）**：本轮按用户最新要求实现新版冷启动检查，同次运行暂缓后不重复弹窗，兼容旧版继续使用；旧二进制仍沿用原有检测能力。Android 和 iOS 正式清单均已更新为 1.3.3。[本轮边界](../../records/releases/20261214-audio-reliability-1.3.3.md)。

- **安卓局部视觉修复与正式交付（11 月 5 日）**：用户反馈 3596175 基本正常，批准仅补查词文字按压灰色反馈，并将 3596176 作为官网正式下载、移除测试入口。高亮模式及彩色标记保持，后端、下载、同步、单词学习和苹果未改。代码、制品与官网验证通过；按用户要求未做模拟器验收，实际按压和安装由用户真机验收。[记录](../../records/releases/20261104-targeted-mobile-fixes-1.3.1.md)。

- **随身听冷启动候选（11 月 4 日）**：PR #333 与 TestFlight 3596172 已交付。完整目录先就绪，按当前播放需要准备内容，并复用同一音频的进行中请求；共享下载、存储、学习同步和鉴权实现未修改。用户已在本轮交接中明确确认 3596172 验收通过；无新增真机分段耗时测量。安卓与 Web 本轮交付单独记录，不沿用 iOS 验收结论。[记录](../../records/releases/20261104-radio-cold-start-1.3.1.json)。

- **下载／离线音频与学习界面统一候选（11 月 4 日）**：三项任务已随 PR #330、API/Web 和 TestFlight 3596170 交付。重点验收保留旧下载后的断网首次播放、切题并保存、离开下载页继续下载、限流／断网恢复，以及同账号进度最终一致。四入口标注／查词、收藏撤销和字体长列表一并验收；Android 共享修复现已随 3596173 独立测试包交付；本轮未提交 App Store。[本轮记录](../../records/releases/20261104-offline-sync-reliability-1.3.1.md)。

- **OPI 目录整理候选（11 月 2 日）**：实现已通过 PR #323/#325 进入 main，配套 API、不激活 v30 和 TestFlight 1.3.1（3596168）已交付。重点验收目录名称、最全/精选范围、迁移题的笔记/标记/进度、旧链接和离线重连；生产正式目录仍 v29，不提交 App Store。[记录](../../records/2026-11-02-opi-directory-v30.md)。

- **中间状态统一候选（11 月 2 日）**：1.3.1（3596167）与产品 Web 已交付。优先验收各入口加载位置、失败重试/返回、最多两个按钮，以及进入和返回的连续过渡。OPI v30 目录迁移由另一任务独立验证，本候选未包含；正式移动端渠道保持。[记录](../../records/2026-11-02-intermediate-states.md)。

- **1.3.0 轻量候选（11月1日）**：三项调整已交付 TestFlight 3593083，待真机验收；版本号按用户要求设为1.3.0，保留最新1.4.4功能基础。未提交苹果审核。[记录](../../records/releases/20261101-lightweight-testflight-1.3.0.md)。

- **1.4.4 性能与价格候选（11月1日）**：兼容后端已上线，TestFlight已交付。优先真机验收冷启动、900句、已有离线包、播放同时下载、取消恢复、账号切换、录音AI及价格。正式移动端渠道保持，CPU/内存仍预约11月2日03:00重启。[记录](../../records/releases/20261101-performance-pricing-1.4.4.md)。

- **后台批量调整等级与历史（10月27日）**：本地与线上运营后台已交付，跨三词书草稿、统一事务提交和逐词历史可用；生产验证通过，待用户实际整理验收。App无需重新发包，正式词库v5/1652词及App API保持。[本轮记录](../../records/releases/20261027-vocabulary-level-batch.md)。

- **1.2.2已提交苹果审核（10月27日）**：新构建3586478只删除课程弹层末尾一句，保持此前八项轻量修正。用户已授权免重复验收并直接送审；Apple与浏览器确认WAITING_FOR_REVIEW，审核通过后按原设置自动发布。正式渠道清单待实际可下载后更新。[送审记录](../../records/releases/20261026-audio-session-recovery.md)

- **1.3.15统一TestFlight已交付（10月26日）**：PR #266/#269/#271/#272覆盖3584951后本轮全部已确认改动，最终源码8458f5eb。前端244套/1696项、API71文件/710项及Node22运行时检查通过；TestFlight3584952、配套API/后台、1320新增录音与题目修订已交付，旧9773录音保留。更新清单仅改iOS测试渠道，用户真机验收待完成。[统一记录](../../records/releases/20261026-coordinated-testflight.md)

- **1.3.14 原生词频角标及随身听目录（10 月 25 日）**：修复已进入main（4e462045，PR #261），前端1626项、API688项通过；iOS TestFlight和产品Web已交付。用户重点验收角标贴词且居中、目录完整加载及切换后保留内容。GitHub CI因账号付款/额度问题未启动，已保存本地检查证据。[记录](../../records/releases/20261025-radio-frequency-1.3.14.md)

- **1.3.12 综合修复与单词UI（10 月 25 日）**：登录回我的、会员状态同步、统一图标/加载、教学遮罩与PDF、随身听状态及紧凑词书UI已统一进入main（63d2103e，PR #253—#255）。前端1609项、API688项及最终CI通过；iOS TestFlight、Android独立测试版和Web均已交付。单词与指南联动134项通过，真机流畅度、微信登录往返、购买后刷新及OPI按钮状态待验。[统一记录](../../records/releases/20261025-combined-repair-vocabulary-ui-1.3.12.md)

- **409 条全题库核心词书已交付（10 月 25 日）**：含航空释义、例句、译文、固定发音及大致频率区间，复用现有学习流程，原三本 838 条及原有发音保持不变。用户明确授权后，API、音频、Web 及 iOS / Android 1.3.11 / 3583788 测试渠道均已交付，无数据库结构迁移；新词书学习及发音体验待用户验收。[交付记录](../../records/releases/20261025-question-bank-core-vocabulary-1.3.11.md) 本轮iOS新目录已合并为三本1833词卡；旧v1/v2协议仍兼容既有客户端，详见10月26日统一记录。

- **上一轮 1.3.10 TestFlight 整合交付（10 月 25 日）**：指南与测试重置、我的页分项进度及备考设置、分类图标、五题库随身听，以及新登录/游客免费学习和会员引导已统一进入 `main`（`34f0c4ed`，PR #248）。1,586 项前端、688 项 API 及最终 CI 通过；12,651 份媒体的大小和 SHA-256 已校验。1.3.10 / 3583787 已完成 Apple VALID，并向内部“测试”组开放；所需生产 API 经用户单独明确授权后已部署，免费题目/音频、权限隔离及真实 AI 检查通过，无数据库迁移或题库重发。只更新 iOS 测试渠道，真机体验待用户验收。[整合与发布记录](../../records/releases/20261025-testflight-integration.md)

- **上一轮统一交付**：学习/指南修复、记错反馈、听力编号及目录、单按钮PDF加载、范围菜单和全局动画生命周期修复统一随 1.3.7 / 3583088 交付两个移动测试渠道及 readyoufife.com。当时的代码检查与交付已完成，完整媒体缺失保留为历史例外；本轮已从现有备份恢复并校验媒体。三端实际体验待用户验收。[发布记录](../../records/releases/20261024-learning-followup-1.3.7.md)

- **服务器稳定性**：线上后台已提供体验、容量、费用、事件与恢复图表；基础监控只在服务器保留告警。真实并发、完整客户端耗时、服务器到期日及套餐余量仍未接入，容量上限尚未经压测确认。继续观察同步历史队列恢复。[本轮证据](../../records/20261022-stability-dashboard.md)
- **交付待验**：用户在最新 iOS 1.3.18 / 3586476 / Android 测试候选及当前 readyoufife.com 验收学习/收藏、教程切换与失败恢复、笔记、答题卡往返、显示编号、固定导航及录音/AI完整流程；本轮代码检查不等同实际体验通过。还需验收人工确认1652词的学习记录迁移、频率/乱序、标签及词条/例句发音；iOS 还需验收新版游客学习、登录交接、会员引导与五题库随身听。正式 1.2.1 历史未验项保留在原记录。
- **缺陷排查**：非音频修复与本地回归已完成，不再标为“修复待启动”；剩余跨端 / 真机风险以[任务首页](../../workstreams/app-bug-audit/README.md)和[完成记录](../../workstreams/app-bug-audit/completion-2026-10-17.md)为准。该任务本身没有发布候选包。
- **内容运营**：10 月功能更新的四张 OPI 样例工单已完成批准后的发布，未决三项按当时用户确认排除；不再把首轮“待审核”当作最终状态。[最终结果](../../workstreams/feature-update-2026-10/execution.md)
- **旧任务收口**：1.0.0 任务仍保存旧材料与未填写的收口文件，不再用于描述当前上架版本；保留路径以兼容发布材料校验。[任务索引](../../workstreams/README.md)

以上是待核对事项，不代表新任务已经启动或获得外部操作授权。

## 实现事实与日常维护入口

- App 展示版本：[app-version.ts](../../../src/config/app-version.ts)；安装包版本、构建号和渠道以对应发布证据为准。
- 页面与业务：`app/`、`src/`；API 与合同：`services/api/`、`packages/contracts/`。
- Web 模式：[web-runtime.ts](../../../src/config/web-runtime.ts)；站点关系见[运行时拓扑](runtime-topology.md)。
- 商业能力：仓库已有 [iOS StoreKit 客户端](../../../src/features/native-commercial-testflight/react-native-iap-storekit-client.native.ts)与服务端合同，旧“未接 StoreKit、只有占位接口”描述已失效；源码存在不等于真实支付或全部渠道已验收，具体启用状态需按构建、运行配置和交付证据核对。
- 任务与进度：[任务索引](../../workstreams/README.md)；常用能力与副作用：[工具清单](../../tools/README.md)；具体命令：[命令参考](../developer/development-command-reference.md)。
- 长期约束仍只从[项目文档入口](../../README.md)进入，本页不新增规则。

维护时可直接更新受影响的一行并链接证据：任务结束核对状态，交付后核对渠道与待验项；
历史过程留在原记录，避免在概览中累积流水日志。

- **Android 1.3.2 与官网下载（11 月 13 日）**：用户明确授权正式上线；EdgeOne deployment `dpq5dl5b2k7g`，主干 `89d46fd2`，仅新增官网自动下载触发与回退提示。iOS 正式／测试更新渠道保持，本轮未提交新的 iOS 包。[发布证据](../../records/releases/20261113-course-remote-content.md)

- **测试教学后台配色（12 月 6 日）**：按最新反馈统一学生蓝色、教师绿色、预警琥珀色，仅 Ops 展示修正，账号与数据不变。[交付记录](../../workstreams/feizhu-courses/web-delivery.md#同日轻量配色修正)
