/**
 * The plugin's own item store: an in-memory index of everything collected so
 * far, mirrored to a JSON file so the panel survives a restart.
 *
 * Persistence is best-effort. A read-only or missing directory must never stop
 * collection, so every write reports failure to the caller instead of throwing.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { hashString } from './parse.js'

/** Where the store keeps its file: the profile directory when there is one. */
export function defaultStatePath() {
  const profile = process.env.DSH_PROFILE_DIR
  const base = profile && profile.trim() ? profile : join(homedir(), '.dsh')
  return join(base, 'ai-news', 'state.json')
}

/** Build the stable id of one collected item. */
export function itemId(sourceId, item) {
  const basis = item.url || item.guid || `${item.title}\u0000${item.publishedAt}`
  return `${sourceId}:${hashString(basis)}`
}

export class NewsStore {
  /**
   * @param {object} options
   * @param {string} options.statePath  Absolute path of the JSON state file.
   * @param {number} options.maxItems   Newest items retained.
   */
  constructor({ statePath, maxItems = 800 }) {
    this.statePath = statePath
    /** @type {Map<string, any>} */
    this.items = new Map()
    /** @type {Map<string, any>} */
    this.sourceStatus = new Map()
    this.lastRefreshAt = ''
    this.lastError = ''
    this.maxItems = maxItems
    this.loaded = false
    this.dirty = false
    this.writeChain = Promise.resolve()
  }

  /** Load the previous state. Missing or unreadable state is not an error. */
  async load() {
    try {
      const raw = await readFile(this.statePath, 'utf8')
      const value = JSON.parse(raw)
      for (const item of Array.isArray(value.items) ? value.items : []) {
        if (item && typeof item.id === 'string' && typeof item.sourceId === 'string') this.items.set(item.id, item)
      }
      for (const [sourceId, status] of Object.entries(value.sourceStatus ?? {})) {
        if (status && typeof status === 'object') this.sourceStatus.set(sourceId, status)
      }
      this.lastRefreshAt = typeof value.lastRefreshAt === 'string' ? value.lastRefreshAt : ''
      this.lastError = typeof value.lastError === 'string' ? value.lastError : ''
    } catch (error) {
      // A missing file is the normal first run; anything else is recorded, not thrown.
      if (error && error.code !== 'ENOENT') this.lastError = `state load failed: ${String(error.message ?? error)}`
    }
    this.loaded = true
    this.prune()
    return this
  }

  /** Merge freshly parsed items; returns how many were new. */
  merge(sourceId, parsedItems, fetchedAt) {
    let added = 0
    for (const parsed of parsedItems) {
      if (!parsed.title && !parsed.url) continue
      const id = itemId(sourceId, parsed)
      const existing = this.items.get(id)
      if (existing) {
        // Keep the original fetch time, but refresh a missing summary or date.
        if (!existing.summary && parsed.summary) existing.summary = parsed.summary
        if (!existing.publishedAt && parsed.publishedAt) existing.publishedAt = parsed.publishedAt
        continue
      }
      this.items.set(id, {
        id,
        sourceId,
        title: parsed.title || parsed.url,
        url: parsed.url || '',
        publishedAt: parsed.publishedAt || '',
        fetchedAt,
        summary: parsed.summary || '',
        author: parsed.author || '',
        read: false,
      })
      added += 1
    }
    this.prune()
    this.dirty = true
    return added
  }

  /** Record one source's outcome for the current refresh. */
  recordSource(sourceId, status) {
    this.sourceStatus.set(sourceId, status)
    this.dirty = true
  }

  /** Mark items read; an empty list means "mark everything visible read". */
  markRead(ids) {
    const targets = Array.isArray(ids) && ids.length > 0 ? ids : [...this.items.keys()]
    let changed = 0
    for (const id of targets) {
      const item = this.items.get(id)
      if (item && !item.read) {
        item.read = true
        changed += 1
      }
    }
    if (changed > 0) this.dirty = true
    return changed
  }

  /** Drop the oldest items beyond the retention cap. */
  prune() {
    if (this.items.size <= this.maxItems) return
    const ordered = [...this.items.values()].sort((a, b) => {
      const left = a.publishedAt || a.fetchedAt || ''
      const right = b.publishedAt || b.fetchedAt || ''
      return left < right ? 1 : left > right ? -1 : 0
    })
    for (const item of ordered.slice(this.maxItems)) this.items.delete(item.id)
  }

  /** Query items for the panel. */
  query({ source = '', group = '', q = '', unreadOnly = false, limit = 200, sourceGroups = {} } = {}) {
    const needle = q.trim().toLowerCase()
    const matched = []
    for (const item of this.items.values()) {
      if (unreadOnly && item.read) continue
      if (source && item.sourceId !== source) continue
      if (group && sourceGroups[item.sourceId] !== group) continue
      if (needle) {
        const haystack = `${item.title} ${item.summary} ${item.author}`.toLowerCase()
        if (!haystack.includes(needle)) continue
      }
      matched.push(item)
    }
    matched.sort((a, b) => {
      const left = a.publishedAt || a.fetchedAt || ''
      const right = b.publishedAt || b.fetchedAt || ''
      return left < right ? 1 : left > right ? -1 : 0
    })
    return matched.slice(0, Math.max(1, limit))
  }

  /** Counts the panel header and the sidebar badge need. */
  stats(sourceGroups = {}) {
    let unread = 0
    let today = 0
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    const startMs = startOfToday.getTime()
    for (const item of this.items.values()) {
      if (!item.read) unread += 1
      const stamp = item.publishedAt || item.fetchedAt
      if (stamp && new Date(stamp).getTime() >= startMs) today += 1
    }
    const perSource = {}
    for (const item of this.items.values()) {
      perSource[item.sourceId] = (perSource[item.sourceId] ?? 0) + 1
    }
    return {
      total: this.items.size,
      unread,
      today,
      sources: Object.keys(sourceGroups).length,
      perSource,
    }
  }

  /** A plain snapshot for the HTTP layer. */
  snapshot(extra = {}) {
    return {
      lastRefreshAt: this.lastRefreshAt,
      lastError: this.lastError,
      refreshing: Boolean(extra.refreshing),
      nextRefreshAt: extra.nextRefreshAt ?? '',
      sourceStatus: [...this.sourceStatus.entries()].map(([id, status]) => ({ id, ...status })),
      ...extra,
    }
  }

  /** Persist the current state; never rejects. */
  save() {
    if (!this.dirty && this.savedOnce) return this.writeChain
    const payload = {
      version: 1,
      savedAt: new Date().toISOString(),
      lastRefreshAt: this.lastRefreshAt,
      lastError: this.lastError,
      items: [...this.items.values()],
      sourceStatus: Object.fromEntries(this.sourceStatus),
    }
    const text = JSON.stringify(payload)
    const target = this.statePath
    this.writeChain = this.writeChain.then(async () => {
      try {
        await mkdir(dirname(target), { recursive: true })
        const temporary = `${target}.${process.pid}.tmp`
        await writeFile(temporary, text, 'utf8')
        await rename(temporary, target)
        this.dirty = false
        this.savedOnce = true
      } catch (error) {
        this.lastError = `state save failed: ${String(error.message ?? error)}`
      }
    })
    return this.writeChain
  }
}