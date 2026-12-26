# 潮汐 · 视频下载助手

Tide Video Downloader 是适用于桌面 Chrome 127+ 的 Manifest V3 扩展。它按标签页检测网页中的视频，支持直链下载、未加密 HLS 点播和部分 B 站公开点播的音视频合并。文件在本机处理，无需单独安装 FFmpeg。

## 安装

从 [Releases](https://github.com/daily233/Tide-Video-Downloader/releases) 选择一个版本。

| 文件 | 用途 |
| --- | --- |
| `*-Setup.exe` | Windows 10/11 x64 中文安装和更新助手，按当前用户安装，可从系统设置卸载。未进行代码签名。 |
| `*-Chrome.zip` | Windows、macOS 或 Linux。解压到长期保留的文件夹。 |
| `SHA256SUMS.txt` | 核对上述两个文件的 SHA-256 值。 |

无论使用哪种安装包，都需要手动在 Chrome 启用扩展。

1. 在地址栏打开 `chrome://extensions/`，开启开发者模式。
2. 点击「加载已解压的扩展程序」。Windows 安装助手用户选 `%LOCALAPPDATA%\Tide-Video-Downloader\Tide`。ZIP 用户选直接包含 manifest.json 的目录。克隆源码后也可以直接选项目里的 Tide 目录。
3. 刷新网页并播放视频。点击工具栏里的潮汐图标，选视频下载。HLS 和 B 站下载完成前请保留管理页。

更新前请完成下载任务。在原目录覆盖更新后点击「重新加载」。如果改用不同目录，请先停用旧版。卸载时先在 Chrome 中移除扩展，再卸载 Windows 安装助手或删除解压目录。已下载的视频会保留。

## 静音预览

视频列表和下载管理页的左侧小窗会显示可用封面，并自动播放约 3 秒无声画面，随后定格。点击小窗可放大播放，每次打开默认静音，按 Esc 或点击「关闭预览」退出。B 站分轨预览只读取视频轨，合并下载仍包含音轨。

小窗仅在卡片可见时读取媒体，同时最多两条，每次短预览最多读取 2 MiB 媒体数据（封面另计）。若格式不兼容、地址失效或数据不足，可能只显示封面、静帧或格式名。关闭管理页后，已完成任务的历史记录不保留媒体地址，重新打开时无法预览这些记录。

## 视频悬浮入口

- 鼠标移到视频上，点「↓ 下载」。当前视频会置顶、标亮并自动勾选，点击「下载所选」开始下载。通过工具栏打开列表时不预选。
- 按 Esc 临时隐藏。点击右侧「×」会在所有页面关闭悬浮按钮，刷新也不会重新出现。在设置中打开「视频悬浮入口」即可立即恢复。
- 对于多分集或分轨视频，插件根据媒体地址、分集编号、所在播放器框架和时长定位。缺少音轨时会等待配对，无法唯一定位时请手动勾选。更新后请刷新已有网页。

## GitHub 自动更新

**请保持 Chrome 的开发者模式开启。** 若关闭此开关，浏览器可能在重新加载时停用未上架的扩展。此时重新开启开发者模式并启用潮汐，必要时重新加载安装目录。

**首次升级到 2.2.0** 请先完成下载、停用 2.1 旧版，运行 Setup.exe 并重新加载上述 Tide 目录。2.2 起使用固定扩展 ID，旧版设置和历史不会自动迁移。无需修改系统策略。

- 在「设置 → 软件更新」选择自动检查并安装、仅提醒或关闭自动检查。Windows 安装版默认自动安装。纯 ZIP 和源码版仅检查和提醒。
- Chrome 运行时，约每 12 小时检查本仓库的最新正式版。下载中、暂停或合并中的任务会使升级延后，约每 15 分钟复查。升级后自动重载扩展，已有视频页面请刷新。
- 更新助手仅替换扩展文件。不会自动运行发布附件中的 EXE。更新助手本身、需要新增权限的版本需手动运行新版安装程序。Windows 系统的应用列表显示安装助手版本，实际扩展版本见插件设置。
- 需要回退时，先关闭 Chrome，将安装目录下的 Tide 改名保留，再把 Tide.previous 改名为 Tide。打开 Chrome 后关闭自动更新，避免再次安装该版本。请不要将个人文件放入这两个目录。

### 检查更新时出现 403

从 2.3.1 起，扩展和 Windows 更新助手在 GitHub 版本接口返回 403、429 或无法连接时，会尝试读取本仓库最新正式版的 SHA256SUMS.txt。版本、文件名或校验值不匹配时停止安装。若 GitHub 附件也无法访问，请检查网络后再试。

旧版 Windows 用户遇到 403 时，请完成下载任务并关闭 Chrome，运行新版 Setup.exe 覆盖安装一次，再打开 Chrome。无需卸载。扩展自动升级只替换 Tide 目录，无法更新本机的 TideUpdater.exe。ZIP 用户仍需手动覆盖文件并重新加载。

### 来源与权限

使用 alarms 定时检查，使用 nativeMessaging 与当前用户注册的 com.daily233.tide 通信。更新助手只接受固定来源的版本请求，独立查询 daily233/Tide-Video-Downloader 的 GitHub Release，下载版本对应的 Chrome.zip。GitHub 会收到普通的 API 与附件请求，不传输视频地址、历史或登录信息。助手验证 GitHub 提供的 SHA-256、大小（备用方式使用附件响应长度）、文件路径、扩展标识和版本，在临时目录准备文件。校验依赖 GitHub 账号和发布渠道的安全性，不等同于独立代码签名。

## 范围与权限

仅用于你有权下载的内容。不支持 DRM、直播或解锁受限画质。部分站点使用短期地址、登录校验或特殊编码，可能导致下载失败。扩展需要访问网页与跨域媒体，使用本地存储和下载接口。具体权限、配置与故障排查见[使用说明](Tide/README.md)。

## 从源码构建

在项目根目录执行以下命令。需要 Python 3.9+、Go 1.23+ 和 NSIS 3，确保 go 和 makensis 在 PATH 中。输出位于 dist 目录。

```sh
python3 build.py
```

扩展本身不需要构建。第三方浏览器库及许可位于 Tide/vendor。Windows 安装向导源码位于 installer/setup.nsi。

## 测试

在 Linux 下安装 Node.js、Python Playwright、Chromium（/usr/bin/chromium）及支持 libx264 的 FFmpeg，然后运行以下命令。

```sh
node Tide-tests/detect.cjs
node Tide-tests/focus.cjs
python3 Tide-tests/float.py
python3 Tide-tests/preview.py
node Tide-tests/updates.cjs
(cd updater && go test ./...)
python3 Tide-tests/remux.py
```

测试使用模拟扩展接口和本地生成的媒体，检查检测、去重、分集隔离、分段请求及 MP4 双轨解码。Windows 集成测试见 Tide-tests/windows.py，已在隔离的 Windows 测试机验证[安装与通信](https://github.com/daily233/Tide-Video-Downloader/actions/runs/51955040404)及[从模拟旧版拉取正式包并重载](https://github.com/daily233/Tide-Video-Downloader/actions/runs/51955597490)。未完成真实 B 站页面上的端到端验证。
