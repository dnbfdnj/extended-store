import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ChatIcon,
  CopyButton,
  DiscordIcon,
  ShieldIcon,
  SparkIcon,
} from '../components';
import { useConfig } from '../config';
import { postJson } from '../lib';

interface SupportResult {
  ticketRef: string;
  token: string;
  ticketUrl: string;
}

export default function SupportPage() {
  const config = useConfig();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [orderRef, setOrderRef] = useState(searchParams.get('order') ?? '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<SupportResult | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const data = await postJson<SupportResult>('/api/support', {
        email,
        orderRef,
        subject,
        message,
      });
      setResult(data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the ticket. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setResult(null);
    setSubject('');
    setMessage('');
    setError('');
  }

  const absoluteTicketUrl =
    result && typeof window !== 'undefined'
      ? `${window.location.origin}${result.ticketUrl}`
      : '';

  return (
    <div className="container support-page">
      <div className="page-heading support-heading">
        <span className="section-label">SUPPORT DESK</span>
        <h1>
          Talk to a <em className="serif-accent">human.</em>
        </h1>
        <p>
          Open a ticket and support sees who you are, what you bought, and your license status before
          they read a word.
        </p>
      </div>

      <div className="support-grid">
        <div className="support-info">
          <div className="support-info-card">
            <h2>What support sees</h2>
            <ul className="info-list">
              <li>
                <span className="info-icon">
                  <SparkIcon size={18} />
                </span>
                <div>
                  <strong>Your identity</strong>
                  <p>Discord account from the bot, plus the email on the ticket.</p>
                </div>
              </li>
              <li>
                <span className="info-icon">
                  <ShieldIcon size={18} />
                </span>
                <div>
                  <strong>Your purchases</strong>
                  <p>Order references, license tiers, license keys, and payment status.</p>
                </div>
              </li>
              <li>
                <span className="info-icon">
                  <ChatIcon size={18} />
                </span>
                <div>
                  <strong>One shared thread</strong>
                  <p>Replies land in your private thread. Linked accounts also get a Discord DM.</p>
                </div>
              </li>
            </ul>
          </div>

          <div className="support-info-card discord-card" id="discord">
            <div className="discord-card-head">
              <span className="icon-badge lime">
                <DiscordIcon size={20} />
              </span>
              <div>
                <h2>Already in Discord?</h2>
                <p>Open the ticket from the bot and your purchases attach automatically.</p>
              </div>
            </div>
            <div className="command-body compact">
              <div className="command-line">
                <span className="cmd">/link</span>
                <span className="arg">ABCD-EFGH</span>
                <span className="comment">→ link an order</span>
              </div>
              <div className="command-line">
                <span className="cmd">/support</span>
                <span className="arg">subject: … message: …</span>
                <span className="comment">→ open a ticket</span>
              </div>
              <div className="command-line">
                <span className="cmd">/orders</span>
                <span className="comment">→ show my licenses</span>
              </div>
            </div>
            {config.discordConfigured ? (
              config.discordInviteUrl ? (
                <a
                  className="btn btn-outline btn-small"
                  href={config.discordInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Join the Extended Discord <ArrowUpRight size={15} />
                </a>
              ) : (
                <p className="fine-print">
                  Use the server invite from your purchase confirmation, then run <code>/help</code> in
                  any bot channel.
                </p>
              )
            ) : (
              <p className="fine-print">
                Discord linking is not connected on this deployment yet. The form on this page still
                creates a real ticket in the owner console.
              </p>
            )}
          </div>
        </div>

        <div className="support-form-wrap">
          {result ? (
            <section className="support-form-card ticket-created">
              <span className="status-chip">
                <ChatIcon size={15} /> TICKET CREATED
              </span>
              <h2>We&apos;re on it.</h2>
              <p>
                Your ticket is <strong className="mono">{result.ticketRef}</strong>. Save the private
                thread link below — it is the only way back into this conversation.
              </p>
              <div className="ticket-link-box">
                <span className="mono">PRIVATE THREAD LINK</span>
                <div className="copy-field">
                  <code>{result.ticketRef}</code>
                  <CopyButton value={absoluteTicketUrl} label="Copy link" />
                </div>
              </div>
              <div className="ticket-created-actions">
                <Link to={result.ticketUrl} className="btn btn-primary btn-large">
                  Open ticket thread <ArrowUpRight size={18} />
                </Link>
                <button type="button" className="btn btn-ghost" onClick={resetForm}>
                  Open another ticket
                </button>
              </div>
              <p className="fine-print">
                If your Discord is linked, staff replies are also sent to you by DM.
              </p>
            </section>
          ) : (
            <section className="support-form-card">
              <h2>Open a ticket</h2>
              <p className="form-intro">
                Add your order reference and purchase email to attach the right license. Leave the order
                empty if this is a pre-sale question.
              </p>
              <form onSubmit={handleSubmit}>
                <div className="field-row">
                  <label className="field">
                    <span>Email address</span>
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
                  <label className="field">
                    <span>Order reference <em>optional</em></span>
                    <input
                      type="text"
                      name="orderRef"
                      placeholder="EX-XXXXXXXX"
                      value={orderRef}
                      onChange={(event) => setOrderRef(event.target.value.toUpperCase())}
                      maxLength={16}
                      disabled={submitting}
                    />
                  </label>
                </div>
                <label className="field">
                  <span>Subject</span>
                  <input
                    type="text"
                    name="subject"
                    placeholder="e.g. Loader will not open"
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    maxLength={120}
                    required
                    disabled={submitting}
                  />
                </label>
                <label className="field">
                  <span>What is going on?</span>
                  <textarea
                    name="message"
                    rows={6}
                    placeholder="Tell us what happened, what you already tried, and any error text you saw."
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    maxLength={4000}
                    required
                    disabled={submitting}
                  />
                  <small>{message.length} / 4000</small>
                </label>
                {error ? (
                  <div className="form-error" role="alert">
                    {error}
                  </div>
                ) : null}
                <button type="submit" className="btn btn-primary btn-large btn-block" disabled={submitting}>
                  {submitting ? (
                    <>
                      <span className="btn-spinner" aria-hidden="true" /> Creating ticket…
                    </>
                  ) : (
                    <>
                      Create support ticket <ArrowUpRight size={18} />
                    </>
                  )}
                </button>
              </form>
              <p className="fine-print">
                Need your order reference first?{' '}
                <Link to="/track" className="text-link">
                  Track your order
                </Link>
                .
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
