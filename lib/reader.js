/**
 * Reader mode for pages that refuse to be embedded.
 *
 * A site that sends `X-Frame-Options: DENY|SAMEORIGIN` or a CSP
 * `frame-ancestors` that excludes us cannot be shown in an iframe by any
 * means the browser allows. The only way to show its content without leaving
 * the panel is to fetch it on the Host and serve the article from our own
 * origin, where no framing rule applies.
 *
 * Three properties make that safe:
 *
 *  1. **The target is validated first.** Only `http`/`https`, no embedded
 *     credentials, and no loopback or private address — the Host would
 *     otherwise be a proxy to the machine's own services.
 *  2. **Everything active is removed.** The sanitizer is a whitelist
 *     tokenizer: scripts, styles, forms, iframes, media and every event
 *     handler are dropped, and only a fixed tag and attribute set survives.
 *     There is no script left to run, so the reader document is inert.
 *  3. **The frame is opaque.** The Client gives the reader iframe a sandbox
 *     without `allow-same-origin`, so even a bug in the sanitizer would not
 *     grant the document access to the application's DOM or storage.
 */
import { decodeEntities } from './parse.js'

const MAX_PAGE_BYTES = 4 * 1024 * 1024
const PROBE_TIMEOUT_MS = 12000
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 DSH-AINews/1.0'

/** Elements whose entire content is discarded, not just the tag. */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'noscript', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'svg', 'math', 'canvas', 'video', 'audio', 'source', 'track', 'form', 'input', 'button', 'select',
  'option', 'textarea', 'link', 'meta', 'base', 'head', 'title', 'nav', 'dialog', 'slot',
])

/** Elements kept as structure. Anything else keeps its text but loses its tag. */
const KEEP = new Set([
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'code',
  'em', 'strong', 'b', 'i', 'u', 's', 'small', 'sup', 'sub', 'mark',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption',
  'div', 'section', 'article', 'main', 'span',
])

/** Attributes that survive, per tag. Everything else is dropped. */
const ALLOWED_ATTR = {
  a: ['href', 'title'],
  img: ['src', 'alt', 'title'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
}

/**
 * HTML void elements: they never take a closing tag, so a drop must not start
 * on one. Treating `<meta>` or `<base>` as an opening tag would swallow the
 * rest of the document.
 */
const VOID = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
])

/** Blocks that make up the readable body, in document order. */
const BLOCK_TAGS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'li', 'figure', 'table']

/**
 * Minimum text length per block before it is kept. A paragraph under 60
 * characters is usually navigation, a byline, or a caption; a list item is
 * often short and legitimate, and a heading is short by nature.
 */
const MIN_TEXT = {
  p: 60,
  li: 2,
  blockquote: 30,
  pre: 10,
  table: 1,
  h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
}

const escapeHtml = value => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

/** Text of a fragment: tags removed, entities decoded, whitespace collapsed. */
export function textOf(fragment) {
  return decodeEntities(fragment.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1') return true
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true
  const parts = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!parts) return false
  const [a, b] = [Number(parts[1]), Number(parts[2])]
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  return false
}

/**
 * Validate a user-supplied URL before the Host fetches it.
 * @returns {{ ok: true, url: string, hostname: string } | { ok: false, error: string }}
 */
export function normalizeTarget(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) return { ok: false, error: '缺少 URL' }
  let url
  try {
    url = new URL(text)
  } catch {
    return { ok: false, error: '不是有效的 URL' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: '只支持 http 与 https' }
  if (url.username || url.password) return { ok: false, error: 'URL 不能包含用户名或口令' }
  if (isPrivateHost(url.hostname)) return { ok: false, error: '不接受回环或内网地址' }
  return { ok: true, url: url.toString(), hostname: url.hostname }
}

/**
 * Whether a response may be embedded in a frame on our origin.
 * @param {Headers} headers
 * @param {string} ourOrigin
 */
export function framingPolicy(headers, ourOrigin) {
  const xfo = headers.get('x-frame-options')
  if (xfo) {
    const value = xfo.trim().toLowerCase()
    if (value === 'deny') return { frameable: false, reason: 'X-Frame-Options: DENY' }
    if (value === 'sameorigin') return { frameable: false, reason: 'X-Frame-Options: SAMEORIGIN' }
  }
  const csp = headers.get('content-security-policy') ?? ''
  const match = csp.match(/frame-ancestors\s*([^;]+)/i)
  if (match) {
    const list = match[1].trim().toLowerCase()
    const tokens = list.split(/\s+/).filter(Boolean)
    const allowsUs = tokens.includes('*') || tokens.includes('http:') || tokens.includes('https:') || tokens.includes(ourOrigin.toLowerCase())
    // `'self'` names the page's own origin, which is never ours.
    if (!allowsUs) return { frameable: false, reason: `CSP frame-ancestors ${match[1].trim()}` }
  }
  return { frameable: true }
}

/** Resolve a relative URL against the page, keeping only safe schemes. */
function absolutize(value, baseUrl, { image = false } = {}) {
  const raw = decodeEntities(value).trim()
  if (!raw || raw.startsWith('#')) return ''
  let url
  try {
    url = new URL(raw, baseUrl)
  } catch {
    return ''
  }
  if (image && url.protocol === 'data:') return raw.startsWith('data:image/') ? raw : ''
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
  if (isPrivateHost(url.hostname)) return ''
  return url.toString()
}

/** Parse the attribute section of one tag into a name/value list. */
function parseAttrs(source) {
  const attrs = []
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/g
  let match
  while ((match = re.exec(source)) !== null) {
    const name = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    attrs.push([name, value])
  }
  return attrs
}

/** Find the `>` that closes a tag, ignoring `>` inside quoted values. */
function findTagEnd(source, start) {
  let quote = ''
  for (let index = start + 1; index < source.length; index += 1) {
    const char = source[index]
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '>') {
      return index
    }
  }
  return -1
}

/**
 * Whitelist-tokenize HTML.
 *
 * Tags outside {@link KEEP} lose their markup but keep their text; elements in
 * {@link DROP_WITH_CONTENT} lose everything. Attributes are reduced to the
 * per-tag allowlist, and `href`/`src` are resolved against `baseUrl` and
 * restricted to http(s).
 *
 * @param {string} html
 * @param {string} baseUrl
 */
export function sanitizeHtml(html, baseUrl) {
  let out = ''
  let index = 0
  let dropTag = ''
  let dropDepth = 0
  const length = html.length

  const text = raw => {
    const decoded = decodeEntities(raw)
    // Collapse runs of whitespace but keep a single space so inline elements
    // do not run together.
    out += escapeHtml(decoded).replace(/[ \t\r\n\f]+/g, ' ')
  }

  while (index < length) {
    const lt = html.indexOf('<', index)
    if (lt === -1) {
      if (!dropTag) text(html.slice(index))
      break
    }
    // Text between tags is only kept when no dropped element encloses it.
    if (lt > index && !dropTag) text(html.slice(index, lt))

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      index = end === -1 ? length : end + 3
      continue
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt + 2)
      index = end === -1 ? length : end + 1
      continue
    }

    const gt = findTagEnd(html, lt)
    if (gt === -1) break
    const raw = html.slice(lt + 1, gt)
    index = gt + 1

    const closing = raw.startsWith('/')
    const body = closing ? raw.slice(1) : raw
    const name = (/^[a-zA-Z][a-zA-Z0-9:-]*/.exec(body) ?? [''])[0].toLowerCase()
    if (!name) continue

    if (dropTag) {
      if (closing && name === dropTag) {
        dropDepth -= 1
        if (dropDepth === 0) dropTag = ''
      } else if (!closing && name === dropTag) {
        dropDepth += 1
      }
      continue
    }

    if (!closing && DROP_WITH_CONTENT.has(name)) {
      if (!VOID.has(name) && !body.endsWith('/')) {
        dropTag = name
        dropDepth = 1
      }
      continue
    }

    if (!KEEP.has(name)) continue

    if (closing) {
      out += VOID.has(name) ? '' : `</${name}>`
      continue
    }

    const allowed = ALLOWED_ATTR[name] ?? []
    let attrs = ''
    let hasHref = false
    let hasSrc = false
    for (const [key, value] of parseAttrs(body.slice(name.length))) {
      if (!allowed.includes(key)) continue
      if (key === 'href') {
        const href = absolutize(value, baseUrl)
        if (href) {
          attrs += ` href="${escapeHtml(href)}" rel="noreferrer noopener"`
          hasHref = true
        }
        continue
      }
      if (key === 'src') {
        const src = absolutize(value, baseUrl, { image: true })
        if (src) {
          attrs += ` src="${escapeHtml(src)}" loading="lazy" referrerpolicy="no-referrer"`
          hasSrc = true
        }
        continue
      }
      attrs += ` ${key}="${escapeHtml(decodeEntities(value))}"`
    }
    // An anchor with no usable href and an image with no usable source carry
    // no meaning; keep their text but drop the tag.
    if (name === 'a' && !hasHref) continue
    if (name === 'img' && !hasSrc) continue
    out += `<${name}${attrs}>`
  }

  return out
}

/**
 * Pull the readable body out of a sanitized document.
 *
 * Paragraph-like blocks are collected in document order and short ones are
 * dropped, which discards navigation, share rows, and footers without needing
 * a layout model. Consecutive list items are re-wrapped so lists survive.
 *
 * @returns {{ title: string, body: string, blocks: number }}
 */
export function extractArticle(sanitized) {
  const titleMatch = sanitized.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)
  const title = titleMatch ? textOf(titleMatch[1]) : ''

  const blocks = []
  const re = new RegExp(`<(${BLOCK_TAGS.join('|')})\\b([^>]*)>([\\s\\S]*?)<\\/\\1\\s*>`, 'gi')
  let match
  while ((match = re.exec(sanitized)) !== null) {
    const tag = match[1].toLowerCase()
    const inner = match[3]
    const text = textOf(inner)
    if (tag === 'figure') {
      // A figure is worth keeping for its image even when it has no caption.
      if (!/<img\b/i.test(inner) && !text) continue
    } else if (text.length < (MIN_TEXT[tag] ?? 1)) {
      continue
    }
    blocks.push({ tag, inner: inner.trim() })
  }

  const parts = []
  let openList = ''
  // Everything before the headline is page chrome: the masthead logo, the
  // section label, the "More from …" rail. Dropping it is the single rule
  // that removes those without needing a layout model. A page with no h1
  // keeps everything, so a headline-less article is not emptied out.
  const firstHeading = blocks.findIndex(block => block.tag === 'h1')
  const kept = firstHeading > 0 ? blocks.slice(firstHeading) : blocks

  for (const block of kept) {
    if (block.tag === 'li') {
      const list = 'ul'
      if (openList !== list) {
        if (openList) parts.push(`</${openList}>`)
        parts.push(`<${list}>`)
        openList = list
      }
      parts.push(`<li>${block.inner}</li>`)
      continue
    }
    if (openList) {
      parts.push(`</${openList}>`)
      openList = ''
    }
    parts.push(`<${block.tag}>${block.inner}</${block.tag}>`)
  }
  if (openList) parts.push(`</${openList}>`)

  return { title, body: parts.join('\n'), blocks: kept.length }
}

/** A minimal, self-contained stylesheet; the reader document is inert. */
const READER_CSS = `
:root { color-scheme: light dark; }
body { margin: 0; padding: 24px 22px 48px; font: 16px/1.75 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; color: #1f2328; background: #fff; }
@media (prefers-color-scheme: dark) { body { color: #e6edf3; background: #0d1117; } }
header { margin-bottom: 20px; padding-bottom: 14px; border-bottom: 1px solid rgba(127,127,127,.28); }
h1 { margin: 0 0 8px; font-size: 22px; line-height: 1.35; }
.meta { margin: 0; font-size: 12px; opacity: .62; }
article > p, article > blockquote, article > pre, article > figure, article > table, article > ul, article > ol { margin: 0 0 16px; }
img { max-width: 100%; height: auto; border-radius: 6px; }
figure { margin: 0 0 16px; }
figcaption { margin-top: 6px; font-size: 13px; opacity: .62; }
blockquote { padding: 2px 16px; border-left: 3px solid rgba(127,127,127,.4); opacity: .9; }
pre { overflow-x: auto; padding: 12px 14px; border-radius: 6px; background: rgba(127,127,127,.12); font-size: 13.5px; }
code { font-family: ui-monospace, Consolas, monospace; font-size: .92em; }
pre code { background: none; padding: 0; }
a { color: #2f6fd0; text-decoration: none; }
a:hover { text-decoration: underline; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 6px 10px; border: 1px solid rgba(127,127,127,.3); text-align: left; }
footer { margin-top: 28px; padding-top: 14px; border-top: 1px solid rgba(127,127,127,.28); font-size: 13px; }
.empty { padding: 24px 0; opacity: .7; }
`

/**
 * Build the reader document served from our own origin.
 * @param {object} options
 * @param {string} options.title
 * @param {string} options.body
 * @param {string} options.host
 * @param {string} options.source
 * @param {string} options.url
 * @param {string} options.reason
 */
export function renderReader({ title, body, host, source, url, reason }) {
  const heading = escapeHtml(title || host || '（无标题）')
  const meta = [host, source].filter(Boolean).map(escapeHtml).join(' · ')
  const note = reason ? `<p class="meta">原站禁止内嵌（${escapeHtml(reason)}），以下为正文提取结果</p>` : ''
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${heading}</title>
<style>${READER_CSS}</style>
</head>
<body>
<header>
<h1>${heading}</h1>
<p class="meta">${meta}</p>
${note}
</header>
<article>
${body || '<p class="empty">没有提取到正文。</p>'}
</article>
<footer><a href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener">查看原文</a></footer>
</body>
</html>`
}

/** The document shown when the reader itself could not fetch the page. */
export function renderReaderError(error) {
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>无法读取</title>
<style>${READER_CSS}</style>
</head>
<body>
<header><h1>无法读取该页面</h1></header>
<article><p class="empty">${escapeHtml(String(error || '未知错误'))}</p>
<p class="empty">该站点可能拒绝了抓取，或需要登录。可以用预览工具栏的按钮在系统浏览器中打开。</p></article>
</body>
</html>`
}

/** Fetch a page and report whether it may be framed. */
async function probe(url, ourOrigin) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' },
    })
    const type = (response.headers.get('content-type') ?? '').toLowerCase()
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` }
    if (!type.includes('text/html') && !type.includes('application/xhtml')) return { ok: false, reason: `不是 HTML（${type || '未知类型'}）` }
    const framing = framingPolicy(response.headers, ourOrigin)
    return { ok: true, frameable: framing.frameable, reason: framing.reason ?? '' }
  } catch (error) {
    const reason = error && error.name === 'AbortError' ? '探测超时' : String(error?.message ?? error)
    return { ok: false, reason }
  } finally {
    clearTimeout(timer)
  }
}

/** A short-lived decision cache; the panel reopens the same article often. */
const decisions = new Map()
const DECISION_TTL_MS = 10 * 60 * 1000

/**
 * Decide how one article should be shown.
 * @returns {Promise<{ ok: true, mode: 'direct' | 'reader', src: string, reason: string } | { ok: false, error: string }>}
 */
export async function decideEmbed(rawUrl, ourOrigin) {
  const target = normalizeTarget(rawUrl)
  if (!target.ok) return target
  const cached = decisions.get(target.url)
  if (cached && Date.now() - cached.at < DECISION_TTL_MS) return cached.value

  const result = await probe(target.url, ourOrigin)
  let value
  if (result.ok && result.frameable) {
    value = { ok: true, mode: 'direct', src: target.url, reason: '' }
  } else if (result.ok) {
    value = { ok: true, mode: 'reader', src: `/ai-news/api/reader?url=${encodeURIComponent(target.url)}`, reason: result.reason }
  } else {
    // The probe failed (network, TLS, non-HTML). Try the direct embed anyway:
    // a HEAD-blocking site still renders, and a genuinely dead link shows the
    // same blank frame it would have shown without the probe.
    value = { ok: true, mode: 'direct', src: target.url, reason: `探测失败：${result.reason}` }
  }
  decisions.set(target.url, { at: Date.now(), value })
  return value
}

/**
 * Fetch a page and return the reader document for it.
 * @returns {Promise<{ ok: true, html: string, reason: string } | { ok: false, error: string }>}
 */
export async function buildReader(rawUrl, { source = '', reason = '' } = {}) {
  const target = normalizeTarget(rawUrl)
  if (!target.ok) return target

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(target.url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' },
    })
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}` }
    const text = await response.text()
    if (text.length > MAX_PAGE_BYTES) return { ok: false, error: '页面过大' }

    const sanitized = sanitizeHtml(text, response.url || target.url)
    const article = extractArticle(sanitized)
    const html = renderReader({
      title: article.title,
      body: article.body,
      host: target.hostname,
      source,
      url: response.url || target.url,
      reason,
    })
    return { ok: true, html, reason }
  } catch (error) {
    const reasonText = error && error.name === 'AbortError' ? '抓取超时' : String(error?.message ?? error)
    return { ok: false, error: reasonText }
  } finally {
    clearTimeout(timer)
  }
}

/** Test hooks; not part of the HTTP surface. */
export const internals = { isPrivateHost, sanitizeHtml, extractArticle, textOf }
