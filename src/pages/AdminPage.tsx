import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BoltIcon,
  ChatIcon,
  CheckIcon,
  CopyButton,
  KeyIcon,
  Logo,
  ShieldIcon,
  Spinner,
  StatusBadge,
} from '../components';
import GuardTab from './GuardTab';
import KeysTab from './KeysTab';
import {
  ApiError,
  api,
  formatDate,
  formatMoney,
  formatPrice,
  postJson,
  statusLabel,
  type AdminCoupon,
  type AdminData,
  type AdminIntegrations,
  type AdminOrder,
  type AdminReview,
  type Product,
  type TicketDetail,
  type TicketMessage,
} from '../lib';

type Tab = 'overview' | 'orders' | 'keys' | 'support' | 'guard' | 'growth' | 'catalog';
type AuthState = 'checking' | 'login' | 'authed';
type TicketFilter = 'all' | 'open' | 'in_progress' | 'closed';

interface ReplyResponse {
  ok: boolean;
  dmSent: boolean;
  ticket: TicketDetail['ticket'];
  messages: TicketMessage[];
}

interface ProductResponse {
  ok: boolean;
  product: Product;
}

function OrdersTable({ orders }: { orders: AdminOrder[] }) {
  if (orders.length === 0) {
    return <div className="admin-empty">No orders yet. Share your store link to get the first one.</div>;
  }
  return (
    <div className="table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Product</th>
            <th>Customer</th>
            <th>Amount</th>
            <th>Status</th>
            <th>Discord</th>
            <th>License</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.order_ref}>
              <td>
                <span className="mono">{order.order_ref}</span>
                <span className="cell-sub">{order.provider}</span>
              </td>
              <td>
                <strong>
                  {order.product_name} {order.tier_label}
                </strong>
                <span className="cell-sub">Link code {order.linkCode || '—'}</span>
              </td>
              <td>{order.email}</td>
              <td className="nowrap">{formatMoney(order.amount_cents, order.currency)}</td>
              <td>
                <StatusBadge status={order.status} />
              </td>
              <td className="nowrap">
                {order.discord_username ? `@${order.discord_username}` : <span className="muted">Not linked</span>}
              </td>
              <td>
                <span className="mono small">{order.license_key ?? '—'}</span>
              </td>
              <td className="nowrap">{formatDate(order.paid_at ?? order.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SetupPanel({ integrations }: { integrations: AdminIntegrations }) {
  const missing = [...integrations.missing, ...integrations.recommendedMissing];
  const paymentsReady = integrations.paymentsReady;
  return (
    <section className="admin-panel setup-panel">
      <div className="admin-panel-head">
        <div>
          <h2>Connections</h2>
          <p>What is wired up, and what still needs a key.</p>
        </div>
        <span className={`badge ${integrations.discordReady && paymentsReady ? 'badge-paid' : 'badge-pending'}`}>
          {integrations.discordReady && paymentsReady ? 'All core systems ready' : 'Setup in progress'}
        </span>
      </div>

      <div className="setup-grid">
        <div className={`setup-item ${paymentsReady ? 'ready' : 'warn'}`}>
          <div className="setup-item-head">
            <span className="setup-icon">{paymentsReady ? <CheckIcon size={18} /> : <BoltIcon size={18} />}</span>
            <div>
              <strong>Payments</strong>
              <span>
                {paymentsReady
                  ? 'Stripe Checkout is connected.'
                  : integrations.paymentsMode === 'stripe'
                    ? 'Secret key is set. Webhook signing secret is still needed.'
                    : 'Test mode — no cards are charged.'}
              </span>
            </div>
          </div>
          <p>
            {paymentsReady ? (
              'Stripe sends paid checkout events to the webhook URL below. Paid orders issue license keys automatically.'
            ) : (
              <>
                <strong>1.</strong> In Stripe, open Developers → API keys, reveal the Secret key and save it
                as <code>STRIPE_SECRET_KEY</code>. <strong>2.</strong> In Stripe, open Developers → Webhooks,
                add the URL below for <code>checkout.session.completed</code>,{' '}
                <code>checkout.session.async_payment_succeeded</code> and{' '}
                <code>checkout.session.expired</code>. Reveal its Signing secret and save it as{' '}
                <code>STRIPE_WEBHOOK_SECRET</code>. Add both in Sites → Secrets. Use test keys with a test
                webhook, or live keys with a live webhook.
              </>
            )}
          </p>
          <div className="url-row">
            <span className="mono url-text">{integrations.webhookUrl}</span>
            <CopyButton value={integrations.webhookUrl} label="Copy webhook URL" />
          </div>
        </div>

        <div className={`setup-item ${integrations.discordReady ? 'ready' : 'warn'}`}>
          <div className="setup-item-head">
            <span className="setup-icon">{integrations.discordReady ? <CheckIcon size={18} /> : <ChatIcon size={18} />}</span>
            <div>
              <strong>Discord bot</strong>
              <span>{integrations.discordReady ? 'Interactions and support channel are connected.' : 'Not connected yet.'}</span>
            </div>
          </div>
          <p>
            Paste this Interactions Endpoint URL in the Discord Developer Portal, then register the slash
            commands with <code>npm run discord:register</code>.
          </p>
          <div className="url-row">
            <span className="mono url-text">{integrations.interactionsUrl}</span>
            <CopyButton value={integrations.interactionsUrl} label="Copy interactions URL" />
          </div>
        </div>

        <div className="setup-item">
          <div className="setup-item-head">
            <span className="setup-icon">
              <ShieldIcon size={18} />
            </span>
            <div>
              <strong>Staff controls</strong>
              <span>
                {integrations.staffRole
                  ? 'Staff role is set. Ticket buttons work for that role.'
                  : 'No staff role set. Server admins can still claim and close tickets.'}
              </span>
            </div>
          </div>
          <p>
            Orders channel: {integrations.ordersChannel ? 'on' : 'off'} · Discord invite:{' '}
            {integrations.discordInviteUrl ? 'set' : 'not set'}
          </p>
          {integrations.discordInviteUrl ? (
            <div className="url-row">
              <span className="mono url-text">{integrations.discordInviteUrl}</span>
              <CopyButton value={integrations.discordInviteUrl} label="Copy invite" />
            </div>
          ) : null}
        </div>
      </div>

      {missing.length > 0 ? (
        <div className="missing-box">
          <span className="mono">MISSING OR OPTIONAL KEYS</span>
          <div className="chip-row">
            {missing.map((name) => (
              <code className="key-chip" key={name}>
                {name}
              </code>
            ))}
          </div>
          <p>
            Add these under Sites → Secrets for the deployed site, or in <code>.dev.vars</code> locally.
            Never paste keys into chat or commit them to the repo.
          </p>
        </div>
      ) : (
        <div className="notice notice-good">
          <CheckIcon size={17} />
          <span>Every integration key is set. The store is ready for real orders.</span>
        </div>
      )}
    </section>
  );
}

type ProductEdit = { downloadUrl: string; fulfillmentNote: string; loaderVersion: string };

function GrowthTab({
  coupons,
  reviews,
  onRefresh,
  onSessionLost,
}: {
  coupons: AdminCoupon[];
  reviews: AdminReview[];
  onRefresh: () => Promise<void> | void;
  onSessionLost: () => void;
}) {
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'percent' | 'amount'>('percent');
  const [value, setValue] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [expiresDays, setExpiresDays] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function handleFailure(err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      onSessionLost();
      return;
    }
    setError(err instanceof Error ? err.message : 'Something went wrong.');
  }

  async function createCoupon(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setMessage('');
    setError('');
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(mode === 'percent' ? 'Enter a percent from 1 to 95.' : 'Enter a dollar amount like 5 or 4.99.');
      return;
    }
    setBusy(true);
    try {
      const days = Number(expiresDays);
      const uses = Number(maxUses);
      await postJson('/api/admin/coupons', {
        code: code.trim() || undefined,
        ...(mode === 'percent' ? { percentOff: Math.round(amount) } : { amountOffCents: Math.round(amount * 100) }),
        maxUses: Number.isFinite(uses) && uses > 0 ? Math.round(uses) : undefined,
        expiresAt: Number.isFinite(days) && days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : undefined,
        note: note.trim() || undefined,
      });
      setCode('');
      setValue('');
      setMaxUses('');
      setExpiresDays('');
      setNote('');
      setMessage('Coupon created.');
      await onRefresh();
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function toggleCoupon(coupon: AdminCoupon) {
    try {
      await api(`/api/admin/coupons/${coupon.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !coupon.active }),
      });
      await onRefresh();
    } catch (err) {
      handleFailure(err);
    }
  }

  async function removeCoupon(coupon: AdminCoupon) {
    if (!window.confirm(`Delete coupon ${coupon.code}? This cannot be undone.`)) return;
    try {
      await api(`/api/admin/coupons/${coupon.id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      handleFailure(err);
    }
  }

  async function toggleReview(review: AdminReview) {
    try {
      await api(`/api/admin/reviews/${review.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ hidden: !review.hidden }),
      });
      await onRefresh();
    } catch (err) {
      handleFailure(err);
    }
  }

  return (
    <div className="admin-tab-body">
      <div className="admin-heading">
        <div>
          <h1>Growth</h1>
          <p>Coupons, referral rewards, and verified buyer reviews.</p>
        </div>
      </div>
      {(message || error) && (
        <div className={`notice ${error ? 'notice-warn' : 'notice-good'}`} role="status">
          <span>{error || message}</span>
        </div>
      )}

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Coupons</h2>
            <p>Create discount codes for sales, friends, or win-backs. Referrals create GIFT codes automatically.</p>
          </div>
        </div>
        <form className="growth-form" onSubmit={createCoupon}>
          <label className="field">
            <span>Code <em>optional — auto if empty</em></span>
            <input
              type="text"
              placeholder="SAVE-10"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              disabled={busy}
            />
          </label>
          <label className="field">
            <span>Discount type</span>
            <select value={mode} onChange={(event) => setMode(event.target.value as 'percent' | 'amount')} disabled={busy}>
              <option value="percent">Percent off</option>
              <option value="amount">Dollar amount off</option>
            </select>
          </label>
          <label className="field">
            <span>{mode === 'percent' ? 'Percent (1-95)' : 'Amount in dollars'}</span>
            <input
              type="number"
              min="0"
              step={mode === 'percent' ? '1' : '0.01'}
              placeholder={mode === 'percent' ? '15' : '5.00'}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="field">
            <span>Max uses <em>optional</em></span>
            <input
              type="number"
              min="1"
              step="1"
              placeholder="Unlimited"
              value={maxUses}
              onChange={(event) => setMaxUses(event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="field">
            <span>Expires in days <em>optional</em></span>
            <input
              type="number"
              min="1"
              step="1"
              placeholder="Never"
              value={expiresDays}
              onChange={(event) => setExpiresDays(event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="field growth-note-field">
            <span>Note <em>optional</em></span>
            <input
              type="text"
              placeholder="For example: Discord promo"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              disabled={busy}
            />
          </label>
          <div className="growth-form-actions">
            <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
              {busy ? 'Creating…' : 'Create coupon'}
            </button>
          </div>
        </form>
        {coupons.length === 0 ? (
          <div className="admin-empty">No coupons yet. Create one above or share a referral code.</div>
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Discount</th>
                  <th>Uses</th>
                  <th>Expires</th>
                  <th>Note</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {coupons.map((coupon) => (
                  <tr key={coupon.id}>
                    <td><span className="mono">{coupon.code}</span></td>
                    <td>
                      {coupon.percent_off
                        ? `${coupon.percent_off}% off`
                        : `${formatMoney(coupon.amount_off_cents ?? 0, 'USD')} off`}
                    </td>
                    <td>
                      {coupon.uses} / {coupon.max_uses ?? '∞'}
                    </td>
                    <td className="nowrap">{coupon.expires_at ? formatDate(coupon.expires_at, false) : 'Never'}</td>
                    <td>{coupon.note ?? '—'}</td>
                    <td>
                      <span className={`badge ${coupon.active ? 'badge-paid' : 'badge-canceled'}`}>
                        {coupon.active ? 'Active' : 'Off'}
                      </span>
                    </td>
                    <td className="nowrap">
                      <button type="button" className="text-btn" onClick={() => void toggleCoupon(coupon)}>
                        {coupon.active ? 'Turn off' : 'Turn on'}
                      </button>{' '}
                      <button type="button" className="text-btn" onClick={() => void removeCoupon(coupon)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Verified reviews</h2>
            <p>Only paid buyers can post. Hide a review to remove it from the storefront instantly.</p>
          </div>
        </div>
        {reviews.length === 0 ? (
          <div className="admin-empty">No reviews yet. Buyers can review from their private order page.</div>
        ) : (
          <div className="growth-review-list">
            {reviews.map((review) => (
              <article className="growth-review" key={review.id}>
                <div className="growth-review-head">
                  <strong>
                    {'★'.repeat(Math.max(0, Math.min(5, review.rating)))}
                    {'☆'.repeat(Math.max(0, 5 - Math.min(5, review.rating)))} · {review.product_name}
                  </strong>
                  <span className="muted small">
                    {review.author_name} · {review.order_ref ?? `#${review.order_id}`} · {formatDate(review.created_at, false)}
                    {review.hidden ? ' · HIDDEN' : ''}
                  </span>
                </div>
                <p>{review.body}</p>
                <button type="button" className="btn btn-outline btn-small" onClick={() => void toggleReview(review)}>
                  {review.hidden ? 'Show review' : 'Hide review'}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function CatalogTab({
  products,
  edits,
  savingId,
  notices,
  onChange,
  onSave,
}: {
  products: Product[];
  edits: Record<number, ProductEdit>;
  savingId: number | null;
  notices: Record<number, string>;
  onChange: (id: number, field: keyof ProductEdit, value: string) => void;
  onSave: (id: number) => void;
}) {
  return (
    <div className="admin-tab-body">
      <div className="admin-heading">
        <div>
          <h1>Catalog</h1>
          <p>Control what buyers see on their private order page after payment.</p>
        </div>
      </div>
      <div className="catalog-grid">
        {products.map((product) => {
          const edit = edits[product.id] ?? {
            downloadUrl: product.download_url ?? '',
            fulfillmentNote: product.fulfillment_note ?? '',
            loaderVersion: product.loader_version ?? '',
          };
          return (
            <section className="admin-panel catalog-card" key={product.id}>
              <div className="catalog-head">
                <div>
                  <span className="product-tier">{product.tier_label}</span>
                  <h2>{product.name}</h2>
                  <p>{product.description}</p>
                  <div className="chip-row catalog-plans">
                    {(product.plans ?? []).map((plan) => (
                      <span className="key-chip" key={plan.slug}>
                        {plan.label} · {formatPrice(plan.price_cents, plan.currency || product.currency)}
                      </span>
                    ))}
                  </div>
                </div>
                <strong>
                  {product.plans && product.plans.length > 1 ? 'From ' : ''}
                  {formatPrice(
                    product.plans?.[0]?.price_cents ?? product.price_cents,
                    product.currency,
                  )}
                </strong>
              </div>
              <label className="field">
                <span>Download URL <em>optional</em></span>
                <input
                  type="url"
                  placeholder="https://cdn.example.com/extended-loader.zip"
                  value={edit.downloadUrl}
                  onChange={(event) => onChange(product.id, 'downloadUrl', event.target.value)}
                />
                <small>Shown as a Download button on the paid order page. Leave empty to deliver manually.</small>
              </label>
              <label className="field">
                <span>Delivery note</span>
                <textarea
                  rows={3}
                  placeholder="Tell the buyer how to get the build or what to do next."
                  value={edit.fulfillmentNote}
                  onChange={(event) => onChange(product.id, 'fulfillmentNote', event.target.value)}
                  maxLength={500}
                />
              </label>
              <label className="field">
                <span>Loader version <em>optional</em></span>
                <input
                  type="text"
                  placeholder="1.0.0"
                  value={edit.loaderVersion}
                  onChange={(event) => onChange(product.id, 'loaderVersion', event.target.value)}
                  maxLength={40}
                />
                <small>Shown on the order page, guides page, and to the loader version check.</small>
              </label>
              <div className="catalog-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  onClick={() => onSave(product.id)}
                  disabled={savingId === product.id}
                >
                  {savingId === product.id ? 'Saving…' : 'Save delivery settings'}
                </button>
                {notices[product.id] ? <span className="save-note">{notices[product.id]}</span> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default function AdminPage() {
  const [searchParams] = useSearchParams();
  const initialTicketRef = useRef<string | null>(searchParams.get('ticket'));
  const [authState, setAuthState] = useState<AuthState>('checking');
  const [data, setData] = useState<AdminData | null>(null);
  const [dataError, setDataError] = useState('');
  const [loadingData, setLoadingData] = useState(false);

  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [tab, setTab] = useState<Tab>('overview');
  const [orderSearch, setOrderSearch] = useState('');
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>('all');
  const [ticketSearch, setTicketSearch] = useState('');
  const [selectedTicketRef, setSelectedTicketRef] = useState<string | null>(null);
  const [ticketDetail, setTicketDetail] = useState<TicketDetail | null>(null);
  const [ticketLoading, setTicketLoading] = useState(false);
  const [ticketError, setTicketError] = useState('');
  const [reply, setReply] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyNotice, setReplyNotice] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);

  const [productEdits, setProductEdits] = useState<Record<number, ProductEdit>>({});
  const [savingProductId, setSavingProductId] = useState<number | null>(null);
  const [productNotices, setProductNotices] = useState<Record<number, string>>({});

  async function openTicket(ref: string, keepDraft = false) {
    setSelectedTicketRef(ref);
    setTicketError('');
    if (!keepDraft) {
      setReply('');
      setReplyNotice('');
      setTicketLoading(true);
    }
    try {
      const detail = await api<TicketDetail>(`/api/admin/tickets/${encodeURIComponent(ref)}`);
      setTicketDetail(detail);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleSessionLost();
        return;
      }
      setTicketDetail(null);
      setTicketError(error instanceof Error ? error.message : 'Could not load that ticket.');
    } finally {
      setTicketLoading(false);
    }
  }

  async function loadData(silent = false) {
    if (!silent) setLoadingData(true);
    setDataError('');
    try {
      const result = await api<AdminData>('/api/admin/data');
      setData(result);
      setProductEdits((previous) => {
        const next = { ...previous };
        for (const product of result.products) {
          if (!next[product.id]) {
            next[product.id] = {
              downloadUrl: product.download_url ?? '',
              fulfillmentNote: product.fulfillment_note ?? '',
              loaderVersion: product.loader_version ?? '',
            };
          }
        }
        return next;
      });
      const pending = initialTicketRef.current;
      if (pending) {
        initialTicketRef.current = null;
        setTab('support');
        void openTicket(pending);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleSessionLost();
      } else {
        setDataError(error instanceof Error ? error.message : 'Could not load the dashboard.');
      }
    } finally {
      setLoadingData(false);
    }
  }

  function handleSessionLost() {
    setAuthState('login');
    setData(null);
    setTicketDetail(null);
    setSelectedTicketRef(null);
  }

  useEffect(() => {
    let active = true;
    api<{ authenticated: boolean }>('/api/admin/session')
      .then(() => {
        if (!active) return;
        setAuthState('authed');
        void loadData();
      })
      .catch(() => {
        if (active) setAuthState('login');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    if (loginBusy) return;
    setLoginError('');
    setLoginBusy(true);
    try {
      await postJson('/api/admin/login', { password });
      setPassword('');
      setAuthState('authed');
      await loadData();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Sign in failed.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await postJson('/api/admin/logout', {});
    } catch {
      // Signing out locally is still fine if the API call fails.
    }
    setData(null);
    setPassword('');
    setTicketDetail(null);
    setSelectedTicketRef(null);
    setAuthState('login');
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!selectedTicketRef || replyBusy) return;
    const text = reply.trim();
    if (!text) {
      setReplyNotice('Write a reply first.');
      return;
    }
    setReplyBusy(true);
    setReplyNotice('');
    try {
      const result = await postJson<ReplyResponse>(
        `/api/admin/tickets/${encodeURIComponent(selectedTicketRef)}/reply`,
        { message: text },
      );
      setReply('');
      setTicketDetail((previous) =>
        previous
          ? {
              ...previous,
              ticket: { ...previous.ticket, ...result.ticket },
              messages: result.messages,
            }
          : previous,
      );
      setReplyNotice(
        result.dmSent
          ? 'Reply saved and sent to the customer by Discord DM.'
          : 'Reply saved. The customer sees it in their private ticket thread.',
      );
      await loadData(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleSessionLost();
        return;
      }
      setReplyNotice(error instanceof Error ? error.message : 'Could not send that reply.');
    } finally {
      setReplyBusy(false);
    }
  }

  async function changeTicketStatus(status: 'open' | 'in_progress' | 'closed') {
    if (!selectedTicketRef || statusBusy) return;
    setStatusBusy(true);
    setTicketError('');
    try {
      await api(`/api/admin/tickets/${encodeURIComponent(selectedTicketRef)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await openTicket(selectedTicketRef, true);
      await loadData(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleSessionLost();
        return;
      }
      setTicketError(error instanceof Error ? error.message : 'Could not change the ticket status.');
    } finally {
      setStatusBusy(false);
    }
  }

  async function saveProduct(id: number) {
    const edit = productEdits[id];
    if (!edit || savingProductId !== null) return;
    setSavingProductId(id);
    setProductNotices((previous) => ({ ...previous, [id]: '' }));
    try {
      const result = await api<ProductResponse>(`/api/admin/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          downloadUrl: edit.downloadUrl,
          fulfillmentNote: edit.fulfillmentNote,
          loaderVersion: edit.loaderVersion,
        }),
      });
      setData((previous) =>
        previous
          ? {
              ...previous,
              products: previous.products.map((product) =>
                product.id === id ? result.product : product,
              ),
            }
          : previous,
      );
      setProductEdits((previous) => ({
        ...previous,
        [id]: {
          downloadUrl: result.product.download_url ?? '',
          fulfillmentNote: result.product.fulfillment_note ?? '',
          loaderVersion: result.product.loader_version ?? '',
        },
      }));
      setProductNotices((previous) => ({ ...previous, [id]: 'Saved' }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleSessionLost();
        return;
      }
      setProductNotices((previous) => ({
        ...previous,
        [id]: error instanceof Error ? error.message : 'Could not save.',
      }));
    } finally {
      setSavingProductId(null);
    }
  }

  if (authState === 'checking') {
    return (
      <div className="admin-login-page">
        <div className="admin-login-card">
          <Spinner label="Checking your session…" />
        </div>
      </div>
    );
  }

  if (authState === 'login') {
    return (
      <div className="admin-login-page">
        <div className="admin-login-top">
          <Logo />
          <Link to="/" className="back-link">
            ← Back to store
          </Link>
        </div>
        <form className="admin-login-card" onSubmit={handleLogin}>
          <span className="section-label">OWNER CONSOLE</span>
          <h1>
            Welcome <em className="serif-accent">back.</em>
          </h1>
          <p>Sign in to see orders, licenses, and support tickets.</p>
          <label className="field">
            <span>Admin password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="••••••••••••"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              disabled={loginBusy}
              autoFocus
            />
          </label>
          {loginError ? (
            <div className="form-error" role="alert">
              {loginError}
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary btn-large btn-block" disabled={loginBusy}>
            {loginBusy ? (
              <>
                <span className="btn-spinner" aria-hidden="true" /> Signing in…
              </>
            ) : (
              <>
                Open owner console <ArrowUpRight size={18} />
              </>
            )}
          </button>
          <p className="fine-print">
            On a deployed site, add <code>ADMIN_PASSWORD</code> and <code>SESSION_SECRET</code> in Sites →
            Secrets to turn on this login. The password is never stored in the browser.
          </p>
        </form>
      </div>
    );
  }

  const integrations = data?.integrations;
  const stats = data?.stats;
  const tickets = data?.tickets ?? [];
  const orders = data?.orders ?? [];
  const licenseCount = orders.filter((order) => order.status === 'paid' && Boolean(order.license_key)).length;
  const openTickets = tickets.filter((ticket) => ticket.status !== 'closed');
  const filteredOrders = orders.filter((order) => {
    const query = orderSearch.trim().toLowerCase();
    if (!query) return true;
    return [order.order_ref, order.email, order.product_name, order.tier_label, order.license_key ?? '', order.discord_username ?? '']
      .join(' ')
      .toLowerCase()
      .includes(query);
  });
  const filteredTickets = tickets.filter((ticket) => {
    if (ticketFilter !== 'all' && ticket.status !== ticketFilter) return false;
    const query = ticketSearch.trim().toLowerCase();
    if (!query) return true;
    return [ticket.ticket_ref, ticket.subject, ticket.email ?? '', ticket.discord_username ?? '', ticket.order_ref ?? '']
      .join(' ')
      .toLowerCase()
      .includes(query);
  });
  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <div className="container admin-topbar-inner">
          <div className="admin-brand">
            <Logo />
            <span className="admin-tag">OWNER CONSOLE</span>
          </div>
          <div className="admin-top-actions">
            <Link to="/developers" className="btn btn-ghost btn-small">
              Dev hub <ArrowUpRight size={15} />
            </Link>
            <Link to="/" className="btn btn-ghost btn-small">
              View store <ArrowUpRight size={15} />
            </Link>
            <button
              type="button"
              className="btn btn-outline btn-small"
              onClick={() => void loadData()}
              disabled={loadingData}
            >
              {loadingData ? 'Refreshing…' : 'Refresh'}
            </button>
            <button type="button" className="btn btn-dark btn-small" onClick={() => void handleLogout()}>
              Sign out
            </button>
          </div>
        </div>
        <div className="container admin-tabs" role="tablist" aria-label="Owner console sections">
          {(
            [
              ['overview', 'Overview'],
              ['orders', `Orders${orders.length ? ` (${orders.length})` : ''}`],
              ['keys', `Keys${licenseCount ? ` (${licenseCount})` : ''}`],
              ['support', `Support${openTickets.length ? ` (${openTickets.length})` : ''}`],
              ['guard', 'Server Guard'],
              ['growth', `Growth${(data?.coupons?.length ?? 0) + (data?.reviews?.length ?? 0) ? ` (${(data?.coupons?.length ?? 0) + (data?.reviews?.length ?? 0)})` : ''}`],
              ['catalog', 'Catalog'],
            ] as Array<[Tab, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={`admin-tab ${tab === value ? 'active' : ''}`}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="container admin-main">
        {dataError ? (
          <div className="form-error" role="alert">
            {dataError}
          </div>
        ) : null}

        {!data || !stats || !integrations ? (
          <div className="admin-panel">
            <Spinner label="Loading the owner console…" />
          </div>
        ) : tab === 'overview' ? (
          <div className="admin-tab-body">
            <div className="admin-heading">
              <div>
                <h1>Store at a glance.</h1>
                <p>Orders, revenue, and support in one place.</p>
              </div>
              <span className="mono muted">LIVE DATA</span>
            </div>

            <div className="stat-grid">
              <div className="stat-card">
                <span className="stat-icon">
                  <KeyIcon size={20} />
                </span>
                <span className="stat-label">Revenue</span>
                <strong>{formatMoney(stats.revenueCents, 'USD')}</strong>
                <span className="stat-sub">Paid orders only</span>
              </div>
              <div className="stat-card">
                <span className="stat-icon">
                  <BoltIcon size={20} />
                </span>
                <span className="stat-label">Paid orders</span>
                <strong>{stats.paidOrders}</strong>
                <span className="stat-sub">{orders.length} total checkouts started</span>
              </div>
              <div className="stat-card">
                <span className="stat-icon">
                  <ChatIcon size={20} />
                </span>
                <span className="stat-label">Open tickets</span>
                <strong>{stats.openTickets}</strong>
                <span className="stat-sub">
                  {tickets.length} ticket{tickets.length === 1 ? '' : 's'} all time
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-icon">
                  <ShieldIcon size={20} />
                </span>
                <span className="stat-label">Customers</span>
                <strong>{stats.customers}</strong>
                <span className="stat-sub">Unique paid emails</span>
              </div>
            </div>

            <SetupPanel integrations={integrations} />

            <div className="overview-columns">
              <section className="admin-panel">
                <div className="admin-panel-head">
                  <div>
                    <h2>Recent orders</h2>
                    <p>Newest first.</p>
                  </div>
                  <button type="button" className="text-btn" onClick={() => setTab('orders')}>
                    View all orders →
                  </button>
                </div>
                <OrdersTable orders={orders.slice(0, 5)} />
              </section>

              <section className="admin-panel">
                <div className="admin-panel-head">
                  <div>
                    <h2>Support queue</h2>
                    <p>Open and in-progress tickets first.</p>
                  </div>
                  <button type="button" className="text-btn" onClick={() => setTab('support')}>
                    Open support →
                  </button>
                </div>
                {tickets.length === 0 ? (
                  <div className="admin-empty">
                    No tickets yet. When a buyer needs help, the ticket lands here with their purchases
                    attached.
                  </div>
                ) : (
                  <div className="mini-ticket-list">
                    {tickets.slice(0, 4).map((ticket) => (
                      <button
                        type="button"
                        key={ticket.ticket_ref}
                        className="mini-ticket"
                        onClick={() => {
                          setTab('support');
                          void openTicket(ticket.ticket_ref);
                        }}
                      >
                        <div className="mini-ticket-top">
                          <span className="mono">{ticket.ticket_ref}</span>
                          <StatusBadge status={ticket.status} />
                        </div>
                        <strong>{ticket.subject}</strong>
                        <span className="mini-ticket-meta">
                          {ticket.discord_username ? `@${ticket.discord_username}` : ticket.email ?? 'Website visitor'} ·{' '}
                          {formatDate(ticket.updated_at)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : tab === 'orders' ? (
          <div className="admin-tab-body">
            <div className="admin-heading">
              <div>
                <h1>Orders</h1>
                <p>Every checkout, license key, and Discord link.</p>
              </div>
              <label className="search-field">
                <span className="sr-only">Search orders</span>
                <input
                  type="search"
                  placeholder="Search reference, email, license…"
                  value={orderSearch}
                  onChange={(event) => setOrderSearch(event.target.value)}
                />
              </label>
            </div>
            <section className="admin-panel">
              <OrdersTable orders={filteredOrders} />
            </section>
          </div>
        ) : tab === 'keys' ? (
          <KeysTab
            orders={orders}
            storeUrl={integrations.storeUrl}
            onRefresh={() => loadData(true)}
            onSessionLost={handleSessionLost}
          />
        ) : tab === 'support' ? (
          <div className="admin-tab-body">
            <div className="admin-heading">
              <div>
                <h1>Support</h1>
                <p>Tickets carry the buyer&apos;s identity, purchases, and license status.</p>
              </div>
            </div>
            <div className="admin-support-grid">
              <section className="admin-panel ticket-list-panel">
                <label className="search-field search-field-full">
                  <span className="sr-only">Search tickets</span>
                  <input
                    type="search"
                    placeholder="Search ticket, subject, customer…"
                    value={ticketSearch}
                    onChange={(event) => setTicketSearch(event.target.value)}
                  />
                </label>
                <div className="filter-row">
                  {(
                    [
                      ['all', 'All'],
                      ['open', 'Open'],
                      ['in_progress', 'In progress'],
                      ['closed', 'Closed'],
                    ] as Array<[TicketFilter, string]>
                  ).map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      className={`filter-chip ${ticketFilter === value ? 'active' : ''}`}
                      onClick={() => setTicketFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {filteredTickets.length === 0 ? (
                  <div className="admin-empty">
                    {tickets.length === 0
                      ? 'No tickets yet.'
                      : 'No tickets match this filter.'}
                  </div>
                ) : (
                  <div className="ticket-list">
                    {filteredTickets.map((ticket) => (
                      <button
                        type="button"
                        key={ticket.ticket_ref}
                        className={`ticket-item ${selectedTicketRef === ticket.ticket_ref ? 'active' : ''}`}
                        onClick={() => void openTicket(ticket.ticket_ref)}
                      >
                        <div className="ticket-item-top">
                          <span className="mono">{ticket.ticket_ref}</span>
                          <StatusBadge status={ticket.status} />
                        </div>
                        <strong>{ticket.subject}</strong>
                        <span className="ticket-item-customer">
                          {ticket.discord_username ? `@${ticket.discord_username}` : ticket.email ?? 'Website visitor'}
                        </span>
                        {ticket.last_message ? (
                          <span className="ticket-item-preview">
                            {ticket.last_author_type === 'staff' ? 'You: ' : ''}
                            {ticket.last_message}
                          </span>
                        ) : null}
                        <span className="ticket-item-meta">
                          {ticket.message_count} message{ticket.message_count === 1 ? '' : 's'} ·{' '}
                          {formatDate(ticket.updated_at)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <section className="admin-panel ticket-detail-panel">
                {!selectedTicketRef ? (
                  <div className="admin-empty tall">
                    Select a ticket to see the buyer, their purchases, and the full thread.
                  </div>
                ) : ticketLoading && !ticketDetail ? (
                  <Spinner label="Loading ticket…" />
                ) : ticketError && !ticketDetail ? (
                  <div className="form-error" role="alert">
                    {ticketError}
                  </div>
                ) : ticketDetail ? (
                  <>
                    <div className="ticket-detail-head">
                      <div className="ticket-detail-top">
                        <span className="mono">{ticketDetail.ticket.ticket_ref}</span>
                        <StatusBadge status={ticketDetail.ticket.status} />
                        {ticketDetail.ticket.assigned_to ? (
                          <span className="muted small">Claimed by @{ticketDetail.ticket.assigned_to}</span>
                        ) : null}
                      </div>
                      <h2>{ticketDetail.ticket.subject}</h2>
                      <div className="ticket-actions-row">
                        {(['open', 'in_progress', 'closed'] as const).map((status) => (
                          <button
                            type="button"
                            key={status}
                            className={`filter-chip ${ticketDetail.ticket.status === status ? 'active' : ''}`}
                            disabled={statusBusy || ticketDetail.ticket.status === status}
                            onClick={() => void changeTicketStatus(status)}
                          >
                            Mark {statusLabel(status).toLowerCase()}
                          </button>
                        ))}
                        <a
                          href={ticketDetail.ticketUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-ghost btn-small"
                        >
                          Open customer thread <ArrowUpRight size={14} />
                        </a>
                        <CopyButton value={ticketDetail.ticketUrl} label="Copy thread link" />
                      </div>
                    </div>

                    {ticketError ? (
                      <div className="form-error" role="alert">
                        {ticketError}
                      </div>
                    ) : null}

                    <div className="buyer-card">
                      <div className="buyer-facts">
                        <div>
                          <span>Email</span>
                          <strong>{ticketDetail.ticket.email ?? 'Not provided'}</strong>
                        </div>
                        <div>
                          <span>Discord</span>
                          <strong>
                            {ticketDetail.ticket.discord_username
                              ? `@${ticketDetail.ticket.discord_username}`
                              : 'Not linked'}
                          </strong>
                        </div>
                        <div>
                          <span>Source</span>
                          <strong>{ticketDetail.ticket.source === 'discord' ? 'Discord bot' : 'Website'}</strong>
                        </div>
                        <div>
                          <span>Opened</span>
                          <strong>{formatDate(ticketDetail.ticket.created_at)}</strong>
                        </div>
                        <div>
                          <span>Order</span>
                          <strong className="mono">{ticketDetail.ticket.order_ref ?? 'None selected'}</strong>
                        </div>
                        <div>
                          <span>Assigned</span>
                          <strong>
                            {ticketDetail.ticket.assigned_to
                              ? `@${ticketDetail.ticket.assigned_to}`
                              : 'Unassigned'}
                          </strong>
                        </div>
                      </div>

                      <div className="buyer-orders">
                        <span className="mono side-label">LINKED PURCHASES</span>
                        {ticketDetail.orders.length === 0 ? (
                          <p className="muted small">
                            No orders are linked to this customer yet. Ask them to run <code>/link</code> with
                            their order link code.
                          </p>
                        ) : (
                          <div className="purchase-list">
                            {ticketDetail.orders.map((order) => (
                              <div className="purchase-item" key={order.order_ref}>
                                <div className="purchase-top">
                                  <span className="mono">{order.order_ref}</span>
                                  <StatusBadge status={order.status} />
                                </div>
                                <strong>
                                  {order.product_name} {order.tier_label}
                                </strong>
                                <span className="muted small">
                                  {formatMoney(order.amount_cents, order.currency)} ·{' '}
                                  {formatDate(order.paid_at ?? order.created_at, false)}
                                </span>
                                <span className="mono small">{order.license_key ?? 'No license issued'}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="admin-thread">
                      {ticketDetail.messages.map((message) => (
                        <article key={message.id} className={`admin-msg admin-msg-${message.author_type}`}>
                          <div className="admin-msg-head">
                            <span>
                              {message.author_type === 'staff'
                                ? 'You · Extended Support'
                                : message.author_type === 'system'
                                  ? 'System'
                                  : message.author_name ?? 'Customer'}
                            </span>
                            <span>{formatDate(message.created_at)}</span>
                          </div>
                          <div className="admin-msg-body">{message.body}</div>
                          {message.author_type === 'staff' ? (
                            <div className="admin-msg-foot">
                              {message.delivered
                                ? 'Sent by Discord DM and in the ticket thread'
                                : 'Visible in the customer ticket thread'}
                            </div>
                          ) : null}
                        </article>
                      ))}
                    </div>

                    <form className="admin-reply" onSubmit={sendReply}>
                      <div className="reply-head">
                        <ChatIcon size={18} />
                        <h3>Reply as Extended Support</h3>
                      </div>
                      <label className="field">
                        <span className="sr-only">Reply to customer</span>
                        <textarea
                          rows={4}
                          placeholder="Write a reply the customer will see in their thread…"
                          value={reply}
                          onChange={(event) => setReply(event.target.value)}
                          maxLength={4000}
                          disabled={replyBusy}
                        />
                      </label>
                      {replyNotice ? (
                        <div className={`notice ${replyNotice.startsWith('Reply saved') ? 'notice-good' : 'notice-warn'}`}>
                          {replyNotice}
                        </div>
                      ) : null}
                      <div className="admin-reply-actions">
                        <button type="submit" className="btn btn-primary" disabled={replyBusy}>
                          {replyBusy ? (
                            <>
                              <span className="btn-spinner" aria-hidden="true" /> Sending reply…
                            </>
                          ) : (
                            <>
                              Send reply <ArrowUpRight size={16} />
                            </>
                          )}
                        </button>
                        <span className="muted small">
                          {ticketDetail.ticket.discord_user_id
                            ? 'Delivered to the ticket thread and by Discord DM.'
                            : 'Customer is not linked to Discord; reply lands in their ticket thread.'}
                        </span>
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="admin-empty tall">Select a ticket to get started.</div>
                )}
              </section>
            </div>
          </div>
        ) : tab === 'guard' ? (
          <GuardTab guard={data.guard} onRefresh={() => loadData(true)} />
        ) : tab === 'growth' ? (
          <GrowthTab
            coupons={data.coupons ?? []}
            reviews={data.reviews ?? []}
            onRefresh={() => loadData(true)}
            onSessionLost={handleSessionLost}
          />
        ) : (
          <CatalogTab
            products={data.products}
            edits={productEdits}
            savingId={savingProductId}
            notices={productNotices}
            onChange={(id, field, value) =>
              setProductEdits((previous) => ({
                ...previous,
                [id]: {
                  downloadUrl: previous[id]?.downloadUrl ?? '',
                  fulfillmentNote: previous[id]?.fulfillmentNote ?? '',
                  loaderVersion: previous[id]?.loaderVersion ?? '',
                  [field]: value,
                },
              }))
            }
            onSave={(id) => void saveProduct(id)}
          />
        )}
      </main>
    </div>
  );
}
