import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CopyButton, DownloadIcon, ShieldIcon, Spinner } from '../components';
import { useConfig } from '../config';
import { api } from '../lib';

type AuthState = 'checking' | 'login' | 'ok';
type CodeTab = 'main.cpp' | 'extended_auth.hpp';

interface DevLink {
  label: string;
  url: string;
  note: string;
  tag: string;
}

const CODE_TABS: CodeTab[] = ['main.cpp', 'extended_auth.hpp'];
const GITHUB_REPO = 'https://github.com/dnbfdnj/extended-store';

export default function DevelopersPage() {
  const config = useConfig();
  const [state, setState] = useState<AuthState>('checking');
  const [tab, setTab] = useState<CodeTab>('main.cpp');
  const [files, setFiles] = useState<Partial<Record<CodeTab, string>>>({});
  const [fileError, setFileError] = useState('');

  const base = (
    config.storeUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://extended-store.netlify.app')
  ).replace(/\/+$/, '');
  const invite = config.discordInviteUrl || 'https://discord.gg/3jQvDmM29V';

  useEffect(() => {
    let active = true;
    api<{ authenticated: boolean }>('/api/admin/session')
      .then(() => {
        if (active) setState('ok');
      })
      .catch(() => {
        if (active) setState('login');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (state !== 'ok' || files[tab]) return;
    let active = true;
    setFileError('');
    fetch(`/developer/${tab}`, { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((text) => {
        if (active) setFiles((previous) => ({ ...previous, [tab]: text }));
      })
      .catch((error) => {
        if (active) setFileError(error instanceof Error ? error.message : 'Could not load the file.');
      });
    return () => {
      active = false;
    };
  }, [state, tab, files]);

  if (state === 'checking') {
    return (
      <div className="container state-page">
        <div className="state-card">
          <Spinner label="Checking staff access…" />
        </div>
      </div>
    );
  }

  if (state === 'login') {
    return (
      <div className="container state-page">
        <div className="state-card">
          <span className="state-icon">
            <ShieldIcon size={24} />
          </span>
          <span className="section-label">STAFF ONLY</span>
          <h1>
            Staff <em className="serif-accent">sign in</em> required.
          </h1>
          <p>
            The developer hub holds the owner links, license API and loader code. Sign in to the
            owner console first, then come back here.
          </p>
          <div className="state-actions">
            <Link to="/admin" className="btn btn-primary">
              Sign in to owner console <ArrowUpRight size={16} />
            </Link>
            <Link to="/" className="btn btn-outline">
              Back to store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const links: DevLink[] = [
    {
      label: 'Storefront',
      url: base,
      note:
        config.paymentsMode === 'demo'
          ? 'Public storefront. Checkout is in demo mode on this deployment.'
          : config.stripeTestMode
            ? 'Live public store. Card checkout is open in Stripe test mode.'
            : 'Live public store. Card checkout is open with Stripe.',
      tag: 'Live',
    },
    {
      label: 'Owner console',
      url: `${base}/admin`,
      note: 'Orders, license keys, support tickets and Server Guard.',
      tag: 'Staff',
    },
    {
      label: 'Developer hub',
      url: `${base}/developers`,
      note: 'This page. Share it with staff only.',
      tag: 'Staff',
    },
    {
      label: 'License API',
      url: `${base}/developers#license-api`,
      note: 'Login, check and logout routes for the loader.',
      tag: 'API',
    },
    {
      label: 'C++ header',
      url: `${base}/developer/extended_auth.hpp`,
      note: 'Single-header license client. WinHTTP only, no extra libraries.',
      tag: 'C++',
    },
    {
      label: 'C++ example',
      url: `${base}/developer/main.cpp`,
      note: 'Loader skeleton. Put your cheat code in open_cheat().',
      tag: 'C++',
    },
    {
      label: 'GitHub repo',
      url: GITHUB_REPO,
      note: 'Source code on main. Guard changes deploy to Render through GitHub Actions.',
      tag: 'Live',
    },
    {
      label: 'GitHub Actions',
      url: `${GITHUB_REPO}/actions`,
      note: 'Keep-awake ping every 5 minutes and manual game update backup runs.',
      tag: 'Live',
    },
    {
      label: 'Render · guard',
      url: 'https://dashboard.render.com/web/srv-dcs26o8m7kps73augifg',
      note: 'Free web service running the bot, Server Guard, giveaways and game updates.',
      tag: 'Live',
    },
    {
      label: 'Guard health',
      url: 'https://extended-guard.onrender.com/health',
      note: 'Live guard status: bot online, game updates and giveaway state.',
      tag: 'API',
    },
    {
      label: 'Netlify',
      url: 'https://app.netlify.com/sites/extended-store',
      note: 'Static storefront. /api/* proxies to the backend worker.',
      tag: 'Live',
    },
    {
      label: 'Backend worker',
      url: 'https://veyra-store-n9ftbx-preview.freebuff.site',
      note: 'API, license keys and D1 database (preview environment).',
      tag: 'API',
    },
    {
      label: 'Stripe · test',
      url: 'https://dashboard.stripe.com/test/apikeys',
      note: 'Test secret key and test webhook for card checkout.',
      tag: 'Test mode',
    },
    {
      label: 'Stripe · live',
      url: 'https://dashboard.stripe.com/apikeys',
      note: 'Add live keys after Stripe activates the account.',
      tag: 'After approval',
    },
    {
      label: 'Discord Developer Portal',
      url: 'https://discord.com/developers/applications/1587773739976761467',
      note: 'Bot app “Extended’s Guard”: token, interactions URL and commands.',
      tag: 'Live',
    },
    {
      label: 'Discord server',
      url: invite,
      note: 'Server “extended.exe”. The staff-only #developer channel links this hub.',
      tag: 'Live',
    },
    {
      label: 'Staff channel #developer',
      url: 'https://discord.com/channels/1522248774146326709/1588674052183040201',
      note: 'Private staff-only channel with the dev hub, C++ files and dashboards linked.',
      tag: 'Staff',
    },
  ];

  const apiBase = `${base}/api/auth`;
  const loginRequest = `POST ${apiBase}/login\nContent-Type: application/json\n\n{\n  "key": "EXTD-XXXX-XXXX-XXXX-XXXX",\n  "hwid": "my-pc-001",\n  "product": "fortnite-external"\n}`;
  const loginResponse = `{\n  "success": true,\n  "message": "License valid.",\n  "sessionToken": "…",\n  "product": "Fortnite External",\n  "productSlug": "fortnite-external",\n  "plan": "Monthly",\n  "expiresAt": "2027-01-31T…Z",\n  "daysLeft": 30,\n  "hwid": "my-pc-001"\n}`;
  const checkRequest = `POST ${apiBase}/check\nContent-Type: application/json\n\n{\n  "sessionToken": "…",\n  "hwid": "my-pc-001"\n}`;
  const checkResponse = `{\n  "success": true,\n  "valid": true,\n  "sessionExpiresAt": "2027-01-02T…Z",\n  "product": "Fortnite External",\n  "productSlug": "fortnite-external",\n  "plan": "Monthly",\n  "daysLeft": 29\n}`;
  const logoutRequest = `POST ${apiBase}/logout\nContent-Type: application/json\n\n{\n  "sessionToken": "…"\n}`;
  const logoutResponse = `{\n  "success": true,\n  "message": "Session closed."\n}`;
  const loginError = `{\n  "success": false,\n  "code": "device_locked",\n  "message": "This key is locked to another device. Ask staff to reset your device."\n}`;

  return (
    <div className="container dev-page">
      <div className="dev-hero">
        <span className="section-label">STAFF · DEVELOPER HUB</span>
        <h1>
          Everything for <em className="serif-accent">building.</em>
        </h1>
        <p>
          Your own key system, the loader API, C++ code and every dev link in one staff-only page.
          Keys stay aligned with paid orders on the store.
        </p>
        <div className="dev-hero-actions">
          <CopyButton value={`${base}/developers`} label="Copy hub link" />
          <CopyButton value={`${base}/admin`} label="Copy admin link" />
          <Link to="/admin" className="btn btn-primary btn-small">
            Open owner console <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>

      <section className="dev-section">
        <div className="dev-section-head">
          <span className="section-label">QUICK LINKS</span>
          <h2>All your dev links.</h2>
          <p>Open a card to jump to that tool. Tags show which services are live, staff-only or API endpoints.</p>
        </div>
        <div className="dev-links-grid">
          {links.map((link) => {
            const external = !link.url.startsWith(base);
            const pending = /setup pending/i.test(link.tag);
            return (
              <a
                key={link.label}
                className="dev-link-card"
                href={link.url}
                {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              >
                <div className="dev-link-top">
                  <strong>{link.label}</strong>
                  <ArrowUpRight size={16} />
                </div>
                <span className={`dev-tag ${pending ? 'dev-tag-warn' : ''}`}>{link.tag}</span>
                <p>{link.note}</p>
                <span className="mono dev-link-url">{link.url}</span>
              </a>
            );
          })}
        </div>
      </section>

      <section className="dev-section" id="license-api">
        <div className="dev-section-head">
          <span className="section-label">LICENSE API</span>
          <h2>Your own key system.</h2>
          <p>
            Base URL: <code>{apiBase}</code>. Every paid order gets one key. The API checks the same
            license record as Admin → Keys, so revoke, restore and device resets apply at once.
          </p>
        </div>

        <div className="dev-api-grid">
          <article className="admin-panel dev-api-card">
            <div className="dev-api-head">
              <span className="dev-method">POST</span>
              <code>/api/auth/login</code>
              <CopyButton value={loginRequest} label="Copy request" className="copy-btn-small" />
            </div>
            <p>
              Check a key and start a session. The key, device ID and product slug must match a paid
              order. The first login locks the key to <code>hwid</code>; another device gets HTTP 409{' '}
              <code>device_locked</code>. A key for another product gets HTTP 403{' '}
              <code>product_mismatch</code>.
            </p>
            <span className="code-caption mono">REQUEST</span>
            <pre className="code-block code-block-sm">
              <code>{loginRequest}</code>
            </pre>
            <span className="code-caption mono">RESPONSE · 200</span>
            <pre className="code-block code-block-sm">
              <code>{loginResponse}</code>
            </pre>
            <span className="code-caption mono">ERROR EXAMPLE · 409</span>
            <pre className="code-block code-block-sm">
              <code>{loginError}</code>
            </pre>
          </article>

          <article className="admin-panel dev-api-card">
            <div className="dev-api-head">
              <span className="dev-method">POST</span>
              <code>/api/auth/check</code>
              <CopyButton value={checkRequest} label="Copy request" className="copy-btn-small" />
            </div>
            <p>
              Call every 5 minutes while the cheat runs. Each successful check extends the session by
              24 hours. Returns <code>valid: false</code> when the key is revoked, expired, reset to a
              new device or the session ended.
            </p>
            <span className="code-caption mono">REQUEST</span>
            <pre className="code-block code-block-sm">
              <code>{checkRequest}</code>
            </pre>
            <span className="code-caption mono">RESPONSE · 200</span>
            <pre className="code-block code-block-sm">
              <code>{checkResponse}</code>
            </pre>
          </article>

          <article className="admin-panel dev-api-card">
            <div className="dev-api-head">
              <span className="dev-method">POST</span>
              <code>/api/auth/logout</code>
              <CopyButton value={logoutRequest} label="Copy request" className="copy-btn-small" />
            </div>
            <p>End the session on the server. Optional: closing the loader also stops checks.</p>
            <span className="code-caption mono">REQUEST</span>
            <pre className="code-block code-block-sm">
              <code>{logoutRequest}</code>
            </pre>
            <span className="code-caption mono">RESPONSE · 200</span>
            <pre className="code-block code-block-sm">
              <code>{logoutResponse}</code>
            </pre>
          </article>
        </div>

        <div className="admin-panel dev-rules">
          <div className="admin-panel-head">
            <div>
              <h2>Key rules</h2>
              <p>How the system keeps every buyer key organized.</p>
            </div>
          </div>
          <ul className="dev-rule-list">
            <li>
              <strong>One paid order = one key.</strong> Keys are issued by the Stripe webhook and
              appear on the order page, in the Discord orders channel and in Admin → Keys.
            </li>
            <li>
              <strong>Keys are locked to their product.</strong> A Fortnite key only works with the{' '}
              <code>fortnite-external</code> loader. Another product gets <code>product_mismatch</code>.
              Admin → Keys puts the right slug in each key&apos;s C++ code.
            </li>
            <li>
              <strong>One PC per key.</strong> The first login binds the key to the device ID. Wrong
              device → <code>device_locked</code>; staff click <strong>Reset device</strong> to free it.
            </li>
            <li>
              <strong>Expiry starts at payment.</strong> 1 Day, 3 Days, 1 Week, 2 Weeks and Monthly
              end after that many days. Lifetime and one-time keys never expire.
            </li>
            <li>
              <strong>Sessions renew while the loader checks.</strong> A session lasts 24 hours after
              the last successful <code>check()</code>. Revoke, restore and device reset close every
              active session for that key.
            </li>
            <li>
              <strong>Bad keys are rate limited.</strong> 12 bad logins from one IP in 10 minutes locks
              guessing from that IP for 10 minutes. A valid key still logs in. Keys are 16 random
              characters (80 bits).
            </li>
            <li>
              <strong>Keep secrets out of the loader.</strong> The loader needs only the key and the
              public API URL. Never ship bot tokens, Stripe keys, <code>GUARD_TOKEN</code> or{' '}
              <code>.env.local</code>.
            </li>
          </ul>
        </div>
      </section>

      <section className="dev-section" id="cpp-loader">
        <div className="dev-section-head">
          <span className="section-label">C++ LOADER</span>
          <h2>
            Key detected → <em className="serif-accent">cheat opens.</em>
          </h2>
          <p>
            The header logs in with the key and product slug, then runs your{' '}
            <code>open_cheat()</code>. A background guard keeps checking the key every 5 minutes while
            your cheat menu runs. Admin → Keys gives you the same code with a buyer key and product
            slug already inside.
          </p>
        </div>

        <ol className="dev-steps">
          <li>
            <strong>Download both files.</strong> Keep them in one folder:{' '}
            <a className="text-link" href="/developer/extended_auth.hpp" download>
              extended_auth.hpp
            </a>{' '}
            and{' '}
            <a className="text-link" href="/developer/main.cpp" download>
              main.cpp
            </a>
            .
          </li>
          <li>
            <strong>Build on Windows.</strong> Open “x64 Native Tools Command Prompt for VS” in that
            folder and run <code>cl /std:c++17 /EHsc main.cpp winhttp.lib</code>. MinGW also works:{' '}
            <code>g++ -std=c++17 main.cpp -lwinhttp -o main.exe</code>.
          </li>
          <li>
            <strong>Run main.exe and paste a key.</strong> Set <code>productSlug</code> in main.cpp
            for your game (slugs are listed at the top of the file). A valid key for that product
            starts the guard thread and runs <code>open_cheat()</code>. Bad, revoked, expired,
            wrong-product or locked key → the loader stops with the reason.
          </li>
          <li>
            <strong>Add your cheat.</strong> Replace the body of <code>open_cheat()</code> in{' '}
            <code>main.cpp</code> with your menu, DLL loader or EXE launch. Tell your AI to keep the{' '}
            <code>Auth</code>, <code>login</code>, <code>check</code> and guard thread flow.
          </li>
        </ol>

        <div className="admin-panel dev-code-panel">
          <div className="dev-code-head">
            <div className="filter-row dev-code-tabs">
              {CODE_TABS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`filter-chip ${tab === name ? 'active' : ''}`}
                  onClick={() => setTab(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="dev-code-actions">
              <CopyButton value={files[tab] ?? ''} label="Copy file" className="copy-btn-small" />
              <a className="btn btn-outline btn-small" href={`/developer/${tab}`} download>
                <DownloadIcon size={15} /> Download
              </a>
            </div>
          </div>
          <pre className="code-block dev-code-view" tabIndex={0}>
            <code>{files[tab] ?? (fileError ? `Could not load ${tab}: ${fileError}` : 'Loading…')}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
