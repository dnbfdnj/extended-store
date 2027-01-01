import { ButtonStyleTypes, MessageComponentTypes } from 'discord-interactions';
import { discordApi } from './discord-api';
import { nowIso, randomString } from './db';
import {
  ensureGuildSettings,
  getGuildSettings,
  isDiscordId,
  logGuardEvent,
  postGuildLog,
  snowflakeTime,
} from './guard';
import { appBase } from './stripe';
import type { Env, GuildSettings, VerificationChallengeRow } from './types';

const CODE_TTL_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeCode(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
}

async function hashCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export interface IssuedVerification {
  alreadyVerified: boolean;
  url?: string;
  mode?: 'standard' | 'purchase';
  expiresAt?: string;
}

export async function issueVerification(
  env: Env,
  guildId: string,
  userId: string,
  username: string,
  origin: string,
): Promise<IssuedVerification> {
  if (!isDiscordId(guildId) || !isDiscordId(userId)) {
    throw new Error('Use verification inside the Discord server.');
  }
  const db = env.DB;
  const settings = await ensureGuildSettings(db, guildId);
  if (!isDiscordId(settings.verified_role_id)) {
    throw new Error(
      'Verification is not set up yet. Ask a server admin to choose a Verified role in the owner console under Server Guard.',
    );
  }
  const existing = await db
    .prepare('SELECT 1 AS hit FROM verifications WHERE guild_id = ? AND discord_user_id = ?')
    .bind(guildId, userId)
    .first<{ hit: number }>();
  if (existing) return { alreadyVerified: true };

  const now = nowIso();
  const code = randomString(20);
  const codeHash = await hashCode(code);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
  await db
    .prepare(
      `UPDATE verification_challenges SET used_at = ?
       WHERE guild_id = ? AND discord_user_id = ? AND used_at IS NULL`,
    )
    .bind(now, guildId, userId)
    .run();
  await db
    .prepare(
      `INSERT INTO verification_challenges
        (code_hash, discord_user_id, discord_username, guild_id, mode, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      codeHash,
      userId,
      username.slice(0, 80),
      guildId,
      settings.verify_mode === 'purchase' ? 'purchase' : 'standard',
      expiresAt,
      now,
    )
    .run();

  return {
    alreadyVerified: false,
    url: `${appBase(env, origin)}/verify?code=${code}`,
    mode: settings.verify_mode,
    expiresAt,
  };
}

export type VerificationPeek =
  | {
      ok: true;
      username: string;
      mode: 'standard' | 'purchase';
      minAgeDays: number;
      accountAgeDays: number;
      ageOk: boolean;
      requiresPurchase: boolean;
      purchaseOk: boolean;
      paidOrderRef: string | null;
      ready: boolean;
      expiresAt: string;
      guildName: string | null;
    }
  | {
      ok: false;
      reason: 'invalid' | 'expired' | 'used' | 'not_configured';
      message: string;
    };

async function findChallenge(db: D1Database, code: string): Promise<VerificationChallengeRow | null> {
  if (code.length < 12 || code.length > 48) return null;
  const codeHash = await hashCode(code);
  return db
    .prepare('SELECT * FROM verification_challenges WHERE code_hash = ?')
    .bind(codeHash)
    .first<VerificationChallengeRow>();
}

async function paidOrderForUser(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT order_ref FROM orders
       WHERE discord_user_id = ? AND status = 'paid'
       ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 1`,
    )
    .bind(userId)
    .first<{ order_ref: string }>();
  return row?.order_ref ?? null;
}

function accountAgeDays(userId: string): number {
  const created = snowflakeTime(userId);
  if (!created) return 0;
  return Math.max(0, Math.floor((Date.now() - created) / DAY_MS));
}

async function validateChallenge(
  env: Env,
  rawCode: unknown,
): Promise<
  | {
      state: 'ok';
      challenge: VerificationChallengeRow;
      settings: GuildSettings;
      guildId: string;
      code: string;
      accountAgeDays: number;
      paidOrderRef: string | null;
    }
  | { state: 'invalid' | 'expired' | 'used' | 'not_configured'; message: string }
> {
  const code = normalizeCode(rawCode);
  const challenge = await findChallenge(env.DB, code);
  if (!challenge) {
    return {
      state: 'invalid',
      message: 'This verification link is not valid. Run /verify in Discord for a new link.',
    };
  }
  if (challenge.used_at) {
    return {
      state: 'used',
      message: 'This verification link was already used. Run /verify in Discord if you need a new one.',
    };
  }
  if (Date.parse(challenge.expires_at) <= Date.now()) {
    return {
      state: 'expired',
      message: 'This verification link expired. Run /verify in Discord for a new link.',
    };
  }
  const guildId = challenge.guild_id ?? '';
  if (!isDiscordId(guildId)) {
    return { state: 'invalid', message: 'This verification link is not valid.' };
  }
  const settings = await getGuildSettings(env.DB, guildId);
  if (!settings || !isDiscordId(settings.verified_role_id)) {
    return {
      state: 'not_configured',
      message: 'Verification is not set up for this server yet. Ask a server admin to finish setup.',
    };
  }
  const age = accountAgeDays(challenge.discord_user_id);
  const paidOrderRef =
    challenge.mode === 'purchase' ? await paidOrderForUser(env.DB, challenge.discord_user_id) : null;
  return {
    state: 'ok',
    challenge,
    settings,
    guildId,
    code,
    accountAgeDays: age,
    paidOrderRef,
  };
}

export async function peekVerificationChallenge(env: Env, rawCode: unknown): Promise<VerificationPeek> {
  const checked = await validateChallenge(env, rawCode);
  if (checked.state !== 'ok') {
    return { ok: false, reason: checked.state, message: checked.message };
  }
  const { challenge, settings, accountAgeDays: age, paidOrderRef } = checked;
  const mode = challenge.mode === 'purchase' ? 'purchase' : 'standard';
  const minAgeDays = Number(settings.min_account_age_days ?? 0);
  const ageOk = age >= minAgeDays;
  const requiresPurchase = mode === 'purchase';
  const purchaseOk = !requiresPurchase || Boolean(paidOrderRef);
  return {
    ok: true,
    username: challenge.discord_username ?? 'Discord member',
    mode,
    minAgeDays,
    accountAgeDays: age,
    ageOk,
    requiresPurchase,
    purchaseOk,
    paidOrderRef,
    ready: ageOk && purchaseOk,
    expiresAt: challenge.expires_at,
    guildName: settings.guild_name,
  };
}

export type CompleteVerificationResult =
  | {
      ok: true;
      username: string;
      guildName: string | null;
      mode: 'standard' | 'purchase';
      orderRef: string | null;
      warning: string | null;
    }
  | { ok: false; status: number; error: string };

export async function completeVerification(env: Env, rawCode: unknown): Promise<CompleteVerificationResult> {
  const checked = await validateChallenge(env, rawCode);
  if (checked.state !== 'ok') {
    const status =
      checked.state === 'expired' ? 410 : checked.state === 'used' ? 409 : checked.state === 'not_configured' ? 503 : 400;
    return { ok: false, status, error: checked.message };
  }
  const { challenge, settings, guildId, accountAgeDays: age, paidOrderRef } = checked;
  const db = env.DB;
  const mode = challenge.mode === 'purchase' ? 'purchase' : 'standard';
  const username = challenge.discord_username ?? 'Discord member';
  const userId = challenge.discord_user_id;

  if (!env.DISCORD_BOT_TOKEN?.trim()) {
    return { ok: false, status: 503, error: 'Discord is not connected on this deployment yet.' };
  }
  const minAgeDays = Number(settings.min_account_age_days ?? 0);
  if (age < minAgeDays) {
    return {
      ok: false,
      status: 403,
      error: `Your Discord account is too new for this server. It must be at least ${minAgeDays} day${
        minAgeDays === 1 ? '' : 's'
      } old.`,
    };
  }
  if (mode === 'purchase' && !paidOrderRef) {
    return {
      ok: false,
      status: 403,
      error:
        'This server requires a paid Extended license. Buy one on the store page, then run /link in Discord with your order code and try again.',
    };
  }

  const now = nowIso();
  const claimed = await db
    .prepare('UPDATE verification_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL')
    .bind(now, challenge.id)
    .run();
  if (Number(claimed.meta.changes ?? 0) === 0) {
    return {
      ok: false,
      status: 409,
      error: 'This verification link was already used. Run /verify in Discord for a new one.',
    };
  }

  try {
    await discordApi(
      env,
      'PUT',
      `/guilds/${guildId}/members/${userId}/roles/${settings.verified_role_id}`,
    );
  } catch (error) {
    await db.prepare('UPDATE verification_challenges SET used_at = NULL WHERE id = ?').bind(challenge.id).run();
    console.error('Verification role add failed:', errorMessage(error));
    return {
      ok: false,
      status: 502,
      error:
        'Discord did not allow the role update. Ask a server admin to move the Extended bot role above the Verified role and give it Manage Roles.',
    };
  }

  let warning: string | null = null;
  if (
    isDiscordId(settings.unverified_role_id) &&
    settings.unverified_role_id !== settings.verified_role_id
  ) {
    try {
      await discordApi(
        env,
        'DELETE',
        `/guilds/${guildId}/members/${userId}/roles/${settings.unverified_role_id}`,
      );
    } catch (error) {
      console.error('Unverified role removal failed:', errorMessage(error));
      warning = 'You are verified, but the Unverified role could not be removed. A staff member may need to remove it.';
    }
  }

  await db
    .prepare(
      `INSERT INTO verifications (guild_id, discord_user_id, discord_username, mode, order_ref, verified_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, discord_user_id) DO UPDATE SET
         discord_username = excluded.discord_username,
         mode = excluded.mode,
         order_ref = excluded.order_ref,
         verified_at = excluded.verified_at`,
    )
    .bind(guildId, userId, username.slice(0, 80), mode, paidOrderRef, now)
    .run();

  await logGuardEvent(db, {
    guildId,
    executorId: userId,
    executorName: username,
    action: 'verification',
    outcome: 'verified',
    detail:
      mode === 'purchase'
        ? `Verified with paid order ${paidOrderRef}`
        : `Verified with account age ${age} day${age === 1 ? '' : 's'}`,
  });
  await postGuildLog(env, guildId, {
    title: 'Member verified',
    color: 0x3fb984,
    description: `<@${userId}> (@${username}) completed verification.`,
    fields: [
      { name: 'Mode', value: mode === 'purchase' ? 'Purchase required' : 'Standard', inline: true },
      { name: 'Order', value: paidOrderRef ?? 'None', inline: true },
    ],
    footer: { text: 'Extended Verification' },
    timestamp: now,
  });

  return {
    ok: true,
    username,
    guildName: settings.guild_name,
    mode,
    orderRef: paidOrderRef,
    warning,
  };
}

export async function postVerificationPanel(
  env: Env,
  guildId: string,
): Promise<{ ok: boolean; message: string; messageId?: string }> {
  if (!isDiscordId(guildId)) throw new Error('Enter a valid Discord server ID first.');
  if (!env.DISCORD_BOT_TOKEN?.trim()) throw new Error('Discord bot token is not configured.');
  const db = env.DB;
  const settings = await ensureGuildSettings(db, guildId);
  if (!isDiscordId(settings.verify_channel_id)) {
    throw new Error('Choose a verification channel and save first.');
  }
  if (!isDiscordId(settings.verified_role_id)) {
    throw new Error('Choose a Verified role and save first.');
  }

  const minAgeDays = Number(settings.min_account_age_days ?? 0);
  const requirementLines = [
    minAgeDays > 0
      ? `Discord account at least **${minAgeDays} day${minAgeDays === 1 ? '' : 's'}** old`
      : 'Any Discord account age',
    settings.verify_mode === 'purchase'
      ? 'A **paid Extended license** linked to your Discord account'
      : 'A normal Discord account',
  ];

  const embed = {
    title: 'Verify to unlock the server',
    description:
      'Click **Verify** to get your private link. The link works once, expires in 10 minutes, and updates your roles automatically.',
    color: 0xb26bff,
    fields: [
      { name: 'Requirements', value: requirementLines.join('\n'), inline: false },
      {
        name: 'How it works',
        value: '1. Click **Verify**.\n2. Open the link and confirm.\n3. Your roles update in Discord.',
        inline: false,
      },
    ],
    footer: { text: `Extended Verification${settings.guild_name ? ` · ${settings.guild_name}` : ''}` },
  };
  const components = [
    {
      type: MessageComponentTypes.ACTION_ROW,
      components: [
        {
          type: MessageComponentTypes.BUTTON,
          style: ButtonStyleTypes.PRIMARY,
          label: 'Verify',
          custom_id: 'verify:start',
        },
      ],
    },
  ];

  let messageId = settings.verify_message_id;
  let updated = false;
  if (messageId) {
    try {
      await discordApi(
        env,
        'PATCH',
        `/channels/${settings.verify_channel_id}/messages/${messageId}`,
        { embeds: [embed], components, allowed_mentions: { parse: [] } },
      );
      updated = true;
    } catch {
      messageId = null;
    }
  }
  if (!messageId) {
    const sent = await discordApi<{ id: string }>(
      env,
      'POST',
      `/channels/${settings.verify_channel_id}/messages`,
      { embeds: [embed], components, allowed_mentions: { parse: [] } },
    );
    if (!sent?.id) throw new Error('Discord did not return a message for the verification panel.');
    messageId = sent.id;
    await db
      .prepare('UPDATE guild_settings SET verify_message_id = ?, updated_at = ? WHERE guild_id = ?')
      .bind(messageId, nowIso(), guildId)
      .run();
  }

  await logGuardEvent(db, {
    guildId,
    action: 'verification_panel',
    outcome: updated ? 'updated' : 'posted',
    detail: `Verification panel ${updated ? 'updated' : 'posted'} in channel ${settings.verify_channel_id}.`,
  });
  return {
    ok: true,
    message: updated
      ? 'Verification panel updated in your verification channel.'
      : 'Verification panel posted in your verification channel.',
    messageId,
  };
}
