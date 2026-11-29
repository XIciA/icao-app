# AI 语音对练与 Agent 学习样板（2026-11-29）

本文件仅记录本轮 R13-B / R25 的实现与待验收项，不增加长期规则。

## 当前实现

- 发现页新增 AI 对练：自由语音、语音学习两种入口。
- OPI 与九百句学习页接入同一语音控制条。OPI 将当前题目、位置和参考内容作为上下文，老师按题序提问，提示词要求学生明确同意后才切题。
- Agent 工具操作：打开九百句、播放原音、0.5 倍重播、开始/结束回答、调用现有评分、上一题/下一题/跳题、收藏标签、单词高亮。
- 录音优先写入既有录音仓库，再保存当前学习记录。保存失败保留 PCM，阻止切题或覆盖重播；重试沿用同一段回答。
- 工具命令串行执行，绑定语音轮次题目与会话代次；手动换题会取消旧响应，迟到工具指令不会作用于新题。
- 报告页、失焦、返回和登录恢复时解除学习操作桥接并停止麦克风；取消连接后到达的权限/网络结果不能重新开麦。麦克风停止失败仍会尝试保存已有回答。
- 学习页面继续支持手动操作；手动启动其他录音/播放器时由现有音频总控交接，语音通话显示暂停，可按麦克风恢复。全双工期间 Agent 播放的原音由同一语音音频适配器处理，可被口述重播请求打断。
- iOS 本地 Expo 模块处理麦克风 PCM 与流式扬声器音频，启用语音处理；Web 使用 AudioWorklet。Android 暂无这一新增原生音频适配器，界面明确要求相应测试版本，不会模拟通话。
- 不替换现有 AI 评分模型或整个 ASR 流程。豆包对学生语音提供的文字可用于现有评分；直接以单一语音模型替代全部评分尚未验证。

## 官方协议依据

来源：[火山引擎端到端实时语音（Seeduplex）官方文档](https://docs.volcengine.com/docs/doubao-voice/end-to-end-real-time-voice-full-duplex-version?lang=zh)，2026-11-29 查阅。

该页面明确为豆包实时语音模型 **3.0（Seeduplex）**。它规定的 `session.model` 固定值是 **`1.2.6.1`**，并在完整示例中重复出现；该字段不是产品市场版本号，不能直接填写 `3.0`。

- 上游：`wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue`
- 鉴权：`X-Api-Key`，仅服务端使用。
- JSON 事件：`session.create` / `session.update`、`input_audio_buffer.append`。
- 输入：16 kHz / Int16 / 单声道 PCM，每 20 ms 分片 640 字节。
- 输出：`pcm_s16le` / 24 kHz；不把默认 Float32 PCM 当成 Int16 播放。
- 静音/恢复：`input_audio_mute.commit` / `input_audio_unmute.commit`。
- 打断：`response.cancel`。
- 工具调用：`response.function_call_arguments.done` 的 `items` 数组；回传 `conversation.item.create`，`items` 内使用 `role: tool`、同一 `call_id` 和 `content: [{type: input_text, text: ...}]`。使用本供应商协议，不直接套用其他实时 API 的单项消息结构。

## 开通与测试配置

需管理员开通豆包实时语音 3.0，并在[语音控制台 API Key 管理](https://console.volcengine.com/speech/new/setting/apikeys?projectName=default)创建可用密钥。普通文本模型权限不等于实时语音权限。

仅测试后端的私有环境配置：

- `DOUBAO_REALTIME_API_KEY`：实时语音密钥，禁止放入前端、仓库或聊天。
- `DOUBAO_REALTIME_VOICE`：默认采用官方示例 `zh_female_vv_jupiter_bigtts`，实际试听后确定。
- `ICAO_VOICE_STUDY_ENABLED=1`：显式开启样板。
- `ICAO_VOICE_ALLOWED_USERS`：允许参与样板的账号 ID，英文逗号分隔。默认没有账号可使用。

客户端先走已有登录鉴权及 AI 同意检查，取得 30 秒有效、一次使用的 WS 票据。票据通过 WS 子协议传递，不放入 URL。每账号只允许一个通话，单次最长 20 分钟；设置了消息大小、音频流量与积压上限。升级时再次校验登录与同意revision；通话中每30秒复核并续期同一同意revision的授权，复核期间停止转发，撤销或5秒超时即关闭连接。浏览器Origin复用API的CORS允许列表，原生无Origin请求可用；异常URL与消息逐层严格校验，上游诊断不会直接透传。此阶段没有开放计费入口，不绕过现有评分额度。

测试反向代理需将 `/v1/voice-study/socket` WebSocket Upgrade 转发至测试 API，客户端使用现有测试 API 基地址。保持生产服务配置不变。原生模块需重新构建测试包，单纯热更新不能增加该模块。

## 验证边界

已验证：11项新协议与授权测试；保存失败阻止切题/重播并可重试；工具队列拒绝旧题命令；既有学习、音频总控与 Web 录音仓库回归；TypeScript、相关 ESLint；Expo autolink 能识别新模块；Swift 语法解析。

待管理员开通服务后完成：真实供应商连接、上下行事件实际字段与试听、航空词汇识别、双工回声/打断、iOS 真机麦克风和蓝牙路由、Web 麦克风权限与播放手势、断网后学习记录恢复。完整 iOS 编译由本轮总体测试包流程验证。

无密钥时只会给出未配置提示，不会返回预录音频或假评分。**目前不能把“代码已接入真实 API”写成“已完成真实通话验收”。** 单次回答样板暂限两分钟，达到上限停止本题采集并提示保存，不能静默截断后声称完整保存。


补充验收限制：手动切题/返回时不等待云端转写，原始录音先保存。若转写结果随后才到，样板不会将它写入下一题；可通过既有评分流程从保存的录音恢复转写。语音命令与作答目前由模型意图判断，尚需真机验证“没听清、再播”等插话是否被混入回答。OPI 同一题追问的多次作答已合并保存；切到别题后再返回重录按现有重新作答行为处理。
