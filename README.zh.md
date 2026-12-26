# AI 资讯 — DSH 插件

[English](README.md) | 中文

在左侧栏增加一个 **AI 资讯** 入口，每天自动收集各 AI 信息来源的最新内容，并在主区域列出。

## 安装

要求 DSH `0.3.0` 及以上（`engines.dsh` 为 `^0.3.0-rc.4`）。

```sh
git clone https://github.com/never-give-up-cn/dsh-ai-news.git
```

然后在 **插件** 页面点 **添加插件**，选择 **本地目录**，指向 clone 下来的目录。
插件装好后，左侧栏会出现「AI 资讯」入口。

也可以直接把目录放进 profile 的 bundle 列表（`dsh.profile.bundles` 加 `@local/dsh-ai-news`，
并在 `dependencies` 里加 `"@local/dsh-ai-news": "link:<目录>"`），下次启动生效。

装好后点面板里的 **立即收集** 抓第一次；之后每天 08:00 自动抓一次。

## 功能

- **每天收集。** 在本地时间（默认 08:00）抓取所有启用的来源，只合入新内容。若上次抓取早于 `staleHours`（默认 6 小时），启动时会补抓一次，所以隔夜的资讯不会漏掉。
- **按天分组。** 面板按“今天 / 昨天 / 具体日期”分组，新的在前，每条显示来源、作者、时间和摘要。
- **右侧预览。** 点击任意标题，该网页会以 iframe 内嵌在面板右侧，不必离开列表。预览工具栏可以重新加载、在系统浏览器中打开、或关闭预览；面板变窄时预览覆盖整个面板，关闭按钮始终可用。按住 Ctrl（macOS 为 Cmd）点击标题仍然在新标签页打开原文。预览使用与 DSH 内置浏览器相同的沙箱，且不发送 referrer。
- **筛选。** 可按标题与摘要搜索，按来源分组或单个来源筛选，勾选“只看未读”。侧栏入口右侧显示未读条数。
- **来源状态。** 展开“信息来源”可以看到每个来源最近一次抓取的结果——成功时显示条数与耗时，失败时显示错误——某个源失效会直接标出来，而不是悄悄没有内容。
- **持久化。** 内容保存在 `<profile>/ai-news/state.json`，重启后仍在。默认保留最新 2000 条、每个来源最多 30 条、只收 14 天内的内容。

## 信息来源

内置目录共 24 个订阅源，分五组。每个源在发布前都实际抓取验证过；某个源失败只会在面板里标红，不会影响其他源。

| 分组 | 来源 |
| --- | --- |
| 聚合 | Hacker News 首页、Hacker News · AI、Lobsters |
| 厂商 | OpenAI News、NVIDIA Blog、AWS ML Blog、Together AI、Replicate、The GitHub Blog |
| 研究 | arXiv cs.AI、微软研究院、Berkeley BAIR、Apple ML Research、MIT Technology Review · AI |
| 媒体 | TechCrunch · AI、The Verge · AI、Wired · AI、Ars Technica、MarkTechPost、Towards Data Science、Simon Willison |
| 中文 | 爱范儿、少数派、虎嗅 |

### 添加或替换来源

在 profile 的 `cordis.patch.yml` 中给 `ai-news` 这一行配置 `sources`。非空列表会**整体替换**内置目录：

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

## 配置项

所有字段都可以省略，省略时使用下表默认值。

| 字段 | 默认 | 含义 |
| --- | --- | --- |
| `autoRefresh` | `true` | 是否按天定时抓取。 |
| `dailyHour` / `dailyMinute` | `8` / `0` | 每天抓取的本地时间。 |
| `staleHours` | `6` | 启动时距上次抓取超过这么久就补抓；`0` 表示总是补。 |
| `maxItems` | `2000` | 最多保留多少条。 |
| `perSourceLimit` | `30` | 每个来源每次最多收多少条（按时间取最新）。 |
| `maxAgeDays` | `14` | 丢弃发布时间超过多少天的条目；`0` 表示不丢弃。 |
| `timeoutMs` | `20000` | 单个来源的抓取超时。 |
| `concurrency` | `6` | 同时抓取的来源数量。 |
| `statePath` | `<profile>/ai-news/state.json` | 状态文件路径。 |
| `sources` | 内置目录 | 自定义来源列表，会整体替换内置目录。 |

## 实现

- `index.js` — 配置归一化、每日定时器、启动补抓。
- `lib/feeds.js` — 内置来源目录与分组标签。
- `lib/parse.js` — 无依赖的 RSS 2.0 / Atom 1.0 / JSON Feed 解析器。支持 CDATA、Atom 中被转义的 HTML 摘要、相对链接，以及 RFC 822 与 ISO 8601 两种日期；遇到坏源返回空列表而不是抛错。
- `lib/collector.js` — 并发受限的抓取流程；并发调用共用同一次抓取，每个来源在合入前先按时间裁剪。
- `lib/store.js` — 条目标引与其原子写入的 JSON 镜像。
- `lib/server.js` — `/ai-news/api/` 路由（`health`、`state`、`sources`、`refresh`、`read`），仅接受同源请求。
- `lib/reader.js` — 阅读模式：目标校验（拒绝 `file:`、内嵌口令、回环与内网地址）、`X-Frame-Options` / CSP `frame-ancestors` 判定、白名单 HTML 清洗器、正文提取。
- `client.js` — 侧栏入口、未读角标、面板与右侧预览。

## 预览与阅读模式

预览是面板内的 iframe，不是右侧栏的内置 Browser 标签页。右侧栏的会话内容只在会话面板激活时渲染（`RightbarRoot.tsx` 用 `activePanelId === null` 判断可见性），在“AI 资讯”面板上打开 Browser 标签页是看不见的，所以预览放在面板内部。

站点用 `X-Frame-Options` 或 CSP `frame-ancestors` 拒绝内嵌时（TechCrunch、Wired、OpenAI News 等都是这样），iframe 里没有任何办法绕过——这是浏览器策略。**阅读模式**覆盖这种情况：Host 抓取该页、提取正文，从 DSH 自己的源返回一份**无脚本**的文档，预览照常显示，不需要打开外置浏览器。工具栏上的“阅读模式”标签会说明原因。

阅读模式是**正文提取**，不是原样代理：会丢站点样式、评论、视频与需要登录的内容，图片和文字链接保留。它适合“读这篇文章”，不适合“用这个站点”。

两点保证它的安全：

- Host 会替用户抓取外网页面，因此目标校验拒绝了 `file:`、内嵌口令、回环与内网地址。DNS rebinding 仍是一个理论上的绕过面。
- 阅读文档由 DSH 源提供，所以它的 iframe 沙箱**不含** `allow-same-origin` 也不含 `allow-scripts`——即使清洗器有疏漏，文档也拿不到本应用的 DOM 或存储。

## 说明与限制

- 插件只读取配置的订阅源，不会把任何数据发往别处；不产生模型请求，也不注册工具。
- 关闭该 bundle 会移除侧栏入口和面板，已保存的文件会保留到你手动删除。
- `hn-ai` 与 `github-blog` 偶尔返回 502 或断连。面板会标为失败，下次抓取自动重试。
- 路由声明为 `auth: 'anonymous'`，因为面板由同一个 Web 服务提供、用相对路径 `fetch` 调用；同源校验由处理器自己执行。

## 开发

```sh
node --test test/
```

`test/host.test.mjs` 覆盖解析器、存储、按源裁剪、配置归一化，以及一次真实抓取。`test/reader.test.mjs` 覆盖目标校验、framing 判定与清洗器——包括“脚本、事件处理器、`javascript:` 都不残留”的断言。

真实抓取需要至少一个源可达；真实页面的阅读测试在网络不可达时会自行跳过。其余测试离线可跑。
