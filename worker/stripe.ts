import { timingSafeEqual, truncateText } from './db';
import type { Env, OrderRow, Product, ProductPlan } from './types';

export type PaymentsMode = 'stripe' | 'demo';

export function paymentsMode(env: Env): PaymentsMode {
  return env.STRIPE_SECRET_KEY?.trim() ? 'stripe' : 'demo';
}

// Card checkout opens only when Stripe can create a session and the webhook can
// mark the order paid. Without the webhook secret, buyers could pay with no key.
export function stripeReady(env: Env): boolean {
  return paymentsMode(env) === 'stripe' && Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());
}

export function checkoutOpen(env: Env): boolean {
  return stripeReady(env) || (paymentsMode(env) === 'demo' && env.DEMO_CHECKOUT === '1');
}

export function appBase(env: Env, origin: string): string {
  return (env.PUBLIC_APP_URL || origin).replace(/\/+$/, '');
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createStripeCheckoutSession(
  env: Env,
  product: Product,
  plan: ProductPlan,
  order: OrderRow,
  origin: string,
): Promise<{ id: string; url: string }> {
  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) throw new Error('Stripe is not configured');

  const base = appBase(env, origin);
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('customer_email', order.email);
  params.set('client_reference_id', order.order_ref);
  params.set('success_url', `${base}/order/success?session_id={CHECKOUT_SESSION_ID}`);
  params.set('cancel_url', `${base}/#licenses`);
  params.set('line_items[0][quantity]', '1');
  const currency = plan.currency || product.currency;
  params.set('line_items[0][price_data][currency]', currency.toLowerCase());
  params.set('line_items[0][price_data][unit_amount]', String(plan.price_cents));
  params.set(
    'line_items[0][price_data][product_data][name]',
    `${product.name} ${product.tier_label} — ${plan.label}`,
  );
  params.set(
    'line_items[0][price_data][product_data][description]',
    truncateText(`${product.tagline} ${plan.label} license (${plan.duration_label}).`, 220),
  );
  params.set('metadata[order_ref]', order.order_ref);
  params.set('metadata[order_id]', String(order.id));
  params.set('payment_intent_data[metadata][order_ref]', order.order_ref);
  params.set('payment_intent_data[metadata][order_id]', String(order.id));

  const apiBase = (env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/+$/, '');
  const response = await fetch(`${apiBase}/v1/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `checkout-${order.order_ref}`,
    },
    body: params.toString(),
  });

  const data = (await response.json().catch(() => null)) as
    | { id?: string; url?: string; error?: { message?: string } }
    | null;
  if (!response.ok || !data?.id || !data.url) {
    const detail = data?.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`Stripe Checkout failed: ${detail}`);
  }
  return { id: data.id, url: data.url };
}

export interface StripeEvent {
  id: string;
  type: string;
  data: {
    object: {
      id?: string;
      payment_status?: string;
      payment_intent?: string | null;
      status?: string;
      client_reference_id?: string | null;
      metadata?: Record<string, string>;
    };
  };
}

export async function verifyStripeWebhook(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string | undefined,
): Promise<StripeEvent | null> {
  if (!signatureHeader || !secret) return null;
  const parts = signatureHeader.split(',').map((part) => part.trim());
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of parts) {
    const [key, value] = part.split('=');
    if (key === 't') timestamp = value ?? '';
    if (key === 'v1' && value) signatures.push(value);
  }
  if (!timestamp || signatures.length === 0) return null;
  const timestampNumber = Number(timestamp);
  if (!Number.isFinite(timestampNumber)) return null;
  if (Math.abs(Date.now() / 1000 - timestampNumber) > 300) return null;

  const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  if (!signatures.some((candidate) => timingSafeEqual(candidate, expected))) return null;

  try {
    const event = JSON.parse(rawBody) as StripeEvent;
    if (!event || typeof event.type !== 'string' || !event.data?.object) return null;
    return event;
  } catch {
    return null;
  }
}
