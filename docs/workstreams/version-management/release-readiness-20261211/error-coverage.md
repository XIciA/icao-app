# 请求错误与历史会话审查范围

本文件记录本轮实际代码入口、问题及验证边界；部署、构建、最终提交和用户验收状态以 `../execution-status.md` 为准。错误分类不改变会员、收费或内容授权规则。

| 入口 / 公共链路 | 本轮发现与处理 | 验证重点 |
| --- | --- | --- |
| `src/platform/api-client.ts`、`.web.ts` | 保留 HTTP 状态、业务码、Retry-After；异常 JSON/数组/非 JSON 不再覆盖原始权限或服务错误；Web 外部取消与超时分开 | 401、明确会员 403、普通 403、429、503、取消、异常响应 |
| `src/platform/request-error.ts` | 统一分类与操作；仅已知 membership 业务码引导会员；普通权限/内容不存在不盲目重试；未知错误不输出内部异常 | 分类、请求标识过滤、重试时机、正常空态 |
| 热点目录/详情/学习：`use-hotspot-overview.native`、`access-loader.native`、`HotspotAccessView.native` | 目录读取不再吞掉原因；会员权限、失效引用、离线授权到期分开；登录/会员入口保留返回位置 | 裸 403 与会员码独立断言；找不到引用与网络问题分开 |
| 题库目录/学习/模考：`repository.native`、`useQuestionBank.native`、`QuestionBankCatalog.native`、`QuestionBankStudyScreen.native`、`MockExamScreen.native` | 缓存 warning 保留原始错误；共享分类用于引导；模考选题不把普通权限当作缺题跳过 | 已有题库、已选题、离线内容、明确会员权限与取消 |
| 文章/词汇：`use-editorial` / `.native`、`use-vocabulary-catalog` 及对应 Screen | 保留错误类型、正常空数据、缓存与现有内容；使用正确登录/会员/重试动作 | 内容更新、页面返回、缓存刷新失败 |
| 共学/教学：`client`、`StudyCollaboration`、`TeachingScreen`、`TeachingStudentSpace`、`TeachingHomeworkTemplates` | 请求失败从通用重试改为分类；保留既有 owner/generation 与幂等 ID；合法权限限制不引导购买 | 临时老师/学员审批、五题库分享、录音、问答/作业、匿名撤回、越权拒绝 |
| 历史音频：`MediaAttachment` | 签名失败分类；登录返回当前真实路径，不再固定跳教学页面 | 当前路径参数、共享媒体权限、保存失败草稿 |
| 账号权益：`MemberFeatureGate`、三个 Commerce runtime | 保留权益查询原始原因；“查看会员”实际进入会员页面；未知权益不伪装未购买 | 有效/到期权益、401、普通权限、网络重试 |
| 用户反馈：`FeedbackHistory.native` | 正常无记录、读取失败和登录失效分开；使用已有提交/查看/回复/已读链路 | 账号隔离、后台回复、重复读取 |
| AI 历史：`PracticeScreen`、`PracticeReportView`、`PracticeSummary` | 首页、进行中、结束报告统一入口；独立 list/detail 状态，只读查看不调用 runtime.open；禁用通话中的历史回放和历史修改动作 | 开关历史、迟到响应、删除期间禁关、删除后新练习不重置、当前进度与回答不变化 |
| 实时语音与资源恢复 | Codex 独立复核发现语音错误只保留文字、资源失败隐藏重试入口，已定向修正；音频/图片保留 typed failure，网络/繁忙可手动重试，登录前保存学习，会员跳转保存失败留页 | typed cause 到实际按钮、401/会员/普通权限/繁忙；不改变录音保存与会话 owner |

Gemini 在 Antigravity 实际使用 `/teamwork` 分派历史与调用者改造，父代理维护共享分类。Codex 独立检查 diff，要求修正 primitive JSON、会员入口、登录返回位置、异步删除 runtime 归属、测试专用动态 import，以及末轮语音/媒体动作缺口。容量和媒体上传服务由互斥范围的 Codex 子代理处理；Git、共享服务、部署及费用仅由主负责人执行。

自动化单元测试使用 mock，不能证明真机麦克风、支付或 100 人真实供应商链路。实际测试后端使用新建隔离账号、真实 API/数据库/私有存储验证；不把历史证据或旧构建写成本轮最终验收。当前 EdgeOne Web 与 Native 共用的入口按仓库映射检查，旧 `vercel-legacy` 页面不另行重写。未触及的支付、账号注销及同步能力沿用原实现和回归，不声称本轮重新实测全部外部平台。

录音采集/持久化、首句字幕、图片默认显示及开关、三档字幕、层级选题、报告字段、连续高亮与共学保持既有实现；受影响回归结果与 TestFlight 真机验收分别记录。未知异常沿用「我的 → 意见反馈」，不展示密钥、内部堆栈或私人录音。

浏览器检查另外发现旧测试报告的“本轮时长”可跨越数天（12 月 4 日报告显示约 8,776 分钟）。现有 `PracticeSummary.tsx` 按 `endedAt ?? updatedAt` 与 `createdAt` 的差值显示墙钟时长，不能等同于实际通话或计费时长。本轮保留既有历史字段，没有改写旧报告或扣费数据；实际活跃时长的产品口径及历史补算未纳入本轮修复。
