/**
 * Host-side tests: the feed reader, the store, per-source trimming, config
 * normalization, and one live sweep against a few real sources.
 *
 * Run with `node --test test/`. The live sweep needs the network.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { decodeEntities, hashString, parseFeed, toIsoDate, toText } from '../lib/parse.js'
import { Collector, msUntilNextRun, resolveSources, trimParsed } from '../lib/collector.js'
import { NewsStore, defaultStatePath, itemId } from '../lib/store.js'
import { isSameOrigin } from '../lib/server.js'
import { normalizeConfig } from '../index.js'
import { DEFAULT_SOURCES, GROUP_ORDER } from '../lib/feeds.js'

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title><![CDATA[Example Feed & More]]></title>
  <item>
    <title>First &amp; Foremost</title>
    <link>https://example.com/a</link>
    <guid>guid-a</guid>
    <pubDate>Tue, 23 Dec 2025 08:12:00 GMT</pubDate>
    <dc:creator>Ada</dc:creator>
    <description><![CDATA[<p>Hello <b>world</b> &amp; friends</p>]]></description>
  </item>
  <item>
    <title>Second</title>
    <link>/relative/b</link>
    <pubDate>not a date</pubDate>
    <description>Plain text</description>
  </item>
</channel>
</rss>`

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Example</title>
  <entry>
    <title>Atom One</title>
    <link rel="alternate" href="https://example.org/one"/>
    <id>tag:example.org,2025:1</id>
    <updated>2025-12-24T10:00:00Z</updated>
    <summary type="html">&lt;p&gt;Summary &amp;amp; more&lt;/p&gt;</summary>
    <author><name>Grace</name></author>
  </entry>
</feed>`

const JSON_FEED = JSON.stringify({
  version: 'https://jsonfeed.org/version/1.1',
  title: 'JSON Example',
  items: [{ id: '1', title: 'JSON One', url: 'https://example.net/1', date_published: '2025-12-25T01:02:03Z', summary: 'sum' }],
})

test('the reader parses RSS, Atom, and JSON Feed', () => {
  const rss = parseFeed(RSS, 'https://example.com/feed.xml')
  assert.equal(rss.kind, 'rss')
  assert.equal(rss.title, 'Example Feed & More')
  assert.equal(rss.items.length, 2)
  assert.equal(rss.items[0].title, 'First & Foremost')
  assert.equal(rss.items[0].summary, 'Hello world & friends')
  assert.equal(rss.items[0].author, 'Ada')
  assert.equal(rss.items[0].publishedAt, '2025-12-23T08:12:00.000Z')
  assert.equal(rss.items[1].url, 'https://example.com/relative/b', 'a relative link resolves against the feed URL')
  assert.equal(rss.items[1].publishedAt, '', 'an unparseable date becomes empty rather than Invalid Date')

  const atom = parseFeed(ATOM, 'https://example.org/feed')
  assert.equal(atom.kind, 'atom')
  assert.equal(atom.title, 'Atom Example')
  assert.equal(atom.items[0].title, 'Atom One')
  assert.equal(atom.items[0].url, 'https://example.org/one')
  assert.equal(atom.items[0].summary, 'Summary & more', 'escaped HTML in an Atom summary is decoded twice')
  assert.equal(atom.items[0].author, 'Grace')

  const json = parseFeed(JSON_FEED, 'https://example.net/feed.json')
  assert.equal(json.kind, 'json')
  assert.equal(json.items[0].title, 'JSON One')
})

test('the reader returns an empty list for input it cannot read', () => {
  assert.equal(parseFeed('<!doctype html><html><body>hi</body></html>', 'https://x.test').items.length, 0)
  assert.equal(parseFeed('', 'https://x.test').items.length, 0)
  assert.equal(parseFeed('{"not":"a feed"}', 'https://x.test').items.length, 0)
})

test('text helpers decode entities, strip tags, and truncate', () => {
  assert.equal(decodeEntities('a&#65;b&#x42;'), 'aAbB')
  assert.equal(decodeEntities('&unknown;'), '&unknown;', 'an unknown entity is left alone')
  assert.equal(toText('x'.repeat(100), 20).length, 20)
  assert.equal(toText('  a   b  '), 'a b')
  assert.equal(toIsoDate('soon'), '')
  assert.equal(hashString('abc'), hashString('abc'))
  assert.notEqual(hashString('abc'), hashString('abd'))
})

test('per-source trimming drops stale items and keeps the newest', () => {
  const older = new Date(Date.now() - 40 * 86400000).toISOString()
  const newer = new Date(Date.now() - 86400000).toISOString()
  const trimmed = trimParsed([
    { title: 'ancient', url: 'https://x/1', publishedAt: older },
    { title: 'recent', url: 'https://x/2', publishedAt: newer },
    { title: 'undated', url: 'https://x/3', publishedAt: '' },
  ], { perSourceLimit: 10, maxAgeDays: 14 })
  assert.deepEqual(trimmed.map(item => item.title), ['recent', 'undated'], 'stale drops, undated survives, newest first')

  const capped = trimParsed(
    Array.from({ length: 100 }, (_, index) => ({
      title: `t${index}`,
      url: `https://x/${index}`,
      publishedAt: new Date(Date.now() - index * 60000).toISOString(),
    })),
    { perSourceLimit: 5, maxAgeDays: 0 },
  )
  assert.equal(capped.length, 5)
  assert.equal(capped[0].title, 't0')
})

test('the built-in catalogue is well formed', () => {
  assert.ok(DEFAULT_SOURCES.length >= 20)
  assert.equal(new Set(DEFAULT_SOURCES.map(source => source.id)).size, DEFAULT_SOURCES.length, 'ids are unique')
  for (const source of DEFAULT_SOURCES) {
    assert.match(source.url, /^https:\/\//, `${source.id} uses https`)
    assert.ok(GROUP_ORDER.includes(source.group), `${source.id} has a known group`)
    assert.ok(source.title && source.titleEn && source.note, `${source.id} is fully described`)
  }
})

test('source resolution dedupes, validates, and falls back', () => {
  assert.equal(resolveSources(undefined).length, DEFAULT_SOURCES.length)
  assert.equal(resolveSources([]).length, DEFAULT_SOURCES.length, 'an empty list keeps the catalogue')
  const custom = resolveSources([
    { id: 'x', url: 'https://x.test/rss', title: 'X' },
    { id: 'x', url: 'https://y.test/rss' },
    { id: '', url: 'https://z.test/rss' },
  ])
  assert.equal(custom.length, 1)
  assert.equal(custom[0].group, 'media', 'an unknown group falls back to media')
  assert.equal(custom[0].enabled, true)
})

test('the next run is computed for local time', () => {
  const past = msUntilNextRun(8, 0, new Date('2025-12-25T09:00:00'))
  assert.ok(past >= 23 * 3600 * 1000 && past <= 24 * 3600 * 1000, 'a time already past waits for tomorrow')
  assert.equal(msUntilNextRun(8, 0, new Date('2025-12-25T07:00:00')), 3600 * 1000)
})

test('config normalization clamps and ignores unknown keys', () => {
  const defaults = normalizeConfig(undefined)
  assert.equal(defaults.dailyHour, 8)
  assert.equal(defaults.autoRefresh, true)
  assert.equal(defaults.sources.length, DEFAULT_SOURCES.length)

  const clamped = normalizeConfig({ dailyHour: 99, dailyMinute: -5, concurrency: 0, maxItems: 10, bogus: 1 })
  assert.equal(clamped.dailyHour, 23)
  assert.equal(clamped.dailyMinute, 0)
  assert.equal(clamped.concurrency, 1)
  assert.equal(clamped.maxItems, 50, 'the retention floor applies')
  assert.equal('bogus' in clamped, false)
  assert.equal(normalizeConfig({ autoRefresh: false }).autoRefresh, false)
})

test('the store merges, queries, marks read, and round-trips', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-ai-news-'))
  const statePath = join(directory, 'nested', 'state.json')
  try {
    const store = new NewsStore({ statePath, maxItems: 50 })
    await store.load()
    assert.equal(store.items.size, 0)

    const fetchedAt = new Date().toISOString()
    const rss = parseFeed(RSS, 'https://example.com/feed.xml')
    assert.equal(store.merge('hn-frontpage', rss.items, fetchedAt), 2)
    assert.equal(store.merge('hn-frontpage', rss.items, fetchedAt), 0, 'a second sweep adds nothing')

    const firstId = itemId('hn-frontpage', rss.items[0])
    assert.ok(firstId.startsWith('hn-frontpage:'))
    assert.equal(store.query({ source: 'hn-frontpage' }).length, 2)
    assert.equal(store.query({ q: 'foremost' }).length, 1)
    assert.equal(store.query({ q: 'zzzzz' }).length, 0)
    assert.equal(store.query({ group: 'nope', sourceGroups: { 'hn-frontpage': 'aggregator' } }).length, 0)
    assert.equal(store.query({ group: 'aggregator', sourceGroups: { 'hn-frontpage': 'aggregator' } }).length, 2)

    store.recordSource('hn-frontpage', { ok: true, status: 200, ms: 12, count: 2, added: 2, fetchedAt })
    store.lastRefreshAt = fetchedAt
    assert.equal(store.stats({ 'hn-frontpage': 'aggregator' }).unread, 2)

    assert.equal(store.markRead([firstId]), 1)
    assert.equal(store.markRead([firstId]), 0, 'marking an already-read item changes nothing')
    assert.equal(store.query({ unreadOnly: true }).length, 1)
    assert.equal(store.markRead([]), 1, 'an empty id list marks everything')

    await store.save()
    const persisted = JSON.parse(await readFile(statePath, 'utf8'))
    assert.equal(persisted.items.length, 2)
    assert.equal(persisted.sourceStatus['hn-frontpage'].ok, true)

    const reloaded = new NewsStore({ statePath, maxItems: 50 })
    await reloaded.load()
    assert.equal(reloaded.items.size, 2)
    assert.equal(reloaded.lastRefreshAt, fetchedAt)
    assert.ok([...reloaded.items.values()].every(item => item.read))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('retention keeps the newest items', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-ai-news-'))
  try {
    const store = new NewsStore({ statePath: join(directory, 'cap.json'), maxItems: 3 })
    await store.load()
    store.merge('s', [
      { title: 'a', url: 'https://x/1', publishedAt: '2025-12-01T00:00:00Z' },
      { title: 'b', url: 'https://x/2', publishedAt: '2025-12-02T00:00:00Z' },
      { title: 'c', url: 'https://x/3', publishedAt: '2025-12-03T00:00:00Z' },
      { title: 'd', url: 'https://x/4', publishedAt: '2025-12-04T00:00:00Z' },
    ], new Date().toISOString())
    assert.equal(store.items.size, 3)
    assert.equal(store.query({})[0].title, 'd')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('the state path lands in the profile directory', () => {
  const previous = process.env.DSH_PROFILE_DIR
  try {
    process.env.DSH_PROFILE_DIR = 'C:\\profile'
    assert.equal(defaultStatePath(), join('C:\\profile', 'ai-news', 'state.json'))
    delete process.env.DSH_PROFILE_DIR
    assert.ok(defaultStatePath().endsWith(join('ai-news', 'state.json')))
  } finally {
    if (previous === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previous
  }
})

test('the origin check rejects cross-site requests', () => {
  const base = { headers: { host: '127.0.0.1:5744' }, socket: { remoteAddress: '127.0.0.1' } }
  assert.equal(isSameOrigin({ ...base, headers: { host: '127.0.0.1:5744', origin: 'http://127.0.0.1:5744' } }), true)
  assert.equal(isSameOrigin({ ...base, headers: { host: '127.0.0.1:5744', origin: 'http://evil.test' } }), false)
  assert.equal(isSameOrigin({ ...base, headers: { host: '127.0.0.1:5744', 'sec-fetch-site': 'cross-site' } }), false)
  assert.equal(isSameOrigin({ ...base, headers: { host: '127.0.0.1:5744' } }), true, 'a loopback caller without Origin is local')
  assert.equal(isSameOrigin({ ...base, socket: { remoteAddress: '10.0.0.5' } }), false, 'a remote caller without Origin is refused')
})

test('a live sweep collects from real sources', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-ai-news-'))
  try {
    const store = new NewsStore({ statePath: join(directory, 'live.json'), maxItems: 200 })
    await store.load()
    const sources = resolveSources(undefined).filter(source => ['hn-ai', 'techcrunch-ai', 'arxiv-cs-ai', 'ifanr', 'openai-news', 'wired-ai'].includes(source.id))
    const collector = new Collector({ store, sources, timeoutMs: 25000, concurrency: 6 })
    const outcome = await collector.run('test')
    t.diagnostic(`sweep: ${JSON.stringify(outcome)}`)
    for (const [id, status] of store.sourceStatus) {
      t.diagnostic(`  ${id}: ${status.ok ? `ok ${status.count}/${status.fetched} in ${status.ms}ms` : `failed: ${status.error}`}`)
    }
    assert.ok(outcome.total === sources.length)
    assert.ok(store.items.size > 0, 'at least one source produced items')
    assert.ok(store.sourceStatus.size === sources.length, 'every source recorded an outcome')
    for (const item of store.items.values()) {
      assert.ok(item.title, 'an item has a title')
      assert.ok(item.url || item.guid === undefined, 'an item has a link')
    }
    const ordered = store.query({ limit: 20 })
    for (let index = 1; index < ordered.length; index += 1) {
      const left = ordered[index - 1].publishedAt || ordered[index - 1].fetchedAt
      const right = ordered[index].publishedAt || ordered[index].fetchedAt
      assert.ok(left >= right, 'items are newest first')
    }
    const [a, b] = await Promise.all([collector.run('a'), collector.run('b')])
    assert.equal(a, b, 'concurrent callers share one sweep')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})