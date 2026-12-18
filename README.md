# Chat Demo Plus

<img src="android/res/mipmap-xxxhdpi/ic_launcher.png" width="96" alt="Chat Demo Plus icon">

基于 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) 的**非官方增强版**：一个直接调用 DeepSeek API 的本地聊天 Web App，外加一个极简 Android WebView 壳。

> 本项目与 DeepSeek（深度求索）官方无关，是基于其 MIT 开源示例的个人修改版。需要自备 DeepSeek API key（在应用设置里填写），调用费用自理。

由**树袋熊**和她的 AI 助手一起折腾出来的版本。

使用说明（安装、每个功能解决什么痛点、常见问题）：[USAGE.md](USAGE.md)

## 在原版基础上增加了什么

- **分支**：编辑提问会生成新版本（原回答保留）、重新生成、版本切换，以及**分支树面板**（高亮当前分支，点任意节点切换）
- **删除单轮 / 回收站**：把某轮「提问 + 回答」从当前分支移除，后面的轮次自动接上；被删内容保留为旁支并进回收站（分支树面板里），可任选位置恢复（原位有标记）或移出回收站（不再可恢复）
- **编辑回答**：直接改 AI 回答的**正文**和**思考**（不重新请求模型）
- **弹窗与返回**：所有弹窗右上角有关闭 X；内容太长时标题栏/底部固定，内容区独立滚动；Android 返回键/返回手势先关最上层弹窗，再关分支树/回收站/预览/搜索/手机侧栏，无可关闭层才退出（不需要额外权限）
- **提问两种编辑**：「发送」= 改完重新生成分支；「确定」= 只改提问内容，不重新生成
- **搜索**：本对话搜索（顶栏图标）与全局搜索（侧栏，跨所有会话、所有分支），结果带时间并按时间倒序
- **收藏**：跨会话收藏任意消息，并能定位到任意分支
- **每条回答的用量**：点回答操作栏的硬币图标，看该条回答的输入 / 缓存命中 / 未命中 / 输出 tokens、估算费用、上下文占用；刷新按钮后面常驻该回答自己的上下文百分比
- **会话用量合计**：分支树面板顶部显示本会话所有分支的回答数、输入/输出 tokens 与估算费用
- **上下文压缩 / 前情提要**：把前面的对话压成一张可编辑的「前情提要」卡（附在系统提示词后）；旧消息全部保留在分支树。手动入口在分支树底部；设置 → 高级可选「无感自动」并设阈值与保留轮次（默认阈值空 = 不自动压缩）；用到自动压缩阈值的 90%（阈值 80% → 72% 提示；未设阈值或自动压缩未生效时按 90%）顶部提示，叉掉后最后一条的上下文百分比变橙色大字；卡上可「切回压缩前」、展开被压掉的 N 轮完整问答（每次 20 轮）；自动压缩提示带「切回压缩前」；大对话分支树列出根分支；搜「前情提要」可直接搜到摘要
- **MCP 记忆（Ombre）**：设置 → 高级填 MCP 地址（streamable HTTP，末尾 /mcp；同一 WiFi 下可用 `http://电脑IP:8000/mcp`，或 https 隧道）与可选令牌，可测试连接；提问前自动用问题调 `breath` 检索，结果附在系统提示词后；回答后自动调 `hold` 写入（可分别开关）；连不上静默降级，不影响聊天；「这轮我看到了什么」预览也会显示实际检索到的记忆。不接 MCP 时完全是原来的聊法。想把 Ombre 放到云服务器/小主机：按 Ombre-Brain 官方 README 部署，HTTPS 反代后填 `https://域名/mcp`，公网务必加鉴权（见下方「可选：自建 Ombre 记忆服务」）
- **这轮我看到了什么**：分支树面板底部预览下次发送给模型的上下文（系统提示词、历史消息、时间/位置快照、下一条提问），与实际发送用同一套转换规则
- **朗读**：Android 系统 TTS（长文自动分段排队、可选已安装的 TTS 引擎、长文可读）、DeepSeek 在线语音（可切换）、自动朗读新回复开关（关闭 / 仅当前会话 / 所有会话）
- **语音转文字（可选）**：默认关闭；在 设置 → 语音 开启后输入框才显示麦克风按钮。第一次点麦克风才会申请系统麦克风权限，录音发送到 DeepSeek ASR 接口转成文字；关闭时不会再请求或使用麦克风。启动时按钮会先转圈“正在打开麦克风…”，变成“录音中”后才开始计时，说完再点一次结束
- **显示**：字号缩放（85%–130%，通过 WebView 的 setTextZoom）、夜间遮罩（0–90% 滑块，仅夜间模式生效）；APK 顶栏状态栏/底部导航栏跟随当前主题变色（跟随系统时用壳原生 uiMode 桥接）
- **账户余额**：设置里查询余额，并设定「低于 ¥__ 提醒」阈值；低于提醒值时主界面提示一次（可叉掉），之后最后一条回答的小硬币变成一碗饭 🍚，余额回到提醒值以上恢复硬币
- **名字与头像（可选）**：设置 → 通用可设「我 / 助手」的名字和头像，只改显示，不改系统提示词；都留空维持原样
- **系统提示词（高级）**：默认使用官方原句，可在设置里自定义；修改可能影响回答风味，可一键恢复官方原句
- **导出 / 迁移当前对话**：勾选轮次导出 Markdown、导出 DeepSeek 官方格式 ZIP（可导入本 App / RikkaHub / 官方 chat-demo）、把所选轮次复制成新对话（原对话不动），或把含全部分支的对话导出为 Markdown / JSON
- **本地自动备份**：按天自动把整库（DeepSeek 导出 ZIP）存在应用自己的备份区，可设保留份数；支持立即备份、导出、恢复；设置也可单独导出/导入
- **设置备份（JSON）**：只接受本机设置 JSON（不含 API key 与对话）；聊天记录 ZIP 请走「导入历史对话」，误选时会明确提示
- **导入历史对话**：支持 DeepSeek 导出的 ZIP，可选「仅添加（存副本）」「仅添加（跳过重复）」或「覆盖全部」
- **大对话性能**：一个会话默认只渲染最近 40 条消息（顶部可点「显示更早的 N 条消息」加载更多）；搜索、收藏、分支树定位到旧消息时会按需自动补载；超过 300 条消息的会话，分支树只列「有多个版本的分支点」（不再递归渲染几千个节点），普通消息用搜索/收藏定位；分支树/这轮我看到了什么/压缩上下文/回收站/搜索/收藏面板右侧都有可拖动的滚动条，长内容可直接拖到底
- **阅读辅助**：消息区左侧四个跳转按钮（上一轮 / 下一轮 / 回顶部 / 回底部）和右侧可拖动的整体滚动条，都是滑动时出现
- **防手滑**「删除全部对话」收进默认折叠的「危险操作」区，需要展开并再次确认
- **草稿自动保存**：输入框中未发送的文字会被保存，页面重载后可恢复
- **关于**：设置里显示当前版本号
- **使用说明自带**：安装 / 升级后自动在对话列表生成一条「📖 Chat Demo Plus 使用说明」；说明书内容版本更新时自动刷新，新改动带 **🆕 本次更新** 标记。删掉后不会自动塞回，可在 设置 → 高级 → 使用说明对话 重新载入
- **长按复制键选择文本**：每条消息的复制键点按复制整条；长按约半秒打开「选择文本」层，点起点/终点、高亮选中文字，可复制或分享，也可全选。设置 → 通用可关闭（默认开启）
- **纯文本分享**：设置 → 数据管理 → 导出 / 迁移当前对话，勾选轮次后「分享所选（纯文本）」，走系统分享面板；不生成链接、不上传，不含思考/系统提示词/记忆/附件原文件。取不到系统分享时降级复制；超 10 万字也会降级复制

## 目录结构

- 根目录：网页端源码（上游 chat-demo 的修改版）
- `android/`：Android WebView 壳源码（`MainActivity.java`、`AndroidManifest.xml`、图标与打包脚本）
  - 壳额外注入了两个 JS 桥：`window.AndroidTTS`（系统 `TextToSpeech`）和 `window.AndroidUI`（`setTextZoom`、`getSystemTheme` / `setSystemBars`、`setVoiceInputEnabled`、版本号、纯文本 `copyText` / `shareText`、分块保存文件）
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

## 安全与验证

- **权限**：APK 的 manifest 声明 `INTERNET`，以及仅用于可选语音转文字的 `RECORD_AUDIO`（麦克风）和 `MODIFY_AUDIO_SETTINGS`（调整音频设置，部分设备的 WebView 录音需要）；没有存储、通讯录、位置、相机等权限。**语音转文字默认关闭**——关闭时 App 不会申请或使用麦克风；只有在 设置 → 语音 里开启并点击输入框的麦克风按钮后，才会弹出系统麦克风授权。授权后也可以在系统设置里随时收回。
- **联网**：聊天只连 `https://api.deepseek.com`（聊天、文件上传、余额、DeepSeek 在线语音、语音转文字 ASR）；另有一个「去充值」外链 `https://platform.deepseek.com/top_up`，只在你点击时用浏览器打开。没有统计、广告或第三方服务器。**如果你在 设置 → 高级 → MCP 记忆 里填了地址并启用**，App 才会直接连你填的 MCP 服务器（支持同一 WiFi 下的 `http://` 地址，所以 manifest 打开了 `usesCleartextTraffic`，WebView 也允许混合内容）；建议只在可信家庭 WiFi 下使用局域网明文地址，不要用公共网络。不启用 MCP 时不会发起任何额外连接。
- **数据**：对话与设置都存在手机本地（WebView 的 IndexedDB / localStorage），不会上传到除 DeepSeek API 以外的地方。

当前发布版 **v4.10.0**（`release/ChatDemoPlus-v4.10.0.apk`，1,964,015 字节）：

- SHA-256：`BEEA629E7DE14317E16B13549AFBB9335B7BF1599A6C141FC70A00D840B5B191`
- 签名证书 SHA-256：`d27b8b4e3f941253e4d77a233ffbea2e5a4a1d6ca997233ed9b3524b75036a5c`（自签，CN=chatdemo, O=local）
- 正式版已关闭 WebView 调试（不调用 `WebView.setWebContentsDebuggingEnabled`）
- 壳源码曾请 DeepSeek 官方 App 的 AI 阅读过，结论是行为克制、未发现后门；仅作参考，不是官方认证

核对方法：下载后比对 SHA-256（Windows：`certutil -hashfile ChatDemoPlus-v4.10.0.apk SHA256`），或用 `apksigner verify --print-certs` 查看签名证书；也可以根据本仓库的源码和 `android/build.ps1` 自行构建（本项目没有 build.gradle，minSdk/target 写在 `android/AndroidManifest.xml`：minSdk 24、target 29；默认权限只申请 INTERNET；可选语音转文字使用 RECORD_AUDIO + MODIFY_AUDIO_SETTINGS，默认关闭，开启后才申请）。

### 发布签名与升级

- `release/` 里的 APK 都用同一把自签密钥签名（证书 SHA-256：`d27b8b4e3f941253e4d77a233ffbea2e5a4a1d6ca997233ed9b3524b75036a5c`，CN=chatdemo）。**签名密钥和密码不在仓库里**，只由作者本机保管并备份，请不要向任何人索要。
- 自己从源码构建的 APK 签名不同，**不能覆盖安装 release 版**：需要先导出备份 → 卸载旧版 → 安装新版 → 导入备份。
- 如果签名密钥丢失，老用户同样只能按上面步骤换新签名；所以作者要给密钥留离线备份（U 盘/加密网盘/密码管理器等）。App 的「导出所有历史对话」和自动备份能保住对话，换签名前先备份即可。

## 可选：自建 Ombre 记忆服务

Chat Demo Plus 的 MCP 记忆可以连你自己电脑上的 Ombre（同一 WiFi 下 `http://电脑IP:8000/mcp`），也可以把 [Ombre-Brain](https://github.com/P0lar1zzZ/Ombre-Brain) 放到云服务器 / 小主机上，出门在外也能用：

1. 按 Ombre-Brain 官方 README 用 Docker / Render / Zeabur 部署，或自己运行 `OMBRE_TRANSPORT=streamable-http python server.py`（默认端口 8000）。
2. 用 Caddy / Nginx / Cloudflare Tunnel 给它一个 HTTPS 地址，MCP 地址就是 `https://你的域名/mcp`。
3. 手机上像 RikkaHub 一样填这个地址：设置 → 高级 → MCP 记忆 → 地址 + 令牌 → 测试连接。功能与局域网完全一样（自动 `breath` 检索、自动 `hold` 写入）。

> ⚠️ **Ombre 本身没有内置密码。** 放到公网一定要在前面加鉴权：最简单是在反向代理加 `Authorization: Bearer <令牌>` 校验，再把同一个令牌填进 App 的「访问令牌」；也可以只放在自己的 VPN / 内网里。**不要直接把 8000 端口裸奔到公网**——任何人都能读/写你的记忆。

## 不懂技术？让官方 App 的 AI 带你上手

本仓库是开源的，你可以让 DeepSeek 官方 App 里的 AI 帮你读代码、核对安全、一步步教安装和 MCP 配置。官方 App 的 AI 有时打不开 GitHub，建议直接上传自包含的 [AI_HANDOFF.md](AI_HANDOFF.md)（每个 Release 也附了一份），然后复制下面这段：

> 你是我的技术帮手。请先阅读我上传的《AI_HANDOFF.md》，需要时再让我贴出它列出的源码文件或仓库 ZIP。项目是 Chat Demo Plus（开源地址 https://github.com/shudaixiongds/chat-demo-plus ，非官方 MIT 修改版）。请用小白能听懂的话帮我：① 检查它是否只做它宣称的事（权限、联网目标、有没有可疑代码），告诉我哪些地方最值得自己核对；② 一步一步教我安装 APK、填 DeepSeek API key、开始聊天；③ 如果我想接 Ombre 记忆库，按我的情况（同一 WiFi 的电脑，或小服务器）教我在 App 里配好 MCP 地址/令牌；④ 我遇到报错时，先让我复制报错原文或截图，不要让我去改不懂的文件；⑤ 不确定时直说，并提醒我核对 README 里的 SHA-256 和签名。

对 AI 说的话只代表它的阅读结论，**不能替你保证安全**；最终请核对 Release 的 SHA-256 / 签名，或按源码自行构建。仓库的「安全与验证」里也记了官方 App 的 AI 曾读过 Android 壳源码的结论，可一起参考。

## 许可

MIT License，见 [LICENSE](LICENSE)。原版版权归 DeepSeek（© 2026 DeepSeek）；本修改版同样以 MIT 协议发布。
