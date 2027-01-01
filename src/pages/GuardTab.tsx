import { useEffect, useState } from 'react';
import { ArrowUpRight, CheckIcon, ShieldIcon } from '../components';
import {
  api,
  formatDate,
  postJson,
  type GuardEventView,
  type GuardOverview,
  type GuardSettingsView,
} from '../lib';

interface GuardForm {
  guildId: string;
  verifyChannelId: string;
  verifiedRoleId: string;
  unverifiedRoleId: string;
  verifyMode: 'standard' | 'purchase';
  minAccountAgeDays: string;
  logChannelId: string;
  guardEnabled: boolean;
  guardActionLimit: string;
  guardWindowSeconds: string;
  guardPunishment: 'strip' | 'lockdown';
  guardWhitelistText: string;
  guardTrustedRoles: string[];
}

type Notice = { kind: 'good' | 'warn' | 'bad'; text: string };

function formFromSettings(settings: GuardSettingsView): GuardForm {
  return {
    guildId: settings.guildId,
    verifyChannelId: settings.verifyChannelId,
    verifiedRoleId: settings.verifiedRoleId,
    unverifiedRoleId: settings.unverifiedRoleId,
    verifyMode: settings.verifyMode,
    minAccountAgeDays: String(settings.minAccountAgeDays),
    logChannelId: settings.logChannelId,
    guardEnabled: settings.guardEnabled,
    guardActionLimit: String(settings.guardActionLimit),
    guardWindowSeconds: String(settings.guardWindowSeconds),
    guardPunishment: settings.guardPunishment,
    guardWhitelistText: settings.guardWhitelist.join('\n'),
    guardTrustedRoles: settings.guardTrustedRoles,
  };
}

function parseIdText(value: string): string[] {
  return Array.from(new Set(value.split(/[\s,]+/).map((part) => part.trim()).filter(Boolean)));
}

function humanize(value: string): string {
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function outcomeTone(outcome: string): 'good' | 'warn' | 'bad' | 'muted' {
  if (
    [
      'verified',
      'roles_stripped',
      'roles_stripped_lockdown',
      'lockdown_enabled',
      'unverified_role_added',
      'verified_role_restored',
      'posted',
      'updated',
      'armed',
      'disabled',
    ].includes(outcome)
  ) {
    return outcome === 'lockdown_enabled' ? 'bad' : 'good';
  }
  if (['counted', 'exempt', 'enabled'].includes(outcome)) return 'warn';
  if (['containment_failed', 'role_assign_failed'].includes(outcome)) return 'bad';
  return 'muted';
}

function IdPicker({
  label,
  hint,
  value,
  onChange,
  options,
  emptyLabel = 'Not set',
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ id: string; label: string }>;
  emptyLabel?: string;
}) {
  const hasOptions = options.length > 0;
  const missingCurrent = Boolean(value) && !options.some((option) => option.id === value);
  return (
    <label className="field">
      <span>{label}</span>
      {hasOptions ? (
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{emptyLabel}</option>
          {missingCurrent ? <option value={value}>Current: {value}</option> : null}
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type="text"
          inputMode="numeric"
          placeholder="Discord ID (numbers only)"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function GuardEventRow({ event }: { event: GuardEventView }) {
  const tone = outcomeTone(event.outcome);
  return (
    <tr>
      <td className="nowrap">{formatDate(event.createdAt)}</td>
      <td>
        <strong>{humanize(event.action)}</strong>
        {event.points ? (
          <span className="cell-sub">
            {event.points > 0 ? `+${event.points}` : event.points} points
          </span>
        ) : null}
      </td>
      <td>
        {event.executorName ?? '—'}
        {event.executorId ? <span className="cell-sub mono">{event.executorId}</span> : null}
      </td>
      <td>
        <span className={`guard-tag guard-tag-${tone}`}>{humanize(event.outcome)}</span>
      </td>
      <td>{event.detail ?? '—'}</td>
    </tr>
  );
}

export default function GuardTab({
  guard,
  onRefresh,
}: {
  guard: GuardOverview;
  onRefresh: () => Promise<void> | void;
}) {
  const [form, setForm] = useState<GuardForm>(() => formFromSettings(guard.settings));
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);

  const settingsKey = `${guard.settings.guildId}|${guard.settings.updatedAt}|${guard.settings.verifyMessageId}`;
  useEffect(() => {
    setForm(formFromSettings(guard.settings));
    // Reset the form when the saved settings change on the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey]);

  const discord = guard.discord;
  const roles = discord?.roles ?? [];
  const roleOptions = roles
    .filter((role) => !role.isEveryone)
    .map((role) => ({
      id: role.id,
      label: `@${role.name}${role.dangerous ? ' · dangerous' : ''}${role.managed ? ' · managed' : ''}`,
    }));
  const channelOptions = (discord?.channels ?? [])
    .filter((channel) => channel.type === 0 || channel.type === 5)
    .map((channel) => ({ id: channel.id, label: `#${channel.name}` }));
  const trustedChoices = roles.filter((role) => !role.isEveryone);
  const hasDiscord = Boolean(guard.flags.botToken && form.guildId && discord && !discord.error);

  function update<K extends keyof GuardForm>(key: K, value: GuardForm[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function buildPayload() {
    return {
      guildId: form.guildId.trim(),
      verifyChannelId: form.verifyChannelId.trim(),
      verifiedRoleId: form.verifiedRoleId.trim(),
      unverifiedRoleId: form.unverifiedRoleId.trim(),
      verifyMode: form.verifyMode,
      minAccountAgeDays: Number(form.minAccountAgeDays || 0),
      logChannelId: form.logChannelId.trim(),
      guardEnabled: form.guardEnabled,
      guardActionLimit: Number(form.guardActionLimit || 4),
      guardWindowSeconds: Number(form.guardWindowSeconds || 60),
      guardPunishment: form.guardPunishment,
      guardWhitelist: parseIdText(form.guardWhitelistText),
      guardTrustedRoles: form.guardTrustedRoles,
    };
  }

  async function persist(silent = false): Promise<boolean> {
    try {
      await api('/api/admin/guard', {
        method: 'PATCH',
        body: JSON.stringify(buildPayload()),
      });
      if (!silent) setNotice({ kind: 'good', text: 'Server guard settings saved.' });
      return true;
    } catch (error) {
      setNotice({
        kind: 'bad',
        text: error instanceof Error ? error.message : 'Could not save server guard settings.',
      });
      return false;
    }
  }

  async function runAction(key: string, action: () => Promise<string>) {
    if (busy) return;
    setBusy(key);
    setNotice(null);
    try {
      if (!(await persist(true))) return;
      const message = await action();
      setNotice({ kind: 'good', text: message });
    } catch (error) {
      setNotice({
        kind: 'bad',
        text: error instanceof Error ? error.message : 'The action failed.',
      });
    } finally {
      setBusy('');
      await onRefresh();
    }
  }

  async function handleSave() {
    if (busy) return;
    setBusy('save');
    setNotice(null);
    const ok = await persist(false);
    setBusy('');
    if (ok) await onRefresh();
  }

  function handlePostPanel() {
    void runAction('panel', async () => {
      const result = await postJson<{ ok: boolean; message: string }>('/api/admin/guard/panel', {
        guildId: form.guildId.trim(),
      });
      return result.message;
    });
  }

  function handleScan() {
    void runAction('scan', async () => {
      const result = await postJson<{ ok: boolean; message: string }>('/api/admin/guard/scan', {
        guildId: form.guildId.trim(),
      });
      return result.message;
    });
  }

  function handleLockdown(enabled: boolean) {
    void runAction(enabled ? 'lockdown' : 'unlock', async () => {
      const result = await postJson<{ ok: boolean; message: string }>('/api/admin/guard/lockdown', {
        guildId: form.guildId.trim(),
        enabled,
      });
      return result.message;
    });
  }

  const siteUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-site';
  const locked = guard.settings.lockdown;

  return (
    <div className="admin-tab-body guard-tab">
      <div className="admin-heading">
        <div>
          <h1>Server Guard</h1>
          <p>Member verification, anti-nuke rules, and an emergency lockdown for your Discord server.</p>
        </div>
        <div className="guard-head-actions">
          <span className={`badge ${guard.runtime.online ? 'badge-paid' : 'badge-pending'}`}>
            {guard.runtime.online ? 'Live guard online' : 'Live guard offline'}
          </span>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => void handleSave()}
            disabled={Boolean(busy)}
          >
            {busy === 'save' ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>

      {notice ? (
        <div
          className={`notice ${
            notice.kind === 'good' ? 'notice-good' : notice.kind === 'bad' ? 'form-error' : 'notice-warn'
          }`}
          role={notice.kind === 'bad' ? 'alert' : 'status'}
        >
          {notice.kind === 'good' ? <CheckIcon size={17} /> : null}
          <span>{notice.text}</span>
        </div>
      ) : null}

      {locked ? (
        <div className="guard-lockdown-banner" role="alert">
          <div>
            <span className="section-label">LOCKDOWN ACTIVE</span>
            <strong>
              Dangerous role permissions are frozen{guard.settings.lockdownAt ? ` since ${formatDate(guard.settings.lockdownAt)}` : ''}.
            </strong>
            <p>
              Protected roles keep their permissions. Lift lockdown only when you are sure the server is
              safe; saved permissions are restored.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-small"
            onClick={() => handleLockdown(false)}
            disabled={Boolean(busy)}
          >
            {busy === 'unlock' ? 'Restoring…' : 'End lockdown'}
          </button>
        </div>
      ) : null}

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Live guard listener</h2>
            <p>Instant anti-nuke reactions and automatic unverified role on join.</p>
          </div>
          <span className={`badge ${guard.runtime.online ? 'badge-paid' : 'badge-pending'}`}>
            {guard.runtime.online ? 'Online' : 'Not connected'}
          </span>
        </div>

        <div className="guard-listener-grid">
          <div>
            <p className="guard-copy">
              The store, tickets, verification links and slash commands already run 24/7 on the hosted site.
              The live listener is a small Node process that stays connected to Discord so it can react
              to nukes in seconds. While it is not running, the bot shows offline in Discord and in this
              panel; slash commands and tickets still work.
            </p>
            {guard.runtime.online ? (
              <div className="guard-runtime-facts">
                <div>
                  <span>Bot</span>
                  <strong>@{guard.runtime.botUsername ?? discord?.botName ?? 'connected'}</strong>
                </div>
                <div>
                  <span>Last heartbeat</span>
                  <strong>{formatDate(guard.runtime.lastHeartbeatAt)}</strong>
                </div>
                <div>
                  <span>Intents</span>
                  <strong className="mono">{guard.runtime.intents ?? '—'}</strong>
                </div>
              </div>
            ) : (
              <div className="guard-code" aria-label="Live guard setup">
                <code>GUARD_URL={siteUrl}</code>
                <code>GUARD_TOKEN=a long random string saved in Sites → Secrets and on the host</code>
                <code>DISCORD_BOT_TOKEN=your bot token</code>
                <code>GUARD_MEMBERS_INTENT=1 (optional, join welcome + auto-role)</code>
                <code>PORT=8080 (optional, adds GET /health for free hosts and uptime pings)</code>
                <code>Start command: npm run guard:start</code>
              </div>
            )}
            {guard.runtime.lastError ? (
              <div className="notice notice-warn">
                <span>Last listener error: {guard.runtime.lastError}</span>
              </div>
            ) : null}
            {!guard.flags.guardToken ? (
              <div className="notice notice-warn">
                <span>
                  Add <code>GUARD_TOKEN</code> in Sites → Secrets (any long random string), then set the
                  same value on the listener host.
                </span>
              </div>
            ) : null}
          </div>
          <div className="guard-tips">
            <span className="mono side-label">LISTENER HOST</span>
            <p>
              Use any always-on Node host (a small VPS, Railway, Fly.io, or a free Render web service).
              Free web services sleep without traffic, so set <code>PORT</code> and ping <code>/health</code>{' '}
              every 10 minutes to keep the listener awake. Install dependencies once, set the variables, and
              keep <code>npm run guard:start</code> running.
            </p>
            <p>
              Without the listener, you still have manual <strong>Scan audit log</strong> and{' '}
              <strong>Lockdown</strong>, plus the owner-only <code>/lockdown</code> command in Discord.
            </p>
          </div>
        </div>
      </section>

      {discord?.error ? (
        <div className="notice notice-warn">
          <span>
            Discord lookup failed: {discord.error}. Check <code>DISCORD_BOT_TOKEN</code> and that the
            bot is in the server. You can still enter IDs by hand.
          </span>
        </div>
      ) : null}
      {!guard.flags.botToken ? (
        <div className="notice notice-warn">
          <span>
            Add <code>DISCORD_BOT_TOKEN</code> and <code>DISCORD_APPLICATION_ID</code> in Sites → Secrets
            to load your server channels and roles.
          </span>
        </div>
      ) : null}

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Member verification</h2>
            <p>New members open a private one-time link, then the bot swaps their Unverified role for Verified.</p>
          </div>
          <span className="mono muted">
            {guard.settings.verifyMessageId ? 'PANEL POSTED' : 'PANEL NOT POSTED'}
          </span>
        </div>

        <div className="guard-form-grid">
          <label className="field guard-span-2">
            <span>Discord server ID</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Right-click your server icon → Copy Server ID"
              value={form.guildId}
              onChange={(event) => update('guildId', event.target.value)}
            />
            <small>
              Turn on Discord Developer Mode to copy IDs. {discord?.guildName ? `Connected server: ${discord.guildName}.` : ''}
            </small>
          </label>

          <IdPicker
            label="Verification panel channel"
            hint="Channel where the Verify button is posted."
            value={form.verifyChannelId}
            onChange={(value) => update('verifyChannelId', value)}
            options={channelOptions}
          />
          <IdPicker
            label="Guard log channel"
            hint="Alerts for nukes, lockdowns and verifications. Falls back to the support channel."
            value={form.logChannelId}
            onChange={(value) => update('logChannelId', value)}
            options={channelOptions}
          />
          <IdPicker
            label="Verified role"
            hint="Given after verification. Must be below the Extended bot role."
            value={form.verifiedRoleId}
            onChange={(value) => update('verifiedRoleId', value)}
            options={roleOptions}
          />
          <IdPicker
            label="Unverified role"
            hint="Optional. Taken away after verification. Use it to hide channels from new members."
            value={form.unverifiedRoleId}
            onChange={(value) => update('unverifiedRoleId', value)}
            options={roleOptions}
          />
          <label className="field">
            <span>Who can verify</span>
            <select
              value={form.verifyMode}
              onChange={(event) => update('verifyMode', event.target.value as GuardForm['verifyMode'])}
            >
              <option value="standard">Any account old enough</option>
              <option value="purchase">Only buyers with a linked paid order</option>
            </select>
            <small>Purchase mode uses orders already linked with /link in Discord.</small>
          </label>
          <label className="field">
            <span>Minimum Discord account age (days)</span>
            <input
              type="number"
              min={0}
              max={365}
              value={form.minAccountAgeDays}
              onChange={(event) => update('minAccountAgeDays', event.target.value)}
            />
            <small>Set 0 to allow new accounts. 7 or more slows down raid alts.</small>
          </label>
        </div>

        <div className="guard-actions-row">
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={handlePostPanel}
            disabled={Boolean(busy)}
          >
            {busy === 'panel' ? 'Posting panel…' : guard.settings.verifyMessageId ? 'Update verify panel' : 'Post verify panel'}
          </button>
          <button
            type="button"
            className="btn btn-outline btn-small"
            onClick={() => void handleSave()}
            disabled={Boolean(busy)}
          >
            Save verification settings
          </button>
          <span className="muted small">
            {guard.settings.verifyMessageId
              ? `Panel message saved${guard.settings.verifyChannelId ? ` for channel ${guard.settings.verifyChannelId}` : ''}.`
              : 'Post the panel so members can click Verify or run /verify.'}
          </span>
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Anti-nuke rules</h2>
            <p>Watched actions: channel, role and thread deletes; kicks, bans, prunes; bot adds; webhook creates and deletes.</p>
          </div>
          <label className="guard-switch">
            <input
              type="checkbox"
              checked={form.guardEnabled}
              onChange={(event) => update('guardEnabled', event.target.checked)}
            />
            <span>{form.guardEnabled ? 'Guard on' : 'Guard off'}</span>
          </label>
        </div>

        <div className="guard-form-grid">
          <label className="field">
            <span>Points before action</span>
            <input
              type="number"
              min={2}
              max={25}
              value={form.guardActionLimit}
              onChange={(event) => update('guardActionLimit', event.target.value)}
            />
            <small>A channel or role delete is 2 points; a kick, ban, prune, bot add or webhook is 1–2. Default 4.</small>
          </label>
          <label className="field">
            <span>Time window (seconds)</span>
            <input
              type="number"
              min={10}
              max={600}
              value={form.guardWindowSeconds}
              onChange={(event) => update('guardWindowSeconds', event.target.value)}
            />
            <small>Points are counted inside this window. Default 60 seconds.</small>
          </label>
          <label className="field">
            <span>When the limit is reached</span>
            <select
              value={form.guardPunishment}
              onChange={(event) =>
                update('guardPunishment', event.target.value as GuardForm['guardPunishment'])
              }
            >
              <option value="strip">Strip the executor&apos;s dangerous roles</option>
              <option value="lockdown">Strip roles, then lock down the server</option>
            </select>
            <small>Lockdown removes dangerous permissions from unprotected roles until you turn it off.</small>
          </label>
          <label className="field">
            <span>Whitelisted user IDs</span>
            <textarea
              rows={3}
              placeholder={'One user ID per line. The server owner, trusted roles and the Extended bot are always exempt.'}
              value={form.guardWhitelistText}
              onChange={(event) => update('guardWhitelistText', event.target.value)}
            />
            <small>Only add people you fully trust with admin powers.</small>
          </label>
        </div>

        <div className="field guard-trusted-field">
          <span>Trusted or protected roles</span>
          {trustedChoices.length > 0 ? (
            <div className="guard-role-grid">
              {trustedChoices.map((role) => {
                const checked = form.guardTrustedRoles.includes(role.id);
                return (
                  <label className={`guard-role-option ${checked ? 'is-checked' : ''}`} key={role.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        setForm((previous) => ({
                          ...previous,
                          guardTrustedRoles: event.target.checked
                            ? [...previous.guardTrustedRoles, role.id]
                            : previous.guardTrustedRoles.filter((id) => id !== role.id),
                        }));
                      }}
                    />
                    <span>
                      @{role.name}
                      {role.dangerous ? <em>dangerous</em> : null}
                      {role.managed ? <em>managed</em> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <input
              type="text"
              placeholder="Role IDs separated by commas"
              value={form.guardTrustedRoles.join(', ')}
              onChange={(event) => update('guardTrustedRoles', parseIdText(event.target.value))}
            />
          )}
          <small>
            Members with these roles are not auto-punished, and their roles are skipped during lockdown.
            The @everyone role cannot be protected. Keep the Extended bot role above every role it must manage.
          </small>
        </div>

        <div className="guard-actions-row guard-actions-destructive">
          <button
            type="button"
            className="btn btn-outline btn-small"
            onClick={handleScan}
            disabled={Boolean(busy)}
          >
            {busy === 'scan' ? 'Scanning…' : 'Scan audit log now'}
          </button>
          <button
            type="button"
            className={`btn btn-small ${locked ? 'btn-outline' : 'btn-danger'}`}
            onClick={() => handleLockdown(!locked)}
            disabled={Boolean(busy)}
          >
            {busy === 'lockdown' || busy === 'unlock'
              ? 'Working…'
              : locked
                ? 'End lockdown'
                : 'Lockdown now'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => void handleSave()}
            disabled={Boolean(busy)}
          >
            Save guard settings
          </button>
          <span className="muted small">
            {guard.settings.cursorSet
              ? 'Audit baseline armed. The live listener reacts instantly; scans catch up since the last cursor.'
              : 'Click Scan audit log now once to arm the baseline, or start the live listener.'}
          </span>
        </div>
        {!guard.runtime.online ? (
          <p className="guard-footnote">
            <ShieldIcon size={14} /> Lockdown needs the bot to have <strong>Manage Roles</strong> and its
            role placed above the roles it should change. Add <strong>View Audit Log</strong> for scanning.
            The server owner can also run <code>/lockdown action:on</code> in Discord.
          </p>
        ) : null}
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Guard activity</h2>
            <p>Newest verification, containment and lockdown events.</p>
          </div>
          <span className="mono muted">{guard.events.length} RECENT</span>
        </div>
        {guard.events.length === 0 ? (
          <div className="admin-empty">
            No guard events yet. Post the verify panel and set up anti-nuke to see activity here.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="admin-table guard-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Executor</th>
                  <th>Outcome</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {guard.events.slice(0, 25).map((event) => (
                  <GuardEventRow event={event} key={event.id} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="guard-footnote">
          <ArrowUpRight size={14} /> Tip: keep one trusted admin in your whitelist so a compromised moderator
          cannot lock you out of your own server.
        </div>
      </section>

      {hasDiscord && discord ? (
        <span className="sr-only">
          Connected to {discord.guildName ?? 'Discord server'} with {roles.length} roles and{' '}
          {discord.channels.length} channels.
        </span>
      ) : null}
    </div>
  );
}
