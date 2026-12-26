# AI News — DSH bundle

English | [中文](README.zh.md)

A left-sidebar **AI News** entry that collects the newest AI items from a
catalogue of RSS/Atom sources once a day and lists them in the main column.

## Install

Requires DSH `0.3.0` or newer (`engines.dsh` is `^0.3.0-rc.4`).

```sh
git clone https://github.com/never-give-up-cn/dsh-ai-news.git
```

Then open **Plugins**, choose **Add plugin**, pick **Local directory**, and point
it at the cloned folder. The **AI News** entry appears in the left sidebar.

Alternatively add the directory to the profile's bundle list
(`dsh.profile.bundles` gains `@local/dsh-ai-news`, and `dependencies` gains
`"@local/dsh-ai-news": "link:<directory>"`) and restart.

Click **Collect now** in the panel for the first sweep; after that it collects
every day at 08:00 by default.

## What it does

- **Collects daily.** At a local time you choose (default 08:00), the Host
  fetches every enabled source and merges what is new. A start that is older
  than `staleHours` (default 6) triggers a catch-up sweep, so a machine that
  was off overnight still gets that morning's news.
- **Lists by day.** The panel groups items under *Today* / *Yesterday* / a
  dated heading, newest first, and shows the source, author, time, and a short
  summary for each.
- **Previews on the right.** Clicking a headline embeds that page in a column
  on the right of the panel, so the list stays in view. The preview toolbar
  reloads it, opens it in your system browser, or closes it; when the panel is
  narrow the preview covers it and the close control stays available.
  Ctrl-click (Cmd-click on macOS) a headline to keep opening it in a new tab.
  The frame uses the same sandbox as DSH's built-in Browser and sends no
  referrer.
- **Filters.** Search titles and summaries, narrow to one source group or one
  source, and switch on **Unread only**. The sidebar row carries the unread
  count as a badge.
- **Shows source health.** Expanding **Sources** lists every configured feed
  with its last result — item count and latency when it worked, the error when
  it did not — so a source that stops answering is visible rather than silent.
- **Persists.** Items live in `<profile>/ai-news/state.json` and survive a
  restart. Retention defaults to the newest 2000 items, at most 30 per source,
  and 14 days old.

## Sources

The built-in catalogue holds 24 feeds across five groups. Every one was probed
against the live network before shipping; a source that fails is reported in
the panel and never stops the others.

| Group | Sources |
| --- | --- |
| Aggregators | Hacker News front page, Hacker News · AI, Lobsters |
| Vendors | OpenAI News, NVIDIA Blog, AWS ML Blog, Together AI, Replicate, The GitHub Blog |
| Research | arXiv cs.AI, Microsoft Research, Berkeley BAIR, Apple ML Research, MIT Technology Review · AI |
| Press | TechCrunch · AI, The Verge · AI, Wired · AI, Ars Technica, MarkTechPost, Towards Data Science, Simon Willison |
| 中文 | 爱范儿, 少数派, 虎嗅 |

### Adding or replacing sources

Set `sources` in the profile's `cordis.patch.yml` on the `ai-news` row. A
non-empty list replaces the built-in catalogue entirely:

```yaml
- id: ai-news
  name: '@local/dsh-ai-news'
  config:
    sources:
      - id: my-feed
        title: 我的订阅
        url: https://example.com/feed.xml
        group: media      # aggregator | vendor | research | media | cn
        lang: zh          # zh | en | multi
        note: 为什么订阅它
```

## Configuration

Every field is optional; the defaults below apply when a row omits it.

| Field | Default | Meaning |
| --- | --- | --- |
| `autoRefresh` | `true` | Collect on a daily schedule. |
| `dailyHour` / `dailyMinute` | `8` / `0` | Local time of the daily sweep. |
| `staleHours` | `6` | Catch up at start when the last sweep is older; `0` always catches up. |
| `maxItems` | `2000` | Newest items retained across restarts. |
| `perSourceLimit` | `30` | Items kept per source per sweep, newest first. |
| `maxAgeDays` | `14` | Drop items published longer ago; `0` disables the age filter. |
| `timeoutMs` | `20000` | Per-source fetch timeout. |
| `concurrency` | `6` | Sources fetched at once. |
| `statePath` | `<profile>/ai-news/state.json` | Where the store is written. |
| `sources` | built-in catalogue | Custom source list; replaces the catalogue. |

## How it works

- `index.js` — config normalization, the daily timer, the startup catch-up.
- `lib/feeds.js` — the built-in source catalogue and group labels.
- `lib/parse.js` — a dependency-free RSS 2.0 / Atom 1.0 / JSON Feed reader.
  It accepts CDATA, HTML-escaped Atom summaries, relative links, and RFC 822 or
  ISO 8601 dates, and returns an empty list rather than throwing on a broken
  feed.
- `lib/collector.js` — the bounded-concurrency sweep; concurrent callers share
  one run, and each source's newest items are trimmed before merging.
- `lib/store.js` — the item index and its atomic JSON mirror.
- `lib/server.js` — the `/ai-news/api/` routes (`health`, `state`, `sources`,
  `refresh`, `read`, `embed`, `reader`), same-origin only.
- `lib/reader.js` — reader mode: target validation (refusing `file:`, embedded
  credentials, loopback and private addresses), the `X-Frame-Options` / CSP
  `frame-ancestors` decision, a whitelist HTML sanitizer, and article
  extraction.
- `client.js` — the sidebar entry, the unread badge, the panel, and the preview.

## Preview and reader mode

The preview is an iframe inside the panel, not a right-sidebar Browser tab.
The right sidebar renders its Session content only while the conversation
panel is active (`RightbarRoot.tsx` gates visibility on
`activePanelId === null`), so a Browser tab opened from the AI News panel
would not be visible; the preview therefore lives inside the panel.

A site that sends `X-Frame-Options` or a CSP `frame-ancestors` that excludes
the panel cannot be embedded in an iframe by any means the browser allows.
**Reader mode** covers that case: the Host fetches the page, extracts the
article, and serves an inert document from its own origin, so the preview
still works without opening an external browser. The toolbar labels it
*Reader mode* and states the reason.

Reader mode is **extraction, not a proxy**: site styling, comments, video, and
anything behind a login are lost; text and image links are kept. It is for
reading an article, not for using a site.

Two properties keep it safe:

- The Host fetches pages on the user's behalf, so the target guard refuses
  `file:`, embedded credentials, and loopback or private addresses. DNS
  rebinding remains a theoretical bypass.
- The reader document is served from this application's origin, so its frame
  sandbox has neither `allow-same-origin` nor `allow-scripts` — even a bug in
  the sanitizer would not expose the application's DOM or storage.

## Notes and limits

- The plugin reads the configured feeds and sends nothing else anywhere. It
  adds no model request and no tool.
- Turning the bundle off removes the sidebar entry and the panel; the state
  file stays until you delete it.
- `hn-ai` and `github-blog` occasionally answer with a 502 or drop the
  connection. The panel reports them as failed and the next sweep retries.
- The route is declared `auth: 'anonymous'` because the panel is served by the
  same Web server and calls it with a relative `fetch`; the handler enforces
  the same-origin check itself.

## Development

```sh
node --test test/
```

`test/host.test.mjs` covers the feed reader, the store, per-source trimming,
config normalization, and one live sweep. `test/reader.test.mjs` covers the
target guard, the framing decision, and the sanitizer — including assertions
that no script, no event handler, and no `javascript:` URL survives.

The live sweep needs at least one source to answer, and the live reader test
skips itself when the network is unreachable. Everything else runs offline.
