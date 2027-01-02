/**
 * Shared Discord product panel builder for the Extended store.
 * Used by server setup and by the product panel sync script.
 */

export const PRODUCT_PANELS = {
  fortnite: { slug: 'fortnite-external', channelName: 'fortnite', emoji: '🎮', label: 'Fortnite', tier: 'External' },
  rust: { slug: 'rust-external', channelName: 'rust', emoji: '🦀', label: 'Rust', tier: 'External' },
  minecraft: { slug: 'minecraft-external', channelName: 'minecraft', emoji: '⛏️', label: 'Minecraft', tier: 'External' },
  roblox: { slug: 'roblox-loader', channelName: 'roblox', emoji: '🧱', label: 'Roblox', tier: 'Loader' },
};

export function truncateText(value, max) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  return `${text.slice(0, max - 1)}…`;
}

function deliveryNote(note) {
  const text = String(note ?? '').trim();
  if (!text || /join the discord server, link this order/i.test(text)) {
    return 'Buy on the store, then press **Connect Discord** on your order page. The bot adds the Customer role and DMs your key and download link. Follow #guides for setup.';
  }
  return text;
}

function money(cents, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(cents / 100);
}

function discountPercent(price, compare) {
  const was = Number(compare ?? 0);
  const now = Number(price ?? 0);
  if (!Number.isFinite(was) || was <= now || now <= 0) return 0;
  return Math.round((1 - now / was) * 100);
}

function hexToInt(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(value || ''));
  return match ? parseInt(match[1], 16) : 0xb26bff;
}

export function buildProductPanelPayload({ key, product, storeUrl }) {
  const def = PRODUCT_PANELS[key];
  if (!def) throw new Error(`Unknown product panel: ${key}`);
  const baseUrl = String(storeUrl || '').replace(/\/+$/, '');
  if (!product) {
    return {
      embeds: [
        {
          title: `${def.emoji} ${def.label} · ${def.tier}`,
          description: `The ${def.label} ${def.tier} is live on the store. Open the store to see current plans and prices.`,
          color: 0xb26bff,
          footer: { text: `Extended · ${def.label} ${def.tier}` },
        },
      ],
      components: [
        {
          type: 1,
          components: [{ type: 2, style: 5, label: 'Open the store', url: baseUrl || 'https://extended-store.netlify.app' }],
        },
      ],
      allowed_mentions: { parse: [] },
    };
  }

  const plans = Array.isArray(product.plans) && product.plans.length > 0
    ? product.plans
    : [
        {
          slug: 'standard',
          label: product.tier_label || 'License',
          duration_label: product.duration_label || '',
          price_cents: Number(product.price_cents || 0),
          compare_at_price_cents: Number(product.compare_at_price_cents || 0),
          currency: product.currency || 'USD',
          badge: null,
        },
      ];
  const single = plans.length === 1;
  const planLines = plans.map((plan) => {
    const currency = plan.currency || product.currency || 'USD';
    const compare = Number(plan.compare_at_price_cents ?? 0);
    const was = compare > plan.price_cents && plan.price_cents > 0 ? ` ~~${money(compare, currency)}~~` : '';
    const discount = discountPercent(plan.price_cents, compare);
    const tag = plan.badge ? ` · ${plan.badge}` : discount > 0 ? ` · −${discount}%` : '';
    return `• **${plan.label}** — ${money(plan.price_cents, currency)}${was}${tag}`;
  });
  const features = Array.isArray(product.features) ? product.features : [];
  const maxDiscount = Math.max(0, ...plans.map((plan) => discountPercent(plan.price_cents, plan.compare_at_price_cents)));
  const saleText =
    maxDiscount > 0
      ? `Sale is live: **up to ${maxDiscount}% off**. Prices above include the sale.`
      : 'Prices above are live on the store now.';

  return {
    embeds: [
      {
        title: truncateText(`${def.emoji} ${product.name} · ${product.tier_label}`, 250),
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
              features.length > 0 ? features.map((feature) => `• ${feature}`).join('\n') : '• Full license and setup help.',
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

export function normalizeChannelName(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function findProductChannel(channels, def) {
  const target = normalizeChannelName(def.channelName);
  const matches = channels.filter((channel) => channel.type === 0 && normalizeChannelName(channel.name).endsWith(target));
  if (matches.length === 0) return null;
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  return (
    matches.find((channel) => /store/i.test(byId.get(channel.parent_id)?.name ?? '')) ?? matches[0]
  );
}
