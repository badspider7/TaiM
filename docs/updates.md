# 自动更新与更新日志

## 应用行为

- Windows NSIS 安装版支持应用内更新。macOS/Linux 构建包当前需手动下载新版；开发模式明确提示不可用，避免覆盖开发环境。
- 默认启动 10 秒后检查一次，发现新版本就在后台下载。可在“设置 → 关于”关闭启动检查。手动检查发现新版本时也会下载。
- 关于页显示下载进度、已下载大小和速度。下载完成后，全局提示提供“重启并安装”和“稍后”。选择“稍后”仍可在关于页安装。普通关闭或退出不会触发安装。
- 安装前停止采样并保存缓存；保存失败则阻止安装并恢复计时。安装启动失败会恢复应用退出行为及计时。
- 网络、发布文件缺失和校验失败显示明确错误，可重试或前往 GitHub 发布页面。
- beta 版本允许接收 beta 和正式版；正式版仅接收正式版，禁止降级。
- 关于页只显示一个版本的更新日志。发现新版时显示该版本的远程说明，平时显示 `electron/const/releaseHistory.ts` 中最新的本地条目。远程内容以纯文本展示，历史版本可从发布页面查看。

## 发布准备

更新源对应当前 Git 远程仓库：`badspider7/TaiM` 的 GitHub Releases。构建时由 electron-builder 生成 `resources/app-update.yml`；应用不硬编码安装包 URL，也不携带 GitHub Token。

1. 更新 `docs/release-notes.md` 中的发布说明正文，并在 `electron/const/releaseHistory.ts` 顶部追加本地日志，保留旧条目。CI 会根据标签生成发布说明标题。
2. 运行 `pnpm lint`、`pnpm build`、`pnpm test`。
3. 提交并推送改动，然后推送指向该提交的新版本标签。标签格式为 `v主版本.次版本.修订号`，预发布可加 `-beta.1` 等后缀。下面以正式版 `v0.0.2` 为例。

   ```sh
   git push origin main
   git tag -a v0.0.2 -m "TaiM 0.0.2"
   git push origin v0.0.2
   ```

4. `.github/workflows/release.yml` 从标签读取版本并写入 runner 工作目录的 `package.json`，因此发布无需提交版本号改动。Windows CI 执行检查、测试并构建 NSIS 安装包，macOS 和 Linux runner 分别构建 Apple 芯片版 DMG 与 x64 AppImage。CI 验证 Windows 更新元数据里的版本和校验值，三个平台全部成功后才发布。
5. 发布任务先建立草稿，合并三个平台的附件并生成覆盖全部附件的 `SHA256SUMS.txt`，上传成功后公开发布。正式版和预发布的标记由标签决定。发布任务通过仓库内置的 `GITHUB_TOKEN` 获得 `contents: write` 权限。
6. 手动重跑时可选择已有版本标签，也可从主分支运行并填写 `release_tag`。重跑更新该标签对应 Release 的构建产物。后续功能改动使用新版本标签。

`pnpm release:win` 使用本地 `package.json` 的版本构建 Windows 安装包。GitHub provider 使用实际生成的 `latest.yml`，不要手动修改其中的版本、文件名或校验值。Windows 安装版使用此文件自动更新，macOS/Linux 目前没有应用内更新。

首次公开发布使用应用标识 `io.github.badspider7.taim`，后续版本应保持不变。当前没有代码签名证书，发布为未签名测试版；如后续配置签名，应同时验证签名身份和升级路径。

## 验证边界

自动化测试覆盖状态转换、重复请求、失败重试、安装前保存失败、开发禁用、日志文本和生产页面。使用真实 electron-updater 对本机 HTTP 测试源执行检查、下载与校验，下载内容为不可执行测试数据，绝不调用真实安装。

本机已用临时 `--config.win.signAndEditExecutable=false` 生成未签名测试包，验证安装包、blockmap、内置 `app-update.yml` 和带版本说明的 `latest.yml` 均生成。标准可执行文件编辑步骤在本机遇到 Windows 符号链接权限限制；临时选项仅用于本地验证，没有写入正式配置。

仍需在真实 Windows、macOS 和 Linux 设备上手动验证安装和运行，尤其是 Windows GitHub 更新通道、权限与 NSIS 覆盖安装，以及 macOS 未签名应用的启动、Linux X11 窗口统计。自动化构建不能替代这些验证。

参考：[electron-builder 自动更新文档](https://www.electron.build/auto-update.html)；实现也核对了项目当前安装的 electron-updater 类型和源码。
