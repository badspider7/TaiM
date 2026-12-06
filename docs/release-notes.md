- 新增本机只读 MCP，Agent 可查询每日活动摘要和应用用时排行。
- 新增分类用时排行、网站域名排行、24 小时活动分布及日期区间对比。
- 在“设置 → 数据 → Agent 连接（MCP）”可复制 Codex 或 JSON 配置。网站用时单列，连接仅返回域名和时长。参见 [MCP 使用说明](https://github.com/badspider7/TaiM/blob/v0.0.5/docs/mcp.md)。

### 下载与安装

- Windows x64：下载 `TaiM-Windows-版本号-Setup.exe`。可覆盖安装 beta 版。应用内检查、后台下载及确认安装适用于 Windows 安装版。
- macOS Apple 芯片：下载 `TaiM-Mac-版本号-Installer.dmg`。此版未签名，也未在真实 Mac 上验证运行。
- Linux x64：下载 `TaiM-Linux-版本号.AppImage`。前台窗口统计依赖 X11 和系统的 `xprop`、`xwininfo`。Wayland 不受支持。此版尚未在真实 Linux 桌面上验证运行。

数据保存在各自电脑本机。首次升级前可在“设置 → 数据”导出 JSON 备份。Windows 安装包未签名，安装时可能出现系统信誉提示。

### 网站扩展

Windows 上可使用“网站 → 使用说明 / 扩展下载”中的内置扩展，或下载 `TaiM-Browser-Extension.zip` 并在 Chrome / Edge 中加载。扩展 ZIP 不包含个人配对密钥。macOS 与 Linux 的浏览器连接尚未验证，请以应用内提示为准。

Release 同时提供 Windows 更新描述文件、blockmap 和涵盖所有发布附件的 `SHA256SUMS.txt`。自动更新所需文件请保留。
