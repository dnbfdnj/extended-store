import { discordApi } from './discord-api';
import { truncateText } from './db';
import type { Env, Product, ProductPlan } from './types';

export const PRODUCT_CHANNELS = {
  fortnite: { slug: 'fortnite-external', channelName: 'fortnite', emoji: '🎮' },
  rust: { slug: 'rust-external', channelName: 'rust', emoji: '🦀' },
  minecraft: { slug: 'minecraft-external', channelName: 'minecraft', emoji: '⛏️' },
  roblox: { slug: 'roblox-loader', channelName: 'roblox', emoji: '🧱' },
} as const;

export type ProductChannelKey = keyof typeof PRODUCT_CHANNELS;

interface GuildChannel {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
}

function normalizeChannelName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function deliveryNote(note: string | null | undefined): string {
  const text = String(note ?? '').trim();
  if (!text || /join the discord server, link this order/i.test(text)) {
    return 'Buy on the store, then press **Connect Discord** on your order page. The bot adds the Customer role and DMs your key and download link. Follow #guides for setup.';
  }
  return text;
}

function money(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
  }).format(cents / 100);
}

function badgeFor(plan: ProductPlan): string {
  const discount = planDiscount(plan);
  if (plan.badge) return ` · ${plan.badge}`;
  return discount > 0 ? ` · −${discount}%` : '';
}

function planDiscount(plan: Pick<ProductPlan, 'price_cents' | 'compare_at_price_cents'>): number {
  const was = Number(plan.compare_at_price_cents ?? 0);
  if (!Number.isFinite(was) || was <= plan.price_cents || plan.price_cents <= 0) return 0;
  return Math.round((1 - plan.price_cents / was) * 100);
}

function maxDiscount(product: Product): number {
  return Math.max(0, ...product.plans.map((plan) => planDiscount(plan)));
}

function hexToInt(value: string | null | undefined): number {
  const match = /^#([0-9a-f]{6})$/i.exec(value ?? '');
  return match ? parseInt(match[1], 16) : 0xb26bff;
}

export function buildProductPanelPayload(product: Product, storeUrl: string) {
  const plans = product.plans.length > 0 ? product.plans : [];
  const single = plans.length === 1;
  const planLines = plans.map((plan) => {
    const compare = Number(plan.compare_at_price_cents ?? 0);
    const was =
      compare > plan.price_cents && plan.price_cents > 0 ? ` ~~${money(compare, plan.currency || product.currency)}~~` : '';
    return `• **${plan.label}** — ${money(plan.price_cents, plan.currency || product.currency)}${was}${badgeFor(plan)}`;
  });
  const discount = maxDiscount(product);
  const features = product.features.map((feature) => `• ${feature}`);
  const saleText =
    discount > 0
      ? `Sale is live: **up to ${discount}% off**. Prices above include the sale.`
      : 'Prices above are live on the store now.';
  const baseUrl = storeUrl.replace(/\/+$/, '');

  return {
    embeds: [
      {
        title: truncateText(`${product.name} · ${product.tier_label}`, 250),
        url: `${baseUrl}/#licenses`,
        description: truncateText(`**${product.tagline}**\n\n${product.description}`, 3500),
        color: hexToInt(product.accent),
        fields: [
          {
            name: single ? '🎟️ License key' : '🎟️ License keys',
            value: truncateText(planLines.join('\n'), 1024),
            inline: false,
          },
          {
            name: '✅ What you get',
            value: truncateText(
              features.length > 0 ? features.join('\n') : '• Full license and setup help.',
              1024,
            ),
            inline: false,
          },
          {
            name: '🎉 Sale',
            value: truncateText(saleText, 1024),
            inline: false,
          },
          {
            name: '📦 Delivery',
            value: truncateText(deliveryNote(product.fulfillment_note), 1024),
            inline: false,
          },
        ],
        footer: { text: `Extended · ${product.name} ${product.tier_label}` },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: single ? 'Buy one-time key' : 'Buy on the store',
            url: `${baseUrl}/checkout?product=${encodeURIComponent(product.slug)}`,
          },
          { type: 2, style: 5, label: 'Discord support', url: `${baseUrl}/support` },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

function findProductChannel(channels: GuildChannel[], channelName: string): GuildChannel | undefined {
  const target = normalizeChannelName(channelName);
  return channels.find(
    (channel) => channel.type === 0 && normalizeChannelName(channel.name).endsWith(target),
  );
}

export async function replaceProductPanel(
  env: Env,
  guildId: string,
  key: ProductChannelKey,
  product: Product,
  storeUrl: string,
): Promise<{ channelId: string; deleted: number; messageId: string }> {
  if (!env.DISCORD_BOT_TOKEN) throw new Error('Discord bot token is not configured.');
  const def = PRODUCT_CHANNELS[key];
  const [channels, me] = await Promise.all([
    discordApi<GuildChannel[]>(env, 'GET', `/guilds/${guildId}/channels`),
    discordApi<{ id: string }>(env, 'GET', '/users/@me'),
  ]);
  const channel = findProductChannel(channels ?? [], def.channelName);
  if (!channel) {
    throw new Error(`The #${def.channelName} product channel was not found.`);
  }

  // Replace the old product message: delete every bot message in the channel, then post one fresh panel.
  const recent =
    (await discordApi<Array<{ id: string; author?: { id?: string } }>>(
      env,
      'GET',
      `/channels/${channel.id}/messages?limit=100`,
    )) ?? [];
  let deleted = 0;
  for (const message of recent) {
    if (message.author?.id !== me?.id) continue;
    try {
      await discordApi(env, 'DELETE', `/channels/${channel.id}/messages/${message.id}`);
      deleted += 1;
    } catch {
      // Keep going; a single old message must not block the new panel.
    }
  }
  const sent = await discordApi<{ id: string }>(
    env,
    'POST',
    `/channels/${channel.id}/messages`,
    buildProductPanelPayload(product, storeUrl),
  );
  if (!sent?.id) throw new Error('Discord did not return the new product message id.');
  return { channelId: channel.id, deleted, messageId: sent.id };
}
