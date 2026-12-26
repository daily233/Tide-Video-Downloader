## 潮汐 · 视频下载助手 2.3.1

修复检查更新遇到 GitHub 403 时直接中断的问题。扩展和 Windows 更新助手在版本接口不可用时，会自动读取本仓库最新正式版的 SHA256SUMS.txt。仍会校验版本、文件名、大小、SHA-256 和扩展权限，无需 GitHub 登录或令牌。若两个地址都不可访问，设置页会提供处理提示。

**已经遇到 403 的 Windows 安装版用户** 请先完成下载，关闭 Chrome，运行本页的 Setup.exe 覆盖安装一次，然后重新打开 Chrome。无需卸载。请在扩展设置中确认版本为 2.3.1。旧版自动更新只能替换扩展文件，运行安装程序才能同时更新 Windows 本机助手。

Windows x64 安装助手未进行代码签名。ZIP 版用户请解压覆盖原目录，并在 chrome://extensions/ 点击「重新加载」。详见[安装与使用说明](https://github.com/daily233/Tide-Video-Downloader#readme)。
