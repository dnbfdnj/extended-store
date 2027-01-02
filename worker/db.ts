import type {
  OrderRow,
  OrderWithProduct,
  Product,
  ProductPlan,
  PublicTicket,
  TicketMessage,
  TicketRow,
} from './types';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    tier_label TEXT NOT NULL,
    tagline TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    price_cents INTEGER NOT NULL,
    compare_at_price_cents INTEGER,
    currency TEXT NOT NULL DEFAULT 'USD',
    duration_label TEXT NOT NULL DEFAULT '',
    features TEXT NOT NULL DEFAULT '[]',
    badge TEXT,
    accent TEXT,
    download_url TEXT,
    fulfillment_note TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS product_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    slug TEXT NOT NULL,
    label TEXT NOT NULL,
    duration_label TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    compare_at_price_cents INTEGER,
    currency TEXT NOT NULL DEFAULT 'USD',
    badge TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(product_id, slug),
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_product_plans_product ON product_plans(product_id)`,
  `CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_ref TEXT NOT NULL UNIQUE,
    access_token TEXT NOT NULL,
    email TEXT NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    tier_label TEXT NOT NULL DEFAULT '',
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'pending',
    provider TEXT NOT NULL DEFAULT 'demo',
    provider_session_id TEXT,
    provider_payment_id TEXT,
    license_key TEXT UNIQUE,
    license_days INTEGER,
    license_expires_at TEXT,
    license_status TEXT NOT NULL DEFAULT 'active',
    license_hwid TEXT,
    license_activated_at TEXT,
    license_last_seen_at TEXT,
    link_code TEXT UNIQUE,
    discord_user_id TEXT,
    discord_username TEXT,
    created_at TEXT NOT NULL,
    paid_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_discord ON orders(discord_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_session ON orders(provider_session_id)`,
  `CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_ref TEXT NOT NULL UNIQUE,
    access_token TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    priority TEXT NOT NULL DEFAULT 'normal',
    source TEXT NOT NULL DEFAULT 'web',
    email TEXT,
    discord_user_id TEXT,
    discord_username TEXT,
    order_ref TEXT,
    assigned_to TEXT,
    discord_channel_id TEXT,
    discord_message_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tickets_discord ON tickets(discord_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status)`,
  `CREATE TABLE IF NOT EXISTS ticket_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    author_type TEXT NOT NULL,
    author_name TEXT,
    body TEXT NOT NULL,
    delivered INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages(ticket_id)`,
  `CREATE TABLE IF NOT EXISTS giveaways (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT,
    title TEXT NOT NULL,
    prize TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    winners_count INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active',
    ends_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    ended_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_giveaways_status ON giveaways(status, ends_at)`,
  `CREATE TABLE IF NOT EXISTS giveaway_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    giveaway_id INTEGER NOT NULL,
    discord_user_id TEXT NOT NULL,
    discord_username TEXT NOT NULL,
    entered_at TEXT NOT NULL,
    UNIQUE(giveaway_id, discord_user_id),
    FOREIGN KEY (giveaway_id) REFERENCES giveaways(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_giveaway_entries_giveaway ON giveaway_entries(giveaway_id)`,
  `CREATE TABLE IF NOT EXISTS giveaway_winners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    giveaway_id INTEGER NOT NULL,
    discord_user_id TEXT NOT NULL,
    discord_username TEXT NOT NULL,
    picked_at TEXT NOT NULL,
    UNIQUE(giveaway_id, discord_user_id),
    FOREIGN KEY (giveaway_id) REFERENCES giveaways(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    first_at TEXT NOT NULL,
    locked_until TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS license_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_hash TEXT NOT NULL UNIQUE,
    license_key TEXT NOT NULL,
    hwid TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_license_sessions_key ON license_sessions(license_key)`,
  `CREATE INDEX IF NOT EXISTS idx_license_sessions_expires ON license_sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS license_attempts (
    ip TEXT PRIMARY KEY,
    failures INTEGER NOT NULL DEFAULT 0,
    first_at TEXT NOT NULL,
    locked_until TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS guild_settings (
    guild_id TEXT PRIMARY KEY,
    guild_name TEXT,
    guild_owner_id TEXT,
    verify_channel_id TEXT,
    verify_message_id TEXT,
    verified_role_id TEXT,
    unverified_role_id TEXT,
    verify_mode TEXT NOT NULL DEFAULT 'standard',
    min_account_age_days INTEGER NOT NULL DEFAULT 7,
    log_channel_id TEXT,
    guard_enabled INTEGER NOT NULL DEFAULT 1,
    guard_action_limit INTEGER NOT NULL DEFAULT 4,
    guard_window_seconds INTEGER NOT NULL DEFAULT 60,
    guard_punishment TEXT NOT NULL DEFAULT 'strip',
    guard_whitelist TEXT NOT NULL DEFAULT '[]',
    guard_trusted_roles TEXT NOT NULL DEFAULT '[]',
    guard_cursor TEXT,
    guard_snapshot TEXT,
    lockdown INTEGER NOT NULL DEFAULT 0,
    lockdown_at TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS verification_challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code_hash TEXT NOT NULL UNIQUE,
    discord_user_id TEXT NOT NULL,
    discord_username TEXT,
    guild_id TEXT,
    mode TEXT NOT NULL DEFAULT 'standard',
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_verification_challenges_user ON verification_challenges(discord_user_id)`,
  `CREATE TABLE IF NOT EXISTS verifications (
    guild_id TEXT NOT NULL,
    discord_user_id TEXT NOT NULL,
    discord_username TEXT,
    mode TEXT NOT NULL DEFAULT 'standard',
    order_ref TEXT,
    verified_at TEXT NOT NULL,
    PRIMARY KEY (guild_id, discord_user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS guard_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    executor_id TEXT,
    executor_name TEXT,
    action TEXT NOT NULL,
    target TEXT,
    points INTEGER NOT NULL DEFAULT 0,
    outcome TEXT NOT NULL DEFAULT 'logged',
    detail TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_guard_events_guild ON guard_events(guild_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_guard_events_executor ON guard_events(guild_id, executor_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS guard_runtime (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_heartbeat_at TEXT,
    bot_user_id TEXT,
    bot_username TEXT,
    intents INTEGER,
    last_error TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL UNIQUE,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    author_name TEXT NOT NULL,
    rating INTEGER NOT NULL,
    body TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id, hidden, created_at)`,
  `CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    percent_off INTEGER,
    amount_off_cents INTEGER,
    active INTEGER NOT NULL DEFAULT 1,
    max_uses INTEGER,
    uses INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS referral_codes (
    code TEXT PRIMARY KEY,
    discord_user_id TEXT NOT NULL UNIQUE,
    discord_username TEXT,
    uses INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS referral_redemptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL,
    order_id INTEGER NOT NULL UNIQUE,
    referrer_id TEXT NOT NULL,
    reward_coupon TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS renewals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    renewal_ref TEXT NOT NULL UNIQUE,
    order_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'renew',
    plan_slug TEXT NOT NULL,
    plan_label TEXT NOT NULL,
    days INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'pending',
    provider_session_id TEXT,
    created_at TEXT NOT NULL,
    paid_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_renewals_order ON renewals(order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_renewals_session ON renewals(provider_session_id)`,
  `CREATE TABLE IF NOT EXISTS loader_heartbeats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    license_key TEXT NOT NULL,
    product_slug TEXT NOT NULL,
    hwid TEXT NOT NULL,
    version TEXT,
    state TEXT NOT NULL,
    error_code TEXT,
    message TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_loader_heartbeats_product ON loader_heartbeats(product_slug, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_loader_heartbeats_created ON loader_heartbeats(created_at)`,
  `CREATE TABLE IF NOT EXISTS license_notifications (
    order_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    PRIMARY KEY (order_id, kind)
  )`,
  `CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    code_verifier TEXT NOT NULL,
    order_id INTEGER,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS runtime_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`,
];

type SeedPlan = {
  slug: string;
  label: string;
  duration_label: string;
  price_cents: number;
  compare_at_price_cents: number;
  badge: string | null;
};

const GAME_PLANS = {
  fortnite: [
    { slug: '1-day', label: '1 Day', duration_label: '1 day', price_cents: 299, compare_at_price_cents: 499, badge: null },
    { slug: '3-day', label: '3 Days', duration_label: '3 days', price_cents: 599, compare_at_price_cents: 899, badge: null },
    { slug: '1-week', label: '1 Week', duration_label: '1 week', price_cents: 999, compare_at_price_cents: 1499, badge: null },
    { slug: '2-week', label: '2 Weeks', duration_label: '2 weeks', price_cents: 1499, compare_at_price_cents: 2299, badge: null },
    { slug: 'monthly', label: 'Monthly', duration_label: 'month', price_cents: 1899, compare_at_price_cents: 2999, badge: 'POPULAR' },
    { slug: 'lifetime', label: 'Lifetime', duration_label: 'lifetime', price_cents: 4799, compare_at_price_cents: 7999, badge: 'BEST VALUE' },
  ],
  rust: [
    { slug: '1-day', label: '1 Day', duration_label: '1 day', price_cents: 249, compare_at_price_cents: 399, badge: null },
    { slug: '3-day', label: '3 Days', duration_label: '3 days', price_cents: 549, compare_at_price_cents: 799, badge: null },
    { slug: '1-week', label: '1 Week', duration_label: '1 week', price_cents: 899, compare_at_price_cents: 1399, badge: null },
    { slug: '2-week', label: '2 Weeks', duration_label: '2 weeks', price_cents: 1299, compare_at_price_cents: 1999, badge: null },
    { slug: 'monthly', label: 'Monthly', duration_label: 'month', price_cents: 1699, compare_at_price_cents: 2699, badge: 'POPULAR' },
    { slug: 'lifetime', label: 'Lifetime', duration_label: 'lifetime', price_cents: 4199, compare_at_price_cents: 6999, badge: 'BEST VALUE' },
  ],
  minecraft: [
    { slug: '1-day', label: '1 Day', duration_label: '1 day', price_cents: 199, compare_at_price_cents: 299, badge: null },
    { slug: '3-day', label: '3 Days', duration_label: '3 days', price_cents: 399, compare_at_price_cents: 599, badge: null },
    { slug: '1-week', label: '1 Week', duration_label: '1 week', price_cents: 699, compare_at_price_cents: 999, badge: null },
    { slug: '2-week', label: '2 Weeks', duration_label: '2 weeks', price_cents: 999, compare_at_price_cents: 1599, badge: null },
    { slug: 'monthly', label: 'Monthly', duration_label: 'month', price_cents: 1299, compare_at_price_cents: 1999, badge: 'POPULAR' },
    { slug: 'lifetime', label: 'Lifetime', duration_label: 'lifetime', price_cents: 2999, compare_at_price_cents: 4999, badge: 'BEST VALUE' },
  ],
} satisfies Record<string, SeedPlan[]>;

const SEED_PRODUCTS = [
  {
    slug: 'fortnite-external',
    name: 'Fortnite',
    tier_label: 'External',
    tagline: 'External Fortnite tool. Built for the latest season.',
    description:
      'An external Fortnite tool from Extended. It runs beside the game, gets a fresh build after game patches, and comes with setup help in Discord. Pick a 1-day key up to lifetime access.',
    price_cents: 299,
    compare_at_price_cents: 499,
    currency: 'USD',
    duration_label: '1 day to lifetime',
    features: [
      'Player ESP with box, health and distance',
      'Aimbot with smooth aim and FOV control',
      'Loot, chest and vehicle markers',
      'Recoil and weapon helpers',
      'Stream-proof overlay with hotkeys',
      'Fresh build after Fortnite patches',
      'Setup guide and Discord support',
    ],
    badge: 'MOST POPULAR',
    accent: '#b26bff',
    fulfillment_note:
      'Join the Discord server, link this order, then open a ticket to get the build and setup help.',
    sort_order: 1,
    plans: GAME_PLANS.fortnite,
  },
  {
    slug: 'rust-external',
    name: 'Rust',
    tier_label: 'External',
    tagline: 'External Rust tool. Ready for wipe day.',
    description:
      'An external Rust tool from Extended. It runs beside the game, with fresh builds after Rust updates and direct help from our team. Pick a 1-day key up to lifetime access.',
    price_cents: 249,
    compare_at_price_cents: 399,
    currency: 'USD',
    duration_label: '1 day to lifetime',
    features: [
      'Player, sleeper and team ESP',
      'Aimbot with smoothing and FOV control',
      'Resource, crate and stash markers',
      'Recoil and ballistics helpers',
      'Raid and building helpers',
      'Fresh build after Rust patches',
      'Setup guide and Discord support',
    ],
    badge: null,
    accent: '#d06a3a',
    fulfillment_note:
      'Join the Discord server, link this order, then open a ticket to get the build and setup help.',
    sort_order: 2,
    plans: GAME_PLANS.rust,
  },
  {
    slug: 'minecraft-external',
    name: 'Minecraft',
    tier_label: 'External',
    tagline: 'External Minecraft tool. Simple and light.',
    description:
      'An external Minecraft tool from Extended for Java Edition. It runs beside the game, updates when Mojang ships a new release, and includes setup help. Pick a 1-day key up to lifetime access.',
    price_cents: 199,
    compare_at_price_cents: 299,
    currency: 'USD',
    duration_label: '1 day to lifetime',
    features: [
      'Player, mob and storage ESP',
      'Kill aura and reach helpers',
      'Auto-tool and fast-place helpers',
      'Base, portal and waypoint markers',
      'Light overlay for low-end PCs',
      'Fresh build after Minecraft releases',
      'Setup guide and Discord support',
    ],
    badge: null,
    accent: '#7bbf7b',
    fulfillment_note:
      'Join the Discord server, link this order, then open a ticket to get the build and setup help.',
    sort_order: 3,
    plans: GAME_PLANS.minecraft,
  },
  {
    slug: 'roblox-loader',
    name: 'Roblox',
    tier_label: 'Loader',
    tagline: 'The Extended loader for Roblox scripts. One-time purchase.',
    description:
      'The Extended loader for Roblox. Load and run your own scripts from one clean app. One cheap one-time purchase with no monthly fee, plus updates and setup help in Discord.',
    price_cents: 499,
    compare_at_price_cents: 799,
    currency: 'USD',
    duration_label: 'one-time',
    features: [
      'One-time purchase - no monthly fee',
      'Load and run your own Roblox scripts',
      'Clean one-click script loader',
      'Built-in script hub and quick inject',
      'Fresh build after Roblox releases',
      'Setup guide and Discord support',
    ],
    badge: null,
    accent: '#e05a5a',
    fulfillment_note:
      'Join the Discord server, link this order, then open a ticket to get the loader and setup help.',
    sort_order: 4,
    plans: [
      { slug: 'one-time', label: 'One-time', duration_label: 'one-time', price_cents: 499, compare_at_price_cents: 799, badge: 'ONE-TIME' },
    ] satisfies SeedPlan[],
  },
];

let schemaPromise: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = initSchema(db).catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

async function initSchema(db: D1Database): Promise<void> {
  await db.batch(SCHEMA.map((statement) => db.prepare(statement)));
  await ensureProductPriceColumn(db);
  await ensureOrderLicenseColumns(db);
  await ensureStoreFeatureColumns(db);
  await migrateOrderLicenses(db);
  await seedAllAccessBundle(db);

  // Carry databases created before the rebrand over to the Extended name.
  await db.batch([
    db.prepare(
      `UPDATE products SET slug = 'extended-30', name = 'EXTENDED',
         description = REPLACE(description, 'Veyra', 'Extended')
       WHERE slug = 'veyra-30' AND NOT EXISTS (SELECT 1 FROM products WHERE slug = 'extended-30')`,
    ),
    db.prepare(
      `UPDATE products SET slug = 'extended-90', name = 'EXTENDED',
         description = REPLACE(description, 'Veyra', 'Extended')
       WHERE slug = 'veyra-90' AND NOT EXISTS (SELECT 1 FROM products WHERE slug = 'extended-90')`,
    ),
    db.prepare(
      `UPDATE products SET slug = 'extended-private', name = 'EXTENDED PRIVATE',
         description = REPLACE(description, 'Veyra', 'Extended')
       WHERE slug = 'veyra-private' AND NOT EXISTS (SELECT 1 FROM products WHERE slug = 'extended-private')`,
    ),
    db.prepare(`UPDATE products SET name = 'EXTENDED' WHERE name = 'VEYRA'`),
    db.prepare(`UPDATE products SET name = 'EXTENDED PRIVATE' WHERE name = 'VEYRA PRIVATE'`),
    db.prepare(
      `UPDATE products SET description = REPLACE(description, 'Veyra', 'Extended') WHERE description LIKE '%Veyra%'`,
    ),
    db.prepare(
      `UPDATE orders SET product_name = REPLACE(REPLACE(product_name, 'VEYRA', 'EXTENDED'), 'Veyra', 'Extended')
       WHERE product_name LIKE '%VEYRA%' OR product_name LIKE '%Veyra%'`,
    ),
    db.prepare(
      `UPDATE orders SET license_key = 'EXTD-' || SUBSTR(license_key, 6) WHERE license_key LIKE 'VYRA-%'`,
    ),
    db.prepare(`UPDATE ticket_messages SET author_name = 'Extended Support' WHERE author_name = 'Veyra Support'`),
    db.prepare(`UPDATE products SET accent = '#b26bff' WHERE accent = '#c8ff3a'`),
  ]);

  // Clear the old placeholder prices once. New prices can be set later without being reset.
  const priceMarker = await db
    .prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20261230_pending_prices', ?)`)
    .bind(nowIso())
    .run();
  if (Number(priceMarker.meta.changes ?? 0) === 1) {
    await db
      .prepare(`UPDATE products SET price_cents = 0 WHERE slug IN ('extended-30', 'extended-90', 'extended-private')`)
      .run();
  }

  const count = await db.prepare('SELECT COUNT(*) AS n FROM products').first<{ n: number }>();
  const now = nowIso();

  if (!count || count.n === 0) {
    await db.batch(SEED_PRODUCTS.map((product) => insertProductStatement(db, product, now)));
    await ensureSeedPlans(db, now);
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20261231_newyear_products', ?)`).bind(now),
      db.prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20261231_license_plans', ?)`).bind(now),
    ]);
    return;
  }

  // One-time catalog move: hide the old generic plans and add the game products.
  // New prices can be changed later without being reset.
  const productMarker = await db
    .prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20261231_newyear_products', ?)`)
    .bind(now)
    .run();
  if (Number(productMarker.meta.changes ?? 0) === 1) {
    await db.batch([
      ...SEED_PRODUCTS.map((product) => insertProductStatement(db, product, now)),
      db.prepare(
        `UPDATE products SET active = 0 WHERE slug IN ('extended-30', 'extended-90', 'extended-private')`,
      ),
    ]);
  }

  // One-time catalog move: add license terms (1 day to lifetime) and richer product details.
  // Roblox keeps a single one-time plan. Prices can be changed later without being reset.
  const planMarker = await db
    .prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20261231_license_plans', ?)`)
    .bind(now)
    .run();
  if (Number(planMarker.meta.changes ?? 0) === 1) {
    await db.batch(
      SEED_PRODUCTS.map((product) =>
        db
          .prepare(
            `UPDATE products
             SET name = ?, tier_label = ?, tagline = ?, description = ?, price_cents = ?,
                 compare_at_price_cents = ?, currency = ?, duration_label = ?, features = ?, badge = ?,
                 accent = ?, fulfillment_note = ?, active = 1, sort_order = ?
             WHERE slug = ?`,
          )
          .bind(
            product.name,
            product.tier_label,
            product.tagline,
            product.description,
            product.price_cents,
            product.compare_at_price_cents,
            product.currency,
            product.duration_label,
            JSON.stringify(product.features),
            product.badge,
            product.accent,
            product.fulfillment_note,
            product.sort_order,
            product.slug,
          ),
      ),
    );
    await ensureSeedPlans(db, now);
  }
}

async function ensureSeedPlans(db: D1Database, now: string): Promise<void> {
  for (const product of SEED_PRODUCTS) {
    const row = await db
      .prepare('SELECT id FROM products WHERE slug = ?')
      .bind(product.slug)
      .first<{ id: number }>();
    if (!row) continue;
    const plans = product.plans as SeedPlan[];
    await db.batch(
      plans.map((plan, index) => upsertPlanStatement(db, row.id, plan, product.currency, index + 1, now)),
    );
  }
}

function upsertPlanStatement(
  db: D1Database,
  productId: number,
  plan: SeedPlan,
  currency: string,
  sortOrder: number,
  now: string,
) {
  return db
    .prepare(
      `INSERT INTO product_plans
        (product_id, slug, label, duration_label, price_cents, compare_at_price_cents, currency,
         badge, active, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(product_id, slug) DO UPDATE SET
         label = excluded.label,
         duration_label = excluded.duration_label,
         price_cents = excluded.price_cents,
         compare_at_price_cents = excluded.compare_at_price_cents,
         currency = excluded.currency,
         badge = excluded.badge,
         active = 1,
         sort_order = excluded.sort_order`,
    )
    .bind(
      productId,
      plan.slug,
      plan.label,
      plan.duration_label,
      plan.price_cents,
      plan.compare_at_price_cents,
      currency,
      plan.badge,
      sortOrder,
      now,
    );
}

function insertProductStatement(db: D1Database, product: (typeof SEED_PRODUCTS)[number], now: string) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO products
        (slug, name, tier_label, tagline, description, price_cents, compare_at_price_cents, currency,
         duration_label, features, badge, accent, fulfillment_note, active, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(
      product.slug,
      product.name,
      product.tier_label,
      product.tagline,
      product.description,
      product.price_cents,
      product.compare_at_price_cents,
      product.currency,
      product.duration_label,
      JSON.stringify(product.features),
      product.badge,
      product.accent,
      product.fulfillment_note,
      product.sort_order,
      now,
    );
}

async function ensureProductPriceColumn(db: D1Database): Promise<void> {
  const info = await db.prepare('PRAGMA table_info(products)').all<{ name?: string }>();
  if ((info.results ?? []).some((column) => column.name === 'compare_at_price_cents')) return;
  try {
    await db.prepare('ALTER TABLE products ADD COLUMN compare_at_price_cents INTEGER').run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/duplicate column/i.test(message)) throw error;
  }
}

// 0 means the license never expires (lifetime or one-time).
export function licenseDaysForPlan(plan: { slug?: string | null; label?: string | null; duration_label?: string | null }): number {
  const slug = (plan.slug ?? '').trim().toLowerCase();
  const fixed: Record<string, number> = {
    '1-day': 1,
    '3-day': 3,
    '1-week': 7,
    '2-week': 14,
    monthly: 30,
    lifetime: 0,
    'one-time': 0,
  };
  if (slug in fixed) return fixed[slug];
  return licenseDaysFromLabel(`${plan.label ?? ''} ${plan.duration_label ?? ''}`);
}

function licenseDaysFromLabel(label: string): number {
  const text = label.toLowerCase();
  if (/lifetime|one-time|never/.test(text)) return 0;
  if (/2\s*weeks?/.test(text)) return 14;
  if (/1\s*week|week/.test(text)) return 7;
  if (/month/.test(text)) return 30;
  if (/year/.test(text)) return 365;
  // Handles labels such as "1 Day", "3 Days", "90-DAY" and "30 days".
  const dayMatch = text.match(/(\d+)\s*[- ]?\s*days?\b/);
  if (dayMatch) {
    const days = Number(dayMatch[1]);
    if (Number.isFinite(days) && days > 0) return Math.min(3650, days);
  }
  // Legacy plans with an unknown label fall back to one month instead of never expiring.
  return 30;
}

async function ensureOrderLicenseColumns(db: D1Database): Promise<void> {
  const info = await db.prepare('PRAGMA table_info(orders)').all<{ name?: string }>();
  const existing = new Set((info.results ?? []).map((column) => String(column.name ?? '')));
  const columns: Array<[string, string]> = [
    ['license_days', 'INTEGER'],
    ['license_expires_at', 'TEXT'],
    ['license_status', "TEXT NOT NULL DEFAULT 'active'"],
    ['license_hwid', 'TEXT'],
    ['license_activated_at', 'TEXT'],
    ['license_last_seen_at', 'TEXT'],
  ];
  for (const [name, definition] of columns) {
    if (existing.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE orders ADD COLUMN ${name} ${definition}`).run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/duplicate column/i.test(message)) throw error;
    }
  }
}

async function ensureStoreFeatureColumns(db: D1Database): Promise<void> {
  const productInfo = await db.prepare('PRAGMA table_info(products)').all<{ name?: string }>();
  const productColumns = new Set((productInfo.results ?? []).map((column) => String(column.name ?? '')));
  for (const [name, definition] of [
    ['bundle', 'INTEGER NOT NULL DEFAULT 0'],
    ['loader_version', 'TEXT'],
  ] as Array<[string, string]>) {
    if (productColumns.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE products ADD COLUMN ${name} ${definition}`).run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/duplicate column/i.test(message)) throw error;
    }
  }

  const orderInfo = await db.prepare('PRAGMA table_info(orders)').all<{ name?: string }>();
  const orderColumns = new Set((orderInfo.results ?? []).map((column) => String(column.name ?? '')));
  for (const [name, definition] of [
    ['discount_cents', 'INTEGER NOT NULL DEFAULT 0'],
    ['coupon_code', 'TEXT'],
    ['referral_code', 'TEXT'],
    ['license_hwid_reset_at', 'TEXT'],
    ['discord_role_granted', 'INTEGER NOT NULL DEFAULT 0'],
  ] as Array<[string, string]>) {
    if (orderColumns.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE orders ADD COLUMN ${name} ${definition}`).run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/duplicate column/i.test(message)) throw error;
    }
  }

  const ticketInfo = await db.prepare('PRAGMA table_info(tickets)').all<{ name?: string }>();
  if (!(ticketInfo.results ?? []).some((column) => column.name === 'thread_id')) {
    try {
      await db.prepare('ALTER TABLE tickets ADD COLUMN thread_id TEXT').run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/duplicate column/i.test(message)) throw error;
    }
  }
}

async function seedAllAccessBundle(db: D1Database): Promise<void> {
  const marker = await db
    .prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20270102_all_access_bundle', ?)`)
    .bind(nowIso())
    .run();
  if (Number(marker.meta.changes ?? 0) !== 1) return;
  const now = nowIso();
  const features = [
    'All four tools: Fortnite, Rust and Minecraft External plus Roblox Loader',
    'One license key works for any of the four games',
    'Aimbot, ESP and helper features in every game',
    'Fresh builds after game patches',
    'Setup guide and Discord support',
    'One key, one PC lock, simple renewals',
  ];
  await db
    .prepare(
      `INSERT OR IGNORE INTO products
        (slug, name, tier_label, tagline, description, price_cents, compare_at_price_cents, currency,
         duration_label, features, badge, accent, fulfillment_note, active, sort_order, bundle, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?)`,
    )
    .bind(
      'all-access-pass',
      'All-Access Pass',
      'Bundle',
      'Every Extended tool in one key. Save more, switch games anytime.',
      'The All-Access Pass unlocks the Fortnite, Rust and Minecraft external tools plus the Roblox Loader with one license key. Pick a short pass or lifetime and use the same key on whichever game you play.',
      1799,
      2597,
      'USD',
      '1 week to lifetime',
      JSON.stringify(features),
      'ALL GAMES',
      '#f5b942',
      'Your key works on all four games. Download each loader from your order page or #guides.',
      5,
      now,
    )
    .run();
  const row = await db
    .prepare('SELECT id FROM products WHERE slug = ?')
    .bind('all-access-pass')
    .first<{ id: number }>();
  if (!row) return;
  const plans: SeedPlan[] = [
    { slug: '1-week', label: '1 Week', duration_label: '1 week', price_cents: 1799, compare_at_price_cents: 2597, badge: null },
    { slug: '2-week', label: '2 Weeks', duration_label: '2 weeks', price_cents: 2499, compare_at_price_cents: 3797, badge: null },
    { slug: 'monthly', label: 'Monthly', duration_label: 'month', price_cents: 3499, compare_at_price_cents: 4897, badge: 'POPULAR' },
    { slug: 'lifetime', label: 'Lifetime', duration_label: 'lifetime', price_cents: 9999, compare_at_price_cents: 11997, badge: 'BEST VALUE' },
  ];
  await db.batch(plans.map((plan, index) => upsertPlanStatement(db, row.id, plan, 'USD', index + 1, now)));
}

async function migrateOrderLicenses(db: D1Database): Promise<void> {
  const marker = await db
    .prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20270101_license_system', ?)`)
    .bind(nowIso())
    .run();
  if (Number(marker.meta.changes ?? 0) === 1) {
    // Fill license term and expiry for paid orders issued before the key system existed.
    const rows = await db
      .prepare(
        `SELECT id, tier_label, paid_at, license_days, license_expires_at
         FROM orders WHERE license_key IS NOT NULL AND status = 'paid'`,
      )
      .all<{
        id: number;
        tier_label: string | null;
        paid_at: string | null;
        license_days: number | null;
        license_expires_at: string | null;
      }>();
    for (const row of rows.results ?? []) {
      const days =
        row.license_days === null || row.license_days === undefined
          ? licenseDaysFromLabel(row.tier_label ?? '')
          : Number(row.license_days);
      let expiresAt = row.license_expires_at ?? null;
      if (!expiresAt && days > 0 && row.paid_at) {
        const paidMs = Date.parse(row.paid_at);
        if (Number.isFinite(paidMs)) expiresAt = new Date(paidMs + days * 86_400_000).toISOString();
      }
      await db
        .prepare(
          `UPDATE orders SET license_days = ?, license_expires_at = COALESCE(license_expires_at, ?) WHERE id = ?`,
        )
        .bind(days, expiresAt, row.id)
        .run();
    }
  }

  // Repair legacy 90-day keys that the first backfill gave a 30-day term.
  const legacyMarker = await db
    .prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('20270101_license_legacy_days', ?)`)
    .bind(nowIso())
    .run();
  if (Number(legacyMarker.meta.changes ?? 0) === 1) {
    await db
      .prepare(
        `UPDATE orders
         SET license_days = 90,
             license_expires_at = CASE
               WHEN paid_at IS NOT NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ', paid_at, '+90 days')
               ELSE license_expires_at
             END
         WHERE license_key IS NOT NULL AND status = 'paid' AND license_days = 30
           AND (UPPER(tier_label) LIKE '%90-DAY%' OR UPPER(tier_label) LIKE '%90 DAY%')`,
      )
      .run();
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function normalizeOrderRef(value: unknown): string {
  if (typeof value !== 'string') return '';
  const compact = value.trim().toUpperCase().replace(/\s+/g, '');
  if (/^(?:EX|VY)-[A-Z0-9]{8}$/.test(compact)) return compact;
  if (/^[A-Z0-9]{8}$/.test(compact)) return `EX-${compact}`;
  return compact;
}

export function normalizeTicketRef(value: unknown): string {
  if (typeof value !== 'string') return '';
  const compact = value.trim().toUpperCase().replace(/\s+/g, '');
  if (/^(?:ET|VT)-[A-Z0-9]{8}$/.test(compact)) return compact;
  if (/^[A-Z0-9]{8}$/.test(compact)) return `ET-${compact}`;
  return compact;
}

export function normalizeLinkCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  let compact = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (compact.startsWith('LINK') && compact.length > 8) compact = compact.slice(4);
  return compact;
}

export function formatLinkCode(code: string | null): string {
  if (!code) return '';
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain || !local) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'•'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

export function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function randomToken(bytes = 24): string {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function truncateText(value: string, max: number): string {
  if (value.length <= max) return value;
  if (max <= 1) return value.slice(0, max);
  return `${value.slice(0, max - 1)}…`;
}

export function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  const max = Math.max(left.length, right.length);
  for (let i = 0; i < max; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export async function uniqueCode(
  db: D1Database,
  table: 'orders' | 'tickets',
  column: 'order_ref' | 'ticket_ref' | 'link_code' | 'license_key',
  prefix: string,
  length: number,
  groupEvery = 0,
): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const raw = randomString(length);
    const code =
      groupEvery > 0
        ? `${prefix}${raw.match(new RegExp(`.{1,${groupEvery}}`, 'g'))!.join('-')}`
        : `${prefix}${raw}`;
    const existing = await db
      .prepare(`SELECT 1 AS hit FROM ${table} WHERE ${column} = ? LIMIT 1`)
      .bind(code)
      .first();
    if (!existing) return code;
  }
  throw new Error('Could not allocate a unique code');
}

function parseProduct(row: Record<string, unknown> | null): Product | null {
  if (!row) return null;
  let features: string[] = [];
  try {
    const parsed = JSON.parse(String(row.features ?? '[]'));
    if (Array.isArray(parsed)) features = parsed.map(String);
  } catch {
    features = [];
  }
  return {
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name),
    tier_label: String(row.tier_label),
    tagline: String(row.tagline ?? ''),
    description: String(row.description ?? ''),
    price_cents: Number(row.price_cents),
    compare_at_price_cents:
      row.compare_at_price_cents === null || row.compare_at_price_cents === undefined
        ? null
        : Number(row.compare_at_price_cents),
    currency: String(row.currency ?? 'USD'),
    duration_label: String(row.duration_label ?? ''),
    features,
    badge: row.badge ? String(row.badge) : null,
    accent: row.accent ? String(row.accent) : null,
    download_url: row.download_url ? String(row.download_url) : null,
    fulfillment_note: row.fulfillment_note ? String(row.fulfillment_note) : null,
    bundle: Number(row.bundle ?? 0),
    loader_version: row.loader_version ? String(row.loader_version) : null,
    active: Number(row.active ?? 1),
    sort_order: Number(row.sort_order ?? 0),
    plans: [],
  };
}

function parsePlan(row: Record<string, unknown>): ProductPlan {
  return {
    id: Number(row.id),
    product_id: Number(row.product_id),
    slug: String(row.slug),
    label: String(row.label),
    duration_label: String(row.duration_label ?? ''),
    price_cents: Number(row.price_cents),
    compare_at_price_cents:
      row.compare_at_price_cents === null || row.compare_at_price_cents === undefined
        ? null
        : Number(row.compare_at_price_cents),
    currency: String(row.currency ?? 'USD'),
    badge: row.badge ? String(row.badge) : null,
    active: Number(row.active ?? 1),
    sort_order: Number(row.sort_order ?? 0),
  };
}

function fallbackPlan(product: Product): ProductPlan {
  return {
    id: -product.id,
    product_id: product.id,
    slug: 'standard',
    label: product.tier_label,
    duration_label: product.duration_label,
    price_cents: product.price_cents,
    compare_at_price_cents: product.compare_at_price_cents,
    currency: product.currency,
    badge: null,
    active: 1,
    sort_order: 1,
  };
}

function withPlans(product: Product, plans: ProductPlan[]): Product {
  const active = plans
    .filter((plan) => plan.active === 1)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  return { ...product, plans: active.length > 0 ? active : [fallbackPlan(product)] };
}

export async function listProducts(db: D1Database, activeOnly = true): Promise<Product[]> {
  const rows = await db
    .prepare(
      `SELECT * FROM products ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sort_order ASC, id ASC`,
    )
    .all<Record<string, unknown>>();
  const products = (rows.results ?? []).map((row) => parseProduct(row)!).filter(Boolean);
  if (products.length === 0) return [];
  const planRows = await db
    .prepare(
      `SELECT * FROM product_plans WHERE active = 1 ORDER BY product_id ASC, sort_order ASC, id ASC`,
    )
    .all<Record<string, unknown>>();
  const byProduct = new Map<number, ProductPlan[]>();
  for (const row of planRows.results ?? []) {
    const plan = parsePlan(row);
    const list = byProduct.get(plan.product_id) ?? [];
    list.push(plan);
    byProduct.set(plan.product_id, list);
  }
  return products.map((product) => withPlans(product, byProduct.get(product.id) ?? []));
}

export async function getProduct(db: D1Database, id: number): Promise<Product | null> {
  const row = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first<Record<string, unknown>>();
  const product = parseProduct(row);
  if (!product) return null;
  const planRows = await db
    .prepare(
      `SELECT * FROM product_plans WHERE product_id = ? AND active = 1 ORDER BY sort_order ASC, id ASC`,
    )
    .bind(id)
    .all<Record<string, unknown>>();
  return withPlans(product, (planRows.results ?? []).map(parsePlan));
}

export async function createOrder(
  db: D1Database,
  product: Product,
  plan: ProductPlan,
  email: string,
  provider: string,
  extras: {
    amountCents?: number;
    discountCents?: number;
    couponCode?: string | null;
    referralCode?: string | null;
    discordUserId?: string | null;
    discordUsername?: string | null;
  } = {},
): Promise<OrderRow> {
  const orderRef = await uniqueCode(db, 'orders', 'order_ref', 'EX-', 8);
  const accessToken = randomToken(24);
  const createdAt = nowIso();
  await db
    .prepare(
      `INSERT INTO orders
        (order_ref, access_token, email, product_id, product_name, tier_label,
         amount_cents, currency, status, provider, license_days, discount_cents, coupon_code,
         referral_code, discord_user_id, discord_username, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      orderRef,
      accessToken,
      email,
      product.id,
      product.name,
      `${product.tier_label} · ${plan.label}`,
      extras.amountCents ?? plan.price_cents,
      plan.currency || product.currency,
      provider,
      licenseDaysForPlan(plan),
      extras.discountCents ?? 0,
      extras.couponCode ?? null,
      extras.referralCode ?? null,
      extras.discordUserId ?? null,
      extras.discordUsername ?? null,
      createdAt,
    )
    .run();
  return (await getOrderByRef(db, orderRef))!;
}

export async function setOrderSession(db: D1Database, orderId: number, sessionId: string): Promise<void> {
  await db.prepare('UPDATE orders SET provider_session_id = ? WHERE id = ?').bind(sessionId, orderId).run();
}

export async function cancelOrder(db: D1Database, orderId: number): Promise<void> {
  await db
    .prepare("UPDATE orders SET status = 'canceled' WHERE id = ? AND status = 'pending'")
    .bind(orderId)
    .run();
}

const ORDER_JOIN = `SELECT o.*, p.download_url AS download_url, p.fulfillment_note AS fulfillment_note,
    p.slug AS product_slug, p.bundle AS product_bundle, p.loader_version AS loader_version
  FROM orders o LEFT JOIN products p ON p.id = o.product_id`;

export async function getOrderByRef(db: D1Database, ref: string): Promise<OrderWithProduct | null> {
  return db.prepare(`${ORDER_JOIN} WHERE o.order_ref = ?`).bind(ref).first<OrderWithProduct>();
}

export async function getOrderBySession(db: D1Database, sessionId: string): Promise<OrderWithProduct | null> {
  return db
    .prepare(`${ORDER_JOIN} WHERE o.provider_session_id = ?`)
    .bind(sessionId)
    .first<OrderWithProduct>();
}

export async function getOrderByLinkCode(db: D1Database, code: string): Promise<OrderWithProduct | null> {
  return db.prepare(`${ORDER_JOIN} WHERE o.link_code = ?`).bind(code).first<OrderWithProduct>();
}

export async function getOrderByLicenseKey(db: D1Database, key: string): Promise<OrderWithProduct | null> {
  return db.prepare(`${ORDER_JOIN} WHERE o.license_key = ?`).bind(key).first<OrderWithProduct>();
}

export async function getOrderById(db: D1Database, id: number): Promise<OrderWithProduct | null> {
  return db.prepare(`${ORDER_JOIN} WHERE o.id = ?`).bind(id).first<OrderWithProduct>();
}

export async function getOrdersByDiscordUser(
  db: D1Database,
  discordUserId: string,
): Promise<OrderWithProduct[]> {
  const rows = await db
    .prepare(`${ORDER_JOIN} WHERE o.discord_user_id = ? ORDER BY o.created_at DESC`)
    .bind(discordUserId)
    .all<OrderWithProduct>();
  return rows.results ?? [];
}

export async function getPaidOrdersByEmail(db: D1Database, email: string): Promise<OrderWithProduct[]> {
  const rows = await db
    .prepare(`${ORDER_JOIN} WHERE LOWER(o.email) = LOWER(?) AND o.status = 'paid' ORDER BY o.created_at DESC`)
    .bind(email)
    .all<OrderWithProduct>();
  return rows.results ?? [];
}

export async function markOrderPaid(
  db: D1Database,
  orderId: number,
  paymentId?: string | null,
): Promise<{ order: OrderWithProduct | null; changed: boolean }> {
  const existing = await getOrderById(db, orderId);
  if (!existing) return { order: null, changed: false };
  if (existing.status === 'paid') return { order: existing, changed: false };

  const licenseKey =
    existing.license_key ??
    (await uniqueCode(db, 'orders', 'license_key', 'EXTD-', 16, 4));
  const linkCode = existing.link_code ?? (await uniqueCode(db, 'orders', 'link_code', '', 8));
  const paidAt = nowIso();
  const days =
    existing.license_days === null || existing.license_days === undefined
      ? licenseDaysFromLabel(existing.tier_label ?? '')
      : Number(existing.license_days);
  const expiresAt =
    existing.license_expires_at ??
    (days > 0 ? new Date(Date.parse(paidAt) + days * 86_400_000).toISOString() : null);

  const result = await db
    .prepare(
      `UPDATE orders
       SET status = 'paid', license_key = ?, link_code = ?, paid_at = ?,
           license_days = ?, license_expires_at = ?, license_status = 'active',
           provider_payment_id = COALESCE(?, provider_payment_id)
       WHERE id = ? AND status != 'paid'`,
    )
    .bind(licenseKey, linkCode, paidAt, days, expiresAt, paymentId ?? null, orderId)
    .run();

  const changed = Number(result.meta.changes ?? 0) > 0;
  const order = await getOrderById(db, orderId);
  return { order, changed };
}

export async function linkOrderToDiscord(
  db: D1Database,
  orderId: number,
  discordUserId: string,
  discordUsername: string,
): Promise<{ ok: boolean; reason?: 'used' | 'not_found' }> {
  const order = await getOrderById(db, orderId);
  if (!order) return { ok: false, reason: 'not_found' };
  if (order.discord_user_id === discordUserId) {
    await db
      .prepare('UPDATE orders SET discord_username = ? WHERE id = ?')
      .bind(discordUsername, orderId)
      .run();
    return { ok: true };
  }
  if (order.discord_user_id) return { ok: false, reason: 'used' };

  const result = await db
    .prepare(
      `UPDATE orders SET discord_user_id = ?, discord_username = ?
       WHERE id = ? AND discord_user_id IS NULL`,
    )
    .bind(discordUserId, discordUsername, orderId)
    .run();
  if (Number(result.meta.changes ?? 0) === 0) return { ok: false, reason: 'used' };
  return { ok: true };
}

export async function listAdminOrders(db: D1Database, limit = 200): Promise<OrderRow[]> {
  const rows = await db
    .prepare(`${ORDER_JOIN} ORDER BY o.created_at DESC LIMIT ?`)
    .bind(limit)
    .all<OrderWithProduct>();
  return rows.results ?? [];
}

export function publicTicket(ticket: TicketRow): PublicTicket {
  const { access_token: _accessToken, ...rest } = ticket;
  return rest;
}

export async function createTicket(
  db: D1Database,
  input: {
    subject: string;
    message: string;
    email: string | null;
    source: 'web' | 'discord';
    discordUserId?: string | null;
    discordUsername?: string | null;
    orderRef?: string | null;
    priority?: string;
  },
): Promise<TicketRow> {
  const ticketRef = await uniqueCode(db, 'tickets', 'ticket_ref', 'ET-', 8);
  const accessToken = randomToken(24);
  const now = nowIso();
  const result = await db
    .prepare(
      `INSERT INTO tickets
        (ticket_ref, access_token, subject, status, priority, source, email,
         discord_user_id, discord_username, order_ref, created_at, updated_at)
       VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      ticketRef,
      accessToken,
      input.subject,
      input.priority ?? 'normal',
      input.source,
      input.email,
      input.discordUserId ?? null,
      input.discordUsername ?? null,
      input.orderRef ?? null,
      now,
      now,
    )
    .run();
  const ticketId = Number(result.meta.last_row_id);
  await db
    .prepare(
      `INSERT INTO ticket_messages (ticket_id, author_type, author_name, body, created_at)
       VALUES (?, 'customer', ?, ?, ?)`,
    )
    .bind(ticketId, input.discordUsername ? `@${input.discordUsername}` : input.email ?? 'Customer', input.message, now)
    .run();
  return (await getTicketById(db, ticketId))!;
}

export async function getTicketById(db: D1Database, id: number): Promise<TicketRow | null> {
  return db.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<TicketRow>();
}

export async function getTicketByRef(db: D1Database, ref: string): Promise<TicketRow | null> {
  return db.prepare('SELECT * FROM tickets WHERE ticket_ref = ?').bind(ref).first<TicketRow>();
}

export async function getTicketMessages(db: D1Database, ticketId: number): Promise<TicketMessage[]> {
  const rows = await db
    .prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id ASC')
    .bind(ticketId)
    .all<TicketMessage>();
  return rows.results ?? [];
}

export async function addTicketMessage(
  db: D1Database,
  ticketId: number,
  authorType: 'customer' | 'staff' | 'system',
  authorName: string | null,
  body: string,
  delivered = 0,
): Promise<TicketMessage> {
  const now = nowIso();
  const result = await db
    .prepare(
      `INSERT INTO ticket_messages (ticket_id, author_type, author_name, body, delivered, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(ticketId, authorType, authorName, body, delivered, now)
    .run();
  await db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').bind(now, ticketId).run();
  return (await db
    .prepare('SELECT * FROM ticket_messages WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<TicketMessage>())!;
}

export async function updateTicket(
  db: D1Database,
  ticketId: number,
  updates: { status?: TicketRow['status']; assignedTo?: string | null },
): Promise<TicketRow | null> {
  const current = await getTicketById(db, ticketId);
  if (!current) return null;
  const status = updates.status ?? current.status;
  const assignedTo = updates.assignedTo === undefined ? current.assigned_to : updates.assignedTo;
  await db
    .prepare('UPDATE tickets SET status = ?, assigned_to = ?, updated_at = ? WHERE id = ?')
    .bind(status, assignedTo, nowIso(), ticketId)
    .run();
  return getTicketById(db, ticketId);
}

export async function saveTicketDiscordMessage(
  db: D1Database,
  ticketId: number,
  channelId: string,
  messageId: string,
): Promise<void> {
  await db
    .prepare('UPDATE tickets SET discord_channel_id = ?, discord_message_id = ? WHERE id = ?')
    .bind(channelId, messageId, ticketId)
    .run();
}

export async function saveTicketThread(
  db: D1Database,
  ticketId: number,
  threadId: string,
  messageId: string,
): Promise<void> {
  await db
    .prepare('UPDATE tickets SET thread_id = ?, discord_channel_id = ?, discord_message_id = ? WHERE id = ?')
    .bind(threadId, threadId, messageId, ticketId)
    .run();
}

export async function getTicketOrders(db: D1Database, ticket: TicketRow): Promise<OrderWithProduct[]> {
  const clauses: string[] = [];
  const binds: string[] = [];
  if (ticket.discord_user_id) {
    clauses.push('o.discord_user_id = ?');
    binds.push(ticket.discord_user_id);
  }
  if (ticket.email) {
    clauses.push('LOWER(o.email) = LOWER(?)');
    binds.push(ticket.email);
  }
  if (ticket.order_ref) {
    clauses.push('o.order_ref = ?');
    binds.push(ticket.order_ref);
  }
  if (clauses.length === 0) return [];
  const rows = await db
    .prepare(`${ORDER_JOIN} WHERE (${clauses.join(' OR ')}) ORDER BY o.created_at DESC LIMIT 12`)
    .bind(...binds)
    .all<OrderWithProduct>();
  return rows.results ?? [];
}

export async function listAdminTickets(db: D1Database, limit = 120): Promise<
  Array<
    PublicTicket & {
      message_count: number;
      last_message: string | null;
      last_author_type: string | null;
    }
  >
> {
  const rows = await db
    .prepare(
      `SELECT t.*,
        (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id) AS message_count,
        (SELECT m.body FROM ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_message,
        (SELECT m.author_type FROM ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_author_type
       FROM tickets t
       ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                t.updated_at DESC
       LIMIT ?`,
    )
    .bind(limit)
    .all<TicketRow & { message_count: number; last_message: string | null; last_author_type: string | null }>();
  return (rows.results ?? []).map((row) => ({
    ...publicTicket(row),
    message_count: Number(row.message_count ?? 0),
    last_message: row.last_message ?? null,
    last_author_type: row.last_author_type ?? null,
  }));
}

export async function getAdminStats(db: D1Database): Promise<{
  revenueCents: number;
  paidOrders: number;
  openTickets: number;
  customers: number;
}> {
  const row = await db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0) AS revenueCents,
        SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paidOrders,
        COUNT(DISTINCT CASE WHEN status = 'paid' THEN LOWER(email) END) AS customers,
        (SELECT COUNT(*) FROM tickets WHERE status != 'closed') AS openTickets
       FROM orders`,
    )
    .first<{ revenueCents: number; paidOrders: number | null; customers: number; openTickets: number }>();
  return {
    revenueCents: Number(row?.revenueCents ?? 0),
    paidOrders: Number(row?.paidOrders ?? 0),
    openTickets: Number(row?.openTickets ?? 0),
    customers: Number(row?.customers ?? 0),
  };
}

export async function updateProductFulfillment(
  db: D1Database,
  productId: number,
  input: { downloadUrl: string | null; fulfillmentNote: string | null },
): Promise<Product | null> {
  const result = await db
    .prepare('UPDATE products SET download_url = ?, fulfillment_note = ? WHERE id = ?')
    .bind(input.downloadUrl, input.fulfillmentNote, productId)
    .run();
  if (Number(result.meta.changes ?? 0) === 0) return null;
  return getProduct(db, productId);
}
