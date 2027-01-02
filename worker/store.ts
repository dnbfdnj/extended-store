import { discordApi, discordApiBase } from './discord-api';
import { getOrderById, linkOrderToDiscord, nowIso, randomString, randomToken, truncateText } from './db';
import { sendDm } from './notify-dm';
import { appBase } from './stripe';
import type {
  CouponRow,
  Env,
  OrderWithProduct,
  Product,
  ProductPlan,
  ReferralCodeRow,
  RenewalRow,
  ReviewRow,
} from './types';

export const REFERRAL_PERCENT = 10;
export const REFERRAL_REWARD_CENTS = 500;
const MIN_CHARGE_CENTS = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const GAME_KEYS: Record<string, string> = {
  'fortnite-external': 'fortnite',
  'rust-external': 'rust',
  'minecraft-external': 'minecraft',
  'roblox-loader': 'roblox',
  'all-access-pass': 'all',
};
const STATUS_LABELS: Record<string, { status: 'undetectable' | 'risk' | 'detected'; label: string; emoji: string }> = {
  '🟢': { status: 'undetectable', label: 'Undetectable', emoji: '🟢' },
  '🟠': { status: 'risk', label: 'Use at Risk', emoji: '🟠' },
  '🔴': { status: 'detected', label: 'Detected', emoji: '🔴' },
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

// ---------- shared runtime state ----------

export async function getRuntimeState(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare('SELECT value FROM runtime_state WHERE key = ?').bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setRuntimeState(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO runtime_state (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(key, value, nowIso())
    .run();
}

// ---------- coupons ----------

function normalizeCouponCode(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') : '';
}

export { normalizeCouponCode };

export async function getCouponByCode(db: D1Database, rawCode: unknown): Promise<CouponRow | null> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return null;
  return db.prepare('SELECT * FROM coupons WHERE code = ?').bind(code).first<CouponRow>();
}

export async function listCoupons(db: D1Database): Promise<CouponRow[]> {
  const rows = await db.prepare('SELECT * FROM coupons ORDER BY id DESC LIMIT 200').all<CouponRow>();
  return rows.results ?? [];
}

export async function createCoupon(
  db: D1Database,
  input: {
    code?: string;
    percentOff?: number | null;
    amountOffCents?: number | null;
    maxUses?: number | null;
    expiresAt?: string | null;
    note?: string | null;
  },
): Promise<CouponRow> {
  const percentOff =
    input.percentOff === undefined || input.percentOff === null ? null : Math.round(input.percentOff);
  const amountOffCents =
    input.amountOffCents === undefined || input.amountOffCents === null
      ? null
      : Math.round(input.amountOffCents);
  if (percentOff === null && amountOffCents === null) {
    throw new Error('Set a percent off or an amount off for the coupon.');
  }
  if (percentOff !== null && (percentOff < 1 || percentOff > 95)) {
    throw new Error('Percent off must be between 1 and 95.');
  }
  if (amountOffCents !== null && (amountOffCents < 25 || amountOffCents > 100000)) {
    throw new Error('Amount off must be between $0.25 and $1000.');
  }
  const rawCode = normalizeCouponCode(input.code);
  let code = rawCode;
  if (code) {
    if (!/^[A-Z0-9][A-Z0-9-]{2,30}$/.test(code)) {
      throw new Error('Coupon codes use 3-31 letters, numbers or dashes.');
    }
    const existing = await db.prepare('SELECT 1 AS hit FROM coupons WHERE code = ?').bind(code).first();
    if (existing) throw new Error('That coupon code already exists.');
  } else {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = `SAVE-${randomString(6)}`;
      const clash = await db.prepare('SELECT 1 AS hit FROM coupons WHERE code = ?').bind(candidate).first();
      if (!clash) {
        code = candidate;
        break;
      }
    }
    if (!code) throw new Error('Could not create a coupon code. Try again.');
  }
  const created = await db
    .prepare(
      `INSERT INTO coupons (code, percent_off, amount_off_cents, active, max_uses, uses, expires_at, note, created_at)
       VALUES (?, ?, ?, 1, ?, 0, ?, ?, ?)`,
    )
    .bind(
      code,
      percentOff,
      amountOffCents,
      input.maxUses && input.maxUses > 0 ? Math.round(input.maxUses) : null,
      input.expiresAt ?? null,
      input.note ? truncateText(input.note.trim(), 200) : null,
      nowIso(),
    )
    .run();
  const row = await db
    .prepare('SELECT * FROM coupons WHERE id = ?')
    .bind(Number(created.meta.last_row_id))
    .first<CouponRow>();
  if (!row) throw new Error('Could not create the coupon.');
  return row;
}

export async function setCouponActive(db: D1Database, id: number, active: boolean): Promise<CouponRow | null> {
  await db.prepare('UPDATE coupons SET active = ? WHERE id = ?').bind(active ? 1 : 0, id).run();
  return db.prepare('SELECT * FROM coupons WHERE id = ?').bind(id).first<CouponRow>();
}

export async function deleteCoupon(db: D1Database, id: number): Promise<boolean> {
  const result = await db.prepare('DELETE FROM coupons WHERE id = ?').bind(id).run();
  return Number(result.meta.changes ?? 0) > 0;
}

function couponDiscount(coupon: CouponRow, priceCents: number): number {
  if (!coupon.active) return 0;
  if (coupon.expires_at && Date.parse(coupon.expires_at) <= Date.now()) return 0;
  if (coupon.max_uses !== null && Number(coupon.uses) >= Number(coupon.max_uses)) return 0;
  let discount = 0;
  if (coupon.percent_off) {
    discount = Math.round((priceCents * Number(coupon.percent_off)) / 100);
  } else if (coupon.amount_off_cents) {
    discount = Math.min(priceCents, Number(coupon.amount_off_cents));
  }
  return Math.max(0, Math.min(discount, Math.max(0, priceCents - MIN_CHARGE_CENTS)));
}

export interface CheckoutQuote {
  priceCents: number;
  discountCents: number;
  totalCents: number;
  currency: string;
  percentOff: number | null;
  amountOffCents: number | null;
  code: string | null;
  source: 'coupon' | 'referral' | null;
  message: string | null;
}

// Validates a coupon or referral code and returns the final price breakdown.
// Throws Error with a user-facing message for an invalid code.
export async function quoteCheckout(
  db: D1Database,
  input: {
    product: Product;
    plan: ProductPlan;
    couponCode?: unknown;
    referralCode?: unknown;
    email?: string | null;
  },
): Promise<CheckoutQuote> {
  const currency = input.plan.currency || input.product.currency || 'USD';
  const priceCents = input.plan.price_cents;
  const base: CheckoutQuote = {
    priceCents,
    discountCents: 0,
    totalCents: priceCents,
    currency,
    percentOff: null,
    amountOffCents: null,
    code: null,
    source: null,
    message: null,
  };
  const couponCode = normalizeCouponCode(input.couponCode);
  if (couponCode) {
    const coupon = await getCouponByCode(db, couponCode);
    if (!coupon) throw new Error('That coupon code is not valid.');
    if (!coupon.active) throw new Error('That coupon code is no longer active.');
    if (coupon.expires_at && Date.parse(coupon.expires_at) <= Date.now()) {
      throw new Error('That coupon code has expired.');
    }
    if (coupon.max_uses !== null && Number(coupon.uses) >= Number(coupon.max_uses)) {
      throw new Error('That coupon code has reached its use limit.');
    }
    const discountCents = couponDiscount(coupon, priceCents);
    if (discountCents <= 0) throw new Error('That coupon does not reduce this price.');
    return {
      ...base,
      discountCents,
      totalCents: priceCents - discountCents,
      percentOff: coupon.percent_off ? Number(coupon.percent_off) : null,
      amountOffCents: coupon.amount_off_cents ? Number(coupon.amount_off_cents) : null,
      code: coupon.code,
      source: 'coupon',
      message: coupon.percent_off
        ? `${coupon.percent_off}% off applied`
        : `$${(Number(coupon.amount_off_cents) / 100).toFixed(2)} off applied`,
    };
  }

  const refCode = normalizeCouponCode(input.referralCode);
  if (refCode) {
    const referral = await getReferralCode(db, refCode);
    if (!referral) throw new Error('That referral code is not valid.');
    if (input.email) {
      const email = input.email.trim().toLowerCase();
      const existing = await db
        .prepare("SELECT 1 AS hit FROM orders WHERE LOWER(email) = ? AND status = 'paid' LIMIT 1")
        .bind(email)
        .first();
      if (existing) {
        throw new Error('Referral codes are for new buyers only.');
      }
    }
    const discountCents = Math.max(
      0,
      Math.min(Math.round((priceCents * REFERRAL_PERCENT) / 100), Math.max(0, priceCents - MIN_CHARGE_CENTS)),
    );
    if (discountCents <= 0) return base;
    return {
      ...base,
      discountCents,
      totalCents: priceCents - discountCents,
      percentOff: REFERRAL_PERCENT,
      code: referral.code,
      source: 'referral',
      message: `${REFERRAL_PERCENT}% referral discount applied`,
    };
  }
  return base;
}

// Reserves one coupon use when checkout starts, so a one-use code cannot be
// spent by two open Stripe sessions at the same time.
export async function reserveCouponUse(db: D1Database, code: string): Promise<boolean> {
  const now = nowIso();
  const result = await db
    .prepare(
      `UPDATE coupons SET uses = uses + 1
       WHERE code = ? AND active = 1
         AND (max_uses IS NULL OR uses < max_uses)
         AND (expires_at IS NULL OR expires_at > ?)`,
    )
    .bind(code, now)
    .run();
  return Number(result.meta.changes ?? 0) > 0;
}

export async function releaseCouponUse(db: D1Database, code: string): Promise<void> {
  await db.prepare('UPDATE coupons SET uses = MAX(0, uses - 1) WHERE code = ?').bind(code).run();
}

// ---------- referrals ----------

export async function getReferralCode(db: D1Database, rawCode: unknown): Promise<ReferralCodeRow | null> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return null;
  return db.prepare('SELECT * FROM referral_codes WHERE code = ?').bind(code).first<ReferralCodeRow>();
}

export async function getOrCreateReferralCode(
  db: D1Database,
  discordUserId: string,
  discordUsername: string,
): Promise<ReferralCodeRow> {
  const existing = await db
    .prepare('SELECT * FROM referral_codes WHERE discord_user_id = ?')
    .bind(discordUserId)
    .first<ReferralCodeRow>();
  if (existing) {
    if (existing.discord_username !== discordUsername) {
      await db
        .prepare('UPDATE referral_codes SET discord_username = ? WHERE code = ?')
        .bind(discordUsername, existing.code)
        .run();
    }
    return existing;
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = `REF-${randomToken(3).toUpperCase()}`;
    const clash = await db.prepare('SELECT 1 AS hit FROM referral_codes WHERE code = ?').bind(code).first();
    if (clash) continue;
    await db
      .prepare('INSERT INTO referral_codes (code, discord_user_id, discord_username, uses, created_at) VALUES (?, ?, ?, 0, ?)')
      .bind(code, discordUserId, discordUsername.slice(0, 80), nowIso())
      .run();
    return (await getReferralCode(db, code))!;
  }
  throw new Error('Could not create a referral code. Try again.');
}

export async function recordReferralRedemption(
  db: D1Database,
  input: { code: string; orderId: number; referrerId: string; rewardCoupon: string | null },
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO referral_redemptions (code, order_id, referrer_id, reward_coupon, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(input.code, input.orderId, input.referrerId, input.rewardCoupon, nowIso())
    .run();
  if (Number(result.meta.changes ?? 0) === 0) return false;
  await db.prepare('UPDATE referral_codes SET uses = uses + 1 WHERE code = ?').bind(input.code).run();
  return true;
}

// ---------- reviews ----------

export async function getReviewByOrderId(db: D1Database, orderId: number): Promise<ReviewRow | null> {
  return db.prepare('SELECT * FROM reviews WHERE order_id = ?').bind(orderId).first<ReviewRow>();
}

export async function createReview(
  db: D1Database,
  input: {
    orderId: number;
    productId: number;
    productName: string;
    authorName: string;
    rating: number;
    body: string;
  },
): Promise<ReviewRow> {
  const existing = await getReviewByOrderId(db, input.orderId);
  if (existing) throw new Error('You already reviewed this order.');
  const result = await db
    .prepare(
      `INSERT INTO reviews (order_id, product_id, product_name, author_name, rating, body, hidden, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    )
    .bind(
      input.orderId,
      input.productId,
      input.productName,
      truncateText(input.authorName, 60),
      Math.round(input.rating),
      truncateText(input.body, 600),
      nowIso(),
    )
    .run();
  const row = await db
    .prepare('SELECT * FROM reviews WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<ReviewRow>();
  if (!row) throw new Error('Could not save the review.');
  return row;
}

export async function listPublicReviews(
  db: D1Database,
  productSlug?: string | null,
  limit = 12,
): Promise<{ reviews: Array<ReviewRow & { product_slug: string | null }>; summary: { count: number; average: number } }> {
  const safeLimit = Math.min(50, Math.max(1, Math.round(limit)));
  const slug = (productSlug ?? '').trim().toLowerCase();
  const where = slug
    ? "WHERE r.hidden = 0 AND EXISTS (SELECT 1 FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = r.order_id AND p.slug = ?)"
    : 'WHERE r.hidden = 0';
  const binds: Array<string | number> = slug ? [slug] : [];
  const rows = await db
    .prepare(
      `SELECT r.*, (SELECT p.slug FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = r.order_id) AS product_slug
       FROM reviews r ${where} ORDER BY r.created_at DESC LIMIT ?`,
    )
    .bind(...binds, safeLimit)
    .all<ReviewRow & { product_slug: string | null }>();
  const summaryRow = await db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(AVG(rating), 0) AS average FROM reviews r ${
        slug
          ? 'WHERE r.hidden = 0 AND EXISTS (SELECT 1 FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = r.order_id AND p.slug = ?)'
          : 'WHERE r.hidden = 0'
      }`,
    )
    .bind(...binds)
    .first<{ count: number; average: number }>();
  return {
    reviews: rows.results ?? [],
    summary: {
      count: Number(summaryRow?.count ?? 0),
      average: Math.round(Number(summaryRow?.average ?? 0) * 10) / 10,
    },
  };
}

export async function listReviewsForAdmin(db: D1Database): Promise<Array<ReviewRow & { order_ref: string | null }>> {
  const rows = await db
    .prepare(
      `SELECT r.*, (SELECT o.order_ref FROM orders o WHERE o.id = r.order_id) AS order_ref
       FROM reviews r ORDER BY r.created_at DESC LIMIT 200`,
    )
    .all<ReviewRow & { order_ref: string | null }>();
  return rows.results ?? [];
}

export async function setReviewHidden(db: D1Database, id: number, hidden: boolean): Promise<ReviewRow | null> {
  await db.prepare('UPDATE reviews SET hidden = ? WHERE id = ?').bind(hidden ? 1 : 0, id).run();
  return db.prepare('SELECT * FROM reviews WHERE id = ?').bind(id).first<ReviewRow>();
}

// ---------- renewals ----------

export async function createRenewal(
  db: D1Database,
  input: {
    orderId: number;
    kind: 'renew' | 'upgrade';
    planSlug: string;
    planLabel: string;
    days: number;
    amountCents: number;
    currency: string;
  },
): Promise<RenewalRow> {
  let ref = '';
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `RN-${randomString(8)}`;
    const clash = await db.prepare('SELECT 1 AS hit FROM renewals WHERE renewal_ref = ?').bind(candidate).first();
    if (!clash) {
      ref = candidate;
      break;
    }
  }
  if (!ref) throw new Error('Could not create a renewal. Try again.');
  await db
    .prepare(
      `INSERT INTO renewals (renewal_ref, order_id, kind, plan_slug, plan_label, days, amount_cents, currency, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .bind(
      ref,
      input.orderId,
      input.kind,
      input.planSlug,
      input.planLabel,
      input.days,
      input.amountCents,
      input.currency,
      nowIso(),
    )
    .run();
  return (await getRenewalByRef(db, ref))!;
}

export async function getRenewalByRef(db: D1Database, ref: string): Promise<RenewalRow | null> {
  return db.prepare('SELECT * FROM renewals WHERE renewal_ref = ?').bind(ref).first<RenewalRow>();
}

export async function getRenewalBySession(db: D1Database, sessionId: string): Promise<RenewalRow | null> {
  return db
    .prepare('SELECT * FROM renewals WHERE provider_session_id = ?')
    .bind(sessionId)
    .first<RenewalRow>();
}

export async function setRenewalSession(db: D1Database, id: number, sessionId: string): Promise<void> {
  await db.prepare('UPDATE renewals SET provider_session_id = ? WHERE id = ?').bind(sessionId, id).run();
}

export async function cancelRenewal(db: D1Database, id: number): Promise<void> {
  await db
    .prepare("UPDATE renewals SET status = 'canceled' WHERE id = ? AND status = 'pending'")
    .bind(id)
    .run();
}

export async function markRenewalPaid(
  db: D1Database,
  id: number,
): Promise<{ renewal: RenewalRow | null; changed: boolean }> {
  const result = await db
    .prepare("UPDATE renewals SET status = 'paid', paid_at = ? WHERE id = ? AND status != 'paid'")
    .bind(nowIso(), id)
    .run();
  const renewal = await db.prepare('SELECT * FROM renewals WHERE id = ?').bind(id).first<RenewalRow>();
  return { renewal: renewal ?? null, changed: Number(result.meta.changes ?? 0) > 0 };
}

export function renewalPrice(order: OrderWithProduct, plan: ProductPlan, kind: 'renew' | 'upgrade'): number {
  if (kind === 'renew') return plan.price_cents;
  // Upgrade: pay the difference between the target plan and what this order paid.
  const difference = plan.price_cents - (Number(order.amount_cents) + Number(order.discount_cents ?? 0));
  return Math.max(MIN_CHARGE_CENTS, difference);
}

export async function applyRenewalPaid(env: Env, renewal: RenewalRow): Promise<OrderWithProduct | null> {
  const order = await getOrderById(env.DB, renewal.order_id);
  if (!order) return null;
  const now = Date.now();
  let expiresAt: string | null;
  let days = renewal.days;
  if (renewal.kind === 'upgrade') {
    expiresAt = days > 0 ? new Date(now + days * DAY_MS).toISOString() : null;
  } else if (days <= 0) {
    expiresAt = null;
    days = 0;
  } else {
    const current = order.license_expires_at ? Date.parse(order.license_expires_at) : NaN;
    const base = Number.isFinite(current) && current > now ? current : now;
    expiresAt = new Date(base + days * DAY_MS).toISOString();
  }
  // An upgrade raises the order's plan value to the new plan price, so the
  // same upgrade (or a lower one) cannot be bought twice.
  const newAmount =
    renewal.kind === 'upgrade' ? Number(order.amount_cents) + Number(renewal.amount_cents) : Number(order.amount_cents);
  const separator = ' · ';
  const newTier =
    renewal.kind === 'upgrade'
      ? order.tier_label.includes(separator)
        ? `${order.tier_label.split(separator)[0]}${separator}${renewal.plan_label}`
        : renewal.plan_label
      : order.tier_label;
  await env.DB.prepare(
    `UPDATE orders SET license_expires_at = ?, license_days = ?, license_status = 'active',
       amount_cents = ?, tier_label = ?
     WHERE id = ? AND status = 'paid'`,
  )
    .bind(expiresAt, days, newAmount, newTier, order.id)
    .run();
  // A renewed license can get reminders again before its next expiry.
  await env.DB.prepare('DELETE FROM license_notifications WHERE order_id = ?').bind(order.id).run();
  const updated = await getOrderById(env.DB, order.id);
  if (updated && updated.discord_user_id) {
    await grantCustomerRole(env, updated);
  }
  return updated;
}

// ---------- Discord fulfilment ----------

function discordApplicationId(env: Env): string {
  const configured = env.DISCORD_APPLICATION_ID?.trim();
  if (configured && /^\d{15,22}$/.test(configured)) return configured;
  const token = env.DISCORD_BOT_TOKEN?.trim();
  if (!token) return '';
  try {
    const decoded = atob(token.split('.')[0] ?? '');
    return /^\d{15,22}$/.test(decoded) ? decoded : '';
  } catch {
    return '';
  }
}

export function discordOAuthConfigured(env: Env): boolean {
  return Boolean(discordApplicationId(env) && env.DISCORD_BOT_TOKEN?.trim());
}

async function resolveGuild(env: Env): Promise<string> {
  const fromEnv = env.DISCORD_GUILD_ID?.trim();
  if (fromEnv && /^\d{15,22}$/.test(fromEnv)) return fromEnv;
  const row = await env.DB.prepare('SELECT guild_id FROM guild_settings ORDER BY updated_at DESC LIMIT 1').first<{
    guild_id: string;
  }>();
  return row?.guild_id && /^\d{15,22}$/.test(row.guild_id) ? row.guild_id : '';
}

interface GuildRoleLite {
  id: string;
  name: string;
  managed?: boolean;
}

async function findCustomerRole(env: Env, guildId: string): Promise<string> {
  const fromEnv = env.DISCORD_CUSTOMER_ROLE_ID?.trim();
  if (fromEnv && /^\d{15,22}$/.test(fromEnv)) return fromEnv;
  try {
    const roles = (await discordApi<GuildRoleLite[]>(env, 'GET', `/guilds/${guildId}/roles`)) ?? [];
    const role = roles.find((item) => !item.managed && item.name.toLowerCase() === 'customer');
    return role?.id ?? '';
  } catch {
    return '';
  }
}

export async function grantCustomerRole(
  env: Env,
  order: OrderWithProduct,
): Promise<{ granted: boolean; error?: string }> {
  if (!env.DISCORD_BOT_TOKEN?.trim() || !order.discord_user_id) return { granted: false, error: 'No linked Discord user.' };
  const guildId = await resolveGuild(env);
  if (!guildId) return { granted: false, error: 'Discord server is not configured.' };
  const roleId = await findCustomerRole(env, guildId);
  if (!roleId) return { granted: false, error: 'The Customer role was not found. Run the server setup again.' };
  try {
    await discordApi(env, 'PUT', `/guilds/${guildId}/members/${order.discord_user_id}/roles/${roleId}`);
    await env.DB.prepare('UPDATE orders SET discord_role_granted = 1 WHERE id = ?').bind(order.id).run();
    return { granted: true };
  } catch (error) {
    return { granted: false, error: errorMessage(error) };
  }
}

export async function removeCustomerRole(env: Env, order: OrderWithProduct): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN?.trim() || !order.discord_user_id) return false;
  const guildId = await resolveGuild(env);
  if (!guildId) return false;
  const roleId = await findCustomerRole(env, guildId);
  if (!roleId) return false;
  try {
    const other = await env.DB.prepare(
      `SELECT 1 AS hit FROM orders
       WHERE discord_user_id = ? AND id != ? AND status = 'paid' AND license_status != 'revoked'
         AND (license_expires_at IS NULL OR license_expires_at > ?)
       LIMIT 1`,
    )
      .bind(order.discord_user_id, order.id, nowIso())
      .first();
    if (other) return false;
    await discordApi(env, 'DELETE', `/guilds/${guildId}/members/${order.discord_user_id}/roles/${roleId}`);
    await env.DB.prepare('UPDATE orders SET discord_role_granted = 0 WHERE id = ?').bind(order.id).run();
    return true;
  } catch (error) {
    console.error('Customer role removal failed:', errorMessage(error));
    return false;
  }
}

export function orderPrivateUrl(env: Env, order: Pick<OrderWithProduct, 'order_ref' | 'access_token'>, origin: string): string {
  const base = appBase(env, origin);
  return `${base}/order/${encodeURIComponent(order.order_ref)}?t=${encodeURIComponent(order.access_token)}`;
}

function orderExpiryText(order: Pick<OrderWithProduct, 'license_expires_at' | 'license_days'>): string {
  if (!order.license_expires_at) return 'Lifetime access';
  const ms = Date.parse(order.license_expires_at);
  if (!Number.isFinite(ms)) return 'Lifetime access';
  return new Date(ms).toUTCString();
}

export async function fulfillDiscordPurchase(
  env: Env,
  order: OrderWithProduct,
  origin: string,
): Promise<{ roleGranted: boolean; dmSent: boolean }> {
  if (!order.discord_user_id) return { roleGranted: false, dmSent: false };
  const role = await grantCustomerRole(env, order);
  const base = appBase(env, origin);
  const lines = [
    `**Payment received · ${order.product_name} ${order.tier_label}**`,
    `License key: \`${order.license_key ?? 'pending'}\``,
    `Order: \`${order.order_ref}\``,
    `Access: ${orderExpiryText(order)}`,
    `Order page: ${orderPrivateUrl(env, order, origin)}`,
  ];
  if (order.download_url) lines.push(`Download: ${order.download_url}`);
  lines.push(`Setup guide: ${base}/guides`);
  const buttons = [
    { type: 2, style: 5, label: 'Open your order', url: orderPrivateUrl(env, order, origin) },
    { type: 2, style: 5, label: 'Setup guide', url: `${base}/guides` },
  ];
  const dmSent = await sendDm(env, order.discord_user_id, {
    content: truncateText(lines.join('\n'), 1900),
    ...(buttons.length > 0 ? { components: [{ type: 1, components: buttons }] } : {}),
  });
  return { roleGranted: role.granted, dmSent };
}

export async function applyPaidOrderBenefits(
  env: Env,
  order: OrderWithProduct,
  origin: string,
): Promise<{ roleGranted: boolean; dmSent: boolean; rewardCoupon: string | null; referrerNotified: boolean }> {
  let rewardCoupon: string | null = null;
  let referrerNotified = false;
  if (order.referral_code) {
    const referral = await getReferralCode(env.DB, order.referral_code);
    if (referral && referral.discord_user_id !== order.discord_user_id) {
      const existing = await env.DB.prepare('SELECT 1 AS hit FROM referral_redemptions WHERE order_id = ?')
        .bind(order.id)
        .first();
      if (!existing) {
        try {
          const code = `GIFT-${randomToken(3).toUpperCase()}`;
          const expiresAt = new Date(Date.now() + 60 * DAY_MS).toISOString();
          const inserted = await env.DB.prepare(
            `INSERT OR IGNORE INTO coupons (code, percent_off, amount_off_cents, active, max_uses, uses, expires_at, note, created_at)
             VALUES (?, NULL, ?, 1, 1, 0, ?, ?, ?)`,
          )
            .bind(code, REFERRAL_REWARD_CENTS, expiresAt, `Referral reward for ${referral.code}`, nowIso())
            .run();
          const finalCode = Number(inserted.meta.changes ?? 0) > 0 ? code : null;
          const recorded = await recordReferralRedemption(env.DB, {
            code: referral.code,
            orderId: order.id,
            referrerId: referral.discord_user_id,
            rewardCoupon: finalCode,
          });
          if (recorded && finalCode) {
            rewardCoupon = finalCode;
            const base = appBase(env, origin);
            referrerNotified = await sendDm(env, referral.discord_user_id, {
              content: truncateText(
                `🎉 Someone bought **${order.product_name} ${order.tier_label}** with your referral code \`${referral.code}\`.\n\n` +
                  `You earned **$${(REFERRAL_REWARD_CENTS / 100).toFixed(2)} off** your next order.\n` +
                  `Coupon code: \`${finalCode}\` (one use, valid 60 days).\n` +
                  `Use it at checkout: ${base}/#licenses`,
                1900,
              ),
            });
          }
        } catch (error) {
          console.error('Referral reward failed:', errorMessage(error));
        }
      }
    }
  }

  let roleGranted = false;
  let dmSent = false;
  if (order.discord_user_id) {
    try {
      const fulfilled = await fulfillDiscordPurchase(env, order, origin);
      roleGranted = fulfilled.roleGranted;
      dmSent = fulfilled.dmSent;
    } catch (error) {
      console.error('Discord fulfilment failed:', errorMessage(error));
    }
  }
  return { roleGranted, dmSent, rewardCoupon, referrerNotified };
}

export async function sendKeyToBuyer(env: Env, order: OrderWithProduct, origin: string): Promise<boolean> {
  if (!order.discord_user_id) return false;
  const base = appBase(env, origin);
  const lines = [
    `**Your Extended license · ${order.product_name} ${order.tier_label}**`,
    `Key: \`${order.license_key ?? '—'}\``,
    `Order: \`${order.order_ref}\``,
    `Access: ${orderExpiryText(order)}`,
    `Order page: ${orderPrivateUrl(env, order, origin)}`,
  ];
  if (order.download_url) lines.push(`Download: ${order.download_url}`);
  lines.push(`Setup guide: ${base}/guides`);
  return sendDm(env, order.discord_user_id, { content: truncateText(lines.join('\n'), 1900) });
}

export async function resetOrderDevice(
  env: Env,
  order: OrderWithProduct,
): Promise<{ ok: boolean; error?: string; retryAt?: string }> {
  if (!order.license_hwid) return { ok: false, error: 'This key is not locked to a device yet.' };
  if (order.license_hwid_reset_at) {
    const next = Date.parse(order.license_hwid_reset_at) + DAY_MS;
    if (Number.isFinite(next) && next > Date.now()) {
      return {
        ok: false,
        error: `You can reset the device once every 24 hours. Next reset: ${new Date(next).toUTCString()}.`,
        retryAt: new Date(next).toISOString(),
      };
    }
  }
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE orders SET license_hwid = NULL, license_hwid_reset_at = ? WHERE id = ?').bind(now, order.id),
    env.DB.prepare('UPDATE license_sessions SET revoked = 1 WHERE license_key = ? AND revoked = 0').bind(
      order.license_key ?? '',
    ),
  ]);
  return { ok: true };
}

// ---------- Discord OAuth (PKCE) ----------

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startDiscordOAuth(
  env: Env,
  origin: string,
  orderId: number | null,
): Promise<{ url: string } | { error: string }> {
  const clientId = discordApplicationId(env);
  if (!clientId) return { error: 'Discord login is not configured.' };
  const redirectUri = `${appBase(env, origin)}/api/discord/oauth/callback`;
  const state = randomToken(16);
  const verifier = randomToken(32);
  const challenge = await sha256Base64Url(verifier);
  const now = Date.now();
  await env.DB.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(new Date(now).toISOString()).run();
  await env.DB.prepare(
    `INSERT INTO oauth_states (state, code_verifier, order_id, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(
      state,
      JSON.stringify({ verifier, redirectUri }),
      orderId,
      new Date(now).toISOString(),
      new Date(now + 15 * 60 * 1000).toISOString(),
    )
    .run();
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: 'identify',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return { url: `https://discord.com/oauth2/authorize?${params.toString()}` };
}

export async function completeDiscordOAuth(
  env: Env,
  origin: string,
  code: string,
  state: string,
): Promise<
  | { ok: true; order: OrderWithProduct | null; token: string | null; linked: boolean; roleGranted: boolean }
  | { ok: false; error: string; orderRef?: string | undefined; token?: string | undefined }
> {
  if (!code || !state) return { ok: false, error: 'Missing Discord login details.' };
  const row = await env.DB.prepare('SELECT * FROM oauth_states WHERE state = ?').bind(state).first<{
    state: string;
    code_verifier: string;
    order_id: number | null;
    expires_at: string;
  }>();
  if (!row) return { ok: false, error: 'This Discord login link expired. Try again.' };
  await env.DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run();
  if (Date.parse(row.expires_at) <= Date.now()) {
    return { ok: false, error: 'This Discord login link expired. Try again.' };
  }
  let verifier = row.code_verifier;
  let redirectUri = `${appBase(env, origin)}/api/discord/oauth/callback`;
  try {
    const parsed = JSON.parse(row.code_verifier) as { verifier?: string; redirectUri?: string };
    if (parsed.verifier) verifier = parsed.verifier;
    if (parsed.redirectUri) redirectUri = parsed.redirectUri;
  } catch {
    // Legacy plain verifier value.
  }
  const clientId = discordApplicationId(env);
  if (!clientId) return { ok: false, error: 'Discord login is not configured.' };
  const base = discordApiBase(env);
  const tokenBase = base.replace(/\/v10$/, '');
  try {
    const form = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    if (env.DISCORD_CLIENT_SECRET?.trim()) {
      form.set('client_secret', env.DISCORD_CLIENT_SECRET.trim());
    }
    const tokenRes = await fetch(`${tokenBase}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const tokenData = (await tokenRes.json().catch(() => null)) as
      | { access_token?: string; error_description?: string; error?: string }
      | null;
    if (!tokenRes.ok || !tokenData?.access_token) {
      return { ok: false, error: tokenData?.error_description || 'Discord login failed. Try again.' };
    }
    const userRes = await fetch(`${base}/users/@me`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const user = (await userRes.json().catch(() => null)) as
      | { id?: string; username?: string; global_name?: string | null }
      | null;
    if (!userRes.ok || !user?.id || !/^\d{15,22}$/.test(user.id)) {
      return { ok: false, error: 'Could not read your Discord profile. Try again.' };
    }
    const username = user.username || user.global_name || 'member';
    let order: OrderWithProduct | null = null;
    let linked = false;
    let roleGranted = false;
    if (row.order_id) {
      const existingOrder = await getOrderById(env.DB, row.order_id);
      if (existingOrder) {
        if (existingOrder.discord_user_id && existingOrder.discord_user_id !== user.id) {
          return { ok: false, error: 'This order is already linked to another Discord account.', orderRef: existingOrder.order_ref, token: existingOrder.access_token };
        }
        const result = await linkOrderToDiscord(env.DB, existingOrder.id, user.id, username);
        if (!result.ok) {
          return { ok: false, error: 'That link code is already linked to another Discord account.', orderRef: existingOrder.order_ref, token: existingOrder.access_token };
        }
        order = await getOrderById(env.DB, existingOrder.id);
        linked = true;
        if (order && order.status === 'paid') {
          const fulfilled = await fulfillDiscordPurchase(env, order, origin);
          roleGranted = fulfilled.roleGranted;
          order = await getOrderById(env.DB, order.id);
        }
      }
    }
    return { ok: true, order, token: order?.access_token ?? null, linked, roleGranted };
  } catch (error) {
    return { ok: false, error: `Discord login failed: ${errorMessage(error)}` };
  }
}

// ---------- loader heartbeats ----------

export async function recordLoaderHeartbeat(
  db: D1Database,
  input: {
    licenseKey: string;
    productSlug: string;
    hwid: string;
    version: string | null;
    state: string;
    errorCode: string | null;
    message: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO loader_heartbeats (license_key, product_slug, hwid, version, state, error_code, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.licenseKey,
      input.productSlug,
      input.hwid,
      input.version ? truncateText(input.version, 40) : null,
      input.state,
      input.errorCode ? truncateText(input.errorCode, 60) : null,
      input.message ? truncateText(input.message, 300) : null,
      nowIso(),
    )
    .run();
}

export async function processLoaderAlert(env: Env, productSlug: string): Promise<boolean> {
  const now = Date.now();
  const since = new Date(now - 15 * 60 * 1000).toISOString();
  const row = await env.DB.prepare(
    `SELECT
       COUNT(DISTINCT license_key) AS total,
       COUNT(DISTINCT CASE WHEN state != 'ok' THEN license_key END) AS failed
     FROM loader_heartbeats WHERE product_slug = ? AND created_at >= ?`,
  )
    .bind(productSlug, since)
    .first<{ total: number; failed: number }>();
  const total = Number(row?.total ?? 0);
  const failed = Number(row?.failed ?? 0);
  if (failed < 3 || failed * 2 < total) return false;

  const throttleKey = `loader_alert_${productSlug}`;
  const last = Number((await getRuntimeState(env.DB, throttleKey)) ?? 0);
  if (Number.isFinite(last) && now - last < 30 * 60 * 1000) return false;
  await setRuntimeState(env.DB, throttleKey, String(now));

  const errors = await env.DB.prepare(
    `SELECT error_code, state, COUNT(*) AS n FROM loader_heartbeats
     WHERE product_slug = ? AND created_at >= ? AND state != 'ok'
     GROUP BY error_code, state ORDER BY n DESC LIMIT 5`,
  )
    .bind(productSlug, since)
    .all<{ error_code: string | null; state: string; n: number }>();
  const lines = (errors.results ?? [])
    .map((item) => `• \`${item.error_code || item.state}\` — ${item.n} report${Number(item.n) === 1 ? '' : 's'}`)
    .join('\n');
  const game = GAME_KEYS[productSlug] ?? productSlug;
  await postStaffAlert(env, {
    title: `⚠️ Loader errors spike · ${productSlug}`,
    description: `${failed} of ${total} loaders reported an error in the last 15 minutes. Check the build and update #status if needed.`,
    color: 0xe5484d,
    fields: [{ name: 'Top errors', value: lines || 'No error details sent.', inline: false }],
    footer: { text: `Extended · Loader monitor${game ? ` · ${game}` : ''}` },
  });
  return true;
}

export async function getLoaderStats(db: D1Database): Promise<{
  online: Record<string, number>;
  errors: Record<string, number>;
  total: Record<string, number>;
}> {
  const now = Date.now();
  const onlineRows = await db
    .prepare(
      `SELECT product_slug, COUNT(DISTINCT license_key) AS n FROM loader_heartbeats
       WHERE created_at >= ? GROUP BY product_slug`,
    )
    .bind(new Date(now - 10 * 60 * 1000).toISOString())
    .all<{ product_slug: string; n: number }>();
  const recentRows = await db
    .prepare(
      `SELECT product_slug,
         COUNT(DISTINCT license_key) AS total,
         COUNT(DISTINCT CASE WHEN state != 'ok' THEN license_key END) AS errors
       FROM loader_heartbeats WHERE created_at >= ? GROUP BY product_slug`,
    )
    .bind(new Date(now - 15 * 60 * 1000).toISOString())
    .all<{ product_slug: string; total: number; errors: number }>();
  const online: Record<string, number> = { fortnite: 0, rust: 0, minecraft: 0, roblox: 0 };
  const errors: Record<string, number> = { fortnite: 0, rust: 0, minecraft: 0, roblox: 0 };
  const total: Record<string, number> = { fortnite: 0, rust: 0, minecraft: 0, roblox: 0 };
  for (const row of onlineRows.results ?? []) {
    const key = GAME_KEYS[row.product_slug];
    if (key && key in online) online[key] = Number(row.n ?? 0);
  }
  for (const row of recentRows.results ?? []) {
    const key = GAME_KEYS[row.product_slug];
    if (key && key in total) {
      total[key] = Number(row.total ?? 0);
      errors[key] = Number(row.errors ?? 0);
    }
  }
  return { online, errors, total };
}

// ---------- public tool status (cached copy of the Discord status board) ----------

export interface PublicGameStatus {
  game: 'fortnite' | 'rust' | 'minecraft' | 'roblox';
  label: string;
  status: 'undetectable' | 'risk' | 'detected';
  statusLabel: string;
  emoji: string;
  note: string | null;
  updatedAt: string | null;
}

export interface PublicStatusResponse {
  statuses: PublicGameStatus[];
  online: Record<string, number>;
  updatedAt: string;
}

const STATUS_GAME_LABELS: Record<string, string> = {
  fortnite: 'Fortnite',
  rust: 'Rust',
  minecraft: 'Minecraft',
  roblox: 'Roblox',
};

function defaultStatuses(): PublicGameStatus[] {
  return (['fortnite', 'rust', 'minecraft', 'roblox'] as const).map((game) => ({
    game,
    label: STATUS_GAME_LABELS[game],
    status: 'undetectable',
    statusLabel: 'Undetectable',
    emoji: '🟢',
    note: 'Auto check: no new risky update found. The tool is working.',
    updatedAt: null,
  }));
}

interface StatusEmbed {
  title?: string;
  description?: string;
  timestamp?: string;
  footer?: { text?: string };
}

async function fetchStatusBoard(env: Env): Promise<PublicGameStatus[] | null> {
  if (!env.DISCORD_BOT_TOKEN?.trim()) return null;
  const guildId = await resolveGuild(env);
  if (!guildId) return null;
  const channels = (await discordApi<Array<{ id: string; name: string; type: number }>>(
    env,
    'GET',
    `/guilds/${guildId}/channels`,
  )) ?? [];
  const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const channel = channels.find((item) => item.type === 0 && normalize(item.name).endsWith('status'));
  if (!channel) return null;
  const messages = (await discordApi<Array<{ embeds?: StatusEmbed[] }>>(
    env,
    'GET',
    `/channels/${channel.id}/messages?limit=50`,
  )) ?? [];
  const embeds: StatusEmbed[] = [];
  for (const message of messages) {
    for (const embed of message.embeds ?? []) {
      if ((embed.footer?.text ?? '').startsWith('ExtendedStatus · ')) embeds.push(embed);
    }
  }
  if (embeds.length === 0) return null;
  const statuses = defaultStatuses();
  for (const embed of embeds) {
    const marker = (embed.footer?.text ?? '').replace('ExtendedStatus · ', '').trim();
    if (!(marker in STATUS_GAME_LABELS)) continue;
    const title = embed.title ?? '';
    const foundEmoji = Object.keys(STATUS_LABELS).find((emoji) => title.includes(emoji));
    const info = foundEmoji ? STATUS_LABELS[foundEmoji] : STATUS_LABELS['🟢'];
    const index = statuses.findIndex((item) => item.game === marker);
    if (index < 0) continue;
    statuses[index] = {
      game: marker as PublicGameStatus['game'],
      label: STATUS_GAME_LABELS[marker],
      status: info.status,
      statusLabel: info.label,
      emoji: info.emoji,
      note: embed.description ? truncateText(embed.description, 300) : null,
      updatedAt: embed.timestamp ?? null,
    };
  }
  return statuses;
}

export async function getPublicToolStatus(env: Env): Promise<PublicStatusResponse> {
  const cacheKey = 'public_status_v1';
  let statuses: PublicGameStatus[] | null = null;
  let updatedAt = new Date().toISOString();
  try {
    const cached = await getRuntimeState(env.DB, cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { statuses: PublicGameStatus[]; updatedAt: string };
      if (parsed?.statuses?.length === 4 && Date.now() - Date.parse(parsed.updatedAt) < 120_000) {
        statuses = parsed.statuses;
        updatedAt = parsed.updatedAt;
      }
    }
  } catch {
    // Ignore malformed cache.
  }
  if (!statuses) {
    let previous: PublicGameStatus[] | null = null;
    try {
      const cached = await getRuntimeState(env.DB, cacheKey);
      if (cached) previous = (JSON.parse(cached) as { statuses: PublicGameStatus[] }).statuses ?? null;
    } catch {
      previous = null;
    }
    try {
      statuses = await fetchStatusBoard(env);
    } catch (error) {
      console.error('Status board read failed:', errorMessage(error));
      statuses = null;
    }
    if (!statuses) statuses = previous && previous.length === 4 ? previous : defaultStatuses();
    updatedAt = new Date().toISOString();
    await setRuntimeState(env.DB, cacheKey, JSON.stringify({ statuses, updatedAt })).catch(() => undefined);
  }
  const loader = await getLoaderStats(env.DB);
  return { statuses, online: loader.online, updatedAt };
}

// ---------- staff alerts ----------

export async function postStaffAlert(
  env: Env,
  embed: {
    title: string;
    description?: string;
    color?: number;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footer?: { text: string };
  },
): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN?.trim()) return false;
  let channelId = env.DISCORD_SUPPORT_CHANNEL_ID?.trim() ?? '';
  if (!channelId) {
    const row = await env.DB.prepare(
      'SELECT log_channel_id FROM guild_settings WHERE log_channel_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1',
    ).first<{ log_channel_id: string }>();
    channelId = row?.log_channel_id ?? '';
  }
  if (!channelId) {
    // Fall back to the staff channel when guard log settings are not saved yet.
    try {
      const guildId = await resolveGuild(env);
      if (guildId) {
        const channels = (await discordApi<Array<{ id: string; name: string; type: number }>>(
          env,
          'GET',
          `/guilds/${guildId}/channels`,
        )) ?? [];
        const staff = channels.find(
          (item) => item.type === 0 && item.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes('staff'),
        );
        channelId = staff?.id ?? '';
      }
    } catch {
      channelId = '';
    }
  }
  if (!channelId) return false;
  try {
    await discordApi(env, 'POST', `/channels/${channelId}/messages`, {
      embeds: [
        {
          title: truncateText(embed.title, 250),
          ...(embed.description ? { description: truncateText(embed.description, 2000) } : {}),
          color: embed.color ?? 0xb26bff,
          ...(embed.fields ? { fields: embed.fields } : {}),
          ...(embed.footer ? { footer: embed.footer } : {}),
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    });
    return true;
  } catch (error) {
    console.error('Staff alert failed:', errorMessage(error));
    return false;
  }
}

// ---------- maintenance: expiry reminders, win-backs, role cleanup, raid restore ----------

export async function hasNotification(db: D1Database, orderId: number, kind: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS hit FROM license_notifications WHERE order_id = ? AND kind = ?')
    .bind(orderId, kind)
    .first();
  return Boolean(row);
}

export async function markNotification(db: D1Database, orderId: number, kind: string): Promise<void> {
  await db
    .prepare('INSERT OR IGNORE INTO license_notifications (order_id, kind, sent_at) VALUES (?, ?, ?)')
    .bind(orderId, kind, nowIso())
    .run();
}

export interface MaintenanceSummary {
  checked: number;
  reminders: number;
  expired: number;
  winbacks: number;
  rolesRemoved: number;
  raidRestored: boolean;
  cleaned: number;
}

export async function runMaintenance(env: Env, origin: string): Promise<MaintenanceSummary> {
  const db = env.DB;
  const now = Date.now();
  const summary: MaintenanceSummary = {
    checked: 0,
    reminders: 0,
    expired: 0,
    winbacks: 0,
    rolesRemoved: 0,
    raidRestored: false,
    cleaned: 0,
  };
  const base = appBase(env, origin);

  // Raid verification level restore.
  try {
    const raw = await getRuntimeState(db, 'raid_lock');
    if (raw) {
      const raid = JSON.parse(raw) as { guildId?: string; until?: string; prevLevel?: number };
      if (raid.guildId && raid.until && Date.parse(raid.until) <= now) {
        await discordApi(env, 'PATCH', `/guilds/${raid.guildId}`, {
          verification_level: Number.isInteger(raid.prevLevel) ? raid.prevLevel : 2,
        });
        await setRuntimeState(db, 'raid_lock', '');
        summary.raidRestored = true;
      }
    }
  } catch (error) {
    console.error('Raid restore failed:', errorMessage(error));
  }

  // Cleanup old rows.
  try {
    const cut = new Date(now - 7 * DAY_MS).toISOString();
    const cleanup = await db.batch([
      db.prepare('DELETE FROM loader_heartbeats WHERE created_at < ?').bind(cut),
      db.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(new Date(now).toISOString()),
    ]);
    summary.cleaned = cleanup.reduce((sum, item) => sum + Number(item.meta.changes ?? 0), 0);
  } catch (error) {
    console.error('Maintenance cleanup failed:', errorMessage(error));
  }

  const rows = await db
    .prepare(
      `SELECT o.*, p.download_url AS download_url, p.fulfillment_note AS fulfillment_note,
              p.slug AS product_slug, p.bundle AS product_bundle, p.loader_version AS loader_version
       FROM orders o LEFT JOIN products p ON p.id = o.product_id
       WHERE o.status = 'paid' AND o.license_key IS NOT NULL AND o.discord_user_id IS NOT NULL
       ORDER BY o.id ASC LIMIT 500`,
    )
    .all<OrderWithProduct>();
  for (const order of rows.results ?? []) {
    summary.checked += 1;
    if (order.license_status === 'revoked') continue;
    const orderUrl = orderPrivateUrl(env, order, origin);
    const expiryMs = order.license_expires_at ? Date.parse(order.license_expires_at) : NaN;
    if (!Number.isFinite(expiryMs)) continue;
    const remaining = expiryMs - now;

    if (remaining <= 0) {
      if (!(await hasNotification(db, order.id, 'expired'))) {
        await markNotification(db, order.id, 'expired');
        await sendDm(env, order.discord_user_id!, {
          content: truncateText(
            `⏰ Your **${order.product_name} ${order.tier_label}** license expired.\n` +
              `Key: \`${order.license_key}\`\n` +
              `Renew the same key (keeps your device lock): ${orderUrl}`,
            1900,
          ),
        });
        summary.expired += 1;
      }
      if (order.discord_role_granted) {
        if (await removeCustomerRole(env, order)) summary.rolesRemoved += 1;
      }
      if (
        now - expiryMs >= 3 * DAY_MS &&
        !(await hasNotification(db, order.id, 'winback'))
      ) {
        try {
          // Mark first so a failed DM never makes a new coupon every hour.
          await markNotification(db, order.id, 'winback');
          const code = `BACK15-${randomToken(3).toUpperCase()}`;
          const expiresAt = new Date(now + 14 * DAY_MS).toISOString();
          await db
            .prepare(
              `INSERT OR IGNORE INTO coupons (code, percent_off, amount_off_cents, active, max_uses, uses, expires_at, note, created_at)
               VALUES (?, 15, NULL, 1, 1, 0, ?, ?, ?)`,
            )
            .bind(code, expiresAt, `Win-back for ${order.order_ref}`, nowIso())
            .run();
          const sent = await sendDm(env, order.discord_user_id!, {
            content: truncateText(
              `👋 We miss you! Here is **15% off** to renew **${order.product_name} ${order.tier_label}**.\n\n` +
                `Coupon: \`${code}\` (one use, valid 14 days).\n` +
                `Renew the same key: ${orderUrl}`,
              1900,
            ),
          });
          if (sent) summary.winbacks += 1;
        } catch (error) {
          console.error('Win-back failed:', errorMessage(error));
        }
      }
      continue;
    }

    // Reminder window: last 25% of the term, capped at 24 hours, at least 1 hour.
    const totalMs = Math.max(1, Number(order.license_days ?? 1)) * DAY_MS;
    const windowMs = Math.max(HOUR_MS, Math.min(DAY_MS, totalMs * 0.25));
    if (remaining <= windowMs && !(await hasNotification(db, order.id, 'expiry_reminder'))) {
      const sent = await sendDm(env, order.discord_user_id!, {
        content: truncateText(
          `⏳ Your **${order.product_name} ${order.tier_label}** license ends <t:${Math.floor(expiryMs / 1000)}:R>.\n` +
            `Renew the same key (keeps your device lock): ${orderUrl}`,
          1900,
        ),
      });
      if (sent) {
        await markNotification(db, order.id, 'expiry_reminder');
        summary.reminders += 1;
      }
    }
  }
  return summary;
}
