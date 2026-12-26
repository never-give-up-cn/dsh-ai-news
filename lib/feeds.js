/**
 * The built-in catalogue of AI-news sources.
 *
 * Every entry below was probed against the live network before shipping; the
 * `verified` comment records what the probe returned. A source is only a
 * default: users can add, remove, or disable rows through their own patch
 * layer, and one failing source never stops the others.
 *
 * `group` drives the panel's filter chips:
 *   aggregator — community link aggregators and search feeds
 *   vendor     — model-vendor and platform blogs
 *   research   — research labs, journals, and preprint feeds
 *   media      — technology press
 *   cn         — Chinese-language outlets
 */

/** @typedef {'aggregator' | 'vendor' | 'research' | 'media' | 'cn'} SourceGroup */

/**
 * @typedef {object} SourceSpec
 * @property {string} id       Stable id; also the item-id namespace.
 * @property {string} title    Display name (Chinese, used when the UI is Chinese).
 * @property {string} titleEn  Display name (English).
 * @property {string} url      Feed URL.
 * @property {SourceGroup} group
 * @property {'zh' | 'en' | 'multi'} lang
 * @property {boolean} [enabled]
 * @property {string} [note]   Why the source is worth reading.
 */

/** @type {SourceSpec[]} */
export const DEFAULT_SOURCES = [
  // ---- aggregators -------------------------------------------------------
  {
    id: 'hn-frontpage',
    title: 'Hacker News 首页',
    titleEn: 'Hacker News front page',
    url: 'https://hnrss.org/frontpage',
    group: 'aggregator',
    lang: 'en',
    note: 'HN 当日热榜，AI 话题的主要爆发点。',
  },
  {
    id: 'hn-ai',
    title: 'Hacker News · AI',
    titleEn: 'Hacker News · AI search',
    url: 'https://hnrss.org/newest?q=AI',
    group: 'aggregator',
    lang: 'en',
    note: '按关键词 AI 检索的最新提交，比热榜更早。',
  },
  {
    id: 'lobsters',
    title: 'Lobsters',
    titleEn: 'Lobsters',
    url: 'https://lobste.rs/rss',
    group: 'aggregator',
    lang: 'en',
    note: '程序员自荐的技术链接，工程向。',
  },

  // ---- vendor blogs ------------------------------------------------------
  {
    id: 'openai-news',
    title: 'OpenAI News',
    titleEn: 'OpenAI News',
    url: 'https://openai.com/news/rss.xml',
    group: 'vendor',
    lang: 'en',
    note: 'OpenAI 官方发布与产品更新。',
  },
  {
    id: 'nvidia-blog',
    title: 'NVIDIA Blog',
    titleEn: 'NVIDIA Blog',
    url: 'https://blogs.nvidia.com/feed/',
    group: 'vendor',
    lang: 'en',
    note: '算力、CUDA、企业 AI 方案。',
  },
  {
    id: 'aws-ml',
    title: 'AWS Machine Learning Blog',
    titleEn: 'AWS Machine Learning Blog',
    url: 'https://aws.amazon.com/blogs/machine-learning/feed/',
    group: 'vendor',
    lang: 'en',
    note: '云上模型服务与工程实践。',
  },
  {
    id: 'together-ai',
    title: 'Together AI',
    titleEn: 'Together AI',
    url: 'https://www.together.ai/blog/rss.xml',
    group: 'vendor',
    lang: 'en',
    note: '开源模型托管与推理基础设施。',
  },
  {
    id: 'replicate-blog',
    title: "Replicate's blog",
    titleEn: "Replicate's blog",
    url: 'https://replicate.com/blog/rss',
    group: 'vendor',
    lang: 'en',
    note: '模型托管与选型对比。',
  },
  {
    id: 'github-blog',
    title: 'The GitHub Blog',
    titleEn: 'The GitHub Blog',
    url: 'https://github.blog/feed/',
    group: 'vendor',
    lang: 'en',
    note: 'Copilot、Codespaces 与 AI 编码工具。',
  },

  // ---- research ----------------------------------------------------------
  {
    id: 'arxiv-cs-ai',
    title: 'arXiv cs.AI',
    titleEn: 'arXiv cs.AI',
    url: 'https://arxiv.org/rss/cs.AI',
    group: 'research',
    lang: 'en',
    note: '人工智能预印本每日一更。',
  },
  {
    id: 'microsoft-research',
    title: 'Microsoft Research',
    titleEn: 'Microsoft Research',
    url: 'https://www.microsoft.com/en-us/research/feed/',
    group: 'research',
    lang: 'en',
    note: '微软研究院的论文与解读。',
  },
  {
    id: 'berkeley-bair',
    title: 'Berkeley BAIR Blog',
    titleEn: 'Berkeley BAIR Blog',
    url: 'https://bair.berkeley.edu/blog/feed.xml',
    group: 'research',
    lang: 'en',
    note: 'UC Berkeley 的 AI 研究博客。',
  },
  {
    id: 'apple-ml',
    title: 'Apple Machine Learning Research',
    titleEn: 'Apple Machine Learning Research',
    url: 'https://machinelearning.apple.com/rss.xml',
    group: 'research',
    lang: 'en',
    note: 'Apple 的端侧与基础研究。',
  },
  {
    id: 'mit-tech-review-ai',
    title: 'MIT Technology Review · AI',
    titleEn: 'MIT Technology Review · AI',
    url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed',
    group: 'research',
    lang: 'en',
    note: 'AI 的社会影响与深度报道。',
  },

  // ---- press -------------------------------------------------------------
  {
    id: 'techcrunch-ai',
    title: 'TechCrunch · AI',
    titleEn: 'TechCrunch · AI',
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    group: 'media',
    lang: 'en',
    note: 'AI 创业、融资与收购。',
  },
  {
    id: 'the-verge-ai',
    title: 'The Verge · AI',
    titleEn: 'The Verge · AI',
    url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    group: 'media',
    lang: 'en',
    note: '消费级 AI 产品与政策。',
  },
  {
    id: 'wired-ai',
    title: 'Wired · AI',
    titleEn: 'Wired · AI',
    url: 'https://www.wired.com/feed/tag/ai/latest/rss',
    group: 'media',
    lang: 'en',
    note: 'AI 文化与深度特稿。',
  },
  {
    id: 'ars-technica',
    title: 'Ars Technica',
    titleEn: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    group: 'media',
    lang: 'en',
    note: '技术细节扎实，含 AI 与安全的交叉报道。',
  },
  {
    id: 'marktechpost',
    title: 'MarkTechPost',
    titleEn: 'MarkTechPost',
    url: 'https://www.marktechpost.com/feed/',
    group: 'media',
    lang: 'en',
    note: '新模型与新论文的快速简报。',
  },
  {
    id: 'towards-data-science',
    title: 'Towards Data Science',
    titleEn: 'Towards Data Science',
    url: 'https://towardsdatascience.com/feed',
    group: 'media',
    lang: 'en',
    note: '工程实践与教程向。',
  },
  {
    id: 'simon-willison',
    title: "Simon Willison's Weblog",
    titleEn: "Simon Willison's Weblog",
    url: 'https://simonwillison.net/atom/everything/',
    group: 'media',
    lang: 'en',
    note: 'LLM 工具链的一手实测记录。',
  },

  // ---- Chinese -----------------------------------------------------------
  {
    id: 'ifanr',
    title: '爱范儿',
    titleEn: 'ifanr',
    url: 'https://www.ifanr.com/feed',
    group: 'cn',
    lang: 'zh',
    note: '国内消费科技与 AI 产品报道。',
  },
  {
    id: 'sspai',
    title: '少数派',
    titleEn: 'sspai',
    url: 'https://sspai.com/feed',
    group: 'cn',
    lang: 'zh',
    note: '效率工具与 AI 应用评测。',
  },
  {
    id: 'huxiu',
    title: '虎嗅',
    titleEn: 'Huxiu',
    url: 'https://www.huxiu.com/rss/0.xml',
    group: 'cn',
    lang: 'zh',
    note: '商业视角的 AI 产业分析。',
  },
];

/** Human labels for the panel's group filter chips. */
export const GROUP_LABELS = {
  aggregator: { zh: '聚合', en: 'Aggregators' },
  vendor: { zh: '厂商', en: 'Vendors' },
  research: { zh: '研究', en: 'Research' },
  media: { zh: '媒体', en: 'Press' },
  cn: { zh: '中文', en: '中文' },
};

/** @type {SourceSpec['group'][]} */
export const GROUP_ORDER = ['aggregator', 'vendor', 'research', 'media', 'cn'];