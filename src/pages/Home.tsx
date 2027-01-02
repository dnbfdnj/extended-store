import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BoltIcon,
  ChatIcon,
  CheckIcon,
  KeyIcon,
  ShieldIcon,
  SparkIcon,
} from '../components';
import { useConfig } from '../config';
import {
  api,
  formatDate,
  formatPrice,
  priceIsPending,
  priceSuffix,
  salePercent,
  type GameStatus,
  type Giveaway,
  type Product,
  type ReviewsResponse,
  type StatusResponse,
} from '../lib';
import { getSeasonalTheme, type SeasonalTheme } from '../seasonal';

const BARS = [
  38, 64, 50, 82, 44, 70, 92, 42, 60, 76, 34, 88, 54, 72, 46, 96, 40, 66, 58, 84, 36, 74,
  52, 90, 48, 62, 80, 32, 68, 56, 86, 42, 78, 50, 94, 38,
];

const BASE_FAQS = [
  {
    q: 'What key lengths can I buy?',
    a: 'Fortnite, Rust and Minecraft have 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is one cheap one-time purchase with no monthly fee.',
  },
  {
    q: 'What do I get with a key?',
    a: 'Every product card lists what is inside the tool, from ESP and aimbot helpers to recoil tools, fresh builds and Discord setup help. The same full list is in each Discord product channel.',
  },
  {
    q: 'What happens after I pay?',
    a: 'You land on a private order page with your license key. Press “Connect Discord” once to link your account: the bot adds your Customer role and sends your key and download links by DM. Save that page — anyone with the link can see your key.',
  },
  {
    q: 'How does Discord support know what I bought?',
    a: 'Connect Discord from your order page, or run /link with the link code. When you open a ticket, the bot attaches your Discord name, linked orders, key length, and payment status automatically.',
  },
  {
    q: 'Where do I get the loader?',
    a: 'Your order page has a Download button when a build is ready. The bot also DMs your download link and the setup guide. Check the Guides page for step-by-step setup.',
  },
  {
    q: 'How do giveaways work?',
    a: 'Staff start giveaways in Discord. Open the giveaway post and press the green Enter button. One entry per Discord account. The bot picks the winners when the timer ends and shows them on the post.',
  },
];

function faqsFor(checkoutOpen: boolean) {
  return [
    {
      q: 'How do I buy right now?',
      a: checkoutOpen
        ? 'Pick your game and key length on this page, then continue to payment. Stripe takes your card, and your license key appears on a private order page right after payment.'
        : 'Sale prices are live on this page. Card checkout opens soon. For now, join our Discord and open a ticket with the product and key length you want. Staff will send a private order link.',
    },
    ...BASE_FAQS,
  ];
}

const PRODUCT_GAME: Record<string, string> = {
  'fortnite-external': 'fortnite',
  'rust-external': 'rust',
  'minecraft-external': 'minecraft',
  'roblox-loader': 'roblox',
};

function Stars({ rating }: { rating: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className="stars" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <span key={value} className={value <= rounded ? 'star on' : 'star'} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  );
}

function ProductCard({
  product,
  featured,
  checkoutOpen,
  theme,
  status,
}: {
  product: Product;
  featured: boolean;
  checkoutOpen: boolean;
  theme: SeasonalTheme;
  status?: GameStatus;
}) {
  const plans = product.plans ?? [];
  const [planSlug, setPlanSlug] = useState(plans[0]?.slug ?? '');
  const plan = plans.find((item) => item.slug === planSlug) ?? plans[0];
  if (!plan) return null;

  const pending = priceIsPending(plan.price_cents);
  const discount = salePercent(plan);
  const wasPrice = plan.compare_at_price_cents ?? 0;
  const singlePlan = plans.length === 1;

  return (
    <article className={`product-card ${featured ? 'featured' : ''}`}>
      <div className="product-top">
        <span className="product-tier">{product.tier_label}</span>
        <span className="product-badges">
          {discount > 0 ? (
            <span className="sale-pill">
              {theme.pill} −{discount}%
            </span>
          ) : null}
          {product.badge ? <span className="product-badge">{product.badge}</span> : null}
        </span>
      </div>
      {status ? (
        <span className={`tool-status-pill tool-status-${status.status}`}>
          {status.emoji} {status.statusLabel}
        </span>
      ) : null}
      <h3 className="product-name">{product.name}</h3>
      <p className="product-tagline">{product.tagline}</p>

      <div
        className={`plan-picker ${singlePlan ? 'single' : ''}`}
        role="group"
        aria-label={`${product.name} key length`}
      >
        {plans.map((item) => {
          const itemDiscount = salePercent(item);
          return (
            <button
              key={item.slug}
              type="button"
              className={`plan-chip ${item.slug === plan.slug ? 'active' : ''}`}
              aria-pressed={item.slug === plan.slug}
              onClick={() => setPlanSlug(item.slug)}
            >
              <span className="plan-chip-label">{item.label}</span>
              <strong>{formatPrice(item.price_cents, item.currency || product.currency)}</strong>
              {item.badge ? (
                <em className="plan-chip-tag">{item.badge}</em>
              ) : itemDiscount > 0 ? (
                <em className="plan-chip-tag sale">−{itemDiscount}%</em>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="product-price">
        {pending ? (
          <span className="price-amount price-tbd">{formatPrice(plan.price_cents, plan.currency)}</span>
        ) : (
          <>
            <span className="price-amount">{formatPrice(plan.price_cents, plan.currency)}</span>
            <span className="price-period">{priceSuffix(plan)}</span>
            {discount > 0 && wasPrice > 0 ? (
              <span className="price-was">{formatPrice(wasPrice, plan.currency || product.currency)}</span>
            ) : null}
          </>
        )}
      </div>
      <p className="product-desc">{product.description}</p>
      <ul className="feature-list">
        {product.features.map((feature) => (
          <li key={feature}>
            <CheckIcon size={15} />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      {pending ? (
        <span
          className={`btn ${featured ? 'btn-primary' : 'btn-outline'} btn-block product-soon`}
          aria-disabled="true"
        >
          Pricing soon
        </span>
      ) : (
        <Link
          to={`/checkout?product=${encodeURIComponent(product.slug)}&plan=${encodeURIComponent(plan.slug)}`}
          className={`btn ${featured ? 'btn-primary' : 'btn-outline'} btn-block`}
        >
          Get {product.name} · {plan.label} <ArrowUpRight size={17} />
        </Link>
      )}
      <p className="product-foot">
        {pending
          ? 'Plans and checkout open soon. Watch Discord for the launch.'
          : checkoutOpen
            ? 'License key delivered on the order page. Connect Discord after checkout to get your Customer role and DM.'
            : `${singlePlan ? 'One-time key' : `${plan.label} key`} · Sale price is live. Order in Discord until card checkout opens.`}
      </p>
    </article>
  );
}

export default function Home() {
  const config = useConfig();
  const [searchParams] = useSearchParams();
  const theme = getSeasonalTheme(new Date(), searchParams.get('theme'));
  const faqs = faqsFor(config.checkoutOpen);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [giveaways, setGiveaways] = useState<Giveaway[]>([]);
  const [statusData, setStatusData] = useState<StatusResponse | null>(null);
  const [reviewsData, setReviewsData] = useState<ReviewsResponse | null>(null);

  useEffect(() => {
    const ref = (searchParams.get('ref') ?? '').trim().toUpperCase();
    if (ref) {
      try {
        window.localStorage.setItem('extended_ref', ref);
      } catch {
        // Ignore private mode storage errors.
      }
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    api<StatusResponse>('/api/status')
      .then((data) => {
        if (active && Array.isArray(data.statuses)) setStatusData(data);
      })
      .catch(() => undefined);
    api<ReviewsResponse>('/api/reviews?limit=6')
      .then((data) => {
        if (active && Array.isArray(data.reviews)) setReviewsData(data);
      })
      .catch(() => undefined);
    api<{ products: Product[] }>('/api/products')
      .then((data) => {
        if (!active) return;
        setProducts(data.products);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        setLoading(false);
      });
    api<{ giveaways: Giveaway[] }>('/api/giveaways')
      .then((data) => {
        if (active) setGiveaways(Array.isArray(data.giveaways) ? data.giveaways : []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const statusByGame = new Map<string, GameStatus>(
    (statusData?.statuses ?? []).map((item) => [item.game, item]),
  );
  const activeGiveaway = giveaways.find((item) => item.status === 'active') ?? null;
  const pastGiveaways = giveaways
    .filter((item) => item.status === 'ended' && item.winners.length > 0)
    .slice(0, 3);

  return (
    <div className="home" data-theme={theme.key}>
      <div className="newyear-bar" role="note">
        <div className="container newyear-inner">
          <span className="newyear-spark" aria-hidden="true">
            {theme.emoji}
          </span>
          <strong>{theme.bannerTitle}</strong>
          <span>{theme.bannerText}</span>
          <a href="#licenses">See prices</a>
        </div>
      </div>
      <section className="hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="container hero-grid">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              {theme.eyebrow}
            </div>
            <h1 className="hero-title">
              {theme.heroLine1}
              <br />
              {theme.heroLine2} <em className="serif-accent">{theme.heroAccent}</em>
            </h1>
            <p className="hero-lead">{theme.heroLead}</p>
            <div className="hero-actions">
              <a href="#licenses" className="btn btn-primary btn-large">
                Choose your key <ArrowUpRight size={18} />
              </a>
              <a href="#giveaways" className="btn btn-ghost btn-large">
                See giveaways
              </a>
              <Link to="/guides" className="btn btn-ghost btn-large">
                Setup guide
              </Link>
            </div>
            <div className="hero-meta">
              <div className="meta-item">
                <BoltIcon size={18} />
                <span>1 day to lifetime keys</span>
              </div>
              <div className="meta-item">
                <ShieldIcon size={18} />
                <span>{config.discordConfigured ? 'Discord-linked support' : 'Ticket-based support'}</span>
              </div>
              <div className="meta-item">
                <KeyIcon size={18} />
                <span>Roblox one-time $4.99</span>
              </div>
            </div>
          </div>

          <div className="hero-visual" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="license-float">IN-HOUSE BUILD · 04.2</div>
            <div className="license-card">
              <div className="license-top">
                <span className="mono">EXTENDED LICENSE</span>
                <span className="live">
                  <i />
                  ACTIVE
                </span>
              </div>
              <div className="license-chip">
                <span className="chip-icon">
                  <KeyIcon size={20} />
                </span>
                <div>
                  <span className="license-label">PRIVATE ACCESS KEY</span>
                  <strong>Issued after checkout</strong>
                </div>
              </div>
              <div className="license-key">
                EXTD <span>••••</span> <span>••••</span> <span>••••</span>
              </div>
              <div className="license-bars">
                {BARS.map((height, index) => (
                  <span key={index} style={{ height: `${height}%` }} />
                ))}
              </div>
              <div className="license-bottom">
                <div>
                  <span className="license-label">TERM</span>
                  <strong>1D → LIFE</strong>
                </div>
                <div>
                  <span className="license-label">BUILD</span>
                  <strong>PRIVATE 04.2</strong>
                </div>
                <div>
                  <span className="license-label">SUPPORT</span>
                  <strong>LINKED</strong>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="container">
          <div className="signal-strip">
            {['PRIVATE BUILDS', '1 DAY TO LIFETIME KEYS', 'ROBLOX ONE-TIME', 'DISCORD LINKED SUPPORT', 'FREE GIVEAWAYS'].map(
              (item) => (
                <span className="signal-item" key={item}>
                  <span className="signal-mark" />
                  {item}
                </span>
              ),
            )}
          </div>
        </div>
      </section>

      {statusData && statusData.statuses.length > 0 ? (
        <section className="status-section" aria-label="Live tool status">
          <div className="container">
            <div className="live-status-bar">
              <div className="live-status-head">
                <span className="live-status-title">
                  <span className="live-dot" aria-hidden="true" /> Live tool status
                </span>
                <span className="muted small">Synced from the Discord #status board</span>
              </div>
              <div className="live-status-grid">
                {statusData.statuses.map((item) => {
                  const online = statusData.online?.[item.game] ?? 0;
                  return (
                    <div className={`live-status-card tool-status-${item.status}`} key={item.game}>
                      <div className="live-status-top">
                        <strong>{item.label}</strong>
                        <span>{item.emoji} {item.statusLabel}</span>
                      </div>
                      {online > 0 ? (
                        <span className="live-status-online">
                          {online} loader{online === 1 ? '' : 's'} online now
                        </span>
                      ) : (
                        <span className="live-status-online muted">Auto-checked</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="section" id="licenses">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="section-label">01 / LICENSES</span>
              <h2 className="section-title">Pick your game. Pick your term.</h2>
            </div>
            <p className="section-lead">{theme.sectionLead}</p>
          </div>

          {loading ? (
            <div className="licenses-grid" aria-label="Loading licenses">
              {[0, 1, 2, 3].map((item) => (
                <div className="product-card skeleton-card" key={item}>
                  <div className="skeleton skeleton-sm" />
                  <div className="skeleton skeleton-lg" />
                  <div className="skeleton skeleton-md" />
                  <div className="skeleton skeleton-block" />
                  <div className="skeleton skeleton-block" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="empty-panel">
              <h3>The catalog is taking a moment.</h3>
              <p>Refresh the page to try again, or open a support ticket if it keeps happening.</p>
              <Link to="/support" className="btn btn-outline">
                Open support <ArrowUpRight size={16} />
              </Link>
            </div>
          ) : (
            <div className="licenses-grid">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  featured={product.badge === 'MOST POPULAR'}
                  checkoutOpen={config.checkoutOpen}
                  theme={theme}
                  status={statusByGame.get(PRODUCT_GAME[product.slug] ?? '')}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section section-tight" id="giveaways">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="section-label">02 / GIVEAWAYS</span>
              <h2 className="section-title">Free keys. Real winners.</h2>
            </div>
            <p className="section-lead">
              We run giveaways in Discord. Open the giveaway post and press the green Enter button.
              One entry per account. The bot picks the winners when the timer ends.
            </p>
          </div>

          {activeGiveaway ? (
            <div className="giveaway-banner">
              <div className="giveaway-main">
                <span className="sale-pill">LIVE GIVEAWAY · #{activeGiveaway.id}</span>
                <h3>{activeGiveaway.title}</h3>
                {activeGiveaway.description ? <p>{activeGiveaway.description}</p> : null}
                <div className="giveaway-facts">
                  <span>
                    <strong>Prize</strong> {activeGiveaway.prize}
                  </span>
                  <span>
                    <strong>Winners</strong> {activeGiveaway.winnersCount}
                  </span>
                  <span>
                    <strong>Entries</strong> {activeGiveaway.entries}
                  </span>
                  <span>
                    <strong>Ends</strong> {formatDate(activeGiveaway.endsAt)}
                  </span>
                </div>
              </div>
              <div className="giveaway-actions">
                {config.discordInviteUrl ? (
                  <a
                    className="btn btn-primary btn-large"
                    href={config.discordInviteUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Enter in Discord <ArrowUpRight size={18} />
                  </a>
                ) : (
                  <Link to="/support" className="btn btn-primary btn-large">
                    Get the Discord link <ArrowUpRight size={18} />
                  </Link>
                )}
                <span className="giveaway-note">Press the green Enter button on the giveaway post.</span>
              </div>
            </div>
          ) : (
            <div className="giveaway-banner giveaway-empty">
              <div className="giveaway-main">
                <span className="sale-pill">GIVEAWAYS</span>
                <h3>Next giveaway drops in Discord.</h3>
                <p>Join the server so you do not miss it. Giveaways are free to enter for server members.</p>
              </div>
              <div className="giveaway-actions">
                {config.discordInviteUrl ? (
                  <a
                    className="btn btn-primary btn-large"
                    href={config.discordInviteUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Join Discord <ArrowUpRight size={18} />
                  </a>
                ) : (
                  <Link to="/support" className="btn btn-primary btn-large">
                    Ask for the Discord link <ArrowUpRight size={18} />
                  </Link>
                )}
              </div>
            </div>
          )}

          {pastGiveaways.length > 0 ? (
            <div className="giveaway-past">
              {pastGiveaways.map((item) => (
                <div className="giveaway-past-card" key={item.id}>
                  <span className="mono">ENDED · #{item.id}</span>
                  <strong>{item.title}</strong>
                  <span>Won by {item.winners.map((winner) => `@${winner.username}`).join(', ')}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="section section-tight" id="how">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="section-label">03 / HOW IT WORKS</span>
              <h2 className="section-title">Loaded in three steps.</h2>
            </div>
            <p className="section-lead">
              Ordering takes a minute. Linking your Discord takes ten seconds. After that, support has
              full context before you finish typing.
            </p>
          </div>

          <div className="how-grid">
            <ol className="steps">
              <li className="step">
                <span className="step-num">01</span>
                <div>
                  <h3>Pick your game and term.</h3>
                  <p>
                    Choose 1 Day, 3 Days, 1 Week, 2 Weeks, Monthly or Lifetime for Fortnite, Rust or
                    Minecraft. Roblox is one cheap one-time purchase.
                  </p>
                </div>
              </li>
              <li className="step">
                <span className="step-num">02</span>
                <div>
                  <h3>Check out.</h3>
                  <p>
                    {config.checkoutOpen
                      ? 'Pay by card with Stripe. Your key and link code appear on a private order page right after payment.'
                      : 'Card checkout is opening soon. For now, open a ticket in Discord to order at the sale price. Your key and link code appear on a private order page after payment.'}
                  </p>
                </div>
              </li>
              <li className="step">
                <span className="step-num">03</span>
                <div>
                  <h3>Connect Discord.</h3>
                  <p>
                    Press “Connect Discord” on your order page to get your Customer role and a DM with your key.
                    You can also run <code>/link</code> with the code from your order page. Or read the{' '}
                    <Link to="/guides" className="text-link">
                      setup guide
                    </Link>
                    .
                  </p>
                </div>
              </li>
            </ol>

            <div className="command-card" aria-label="Discord commands">
              <div className="command-head">
                <span className="command-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="mono">discord://extended</span>
                <span className="command-tag">BOT</span>
              </div>
              <div className="command-body">
                <div className="command-line">
                  <span className="cmd">/link</span>
                  <span className="arg">ABCD-EFGH</span>
                  <span className="comment">→ link this order</span>
                </div>
                <div className="command-line">
                  <span className="cmd">/orders</span>
                  <span className="comment">→ show my licenses</span>
                </div>
                <div className="command-line">
                  <span className="cmd">/support</span>
                  <span className="arg">subject: … message: …</span>
                  <span className="comment">→ open a ticket</span>
                </div>
                <div className="command-line">
                  <span className="cmd">/store</span>
                  <span className="comment">→ get the store link</span>
                </div>
                <div className="command-result">
                  <span className="result-dot" />
                  support sees: <strong>@you · FORTNITE EXTERNAL · 1 WEEK · paid</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="container">
          <div className="support-band">
            <div className="support-band-copy">
              <span className="section-label light">SUPPORT THAT KEEPS UP</span>
              <h2>Stuck? Support already knows your setup.</h2>
              <p>
                Open a ticket from Discord or the site. Every ticket carries your name, linked orders,
                key length, and payment status into one place.
              </p>
              <Link to="/support" className="btn btn-dark btn-large">
                <ChatIcon size={18} /> Open a support ticket
              </Link>
            </div>
            <div className="support-points">
              <div className="support-point">
                <SparkIcon size={20} />
                <div>
                  <strong>One identity</strong>
                  <span>Discord account, email, and orders are linked.</span>
                </div>
              </div>
              <div className="support-point">
                <ShieldIcon size={20} />
                <div>
                  <strong>Full purchase context</strong>
                  <span>Key length, license key, and payment status show on the ticket.</span>
                </div>
              </div>
              <div className="support-point">
                <ChatIcon size={20} />
                <div>
                  <strong>Two-way replies</strong>
                  <span>Answer from your private thread, or get a DM in Discord.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {reviewsData && reviewsData.summary.count > 0 ? (
        <section className="section section-tight" id="reviews">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="section-label">VERIFIED REVIEWS</span>
                <h2 className="section-title">Real buyers. Real words.</h2>
              </div>
              <p className="section-lead">
                <strong>{reviewsData.summary.average.toFixed(1)} / 5</strong> from {reviewsData.summary.count}{' '}
                verified purchase{reviewsData.summary.count === 1 ? '' : 's'}. Only paid buyers can leave a review.
              </p>
            </div>
            <div className="reviews-grid">
              {reviewsData.reviews.map((review) => (
                <article className="panel review-card" key={review.id}>
                  <div className="review-top">
                    <Stars rating={review.rating} />
                    <span className="mono review-date">{formatDate(review.created_at, false)}</span>
                  </div>
                  <p className="review-body">“{review.body}”</p>
                  <div className="review-author">
                    <strong>{review.author_name}</strong>
                    <span>
                      Verified buyer · {review.product_name}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section section-tight" id="faq">
        <div className="container faq-layout">
          <div className="faq-intro">
            <span className="section-label">04 / FAQ</span>
            <h2 className="section-title">Before you ask.</h2>
            <p className="section-lead">
              Still unsure? Open a ticket and a human will answer. No bots pretending to be support.
            </p>
          </div>
          <div className="faq">
            {faqs.map((item, index) => (
              <details className="faq-item" key={item.q} open={index === 0}>
                <summary>
                  <span>{item.q}</span>
                  <span className="faq-plus" aria-hidden="true" />
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="final-cta">
        <div className="container final-cta-inner">
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            LICENSE KEYS LIVE
          </span>
          <h2>
            {theme.finalLine} <em className="serif-accent">{theme.finalAccent}</em>
          </h2>
          <p>{theme.finalText}</p>
          <a href="#licenses" className="btn btn-primary btn-large">
            Choose your key <ArrowUpRight size={18} />
          </a>
        </div>
      </section>
    </div>
  );
}
