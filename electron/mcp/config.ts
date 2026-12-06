import path from 'node:path'
import { app, clipboard, ipcMain } from 'electron'
import { getDatabasePath } from '../db/better-sqlite3'

export function setupMcpConfig() {
  ipcMain.handle('mcp:copy-config', (_event, format: unknown) => {
    const entry = path.join('dist-electron', 'mcp', 'server.cjs')
    const appImage = process.platform === 'linux' ? process.env.APPIMAGE : undefined
    const command = appImage ?? process.execPath
    // AppImage remounts at a new path each time. Resolve the archive inside that mount.
    const args = appImage
      ? ['-e', `require(require('node:path').join(require('node:path').dirname(process.execPath),'resources','app.asar',${JSON.stringify(entry)}))`, '--', 'taim-mcp', getDatabasePath()]
      : [path.join(app.getAppPath(), entry), getDatabasePath()]
    const env = { ELECTRON_RUN_AS_NODE: '1' }
    if (format === 'codex') {
      clipboard.writeText([
        '[mcp_servers.taim]',
        `command = ${JSON.stringify(command)}`,
        `args = ${JSON.stringify(args)}`,
        '[mcp_servers.taim.env]',
        'ELECTRON_RUN_AS_NODE = "1"',
        '',
      ].join('\n'))
    }
    else if (format === 'json') {
      clipboard.writeText(JSON.stringify({ mcpServers: { taim: { command, args, env } } }, null, 2))
    }
    else {
      throw new Error('不支持的 MCP 配置格式')
    }
  })
}
