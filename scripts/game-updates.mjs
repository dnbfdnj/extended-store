/**
 * Extended game update auto-poster.
 *
 * Watches free news feeds for Fortnite, Rust, Minecraft and Roblox only, then
 * posts new items to the single #game-updates channel with the matching ping role.
 * Other games are ignored on purpose.
 * Recent Discord messages are used as the "already posted" list, so it keeps
 * working after restarts and on stateless hosts such as GitHub Actions.
 *
 * The status board updates itself: every game starts green (Undetectable).
 * A new post for a game changes that card to orange (Use at Risk). After
 * STATUS_RISK_HOURS (default 24) with no new post, the card goes back to green.
 * Red (Detected) is never set or cleared automatically.
 *
 * Uses DISCORD_BOT_TOKEN. The server is found from DISCORD_GUILD_ID, or from
 * the bot's guild list when DISCORD_GUILD_ID is not set.
 */

const DEFAULT_API_BASE = 'https://discord.com/api/v10';
const USER_AGENT = 'ExtendedUpdates/1.0 (+https://extended-store.netlify.app)';

// All update posts go to one channel. Each game still has its own ping role.
const UPDATE_CHANNEL_NAME = 'game-updates';

export const UPDATE_CHANNELS = {
  fortnite: {
    label: 'Fortnite',
    channelName: UPDATE_CHANNEL_NAME,
    roleName: 'Fortnite Updates',
    color: 0xb26bff,
  },
  rust: {
    label: 'Rust',
    channelName: UPDATE_CHANNEL_NAME,
    roleName: 'Rust Updates',
    color: 0xd06a3a,
  },
  minecraft: {
    label: 'Minecraft',
    channelName: UPDATE_CHANNEL_NAME,
    roleName: 'Minecraft Updates',
    color: 0x7bbf7b,
  },
  roblox: {
    label: 'Roblox',
    channelName: UPDATE_CHANNEL_NAME,
    roleName: 'Roblox Updates',
    color: 0xe05a5a,
  },
};


/**
 * Game list. channel is the status card and ping role key for the game.
 * Only these four games the store sells are tracked: Fortnite, Rust, Minecraft
 * and Roblox. Every other game is ignored. All posts go to #game-updates.
 */
export const GAMES = [
  {
    id: 'fortnite',
    name: 'Fortnite',
    channel: 'fortnite',
    sources: [
      { type: 'fortnite-news', label: 'Fortnite official news' },
      { type: 'epic-status', label: 'Epic Games status' },
    ],
  },
  {
    id: 'rust',
    name: 'Rust',
    channel: 'rust',
    sources: [{ type: 'rss', url: 'https://rust.facepunch.com/rss/news', label: 'Facepunch' }],
  },
  {
    id: 'minecraft',
    name: 'Minecraft',
    channel: 'minecraft',
    sources: [{ type: 'mojang-patch-notes', label: 'Minecraft Java patch notes' }],
  },
  {
    id: 'roblox',
    name: 'Roblox',
    channel: 'roblox',
    sources: [{ type: 'roblox-release-notes', label: 'Roblox release notes' }],
  },
];

export const STATUS_GAMES = {
  fortnite: { label: 'Fortnite' },
  rust: { label: 'Rust' },
  minecraft: { label: 'Minecraft' },
  roblox: { label: 'Roblox' },
};

export const TOOL_STATUSES = {
  undetectable: {
    label: 'Undetectable',
    emoji: '🟢',
    color: 0x3fb984,
    text: 'Auto check: no new risky update found. The tool is working.',
  },
  risk: {
    label: 'Use at Risk',
    emoji: '🟠',
    color: 0xf5a623,
    text: 'A new game update was posted. Use with care until the check window ends.',
  },
  detected: {
    label: 'Detected',
    emoji: '🔴',
    color: 0xe5484d,
    text: 'Do not use. Staff marked the tool as detected or down.',
  },
};

const STATUS_MARKER_PREFIX = 'ExtendedStatus · ';
const AUTO_UPDATED_BY = 'Auto check';
export const DEFAULT_RISK_HOURS = 24;

export function resolveRiskHours(value) {
  const hours = Number(value ?? process.env.STATUS_RISK_HOURS ?? DEFAULT_RISK_HOURS);
  return Number.isFinite(hours) && hours >= 1 && hours <= 24 * 14 ? hours : DEFAULT_RISK_HOURS;
}

function autoGreenNote(riskHours) {
  return `Auto check: no new risky update in the last ${riskHours}h. The tool is working.`;
}
const ANTI_CHEAT_RE =
  /anti[- ]?cheat|easy anti[- ]?cheat|\beac\b|battleye|ban wave|\bdetection\b|\bdetected\b|exploit|vulnerab/i;
const UPDATE_RE =
  /\b(update|updates|patch|patches|patch notes|release notes|release candidate|hotfix|maintenance|wipe|season|chapter|balance|downtime|snapshot|changelog|new version|client update)\b/i;

const FORTNITE_OFFICIAL_FEED = 'https://www.fortnite.com/news/rss';
const FORTNITE_GOOGLE_FEED =
  'https://news.google.com/rss/search?q=' +
  encodeURIComponent(
    'Fortnite (patch notes OR update OR hotfix OR maintenance OR downtime OR season OR chapter) site:fortnite.com/news when:45d',
  ) +
  '&hl=en-US&gl=US&ceid=US:en';
const EPIC_STATUS_URL = 'https://status.epicgames.com/api/v2/summary.json';
const MOJANG_PATCH_NOTES_URL = 'https://launchercontent.mojang.com/v2/javaPatchNotes.json';
const ROBLOX_RELEASE_SEARCH_URL =
  'https://devforum.roblox.com/search.json?q=' +
  encodeURIComponent('"Release Notes for" #updates order:latest');

const FORTNITE_TITLE_RE =
  /(patch|update|hotfix|maintenance|season|chapter|winterfest|event|live|launch|available|begin|new era)/i;
const CREATIVE_CODE_RE = /\b\d{4}-\d{4}-\d{4}\b/;
const PROMO_TITLE_RE =
  /\b(end of year sale|holiday sale|winter sale|summer sale|spring sale|fall sale|save up to|% off|discount|wishlist|merch|sale!)\b/i;
const LOW_VALUE_TITLE_RE =
  /\b(banned players list|banned list|photomode contest|photo mode contest|fan art|cosplay|get the latest updates)\b/i;
// Event and holiday posts are not serious updates unless the title also says update/patch/hotfix.
const EVENT_TITLE_RE = /\b(event|finale|winterfest|halloween|live event|concert|fest)\b/i;
const STRONG_UPDATE_RE =
  /\b(update|updates|patch|patches|patch notes|release notes|hotfix|maintenance|wipe|downtime|snapshot|changelog|new version|client update)\b/i;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeEntities(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return _;
      }
    })
    .replace(/&#(\d+);/g, (_, number) => {
      try {
        return String.fromCodePoint(Number(number));
      } catch {
        return _;
      }
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function cleanText(value) {
  let text = String(value ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n');
  // Some feeds send HTML-escaped markup (&lt;p&gt;), others send real tags.
  text = decodeEntities(text).replace(/<[^>]+>/g, ' ');
  text = decodeEntities(text).replace(/<[^>]+>/g, ' ');
  return text
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function oneLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function truncate(value, max) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function extractTag(block, tag) {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(pattern);
  return match ? match[1] : '';
}

function normalizeChannelName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function normalizeLink(link) {
  const raw = String(link ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mc_|ref$|ref_)/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = url.hash ? url.hash.replace(/^#/, '#') : '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return raw;
  }
}

function titleKey(value) {
  return oneLine(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function escapeRegExp(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Looks for words that suggest a game update or anti-cheat change. It does not
// claim a cheat is detected; it only flags that staff should check the tool.
export function assessToolImpact(title, description = '') {
  const text = `${title} ${description}`;
  if (ANTI_CHEAT_RE.test(text)) {
    return {
      risky: true,
      kind: 'anti-cheat',
      text: '⚠️ Anti-cheat or detection changes are mentioned. Auto status: Use at Risk.',
    };
  }
  if (UPDATE_RE.test(text)) {
    return {
      risky: true,
      kind: 'update',
      text: '🟠 A game update is mentioned. Auto status: Use at Risk.',
    };
  }
  return {
    risky: false,
    kind: 'none',
    text: '⚪ No clear update or anti-cheat change in this post. The game status stays as it is.',
  };
}

// Remove a leading game name so the embed title does not repeat the Game field.
function stripGamePrefix(title, gameName) {
  const pattern = new RegExp(
    `^${escapeRegExp(gameName)}(?:™|®)?(?:\\s*[:\\-–—|]\\s*|\\s+)`,
    'i',
  );
  const stripped = title.replace(pattern, '').trim();
  return stripped.length >= 4 ? stripped : title;
}

async function fetchText(url, { timeoutMs = 20000 } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/plain, */*',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`HTTP ${response.status}`);
        if (attempt === 0) {
          await sleep(900);
          continue;
        }
        throw lastError;
      }
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.noRetry = true;
        throw error;
      }
      return await response.text();
    } catch (error) {
      lastError = error;
      if (error?.noRetry) throw error;
      if (attempt === 0) await sleep(500);
    }
  }
  throw lastError ?? new Error('Request failed');
}

async function fetchJson(url, options) {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Response was not valid JSON');
  }
}

/**
 * Parses RSS 2.0 and Atom feeds without external packages.
 * Returns newest items first, or [] when the text is not a feed.
 */
export function parseFeed(xml, baseUrl = '') {
  const text = String(xml ?? '');
  let blocks = text.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  if (blocks.length === 0) blocks = text.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  if (blocks.length === 0) return [];

  const items = [];
  for (const block of blocks.slice(0, 30)) {
    let title = oneLine(cleanText(extractTag(block, 'title')));
    if (!title) continue;

    let link = oneLine(cleanText(extractTag(block, 'link')));
    if (!link) {
      const href = block.match(/<link\b[^>]*href=["']([^"']+)["']/i);
      if (href) link = decodeEntities(href[1]).trim();
    }
    if (!link) continue;
    if (baseUrl) {
      try {
        link = new URL(link, baseUrl).toString();
      } catch {
        // Keep the original link when it cannot be resolved.
      }
    }

    const rawDescription =
      extractTag(block, 'content:encoded') ||
      extractTag(block, 'description') ||
      extractTag(block, 'content') ||
      extractTag(block, 'summary');
    const description = oneLine(cleanText(rawDescription));

    const rawDate =
      extractTag(block, 'pubDate') ||
      extractTag(block, 'published') ||
      extractTag(block, 'updated') ||
      extractTag(block, 'dc:date');
    const parsedDate = rawDate ? new Date(oneLine(cleanText(rawDate))) : null;
    const publishedAt =
      parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null;

    const sourceUrlMatch = block.match(/<source\b[^>]*url=["']([^"']+)["']/i);
    const sourceUrl = sourceUrlMatch ? decodeEntities(sourceUrlMatch[1]).trim() : '';

    items.push({
      title,
      link,
      description,
      publishedAt,
      sourceUrl,
      guid: oneLine(cleanText(extractTag(block, 'guid') || extractTag(block, 'id'))),
    });
  }

  items.sort((a, b) => {
    const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return bTime - aTime;
  });
  return items;
}

function cleanFortniteTitle(title) {
  return oneLine(title)
    .replace(/\s+-\s+Fortnite(?:\s+News)?\s*$/i, '')
    .replace(/^Fortnite\s*[-–—:]\s*/i, '')
    .trim();
}

function isUsefulFortniteTitle(title) {
  if (!title) return false;
  if (CREATIVE_CODE_RE.test(title)) return false;
  if (/get the latest updates|fortnite creative/i.test(title)) return false;
  return FORTNITE_TITLE_RE.test(title);
}

async function fetchFortniteNews() {
  // Prefer Epic's official RSS. It can block datacenter IPs, so fall back to a
  // Google News search that only returns posts from fortnite.com.
  try {
    const officialXml = await fetchText(FORTNITE_OFFICIAL_FEED);
    const official = parseFeed(officialXml, FORTNITE_OFFICIAL_FEED)
      .map((item) => ({ ...item, title: cleanFortniteTitle(item.title) }))
      .filter((item) => isUsefulFortniteTitle(item.title));
    if (official.length > 0) {
      return {
        sourceLabel: 'Fortnite official news',
        items: official.map((item) => ({
          ...item,
          description: truncate(item.description || 'Read the full post on the official Fortnite news page.', 400),
        })),
      };
    }
  } catch {
    // Fall through to Google News.
  }

  const xml = await fetchText(FORTNITE_GOOGLE_FEED);
  const parsed = parseFeed(xml, FORTNITE_GOOGLE_FEED);
  const items = [];
  for (const item of parsed.slice(0, 20)) {
    if (item.sourceUrl && !/fortnite\.com/i.test(item.sourceUrl)) continue;
    const title = cleanFortniteTitle(item.title);
    if (!isUsefulFortniteTitle(title)) continue;
    items.push({
      ...item,
      title,
      description: 'Official Fortnite news post. Open the link to read the full details.',
    });
  }
  return { sourceLabel: 'Fortnite official news', items };
}

async function fetchEpicStatus() {
  const data = await fetchJson(EPIC_STATUS_URL);
  const components = Array.isArray(data?.components) ? data.components : [];
  const topLevel = components.filter((component) => !component.group_id && /fortnite/i.test(component.name ?? ''));
  const fortniteIds = new Set(topLevel.map((component) => component.id));
  for (const component of components) {
    if (fortniteIds.has(component.group_id)) fortniteIds.add(component.id);
  }

  const affectsFortnite = (entry) => {
    const affected = Array.isArray(entry?.components) ? entry.components : [];
    if (affected.length === 0) return /fortnite/i.test(entry?.name ?? '');
    return affected.some(
      (component) =>
        fortniteIds.has(component.id) ||
        fortniteIds.has(component.code) ||
        /fortnite/i.test(component.name ?? ''),
    );
  };

  const doneStatuses = new Set(['resolved', 'postmortem', 'completed']);
  const items = [];

  for (const incident of Array.isArray(data?.incidents) ? data.incidents : []) {
    if (doneStatuses.has(incident.status) || !affectsFortnite(incident)) continue;
    const updates = Array.isArray(incident.incident_updates) ? incident.incident_updates : [];
    const latest = updates[0];
    const when = latest?.created_at || incident.created_at || incident.updated_at;
    items.push({
      title: `Service alert · ${oneLine(incident.name)}`,
      link: `${incident.shortlink}#update-${latest?.id ?? incident.id}`,
      description: truncate(
        latest?.body || 'Epic Games is reporting a Fortnite service issue. Open the status page for details.',
        400,
      ),
      publishedAt: when ? new Date(when).toISOString() : null,
    });
  }

  for (const maintenance of Array.isArray(data?.scheduled_maintenances) ? data.scheduled_maintenances : []) {
    if (doneStatuses.has(maintenance.status) || !affectsFortnite(maintenance)) continue;
    const updates = Array.isArray(maintenance.incident_updates) ? maintenance.incident_updates : [];
    const latest = updates[0];
    const when = latest?.created_at || maintenance.created_at || maintenance.scheduled_for || maintenance.updated_at;
    const start = maintenance.scheduled_for
      ? new Date(maintenance.scheduled_for).toUTCString()
      : 'soon';
    items.push({
      title: `Maintenance · ${oneLine(maintenance.name)}`,
      link: `${maintenance.shortlink}#maintenance-${maintenance.scheduled_for ?? maintenance.id}`,
      description: truncate(
        latest?.body || `Scheduled Fortnite maintenance. Planned start: ${start}.`,
        400,
      ),
      publishedAt: when ? new Date(when).toISOString() : null,
    });
  }

  return { sourceLabel: 'Epic Games status', items };
}

async function fetchMinecraftPatchNotes() {
  const data = await fetchJson(MOJANG_PATCH_NOTES_URL);
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const items = [];
  for (const entry of entries.slice(0, 60)) {
    if (!entry || (entry.type !== 'release' && entry.type !== 'snapshot')) continue;
    const title = oneLine(entry.title);
    if (!title) continue;
    // Upcoming feature snapshots and previews only. Skip release candidates and
    // pre-releases of versions that are already out.
    if (entry.type === 'snapshot' && !/\b(snapshot|preview|experimental)\b/i.test(title)) continue;
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const fallback =
      entry.type === 'snapshot'
        ? 'Minecraft Java Edition snapshot with upcoming features.'
        : 'Minecraft Java Edition release notes.';
    items.push({
      title,
      link: `https://www.minecraft.net/en-us/article/${slug}`,
      description: truncate(oneLine(entry.shortText) || fallback, 500),
      publishedAt: entry.date ? new Date(entry.date).toISOString() : null,
    });
  }
  items.sort((a, b) => Date.parse(b.publishedAt ?? '') - Date.parse(a.publishedAt ?? ''));
  return { sourceLabel: 'Minecraft Java patch notes', items };
}

async function fetchRobloxReleaseNotes() {
  const data = await fetchJson(ROBLOX_RELEASE_SEARCH_URL);
  const topics = Array.isArray(data?.topics) ? data.topics : [];
  const items = [];
  for (const topic of topics.slice(0, 20)) {
    const id = topic?.id;
    const title = oneLine(topic?.title);
    if (!id || !/^Release Notes for\s+\d+/i.test(title)) continue;
    const slug = topic.slug ? `/${topic.slug}` : '';
    const version = title.replace(/^Release Notes for\s+/i, '');
    items.push({
      title,
      link: `https://devforum.roblox.com/t${slug}/${id}`,
      description: `Roblox release notes for version ${version}. Open the link to read the full notes.`,
      publishedAt: topic.created_at ? new Date(topic.created_at).toISOString() : null,
    });
  }
  items.sort((a, b) => Date.parse(b.publishedAt ?? '') - Date.parse(a.publishedAt ?? ''));
  return { sourceLabel: 'Roblox release notes', items };
}

async function collectCandidates({ logger, nowMs }) {
  const candidates = [];
  const warnings = [];
  let feedsChecked = 0;

  for (const game of GAMES) {
    for (const source of game.sources) {
      feedsChecked += 1;
      try {
        let sourceLabel = source.label || 'Game news';
        let rawItems = [];

        if (source.type === 'rss') {
          const xml = await fetchText(source.url);
          rawItems = parseFeed(xml, source.url);
          if (rawItems.length === 0) {
            throw new Error('feed was empty or not RSS');
          }
        } else if (source.type === 'fortnite-news') {
          const result = await fetchFortniteNews();
          sourceLabel = result.sourceLabel;
          rawItems = result.items;
        } else if (source.type === 'epic-status') {
          const result = await fetchEpicStatus();
          sourceLabel = result.sourceLabel;
          rawItems = result.items;
        } else if (source.type === 'mojang-patch-notes') {
          const result = await fetchMinecraftPatchNotes();
          sourceLabel = result.sourceLabel;
          rawItems = result.items;
        } else if (source.type === 'roblox-release-notes') {
          const result = await fetchRobloxReleaseNotes();
          sourceLabel = result.sourceLabel;
          rawItems = result.items;
        } else {
          continue;
        }

        let previousTime = nowMs;
        for (const item of rawItems.slice(0, 12)) {
          const rawTitle = oneLine(item.title);
          const title = stripGamePrefix(rawTitle, game.name);
          if (!title) continue;
          if (PROMO_TITLE_RE.test(title) || LOW_VALUE_TITLE_RE.test(title)) continue;
          const link = item.link;
          if (!link || !/^https?:\/\//i.test(link)) continue;

          const publishedMs = item.publishedAt
            ? Date.parse(item.publishedAt)
            : previousTime;
          const safeTime = Number.isFinite(publishedMs) ? publishedMs : previousTime;
          previousTime = safeTime;
          const description = truncate(
            oneLine(item.description) || 'Open the link to read the full post.',
            500,
          );

          const patchSource =
            source.type === 'mojang-patch-notes' || source.type === 'roblox-release-notes';
          const toolImpact = patchSource
            ? {
                risky: true,
                kind: 'update',
                text: '🟠 A new game patch or release is out. Auto status: Use at Risk.',
              }
            : assessToolImpact(title, description);

          // Only serious update or anti-cheat posts. Normal news, sales, events
          // and community posts are skipped for all four games.
          if (!toolImpact.risky) continue;
          if (EVENT_TITLE_RE.test(title) && !STRONG_UPDATE_RE.test(title)) continue;

          candidates.push({
            game,
            channelKey: game.channel,
            sourceLabel,
            title: truncate(title, 200),
            link,
            normalizedLink: normalizeLink(link),
            description,
            toolImpact,
            publishedAt: new Date(safeTime).toISOString(),
            publishedMs: safeTime,
            titleKey: `${game.id}:${titleKey(title)}`,
          });
        }
      } catch (error) {
        warnings.push(`${game.name}: ${source.label || 'news feed'} skipped (${error?.message || 'error'})`);
      }
    }
  }

  candidates.sort((a, b) => b.publishedMs - a.publishedMs);
  return { candidates, warnings, feedsChecked };
}

async function discordRequest(token, apiBase, method, path, body) {
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(`${apiBase}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });

      if (response.status === 429) {
        const data = await response.json().catch(() => null);
        const retryAfter = Number(data?.retry_after ?? response.headers.get('retry-after') ?? 1);
        await sleep(Math.min(15000, Math.max(250, Math.ceil(retryAfter * 1000))));
        continue;
      }

      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }

      if (!response.ok) {
        const message = data?.message || text.slice(0, 200) || 'Discord error';
        lastError = new Error(`${method} ${path} failed (${response.status}): ${message}`);
        lastError.status = response.status;
        if (response.status >= 500 && attempt < 3) {
          await sleep(800 * (attempt + 1));
          continue;
        }
        throw lastError;
      }
      return data;
    } catch (error) {
      lastError = error;
      if (error?.status && error.status < 500) throw error;
      if (attempt < 3) {
        await sleep(800 * (attempt + 1));
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new Error(`${method} ${path} was rate limited too many times.`);
}

async function resolveGuildId(token, apiBase, guildId) {
  if (guildId) return guildId;
  const guilds = await discordRequest(token, apiBase, 'GET', '/users/@me/guilds?limit=200');
  const list = Array.isArray(guilds) ? guilds : [];
  if (list.length === 0) throw new Error('The bot is not in any Discord server.');
  const preferred = list.find((guild) => /extended/i.test(guild.name ?? '')) ?? list[0];
  return preferred.id;
}

function findChannel(channels, key) {
  const def = UPDATE_CHANNELS[key];
  if (!def) return null;
  const target = normalizeChannelName(def.channelName);
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const matches = channels.filter(
    (channel) =>
      channel.type === 0 &&
      normalizeChannelName(channel.name).endsWith(target),
  );
  if (matches.length === 0) return null;
  const inUpdatesCategory = matches.find((channel) =>
    /gameupdates/i.test(normalizeChannelName(byId.get(channel.parent_id)?.name ?? '')),
  );
  return inUpdatesCategory ?? matches[0];
}

function findRole(roles, roleName) {
  const target = normalizeChannelName(roleName);
  const matches = roles.filter(
    (role) => !role.managed && normalizeChannelName(role.name) === target,
  );
  return matches[0] ?? null;
}

function findStatusChannel(channels) {
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const matches = channels.filter(
    (channel) => channel.type === 0 && normalizeChannelName(channel.name).endsWith('status'),
  );
  if (matches.length === 0) return null;
  return (
    matches.find((channel) =>
      /gameupdates/i.test(normalizeChannelName(byId.get(channel.parent_id)?.name ?? '')),
    ) ?? matches[0]
  );
}

function statusFromEmbed(embed) {
  const color = Number(embed?.color);
  for (const [key, meta] of Object.entries(TOOL_STATUSES)) {
    if (meta.color === color) return key;
  }
  const statusField = (embed?.fields ?? []).find((field) => field.name === 'Status')?.value ?? '';
  for (const [key, meta] of Object.entries(TOOL_STATUSES)) {
    if (statusField.includes(meta.label)) return key;
  }
  return null;
}

function buildStatusEmbed(key, statusKey, note, updatedBy, nowMs) {
  const game = STATUS_GAMES[key];
  const status = TOOL_STATUSES[statusKey];
  const unix = Math.floor(nowMs / 1000);
  return {
    title: `${status.emoji} ${game.label} · ${status.label}`,
    description: truncate(oneLine(note) || status.text, 300),
    color: status.color,
    fields: [
      { name: 'Status', value: `${status.emoji} **${status.label}**`, inline: true },
      { name: 'Updated', value: `<t:${unix}:R>`, inline: true },
      { name: 'Updated by', value: truncate(updatedBy || 'Staff', 100), inline: true },
    ],
    footer: { text: `${STATUS_MARKER_PREFIX}${key}` },
    timestamp: new Date(nowMs).toISOString(),
  };
}

async function fetchStatusPanel(token, apiBase, guildId, channels = null) {
  const guildChannels =
    channels ?? (await discordRequest(token, apiBase, 'GET', `/guilds/${guildId}/channels`));
  const channel = findStatusChannel(Array.isArray(guildChannels) ? guildChannels : []);
  if (!channel) return null;
  const messages = await discordRequest(
    token,
    apiBase,
    'GET',
    `/channels/${channel.id}/messages?limit=50`,
  );
  const panel = (Array.isArray(messages) ? messages : []).find((message) =>
    (message?.embeds ?? []).some((embed) =>
      String(embed?.footer?.text ?? '').startsWith(STATUS_MARKER_PREFIX),
    ),
  );
  if (!panel) return { channel, panel: null, embeds: [] };
  return { channel, panel, embeds: panel.embeds ?? [] };
}

async function patchStatusPanel({ token, apiBase, panelInfo, entries, nowMs, keepDetected = false }) {
  const embeds = panelInfo.embeds.map((embed) => ({ ...embed }));
  const updated = [];
  const skipped = [];
  for (const entry of entries) {
    const game = STATUS_GAMES[entry.key];
    const status = TOOL_STATUSES[entry.status];
    if (!game || !status) continue;
    const marker = `${STATUS_MARKER_PREFIX}${entry.key}`;
    const index = embeds.findIndex((embed) => embed?.footer?.text === marker);
    if (index < 0) {
      skipped.push({ key: entry.key, reason: 'missing card' });
      continue;
    }
    if (keepDetected && statusFromEmbed(embeds[index]) === 'detected') {
      skipped.push({ key: entry.key, reason: 'kept red' });
      continue;
    }
    embeds[index] = buildStatusEmbed(
      entry.key,
      entry.status,
      entry.note ?? '',
      entry.updatedBy ?? AUTO_UPDATED_BY,
      nowMs,
    );
    updated.push({
      key: entry.key,
      label: game.label,
      status: entry.status,
      statusLabel: status.label,
      statusEmoji: status.emoji,
    });
  }
  if (updated.length > 0) {
    await discordRequest(
      token,
      apiBase,
      'PATCH',
      `/channels/${panelInfo.channel.id}/messages/${panelInfo.panel.id}`,
      { embeds, allowed_mentions: { parse: [] } },
    );
  }
  return { updated, skipped, channelId: panelInfo.channel.id, messageId: panelInfo.panel.id };
}

function statusFieldValue(embed, name) {
  return oneLine((embed?.fields ?? []).find((field) => field.name === name)?.value ?? '');
}

function embedChangedAtMs(embed) {
  const fromTimestamp = Date.parse(String(embed?.timestamp ?? ''));
  if (Number.isFinite(fromTimestamp)) return fromTimestamp;
  const match = statusFieldValue(embed, 'Updated').match(/<t:(\d+)/);
  return match ? Number(match[1]) * 1000 : null;
}

function isAutoManagedStatus(embed) {
  const updatedBy = statusFieldValue(embed, 'Updated by');
  if (/auto/i.test(updatedBy)) return true;
  const description = String(embed?.description ?? '');
  return /waiting for a staff check|auto check/i.test(description);
}

/**
 * Auto rules for the status board:
 *   - Cards set by staff are left alone.
 *   - Red (Detected) cards are never changed automatically.
 *   - Auto orange cards go back to green after the risk window.
 *   - Cards without a time stamp (old "waiting for a staff check" cards) go green.
 * Returns the updated cards; safe to call when the panel is missing.
 */
export async function reconcileAutoStatus(options = {}) {
  const token = (options.token ?? process.env.DISCORD_BOT_TOKEN ?? '').trim();
  const apiBase = (
    options.apiBase ??
    process.env.DISCORD_API_BASE?.trim() ??
    DEFAULT_API_BASE
  ).replace(/\/+$/, '');
  if (!token) throw new Error('Missing DISCORD_BOT_TOKEN.');
  const nowMs = options.now instanceof Date ? options.now.getTime() : Number(options.nowMs ?? Date.now());
  const riskHours = resolveRiskHours(options.riskHours);
  const guildId = await resolveGuildId(
    token,
    apiBase,
    (options.guildId ?? process.env.DISCORD_GUILD_ID ?? '').trim(),
  );
  const panelInfo = await fetchStatusPanel(token, apiBase, guildId, options.channels ?? null);
  if (!panelInfo || !panelInfo.panel) {
    return {
      updated: [],
      skipped: [],
      warning: 'Status board message was not found. Run the server setup first.',
    };
  }

  const entries = [];
  const skipped = [];
  const riskMs = riskHours * 60 * 60 * 1000;
  for (const key of Object.keys(STATUS_GAMES)) {
    const embed = panelInfo.embeds.find(
      (item) => item?.footer?.text === `${STATUS_MARKER_PREFIX}${key}`,
    );
    if (!embed) {
      skipped.push({ key, reason: 'missing card' });
      continue;
    }
    const status = statusFromEmbed(embed);
    if (status === 'detected') {
      skipped.push({ key, reason: 'kept red' });
      continue;
    }
    if (!isAutoManagedStatus(embed)) {
      skipped.push({ key, reason: 'staff override' });
      continue;
    }
    const changedAt = embedChangedAtMs(embed);
    if (status === 'risk' && changedAt !== null && nowMs - changedAt < riskMs) {
      skipped.push({ key, reason: 'risk window active' });
      continue;
    }
    if (status === 'undetectable' && changedAt !== null) {
      continue; // Already green with a recent auto check.
    }
    entries.push({
      key,
      status: 'undetectable',
      note: autoGreenNote(riskHours),
      updatedBy: AUTO_UPDATED_BY,
    });
  }

  if (entries.length === 0) return { updated: [], skipped };
  const result = await patchStatusPanel({
    token,
    apiBase,
    panelInfo,
    entries,
    nowMs,
  });
  return { ...result, skipped: [...result.skipped, ...skipped] };
}

/**
 * Sets one or more cards on the live status board.
 * Used by tests and tools; staff can override a card with /status in Discord.
 */
export async function setGameStatusEntries(options = {}) {
  const token = (options.token ?? process.env.DISCORD_BOT_TOKEN ?? '').trim();
  const apiBase = (
    options.apiBase ??
    process.env.DISCORD_API_BASE?.trim() ??
    DEFAULT_API_BASE
  ).replace(/\/+$/, '');
  if (!token) throw new Error('Missing DISCORD_BOT_TOKEN.');
  const guildId = await resolveGuildId(
    token,
    apiBase,
    (options.guildId ?? process.env.DISCORD_GUILD_ID ?? '').trim(),
  );
  const panelInfo = await fetchStatusPanel(token, apiBase, guildId);
  if (!panelInfo || !panelInfo.panel) {
    return {
      updated: [],
      skipped: (options.entries ?? []).map((entry) => ({ key: entry.key, reason: 'panel missing' })),
      warning: 'Status board message was not found. Run the server setup first.',
    };
  }
  return patchStatusPanel({
    token,
    apiBase,
    panelInfo,
    entries: options.entries ?? [],
    nowMs: options.now instanceof Date ? options.now.getTime() : Date.now(),
    keepDetected: Boolean(options.keepDetected),
  });
}

async function fetchExistingLinks(token, apiBase, channelIds) {
  const links = new Set();
  for (const channelId of channelIds) {
    try {
      const messages = await discordRequest(
        token,
        apiBase,
        'GET',
        `/channels/${channelId}/messages?limit=100`,
      );
      for (const message of Array.isArray(messages) ? messages : []) {
        for (const embed of Array.isArray(message?.embeds) ? message.embeds : []) {
          if (embed?.url) links.add(normalizeLink(embed.url));
        }
      }
    } catch {
      // Missing history must not stop new posts; the channel will still dedupe next run.
    }
  }
  return links;
}

function buildPayload(candidate, channel, role, { updateStatus = true } = {}) {
  const fields = [
    { name: '🎮 Game', value: truncate(candidate.game.name, 1024), inline: true },
    { name: '📡 Source', value: truncate(candidate.sourceLabel, 1024), inline: true },
  ];
  if (candidate.toolImpact) {
    const toolText =
      updateStatus || !candidate.toolImpact.risky
        ? candidate.toolImpact.text
        : candidate.toolImpact.kind === 'anti-cheat'
          ? '⚠️ Anti-cheat or detection changes are mentioned. Check the status board.'
          : '🟠 A game update or patch is mentioned. Check the status board.';
    fields.push({
      name: '🛡️ Tool check',
      value: truncate(toolText, 1024),
      inline: false,
    });
  }
  const embed = {
    title: truncate(`${candidate.game.name} · ${candidate.title}`, 250),
    url: candidate.link,
    description: truncate(candidate.description, 3500),
    color: channel.color,
    fields,
    footer: { text: `Extended · ${channel.label} Updates · Auto-posted` },
    timestamp: candidate.publishedAt,
  };
  return {
    ...(role ? { content: `<@&${role.id}>` } : {}),
    embeds: [embed],
    allowed_mentions: role ? { parse: [], roles: [role.id] } : { parse: [] },
  };
}

/**
 * Checks every feed and posts new, fresh items to Discord.
 * Safe to run from the guard listener and from GitHub Actions.
 */
export async function runGameUpdateCheck(options = {}) {
  const token = (options.token ?? process.env.DISCORD_BOT_TOKEN ?? '').trim();
  const apiBase = (
    options.apiBase ??
    process.env.DISCORD_API_BASE?.trim() ??
    DEFAULT_API_BASE
  ).replace(/\/+$/, '');
  const logger = options.logger ?? console;
  const dryRun = Boolean(options.dryRun);
  const updateStatus = options.updateStatus !== false;
  const now = options.now instanceof Date ? options.now : new Date();
  const nowMs = now.getTime();
  const maxAgeHours = Number(options.maxAgeHours ?? process.env.GAME_UPDATES_MAX_AGE_HOURS ?? 336);
  const maxPerChannel = Number(
    options.maxPerChannel ?? process.env.GAME_UPDATES_MAX_PER_CHANNEL ?? 1,
  );
  const riskHours = resolveRiskHours(options.riskHours);
  const guildIdInput = (options.guildId ?? process.env.DISCORD_GUILD_ID ?? '').trim();

  if (!token) throw new Error('Missing DISCORD_BOT_TOKEN.');
  if (!Number.isFinite(maxAgeHours) || maxAgeHours < 1 || maxAgeHours > 24 * 30) {
    throw new Error('GAME_UPDATES_MAX_AGE_HOURS must be between 1 and 720.');
  }
  if (!Number.isInteger(maxPerChannel) || maxPerChannel < 1 || maxPerChannel > 10) {
    throw new Error('GAME_UPDATES_MAX_PER_CHANNEL must be a whole number from 1 to 10.');
  }

  const guildId = await resolveGuildId(token, apiBase, guildIdInput);
  const warnings = [];
  const [channelsResponse, rolesResponse, feedResult] = await Promise.all([
    discordRequest(token, apiBase, 'GET', `/guilds/${guildId}/channels`),
    discordRequest(token, apiBase, 'GET', `/guilds/${guildId}/roles`),
    collectCandidates({ logger, nowMs }),
  ]);

  const channels = Array.isArray(channelsResponse) ? channelsResponse : [];
  const roles = Array.isArray(rolesResponse) ? rolesResponse : [];
  warnings.push(...feedResult.warnings);

  const channelMap = {};
  const roleMap = {};
  for (const key of Object.keys(UPDATE_CHANNELS)) {
    const channel = findChannel(channels, key);
    if (channel) channelMap[key] = channel;
    else {
      warnings.push(`Channel #${UPDATE_CHANNELS[key].channelName} was not found. Run the server setup first.`);
    }
    const role = findRole(roles, UPDATE_CHANNELS[key].roleName);
    if (role) roleMap[key] = role;
  }

  const existingLinks = await fetchExistingLinks(
    token,
    apiBase,
    [...new Set(Object.values(channelMap).map((channel) => channel.id))],
  );

  // Only planned items for the four store games: Fortnite, Rust, Minecraft, Roblox.
  const maxAgeMs = maxAgeHours * 60 * 60 * 1000;
  const usedLinks = new Set(existingLinks);
  const usedTitles = new Set();
  const perChannel = {};
  const planned = [];

  for (const candidate of feedResult.candidates) {
    if (candidate.publishedMs < nowMs - maxAgeMs) continue;
    if (candidate.publishedMs > nowMs + 10 * 60 * 1000) continue;
    if (usedLinks.has(candidate.normalizedLink)) continue;
    if (usedTitles.has(candidate.titleKey)) continue;
    const channel = channelMap[candidate.channelKey];
    if (!channel) continue;
    const count = perChannel[candidate.channelKey] ?? 0;
    if (count >= maxPerChannel) continue;

    usedLinks.add(candidate.normalizedLink);
    usedTitles.add(candidate.titleKey);
    perChannel[candidate.channelKey] = count + 1;
    planned.push({
      ...candidate,
      channel,
      role: roleMap[candidate.channelKey] ?? null,
    });
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      guildId,
      checkedAt: now.toISOString(),
      feedsChecked: feedResult.feedsChecked,
      candidates: feedResult.candidates.length,
      planned: planned.length,
      posted: 0,
      items: planned.map((item) => ({
        channelKey: item.channelKey,
        channelName: item.channel.name,
        game: item.game.name,
        title: item.title,
        link: item.link,
        publishedAt: item.publishedAt,
        pingRole: item.role?.name ?? null,
        toolCheck: item.toolImpact?.text ?? null,
        wouldMarkRisk: Boolean(
          updateStatus && item.toolImpact?.risky && STATUS_GAMES[item.channelKey],
        ),
      })),
      statusChecked: updateStatus,
      statusUpdated: [],
      warnings,
    };
  }

  const postedItems = [];
  const pingWarned = new Set();
  for (const item of planned) {
    if (!item.role && !pingWarned.has(item.channelKey)) {
      pingWarned.add(item.channelKey);
      warnings.push(`Ping role "${UPDATE_CHANNELS[item.channelKey].roleName}" was not found; posted without a ping.`);
    }
    try {
      const payload = buildPayload(item, UPDATE_CHANNELS[item.channelKey], item.role, {
        updateStatus,
      });
      const sent = await discordRequest(
        token,
        apiBase,
        'POST',
        `/channels/${item.channel.id}/messages`,
        payload,
      );
      postedItems.push({
        channelKey: item.channelKey,
        channelName: item.channel.name,
        messageId: sent?.id ?? null,
        game: item.game.name,
        title: item.title,
        link: item.link,
        publishedAt: item.publishedAt,
        pingRole: item.role?.name ?? null,
        toolImpact: item.toolImpact ?? null,
      });
      logger.log(`Posted ${item.game.name} update to #${item.channel.name}: ${item.title}`);
    } catch (error) {
      warnings.push(
        `Could not post ${item.game.name} update to #${item.channel.name}: ${error?.message || 'unknown error'}`,
      );
      logger.warn?.(`Post failed: ${error?.message || 'unknown error'}`);
    }
  }

  const statusUpdated = [];
  if (updateStatus) {
    // First, return old auto-orange cards to green when their window has ended.
    try {
      const reconciled = await reconcileAutoStatus({
        token,
        apiBase,
        guildId,
        channels,
        nowMs: Date.now(),
        riskHours,
      });
      if (reconciled.warning) warnings.push(reconciled.warning);
      for (const change of reconciled.updated ?? []) {
        statusUpdated.push(change);
        logger.log(
          `Status board: ${change.label} is now ${change.statusEmoji} ${change.statusLabel}.`,
        );
      }
    } catch (error) {
      warnings.push(`Could not refresh the status board: ${error?.message || 'unknown error'}`);
    }

    // Every posted game update marks that game Use at Risk. Red is never changed.
    // Non-update news (for example a sale or a holiday event) does not change status.
    const riskItems = postedItems.filter(
      (item) => item.toolImpact?.risky && STATUS_GAMES[item.channelKey],
    );
    if (riskItems.length > 0) {
      try {
        const panelInfo = await fetchStatusPanel(token, apiBase, guildId, channels);
        if (!panelInfo || !panelInfo.panel) {
          warnings.push('Status board was not found; game status was not marked Use at Risk.');
        } else {
          const entries = [];
          const handled = new Set();
          for (const item of riskItems) {
            if (handled.has(item.channelKey)) continue;
            handled.add(item.channelKey);
            const note =
              item.toolImpact?.kind === 'anti-cheat'
                ? `New ${item.game} post mentions anti-cheat or detection changes. Auto status: Use at Risk for ${riskHours}h.`
                : `New ${item.game} update was posted. Auto status: Use at Risk for ${riskHours}h.`;
            entries.push({
              key: item.channelKey,
              status: 'risk',
              note,
              updatedBy: AUTO_UPDATED_BY,
            });
          }
          const result = await patchStatusPanel({
            token,
            apiBase,
            panelInfo,
            entries,
            nowMs: Date.now(),
            keepDetected: true,
          });
          for (const change of result.updated) {
            statusUpdated.push(change);
            logger.log(
              `Status board: ${change.label} is now ${change.statusEmoji} ${change.statusLabel}.`,
            );
          }
        }
      } catch (error) {
        warnings.push(`Could not update the status board: ${error?.message || 'unknown error'}`);
      }
    }
  }

  return {
    ok: true,
    dryRun: false,
    guildId,
    checkedAt: new Date().toISOString(),
    feedsChecked: feedResult.feedsChecked,
    candidates: feedResult.candidates.length,
    planned: planned.length,
    posted: postedItems.length,
    items: postedItems,
    statusChecked: updateStatus,
    statusUpdated,
    warnings,
  };
}

export function formatSummary(summary) {
  const lines = [];
  lines.push(
    summary.dryRun
      ? `Dry run: would post ${summary.planned} update(s) (${summary.feedsChecked} feeds checked, ${summary.candidates} recent items).`
      : `Posted ${summary.posted} update(s) (${summary.feedsChecked} feeds checked, ${summary.candidates} recent items).`,
  );
  for (const item of summary.items ?? []) {
    const channelLabel = UPDATE_CHANNELS[item.channelKey]?.label ?? item.channelKey;
    const risk = summary.dryRun
      ? item.wouldMarkRisk
        ? ' [would mark Use at Risk]'
        : ''
      : summary.statusChecked !== false && item.toolImpact?.risky
        ? ' [auto: Use at Risk]'
        : '';
    lines.push(`- [${channelLabel}] ${item.game}: ${item.title}${risk}${item.link ? ` <${item.link}>` : ''}`);
  }
  if (summary.statusUpdated?.length) {
    lines.push(
      `Status board: ${summary.statusUpdated
        .map((change) => `${change.label} → ${change.statusEmoji} ${change.statusLabel}`)
        .join(', ')}`,
    );
  }
  if (summary.warnings?.length) {
    lines.push(`Warnings (${summary.warnings.length}):`);
    for (const warning of summary.warnings) lines.push(`- ${warning}`);
  }
  return lines.join('\n');
}
