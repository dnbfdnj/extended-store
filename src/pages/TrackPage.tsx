import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, KeyIcon, ShieldIcon } from '../components';
import { postJson } from '../lib';

export default function TrackPage() {
  const navigate = useNavigate();
  const [orderRef, setOrderRef] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const data = await postJson<{ orderRef: string; token: string }>('/api/orders/recover', {
        orderRef,
        email,
      });
      navigate(`/order/${encodeURIComponent(data.orderRef)}?t=${encodeURIComponent(data.token)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not find that order.');
      setSubmitting(false);
    }
  }

  return (
    <div className="container track-page">
      <div className="page-heading">
        <span className="section-label">ORDER RECOVERY</span>
        <h1>
          Find your <em className="serif-accent">license.</em>
        </h1>
        <p>Lost the order page? Enter the order reference and the email you paid with.</p>
      </div>

      <div className="track-grid">
        <section className="support-form-card">
          <h2>Recover an order</h2>
          <p className="form-intro">
            The reference starts with <code>EX-</code> and appears on your order page and Stripe receipt.
          </p>
          <form onSubmit={handleSubmit}>
            <label className="field">
              <span>Order reference</span>
              <input
                type="text"
                name="orderRef"
                placeholder="EX-XXXXXXXX"
                value={orderRef}
                onChange={(event) => setOrderRef(event.target.value.toUpperCase())}
                autoCapitalize="characters"
                spellCheck={false}
                required
                disabled={submitting}
              />
            </label>
            <label className="field">
              <span>Purchase email</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                disabled={submitting}
              />
            </label>
            {error ? (
              <div className="form-error" role="alert">
                {error}
              </div>
            ) : null}
            <button type="submit" className="btn btn-primary btn-large btn-block" disabled={submitting}>
              {submitting ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" /> Looking up order…
                </>
              ) : (
                <>
                  Open my order <ArrowUpRight size={18} />
                </>
              )}
            </button>
          </form>
          <p className="fine-print">
            Only paid orders can be recovered. If you have not paid, there is no license key yet.
          </p>
        </section>

        <aside className="track-help">
          <div className="support-info-card">
            <h2>Where do I find it?</h2>
            <ul className="info-list">
              <li>
                <span className="info-icon">
                  <KeyIcon size={18} />
                </span>
                <div>
                  <strong>The order page</strong>
                  <p>Your reference and license key are shown together right after checkout.</p>
                </div>
              </li>
              <li>
                <span className="info-icon">
                  <ShieldIcon size={18} />
                </span>
                <div>
                  <strong>Your Stripe receipt</strong>
                  <p>The order reference is also in the payment receipt sent by Stripe.</p>
                </div>
              </li>
            </ul>
          </div>
          <div className="support-info-card">
            <h2>Lost both?</h2>
            <p className="form-intro">
              Open a support ticket with the email you paid with and as much detail as you can. The team
              can look up the order in the console.
            </p>
            <Link to="/support" className="btn btn-outline btn-small">
              Open a support ticket <ArrowUpRight size={15} />
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
