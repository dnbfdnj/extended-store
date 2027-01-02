import { Hono, type Context } from 'hono';
import {
  addTicketMessage,
  cancelOrder,
  createOrder,
  createTicket,
  ensureSchema,
  formatLinkCode,
  getAdminStats,
  getOrderById,
  getOrderByRef,
  getOrderBySession,
  getPaidOrdersByEmail,
  getProduct,
  licenseDaysForPlan,
  getTicketByRef,
  getTicketMessages,
  getTicketOrders,
  listAdminOrders,
  listAdminTickets,
  listProducts,
  markOrderPaid,
  maskEmail,
  normalizeEmail,
  normalizeOrderRef,
  normalizeTicketRef,
  publicTicket,
  setOrderSession,
  timingSafeEqual,
  truncateText,
  updateProductFulfillment,
  updateTicket,
} from './db';
import {
  archiveTicketThread,
  handleDiscordInteraction,
  notifyNewTicket,
  notifyOrderPaid,
  notifyTicketReply,
  postReviewToVouches,
  refreshTicketMessage,
  sendStaffReplyDm,
  ticketThreadUrl,
} from './discord';
import {
  appBase,
  createStripeCheckoutSession,
  createStripeRenewalSession,
  checkoutOpen,
  paymentsMode,
  stripeReady,
  verifyStripeWebhook,
} from './stripe';
import {
  REFERRAL_PERCENT,
  applyPaidOrderBenefits,
  applyRenewalPaid,
  cancelRenewal,
  completeDiscordOAuth,
  createCoupon,
  createRenewal,
  createReview,
  deleteCoupon,
  discordOAuthConfigured,
  getPublicToolStatus,
  getRenewalBySession,
  getReviewByOrderId,
  listCoupons,
  listPublicReviews,
  listReviewsForAdmin,
  markRenewalPaid,
  normalizeCouponCode,
  quoteCheckout,
  releaseCouponUse,
  renewalPrice,
  reserveCouponUse,
  resetOrderDevice,
  runMaintenance,
  sendKeyToBuyer,
  setCouponActive,
  setRenewalSession,
  setReviewHidden,
  startDiscordOAuth,
} from './store';
import {
  clearAdminCookie,
  hasConfiguredAdmin,
  isAdminRequest,
  issueAdminCookie,
  verifyAdminPassword,
} from './auth';
import {
  getGuardOverview,
  handleGuardGatewayEvent,
  isDiscordId,
  resolveGuildId,
  saveGuardSettings,
  scanGuildAuditLog,
  setLockdownMode,
  type GuardGatewayEvent,
} from './guard';
import {
  completeVerification,
  peekVerificationChallenge,
  postVerificationPanel,
} from './verify';
import { drawDueGiveaways, listPublicGiveaways } from './giveaways';
import {
  applyLicenseAdminAction,
  licenseCheck,
  licenseHeartbeat,
  licenseLogin,
  licenseLogout,
  type LicenseAdminAction,
  type LicenseResult,
} from './license';
import type { Env, OrderWithProduct, Product, TicketMessage } from './types';

const app = new Hono<{ Bindings: Env }>();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function safeInviteUrl(env: Env): string | null {
  const raw = env.DISCORD_INVITE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function fail(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function licenseResponse(result: LicenseResult): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function requestIp(c: Context<{ Bindings: Env }>): string {
  // Behind Netlify the Cloudflare socket IP is the proxy, so read the real client first.
  return (
    c.req.header('x-nf-client-connection-ip')?.trim() ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('cf-connecting-ip')?.trim() ||
    'local'
  );
}

async function readJson<T>(c: Context): Promise<T | null> {
  try {
    const body = await c.req.json();
    return body && typeof body === 'object' ? (body as T) : null;
  } catch {
    return null;
  }
}

function validEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

function backgroundRunner(c: Context<{ Bindings: Env }>): (promise: Promise<unknown>) => void {
  return (promise) => {
    const safe = promise.catch((error) => {
      console.error('Background task failed:', error instanceof Error ? error.message : 'unknown error');
    });
    try {
      c.executionCtx.waitUntil(safe);
    } catch {
      void safe;
    }
  };
}

function publicProduct(product: Product) {
  const { download_url: _downloadUrl, fulfillment_note: _fulfillmentNote, ...rest } = product;
  return rest;
}

async function buildPublicOrder(db: D1Database, order: OrderWithProduct) {
  const review = await getReviewByOrderId(db, order.id);
  const expires = order.license_expires_at ? Date.parse(order.license_expires_at) : NaN;
  const daysLeft = Number.isFinite(expires)
    ? Math.max(0, Math.ceil((expires - Date.now()) / 86_400_000))
    : null;
  return {
    orderRef: order.order_ref,
    email: maskEmail(order.email),
    productName: order.product_name,
    tierLabel: order.tier_label,
    amountCents: order.amount_cents,
    planValueCents: Number(order.amount_cents) + Number(order.discount_cents ?? 0),
    currency: order.currency,
    status: order.status,
    licenseKey: order.license_key,
    linkCode: formatLinkCode(order.link_code),
    downloadUrl: order.download_url,
    fulfillmentNote: order.fulfillment_note,
    discordLinked: Boolean(order.discord_user_id),
    productSlug: order.product_slug,
    licenseExpiresAt: order.license_expires_at,
    licenseDaysLeft: daysLeft,
    licenseStatus: order.license_status === 'revoked' ? 'revoked' : 'active',
    licenseHwid: order.license_hwid,
    hwidResetAt: order.license_hwid_reset_at,
    discordUsername: order.discord_username,
    discordRoleGranted: Boolean(order.discord_role_granted),
    loaderVersion: order.loader_version,
    review: review ? { rating: review.rating, body: review.body, created_at: review.created_at } : null,
    createdAt: order.created_at,
    paidAt: order.paid_at,
  };
}

function adminOrder(order: OrderWithProduct) {
  const { access_token: _accessToken, ...rest } = order;
  return { ...rest, linkCode: formatLinkCode(order.link_code) };
}

function publicMessage(message: TicketMessage) {
  return {
    id: message.id,
    author_type: message.author_type,
    author_name: message.author_name,
    body: message.body,
    delivered: message.delivered,
    created_at: message.created_at,
  };
}

function isSameOriginRequest(request: Request, env: Env): boolean {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin) {
    if (origin === requestUrl.origin) return true;
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }
    // Proxies and preview hosts can terminate TLS and rewrite the public host while
    // the Worker sees an internal URL. Browsers cannot forge these host headers.
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const host = forwardedHost || request.headers.get('host');
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const proto = forwardedProto || requestUrl.protocol.replace(':', '');
    if (host && parsed.host === host && parsed.protocol === `${proto}:`) return true;
    // Some reverse proxies rewrite Host and drop X-Forwarded-Host. Browsers set
    // this header themselves and pages cannot forge it, so a same-origin page
    // is still a same-origin request.
    if (request.headers.get('sec-fetch-site') === 'same-origin') return true;
    const publicOrigin = env.PUBLIC_APP_URL?.trim().replace(/\/+$/, '');
    if (publicOrigin && origin === publicOrigin) return true;
    return false;
  }
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite) return fetchSite === 'same-origin' || fetchSite === 'none';
  return true;
}

app.use('/api/*', async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.get('/api/config', (c) => {
  const env = c.env;
  const origin = new URL(c.req.url).origin;
  const discordConfigured = Boolean(
    env.DISCORD_APPLICATION_ID?.trim() &&
      env.DISCORD_PUBLIC_KEY?.trim() &&
      env.DISCORD_BOT_TOKEN?.trim() &&
      env.DISCORD_SUPPORT_CHANNEL_ID?.trim(),
  );
  const mode = paymentsMode(env);
  return c.json({
    paymentsMode: mode,
    checkoutOpen: checkoutOpen(env),
    stripeTestMode: Boolean(env.STRIPE_SECRET_KEY?.trim().startsWith('sk_test_')),
    discordConfigured,
    discordLinkEnabled: discordOAuthConfigured(env),
    referralPercent: REFERRAL_PERCENT,
    discordInviteUrl: safeInviteUrl(env),
    storeUrl: appBase(env, origin),
  });
});

app.get('/api/products', async (c) => {
  const products = await listProducts(c.env.DB, true);
  return c.json({ products: products.map(publicProduct) });
});

app.get('/api/giveaways', async (c) => {
  const giveaways = await listPublicGiveaways(c.env.DB);
  return c.json({ giveaways });
});

app.get('/api/status', async (c) => {
  return c.json(await getPublicToolStatus(c.env));
});

app.get('/api/reviews', async (c) => {
  const product = c.req.query('product') ?? null;
  const limit = Number(c.req.query('limit') ?? 12) || 12;
  const data = await listPublicReviews(c.env.DB, product, limit);
  return c.json({
    reviews: data.reviews.map((review) => ({
      id: review.id,
      author_name: review.author_name,
      product_name: review.product_name,
      product_slug: review.product_slug,
      rating: review.rating,
      body: review.body,
      created_at: review.created_at,
    })),
    summary: data.summary,
  });
});

app.post('/api/reviews', async (c) => {
  const body = await readJson<{ orderRef?: unknown; token?: unknown; rating?: unknown; body?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const ref = normalizeOrderRef(body.orderRef);
  const token = typeof body.token === 'string' ? body.token : '';
  const rating = Number(body.rating);
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return fail(400, 'Pick a star rating from 1 to 5.');
  }
  if (text.length < 10) return fail(400, 'Write at least 10 characters. Short and honest is fine.');
  if (text.length > 600) return fail(400, 'Keep the review under 600 characters.');
  const order = await getOrderByRef(c.env.DB, ref);
  if (!order || !token || !timingSafeEqual(order.access_token, token)) {
    return fail(404, 'Order not found.');
  }
  if (order.status !== 'paid') return fail(400, 'Only paid orders can be reviewed.');
  const authorName = order.discord_username ? `@${order.discord_username}` : 'Verified buyer';
  try {
    const review = await createReview(c.env.DB, {
      orderId: order.id,
      productId: order.product_id,
      productName: order.product_name,
      authorName,
      rating,
      body: text,
    });
    await postReviewToVouches(c.env, review).catch(() => undefined);
    return c.json({ ok: true, review });
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : 'Could not save the review.');
  }
});

type CheckoutSelection =
  | { ok: true; product: Product; plan: Product['plans'][number] }
  | { ok: false; status: number; error: string };

async function findSelection(
  env: Env,
  body: { productId?: unknown; plan?: unknown; planId?: unknown },
): Promise<CheckoutSelection> {
  const productId = Number(body.productId);
  if (!Number.isInteger(productId)) return { ok: false, status: 400, error: 'Choose a license first.' };
  const products = await listProducts(env.DB, true);
  const product = products.find((item) => item.id === productId);
  if (!product) return { ok: false, status: 404, error: 'That license is not available.' };
  const planSlug = typeof body.plan === 'string' ? body.plan.trim().toLowerCase() : '';
  const planId = Number(body.planId);
  const hasPlanId = Number.isInteger(planId) && planId > 0;
  const plan = planSlug || hasPlanId
    ? product.plans.find(
        (item) => (planSlug && item.slug === planSlug) || (hasPlanId && item.id === planId),
      )
    : product.plans[0];
  if (!plan) return { ok: false, status: 400, error: 'That license term is not available. Pick another term.' };
  return { ok: true, product, plan };
}

app.post('/api/checkout/quote', async (c) => {
  const body = await readJson<{ productId?: unknown; plan?: unknown; planId?: unknown; coupon?: unknown; ref?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const selection = await findSelection(c.env, body);
  if (!selection.ok) return fail(selection.status, selection.error);
  if (selection.plan.price_cents <= 0) return fail(409, 'Pricing is not set yet. Checkout opens soon.');
  try {
    const quote = await quoteCheckout(c.env.DB, {
      product: selection.product,
      plan: selection.plan,
      couponCode: body.coupon,
      referralCode: body.ref,
    });
    return c.json(quote);
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : 'That code is not valid.');
  }
});

app.post('/api/checkout', async (c) => {
  const body = await readJson<{
    productId?: unknown;
    plan?: unknown;
    planId?: unknown;
    email?: unknown;
    coupon?: unknown;
    ref?: unknown;
  }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const email = normalizeEmail(body.email);
  if (!validEmail(email)) return fail(400, 'Enter a valid email address.');
  const selection = await findSelection(c.env, body);
  if (!selection.ok) return fail(selection.status, selection.error);
  const { product, plan } = selection;
  if (plan.price_cents <= 0) {
    return fail(409, 'Pricing is not set yet. Checkout opens soon.');
  }

  let quote;
  try {
    quote = await quoteCheckout(c.env.DB, {
      product,
      plan,
      couponCode: body.coupon,
      referralCode: body.ref,
      email,
    });
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : 'That code is not valid.');
  }

  const origin = new URL(c.req.url).origin;
  const mode = paymentsMode(c.env);
  if (!checkoutOpen(c.env)) {
    return fail(409, 'Card checkout is not open yet. Join Discord and open a ticket to order.');
  }
  const couponCode = quote.source === 'coupon' ? normalizeCouponCode(body.coupon) || null : null;
  const referralCode = quote.source === 'referral' ? normalizeCouponCode(body.ref) || null : null;
  if (couponCode) {
    // Reserve the use now so two open checkouts cannot share a one-use code.
    const reserved = await reserveCouponUse(c.env.DB, couponCode);
    if (!reserved) return fail(400, 'That coupon code has reached its use limit.');
  }
  let order: Awaited<ReturnType<typeof createOrder>>;
  try {
    order = await createOrder(c.env.DB, product, plan, email, mode, {
      amountCents: quote.totalCents,
      discountCents: quote.discountCents,
      couponCode,
      referralCode,
    });
  } catch (error) {
    if (couponCode) await releaseCouponUse(c.env.DB, couponCode).catch(() => undefined);
    throw error;
  }

  if (mode === 'demo') {
    const { order: paid } = await markOrderPaid(c.env.DB, order.id, `demo_${order.order_ref}`);
    if (paid) {
      await notifyOrderPaid(c.env, paid, origin);
      await applyPaidOrderBenefits(c.env, paid, origin);
    }
    return c.json({ mode: 'demo', orderRef: order.order_ref, token: order.access_token });
  }

  try {
    const session = await createStripeCheckoutSession(c.env, product, plan, order, origin);
    await setOrderSession(c.env.DB, order.id, session.id);
    return c.json({ mode: 'stripe', url: session.url });
  } catch (error) {
    console.error('Stripe checkout error:', error instanceof Error ? error.message : 'unknown error');
    await cancelOrder(c.env.DB, order.id);
    if (couponCode) await releaseCouponUse(c.env.DB, couponCode).catch(() => undefined);
    return fail(502, 'Checkout is temporarily unavailable. Please try again in a moment.');
  }
});

app.get('/api/orders/lookup', async (c) => {
  const sessionId = c.req.query('session_id');
  const origin = new URL(c.req.url).origin;

  if (sessionId) {
    const order = await getOrderBySession(c.env.DB, sessionId);
    if (!order) return fail(404, 'Order not found.');
    if (order.status !== 'paid') {
      return c.json({ status: order.status });
    }
    // A Checkout Session id is unguessable; the buyer is redirected here by Stripe.
    return c.json({ status: 'paid', order: await buildPublicOrder(c.env.DB, order), token: order.access_token });
  }

  const ref = normalizeOrderRef(c.req.query('ref'));
  const token = c.req.query('t') ?? '';
  if (!ref || !token) return fail(404, 'Order not found.');
  const order = await getOrderByRef(c.env.DB, ref);
  if (!order || !timingSafeEqual(order.access_token, token)) return fail(404, 'Order not found.');
  return c.json({
    status: order.status,
    order: await buildPublicOrder(c.env.DB, order),
    token: order.access_token,
    appUrl: appBase(c.env, origin),
  });
});

app.post('/api/orders/recover', async (c) => {
  const body = await readJson<{ orderRef?: unknown; email?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const ref = normalizeOrderRef(body.orderRef);
  const email = normalizeEmail(body.email);
  if (!ref || !validEmail(email)) return fail(400, 'Enter your order reference and purchase email.');
  const order = await getOrderByRef(c.env.DB, ref);
  if (!order || order.status !== 'paid' || order.email.toLowerCase() !== email) {
    return fail(404, 'No paid order matches that reference and email.');
  }
  return c.json({ orderRef: order.order_ref, token: order.access_token });
});

app.post('/api/orders/device-reset', async (c) => {
  const body = await readJson<{ orderRef?: unknown; token?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const ref = normalizeOrderRef(body.orderRef);
  const token = typeof body.token === 'string' ? body.token : '';
  const order = await getOrderByRef(c.env.DB, ref);
  if (!order || !token || !timingSafeEqual(order.access_token, token)) return fail(404, 'Order not found.');
  if (order.status !== 'paid') return fail(400, 'This order is not paid.');
  const result = await resetOrderDevice(c.env, order);
  if (!result.ok) return fail(result.retryAt ? 429 : 400, result.error ?? 'Could not reset the device.');
  const fresh = await getOrderByRef(c.env.DB, order.order_ref);
  return c.json({
    ok: true,
    message: 'Device lock reset. Log in on your new PC.',
    order: fresh ? await buildPublicOrder(c.env.DB, fresh) : null,
  });
});

app.post('/api/orders/resend', async (c) => {
  const body = await readJson<{ orderRef?: unknown; token?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const ref = normalizeOrderRef(body.orderRef);
  const token = typeof body.token === 'string' ? body.token : '';
  const order = await getOrderByRef(c.env.DB, ref);
  if (!order || !token || !timingSafeEqual(order.access_token, token)) return fail(404, 'Order not found.');
  if (order.status !== 'paid' || !order.license_key) return fail(400, 'This order is not paid.');
  if (!order.discord_user_id) return fail(400, 'Connect Discord first, then resend your key.');
  const sent = await sendKeyToBuyer(c.env, order, new URL(c.req.url).origin);
  if (!sent) {
    return fail(502, 'Could not send the DM. Join the Discord server, allow direct messages, then try again.');
  }
  return c.json({ ok: true, sent: true, message: 'License key sent to your Discord DM.' });
});

app.post('/api/orders/renew', async (c) => {
  const body = await readJson<{ orderRef?: unknown; token?: unknown; plan?: unknown; kind?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const ref = normalizeOrderRef(body.orderRef);
  const token = typeof body.token === 'string' ? body.token : '';
  const order = await getOrderByRef(c.env.DB, ref);
  if (!order || !token || !timingSafeEqual(order.access_token, token)) return fail(404, 'Order not found.');
  if (order.status !== 'paid' || !order.license_key) return fail(400, 'This order is not paid.');
  if (order.license_status === 'revoked') return fail(400, 'This license was revoked. Open a ticket for help.');
  const kind = body.kind === 'upgrade' ? 'upgrade' : body.kind === 'renew' ? 'renew' : null;
  if (!kind) return fail(400, 'Choose renew or upgrade.');
  const products = await listProducts(c.env.DB, true);
  const product = products.find((item) => item.slug === order.product_slug);
  if (!product) return fail(404, 'That product is not available.');
  const planSlug = typeof body.plan === 'string' ? body.plan.trim().toLowerCase() : '';
  const plan = product.plans.find((item) => item.slug === planSlug);
  if (!plan) return fail(400, 'Choose a valid plan.');
  if (plan.price_cents <= 0) return fail(409, 'Pricing is not set yet.');
  const paidPlanValue = Number(order.amount_cents) + Number(order.discount_cents ?? 0);
  if (kind === 'renew' && !order.license_expires_at) {
    return fail(400, 'This license is lifetime. It does not need a renewal.');
  }
  const planDays = licenseDaysForPlan(plan);
  if (kind === 'renew' && planDays <= 0) {
    return fail(400, 'Use upgrade to switch to a lifetime license.');
  }
  if (kind === 'upgrade' && plan.price_cents <= paidPlanValue) {
    return fail(400, 'Pick a higher plan to upgrade.');
  }
  const origin = new URL(c.req.url).origin;
  const amount = renewalPrice(order, plan, kind);
  const renewal = await createRenewal(c.env.DB, {
    orderId: order.id,
    kind,
    planSlug: plan.slug,
    planLabel: plan.label,
    days: planDays,
    amountCents: amount,
    currency: plan.currency || product.currency || 'USD',
  });
  const mode = paymentsMode(c.env);
  if (mode === 'demo') {
    const { renewal: paid } = await markRenewalPaid(c.env.DB, renewal.id);
    if (paid) {
      const updated = await applyRenewalPaid(c.env, paid);
      if (updated) await sendKeyToBuyer(c.env, updated, origin).catch(() => undefined);
    }
    return c.json({ mode: 'demo', orderRef: order.order_ref, token: order.access_token });
  }
  if (!checkoutOpen(c.env)) {
    await cancelRenewal(c.env.DB, renewal.id);
    return fail(409, 'Card checkout is not open yet. Join Discord and open a ticket to renew.');
  }
  try {
    const session = await createStripeRenewalSession(c.env, order, renewal, product, plan, origin);
    await setRenewalSession(c.env.DB, renewal.id, session.id);
    return c.json({ mode: 'stripe', url: session.url });
  } catch (error) {
    console.error('Stripe renewal error:', error instanceof Error ? error.message : 'unknown error');
    await cancelRenewal(c.env.DB, renewal.id);
    return fail(502, 'Checkout is temporarily unavailable. Please try again in a moment.');
  }
});

app.get('/api/discord/oauth/start', async (c) => {
  const origin = new URL(c.req.url).origin;
  const base = appBase(c.env, origin);
  const ref = normalizeOrderRef(c.req.query('order'));
  const token = c.req.query('t') ?? '';
  let order: OrderWithProduct | null = null;
  if (ref && token) {
    const found = await getOrderByRef(c.env.DB, ref);
    if (found && timingSafeEqual(found.access_token, token)) order = found;
  }
  const failUrl = order
    ? `${base}/order/${encodeURIComponent(order.order_ref)}?t=${encodeURIComponent(order.access_token)}&link_failed=1`
    : `${base}/?link_failed=1`;
  const result = await startDiscordOAuth(c.env, origin, order?.id ?? null).catch(() => ({ error: 'Discord login is not configured.' }));
  if ('error' in result) return c.redirect(failUrl, 302);
  return c.redirect(result.url, 302);
});

app.get('/api/discord/oauth/callback', async (c) => {
  const origin = new URL(c.req.url).origin;
  const base = appBase(c.env, origin);
  const code = c.req.query('code') ?? '';
  const state = c.req.query('state') ?? '';
  const result = await completeDiscordOAuth(c.env, origin, code, state).catch(() => ({
    ok: false as const,
    error: 'Discord login failed. Try again.',
  }));
  if (result.ok) {
    if (result.order) {
      return c.redirect(
        `${base}/order/${encodeURIComponent(result.order.order_ref)}?t=${encodeURIComponent(result.order.access_token)}&linked=1`,
        302,
      );
    }
    return c.redirect(`${base}/?linked=1`, 302);
  }
  if ('orderRef' in result && result.orderRef && result.token) {
    return c.redirect(
      `${base}/order/${encodeURIComponent(result.orderRef)}?t=${encodeURIComponent(result.token)}&link_failed=1`,
      302,
    );
  }
  return c.redirect(`${base}/?link_failed=1`, 302);
});

app.post('/api/support', async (c) => {
  const body = await readJson<{
    email?: unknown;
    orderRef?: unknown;
    subject?: unknown;
    message?: unknown;
  }>(c);
  if (!body) return fail(400, 'Invalid request.');

  const email = normalizeEmail(body.email);
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const orderRef = normalizeOrderRef(body.orderRef);

  if (!validEmail(email)) return fail(400, 'Enter a valid email address.');
  if (subject.length < 3) return fail(400, 'Add a subject with at least 3 characters.');
  if (subject.length > 120) return fail(400, 'Keep the subject under 120 characters.');
  if (message.length < 5) return fail(400, 'Add a message with at least 5 characters.');
  if (message.length > 4000) return fail(400, 'Keep the message under 4000 characters.');

  let selected: OrderWithProduct | null = null;
  if (orderRef) {
    const order = await getOrderByRef(c.env.DB, orderRef);
    if (!order || order.email.toLowerCase() !== email) {
      return fail(400, 'That order reference and email do not match. Check both, or leave the order field empty.');
    }
    selected = order;
  } else {
    selected = (await getPaidOrdersByEmail(c.env.DB, email))[0] ?? null;
  }

  const ticket = await createTicket(c.env.DB, {
    subject,
    message,
    email,
    source: 'web',
    discordUserId: selected?.discord_user_id ?? null,
    discordUsername: selected?.discord_username ?? null,
    orderRef: selected?.order_ref ?? null,
  });

  const origin = new URL(c.req.url).origin;
  await notifyNewTicket(c.env, ticket, origin);

  return c.json({
    ticketRef: ticket.ticket_ref,
    token: ticket.access_token,
    ticketUrl: `/support/ticket?ref=${encodeURIComponent(ticket.ticket_ref)}&t=${ticket.access_token}`,
  });
});

async function findCustomerTicket(c: Context<{ Bindings: Env }>) {
  const ref = normalizeTicketRef(c.req.param('ref'));
  const token = c.req.query('t') ?? '';
  if (!ref || !token) return null;
  const ticket = await getTicketByRef(c.env.DB, ref);
  if (!ticket || !timingSafeEqual(ticket.access_token, token)) return null;
  return ticket;
}

app.get('/api/tickets/:ref', async (c) => {
  const ticket = await findCustomerTicket(c);
  if (!ticket) return fail(404, 'Ticket not found.');
  const messages = (await getTicketMessages(c.env.DB, ticket.id)).filter(
    (message) => message.author_type !== 'system',
  );
  return c.json({
    ticket: {
      ticketRef: ticket.ticket_ref,
      subject: ticket.subject,
      status: ticket.status,
      createdAt: ticket.created_at,
      updatedAt: ticket.updated_at,
    },
    messages: messages.map(publicMessage),
  });
});

app.post('/api/tickets/:ref/messages', async (c) => {
  const ticket = await findCustomerTicket(c);
  if (!ticket) return fail(404, 'Ticket not found.');
  const body = await readJson<{ message?: unknown }>(c);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (message.length < 1) return fail(400, 'Write a message first.');
  if (message.length > 4000) return fail(400, 'Keep the message under 4000 characters.');

  let updated = ticket;
  if (ticket.status === 'closed') {
    updated = (await updateTicket(c.env.DB, ticket.id, { status: 'open' })) ?? ticket;
  }
  const saved = await addTicketMessage(
    c.env.DB,
    ticket.id,
    'customer',
    ticket.discord_username ? `@${ticket.discord_username}` : ticket.email ?? 'Customer',
    message,
  );
  const origin = new URL(c.req.url).origin;
  await notifyTicketReply(c.env, updated, saved, origin);
  return c.json({ ok: true, message: publicMessage(saved) });
});

app.post('/api/discord/interactions', async (c) => {
  return handleDiscordInteraction(c.req.raw, c.env, backgroundRunner(c));
});

app.get('/api/verify/challenge', async (c) => {
  const data = await peekVerificationChallenge(c.env, c.req.query('code') ?? '');
  return c.json(data);
});

app.post('/api/verify/complete', async (c) => {
  const body = await readJson<{ code?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const result = await completeVerification(c.env, body.code);
  if (!result.ok) return fail(result.status, result.error);
  return c.json(result);
});

// License key system for the loader. Keys come from paid orders, so the store
// and the loader always read the same license record.
app.post('/api/auth/login', async (c) => {
  const body = await readJson<{ key?: unknown; hwid?: unknown; product?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const result = await licenseLogin(c.env, body, requestIp(c));
  return licenseResponse(result);
});

app.post('/api/auth/check', async (c) => {
  const body = await readJson<{ sessionToken?: unknown; hwid?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  return licenseResponse(await licenseCheck(c.env, body));
});

app.post('/api/auth/logout', async (c) => {
  const body = await readJson<{ sessionToken?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');
  return licenseResponse(await licenseLogout(c.env, body));
});

app.post('/api/loader/heartbeat', async (c) => {
  const body = await readJson<Record<string, unknown>>(c);
  if (!body) return fail(400, 'Invalid request.');
  return licenseResponse(await licenseHeartbeat(c.env, body));
});

app.get('/api/loader/version', async (c) => {
  const slug = (c.req.query('product') ?? '').trim().toLowerCase();
  const products = await listProducts(c.env.DB, true);
  const product = products.find((item) => item.slug === slug);
  if (!product) return fail(404, 'Product not found.');
  return c.json({
    success: true,
    product: slug,
    version: product.loader_version || '1.0.0',
    notes: 'Download the latest build from your order page or purchase DM.',
  });
});

app.post('/api/internal/maintenance', async (c) => {
  const expected = c.env.GUARD_TOKEN?.trim();
  if (!expected) return fail(503, 'Guard listener is not configured.');
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !timingSafeEqual(token, expected)) return fail(401, 'Invalid guard token.');
  try {
    const summary = await runMaintenance(c.env, new URL(c.req.url).origin);
    return c.json({ ok: true, ...summary });
  } catch (error) {
    console.error('Maintenance failed:', error instanceof Error ? error.message : 'unknown error');
    return fail(500, 'Maintenance failed.');
  }
});

app.post('/api/guard/giveaways/draw', async (c) => {
  const expected = c.env.GUARD_TOKEN?.trim();
  if (!expected) return fail(503, 'Guard listener is not configured.');
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !timingSafeEqual(token, expected)) return fail(401, 'Invalid guard token.');
  try {
    const result = await drawDueGiveaways(c.env);
    return c.json({ ok: true, ...result });
  } catch (error) {
    console.error('Giveaway draw failed:', error instanceof Error ? error.message : 'unknown error');
    return fail(500, 'Could not draw the due giveaways.');
  }
});

app.post('/api/guard/events', async (c) => {
  const expected = c.env.GUARD_TOKEN?.trim();
  if (!expected) return fail(503, 'Guard listener is not configured.');
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !timingSafeEqual(token, expected)) return fail(401, 'Invalid guard token.');
  const body = await readJson<GuardGatewayEvent>(c);
  if (!body) return fail(400, 'Invalid guard event.');
  try {
    const result = await handleGuardGatewayEvent(c.env, body);
    return c.json(result);
  } catch (error) {
    console.error('Guard event failed:', error instanceof Error ? error.message : 'unknown error');
    return fail(400, error instanceof Error ? error.message : 'Could not process guard event.');
  }
});

app.post('/api/stripe/webhook', async (c) => {
  const rawBody = await c.req.text();
  const event = await verifyStripeWebhook(
    rawBody,
    c.req.header('stripe-signature'),
    c.env.STRIPE_WEBHOOK_SECRET,
  );
  if (!event) return fail(400, 'Invalid signature.');
  if (!c.env.STRIPE_SECRET_KEY?.trim()) return c.json({ received: true });

  const origin = new URL(c.req.url).origin;
  const object = event.data.object;

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const paid = object.payment_status === 'paid' || event.type === 'checkout.session.async_payment_succeeded';
    if (object.id && paid) {
      const order = await getOrderBySession(c.env.DB, object.id);
      if (order) {
        const { order: updated, changed } = await markOrderPaid(
          c.env.DB,
          order.id,
          object.payment_intent ?? null,
        );
        if (changed && updated) {
          await notifyOrderPaid(c.env, updated, origin);
          await applyPaidOrderBenefits(c.env, updated, origin);
        }
      } else {
        const renewal = await getRenewalBySession(c.env.DB, object.id);
        if (renewal) {
          const { renewal: paidRenewal, changed } = await markRenewalPaid(c.env.DB, renewal.id);
          if (changed && paidRenewal) {
            const updated = await applyRenewalPaid(c.env, paidRenewal);
            if (updated) await sendKeyToBuyer(c.env, updated, origin).catch(() => undefined);
          }
        }
      }
    }
  } else if (event.type === 'checkout.session.expired' && object.id) {
    const order = await getOrderBySession(c.env.DB, object.id);
    if (order && order.status === 'pending') {
      await cancelOrder(c.env.DB, order.id);
      if (order.coupon_code) await releaseCouponUse(c.env.DB, order.coupon_code).catch(() => undefined);
    }
    const renewal = await getRenewalBySession(c.env.DB, object.id);
    if (renewal) await cancelRenewal(c.env.DB, renewal.id);
  }

  return c.json({ received: true });
});

app.post('/api/admin/login', async (c) => {
  if (!hasConfiguredAdmin(c.env)) {
    return fail(503, 'Admin access is not configured yet. Add ADMIN_PASSWORD and SESSION_SECRET to the site secrets.');
  }
  const body = await readJson<{ password?: unknown }>(c);
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) return fail(400, 'Enter the admin password.');

  const ip = requestIp(c);
  const now = Date.now();
  const row = await c.env.DB.prepare('SELECT * FROM login_attempts WHERE ip = ?')
    .bind(ip)
    .first<{ ip: string; attempts: number; first_at: string; locked_until: string | null }>();

  if (row?.locked_until && Date.parse(row.locked_until) > now) {
    return fail(429, 'Too many attempts. Try again in 15 minutes.');
  }

  const freshWindow = Boolean(row && now - Date.parse(row.first_at) < 15 * 60 * 1000);
  const windowStart = freshWindow ? row!.first_at : new Date(now).toISOString();
  let attempts = freshWindow ? row!.attempts : 0;

  if (!verifyAdminPassword(c.env, password)) {
    attempts += 1;
    const lockedUntil = attempts >= 8 ? new Date(now + 15 * 60 * 1000).toISOString() : null;
    await c.env.DB.prepare(
      `INSERT INTO login_attempts (ip, attempts, first_at, locked_until)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         attempts = excluded.attempts,
         first_at = excluded.first_at,
         locked_until = excluded.locked_until`,
    )
      .bind(ip, attempts, windowStart, lockedUntil)
      .run();
    return fail(401, 'Incorrect password.');
  }

  await c.env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
  c.header('Set-Cookie', await issueAdminCookie(c.env, c.req.url));
  return c.json({ ok: true });
});

app.post('/api/admin/logout', (c) => {
  c.header('Set-Cookie', clearAdminCookie(c.req.url));
  return c.json({ ok: true });
});

app.use('/api/admin/*', async (c, next) => {
  if (c.req.path === '/api/admin/login' || c.req.path === '/api/admin/logout') {
    await next();
    return;
  }
  if (!(await isAdminRequest(c.env, c.req.header('cookie')))) {
    return fail(401, 'Sign in required.');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !isSameOriginRequest(c.req.raw, c.env)) {
    return fail(403, 'Request blocked by origin check.');
  }
  await next();
});

app.get('/api/admin/session', (c) => {
  return c.json({ authenticated: true });
});

app.get('/api/admin/data', async (c) => {
  const env = c.env;
  const origin = new URL(c.req.url).origin;
  const base = appBase(env, origin);
  const [stats, orders, tickets, products, guard, coupons, reviews] = await Promise.all([
    getAdminStats(env.DB),
    listAdminOrders(env.DB),
    listAdminTickets(env.DB),
    listProducts(env.DB, false),
    getGuardOverview(env),
    listCoupons(env.DB),
    listReviewsForAdmin(env.DB),
  ]);

  const missing: string[] = [];
  const recommendedMissing: string[] = [];
  if (!env.STRIPE_SECRET_KEY?.trim()) missing.push('STRIPE_SECRET_KEY');
  if (env.STRIPE_SECRET_KEY?.trim() && !env.STRIPE_WEBHOOK_SECRET?.trim()) {
    missing.push('STRIPE_WEBHOOK_SECRET');
  }
  if (!env.DISCORD_APPLICATION_ID?.trim()) missing.push('DISCORD_APPLICATION_ID');
  if (!env.DISCORD_PUBLIC_KEY?.trim()) missing.push('DISCORD_PUBLIC_KEY');
  if (!env.DISCORD_BOT_TOKEN?.trim()) missing.push('DISCORD_BOT_TOKEN');
  if (!env.DISCORD_SUPPORT_CHANNEL_ID?.trim()) missing.push('DISCORD_SUPPORT_CHANNEL_ID');
  if (!env.DISCORD_ORDERS_CHANNEL_ID?.trim()) missing.push('DISCORD_ORDERS_CHANNEL_ID');
  if (!safeInviteUrl(env)) recommendedMissing.push('DISCORD_INVITE_URL');
  if (!env.DISCORD_STAFF_ROLE_ID?.trim()) recommendedMissing.push('DISCORD_STAFF_ROLE_ID');
  if (!env.DISCORD_GUILD_ID?.trim()) recommendedMissing.push('DISCORD_GUILD_ID');

  const discordReady = Boolean(
    env.DISCORD_APPLICATION_ID?.trim() &&
      env.DISCORD_PUBLIC_KEY?.trim() &&
      env.DISCORD_BOT_TOKEN?.trim() &&
      env.DISCORD_SUPPORT_CHANNEL_ID?.trim(),
  );
  if (discordReady && !env.GUARD_TOKEN?.trim()) recommendedMissing.push('GUARD_TOKEN');

  return c.json({
    stats,
    integrations: {
      adminConfigured: hasConfiguredAdmin(env),
      paymentsMode: paymentsMode(env),
      paymentsReady: stripeReady(env),
      discordReady,
      staffRole: Boolean(env.DISCORD_STAFF_ROLE_ID?.trim()),
      ordersChannel: Boolean(env.DISCORD_ORDERS_CHANNEL_ID?.trim()),
      discordInviteUrl: safeInviteUrl(env),
      missing,
      recommendedMissing,
      baseUrl: base,
      webhookUrl: `${base}/api/stripe/webhook`,
      interactionsUrl: `${base}/api/discord/interactions`,
      adminUrl: `${base}/admin`,
      storeUrl: base,
    },
    orders: orders.map((order) => adminOrder(order as OrderWithProduct)),
    tickets,
    products,
    guard,
    coupons,
    reviews,
  });
});

app.get('/api/admin/tickets/:ref', async (c) => {
  const ref = normalizeTicketRef(c.req.param('ref'));
  const ticket = await getTicketByRef(c.env.DB, ref);
  if (!ticket) return fail(404, 'Ticket not found.');
  const [messages, orders] = await Promise.all([
    getTicketMessages(c.env.DB, ticket.id),
    getTicketOrders(c.env.DB, ticket),
  ]);
  const origin = new URL(c.req.url).origin;
  return c.json({
    ticket: publicTicket(ticket),
    messages: messages.map(publicMessage),
    orders: orders.map(adminOrder),
    ticketUrl: ticketThreadUrl(c.env, ticket, origin),
  });
});

app.post('/api/admin/tickets/:ref/reply', async (c) => {
  const ref = normalizeTicketRef(c.req.param('ref'));
  const ticket = await getTicketByRef(c.env.DB, ref);
  if (!ticket) return fail(404, 'Ticket not found.');
  const body = await readJson<{ message?: unknown }>(c);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (message.length < 1) return fail(400, 'Write a reply first.');
  if (message.length > 4000) return fail(400, 'Keep the reply under 4000 characters.');

  const origin = new URL(c.req.url).origin;
  const saved = await addTicketMessage(c.env.DB, ticket.id, 'staff', 'Extended Support', message, 0);
  let updated = ticket;
  if (ticket.status === 'open') {
    updated = (await updateTicket(c.env.DB, ticket.id, { status: 'in_progress' })) ?? ticket;
  }
  const dmSent = await sendStaffReplyDm(c.env, updated, message, origin);
  if (dmSent) {
    await c.env.DB.prepare('UPDATE ticket_messages SET delivered = 1 WHERE id = ?').bind(saved.id).run();
  }
  await refreshTicketMessage(c.env, updated, origin);

  const [messages, freshTicket] = await Promise.all([
    getTicketMessages(c.env.DB, ticket.id),
    getTicketByRef(c.env.DB, ticket.ticket_ref),
  ]);
  return c.json({
    ok: true,
    dmSent,
    ticket: publicTicket(freshTicket ?? updated),
    messages: messages.map(publicMessage),
  });
});

app.patch('/api/admin/tickets/:ref', async (c) => {
  const ref = normalizeTicketRef(c.req.param('ref'));
  const ticket = await getTicketByRef(c.env.DB, ref);
  if (!ticket) return fail(404, 'Ticket not found.');
  const body = await readJson<{ status?: unknown }>(c);
  const status = body?.status;
  if (status !== 'open' && status !== 'in_progress' && status !== 'closed') {
    return fail(400, 'Choose a valid ticket status.');
  }
  if (ticket.status === status) {
    return c.json({ ok: true, ticket: publicTicket(ticket) });
  }
  const updated = await updateTicket(c.env.DB, ticket.id, { status });
  if (!updated) return fail(500, 'Could not update the ticket.');
  const label = status === 'in_progress' ? 'in progress' : status;
  await addTicketMessage(c.env.DB, ticket.id, 'system', 'Support', `Status changed to ${label}.`);
  const origin = new URL(c.req.url).origin;
  await refreshTicketMessage(c.env, updated, origin);
  if (status === 'closed') await archiveTicketThread(c.env, updated.thread_id);
  return c.json({ ok: true, ticket: publicTicket((await getTicketByRef(c.env.DB, ticket.ticket_ref)) ?? updated) });
});

app.patch('/api/admin/guard', async (c) => {
  const body = await readJson<Record<string, unknown>>(c);
  if (!body) return fail(400, 'Invalid request.');
  try {
    await saveGuardSettings(c.env, body);
    return c.json({ ok: true, message: 'Server guard settings saved.' });
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : 'Could not save server guard settings.');
  }
});

app.post('/api/admin/guard/panel', async (c) => {
  const body = (await readJson<{ guildId?: unknown }>(c)) ?? {};
  const guildId = await resolveGuildId(c.env, c.env.DB, body.guildId);
  if (!isDiscordId(guildId)) return fail(400, 'Enter your Discord server ID and save it first.');
  try {
    const result = await postVerificationPanel(c.env, guildId);
    return c.json(result);
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : 'Could not post the verification panel.');
  }
});

app.post('/api/admin/guard/lockdown', async (c) => {
  const body = await readJson<{ guildId?: unknown; enabled?: unknown }>(c);
  if (!body || typeof body.enabled !== 'boolean') return fail(400, 'Choose lockdown on or off.');
  const guildId = await resolveGuildId(c.env, c.env.DB, body.guildId);
  if (!isDiscordId(guildId)) return fail(400, 'Enter your Discord server ID and save it first.');
  try {
    const result = await setLockdownMode(c.env, guildId, body.enabled, 'Owner console');
    return c.json({ ok: true, message: result.message, failed: result.failed });
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : 'Lockdown failed.');
  }
});

app.post('/api/admin/guard/scan', async (c) => {
  const body = (await readJson<{ guildId?: unknown }>(c)) ?? {};
  const guildId = await resolveGuildId(c.env, c.env.DB, body.guildId);
  if (!isDiscordId(guildId)) return fail(400, 'Enter your Discord server ID and save it first.');
  try {
    const result = await scanGuildAuditLog(c.env, guildId);
    return c.json({ ok: true, ...result });
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : 'Could not scan the audit log.');
  }
});

app.patch('/api/admin/licenses/:key', async (c) => {
  const body = await readJson<{ action?: unknown }>(c);
  const action = body?.action;
  if (action !== 'revoke' && action !== 'restore' && action !== 'reset-hwid') {
    return fail(400, 'Choose a valid license action.');
  }
  const result = await applyLicenseAdminAction(c.env.DB, c.req.param('key'), action as LicenseAdminAction);
  if (!result.ok) return fail(result.status, result.error);
  return c.json({ ok: true, message: result.message, order: adminOrder(result.order) });
});

app.patch('/api/admin/products/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return fail(400, 'Invalid product.');
  const body = await readJson<{ downloadUrl?: unknown; fulfillmentNote?: unknown; loaderVersion?: unknown }>(c);
  if (!body) return fail(400, 'Invalid request.');

  let downloadUrl = typeof body.downloadUrl === 'string' ? body.downloadUrl.trim() : '';
  if (downloadUrl.length > 0) {
    try {
      const parsed = new URL(downloadUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return fail(400, 'Download URL must start with https:// or http://.');
      }
    } catch {
      return fail(400, 'Enter a valid download URL, or leave it empty.');
    }
    if (downloadUrl.length > 500) return fail(400, 'Keep the download URL under 500 characters.');
  }
  const fulfillmentNote =
    typeof body.fulfillmentNote === 'string' ? body.fulfillmentNote.trim() : '';
  if (fulfillmentNote.length > 500) return fail(400, 'Keep the delivery note under 500 characters.');
  let loaderVersion: string | null | undefined;
  if (body.loaderVersion !== undefined) {
    const raw = typeof body.loaderVersion === 'string' ? body.loaderVersion.trim() : '';
    if (raw.length > 20) return fail(400, 'Keep the loader version under 20 characters.');
    loaderVersion = raw || null;
  }

  const product = await updateProductFulfillment(c.env.DB, id, {
    downloadUrl: downloadUrl || null,
    fulfillmentNote: truncateText(fulfillmentNote, 500) || null,
  });
  if (!product) return fail(404, 'Product not found.');
  if (loaderVersion !== undefined) {
    await c.env.DB.prepare('UPDATE products SET loader_version = ? WHERE id = ?').bind(loaderVersion, id).run();
  }
  const fresh = loaderVersion !== undefined ? await getProduct(c.env.DB, id) : product;
  return c.json({ ok: true, product: fresh ?? product });
});

app.post('/api/admin/coupons', async (c) => {
  const body = await readJson<{
    code?: unknown;
    percentOff?: unknown;
    amountOffCents?: unknown;
    maxUses?: unknown;
    expiresAt?: unknown;
    note?: unknown;
  }>(c);
  if (!body) return fail(400, 'Invalid request.');
  const percentOff = Number(body.percentOff);
  const amountOffCents = Number(body.amountOffCents);
  const maxUses = Number(body.maxUses);
  try {
    const coupon = await createCoupon(c.env.DB, {
      code: typeof body.code === 'string' ? body.code : undefined,
      percentOff: Number.isFinite(percentOff) && percentOff > 0 ? percentOff : null,
      amountOffCents: Number.isFinite(amountOffCents) && amountOffCents > 0 ? amountOffCents : null,
      maxUses: Number.isFinite(maxUses) && maxUses > 0 ? maxUses : null,
      expiresAt: typeof body.expiresAt === 'string' && body.expiresAt.trim() ? body.expiresAt.trim() : null,
      note: typeof body.note === 'string' ? body.note : null,
    });
    return c.json({ ok: true, coupon });
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : 'Could not create the coupon.');
  }
});

app.patch('/api/admin/coupons/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return fail(400, 'Invalid coupon.');
  const body = await readJson<{ active?: unknown }>(c);
  if (!body || typeof body.active !== 'boolean') return fail(400, 'Choose active or inactive.');
  const coupon = await setCouponActive(c.env.DB, id, body.active);
  if (!coupon) return fail(404, 'Coupon not found.');
  return c.json({ ok: true, coupon });
});

app.delete('/api/admin/coupons/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return fail(400, 'Invalid coupon.');
  const deleted = await deleteCoupon(c.env.DB, id);
  if (!deleted) return fail(404, 'Coupon not found.');
  return c.json({ ok: true });
});

app.patch('/api/admin/reviews/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return fail(400, 'Invalid review.');
  const body = await readJson<{ hidden?: unknown }>(c);
  if (!body || typeof body.hidden !== 'boolean') return fail(400, 'Choose hidden or visible.');
  const review = await setReviewHidden(c.env.DB, id, body.hidden);
  if (!review) return fail(404, 'Review not found.');
  return c.json({ ok: true, review });
});

app.all('*', (c) => {
  if (c.req.path.startsWith('/api/')) return fail(404, 'Not found.');
  return c.env.ASSETS.fetch(c.req.raw);
});

app.notFound((c) => fail(404, 'Not found.'));
app.onError((error, c) => {
  console.error('Unhandled API error:', error instanceof Error ? error.message : 'unknown error');
  return fail(500, 'Something went wrong. Please try again.');
});

export default app;
