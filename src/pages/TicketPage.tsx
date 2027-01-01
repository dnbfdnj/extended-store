import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChatIcon, ShieldIcon, Spinner, StatusBadge } from '../components';
import { ApiError, api, formatDate, postJson, type PublicTicket, type TicketMessage } from '../lib';

interface TicketResponse {
  ticket: PublicTicket;
  messages: TicketMessage[];
}

export default function TicketPage() {
  const [searchParams] = useSearchParams();
  const ref = searchParams.get('ref') ?? '';
  const token = searchParams.get('t') ?? '';
  const [ticket, setTicket] = useState<PublicTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initialCount = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      if (!ref || !token) {
        setState('missing');
        return;
      }
      if (!silent) setRefreshing(true);
      try {
        const data = await api<TicketResponse>(
          `/api/tickets/${encodeURIComponent(ref)}?t=${encodeURIComponent(token)}`,
        );
        setTicket(data.ticket);
        setMessages(data.messages);
        setState('ready');
        initialCount.current = data.messages.length;
      } catch (error) {
        if (!silent) {
          if (error instanceof ApiError && error.status === 404) setState('missing');
          else setState('error');
        }
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [ref, token],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (state !== 'ready') return;
    const timer = window.setInterval(() => {
      void load(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [state, load]);

  useEffect(() => {
    if (state === 'ready' && messages.length > initialCount.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      initialCount.current = messages.length;
    }
  }, [messages, state]);

  async function handleReply(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const trimmed = reply.trim();
    if (!trimmed) {
      setReplyError('Write a message first.');
      return;
    }
    setReplyError('');
    setSending(true);
    try {
      await postJson(`/api/tickets/${encodeURIComponent(ref)}/messages?t=${encodeURIComponent(token)}`, {
        message: trimmed,
      });
      setReply('');
      await load(true);
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : 'Could not send that message.');
    } finally {
      setSending(false);
    }
  }

  if (state === 'loading') {
    return (
      <div className="container state-page">
        <div className="state-card">
          <Spinner label="Opening your ticket…" />
        </div>
      </div>
    );
  }

  if (state === 'missing' || state === 'error' || !ticket) {
    return (
      <div className="container state-page">
        <div className="state-card">
          <span className="state-icon">
            <ShieldIcon size={24} />
          </span>
          <h1>{state === 'missing' ? 'That ticket link is not valid.' : 'We could not load that ticket.'}</h1>
          <p>
            {state === 'missing'
              ? 'Check that you copied the full private link. If you lost it, open a new ticket and mention your old reference.'
              : 'Refresh the page to try again. If it keeps failing, open a new ticket.'}
          </p>
          <div className="state-actions">
            <Link to="/support" className="btn btn-primary">
              Open support <ArrowUpRight size={16} />
            </Link>
            <Link to="/" className="btn btn-outline">
              Back to store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container ticket-page">
      <div className="page-top">
        <Link to="/support" className="back-link">
          ← Support desk
        </Link>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => void load()} disabled={refreshing}>
          {refreshing ? 'Refreshing…' : 'Refresh thread'}
        </button>
      </div>

      <div className="ticket-layout">
        <section className="ticket-main">
          <header className="ticket-header">
            <div className="ticket-header-top">
              <span className="mono ticket-ref">{ticket.ticketRef}</span>
              <StatusBadge status={ticket.status} />
            </div>
            <h1>{ticket.subject}</h1>
            <p>
              Opened {formatDate(ticket.createdAt)} · Updates every 15 seconds. Keep this private link —
              it is the only way back into this thread.
            </p>
          </header>

          <div className="ticket-thread" aria-live="polite">
            {messages.map((message) => (
              <article
                key={message.id}
                className={`msg ${message.author_type === 'staff' ? 'msg-staff' : 'msg-customer'}`}
              >
                <div className="msg-head">
                  <span className="msg-author">
                    {message.author_type === 'staff' ? 'Extended Support' : 'You'}
                  </span>
                  <span className="msg-time">{formatDate(message.created_at)}</span>
                </div>
                <div className="msg-body">{message.body}</div>
                {message.author_type === 'staff' ? (
                  <div className="msg-foot">
                    {message.delivered ? 'Also sent by Discord DM' : 'Reply from the support team'}
                  </div>
                ) : null}
              </article>
            ))}
            <div ref={bottomRef} />
          </div>

          <form className="reply-card" onSubmit={handleReply}>
            <div className="reply-head">
              <ChatIcon size={18} />
              <h2>Reply to support</h2>
            </div>
            {ticket.status === 'closed' ? (
              <div className="notice notice-warn">
                This ticket is closed. Sending a message reopens it for the support team.
              </div>
            ) : null}
            <label className="field">
              <span className="sr-only">Your reply</span>
              <textarea
                rows={4}
                placeholder="Add details, answer a question, or send an update…"
                value={reply}
                onChange={(event) => setReply(event.target.value)}
                maxLength={4000}
                disabled={sending}
              />
              <small>{reply.length} / 4000</small>
            </label>
            {replyError ? (
              <div className="form-error" role="alert">
                {replyError}
              </div>
            ) : null}
            <button type="submit" className="btn btn-primary" disabled={sending}>
              {sending ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" /> Sending…
                </>
              ) : (
                <>
                  Send reply <ArrowUpRight size={16} />
                </>
              )}
            </button>
          </form>
        </section>

        <aside className="ticket-side">
          <section className="panel side-card side-help">
            <ShieldIcon size={22} />
            <h3>What happens next</h3>
            <p>
              A support agent reads the ticket in the owner console. If your Discord is linked, replies
              also land in your DMs.
            </p>
          </section>
          <section className="panel side-card">
            <span className="mono side-label">TICKET INFO</span>
            <dl className="order-facts">
              <div>
                <dt>Reference</dt>
                <dd className="mono">{ticket.ticketRef}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <StatusBadge status={ticket.status} />
                </dd>
              </div>
              <div>
                <dt>Last update</dt>
                <dd>{formatDate(ticket.updatedAt)}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
