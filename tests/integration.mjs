import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { BrowserWindow, app, dialog } from 'electron'

const temporary = process.env.TAIM_DATA_DIR
app.disableHardwareAcceleration()
app.setPath('userData', temporary)
const results = []
let win
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function test(name, fn) {
  await fn()
  results.push(name)
}

async function run() {
  try {
    await app.whenReady()
    const { testUpdates } = await import('./updates.mjs')
    await testUpdates(test, temporary)
    const { releaseHistory } = await import('../electron/const/releaseHistory.ts')
    const { initDb } = await import('../electron/db/index.ts')
    const { getDB } = await import('../electron/db/better-sqlite3.ts')
    const { executeMethodsInOrder: write } = await import('../electron/handle/handleFocusWin.ts')
    const { splitInterval } = await import('../electron/utils/usage.ts')
    const { validateBackup, csvCell } = await import('../electron/db/backup.ts')
    const { getConfig, saveConfig } = await import('../electron/config.ts')
    const { activeWindow } = await import('get-windows')
    await test('Windows activity native module loads', async () => {
      await activeWindow()
    })
    const { TimeTracker } = await import('../electron/utils/timeTracker.ts')
    const { cache } = await import('../electron/utils/activeAppCache.ts')
    const db = getDB()
    const record = { name: 'Editor', file: 'C:\\Apps\\Editor.exe', iconFile: '', actionDes: 'Test', startTime: '2026-11-17 23:00:00', duration: 30 }
    await test('Fresh and repeated database initialization', () => {
      initDb()
      initDb()
      assert.ok(db.prepare('SELECT * FROM Categories').all())
    })
    await test('Cross-hour and midnight splitting preserves duration', () => {
      const segments = splitInterval(new Date(2026, 10, 17, 23, 59, 30).getTime(), new Date(2026, 10, 18, 0, 0, 30).getTime())
      assert.deepEqual(segments.map(s => s.duration), [30, 30])
      assert.deepEqual(segments.map(s => s.startTime), ['2026-11-17 23:00:00', '2026-11-18 00:00:00'])
      assert.deepEqual(splitInterval(20, 10), [])
      for (const s of segments) write({ ...record, ...s })
      assert.equal(db.prepare('SELECT totalTime FROM AppModels').get().totalTime, 60)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM DailyLogModels').get().n, 2)
    })
    await test('Self usage is rejected and legacy self history is removed without changing other usage', async () => {
      const { isSelfApp } = await import('../electron/utils/selfApp.ts')
      assert.equal(isSelfApp({ name: 'Changed name', path: process.execPath.toUpperCase() }), true)
      assert.equal(isSelfApp({ name: 'Changed name', path: 'C:\\Apps\\other.exe', processId: process.pid }), true)
      assert.equal(isSelfApp({ name: 'Taim!', path: 'C:\\Old\\electron.exe' }), true)
      assert.equal(isSelfApp({ name: 'Changed name', path: 'C:\\Old\\TaiM.exe' }), true)
      assert.equal(isSelfApp({ name: 'TaiM notes', path: 'C:\\Apps\\notes.exe' }), false)
      write({ ...record, name: 'TaiM', file: 'C:\\TaiM\\TaiM.exe' })
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM AppModels').get().n, 1)
      const id = db.prepare('INSERT INTO AppModels(name, file, totalTime) VALUES (\'Taim!\', \'C:\\Old\\TaiM.exe\', 50)').run().lastInsertRowid
      db.prepare('INSERT INTO HoursLogModels(appModelId, hoursTime, time) VALUES (?, ?, 50)').run(id, record.startTime)
      db.prepare('INSERT INTO DailyLogModels(appModelId, dayTime, time) VALUES (?, ?, 50)').run(id, '2026-11-17 00:00:00')
      initDb()
      assert.equal(db.prepare('SELECT * FROM AppModels WHERE id = ?').get(id), undefined)
      assert.equal(db.prepare('SELECT * FROM HoursLogModels WHERE appModelId = ?').get(id), undefined)
      assert.equal(db.prepare('SELECT * FROM DailyLogModels WHERE appModelId = ?').get(id), undefined)
      assert.equal(db.prepare('SELECT totalTime FROM AppModels').get().totalTime, 60)
    })
    await test('Large application icons replace existing low-resolution saved icons', async () => {
      const { getApplicationIcon, refreshApplicationIcons } = await import('../electron/utils/appIcons.ts')
      const { nativeImage } = await import('electron')
      const icon = await getApplicationIcon(process.execPath)
      assert.ok(nativeImage.createFromDataURL(icon).getSize().width >= 32)
      const emptyExe = path.join(temporary, 'no-icon.exe')
      await fs.writeFile(emptyExe, '')
      assert.equal(await getApplicationIcon(emptyExe), '')
      const packageDir = path.join(temporary, 'packaged-app')
      await fs.mkdir(path.join(packageDir, 'Assets'), { recursive: true })
      const packageExe = path.join(packageDir, 'Packaged.exe')
      await fs.writeFile(packageExe, '')
      await fs.writeFile(path.join(packageDir, 'AppxManifest.xml'), '<Package xmlns:uap="urn:test"><Applications><Application Executable="Packaged.exe"><uap:VisualElements Square44x44Logo="Assets\\Logo.png" /></Application></Applications></Package>')
      await fs.writeFile(path.join(packageDir, 'Assets', 'Logo.scale-200.png'), nativeImage.createFromDataURL(icon).toPNG())
      assert.ok(nativeImage.createFromDataURL(await getApplicationIcon(packageExe)).getSize().width >= 32)
      const rollback = new Error('rollback icon fixture')
      assert.throws(() => db.transaction(() => {
        write({ ...record, duration: 1, iconFile: icon })
        assert.equal(db.prepare('SELECT iconFile FROM AppModels').get().iconFile, icon)
        throw rollback
      })(), error => error === rollback)
      db.prepare('UPDATE AppModels SET file = ?, iconFile = ? WHERE name = ?').run(process.execPath, 'stale', record.name)
      await refreshApplicationIcons()
      assert.equal(db.prepare('SELECT iconFile FROM AppModels WHERE name = ?').get(record.name).iconFile, icon)
      db.prepare('UPDATE AppModels SET file = ?, iconFile = ? WHERE name = ?').run(emptyExe, 'generic', record.name)
      await refreshApplicationIcons()
      assert.equal(db.prepare('SELECT iconFile FROM AppModels WHERE name = ?').get(record.name).iconFile, '')
      db.prepare('UPDATE AppModels SET file = ? WHERE name = ?').run(record.file, record.name)
    })
    await test('Windows icons backfill existing usage for executables in Chinese directories', async () => {
      const { getApplicationIcon, refreshApplicationIcons } = await import('../electron/utils/appIcons.ts')
      const { nativeImage } = await import('electron')
      const directory = path.join(temporary, '英雄联盟')
      const file = path.join(directory, 'League of Legends.exe')
      await fs.mkdir(directory)
      await fs.copyFile(process.execPath, file)

      db.exec('SAVEPOINT unicode_icon_fixture')
      try {
        db.prepare('UPDATE AppModels SET file = ?, iconFile = ? WHERE name = ?').run(file, '', record.name)
        await refreshApplicationIcons()
        const saved = db.prepare('SELECT iconFile, totalTime FROM AppModels WHERE name = ?').get(record.name)
        assert.ok(nativeImage.createFromDataURL(saved.iconFile).getSize().width >= 32)
        assert.equal(saved.iconFile, await getApplicationIcon(process.execPath))
        assert.equal(saved.totalTime, 60)
      }
      finally {
        db.exec('ROLLBACK TO unicode_icon_fixture; RELEASE unicode_icon_fixture')
      }
    })
    await test('Invalid duration ignored and failed writes roll back all totals', () => {
      write({ ...record, duration: -300 })
      db.exec('CREATE TRIGGER fail_hour BEFORE UPDATE ON HoursLogModels BEGIN SELECT RAISE(ABORT, \'test\'); END')
      assert.throws(() => write(record))
      assert.equal(db.prepare('SELECT totalTime FROM AppModels').get().totalTime, 60)
      db.exec('DROP TRIGGER fail_hour')
    })
    await test('Cache retries failed transactions without losing or double counting data', () => {
      cache.add(record)
      db.exec('CREATE TRIGGER fail_hour BEFORE UPDATE ON HoursLogModels BEGIN SELECT RAISE(ABORT, \'test\'); END')
      cache.flush()
      assert.equal(db.prepare('SELECT totalTime FROM AppModels').get().totalTime, 60)
      db.exec('DROP TRIGGER fail_hour')
      cache.flush()
      cache.flush()
      assert.equal(db.prepare('SELECT totalTime FROM AppModels').get().totalTime, 90)
    })
    await test('Settings persist and reject malformed input', async () => {
      const settings = getConfig()
      settings.common.theme = 'dark'
      settings.actions.ignoredApps = ['Ignored']
      saveConfig(settings)
      assert.equal(JSON.parse(await fs.readFile(path.join(temporary, 'settings.json'), 'utf8')).common.theme, 'dark')
      assert.throws(() => saveConfig({ ...settings, actions: { idleMinutes: 0, ignoredApps: [] } }))
    })
    await test('Tracker flushes on stop, never subtracts idle time, and skips long gaps', async () => {
      let now = new Date(2026, 10, 18, 9).getTime()
      const info = { title: 'Test', owner: { name: 'Tracker', path: 'C:\\Apps\\Tracker.exe' } }
      const tracker = new TimeTracker(async () => info, () => 0, () => now)
      tracker.start()
      await pause(150)
      now += 1500
      tracker.checkpoint()
      now += 600000
      tracker.clearAll()
      assert.equal(db.prepare('SELECT totalTime FROM AppModels WHERE name = \'Tracker\'').get().totalTime, 1.5)
      const idle = new TimeTracker(async () => ({ ...info, owner: { ...info.owner, name: 'Idle' } }), () => 600, () => now)
      idle.start()
      await pause(50)
      now += 1000
      idle.clearAll()
      assert.equal(db.prepare('SELECT * FROM AppModels WHERE name = \'Idle\'').get(), undefined)
      const ignored = new TimeTracker(async () => ({ ...info, owner: { ...info.owner, name: 'Ignored' } }), () => 0, () => now)
      ignored.start()
      await pause(50)
      now += 1000
      ignored.clearAll()
      assert.equal(db.prepare('SELECT * FROM AppModels WHERE name = \'Ignored\'').get(), undefined)
      const self = new TimeTracker(async () => ({ ...info, owner: { name: 'TaiM', path: process.execPath, processId: process.pid } }), () => 0, () => now)
      self.start()
      await pause(50)
      now += 1000
      self.clearAll()
      assert.equal(db.prepare('SELECT * FROM AppModels WHERE name = \'TaiM\'').get(), undefined)
      let resolve
      const pending = new TimeTracker(() => new Promise((r) => {
        resolve = r
      }), () => 0, () => now)
      pending.start()
      pending.clearAll()
      resolve({ ...info, owner: { ...info.owner, name: 'Late' } })
      await pause(50)
      assert.equal(db.prepare('SELECT * FROM AppModels WHERE name = \'Late\'').get(), undefined)
    })
    const { setupSettings } = await import('../electron/handle/handleSettings.ts')
    const { handleUsageData } = await import('../electron/handle/handleUsageData.ts')
    win = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: { preload: path.resolve('dist-electron/preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } })
    setupSettings(win)
    const { setupWebsites } = await import('../electron/handle/handleWebsites.ts')
    setupWebsites(win)
    handleUsageData()
    const { setupUpdates } = await import('../electron/update/index.ts')
    const updateService = setupUpdates(win, () => {}, () => {})
    const errors = []
    win.webContents.on('console-message', (_event, level, message) => {
      if (level === 3) {
        errors.push(message)
        void fs.appendFile(path.join(temporary, 'renderer-errors.log'), `${message}\n`)
      }
    })
    const js = source => win.webContents.executeJavaScript(source)
    const invoke = (channel, ...args) => js(`window.ipcRenderer.invoke(${[channel, ...args].map(a => JSON.stringify(a)).join(',')})`)
    const waitText = async (text) => {
      for (let i = 0; i < 60; i++) {
        if (await js(`document.body.innerText.includes(${JSON.stringify(text)})`))
          return
        await pause(50)
      }
      throw new Error(`UI did not show: ${text}`)
    }
    await win.loadFile(path.resolve('dist/index.html'))
    await test('Built renderer boots with isolated preload and persisted dark theme', async () => {
      await waitText('使用时长排行')
      for (let i = 0; i < 60 && !await js('document.documentElement.classList.contains(\'dark\')'); i++) await pause(50)
      assert.equal(await js('document.documentElement.classList.contains(\'dark\')'), true, JSON.stringify({ errors, body: await js('document.body.innerText'), settings: await invoke('settings:get') }))
      assert.equal(await js('typeof window.require'), 'undefined')
      assert.equal(await js('(() => { try { window.ipcRenderer.invoke(\'unapproved-channel\'); return false } catch { return true } })()'), true)
    })
    await test('Overview duration cards show seconds, minutes and hours with minutes at their boundaries', async () => {
      const { Time, formatDate } = await import('../src/utils/timerEvent.ts')
      for (const [seconds, expected] of [[0, '0秒'], [59.9, '59秒'], [60, '1分钟'], [1872, '31分钟'], [3599.9, '59分钟'], [3600, '1小时'], [3660, '1小时1分钟']])
        assert.equal(Time.toString(seconds, true), expected)
      const today = formatDate(new Date())
      const existing = await invoke('usageData:day', today)
      const existingTime = existing.reduce((total, row) => total + row.time, 0)
      write({ ...record, startTime: today, duration: 1872 - existingTime })
      await js('window.dispatchEvent(new Event(\'focus\'))')
      await waitText('31分钟')
      const cards = await js('Array.from(document.querySelectorAll(\'.overview-cards .time\'), node => node.textContent.trim())')
      assert.equal(cards[0], '31分钟')
      assert.equal(cards[2], '31分钟')
    })
    await test('Overview ranking adapts icon tiles and usage bars to both themes', async () => {
      const readRow = dark => js(`(async () => {
        document.documentElement.classList.toggle('dark', ${dark});
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const row = document.querySelector('.usage-app-row');
        const icon = row.querySelector('.usage-app-icon');
        const bar = row.querySelector('.usage-app-progress');
        const indicator = bar.firstElementChild;
        return {
          dark: document.documentElement.classList.contains('dark'),
          cardToken: getComputedStyle(icon).getPropertyValue('--card').trim(),
          href: row.getAttribute('href'),
          icon: getComputedStyle(icon).backgroundColor,
          track: getComputedStyle(bar).backgroundColor,
          indicator: getComputedStyle(indicator).backgroundColor,
        };
      })()`)
      const forcedColors = await js('matchMedia(\'(forced-colors: active)\').matches')
      const debuggerClient = win.webContents.debugger
      try {
        if (forcedColors) {
          debuggerClient.attach('1.3')
          await debuggerClient.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'none' }] })
        }
        const dark = await readRow(true)
        const light = await readRow(false)
        const context = JSON.stringify({ dark, light, forcedColors })
        assert.equal(dark.dark, true, context)
        assert.equal(light.dark, false, context)
        assert.match(dark.href, /^#\/detail\?app=\d+$/)
        for (const element of ['icon', 'track', 'indicator'])
          assert.notEqual(dark[element], light[element], `${element}: ${context}`)
        assert.notEqual(dark.track, dark.indicator)
      }
      finally {
        await js('document.documentElement.classList.add(\'dark\')')
        if (forcedColors && debuggerClient.isAttached()) {
          await debuggerClient.sendCommand('Emulation.setEmulatedMedia', { features: [] })
          debuggerClient.detach()
        }
      }
      await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
      await fs.writeFile(path.join(temporary, 'overview.png'), (await win.webContents.capturePage()).toPNG())
    })
    await test('Category creation, assignment, rename and deletion through IPC', async () => {
      await invoke('categories:save', null, '开发')
      const [category] = await invoke('categories:list')
      const model = (await invoke('getAppInfo')).find(app => app.file === record.file)
      assert.ok(model)
      await invoke('apps:update', model.id, '代码编辑器', category.id)
      assert.equal((await invoke('getAppInfo')).find(app => app.id === model.id).alias, '代码编辑器')
      await invoke('categories:save', category.id, '工作')
      assert.equal((await invoke('categories:list'))[0].name, '工作')
      const secondId = db.prepare('INSERT INTO AppModels(name, alias, file, categoryId, iconFile, totalTime) VALUES (?, ?, ?, 0, ?, 0)')
        .run('Batch fixture', '第二应用', 'C:\\Apps\\Batch.exe', '').lastInsertRowid
      assert.deepEqual(await invoke('apps:batch-category', [model.id, Number(secondId)], category.id), { updated: 2 })
      assert.deepEqual(db.prepare('SELECT categoryId FROM AppModels WHERE id IN (?, ?) ORDER BY id').all(model.id, secondId).map(row => row.categoryId), [category.id, category.id])
      assert.equal(db.prepare('SELECT alias FROM AppModels WHERE id = ?').get(model.id).alias, '代码编辑器')
      await assert.rejects(() => invoke('apps:batch-category', [model.id, 999999], 0))
      assert.equal(db.prepare('SELECT categoryId FROM AppModels WHERE id = ?').get(model.id).categoryId, category.id)
      await assert.rejects(() => invoke('apps:batch-category', [model.id, model.id], 0))
      await js('location.hash = \'#/category\'')
      await waitText('应用归类')
      await waitText('Tracker')
      assert.equal(await js('!!document.querySelector(\'[aria-label="选择代码编辑器"]\')'), false)
      assert.equal(await js('!!document.querySelector(\'[aria-label="选择第二应用"]\')'), false)
      await js('document.querySelector(\'[aria-label="查看工作应用"]\').click()')
      await waitText('当前分类 · 工作')
      await waitText('代码编辑器')
      await waitText('第二应用')
      const clickButton = label => js(`[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`)
      await clickButton('全选结果')
      await waitText('已选 2 个应用')
      await js('document.querySelector(\'[aria-label="查看未分类应用"]\').click()')
      assert.equal(await js('!!document.querySelector(\'.batch-toolbar\')'), false)
      await js('document.querySelector(\'[aria-label="查看工作应用"]\').click()')
      await clickButton('全选结果')
      await js('document.querySelector(\'[aria-label="归入未分类"]\').click()')
      await waitText('已将 2 个应用归类为未分类')
      assert.deepEqual(db.prepare('SELECT categoryId FROM AppModels WHERE id IN (?, ?) ORDER BY id').all(model.id, secondId).map(row => row.categoryId), [0, 0])
      await waitText('此分类暂无应用')
      await js('document.querySelector(\'[aria-label="查看未分类应用"]\').click()')
      await js(`(() => {
        const row = [...document.querySelectorAll('.app-choice')].find(item => item.textContent.includes('第二应用'));
        const target = [...document.querySelectorAll('.category-target')].find(item => item.textContent.includes('工作'));
        const transfer = new DataTransfer();
        row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      })()`)
      for (let attempt = 0; attempt < 40 && db.prepare('SELECT categoryId FROM AppModels WHERE id = ?').get(secondId).categoryId !== category.id; attempt++)
        await pause(25)
      assert.equal(db.prepare('SELECT categoryId FROM AppModels WHERE id = ?').get(secondId).categoryId, category.id)
      await waitText('已将 1 个应用归类为工作')
      assert.equal(await js('!!document.querySelector(\'[aria-label="选择第二应用"]\')'), false)
      await js('document.querySelector(\'.scope-picker button:last-child\').click()')
      await waitText('第二应用')
      assert.equal(await js('!!document.querySelector(\'[aria-label="选择代码编辑器"]\')'), false)
      const setSearch = value => js(`(() => {
        const input = document.querySelector('[aria-label="搜索当前列表"]');
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      await setSearch('代码编辑器')
      await waitText('没有匹配的应用')
      await js('document.querySelector(\'[aria-label="查看未分类应用"]\').click()')
      await waitText('代码编辑器')
      await setSearch('')
      const insertApp = db.prepare('INSERT INTO AppModels(name, alias, file, categoryId, iconFile, totalTime) VALUES (?, ?, ?, 0, ?, 0)')
      const queuedApps = Array.from({ length: 30 }, (_, index) => insertApp.run(`Queue fixture ${index}`, '', `C:\\Queue\\app${index}.exe`, '').lastInsertRowid)
      await js('location.hash = \'#/\'')
      await waitText('使用时长排行')
      await js('location.hash = \'#/category\'')
      await waitText('Queue fixture 29')
      const pendingCount = (await invoke('getAppInfo')).filter(app => app.categoryId === 0).length
      assert.equal(await js('document.querySelectorAll(\'.app-choice\').length'), pendingCount)
      const target = await js(`(() => {
        const list = document.querySelector('.app-list');
        const { x, y, width, height } = list.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2, maxScroll: list.scrollHeight - list.clientHeight };
      })()`)
      assert.ok(target.maxScroll > 0)
      const settled = 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'
      const debuggerClient = win.webContents.debugger
      debuggerClient.attach('1.3')
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          await debuggerClient.sendCommand('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x: target.x,
            y: target.y,
            deltaX: 0,
            deltaY: target.maxScroll * 2,
          })
          await js(settled)
        }
      }
      finally {
        debuggerClient.detach()
      }
      const layout = await js(`(() => {
        const list = document.querySelector('.app-list');
        const root = document.scrollingElement;
        const main = document.querySelector('main');
        return {
          overflowX: root.scrollWidth - root.clientWidth,
          overflowY: root.scrollHeight - root.clientHeight,
          rootTop: root.scrollTop,
          mainTop: main.scrollTop,
          titleBarTop: document.querySelector('.header-wrapper').getBoundingClientRect().top,
          listTop: list.scrollTop,
          gapAfterLastRow: list.getBoundingClientRect().bottom - list.lastElementChild.getBoundingClientRect().bottom,
        };
      })()`)
      assert.equal(layout.overflowX + layout.overflowY, 0)
      assert.equal(layout.rootTop, 0)
      assert.equal(layout.mainTop, 0)
      assert.equal(layout.titleBarTop, 0)
      assert.ok(Math.abs(layout.listTop - target.maxScroll) <= 1, JSON.stringify({ target, layout }))
      assert.ok(layout.gapAfterLastRow >= -1 && layout.gapAfterLastRow <= 4, JSON.stringify(layout))
      await js('document.querySelector(\'.app-list\').scrollTop = 0')
      await clickButton('全选结果')
      await waitText(`已选 ${pendingCount} 个应用`)
      await clickButton('清空选择')
      await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
      await fs.writeFile(path.join(temporary, 'category.png'), (await win.webContents.capturePage()).toPNG())
      await setSearch('Queue fixture 29')
      await clickButton('全选结果')
      await waitText('已选 1 个应用')
      await setSearch('')
      await clickButton('全选结果')
      await waitText(`已选 ${pendingCount} 个应用`)
      const { chooseSelect } = await import('./ui-select.mjs')
      await chooseSelect(js, '批量目标分类', '工作')
      await clickButton('应用分类')
      await waitText('所有应用已归类')
      assert.equal(await js('document.querySelectorAll(\'.app-choice\').length'), 0)
      const deleteApp = db.prepare('DELETE FROM AppModels WHERE id = ?')
      for (const id of queuedApps)
        deleteApp.run(id)
      await invoke('categories:delete', category.id)
      assert.equal((await invoke('getAppInfo'))[0].categoryId, 0)
      db.prepare('DELETE FROM AppModels WHERE id = ?').run(secondId)
    })
    await test('Details navigation and app icons show a cached image or the app initial', async () => {
      const { getApplicationIcon } = await import('../electron/utils/appIcons.ts')
      const editor = db.prepare('SELECT id, iconFile FROM AppModels WHERE name = ?').get(record.name)
      const updateIcon = db.prepare('UPDATE AppModels SET iconFile = ? WHERE id = ?')
      const cachedIcon = await getApplicationIcon(process.execPath)
      assert.ok(cachedIcon)
      const appButton = 'Array.from(document.querySelectorAll("main .data-table tbody button")).find(button => button.lastElementChild.textContent === "代码编辑器")'
      try {
        updateIcon.run('', editor.id)
        await js('location.hash = \'#/detail\'')
        await waitText('代码编辑器')
        assert.equal(await js('document.querySelector(\'nav a[href="#/detail"]\').textContent.trim()'), '详情')
        assert.equal(await js(`(${appButton}).querySelector('.app-icon').textContent.trim()`), '代')
        assert.equal(await js('Array.from(document.querySelectorAll("main .data-table tbody tr")).every(row => row.querySelector(".app-icon"))'), true)
        updateIcon.run(cachedIcon, editor.id)
        await js('[...document.querySelectorAll(\'button\')].find(button => button.textContent.trim() === \'查询 / 刷新\').click()')
        const editorImage = `(${appButton})?.querySelector('.app-icon img')`
        for (let i = 0; i < 60 && !await js(`!!${editorImage}`); i++)
          await pause(25)
        assert.ok(await js(`(async () => {
          const image = ${editorImage};
          await image.decode();
          return image.naturalWidth > 0;
        })()`))
        await fs.writeFile(path.join(temporary, 'app-details-icons.png'), (await win.webContents.capturePage()).toPNG())
        await js(`${editorImage}.dispatchEvent(new Event('error'))`)
        assert.equal(await js(`(${appButton}).querySelector('.app-icon').textContent.trim()`), '代')
        await js(`(${appButton}).click()`)
        await waitText('查看全部应用')
        assert.equal(await js('!!document.querySelector(\'main h2 .app-icon img\')'), true)
        await js('[...document.querySelectorAll(\'button\')].find(button => button.textContent.trim() === \'查看全部应用\').click()')
      }
      finally {
        updateIcon.run(editor.iconFile, editor.id)
      }
    })
    await test('Detail, statistics and data settings routes render without runtime errors', async () => {
      await js('location.hash = \'#/detail\'')
      await waitText('查询 / 刷新')
      await js('[...document.querySelectorAll(\'button\')].find(button => button.textContent.trim() === \'近 7 天\').click()')
      const [first, last] = await js('[...document.querySelectorAll(\'input[type=date]\')].map(input => input.value)')
      assert.equal(Date.parse(last) - Date.parse(first), 6 * 86400000)
      await waitText(`${first} 至 ${last}`)
      const appId = (await invoke('getAppInfo')).find(app => app.name === record.name).id
      await js(`location.hash = '#/detail?app=${appId}'`)
      await waitText('代码编辑器')
      await js(`(() => {
        const fields = [...document.querySelectorAll('input[type=date]')];
        for (const field of fields) {
          field.value = '2026-11-17';
          field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '查询 / 刷新').click();
      })()`)
      await waitText('使用趋势 · 每小时')
      assert.equal(await js('!!document.querySelector(".trend-chart canvas")'), true)
      await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
      await fs.writeFile(path.join(temporary, 'app-detail-trend.png'), (await win.webContents.capturePage()).toPNG())
      await js(`(() => {
        const end = [...document.querySelectorAll('input[type=date]')][1];
        end.value = '2026-11-18';
        end.dispatchEvent(new Event('input', { bubbles: true }));
        [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '查询 / 刷新').click();
      })()`)
      await waitText('使用趋势 · 每天')
      await js(`(() => {
        const fields = [...document.querySelectorAll('input[type=date]')];
        fields[0].value = '2026-10-31';
        fields[1].value = '2026-12-01';
        for (const field of fields)
          field.dispatchEvent(new Event('input', { bubbles: true }));
        [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '查询 / 刷新').click();
      })()`)
      await waitText('使用趋势 · 每月')
      await js('location.hash = \'#/statistics\'')
      await waitText('累计使用时间')
      await waitText('查看时段明细')
      const { chooseSelect } = await import('./ui-select.mjs')
      await chooseSelect(js, '选择时段查看应用明细', '00:00')
      await waitText('返回使用时长排行')
      await js('[...document.querySelectorAll(\'button\')].find(button => button.textContent.trim() === \'返回使用时长排行\').click()')
      await waitText('使用时长排行')
      for (const tab of ['按周', '按月', '按年', '按天']) {
        await js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(tab)}).click()`)
        await pause(200)
        assert.equal(await js('!!document.querySelector(".chart-element canvas")'), true)
      }
      await js('location.hash = \'#/setting\'')
      await waitText('记住窗口大小')
      await js('[...document.querySelectorAll(\'button\')].find(b => b.textContent.trim() === \'数据\').click()')
      await waitText('导出 JSON 备份')
      await waitText('复制 Codex 配置')
      await waitText('复制 JSON 配置')
      await pause(100)
      await fs.writeFile(path.join(temporary, 'settings.png'), (await win.webContents.capturePage()).toPNG())
    })
    await test('Daily statistics compare matching hours and keep drilldown on the selected date', async () => {
      const { getDayComparisonOptions } = await import('../src/pages/statistic/components/chartOptions.ts')
      const { Time, formatDate } = await import('../src/utils/timerEvent.ts')
      const { chooseSelect } = await import('./ui-select.mjs')
      const options = getDayComparisonOptions([0, 1], { name: '今天', seconds: [45, null] }, { name: '昨天', seconds: [90, 120] })
      assert.deepEqual(options.series.map(series => [series.type, series.data]), [['line', [45, null]], ['line', [90, 120]]])
      assert.equal(options.tooltip.formatter([{ dataIndex: 0 }]), '00:00 – 01:00\n今天  45秒\n昨天  1分钟30秒')
      assert.ok(options.tooltip.formatter([{ dataIndex: 1 }]).includes('今天  尚未到该时段'))

      const now = new Date()
      const yesterday = new Date(now)
      yesterday.setDate(now.getDate() - 1)
      const before = new Date(yesterday)
      before.setDate(yesterday.getDate() - 1)
      const todayKey = formatDate(now).slice(0, 10)
      const yesterdayKey = formatDate(yesterday).slice(0, 10)
      const beforeKey = formatDate(before).slice(0, 10)
      const hour = '00:00'
      const todayHour = `${todayKey} ${hour}:00`
      const existing = db.prepare(`
        SELECT COALESCE(SUM(h.time), 0) AS total FROM HoursLogModels h
        JOIN AppModels a ON a.id = h.appModelId WHERE h.hoursTime = ?
      `).get(todayHour).total
      const model = db.prepare('SELECT id FROM AppModels WHERE name = ?').get(record.name)
      const insert = db.prepare('INSERT INTO HoursLogModels(hoursTime, time, appModelId) VALUES (?, ?, ?)')
      const ids = [
        insert.run(todayHour, 75, model.id).lastInsertRowid,
        insert.run(`${yesterdayKey} ${hour}:00`, 125, model.id).lastInsertRowid,
        insert.run(`${yesterdayKey} 17:00:00`, 195, model.id).lastInsertRowid,
      ]
      try {
        await js('location.hash = \'#/statistics\'')
        await waitText('查看时段明细')
        await js('[...document.querySelectorAll(\'button\')].find(button => button.textContent.trim() === \'今天 vs 昨天\').click()')
        await waitText('查看当日明细')
        const chartLabel = () => js('document.querySelector(\'.chart-element\').getAttribute(\'aria-label\')')
        assert.equal(await chartLabel(), `今天 · ${todayKey}与昨天 · ${yesterdayKey}的每小时用时对比`)
        const lineColor = () => js('getComputedStyle(document.querySelector(\'.chart-element\')).getPropertyValue(\'--comparison-line\').trim()')
        assert.equal(await lineColor(), '212 87% 70%')
        await js('document.documentElement.classList.remove(\'dark\')')
        assert.equal(await lineColor(), '216 74% 42%')
        await js('document.documentElement.classList.add(\'dark\')')
        await pause(450)
        await fs.writeFile(path.join(temporary, 'statistics-day-comparison.png'), (await win.webContents.capturePage()).toPNG())
        await chooseSelect(js, '选择时段查看应用明细', hour)
        await waitText(`使用时间${Time.toString(existing + 75)}`)
        await js('document.querySelector(\'button[aria-label^="选择统计日期"]\').click()')
        await js(`(() => {
          const selector = '[data-radix-vue-calendar-cell-trigger][data-value="${yesterdayKey}"]:not([data-disabled])';
          if (!document.querySelector(selector))
            document.querySelector('button[aria-label="Previous page"]').click();
        })()`)
        await js(`document.querySelector('[data-radix-vue-calendar-cell-trigger][data-value="${yesterdayKey}"]:not([data-disabled])').click()`)
        await waitText('与前一天对比')
        assert.equal(await chartLabel(), `${yesterdayKey}与${beforeKey}的每小时用时对比`)
        await js('[...document.querySelectorAll(\'button\')].find(button => button.textContent.trim() === \'单日\').click()')
        await waitText('查看时段明细')
        assert.equal(await chartLabel(), '使用时长趋势')
      }
      finally {
        const remove = db.prepare('DELETE FROM HoursLogModels WHERE id = ?')
        for (const id of ids)
          remove.run(id)
      }
    })
    await test('Main pages fit a narrow window while keeping their navigation and filters visible', async () => {
      const [width, height] = win.getSize()
      win.setSize(690, 620)
      const pages = [
        ['/', '概览', 'overview'],
        ['/statistics', '统计', 'statistics'],
        ['/detail', '应用详情', 'applications'],
        ['/category', '分类', 'categories'],
        ['/websites', '网站停留时间', 'websites'],
        ['/setting', '设置', 'settings'],
      ]
      try {
        for (let attempt = 0; attempt < 60 && !await js('innerWidth < 760'); attempt++)
          await pause(25)
        assert.equal(await js('innerWidth < 760'), true)
        for (const [route, heading, screenshot] of pages) {
          await js(`location.hash = ${JSON.stringify(`#${route}`)}`)
          for (let attempt = 0; attempt < 60 && !await js(`document.querySelector('main h1')?.textContent === ${JSON.stringify(heading)}`); attempt++)
            await pause(25)
          assert.equal(await js('document.querySelector(\'main h1\')?.textContent'), heading)
          await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
          assert.equal(await js('document.querySelector(\'main\').scrollWidth <= document.querySelector(\'main\').clientWidth + 1'), true, route)
          await fs.writeFile(path.join(temporary, `compact-${screenshot}.png`), (await win.webContents.capturePage()).toPNG())
        }
      }
      finally {
        win.setSize(width, height)
      }
    })
    await test('About page shows only the latest offline release and disables development updates', async () => {
      await js('location.hash = \'#/setting?tab=about\'')
      await waitText('更新日志')
      await waitText('开发模式不下载和安装更新')
      await waitText(releaseHistory[0].title)
      for (const entry of releaseHistory.slice(1))
        assert.equal(await js(`document.body.innerText.includes(${JSON.stringify(entry.title)})`), false)
      assert.equal(await js('[...document.querySelectorAll(\'button\')].find(b => b.textContent.trim() === \'检查更新\').disabled'), true)
      await pause(100)
      await fs.writeFile(path.join(temporary, 'updates.png'), (await win.webContents.capturePage()).toPNG())
    })
    await test('Download completion shows an actionable global toast and latest release notes', async () => {
      const original = await invoke('updater:get')
      const available = { ...original, revision: 100, enabled: true, phase: 'available', availableVersion: '0.0.2-beta.1', releaseNotes: '<img src=x onerror=alert(1)>修复记录', message: '发现新版本 0.0.2-beta.1' }
      win.webContents.send('updater:state', available)
      await waitText('修复记录')
      assert.equal(await js('document.querySelectorAll(\'.release-notes img\').length'), 0)
      assert.equal(await js(`document.body.innerText.includes(${JSON.stringify(releaseHistory[0].title)})`), false)
      win.webContents.send('updater:state', { ...available, revision: 101, phase: 'downloading', percent: 25, transferred: 250, total: 1000, message: '正在下载更新，可继续使用 TaiM' })
      await waitText('25.0%')
      assert.equal(await js('document.querySelector(\'.update-notice button\')'), null)
      await js('location.hash = \'#/\'')
      await waitText('使用时长排行')
      const ready = { ...available, revision: 102, phase: 'downloaded', percent: 100, message: '更新已准备就绪' }
      win.webContents.send('updater:state', ready)
      await waitText('重启并安装')
      const install = updateService.install
      updateService.install = () => ({ ...ready, revision: 103, phase: 'error', failedStage: 'install', message: '安装测试失败' })
      try {
        await js('Array.from(document.querySelectorAll(\'.update-notice button\')).find(button => button.textContent.trim() === \'重启并安装\').click()')
        await waitText('安装测试失败')
        win.webContents.send('updater:state', { ...ready, revision: 104 })
        await waitText('重启并安装')
        await js('Array.from(document.querySelectorAll(\'.update-notice button\')).find(button => button.textContent.trim() === \'稍后\').click()')
        assert.equal(await js('document.querySelector(\'.update-notice button\')'), null)
        await js('location.hash = \'#/setting?tab=about\'')
        await waitText('重启并安装')
      }
      finally {
        updateService.install = install
        win.webContents.send('updater:state', { ...original, revision: 105 })
      }
    })
    const { testSelects } = await import('./ui-select.mjs')
    await testSelects(test, { win, js, invoke, waitText, temporary, appFixture: record })
    const { testWebsites } = await import('./websites.mjs')
    await testWebsites(test, { temporary, win, invoke, js, waitText })
    const exportPath = path.join(temporary, 'backup.json')
    await test('JSON and CSV export, backup validation, canceled import and confirmed restore', async () => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: exportPath })
      await invoke('data:export', 'json')
      const backup = JSON.parse(await fs.readFile(exportPath, 'utf8'))
      validateBackup(backup)
      assert.ok(backup.websites.length > 0)
      assert.throws(() => validateBackup({ ...backup, hours: [{ ...backup.hours[0], time: -1 }] }))
      assert.throws(() => validateBackup({ ...backup, hours: [{ ...backup.hours[0], hoursTime: '2026-02-30 12:00:00' }] }))
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [exportPath] })
      dialog.showMessageBox = async () => ({ response: 0 })
      assert.equal((await invoke('data:import')).canceled, true)
      const count = db.prepare('SELECT SUM(time) AS n FROM HoursLogModels').get().n
      write(record)
      dialog.showMessageBox = async () => ({ response: 1 })
      const restored = await invoke('data:import')
      assert.ok((await fs.stat(restored.backupPath)).size > 0)
      assert.equal(db.prepare('SELECT SUM(time) AS n FROM HoursLogModels').get().n, count)
      assert.equal(db.prepare('SELECT SUM(totalTime) AS n FROM AppModels').get().n, count)
      assert.deepEqual(db.prepare('SELECT * FROM WebsiteHours ORDER BY browser, url, hoursTime').all(), [...backup.websites].sort((a, b) => a.browser.localeCompare(b.browser) || a.url.localeCompare(b.url) || a.hoursTime.localeCompare(b.hoursTime)))
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(temporary, 'export.csv') })
      await invoke('data:export', 'csv')
      assert.ok((await fs.readFile(path.join(temporary, 'export.csv'), 'utf8')).includes('代码编辑器'))
      assert.equal(csvCell('=1+1'), '"\'=1+1"')
    })
    await test('Clearing website history requires confirmation and preserves application usage', async () => {
      const total = db.prepare('SELECT SUM(totalTime) AS n FROM AppModels').get().n
      const before = db.prepare('SELECT COUNT(*) AS n FROM WebsiteHours').get().n
      assert.ok(before > 0)
      dialog.showMessageBox = async () => ({ response: 0 })
      assert.equal((await invoke('websites:clear')).canceled, true)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM WebsiteHours').get().n, before)
      dialog.showMessageBox = async () => ({ response: 1 })
      assert.equal((await invoke('websites:clear')).cleared, true)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM WebsiteHours').get().n, 0)
      assert.equal(db.prepare('SELECT SUM(totalTime) AS n FROM AppModels').get().n, total)
    })
    assert.deepEqual(errors, [])
    await fs.writeFile(path.join(temporary, 'result.json'), JSON.stringify({ passed: results.length, tests: results }, null, 2))
    win.destroy()
    app.exit(0)
  }
  catch (error) {
    await fs.writeFile(path.join(temporary, 'result.json'), JSON.stringify({ passed: results.length, tests: results, error: error.stack }, null, 2))
    win?.destroy()
    app.exit(1)
  }
}
void run()
