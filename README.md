# 潮汐 · 视频下载助手

Tide Video Downloader 是适用于桌面 Chrome 127+ 的 Manifest V3 扩展。它按标签页检测网页中的视频，支持直链下载、未加密 HLS 点播和部分 B 站公开点播的音视频合并。文件在本机处理，无需单独安装 FFmpeg。

## 安装

从 [Releases](https://github.com/daily233/Tide-Video-Downloader/releases) 选择一个版本。

| 文件 | 用途 |
| --- | --- |
| `*-Setup.exe` | Windows 中文安装助手，按当前用户安装，可从系统设置卸载。未进行代码签名。 |
| `*-Chrome.zip` | Windows、macOS 或 Linux。解压到长期保留的文件夹。 |
| `SHA256SUMS.txt` | 核对上述两个文件的 SHA-256 值。 |

无论使用哪种安装包，都需要手动在 Chrome 启用扩展。

1. 在地址栏打开 `chrome://extensions/`，开启开发者模式。
2. 点击「加载已解压的扩展程序」。Windows 安装助手用户选 `%LOCALAPPDATA%\Tide-Video-Downloader\Tide`。ZIP 用户选直接包含 manifest.json 的目录。克隆源码后也可以直接选项目里的 Tide 目录。
3. 刷新网页并播放视频。点击工具栏里的潮汐图标，选视频下载。HLS 和 B 站下载完成前请保留管理页。

更新前请完成下载任务。在原目录覆盖更新后点击「重新加载」。如果改用不同目录，请先停用旧版。卸载时先在 Chrome 中移除扩展，再卸载 Windows 安装助手或删除解压目录。已下载的视频会保留。

## 范围与权限

仅用于你有权下载的内容。不支持 DRM、直播或解锁受限画质。部分站点使用短期地址、登录校验或特殊编码，可能导致下载失败。扩展需要访问网页与跨域媒体，使用本地存储和下载接口。具体权限、配置与故障排查见[使用说明](Tide/README.md)。

## 从源码构建

在项目根目录执行以下命令。需要 Python 3.9+ 和 NSIS 3，确保 makensis 在 PATH 中。输出位于 dist 目录。

```sh
python3 build.py
```

扩展本身不需要构建。第三方浏览器库及许可位于 Tide/vendor。Windows 安装向导源码位于 installer/setup.nsi。

## 测试

在 Linux 下安装 Node.js、Python Playwright、Chromium（/usr/bin/chromium）及支持 libx264 的 FFmpeg，然后运行以下命令。

```sh
node Tide-tests/detect.cjs
python3 Tide-tests/remux.py
```

测试使用模拟扩展接口和本地生成的媒体，检查检测、去重、分集隔离、分段请求及 MP4 双轨解码。尚未在 Windows 上运行安装助手，也未完成真实 B 站页面上的端到端验证。
