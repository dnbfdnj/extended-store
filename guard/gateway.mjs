#!/usr/bin/env node
/**
 * Extended Server Guard — live Discord Gateway listener.
 *
 * The store, ticket system, slash commands and verification pages already run on
 * the hosted site. This small process listens for server events so anti-nuke
 * reactions happen in seconds instead of on a manual scan. It also runs hourly
 * store maintenance (expiry reminders, win-back coupons, Customer role cleanup,
 * raid restore) through the site.
 *
 * Required environment variables:
 *   DISCORD_BOT_TOKEN   Bot token from the Discord Developer Portal
 *   GUARD_URL           Public site URL, for example https://your-store.example.com
 *   GUARD_TOKEN         Same secret value that is set on the site as GUARD_TOKEN
 * Optional:
 *   GUARD_MEMBERS_INTENT=1   Sends the join welcome embed in #welcome and assigns the
 *                            Unverified/Verified role when members join.
 *                            Requires Server Members Intent in the Discord portal.
 *   GAME_UPDATES_DISABLED=1  Turn off the automatic game update poster.
 *   GAME_UPDATES_INTERVAL_MS How often to check game news feeds (default 600000,
 *                            minimum 60000).
 *   PORT                     Exposes GET /health on this port. Free web hosts need an
 *                            open port, and an uptime ping to /health keeps them awake.
 *                            On Render, RENDER_EXTERNAL_URL enables a self-ping every
 *                            5 minutes so the free service stays online for joins.
 *   GUARD_GATEWAY_URL        Test-only override for the Discord gateway URL.
 *
 * Run locally: npm run guard
 * On a host:   npm run guard:start
 */
import http from 'node:http';
import WebSocket from 'ws';
import { runGameUpdateCheck } from '../scripts/game-updates.mjs';

const token = process.env.DISCORD_BOT_TOKEN?.trim();
const guardUrl = (process.env.GUARD_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
const guardToken = process.env.GUARD_TOKEN?.trim();
const membersIntent = process.env.GUARD_MEMBERS_INTENT === '1' || process.env.GUARD_MEMBERS_INTENT === 'true';
const gameUpdatesDisabled =
  process.env.GAME_UPDATES_DISABLED === '1' || process.env.GAME_UPDATES_DISABLED === 'true';
const gameUpdatesIntervalMs = Math.max(
  60_000,
  Number(process.env.GAME_UPDATES_INTERVAL_MS) || 600_000,
);
const gatewayUrl =
  process.env.GUARD_GATEWAY_URL?.trim() ||
  'wss://gateway.discord.gg/?v=10&encoding=json';

if (!token || !guardToken) {
  console.error('Missing DISCORD_BOT_TOKEN or GUARD_TOKEN.');
  console.error('Set them in the environment (or .dev.vars locally) and run: npm run guard');
  process.exit(1);
}

// GUILDS (1 << 0) + GUILD_MODERATION (1 << 2), plus optional GUILD_MEMBERS (1 << 1).
const intents = 1 | 4 | (membersIntent ? 2 : 0);
const rawPort = String(process.env.PORT ?? '').trim();
const port = rawPort ? Number(rawPort) : 0;
if (rawPort && (!Number.isInteger(port) || port < 1 || port > 65535)) {
  log(`PORT must be a whole number from 1 to 65535 (got "${rawPort}").`);
  process.exit(1);
}
let socket = null;
let heartbeatTimer = null;
let firstHeartbeatTimer = null;
let sequence = null;
let sessionId = null;
let resumeGatewayUrl = null;
let lastError = '';
let stopping = false;
let reconnectAttempts = 0;
let connectedAt = null;
let disconnectedSince = null;
let lastHeartbeatAt = null;
const healthStartedAt = Date.now();
// /health stays 200 for one minute after start or a disconnect (deploy checks,
// short gateway resumes). After that an offline bot reports HTTP 503.
const HEALTH_GRACE_MS = 60_000;
let gameUpdateTimer = null;
let gameUpdateStarted = false;
let gameUpdateRunning = false;
let giveawayTimer = null;
let giveawayStarted = false;
let giveawayRunning = false;
let maintenanceTimer = null;
let maintenanceStarted = false;
let maintenanceRunning = false;
const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000;
const maintenanceState = {
  intervalMs: MAINTENANCE_INTERVAL_MS,
  lastCheckAt: null,
  lastResult: null,
  lastError: null,
};
const giveawayState = {
  lastCheckAt: null,
  lastDrawn: null,
  lastError: null,
};
const gameUpdatesState = {
  enabled: !gameUpdatesDisabled,
  intervalMs: gameUpdatesIntervalMs,
  lastCheckAt: null,
  lastPosted: null,
  lastPlanned: null,
  lastError: null,
  lastWarnings: [],
};

function log(...args) {
  console.log(new Date().toISOString(), '[guard]', ...args);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postGuard(payload, { retries = 2 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(`${guardUrl}/api/guard/events`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${guardToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (response.ok) return await response.json().catch(() => ({}));
      const text = await response.text().catch(() => '');
      if (response.status === 401) {
        log(`The site rejected GUARD_TOKEN. Check that both sides use the same value. (${text.slice(0, 160)})`);
        return null;
      }
      if (attempt < retries && response.status >= 500) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      log(`Site returned HTTP ${response.status}: ${text.slice(0, 200)}`);
      return null;
    } catch (error) {
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      log('Could not reach site:', error instanceof Error ? error.message : String(error));
      return null;
    }
  }
  return null;
}

async function sendHeartbeat() {
  const result = await postGuard({
    type: 'heartbeat',
    botUserId: botUser?.id ?? null,
    botUsername: botUser?.username ?? null,
    intents,
  });
  if (result) lastHeartbeatAt = new Date().toISOString();
}

let botUser = null;

function send(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

async function sendIdentify() {
  send({
    op: 2,
    d: {
      token,
      intents,
      properties: { os: 'linux', browser: 'extended-guard', device: 'extended-guard' },
    },
  });
}

async function sendResume() {
  send({
    op: 6,
    d: { token, session_id: sessionId, seq: sequence },
  });
}

function clearHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (firstHeartbeatTimer) {
    clearTimeout(firstHeartbeatTimer);
    firstHeartbeatTimer = null;
  }
}

function startHeartbeat(intervalMs) {
  clearHeartbeat();
  const safeInterval = Math.max(500, Number(intervalMs) || 41250);
  firstHeartbeatTimer = setTimeout(() => {
    send({ op: 1, d: sequence });
  }, Math.max(500, Math.floor(safeInterval * Math.random())));
  heartbeatTimer = setInterval(() => {
    send({ op: 1, d: sequence });
  }, safeInterval);
}

function handleDispatch(event) {
  const { t, d } = event;
  if (t === 'READY') {
    sequence = event.s ?? sequence;
    sessionId = d?.session_id ?? null;
    resumeGatewayUrl = d?.resume_gateway_url ? `wss://${d.resume_gateway_url.replace(/^wss?:\/\//, '')}/?v=10&encoding=json` : null;
    botUser = d?.user ?? null;
    reconnectAttempts = 0;
    lastError = '';
    connectedAt = new Date().toISOString();
    disconnectedSince = null;
    log(`Connected as ${botUser?.username ?? 'bot'} (${botUser?.id ?? 'unknown id'}) with intents ${intents}.`);
    if (botUser?.id) void sendHeartbeat();
    startGameUpdates();
    startGiveaways();
    startMaintenance();
    // Announce each guild so the site learns its owner and name.
    for (const guild of d?.guilds ?? []) {
      void postGuard({
        type: 'guild',
        guild: { id: guild.id, name: guild.name ?? null, owner_id: guild.owner_id ?? null },
      });
    }
    return;
  }

  if (t === 'GUILD_CREATE') {
    if (d?.id) {
      void postGuard({
        type: 'guild',
        guild: { id: d.id, name: d.name ?? null, owner_id: d.owner_id ?? null },
      });
    }
    return;
  }

  if (t === 'GUILD_AUDIT_LOG_ENTRY_CREATE') {
    const guildId = d?.guild_id;
    if (!guildId) return;
    const entries = Array.isArray(d?.audit_log_entries)
      ? d.audit_log_entries
      : d?.action_type !== undefined
        ? [d]
        : [];
    const users = d?.users ?? [];
    for (const entry of entries) {
      const executor = users.find((user) => user.id === entry.user_id);
      void postGuard({
        type: 'audit',
        guildId,
        entry,
        executor: {
          id: entry.user_id ?? null,
          username: executor?.username ?? entry.user?.username ?? '',
        },
      });
    }
    return;
  }

  if (t === 'GUILD_MEMBER_ADD' && membersIntent) {
    if (d?.guild_id && d?.user?.id) {
      void postGuard({
        type: 'member_join',
        guildId: d.guild_id,
        user: {
          id: d.user.id,
          username: d.user.username ?? 'member',
          avatar: d.user.avatar ?? null,
          bot: Boolean(d.user.bot),
        },
      });
    }
    return;
  }

  if (t === 'GUILD_MEMBER_REMOVE' && membersIntent) {
    if (d?.guild_id && d?.user?.id) {
      void postGuard({
        type: 'member_leave',
        guildId: d.guild_id,
        user: {
          id: d.user.id,
          username: d.user.username ?? 'member',
          bot: Boolean(d.user.bot),
        },
      });
    }
  }
}

function handleMessage(event) {
  let payload;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return;
  }
  if (payload.s !== null && payload.s !== undefined) sequence = payload.s;

  switch (payload.op) {
    case 10: {
      // Hello: resume an existing session, or start a new one.
      if (sessionId && resumeGatewayUrl) void sendResume();
      else void sendIdentify();
      startHeartbeat(Number(payload.d?.heartbeat_interval ?? 41250));
      break;
    }
    case 11: // Heartbeat ACK
      break;
    case 1:
      send({ op: 1, d: sequence });
      break;
    case 7: // Reconnect
      log('Discord asked for a reconnect.');
      socket?.close(4000, 'reconnect');
      break;
    case 9: // Invalid session
      log('Discord invalidated the session.');
      sessionId = null;
      setTimeout(() => void sendIdentify(), 1000 + Math.floor(Math.random() * 2000));
      break;
    case 0:
      handleDispatch(payload);
      break;
    default:
      break;
  }
}

function scheduleReconnect() {
  if (stopping) return;
  reconnectAttempts += 1;
  const delay = Math.min(30_000, 1000 * 2 ** Math.min(reconnectAttempts, 5));
  log(`Reconnecting in ${Math.round(delay / 1000)}s…`);
  setTimeout(connect, delay);
}

function connect() {
  if (stopping) return;
  clearHeartbeat();
  const useResume = Boolean(sessionId && resumeGatewayUrl);
  const url = useResume ? resumeGatewayUrl : gatewayUrl;
  log(`Opening gateway connection${useResume ? ' (resume)' : ''}…`);
  socket = new WebSocket(url);
  socket.on('message', (raw) => handleMessage({ data: raw.toString() }));
  socket.on('close', (code, reason) => {
    clearHeartbeat();
    connectedAt = null;
    if (disconnectedSince === null) disconnectedSince = Date.now();
    const text = reason?.toString?.() ?? '';
    log(`Gateway closed (${code}${text ? `: ${text.slice(0, 120)}` : ''}).`);
    if (stopping) return;
    if (code === 4004) {
      lastError = 'Discord login failed (4004). Check DISCORD_BOT_TOKEN.';
      log(lastError);
      void postGuard({ type: 'gateway_error', message: lastError });
      process.exit(1);
    }
    if (code === 4003 || code === 4010 || code === 4011 || code === 4012 || code === 4013 || code === 4014) {
      sessionId = null;
      lastError = `Discord closed the gateway with code ${code}. Check bot intents and permissions.`;
      log(lastError);
      void postGuard({ type: 'gateway_error', message: lastError });
    }
    scheduleReconnect();
  });
  socket.on('error', (error) => {
    lastError = error instanceof Error ? error.message : String(error);
    log('Gateway error:', lastError);
    void postGuard({ type: 'gateway_error', message: lastError });
    try {
      socket?.close();
    } catch {
      // Ignore close errors.
    }
  });
}

async function checkGameUpdates() {
  if (gameUpdatesDisabled || gameUpdateRunning) return;
  gameUpdateRunning = true;
  try {
    const summary = await runGameUpdateCheck({
      token,
      logger: {
        log: (...args) => log('[updates]', ...args),
        warn: (...args) => log('[updates]', ...args),
        error: (...args) => log('[updates]', ...args),
      },
    });
    gameUpdatesState.lastCheckAt = new Date().toISOString();
    gameUpdatesState.lastPosted = summary.posted;
    gameUpdatesState.lastPlanned = summary.planned;
    gameUpdatesState.lastError = null;
    gameUpdatesState.lastWarnings = summary.warnings.slice(0, 5);
    if (summary.warnings.length > 0) {
      log(
        `[updates] Check finished with ${summary.warnings.length} warning(s): ${summary.warnings
          .slice(0, 3)
          .join(' | ')}`,
      );
    } else if (summary.posted > 0) {
      log(`[updates] Check finished: ${summary.posted} new post(s).`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    gameUpdatesState.lastCheckAt = new Date().toISOString();
    gameUpdatesState.lastError = message;
    log('[updates] Game update check failed:', message);
  } finally {
    gameUpdateRunning = false;
  }
}

function startGameUpdates() {
  if (gameUpdatesDisabled || gameUpdateStarted) return;
  gameUpdateStarted = true;
  log(
    `Game update watcher starts in 15s and checks every ${Math.round(gameUpdatesIntervalMs / 60_000)} min.`,
  );
  gameUpdateTimer = setTimeout(async function tick() {
    await checkGameUpdates();
    if (stopping) return;
    gameUpdateTimer = setTimeout(tick, gameUpdatesIntervalMs);
  }, 15_000);
}

async function checkGiveaways() {
  if (giveawayRunning) return;
  giveawayRunning = true;
  try {
    const response = await fetch(`${guardUrl}/api/guard/giveaways/draw`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${guardToken}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(25_000),
    });
    giveawayState.lastCheckAt = new Date().toISOString();
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      giveawayState.lastError = `HTTP ${response.status}: ${text.slice(0, 160)}`;
      return;
    }
    const data = await response.json().catch(() => ({}));
    giveawayState.lastError = null;
    const drawn = Array.isArray(data?.drawn) ? data.drawn : [];
    if (drawn.length > 0) {
      giveawayState.lastDrawn = drawn.map((item) => ({ id: item.id, title: item.title, winners: item.winners?.length ?? 0 }));
      for (const item of drawn) {
        log(`[giveaways] Ended #${item.id} "${item.title}" with ${item.winners?.length ?? 0} winner(s).`);
      }
    }
    if (Array.isArray(data?.warnings) && data.warnings.length > 0) {
      giveawayState.lastError = data.warnings.slice(0, 2).join(' | ');
    }
  } catch (error) {
    giveawayState.lastCheckAt = new Date().toISOString();
    giveawayState.lastError = error instanceof Error ? error.message : String(error);
  } finally {
    giveawayRunning = false;
  }
}

function startGiveaways() {
  if (giveawayStarted) return;
  giveawayStarted = true;
  log('Giveaway auto-draw starts in 20s and checks every 5 min.');
  giveawayTimer = setTimeout(async function tick() {
    await checkGiveaways();
    if (stopping) return;
    giveawayTimer = setTimeout(tick, 5 * 60_000);
  }, 20_000);
}

async function checkMaintenance() {
  if (maintenanceRunning || stopping) return;
  maintenanceRunning = true;
  try {
    const response = await fetch(`${guardUrl}/api/internal/maintenance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${guardToken}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(25_000),
    });
    maintenanceState.lastCheckAt = new Date().toISOString();
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      maintenanceState.lastError = `HTTP ${response.status}: ${text.slice(0, 160)}`;
      return;
    }
    const data = await response.json().catch(() => ({}));
    const summary = data?.summary ?? data;
    maintenanceState.lastError = null;
    maintenanceState.lastResult = {
      reminders: summary?.reminders ?? 0,
      expired: summary?.expired ?? 0,
      winbacks: summary?.winbacks ?? 0,
      rolesRemoved: summary?.rolesRemoved ?? 0,
      raidRestored: Boolean(summary?.raidRestored),
    };
    if (
      maintenanceState.lastResult.reminders ||
      maintenanceState.lastResult.expired ||
      maintenanceState.lastResult.winbacks ||
      maintenanceState.lastResult.rolesRemoved ||
      maintenanceState.lastResult.raidRestored
    ) {
      log(`[maintenance] ${JSON.stringify(maintenanceState.lastResult)}`);
    }
  } catch (error) {
    maintenanceState.lastCheckAt = new Date().toISOString();
    maintenanceState.lastError = error instanceof Error ? error.message : String(error);
  } finally {
    maintenanceRunning = false;
  }
}

function startMaintenance() {
  if (maintenanceStarted) return;
  maintenanceStarted = true;
  log('Store maintenance starts in 45s and runs every 60 min.');
  maintenanceTimer = setTimeout(async function tick() {
    await checkMaintenance();
    if (stopping) return;
    maintenanceTimer = setTimeout(tick, MAINTENANCE_INTERVAL_MS);
  }, 45_000);
}

// The site uses heartbeat freshness (90s) to show "Live guard online".
setInterval(() => {
  if (socket && socket.readyState === WebSocket.OPEN && botUser) void sendHeartbeat();
}, 30_000);

process.on('SIGINT', () => {
  stopping = true;
  if (gameUpdateTimer) clearTimeout(gameUpdateTimer);
  if (giveawayTimer) clearTimeout(giveawayTimer);
  if (maintenanceTimer) clearTimeout(maintenanceTimer);
  clearHeartbeat();
  try {
    socket?.close(1000, 'shutdown');
  } catch {
    // Ignore.
  }
  process.exit(0);
});
process.on('SIGTERM', () => {
  stopping = true;
  if (gameUpdateTimer) clearTimeout(gameUpdateTimer);
  if (giveawayTimer) clearTimeout(giveawayTimer);
  if (maintenanceTimer) clearTimeout(maintenanceTimer);
  clearHeartbeat();
  try {
    socket?.close(1000, 'shutdown');
  } catch {
    // Ignore.
  }
  process.exit(0);
});

function startKeepAwake() {
  const selfUrl = (process.env.RENDER_EXTERNAL_URL?.trim() || '').replace(/\/+$/, '');
  if (!selfUrl) return;
  let pinging = false;
  const ping = async () => {
    if (pinging || stopping) return;
    pinging = true;
    try {
      const response = await fetch(`${selfUrl}/health`, {
        headers: { 'User-Agent': 'ExtendedGuardKeepAwake/1.0' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) log(`Keep-awake ping returned HTTP ${response.status}.`);
    } catch (error) {
      log('Keep-awake ping failed:', error instanceof Error ? error.message : String(error));
    } finally {
      pinging = false;
    }
  };
  log('Keep-awake self-ping enabled every 5 min.');
  setTimeout(ping, 60_000);
  setInterval(ping, 5 * 60_000);
}

function startHealthServer() {
  if (!port) return;
  const server = http.createServer((request, response) => {
    const path = String(request.url || '/').split('?')[0];
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end();
      return;
    }
    if (path !== '/' && path !== '/health') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    const online = Boolean(socket && socket.readyState === WebSocket.OPEN && botUser);
    const offlineForMs = online ? 0 : Date.now() - (disconnectedSince ?? healthStartedAt);
    const healthy = online || offlineForMs < HEALTH_GRACE_MS;
    const body = JSON.stringify({
      ok: healthy,
      service: 'extended-guard',
      online,
      starting: !online && healthy,
      offlineForSeconds: online ? 0 : Math.round(offlineForMs / 1000),
      bot: botUser ? { id: botUser.id, username: botUser.username } : null,
      intents,
      connectedAt,
      lastHeartbeatAt,
      lastError: lastError || null,
      uptimeSeconds: Math.round(process.uptime()),
      gameUpdates: gameUpdatesState,
      giveaways: giveawayState,
      maintenance: maintenanceState,
    });
    response.writeHead(healthy ? 200 : 503, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  });
  server.listen(port, '0.0.0.0', () => log(`Health endpoint ready on port ${port}.`));
  server.on('error', (error) => {
    log('Health server error:', error instanceof Error ? error.message : String(error));
  });
}

log(`Starting Extended guard for ${guardUrl} (intents ${intents}).`);
startHealthServer();
startKeepAwake();
connect();
