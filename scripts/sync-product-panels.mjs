#!/usr/bin/env node
/**
 * Refreshes the store product messages in Discord.
 *
 * For each product channel (fortnite, rust, minecraft, roblox) it deletes the
 * bot's old messages in that channel, then posts one fresh panel with the live
 * plans, prices, features, and delivery notes from the store API.
 *
 * Usage:
 *   npm run products:sync
 *   node --env-file=.env.local scripts/sync-product-panels.mjs --game=fortnite
 *
 * Required environment:
 *   DISCORD_BOT_TOKEN
 * Optional:
 *   DISCORD_GUILD_ID   Server ID (found automatically when empty)
 *   STORE_URL          Store API base (default https://extended-store.netlify.app)
 *   DISCORD_API_BASE   Test-only override for https://discord.com/api/v10
 */

import {
  PRODUCT_PANELS,
  buildProductPanelPayload,
  findProductChannel,
} from './product-panels.mjs';

const token = process.env.DISCORD_BOT_TOKEN?.trim();
const apiBase = (process.env.DISCORD_API_BASE?.trim() || 'https://discord.com/api/v10').replace(/\/+$/, '');
const storeUrl = (
  process.env.STORE_URL?.trim() ||
  process.env.PUBLIC_APP_URL?.trim() ||
  'https://extended-store.netlify.app'
).replace(/\/+$/, '');

if (!token) {
  console.error('Missing DISCORD_BOT_TOKEN. Add it to .dev.vars or the host secrets.');
  process.exit(1);
}

const args = process.argv.slice(2);
const gameArg = args.find((arg) => arg.startsWith('--game='))?.slice('--game='.length).trim().toLowerCase();
const keys = gameArg && gameArg !== 'all' ? [gameArg] : Object.keys(PRODUCT_PANELS);
for (const key of keys) {
  if (!PRODUCT_PANELS[key]) {
    console.error(`Unknown game "${key}". Use fortnite, rust, minecraft, roblox, or all.`);
    process.exit(1);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function discord(method, path, body) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 429) {
      const data = await response.json().catch(() => null);
      const retryAfter = Number(data?.retry_after ?? response.headers.get('retry-after') ?? 1);
      await sleep(Math.min(10_000, Math.max(250, Math.ceil(retryAfter * 1000))));
      continue;
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const error = new Error(`${method} ${path} failed (${response.status}): ${text.slice(0, 280)}`);
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    return response.json().catch(() => null);
  }
  throw new Error(`${method} ${path} was rate limited too many times.`);
}

async function resolveGuildId() {
  const configured = process.env.DISCORD_GUILD_ID?.trim();
  if (configured) return configured;
  const guilds = (await discord('GET', '/users/@me/guilds?limit=200')) ?? [];
  const list = Array.isArray(guilds) ? guilds : [];
  if (list.length === 0) throw new Error('The bot is not in any Discord server.');
  return (list.find((guild) => /extended/i.test(guild.name ?? '')) ?? list[0]).id;
}

async function fetchProducts() {
  const response = await fetch(`${storeUrl}/api/products`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Store API returned HTTP ${response.status}.`);
  const data = await response.json();
  const list = Array.isArray(data?.products) ? data.products : [];
  return Object.fromEntries(list.map((product) => [product.slug, product]));
}

async function main() {
  const [me, guildId, products] = await Promise.all([
    discord('GET', '/users/@me'),
    resolveGuildId(),
    fetchProducts(),
  ]);
  const channels = (await discord('GET', `/guilds/${guildId}/channels`)) ?? [];
  console.log(`Store products loaded: ${Object.keys(products).length}. Refreshing ${keys.join(', ')}.`);

  let totalDeleted = 0;
  let totalPosted = 0;
  const failures = [];
  for (const key of keys) {
    const def = PRODUCT_PANELS[key];
    const channel = findProductChannel(channels, def);
    if (!channel) {
      failures.push(`${def.label}: product channel #${def.channelName} was not found`);
      continue;
    }
    const recent = (await discord('GET', `/channels/${channel.id}/messages?limit=100`)) ?? [];
    let deleted = 0;
    for (const message of recent) {
      if (message?.author?.id !== me.id) continue;
      try {
        await discord('DELETE', `/channels/${channel.id}/messages/${message.id}`);
        deleted += 1;
      } catch (error) {
        if (error.status !== 404) failures.push(`${def.label}: could not delete old message (${error.message})`);
      }
    }
    const product = products[def.slug] ?? null;
    try {
      const sent = await discord(
        'POST',
        `/channels/${channel.id}/messages`,
        buildProductPanelPayload({ key, product, storeUrl }),
      );
      totalDeleted += deleted;
      totalPosted += 1;
      console.log(
        `${def.emoji} ${product?.name ?? def.label}: deleted ${deleted} old bot message(s), posted new panel ${sent?.id ?? ''} in #${channel.name}.`,
      );
    } catch (error) {
      failures.push(`${def.label}: could not post new message (${error.message})`);
    }
  }

  console.log(`Done. Deleted ${totalDeleted} old message(s), posted ${totalPosted} new panel(s).`);
  if (failures.length > 0) {
    console.error('Warnings:');
    for (const failure of failures) console.error(`- ${failure}`);
    if (totalPosted === 0) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`Product panel sync failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
