import { discordApi } from './discord-api';
import { nowIso, truncateText } from './db';
import { getRuntimeState, setRuntimeState } from './store';
import type {
  Env,
  GuardEventRow,
  GuardRuntimeRow,
  GuildSettings,
} from './types';

const DISCORD_ID_RE = /^\d{15,22}$/;
const CONTAINMENT_OUTCOMES = new Set([
  'roles_stripped',
  'roles_stripped_lockdown',
  'lockdown_enabled',
  'containment_failed',
  'containment_no_roles',
]);

const DANGEROUS_PERMISSION_BITS = [
  1n, // KICK_MEMBERS
  2n, // BAN_MEMBERS
  3n, // ADMINISTRATOR
  4n, // MANAGE_CHANNELS
  5n, // MANAGE_GUILD
  17n, // MENTION_EVERYONE
  28n, // MANAGE_ROLES
  29n, // MANAGE_WEBHOOKS
  33n, // MANAGE_EVENTS
  34n, // MANAGE_THREADS
];

const AUDIT_RULES: Record<number, { action: string; label: string; points: number }> = {
  12: { action: 'channel_delete', label: 'Deleted a channel', points: 2 },
  15: { action: 'channel_permission_delete', label: 'Removed a channel permission overwrite', points: 1 },
  20: { action: 'member_kick', label: 'Kicked a member', points: 1 },
  21: { action: 'member_prune', label: 'Pruned members', points: 2 },
  22: { action: 'member_ban', label: 'Banned a member', points: 1 },
  28: { action: 'bot_add', label: 'Added a bot', points: 2 },
  32: { action: 'role_delete', label: 'Deleted a role', points: 2 },
  50: { action: 'webhook_create', label: 'Created a webhook', points: 1 },
  52: { action: 'webhook_delete', label: 'Deleted a webhook', points: 1 },
  114: { action: 'thread_delete', label: 'Deleted a thread', points: 1 },
};

export function dangerousPermissionMask(): bigint {
  return DANGEROUS_PERMISSION_BITS.reduce((mask, bit) => mask | (1n << bit), 0n);
}

export function isDiscordId(value: unknown): value is string {
  return typeof value === 'string' && DISCORD_ID_RE.test(value.trim());
}

export function snowflakeTime(value: string): number {
  try {
    return Number((BigInt(value) >> 22n) + 1420070400000n);
  } catch {
    return 0;
  }
}

export function parseIdList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((value) => String(value).trim()).filter(Boolean)));
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parseIdList(parsed);
  } catch {
    // Ignore malformed JSON lists.
  }
  return [];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export interface GuardSettingsView {
  guildId: string;
  guildName: string | null;
  ownerId: string | null;
  verifyChannelId: string;
  verifyMessageId: string;
  verifiedRoleId: string;
  unverifiedRoleId: string;
  verifyMode: 'standard' | 'purchase';
  minAccountAgeDays: number;
  logChannelId: string;
  guardEnabled: boolean;
  guardActionLimit: number;
  guardWindowSeconds: number;
  guardPunishment: 'strip' | 'lockdown';
  guardWhitelist: string[];
  guardTrustedRoles: string[];
  lockdown: boolean;
  lockdownAt: string | null;
  cursorSet: boolean;
  updatedAt: string;
}

export interface DiscordRoleView {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed: boolean;
  dangerous: boolean;
  isEveryone: boolean;
}

export interface DiscordChannelView {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
}

export interface DiscordOverview {
  guildId: string;
  guildName: string | null;
  ownerId: string | null;
  botUserId: string | null;
  botName: string | null;
  botHighestPosition: number;
  channels: DiscordChannelView[];
  roles: DiscordRoleView[];
  error: string | null;
}

export interface GuardEventView {
  id: number;
  action: string;
  executorId: string | null;
  executorName: string | null;
  target: string | null;
  points: number;
  outcome: string;
  detail: string | null;
  createdAt: string;
}

export interface GuardOverview {
  settings: GuardSettingsView;
  runtime: {
    online: boolean;
    lastHeartbeatAt: string | null;
    botUserId: string | null;
    botUsername: string | null;
    intents: number | null;
    lastError: string | null;
  };
  events: GuardEventView[];
  discord: DiscordOverview | null;
  flags: {
    botToken: boolean;
    guardToken: boolean;
    guildId: boolean;
    liveGuardOnline: boolean;
  };
}

export async function ensureGuildSettings(db: D1Database, guildId: string): Promise<GuildSettings> {
  const now = nowIso();
  await db
    .prepare(
      `INSERT OR IGNORE INTO guild_settings (guild_id, updated_at)
       VALUES (?, ?)`,
    )
    .bind(guildId, now)
    .run();
  const row = await db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').bind(guildId).first<GuildSettings>();
  if (!row) throw new Error('Could not load server settings.');
  return row;
}

export async function getGuildSettings(db: D1Database, guildId: string): Promise<GuildSettings | null> {
  return db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').bind(guildId).first<GuildSettings>();
}

export async function resolveGuildId(
  env: Env,
  db: D1Database,
  requested?: unknown,
): Promise<string> {
  if (isDiscordId(requested)) return requested.trim();
  const fromEnv = env.DISCORD_GUILD_ID?.trim();
  if (isDiscordId(fromEnv)) return fromEnv;
  const row = await db
    .prepare('SELECT guild_id FROM guild_settings ORDER BY updated_at DESC LIMIT 1')
    .first<{ guild_id: string }>();
  return row && isDiscordId(row.guild_id) ? row.guild_id : '';
}

export function serializeSettings(row: GuildSettings, fallbackGuildId = ''): GuardSettingsView {
  return {
    guildId: row.guild_id || fallbackGuildId,
    guildName: row.guild_name,
    ownerId: row.guild_owner_id,
    verifyChannelId: row.verify_channel_id ?? '',
    verifyMessageId: row.verify_message_id ?? '',
    verifiedRoleId: row.verified_role_id ?? '',
    unverifiedRoleId: row.unverified_role_id ?? '',
    verifyMode: row.verify_mode === 'purchase' ? 'purchase' : 'standard',
    minAccountAgeDays: Number(row.min_account_age_days ?? 0),
    logChannelId: row.log_channel_id ?? '',
    guardEnabled: Boolean(row.guard_enabled),
    guardActionLimit: Number(row.guard_action_limit ?? 4),
    guardWindowSeconds: Number(row.guard_window_seconds ?? 60),
    guardPunishment: row.guard_punishment === 'lockdown' ? 'lockdown' : 'strip',
    guardWhitelist: parseIdList(row.guard_whitelist),
    guardTrustedRoles: parseIdList(row.guard_trusted_roles),
    lockdown: Boolean(row.lockdown),
    lockdownAt: row.lockdown_at,
    cursorSet: Boolean(row.guard_cursor),
    updatedAt: row.updated_at,
  };
}

function emptySettingsView(guildId: string): GuardSettingsView {
  return {
    guildId,
    guildName: null,
    ownerId: null,
    verifyChannelId: '',
    verifyMessageId: '',
    verifiedRoleId: '',
    unverifiedRoleId: '',
    verifyMode: 'standard',
    minAccountAgeDays: 7,
    logChannelId: '',
    guardEnabled: true,
    guardActionLimit: 4,
    guardWindowSeconds: 60,
    guardPunishment: 'strip',
    guardWhitelist: [],
    guardTrustedRoles: [],
    lockdown: false,
    lockdownAt: null,
    cursorSet: false,
    updatedAt: '',
  };
}

function parseIdInput(value: unknown, label: string, required = false): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) {
    if (required) throw new Error(`${label} is required.`);
    return null;
  }
  if (!isDiscordId(raw)) throw new Error(`${label} must be a Discord ID made of numbers.`);
  return raw;
}

function parseIdArray(value: unknown, label: string, max: number): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be a list.`);
  const unique = Array.from(new Set(value.map((item) => String(item).trim()).filter(Boolean)));
  if (unique.length > max) throw new Error(`Keep ${label} to ${max} entries or fewer.`);
  for (const id of unique) {
    if (!isDiscordId(id)) throw new Error(`${label} must contain Discord IDs made of numbers.`);
  }
  return unique;
}

export async function saveGuardSettings(env: Env, input: Record<string, unknown>): Promise<GuildSettings> {
  const db = env.DB;
  const guildId = String(input.guildId ?? '').trim();
  if (!isDiscordId(guildId)) {
    throw new Error('Enter your Discord server ID (numbers only) before saving.');
  }

  const verifyChannelId = parseIdInput(input.verifyChannelId, 'Verification channel');
  const verifiedRoleId = parseIdInput(input.verifiedRoleId, 'Verified role');
  const unverifiedRoleId = parseIdInput(input.unverifiedRoleId, 'Unverified role');
  const logChannelId = parseIdInput(input.logChannelId, 'Guard log channel');
  if (verifiedRoleId && unverifiedRoleId && verifiedRoleId === unverifiedRoleId) {
    throw new Error('Use two different roles for Verified and Unverified.');
  }

  const modeRaw = String(input.verifyMode ?? 'standard');
  if (modeRaw !== 'standard' && modeRaw !== 'purchase') {
    throw new Error('Verification mode must be standard or purchase.');
  }
  const punishmentRaw = String(input.guardPunishment ?? 'strip');
  if (punishmentRaw !== 'strip' && punishmentRaw !== 'lockdown') {
    throw new Error('Guard punishment must be strip or lockdown.');
  }

  const minAccountAgeDays = clampInt(input.minAccountAgeDays, 7, 0, 365);
  const guardActionLimit = clampInt(input.guardActionLimit, 4, 2, 25);
  const guardWindowSeconds = clampInt(input.guardWindowSeconds, 60, 10, 600);
  const whitelist = parseIdArray(input.guardWhitelist, 'Whitelisted users', 50);
  const trustedRoles = parseIdArray(input.guardTrustedRoles, 'Trusted roles', 30);

  await ensureGuildSettings(db, guildId);
  const now = nowIso();
  await db
    .prepare(
      `UPDATE guild_settings SET
         verify_channel_id = ?,
         verified_role_id = ?,
         unverified_role_id = ?,
         verify_mode = ?,
         min_account_age_days = ?,
         log_channel_id = ?,
         guard_enabled = ?,
         guard_action_limit = ?,
         guard_window_seconds = ?,
         guard_punishment = ?,
         guard_whitelist = ?,
         guard_trusted_roles = ?,
         updated_at = ?
       WHERE guild_id = ?`,
    )
    .bind(
      verifyChannelId,
      verifiedRoleId,
      unverifiedRoleId,
      modeRaw,
      minAccountAgeDays,
      logChannelId,
      input.guardEnabled === false ? 0 : 1,
      guardActionLimit,
      guardWindowSeconds,
      punishmentRaw,
      JSON.stringify(whitelist),
      JSON.stringify(trustedRoles),
      now,
      guildId,
    )
    .run();
  return ensureGuildSettings(db, guildId);
}

export async function getGuardRuntime(db: D1Database): Promise<GuardRuntimeRow | null> {
  return db.prepare('SELECT * FROM guard_runtime WHERE id = 1').first<GuardRuntimeRow>();
}

export async function logGuardEvent(
  db: D1Database,
  event: {
    guildId: string;
    action: string;
    executorId?: string | null;
    executorName?: string | null;
    target?: string | null;
    points?: number;
    outcome?: string;
    detail?: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO guard_events
        (guild_id, executor_id, executor_name, action, target, points, outcome, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      event.guildId,
      event.executorId ?? null,
      event.executorName ?? null,
      event.action,
      event.target ?? null,
      event.points ?? 0,
      event.outcome ?? 'logged',
      event.detail ? truncateText(event.detail, 1000) : null,
      nowIso(),
    )
    .run();
}

export async function getRecentGuardEvents(db: D1Database, guildId: string, limit = 40): Promise<GuardEventRow[]> {
  if (!isDiscordId(guildId)) return [];
  const rows = await db
    .prepare('SELECT * FROM guard_events WHERE guild_id = ? ORDER BY id DESC LIMIT ?')
    .bind(guildId, limit)
    .all<GuardEventRow>();
  return rows.results ?? [];
}

export interface LogEmbed {
  title: string;
  description?: string;
  color?: number;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
}

export async function postGuildLog(
  env: Env,
  guildId: string,
  embed: LogEmbed,
): Promise<{ sent: boolean; error?: string }> {
  if (!env.DISCORD_BOT_TOKEN?.trim()) return { sent: false, error: 'Discord bot token is not configured.' };
  const settings = isDiscordId(guildId) ? await getGuildSettings(env.DB, guildId) : null;
  const channelId = settings?.log_channel_id || env.DISCORD_SUPPORT_CHANNEL_ID;
  if (!channelId) return { sent: false, error: 'No guard log channel is set.' };
  const payloadEmbed = {
    title: truncateText(embed.title, 250),
    ...(embed.description ? { description: truncateText(embed.description, 2000) } : {}),
    color: embed.color ?? 0xb26bff,
    ...(embed.fields
      ? {
          fields: embed.fields.map((field) => ({
            name: truncateText(field.name, 256),
            value: truncateText(field.value || '—', 1024),
            inline: Boolean(field.inline),
          })),
        }
      : {}),
    ...(embed.footer ? { footer: { text: truncateText(embed.footer.text, 2048) } } : {}),
    ...(embed.timestamp ? { timestamp: embed.timestamp } : {}),
  };
  try {
    await discordApi(env, 'POST', `/channels/${channelId}/messages`, {
      embeds: [payloadEmbed],
      allowed_mentions: { parse: [] },
    });
    return { sent: true };
  } catch (error) {
    console.error('Guard log failed:', errorMessage(error));
    return { sent: false, error: errorMessage(error) };
  }
}

interface DiscordRole {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed?: boolean;
}

interface DiscordGuild {
  id: string;
  name: string;
  owner_id: string;
}

async function fetchRoleContext(
  env: Env,
  guildId: string,
): Promise<{ roles: DiscordRole[]; botUserId: string; botHighest: number }> {
  const [roles, me] = await Promise.all([
    discordApi<DiscordRole[]>(env, 'GET', `/guilds/${guildId}/roles`),
    discordApi<{ id: string }>(env, 'GET', '/users/@me'),
  ]);
  const roleList = roles ?? [];
  const botUserId = me?.id ?? env.DISCORD_APPLICATION_ID ?? '';
  let botHighest = 0;
  if (botUserId) {
    try {
      const member = await discordApi<{ roles?: string[] }>(
        env,
        'GET',
        `/guilds/${guildId}/members/${botUserId}`,
      );
      const positions = new Map(roleList.map((role) => [role.id, Number(role.position ?? 0)]));
      for (const roleId of member?.roles ?? []) {
        botHighest = Math.max(botHighest, positions.get(roleId) ?? 0);
      }
    } catch {
      // The bot may not be in the guild yet, or the member lookup failed.
    }
  }
  return { roles: roleList, botUserId, botHighest };
}

export async function fetchGuildOverview(env: Env, guildId: string): Promise<DiscordOverview> {
  const empty: DiscordOverview = {
    guildId,
    guildName: null,
    ownerId: null,
    botUserId: null,
    botName: null,
    botHighestPosition: 0,
    channels: [],
    roles: [],
    error: null,
  };
  if (!env.DISCORD_BOT_TOKEN?.trim()) return { ...empty, error: 'DISCORD_BOT_TOKEN is not set.' };
  if (!isDiscordId(guildId)) return { ...empty, error: 'Enter a Discord server ID first.' };
  try {
    const [guild, channels, roles, me] = await Promise.all([
      discordApi<DiscordGuild>(env, 'GET', `/guilds/${guildId}`),
      discordApi<Array<{ id: string; name: string; type: number; parent_id?: string | null }>>(
        env,
        'GET',
        `/guilds/${guildId}/channels`,
      ),
      discordApi<DiscordRole[]>(env, 'GET', `/guilds/${guildId}/roles`),
      discordApi<{ id: string; username: string }>(env, 'GET', '/users/@me'),
    ]);
    const mask = dangerousPermissionMask();
    const roleViews: DiscordRoleView[] = (roles ?? [])
      .map((role) => {
        let dangerous = false;
        try {
          dangerous = (BigInt(role.permissions || '0') & mask) !== 0n;
        } catch {
          dangerous = false;
        }
        return {
          id: role.id,
          name: role.name,
          permissions: role.permissions || '0',
          position: Number(role.position ?? 0),
          managed: Boolean(role.managed),
          dangerous,
          isEveryone: role.id === guildId,
        };
      })
      .sort((a, b) => b.position - a.position);

    let botHighest = 0;
    if (me?.id) {
      try {
        const member = await discordApi<{ roles?: string[] }>(
          env,
          'GET',
          `/guilds/${guildId}/members/${me.id}`,
        );
        const positions = new Map(roleViews.map((role) => [role.id, role.position]));
        for (const roleId of member?.roles ?? []) {
          botHighest = Math.max(botHighest, positions.get(roleId) ?? 0);
        }
      } catch {
        // The bot may not be in the guild yet.
      }
    }

    return {
      guildId,
      guildName: guild?.name ?? null,
      ownerId: guild?.owner_id ?? null,
      botUserId: me?.id ?? null,
      botName: me?.username ?? null,
      botHighestPosition: botHighest,
      channels: (channels ?? [])
        .map((channel) => ({
          id: channel.id,
          name: channel.name,
          type: Number(channel.type ?? 0),
          parentId: channel.parent_id ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      roles: roleViews,
      error: null,
    };
  } catch (error) {
    return { ...empty, error: errorMessage(error) };
  }
}

async function ensureGuildMeta(
  env: Env,
  guildId: string,
  settings: GuildSettings,
): Promise<GuildSettings> {
  if (settings.guild_owner_id && settings.guild_name) return settings;
  try {
    const guild = await discordApi<DiscordGuild>(env, 'GET', `/guilds/${guildId}`);
    if (guild?.owner_id) {
      await env.DB.prepare(
        `UPDATE guild_settings
         SET guild_name = COALESCE(?, guild_name), guild_owner_id = COALESCE(?, guild_owner_id)
         WHERE guild_id = ?`,
      )
        .bind(guild.name ?? null, guild.owner_id, guildId)
        .run();
      return (await getGuildSettings(env.DB, guildId)) ?? settings;
    }
  } catch (error) {
    console.error('Guild meta lookup failed:', errorMessage(error));
  }
  return settings;
}

export async function isGuildOwner(env: Env, guildId: string, userId: string): Promise<boolean> {
  if (!isDiscordId(guildId) || !isDiscordId(userId)) return false;
  const settings = await ensureGuildMeta(
    env,
    guildId,
    await ensureGuildSettings(env.DB, guildId),
  );
  return Boolean(settings.guild_owner_id && settings.guild_owner_id === userId);
}

export async function getGuardOverview(env: Env, requestedGuildId = ''): Promise<GuardOverview> {
  const guildId = await resolveGuildId(env, env.DB, requestedGuildId);
  const settingsRow = guildId ? await ensureGuildSettings(env.DB, guildId) : null;
  const settings = settingsRow ? serializeSettings(settingsRow, guildId) : emptySettingsView('');
  const [runtimeRow, events, discord] = await Promise.all([
    getGuardRuntime(env.DB),
    guildId ? getRecentGuardEvents(env.DB, guildId) : Promise.resolve([] as GuardEventRow[]),
    guildId && env.DISCORD_BOT_TOKEN?.trim()
      ? fetchGuildOverview(env, guildId)
      : Promise.resolve(null as DiscordOverview | null),
  ]);
  const online = Boolean(
    runtimeRow?.last_heartbeat_at &&
      Date.now() - Date.parse(runtimeRow.last_heartbeat_at) < 90_000,
  );
  return {
    settings,
    runtime: {
      online,
      lastHeartbeatAt: runtimeRow?.last_heartbeat_at ?? null,
      botUserId: runtimeRow?.bot_user_id ?? null,
      botUsername: runtimeRow?.bot_username ?? null,
      intents: runtimeRow?.intents != null ? Number(runtimeRow.intents) : null,
      lastError: runtimeRow?.last_error ?? null,
    },
    events: events.map((event) => ({
      id: Number(event.id),
      action: event.action,
      executorId: event.executor_id,
      executorName: event.executor_name,
      target: event.target,
      points: Number(event.points),
      outcome: event.outcome,
      detail: event.detail,
      createdAt: event.created_at,
    })),
    discord,
    flags: {
      botToken: Boolean(env.DISCORD_BOT_TOKEN?.trim()),
      guardToken: Boolean(env.GUARD_TOKEN?.trim()),
      guildId: Boolean(env.DISCORD_GUILD_ID?.trim()),
      liveGuardOnline: online,
    },
  };
}

export interface GuardAuditEntry {
  id?: string;
  action_type?: number;
  user_id?: string | null;
  target_id?: string | null;
  changes?: unknown[];
  options?: Record<string, unknown>;
}

async function stripDangerousRoles(
  env: Env,
  guildId: string,
  userId: string,
  protectedRoles: string[],
): Promise<{
  removed: string[];
  failed: string[];
  skippedAbove: string[];
  remainingDangerous: boolean;
  note: string;
}> {
  const mask = dangerousPermissionMask();
  let member: { roles?: string[] } | null = null;
  try {
    member = await discordApi<{ roles?: string[] }>(env, 'GET', `/guilds/${guildId}/members/${userId}`);
  } catch (error) {
    return {
      removed: [],
      failed: [],
      skippedAbove: [],
      remainingDangerous: false,
      note: `Could not load the member: ${errorMessage(error)}`,
    };
  }
  const ctx = await fetchRoleContext(env, guildId);
  const memberRoleIds = new Set(member?.roles ?? []);
  const targetRoles = ctx.roles.filter((role) => {
    if (role.id === guildId || !memberRoleIds.has(role.id)) return false;
    try {
      return (BigInt(role.permissions || '0') & mask) !== 0n;
    } catch {
      return false;
    }
  });

  const removed: string[] = [];
  const failed: string[] = [];
  const skippedAbove: string[] = [];
  for (const role of targetRoles) {
    if (protectedRoles.includes(role.id)) continue;
    if (Number(role.position ?? 0) >= ctx.botHighest) {
      skippedAbove.push(role.name);
      continue;
    }
    try {
      await discordApi(env, 'DELETE', `/guilds/${guildId}/members/${userId}/roles/${role.id}`);
      removed.push(role.name);
    } catch (error) {
      console.error('Role strip failed:', errorMessage(error));
      failed.push(role.name);
    }
  }
  return {
    removed,
    failed,
    skippedAbove,
    remainingDangerous: failed.length > 0 || skippedAbove.length > 0,
    note: '',
  };
}

export interface LockdownResult {
  ok: boolean;
  message: string;
  changed: string[];
  skipped: string[];
  failed: string[];
}

export async function setLockdownMode(
  env: Env,
  guildId: string,
  enabled: boolean,
  actor: string,
): Promise<LockdownResult> {
  if (!isDiscordId(guildId)) throw new Error('Enter a valid Discord server ID.');
  if (!env.DISCORD_BOT_TOKEN?.trim()) throw new Error('Discord bot token is not configured.');
  const settings = await ensureGuildSettings(env.DB, guildId);
  const ctx = await fetchRoleContext(env, guildId);
  const mask = dangerousPermissionMask();
  const protectedRoles = parseIdList(settings.guard_trusted_roles);

  if (enabled) {
    if (settings.lockdown) {
      return {
        ok: true,
        message: 'Lockdown is already active.',
        changed: [],
        skipped: [],
        failed: [],
      };
    }
    const snapshot: Record<string, string> = {};
    const changed: string[] = [];
    const skipped: string[] = [];
    const failed: string[] = [];
    for (const role of ctx.roles) {
      if (role.managed) {
        skipped.push(`${role.name} (managed)`);
        continue;
      }
      const isEveryone = role.id === guildId;
      if (!isEveryone && protectedRoles.includes(role.id)) {
        skipped.push(`${role.name} (protected)`);
        continue;
      }
      if (!isEveryone && Number(role.position ?? 0) >= ctx.botHighest) {
        skipped.push(`${role.name} (above bot role)`);
        continue;
      }
      let current: bigint;
      try {
        current = BigInt(role.permissions || '0');
      } catch {
        skipped.push(`${role.name} (unreadable permissions)`);
        continue;
      }
      const next = current & ~mask;
      if (next === current) continue;
      try {
        await discordApi(env, 'PATCH', `/guilds/${guildId}/roles/${role.id}`, {
          permissions: next.toString(),
        });
        snapshot[role.id] = role.permissions;
        changed.push(role.name);
      } catch (error) {
        failed.push(`${role.name}: ${errorMessage(error)}`);
      }
    }
    if (changed.length === 0 && failed.length > 0) {
      throw new Error(`Could not update any role. ${failed[0]}`);
    }
    const now = nowIso();
    await env.DB.prepare(
      `UPDATE guild_settings
       SET lockdown = 1, lockdown_at = ?, guard_snapshot = ?, updated_at = ?
       WHERE guild_id = ?`,
    )
      .bind(now, JSON.stringify(snapshot), now, guildId)
      .run();

    const detail = `Changed: ${changed.join(', ') || 'none'}${
      skipped.length ? ` · Skipped: ${skipped.join(', ')}` : ''
    }${failed.length ? ` · Failed: ${failed.join('; ')}` : ''}`;
    await logGuardEvent(env.DB, {
      guildId,
      action: 'lockdown',
      executorName: actor,
      outcome: 'enabled',
      detail,
    });
    await postGuildLog(env, guildId, {
      title: 'Lockdown enabled',
      color: 0xff4d4d,
      description: `Server guard lockdown was turned on by ${actor}. Dangerous permissions were removed from unprotected roles.`,
      fields: [
        { name: 'Roles changed', value: changed.join(', ') || 'None needed', inline: false },
        { name: 'Skipped', value: skipped.join(', ') || 'None', inline: false },
        { name: 'Failed', value: failed.join('; ') || 'None', inline: false },
      ],
      footer: { text: 'Extended Server Guard' },
      timestamp: now,
    });
    return {
      ok: true,
      message: `Lockdown is on. Changed ${changed.length} role(s)${
        skipped.length ? `, skipped ${skipped.length}` : ''
      }${failed.length ? `, ${failed.length} failed` : ''}.`,
      changed,
      skipped,
      failed,
    };
  }

  if (!settings.lockdown && !settings.guard_snapshot) {
    return { ok: true, message: 'Lockdown is not active.', changed: [], skipped: [], failed: [] };
  }
  let snapshot: Record<string, string> = {};
  try {
    const parsed = JSON.parse(settings.guard_snapshot ?? '{}');
    if (parsed && typeof parsed === 'object') snapshot = parsed as Record<string, string>;
  } catch {
    snapshot = {};
  }
  const restored: string[] = [];
  const failed: string[] = [];
  for (const [roleId, permissions] of Object.entries(snapshot)) {
    const role = ctx.roles.find((item) => item.id === roleId);
    if (!role) {
      failed.push(`${roleId} (role no longer exists)`);
      continue;
    }
    const isEveryone = roleId === guildId;
    if (!isEveryone && (role.managed || Number(role.position ?? 0) >= ctx.botHighest)) {
      failed.push(`${role.name} (above bot role or managed)`);
      continue;
    }
    try {
      await discordApi(env, 'PATCH', `/guilds/${guildId}/roles/${roleId}`, { permissions });
      restored.push(role.name);
    } catch (error) {
      failed.push(`${role.name}: ${errorMessage(error)}`);
    }
  }
  const now = nowIso();
  await env.DB.prepare(
    `UPDATE guild_settings
     SET lockdown = 0, lockdown_at = NULL, guard_snapshot = NULL, updated_at = ?
     WHERE guild_id = ?`,
  )
    .bind(now, guildId)
    .run();
  const detail = `Restored: ${restored.join(', ') || 'none'}${
    failed.length ? ` · Failed: ${failed.join('; ')}` : ''
  }`;
  await logGuardEvent(env.DB, {
    guildId,
    action: 'lockdown',
    executorName: actor,
    outcome: 'disabled',
    detail,
  });
  await postGuildLog(env, guildId, {
    title: 'Lockdown lifted',
    color: 0x3fb984,
    description: `Lockdown was turned off by ${actor}. Saved role permissions were restored.`,
    fields: [
      { name: 'Roles restored', value: restored.join(', ') || 'None', inline: false },
      { name: 'Failed to restore', value: failed.join('; ') || 'None', inline: false },
    ],
    footer: { text: 'Extended Server Guard' },
    timestamp: now,
  });
  return {
    ok: true,
    message: `Lockdown is off. Restored ${restored.length} role(s)${
      failed.length ? `, ${failed.length} failed` : ''
    }.`,
    changed: restored,
    skipped: [],
    failed,
  };
}

async function advanceCursor(db: D1Database, guildId: string, entryId: string | null): Promise<void> {
  if (!entryId || !/^\d+$/.test(entryId)) return;
  await db
    .prepare(
      `UPDATE guild_settings
       SET guard_cursor = CASE
         WHEN guard_cursor IS NULL OR LENGTH(guard_cursor) < LENGTH(?) OR (LENGTH(guard_cursor) = LENGTH(?) AND guard_cursor < ?)
         THEN ? ELSE guard_cursor END
       WHERE guild_id = ?`,
    )
    .bind(entryId, entryId, entryId, entryId, guildId)
    .run();
}

async function evaluateAuditEntry(
  env: Env,
  guildId: string,
  entry: GuardAuditEntry,
  executor: { id?: string; username?: string },
): Promise<{ outcome: string; action?: string; score?: number }> {
  const db = env.DB;
  let settings = await ensureGuildSettings(db, guildId);
  if (!settings.guard_enabled) return { outcome: 'guard_off' };

  const rule = AUDIT_RULES[Number(entry.action_type)];
  if (!rule) return { outcome: 'ignored' };

  const entryId = entry.id && /^\d+$/.test(String(entry.id)) ? String(entry.id) : null;
  await advanceCursor(db, guildId, entryId);

  const executorId = String(entry.user_id ?? executor.id ?? '').trim();
  if (!isDiscordId(executorId)) return { outcome: 'ignored' };
  settings = await ensureGuildMeta(env, guildId, settings);

  const runtime = await getGuardRuntime(db);
  const selfIds = [env.DISCORD_APPLICATION_ID?.trim(), runtime?.bot_user_id?.trim()].filter(Boolean);
  const whitelist = parseIdList(settings.guard_whitelist);
  const trustedRoles = parseIdList(settings.guard_trusted_roles);
  const username =
    executor.username?.trim() || (entry.user_id ? `user ${entry.user_id}` : 'unknown user');
  const target = entry.target_id ? String(entry.target_id) : null;

  let exemptReason = '';
  if (settings.guild_owner_id && executorId === settings.guild_owner_id) {
    exemptReason = 'server owner';
  } else if (selfIds.includes(executorId)) {
    exemptReason = 'Extended bot';
  } else if (whitelist.includes(executorId)) {
    exemptReason = 'whitelisted user';
  } else if (trustedRoles.length > 0) {
    try {
      const member = await discordApi<{ roles?: string[] }>(
        env,
        'GET',
        `/guilds/${guildId}/members/${executorId}`,
      );
      if ((member?.roles ?? []).some((roleId) => trustedRoles.includes(roleId))) {
        exemptReason = 'trusted role';
      }
    } catch {
      // If the member lookup fails, keep evaluating the event.
    }
  }

  if (exemptReason) {
    await logGuardEvent(db, {
      guildId,
      executorId,
      executorName: username,
      action: rule.action,
      target,
      points: 0,
      outcome: 'exempt',
      detail: `${rule.label} · ${exemptReason}`,
    });
    return { outcome: 'exempt', action: rule.action };
  }

  await logGuardEvent(db, {
    guildId,
    executorId,
    executorName: username,
    action: rule.action,
    target,
    points: rule.points,
    outcome: 'counted',
    detail: rule.label,
  });

  const windowStart = new Date(Date.now() - Number(settings.guard_window_seconds) * 1000).toISOString();
  const scoreRow = await db
    .prepare(
      `SELECT COALESCE(SUM(points), 0) AS score
       FROM guard_events
       WHERE guild_id = ? AND executor_id = ? AND created_at >= ?`,
    )
    .bind(guildId, executorId, windowStart)
    .first<{ score: number }>();
  const score = Number(scoreRow?.score ?? 0);
  if (score < Number(settings.guard_action_limit)) {
    return { outcome: 'counted', action: rule.action, score };
  }

  const protectedRoles = parseIdList(settings.guard_trusted_roles);
  let strip = {
    removed: [] as string[],
    failed: [] as string[],
    skippedAbove: [] as string[],
    remainingDangerous: false,
    note: '',
  };
  try {
    strip = await stripDangerousRoles(env, guildId, executorId, protectedRoles);
  } catch (error) {
    strip.note = `Could not strip roles: ${errorMessage(error)}`;
  }

  let lockdownOn = false;
  let lockdownNote = '';
  let lockdownFailed = false;
  if (settings.guard_punishment === 'lockdown' && !settings.lockdown) {
    try {
      const result = await setLockdownMode(
        env,
        guildId,
        true,
        `Extended Guard (auto: ${username})`,
      );
      lockdownOn = result.changed.length > 0 || result.ok;
      lockdownNote = result.message;
      if (result.failed.length > 0) lockdownFailed = true;
    } catch (error) {
      lockdownNote = `Lockdown failed: ${errorMessage(error)}`;
      lockdownFailed = true;
    }
  }

  const parts: string[] = [];
  if (strip.removed.length) parts.push(`Removed roles: ${strip.removed.join(', ')}`);
  if (strip.failed.length) parts.push(`Could not remove: ${strip.failed.join(', ')}`);
  if (strip.skippedAbove.length) parts.push(`Above bot role: ${strip.skippedAbove.join(', ')}`);
  if (strip.note) parts.push(strip.note);
  if (strip.remainingDangerous && strip.removed.length === 0) {
    parts.push('Move the Extended bot role above the roles it must remove.');
  }
  if (lockdownNote) parts.push(lockdownNote);
  const detail = parts.join(' · ') || 'No action could be taken.';

  let outcome = 'containment_no_roles';
  if (lockdownOn && strip.removed.length > 0) outcome = 'roles_stripped_lockdown';
  else if (lockdownOn) outcome = 'lockdown_enabled';
  else if (strip.removed.length > 0) outcome = 'roles_stripped';
  else if (strip.remainingDangerous || lockdownFailed) outcome = 'containment_failed';

  await logGuardEvent(db, {
    guildId,
    executorId,
    executorName: username,
    action: 'containment',
    target,
    points: -score,
    outcome,
    detail,
  });
  await postGuildLog(env, guildId, {
    title: 'Server guard triggered',
    color: 0xff4d4d,
    description: `**${username}** reached ${score} guard points in ${settings.guard_window_seconds} seconds.`,
    fields: [
      { name: 'Last action', value: rule.label, inline: true },
      { name: 'Executor', value: `<@${executorId}>`, inline: true },
      { name: 'Result', value: outcome.replace(/_/g, ' '), inline: true },
      { name: 'Details', value: detail, inline: false },
    ],
    footer: { text: 'Extended Server Guard' },
    timestamp: nowIso(),
  });

  return { outcome, action: rule.action, score };
}

export interface ScanResult {
  baseline: boolean;
  processed: number;
  counted: number;
  exempt: number;
  contained: number;
  message: string;
}

export async function scanGuildAuditLog(env: Env, guildId: string): Promise<ScanResult> {
  if (!isDiscordId(guildId)) throw new Error('Enter a valid Discord server ID first.');
  if (!env.DISCORD_BOT_TOKEN?.trim()) throw new Error('Discord bot token is not configured.');
  let settings = await ensureGuildMeta(
    env,
    guildId,
    await ensureGuildSettings(env.DB, guildId),
  );
  if (!settings.guard_enabled) {
    return {
      baseline: false,
      processed: 0,
      counted: 0,
      exempt: 0,
      contained: 0,
      message: 'Guard is turned off. Turn it on, save, then scan again.',
    };
  }

  const data = await discordApi<{
    audit_log_entries?: GuardAuditEntry[];
    users?: Array<{ id: string; username: string }>;
  }>(env, 'GET', `/guilds/${guildId}/audit-logs?limit=50`);
  const entries = (data?.audit_log_entries ?? []).filter(
    (entry): entry is GuardAuditEntry & { id: string } =>
      Boolean(entry && entry.id && /^\d+$/.test(String(entry.id))),
  );
  entries.sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? -1 : BigInt(a.id) < BigInt(b.id) ? 1 : 0));
  const users = new Map((data?.users ?? []).map((user) => [user.id, user.username]));
  const newestId = entries[0]?.id ?? '0';

  if (!settings.guard_cursor) {
    await env.DB.prepare(
      'UPDATE guild_settings SET guard_cursor = ?, updated_at = ? WHERE guild_id = ?',
    )
      .bind(newestId, nowIso(), guildId)
      .run();
    await logGuardEvent(env.DB, {
      guildId,
      action: 'guard_baseline',
      outcome: 'armed',
      detail: 'Audit log baseline recorded. New destructive actions are watched from now on.',
    });
    return {
      baseline: true,
      processed: 0,
      counted: 0,
      exempt: 0,
      contained: 0,
      message: 'Guard is armed. Old audit entries were recorded as a baseline and are not punished.',
    };
  }

  const cursor = /^\d+$/.test(settings.guard_cursor) ? settings.guard_cursor : '0';
  const fresh = entries
    .filter((entry) => BigInt(entry.id) > BigInt(cursor))
    .sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? 1 : BigInt(a.id) < BigInt(b.id) ? -1 : 0));

  let counted = 0;
  let exempt = 0;
  let contained = 0;
  for (const entry of fresh) {
    const executorId = entry.user_id ? String(entry.user_id) : '';
    const result = await evaluateAuditEntry(env, guildId, entry, {
      id: executorId,
      username: executorId ? users.get(executorId) ?? '' : '',
    });
    if (result.outcome === 'exempt') exempt += 1;
    else if (result.outcome === 'counted') counted += 1;
    else if (CONTAINMENT_OUTCOMES.has(result.outcome)) contained += 1;
  }

  const latestCursor =
    newestId !== '0' && /^\d+$/.test(cursor) && BigInt(newestId) > BigInt(cursor)
      ? newestId
      : settings.guard_cursor ?? cursor;
  await env.DB.prepare(
    'UPDATE guild_settings SET guard_cursor = ?, updated_at = ? WHERE guild_id = ?',
  )
    .bind(latestCursor, nowIso(), guildId)
    .run();

  return {
    baseline: false,
    processed: fresh.length,
    counted,
    exempt,
    contained,
    message:
      fresh.length === 0
        ? 'Scan finished. No new audit-log actions.'
        : `Scan finished. ${fresh.length} action(s): ${counted} counted, ${exempt} exempt, ${contained} containment trigger(s).`,
  };
}

export interface GuardGatewayEvent {
  type?: string;
  guildId?: string;
  guild?: { id?: string; name?: string; owner_id?: string };
  user?: { id?: string; username?: string; bot?: boolean; avatar?: string | null };
  entry?: GuardAuditEntry;
  executor?: { id?: string; username?: string };
  botUserId?: string;
  botUsername?: string;
  intents?: number;
  message?: string;
}

interface JoinWelcomeUser {
  id: string;
  username: string;
  avatar?: string | null;
}

interface GuardChannel {
  id: string;
  name: string;
  type: number;
}

function normalizeDiscordName(name: string): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function findTextChannel(channels: GuardChannel[], suffix: string): GuardChannel | undefined {
  const target = normalizeDiscordName(suffix);
  return channels.find(
    (channel) => channel.type === 0 && normalizeDiscordName(channel.name).endsWith(target),
  );
}

function cleanMemberName(name: string): string {
  const cleaned = String(name ?? '')
    .replace(/[\\*_~`|>]/g, '\\$&')
    .replace(/\s+/g, ' ')
    .trim();
  return truncateText(cleaned || 'member', 48);
}

// Posts a public welcome embed in #welcome when a new member joins.
// Needs Server Members Intent on the Discord app and GUARD_MEMBERS_INTENT=1 on the guard.
async function sendJoinWelcome(env: Env, guildId: string, user: JoinWelcomeUser): Promise<boolean> {
  const channels =
    (await discordApi<GuardChannel[]>(env, 'GET', `/guilds/${guildId}/channels`)) ?? [];
  const welcome = findTextChannel(channels, 'welcome');
  if (!welcome) {
    console.error('Join welcome skipped: the welcome channel was not found.');
    return false;
  }
  const verify = findTextChannel(channels, 'verify');
  const status = findTextChannel(channels, 'status');
  const updates = findTextChannel(channels, 'gameupdates');
  const pings = findTextChannel(channels, 'gamepings');
  const storeUrl = (env.PUBLIC_APP_URL?.trim() || 'https://extended-store.netlify.app').replace(/\/+$/, '');
  const channelLink = (channel: GuardChannel) => `https://discord.com/channels/${guildId}/${channel.id}`;
  const mention = (channel: GuardChannel | undefined) => (channel ? `<#${channel.id}>` : '');

  const startHere = verify
    ? `**Verify first** in ${mention(verify)} with \`/verify\` to unlock chat and game channels.`
    : '**Verify first** with `/verify` to unlock chat and game channels.';
  const stayUpdated = [
    updates ? `Game updates in ${mention(updates)}` : '',
    status ? `Tool status in ${mention(status)}` : '',
    pings ? `Game pings in ${mention(pings)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const embed = {
    title: `👋 Welcome to extended.exe, ${cleanMemberName(user.username)}!`,
    description: `You're in, <@${user.id}>. Here is how to get started.`,
    color: 0xb26bff,
    ...(user.avatar
      ? {
          thumbnail: {
            url: `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${
              user.avatar.startsWith('a_') ? 'gif' : 'png'
            }?size=128`,
          },
        }
      : {}),
    fields: [
      { name: '✅ Get verified', value: startHere, inline: false },
      {
        name: '🛒 Pick your tool',
        value: 'Fortnite, Rust and Minecraft external tools plus a one-time Roblox Loader. Keys from **$1.99**.',
        inline: false,
      },
      {
        name: '📣 Stay updated',
        value: stayUpdated || 'Game updates, tool status and pings are all in the server.',
        inline: false,
      },
      {
        name: '📜 Rules and help',
        value: 'Be respectful. No NSFW, scams, leaks, resale or ads. Open a private ticket with `/support` for help.',
        inline: false,
      },
    ],
    footer: { text: 'Extended · Member Welcome' },
    timestamp: new Date().toISOString(),
  };

  const buttons = [
    { type: 2, style: 5, label: 'Open the store', url: storeUrl },
    ...(verify ? [{ type: 2, style: 5, label: 'Verify', url: channelLink(verify) }] : []),
    ...(status ? [{ type: 2, style: 5, label: 'Tool status', url: channelLink(status) }] : []),
  ];

  await discordApi(env, 'POST', `/channels/${welcome.id}/messages`, {
    content: `<@${user.id}>`,
    embeds: [embed],
    components: buttons.length > 0 ? [{ type: 1, components: buttons }] : [],
    allowed_mentions: { parse: [], users: [user.id] },
  });
  return true;
}

export async function handleGuardGatewayEvent(
  env: Env,
  body: GuardGatewayEvent,
): Promise<Record<string, unknown>> {
  const db = env.DB;
  const type = String(body?.type ?? '');

  if (type === 'heartbeat') {
    const botUserId = isDiscordId(body.botUserId) ? body.botUserId : null;
    const botUsername = typeof body.botUsername === 'string' ? body.botUsername.slice(0, 80) : null;
    const intents = Number.isFinite(Number(body.intents)) ? Number(body.intents) : null;
    await db
      .prepare(
        `INSERT INTO guard_runtime (id, last_heartbeat_at, bot_user_id, bot_username, intents, last_error)
         VALUES (1, ?, ?, ?, ?, NULL)
         ON CONFLICT(id) DO UPDATE SET
           last_heartbeat_at = excluded.last_heartbeat_at,
           bot_user_id = COALESCE(excluded.bot_user_id, guard_runtime.bot_user_id),
           bot_username = COALESCE(excluded.bot_username, guard_runtime.bot_username),
           intents = COALESCE(excluded.intents, guard_runtime.intents),
           last_error = NULL`,
      )
      .bind(nowIso(), botUserId, botUsername, intents)
      .run();
    return { ok: true };
  }

  if (type === 'gateway_error') {
    await db
      .prepare(
        `INSERT INTO guard_runtime (id, last_heartbeat_at, last_error)
         VALUES (1, NULL, ?)
         ON CONFLICT(id) DO UPDATE SET last_error = excluded.last_error`,
      )
      .bind(truncateText(String(body.message ?? 'Gateway error'), 300))
      .run();
    return { ok: true };
  }

  const guildId = String(body.guildId ?? body.guild?.id ?? '').trim();
  if (!isDiscordId(guildId)) throw new Error('A valid guildId is required.');

  if (type === 'guild') {
    await ensureGuildSettings(db, guildId);
    const name = typeof body.guild?.name === 'string' ? body.guild.name.slice(0, 120) : null;
    const ownerId = isDiscordId(body.guild?.owner_id) ? body.guild?.owner_id ?? null : null;
    await db
      .prepare(
        `UPDATE guild_settings
         SET guild_name = COALESCE(?, guild_name), guild_owner_id = COALESCE(?, guild_owner_id)
         WHERE guild_id = ?`,
      )
      .bind(name, ownerId, guildId)
      .run();
    return { ok: true };
  }

  if (type === 'member_join') {
    const userId = String(body.user?.id ?? '').trim();
    const username = String(body.user?.username ?? 'member').slice(0, 80);
    if (!isDiscordId(userId)) throw new Error('A valid member id is required.');
    if (body.user?.bot) return { ok: true, ignored: true };
    const settings = await ensureGuildSettings(db, guildId);

    const createdMs = snowflakeTime(userId);
    const ageDays = createdMs > 0 ? Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000)) : 0;
    const minAgeDays = Number(settings.min_account_age_days ?? 0);
    if (minAgeDays > 0 && ageDays < minAgeDays) {
      let kicked = false;
      let kickError: string | null = null;
      try {
        await discordApi(env, 'DELETE', `/guilds/${guildId}/members/${userId}`);
        kicked = true;
      } catch (error) {
        kickError = errorMessage(error);
      }
      await logGuardEvent(db, {
        guildId,
        executorId: userId,
        executorName: username,
        action: 'member_join',
        target: userId,
        points: 0,
        outcome: kicked ? 'join_gate_kicked' : 'join_gate_kick_failed',
        detail: `Account age ${ageDays}d is below the ${minAgeDays}d minimum.${kickError ? ` ${kickError}` : ''}`,
      });
      await postGuildLog(env, guildId, {
        title: kicked ? '🛡️ Join gate · new account kicked' : '🛡️ Join gate · kick failed',
        description:
          `<@${userId}> (@${username}) joined with an account ${ageDays} day${ageDays === 1 ? '' : 's'} old. ` +
          `The minimum for this server is ${minAgeDays} day${minAgeDays === 1 ? '' : 's'}.` +
          (kickError ? `\nKick failed: ${kickError}` : ''),
        color: kicked ? 0xe5484d : 0xf5a623,
        footer: { text: 'Extended · Guard' },
        timestamp: nowIso(),
      });
      return { ok: true, kicked, welcomeSent: false };
    }

    // Raid detection: 8 or more joins in 60 seconds raises the verification level.
    try {
      const nowMs = Date.now();
      let times: number[] = [];
      const rawTimes = await getRuntimeState(db, 'raid_join_times');
      if (rawTimes) {
        try {
          const parsed = JSON.parse(rawTimes);
          if (Array.isArray(parsed)) {
            times = parsed.filter((value): value is number => typeof value === 'number' && nowMs - value < 60_000);
          }
        } catch {
          times = [];
        }
      }
      times.push(nowMs);
      await setRuntimeState(db, 'raid_join_times', JSON.stringify(times.slice(-30)));
      if (times.length >= 8) {
        let lock: { guildId?: string; until?: string; prevLevel?: number } | null = null;
        const rawLock = await getRuntimeState(db, 'raid_lock');
        if (rawLock) {
          try {
            lock = JSON.parse(rawLock) as { guildId?: string; until?: string; prevLevel?: number };
          } catch {
            lock = null;
          }
        }
        const active = Boolean(lock?.until && Date.parse(lock.until) > nowMs);
        if (!active) {
          let prevLevel = 2;
          try {
            const guild = await discordApi<{ verification_level?: number }>(env, 'GET', `/guilds/${guildId}`);
            if (Number.isInteger(guild?.verification_level)) prevLevel = Number(guild!.verification_level);
          } catch {
            // Keep the default restore level.
          }
          try {
            await discordApi(env, 'PATCH', `/guilds/${guildId}`, { verification_level: 4 });
            const until = new Date(nowMs + 60 * 60 * 1000).toISOString();
            await setRuntimeState(db, 'raid_lock', JSON.stringify({ guildId, until, prevLevel }));
            await logGuardEvent(db, {
              guildId,
              action: 'raid_lock',
              outcome: 'enabled',
              detail: `${times.length} joins in 60s. Verification level ${prevLevel} -> 4 until ${until}.`,
            });
            await postGuildLog(env, guildId, {
              title: '🚨 Raid mode enabled',
              description: `${times.length} members joined in 60 seconds. Server verification level was raised to the highest setting for 1 hour.`,
              color: 0xe5484d,
              fields: [
                { name: 'Joins (60s)', value: String(times.length), inline: true },
                { name: 'Until', value: `<t:${Math.floor((nowMs + 3_600_000) / 1000)}:R>`, inline: true },
              ],
              footer: { text: 'Extended · Guard' },
              timestamp: new Date(nowMs).toISOString(),
            });
          } catch (error) {
            console.error('Raid mode failed:', errorMessage(error));
            await logGuardEvent(db, {
              guildId,
              action: 'raid_lock',
              outcome: 'failed',
              detail: errorMessage(error),
            });
          }
        }
      }
    } catch (error) {
      console.error('Raid detection failed:', errorMessage(error));
    }

    const previous = await db
      .prepare('SELECT 1 AS hit FROM verifications WHERE guild_id = ? AND discord_user_id = ?')
      .bind(guildId, userId)
      .first<{ hit: number }>();

    // The welcome post is separate from role setup, so a role problem never hides it.
    let welcomeSent = false;
    try {
      welcomeSent = await sendJoinWelcome(env, guildId, {
        id: userId,
        username,
        avatar: typeof body.user?.avatar === 'string' ? body.user.avatar.trim() : null,
      });
    } catch (error) {
      console.error('Join welcome failed:', errorMessage(error));
      await logGuardEvent(db, {
        guildId,
        executorId: userId,
        executorName: username,
        action: 'member_join',
        target: userId,
        points: 0,
        outcome: 'welcome_failed',
        detail: errorMessage(error),
      }).catch(() => undefined);
    }

    try {
      await postGuildLog(env, guildId, {
        title: '👋 Member joined',
        description: `<@${userId}> (@${username}) joined the server.`,
        color: 0x3fb984,
        fields: [{ name: 'Account age', value: `${ageDays} day${ageDays === 1 ? '' : 's'}`, inline: true }],
        footer: { text: 'Extended · Member Log' },
        timestamp: nowIso(),
      });
    } catch {
      // Join logs never block role setup.
    }

    const roleId = previous ? settings.verified_role_id : settings.unverified_role_id;
    if (!roleId || !isDiscordId(roleId)) return { ok: true, roleAssigned: false, welcomeSent };
    try {
      await discordApi(env, 'PUT', `/guilds/${guildId}/members/${userId}/roles/${roleId}`);
      await logGuardEvent(db, {
        guildId,
        executorId: userId,
        executorName: username,
        action: 'member_join',
        target: roleId,
        points: 0,
        outcome: previous ? 'verified_role_restored' : 'unverified_role_added',
        detail: previous
          ? 'Returning verified member received the verified role.'
          : 'New member received the unverified role.',
      });
      return { ok: true, roleAssigned: true, welcomeSent };
    } catch (error) {
      await logGuardEvent(db, {
        guildId,
        executorId: userId,
        executorName: username,
        action: 'member_join',
        target: roleId,
        points: 0,
        outcome: 'role_assign_failed',
        detail: errorMessage(error),
      });
      return { ok: true, roleAssigned: false, welcomeSent };
    }
  }

  if (type === 'member_leave') {
    const userId = String(body.user?.id ?? '').trim();
    const username = String(body.user?.username ?? 'member').slice(0, 80);
    if (!isDiscordId(userId)) throw new Error('A valid member id is required.');
    if (body.user?.bot) return { ok: true, ignored: true };
    await ensureGuildSettings(db, guildId);
    await logGuardEvent(db, {
      guildId,
      executorId: userId,
      executorName: username,
      action: 'member_leave',
      target: userId,
      points: 0,
      outcome: 'left',
      detail: 'Member left the server.',
    });
    await postGuildLog(env, guildId, {
      title: 'Member left',
      description: `<@${userId}> (@${username}) left the server.`,
      color: 0x6b6478,
      footer: { text: 'Extended · Member Log' },
      timestamp: nowIso(),
    });
    return { ok: true };
  }

  if (type === 'audit') {
    if (!body.entry || typeof body.entry !== 'object') throw new Error('An audit entry is required.');
    const result = await evaluateAuditEntry(env, guildId, body.entry, body.executor ?? {});
    return { ok: true, ...result };
  }

  throw new Error(`Unknown guard event type: ${type || 'empty'}`);
}
