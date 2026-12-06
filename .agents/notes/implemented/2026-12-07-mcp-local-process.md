# MCP 以本机只读子进程运行

Status: implemented

## 问题

本机 Agent 需要读取 TaiM 的统计，且连接应能随客户端启动和关闭。现有应用有单实例控制、持续写入的 SQLite 缓存和独立的浏览器扩展端口。

## 决定

由客户端通过标准输入输出启动打包内的独立 MCP 入口，使用随应用提供的 Electron Node 模式及 SQLite 原生绑定。每次工具调用以只读模式打开已有数据库，在一次事务中取一致的快照，随后释放连接。设置页使用桌面进程的实际数据库路径生成 Codex TOML 和 JSON 配置。AppImage 通过它的固定文件路径启动，再从本次挂载中定位入口。

## 考虑过的替代方案

- 复用浏览器扩展的 HTTP 监听器。扩展和 Agent 的信任关系不同，且桌面应用退出后端口随即关闭。
- 让 MCP 进程按需请求桌面进程刷新数据。可以得到尚在缓存的记录，但需要增加两进程间的通信、鉴权和退出协调。

## 影响与代价

连接由用户配置客户端时授予，MCP 不监听网络端口。独立进程可在桌面退出后查询已有历史，数据最多落后桌面正常保存周期。客户端配置中的路径随安装和数据目录变化。发布包需要保留 Electron 的 Node 模式和打包内的 MCP 入口。

[三平台安装包与正式版发布](2026-11-24-three-platform-stable-release.md)的更新指标和发布结构继续适用，Windows 发布增加对成品 MCP 入口的验证。

## 涉及文件

- [server.ts](../../../electron/mcp/server.ts) 提供 stdio 生命周期及 SQLite 只读连接，[vite.config.ts](../../../vite.config.ts) 打包入口，[package.json](../../../package.json) 与 [pnpm-lock.yaml](../../../pnpm-lock.yaml) 管理 SDK 及依赖。
- [config.ts](../../../electron/mcp/config.ts) 生成配置，[better-sqlite3.ts](../../../electron/db/better-sqlite3.ts) 提供共享数据库路径，[handleSettings.ts](../../../electron/handle/handleSettings.ts)、[preload](../../../electron/preload/index.ts) 和[设置数据页](../../../src/pages/setting/components/Data.vue) 接入复制配置。
- [mcp.mjs](../../../tests/mcp.mjs) 连接独立进程并验证查询，[发布工作流](../../../.github/workflows/release.yml) 在成品上重复验证。[使用说明](../../../docs/mcp.md) 记录接入和移除方式。

## 验证与限制

`pnpm lint`、`pnpm build`、`pnpm test` 和 `pnpm verify:browser` 通过。Windows 的构建目录和解包成品均由 MCP SDK 客户端启动并通过六项工具查询。尚未在真实 macOS 或 Linux 桌面运行。

## 提交追踪

实现提交为 `2924b1828daca2d7f16334dbfc4ff81cd0133464`，基准 HEAD 为 `38ec60e5eeefea46932f81bde46d113dde3f8327`。
