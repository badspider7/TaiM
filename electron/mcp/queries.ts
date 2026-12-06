import type Database from 'better-sqlite3'
import { localTime } from '../utils/usage'

const dayMilliseconds = 86_400_000

export class QueryError extends Error {}

export function localDate() {
  return localTime(new Date()).slice(0, 10)
}

function dayNumber(date: string) {
  const timestamp = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date)
    throw new QueryError('Use a valid calendar date in YYYY-MM-DD format.')
  return timestamp / dayMilliseconds
}

export function dateRange(startDate: string, endDate: string) {
  const start = dayNumber(startDate)
  const end = dayNumber(endDate)
  const days = end - start + 1
  if (days < 1 || days > 366)
    throw new QueryError('A range must be ordered and cover 1 to 366 calendar days.')
  return { startDate, endDate, days, from: `${startDate} 00:00:00`, through: `${endDate} 23:59:59` }
}

export function precedingRange(range: ReturnType<typeof dateRange>) {
  const start = dayNumber(range.startDate)
  const format = (day: number) => new Date(day * dayMilliseconds).toISOString().slice(0, 10)
  return dateRange(format(start - range.days), format(start - 1))
}

export function usageQueries(db: Database.Database) {
  const dailyUsage = `
    FROM DailyLogModels d
    JOIN AppModels a ON a.id = d.appModelId
    WHERE d.dayTime BETWEEN @startDate AND @through AND d.time > 0`
  const hasTable = (table: string) => Boolean(db.prepare('SELECT 1 FROM sqlite_master WHERE type = \'table\' AND name = ?').get(table))

  function appSeconds(range: ReturnType<typeof dateRange>) {
    return db.prepare<object, { seconds: number }>(`SELECT COALESCE(SUM(d.time), 0) AS seconds ${dailyUsage}`).get(range)!.seconds
  }

  return {
    appSeconds,
    apps(range: ReturnType<typeof dateRange>, limit: number) {
      return db.prepare(`
        SELECT a.id AS appId, COALESCE(NULLIF(TRIM(a.alias), ''), a.name) AS name, SUM(d.time) AS seconds
        ${dailyUsage}
        GROUP BY a.id ORDER BY seconds DESC, a.id LIMIT @limit
      `).all({ ...range, limit })
    },
    categories(range: ReturnType<typeof dateRange>, limit: number) {
      if (!hasTable('Categories')) {
        const seconds = appSeconds(range)
        return seconds ? [{ categoryId: null, name: null, seconds }] : []
      }
      return db.prepare(`
        SELECT c.id AS categoryId, c.name, SUM(d.time) AS seconds
        FROM DailyLogModels d
        JOIN AppModels a ON a.id = d.appModelId
        LEFT JOIN Categories c ON c.id = a.categoryId
        WHERE d.dayTime BETWEEN @startDate AND @through AND d.time > 0
        GROUP BY c.id ORDER BY seconds DESC, c.id LIMIT @limit
      `).all({ ...range, limit })
    },
    websites(range: ReturnType<typeof dateRange>, limit: number) {
      if (!hasTable('WebsiteHours'))
        return { websiteSeconds: 0, websites: [] }
      const websiteUsage = 'FROM WebsiteHours WHERE hoursTime BETWEEN @from AND @through AND time > 0'
      const websiteSeconds = db.prepare<object, { seconds: number }>(`
        SELECT COALESCE(SUM(time), 0) AS seconds ${websiteUsage}
      `).get(range)!.seconds
      const websites = db.prepare(`
        SELECT domain, SUM(time) AS seconds ${websiteUsage}
        GROUP BY domain ORDER BY seconds DESC, domain LIMIT @limit
      `).all({ ...range, limit })
      return { websiteSeconds, websites }
    },
    hours(range: ReturnType<typeof dateRange>) {
      const rows = db.prepare<object, { hour: number, seconds: number }>(`
        SELECT CAST(substr(h.hoursTime, 12, 2) AS INTEGER) AS hour, SUM(h.time) AS seconds
        FROM HoursLogModels h JOIN AppModels a ON a.id = h.appModelId
        WHERE h.hoursTime BETWEEN @from AND @through AND h.time > 0
        GROUP BY hour
      `).all(range)
      const byHour = new Map(rows.map(row => [row.hour, row.seconds]))
      return Array.from({ length: 24 }, (_, hour) => ({ hour, seconds: byHour.get(hour) ?? 0 }))
    },
  }
}
