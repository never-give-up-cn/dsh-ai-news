# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-12-26

First release.

### Added

- A left-sidebar **AI News** entry with an unread-count badge, and a main panel
  that lists the collected items grouped by day.
- A built-in catalogue of **24 RSS/Atom sources** across five groups —
  aggregators, vendors, research, press, and Chinese outlets — each probed
  against the live network before shipping.
- A **daily sweep** at a configurable local time, plus a catch-up sweep when the
  previous one is older than `staleHours`, and an on-demand **Collect now**.
- **Search** over titles and summaries, filtering by source group or by one
  source, and an **Unread only** switch.
- A **Sources** view showing every configured feed with its last result — item
  count and latency on success, the error on failure — so a dead source is
  visible rather than silent.
- **Right-hand preview**: clicking a headline embeds the page in a column beside
  the list. Ctrl/Cmd-click still opens a new tab.
- **Reader mode**: when a site refuses embedding through `X-Frame-Options` or a
  CSP `frame-ancestors` that excludes the panel, the Host fetches the page,
  extracts the article, and serves an inert document from its own origin, so the
  preview still works without an external browser.
- A dependency-free **RSS 2.0 / Atom 1.0 / JSON Feed** reader that tolerates
  CDATA, HTML-escaped Atom summaries, relative links, and both RFC 822 and
  ISO 8601 dates, and returns an empty list rather than throwing on a broken
  feed.
- An item store persisted to `<profile>/ai-news/state.json` with atomic writes,
  retention limits, and read-state tracking.
- A same-origin-only JSON API under `/ai-news/api/`.
- English and Chinese display metadata and panel copy.
- A test suite covering the feed reader, the store, per-source trimming, config
  normalization, the sanitizer, and a live sweep (`node --test test/`).

### Security

- Reader mode validates every target before the Host fetches it: `http`/`https`
  only, no embedded credentials, no loopback or private addresses (including
  cloud metadata endpoints).
- The reader sanitizer is a whitelist tokenizer; scripts, styles, forms,
  iframes, media, and every event handler are dropped, and `href`/`src` are
  restricted to http(s). The reader frame is also opaque — no
  `allow-same-origin` and no `allow-scripts`.
- The API refuses cross-site requests via `Sec-Fetch-Site`, `Origin`, and a
  loopback fallback.

[1.0.0]: https://github.com/never-give-up-cn/dsh-ai-news/releases/tag/v1.0.0
