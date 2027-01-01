import type { Env } from './types';

const DISCORD_API_FALLBACK = 'https://discord.com/api/v10';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function discordApiBase(env: Env): string {
  return (env.DISCORD_API_BASE || DISCORD_API_FALLBACK).replace(/\/+$/, '');
}

export async function discordApi<T = Record<string, unknown>>(
  env: Env,
  method: string,
  path: string,
  body?: unknown,
): Promise<T | null> {
  if (!env.DISCORD_BOT_TOKEN) throw new Error('Discord bot token is not configured');
  const base = discordApiBase(env);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 429 && attempt === 0) {
      let waitMs = 500;
      const retryAfter = Number(response.headers.get('retry-after') ?? '0');
      if (Number.isFinite(retryAfter) && retryAfter > 0) waitMs = Math.min(retryAfter * 1000, 3000);
      await sleep(waitMs);
      continue;
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`Discord API ${response.status}: ${text.slice(0, 240)}`);
    }
    if (response.status === 204) return null;
    return (await response.json().catch(() => null)) as T | null;
  }
  throw new Error('Discord API request failed after retry');
}
