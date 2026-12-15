# Chat Demo Plus

基于 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) 的**非官方增强版**：一个直接调用 DeepSeek API 的本地聊天 Web App，外加一个极简 Android WebView 壳。

> 本项目与 DeepSeek（深度求索）官方无关，是基于其 MIT 开源示例的个人修改版。需要自备 DeepSeek API key（在应用设置里填写），调用费用自理。

由**树袋熊**和她的 AI 助手一起折腾出来的版本。

## 在原版基础上增加了什么

- **分支**：编辑提问会生成新版本（原回答保留）、重新生成、版本切换，以及**分支树面板**（高亮当前分支，点任意节点切换）
- **删除单轮**：把某轮「提问 + 回答」从当前分支移除，后面的轮次自动接上；被删内容保留为旁支，随时可从分支树翻回
- **编辑回答**：直接改 AI 回答的**正文**和**思考**（不重新请求模型）
- **提问两种编辑**：「发送」= 改完重新生成分支；「确定」= 只改提问内容，不重新生成
- **搜索**：本对话搜索（顶栏图标）与全局搜索（侧栏，跨所有会话、所有分支），结果带时间并按时间倒序
- **收藏**：跨会话收藏任意消息，并能定位到任意分支
- **每条回答的用量**：点回答操作栏的硬币图标，看该条回答的输入 / 缓存命中 / 未命中 / 输出 tokens、估算费用、上下文占用；刷新按钮后面常驻该回答自己的上下文百分比
- **朗读**：Android 系统 TTS（长文分段排队）、DeepSeek 在线语音（可切换）、自动朗读新回复开关
- **显示**：字号缩放（85%–130%）、夜间遮罩（0–90% 滑块）
- **账户余额**：设置里查询余额，并设定「低于 ¥__ 提醒」阈值
- **阅读辅助**：消息区左侧四个跳转按钮（上一轮 / 下一轮 / 回顶部 / 回底部）和右侧可拖动的整体滚动条，都是滑动时出现
- **移动端友好的分支树排版**（缩进封顶、两行预览）

## 目录结构

- 根目录：网页端源码（上游 chat-demo 的修改版）
- `android/`：Android WebView 壳源码（`MainActivity.java`、`AndroidManifest.xml`、图标与打包脚本）
  - 壳额外注入了两个 JS 桥：`window.AndroidTTS`（系统 `TextToSpeech`）和 `window.AndroidUI`（`setTextZoom` 字号缩放）
- `release/`：作者签名的预构建 APK（不是官方发布）

## 构建

### 网页端

需要 Node.js + pnpm：

```bash
pnpm install
NODE_ENV=production pnpm exec rspack build -c rspack.config.ts
```

产物在 `dist/`。（Windows PowerShell 里 `NODE_ENV=production` 请先 `$env:NODE_ENV='production'` 再执行。）

### Android APK

需要：

- Android SDK：`build-tools;35.0.0`、`platforms;android-35`
- JDK 21（`JAVA_HOME`）
- Python 3（`package_apk.py` 用）
- 设置 `ANDROID_HOME`

在仓库根目录先构建好 `dist/`，然后在 `android/` 目录运行：

```powershell
.\build.ps1 -Keystore <你的 keystore.jks> -KeyAlias <别名> -KeystorePass <密码> -Out ..\release\chat-demo-plus.apk
```

不传 `-Keystore` 只会生成未签名的 `aligned.apk`，需要自己用 `apksigner` 签名。

> 发布用的签名密钥不在仓库里。`release/` 里的 APK 和用你自己的密钥构建出的版本签名不同，不能互相覆盖安装；要装自己构建的版本请先卸载旧版。

## 许可

MIT License，见 [LICENSE](LICENSE)。原版版权归 DeepSeek（© 2026 DeepSeek）；本修改版同样以 MIT 协议发布。
