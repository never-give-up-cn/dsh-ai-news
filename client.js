/**
 * AI 资讯 / AI News — Client half.
 *
 * Registers the left-sidebar entry, the unread badge beside it, and the main
 * panel that lists what the Host collected. Plain JavaScript with
 * `React.createElement`, so the bundle needs no build step and no runtime
 * dependency beyond React, which the module table already provides.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-ai-news',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback } = React

    const NS = 'aiNews'
    const PANEL_ID = 'ai-news'
    const API = '/ai-news/api'
    const POLL_MS = 60000

    const en = {
      panel: 'AI News',
      title: 'AI News',
      subtitleDaily: 'Collected daily at {time}',
      subtitleManual: 'Collected on demand',
      lastRefresh: 'Last sweep {time}',
      neverRefreshed: 'Not collected yet',
      nextRefresh: 'Next sweep {time}',
      items: '{count} items',
      unread: '{count} unread',
      refresh: 'Collect now',
      refreshing: 'Collecting…',
      markAllRead: 'Mark all read',
      search: 'Search titles and summaries',
      allGroups: 'All sources',
      allSources: 'Every source',
      unreadOnly: 'Unread only',
      sourcesToggle: 'Sources ({count})',
      sourcesHide: 'Hide sources',
      sourcesHeading: 'Sources',
      sourceOk: 'ok · {count} items · {ms} ms',
      sourceFailed: 'failed · {error}',
      sourcePending: 'not fetched yet',
      empty: 'Nothing collected yet. Choose **Collect now** to fetch the sources.',
      emptyFiltered: 'No item matches the current filters.',
      errorTitle: 'The panel could not reach the Host',
      errorBody: 'Check that the bundle is enabled and that the Web server is running, then retry.',
      retry: 'Retry',
      today: 'Today',
      yesterday: 'Yesterday',
      openOriginal: 'Open the original article',
      read: 'Mark read',
      preview: 'Preview in the panel',
      previewHint: 'A blank frame usually means the site refuses embedding. Use the open-in-browser button.',
      previewReader: 'Reader mode',
      previewDirect: 'Live page',
      previewDeciding: 'Checking how this page can be shown…',
      previewFailed: 'Could not read this page. Open it in your browser instead.',
      reload: 'Reload',
      openExternal: 'Open in your browser',
      closePreview: 'Close preview',
      previewTitle: 'Preview',
      groupAggregator: 'Aggregators',
      groupVendor: 'Vendors',
      groupResearch: 'Research',
      groupMedia: 'Press',
      groupCn: '中文',
      justNow: 'just now',
      minutesAgo: '{count} min ago',
      hoursAgo: '{count} h ago',
      daysAgo: '{count} d ago',
    }

    const zh = {
      panel: 'AI 资讯',
      title: 'AI 资讯',
      subtitleDaily: '每天 {time} 自动收集',
      subtitleManual: '手动收集',
      lastRefresh: '上次抓取 {time}',
      neverRefreshed: '还没有抓取过',
      nextRefresh: '下次抓取 {time}',
      items: '共 {count} 条',
      unread: '{count} 条未读',
      refresh: '立即收集',
      refreshing: '正在收集…',
      markAllRead: '全部标为已读',
      search: '搜索标题与摘要',
      allGroups: '全部来源',
      allSources: '所有来源',
      unreadOnly: '只看未读',
      sourcesToggle: '信息来源（{count}）',
      sourcesHide: '收起来源列表',
      sourcesHeading: '信息来源',
      sourceOk: '正常 · {count} 条 · {ms} 毫秒',
      sourceFailed: '失败 · {error}',
      sourcePending: '尚未抓取',
      empty: '还没有收集到内容，点“立即收集”抓取一次。',
      emptyFiltered: '没有符合当前筛选条件的资讯。',
      errorTitle: '面板连不上 Host',
      errorBody: '请确认插件已启用、Web 服务在运行，然后重试。',
      retry: '重试',
      today: '今天',
      yesterday: '昨天',
      openOriginal: '打开原文',
      read: '标为已读',
      preview: '在面板中预览',
      previewHint: '页面空白通常是因为该站点禁止内嵌，请点“在浏览器中打开”。',
      previewReader: '阅读模式',
      previewDirect: '原始页面',
      previewDeciding: '正在判断这个页面能否直接嵌入…',
      previewFailed: '读不到这个页面，可以点右侧按钮在系统浏览器中打开。',
      reload: '重新加载',
      openExternal: '在浏览器中打开',
      closePreview: '关闭预览',
      previewTitle: '预览',
      groupAggregator: '聚合',
      groupVendor: '厂商',
      groupResearch: '研究',
      groupMedia: '媒体',
      groupCn: '中文',
      justNow: '刚刚',
      minutesAgo: '{count} 分钟前',
      hoursAgo: '{count} 小时前',
      daysAgo: '{count} 天前',
    }

    /** `t('key', { name: value })` with `{name}` interpolation. */
    function makeT(dict) {
      return (key, values) => {
        const template = dict[key] ?? en[key] ?? key
        if (!values) return template
        return template.replace(/\{(\w+)\}/g, (whole, name) => (values[name] === undefined ? whole : String(values[name])))
      }
    }

    const STYLE_ID = 'dsh-ainews-style'
    const CSS = `
.dsh-ainews { display: flex; flex-direction: column; min-height: 100%; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
.dsh-ainews * { box-sizing: border-box; }
.dsh-ainews__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 20px 24px 12px; }
.dsh-ainews__title { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; }
.dsh-ainews__sub { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dsh-ainews__actions { display: flex; gap: 8px; flex: none; }
.dsh-ainews__btn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 6px 12px; font: inherit; font-size: 12px; cursor: pointer; }
.dsh-ainews__btn:hover { border-color: var(--dsw-alias-brand-primary); }
.dsh-ainews__btn:disabled { opacity: 0.55; cursor: default; }
.dsh-ainews__btn--primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.dsh-ainews__bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 24px 12px; }
.dsh-ainews__search { flex: 1 1 220px; min-width: 160px; appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 6px 10px; font: inherit; font-size: 12px; }
.dsh-ainews__search::placeholder { color: var(--dsw-alias-label-secondary); }
.dsh-ainews__select { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 6px 10px; font: inherit; font-size: 12px; max-width: 200px; }
.dsh-ainews__check { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; user-select: none; }
.dsh-ainews__day { margin: 18px 0 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.dsh-ainews__item { display: block; padding: 10px 12px; border: 1px solid transparent; border-bottom-color: var(--dsw-alias-border-l1); }
.dsh-ainews__item:hover { background: var(--dsw-alias-bg-layer-1); border-radius: 8px; }
.dsh-ainews__meta { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dsh-ainews__chip { border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; padding: 1px 8px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsh-ainews__link { display: block; margin-top: 3px; color: var(--dsw-alias-label-primary); text-decoration: none; font-size: 13.5px; font-weight: 500; }
.dsh-ainews__link:hover { color: var(--dsw-alias-brand-primary); text-decoration: underline; }
.dsh-ainews__item--unread .dsh-ainews__link { font-weight: 650; }
.dsh-ainews__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-brand-primary); flex: none; }
.dsh-ainews__dot--read { background: transparent; }
.dsh-ainews__summary { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.dsh-ainews__empty { padding: 40px 0; text-align: center; color: var(--dsw-alias-label-secondary); }
.dsh-ainews__error { margin: 16px 0; padding: 12px 14px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 8px; }
.dsh-ainews__error strong { display: block; margin-bottom: 4px; }
.dsh-ainews__error p { margin: 0 0 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dsh-ainews__src-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 0 8px; }
.dsh-ainews__src-title { font-size: 12px; font-weight: 600; }
.dsh-ainews__src-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 6px; margin-bottom: 8px; }
.dsh-ainews__src { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; background: var(--dsw-alias-bg-layer-1); }
.dsh-ainews__src-name { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; }
.dsh-ainews__src-note { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dsh-ainews__src-state { margin-top: 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsh-ainews__src-state--bad { color: var(--dsw-alias-state-error-primary); }
.dsh-ainews__src-state--ok { color: var(--dsw-alias-state-success-primary); }
.dsh-ainews__off { color: var(--dsw-alias-state-idle-primary); }
.dsh-ainews__badge { min-width: 18px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-size: 10px; font-weight: 700; line-height: 16px; text-align: center; }
.dsh-ainews__layout { position: relative; display: flex; flex: 1; min-height: 0; align-items: stretch; }
.dsh-ainews__list { flex: 1 1 320px; min-width: 260px; overflow-y: auto; padding: 0 24px 32px; }
.dsh-ainews__item--selected { background: var(--dsw-alias-bg-layer-1); border-radius: 8px; }
.dsh-ainews__preview { display: flex; flex: 1 1 420px; min-width: 320px; flex-direction: column; border-left: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.dsh-ainews__pv-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dsh-ainews__pv-meta { display: flex; min-width: 0; flex: 1; flex-direction: column; }
.dsh-ainews__pv-host { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dsh-ainews__pv-title { overflow: hidden; font-size: 12px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.dsh-ainews__pv-actions { display: flex; flex: none; gap: 4px; }
.dsh-ainews__pv-mode { flex: none; align-self: center; padding: 1px 7px; border-radius: 999px; background: rgba(127,127,127,.16); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 600; white-space: nowrap; }
.dsh-ainews__pv-mode--reader { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.dsh-ainews__icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; appearance: none; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh-ainews__icon:hover { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dsh-ainews__pv-hint { margin: 0; padding: 6px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dsh-ainews__pv-frame { flex: 1; width: 100%; border: 0; background: var(--dsw-alias-bg-base); }
.dsh-ainews__pv-empty { display: flex; flex: 1; align-items: center; justify-content: center; padding: 32px; color: var(--dsw-alias-label-secondary); font-size: 12px; text-align: center; }
/* The panel is a size container, so the split reacts to the column's own width. */
.dsh-ainews { container-type: inline-size; }
@container (max-width: 940px) {
  .dsh-ainews--previewing .dsh-ainews__preview { position: absolute; z-index: 5; inset: 0; border-left: 0; }
}
`

    /** Fetch the panel state. */
    async function fetchState(params) {
      const search = new URLSearchParams()
      for (const [key, value] of Object.entries(params ?? {})) {
        if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
      }
      const query = search.toString()
      const response = await fetch(`${API}/state${query ? `?${query}` : ''}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    /** The locale id used for date and number formatting. */
    function localeId(ctx) {
      try {
        const snapshot = ctx.locale.getLocale()
        if (typeof snapshot === 'string') return snapshot
        if (snapshot && typeof snapshot.id === 'string') return snapshot.id
      } catch {
        /* the locale service may be unavailable */
      }
      return undefined
    }

    function formatTime(value, locale) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
      } catch {
        return date.toLocaleString()
      }
    }

    function formatClock(value, locale) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
      } catch {
        return date.toLocaleTimeString()
      }
    }

    function dayKey(value) {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
    }

    function formatDay(value, locale) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(date)
      } catch {
        return date.toDateString()
      }
    }

    function relativeTime(value, t) {
      if (!value) return ''
      const delta = Date.now() - new Date(value).getTime()
      if (!Number.isFinite(delta) || delta < 0) return ''
      const minutes = Math.floor(delta / 60000)
      if (minutes < 1) return t('justNow')
      if (minutes < 60) return t('minutesAgo', { count: minutes })
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return t('hoursAgo', { count: hours })
      return t('daysAgo', { count: Math.floor(hours / 24) })
    }

    /** The sidebar glyph; the sidebar owns the button, label, and selected state. */
    function PanelIcon({ size }) {
      const edge = size || 16
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 36 36',
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block' },
      }, h('rect', { x: 4.5, y: 12.5, width: 17, height: 17, rx: 3.5, stroke: 'currentColor', strokeWidth: 2.4 }),
        h('path', { d: 'M9 17.5h8M9 21.5h8M9 25.5h5', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }),
        h('path', { d: 'M27.5 3.5l2.1 4.4 4.4 2.1-4.4 2.1-2.1 4.4-2.1-4.4-4.4-2.1 4.4-2.1z', fill: 'currentColor' }))
    }

    /** The unread count rendered at the end of the sidebar row. */
    function PanelBadge({ wide }) {
      const [count, setCount] = useState(0)
      useEffect(() => {
        let active = true
        const load = () => {
          fetchState({ limit: 1 }).then(state => {
            if (active) setCount(state?.stats?.unread ?? 0)
          }).catch(() => { if (active) setCount(0) })
        }
        load()
        const timer = setInterval(() => { if (!document.hidden) load() }, 5 * 60000)
        const shown = () => { if (!document.hidden) load() }
        document.addEventListener('visibilitychange', shown)
        return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', shown) }
      }, [])
      if (!count) return null
      return h('span', {
        className: 'dsh-ainews__badge',
        'aria-hidden': wide ? false : true,
        title: wide ? undefined : String(count),
      }, count > 99 ? '99+' : String(count))
    }

    /** The 14px toolbar glyphs; the frame carries the inherited colour. */
    function Glyph(props) {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block' },
      }, props.children)
    }

    const IconReload = () => h(Glyph, null,
      h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.6-3.7' }),
      h('path', { d: 'M13.4 1.8v3h-3' }))

    const IconExternal = () => h(Glyph, null,
      h('path', { d: 'M9.4 2.6h4v4' }),
      h('path', { d: 'M13.2 2.8 7.6 8.4' }),
      h('path', { d: 'M11.6 9.6v3.2a.8.8 0 0 1-.8.8H3.4a.8.8 0 0 1-.8-.8V5.4a.8.8 0 0 1 .8-.8h3.2' }))

    const IconClose = () => h(Glyph, null,
      h('path', { d: 'M4 4l8 8M12 4l-8 8' }))

    /**
     * The right-hand preview column: the selected article in an in-app frame.
     *
     * The frame carries the same sandbox the shipped Browser tab uses, and no
     * referrer, so a visited page cannot read this application's DOM, storage,
     * or API responses. A site that refuses embedding renders blank; the hint
     * line and the open-in-browser action cover that case.
     */
    function PreviewPane({ item, t, onClose }) {
      const [revision, setRevision] = useState(0)
      const [plan, setPlan] = useState(null)
      const url = item?.url || ''
      const sourceId = item?.sourceId || ''

      // The Host decides how this article can be shown: the live page when the
      // site allows framing, otherwise a reader document from our own origin.
      useEffect(() => {
        let active = true
        setPlan(null)
        if (!url) return () => { active = false }
        fetch(`${API}/embed?url=${encodeURIComponent(url)}`, { cache: 'no-store' })
          .then(response => response.json())
          .then(value => { if (active) setPlan(value) })
          .catch(() => { if (active) setPlan({ ok: false, error: 'embed decision failed' }) })
        return () => { active = false }
      }, [url, revision])

      let host = ''
      try {
        host = url ? new URL(url).host : ''
      } catch {
        host = ''
      }
      const reader = plan?.mode === 'reader'
      const frameSrc = plan?.ok ? plan.src : ''
      // The reader document is served from this application's origin, so its
      // frame must be opaque: no `allow-same-origin`, and no scripts either.
      const sandbox = reader
        ? 'allow-popups allow-popups-to-escape-sandbox'
        : 'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox'
      return h('aside', { className: 'dsh-ainews__preview', 'aria-label': t('previewTitle') },
        h('div', { className: 'dsh-ainews__pv-head' },
          h('div', { className: 'dsh-ainews__pv-meta' },
            h('span', { className: 'dsh-ainews__pv-host' }, host),
            h('span', { className: 'dsh-ainews__pv-title', title: item?.title }, item?.title)),
          h('div', { className: 'dsh-ainews__pv-actions' },
            h('span', {
              className: `dsh-ainews__pv-mode${reader ? ' dsh-ainews__pv-mode--reader' : ''}`,
              title: reader ? (plan?.reason || '') : undefined,
            }, !plan ? t('previewDeciding') : reader ? t('previewReader') : t('previewDirect')),
            h('button', {
              type: 'button', className: 'dsh-ainews__icon', title: t('reload'), 'aria-label': t('reload'),
              onClick: () => setRevision(value => value + 1),
            }, h(IconReload)),
            h('a', {
              className: 'dsh-ainews__icon', href: url || undefined, target: '_blank',
              rel: 'noreferrer noopener', title: t('openExternal'), 'aria-label': t('openExternal'),
            }, h(IconExternal)),
            h('button', {
              type: 'button', className: 'dsh-ainews__icon', title: t('closePreview'),
              'aria-label': t('closePreview'), onClick: onClose,
            }, h(IconClose)))),
        h('p', { className: 'dsh-ainews__pv-hint' }, reader ? (plan?.reason ? `${plan.reason} · ${t('previewHint')}` : t('previewHint')) : t('previewHint')),
        frameSrc
          ? h('iframe', {
            key: revision,
            className: 'dsh-ainews__pv-frame',
            src: frameSrc,
            title: item?.title || t('previewTitle'),
            sandbox,
            referrerPolicy: 'no-referrer',
          })
          : h('div', { className: 'dsh-ainews__pv-empty' }, plan && !plan.ok ? t('previewFailed') : t('previewDeciding')))
    }

    /** One collected item. */
    function ItemRow({ item, source, t, locale, selected, onSelect, onMarkRead }) {
      const stamp = item.publishedAt || item.fetchedAt
      return h('div', {
        className: `dsh-ainews__item${item.read ? '' : ' dsh-ainews__item--unread'}${selected ? ' dsh-ainews__item--selected' : ''}`,
      },
        h('div', { className: 'dsh-ainews__meta' },
          h('span', { className: `dsh-ainews__dot${item.read ? ' dsh-ainews__dot--read' : ''}`, 'aria-hidden': true }),
          h('span', { className: 'dsh-ainews__chip' }, source ? (source.title || source.id) : item.sourceId),
          h('time', { dateTime: stamp || undefined }, formatClock(stamp, locale) || relativeTime(stamp, t)),
          item.author ? h('span', null, item.author) : null),
        h('a', {
          className: 'dsh-ainews__link',
          href: item.url || undefined,
          target: '_blank',
          rel: 'noreferrer noopener',
          title: t('preview'),
          onClick: event => {
            onMarkRead(item)
            // A modifier click keeps the browser's own "open in a new tab".
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            if (!item.url) return
            event.preventDefault()
            onSelect(item)
          },
        }, item.title),
        item.summary ? h('p', { className: 'dsh-ainews__summary' }, item.summary) : null)
    }

    /** The main panel. */
    function NewsPanel(props) {
      const t = props.t || makeT(zh)
      const locale = props.locale
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [query, setQuery] = useState('')
      const [group, setGroup] = useState('')
      const [source, setSource] = useState('')
      const [unreadOnly, setUnreadOnly] = useState(false)
      const [showSources, setShowSources] = useState(false)
      const [preview, setPreview] = useState(null)
      const mounted = useRef(true)
      const loader = useRef(null)

      const load = useCallback(async () => {
        try {
          const value = await fetchState({ q: query, group, source, unread: unreadOnly ? 1 : '', limit: 200 })
          if (!mounted.current) return
          setState(value)
          setError('')
        } catch (failure) {
          if (mounted.current) setError(String(failure?.message ?? failure))
        }
      }, [query, group, source, unreadOnly])

      loader.current = load

      // Mount once: mark the panel live, fetch immediately, then poll.
      useEffect(() => {
        mounted.current = true
        const run = () => { void loader.current?.() }
        run()
        const timer = setInterval(() => { if (!document.hidden) run() }, POLL_MS)
        const shown = () => { if (!document.hidden) run() }
        document.addEventListener('visibilitychange', shown)
        return () => {
          mounted.current = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', shown)
        }
      }, [])

      // A debounce keeps typing from flooding the Host with searches.
      const firstRun = useRef(true)
      useEffect(() => {
        if (firstRun.current) {
          firstRun.current = false
          return undefined
        }
        const timer = setTimeout(() => { void load() }, 250)
        return () => clearTimeout(timer)
      }, [query, group, source, unreadOnly, load])

      const collect = useCallback(async () => {
        setBusy(true)
        try {
          const response = await fetch(`${API}/refresh`, { method: 'POST', cache: 'no-store' })
          const value = await response.json()
          if (mounted.current) {
            setState(value)
            setError(value?.ok ? '' : String(value?.error ?? 'refresh failed'))
          }
        } catch (failure) {
          if (mounted.current) setError(String(failure?.message ?? failure))
        } finally {
          if (mounted.current) setBusy(false)
        }
      }, [])

      const markAllRead = useCallback(async () => {
        try {
          const response = await fetch(`${API}/read`, {
            method: 'POST',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
          const value = await response.json()
          if (mounted.current && value?.ok) setState(value)
        } catch {
          /* the next poll reconciles */
        }
      }, [])

      const markOne = useCallback(item => {
        if (!item || item.read) return
        setState(previous => previous ? { ...previous, items: previous.items.map(row => row.id === item.id ? { ...row, read: true } : row) } : previous)
        void fetch(`${API}/read`, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ids: [item.id] }),
        }).catch(() => { /* the next poll reconciles */ })
      }, [])

      // Selecting a row previews it on the right and marks it read.
      const select = useCallback(item => {
        markOne(item)
        setPreview(item)
      }, [markOne])

      const closePreview = useCallback(() => setPreview(null), [])

      const sourceById = useMemo(() => {
        const map = {}
        for (const row of state?.sources ?? []) map[row.id] = row
        return map
      }, [state])

      const sections = useMemo(() => {
        const groups = []
        const index = new Map()
        const today = dayKey(new Date().toISOString())
        const yesterdayDate = new Date()
        yesterdayDate.setDate(yesterdayDate.getDate() - 1)
        const yesterday = dayKey(yesterdayDate.toISOString())
        for (const item of state?.items ?? []) {
          const stamp = item.publishedAt || item.fetchedAt
          const key = dayKey(stamp) || 'unknown'
          if (!index.has(key)) {
            const label = key === today ? t('today') : key === yesterday ? t('yesterday') : formatDay(stamp, locale) || key
            const section = { key, label, items: [] }
            index.set(key, section)
            groups.push(section)
          }
          index.get(key).items.push(item)
        }
        return groups
      }, [state, locale, t])

      const stats = state?.stats
      const subtitle = state?.lastRefreshAt
        ? `${t('lastRefresh', { time: formatTime(state.lastRefreshAt, locale) })}${state.nextRefreshAt ? ` · ${t('nextRefresh', { time: formatTime(state.nextRefreshAt, locale) })}` : ''}`
        : t('neverRefreshed')

      return h('div', { className: 'dsh-ainews' },
        h('style', { id: STYLE_ID }, CSS),
        h('header', { className: 'dsh-ainews__head' },
          h('div', null,
            h('h1', { className: 'dsh-ainews__title' }, t('title')),
            h('p', { className: 'dsh-ainews__sub' },
              subtitle,
              stats ? ` · ${t('items', { count: stats.total })} · ${t('unread', { count: stats.unread })}` : '')),
          h('div', { className: 'dsh-ainews__actions' },
            h('button', { type: 'button', className: 'dsh-ainews__btn', onClick: () => void markAllRead(), disabled: busy }, t('markAllRead')),
            h('button', { type: 'button', className: 'dsh-ainews__btn dsh-ainews__btn--primary', onClick: () => void collect(), disabled: busy },
              busy ? t('refreshing') : t('refresh')))),

        h('div', { className: 'dsh-ainews__bar' },
          h('input', {
            className: 'dsh-ainews__search',
            type: 'search',
            value: query,
            placeholder: t('search'),
            'aria-label': t('search'),
            onChange: event => setQuery(event.target.value),
          }),
          h('select', { className: 'dsh-ainews__select', value: group, 'aria-label': t('allGroups'), onChange: event => setGroup(event.target.value) },
            h('option', { value: '' }, t('allGroups')),
            ...(state?.groups ?? []).map(entry => h('option', { key: entry.id, value: entry.id },
              (locale || '').startsWith('zh') ? entry.zh : entry.en))),
          h('select', { className: 'dsh-ainews__select', value: source, 'aria-label': t('allSources'), onChange: event => setSource(event.target.value) },
            h('option', { value: '' }, t('allSources')),
            ...(state?.sources ?? []).filter(row => row.enabled).map(row => h('option', { key: row.id, value: row.id },
              (locale || '').startsWith('zh') ? row.title : row.titleEn))),
          h('label', { className: 'dsh-ainews__check' },
            h('input', { type: 'checkbox', checked: unreadOnly, onChange: event => setUnreadOnly(event.target.checked) }),
            t('unreadOnly'))),

        h('div', { className: `dsh-ainews__layout${preview ? ' dsh-ainews--previewing' : ''}` },
          h('div', { className: 'dsh-ainews__list' },
          error ? h('div', { className: 'dsh-ainews__error', role: 'alert' },
            h('strong', null, t('errorTitle')),
            h('p', null, t('errorBody')),
            h('button', { type: 'button', className: 'dsh-ainews__btn', onClick: () => void load() }, t('retry'))) : null,

          state?.sources?.length ? h('div', { className: 'dsh-ainews__src-head' },
            h('span', { className: 'dsh-ainews__src-title' }, t('sourcesHeading')),
            h('button', { type: 'button', className: 'dsh-ainews__btn', onClick: () => setShowSources(value => !value) },
              showSources ? t('sourcesHide') : t('sourcesToggle', { count: state.sources.length }))) : null,

          showSources ? h('div', { className: 'dsh-ainews__src-list' },
            ...(state?.sources ?? []).map(row => {
              const status = row.status
              const failed = status && status.ok === false
              const ok = status && status.ok === true
              const text = !row.enabled ? t('sourcePending')
                : failed ? t('sourceFailed', { error: status.error || `HTTP ${status.status}` })
                : ok ? t('sourceOk', { count: status.count ?? 0, ms: status.ms ?? 0 })
                : t('sourcePending')
              return h('div', { className: 'dsh-ainews__src', key: row.id },
                h('div', { className: 'dsh-ainews__src-name' },
                  h('a', { href: row.url, target: '_blank', rel: 'noreferrer noopener', className: 'dsh-ainews__link', style: { margin: 0, fontSize: 12 } },
                    (locale || '').startsWith('zh') ? row.title : row.titleEn),
                  !row.enabled ? h('span', { className: 'dsh-ainews__chip dsh-ainews__off' }, 'off') : null),
                row.note ? h('p', { className: 'dsh-ainews__src-note' }, row.note) : null,
                h('div', { className: `dsh-ainews__src-state ${failed ? 'dsh-ainews__src-state--bad' : ok ? 'dsh-ainews__src-state--ok' : ''}` }, text))
            })) : null,

          !error && (!state || (state.items ?? []).length === 0)
            ? h('div', { className: 'dsh-ainews__empty' }, state ? t('emptyFiltered') : t('empty'))
            : null,

          ...sections.map(section => h('section', { key: section.key },
            h('div', { className: 'dsh-ainews__day' }, section.label),
            ...section.items.map(item => h(ItemRow, {
              key: item.id,
              item,
              source: sourceById[item.sourceId],
              t,
              locale,
              selected: preview?.id === item.id,
              onSelect: select,
              onMarkRead: markOne,
            }))))),

          preview ? h(PreviewPane, { item: preview, t, onClose: closePreview }) : null))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-ai-news: dictionaries')
        const t = ctx.locale.bind(NS)
        const locale = localeId(ctx)

        const guard = (slot, register) => {
          try {
            return ctx.slots.inject(slot, register)
          } catch (error) {
            if (ctx.logger) ctx.logger.warn(`dsh-ai-news: ${slot} registration skipped: ${String(error?.message ?? error)}`)
            return () => {}
          }
        }

        ctx.effect(() => guard('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          locale: NS,
          label: () => t('panel'),
        }, PanelIcon)), 'dsh-ai-news: sidebar entry')

        ctx.effect(() => guard('sidebar.panellist.trailing', () => ctx.slots.register({
          name: 'sidebar.panellist.trailing',
          id: PANEL_ID,
          order: 30,
          locale: NS,
        }, PanelBadge)), 'dsh-ai-news: sidebar badge')

        ctx.effect(() => guard('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, function Mounted(props) {
          return h(NewsPanel, { ...props, locale })
        })), 'dsh-ai-news: main panel')
      },
    }
  },
})
