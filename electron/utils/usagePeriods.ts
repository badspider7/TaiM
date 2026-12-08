const day = 86_400_000
const periodWidths = { 小时: 13, 天: 10, 月: 7 } as const

export function usagePeriod(start: string, end: string) {
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / day + 1
  const unit = days === 1 ? '小时' : days <= 31 ? '天' : '月'
  return { unit, keyLength: periodWidths[unit] }
}

export function usagePoints(start: string, end: string, totals: ReadonlyMap<string, number>) {
  const { unit, keyLength } = usagePeriod(start, end)
  if (unit === '小时') {
    return Array.from({ length: 24 }, (_, hour) => {
      const label = String(hour).padStart(2, '0')
      return { label: `${label}:00`, time: totals.get(`${start} ${label}`) ?? 0 }
    })
  }
  const date = new Date(`${start}T00:00:00Z`)
  const through = Date.parse(`${end}T00:00:00Z`)
  if (unit === '月')
    date.setUTCDate(1)
  const points: { label: string, time: number }[] = []
  while (date.getTime() <= through) {
    const label = date.toISOString().slice(0, keyLength)
    points.push({ label, time: totals.get(label) ?? 0 })
    if (unit === '天')
      date.setUTCDate(date.getUTCDate() + 1)
    else
      date.setUTCMonth(date.getUTCMonth() + 1)
  }
  return points
}
