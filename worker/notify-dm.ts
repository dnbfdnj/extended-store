import { discordApi } from './discord-api';
import type { Env } from './types';

export interface DmPayload {
  content?: string;
  embeds?: Array<Record<string, unknown>>;
  components?: unknown[];
}

// Sends a direct message to one Discord user. Never throws: callers get false
// when the bot cannot DM the user (for example, shared server missing or DMs closed).
export async function sendDm(env: Env, userId: string, payload: DmPayload): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN?.trim() || !/^\d{15,22}$/.test(userId)) return false;
  try {
    const dmChannel = await discordApi<{ id: string }>(env, 'POST', '/users/@me/channels', {
      recipient_id: userId,
    });
    if (!dmChannel?.id) return false;
    await discordApi(env, 'POST', `/channels/${dmChannel.id}/messages`, {
      ...payload,
      allowed_mentions: { parse: [] },
    });
    return true;
  } catch (error) {
    console.error('Direct message failed:', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}
