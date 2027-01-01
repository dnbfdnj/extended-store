import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CopyButton, DownloadIcon } from '../components';
import { quickLoaderSnippet } from '../developerCode';
import {
  ApiError,
  api,
  formatDate,
  licenseDaysLeft,
  licenseState,
  licenseStateLabel,
  type AdminOrder,
  type LicenseState,
} from '../lib';

type Filter = 'all' | LicenseState;
type LicenseAction = 'revoke' | 'restore' | 'reset-hwid';

const FILTERS: Array<[Filter, string]> = [
  ['all', 'All'],
  ['active', 'Active'],
  ['unused', 'Unused'],
  ['expired', 'Expired'],
  ['revoked', 'Revoked'],
];

function LicenseBadge({ state }: { state: LicenseState }) {
  const tone =
    state === 'active'
      ? 'badge-paid'
      : state === 'unused'
        ? 'badge-pending'
        : state === 'expired'
          ? 'badge-canceled'
          : 'badge-failed';
  return <span className={`badge ${tone}`}>{licenseStateLabel(state)}</span>;
}

function expiryText(order: AdminOrder): { label: string; sub: string } {
  if (!order.license_expires_at) {
    return { label: 'Never', sub: order.license_days === 0 ? 'Lifetime / one-time' : 'No expiry date' };
  }
  const state = licenseState(order);
  const days = licenseDaysLeft(order.license_expires_at);
  const sub = state === 'expired' ? 'Expired' : days === null ? '' : `${days} day${days === 1 ? '' : 's'} left`;
  return { label: formatDate(order.license_expires_at, false), sub };
}

function shortHwid(hwid: string): string {
  return hwid.length > 22 ? `${hwid.slice(0, 12)}…${hwid.slice(-6)}` : hwid;
}

export default function KeysTab({
  orders,
  storeUrl,
  onRefresh,
  onSessionLost,
}: {
  orders: AdminOrder[];
  storeUrl: string;
  onRefresh: () => Promise<void> | void;
  onSessionLost: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ key: string; text: string; error?: boolean } | null>(null);

  const licenses = useMemo(
    () =>
      orders
        .filter((order) => order.status === 'paid' && Boolean(order.license_key))
        .sort(
          (a, b) =>
            Date.parse(b.paid_at ?? b.created_at) - Date.parse(a.paid_at ?? a.created_at),
        ),
    [orders],
  );

  const counts = useMemo(() => {
    const next: Record<Filter, number> = { all: licenses.length, active: 0, unused: 0, expired: 0, revoked: 0 };
    for (const order of licenses) next[licenseState(order)] += 1;
    return next;
  }, [licenses]);

  const query = search.trim().toLowerCase();
  const filtered = licenses.filter((order) => {
    if (filter !== 'all' && licenseState(order) !== filter) return false;
    if (!query) return true;
    return [
      order.license_key ?? '',
      order.order_ref,
      order.email,
      order.product_name,
      order.tier_label,
      order.license_hwid ?? '',
    ]
      .join(' ')
      .toLowerCase()
      .includes(query);
  });

  const base = (
    storeUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://extended-store.netlify.app')
  ).replace(/\/+$/, '');

  async function runAction(order: AdminOrder, action: LicenseAction) {
    const key = order.license_key;
    if (!key || busyKey) return;
    setBusyKey(key);
    setNotice(null);
    try {
      const result = await api<{ ok: boolean; message: string }>(
        `/api/admin/licenses/${encodeURIComponent(key)}`,
        { method: 'PATCH', body: JSON.stringify({ action }) },
      );
      setNotice({ key, text: result.message });
      await onRefresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionLost();
        return;
      }
      setNotice({
        key,
        text: error instanceof Error ? error.message : 'Could not update the license.',
        error: true,
      });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="admin-tab-body">
      <div className="admin-heading">
        <div>
          <h1>License keys</h1>
          <p>
            Your own key system, aligned with the store. Every paid order gets one key. Keys lock
            to one PC on first login and the loader checks them through your API. Press{' '}
            <strong>C++ code</strong> on a key to open ready-to-paste loader code.
          </p>
        </div>
        <div className="keys-head-actions">
          <Link to="/developers" className="btn btn-outline btn-small">
            Developer hub <ArrowUpRight size={15} />
          </Link>
          <label className="search-field">
            <span className="sr-only">Search license keys</span>
            <input
              type="search"
              placeholder="Search key, email, product, device…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
      </div>

      {notice ? (
        <div className={`notice ${notice.error ? 'notice-warn' : 'notice-good'}`}>
          <span>
            <strong className="mono small">{notice.key}</strong> — {notice.text}
          </span>
        </div>
      ) : null}

      <section className="admin-panel keys-table-panel">
        <div className="keys-summary-row">
          <div className="filter-row">
            {FILTERS.map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={`filter-chip ${filter === value ? 'active' : ''}`}
                onClick={() => setFilter(value)}
              >
                {label} ({counts[value]})
              </button>
            ))}
          </div>
          <div className="keys-summary-facts">
            <span>
              <strong>{counts.all}</strong> keys
            </span>
            <span>
              <strong>{licenses.filter((order) => Boolean(order.license_hwid)).length}</strong> devices locked
            </span>
          </div>
        </div>

        {licenses.length === 0 ? (
          <div className="admin-empty">
            No license keys yet. When an order is paid, its key lands here automatically, ready for
            the loader.
          </div>
        ) : filtered.length === 0 ? (
          <div className="admin-empty">No keys match this filter.</div>
        ) : (
          <div className="table-wrap">
            <table className="admin-table keys-table">
              <thead>
                <tr>
                  <th>License key</th>
                  <th>Product</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th>Device</th>
                  <th>Expires</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((order) => {
                  const key = order.license_key!;
                  const state = licenseState(order);
                  const expiry = expiryText(order);
                  const active = selectedKey === key;
                  const busy = busyKey === key;
                  const snippet = active ? quickLoaderSnippet(base, key, order.product_slug ?? '') : '';
                  return (
                    <Fragment key={key}>
                      <tr className={active ? 'keys-row-active' : ''}>
                        <td>
                          <span className="mono small">{key}</span>
                          <span className="cell-sub">
                            <CopyButton value={key} label="Copy key" className="copy-btn-small" />
                          </span>
                        </td>
                        <td>
                          <strong>
                            {order.product_name} {order.tier_label}
                          </strong>
                          <span className="cell-sub mono">{order.order_ref}</span>
                        </td>
                        <td>{order.email}</td>
                        <td>
                          <LicenseBadge state={state} />
                          {order.license_activated_at && state !== 'unused' ? (
                            <span className="cell-sub">
                              Activated {formatDate(order.license_activated_at, false)}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          {order.license_hwid ? (
                            <>
                              <span className="mono small" title={order.license_hwid}>
                                {shortHwid(order.license_hwid)}
                              </span>
                              <span className="cell-sub">
                                {order.license_last_seen_at
                                  ? `Last check ${formatDate(order.license_last_seen_at)}`
                                  : 'Not checked in yet'}
                              </span>
                            </>
                          ) : (
                            <span className="muted small">Not bound yet</span>
                          )}
                        </td>
                        <td className="nowrap">
                          <span>{expiry.label}</span>
                          <span className="cell-sub">{expiry.sub}</span>
                        </td>
                        <td>
                          <div className="keys-actions">
                            <button
                              type="button"
                              className={`filter-chip ${active ? 'active' : ''}`}
                              onClick={() => setSelectedKey(active ? null : key)}
                              title="Show C++ loader code for this key"
                              aria-expanded={active}
                            >
                              C++ code
                            </button>
                            {order.license_hwid ? (
                              <button
                                type="button"
                                className="filter-chip"
                                onClick={() => void runAction(order, 'reset-hwid')}
                                disabled={busy}
                                title="Unlock this key so it can bind to a new PC"
                              >
                                Reset device
                              </button>
                            ) : null}
                            {state === 'revoked' ? (
                              <button
                                type="button"
                                className="filter-chip"
                                onClick={() => void runAction(order, 'restore')}
                                disabled={busy}
                              >
                                Restore
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="filter-chip keys-danger"
                                onClick={() => void runAction(order, 'revoke')}
                                disabled={busy}
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {active ? (
                        <tr className="keys-code-row">
                          <td colSpan={7}>
                            <div className="keys-code-inline">
                              <div className="keys-code-inline-head">
                                <div className="keys-code-inline-title">
                                  <span className="keys-code-title">C++ loader code</span>
                                  <span className="mono small">{key}</span>
                                  <LicenseBadge state={state} />
                                </div>
                                <div className="keys-code-inline-actions">
                                  <CopyButton value={snippet} label="Copy code" />
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-small"
                                    onClick={() => setSelectedKey(null)}
                                  >
                                    Close
                                  </button>
                                </div>
                              </div>
                              <pre className="code-block" tabIndex={0}>
                                <code>{snippet}</code>
                              </pre>
                              <p className="code-panel-note">
                                Put this in <code>main.cpp</code> next to <code>extended_auth.hpp</code>.
                                When the key is valid for this product, <code>open_cheat()</code> runs.
                                Replace its body with your cheat loader. The guard thread re-checks the
                                key every 5 minutes while the cheat runs.
                              </p>
                              <div className="code-downloads">
                                <a
                                  className="btn btn-outline btn-small"
                                  href="/developer/extended_auth.hpp"
                                  download
                                >
                                  <DownloadIcon size={15} /> extended_auth.hpp
                                </a>
                                <a
                                  className="btn btn-outline btn-small"
                                  href="/developer/main.cpp"
                                  download
                                >
                                  <DownloadIcon size={15} /> main.cpp
                                </a>
                                <Link to="/developers#cpp-loader" className="btn btn-ghost btn-small">
                                  Full guide <ArrowUpRight size={14} />
                                </Link>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="keys-legend">
          <strong>How the key system works</strong>
          <ul>
            <li>Paid order → key appears here and on the buyer order page.</li>
            <li>A key only works for the product it was bought for.</li>
            <li>First login binds the key to that PC. Other PCs get “device locked”.</li>
            <li>Revoke blocks logins. Reset device frees the key for a new PC.</li>
            <li>Expiry starts at payment. Lifetime and one-time keys never expire.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
