import { Link } from 'react-router-dom';
import { ArrowUpRight, ShieldIcon } from '../components';

export default function TermsPage() {
  return (
    <div className="container policy-page">
      <div className="page-heading">
        <span className="section-label">LEGAL</span>
        <h1>
          Terms of <em className="serif-accent">service.</em>
        </h1>
        <p>Plain rules for buying and using an Extended license. Last updated January 2026.</p>
      </div>

      <div className="policy-layout">
        <article className="panel policy-card">
          <h2>1. What you buy</h2>
          <p>
            Extended sells digital license keys for software tools. A purchase gives you one private key for the
            product and term you picked. One paid order equals one key.
          </p>

          <h2>2. Delivery</h2>
          <p>
            Your key appears on a private order page right after payment. You can also connect Discord to get
            your key by DM. Delivery is instant and digital. Keep your order link private: anyone with the link
            can see your key.
          </p>

          <h2>3. One key, one PC</h2>
          <p>
            A key locks to one PC on first login. You may reset your device from your order page once every 24
            hours. Sharing, reselling, leaking or publishing keys is not allowed. Revoked keys stop working and
            are not refunded.
          </p>

          <h2>4. Terms and renewal</h2>
          <p>
            Key time starts at payment. You can renew the same key to add time, or upgrade it. Expired keys stop
            working until renewed. Lifetime and one-time keys do not expire.
          </p>

          <h2>5. Acceptable use</h2>
          <p>
            Use Extended only where you accept the risk and the rules of the game you play. Do not use our tools
            to harm other people, break the law, or attack our store, bot or license servers. We may revoke a key
            for abuse, fraud, chargebacks or leaks.
          </p>

          <h2>6. Changes and contact</h2>
          <p>
            We may update these terms or product features. Big changes are noted on Discord. Questions? Open a
            ticket on the support page before or after you buy.
          </p>
          <div className="delivery-actions">
            <Link to="/refunds" className="btn btn-primary">
              Refund policy <ArrowUpRight size={16} />
            </Link>
            <Link to="/support" className="btn btn-outline">
              Contact support
            </Link>
          </div>
        </article>

        <aside className="panel side-card policy-side">
          <ShieldIcon size={22} />
          <h3>Short version</h3>
          <p>Digital key delivered instantly. One key, one PC. Do not share keys. No refunds after you see the key, except when the key fails and we cannot fix it.</p>
        </aside>
      </div>
    </div>
  );
}
