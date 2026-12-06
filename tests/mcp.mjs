import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const require = createRequire(import.meta.url)
const packaged = process.argv[2]
const electron = require('electron')

const command = packaged ? path.resolve(packaged) : electron
const root = packaged ? path.join(path.dirname(command), 'resources/app.asar') : path.resolve('.')
const entry = path.join(root, 'dist-electron/mcp/server.cjs')
const data = await fs.mkdtemp(path.join(os.tmpdir(), 'taim-mcp-中文-'))
const filename = path.join(data, 'usage database.sqlite3')
const env = { ELECTRON_RUN_AS_NODE: '1' }
const sql = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE AppModels (id INTEGER, name TEXT, alias TEXT, categoryId INTEGER, file TEXT);
  CREATE TABLE Categories (id INTEGER, name TEXT);
  CREATE TABLE DailyLogModels (appModelId INTEGER, dayTime TEXT, time REAL);
  CREATE TABLE HoursLogModels (appModelId INTEGER, hoursTime TEXT, time REAL);
  CREATE TABLE WebsiteHours (domain TEXT, url TEXT, title TEXT, hoursTime TEXT, time REAL);
  INSERT INTO AppModels VALUES (1, 'Editor', '写代码', 1, 'private-file'), (2, 'Browser', '', 0, 'private-path');
  INSERT INTO Categories VALUES (1, '工作');
  INSERT INTO DailyLogModels VALUES
    (1, '2026-11-30 00:00:00', 90), (1, '2026-12-01 00:00:00', 65.5),
    (2, '2026-12-01 00:00:00', 30), (2, '2026-12-01', -99),
    (2, '2026-12-02 00:00:00', 10), (99, '2026-12-01', 1000);
  INSERT INTO HoursLogModels VALUES
    (1, '2026-12-01 10:00:00', 65.5), (2, '2026-12-01 14:00:00', 30),
    (2, '2026-12-02 14:00:00', 10);
  INSERT INTO WebsiteHours VALUES
    ('example.com', 'https://example.com/private-token', 'private-title', '2026-12-01 14:00:00', 22),
    ('example.com', 'https://example.com/second', '', '2026-12-01 15:00:00', 3),
    ('second.example', 'https://second.example/', '', '2026-12-01 14:00:00', 4);
`

function seed(dbPath, statements) {
  const result = spawnSync(electron, ['-e', `
    const db = new (require('better-sqlite3'))(process.argv[1], { nativeBinding: process.argv[2] })
    db.exec(process.argv[3])
    db.close()
  `, '--', dbPath, path.resolve('dist-native/better_sqlite3.node'), statements], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 10000,
    windowsHide: true,
  })
  assert.equal(result.status, 0, result.stderr || String(result.error))
}

async function withClient(dbPath, run) {
  const client = new Client({ name: 'taim-tests', version: '1.0.0' })
  const transport = new StdioClientTransport({ command, args: [entry, dbPath], env, stderr: 'inherit' })
  try {
    await client.connect(transport, { timeout: 10000 })
    await run(client)
  }
  finally {
    await client.close()
  }
}

async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args })
  assert.equal(result.isError, undefined, JSON.stringify(result))
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  return result.structuredContent
}

const day = { startDate: '2026-12-01' }

try {
  seed(filename, sql)
  const before = await fs.readFile(filename)
  await withClient(filename, async (client) => {
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map(tool => tool.name), ['daily_summary', 'top_apps', 'top_categories', 'top_websites', 'hourly_activity', 'compare_periods'])
    assert.ok(tools.every(tool => tool.annotations.readOnlyHint))
    const summary = await call(client, 'daily_summary', { date: day.startDate, limit: 1 })
    assert.deepEqual(summary, {
      date: day.startDate,
      appSeconds: 95.5,
      apps: [{ appId: 1, name: '写代码', seconds: 65.5 }],
      websiteSeconds: 29,
      websites: [{ domain: 'example.com', seconds: 25 }],
    })
    const today = new Date()
    const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map(n => String(n).padStart(2, '0')).join('-')
    assert.equal((await call(client, 'daily_summary')).date, date)
    assert.equal((await call(client, 'top_apps', day)).apps[1].name, 'Browser')
    assert.equal((await call(client, 'top_apps', { startDate: '2026-09-01' })).appSeconds, 0)
    assert.deepEqual((await call(client, 'top_categories', day)).categories, [
      { categoryId: 1, name: '工作', seconds: 65.5 },
      { categoryId: null, name: null, seconds: 30 },
    ])
    assert.deepEqual((await call(client, 'top_websites', day)).websites, [
      { domain: 'example.com', seconds: 25 },
      { domain: 'second.example', seconds: 4 },
    ])
    const hours = (await call(client, 'hourly_activity', { ...day, endDate: '2026-12-02' })).hours
    assert.equal(hours.length, 24)
    assert.deepEqual(hours[0], { hour: 0, seconds: 0 })
    assert.deepEqual(hours[14], { hour: 14, seconds: 40 })
    const comparison = await call(client, 'compare_periods', day)
    assert.deepEqual(comparison.baseline, { startDate: '2026-11-30', endDate: '2026-11-30', days: 1, appSeconds: 90 })
    assert.equal(comparison.deltaSeconds, 5.5)
    const explicit = await call(client, 'compare_periods', { ...day, baseline: { startDate: '2026-12-02', endDate: '2026-12-02' } })
    assert.equal(explicit.deltaSeconds, 85.5)
    for (const args of [{ startDate: '2026-02-30' }, { ...day, endDate: '2026-11-30' }, { ...day, endDate: '2028-01-01' }, { limit: 0 }]) {
      const result = await client.callTool({ name: 'top_apps', arguments: args })
      assert.equal(result.isError, true)
    }
  })
  assert.deepEqual(await fs.readFile(filename), before)

  const missing = path.join(data, 'missing.sqlite3')
  await withClient(missing, async (client) => {
    const result = await client.callTool({ name: 'daily_summary', arguments: {} })
    assert.equal(result.isError, true)
  })
  await assert.rejects(fs.access(missing), { code: 'ENOENT' })

  seed(filename, 'DROP TABLE WebsiteHours; DROP TABLE Categories;')
  await withClient(filename, async (client) => {
    assert.deepEqual((await call(client, 'daily_summary', { date: day.startDate })).websites, [])
    assert.deepEqual((await call(client, 'top_categories', day)).categories, [{ categoryId: null, name: null, seconds: 95.5 }])
  })
  console.log(`MCP stdio, all six tools, date bounds, legacy tables and read-only queries passed (${packaged ? 'packaged' : 'development'}).`)
}
finally {
  await fs.rm(data, { recursive: true, force: true })
}
