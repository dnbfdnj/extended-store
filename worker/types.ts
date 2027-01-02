export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;

  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  PUBLIC_APP_URL?: string;

  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_API_BASE?: string;
  DEMO_CHECKOUT?: string;

  DISCORD_APPLICATION_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_SUPPORT_CHANNEL_ID?: string;
  DISCORD_ORDERS_CHANNEL_ID?: string;
  DISCORD_STAFF_ROLE_ID?: string;
  DISCORD_CUSTOMER_ROLE_ID?: string;
  DISCORD_GUILD_ID?: string;
  DISCORD_INVITE_URL?: string;
  DISCORD_API_BASE?: string;
  GUARD_TOKEN?: string;
}

export interface ProductPlan {
  id: number;
  product_id: number;
  slug: string;
  label: string;
  duration_label: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  currency: string;
  badge: string | null;
  active: number;
  sort_order: number;
}

export interface Product {
  id: number;
  slug: string;
  name: string;
  tier_label: string;
  tagline: string;
  description: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  currency: string;
  duration_label: string;
  features: string[];
  badge: string | null;
  accent: string | null;
  download_url: string | null;
  fulfillment_note: string | null;
  bundle: number;
  loader_version: string | null;
  active: number;
  sort_order: number;
  plans: ProductPlan[];
}

export interface OrderRow {
  id: number;
  order_ref: string;
  access_token: string;
  email: string;
  product_id: number;
  product_name: string;
  tier_label: string;
  amount_cents: number;
  currency: string;
  status: 'pending' | 'paid' | 'canceled' | 'failed';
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
  discord_user_id: string | null;
  discord_username: string | null;
  discount_cents: number;
  coupon_code: string | null;
  referral_code: string | null;
  license_hwid_reset_at: string | null;
  discord_role_granted: number;
  created_at: string;
  paid_at: string | null;
}

export interface OrderWithProduct extends OrderRow {
  download_url: string | null;
  fulfillment_note: string | null;
  product_slug: string | null;
  product_bundle: number | null;
  loader_version: string | null;
}

export interface TicketRow {
  id: number;
  ticket_ref: string;
  access_token: string;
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
  thread_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewRow {
  id: number;
  order_id: number;
  product_id: number;
  product_name: string;
  product_slug: string | null;
  author_name: string;
  rating: number;
  body: string;
  hidden: number;
  created_at: string;
}

export interface CouponRow {
  id: number;
  code: string;
  percent_off: number | null;
  amount_off_cents: number | null;
  active: number;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  note: string | null;
  created_at: string;
}

export interface RenewalRow {
  id: number;
  renewal_ref: string;
  order_id: number;
  kind: 'renew' | 'upgrade';
  plan_slug: string;
  plan_label: string;
  days: number;
  amount_cents: number;
  currency: string;
  status: 'pending' | 'paid' | 'canceled';
  provider_session_id: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface ReferralCodeRow {
  code: string;
  discord_user_id: string;
  discord_username: string | null;
  uses: number;
  created_at: string;
}

export interface TicketMessage {
  id: number;
  ticket_id: number;
  author_type: 'customer' | 'staff' | 'system';
  author_name: string | null;
  body: string;
  delivered: number;
  created_at: string;
}

export type PublicTicket = Omit<TicketRow, 'access_token'>;

export interface GuildSettings {
  guild_id: string;
  guild_name: string | null;
  guild_owner_id: string | null;
  verify_channel_id: string | null;
  verify_message_id: string | null;
  verified_role_id: string | null;
  unverified_role_id: string | null;
  verify_mode: 'standard' | 'purchase';
  min_account_age_days: number;
  log_channel_id: string | null;
  guard_enabled: number;
  guard_action_limit: number;
  guard_window_seconds: number;
  guard_punishment: 'strip' | 'lockdown';
  guard_whitelist: string;
  guard_trusted_roles: string;
  guard_cursor: string | null;
  guard_snapshot: string | null;
  lockdown: number;
  lockdown_at: string | null;
  updated_at: string;
}

export interface VerificationChallengeRow {
  id: number;
  code_hash: string;
  discord_user_id: string;
  discord_username: string | null;
  guild_id: string | null;
  mode: 'standard' | 'purchase';
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface GuardEventRow {
  id: number;
  guild_id: string;
  executor_id: string | null;
  executor_name: string | null;
  action: string;
  target: string | null;
  points: number;
  outcome: string;
  detail: string | null;
  created_at: string;
}

export interface GuardRuntimeRow {
  id: number;
  last_heartbeat_at: string | null;
  bot_user_id: string | null;
  bot_username: string | null;
  intents: number | null;
  last_error: string | null;
}
