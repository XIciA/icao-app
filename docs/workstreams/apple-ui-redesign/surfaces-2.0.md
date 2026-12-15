# 2.0.0 页面与功能对照表

[返回实施方案](migration-2.0.md)

依据 2026-12-15 工作副本 28f7a70b2a35 静态提取。每行是一项页面、弹层或工具注册。目标入口与代码名是接入线索，待沿调用链及实际交互确认。弹层沿用父页面，样例拆到实际使用场景。定稿后比对增删与改名，另查内联菜单、手势、动态参数、身份分支及旧版独有入口。

证据栏按代码、iPhone、Web 分开回填，附候选版本、操作结果和设计对照图路径。空白均表示待核对。工作台本身的测试与 1.3.x 测试不计入 2.0 通过记录。

## study.js

| 工作台 ID | 页面或弹层 | 正式入口或拟接位置 | 代码定位 | 重点操作 | 代码 / iPhone / Web |
|---|---|---|---|---|---|
| `home` | 题库 | /(tabs) | useStudyCatalog、TabPlaceholderScreen | 目标范围和横滑位置 | □ / □ / □ |
| `bank` | 题库目录 | /question-bank/[bankId] | QuestionBankCatalog、scopeDataset、loadCatalogProgress | 五库、锁定、题量、题组入口 | □ / □ / □ |
| `~switchBank` | 切换题库 | /question-bank/[bankId] | QuestionBankCatalog、scopeDataset、loadCatalogProgress | 五库、锁定、题量、题组入口 | □ / □ / □ |
| `topics` | 分类详情 | /question-bank/[bankId] | QuestionBankCatalog、scopeDataset、loadCatalogProgress | 五库、锁定、题量、题组入口 | □ / □ / □ |
| `global-search` | 全局搜索 | 拟接一级页搜索 | 目录、题库仓库与各模块可见范围 | 可访问结果、跳转、无结果、离线 | □ / □ / □ |
| `pdf` | 导出 900 句 | 900 句目录 | SentenceExportScreen、export-model、pdf-platform | 等级、场景、范围、取消、导出重试 | □ / □ / □ |
| `~pick` | 选择句子范围 | 900 句目录 | SentenceExportScreen、export-model、pdf-platform | 等级、场景、范围、取消、导出重试 | □ / □ / □ |
| `~printing` | 生成 PDF | 900 句目录 | SentenceExportScreen、export-model、pdf-platform | 等级、场景、范围、取消、导出重试 | □ / □ / □ |
| `preview` | PDF 预览 | 900 句目录 | SentenceExportScreen、export-model、pdf-platform | 等级、场景、范围、取消、导出重试 | □ / □ / □ |
| `study` | 练习 | /question-bank/[bankId]/study/[categoryId]/[topicId] | useStudySession、ChoiceList、StudySettingsSheet | 查词与作答互斥、断点和设置 | □ / □ / □ |
| `~answers` | 答题卡 | /question-bank/[bankId]/study/[categoryId]/[topicId] | useStudySession、ChoiceList、StudySettingsSheet | 查词与作答互斥、断点和设置 | □ / □ / □ |
| `~studySettings` | 学习设置 | /question-bank/[bankId]/study/[categoryId]/[topicId] | useStudySession、ChoiceList、StudySettingsSheet | 查词与作答互斥、断点和设置 | □ / □ / □ |
| `~lookup` | 查词结果 | /question-bank/[bankId]/study/[categoryId]/[topicId] | useStudySession、ChoiceList、StudySettingsSheet | 查词与作答互斥、断点和设置 | □ / □ / □ |
| `~stats` | 共学标签统计 | 学习页共学 | StudyCollaboration、community-ring | 人数去重、窄色段、切题 | □ / □ / □ |
| `~ask` | 向老师答疑 | 学习页答疑 | TeachingQuestions、AudioMessageComposer | 身份、原题、发送与取消 | □ / □ / □ |
| `~voice` | 语音提问 | 学习页答疑 | TeachingQuestions、AudioMessageComposer | 身份、原题、发送与取消 | □ / □ / □ |
| `~rerecord` | 重新录音 | 学习页录音与 AI | SpeakingPracticePanel、recording、ai-client | 资产替换、同意、转写、重试与额度 | □ / □ / □ |
| `~consent` | AI 数据处理提示 | 学习页录音与 AI | SpeakingPracticePanel、recording、ai-client | 资产替换、同意、转写、重试与额度 | □ / □ / □ |
| `transcript` | 本次转写 | 学习页录音与 AI | SpeakingPracticePanel、recording、ai-client | 资产替换、同意、转写、重试与额度 | □ / □ / □ |
| `score` | AI 评分 | 学习页录音与 AI | SpeakingPracticePanel、recording、ai-client | 资产替换、同意、转写、重试与额度 | □ / □ / □ |
| `report` | 学习报告 | 学习页及 /learning-records | StudyReport、session-recap、LearningRecordsScreen | 历史只读、回放、删除与回题 | □ / □ / □ |
| `recap` | 学习回顾 | 学习页及 /learning-records | StudyReport、session-recap、LearningRecordsScreen | 历史只读、回放、删除与回题 | □ / □ / □ |
| `review` | 历史作答 | 学习页及 /learning-records | StudyReport、session-recap、LearningRecordsScreen | 历史只读、回放、删除与回题 | □ / □ / □ |

## discover.js

| 工作台 ID | 页面或弹层 | 正式入口或拟接位置 | 代码定位 | 重点操作 | 代码 / iPhone / Web |
|---|---|---|---|---|---|
| `discover` | 发现 | /(tabs)/discover | DiscoverHomeScreen | 定稿入口、会员拦截和返回 | □ / □ / □ |
| `ai` | Echo ICAO 首页 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `~ai-exam-confirm` | 15 分钟 OPI 模拟考试 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `ai-call` | Echo ICAO 通话中 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `~ai-add` | 添加本轮题目 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `~ai-queue` | 本轮记录与题单 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `ai-history` | 历史报告 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `ai-report-detail` | 对练报告 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `ai-question-review` | 单题记录 | /content/voice-study | VoiceStudyHomeScreen、OpiCallSession、voice-session | 选题、首句、收音、续题、报告、计量 | □ / □ / □ |
| `vocab` | 单词学习首页 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-book` | 词书详情 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `~vocab-reset-confirm` | 重新学习词书 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-list` | 单词列表 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-study` | 单词学习模式 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-done` | 学习完成 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-test` | 词汇测评 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-test-result` | 测评结果 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `vocab-wrong` | 错词复习 | /content/vocab | VocabularyScreen、useVocabularyCatalog、study-session、test-engine | 三词书、例句音频、续学、测评和重学 | □ / □ / □ |
| `radio` | 随身听播放器 | /content/radio | RadioPlayerScreen、RadioPlayerProvider、RadioMiniPlayer | 队列、间隔、后台、中断、恢复 | □ / □ / □ |
| `~radio-queue` | 播放队列 | /content/radio | RadioPlayerScreen、RadioPlayerProvider、RadioMiniPlayer | 队列、间隔、后台、中断、恢复 | □ / □ / □ |
| `~radio-banks` | 切换随身听题库 | /content/radio | RadioPlayerScreen、RadioPlayerProvider、RadioMiniPlayer | 队列、间隔、后台、中断、恢复 | □ / □ / □ |
| `~radio-interval` | 播放间隔 | /content/radio | RadioPlayerScreen、RadioPlayerProvider、RadioMiniPlayer | 队列、间隔、后台、中断、恢复 | □ / □ / □ |
| `mock` | 模拟练习配置 | /content/mock-exam | MockExamScreen、build-session、sentence-replay | 抽题、重听、交卷与退出 | □ / □ / □ |
| `mock-history` | 模拟练习历史 | 模考入口及 /learning-records | learning-record-storage、loadLearningRecordReview | 筛出 mock_exam、未完成、复盘 | □ / □ / □ |
| `mock-run` | 模拟作答中 | /content/mock-exam | MockExamScreen、build-session、sentence-replay | 抽题、重听、交卷与退出 | □ / □ / □ |
| `mock-result` | 学习记录 | /content/mock-exam | MockExamScreen、build-session、sentence-replay | 抽题、重听、交卷与退出 | □ / □ / □ |
| `training` | 专项训练目录 | /content/training、/emergency-phrases | TeachingTrainingBoundary、content/training | 专项权限、词组与真题关联 | □ / □ / □ |
| `training-drill` | 数字与通话专项 | /content/training、/emergency-phrases | TeachingTrainingBoundary、content/training | 专项权限、词组与真题关联 | □ / □ / □ |
| `emergency` | 紧急情况词组训练 | /content/training、/emergency-phrases | TeachingTrainingBoundary、content/training | 专项权限、词组与真题关联 | □ / □ / □ |
| `hotspots` | OPI 热点列表 | /content/hotspot、/content/hotspot/[briefId] | content/hotspot、热点 study 路由 | 详情到正确题目、更新后跳转 | □ / □ / □ |
| `hotspot-detail` | 热点详情 | /content/hotspot、/content/hotspot/[briefId] | content/hotspot、热点 study 路由 | 详情到正确题目、更新后跳转 | □ / □ / □ |
| `resources` | 资源分享 | /content/resources、/content/resources/[articleSlug] | ContentLibraryScreen、ResourceEditorialScreen | 正文原文、长文、返回位置 | □ / □ / □ |
| `article` | 文章详情 | /content/resources、/content/resources/[articleSlug] | ContentLibraryScreen、ResourceEditorialScreen | 正文原文、长文、返回位置 | □ / □ / □ |

## profile.js

| 工作台 ID | 页面或弹层 | 正式入口或拟接位置 | 代码定位 | 重点操作 | 代码 / iPhone / Web |
|---|---|---|---|---|---|
| `me` | 我的 | /(tabs)/profile | ProfileHomeScreen、ProfileLearningCard | 真实身份、今日数据和入口 | □ / □ / □ |
| `teach` | 飞猪教学首页 | /teaching | TeachingScreen、TeachingStatus | 角色、审核、拒绝原因与暂停 | □ / □ / □ |
| `~mentor-info` | 带教老师与身份 | /teaching | TeachingScreen、TeachingStatus | 角色、审核、拒绝原因与暂停 | □ / □ / □ |
| `~student-ask` | 向陈机长提问 | /teaching | TeachingQuestions、SharedQuestionView | 师生分流、原题快照、消息与未读 | □ / □ / □ |
| `~confirm-first-share` | 首次共享确认 | /teaching | TeachingDossierScreen、TeachingStudentSpace | 学生切换、授权、首次共享和撤回 | □ / □ / □ |
| `~qa-question-snapshot` | 关联原题与学习状态 | /teaching | TeachingQuestions、SharedQuestionView | 师生分流、原题快照、消息与未读 | □ / □ / □ |
| `teach-apply` | 教学身份申请 | /teaching | TeachingScreen、TeachingStatus | 角色、审核、拒绝原因与暂停 | □ / □ / □ |
| `teach-status` | 审核状态 | /teaching | TeachingScreen、TeachingStatus | 角色、审核、拒绝原因与暂停 | □ / □ / □ |
| `teach-calendar` | 课程记录与月历 | /teaching | TeachingCalendar、TeachingLessons | 筛选、日期、课时和编辑 | □ / □ / □ |
| `teach-lessons` | 课程记录 | /teaching | TeachingCalendar、TeachingLessons | 筛选、日期、课时和编辑 | □ / □ / □ |
| `teach-lesson-form` | 课程单 | /teaching | TeachingCalendar、TeachingLessons | 筛选、日期、课时和编辑 | □ / □ / □ |
| `teach-students` | 我的学生 | /teaching | TeachingDossierScreen、TeachingStudentSpace | 学生切换、授权、首次共享和撤回 | □ / □ / □ |
| `teach-dossier` | 学生档案 | /teaching | TeachingDossierScreen、TeachingStudentSpace | 学生切换、授权、首次共享和撤回 | □ / □ / □ |
| `teach-space` | 共享学习空间 | /teaching | TeachingDossierScreen、TeachingStudentSpace | 学生切换、授权、首次共享和撤回 | □ / □ / □ |
| `teach-homework` | 作业管理 | /teaching | TeachingHomework、TeachingHomeworkTemplates | 模板、布置、提交、附件与批改 | □ / □ / □ |
| `teach-hw-assign` | 布置作业 | /teaching | TeachingHomework、TeachingHomeworkTemplates | 模板、布置、提交、附件与批改 | □ / □ / □ |
| `teach-hw-templates` | 我的作业模板 | /teaching | TeachingHomework、TeachingHomeworkTemplates | 模板、布置、提交、附件与批改 | □ / □ / □ |
| `teach-hw-grade` | 作业详情 | /teaching | TeachingHomework、TeachingHomeworkTemplates | 模板、布置、提交、附件与批改 | □ / □ / □ |
| `teach-hw-submit` | 提交作业 | /teaching | TeachingHomework、TeachingHomeworkTemplates | 模板、布置、提交、附件与批改 | □ / □ / □ |
| `teach-qa` | 答疑待办 | /teaching | TeachingQuestions、SharedQuestionView | 师生分流、原题快照、消息与未读 | □ / □ / □ |
| `auth-login` | 登录与注册 | /auth/[slug]、启动流程 | AuthProvider、phone-otp-challenge-store | 登录续接、验证码超时、恢复与取消 | □ / □ / □ |
| `auth-code` | 输入验证码 | /auth/[slug]、启动流程 | AuthProvider、phone-otp-challenge-store | 登录续接、验证码超时、恢复与取消 | □ / □ / □ |
| `auth-forgot` | 忘记密码 | /auth/[slug]、启动流程 | AuthProvider、phone-otp-challenge-store | 登录续接、验证码超时、恢复与取消 | □ / □ / □ |
| `personal` | 个人资料 | /account/profile | AccountProfilePage、profile-store | 编辑、取消、保存与换号 | □ / □ / □ |
| `~edit-name` | 修改昵称 | /account/profile | AccountProfilePage、profile-store | 编辑、取消、保存与换号 | □ / □ / □ |
| `~goal-picker` | 备考设置 | 首页与首次设置 | InitialStudySetup、StudyPreferencesSheet | 目标、范围同步与重入 | □ / □ / □ |
| `membership` | 会员权益 | /account/membership、我的 | MembershipRoutePage、MembershipStatus、AiAllowanceCard | 恢复、暂停、到期、购买状态与额度 | □ / □ / □ |
| `ai-quota` | AI 使用额度 | /account/membership、我的 | MembershipRoutePage、MembershipStatus、AiAllowanceCard | 恢复、暂停、到期、购买状态与额度 | □ / □ / □ |
| `study-stats` | 学习统计 | 拟接我的学习统计 | LearningRecord、getLearningRecords | 日期边界、时长去重、空数据 | □ / □ / □ |
| `records` | 学习记录 | 学习页及 /learning-records | StudyReport、session-recap、LearningRecordsScreen | 历史只读、回放、删除与回题 | □ / □ / □ |
| `annotations` | 我的标注 | /annotations | MyAnnotationsScreen、annotations | 标注筛选、回题与删除 | □ / □ / □ |
| `favorites` | 单词收藏 | /word-favorites | WordFavoritesScreen、favorites | 收藏、音频、去重 | □ / □ / □ |
| `downloads` | 下载管理 | /account/downloads | DownloadManagementScreen、download-manager | 平台支持、下载、中断和更新 | □ / □ / □ |
| `settings` | 设置 | /account/settings、/account/sync | AccountScreen、learning-sync | 同步重试和退出隔离 | □ / □ / □ |
| `security` | 账号安全 | /account/[slug] | AccountScreen、LoginMethodSheet、AuthProvider | 绑定、改密、注销与取消 | □ / □ / □ |
| `~login-methods` | 登录方式 | /account/[slug] | AccountScreen、LoginMethodSheet、AuthProvider | 绑定、改密、注销与取消 | □ / □ / □ |
| `bind-phone` | 手机号绑定 | /account/[slug] | AccountScreen、LoginMethodSheet、AuthProvider | 绑定、改密、注销与取消 | □ / □ / □ |
| `change-pwd` | 修改密码 | /account/[slug] | AccountScreen、LoginMethodSheet、AuthProvider | 绑定、改密、注销与取消 | □ / □ / □ |
| `privacy` | 隐私与数据 | /account/privacy | privacy-self-service、CommunityPrivacySetting | 撤回、删除边界、失败恢复 | □ / □ / □ |
| `delete-account` | 注销账号 | /account/[slug] | AccountScreen、LoginMethodSheet、AuthProvider | 绑定、改密、注销与取消 | □ / □ / □ |
| `feedback` | 反馈与考情 | 反馈入口 | features/feedback | 反馈分类、历史、附件和草稿 | □ / □ / □ |
| `feedback-history` | 反馈记录 | 反馈入口 | features/feedback | 反馈分类、历史、附件和草稿 | □ / □ / □ |
| `guide` | 使用指南 | 设置及引导 | features/usage-guide | 入口位置、步骤锚点、取消和恢复 | □ / □ / □ |
| `about` | 关于听你五个 | /info/[slug]、/legal/[slug] | features/info、根布局 | 协议版本、阅读和返回 | □ / □ / □ |
| `legal` | 协议与政策 | /info/[slug]、/legal/[slug] | features/info、根布局 | 协议版本、阅读和返回 | □ / □ / □ |
| `download` | 下载 App | /download | AppDownloadScreen | 正式与测试渠道隔离 | □ / □ / □ |
| `components` | Apple 视觉组件总览 | 组件和状态样例 | components/ui、components/states | 逐种映射实际触发点，不新增展示路由 | □ / □ / □ |

## states.js

| 工作台 ID | 页面或弹层 | 正式入口或拟接位置 | 代码定位 | 重点操作 | 代码 / iPhone / Web |
|---|---|---|---|---|---|
| `startup` | 启动品牌与恢复页 | 根布局 | _layout.native、GlobalLoadingScreen、app-updates | 冷启动、恢复、升级与取消 | □ / □ / □ |
| `splash` | 欢迎落地页 | 根布局 | _layout.native、GlobalLoadingScreen、app-updates | 冷启动、恢复、升级与取消 | □ / □ / □ |
| `loading-global` | 全局加载页 | 根布局 | _layout.native、GlobalLoadingScreen、app-updates | 冷启动、恢复、升级与取消 | □ / □ / □ |
| `loading-local` | 局部返回加载页 | 根布局 | _layout.native、GlobalLoadingScreen、app-updates | 冷启动、恢复、升级与取消 | □ / □ / □ |
| `legal-gate` | 协议确认 / 更新门 | /info/[slug]、/legal/[slug] | features/info、根布局 | 协议版本、阅读和返回 | □ / □ / □ |
| `~initial-setup` | 首次登录备考设置 | 首页与首次设置 | InitialStudySetup、StudyPreferencesSheet | 目标、范围同步与重入 | □ / □ / □ |
| `~app-update` | 发现新版本弹窗 | 根布局 | _layout.native、GlobalLoadingScreen、app-updates | 冷启动、恢复、升级与取消 | □ / □ / □ |
| `~member-expiry` | 会员到期提醒弹层 | /account/membership、我的 | MembershipRoutePage、MembershipStatus、AiAllowanceCard | 恢复、暂停、到期、购买状态与额度 | □ / □ / □ |
| `~guide-tour` | 使用指南聚光灯遮罩 | 设置及引导 | features/usage-guide | 入口位置、步骤锚点、取消和恢复 | □ / □ / □ |
| `centered-states` | 14 种全屏状态页 | 组件和状态样例 | components/ui、components/states | 逐种映射实际触发点，不新增展示路由 | □ / □ / □ |
| `account-restore` | 账号恢复异常页 | /auth/[slug]、启动流程 | AuthProvider、phone-otp-challenge-store | 登录续接、验证码超时、恢复与取消 | □ / □ / □ |
| `teaching-gate` | 飞猪专项权限拦截 | /teaching | TeachingScreen、TeachingStatus | 角色、审核、拒绝原因与暂停 | □ / □ / □ |
| `inline-errors` | 全站红字与异常总览 | 组件和状态样例 | components/ui、components/states | 逐种映射实际触发点，不新增展示路由 | □ / □ / □ |
| `alerts-gallery` | 系统弹窗与危险确认 | 组件和状态样例 | components/ui、components/states | 逐种映射实际触发点，不新增展示路由 | □ / □ / □ |
| `~confirm-cellular` | 移动网络下载确认 | /account/downloads | DownloadManagementScreen、download-manager | 平台支持、下载、中断和更新 | □ / □ / □ |
| `~confirm-clear-data` | 清除全部学习数据 | /account/privacy | privacy-self-service、CommunityPrivacySetting | 撤回、删除边界、失败恢复 | □ / □ / □ |
| `~confirm-clear-ai` | 删除全部 AI 结果 | /account/privacy | privacy-self-service、CommunityPrivacySetting | 撤回、删除边界、失败恢复 | □ / □ / □ |
| `~confirm-revoke-ai` | 撤回 AI 同意 | /account/privacy | privacy-self-service、CommunityPrivacySetting | 撤回、删除边界、失败恢复 | □ / □ / □ |
| `~confirm-leave-exam` | 退出模拟考试确认 | /content/mock-exam | MockExamScreen、build-session、sentence-replay | 抽题、重听、交卷与退出 | □ / □ / □ |
| `~confirm-discard-fb` | 放弃未保存反馈 | 反馈入口 | features/feedback | 反馈分类、历史、附件和草稿 | □ / □ / □ |
| `~confirm-logout` | 退出登录确认 | /account/settings、/account/sync | AccountScreen、learning-sync | 同步重试和退出隔离 | □ / □ / □ |

## art-lab.js

| 工作台 ID | 页面或弹层 | 正式入口或拟接位置 | 代码定位 | 重点操作 | 代码 / iPhone / Web |
|---|---|---|---|---|---|
| `art-lab` | 配图工作台 | 工作台工具 | 配图选型清单 | 只提取选定素材 | 选型核对 |

## 从正式版反查工作台

按 src/app 的 29 个入口文件核对，合并同名平台实现后共 23 项，含系统回调。根布局、标签布局、迷你播放器、引导、登录恢复及全局拦截另按跨页行为检查。这里只完成静态路径覆盖，暂未验证实际跳转。

| src/app 入口 | 目标或去向 | 重点分支 |
|---|---|---|
| `index` | startup、home | 启动重定向、恢复和游客 |
| `+native-intent` | 系统回调 | 第三方登录回跳和重复回调 |
| `(tabs)/index` | home | 目标与范围切换、首页快捷进入 |
| `(tabs)/discover` | discover | 课程入口与专项训练去向按终稿核对 |
| `(tabs)/profile` | me | 游客、学员、教师、未读及设置 |
| `account/[slug]` | personal、membership、settings、downloads、privacy、security | profile、edit-profile、membership、settings、sync、downloads、privacy、security、bind-phone、password、delete-account |
| `annotations` | annotations | 标注筛选、范围学习、回原题 |
| `auth/[slug]` | splash、auth-login | splash、login 和内联验证码、找回密码、拦截后继续 |
| `content/[slug]` | vocab、radio、mock、hotspots、resources | vocab、radio、mock-exam、hotspot、resources。courses 按终稿核对。ai-report 在正式产品已隐藏，不能因同名报告误开放 |
| `content/hotspot/[briefId]` | hotspot-detail | 旧热点、更新后跳转 |
| `content/hotspot/[briefId]/study` | study | 保留热点身份、关联范围和返回 |
| `content/resources/[articleSlug]` | article | 长文、图片和来源 |
| `content/training` | training、training-drill | 保留 TeachingTrainingBoundary 和训练进度 |
| `content/voice-study` | ai、ai-call | 自由练习、口试、报告与挂断恢复 |
| `download` | download | Web 发布不能更新 Android 安装包 |
| `emergency-phrases` | emergency | 专项原句与返回位置 |
| `info/[slug]` | about、guide、feedback、legal | about、help、guide、tutorial、feedback、agreement、privacy、services。保留纠错来源参数 |
| `learning-records` | records、review、mock-history | 普通学习、热点和模考历史，不混入 AI 结果副本 |
| `legal/[slug]` | legal、legal-gate | 协议与隐私路由共用 InfoScreen，核对授权版本和返回 |
| `question-bank/[bankId]/index` | bank、topics | 五个 bankId、空范围、锁定、共享只读与退役题 |
| `question-bank/[bankId]/study/[categoryId]/[topicId]` | study、review | 题组、场景、收藏、模考、历史、语音入口，保留原 ID |
| `teaching` | teach 及全部教学子状态 | 师生权限、课时、空间、答疑、作业、附件 |
| `word-favorites` | favorites | 查词、收藏与取消同步 |
