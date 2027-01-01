import { discordApi } from './discord-api';
import { nowIso, truncateText } from './db';
import type { Env } from './types';

export interface GiveawayRow {
  id: number;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  title: string;
  prize: string;
  description: string;
  winners_count: number;
  status: 'active' | 'ended' | 'canceled';
  ends_at: string;
  created_by: string;
  created_at: string;
  ended_at: string | null;
}

interface GiveawayEntryRow {
  id: number;
  giveaway_id: number;
  discord_user_id: string;
  discord_username: string;
  entered_at: string;
}

interface GiveawayWinnerRow {
  id: number;
  giveaway_id: number;
  discord_user_id: string;
  discord_username: string;
  picked_at: string;
}

type Embed = {
  title?: string;
  description?: string;
  color?: number;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
};

type DiscordButton = {
  type: number;
  style: number;
  label: string;
  custom_id?: string;
  url?: string;
  disabled?: boolean;
};

type GiveawayPayload = {
  content?: string;
  embeds: Embed[];
  components?: Array<{ type: number; components: DiscordButton[] }>;
  allowed_mentions?: { parse?: string[]; users?: string[]; roles?: string[] };
};

const GIVEAWAY_COLOR = 0xb26bff;
const ENDED_COLOR = 0x3fb984;

export function normalizeGiveawayId(value: unknown): number {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : 0;
}

export function parseGiveaway(row: Record<string, unknown> | null): GiveawayRow | null {
  if (!row) return null;
  const status = String(row.status ?? 'active');
  return {
    id: Number(row.id),
    guild_id: String(row.guild_id ?? ''),
    channel_id: String(row.channel_id ?? ''),
    message_id: row.message_id ? String(row.message_id) : null,
    title: String(row.title ?? ''),
    prize: String(row.prize ?? ''),
    description: String(row.description ?? ''),
    winners_count: Number(row.winners_count ?? 1),
    status: status === 'ended' || status === 'canceled' ? status : 'active',
    ends_at: String(row.ends_at ?? ''),
    created_by: String(row.created_by ?? ''),
    created_at: String(row.created_at ?? ''),
    ended_at: row.ended_at ? String(row.ended_at) : null,
  };
}

export async function getGiveawayById(db: D1Database, id: number): Promise<GiveawayRow | null> {
  const row = await db.prepare('SELECT * FROM giveaways WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return parseGiveaway(row);
}

export async function listGiveawayRows(db: D1Database, limit = 25): Promise<GiveawayRow[]> {
  const rows = await db
    .prepare('SELECT * FROM giveaways ORDER BY created_at DESC, id DESC LIMIT ?')
    .bind(limit)
    .all<Record<string, unknown>>();
  return (rows.results ?? []).map((row) => parseGiveaway(row)!).filter(Boolean);
}

export async function createGiveaway(
  db: D1Database,
  input: {
    guildId: string;
    channelId: string;
    title: string;
    prize: string;
    description: string;
    winnersCount: number;
    endsAt: string;
    createdBy: string;
  },
): Promise<GiveawayRow> {
  const now = nowIso();
  const result = await db
    .prepare(
      `INSERT INTO giveaways
        (guild_id, channel_id, title, prize, description, winners_count, status, ends_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    )
    .bind(
      input.guildId,
      input.channelId,
      input.title,
      input.prize,
      input.description,
      input.winnersCount,
      input.endsAt,
      input.createdBy,
      now,
    )
    .run();
  return (await getGiveawayById(db, Number(result.meta.last_row_id)))!;
}

export async function saveGiveawayMessage(
  db: D1Database,
  giveawayId: number,
  channelId: string,
  messageId: string,
): Promise<void> {
  await db
    .prepare('UPDATE giveaways SET channel_id = ?, message_id = ? WHERE id = ?')
    .bind(channelId, messageId, giveawayId)
    .run();
}

export async function countGiveawayEntries(db: D1Database, giveawayId: number): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM giveaway_entries WHERE giveaway_id = ?')
    .bind(giveawayId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

async function listGiveawayEntries(db: D1Database, giveawayId: number): Promise<GiveawayEntryRow[]> {
  const rows = await db
    .prepare('SELECT * FROM giveaway_entries WHERE giveaway_id = ? ORDER BY id ASC')
    .bind(giveawayId)
    .all<GiveawayEntryRow>();
  return rows.results ?? [];
}

async function listGiveawayWinners(db: D1Database, giveawayId: number): Promise<GiveawayWinnerRow[]> {
  const rows = await db
    .prepare('SELECT * FROM giveaway_winners WHERE giveaway_id = ? ORDER BY id ASC')
    .bind(giveawayId)
    .all<GiveawayWinnerRow>();
  return rows.results ?? [];
}

export async function enterGiveaway(
  db: D1Database,
  giveawayId: number,
  discordUserId: string,
  discordUsername: string,
): Promise<{ entered: boolean; alreadyEntered: boolean; entries: number }> {
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO giveaway_entries
        (giveaway_id, discord_user_id, discord_username, entered_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(giveawayId, discordUserId, discordUsername, nowIso())
    .run();
  const entries = await countGiveawayEntries(db, giveawayId);
  const entered = Number(result.meta.changes ?? 0) > 0;
  return { entered, alreadyEntered: !entered, entries };
}

function randomIndex(max: number): number {
  if (max <= 1) return 0;
  const bucket = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let value = 0;
  do {
    crypto.getRandomValues(bucket);
    value = bucket[0];
  } while (value >= limit);
  return value % max;
}

export function pickGiveawayWinners<T>(entries: T[], count: number): T[] {
  const pool = [...entries];
  const winners: T[] = [];
  const total = Math.min(Math.max(1, count), pool.length);
  for (let index = 0; index < total; index += 1) {
    const pick = randomIndex(pool.length);
    winners.push(pool.splice(pick, 1)[0]);
  }
  return winners;
}

function unixSeconds(value: string): number | null {
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.floor(time / 1000) : null;
}

export function buildGiveawayPayload(
  giveaway: GiveawayRow,
  entryCount: number,
  winners: GiveawayWinnerRow[] = [],
): GiveawayPayload {
  const active = giveaway.status === 'active';
  const endUnix = unixSeconds(giveaway.ends_at);
  const lines: string[] = [];
  if (giveaway.description) lines.push(giveaway.description);
  lines.push('');
  lines.push(`🎁 **Prize:** ${giveaway.prize}`);
  lines.push(`🏆 **Winners:** ${giveaway.winners_count}`);
  if (active) {
    lines.push(`⏰ **Ends:** ${endUnix ? `<t:${endUnix}:f> (<t:${endUnix}:R>)` : giveaway.ends_at}`);
    lines.push('');
    lines.push('Click **Enter giveaway** below. One entry per Discord account.');
  } else if (giveaway.status === 'canceled') {
    lines.push('');
    lines.push('This giveaway was canceled.');
  } else {
    lines.push('');
    lines.push(
      winners.length > 0
        ? `🎉 **Winners:** ${winners.map((winner) => `<@${winner.discord_user_id}>`).join(', ')}`
        : 'No valid entries, so no winners were picked this time.',
    );
  }

  const embed: Embed = {
    title: truncateText(`🎉 ${giveaway.title}`, 250),
    description: truncateText(lines.join('\n'), 3800),
    color: active ? GIVEAWAY_COLOR : ENDED_COLOR,
    fields: [
      { name: 'Status', value: active ? '🟢 Open' : giveaway.status === 'canceled' ? '⚪ Canceled' : '🏁 Ended', inline: true },
      { name: 'Entries', value: String(entryCount), inline: true },
    ],
    footer: { text: `Extended · Giveaways · #${giveaway.id}` },
    timestamp: giveaway.ended_at || giveaway.created_at,
  };
  if (active) {
    embed.fields!.push({
      name: 'How to enter',
      value: 'Press the green **Enter giveaway** button. You can enter once.',
      inline: false,
    });
  }

  let content: string | undefined;
  if (!active && giveaway.status === 'ended' && winners.length > 0) {
    content = `🎉 **Giveaway ended!** Winners: ${winners.map((winner) => `<@${winner.discord_user_id}>`).join(', ')}`;
  } else if (!active && giveaway.status === 'ended') {
    content = '🎉 **Giveaway ended.** No winners were picked this time.';
  } else if (giveaway.status === 'canceled') {
    content = 'This giveaway was canceled.';
  }

  return {
    ...(content ? { content } : {}),
    embeds: [embed],
    components: [
      {
        type: 1,
        components: [
          active
            ? {
                type: 2,
                style: 3,
                label: '🎉 Enter giveaway',
                custom_id: `giveaway:enter:${giveaway.id}`,
              }
            : {
                type: 2,
                style: 2,
                label: giveaway.status === 'canceled' ? 'Giveaway canceled' : 'Giveaway ended',
                custom_id: `giveaway:closed:${giveaway.id}`,
                disabled: true,
              },
        ],
      },
    ],
    allowed_mentions: {
      parse: [],
      ...(winners.length > 0 ? { users: winners.map((winner) => winner.discord_user_id).slice(0, 20) } : {}),
    },
  };
}

export async function refreshGiveawayMessage(
  env: Env,
  giveaway: GiveawayRow,
): Promise<{ ok: boolean; warning?: string }> {
  if (!giveaway.message_id || !giveaway.channel_id) {
    return { ok: false, warning: 'Giveaway message is missing.' };
  }
  try {
    const [entryCount, winners] = await Promise.all([
      countGiveawayEntries(env.DB, giveaway.id),
      listGiveawayWinners(env.DB, giveaway.id),
    ]);
    const payload = buildGiveawayPayload(giveaway, entryCount, winners);
    await discordApi(
      env,
      'PATCH',
      `/channels/${giveaway.channel_id}/messages/${giveaway.message_id}`,
      payload,
    );
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      warning: `Could not update the giveaway message: ${
        error instanceof Error ? error.message.slice(0, 180) : 'unknown error'
      }`,
    };
  }
}

export async function postGiveawayMessage(
  env: Env,
  giveaway: GiveawayRow,
): Promise<{ channelId: string; messageId: string }> {
  const payload = buildGiveawayPayload(giveaway, 0, []);
  const sent = await discordApi<{ id: string; channel_id?: string }>(
    env,
    'POST',
    `/channels/${giveaway.channel_id}/messages`,
    payload,
  );
  if (!sent?.id) throw new Error('Discord did not return a giveaway message id.');
  const channelId = sent.channel_id || giveaway.channel_id;
  await saveGiveawayMessage(env.DB, giveaway.id, channelId, sent.id);
  return { channelId, messageId: sent.id };
}

async function pickAndSaveWinners(
  db: D1Database,
  giveaway: GiveawayRow,
  replaceExisting: boolean,
): Promise<GiveawayWinnerRow[]> {
  const entries = await listGiveawayEntries(db, giveaway.id);
  if (replaceExisting) {
    await db.prepare('DELETE FROM giveaway_winners WHERE giveaway_id = ?').bind(giveaway.id).run();
  }
  const picked = pickGiveawayWinners(entries, giveaway.winners_count);
  const now = nowIso();
  for (const winner of picked) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO giveaway_winners
          (giveaway_id, discord_user_id, discord_username, picked_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(giveaway.id, winner.discord_user_id, winner.discord_username, now)
      .run();
  }
  return listGiveawayWinners(db, giveaway.id);
}

export async function endGiveaway(
  env: Env,
  giveaway: GiveawayRow,
  options: { reroll?: boolean } = {},
): Promise<{ giveaway: GiveawayRow; winners: GiveawayWinnerRow[]; warning?: string }> {
  const reroll = Boolean(options.reroll);
  if (reroll && giveaway.status !== 'ended') {
    throw new Error('Only ended giveaways can be re-rolled.');
  }
  if (!reroll && giveaway.status !== 'active') {
    throw new Error('That giveaway is not active.');
  }

  const winners = reroll
    ? await pickAndSaveWinners(env.DB, giveaway, true)
    : await (async () => {
        await env.DB
          .prepare("UPDATE giveaways SET status = 'ended', ended_at = ? WHERE id = ? AND status = 'active'")
          .bind(nowIso(), giveaway.id)
          .run();
        return pickAndSaveWinners(env.DB, giveaway, true);
      })();

  const updated = (await getGiveawayById(env.DB, giveaway.id)) ?? giveaway;
  const refreshed = await refreshGiveawayMessage(env, updated);
  return { giveaway: updated, winners, ...(refreshed.warning ? { warning: refreshed.warning } : {}) };
}

export async function cancelGiveaway(
  env: Env,
  giveaway: GiveawayRow,
): Promise<{ giveaway: GiveawayRow; warning?: string }> {
  if (giveaway.status !== 'active') throw new Error('That giveaway is not active.');
  await env.DB
    .prepare("UPDATE giveaways SET status = 'canceled', ended_at = ? WHERE id = ? AND status = 'active'")
    .bind(nowIso(), giveaway.id)
    .run();
  const updated = (await getGiveawayById(env.DB, giveaway.id)) ?? giveaway;
  const refreshed = await refreshGiveawayMessage(env, updated);
  return { giveaway: updated, ...(refreshed.warning ? { warning: refreshed.warning } : {}) };
}

export async function drawDueGiveaways(
  env: Env,
  now = new Date(),
): Promise<{
  drawn: Array<{ id: number; title: string; winners: Array<{ discord_user_id: string; discord_username: string }> }>;
  warnings: string[];
}> {
  const rows = await env.DB
    .prepare("SELECT * FROM giveaways WHERE status = 'active' AND ends_at <= ? ORDER BY ends_at ASC LIMIT 20")
    .bind(now.toISOString())
    .all<Record<string, unknown>>();
  const due = (rows.results ?? []).map((row) => parseGiveaway(row)!).filter(Boolean);
  const drawn: Array<{ id: number; title: string; winners: Array<{ discord_user_id: string; discord_username: string }> }> = [];
  const warnings: string[] = [];
  for (const giveaway of due) {
    try {
      const result = await endGiveaway(env, giveaway);
      drawn.push({
        id: result.giveaway.id,
        title: result.giveaway.title,
        winners: result.winners.map((winner) => ({
          discord_user_id: winner.discord_user_id,
          discord_username: winner.discord_username,
        })),
      });
      if (result.warning) warnings.push(result.warning);
    } catch (error) {
      warnings.push(
        `Could not draw giveaway #${giveaway.id}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
  return { drawn, warnings };
}

export interface PublicGiveaway {
  id: number;
  title: string;
  prize: string;
  description: string;
  winnersCount: number;
  status: 'active' | 'ended';
  endsAt: string;
  createdAt: string;
  endedAt: string | null;
  entries: number;
  winners: Array<{ username: string }>;
}

export async function listPublicGiveaways(db: D1Database, now = new Date()): Promise<PublicGiveaway[]> {
  const rows = await db
    .prepare("SELECT * FROM giveaways WHERE status IN ('active', 'ended') ORDER BY created_at DESC, id DESC LIMIT 12")
    .all<Record<string, unknown>>();
  const giveaways = (rows.results ?? []).map((row) => parseGiveaway(row)!).filter(Boolean);
  const active: PublicGiveaway[] = [];
  const ended: PublicGiveaway[] = [];
  for (const giveaway of giveaways) {
    const [entries, winners] = await Promise.all([
      countGiveawayEntries(db, giveaway.id),
      listGiveawayWinners(db, giveaway.id),
    ]);
    const isActive = giveaway.status === 'active' && Date.parse(giveaway.ends_at) > now.getTime();
    const item: PublicGiveaway = {
      id: giveaway.id,
      title: giveaway.title,
      prize: giveaway.prize,
      description: giveaway.description,
      winnersCount: giveaway.winners_count,
      status: isActive ? 'active' : 'ended',
      endsAt: giveaway.ends_at,
      createdAt: giveaway.created_at,
      endedAt: giveaway.ended_at,
      entries,
      winners: winners.map((winner) => ({ username: winner.discord_username })),
    };
    if (isActive) active.push(item);
    else if (winners.length > 0) ended.push(item);
  }
  return [...active, ...ended.slice(0, 3)];
}
