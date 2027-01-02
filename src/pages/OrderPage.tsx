import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ChatIcon,
  CheckIcon,
  CopyButton,
  DiscordIcon,
  DownloadIcon,
  KeyIcon,
  ShieldIcon,
  SparkIcon,
  Spinner,
  StatusBadge,
} from '../components';
import { useConfig } from '../config';
import {
  ApiError,
  api,
  formatDate,
  formatMoney,
  formatPrice,
  postJson,
  type OrderLookupResponse,
  type Product,
  type ProductPlan,
  type PublicOrder,
} from '../lib';

function LoadingState() {
  return (
    <div className="container state-page">
      <div className="state-card">
        <Spinner label="Opening your order…" />
      </div>
    </div>
  );
}

function MissingState({ title, text }: { title: string; text: string }) {
  return (
    <div className="container state-page">
      <div className="state-card">
        <span className="state-icon">
          <ShieldIcon size={24} />
        </span>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="state-actions">
          <Link to="/track" className="btn btn-primary">
            Track an order <ArrowUpRight size={16} />
          </Link>
          <Link to="/support" className="btn btn-outline">
            Open support
          </Link>
        </div>
      </div>
    </div>
  );
}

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

function OrderDetails({
  order,
  token,
  onRefresh,
}: {
  order: PublicOrder;
  token: string;
  onRefresh: () => Promise<void>;
}) {
  const config = useConfig();
  const [searchParams] = useSearchParams();
  const linkCommand = order.linkCode ? `/link code:${order.linkCode}` : '';
  const [notice, setNotice] = useState<{ kind: 'good' | 'warn'; text: string } | null>(null);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [rating, setRating] = useState(5);
  const [reviewBody, setReviewBody] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  useEffect(() => {
    const linked = searchParams.get('linked');
    const failed = searchParams.get('link_failed');
    if (linked === '1') {
      setNotice({ kind: 'good', text: 'Discord linked. Your Customer role and DM are on the way.' });
    } else if (failed === '1') {
      setNotice({
        kind: 'warn',
        text: 'Discord login did not finish. Join the Discord server first, then press Connect Discord again.',
      });
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    api<{ products: Product[] }>('/api/products')
      .then((data) => {
        if (active) setProducts(Array.isArray(data.products) ? data.products : []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const product = products.find((item) => item.slug === order.productSlug) ?? null;
  const plans: ProductPlan[] = product?.plans ?? [];
  const planValueCents = order.planValueCents ?? order.amountCents;
  const upgradePlans = plans.filter((plan) => plan.price_cents > planValueCents);
  const renewPlans = plans.filter((plan) => plan.slug !== 'lifetime');
  const lifetime = !order.licenseExpiresAt;
  const expired = Boolean(order.licenseExpiresAt && Date.parse(order.licenseExpiresAt) <= Date.now());
  const revoked = order.licenseStatus === 'revoked';
  const privatePath = `/order/${encodeURIComponent(order.orderRef)}?t=${encodeURIComponent(token)}`;
  const absolutePrivateUrl = typeof window !== 'undefined' ? `${window.location.origin}${privatePath}` : privatePath;
  const deliveryText =
    order.fulfillmentNote && (config.discordConfigured || order.downloadUrl)
      ? order.fulfillmentNote
      : order.downloadUrl
        ? 'Your download is ready above. Keep your license key safe.'
        : 'No download link is set yet. Open a support ticket with your order reference and the team will hand over the build.';
  const connectHref = `/api/discord/oauth/start?order=${encodeURIComponent(order.orderRef)}&t=${encodeURIComponent(token)}`;

  async function handleResend() {
    if (busy) return;
    setBusy('resend');
    setActionError('');
    setActionMessage('');
    try {
      const result = await postJson<{ ok: boolean; sent: boolean; message: string }>('/api/orders/resend', {
        orderRef: order.orderRef,
        token,
      });
      setActionMessage(result.message || (result.sent ? 'Key sent to your Discord DM.' : 'Could not send the DM.'));
      await onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not send the key.');
    } finally {
      setBusy(null);
    }
  }

  async function handleResetDevice() {
    if (busy) return;
    if (!window.confirm('Reset the device lock? Your current PC will be logged out and you can log in on a new PC.')) {
      return;
    }
    setBusy('reset');
    setActionError('');
    setActionMessage('');
    try {
      const result = await postJson<{ ok: boolean; message: string; order: PublicOrder }>('/api/orders/device-reset', {
        orderRef: order.orderRef,
        token,
      });
      setActionMessage(result.message || 'Device lock reset. Log in on your new PC.');
      await onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not reset the device.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRenew(plan: ProductPlan, kind: 'renew' | 'upgrade') {
    if (busy) return;
    setBusy(`${kind}:${plan.slug}`);
    setActionError('');
    setActionMessage('');
    try {
      const result = await postJson<{ mode: 'stripe' | 'demo'; url?: string }>('/api/orders/renew', {
        orderRef: order.orderRef,
        token,
        plan: plan.slug,
        kind,
      });
      if (result.mode === 'stripe' && result.url) {
        window.location.assign(result.url);
        return;
      }
      setActionMessage(
        kind === 'upgrade'
          ? `Upgraded to ${plan.label}. Your term restarts from today.`
          : `Renewed with ${plan.label}. The time was added to the same key.`,
      );
      await onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not start the renewal.');
    } finally {
      setBusy(null);
    }
  }

  async function handleReview(event: FormEvent) {
    event.preventDefault();
    if (reviewBusy) return;
    setReviewError('');
    const body = reviewBody.trim();
    if (rating < 1 || rating > 5) {
      setReviewError('Pick a star rating from 1 to 5.');
      return;
    }
    if (body.length < 10) {
      setReviewError('Write at least 10 characters. Short and honest is fine.');
      return;
    }
    if (body.length > 600) {
      setReviewError('Keep the review under 600 characters.');
      return;
    }
    setReviewBusy(true);
    try {
      await postJson('/api/reviews', { orderRef: order.orderRef, token, rating, body });
      setReviewBody('');
      await onRefresh();
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Could not save the review.');
    } finally {
      setReviewBusy(false);
    }
  }

  return (
    <div className="container order-page">
      <div className="order-hero">
        <span className="status-chip">
          <CheckIcon size={15} /> PAYMENT CONFIRMED
        </span>
        <h1>
          You&apos;re <em className="serif-accent">in.</em>
        </h1>
        <p>
          Your <strong>{order.productName} {order.tierLabel}</strong> license is ready. Keep this page
          private — anyone with the link can see your key.
        </p>
      </div>

      {notice ? (
        <div className={`notice ${notice.kind === 'good' ? 'notice-good' : 'notice-warn'} order-notice`} role="status">
          <span>{notice.text}</span>
        </div>
      ) : null}

      <div className="order-grid">
        <div className="order-main">
          <section className="key-card">
            <div className="key-head">
              <span className="mono">LICENSE KEY</span>
              <CopyButton value={order.licenseKey ?? ''} label="Copy key" />
            </div>
            <div className="license-value">{order.licenseKey ?? '—'}</div>
            <div className="key-meta key-meta-4">
              <div>
                <span>Order</span>
                <strong className="mono">{order.orderRef}</strong>
              </div>
              <div>
                <span>Access</span>
                <strong>
                  {lifetime ? 'Lifetime' : expired ? 'Expired' : `${order.licenseDaysLeft ?? 0} day${order.licenseDaysLeft === 1 ? '' : 's'} left`}
                </strong>
              </div>
              <div>
                <span>Device</span>
                <strong>{order.licenseHwid ? 'Locked to 1 PC' : 'Not activated yet'}</strong>
              </div>
              <div>
                <span>Status</span>
                <strong>
                  {revoked ? '🔴 Revoked' : expired ? '🟠 Expired' : '🟢 Active'}
                </strong>
              </div>
            </div>
            <p className="key-note">
              Use this key in the Extended loader. It locks to one PC on the first login; key time starts at
              payment.
              {order.licenseExpiresAt ? ` Ends ${formatDate(order.licenseExpiresAt)}.` : ' This key never expires.'}
              {order.hwidResetAt ? ` Last device reset: ${formatDate(order.hwidResetAt)}.` : ''}
            </p>
            {(order.licenseHwid || order.discordLinked) ? (
              <div className="key-actions">
                {order.discordLinked ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    onClick={() => void handleResend()}
                    disabled={busy !== null}
                  >
                    <DiscordIcon size={15} /> {busy === 'resend' ? 'Sending…' : 'Send key to DM'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => void handleResetDevice()}
                  disabled={busy !== null || !order.licenseHwid}
                >
                  <KeyIcon size={15} /> {busy === 'reset' ? 'Resetting…' : 'Reset my device'}
                </button>
              </div>
            ) : null}
            {expired || revoked ? (
              <div className={`notice ${revoked ? 'notice-warn' : 'notice-warn'} key-expired-notice`}>
                <span>
                  {revoked
                    ? 'This key was revoked. Open a support ticket if you think this is a mistake.'
                    : 'This key has expired. Renew below to keep the same key and device lock.'}
                </span>
              </div>
            ) : null}
          </section>

          {(actionMessage || actionError) && (
            <div className={`notice ${actionError ? 'notice-warn' : 'notice-good'}`} role="status">
              <span>{actionError || actionMessage}</span>
            </div>
          )}

          {config.discordLinkEnabled !== false && config.discordConfigured ? (
            <section className="panel link-panel">
              <div className="panel-head">
                <span className="icon-badge">
                  <DiscordIcon size={20} />
                </span>
                <div>
                  <h2>Discord</h2>
                  <p>
                    Link your account to get the <strong>Customer</strong> role, private customer channels, and
                    your key and download links by DM.
                  </p>
                </div>
              </div>
              {order.discordLinked ? (
                <div className="discord-linked-box">
                  <div>
                    <span className="mono side-label">LINKED ACCOUNT</span>
                    <strong>
                      {order.discordUsername ? `@${order.discordUsername}` : 'Discord account linked'}
                    </strong>
                  </div>
                  <span className={`badge ${order.discordRoleGranted ? 'badge-paid' : 'badge-pending'}`}>
                    {order.discordRoleGranted ? 'Customer role active' : 'Join the Discord to get the role'}
                  </span>
                </div>
              ) : (
                <div className="connect-discord-box">
                  <a className="btn btn-primary" href={connectHref}>
                    <DiscordIcon size={18} /> Connect Discord <ArrowUpRight size={16} />
                  </a>
                  <span className="muted small">One click. Join the Discord server first so the bot can DM you.</span>
                </div>
              )}
              <details className="manual-link">
                <summary>Link with a code instead</summary>
                <ol className="link-steps">
                  <li>
                    <span className="step-index">1</span>
                    <div>
                      <strong>Join the Extended Discord server.</strong>
                      {config.discordInviteUrl ? (
                        <a
                          className="btn btn-outline btn-small step-button"
                          href={config.discordInviteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Join the Discord <ArrowUpRight size={15} />
                        </a>
                      ) : (
                        <p>Use the invite from your purchase confirmation, or ask support for the server invite.</p>
                      )}
                    </div>
                  </li>
                  <li>
                    <span className="step-index">2</span>
                    <div>
                      <strong>Run this command in any bot channel.</strong>
                      {order.linkCode ? (
                        <div className="copy-field">
                          <code>{linkCommand}</code>
                          <CopyButton value={linkCommand} label="Copy command" />
                        </div>
                      ) : (
                        <p>No link code was issued for this order. Open a ticket for help.</p>
                      )}
                    </div>
                  </li>
                </ol>
                {order.linkCode ? (
                  <div className="link-code-row">
                    <span>Link code</span>
                    <strong className="mono">{order.linkCode}</strong>
                    <CopyButton value={order.linkCode} label="Copy code" />
                  </div>
                ) : null}
              </details>
            </section>
          ) : (
            <section className="panel link-panel">
              <div className="panel-head">
                <span className="icon-badge">
                  <ShieldIcon size={20} />
                </span>
                <div>
                  <h2>Keep your key safe</h2>
                  <p>
                    Discord linking is not connected on this deployment yet. Save your key, order
                    reference, and this private page link.
                  </p>
                </div>
              </div>
            </section>
          )}

          {plans.length > 0 && !revoked && !lifetime ? (
            <section className="panel renew-panel">
              <div className="panel-head">
                <span className="icon-badge">
                  <SparkIcon size={20} />
                </span>
                <div>
                  <h2>Renew or upgrade</h2>
                  <p>
                    Renew adds time to the same key and keeps your device lock. Upgrade pays the price
                    difference and restarts your term from today.
                  </p>
                </div>
              </div>
              <div className="renew-grid">
                {renewPlans.map((plan) => (
                  <div className="renew-card" key={`renew-${plan.slug}`}>
                    <div>
                      <strong>{plan.label}</strong>
                      <span className="muted small">Add {plan.label.toLowerCase()} to the same key</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-small"
                      disabled={busy !== null}
                      onClick={() => void handleRenew(plan, 'renew')}
                    >
                      {busy === `renew:${plan.slug}` ? 'Starting…' : `Renew · ${formatPrice(plan.price_cents, plan.currency || order.currency)}`}
                    </button>
                  </div>
                ))}
              </div>
              {upgradePlans.length > 0 ? (
                <>
                  <span className="mono side-label renew-upgrade-label">UPGRADE TO A LONGER TERM</span>
                  <div className="renew-grid">
                    {upgradePlans.map((plan) => (
                      <div className="renew-card renew-card-upgrade" key={`upgrade-${plan.slug}`}>
                        <div>
                          <strong>{plan.label}</strong>
                          <span className="muted small">New term from today</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-small"
                          disabled={busy !== null}
                          onClick={() => void handleRenew(plan, 'upgrade')}
                        >
                          {busy === `upgrade:${plan.slug}`
                            ? 'Starting…'
                            : `Upgrade · ${formatPrice(Math.max(50, plan.price_cents - planValueCents), plan.currency || order.currency)}`}
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="fine-print">
                    Upgrade price is the difference between the new plan and your current plan. The loader
                    shows the final amount before payment.
                  </p>
                </>
              ) : null}
            </section>
          ) : null}

          <section className="panel delivery-panel">
            <div className="panel-head">
              <span className="icon-badge">
                <DownloadIcon size={20} />
              </span>
              <div>
                <h2>Your build</h2>
                <p>Download link, loader version, and delivery notes for this license.</p>
              </div>
            </div>
            <div className="delivery-version-row">
              {order.downloadUrl ? (
                <a
                  className="btn btn-primary"
                  href={order.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  <DownloadIcon size={18} /> Download loader
                </a>
              ) : null}
              <Link to="/guides" className="btn btn-outline">
                <SparkIcon size={18} /> Setup guide
              </Link>
              {order.loaderVersion ? (
                <span className="mono version-pill">LOADER v{order.loaderVersion}</span>
              ) : (
                <span className="mono version-pill muted">LATEST BUILD</span>
              )}
            </div>
            <p className="delivery-note">{deliveryText}</p>
            <div className="delivery-actions">
              <Link
                to={`/support?order=${encodeURIComponent(order.orderRef)}`}
                className="btn btn-outline"
              >
                <ChatIcon size={18} /> Open a support ticket
              </Link>
              <Link to="/track" className="btn btn-ghost">
                Track another order
              </Link>
            </div>
          </section>

          <section className="panel review-panel">
            <div className="panel-head">
              <span className="icon-badge">
                <SparkIcon size={20} />
              </span>
              <div>
                <h2>Your review</h2>
                <p>Only paid buyers can review. Your review helps other players trust the store.</p>
              </div>
            </div>
            {order.review ? (
              <div className="submitted-review">
                <div className="review-top">
                  <Stars rating={order.review.rating} />
                  <span className="mono review-date">{formatDate(order.review.created_at, false)}</span>
                </div>
                <p className="review-body">“{order.review.body}”</p>
                <span className="muted small">Thanks for sharing your experience.</span>
              </div>
            ) : (
              <form className="review-form" onSubmit={handleReview}>
                <div className="rating-picker" role="group" aria-label="Star rating">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`star-btn ${value <= rating ? 'active' : ''}`}
                      aria-label={`${value} star${value === 1 ? '' : 's'}`}
                      aria-pressed={value <= rating}
                      onClick={() => setRating(value)}
                      disabled={reviewBusy}
                    >
                      ★
                    </button>
                  ))}
                  <span className="muted small">{rating} / 5</span>
                </div>
                <label className="field">
                  <span>What did you think?</span>
                  <textarea
                    rows={3}
                    placeholder="Tell other buyers how the loader works for you."
                    value={reviewBody}
                    onChange={(event) => setReviewBody(event.target.value)}
                    maxLength={600}
                    disabled={reviewBusy}
                  />
                </label>
                {reviewError ? (
                  <div className="form-error" role="alert">
                    {reviewError}
                  </div>
                ) : null}
                <button type="submit" className="btn btn-primary btn-small" disabled={reviewBusy}>
                  {reviewBusy ? 'Posting…' : 'Post review'}
                </button>
              </form>
            )}
          </section>
        </div>

        <aside className="order-side">
          <section className="panel side-card">
            <span className="mono side-label">ORDER DETAILS</span>
            <dl className="order-facts">
              <div>
                <dt>Reference</dt>
                <dd className="mono">{order.orderRef}</dd>
              </div>
              <div>
                <dt>Product</dt>
                <dd>
                  {order.productName} {order.tierLabel}
                </dd>
              </div>
              <div>
                <dt>Paid</dt>
                <dd>{formatMoney(order.amountCents, order.currency)}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{order.email}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <StatusBadge status={order.status} />
                </dd>
              </div>
              <div>
                <dt>Purchased</dt>
                <dd>{formatDate(order.paidAt ?? order.createdAt)}</dd>
              </div>
              <div>
                <dt>Expires</dt>
                <dd>{order.licenseExpiresAt ? formatDate(order.licenseExpiresAt) : 'Lifetime'}</dd>
              </div>
              <div>
                <dt>Discord</dt>
                <dd>
                  {order.discordLinked
                    ? order.discordUsername
                      ? `@${order.discordUsername}`
                      : 'Linked'
                    : 'Not linked yet'}
                </dd>
              </div>
            </dl>
          </section>

          <section className="panel side-card side-help">
            <ChatIcon size={22} />
            <h3>Need a hand?</h3>
            <p>Support sees your license tier, order reference, and payment status when you open a ticket.</p>
            <Link to={`/support?order=${encodeURIComponent(order.orderRef)}`} className="text-link">
              Go to support →
            </Link>
          </section>

          <CopyButton
            value={absolutePrivateUrl}
            label="Copy private order link"
            copiedLabel="Private link copied"
            className="copy-btn-block"
          />
          <p className="side-fine-print">Anyone with this link can view your license key. Do not share it.</p>
        </aside>
      </div>
    </div>
  );
}

export function OrderSuccess() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const sessionId = searchParams.get('session_id') ?? '';
  const [state, setState] = useState<'loading' | 'pending' | 'slow' | 'canceled' | 'missing' | 'error'>(
    sessionId ? 'loading' : 'missing',
  );

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    let timer: number | undefined;
    let tries = 0;

    async function poll() {
      try {
        const data = await api<OrderLookupResponse>(
          `/api/orders/lookup?session_id=${encodeURIComponent(sessionId)}`,
        );
        if (!active) return;
        if (data.status === 'paid' && data.order && data.token) {
          navigate(
            `/order/${encodeURIComponent(data.order.orderRef)}?t=${encodeURIComponent(data.token)}`,
            { replace: true },
          );
          return;
        }
        if (data.status === 'canceled' || data.status === 'failed') {
          setState('canceled');
          return;
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) {
          setState('missing');
          return;
        }
        setState('error');
        return;
      }
      tries += 1;
      if (tries >= 20) {
        setState('slow');
        return;
      }
      if (tries >= 6) setState('pending');
      timer = window.setTimeout(poll, 2000);
    }

    void poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [sessionId, navigate]);

  if (state === 'missing') {
    return (
      <MissingState
        title="We couldn't find that checkout."
        text="The payment link is missing or expired. If you were charged, recover your order with your reference and email."
      />
    );
  }

  if (state === 'canceled' || state === 'error') {
    return (
      <MissingState
        title={state === 'canceled' ? 'That checkout was canceled.' : 'We could not confirm that payment yet.'}
        text={
          state === 'canceled'
            ? 'No paid order was created. You can pick a license and try again.'
            : 'If you were charged, wait a moment and try tracking your order with the reference from your receipt.'
        }
      />
    );
  }

  return (
    <div className="container state-page">
      <div className="state-card">
        <Spinner label={state === 'loading' ? 'Confirming your payment…' : 'Still confirming with Stripe…'} />
        <h1>{state === 'slow' ? 'Nearly there.' : 'Confirming payment…'}</h1>
        <p>
          {state === 'slow'
            ? 'Stripe has not sent the final confirmation yet. Wait a few seconds, then refresh this page.'
            : 'Stripe accepted the checkout. We are waiting for the payment confirmation before issuing your license. Keep this page open.'}
        </p>
        {state === 'slow' ? (
          <div className="state-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Refresh confirmation
            </button>
            <Link to="/support" className="btn btn-outline">
              Open support
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function OrderPage() {
  const { ref } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t') ?? '';
  const [data, setData] = useState<OrderLookupResponse | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');

  async function load() {
    if (!ref || !token) {
      setState('missing');
      return;
    }
    try {
      const result = await api<OrderLookupResponse>(
        `/api/orders/lookup?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(token)}`,
      );
      setData(result);
      setState('ready');
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setState('missing');
      else setState('error');
    }
  }

  useEffect(() => {
    let active = true;
    if (!ref || !token) {
      setState('missing');
      return;
    }
    api<OrderLookupResponse>(
      `/api/orders/lookup?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(token)}`,
    )
      .then((result) => {
        if (!active) return;
        setData(result);
        setState('ready');
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) setState('missing');
        else setState('error');
      });
    return () => {
      active = false;
    };
  }, [ref, token]);

  // Stripe redirects here before the webhook can finish. Refresh shortly after so
  // a renewal or upgrade appears without the buyer reloading by hand.
  useEffect(() => {
    if (searchParams.get('renewed') !== '1' || !ref || !token) return;
    const timers = [1500, 4500].map((ms) => window.setTimeout(() => void load(), ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, token, searchParams]);

  if (state === 'loading') return <LoadingState />;
  if (state === 'missing') {
    return (
      <MissingState
        title="That order page is not available."
        text="Check that you copied the full private link. If you lost it, recover your order with the order reference and purchase email."
      />
    );
  }
  if (state === 'error' || !data?.order || !data.token) {
    return (
      <MissingState
        title="We could not load that order."
        text="Refresh the page or try again in a moment. If it keeps failing, open a support ticket."
      />
    );
  }
  if (data.status !== 'paid') {
    return (
      <MissingState
        title={data.status === 'pending' ? 'Payment is still pending.' : 'That order is not paid.'}
        text="Once the payment is confirmed, your license key will appear on this page."
      />
    );
  }
  return <OrderDetails order={data.order} token={data.token} onRefresh={load} />;
}
