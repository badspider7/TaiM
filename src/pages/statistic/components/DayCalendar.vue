<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  DateFormatter,
  type DateValue,
  getLocalTimeZone,
  toCalendarDate,
  today,
} from '@internationalized/date'
import type { CalendarRootProps } from 'radix-vue'
import type { AppData, DailyLogModels, HoursLogModels } from '@@/type/types'

import { Calendar as CalendarIcon } from 'lucide-vue-next'
import { Calendar } from '@/components/ui/calendar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import getUsageTimeApi from '@/api/getUsageTime'
import { useAppDetail } from '@/hooks/useAppDetail'
import ChartTable from '@/components/ChartTable.vue'
import { getDayComparisonOptions, getDayOptions } from '@/pages/statistic/components/chartOptions'

defineOptions({
  name: 'DayCalendar',
})

const df = new DateFormatter('zh-CN', {
  dateStyle: 'long',
})

const timeZone = getLocalTimeZone()
const selectedDate = shallowRef<DateValue>()
const chartTableRef = ref<InstanceType<typeof ChartTable> | null>(null)
const isOpen = ref(false)
const compare = ref(false)
const loading = ref(false)
const error = ref(false)
const hours = Array.from({ length: 24 }, (_, hour) => hour)
const report = shallowRef<{
  date: DateValue
  currentApps: AppData[]
  previousApps: DailyLogModels[]
  current: { name: string, seconds: number[] }
  previous: { name: string, seconds: number[] }
  lastStartedHour: number
  isToday: boolean
}>()
let requestId = 0

onMounted(() => {
  selectedDate.value = today(timeZone)
  selectedDateChange(selectedDate.value)
})
onUnmounted(() => {
  requestId++
})

function selectedDateChange(date: DateValue | undefined) {
  if (date) {
    void load(date)
    isOpen.value = false
  }
}

// 大于当前日期不可选
const isDateUnavailable: CalendarRootProps['isDateUnavailable'] = (date) => {
  const now = new Date()
  return date.year > now.getFullYear() || (date.year === now.getFullYear() && date.month > now.getMonth() + 1) || (date.year === now.getFullYear() && date.month === now.getMonth() + 1 && date.day > now.getDate())
}

function hourlySeconds(records: HoursLogModels[]) {
  const totals = hours.map(() => 0)
  for (const record of records) {
    const hour = Number(record.hoursTime.slice(11, 13))
    if (Number.isInteger(hour) && hour >= 0 && hour < totals.length)
      totals[hour] += record.time
  }
  return totals
}

async function load(date: DateValue) {
  const request = ++requestId
  loading.value = true
  error.value = false
  try {
    const current = toCalendarDate(date)
    const previous = current.subtract({ days: 1 })
    const currentKey = current.toString()
    const previousKey = previous.toString()
    const [currentHours, previousHours, currentDays, previousDays] = await Promise.all([
      getUsageTimeApi.getPerHourTimeOneDay(currentKey),
      getUsageTimeApi.getPerHourTimeOneDay(previousKey),
      getUsageTimeApi.getDailyTime(`${currentKey} 00:00:00`),
      getUsageTimeApi.getDailyTime(`${previousKey} 00:00:00`),
    ])
    const apps = await useAppDetail(currentDays)
    if (request !== requestId)
      return
    const isToday = current.compare(today(timeZone)) === 0
    report.value = {
      date,
      currentApps: apps,
      previousApps: previousDays,
      current: { name: isToday ? `今天 · ${currentKey}` : currentKey, seconds: hourlySeconds(currentHours) },
      previous: { name: isToday ? `昨天 · ${previousKey}` : previousKey, seconds: hourlySeconds(previousHours) },
      lastStartedHour: isToday ? new Date().getHours() : 23,
      isToday,
    }
  }
  catch {
    if (request === requestId)
      error.value = true
  }
  finally {
    if (request === requestId)
      loading.value = false
  }
}

const comparisonLabel = computed(() => compare.value && report.value
  ? `${report.value.current.name}与${report.value.previous.name}的每小时用时对比`
  : undefined)
const dateLabel = computed(() => selectedDate.value ? df.format(selectedDate.value.toDate(timeZone)) : '')

watch([report, compare], ([data, enabled]) => {
  if (!data)
    return
  const { current, previous, lastStartedHour } = data
  const options = enabled
    ? getDayComparisonOptions(hours, { name: current.name, seconds: current.seconds.map((seconds, hour) => hour <= lastStartedHour ? seconds : null) }, previous)
    : getDayOptions(hours, current.seconds.map(seconds => Math.floor(seconds / 60)), current.seconds)
  chartTableRef.value?.initChart(options)
}, { flush: 'post' })
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        variant="outline"
        :aria-label="dateLabel ? `选择统计日期，当前为${dateLabel}` : '选择统计日期'"
        :class="cn(
          'w-[180px] justify-start text-left font-normal',
          !selectedDate && 'text-muted-foreground',
        )"
      >
        <CalendarIcon class="mr-2 h-4 w-4" />
        {{ dateLabel || '选择日期' }}
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-auto p-0">
      <Calendar
        v-model="selectedDate" initial-focus :is-date-unavailable="isDateUnavailable" locale="zh-CN"
        @update:model-value="selectedDateChange"
      />
    </PopoverContent>
  </Popover>
  <p v-if="error" class="error-message" role="alert">
    读取统计失败，请重新选择日期。
  </p>
  <ChartTable ref="chartTableRef" :current-app-info="report?.currentApps ?? []" :last-app-info="report?.previousApps ?? []" :selected-date="report?.date" :comparison-label="comparisonLabel">
    <template #trend-controls>
      <div class="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="趋势图显示方式">
        <Button size="sm" :variant="compare ? 'ghost' : 'outline'" :aria-pressed="!compare" :disabled="loading || !report" @click="compare = false">
          单日
        </Button>
        <Button size="sm" :variant="compare ? 'outline' : 'ghost'" :aria-pressed="compare" :disabled="loading || !report" @click="compare = true">
          {{ report?.isToday ? '今天 vs 昨天' : '与前一天对比' }}
        </Button>
      </div>
    </template>
  </ChartTable>
</template>
