import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ChatIcon,
  CheckIcon,
  CopyButton,
  DiscordIcon,
  DownloadIcon,
  ShieldIcon,
  Spinner,
  StatusBadge,
} from '../components';
import { useConfig } from '../config';
import { ApiError, api, formatDate, formatMoney, type OrderLookupResponse, type PublicOrder } from '../lib';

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

function OrderDetails({ order, token }: { order: PublicOrder; token: string }) {
  const config = useConfig();
  const linkCommand = order.linkCode ? `/link code:${order.linkCode}` : '';
  const deliveryText =
    order.fulfillmentNote && (config.discordConfigured || order.downloadUrl)
      ? order.fulfillmentNote
      : order.downloadUrl
        ? 'Your download is ready above. Keep your license key safe.'
        : 'No download link is set yet. Open a support ticket with your order reference and the team will hand over the build.';
  const privatePath = `/order/${encodeURIComponent(order.orderRef)}?t=${encodeURIComponent(token)}`;
  const absolutePrivateUrl = typeof window !== 'undefined' ? `${window.location.origin}${privatePath}` : privatePath;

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

      <div className="order-grid">
        <div className="order-main">
          <section className="key-card">
            <div className="key-head">
              <span className="mono">LICENSE KEY</span>
              <CopyButton value={order.licenseKey ?? ''} label="Copy key" />
            </div>
            <div className="license-value">{order.licenseKey ?? '—'}</div>
            <div className="key-meta">
              <div>
                <span>Order</span>
                <strong className="mono">{order.orderRef}</strong>
              </div>
              <div>
                <span>License</span>
                <strong>{order.tierLabel}</strong>
              </div>
              <div>
                <span>Paid</span>
                <strong>{formatMoney(order.amountCents, order.currency)}</strong>
              </div>
            </div>
            <p className="key-note">
              Use this key in the Extended loader. It locks to one PC on the first login. Need to
              move to a new PC? Open a support ticket and staff can reset your device.
            </p>
          </section>

          {config.discordConfigured ? (
            <section className="panel link-panel">
              <div className="panel-head">
                <span className="icon-badge">
                  <DiscordIcon size={20} />
                </span>
                <div>
                  <h2>Link Discord</h2>
                  <p>So support knows this license belongs to you before you open a ticket.</p>
                </div>
              </div>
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
                <li>
                  <span className="step-index">3</span>
                  <div>
                    <strong>You&apos;re linked.</strong>
                    <p>
                      Run <code>/orders</code> to check your licenses, or <code>/support</code> to open a
                      ticket with your purchases attached.
                    </p>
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

          <section className="panel delivery-panel">
            <div className="panel-head">
              <span className="icon-badge">
                <DownloadIcon size={20} />
              </span>
              <div>
                <h2>Your build</h2>
                <p>Download link and delivery notes for this license.</p>
              </div>
            </div>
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
                <dt>Discord</dt>
                <dd>{order.discordLinked ? 'Linked' : 'Not linked yet'}</dd>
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

  useEffect(() => {
    if (!ref || !token) {
      setState('missing');
      return;
    }
    let active = true;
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
  return <OrderDetails order={data.order} token={data.token} />;
}
