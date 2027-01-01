import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, CheckIcon, CloseIcon, ShieldIcon, Spinner } from '../components';
import { useConfig } from '../config';
import {
  ApiError,
  api,
  formatDate,
  postJson,
  type VerifyChallengeResponse,
  type VerifyCompleteResponse,
} from '../lib';

export default function VerifyPage() {
  const [searchParams] = useSearchParams();
  const code = searchParams.get('code') ?? '';
  const config = useConfig();
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [challenge, setChallenge] = useState<VerifyChallengeResponse | null>(null);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<VerifyCompleteResponse | null>(null);

  const load = useCallback(async () => {
    if (!code) {
      setState('missing');
      return;
    }
    setState('loading');
    setError('');
    try {
      const data = await api<VerifyChallengeResponse>(
        `/api/verify/challenge?code=${encodeURIComponent(code)}`,
      );
      setChallenge(data);
      setState('ready');
    } catch {
      setState('error');
    }
  }, [code]);

  useEffect(() => {
    void load();
  }, [load]);

  async function complete() {
    if (completing) return;
    setCompleting(true);
    setError('');
    try {
      const data = await postJson<VerifyCompleteResponse>('/api/verify/complete', { code });
      setResult(data);
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Verification failed. Run /verify in Discord for a new link.',
      );
    } finally {
      setCompleting(false);
    }
  }

  if (state === 'loading') {
    return (
      <div className="container state-page">
        <div className="state-card">
          <Spinner label="Checking your verification link…" />
        </div>
      </div>
    );
  }

  if (state === 'missing' || state === 'error' || !challenge) {
    return (
      <div className="container state-page">
        <div className="state-card">
          <span className="state-icon">
            <ShieldIcon size={24} />
          </span>
          <span className="section-label">MEMBER VERIFICATION</span>
          <h1>
            {state === 'missing' ? 'Open your link from Discord.' : 'We could not check that link.'}
          </h1>
          <p>
            {state === 'missing'
              ? 'Go to the Discord server, run /verify, or click the Verify button, then open the private link the bot gives you.'
              : 'Refresh this page to try again. If it still fails, run /verify in Discord for a new link.'}
          </p>
          <div className="state-actions">
            <button type="button" className="btn btn-primary" onClick={() => void load()}>
              Try again
            </button>
            <Link to="/support" className="btn btn-outline">
              Open support
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!challenge.ok) {
    const heading =
      challenge.reason === 'expired'
        ? 'This link expired.'
        : challenge.reason === 'used'
          ? 'This link was already used.'
          : challenge.reason === 'not_configured'
            ? 'Verification is not ready yet.'
            : 'This link is not valid.';
    return (
      <div className="container state-page">
        <div className="state-card">
          <span className="state-icon">
            <ShieldIcon size={24} />
          </span>
          <span className="section-label">MEMBER VERIFICATION</span>
          <h1>{heading}</h1>
          <p>{challenge.message}</p>
          <div className="state-actions">
            <Link to="/" className="btn btn-primary">
              Open store <ArrowUpRight size={16} />
            </Link>
            <Link to="/support" className="btn btn-outline">
              Open support
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className="container state-page">
        <div className="state-card verify-card">
          <span className="state-icon">
            <CheckIcon size={26} />
          </span>
          <span className="section-label">VERIFIED</span>
          <h1>
            You&apos;re <em className="serif-accent">verified.</em>
          </h1>
          <p>
            <strong>@{result.username}</strong>
            {result.guildName ? ` is verified in ${result.guildName}.` : ' is verified.'} Your roles in
            Discord have been updated.
          </p>
          {result.warning ? (
            <div className="notice notice-warn">
              <span>{result.warning}</span>
            </div>
          ) : null}
          <div className="verify-facts">
            <div>
              <span>Mode</span>
              <strong>{result.mode === 'purchase' ? 'Paid license check' : 'Account check'}</strong>
            </div>
            <div>
              <span>Linked order</span>
              <strong className="mono">{result.orderRef ?? 'Not needed'}</strong>
            </div>
          </div>
          <div className="state-actions">
            {config.discordInviteUrl ? (
              <a
                href={config.discordInviteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Return to Discord <ArrowUpRight size={16} />
              </a>
            ) : (
              <span className="verify-return">Return to Discord. Your access is ready.</span>
            )}
            <Link to="/" className="btn btn-outline">
              Store home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const missingPurchase = challenge.requiresPurchase && !challenge.purchaseOk;
  const missingAge = !challenge.ageOk;
  const canComplete = challenge.ready;

  return (
    <div className="container state-page">
      <div className="state-card verify-card">
        <span className="state-icon">
          <ShieldIcon size={24} />
        </span>
        <span className="section-label">MEMBER VERIFICATION</span>
        <h1>
          Confirm it&apos;s <em className="serif-accent">you.</em>
        </h1>
        <p>
          {challenge.guildName ? `Verifying for ${challenge.guildName}. ` : ''}
          This link is private to <strong>@{challenge.username}</strong> and expires{' '}
          {formatDate(challenge.expiresAt)}.
        </p>

        <div className="verify-checklist">
          <div className={`verify-check ${challenge.ageOk ? 'is-ok' : 'is-miss'}`}>
            <span className="verify-check-icon">
              {challenge.ageOk ? <CheckIcon size={16} /> : <CloseIcon size={16} />}
            </span>
            <div>
              <strong>Discord account age</strong>
              <span>
                Your account is {challenge.accountAgeDays} day
                {challenge.accountAgeDays === 1 ? '' : 's'} old.
                {challenge.minAgeDays > 0
                  ? ` This server requires at least ${challenge.minAgeDays} day${challenge.minAgeDays === 1 ? '' : 's'}.`
                  : ' No minimum age is set.'}
              </span>
            </div>
          </div>

          {challenge.requiresPurchase ? (
            <div className={`verify-check ${challenge.purchaseOk ? 'is-ok' : 'is-miss'}`}>
              <span className="verify-check-icon">
                {challenge.purchaseOk ? <CheckIcon size={16} /> : <CloseIcon size={16} />}
              </span>
              <div>
                <strong>Paid Extended license</strong>
                <span>
                  {challenge.purchaseOk
                    ? `Order ${challenge.paidOrderRef ?? ''} is linked to this Discord account.`
                    : 'No paid order is linked yet. Buy a license, then run /link in Discord with your order code, then run /verify again.'}
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {error ? (
          <div className="form-error verify-alert" role="alert">
            {error}
          </div>
        ) : null}

        <div className="verify-actions">
          {canComplete ? (
            <button
              type="button"
              className="btn btn-primary btn-large"
              onClick={() => void complete()}
              disabled={completing}
            >
              {completing ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" /> Verifying…
                </>
              ) : (
                <>
                  Complete verification <ArrowUpRight size={17} />
                </>
              )}
            </button>
          ) : (
            <>
              {missingPurchase ? (
                <Link to="/" className="btn btn-primary">
                  Get a license <ArrowUpRight size={16} />
                </Link>
              ) : null}
              {missingAge ? (
                <span className="verify-return">
                  This Discord account is too new for this server. Try again when it is old enough.
                </span>
              ) : null}
              {!missingAge && missingPurchase ? (
                <span className="verify-return">
                  After linking your order in Discord, run /verify again for a fresh link.
                </span>
              ) : null}
            </>
          )}
        </div>
        <p className="fine-print">
          Extended never asks for your Discord password or token. This page only confirms your private
          one-time link.
        </p>
      </div>
    </div>
  );
}
