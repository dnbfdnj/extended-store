import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, BoltIcon, CheckIcon, ShieldIcon, Spinner } from '../components';
import { useConfig } from '../config';
import {
  api,
  formatPrice,
  postJson,
  priceIsPending,
  priceSuffix,
  salePercent,
  type CheckoutQuote,
  type Product,
} from '../lib';

type CheckoutResponse =
  | { mode: 'demo'; orderRef: string; token: string }
  | { mode: 'stripe'; url: string };

export default function Checkout() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const config = useConfig();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [planSlug, setPlanSlug] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [refCode, setRefCode] = useState('');

  useEffect(() => {
    const fromUrl = (searchParams.get('ref') ?? '').trim().toUpperCase();
    if (fromUrl) {
      try {
        window.localStorage.setItem('extended_ref', fromUrl);
      } catch {
        // Ignore private mode storage errors.
      }
      setRefCode(fromUrl);
      return;
    }
    try {
      const saved = (window.localStorage.getItem('extended_ref') ?? '').trim().toUpperCase();
      if (saved) setRefCode(saved);
    } catch {
      // Ignore private mode storage errors.
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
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
    return () => {
      active = false;
    };
  }, []);

  const selected = useMemo(() => {
    if (products.length === 0) return null;
    const slug = searchParams.get('product');
    return (
      products.find((product) => product.slug === slug) ??
      products.find((product) => product.badge === 'MOST POPULAR') ??
      products[0]
    );
  }, [products, searchParams]);

  const selectedPlan = useMemo(() => {
    if (!selected) return null;
    const plans = selected.plans ?? [];
    const wanted = planSlug || searchParams.get('plan') || '';
    return plans.find((plan) => plan.slug === wanted) ?? plans[0] ?? null;
  }, [selected, planSlug, searchParams]);

  const pending = Boolean(selectedPlan && priceIsPending(selectedPlan.price_cents));
  const discount = selectedPlan ? salePercent(selectedPlan) : 0;
  const wasPrice = selectedPlan?.compare_at_price_cents ?? 0;
  const canPay = Boolean(selected && selectedPlan) && !pending && config.checkoutOpen;
  const singlePlan = (selected?.plans?.length ?? 0) === 1;

  useEffect(() => {
    setPlanSlug('');
    setAppliedCoupon('');
    setCouponInput('');
    setCouponError('');
    setQuote(null);
  }, [selected?.id]);

  useEffect(() => {
    if (!selected || !selectedPlan || pending) {
      setQuote(null);
      setQuoteLoading(false);
      return;
    }
    let active = true;
    setQuoteLoading(true);
    setCouponError('');
    postJson<CheckoutQuote>('/api/checkout/quote', {
      productId: selected.id,
      plan: selectedPlan.slug,
      coupon: appliedCoupon,
      ref: refCode,
    })
      .then((result) => {
        if (!active) return;
        setQuote(result);
        setQuoteLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setQuote(null);
        setQuoteLoading(false);
        if (appliedCoupon) {
          setCouponError(err instanceof Error ? err.message : 'That coupon code is not valid.');
        }
      });
    return () => {
      active = false;
    };
  }, [selected, selectedPlan, appliedCoupon, refCode, pending]);

  function applyCoupon() {
    const next = couponInput.trim().toUpperCase();
    setAppliedCoupon(next);
    if (!next) setCouponError('');
  }

  function clearReferral(showNotice: boolean) {
    try {
      window.localStorage.removeItem('extended_ref');
    } catch {
      // Ignore private mode storage errors.
    }
    setRefCode('');
    if (showNotice) setCouponError('Saved referral code removed. Referral discounts are for new buyers only.');
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selected || !selectedPlan || submitting || pending) return;
    setFormError('');
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setFormError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await postJson<CheckoutResponse>('/api/checkout', {
        productId: selected.id,
        plan: selectedPlan.slug,
        email: trimmed,
        ...(quote?.source === 'coupon' && appliedCoupon ? { coupon: appliedCoupon } : {}),
        ...(quote?.source === 'referral' && refCode ? { ref: refCode } : {}),
      });
      try {
        window.localStorage.removeItem('extended_ref');
      } catch {
        // Ignore private mode storage errors.
      }
      if (result.mode === 'stripe') {
        window.location.assign(result.url);
        return;
      }
      navigate(`/order/${encodeURIComponent(result.orderRef)}?t=${encodeURIComponent(result.token)}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Checkout failed. Please try again.';
      // A saved referral link must never block a returning buyer. Drop it and
      // let them check out at the normal price (or with another code).
      if (/new buyers only/i.test(message) && refCode && !appliedCoupon) {
        clearReferral(true);
        setFormError('');
        setSubmitting(false);
        return;
      }
      setFormError(message);
      setSubmitting(false);
    }
  }

  const currency = selectedPlan?.currency || selected?.currency || 'USD';
  const totalCents = quote?.totalCents ?? selectedPlan?.price_cents ?? 0;
  const activeDiscount = quote?.discountCents ?? 0;
  const quotePending = quoteLoading && (Boolean(appliedCoupon) || Boolean(refCode));

  return (
    <div className="container checkout-page">
      <div className="page-top">
        <Link to="/" className="back-link">
          ← Back to store
        </Link>
        <div className="steps-row" aria-label="Checkout progress">
          <span className="step-pill done">01 License</span>
          <span className="step-line" />
          <span className="step-pill active">02 Checkout</span>
          <span className="step-line" />
          <span className="step-pill">03 Delivery</span>
        </div>
      </div>

      <div className="page-heading">
        <span className="section-label">SECURE CHECKOUT</span>
        <h1>
          Pick your term. <em className="serif-accent">Lock it in.</em>
        </h1>
        <p>One email, one payment, one private order page with your key. Connect Discord after payment to get your Customer role and a DM.</p>
      </div>

      {loading ? (
        <div className="checkout-loading">
          <Spinner label="Loading your license…" />
        </div>
      ) : error || !selected || !selectedPlan ? (
        <div className="empty-panel">
          <h3>We could not load the catalog.</h3>
          <p>Give it another try in a moment.</p>
          <Link to="/" className="btn btn-outline">
            Back to store
          </Link>
        </div>
      ) : (
        <div className="checkout-grid">
          <section className="checkout-summary" aria-label="Order summary">
            <div className="summary-head">
              <span className="mono">ORDER SUMMARY</span>
              <Link to="/#licenses" className="text-link">
                Change license
              </Link>
            </div>
            <div className="summary-product">
              <div className="product-top">
                <span className="product-tier">{selected.tier_label}</span>
                {selected.badge ? <span className="product-badge">{selected.badge}</span> : null}
              </div>
              <h2>{selected.name}</h2>
              <p className="summary-tagline">{selected.tagline}</p>
            </div>

            <div className="checkout-plan-head">
              <span>{singlePlan ? 'License type' : 'Choose your key length'}</span>
              <span className="mono">{singlePlan ? 'ONE-TIME' : `${selected.plans.length} OPTIONS`}</span>
            </div>
            <div
              className={`plan-picker checkout-plans ${singlePlan ? 'single' : ''}`}
              role="group"
              aria-label={`${selected.name} key length`}
            >
              {selected.plans.map((plan) => {
                const itemDiscount = salePercent(plan);
                return (
                  <button
                    key={plan.slug}
                    type="button"
                    className={`plan-chip ${plan.slug === selectedPlan.slug ? 'active' : ''}`}
                    aria-pressed={plan.slug === selectedPlan.slug}
                    onClick={() => setPlanSlug(plan.slug)}
                  >
                    <span className="plan-chip-label">{plan.label}</span>
                    <strong>{formatPrice(plan.price_cents, plan.currency || selected.currency)}</strong>
                    {plan.badge ? (
                      <em className="plan-chip-tag">{plan.badge}</em>
                    ) : itemDiscount > 0 ? (
                      <em className="plan-chip-tag sale">−{itemDiscount}%</em>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <ul className="feature-list summary-features">
              {selected.features.map((feature) => (
                <li key={feature}>
                  <CheckIcon size={15} />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            <div className="coupon-box">
              <label className="field">
                <span>Coupon or referral code <em>optional</em></span>
                <div className="coupon-row">
                  <input
                    type="text"
                    name="coupon"
                    placeholder="SAVE-CODE or REF-CODE"
                    value={couponInput}
                    onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <button type="button" className="btn btn-outline btn-small" onClick={applyCoupon}>
                    Apply
                  </button>
                </div>
              </label>
              {couponError ? (
                <div className="form-error" role="alert">
                  {couponError}
                </div>
              ) : quote?.discountCents && quote.source === 'coupon' ? (
                <div className="notice notice-good coupon-applied">
                  <CheckIcon size={16} />
                  <span>
                    <strong>{quote.code}</strong> · {quote.message}
                  </span>
                </div>
              ) : quote?.discountCents && quote.source === 'referral' ? (
                <div className="notice notice-good coupon-applied">
                  <CheckIcon size={16} />
                  <span>
                    <strong>{quote.code}</strong> · {quote.message}
                  </span>
                  <button
                    type="button"
                    className="text-link coupon-remove"
                    onClick={() => clearReferral(false)}
                  >
                    Remove
                  </button>
                </div>
              ) : refCode && !appliedCoupon && !quoteLoading ? (
                <p className="fine-print">
                  Referral code <code>{refCode}</code> was not applied. It is for new buyers on their first order.
                </p>
              ) : null}
            </div>

            <div className="summary-total">
              <div>
                <span className="summary-total-label">
                  {selected.tier_label} · {selectedPlan.label}
                </span>
                <span className="summary-total-sub">
                  {pending
                    ? 'Price to be announced'
                    : activeDiscount > 0
                      ? `You save ${formatPrice(activeDiscount, currency)}`
                      : discount > 0 && wasPrice > 0
                        ? `${priceSuffix(selectedPlan)} · was ${formatPrice(wasPrice, currency)}`
                        : priceSuffix(selectedPlan)}
                </span>
              </div>
              <span className="summary-total-price">
                {activeDiscount > 0 ? (
                  <s className="price-was">{formatPrice(selectedPlan.price_cents, currency)}</s>
                ) : null}
                <strong>{formatPrice(totalCents, currency)}</strong>
              </span>
            </div>
            <div className="summary-note">
              <BoltIcon size={18} />
              <span>
                Your license key appears immediately after payment. Press “Connect Discord” on your order page
                to link your account, get your Customer role, and receive your key by DM.
              </span>
            </div>
          </section>

          <section className="checkout-form-card">
            <h2>Delivery details</h2>
            <p className="form-intro">
              We use this email to recover your order if you lose the order page. It is never shown
              publicly.
            </p>

            {pending ? (
              <div className="notice notice-warn" role="status">
                <span>
                  <strong>Pricing coming soon.</strong> Prices are not set yet, so checkout is paused.
                  Watch our Discord for the opening announcement.
                </span>
              </div>
            ) : !config.checkoutOpen ? (
              <div className="notice notice-warn" role="status">
                <span>
                  <strong>Prices are live. Card checkout opens soon.</strong> Join our Discord and open a
                  ticket with <strong>{selected.name} · {selectedPlan.label}</strong> to order at the sale
                  price.
                </span>
              </div>
            ) : config.paymentsMode === 'demo' ? (
              <div className="notice notice-warn" role="status">
                <span>
                  <strong>Test mode.</strong> Stripe keys are not connected on this deployment, so this
                  checkout creates a paid test order without charging a card.
                </span>
              </div>
            ) : (
              <div className="notice notice-good">
                <ShieldIcon size={18} />
                <span>
                  <strong>Secure card checkout.</strong> Payment is handled by Stripe. Extended never sees
                  your card details.
                </span>
              </div>
            )}

            {canPay ? (
              <form onSubmit={handleSubmit} noValidate>
                <label className="field">
                  <span>Email address</span>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    disabled={submitting || pending}
                  />
                </label>
                {quotePending ? (
                  <div className="quote-loading">
                    <Spinner label="Checking your code…" />
                  </div>
                ) : null}
                {formError ? (
                  <div className="form-error" role="alert">
                    {formError}
                  </div>
                ) : null}
                <button
                  type="submit"
                  className="btn btn-primary btn-large btn-block"
                  disabled={submitting || pending || quotePending}
                >
                  {submitting ? (
                    <>
                      <span className="btn-spinner" aria-hidden="true" />
                      Starting checkout…
                    </>
                  ) : config.paymentsMode === 'stripe' ? (
                    <>
                      Continue to payment · {formatPrice(totalCents, currency)}
                      <ArrowUpRight size={18} />
                    </>
                  ) : (
                    <>
                      Place test order · {formatPrice(totalCents, currency)}
                      <ArrowUpRight size={18} />
                    </>
                  )}
                </button>
              </form>
            ) : !pending ? (
              <div className="checkout-actions">
                {config.discordInviteUrl ? (
                  <a
                    className="btn btn-primary btn-large btn-block"
                    href={config.discordInviteUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Join Discord to order <ArrowUpRight size={18} />
                  </a>
                ) : null}
                <Link to="/support" className="btn btn-outline btn-large btn-block">
                  Open a support ticket
                </Link>
                <p className="order-copy-hint">
                  Tell staff: <strong>{selected.name} · {selectedPlan.label}</strong> ·{' '}
                  {formatPrice(totalCents, currency)}
                </p>
              </div>
            ) : null}

            <p className="fine-print">
              Digital license keys are shown immediately after payment.
              {config.checkoutOpen ? ' By continuing, you confirm the email is correct.' : ''} Need help
              before buying?{' '}
              <Link to="/support" className="text-link">
                Open a ticket
              </Link>
              . See our <Link to="/refunds" className="text-link">refund policy</Link> and{' '}
              <Link to="/terms" className="text-link">terms</Link>.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
