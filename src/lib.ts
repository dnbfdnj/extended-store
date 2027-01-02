export interface AppConfig {
  paymentsMode: 'stripe' | 'demo';
  checkoutOpen: boolean;
  stripeTestMode?: boolean;
  discordConfigured: boolean;
  discordLinkEnabled?: boolean;
  referralPercent?: number;
  discordInviteUrl: string | null;
  storeUrl: string;
}

export interface GameStatus {
  game: 'fortnite' | 'rust' | 'minecraft' | 'roblox';
  label: string;
  status: 'undetectable' | 'risk' | 'detected';
  statusLabel: string;
  emoji: string;
  note: string | null;
  updatedAt: string | null;
}

export interface StatusResponse {
  statuses: GameStatus[];
  online: Record<string, number>;
  updatedAt: string;
}

export interface ReviewPublic {
  id: number;
  author_name: string;
  product_name: string;
  product_slug?: string | null;
  rating: number;
  body: string;
  created_at: string;
}

export interface ReviewsResponse {
  reviews: ReviewPublic[];
  summary: { count: number; average: number };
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

export interface ProductPlan {
  id: number;
  product_id: number;
  slug: string;
  label: string;
  duration_label: string;
  price_cents: number;
  compare_at_price_cents?: number | null;
  currency: string;
  badge: string | null;
  active?: number;
  sort_order?: number;
}

export interface Product {
  id: number;
  slug: string;
  name: string;
  tier_label: string;
  tagline: string;
  description: string;
  price_cents: number;
  compare_at_price_cents?: number | null;
  currency: string;
  duration_label: string;
  features: string[];
  badge: string | null;
  accent: string | null;
  active?: number;
  sort_order?: number;
  download_url?: string | null;
  fulfillment_note?: string | null;
  bundle?: number;
  loader_version?: string | null;
  plans: ProductPlan[];
}

export interface Giveaway {
  id: number;
  title: string;
  prize: string;
  description: string;
  winnersCount: number;
  status: 'active' | 'ended';
  endsAt: string;
  createdAt: string;
  endedAt: string | null;
  entries: number;
  winners: Array<{ username: string }>;
}

export interface PublicOrder {
  orderRef: string;
  email: string;
  productName: string;
  tierLabel: string;
  amountCents: number;
  planValueCents?: number;
  currency: string;
  status: 'pending' | 'paid' | 'canceled' | 'failed';
  licenseKey: string | null;
  linkCode: string | null;
  downloadUrl: string | null;
  fulfillmentNote: string | null;
  discordLinked: boolean;
  productSlug: string | null;
  licenseExpiresAt: string | null;
  licenseDaysLeft: number | null;
  licenseStatus: 'active' | 'revoked';
  licenseHwid: string | null;
  hwidResetAt: string | null;
  discordUsername: string | null;
  discordRoleGranted: boolean;
  loaderVersion: string | null;
  review: { rating: number; body: string; created_at: string } | null;
  createdAt: string;
  paidAt: string | null;
}

export interface OrderLookupResponse {
  status: 'pending' | 'paid' | 'canceled' | 'failed';
  order?: PublicOrder;
  token?: string;
  appUrl?: string;
}

export interface TicketMessage {
  id: number;
  author_type: 'customer' | 'staff' | 'system';
  author_name: string | null;
  body: string;
  delivered: number;
  created_at: string;
}

export interface PublicTicket {
  ticketRef: string;
  subject: string;
  status: 'open' | 'in_progress' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export interface AdminOrder {
  id: number;
  order_ref: string;
  email: string;
  product_id: number;
  product_name: string;
  product_slug?: string | null;
  tier_label: string;
  amount_cents: number;
  currency: string;
  status: string;
  provider: string;
  provider_session_id: string | null;
  provider_payment_id: string | null;
  license_key: string | null;
  license_days: number | null;
  license_expires_at: string | null;
  license_status: 'active' | 'revoked';
  license_hwid: string | null;
  license_activated_at: string | null;
  license_last_seen_at: string | null;
  link_code: string | null;
  linkCode: string;
  discord_user_id: string | null;
  discord_username: string | null;
  created_at: string;
  paid_at: string | null;
  download_url: string | null;
  fulfillment_note: string | null;
  discount_cents?: number;
  coupon_code?: string | null;
  referral_code?: string | null;
  license_hwid_reset_at?: string | null;
  discord_role_granted?: number;
}

export interface AdminCoupon {
  id: number;
  code: string;
  percent_off: number | null;
  amount_off_cents: number | null;
  active: number | boolean;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  note: string | null;
  created_at: string;
}

export interface AdminReview {
  id: number;
  order_id: number;
  order_ref: string | null;
  product_name: string;
  author_name: string;
  rating: number;
  body: string;
  hidden: number | boolean;
  created_at: string;
}

export interface AdminTicket {
  id: number;
  ticket_ref: string;
  subject: string;
  status: 'open' | 'in_progress' | 'closed';
  priority: string;
  source: string;
  email: string | null;
  discord_user_id: string | null;
  discord_username: string | null;
  order_ref: string | null;
  assigned_to: string | null;
  discord_channel_id: string | null;
  discord_message_id: string | null;
  created_at: string;
  updated_at: string;
  message_count: number;
  last_message: string | null;
  last_author_type: string | null;
}

export interface AdminIntegrations {
  adminConfigured: boolean;
  paymentsMode: 'stripe' | 'demo';
  paymentsReady: boolean;
  discordReady: boolean;
  staffRole: boolean;
  ordersChannel: boolean;
  discordInviteUrl: string | null;
  missing: string[];
  recommendedMissing: string[];
  baseUrl: string;
  webhookUrl: string;
  interactionsUrl: string;
  adminUrl: string;
  storeUrl: string;
}

export interface GuardSettingsView {
  guildId: string;
  guildName: string | null;
  ownerId: string | null;
  verifyChannelId: string;
  verifyMessageId: string;
  verifiedRoleId: string;
  unverifiedRoleId: string;
  verifyMode: 'standard' | 'purchase';
  minAccountAgeDays: number;
  logChannelId: string;
  guardEnabled: boolean;
  guardActionLimit: number;
  guardWindowSeconds: number;
  guardPunishment: 'strip' | 'lockdown';
  guardWhitelist: string[];
  guardTrustedRoles: string[];
  lockdown: boolean;
  lockdownAt: string | null;
  cursorSet: boolean;
  updatedAt: string;
}

export interface DiscordRoleView {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed: boolean;
  dangerous: boolean;
  isEveryone: boolean;
}

export interface DiscordChannelView {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
}

export interface DiscordOverview {
  guildId: string;
  guildName: string | null;
  ownerId: string | null;
  botUserId: string | null;
  botName: string | null;
  botHighestPosition: number;
  channels: DiscordChannelView[];
  roles: DiscordRoleView[];
  error: string | null;
}

export interface GuardEventView {
  id: number;
  action: string;
  executorId: string | null;
  executorName: string | null;
  target: string | null;
  points: number;
  outcome: string;
  detail: string | null;
  createdAt: string;
}

export interface GuardOverview {
  settings: GuardSettingsView;
  runtime: {
    online: boolean;
    lastHeartbeatAt: string | null;
    botUserId: string | null;
    botUsername: string | null;
    intents: number | null;
    lastError: string | null;
  };
  events: GuardEventView[];
  discord: DiscordOverview | null;
  flags: {
    botToken: boolean;
    guardToken: boolean;
    guildId: boolean;
    liveGuardOnline: boolean;
  };
}

interface VerifyPeekBase {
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

export type VerifyChallengeResponse =
  | ({ ok: true } & VerifyPeekBase)
  | { ok: false; reason: 'invalid' | 'expired' | 'used' | 'not_configured'; message: string };

export interface VerifyCompleteResponse {
  ok: true;
  username: string;
  guildName: string | null;
  mode: 'standard' | 'purchase';
  orderRef: string | null;
  warning: string | null;
}

export interface AdminData {
  stats: {
    revenueCents: number;
    paidOrders: number;
    openTickets: number;
    customers: number;
  };
  integrations: AdminIntegrations;
  orders: AdminOrder[];
  tickets: AdminTicket[];
  products: Product[];
  guard: GuardOverview;
  coupons: AdminCoupon[];
  reviews: AdminReview[];
}

export interface TicketDetail {
  ticket: Omit<AdminTicket, 'message_count' | 'last_message' | 'last_author_type'>;
  messages: TicketMessage[];
  orders: AdminOrder[];
  ticketUrl: string;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers,
  });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : 'Request failed. Please try again.';
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export function postJson<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export function formatMoney(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
  }).format(cents / 100);
}

export function priceIsPending(cents: number): boolean {
  return !Number.isFinite(cents) || cents <= 0;
}

export function formatPrice(cents: number, currency = 'USD'): string {
  return priceIsPending(cents) ? 'Pricing soon' : formatMoney(cents, currency);
}

export function salePercent(item: {
  price_cents: number;
  compare_at_price_cents?: number | null;
}): number {
  const was = Number(item.compare_at_price_cents ?? 0);
  if (!Number.isFinite(was) || was <= item.price_cents || item.price_cents <= 0) return 0;
  return Math.round((1 - item.price_cents / was) * 100);
}

export function formatDate(value: string | null | undefined, withTime = true): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

export function priceSuffix(item: { duration_label: string }): string {
  const label = item.duration_label.toLowerCase();
  return label === 'lifetime' || label === 'one-time' ? 'one time' : `/ ${label}`;
}

export function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    paid: 'Paid',
    pending: 'Pending',
    canceled: 'Canceled',
    failed: 'Failed',
    open: 'Open',
    in_progress: 'In progress',
    closed: 'Closed',
  };
  return labels[status] ?? status;
}

export type LicenseState = 'active' | 'unused' | 'expired' | 'revoked';

export function licenseState(
  order: Pick<AdminOrder, 'license_status' | 'license_expires_at' | 'license_activated_at'>,
  now = Date.now(),
): LicenseState {
  if (order.license_status === 'revoked') return 'revoked';
  if (order.license_expires_at) {
    const expires = Date.parse(order.license_expires_at);
    if (Number.isFinite(expires) && expires <= now) return 'expired';
  }
  if (!order.license_activated_at) return 'unused';
  return 'active';
}

export function licenseDaysLeft(expiresAt: string | null, now = Date.now()): number | null {
  if (!expiresAt) return null;
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return null;
  return Math.max(0, Math.ceil((expires - now) / 86_400_000));
}

export function licenseStateLabel(state: LicenseState): string {
  const labels: Record<LicenseState, string> = {
    active: 'Active',
    unused: 'Unused',
    expired: 'Expired',
    revoked: 'Revoked',
  };
  return labels[state];
}

export async function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall through to the legacy path.
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) throw new Error('Copy failed');
}
