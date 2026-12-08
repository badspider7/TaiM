<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Search } from 'lucide-vue-next'
import type { WebsiteGroup, WebsiteReport, WebsiteRow } from '@@/type/types'
import { usagePeriod, usagePoints } from '@@/utils/usagePeriods'
import { Time, formatDate } from '@/utils/timerEvent'
import AppSelect from '@/components/AppSelect.vue'
import DateRangeFilter from '@/components/DateRangeFilter.vue'
import NoData from '@/components/NoData.vue'
import PageHeading from '@/components/layout/PageHeading.vue'
import UsageTrendChart from '@/components/UsageTrendChart.vue'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'

const start = ref(formatDate(new Date()).slice(0, 10))
const end = ref(start.value)
const group = ref<WebsiteGroup>('domain')
const selectedDomain = ref('')
const query = ref('')
const status = ref({ enabled: false, listening: false, connected: false, error: '', port: 17384 })
const busy = ref(false)
const message = ref('')
const error = ref('')
const applied = ref<(WebsiteReport & { start: string, end: string, group: WebsiteGroup })>()
const displayGroup = computed(() => applied.value?.group ?? group.value)
const rows = computed(() => (applied.value?.rows ?? []).filter(r => (!selectedDomain.value || r.domain === selectedDomain.value)
  && `${r.domain} ${r.url} ${r.title} ${r.browser}`.toLowerCase().includes(query.value.toLowerCase())))
const connection = computed(() => !status.value.enabled ? '未开启' : !status.value.listening ? '连接服务未启动' : status.value.connected ? '扩展已连接' : '等待扩展连接')
const total = computed(() => rows.value.reduce((sum, row) => sum + row.time, 0))
const dateLabel = computed(() => applied.value && (applied.value.start === applied.value.end ? applied.value.start : `${applied.value.start} 至 ${applied.value.end}`))
const topRows = computed(() => rows.value.slice(0, 5))
const unit = computed(() => applied.value && usagePeriod(applied.value.start, applied.value.end).unit)

function websiteKey(browser: string, site: string) {
  return `${browser}/${site}`
}

function rowKey(row: WebsiteRow) {
  return websiteKey(row.browser, row.url || row.domain)
}

const points = computed(() => {
  if (!applied.value || !rows.value.length)
    return []
  const visible = new Set(rows.value.map(rowKey))
  const totals = new Map<string, number>()
  for (const row of applied.value.timeline) {
    if (visible.has(websiteKey(row.browser, row.site)))
      totals.set(row.period, (totals.get(row.period) ?? 0) + row.time)
  }
  return usagePoints(applied.value.start, applied.value.end, totals)
})
const peak = computed(() => points.value.reduce((largest, point) => point.time > largest.time ? point : largest, { label: '', time: 0 }))
let timer: ReturnType<typeof setInterval> | undefined
async function refreshStatus() {
  status.value = await window.ipcRenderer.invoke('websites:status')
}
async function load(range: { start: string, end: string }) {
  if (!range.start || !range.end || range.start > range.end) {
    error.value = '请选择有效的起止日期'
    return
  }
  const requestedGroup = group.value
  const report: WebsiteReport = await window.ipcRenderer.invoke('websites:report', range.start, range.end, requestedGroup)
  applied.value = { start: range.start, end: range.end, group: requestedGroup, ...report }
}
function changeGroup(value: string) {
  if (value !== 'domain' && value !== 'url')
    return
  group.value = value
  selectedDomain.value = ''
  void run('regroup')
}
function showDomain(domain: string) {
  group.value = 'url'
  selectedDomain.value = domain
  query.value = ''
  void run('regroup')
}
async function run(action: 'load' | 'regroup' | 'enable' | 'export' | 'clear') {
  if (busy.value)
    return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    if (action === 'enable') {
      status.value = await window.ipcRenderer.invoke('websites:enable', !status.value.enabled)
    }
    else if (action === 'export') {
      if (!applied.value)
        return
      const result = await window.ipcRenderer.invoke('websites:export', applied.value.start, applied.value.end)
      if (result.path)
        message.value = `已导出：${result.path}`
    }
    else if (action === 'clear') {
      const result = await window.ipcRenderer.invoke('websites:clear')
      if (result.cleared) {
        if (applied.value)
          applied.value = { ...applied.value, rows: [], timeline: [] }
        selectedDomain.value = ''
        message.value = '已清空网站记录'
      }
    }
    else {
      const range = action === 'regroup' && applied.value ? applied.value : { start: start.value, end: end.value }
      await load(range)
    }
  }
  catch (e) { error.value = String(e) }
  finally { busy.value = false }
}
onMounted(() => {
  void run('load')
  void refreshStatus().catch(e => error.value = String(e))
  timer = setInterval(() => {
    void refreshStatus().catch(e => error.value = String(e))
  }, 3000)
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <div>
    <PageHeading title="网站停留时间">
      <template #actions>
        <span role="status" class="pill" :data-tone="status.error ? 'error' : status.connected ? 'connected' : undefined">
          <span class="pill-dot" aria-hidden="true" />{{ connection }}
        </span>
        <Button :variant="status.enabled ? 'outline' : 'default'" size="sm" :disabled="busy" @click="run('enable')">
          {{ status.enabled ? '暂停计时' : '开启计时' }}
        </Button>
        <router-link to="/websites/help" class="action-button">
          使用说明 / 扩展下载
        </router-link>
      </template>
    </PageHeading>
    <p v-if="status.error" role="alert" class="error-message mt-3">
      {{ status.error }}
    </p>
    <div class="surface filter-panel">
      <DateRangeFilter v-model:start="start" v-model:end="end" label-prefix="网站" :busy="busy" @apply="run('load')" />
      <div class="toolbar">
        <div class="search-field">
          <Search :size="16" aria-hidden="true" />
          <input v-model="query" type="search" placeholder="搜索域名、网址或标题" aria-label="搜索网站">
        </div>
        <AppSelect :model-value="group" label="网站汇总方式" :options="[{ value: 'domain', label: '按网站汇总' }, { value: 'url', label: '按具体网址' }]" :disabled="busy" @update:model-value="changeGroup" />
      </div>
    </div>
    <p v-if="error" role="alert" class="error-message">
      {{ error }}
    </p>
    <p v-if="message" role="status" class="text-sm break-all my-3">
      {{ message }}
    </p>
    <div v-if="applied" class="toolbar justify-between">
      <div class="text-sm text-muted-foreground">
        <p aria-live="polite">
          {{ dateLabel }} · {{ rows.length }} 项 · 共 {{ Time.toString(total) }}
        </p>
        <button v-if="selectedDomain" class="mt-1 break-all text-left underline" @click="selectedDomain = ''">
          {{ selectedDomain }} · 查看全部网站
        </button>
      </div>
      <Button variant="outline" size="sm" :disabled="busy" @click="run('export')">
        导出日期范围 CSV
      </Button>
    </div>
    <div v-if="rows.length" class="website-charts">
      <section class="surface website-chart" aria-labelledby="website-trend-heading">
        <div class="chart-heading">
          <h2 id="website-trend-heading" class="section-title">
            用时趋势 · 每{{ unit }}
          </h2>
          <p v-if="peak.time > 0" class="chart-peak">
            峰值 {{ peak.label }} · <strong>{{ Time.toString(peak.time) }}</strong>
          </p>
        </div>
        <UsageTrendChart :points="points" :label="`网站用时趋势，按${unit}统计`" />
      </section>
      <section class="surface website-chart" aria-labelledby="website-rank-heading">
        <div class="chart-heading">
          <h2 id="website-rank-heading" class="section-title">
            {{ displayGroup === 'url' ? '页面用时排行' : '网站用时排行' }}
          </h2>
          <span v-if="rows.length > topRows.length" class="text-xs text-muted-foreground">前 {{ topRows.length }} 项</span>
        </div>
        <ol class="website-ranking">
          <li v-for="row in topRows" :key="rowKey(row)">
            <div class="rank-label">
              <span class="truncate" :title="row.url || row.domain">{{ displayGroup === 'url' ? row.title || row.url : row.domain }}</span>
              <span class="text-xs text-muted-foreground">{{ row.browser === 'edge' ? 'Edge' : 'Chrome' }}</span>
              <strong class="shrink-0 tabular-nums">{{ Time.toString(row.time) }}</strong>
            </div>
            <Progress :model-value="topRows[0].time > 0 ? row.time / topRows[0].time * 100 : 0" class="h-2" aria-hidden="true" />
          </li>
        </ol>
      </section>
    </div>
    <div v-if="rows.length" class="surface table-surface">
      <table class="data-table website-table">
        <thead><tr><th>{{ displayGroup === 'url' ? '页面标题 / 网址' : '域名 / 主要页面' }}</th><th>浏览器</th><th>停留时间</th></tr></thead>
        <tbody>
          <tr v-for="r in rows" :key="rowKey(r)">
            <td>
              <span class="break-all">{{ displayGroup === 'url' ? r.title || '未命名页面' : r.domain }}</span>
              <p class="text-sm text-muted-foreground mt-1 break-all">
                {{ displayGroup === 'url' ? r.url : `主要页面：${r.title || '暂无标题'}` }}
              </p>
              <button v-if="displayGroup === 'domain'" class="text-sm text-muted-foreground underline mt-1" :disabled="busy" @click="showDomain(r.domain)">
                查看 {{ r.pageCount }} 个页面
              </button>
            </td>
            <td>{{ r.browser === 'edge' ? 'Edge' : 'Chrome' }}</td><td class="tabular-nums">
              {{ Time.toString(r.time) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <NoData v-else-if="!busy && !error" :title="query ? '暂无匹配的网站记录' : '该日期范围内暂无网站记录'" :description="query ? '试试其他关键词，或扩大日期范围。' : status.connected ? '在前台浏览普通网页后，点击查询 / 刷新。' : '连接浏览器扩展后即可记录前台网页。'">
      <Button v-if="query" size="sm" variant="outline" class="mt-2" @click="query = ''">
        清除搜索
      </Button>
      <router-link v-else-if="!status.connected" to="/websites/help" class="action-button mt-2">
        查看连接方法
      </router-link>
    </NoData>
    <details class="mt-4 surface p-4 text-sm">
      <summary class="cursor-pointer font-medium">
        管理网站记录
      </summary>
      <div class="toolbar mb-0">
        <Button variant="outline" size="sm" class="text-[hsl(var(--danger-text))]" :disabled="busy" @click="run('clear')">
          清空全部网站记录
        </Button>
        <p class="text-muted-foreground">
          清空后会保留应用使用记录。
        </p>
      </div>
    </details>
  </div>
</template>

<style scoped>
.website-charts { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin-bottom: 14px; }
.website-chart { padding: 14px 16px; }
.chart-heading { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 12px; }
.chart-peak { font-size: 12px; color: hsl(var(--muted-foreground)); }
.chart-peak strong { color: hsl(var(--foreground)); }
.website-chart .trend-chart { height: clamp(190px, 27vh, 250px); }
.website-ranking { display: grid; gap: 12px; padding-top: 12px; }
.rank-label { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: baseline; gap: 8px; margin-bottom: 5px; font-size: 13px; }
@media (min-width: 1080px) {
  .website-charts { grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); }
}
.website-table { table-layout: fixed; min-width: 430px; }
.website-table th:first-child { width: 66%; }
</style>
