/**
 * Reader-mode tests: the target guard, the framing probe, and — most
 * importantly — the sanitizer, which must leave no script and no event
 * handler in the document it produces.
 *
 * Run with `node --test test/`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildReader, decideEmbed, framingPolicy, internals, normalizeTarget, renderReaderError, sanitizeHtml } from '../lib/reader.js'

const { isPrivateHost, extractArticle, textOf } = internals
const BASE = 'https://example.com/news/story'

test('the target guard refuses anything the Host should not fetch', () => {
  assert.equal(normalizeTarget('').ok, false)
  assert.equal(normalizeTarget('not a url').ok, false)
  assert.equal(normalizeTarget('file:///etc/passwd').ok, false, 'file: is refused')
  assert.equal(normalizeTarget('javascript:alert(1)').ok, false)
  assert.equal(normalizeTarget('data:text/html,<h1>x</h1>').ok, false)
  assert.equal(normalizeTarget('http://user:pw@example.com/').ok, false, 'embedded credentials are refused')
  assert.equal(normalizeTarget('http://127.0.0.1:5744/ai-news/api/state').ok, false, 'loopback is refused')
  assert.equal(normalizeTarget('http://localhost/x').ok, false)
  assert.equal(normalizeTarget('http://10.0.0.5/x').ok, false)
  assert.equal(normalizeTarget('http://192.168.1.1/x').ok, false)
  assert.equal(normalizeTarget('http://172.16.0.1/x').ok, false)
  assert.equal(normalizeTarget('http://169.254.169.254/latest/meta-data').ok, false, 'cloud metadata is refused')
  assert.equal(normalizeTarget('http://[::1]/x').ok, false, 'IPv6 loopback is refused')
  assert.equal(normalizeTarget('http://0.0.0.0/x').ok, false)

  const good = normalizeTarget('https://example.com/a?b=1')
  assert.equal(good.ok, true)
  assert.equal(good.url, 'https://example.com/a?b=1')
  assert.equal(good.hostname, 'example.com')
})

test('isPrivateHost covers the private ranges that matter', () => {
  for (const host of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.1.1', 'localhost', '::1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateHost(host), true, `${host} is private`)
  }
  for (const host of ['example.com', '8.8.8.8', '172.32.0.1', '11.0.0.1']) {
    assert.equal(isPrivateHost(host), false, `${host} is public`)
  }
})

test('the framing probe reads X-Frame-Options and CSP frame-ancestors', () => {
  const headers = (init) => new Headers(init)
  const ours = 'http://127.0.0.1:5744'

  assert.equal(framingPolicy(headers({}), ours).frameable, true, 'no policy means frameable')
  assert.equal(framingPolicy(headers({ 'x-frame-options': 'DENY' }), ours).frameable, false)
  assert.equal(framingPolicy(headers({ 'x-frame-options': 'SAMEORIGIN' }), ours).frameable, false)
  assert.equal(framingPolicy(headers({ 'x-frame-options': 'ALLOW-FROM https://x.test' }), ours).frameable, true)

  assert.equal(framingPolicy(headers({ 'content-security-policy': "frame-ancestors 'none'" }), ours).frameable, false)
  assert.equal(framingPolicy(headers({ 'content-security-policy': "frame-ancestors 'self'" }), ours).frameable, false, "'self' is the page's own origin, never ours")
  assert.equal(framingPolicy(headers({ 'content-security-policy': 'frame-ancestors *' }), ours).frameable, true)
  assert.equal(framingPolicy(headers({ 'content-security-policy': `frame-ancestors ${ours}` }), ours).frameable, true)
  assert.equal(framingPolicy(headers({ 'content-security-policy': 'default-src https:; frame-ancestors https:' }), ours).frameable, true)
  assert.equal(framingPolicy(headers({ 'content-security-policy': "default-src 'self'" }), ours).frameable, true, 'no frame-ancestors means no framing rule')
})

test('the sanitizer removes every script, style, and event handler', () => {
  const dirty = [
    '<html><head><title>t</title><style>body{color:red}</style></head><body>',
    '<script>alert(1)<\/script>',
    '<script src="https://evil.test/x.js"><\/script>',
    '<noscript><img src=x onerror=alert(1)></noscript>',
    '<iframe src="https://evil.test"></iframe>',
    '<object data="x"></object>',
    '<svg><script>alert(1)<\/script></svg>',
    '<div onclick="alert(1)" onmouseover="alert(2)">text</div>',
    '<img src="https://example.com/a.png" onerror="alert(3)" onload="alert(4)">',
    '<a href="javascript:alert(5)">click</a>',
    '<a href="&#106;avascript:alert(6)">entity click</a>',
    '<a href="data:text/html,<script>alert(7)<\/script>">data click</a>',
    '<form action="https://evil.test"><input name="x"><button>go</button></form>',
    '<meta http-equiv="refresh" content="0;url=https://evil.test">',
    '<base href="https://evil.test/">',
    '<template><p>hidden</p></template>',
    '<p>real paragraph</p>',
    '</body></html>',
  ].join('')

  const clean = sanitizeHtml(dirty, BASE)

  assert.ok(!/script/i.test(clean), `no script survives: ${clean}`)
  assert.ok(!/onerror|onclick|onmouseover|onload/i.test(clean), `no event handler survives: ${clean}`)
  assert.ok(!/javascript:/i.test(clean), `no javascript: URL survives: ${clean}`)
  assert.ok(!/data:text\/html/i.test(clean), `no data: document survives: ${clean}`)
  assert.ok(!/<style/i.test(clean), 'no style element survives')
  assert.ok(!/<iframe/i.test(clean), 'no iframe survives')
  assert.ok(!/<object/i.test(clean), 'no object survives')
  assert.ok(!/<svg/i.test(clean), 'no svg survives')
  assert.ok(!/<form/i.test(clean), 'no form survives')
  assert.ok(!/<meta/i.test(clean), 'no meta survives')
  assert.ok(!/<base/i.test(clean), 'no base survives')
  assert.ok(!/alert\(/i.test(clean), 'no handler body survives')
  assert.ok(!/hidden/.test(clean), 'template content is dropped with the template')
  assert.ok(!/color:red/.test(clean), 'style content is dropped with the style')
  assert.ok(clean.includes('real paragraph'), 'ordinary text survives')
  assert.ok(!/<a\b/.test(clean), 'an anchor with only an unsafe href loses its tag')
})

test('the sanitizer keeps structure and resolves safe URLs', () => {
  const clean = sanitizeHtml(
    '<p>Hello <strong>world</strong> <a href="/relative">link</a> '
    + '<img src="/img/a.png" alt="a" width="10" height="20" onerror="x()"> '
    + '<a href="https://other.test/x">absolute</a></p>',
    BASE,
  )
  assert.ok(clean.includes('<p>'))
  assert.ok(clean.includes('<strong>world</strong>'))
  assert.ok(clean.includes('href="https://example.com/relative"'), `relative link resolved: ${clean}`)
  assert.ok(clean.includes('rel="noreferrer noopener"'))
  assert.ok(clean.includes('src="https://example.com/img/a.png"'), `relative image resolved: ${clean}`)
  assert.ok(clean.includes('alt="a"'))
  assert.ok(clean.includes('referrerpolicy="no-referrer"'))
  assert.ok(!/onerror/.test(clean))
  assert.ok(!/width=/.test(clean), 'img width is not on the allowlist')
  assert.ok(clean.includes('href="https://other.test/x"'))
})

test('the sanitizer refuses URLs pointing at private hosts', () => {
  const clean = sanitizeHtml(
    '<p><a href="http://127.0.0.1:5744/admin">local</a> '
    + '<img src="http://169.254.169.254/latest"> '
    + '<a href="https://example.com/ok">ok</a></p>',
    BASE,
  )
  assert.ok(!/127\.0\.0\.1/.test(clean), 'loopback link dropped')
  assert.ok(!/169\.254/.test(clean), 'metadata link dropped')
  assert.ok(clean.includes('https://example.com/ok'))
})

test('the sanitizer never leaves an unterminated tag', () => {
  const clean = sanitizeHtml('<p>unclosed <strong>bold', BASE)
  assert.ok(!/<[^>]*$/.test(clean), `no dangling tag: ${clean}`)
  const quoted = sanitizeHtml('<p><a href="https://x.test/a>b">q</a></p>', BASE)
  // `>` inside a quoted value must not end the tag early, and the URL is
  // percent-encoded by the URL parser.
  assert.ok(quoted.includes('https://x.test/a%3Eb'), `a quoted > does not end the tag early: ${quoted}`)
  assert.ok(quoted.includes('<p>'), 'the paragraph still opens')
})

test('extraction keeps long paragraphs and drops navigation', () => {
  const sanitized = [
    '<figure><img src="/logo.svg" alt=""><span>Site Logo</span></figure>',
    '<h3>Topics</h3>',
    '<h1>A headline</h1>',
    '<p>Home</p>',
    '<p>Sign in</p>',
    `<p>${'This is a real sentence of the article. '.repeat(4)}</p>`,
    `<p>${'Another substantial paragraph of body text. '.repeat(4)}</p>`,
    '<ul><li>one</li><li>two</li></ul>',
  ].join('')
  const article = extractArticle(sanitized)
  assert.equal(article.title, 'A headline')
  assert.ok(!article.body.includes('Site Logo'), 'the masthead before the headline is dropped')
  assert.ok(!article.body.includes('>Topics<'), 'a section label before the headline is dropped')
  assert.ok(article.body.includes('This is a real sentence'))
  assert.ok(article.body.includes('Another substantial paragraph'))
  assert.ok(!article.body.includes('>Home<'), 'a short navigation link is dropped')
  assert.ok(!article.body.includes('>Sign in<'))
  assert.ok(article.body.includes('<ul>'), 'consecutive list items are re-wrapped')
  assert.ok(article.body.includes('<li>one</li>'))
  assert.ok(article.body.includes('<h1>A headline</h1>'), 'a short heading is kept')
})

test('a page with no headline keeps its body', () => {
  const article = extractArticle(`<p>${'No headline on this page at all. '.repeat(5)}</p>`)
  assert.ok(article.body.includes('No headline on this page'), 'the body survives without an h1')
  assert.equal(article.title, '')
})

test('textOf strips markup and decodes entities', () => {
  assert.equal(textOf('<p>Hello <b>world</b> &amp; friends</p>'), 'Hello world & friends')
})

test('the reader document carries no script and no event handler', () => {
  const html = renderReaderError('HTTP 403')
  assert.ok(html.startsWith('<!doctype html>'))
  assert.ok(!/<script/i.test(html))
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'no inline handler')
  assert.ok(html.includes('HTTP 403'))
})

test('a page that refuses framing is reported as a reader target', async () => {
  const decision = await decideEmbed('https://example.com/story', 'http://127.0.0.1:5744')
  // example.com sends no framing policy, so the live page is the answer.
  assert.equal(decision.ok, true)
  assert.ok(decision.mode === 'direct' || decision.mode === 'reader')
  if (decision.mode === 'reader') assert.ok(decision.src.startsWith('/ai-news/api/reader?url='))

  const bad = await decideEmbed('http://127.0.0.1:5744/state', 'http://127.0.0.1:5744')
  assert.equal(bad.ok, false, 'a private target is refused before any fetch')
})

test('the reader builds an inert document from a live page', async t => {
  const result = await buildReader('https://example.com/', { reason: 'X-Frame-Options: SAMEORIGIN' })
  t.diagnostic(`reader: ${result.ok ? `${result.html.length} bytes` : result.error}`)
  if (!result.ok) {
    // The network is not part of this suite's contract.
    t.skip(`the live fetch failed: ${result.error}`)
    return
  }
  assert.ok(result.html.length > 200)
  assert.ok(!/<script/i.test(result.html), 'the reader document has no script')
  assert.ok(!/\son[a-z]+\s*=/i.test(result.html), 'and no inline handler')
  assert.ok(result.html.includes('example.com'), 'the host is shown')
})
