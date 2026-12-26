/**
 * A dependency-free RSS 2.0 / Atom 1.0 reader.
 *
 * Feeds in the wild are messy: some wrap titles in CDATA, some return HTML
 * entities inside plain text, some put the link in an attribute. This reader
 * accepts all of the shapes the bundled sources actually produce and returns
 * a normalized item list. It never throws for malformed input — it returns an
 * empty list so one broken feed cannot break a refresh.
 */

/** @typedef {object} ParsedItem
 * @property {string} title
 * @property {string} url
 * @property {string} publishedAt  ISO 8601, or '' when the feed carries no date.
 * @property {string} summary
 * @property {string} author
 * @property {string} guid
 */

/** @typedef {object} ParsedFeed
 * @property {'rss' | 'atom' | 'json'} kind
 * @property {string} title
 * @property {ParsedItem[]} items
 */

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  rsquo: '\u2019',
  lsquo: '\u2018',
  ldquo: '\u201c',
  rdquo: '\u201d',
  copy: '\u00a9',
  trade: '\u2122',
  reg: '\u00ae',
  middot: '\u00b7',
  bull: '\u2022',
};

/** Decode XML/HTML entities, including numeric and hexadecimal forms. */
export function decodeEntities(input) {
  if (!input) return '';
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    const named = ENTITIES[body.toLowerCase()];
    return named === undefined ? whole : named;
  });
}

/**
 * Strip markup, unwrap CDATA, decode entities, and collapse whitespace.
 *
 * Atom feeds routinely escape their HTML (`&lt;p&gt;…&lt;/p&gt;`), so entities
 * are decoded before tags are removed and once more afterwards: one pass would
 * leave the escaped markup visible as literal text.
 */
export function toText(input, limit = 600) {
  if (!input) return '';
  const decoded = decodeEntities(
    input
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
  const plain = decodeEntities(decoded.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
  return plain.length > limit ? `${plain.slice(0, limit - 1).trimEnd()}\u2026` : plain
}

/** First text of a tag, or ''. `name` is matched without its namespace prefix. */
function tagText(xml, name) {
  const pattern = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i')
  const match = xml.match(pattern)
  return match ? match[1] : ''
}

/** Attribute value from the first tag whose name matches. */
function tagAttribute(xml, tagName, attribute) {
  const pattern = new RegExp(`<${tagName}\\b[^>]*?\\b${attribute}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')
  const match = xml.match(pattern)
  return match ? (match[2] ?? match[3] ?? '') : ''
}

/** Every block between `<name ...>` and `</name>`. */
function blocks(xml, name) {
  const pattern = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'gi')
  const out = []
  let match
  while ((match = pattern.exec(xml)) !== null) out.push(match[1])
  return out
}

/** Parse an RFC 822 or ISO 8601 date, returning ISO 8601 or ''. */
export function toIsoDate(raw) {
  const text = toText(raw, 80)
  if (!text) return ''
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toISOString()
}

function absoluteUrl(value, base) {
  const text = toText(value, 2048)
  if (!text) return ''
  try {
    return new URL(text, base || undefined).toString()
  } catch {
    return text
  }
}

function parseRss(xml, base) {
  const channel = blocks(xml, 'channel')[0] ?? xml
  const title = toText(tagText(channel, 'title'), 200)
  const items = blocks(channel, 'item').map(item => {
    const link = tagText(item, 'link') || tagAttribute(item, 'link', 'href')
    const guid = tagText(item, 'guid') || tagText(item, 'dc:identifier') || tagText(item, 'id')
    return {
      title: toText(tagText(item, 'title'), 300),
      url: absoluteUrl(link || guid, base),
      publishedAt: toIsoDate(tagText(item, 'pubDate') || tagText(item, 'dc:date') || tagText(item, 'published') || tagText(item, 'updated')),
      summary: toText(tagText(item, 'description') || tagText(item, 'content:encoded') || tagText(item, 'summary'), 600),
      author: toText(tagText(item, 'dc:creator') || tagText(item, 'author'), 200),
      guid: toText(guid, 512) || toText(link, 512),
    }
  })
  return { kind: 'rss', title, items }
}

function parseAtom(xml, base) {
  const feedTitle = toText(tagText(xml.replace(/<entry[\s\S]*?<\/entry>/gi, ''), 'title'), 200)
  const items = blocks(xml, 'entry').map(entry => {
    const alternate = new RegExp('<link\\b[^>]*?rel\\s*=\\s*("alternate"|\'alternate\')[^>]*?>', 'i').test(entry)
      ? tagAttribute(entry, 'link', 'href')
      : tagAttribute(entry, 'link', 'href')
    return {
      title: toText(tagText(entry, 'title'), 300),
      url: absoluteUrl(alternate || tagText(entry, 'id'), base),
      publishedAt: toIsoDate(tagText(entry, 'published') || tagText(entry, 'updated') || tagText(entry, 'dc:date')),
      summary: toText(tagText(entry, 'summary') || tagText(entry, 'content'), 600),
      author: toText(tagText(entry, 'name'), 200),
      guid: toText(tagText(entry, 'id'), 512),
    }
  })
  return { kind: 'atom', title: feedTitle, items }
}

function parseJsonFeed(text, base) {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { kind: 'json', title: '', items: [] }
  }
  const entries = Array.isArray(value.items) ? value.items : []
  const items = entries.map(entry => ({
    title: toText(String(entry.title ?? ''), 300),
    url: absoluteUrl(entry.url ?? entry.external_url ?? entry.id ?? '', base),
    publishedAt: toIsoDate(entry.date_published ?? entry.date_modified ?? ''),
    summary: toText(String(entry.summary ?? entry.content_text ?? ''), 600),
    author: toText(String(entry.author?.name ?? ''), 200),
    guid: toText(String(entry.id ?? ''), 512),
  }))
  return { kind: 'json', title: toText(String(value.title ?? ''), 200), items }
}

/**
 * Parse one feed document.
 * @param {string} body  Raw response text.
 * @param {string} [base] Feed URL, used to resolve relative links.
 * @returns {ParsedFeed}
 */
export function parseFeed(body, base) {
  const text = String(body ?? '')
  if (!text.trim()) return { kind: 'rss', title: '', items: [] }
  if (/^\s*[{[]/.test(text)) return parseJsonFeed(text, base)
  if (/<feed[\s>]/i.test(text)) return parseAtom(text, base)
  if (/<rss[\s>]|<channel[\s>]|<rdf:RDF[\s>]/i.test(text)) return parseRss(text, base)
  return { kind: 'rss', title: '', items: [] }
}

/** Stable 32-bit hash, used to build item ids without pulling in a hash library. */
export function hashString(input) {
  let hash = 0x811c9dc5
  const text = String(input ?? '')
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
