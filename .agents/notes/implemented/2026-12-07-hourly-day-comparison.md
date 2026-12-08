# 按天统计用折线对比相邻日期

Status: implemented

## 问题

统计页的单日趋势只有一组柱形。摘要里的总量变化无法回答今天在哪个小时比昨天用得多。

## 决定

「统计 → 按天」默认显示单日柱形图，可从趋势标题旁切换到双折线。比较按本地日历与本地 24 个小时对齐，当前选中日期与前一天各一条线。今天尚未到达的小时留空，已开始的小时按已有秒数绘制。提示框同时显示两天对应时段的时长。已存在的时段明细入口继续查询日历选中的日期。

## 考虑过的替代方案

- 对比固定的今天和昨天。切换到历史日时，趋势和日期选择器会指向不同日期。
- 用分组柱形显示两天。可以比较单个小时，但 24 组柱形使相邻时段的变化较难跟踪。
- 将未来时段补成零值。尚未到达的小时和已经过去但无记录的小时需要区别。

## 影响与代价

按天查询额外读取前一天的已有小时记录，用于模式切换。今天的当前小时只反映已记录的时长。对比复用[统计图表的主题与时段选择](2026-11-19-statistics-chart-drilldown.md)。摘要差值继续使用[整日比较口径](2026-11-19-readable-usage-metrics.md)。

## 涉及文件

- [DayCalendar.vue](../../../src/pages/statistic/components/DayCalendar.vue) 管理日历日期、异步请求和显示方式。
- [chartOptions.ts](../../../src/pages/statistic/components/chartOptions.ts)、[charts.ts](../../../src/lib/charts.ts) 和 [ChartTable.vue](../../../src/components/ChartTable.vue) 绘制双折线、图例和读数，复用时段明细。
- [integration.mjs](../../../tests/integration.mjs) 覆盖比较读数和显示方式切换，[README](../../../README.md) 提供入口说明。

## 验证与限制

`pnpm lint`、`pnpm build` 和 `pnpm test` 通过。Electron 回归验证两天的同小时读数、未来时段、历史日期、浅色和深色配色、时段详情以及切回单日图。时段明细夹具固定查询零点，验证它会合计该小时的已有测试记录和本用例新增记录。构建报告 ECharts 图表块约 518 kB，超过 Vite 的 500 kB 提示阈值。

## 提交追踪

实现提交为 `2777161c2c91aac492d2c565079dba687881e879`，基准 `HEAD` 为 `1219e39520518fe7de9b59bd8a7fc5dff0f0c8ab`。
