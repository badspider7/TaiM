# 发布版本从标签注入

Status: implemented

## 问题

原发布流程要求每次发布都提交 `package.json` 的版本改动，再推送相同版本的标签。两个独立输入不一致时，CI 会在打包前失败。

## 决定

Release CI 将选定的 Git 标签作为版本来源。Windows、macOS 和 Linux 在 runner 中将标签版本写入 `package.json`，供 Electron、electron-builder 和发布校验读取。CI 从同一个版本生成发布说明标题，并根据预发布后缀设置 GitHub Release 的预发布标记。手动重跑从所选标签取源码，从运行工作流的提交取准备脚本，因此也可处理早于脚本的已有标签。

本决定替代[三平台安装包与正式版发布](2026-11-24-three-platform-stable-release.md)中的版本来源。三平台构建、产物校验及公开发布条件沿用原决定。

## 考虑过的替代方案

- 继续同步提交版本号和推送标签。版本可在源码中直接读取，每次发版仍需要维护两处相同的值。
- 仅向 electron-builder 传递版本覆盖参数。其他读取 `package.json` 的步骤仍需各自传递版本，包括浏览器扩展归档和 Windows 更新元数据校验。

## 影响与代价

版本号只需在标签中指定。未经过发布流程的源码和本地构建仍使用仓库中的开发版本，离线更新日志仍由维护者填写。旧标签保留已有的版本化说明标题。

## 涉及文件

- [release.yml](../../../.github/workflows/release.yml) 为三平台构建和发布任务选择标签，并传递版本与发布类型。
- [prepare-release.mjs](../../../scripts/prepare-release.mjs) 校验标签，并写入构建版本、发布说明标题和工作流输出。
- [verify-release.mjs](../../../scripts/verify-release.mjs) 核对 Windows 更新元数据和发布说明。
- [release.mjs](../../../tests/release.mjs) 验证正式版、预发布、旧标签说明、无效标签与产物校验。
- [README.md](../../../README.md)、[updates.md](../../../docs/updates.md) 说明标签发布流程。[release-notes.md](../../../docs/release-notes.md) 保存发布说明正文。
- [记录索引](../README.md) 和[原三平台发布记录](2026-11-24-three-platform-stable-release.md) 链接当前决定。

## 验证与限制

使用 pnpm 10.33.0 执行 `lint`、`build` 和 `test` 均通过。发布测试从低版本的工作区清单注入正式版和预发布版本，验证无效标签不产生输出，并继续校验 Windows 更新元数据与校验和。以 `v0.0.1` 的清单和发布说明模拟手动重跑，版本输出正确，发布说明的文件哈希保持一致。临时工作区注入 `0.0.2-beta.1` 后，通过了冻结锁文件校验，electron-builder 开始在该版本目录中打包，但本机打包停滞后终止。未触发 GitHub 托管的三平台发布。

## 提交追踪

- 实现提交：`2c83718c6e199b2f45a5a7c5f3bf4cd9529f512e`。
- 基准 `HEAD`：`924b22d6f0da17f39b8a6b1174d5f60fadc359ad`。
