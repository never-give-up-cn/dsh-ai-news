/**
 * The Host's HTTP face: a small JSON API under `/ai-news/api/` that the
 * sidebar panel reads and drives. The panel is served by the same Web server,
 * so the client calls it with a relative `fetch` and no CORS.
 *
 * The route only answers same-origin requests. A browser marks a cross-site
 * request with `Sec-Fetch-Site: cross-site`, and a same-origin POST also
 * carries a matching `Origin`; a caller that sends neither is accepted only
 * from a loopback address. Together these keep the panel local without
 * depending on the server's own origin policy for anonymous routes.
 */
import { GROUP_LABELS, GROUP_ORDER } from './feeds.js'
import { buildReader, decideEmbed, renderReaderError } from './reader.js'

const MAX_REQUEST_BYTES = 64 * 1024

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function sendHtml(res, status, html) {
  const body = Buffer.from(html, 'utf8')
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    // The reader document is inert by construction (the sanitizer leaves no
    // script); this is defence in depth, and the frame is also opaque.
    'content-security-policy': "default-src 'none'; img-src http: https: data:; media-src http: https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  })
  res.end(body)
}

/** True when the request comes from this Web server's own page. */
export function isSameOrigin(req) {
  // A browser never sets this on a same-origin request, so a cross-site page
  // cannot read the collected news through a plain GET.
  const fetchSite = req.headers['sec-fetch-site']
  if (fetchSite === 'cross-site') return false
  const origin = req.headers.origin
  const host = req.headers.host
  if (typeof origin === 'string' && origin) {
    if (!host) return false
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  const address = req.socket?.remoteAddress
  if (!address) return true
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_REQUEST_BYTES) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return value && typeof value === 'object' ? value : {}
  } catch {
    throw new Error('请求体不是有效的 JSON')
  }
}

/**
 * Build the state payload the panel renders.
 * @param {object} options
 */
function buildState({ store, sources, collector, nextRefreshAt, query }) {
  const sourceGroups = {}
  for (const source of sources) sourceGroups[source.id] = source.group
  const statusById = new Map(store.sourceStatus instanceof Map ? store.sourceStatus : [])
  const items = store.query({ ...query, sourceGroups })
  const stats = store.stats(sourceGroups)
  return {
    ok: true,
    now: new Date().toISOString(),
    lastRefreshAt: store.lastRefreshAt,
    nextRefreshAt: typeof nextRefreshAt === 'function' ? nextRefreshAt() : (nextRefreshAt ?? ''),
    refreshing: Boolean(collector.inflight),
    stats,
    groups: GROUP_ORDER.map(id => ({ id, ...GROUP_LABELS[id] })),
    sources: sources.map(source => {
      const status = statusById.get(source.id)
      return {
        id: source.id,
        title: source.title,
        titleEn: source.titleEn,
        url: source.url,
        group: source.group,
        lang: source.lang,
        enabled: source.enabled !== false,
        note: source.note ?? '',
        count: stats.perSource[source.id] ?? 0,
        status: status ?? null,
      }
    }),
    items,
  }
}

/**
 * Register the `/ai-news/api/` routes.
 * @returns {() => void} disposer
 */
export function registerApi(ctx, { store, sources, collector, nextRefreshAt }) {
  const webServer = ctx.get('webServer')
  if (!webServer) {
    ctx.logger.warn('ai-news: the webServer service is absent; the sidebar panel cannot load data')
    return () => {}
  }
  const handler = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname.replace(/^\/ai-news\/api\/?/, '')
    const method = (req.method ?? 'GET').toUpperCase()

    if (!isSameOrigin(req)) {
      sendJson(res, 403, { ok: false, error: '只接受来自本页面（同源）的请求' })
      return
    }

    try {
      if (path === 'health' && method === 'GET') {
        sendJson(res, 200, { ok: true, service: 'ai-news', items: store.items.size })
        return
      }

      if (path === 'state' && method === 'GET') {
        const query = {
          source: url.searchParams.get('source') ?? '',
          group: url.searchParams.get('group') ?? '',
          q: url.searchParams.get('q') ?? '',
          unreadOnly: url.searchParams.get('unread') === '1',
          limit: Number.parseInt(url.searchParams.get('limit') ?? '200', 10) || 200,
        }
        sendJson(res, 200, buildState({ store, sources, collector, nextRefreshAt, query }))
        return
      }

      if (path === 'sources' && method === 'GET') {
        const state = buildState({ store, sources, collector, nextRefreshAt, query: { limit: 1 } })
        sendJson(res, 200, { ok: true, groups: state.groups, sources: state.sources })
        return
      }

      if (path === 'refresh' && method === 'POST') {
        const outcome = await collector.run('manual')
        const state = buildState({ store, sources, collector, nextRefreshAt, query: { limit: 200 } })
        sendJson(res, 200, { ...state, outcome })
        return
      }

      if (path === 'read' && method === 'POST') {
        const body = await readBody(req)
        const changed = store.markRead(Array.isArray(body.ids) ? body.ids.filter(id => typeof id === 'string') : [])
        await store.save()
        const state = buildState({ store, sources, collector, nextRefreshAt, query: { limit: 200 } })
        sendJson(res, 200, { ...state, changed })
        return
      }

      // How one article should be shown: the live page when the site allows
      // framing, otherwise a reader document served from our own origin.
      if (path === 'embed' && method === 'GET') {
        const target = url.searchParams.get('url') ?? ''
        const origin = `http://${req.headers.host ?? '127.0.0.1'}`
        sendJson(res, 200, await decideEmbed(target, origin))
        return
      }

      if (path === 'reader' && method === 'GET') {
        const target = url.searchParams.get('url') ?? ''
        const sourceId = url.searchParams.get('source') ?? ''
        const reason = url.searchParams.get('reason') ?? ''
        const source = sources.find(row => row.id === sourceId)
        const result = await buildReader(target, {
          source: source ? (source.title || source.id) : '',
          reason,
        })
        if (!result.ok) {
          sendHtml(res, 200, renderReaderError(result.error))
          return
        }
        sendHtml(res, 200, result.html)
        return
      }

      sendJson(res, 404, { ok: false, error: `未知操作 ${method} ${path}` })
    } catch (error) {
      sendJson(res, 400, { ok: false, error: String(error?.message ?? error) })
    }
  }

  // `auth: 'anonymous'`: the page is served by this same Web server and calls
  // the API with a relative fetch, so the server's own origin check plus the
  // same-origin test in the handler are what keep this local. The default
  // policy is `required`, which would answer the page with 401.
  const dispose = webServer.register({ kind: 'prefix', path: '/ai-news', auth: 'anonymous', handler })
  ctx.logger.info('ai-news: the panel API is mounted at /ai-news/api/')
  return dispose
}
