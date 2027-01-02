import { Link } from 'react-router-dom';
import { ArrowUpRight, ChatIcon } from '../components';

export default function RefundsPage() {
  return (
    <div className="container policy-page">
      <div className="page-heading">
        <span className="section-label">LEGAL</span>
        <h1>
          Refund <em className="serif-accent">policy.</em>
        </h1>
        <p>Digital goods need clear rules. Here is exactly when we refund and when we do not.</p>
      </div>

      <div className="policy-layout">
        <article className="panel policy-card">
          <h2>Before you see your key</h2>
          <p>
            If you paid but your key never appeared, contact support with your order reference and email. We
            will issue the key or refund the full amount.
          </p>

          <h2>After you see your key</h2>
          <p>
            License keys are digital goods delivered instantly. Once the key is shown on your order page, the
            sale is final. We do not refund because of a change of mind, a game ban, a game patch, or because a
            tool was used against these terms.
          </p>

          <h2>If the key does not work</h2>
          <p>
            If your key fails to log in, or the loader will not start on a supported PC, open a support ticket
            within 7 days of purchase. Give us a chance to fix it or send a new build. If we cannot get it working,
            we refund the order.
          </p>

          <h2>Revoked keys</h2>
          <p>
            Keys revoked for sharing, resale, leaks, fraud, abuse or payment chargebacks are not refunded. A
            device reset is free once every 24 hours from your order page.
          </p>

          <h2>How refunds are paid</h2>
          <p>
            Approved refunds go back to the original payment method through Stripe. They usually arrive in 5 to
            10 business days. Your license key is revoked when the refund is issued.
          </p>

          <h2>Renewals and upgrades</h2>
          <p>
            Renewals add time to the same key. Upgrades restart the term from the upgrade payment. These are
            digital purchases and follow the same rules as a new key.
          </p>
          <div className="delivery-actions">
            <Link to="/support" className="btn btn-primary">
              <ChatIcon size={18} /> Open a ticket
            </Link>
            <Link to="/terms" className="btn btn-outline">
              Terms of service <ArrowUpRight size={16} />
            </Link>
          </div>
        </article>

        <aside className="panel side-card policy-side">
          <ChatIcon size={22} />
          <h3>Need a refund?</h3>
          <p>
            Open a ticket with your order reference, what you bought, and what went wrong. Include a screenshot
            of any error. Staff reply in the ticket.
          </p>
          <Link to="/support" className="text-link">
            Go to support →
          </Link>
        </aside>
      </div>
    </div>
  );
}
