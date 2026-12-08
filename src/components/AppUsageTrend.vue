<script setup lang="ts">
import { computed } from 'vue'
import type { AppData, HoursLogModels } from '@@/type/types'
import { usagePeriod, usagePoints } from '@@/utils/usagePeriods'
import UsageTrendChart from './UsageTrendChart.vue'

const props = defineProps<{
  appId: number
  start: string
  end: string
  daily: AppData[]
  hourly: HoursLogModels[]
}>()

const period = computed(() => usagePeriod(props.start, props.end))
const buckets = computed(() => {
  const totals = new Map<string, number>()
  if (period.value.unit === '小时') {
    for (const row of props.hourly) {
      if (row.appModelId !== props.appId)
        continue
      const key = `${props.start} ${row.hoursTime.slice(11, 13)}`
      totals.set(key, (totals.get(key) ?? 0) + row.time)
    }
  }
  else {
    for (const row of props.daily) {
      if (row.id !== props.appId)
        continue
      const key = row.date.slice(0, period.value.keyLength)
      totals.set(key, (totals.get(key) ?? 0) + row.totalTime)
    }
  }
  return usagePoints(props.start, props.end, totals)
})
</script>

<template>
  <section aria-label="应用使用趋势" class="mt-4">
    <h3 class="section-title">
      使用趋势 · 每{{ period.unit }}
    </h3>
    <UsageTrendChart :points="buckets" :label="`使用趋势，按${period.unit}统计`" />
  </section>
</template>
