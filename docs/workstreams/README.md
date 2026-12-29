# 任务文档

- [本轮需求与交付边界](app-experience-and-discovery/requirements.md) · [进度与待办](app-experience-and-discovery/execution.md) · [补词说明](app-experience-and-discovery/word-lookup-maintenance.md)

- [体系课程远程内容与课时展示](course-remote-content/implementation.md)：Web 与 TestFlight 1.3.2 / 3596175 已交付，真机待验；模拟练习录音保持暂停。

本目录保存任务方案与执行材料，不具项目级长期规则效力。任务文件只有在用户当前明确采用后，才在对应范围内指导执行。
历史“已确认”“待完成”和目录存在本身都不代表当前授权或进度，继续任务时先核对代码与真实状态。

各渠道交付与优先关注事项见[项目管理概览](../resources/project/product-state.md)。
本页提供任务入口，任务自身的首页或最终记录负责解释细节。

## 现存材料

- [题目删除与用户记录一致性](question-retirement/README.md)包括本轮服务端处理和下次 App 的单题故障隔离。

- [听你五个 2026 圣诞会员券领取方案](christmas-pass-2026/README.md)：网页与 App 注册、领券、好友助力、自助兑换、班主任代办和渠道统计。

- [2.0 AI 评分与口语对练](ai-review-2.0/README.md)覆盖四库、对练、模考及分阶段验证。

- [飞猪课程](feizhu-courses/requirements.md)：已确认教学需求；[网页开发与验收](feizhu-courses/web-delivery.md)。

- [下次大改上线前：修复应用更新机制](app-update-reliability/requirements.md)：2026-11-05 用户确认本次不改；下一次较大改版、需要上线新版本时，一并修复双端自动检查与漏弹问题。

- [安卓下载、单词响应与局部显示修复](experience-optimization-2026-11/android-download-vocabulary-response-plan.md)：用户已授权实施并交付 TestFlight 与同正式身份的安卓提前体验包；保留正式更新渠道。

- [学习结束页与下载状态优化](experience-optimization-2026-11/study-recap-and-status-design.md)：四入口共用列表与条目，已纳入统一 PR #330，并随 TestFlight 3596170 与受影响 Web 交付；真机待验。

- [学习保存与内容链路修复](app-self-check/implementation.md)：下载／离线音频回归及三个任务增量已由 PR #330 统一交付，API/Web 已上线，TestFlight 1.3.1 / 3596170 内部测试组可用；用户真机验收待完成。
- [新题与查词联动历史调查](content-workflow/word-lookup-follow-up-2026-10-22.md)：检查标准统一归入项目长期边界，不再维护第二套规则。

- [三本词书全题库整理](vocabulary-three-books/README.md)：1833词、学习状态兼容迁移、频次/乱序及新增音频交接；待统一合并与测试交付。

- [听力答题卡与维护经验文档方案](listening-answer-card/README.md)：待用户确认；听力答对绿、答错红，未答沿用已学/未学，并拟定长期规则与经验文档安排；尚未修改产品代码。

- [2026-10-25 App综合修复](app-repair-2026-10-25/README.md)：个人页、登录、会员状态、教学与随身听修复；用户要求完成检查后暂缓发布，等待单词任务统一整合。

- [学习与全局交互修复](learning-ui-repair-20261024/README.md)：2026-10-24全量口述需求、逐项进度与三端测试交付台账。

- [会员定价与后续统一提审](membership-pricing/README.md)：2026-10-22 三档长期售价与划线价、苹果后台调价结果；本轮不构建、不提审，待其他任务完成后统一提交。
- [使用指南与首次使用引导](guide-and-onboarding-2026-10/requirements.md)：统一教学逻辑、极简细线聚光灯；[执行记录](guide-and-onboarding-2026-10/execution.md)。

- [内容发布完整链路核验](content-workflow/chain-audit-2026-10-19.md)：题库、音频、历史热点兼容能力与当前差距；历史证据；执行标准统一引用项目长期边界的全链路标准及内容处理规则。

- [2026 年 10 月功能更新](feature-update-2026-10/requirements.md)：本轮已确认需求；[执行记录](feature-update-2026-10/execution.md)与[内容工单操作](feature-update-2026-10/content-operations.md)。
- [App 异常输出与逻辑缺陷排查](app-bug-audit/README.md)：本次长任务的目标、证据、方案和接续记录；非音频修复与本地回归已完成；[完成记录](app-bug-audit/completion-2026-10-17.md)列明证据和剩余真机风险，该任务未构建或发布版本。
- [App Store 1.0.0](app-store-1.0.0/requirements.md)：旧首发任务材料；收口文件仍为历史占位，不代表当前 App Store 未上线。当前版本见[管理概览](../resources/project/product-state.md)。
- [App Store 1.0.0 最终发布](app-store-1.0.0-final-release/requirements.md)：旧候选发布方案，不作为当前版本进度；继续使用前核实目标与候选版本。

- [1.2.1 启动方案](startup-b-121.md)：实现说明；三端交付见[10 月 20 日发布记录](../records/releases/20261020-startup-b-1.2.1.md)，后续安卓正式更新见[10 月 21 日记录](../records/releases/20261021-app-updates-1.2.1.md)。

部分路径暂保留，因为 package.json、发布脚本和材料校验直接依赖其内容。保留路径不延续旧授权。
已交付的 [本地运营后台任务](../records/workstreams/local-admin-console/README.md) 转入历史记录。
新任务按需建立独立目录，已结束任务归入 records/workstreams；迁移前检查脚本和文档引用。

返回 [项目文档入口](../README.md)。

- [使用指南统一整改](guide-unification-2026-10-24/execution.md)：聚光灯、弹层、返回与按模块恢复；与学习页面修复统一交付。

- [2026-10-26功能优化](next-round-2026-10/requirements.md)：已确认方案，正在实施；含反馈复用、900句场景、重听及听力高亮。

- [离线学习与启动恢复](offline-learning-2026-10/final-plan.md)：1.4.0 测试候选已交付、真机待验；[实施记录](offline-learning-2026-10/implementation.md)、[真机验收清单](offline-learning-2026-10/device-acceptance.md)。

- [版本管理迁移](version-management/README.md)：已确认三层分支与独立测试数据需求，实施进度及阻塞记录。

- [2026-11-26 学习体验升级](next-round-2026-11-26/requirements.md)：11 项已经 PR #388 合入 develop；测试 API、词库 v9 和本地 Web 已就绪，TestFlight 1.3.3（3596179）已交付内部测试组，豆包开通与用户验收待完成。见[执行计划与记录](next-round-2026-11-26/implementation-plan.md)；仅测试交付，不发布正式版。

- [AI 对练视觉参考接入](voice-practice-visual-integration/README.md)：2026-12-10 用户确认参考，接入真实业务，仅开发测试网页。
