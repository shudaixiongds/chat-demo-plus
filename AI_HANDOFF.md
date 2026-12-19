# Chat Demo Plus · 给官方 App 的 AI 的检查与上手说明

> 用途：把这份文件（必要时再加上仓库源码或 Release 里的 APK）交给 DeepSeek 官方 App 的 AI，让它帮你核对安全、解释功能并一步步教你用。**它不是安全认证**；最终请自己核对哈希/签名，或按源码自行构建。

## 项目是什么

- 仓库：https://github.com/shudaixiongds/chat-demo-plus
- 发布页（APK + 本文件）：https://github.com/shudaixiongds/chat-demo-plus/releases
- 基于 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) 的 **MIT 开源修改版**，非 DeepSeek 官方；作者：树袋熊和她的 AI 助手
- APK 是作者自签名的（签名证书 SHA-256 见 README「安全与验证」），需要自备 DeepSeek API key，调用费用自理
- 作者永久免费发布、从未收费；版本号里和关于页有免费声明。关于页会比对当前 APK 签名与作者证书，启动时签名不匹配会提示可能被二次打包；这是防骗/身份标记，不是不可绕过的 DRM。作者只对作者签名原包负责，第三方改包、换签或二次分发造成的问题与作者无关（MIT 按现状提供，允许转卖）
- 不收集数据、不接统计/广告；对话与设置都存手机本地

## 你可以怎样核对（给 AI 的检查指引）

如果 AI 能访问 GitHub，直接读仓库；如果不能，可让用户上传源码 ZIP，或按需让用户贴出下面这些文件：

1. **Android 壳**：`android/AndroidManifest.xml`、`android/src/com/dshchat/demo/MainActivity.java`
   - manifest 声明 `INTERNET`，以及仅用于可选语音转文字的 `RECORD_AUDIO`（麦克风）和 `MODIFY_AUDIO_SETTINGS`（部分设备 WebView 录音需要）；没有存储、通讯录、位置、相机等权限。语音转文字默认关闭，关闭时不会申请/使用麦克风；只有在 设置 → 语音 开启后点输入框麦克风才会弹系统授权
   - WebView 只加载本地 `assets`（`shouldInterceptRequest` 只处理 `appassets.androidplatform.net`），不加载远程网页
   - JS 桥只有两个：
     - `window.AndroidTTS`：`speak`、`stop`、`listEngines`、`setEngine`（系统 TTS）
     - `window.AndroidUI`：`setTextZoom`、`getVersion`、`getSignerSha256`、`copyText`、`shareText`、`beginFile`、`writeChunk`、`endFile`、`abortFile`（`getSignerSha256` 只读当前 APK 签名证书指纹，供关于页/启动校验；`copyText` 写入系统剪贴板；`shareText` 只把纯文本交给系统 `ACTION_SEND` Chooser；文件方法只在用户主动导出文件时写文件）
   - 正式版不调用 `WebView.setWebContentsDebuggingEnabled`
   - Android 返回键/返回手势先调用页面的 `window.__dshHandleBack()` 关闭最上层弹窗/面板/搜索/手机侧栏；没有可关闭层才走 WebView 历史或退出。不需要新增权限
   - `usesCleartextTraffic="true"` + WebView 允许混合内容，只为了用户手动填写的局域网 MCP 地址（例如 `http://电脑IP:8000/mcp`）；不启用 MCP 时不会连
   - 签名密钥和密码不在仓库里
2. **Web 端**（仓库根目录 `src/`）
   - 联网目标：`https://api.deepseek.com`（聊天、文件上传、余额、DeepSeek 在线语音、语音转文字 ASR）；`https://platform.deepseek.com/top_up` 只在用户点击时用浏览器打开
   - 只有在 设置 → 高级 → MCP 记忆 里填了地址并启用后，才会连用户自己的 MCP 服务器（支持 http 或 https）
   - 没有统计、广告或第三方服务器
   - 对话与设置存在本机 IndexedDB / localStorage；导出/备份只在用户操作时写文件
   - 可重点看：`src/services/api/`、`src/services/chat/mcp.ts`、`src/services/settings.ts`、`src/components/settings/SettingsDialog.tsx`
3. **可复现构建**：见 README 的「构建」。用自己密钥构建的 APK 签名不同，需要先卸载 release 版再装。
4. **当前版本**的 APK 哈希与签名证书 SHA-256：以 README「安全与验证」和 Release 说明为准。

## 给完全不懂技术的用户：上手步骤（AI 可以照着教）

1. **安装**：从 Release 下载 `ChatDemoPlus-vX.Y.apk`，手机允许“安装未知来源应用”后安装。装前可以让 AI 教你怎么在 Windows 用 `certutil -hashfile 文件名 SHA256` 核对 README 里的哈希。
2. **填 API key**：到 [platform.deepseek.com](https://platform.deepseek.com) 创建 API key；App 里打开设置（侧栏底部）→ **数据管理** → **API Key** → 粘贴保存。余额可在 设置 → 通用 → 余额 查看；注意 API 按用量收费。
3. **开始聊天**：回到聊天页新建对话即可。常用功能入口：分支树（每条对话的版本/回收站/压缩/预览）、每条回答操作栏。
4. **可选：接 Ombre 记忆库（MCP）**
   - **同一 WiFi 的电脑**：在电脑上运行 Ombre-Brain 的 HTTP 模式（`OMBRE_TRANSPORT=streamable-http`，默认端口 8000，MCP 地址 `http://电脑IP:8000/mcp`）；手机和电脑在同一 WiFi；在 App 的 设置 → 高级 → MCP 记忆 里打开、填地址、点「测试连接」，再按需开「提问时自动检索」「回答后自动写入」。电脑 IP 可能变（路由器 DHCP），变了要改地址。RikkaHub 等其它 MCP 客户端也填同一个地址。
   - **云服务器 / 小主机**：按 Ombre-Brain（https://github.com/P0lar1zzZ/Ombre-Brain）官方 README 用 Docker / Render / Zeabur 部署，或自己运行 `OMBRE_TRANSPORT=streamable-http python server.py`；用 Caddy / Nginx / Cloudflare Tunnel 给它一个 HTTPS 地址，MCP 地址就是 `https://你的域名/mcp`。**Ombre 本身没有内置密码**：放到公网一定要在反向代理上加鉴权（例如要求 `Authorization: Bearer <令牌>`，再把同一个令牌填进 App 的「访问令牌」），或者只放在自己的 VPN / 内网里。不要直接把 8000 端口暴露到公网（任何人都能读/写你的记忆）。
5. **导入旧对话**：设置 → 数据管理 → 导入历史 → 选 DeepSeek 官方导出的 ZIP；推荐「仅添加（跳过重复）」。不要选「覆盖全部」，除非你确实要清空。

## 请对用户说清楚的安全提醒

- 这是**非官方**的自签 APK：只从上面的仓库 / Release 下载，不要装别人转发的改包。
- 导入的聊天记录会存在这台手机本地；换手机/卸载前先导出备份。
- MCP 服务器（尤其公网）里存着你的记忆，访问权限必须自己控制好。
- 官方 App 的 AI 只能帮你读代码和解释，**不能替任何人保证“绝对安全”**；不确定时请直接说“不知道”。

## 可以直接复制给官方 App 的 AI 的提示词

> 你是我的技术帮手。请先阅读我上传的《AI_HANDOFF.md》，需要时再让我贴出它列出的源码文件或仓库 ZIP。项目是 Chat Demo Plus（开源地址 https://github.com/shudaixiongds/chat-demo-plus ，非官方 MIT 修改版）。请用小白能听懂的话帮我：① 检查它是否只做它宣称的事（权限、联网目标、有没有可疑代码），告诉我哪些地方最值得自己核对；② 一步一步教我安装 APK、填 DeepSeek API key、开始聊天；③ 如果我想接 Ombre 记忆库，按我的情况（同一 WiFi 的电脑，或小服务器）教我在 App 里配好 MCP 地址/令牌；④ 我遇到报错时，先让我复制报错原文或截图，不要让我去改不懂的文件；⑤ 不确定时直说，并提醒我核对 README 里的 SHA-256 和签名。
