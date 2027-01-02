#!/usr/bin/env node
/**
 * Creates the Extended Discord server layout.
 *
 * What it does:
 *   - Creates or updates the staff, member and game ping roles for Fortnite,
 *     Rust, Minecraft and Roblox.
 *   - Creates or updates the emoji-named categories and channels, including the
 *     product channels for Fortnite External, Rust External, Minecraft External
 *     and the Roblox Loader, the customer area and the game update channels.
 *   - Applies channel permissions so public info is open, member areas need
 *     Verified, staff areas need a staff role, and product and update channels are read-only.
 *   - Posts one polished embed in every text channel. Running it again updates
 *     those embeds instead of posting duplicates.
 *   - Removes old channels and roles that this setup does not manage.
 *
 * Required environment variables:
 *   DISCORD_BOT_TOKEN   Bot token from the Discord Developer Portal
 *   DISCORD_GUILD_ID    The server ID (Developer Mode -> Copy Server ID)
 * Optional:
 *   STORE_URL           Public store URL used in Discord buttons
 *   DISCORD_API_BASE    Test-only override for https://discord.com/api/v10
 *
 * The bot needs: Manage Roles, Manage Channels, Manage Messages, Read Message
 * History, Send Messages, Embed Links and View Channels. Its role must sit above
 * the roles it manages.
 *
 * Usage: npm run setup:server
 */

import { PRODUCT_PANELS, buildProductPanelPayload } from './product-panels.mjs';

const token = process.env.DISCORD_BOT_TOKEN?.trim();
const guildId = process.env.DISCORD_GUILD_ID?.trim();
const apiBase = (process.env.DISCORD_API_BASE?.trim() || 'https://discord.com/api/v10').replace(/\/+$/, '');
const storeUrl = (
  process.env.STORE_URL?.trim() ||
  process.env.PUBLIC_APP_URL?.trim() ||
  'https://extended-store.netlify.app'
).replace(/\/+$/, '');

if (!token || !guildId) {
  console.error('Missing DISCORD_BOT_TOKEN or DISCORD_GUILD_ID.');
  console.error('Add them to .dev.vars (or your environment) and run: npm run setup:server');
  process.exit(1);
}

if (!/^\d{17,20}$/.test(guildId)) {
  console.error('DISCORD_GUILD_ID must be the numeric server ID.');
  process.exit(1);
}

const PURPLE = 0xb26bff;
const VIOLET = 0x8b5cf6;
const LIGHT_PURPLE = 0xc88fff;
const GREY = 0x6b6478;
const RUST = 0xd06a3a;
const MINECRAFT = 0x7bbf7b;
const ROBLOX = 0xe05a5a;
const STATUS_GREEN = 0x3fb984;

const ROLE_TYPE = 0;
const MEMBER_TYPE = 1;
const TEXT = 0;
const VOICE = 2;
const CATEGORY = 4;

// Discord permission bits.
const P = {
  KICK: 1n << 1n,
  ADMIN: 1n << 3n,
  REACT: 1n << 6n,
  VIEW: 1n << 10n,
  SEND: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED: 1n << 14n,
  ATTACH: 1n << 15n,
  READ: 1n << 16n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE: 1n << 22n,
  MOVE: 1n << 24n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  SEND_THREADS: 1n << 38n,
  TIMEOUT: 1n << 40n,
};

function bits(...values) {
  return values.reduce((total, value) => total | value, 0n).toString();
}

function overwrite(id, type, allow = [], deny = []) {
  return { id, type, allow: bits(...allow), deny: bits(...deny) };
}

const roleDefs = [
  {
    key: 'admin',
    name: 'Admin',
    color: PURPLE,
    hoist: true,
    mentionable: false,
    permissions: bits(P.ADMIN),
  },
  {
    key: 'moderator',
    name: 'Moderator',
    color: VIOLET,
    hoist: true,
    mentionable: false,
    permissions: bits(
      P.VIEW,
      P.SEND,
      P.EMBED,
      P.ATTACH,
      P.READ,
      P.REACT,
      P.MANAGE_MESSAGES,
      P.KICK,
      P.TIMEOUT,
    ),
  },
  {
    key: 'support',
    name: 'Support Team',
    color: LIGHT_PURPLE,
    hoist: true,
    mentionable: false,
    permissions: bits(P.VIEW, P.SEND, P.EMBED, P.ATTACH, P.READ, P.REACT),
  },
  {
    key: 'verified',
    name: 'Verified',
    color: 0x9d6bff,
    hoist: false,
    mentionable: false,
    permissions: '0',
  },
  {
    key: 'customer',
    name: 'Customer',
    color: 0xff7ab8,
    hoist: false,
    mentionable: false,
    permissions: '0',
  },
  {
    key: 'unverified',
    name: 'Unverified',
    color: GREY,
    hoist: false,
    mentionable: false,
    permissions: '0',
  },
  {
    key: 'fortniteUpdates',
    name: 'Fortnite Updates',
    color: PURPLE,
    hoist: false,
    mentionable: true,
    permissions: '0',
  },
  {
    key: 'rustUpdates',
    name: 'Rust Updates',
    color: RUST,
    hoist: false,
    mentionable: true,
    permissions: '0',
  },
  {
    key: 'minecraftUpdates',
    name: 'Minecraft Updates',
    color: MINECRAFT,
    hoist: false,
    mentionable: true,
    permissions: '0',
  },
  {
    key: 'robloxUpdates',
    name: 'Roblox Updates',
    color: ROBLOX,
    hoist: false,
    mentionable: true,
    permissions: '0',
  },
];

const roleOrder = [
  'admin',
  'moderator',
  'support',
  'verified',
  'customer',
  'unverified',
  'fortniteUpdates',
  'rustUpdates',
  'minecraftUpdates',
  'robloxUpdates',
];

// Compact layout: 6 categories, 17 text channels, 1 voice channel.
const categoryDefs = [
  { key: 'info', name: '📢・INFORMATION', legacyName: '📢 INFORMATION', access: 'info' },
  { key: 'store', name: '🛒・STORE', access: 'members' },
  { key: 'community', name: '💬・COMMUNITY', legacyName: '💬 COMMUNITY', access: 'members' },
  { key: 'games', name: '🔔・GAME UPDATES', legacyName: '🎮 GAMES', access: 'members' },
  { key: 'voice', name: '🔊・VOICE', legacyName: '🔊 VOICE', access: 'voice' },
  { key: 'staffArea', name: '🛠️・STAFF', legacyName: '🛠 STAFF', access: 'staff' },
];

const textDefs = [
  // 📢 INFORMATION
  { key: 'welcome', name: '👋・welcome', legacyName: 'welcome', type: TEXT, parent: 'info', topic: 'Start here: rules, verification, store, status and support.' },
  { key: 'announcements', name: '📣・announcements', legacyName: 'announcements', type: TEXT, parent: 'info', topic: 'Extended news, openings and announcements.' },
  { key: 'verify', name: '✅・verify', legacyName: 'verify', type: TEXT, parent: 'info', topic: 'Verify to unlock member channels and game areas.' },
  { key: 'support', name: '🆘・support', type: TEXT, parent: 'info', readOnly: true, topic: 'FAQ and private support tickets.' },
  { key: 'guides', name: '📚・guides', type: TEXT, parent: 'info', readOnly: true, topic: 'Setup guides and loader help.' },

  // 🛒 STORE (one channel per product; each panel is replaced when prices or features change)
  { key: 'fortnite', name: '🎮・fortnite', type: TEXT, parent: 'store', readOnly: true, topic: 'Fortnite External — 1 day, 3 days, 1 week, 2 weeks, monthly and lifetime keys.' },
  { key: 'rust', name: '🦀・rust', type: TEXT, parent: 'store', readOnly: true, topic: 'Rust External — 1 day, 3 days, 1 week, 2 weeks, monthly and lifetime keys.' },
  { key: 'minecraft', name: '⛏️・minecraft', type: TEXT, parent: 'store', readOnly: true, topic: 'Minecraft External — 1 day, 3 days, 1 week, 2 weeks, monthly and lifetime keys.' },
  { key: 'roblox', name: '🧱・roblox', type: TEXT, parent: 'store', readOnly: true, topic: 'Roblox Loader — one-time purchase. No monthly fee.' },
  { key: 'customers', name: '💎・customers', type: TEXT, parent: 'store', access: 'customers', readOnly: true, topic: 'News and drops for Extended customers.' },

  // 💬 COMMUNITY
  { key: 'chat', name: '💬・chat', type: TEXT, parent: 'community', topic: 'General chat for verified members.' },
  { key: 'vouches', name: '💕・vouches', legacyName: 'vouches', type: TEXT, parent: 'community', topic: 'Vouches from verified members.' },

  // 🔔 GAME UPDATES
  { key: 'status', name: '📊・status', legacyName: 'status', type: TEXT, parent: 'games', readOnly: true, topic: 'Auto tool status: green = Undetectable, orange = Use at Risk, red = Detected.' },
  { key: 'gameUpdates', name: '🎮・game-updates', type: TEXT, parent: 'games', readOnly: true, topic: 'All auto game updates and patch notes: Fortnite, Rust, Minecraft and Roblox. Pings: pick roles in #game-pings.' },
  { key: 'gamePings', name: '🎛️・game-pings', legacyName: 'game-pings', type: TEXT, parent: 'games', readOnly: true, topic: 'Pick which game update pings you want.' },

  // 🛠️ STAFF
  { key: 'staff', name: '🛠️・staff', type: TEXT, parent: 'staffArea', topic: 'Staff chat, support tickets, order alerts and guard logs.' },
  { key: 'devhub', name: '🧑‍💻・developer', type: TEXT, parent: 'staffArea', topic: 'Staff-only developer links: owner console, license API, C++ loader code, GitHub, Render, Netlify, Stripe and Discord.' },
];

const voiceDefs = [
  { key: 'voiceGeneral', name: '🔊・General', legacyName: 'General', type: VOICE, parent: 'voice' },
];

const channelDefs = [...textDefs, ...voiceDefs];
const categoryByKey = Object.fromEntries(categoryDefs.map((category) => [category.key, category]));

// Category and channel keys share one ID map. Reject duplicates before any API call.
const setupKeys = new Set();
for (const def of [...categoryDefs, ...channelDefs]) {
  if (setupKeys.has(def.key)) throw new Error(`Duplicate setup key: ${def.key}`);
  setupKeys.add(def.key);
}
for (const def of channelDefs) {
  if (!categoryByKey[def.parent]) {
    throw new Error(`Channel ${def.key} uses unknown category "${def.parent}".`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function discord(method, path, body) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json',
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

let botUser = null;

async function ensureRoles() {
  const warnings = [];
  const roles = (await discord('GET', `/guilds/${guildId}/roles`)) ?? [];
  const roleIds = {};

  // Create from highest to lowest. Discord inserts each new role just above
  // @everyone and moves older roles up, so Admin ends on top of the group and
  // the ping roles end at the bottom.
  for (const def of roleDefs) {
    const existing = roles.find((role) => !role.managed && role.name === def.name);
    if (existing) {
      roleIds[def.key] = existing.id;
      try {
        const updated = await discord('PATCH', `/guilds/${guildId}/roles/${existing.id}`, {
          name: def.name,
          color: def.color,
          hoist: def.hoist,
          mentionable: def.mentionable,
          permissions: def.permissions,
        });
        if (updated) Object.assign(existing, updated);
      } catch (error) {
        warnings.push(`Could not update the "${def.name}" role: ${error.message}`);
      }
    } else {
      const created = await discord('POST', `/guilds/${guildId}/roles`, {
        name: def.name,
        color: def.color,
        hoist: def.hoist,
        mentionable: def.mentionable,
        permissions: def.permissions,
      });
      roleIds[def.key] = created.id;
      roles.push(created);
    }
  }

  let fresh = (await discord('GET', `/guilds/${guildId}/roles`)) ?? [];
  // Only the bot's own managed role is the ceiling. Other roles the bot may
  // hold (for example a "Member" role) must not count as its top role.
  const botRole = fresh.find((role) => role.managed && role.tags?.bot_id === botUser.id);
  const botTopPosition = () =>
    botRole ? (fresh.find((role) => role.id === botRole.id)?.position ?? 0) : 0;
  let managed = roleOrder
    .map((key) => fresh.find((role) => role.id === roleIds[key]))
    .filter(Boolean);

  const isOrdered =
    managed.length === roleOrder.length &&
    managed.every((role, index) => index === 0 || managed[index - 1].position > role.position) &&
    managed[0].position < botTopPosition();

  if (!isOrdered) {
    const top = botTopPosition() - 1;
    if (top - managed.length + 1 >= 1) {
      try {
        // Move one role at a time, from lowest to highest. This never moves
        // the bot's own role, so it stays above every managed role.
        const moves = managed
          .map((role, index) => ({ id: role.id, position: top - index }))
          .reverse();
        for (const move of moves) {
          await discord('PATCH', `/guilds/${guildId}/roles/${move.id}`, { position: move.position });
        }
        fresh = (await discord('GET', `/guilds/${guildId}/roles`)) ?? fresh;
        managed = roleOrder.map((key) => fresh.find((role) => role.id === roleIds[key])).filter(Boolean);
      } catch (error) {
        warnings.push(`Could not reorder the managed roles: ${error.message}`);
      }
    } else {
      warnings.push(
        'The bot role is too low to put every new role below it. Move the bot role higher in Server Settings → Roles, then run setup again.',
      );
    }
  }

  const finalBotTop = botTopPosition();
  const highestManaged = Math.max(0, ...managed.map((role) => role.position ?? 0));
  if (highestManaged >= finalBotTop) {
    warnings.push(
      'The bot role is not above all managed roles. Drag the Extended’s Guard role above Admin, Moderator and Support Team in Server Settings → Roles.',
    );
  }

  return { roleIds, warnings };
}

function makeOverwrites({ access, readOnly = false, roleIds }) {
  const staffRoles = [roleIds.admin, roleIds.moderator, roleIds.support];
  const staffAllow = [
    P.VIEW,
    P.SEND,
    P.EMBED,
    P.ATTACH,
    P.READ,
    P.REACT,
    P.MANAGE_MESSAGES,
    P.MANAGE_THREADS,
    P.CREATE_PRIVATE_THREADS,
    P.SEND_THREADS,
  ];
  const voiceStaffAllow = [P.VIEW, P.CONNECT, P.SPEAK, P.MUTE, P.MOVE];
  const result = [];

  if (access === 'info') {
    result.push(overwrite(guildId, ROLE_TYPE, [P.VIEW, P.READ, P.REACT, P.SEND_THREADS], [P.SEND, P.EMBED, P.ATTACH]));
  } else if (access === 'members') {
    result.push(overwrite(guildId, ROLE_TYPE, [], [P.VIEW, P.SEND]));
    result.push(
      overwrite(
        roleIds.verified,
        ROLE_TYPE,
        readOnly ? [P.VIEW, P.READ, P.REACT] : [P.VIEW, P.SEND, P.EMBED, P.ATTACH, P.READ, P.REACT],
        readOnly ? [P.SEND, P.EMBED, P.ATTACH] : [],
      ),
    );
  } else if (access === 'customers') {
    result.push(overwrite(guildId, ROLE_TYPE, [], [P.VIEW, P.SEND]));
    result.push(overwrite(roleIds.verified, ROLE_TYPE, [], [P.VIEW, P.SEND]));
    result.push(
      overwrite(
        roleIds.customer,
        ROLE_TYPE,
        readOnly ? [P.VIEW, P.READ, P.REACT] : [P.VIEW, P.SEND, P.EMBED, P.ATTACH, P.READ, P.REACT],
        readOnly ? [P.SEND, P.EMBED, P.ATTACH] : [],
      ),
    );
  } else if (access === 'voice') {
    result.push(overwrite(guildId, ROLE_TYPE, [], [P.VIEW, P.CONNECT, P.SPEAK]));
    result.push(overwrite(roleIds.verified, ROLE_TYPE, [P.VIEW, P.CONNECT, P.SPEAK], []));
  } else if (access === 'staff') {
    result.push(overwrite(guildId, ROLE_TYPE, [], [P.VIEW, P.SEND]));
  }

  for (const roleId of staffRoles) {
    result.push(overwrite(roleId, ROLE_TYPE, access === 'voice' ? voiceStaffAllow : staffAllow, []));
  }
  result.push(overwrite(botUser.id, MEMBER_TYPE, access === 'voice' ? voiceStaffAllow : staffAllow, []));
  return result;
}

async function ensureLayout(roleIds) {
  const warnings = [];
  const channels = (await discord('GET', `/guilds/${guildId}/channels`)) ?? [];
  const channelIds = {};

  const findInList = (match) => channels.find(match) ?? null;

  for (const def of categoryDefs) {
    const names = [def.name, def.legacyName].filter(Boolean).map((name) => name.toLowerCase());
    const existing = findInList(
      (channel) =>
        channel.type === CATEGORY &&
        !channel.parent_id &&
        names.includes(String(channel.name).toLowerCase()),
    );
    const body = {
      name: def.name,
      type: CATEGORY,
      permission_overwrites: makeOverwrites({ access: def.access, roleIds }),
    };
    if (existing) {
      const updated = await discord('PATCH', `/channels/${existing.id}`, {
        name: body.name,
        permission_overwrites: body.permission_overwrites,
      });
      Object.assign(existing, updated ?? {});
      channelIds[def.key] = existing.id;
    } else {
      const created = await discord('POST', `/guilds/${guildId}/channels`, body);
      channels.push(created);
      channelIds[def.key] = created.id;
    }
  }

  for (const def of channelDefs) {
    const category = categoryByKey[def.parent];
    const parentId = channelIds[def.parent];
    const names = [def.name, def.legacyName].filter(Boolean).map((name) => name.toLowerCase());
    const existing = findInList(
      (channel) =>
        channel.type === def.type &&
        channel.parent_id === parentId &&
        names.includes(String(channel.name).toLowerCase()),
    );
    const body = {
      name: def.name,
      type: def.type,
      parent_id: parentId,
      permission_overwrites: makeOverwrites({
        access: def.access ?? category.access,
        readOnly: Boolean(def.readOnly),
        roleIds,
      }),
      ...(def.type === TEXT ? { topic: def.topic } : {}),
      ...(def.key === 'chat' ? { rate_limit_per_user: 5 } : {}),
    };
    if (existing) {
      const updated = await discord('PATCH', `/channels/${existing.id}`, body);
      Object.assign(existing, updated ?? {});
      channelIds[def.key] = existing.id;
    } else {
      const created = await discord('POST', `/guilds/${guildId}/channels`, body);
      channels.push(created);
      channelIds[def.key] = created.id;
    }
  }

  const positionUpdates = [];
  let categoryPosition = 0;
  for (const category of categoryDefs) {
    positionUpdates.push({ id: channelIds[category.key], position: categoryPosition });
    categoryPosition += 1;
    let childPosition = 0;
    for (const def of channelDefs.filter((item) => item.parent === category.key)) {
      positionUpdates.push({ id: channelIds[def.key], position: childPosition });
      childPosition += 1;
    }
  }
  try {
    await discord('PATCH', `/guilds/${guildId}/channels`, positionUpdates);
  } catch (error) {
    warnings.push(`Could not reorder the channels: ${error.message}`);
  }

  return { channelIds, warnings };
}

async function removeOldChannels(channelIds) {
  const managed = new Set(Object.values(channelIds));
  const channels = (await discord('GET', `/guilds/${guildId}/channels`)) ?? [];
  const old = channels.filter((channel) => !managed.has(channel.id));
  // Delete normal channels before categories. Removing a category removes its children.
  old.sort((a, b) => Number(a.type === CATEGORY) - Number(b.type === CATEGORY));
  let deleted = 0;
  const failed = [];
  for (const channel of old) {
    try {
      await discord('DELETE', `/channels/${channel.id}`);
      deleted += 1;
    } catch (error) {
      if (error.status === 404) continue;
      failed.push(`#${channel.name}`);
    }
  }
  return { deleted, failed };
}

async function removeOldRoles(roleIds) {
  const managed = new Set(Object.values(roleIds));
  const roles = (await discord('GET', `/guilds/${guildId}/roles`)) ?? [];
  const old = roles.filter((role) => role.id !== guildId && !managed.has(role.id));
  let deleted = 0;
  const failed = [];
  const skipped = [];
  for (const role of old) {
    if (role.managed) {
      // Managed roles (bot integrations) cannot be deleted by a bot.
      skipped.push(role.name);
      continue;
    }
    try {
      await discord('DELETE', `/guilds/${guildId}/roles/${role.id}`);
      deleted += 1;
    } catch (error) {
      if (error.status === 404) continue;
      failed.push(`@${role.name}`);
    }
  }
  return { deleted, failed, skipped };
}

function buildMessagePayloads(channelIds, products = {}) {
  const channelLink = (id) => `https://discord.com/channels/${guildId}/${id}`;
  const linkRow = (buttons) => [
    {
      type: 1,
      components: buttons.map((button) => ({
        type: 2,
        style: 5,
        label: button.label,
        url: button.url,
      })),
    },
  ];
  const buttonRow = (buttons) => [
    {
      type: 1,
      components: buttons.map((button) => ({
        type: 2,
        style: button.style ?? 1,
        label: button.label,
        custom_id: button.custom_id,
      })),
    },
  ];
  const buttonRows = (buttons, perRow = 5) => {
    const rows = [];
    for (let index = 0; index < buttons.length; index += perRow) {
      rows.push(...buttonRow(buttons.slice(index, index + perRow)));
    }
    return rows;
  };
  const embed = (title, description, options = {}) => ({
    title,
    description,
    color: options.color ?? PURPLE,
    ...(options.fields ? { fields: options.fields } : {}),
    footer: { text: options.footer },
  });
  const productPayload = (key) =>
    buildProductPanelPayload({
      key,
      product: products[PRODUCT_PANELS[key].slug] ?? null,
      storeUrl,
    });
  const statusGames = [
    { key: 'fortnite', label: 'Fortnite' },
    { key: 'rust', label: 'Rust' },
    { key: 'minecraft', label: 'Minecraft' },
    { key: 'roblox', label: 'Roblox' },
  ];
  const statusNow = Date.now();
  const statusUnix = Math.floor(statusNow / 1000);
  const statusIso = new Date(statusNow).toISOString();
  const statusEmbeds = statusGames.map((item) => ({
    title: `🟢 ${item.label} · Undetectable`,
    description: 'Auto check: no new risky update found. The tool is working.',
    color: STATUS_GREEN,
    fields: [
      { name: 'Status', value: '🟢 **Undetectable**', inline: true },
      { name: 'Updated', value: `<t:${statusUnix}:R>`, inline: true },
      { name: 'Updated by', value: 'Auto check', inline: true },
    ],
    footer: { text: `ExtendedStatus · ${item.key}` },
    timestamp: statusIso,
  }));
  statusEmbeds.push({
    title: '🎨 How the status board works',
    description:
      'The board updates itself. You do not need to change it.\n🟢 **Undetectable** is the normal status.\n🟠 **Use at Risk** starts when a new game update is posted. It stays for 24 hours after the last update, then goes back to green.\n🔴 **Detected** is only set by staff with `/status game:<game> status:<status> [note:<text>]`. Manual staff cards stay until staff change them.',
    color: PURPLE,
    fields: [
      {
        name: '🟢 Green · Undetectable',
        value: 'No new risky update. The tool is working.',
        inline: false,
      },
      {
        name: '🟠 Orange · Use at Risk',
        value: 'A new game update was posted. Use with care during the check window.',
        inline: false,
      },
      {
        name: '🔴 Red · Detected',
        value: 'Do not use. Staff marked the tool as detected or down.',
        inline: false,
      },
    ],
    footer: { text: 'ExtendedStatus · legend' },
  });

  return {
    status: {
      content: '**Tool status board** · Updates itself from game updates. No staff step needed.',
      embeds: statusEmbeds,
      allowed_mentions: { parse: [] },
    },
    welcome: {
      embeds: [
        embed(
          '👋 Welcome to Extended',
          `**You're in.** Extended is our private community for tools, game updates and support.\n\n**Start here**\n> **1.** Verify in <#${channelIds.verify}> to unlock the server.\n> **2.** Check tool status in <#${channelIds.status}> — it updates itself.\n> **3.** Pick game pings in <#${channelIds.gamePings}>.\n> **4.** See products in <#${channelIds.fortnite}>, <#${channelIds.rust}>, <#${channelIds.minecraft}> and <#${channelIds.roblox}>.\n> **5.** Need help? Open a ticket in <#${channelIds.support}>. Setup help is in <#${channelIds.guides}>.`,
          {
            fields: [
              {
                name: '📜 Rules',
                value: 'Be respectful. No NSFW, scams, leaks, resale or ads. Use tickets for support. Follow staff.',
                inline: false,
              },
              {
                name: '🎯 What we do',
                value: 'External tools for Fortnite, Rust and Minecraft plus a one-time Roblox Loader. Pick a 1-day key up to lifetime access.',
                inline: false,
              },
              {
                name: '🆘 Need help?',
                value: 'Open a private ticket with `/support`. Staff reply in the ticket.',
                inline: false,
              },
            ],
            footer: 'Extended · Welcome',
          },
        ),
      ],
      components: linkRow([
        { label: 'Verify', url: channelLink(channelIds.verify) },
        { label: 'Store · New Year sale', url: storeUrl },
        { label: 'Tool status', url: channelLink(channelIds.status) },
      ]),
      allowed_mentions: { parse: [] },
    },
    announcements: {
      embeds: [
        embed(
          '🎉 New Year sale is live',
          `**Up to 40% off all license keys.** Cheap keys from **$1.99**.\n\n**Pick your term**\n> • **Fortnite / Rust / Minecraft** — 1 Day, 3 Days, 1 Week, 2 Weeks, Monthly, or Lifetime\n> • **Roblox Loader** — one-time purchase, **$4.99** (was $7.99). No monthly fee.\n\nSee the full price list and everything each cheat includes in the product channels: <#${channelIds.fortnite}>, <#${channelIds.rust}>, <#${channelIds.minecraft}>, <#${channelIds.roblox}>.\n\nOrder on the store when card checkout is open. You can also open a ticket in Discord to order.\n\n**Always on**\n> • Tool status board in <#${channelIds.status}> — it updates itself\n> • Game updates and patch notes in <#${channelIds.gameUpdates}>\n> • Game pings in <#${channelIds.gamePings}>\n> • Giveaways in <#${channelIds.announcements}> — enter with one click\n> • Verification in <#${channelIds.verify}>`,
          { footer: 'Extended · Announcements' },
        ),
      ],
      components: linkRow([{ label: 'View New Year sale', url: storeUrl }]),
      allowed_mentions: { parse: [] },
    },
    fortnite: productPayload('fortnite'),
    rust: productPayload('rust'),
    minecraft: productPayload('minecraft'),
    roblox: productPayload('roblox'),
    customers: {
      embeds: [
        embed(
          '💎 Customers',
          `News and drops for Extended customers.\nYour **Customer** role is added automatically after purchase. Connect Discord on your order page to get it, plus your license key and download link by DM.\nSetup help is in <#${channelIds.guides}>.\nChat with other buyers in <#${channelIds.chat}>.\nGiveaways, openings and updates are announced in <#${channelIds.announcements}>.`,
          { footer: 'Extended · Customers' },
        ),
      ],
      allowed_mentions: { parse: [] },
    },
    support: {
      embeds: [
        embed(
          '🆘 Support',
          `Need help fast? Pick a topic button for an instant answer.\n\nPress **Open a ticket** to talk to staff in a private thread. The bot attaches your linked purchases, license status and order reference automatically.\n\nYou can also run \`/support\`, \`/license\`, \`/prices\` or \`/faq\`.`,
          { footer: 'Extended · Support' },
        ),
      ],
      components: [
        ...buttonRows(
          [
            { label: 'Payment', custom_id: 'faq:payment', style: 2 },
            { label: 'Delivery', custom_id: 'faq:delivery', style: 2 },
            { label: 'Loader', custom_id: 'faq:loader', style: 2 },
            { label: 'Verify', custom_id: 'faq:verify', style: 2 },
            { label: 'Status', custom_id: 'faq:status', style: 2 },
          ],
          5,
        ),
        ...buttonRows(
          [
            { label: 'Refund', custom_id: 'faq:refund', style: 2 },
            { label: 'Open a ticket', custom_id: 'support:open', style: 3 },
          ],
          5,
        ),
      ],
      allowed_mentions: { parse: [] },
    },
    guides: {
      embeds: [
        embed(
          '📚 Setup guides',
          `New here? Follow the setup guide in three steps.\n\n> **1.** Buy a key on the store. Your order page shows the key, download button and Discord link.\n> **2.** Press **Connect Discord** on your order page. The bot adds your Customer role and DMs your key and download link.\n> **3.** Open the loader, paste your key and follow the steps for your game.\n\nReset the PC lock or resend your key with \`/license\`. Still stuck? Open a ticket in <#${channelIds.support}>.`,
          {
            footer: 'Extended · Guides',
            fields: [
              {
                name: '📦 Downloads',
                value: 'Your download link is on your order page and in your purchase DM. Use the latest version after every game patch.',
                inline: false,
              },
            ],
          },
        ),
      ],
      components: linkRow([
        { label: 'Open setup guide', url: `${storeUrl}/guides` },
        { label: 'Support', url: `${storeUrl}/support` },
      ]),
      allowed_mentions: { parse: [] },
    },
    chat: {
      embeds: [
        embed(
          '💬 Chat',
          'General chat for **Verified members**. Talk about Extended, games and anything in between.\nKeep it friendly and follow the rules in the welcome channel.',
          { footer: 'Extended · Chat' },
        ),
      ],
      allowed_mentions: { parse: [] },
    },
    gameUpdates: {
      embeds: [
        embed(
          '🎮 Game updates',
          `**All game updates and patch notes** are posted here automatically for these four games only:\n> • Fortnite\n> • Rust\n> • Minecraft\n> • Roblox\n\nOther games are not tracked. Check <#${channelIds.status}> for tool status. It updates itself: green by default, orange for 24 hours after a new patch or game update, then green again.\n\nNon-update news does not change the status. Patch notes and game updates flag that game for a check.\n\n**Want pings?** Pick roles in <#${channelIds.gamePings}>. Each game has its own ping role.`,
          {
            footer: 'Extended · Game Updates',
            fields: [
              {
                name: '🛠️ Staff',
                value:
                  'Use `/update game:<Fortnite|Rust|Minecraft|Roblox> title:<title> details:<details>` to post a manual update. Posting an update marks that game Use at Risk automatically.\nUse `/product game:<game>` to delete the old store message and post the new product panel.\nUse `/giveaway` to start a giveaway and `/giveaway-end` to end, re-roll, or cancel it.',
                inline: false,
              },
            ],
          },
        ),
      ],
      components: linkRow([{ label: 'Update pings', url: channelLink(channelIds.gamePings) }]),
      allowed_mentions: { parse: [] },
    },
    staff: {
      embeds: [
        embed(
          '🛠️ Staff',
          'Private staff area.\nSupport tickets, paid order alerts and guard logs appear here. Use this channel for staff chat.\n\nCommands: `/ticket`, `/update`, `/status`, `/product`, `/giveaway`, `/giveaway-end`, `/lockdown`.',
          { footer: 'Extended · Staff' },
        ),
      ],
      allowed_mentions: { parse: [] },
    },
    devhub: {
      embeds: [
        embed(
          '🧑‍💻 Developer hub',
          'Private developer links for staff. Never share tokens, license keys, `.env.local` or secret files.\n\nThe store, owner console and license API are live. Use the buttons below to jump to the dev guide, C++ loader files and dashboards.',
          {
            footer: 'Extended · Developer Hub',
            fields: [
              {
                name: '🌐 Web',
                value: `[Store](${storeUrl})\n[Owner console](${storeUrl}/admin)\n[Developer hub + license API](${storeUrl}/developers)`,
                inline: true,
              },
              {
                name: '🧑‍💻 C++ loader',
                value: `[extended_auth.hpp](${storeUrl}/developer/extended_auth.hpp)\n[main.cpp](${storeUrl}/developer/main.cpp)\n[License API docs](${storeUrl}/developers#license-api)`,
                inline: true,
              },
              {
                name: '🔑 Key system',
                value: 'Admin → **Keys**: copy any key or its C++ code, reset the device, revoke or restore.\nAPI: `POST /api/auth/login`, `/api/auth/check`, `/api/auth/logout`.\nOne paid order = one key. One product and one PC per key. Expiry starts at payment.',
                inline: false,
              },
              {
                name: '📦 Source and hosting',
                value: `[GitHub repo](https://github.com/dnbfdnj/extended-store)\n[GitHub Actions](https://github.com/dnbfdnj/extended-store/actions)\n[Render guard dashboard](https://dashboard.render.com/web/srv-dcs26o8m7kps73augifg)\n[Guard health](https://extended-guard.onrender.com/health)\n[Netlify site](https://app.netlify.com/sites/extended-store)\n[Backend worker](https://veyra-store-n9ftbx-preview.freebuff.site)`,
                inline: true,
              },
              {
                name: '💳 Payments and bot',
                value: `[Stripe test keys](https://dashboard.stripe.com/test/apikeys)\n[Stripe live keys](https://dashboard.stripe.com/apikeys)\n[Discord Developer Portal](https://discord.com/developers/applications/1587773739976761467)\n[Discord server invite](${process.env.DISCORD_INVITE_URL?.trim() || 'https://discord.gg/3jQvDmM29V'})`,
                inline: true,
              },
            ],
          },
        ),
      ],
      components: linkRow([
        { label: 'Developer hub', url: `${storeUrl}/developers` },
        { label: 'Owner console', url: `${storeUrl}/admin` },
        { label: 'C++ header', url: `${storeUrl}/developer/extended_auth.hpp` },
        { label: 'C++ example', url: `${storeUrl}/developer/main.cpp` },
      ]),
      allowed_mentions: { parse: [] },
    },
    verify: {
      embeds: [
        embed(
          '✅ Member verification',
          'Verify to unlock the member channels, community chat and game areas.',
          {
            fields: [
              {
                name: '🔗 How to verify',
                value:
                  'Run `/verify` in this server. The bot replies privately with a one-time link.\nOpen the link, confirm, and your roles update automatically.',
                inline: false,
              },
              {
                name: '📋 Requirements',
                value:
                  'Your Discord account must meet the server requirements. The bot tells you if anything else is needed.',
                inline: false,
              },
              {
                name: '🔒 Privacy',
                value:
                  'The link is private, works once and expires after 10 minutes. Extended never asks for your Discord password or token.',
                inline: false,
              },
            ],
            footer: 'Extended · Verification',
          },
        ),
      ],
      allowed_mentions: { parse: [] },
    },
    gamePings: {
      embeds: [
        embed(
          '🎛️ Game update pings',
          `Choose which game updates you want to be notified about.\nClick a button to add the role. Click it again to remove the role.\n\nAll updates appear in <#${channelIds.gameUpdates}>. Each topic has its own ping role. You can pick more than one.`,
          { footer: 'Extended · Game Pings' },
        ),
      ],
      components: buttonRows(
        [
          { label: 'Fortnite', custom_id: 'roleping:fortnite', style: 1 },
          { label: 'Rust', custom_id: 'roleping:rust', style: 4 },
          { label: 'Minecraft', custom_id: 'roleping:minecraft', style: 3 },
          { label: 'Roblox', custom_id: 'roleping:roblox', style: 2 },
        ],
        4,
      ),
      allowed_mentions: { parse: [] },
    },
    vouches: {
      embeds: [
        embed(
          '💕 Vouches',
          'Bought from Extended? Share your vouch here for **Verified members**. Real feedback helps the community.',
          { footer: 'Extended · Vouches' },
        ),
      ],
      allowed_mentions: { parse: [] },
    },
  };
}

async function upsertMessage(channelId, payload, { preserveExisting = false, replace = false } = {}) {
  const marker = payload?.embeds?.[0]?.footer?.text;
  const existing = (await discord('GET', `/channels/${channelId}/messages?limit=100`)) ?? [];
  if (replace) {
    // Product panels are replaced, not edited: remove every old bot message, then post a fresh one.
    for (const message of existing) {
      if (message?.author?.id !== botUser.id) continue;
      try {
        await discord('DELETE', `/channels/${channelId}/messages/${message.id}`);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    return discord('POST', `/channels/${channelId}/messages`, payload);
  }
  const found = existing.find(
    (message) =>
      message?.author?.id === botUser.id &&
      Array.isArray(message.embeds) &&
      message.embeds.some((item) => item?.footer?.text === marker),
  );
  if (found) {
    if (preserveExisting) return found;
    return discord('PATCH', `/channels/${channelId}/messages/${found.id}`, payload);
  }
  return discord('POST', `/channels/${channelId}/messages`, payload);
}

async function fetchStoreProducts() {
  try {
    const response = await fetch(`${storeUrl}/api/products`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return {};
    const data = await response.json();
    const list = Array.isArray(data?.products) ? data.products : [];
    return Object.fromEntries(list.map((product) => [product.slug, product]));
  } catch {
    return {};
  }
}

async function ensureAutoMod(staffChannelId, roleIds) {
  const warnings = [];
  const exemptRoles = [roleIds.admin, roleIds.moderator, roleIds.support].filter(Boolean);
  const actions = [
    { type: 1 },
    { type: 2, metadata: { channel_id: staffChannelId } },
  ];
  const defs = [
    {
      name: 'Extended • Scam & invite filter',
      trigger_type: 1,
      trigger_metadata: {
        keyword_filter: [
          'free nitro',
          'nitro giveaway',
          'steam gift',
          'steamgift',
          'airdrop',
          'crypto giveaway',
          'casino',
          'nudes',
          'kys',
        ],
        allow_list: [],
      },
    },
    {
      name: 'Extended • Slurs & sexual content',
      trigger_type: 4,
      trigger_metadata: { presets: [1, 2, 3] },
    },
    {
      name: 'Extended • Mention spam',
      trigger_type: 5,
      trigger_metadata: { mention_total_limit: 5, mention_raid_protection: true },
    },
    {
      name: 'Extended • Spam',
      trigger_type: 3,
      trigger_metadata: {},
    },
  ];
  let created = 0;
  let updated = 0;
  try {
    const fetched = await discord('GET', `/guilds/${guildId}/auto-moderation/rules`);
    const existing = Array.isArray(fetched) ? fetched : [];
    // Discord does not let a rule change its trigger type, and some types allow
    // only one rule. Remove every mismatched rule before creating replacements.
    const removed = new Set();
    for (const def of defs) {
      const found = existing.find((rule) => rule.name === def.name);
      if (found && (found.trigger_type !== def.trigger_type || found.event_type !== 1)) {
        await discord('DELETE', `/guilds/${guildId}/auto-moderation/rules/${found.id}`);
        removed.add(found.id);
      }
    }
    for (const def of defs) {
      const body = {
        name: def.name,
        event_type: 1,
        trigger_type: def.trigger_type,
        trigger_metadata: def.trigger_metadata,
        actions,
        enabled: true,
        exempt_roles: exemptRoles,
      };
      const found = existing.find((rule) => rule.name === def.name && !removed.has(rule.id));
      if (found) {
        await discord('PATCH', `/guilds/${guildId}/auto-moderation/rules/${found.id}`, body);
        updated += 1;
      } else {
        await discord('POST', `/guilds/${guildId}/auto-moderation/rules`, body);
        created += 1;
      }
    }
  } catch (error) {
    warnings.push(`AutoMod setup skipped: ${error.message}`);
  }
  return { warnings, created, updated };
}

async function main() {
  botUser = await discord('GET', '/users/@me');
  const guild = await discord('GET', `/guilds/${guildId}`);
  console.log(`Setting up "${guild?.name ?? guildId}" for ${botUser.username ?? 'the bot'}...`);

  const products = await fetchStoreProducts();
  console.log(`Store products loaded: ${Object.keys(products).length}`);
  const { roleIds, warnings: roleWarnings } = await ensureRoles();
  const { channelIds, warnings: layoutWarnings } = await ensureLayout(roleIds);
  const autoMod = await ensureAutoMod(channelIds.staff, roleIds);
  const payloads = buildMessagePayloads(channelIds, products);

  let posted = 0;
  const resetStatus = process.env.RESET_STATUS_PANEL === '1';
  const productKeys = new Set(Object.keys(PRODUCT_PANELS));
  for (const def of textDefs) {
    const payload = payloads[def.key];
    if (!payload) continue;
    // Keep the live status board as it is unless RESET_STATUS_PANEL=1 is set.
    // The auto update watcher edits the board after this.
    // Product channels get a fresh message: old bot messages are deleted first.
    await upsertMessage(channelIds[def.key], payload, {
      preserveExisting: def.key === 'status' && !resetStatus,
      replace: productKeys.has(def.key),
    });
    posted += 1;
  }

  const channelCleanup = await removeOldChannels(channelIds);
  const roleCleanup = await removeOldRoles(roleIds);
  const warnings = [...roleWarnings, ...layoutWarnings, ...autoMod.warnings];
  if (channelCleanup.failed.length) {
    warnings.push(`Could not remove some old channels: ${channelCleanup.failed.join(', ')}`);
  }
  if (roleCleanup.failed.length) {
    warnings.push(
      `Could not remove some old roles: ${roleCleanup.failed.join(', ')}. Drag the Extended’s Guard role above them in Server Settings → Roles, then run setup again.`,
    );
  }
  console.log('');
  console.log(`Server setup complete for "${guild?.name ?? guildId}".`);
  console.log(`Roles ready: ${roleDefs.map((def) => `${def.name} (${roleIds[def.key]})`).join(', ')}`);
  console.log(`Categories ready: ${categoryDefs.length}`);
  console.log(`Text channels ready: ${textDefs.length}`);
  console.log(`Voice channels ready: ${voiceDefs.length}`);
  console.log(`Embeds posted or updated: ${posted}`);
  console.log(`AutoMod rules ready: ${autoMod.created} created, ${autoMod.updated} updated`);
  console.log(`Old channels removed: ${channelCleanup.deleted}`);
  console.log(`Old roles removed: ${roleCleanup.deleted}`);
  if (roleCleanup.skipped.length) {
    console.log(`Managed roles left in place (Discord does not let a bot delete them): ${roleCleanup.skipped.join(', ')}`);
  }
  console.log('');
  console.log('Save these channel and role IDs in Sites → Secrets (preview):');
  console.log(`DISCORD_SUPPORT_CHANNEL_ID=${channelIds.staff}`);
  console.log(`DISCORD_ORDERS_CHANNEL_ID=${channelIds.staff}`);
  console.log(`DISCORD_STAFF_ROLE_ID=${roleIds.support}`);
  console.log(`DISCORD_CUSTOMER_ROLE_ID=${roleIds.customer}`);
  console.log(`Support channel ID=${channelIds.support}`);
  console.log(`Guides channel ID=${channelIds.guides}`);
  console.log('');
  console.log('Then in Admin → Server Guard, choose:');
  console.log(`- Verification channel: #verify (${channelIds.verify})`);
  console.log(`- Log channel: #staff (${channelIds.staff})`);
  console.log(`- Verified role: Verified (${roleIds.verified})`);
  console.log(`- Unverified role: Unverified (${roleIds.unverified})`);

  if (warnings.length) {
    console.log('');
    console.log('Warnings:');
    for (const warning of warnings) console.log(`- ${warning}`);
  }
}

main().catch((error) => {
  console.error(`Server setup failed: ${error.message}`);
  if (error.status === 401) {
    console.error('The bot token is not valid. Reset it in the Discord Developer Portal, then update DISCORD_BOT_TOKEN.');
  } else if (error.status === 403) {
    console.error(
      'Discord refused the action. Give the bot Manage Roles, Manage Channels, Manage Messages, Read Message History, Send Messages, Embed Links and View Channels. Move the bot role above the roles it manages.',
    );
  } else if (error.status === 404) {
    console.error('Check DISCORD_GUILD_ID and make sure the bot is in that server.');
  }
  process.exit(1);
});
