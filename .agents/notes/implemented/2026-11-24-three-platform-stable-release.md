# 三平台安装包与正式版发布

Status: implemented

## 问题

原发布工作流只在 Windows runner 构建 NSIS 安装包。版本号 `0.0.1-beta.4` 带预发布后缀，发布任务据此将 GitHub Release 标为 Pre-release。现需提供三个桌面平台的包，并发布正式版。

## 决定

Windows、macOS Apple 芯片和 Linux x64 分别在本机架构的 runner 构建 NSIS、DMG 和 AppImage。三个构建都成功且附件存在后，合并校验文件并公开 Release。发布由 `v` 标签触发，也可从主分支手动传入已有 `release_tag` 重建同一标签。版本带预发布后缀时标为 Pre-release，无后缀时标为 Release。首个正式版本为 `0.0.1`。Windows 的 `latest.yml` 和 blockmap 继续供应用内更新使用。

最初要求标签和仓库中的 `package.json` 版本匹配。该版本来源已由[发布版本从标签注入](2026-12-01-release-version-from-tag.md)替代。

## 考虑过的替代方案

- 在一个 Windows runner 交叉构建三个平台。可以少设矩阵任务，但 SQLite 原生模块需要针对目标系统编译，产物难以保证可运行。
- 只构建 Windows 包、把现有预发布改成正式版。能消除 Pre-release 标记，但仍无法满足三个平台打包。
- 用 `electron-builder` 直接发布每个平台的产物。可减少上传步骤，但无法在三个平台全部构建成功后统一核对附件和公开 Release。

## 影响与代价

发布耗时和 CI 资源增加；任一平台失败将阻止正式发布。macOS/Linux 暂未做真实设备运行验证，且不支持应用内自动更新；Linux 前台统计依赖 X11、`xprop` 和 `xwininfo`。原有 Windows 更新机制不变。此决定补充 [Windows 后台下载决定](2026-11-19-background-update-download.md)，不替代其更新行为。

## 涉及文件

- [get-windows 补丁](../../../patches/get-windows@9.1.1.patch)、[pnpm 配置](../../../pnpm-workspace.yaml) 和[锁文件](../../../pnpm-lock.yaml) 让 Windows 运行时直接加载随包分发的 Node-API 9 模块。构建阶段仍通过 node-pre-gyp 准备二进制。
- [Windows 成品启动测试](../../../scripts/test-packaged-windows.ps1) 在临时配置和数据库目录启动实际打包程序，检查原生模块、数据库初始化和渲染进程。
- [MCP 集成测试](../../../tests/mcp.mjs) 在打包前和 Windows 成品上运行，验证 Agent 可通过实际可执行文件查询独立临时数据库。接入方式见 [MCP 进程决定](2026-12-07-mcp-local-process.md)。
- [release.yml](../../../.github/workflows/release.yml) 构建三个平台、核对附件、生成统一 SHA256 文件并依据版本类型发布。
- [rebuild.js](../../../rebuild.js) 在所有平台重建 SQLite，仅在 Windows 准备 get-windows 的 Windows 二进制。
- [package.json](../../../package.json) 提供本地构建版本，[releaseHistory.ts](../../../electron/const/releaseHistory.ts) 提供离线更新说明。
- [index.ts](../../../electron/update/index.ts) 对 macOS/Linux 安装包说明需手动更新。
- [README.md](../../../README.md)、[release-notes.md](../../../docs/release-notes.md)、[updates.md](../../../docs/updates.md) 说明安装包、版本规则及平台限制。

## 验证与限制

已安装的 Windows 0.0.2 中，node-pre-gyp 的日志依赖通过 CommonJS 的 string-width 4.2.3 加载了 ESM 的 strip-ansi 7.1.0，导致主进程在启动阶段退出。用该安装包直接加载 Windows 原生模块后，成品启动测试通过。
本地 `pnpm lint`、`pnpm build`、`pnpm test` 通过。`v0.0.1` 首次运行中三个平台构建均成功，但发布任务因通配上传路径保留版本子目录而未通过。修正上传路径后的手动运行又发现 Windows 校验步骤仍读取主分支名称；统一使用传入的发布标签后，[再次运行](https://github.com/badspider7/TaiM/actions/runs/45321838189)的三个平台构建和发布任务全部成功。[GitHub Release](https://github.com/badspider7/TaiM/releases/tag/v0.0.1) 已公开，API 返回 `draft=false`、`prerelease=false`，有三个平台的安装包及更新、校验附件。真实设备安装结果待验证。

## 提交追踪

- Windows 成品 MCP 验证提交：`2924b1828daca2d7f16334dbfc4ff81cd0133464`。

- Windows 启动修复提交：`c0e4bcb307c96993409975211991cfc47e8212ed`。基准 `HEAD` 为 `cae1054f291f1a4d5b261ff4d181943519eb2096`。
- 实现提交：`6ba8170fe2b83636af29b08e69111c0e961796f2`。
- 发布路径修正提交：`9f056c6c229ef74a177b4c4622353afc85bb5204`。
- 手动运行校验修正提交：`0b82b36af7ab3f7cb28036540429142b906a6615`。
- 基准 `HEAD`：`10bd859b84324bc61786f4791e78c5518eb56e48`。
