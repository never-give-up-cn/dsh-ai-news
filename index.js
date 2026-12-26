/**
 * AI 资讯 / AI News — Host half.
 *
 * Collects AI news from a catalogue of RSS/Atom feeds once a day (plus an
 * on-demand sweep from the panel), keeps the newest items in a small JSON
 * store, and serves them to the sidebar panel over `/ai-news/api/`.
 *
 * Everything here is plain Node: no plugin SDK import, no build step, so the
 * bundle installs from any directory.
 */
import { Collector, msUntilNextRun, resolveSources } from './lib/collector.js'
import { NewsStore, defaultStatePath } from './lib/store.js'
import { registerApi } from './lib/server.js'

/** The bundle's own route prefix; the Client calls it with a relative fetch. */
export const API_PREFIX = '/ai-news/api'

/** @type {Record<string, { value: unknown, description: string }>} */
const DEFAULTS = {
  autoRefresh: { value: true, description: '每天定时抓取一次。' },
  dailyHour: { value: 8, description: '每天几点抓取（0-23，本地时间）。' },
  dailyMinute: { value: 0, description: '每天几分抓取（0-59）。' },
  staleHours: { value: 6, description: '启动时若距上次抓取超过这么久就立即补一次；0 表示总是补。' },
  maxItems: { value: 2000, description: '最多保留多少条资讯。' },
  perSourceLimit: { value: 30, description: '每个来源每次最多收多少条（按时间取最新）。' },
  maxAgeDays: { value: 14, description: '丢弃发布时间超过多少天的条目；0 表示不丢弃。' },
  timeoutMs: { value: 20000, description: '单个来源的抓取超时（毫秒）。' },
  concurrency: { value: 6, description: '同时抓取的来源数量。' },
  statePath: { value: '', description: '状态文件路径；留空使用 <profile>/ai-news/state.json。' },
  sources: { value: null, description: '自定义来源数组；留空使用内置目录。' },
}

/** Apply the defaults, clamp ranges, and ignore unknown keys. */
export function normalizeConfig(config) {
  const raw = config && typeof config === 'object' ? config : {}
  const read = key => (raw[key] === undefined || raw[key] === null ? DEFAULTS[key].value : raw[key])
  const clampInt = (value, min, max, fallback) => {
    const number = Number(value)
    if (!Number.isFinite(number)) return fallback
    return Math.min(max, Math.max(min, Math.round(number)))
  }
  return {
    autoRefresh: read('autoRefresh') !== false,
    dailyHour: clampInt(read('dailyHour'), 0, 23, 8),
    dailyMinute: clampInt(read('dailyMinute'), 0, 59, 0),
    staleHours: clampInt(read('staleHours'), 0, 24 * 30, 6),
    maxItems: clampInt(read('maxItems'), 50, 10000, 2000),
    perSourceLimit: clampInt(read('perSourceLimit'), 1, 500, 30),
    maxAgeDays: clampInt(read('maxAgeDays'), 0, 3650, 14),
    timeoutMs: clampInt(read('timeoutMs'), 3000, 120000, 20000),
    concurrency: clampInt(read('concurrency'), 1, 12, 6),
    statePath: typeof read('statePath') === 'string' && read('statePath').trim() ? read('statePath').trim() : defaultStatePath(),
    sources: resolveSources(read('sources')),
  }
}

/**
 * Mount the collector and its API.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} [config]
 */
export function apply(ctx, config) {
  const settings = normalizeConfig(config)
  const store = new NewsStore({ statePath: settings.statePath, maxItems: settings.maxItems })
  const collector = new Collector({
    store,
    sources: settings.sources,
    timeoutMs: settings.timeoutMs,
    concurrency: settings.concurrency,
    perSourceLimit: settings.perSourceLimit,
    maxAgeDays: settings.maxAgeDays,
  })

  ctx.logger.info(`ai-news: ${settings.sources.filter(source => source.enabled !== false).length} sources, daily at ${String(settings.dailyHour).padStart(2, '0')}:${String(settings.dailyMinute).padStart(2, '0')}`)

  // The store loads before anything can read it; a failure is recorded, not thrown.
  const ready = store.load().catch(error => {
    ctx.logger.warn(`ai-news: state load failed: ${String(error?.message ?? error)}`)
    return store
  })

  let disposed = false
  let dailyTimer = null
  let startupTimer = null
  let nextRefreshAt = ''

  const scheduleNext = () => {
    if (disposed || !settings.autoRefresh) {
      nextRefreshAt = ''
      return
    }
    const delay = msUntilNextRun(settings.dailyHour, settings.dailyMinute)
    nextRefreshAt = new Date(Date.now() + delay).toISOString()
    dailyTimer = setTimeout(() => {
      dailyTimer = null
      void collector.run('daily').catch(error => {
        ctx.logger.warn(`ai-news: daily refresh failed: ${String(error?.message ?? error)}`)
      })
      scheduleNext()
    }, delay)
  }

  const stale = () => {
    if (!settings.autoRefresh) return false
    if (!store.lastRefreshAt) return true
    const last = new Date(store.lastRefreshAt).getTime()
    if (!Number.isFinite(last)) return true
    return Date.now() - last >= settings.staleHours * 3600 * 1000
  }

  ctx.effect(() => {
    void ready.then(() => {
      if (disposed) return
      scheduleNext()
      if (stale()) {
        // Let the Web server finish binding before the first sweep.
        startupTimer = setTimeout(() => {
          startupTimer = null
          if (disposed) return
          void collector.run('startup').catch(error => {
            ctx.logger.warn(`ai-news: startup refresh failed: ${String(error?.message ?? error)}`)
          })
        }, 2000)
      }
      ctx.logger.info(`ai-news: ${store.items.size} items kept, next sweep ${nextRefreshAt || 'disabled'}`)
    })
  })

  // The route belongs to this plugin's context: unloading removes it.
  ctx.effect(() => registerApi(ctx, {
    store,
    sources: settings.sources,
    collector,
    nextRefreshAt: () => nextRefreshAt,
  }))

  // Stop the daily timer and flush the store on the way out.
  ctx.effect(() => () => {
    disposed = true
    if (dailyTimer) {
      clearTimeout(dailyTimer)
      dailyTimer = null
    }
    if (startupTimer) {
      clearTimeout(startupTimer)
      startupTimer = null
    }
    return store.save()
  })
}
