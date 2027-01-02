import { getOrderByLicenseKey, randomToken, truncateText } from './db';
import { processLoaderAlert, recordLoaderHeartbeat } from './store';
import type { Env, OrderRow, OrderWithProduct } from './types';

// License key system: one key per paid order, locked to one device on first login.
// Sessions are short-lived bearer tokens stored only as SHA-256 hashes.

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FAILURES = 12;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const LOCK_MS = 10 * 60 * 1000;
const KEY_RE = /^[A-Z0-9][A-Z0-9-]{7,47}$/;
const HWID_RE = /^[A-Za-z0-9._:-]{6,128}$/;
const PRODUCT_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

export type LicenseState = 'active' | 'unused' | 'expired' | 'revoked';

export interface LicenseResult {
  status: number;
  body: Record<string, unknown>;
}

interface LicenseSessionRow {
  id: number;
  session_hash: string;
  license_key: string;
  hwid: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked: number;
}

interface AttemptRow {
  ip: string;
  failures: number;
  first_at: string;
  locked_until: string | null;
}

export function normalizeLicenseKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function normalizeHwid(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

export function normalizeProduct(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

const GAME_SLUGS = new Set(['fortnite-external', 'rust-external', 'minecraft-external', 'roblox-loader']);

// The All-Access Pass (bundle) key works for any of the four game loaders.
function productAllowed(order: Pick<OrderWithProduct, 'product_slug' | 'product_bundle'>, productSlug: string): boolean {
  if (order.product_slug === productSlug) return true;
  return Boolean(order.product_bundle) || order.product_slug === 'all-access-pass' ? GAME_SLUGS.has(productSlug) : false;
}

function licenseState(
  order: Pick<OrderRow, 'license_status' | 'license_expires_at' | 'license_activated_at'>,
  nowMs = Date.now(),
): LicenseState {
  if (order.license_status === 'revoked') return 'revoked';
  if (order.license_expires_at) {
    const expires = Date.parse(order.license_expires_at);
    if (Number.isFinite(expires) && expires <= nowMs) return 'expired';
  }
  if (!order.license_activated_at) return 'unused';
  return 'active';
}

function licenseDaysLeft(expiresAt: string | null, nowMs = Date.now()): number | null {
  if (!expiresAt) return null;
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return null;
  return Math.max(0, Math.ceil((expires - nowMs) / 86_400_000));
}

function splitTier(order: Pick<OrderRow, 'product_name' | 'tier_label'>): { product: string; plan: string } {
  const parts = (order.tier_label ?? '')
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { product: order.product_name.trim(), plan: 'License' };
  }
  if (parts.length === 1) {
    return { product: order.product_name.trim(), plan: parts[0] };
  }
  const plan = parts[parts.length - 1];
  const tier = parts.slice(0, -1).join(' · ');
  return { product: `${order.product_name} ${tier}`.trim(), plan };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function failBody(code: string, message: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { success: false, code, message, ...extra };
}

async function isRateLocked(db: D1Database, ip: string, now: number): Promise<boolean> {
  const row = await db.prepare('SELECT * FROM license_attempts WHERE ip = ?').bind(ip).first<AttemptRow>();
  if (!row) return false;
  if (row.locked_until && Date.parse(row.locked_until) > now) return true;
  if (row.locked_until) {
    await db.prepare('DELETE FROM license_attempts WHERE ip = ?').bind(ip).run();
    return false;
  }
  if (now - Date.parse(row.first_at) > FAILURE_WINDOW_MS) {
    await db.prepare('DELETE FROM license_attempts WHERE ip = ?').bind(ip).run();
  }
  return false;
}

async function recordFailure(db: D1Database, ip: string, now: number): Promise<void> {
  const row = await db.prepare('SELECT * FROM license_attempts WHERE ip = ?').bind(ip).first<AttemptRow>();
  const fresh = Boolean(row && now - Date.parse(row.first_at) < FAILURE_WINDOW_MS && !row.locked_until);
  const failures = (fresh ? Number(row!.failures) : 0) + 1;
  const firstAt = fresh ? row!.first_at : new Date(now).toISOString();
  const lockedUntil = failures >= MAX_FAILURES ? new Date(now + LOCK_MS).toISOString() : null;
  await db
    .prepare(
      `INSERT INTO license_attempts (ip, failures, first_at, locked_until)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         failures = excluded.failures,
         first_at = excluded.first_at,
         locked_until = excluded.locked_until`,
    )
    .bind(ip, failures, firstAt, lockedUntil)
    .run();
}

async function clearFailures(db: D1Database, ip: string): Promise<void> {
  await db.prepare('DELETE FROM license_attempts WHERE ip = ?').bind(ip).run();
}

async function revokeSessionsForKey(db: D1Database, key: string): Promise<void> {
  await db.prepare('UPDATE license_sessions SET revoked = 1 WHERE license_key = ? AND revoked = 0').bind(key).run();
}

async function cleanupSessions(db: D1Database, now: number): Promise<void> {
  await db
    .prepare('DELETE FROM license_sessions WHERE expires_at < ?')
    .bind(new Date(now - SESSION_TTL_MS).toISOString())
    .run();
}

const RATE_LIMITED: LicenseResult = {
  status: 429,
  body: failBody('rate_limited', 'Too many failed attempts. Try again in 10 minutes.'),
};

export async function licenseLogin(
  env: { DB: D1Database },
  input: { key?: unknown; hwid?: unknown; product?: unknown },
  ip: string,
): Promise<LicenseResult> {
  const db = env.DB;
  const now = Date.now();
  const key = normalizeLicenseKey(input.key);
  const hwid = normalizeHwid(input.hwid);
  const productSlug = normalizeProduct(input.product);

  // Rate limiting only throttles bad attempts. A real buyer's valid key is never
  // blocked behind a shared proxy IP bucket (store traffic arrives via Netlify).
  if (!KEY_RE.test(key)) {
    if (await isRateLocked(db, ip, now)) return RATE_LIMITED;
    await recordFailure(db, ip, now);
    return { status: 401, body: failBody('invalid_key', 'Invalid license key.') };
  }
  if (!HWID_RE.test(hwid)) {
    return {
      status: 400,
      body: failBody('hwid_required', 'Missing or invalid device ID (hwid). Send 6-128 letters, numbers, dashes, dots, underscores or colons.'),
    };
  }

  const order = await getOrderByLicenseKey(db, key);
  if (!order || order.status !== 'paid' || !order.license_key) {
    if (await isRateLocked(db, ip, now)) return RATE_LIMITED;
    await recordFailure(db, ip, now);
    return { status: 401, body: failBody('invalid_key', 'Invalid license key.') };
  }

  if (!PRODUCT_RE.test(productSlug)) {
    return {
      status: 400,
      body: failBody('product_required', 'Missing or invalid product. Send the product slug from the key (for example fortnite-external).'),
    };
  }
  if (!order.product_slug || !productAllowed(order, productSlug)) {
    return {
      status: 403,
      body: failBody('product_mismatch', 'This license key is for a different product.'),
    };
  }

  const state = licenseState(order, now);
  if (state === 'revoked') {
    return { status: 403, body: failBody('revoked', 'This license key was revoked.') };
  }
  if (state === 'expired') {
    return { status: 403, body: failBody('expired', 'This license key has expired.') };
  }
  if (order.license_hwid && order.license_hwid !== hwid) {
    return {
      status: 409,
      body: failBody('device_locked', 'This key is locked to another device. Ask staff to reset your device.'),
    };
  }

  const nowIso = new Date(now).toISOString();
  let activatedAt = order.license_activated_at;
  if (!order.license_hwid) {
    const bound = await db
      .prepare(
        `UPDATE orders
         SET license_hwid = ?, license_activated_at = COALESCE(license_activated_at, ?)
         WHERE id = ? AND (license_hwid IS NULL OR license_hwid = ?)`,
      )
      .bind(hwid, nowIso, order.id, hwid)
      .run();
    if (Number(bound.meta.changes ?? 0) === 0) {
      const fresh = await getOrderByLicenseKey(db, key);
      if (!fresh || fresh.license_hwid !== hwid) {
        return {
          status: 409,
          body: failBody('device_locked', 'This key is locked to another device. Ask staff to reset your device.'),
        };
      }
    }
    activatedAt = activatedAt ?? nowIso;
  }

  await clearFailures(db, ip);
  const sessionToken = randomToken(32);
  const sessionExpiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  await db
    .prepare(
      `INSERT INTO license_sessions
        (session_hash, license_key, hwid, created_at, last_seen_at, expires_at, revoked)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    .bind(await sha256Hex(sessionToken), key, hwid, nowIso, nowIso, sessionExpiresAt)
    .run();
  await db.prepare('UPDATE orders SET license_last_seen_at = ? WHERE id = ?').bind(nowIso, order.id).run();
  await cleanupSessions(db, now);

  const { product, plan } = splitTier(order);
  return {
    status: 200,
    body: {
      success: true,
      message: 'License valid.',
      sessionToken,
      sessionExpiresAt,
      licenseKey: key,
      product,
      productSlug,
      plan,
      status: 'active',
      expiresAt: order.license_expires_at,
      daysLeft: licenseDaysLeft(order.license_expires_at, now),
      hwid,
      activatedAt,
    },
  };
}

function checkFail(status: number, code: string, message: string): LicenseResult {
  return { status, body: failBody(code, message, { valid: false }) };
}

export async function licenseCheck(
  env: { DB: D1Database },
  input: { sessionToken?: unknown; hwid?: unknown },
): Promise<LicenseResult> {
  const db = env.DB;
  const token = typeof input.sessionToken === 'string' ? input.sessionToken.trim() : '';
  if (!token) return checkFail(400, 'session_required', 'Missing session token.');

  const session = await db
    .prepare('SELECT * FROM license_sessions WHERE session_hash = ?')
    .bind(await sha256Hex(token))
    .first<LicenseSessionRow>();
  if (!session) return checkFail(401, 'invalid_session', 'Session ended. Log in again.');
  if (session.revoked) {
    const revokedOrder = await getOrderByLicenseKey(db, session.license_key);
    if (revokedOrder?.license_key) {
      const state = licenseState(revokedOrder, Date.now());
      if (state === 'revoked') return checkFail(403, 'revoked', 'This license key was revoked.');
      if (state === 'expired') return checkFail(403, 'expired', 'This license key has expired.');
    }
    return checkFail(401, 'invalid_session', 'Session ended. Log in again.');
  }

  const now = Date.now();
  if (Date.parse(session.expires_at) <= now) {
    await db.prepare('UPDATE license_sessions SET revoked = 1 WHERE id = ?').bind(session.id).run();
    return checkFail(401, 'session_expired', 'Session expired. Log in again.');
  }

  const hwid = input.hwid === undefined ? session.hwid : normalizeHwid(input.hwid);
  if (hwid !== session.hwid) return checkFail(409, 'device_mismatch', 'Device does not match this session.');

  const order = await getOrderByLicenseKey(db, session.license_key);
  if (!order || order.status !== 'paid' || !order.license_key) {
    return checkFail(401, 'invalid_key', 'License is not active.');
  }

  const state = licenseState(order, now);
  if (state === 'revoked') {
    await revokeSessionsForKey(db, order.license_key);
    return checkFail(403, 'revoked', 'This license key was revoked.');
  }
  if (state === 'expired') {
    await revokeSessionsForKey(db, order.license_key);
    return checkFail(403, 'expired', 'This license key has expired.');
  }
  if (order.license_hwid !== session.hwid) {
    return checkFail(409, 'device_mismatch', 'Device does not match this key.');
  }

  const nowIso = new Date(now).toISOString();
  // Sliding session: a loader that keeps checking stays logged in past 24 hours.
  const sessionExpiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  await db.batch([
    db
      .prepare('UPDATE license_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?')
      .bind(nowIso, sessionExpiresAt, session.id),
    db.prepare('UPDATE orders SET license_last_seen_at = ? WHERE id = ?').bind(nowIso, order.id),
  ]);

  const { product, plan } = splitTier(order);
  return {
    status: 200,
    body: {
      success: true,
      valid: true,
      message: 'License valid.',
      sessionExpiresAt,
      product,
      productSlug: order.product_slug,
      plan,
      status: 'active',
      expiresAt: order.license_expires_at,
      daysLeft: licenseDaysLeft(order.license_expires_at, now),
      hwid: session.hwid,
    },
  };
}

const HEARTBEAT_STATES = new Set(['ok', 'error', 'inject_failed', 'game_crashed']);

// Loader heartbeat: records that a valid key started or failed, shows online
// loaders on the store, and alerts staff when many loaders report errors.
export async function licenseHeartbeat(
  env: Env,
  input: {
    key?: unknown;
    hwid?: unknown;
    product?: unknown;
    version?: unknown;
    state?: unknown;
    errorCode?: unknown;
    message?: unknown;
  },
): Promise<LicenseResult> {
  const db = env.DB;
  const now = Date.now();
  const key = normalizeLicenseKey(input.key);
  const hwid = normalizeHwid(input.hwid);
  const productSlug = normalizeProduct(input.product);
  if (!KEY_RE.test(key)) return { status: 401, body: failBody('invalid_key', 'Invalid license key.') };
  if (!HWID_RE.test(hwid)) {
    return { status: 400, body: failBody('hwid_required', 'Missing or invalid device ID (hwid).') };
  }
  if (!PRODUCT_RE.test(productSlug)) {
    return { status: 400, body: failBody('product_required', 'Missing or invalid product.') };
  }
  const order = await getOrderByLicenseKey(db, key);
  if (!order || order.status !== 'paid' || !order.license_key) {
    return { status: 401, body: failBody('invalid_key', 'Invalid license key.') };
  }
  if (!productAllowed(order, productSlug)) {
    return { status: 403, body: failBody('product_mismatch', 'This license key is for a different product.') };
  }
  const state = licenseState(order, now);
  if (state === 'revoked') return { status: 403, body: failBody('revoked', 'This license key was revoked.') };
  if (state === 'expired') return { status: 403, body: failBody('expired', 'This license key has expired.') };
  if (!order.license_hwid) {
    return { status: 409, body: failBody('login_required', 'Log in once before sending a heartbeat.') };
  }
  if (order.license_hwid !== hwid) {
    return { status: 409, body: failBody('device_locked', 'This key is locked to another device.') };
  }
  const rawState = typeof input.state === 'string' ? input.state.trim().toLowerCase() : 'ok';
  const beatState = HEARTBEAT_STATES.has(rawState) ? rawState : 'error';
  await recordLoaderHeartbeat(db, {
    licenseKey: key,
    productSlug,
    hwid,
    version: typeof input.version === 'string' ? input.version.trim() : null,
    state: beatState,
    errorCode: typeof input.errorCode === 'string' ? input.errorCode.trim() : null,
    message: typeof input.message === 'string' ? input.message.trim() : null,
  });
  if (beatState !== 'ok') {
    await processLoaderAlert(env, productSlug).catch((error) =>
      console.error('Loader alert failed:', error instanceof Error ? error.message : 'unknown error'),
    );
  }
  return { status: 200, body: { success: true, ok: true } };
}

export async function licenseLogout(
  env: { DB: D1Database },
  input: { sessionToken?: unknown },
): Promise<LicenseResult> {
  const token = typeof input.sessionToken === 'string' ? input.sessionToken.trim() : '';
  if (!token) return { status: 400, body: failBody('session_required', 'Missing session token.') };
  await env.DB.prepare('UPDATE license_sessions SET revoked = 1 WHERE session_hash = ?')
    .bind(await sha256Hex(token))
    .run();
  return { status: 200, body: { success: true, message: 'Session closed.' } };
}

export type LicenseAdminAction = 'revoke' | 'restore' | 'reset-hwid';

export type LicenseAdminResult =
  | { ok: true; message: string; order: OrderWithProduct }
  | { ok: false; status: number; error: string };

export async function applyLicenseAdminAction(
  db: D1Database,
  rawKey: string,
  action: LicenseAdminAction,
): Promise<LicenseAdminResult> {
  const key = normalizeLicenseKey(rawKey);
  const order = await getOrderByLicenseKey(db, key);
  if (!order || !order.license_key || order.status !== 'paid') {
    return { ok: false, status: 404, error: 'License key not found on a paid order.' };
  }

  if (action === 'revoke') {
    await db.batch([
      db.prepare(`UPDATE orders SET license_status = 'revoked' WHERE id = ?`).bind(order.id),
      db.prepare('UPDATE license_sessions SET revoked = 1 WHERE license_key = ? AND revoked = 0').bind(key),
    ]);
  } else if (action === 'restore') {
    await db.prepare(`UPDATE orders SET license_status = 'active' WHERE id = ?`).bind(order.id).run();
  } else if (action === 'reset-hwid') {
    await db.batch([
      db
        .prepare(
          `UPDATE orders
           SET license_hwid = NULL, license_activated_at = NULL, license_last_seen_at = NULL
           WHERE id = ?`,
        )
        .bind(order.id),
      db.prepare('UPDATE license_sessions SET revoked = 1 WHERE license_key = ? AND revoked = 0').bind(key),
    ]);
  } else {
    return { ok: false, status: 400, error: 'Choose a valid license action.' };
  }

  const updated = await getOrderByLicenseKey(db, key);
  if (!updated) return { ok: false, status: 404, error: 'License key not found on a paid order.' };
  const messages: Record<LicenseAdminAction, string> = {
    revoke: 'License revoked. The loader can no longer log in with this key.',
    restore: 'License restored. Active devices can log in again.',
    'reset-hwid': 'Device reset. The key can bind to a new PC on the next login.',
  };
  return { ok: true, message: truncateText(messages[action], 200), order: updated };
}
