import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CheckIcon, DiscordIcon, DownloadIcon, KeyIcon, ShieldIcon } from '../components';
import { useConfig } from '../config';
import { api, type Product } from '../lib';

const STEPS = [
  {
    title: 'Buy your key',
    text: 'Pick a game and a term on the store. After payment, your order page shows your license key. Keep that private link safe.',
  },
  {
    title: 'Connect Discord',
    text: 'Press “Connect Discord” on your order page, or run /link with the link code. This adds your Customer role and sends your key by DM.',
  },
  {
    title: 'Download the loader',
    text: 'Use the Download button on your order page (or the DM from the bot). Run the latest build every time you play.',
  },
  {
    title: 'Log in with your key',
    text: 'Paste your license key into the loader. The first login locks the key to your PC. One key works on one PC.',
  },
  {
    title: 'Start the game',
    text: 'Open your game, then start the loader and follow the on-screen hotkeys. Close the loader before you change builds.',
  },
];

const GAME_TIPS = [
  {
    name: 'Fortnite',
    slug: 'fortnite-external',
    emoji: '🎮',
    tips: [
      'Run the loader before you queue into a match.',
      'Use windowed or borderless mode for the overlay.',
      'Update the build after every Fortnite patch.',
    ],
  },
  {
    name: 'Rust',
    slug: 'rust-external',
    emoji: '🦀',
    tips: [
      'Start the loader on the main menu or after the server loads.',
      'Pick a hotkey layout before your first fight.',
      'Wipe day patches usually need a fresh build. Check #status first.',
    ],
  },
  {
    name: 'Minecraft',
    slug: 'minecraft-external',
    emoji: '⛏️',
    tips: [
      'Use Java Edition with a supported release.',
      'Keep the game in windowed mode if the overlay hides.',
      'Wait for the new build after a Mojang release. #status shows when it is ready.',
    ],
  },
  {
    name: 'Roblox',
    slug: 'roblox-loader',
    emoji: '🧱',
    tips: [
      'The Roblox Loader is a one-time purchase. No monthly fee.',
      'Open the loader, paste your key, then pick a script from the hub.',
      'Check #status after a Roblox update before you inject.',
    ],
  },
];

export default function GuidesPage() {
  const config = useConfig();
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    let active = true;
    api<{ products: Product[] }>('/api/products')
      .then((data) => {
        if (active) setProducts(Array.isArray(data.products) ? data.products : []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const versionFor = (slug: string) =>
    products.find((product) => product.slug === slug)?.loader_version ?? null;

  return (
    <div className="container guides-page">
      <div className="page-heading">
        <span className="section-label">SETUP GUIDES</span>
        <h1>
          From key to <em className="serif-accent">in-game.</em>
        </h1>
        <p>Five short steps. No install videos, no guesswork. If a step fails, open a ticket with your order reference.</p>
      </div>

      <section className="panel guide-steps-panel">
        <div className="panel-head">
          <span className="icon-badge">
            <DownloadIcon size={20} />
          </span>
          <div>
            <h2>Loader setup</h2>
            <p>Do these steps in order on the PC you play on.</p>
          </div>
        </div>
        <ol className="guide-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="step-num">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <strong>{step.title}</strong>
                <p>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="delivery-actions">
          <Link to="/track" className="btn btn-primary">
            <KeyIcon size={18} /> Open my order
          </Link>
          {config.discordInviteUrl ? (
            <a className="btn btn-outline" href={config.discordInviteUrl} target="_blank" rel="noreferrer">
              <DiscordIcon size={18} /> Join Discord
            </a>
          ) : null}
          <Link to="/support" className="btn btn-ghost">
            Need help? Open a ticket <ArrowUpRight size={16} />
          </Link>
        </div>
      </section>

      <section className="guides-grid">
        {GAME_TIPS.map((game) => {
          const version = versionFor(game.slug);
          return (
            <article className="panel guide-card" key={game.slug}>
              <span className="guide-emoji" aria-hidden="true">
                {game.emoji}
              </span>
              <div>
                <h2>{game.name}</h2>
                {version ? <span className="mono guide-version">LATEST LOADER v{version}</span> : null}
              </div>
              <ul className="feature-list">
                {game.tips.map((tip) => (
                  <li key={tip}>
                    <CheckIcon size={15} />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
        <article className="panel guide-card guide-card-wide">
          <span className="guide-emoji" aria-hidden="true">
            ✨
          </span>
          <div>
            <h2>All-Access Pass</h2>
            <span className="mono guide-version">ONE KEY · ALL FOUR TOOLS</span>
          </div>
          <p className="delivery-note">
            One All-Access key works for Fortnite, Rust, Minecraft and Roblox. Log in to each loader with the
            same key. It still locks to one PC, so use it on the PC you play on. Choose the game from the
            loader menu or use each game&apos;s loader with this key.
          </p>
        </article>
      </section>

      <section className="panel guide-help-panel">
        <div className="panel-head">
          <span className="icon-badge">
            <ShieldIcon size={20} />
          </span>
          <div>
            <h2>Common questions</h2>
            <p>Quick answers before you open a ticket.</p>
          </div>
        </div>
        <div className="faq">
          <details className="faq-item" open>
            <summary>
              <span>Where is my license key?</span>
              <span className="faq-plus" aria-hidden="true" />
            </summary>
            <p>
              On your private order page. Lost it? Use <Link to="/track" className="text-link">Track order</Link> with
              your order reference and purchase email, or run <code>/license</code> in Discord.
            </p>
          </details>
          <details className="faq-item">
            <summary>
              <span>Can I move my key to a new PC?</span>
              <span className="faq-plus" aria-hidden="true" />
            </summary>
            <p>
              Yes. Open your order page and press “Reset my device”. You can reset once every 24 hours. Then
              log in on the new PC. The key stays locked to one PC at a time.
            </p>
          </details>
          <details className="faq-item">
            <summary>
              <span>My key expired. Can I keep my device lock?</span>
              <span className="faq-plus" aria-hidden="true" />
            </summary>
            <p>
              Yes. Press “Renew” on your order page. The new time is added to the same key and your device lock
              stays the same.
            </p>
          </details>
          <details className="faq-item">
            <summary>
              <span>The tool stopped working after a game patch.</span>
              <span className="faq-plus" aria-hidden="true" />
            </summary>
            <p>
              A game patch can break a build for a short time. Check the <code>#status</code> channel in Discord.
              If your game is orange or red, wait for the new build. We post a DM and a game update when it is ready.
            </p>
          </details>
          <details className="faq-item">
            <summary>
              <span>How do I avoid a ban?</span>
              <span className="faq-plus" aria-hidden="true" />
            </summary>
            <p>
              Use the latest loader build, do not use the tool while <code>#status</code> is orange or red, and do
              not stream your overlay or share screenshots with your key visible.
            </p>
          </details>
        </div>
      </section>
    </div>
  );
}
