#!/usr/bin/env node
/**
 * Checks the game update feeds once and posts new items to Discord.
 *
 * Usage:
 *   npm run updates:dry      Preview what would be posted.
 *   npm run updates:post     Post new items.
 *   node scripts/post-game-updates.mjs --max-age-hours=24 --max-per-channel=1
 *
 * Required environment:
 *   DISCORD_BOT_TOKEN
 * Optional:
 *   DISCORD_GUILD_ID                 Server ID (found automatically when empty)
 *   GAME_UPDATES_MAX_AGE_HOURS       How old a post may be (default 336 hours = 14 days)
 *   GAME_UPDATES_MAX_PER_CHANNEL     Posts per game per run (default 1)
 *   STATUS_RISK_HOURS                Hours a game stays Use at Risk (default 24)
 */

import { formatSummary, runGameUpdateCheck } from './game-updates.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');

function option(name) {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

const maxAgeHours = option('max-age-hours');
const maxPerChannel = option('max-per-channel');

try {
  if (!process.env.DISCORD_BOT_TOKEN?.trim()) {
    console.error('Missing DISCORD_BOT_TOKEN. Set it in .dev.vars or in the host secrets.');
    process.exit(1);
  }

  const summary = await runGameUpdateCheck({
    dryRun,
    ...(maxAgeHours !== undefined ? { maxAgeHours: Number(maxAgeHours) } : {}),
    ...(maxPerChannel !== undefined ? { maxPerChannel: Number(maxPerChannel) } : {}),
  });

  console.log(formatSummary(summary));
  if (summary.warnings?.length) {
    const failedPosts = summary.warnings.filter((warning) => warning.startsWith('Could not post'));
    if (!summary.dryRun && summary.posted === 0 && failedPosts.length > 0) process.exitCode = 1;
  }

  // Also finish any ended giveaways when the site URL and guard token are available.
  const guardUrl = (process.env.GUARD_URL?.trim() || process.env.STORE_URL?.trim() || '').replace(/\/+$/, '');
  const guardToken = process.env.GUARD_TOKEN?.trim();
  if (!dryRun && guardUrl && guardToken) {
    try {
      const response = await fetch(`${guardUrl}/api/guard/giveaways/draw`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${guardToken}`, 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        const drawn = Array.isArray(data?.drawn) ? data.drawn : [];
        if (drawn.length > 0) {
          console.log(
            `Giveaways ended: ${drawn.map((item) => `#${item.id} (${item.winners?.length ?? 0} winner(s))`).join(', ')}`,
          );
        }
      } else {
        console.log(`Giveaway draw skipped: site returned HTTP ${response.status}.`);
      }
    } catch (error) {
      console.log(`Giveaway draw skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
} catch (error) {
  console.error(`Game update check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
