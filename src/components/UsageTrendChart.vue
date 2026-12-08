<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import * as echarts from '@/lib/charts'
import { Time } from '@/utils/timerEvent'

const props = defineProps<{ points: readonly { label: string, time: number }[], label: string }>()
const element = ref<HTMLElement>()
let chart: echarts.ECharts | undefined
let sizeObserver: ResizeObserver | undefined
let themeObserver: MutationObserver | undefined

function draw() {
  if (!element.value)
    return
  chart ??= echarts.init(element.value)
  const styles = getComputedStyle(element.value)
  const color = (token: string, opacity = 1) => `hsla(${styles.getPropertyValue(token).trim().split(/\s+/).join(', ')}, ${opacity})`
  const { points } = props
  chart.setOption({
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      backgroundColor: color('--popover'),
      borderColor: color('--border'),
      textStyle: { color: color('--popover-foreground') },
      formatter: (items: { dataIndex: number }[]) => {
        const point = points[items[0].dataIndex]
        return `${point.label}\n${Time.toString(point.time)}`
      },
    },
    grid: { left: 12, right: 16, top: 16, bottom: 12, containLabel: true },
    xAxis: { type: 'category', data: points.map(point => point.label), axisLabel: { color: color('--muted-foreground'), hideOverlap: true }, axisLine: { lineStyle: { color: color('--border') } } },
    yAxis: { type: 'value', min: 0, minInterval: 1, axisLabel: { color: color('--muted-foreground'), formatter: (seconds: number) => Time.toString(seconds) }, splitLine: { lineStyle: { color: color('--border', 0.75) } } },
    series: [{ type: 'bar', data: points.map(point => point.time), barMaxWidth: 32, itemStyle: { color: color('--primary', 0.85), borderRadius: [3, 3, 0, 0] } }],
  }, { notMerge: true })
  chart.resize()
}

onMounted(() => {
  draw()
  sizeObserver = new ResizeObserver(() => chart?.resize())
  if (element.value)
    sizeObserver.observe(element.value)
  themeObserver = new MutationObserver(draw)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
})
watch(() => props.points, draw)
onUnmounted(() => {
  sizeObserver?.disconnect()
  themeObserver?.disconnect()
  chart?.dispose()
})
</script>

<template>
  <div ref="element" class="trend-chart" role="img" :aria-label="label" />
</template>

<style scoped>
.trend-chart { width: 100%; height: clamp(220px, 32vh, 300px); margin-top: 12px; }
</style>
