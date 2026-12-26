/**
 * The collector: fetch every enabled source, normalize the results, merge them
 * into the store, and re-arm itself for the next local morning.
 *
 * A refresh is idempotent and concurrency-safe: a second caller while one is
 * running receives the running promise instead of starting a parallel sweep.
 */
import { parseFeed } from './parse.js'
import { DEFAULT_SOURCES, GROUP_ORDER } from './feeds.js'

/** A feed that answers with something other than XML is treated as broken. */
const MAX_BODY_BYTES = 5 * 1024 * 1024
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 DSH-AINews/1.0'

/** @typedef {import('./feeds.js').SourceSpec} SourceSpec */

/**
 * Normalize the user's source list into a validated, ordered catalogue.
 * @param {unknown} configured  The patch's `sources` value.
 * @returns {SourceSpec[]}
 */
export function resolveSources(configured) {
  if (!Array.isArray(configured) || configured.length === 0) return DEFAULT_SOURCES.map(source => ({ ...source }))
  const out = []
  const seen = new Set()
  for (const entry of configured) {
    if (!entry || typeof entry !== 'object') continue
    const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : ''
    const url = typeof entry.url === 'string' && entry.url.trim() ? entry.url.trim() : ''
    if (!id || !url || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      url,
      title: typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : id,
      titleEn: typeof entry.titleEn === 'string' && entry.titleEn.trim() ? entry.titleEn.trim() : (typeof entry.title === 'string' ? entry.title.trim() : id),
      group: GROUP_ORDER.includes(entry.group) ? entry.group : 'media',
      lang: entry.lang === 'zh' || entry.lang === 'multi' ? entry.lang : 'en',
      enabled: entry.enabled !== false,
      note: typeof entry.note === 'string' ? entry.note : '',
    })
  }
  return out.length > 0 ? out : DEFAULT_SOURCES.map(source => ({ ...source }))
}

/** Milliseconds from `now` to the next local occurrence of `hour`:`minute`. */
export function msUntilNextRun(hour, minute, now = new Date()) {
  const next = new Date(now.getTime())
  next.setHours(hour, minute, 0, 0)
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1)
  return next.getTime() - now.getTime()
}

/** Fetch one feed with a timeout and a body cap. */
async function fetchFeed(source, { timeoutMs }) {
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(source.url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, */*',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    })
    const text = await response.text()
    clearTimeout(timer)
    const ms = Date.now() - started
    if (!response.ok) {
      return { ok: false, status: response.status, ms, bytes: text.length, error: `HTTP ${response.status}` }
    }
    if (text.length > MAX_BODY_BYTES) {
      return { ok: false, status: response.status, ms, bytes: text.length, error: `响应过大 (${Math.round(text.length / 1024)} KiB)` }
    }
    const parsed = parseFeed(text, source.url)
    if (parsed.items.length === 0) {
      const kind = parsed.kind === 'atom' ? 'Atom' : parsed.kind === 'json' ? 'JSON Feed' : 'RSS'
      return { ok: false, status: response.status, ms, bytes: text.length, error: `未解析到条目（响应不是有效的 ${kind}）` }
    }
    return { ok: true, status: response.status, ms, bytes: text.length, parsed }
  } catch (error) {
    clearTimeout(timer)
    const reason = error && error.name === 'AbortError' ? `超时 (${Math.round(timeoutMs / 1000)}s)` : String(error?.message ?? error)
    return { ok: false, status: 0, ms: Date.now() - started, bytes: 0, error: reason }
  }
}

/** Run `work` over `items` with a bounded number of concurrent tasks. */
async function mapPool(items, limit, work) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await work(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

/**
 * Keep a source's newest items only.
 *
 * Vendor feeds carry years of history — one of the built-in sources returns
 * over a thousand entries — and pulling all of it would evict the other
 * sources from the store. Drop anything older than `maxAgeDays`, then keep the
 * newest `perSourceLimit`.
 *
 * @param {import('./parse.js').ParsedItem[]} items
 * @param {{ perSourceLimit?: number, maxAgeDays?: number }} [limits]
 */
export function trimParsed(items, { perSourceLimit = 30, maxAgeDays = 14 } = {}) {
  const cutoff = maxAgeDays > 0 ? Date.now() - maxAgeDays * 86400000 : 0
  const kept = []
  for (const item of items) {
    if (item.publishedAt && cutoff > 0) {
      const time = new Date(item.publishedAt).getTime()
      if (Number.isFinite(time) && time < cutoff) continue
    }
    kept.push(item)
  }
  kept.sort((left, right) => {
    const a = left.publishedAt || ''
    const b = right.publishedAt || ''
    return a < b ? 1 : a > b ? -1 : 0
  })
  return kept.slice(0, Math.max(1, perSourceLimit))
}

export class Collector {
  /**
   * @param {object} options
   * @param {import('./store.js').NewsStore} options.store
   * @param {SourceSpec[]} options.sources
   * @param {(event: object) => void} [options.onChange]  Called after every refresh settles.
   * @param {number} [options.timeoutMs]
   * @param {number} [options.concurrency]
   * @param {number} [options.perSourceLimit]
   * @param {number} [options.maxAgeDays]
   */
  constructor({ store, sources, onChange, timeoutMs = 20000, concurrency = 6, perSourceLimit = 30, maxAgeDays = 14 }) {
    this.store = store
    this.sources = sources
    this.onChange = onChange
    /** @type {Promise<object> | null} */
    this.inflight = null
    this.timeoutMs = timeoutMs
    this.concurrency = concurrency
    this.perSourceLimit = perSourceLimit
    this.maxAgeDays = maxAgeDays
    this.lastOutcome = null
  }

  /** The enabled sources only. */
  enabledSources() {
    return this.sources.filter(source => source.enabled !== false)
  }

  /**
   * Fetch and merge everything. Concurrent callers share one sweep.
   * @param {string} [reason]
   */
  run(reason = 'manual') {
    if (this.inflight) return this.inflight
    this.inflight = this.sweep(reason).finally(() => { this.inflight = null })
    return this.inflight
  }

  async sweep(reason) {
    const sources = this.enabledSources()
    const fetchedAt = new Date().toISOString()
    const startedAt = Date.now()
    let added = 0
    const outcomes = await mapPool(sources, this.concurrency, async source => {
      const result = await fetchFeed(source, { timeoutMs: this.timeoutMs })
      if (result.ok) {
        const kept = trimParsed(result.parsed.items, { perSourceLimit: this.perSourceLimit, maxAgeDays: this.maxAgeDays })
        const merged = this.store.merge(source.id, kept, fetchedAt)
        added += merged
        this.store.recordSource(source.id, {
          ok: true,
          status: result.status,
          ms: result.ms,
          bytes: result.bytes,
          fetched: result.parsed.items.length,
          count: kept.length,
          added: merged,
          feedTitle: result.parsed.title,
          kind: result.parsed.kind,
          fetchedAt,
        })
      } else {
        this.store.recordSource(source.id, {
          ok: false,
          status: result.status,
          ms: result.ms,
          bytes: result.bytes,
          error: result.error,
          fetchedAt,
        })
      }
      return { id: source.id, ok: result.ok }
    })
    this.store.lastRefreshAt = fetchedAt
    const failed = outcomes.filter(outcome => !outcome.ok).length
    this.store.lastError = failed > 0 ? `${failed}/${sources.length} 个来源本次抓取失败` : ''
    this.lastOutcome = { reason, added, failed, total: sources.length, ms: Date.now() - startedAt, at: fetchedAt }
    await this.store.save()
    this.onChange?.(this.lastOutcome)
    return this.lastOutcome
  }
}
