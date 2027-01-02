import {
  ButtonStyleTypes,
  InteractionResponseFlags,
  InteractionResponseType,
  InteractionType,
  MessageComponentTypes,
  verifyKey,
} from 'discord-interactions';
import {
  addTicketMessage,
  createTicket,
  getOrderByLinkCode,
  getOrdersByDiscordUser,
  getTicketByRef,
  getTicketMessages,
  getTicketOrders,
  linkOrderToDiscord,
  listProducts,
  normalizeLinkCode,
  normalizeOrderRef,
  normalizeTicketRef,
  saveTicketDiscordMessage,
  saveTicketThread,
  truncateText,
  updateTicket,
} from './db';
import { discordApi } from './discord-api';
import {
  REFERRAL_PERCENT,
  getOrCreateReferralCode,
  grantCustomerRole,
  resetOrderDevice,
  sendKeyToBuyer,
} from './store';
import {
  ensureGuildSettings,
  isDiscordId,
  isGuildOwner,
  setLockdownMode,
} from './guard';
import { issueVerification } from './verify';
import {
  cancelGiveaway,
  createGiveaway,
  endGiveaway,
  enterGiveaway,
  getGiveawayById,
  normalizeGiveawayId,
  postGiveawayMessage,
  refreshGiveawayMessage,
} from './giveaways';
import {
  PRODUCT_CHANNELS,
  replaceProductPanel,
  type ProductChannelKey,
} from './product-panel';
import type { Env, OrderWithProduct, TicketMessage, TicketRow } from './types';

const EPHEMERAL = InteractionResponseFlags.EPHEMERAL;

const GAME_UPDATES = {
  fortnite: {
    label: 'Fortnite',
    channelName: 'game-updates',
    roleName: 'Fortnite Updates',
    color: 0xb26bff,
  },
  rust: {
    label: 'Rust',
    channelName: 'game-updates',
    roleName: 'Rust Updates',
    color: 0xd06a3a,
  },
  minecraft: {
    label: 'Minecraft',
    channelName: 'game-updates',
    roleName: 'Minecraft Updates',
    color: 0x7bbf7b,
  },
  roblox: {
    label: 'Roblox',
    channelName: 'game-updates',
    roleName: 'Roblox Updates',
    color: 0xe05a5a,
  },
} as const;

type GameUpdateKey = keyof typeof GAME_UPDATES;

const TOOL_STATUSES = {
  undetectable: {
    label: 'Undetectable',
    emoji: '🟢',
    color: 0x3fb984,
    text: 'Auto check: no new risky update found. The tool is working.',
  },
  risk: {
    label: 'Use at Risk',
    emoji: '🟠',
    color: 0xf5a623,
    text: 'A new game update was posted. Use with care until the check window ends.',
  },
  detected: {
    label: 'Detected',
    emoji: '🔴',
    color: 0xe5484d,
    text: 'Do not use. Staff marked the tool as detected or down.',
  },
} as const;

const STATUS_GAMES = {
  fortnite: { label: 'Fortnite' },
  rust: { label: 'Rust' },
  minecraft: { label: 'Minecraft' },
  roblox: { label: 'Roblox' },
} as const;

type ToolStatusKey = keyof typeof TOOL_STATUSES;
type StatusGameKey = keyof typeof STATUS_GAMES;

interface GuildChannel {
  id: string;
  name: string;
  type: number;
}

interface GuildRole {
  id: string;
  name: string;
  managed?: boolean;
}

function normalizeChannelName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findUpdateChannel(channels: GuildChannel[], baseName: string): GuildChannel | undefined {
  const target = normalizeChannelName(baseName);
  return channels.find(
    (item) => item.type === 0 && normalizeChannelName(item.name).endsWith(target),
  );
}

type Embed = {
  title?: string;
  description?: string;
  color?: number;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
};

type Button = {
  type: number;
  style: number;
  label: string;
  custom_id?: string;
  url?: string;
  disabled?: boolean;
};

type MessagePayload = {
  content?: string;
  flags?: number;
  embeds?: Embed[];
  components?: Array<{ type: number; components: Button[] }>;
  allowed_mentions?: { parse?: string[]; roles?: string[]; users?: string[] };
};

interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
}

interface ModalComponent {
  type?: number;
  custom_id?: string;
  value?: string;
  components?: ModalComponent[];
}

interface DiscordInteraction {
  id: string;
  type: number;
  data?: {
    name?: string;
    custom_id?: string;
    options?: Array<{ name: string; value?: string | number | boolean }>;
    components?: ModalComponent[];
  };
  member?: {
    user?: DiscordUser;
    roles?: string[];
    permissions?: string;
  };
  user?: DiscordUser;
  channel_id?: string;
  guild_id?: string;
}

interface InteractionResponse {
  type: number;
  data?: MessagePayload;
}

function jsonResponse(body: InteractionResponse | { type: number }, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function appBase(env: Env, origin: string): string {
  return (env.PUBLIC_APP_URL || origin).replace(/\/+$/, '');
}

function ephemeral(content: string, components?: MessagePayload['components']): Response {
  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      content: truncateText(content, 1900),
      flags: EPHEMERAL,
      allowed_mentions: { parse: [] },
      ...(components ? { components } : {}),
    },
  });
}

function interactionUser(interaction: DiscordInteraction): DiscordUser {
  const user = interaction.member?.user ?? interaction.user;
  return {
    id: user?.id ?? '',
    username: user?.username ?? 'unknown',
    global_name: user?.global_name ?? null,
  };
}

function optionValue(interaction: DiscordInteraction, name: string): string {
  const found = interaction.data?.options?.find((option) => option.name === name);
  return found?.value === undefined ? '' : String(found.value);
}

function isStaff(env: Env, interaction: DiscordInteraction): boolean {
  const roleId = env.DISCORD_STAFF_ROLE_ID;
  if (roleId && interaction.member?.roles?.includes(roleId)) return true;
  const permissions = interaction.member?.permissions;
  if (permissions) {
    try {
      if ((BigInt(permissions) & 0x8n) === 0x8n) return true;
    } catch {
      // Ignore malformed permission values.
    }
  }
  return false;
}

function canManageToolStatus(env: Env, interaction: DiscordInteraction): boolean {
  if (isStaff(env, interaction)) return true;
  const permissions = interaction.member?.permissions;
  if (!permissions) return false;
  try {
    const value = BigInt(permissions);
    return (value & 0x8n) === 0x8n || (value & (1n << 13n)) === (1n << 13n);
  } catch {
    return false;
  }
}

function formatMoney(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
  }).format(cents / 100);
}

function shortDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().slice(0, 10);
}

function orderLine(order: OrderWithProduct): string {
  const key = order.license_key ? ` · \`${order.license_key}\`` : '';
  return `\`${order.order_ref}\` · **${order.product_name} ${order.tier_label}**${key}`;
}

export async function notifyOrderPaid(env: Env, order: OrderWithProduct, origin: string): Promise<void> {
  const channelId = env.DISCORD_ORDERS_CHANNEL_ID;
  if (!channelId || !env.DISCORD_BOT_TOKEN) return;
  const base = appBase(env, origin);
  const embed: Embed = {
    title: truncateText(`New order · ${order.product_name} ${order.tier_label}`, 250),
    color: 0xb26bff,
    description: 'Payment received. License and link code issued automatically.',
    fields: [
      { name: 'Order', value: `\`${order.order_ref}\``, inline: true },
      {
        name: 'Amount',
        value: formatMoney(order.amount_cents, order.currency),
        inline: true,
      },
      { name: 'Customer', value: order.email, inline: true },
      {
        name: 'License key',
        value: order.license_key ? `\`${order.license_key}\`` : 'Pending',
        inline: false,
      },
      {
        name: 'Discord',
        value: order.discord_user_id ? `<@${order.discord_user_id}>` : 'Not linked yet',
        inline: true,
      },
      { name: 'Store', value: base, inline: true },
    ],
    footer: { text: 'Extended · orders' },
    timestamp: order.paid_at || order.created_at,
  };
  try {
    await discordApi(env, 'POST', `/channels/${channelId}/messages`, {
      embeds: [embed],
      allowed_mentions: { parse: [] },
    });
  } catch (error) {
    console.error('Order notification failed:', error instanceof Error ? error.message : 'unknown error');
  }
}

function statusLabel(status: TicketRow['status']): string {
  if (status === 'in_progress') return 'In progress';
  if (status === 'closed') return 'Closed';
  return 'Open';
}

function statusColor(status: TicketRow['status']): number {
  if (status === 'in_progress') return 0x5b8def;
  if (status === 'closed') return 0x3fb984;
  return 0xf5a623;
}

async function buildTicketMessage(env: Env, ticket: TicketRow, origin: string): Promise<MessagePayload> {
  const [orders, messages] = await Promise.all([
    getTicketOrders(env.DB, ticket),
    getTicketMessages(env.DB, ticket.id),
  ]);
  const first = messages[0];
  const latest = messages.length > 1 ? messages[messages.length - 1] : null;
  const paidCount = orders.filter((order) => order.status === 'paid').length;

  const purchaseText =
    orders.length > 0
      ? orders
          .slice(0, 6)
          .map(
            (order) =>
              `• \`${order.order_ref}\` — ${order.product_name} ${order.tier_label} — ${order.status}${
                order.discord_user_id ? '' : ' (not linked)'
              }`,
          )
          .join('\n')
      : 'No linked purchases yet.';

  const customer =
    ticket.discord_user_id
      ? `<@${ticket.discord_user_id}> (@${ticket.discord_username ?? 'unknown'})`
      : ticket.email ?? 'Website visitor';

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Status', value: statusLabel(ticket.status), inline: true },
    { name: 'Source', value: ticket.source === 'discord' ? 'Discord' : 'Website', inline: true },
    {
      name: 'Assigned to',
      value: ticket.assigned_to ? `@${ticket.assigned_to}` : 'Unassigned',
      inline: true,
    },
    { name: 'Customer', value: truncateText(customer, 1024), inline: true },
    { name: 'Email', value: truncateText(ticket.email ?? 'Not provided', 1024), inline: true },
    { name: 'Order', value: ticket.order_ref ? `\`${ticket.order_ref}\`` : 'None selected', inline: true },
    { name: 'Linked purchases', value: truncateText(purchaseText, 1024), inline: false },
  ];
  if (latest) {
    const author =
      latest.author_type === 'staff'
        ? 'Latest staff reply'
        : latest.author_type === 'customer'
          ? 'Latest customer message'
          : 'Latest update';
    fields.push({ name: author, value: truncateText(latest.body, 300), inline: false });
  }

  const base = appBase(env, origin);
  const buttons: Button[] = [
    {
      type: MessageComponentTypes.BUTTON,
      style: ButtonStyleTypes.PRIMARY,
      label: ticket.assigned_to
        ? truncateText(`Claimed by ${ticket.assigned_to}`, 78)
        : 'Claim ticket',
      custom_id: `ticket:claim:${ticket.ticket_ref}`,
      disabled: ticket.status === 'closed' || Boolean(ticket.assigned_to),
    },
    {
      type: MessageComponentTypes.BUTTON,
      style: ButtonStyleTypes.SECONDARY,
      label: ticket.status === 'closed' ? 'Closed' : 'Close ticket',
      custom_id: `ticket:close:${ticket.ticket_ref}`,
      disabled: ticket.status === 'closed',
    },
    {
      type: MessageComponentTypes.BUTTON,
      style: ButtonStyleTypes.LINK,
      label: 'Open dashboard',
      url: `${base}/admin?ticket=${encodeURIComponent(ticket.ticket_ref)}`,
    },
  ];

  return {
    embeds: [
      {
        title: truncateText(`Ticket ${ticket.ticket_ref} · ${ticket.subject}`, 250),
        color: statusColor(ticket.status),
        description: truncateText(first?.body ?? 'No message body.', 1500),
        fields,
        footer: {
          text: `Extended Support · ${ticket.ticket_ref} · ${paidCount} paid order${paidCount === 1 ? '' : 's'} linked`,
        },
        timestamp: ticket.updated_at,
      },
    ],
    components: [{ type: MessageComponentTypes.ACTION_ROW, components: buttons }],
    allowed_mentions: { parse: [] },
  };
}

export function ticketThreadUrl(env: Env, ticket: TicketRow, origin: string): string {
  return `${appBase(env, origin)}/support/ticket?ref=${encodeURIComponent(ticket.ticket_ref)}&t=${ticket.access_token}`;
}

export async function notifyNewTicket(env: Env, ticket: TicketRow, origin: string): Promise<void> {
  const channelId = env.DISCORD_SUPPORT_CHANNEL_ID;
  if (!channelId || !env.DISCORD_BOT_TOKEN) return;
  try {
    const payload = await buildTicketMessage(env, ticket, origin);
    const mention = env.DISCORD_STAFF_ROLE_ID ? `<@&${env.DISCORD_STAFF_ROLE_ID}> ` : '';
    const sent = await discordApi<{ id: string; channel_id?: string }>(
      env,
      'POST',
      `/channels/${channelId}/messages`,
      {
        ...payload,
        content: `${mention}New support ticket · ${ticket.ticket_ref}`,
        allowed_mentions: env.DISCORD_STAFF_ROLE_ID
          ? { parse: [], roles: [env.DISCORD_STAFF_ROLE_ID] }
          : { parse: [] },
      },
    );
    if (sent?.id) {
      await saveTicketDiscordMessage(env.DB, ticket.id, sent.channel_id || channelId, sent.id);
    }
  } catch (error) {
    console.error('Ticket notification failed:', error instanceof Error ? error.message : 'unknown error');
  }
}

export async function refreshTicketMessage(env: Env, ticket: TicketRow, origin: string): Promise<void> {
  if (!ticket.discord_channel_id || !ticket.discord_message_id || !env.DISCORD_BOT_TOKEN) return;
  try {
    const payload = await buildTicketMessage(env, ticket, origin);
    await discordApi(
      env,
      'PATCH',
      `/channels/${ticket.discord_channel_id}/messages/${ticket.discord_message_id}`,
      { embeds: payload.embeds, components: payload.components, allowed_mentions: { parse: [] } },
    );
  } catch (error) {
    console.error('Ticket refresh failed:', error instanceof Error ? error.message : 'unknown error');
  }
}

export async function archiveTicketThread(env: Env, threadId: string | null | undefined): Promise<void> {
  if (!threadId || !env.DISCORD_BOT_TOKEN?.trim()) return;
  try {
    await discordApi(env, 'PATCH', `/channels/${threadId}`, { locked: true, archived: true });
  } catch (error) {
    console.error('Ticket thread archive failed:', error instanceof Error ? error.message : 'unknown error');
  }
}

export async function notifyTicketReply(
  env: Env,
  ticket: TicketRow,
  message: TicketMessage,
  origin: string,
): Promise<void> {
  await refreshTicketMessage(env, ticket, origin);
  if (ticket.thread_id && env.DISCORD_BOT_TOKEN) {
    try {
      await discordApi(env, 'PATCH', `/channels/${ticket.thread_id}`, { archived: false, locked: false }).catch(
        () => undefined,
      );
      const who = ticket.discord_username ? `@${ticket.discord_username}` : ticket.email ?? 'customer';
      await discordApi(env, 'POST', `/channels/${ticket.thread_id}/messages`, {
        content: truncateText(`**Website reply from ${who}:**\n${message.body}`, 1900),
        allowed_mentions: { parse: [] },
      });
    } catch (error) {
      console.error('Ticket thread reply failed:', error instanceof Error ? error.message : 'unknown error');
    }
    return;
  }
  const channelId = env.DISCORD_SUPPORT_CHANNEL_ID;
  if (!channelId || !env.DISCORD_BOT_TOKEN) return;
  try {
    const orders = await getTicketOrders(env.DB, ticket);
    const paid = orders.filter((order) => order.status === 'paid');
    const mention = env.DISCORD_STAFF_ROLE_ID ? `<@&${env.DISCORD_STAFF_ROLE_ID}> ` : '';
    const base = appBase(env, origin);
    const embed: Embed = {
      title: truncateText(`New customer reply · ${ticket.ticket_ref}`, 250),
      color: 0xf5a623,
      description: truncateText(message.body, 1200),
      fields: [
        { name: 'Subject', value: truncateText(ticket.subject, 1024), inline: false },
        {
          name: 'Customer',
          value: truncateText(
            ticket.discord_user_id
              ? `<@${ticket.discord_user_id}> (@${ticket.discord_username ?? 'unknown'})`
              : ticket.email ?? 'Website visitor',
            1024,
          ),
          inline: true,
        },
        {
          name: 'Purchases',
          value: truncateText(
            paid.length
              ? paid
                  .slice(0, 4)
                  .map((order) => `${order.product_name} ${order.tier_label}`)
                  .join(', ')
              : 'None linked',
            1024,
          ),
          inline: true,
        },
        { name: 'Reply in dashboard', value: `${base}/admin?ticket=${encodeURIComponent(ticket.ticket_ref)}`, inline: false },
      ],
      footer: { text: `Extended Support · ${ticket.ticket_ref}` },
      timestamp: message.created_at,
    };
    await discordApi(env, 'POST', `/channels/${channelId}/messages`, {
      content: `${mention}New customer reply on **${ticket.ticket_ref}** · ${ticket.subject}`,
      embeds: [embed],
      allowed_mentions: env.DISCORD_STAFF_ROLE_ID
        ? { parse: [], roles: [env.DISCORD_STAFF_ROLE_ID] }
        : { parse: [] },
    });
  } catch (error) {
    console.error('Ticket reply alert failed:', error instanceof Error ? error.message : 'unknown error');
  }
}

export async function sendStaffReplyDm(
  env: Env,
  ticket: TicketRow,
  body: string,
  origin: string,
): Promise<boolean> {
  if (!ticket.discord_user_id || !env.DISCORD_BOT_TOKEN) return false;
  try {
    const dmChannel = await discordApi<{ id: string }>(env, 'POST', '/users/@me/channels', {
      recipient_id: ticket.discord_user_id,
    });
    if (!dmChannel?.id) return false;
    const content = truncateText(
      `**Extended Support · ${ticket.ticket_ref}**\n${ticket.subject}\n\n${body}\n\nView and reply: ${ticketThreadUrl(env, ticket, origin)}`,
      1950,
    );
    await discordApi(env, 'POST', `/channels/${dmChannel.id}/messages`, {
      content,
      allowed_mentions: { parse: [] },
    });
    return true;
  } catch (error) {
    console.error('Support DM failed:', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}

async function handleLink(env: Env, interaction: DiscordInteraction): Promise<Response> {
  const code = normalizeLinkCode(optionValue(interaction, 'code'));
  if (!/^[A-Z0-9]{8}$/.test(code)) {
    return ephemeral('That link code does not look right. Use the code on your order page, like `ABCD-EFGH`.');
  }
  const order = await getOrderByLinkCode(env.DB, code);
  if (!order || order.status !== 'paid') {
    return ephemeral('No paid order matches that link code. Check the code on your order page and try again.');
  }
  const user = interactionUser(interaction);
  const linked = await linkOrderToDiscord(env.DB, order.id, user.id, user.username);
  if (!linked.ok) {
    return ephemeral('That link code is already linked to another Discord account.');
  }
  let roleNote = '';
  try {
    const role = await grantCustomerRole(env, {
      ...order,
      discord_user_id: user.id,
      discord_username: user.username,
    });
    if (role.granted) roleNote = '\nYou now have the **Customer** role in the server.';
  } catch {
    // Role assignment is a bonus; linking still succeeds.
  }
  return ephemeral(
    `Linked **${order.order_ref}** to your Discord account.${roleNote}\n` +
      `**Product:** ${order.product_name} ${order.tier_label}\n` +
      `**License:** \`${order.license_key}\`\n\n` +
      'Run `/license` to see your licenses, or `/support` to open a ticket.',
  );
}

async function respondVerification(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
): Promise<Response> {
  const guildId = interaction.guild_id ?? '';
  const user = interactionUser(interaction);
  if (!isDiscordId(guildId)) return ephemeral('Use verification inside the Discord server.');
  try {
    const result = await issueVerification(env, guildId, user.id, user.username, origin);
    if (result.alreadyVerified) return ephemeral('You are already verified in this server.');
    const url = result.url ?? '';
    const requirements =
      result.mode === 'purchase'
        ? 'This server requires a paid Extended license linked to your Discord account.'
        : 'Your Discord account must meet the server age requirement.';
    return ephemeral(
      `**Verification required**\n${requirements}\n\nOpen your private link within 10 minutes. It works once and only for your account:\n${url}`,
      [
        {
          type: MessageComponentTypes.ACTION_ROW,
          components: [
            {
              type: MessageComponentTypes.BUTTON,
              style: ButtonStyleTypes.LINK,
              label: 'Open verification page',
              url,
            },
          ],
        },
      ],
    );
  } catch (error) {
    return ephemeral(error instanceof Error ? error.message : 'Could not start verification.');
  }
}

async function handleLockdownCommand(env: Env, interaction: DiscordInteraction): Promise<Response> {
  const guildId = interaction.guild_id ?? '';
  const user = interactionUser(interaction);
  if (!isDiscordId(guildId)) return ephemeral('Use `/lockdown` inside the Discord server.');
  try {
    if (!(await isGuildOwner(env, guildId, user.id))) {
      return ephemeral('Only the server owner can control lockdown.');
    }
    const action = optionValue(interaction, 'action') || 'status';
    if (action === 'status') {
      const settings = await ensureGuildSettings(env.DB, guildId);
      return ephemeral(
        `**Server guard status**\n` +
          `Guard: ${settings.guard_enabled ? 'on' : 'off'}\n` +
          `Lockdown: ${settings.lockdown ? `ON since ${settings.lockdown_at ?? 'unknown'}` : 'off'}\n` +
          `Trigger: ${settings.guard_action_limit} points in ${settings.guard_window_seconds}s`,
      );
    }
    if (action !== 'on' && action !== 'off') return ephemeral('Choose on, off, or status.');
    const result = await setLockdownMode(env, guildId, action === 'on', `@${user.username}`);
    return ephemeral(
      `${result.message}${result.failed.length ? `\nFailed: ${result.failed.join('; ')}` : ''}`,
    );
  } catch (error) {
    return ephemeral(`Lockdown failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

async function handleOrders(env: Env, interaction: DiscordInteraction): Promise<Response> {
  const user = interactionUser(interaction);
  const orders = (await getOrdersByDiscordUser(env.DB, user.id)).filter((order) => order.status === 'paid');
  if (orders.length === 0) {
    return ephemeral(
      'No paid orders are linked to your Discord account yet.\nOpen your order page and run `/link` with the link code shown there.',
    );
  }
  const lines = orders.slice(0, 8).map(orderLine);
  const extra = orders.length > 8 ? `\n…and ${orders.length - 8} more.` : '';
  return ephemeral(`**Your licenses (${orders.length})**\n${lines.join('\n')}${extra}`);
}

function licenseStatusLabel(order: OrderWithProduct): string {
  if (order.license_status === 'revoked') return 'Revoked';
  if (order.license_expires_at) {
    const expires = Date.parse(order.license_expires_at);
    if (Number.isFinite(expires) && expires <= Date.now()) return 'Expired';
  }
  return order.license_activated_at ? 'Active' : 'Unused';
}

function licenseDaysLeft(order: OrderWithProduct): number | null {
  if (!order.license_expires_at) return null;
  const expires = Date.parse(order.license_expires_at);
  if (!Number.isFinite(expires)) return null;
  return Math.max(0, Math.ceil((expires - Date.now()) / 86_400_000));
}

async function handleLicenseCommand(env: Env, interaction: DiscordInteraction): Promise<Response> {
  const user = interactionUser(interaction);
  const orders = (await getOrdersByDiscordUser(env.DB, user.id)).filter((order) => order.status === 'paid');
  if (orders.length === 0) {
    return ephemeral(
      'No paid orders are linked to your Discord account yet.\nOpen your order page and press **Connect Discord**, or run `/link` with the code shown there.',
    );
  }
  const lines = orders.slice(0, 5).map((order) => {
    const days = licenseDaysLeft(order);
    const expiry = order.license_expires_at
      ? `ends <t:${Math.floor(Date.parse(order.license_expires_at) / 1000)}:D>`
      : 'lifetime';
    const dayText = days === null ? '' : ` · ${days} day${days === 1 ? '' : 's'} left`;
    return (
      `\`${order.order_ref}\` · **${order.product_name} ${order.tier_label}**\n` +
      `Key: \`${order.license_key ?? '—'}\` · ${licenseStatusLabel(order)} · ${expiry}${dayText}\n` +
      `Device lock: ${order.license_hwid ? 'locked to one PC' : 'not locked yet'}`
    );
  });
  const extra = orders.length > 5 ? `\n…and ${orders.length - 5} more on the store order page.` : '';
  const rows: Array<{ type: number; components: Button[] }> = [];
  for (const order of orders.slice(0, 3)) {
    rows.push({
      type: MessageComponentTypes.ACTION_ROW,
      components: [
        {
          type: MessageComponentTypes.BUTTON,
          style: ButtonStyleTypes.SECONDARY,
          label: truncateText(`Resend key (${order.order_ref})`, 80),
          custom_id: `license:resend:${order.order_ref}`,
        },
        {
          type: MessageComponentTypes.BUTTON,
          style: ButtonStyleTypes.DANGER,
          label: truncateText(`Reset device (${order.order_ref})`, 80),
          custom_id: `license:reset:${order.order_ref}`,
        },
      ],
    });
  }
  return ephemeral(
    `**Your licenses (${orders.length})**\n${lines.join('\n')}${extra}\n\n` +
      'Reset device clears the PC lock once every 24 hours. Resend key sends your key by DM.',
    rows.length > 0 ? rows : undefined,
  );
}

async function handleLicenseButton(
  env: Env,
  interaction: DiscordInteraction,
  customId: string,
  origin: string,
): Promise<Response> {
  const match = /^license:(reset|resend):((?:EX|VY)-[A-Z0-9]{8})$/.exec(customId);
  if (!match) return ephemeral('This license button is not recognized.');
  const action = match[1];
  const orderRef = match[2];
  const user = interactionUser(interaction);
  const orders = await getOrdersByDiscordUser(env.DB, user.id);
  const order = orders.find((item) => item.order_ref === orderRef && item.status === 'paid');
  if (!order) return ephemeral('That license is not linked to your Discord account.');
  if (action === 'resend') {
    const sent = await sendKeyToBuyer(env, order, origin);
    return ephemeral(sent ? `Sent \`${order.order_ref}\` to your DMs.` : 'Could not send a DM. Open the server DMs setting and try again.');
  }
  const result = await resetOrderDevice(env, order);
  if (!result.ok) return ephemeral(result.error ?? 'Could not reset the device.');
  return ephemeral(
    `Device lock reset for \`${order.order_ref}\`. Log in on the new PC with your key. You can reset again in 24 hours.`,
  );
}

function faqAnswer(topic: string): string {
  switch (topic) {
    case 'payment':
      return (
        '**Payment**\nCard checkout uses Stripe. Extended never sees your card details. ' +
        'Sale prices show on the store. If card checkout is closed, open a ticket to order.'
      );
    case 'delivery':
      return (
        '**Delivery**\nAfter payment your private order page shows your license key and link code. ' +
        'Press **Connect Discord** on the order page to link your account, get the Customer role and receive your key by DM.'
      );
    case 'loader':
      return (
        '**Loader**\nDownload the loader from the **Download loader** button on your order page or from your purchase DM. ' +
        'Open the setup guide at `/guides` on the store for step-by-step help.'
      );
    case 'verify':
      return (
        '**Verification**\nRun `/verify` in the server. The bot replies with a private one-time link. ' +
        'Open the link, confirm, and your roles update automatically.'
      );
    case 'status':
      return (
        '**Tool status**\nThe status board updates itself: green is normal, orange means a new game update needs a check, ' +
        'and red means do not use. Staff can override it with `/status`.'
      );
    case 'refund':
      return (
        '**Refunds**\nKeys are digital and start at payment. If a key does not work, open a ticket within 24 hours with your order reference. ' +
        'Read the full policy at `/refunds` on the store.'
      );
    default:
      return (
        '**Support help**\nPress a topic button below for a quick answer, or press **Open a ticket** to talk to staff in a private thread. ' +
        'The bot attaches your linked purchases automatically.'
      );
  }
}

async function handlePricesCommand(env: Env, interaction: DiscordInteraction, origin: string): Promise<Response> {
  const products = await listProducts(env.DB, true);
  const lines: string[] = [];
  for (const product of products) {
    const plans = product.plans
      .map((plan) => `• ${plan.label} — ${formatMoney(plan.price_cents, plan.currency || product.currency)}`)
      .join('\n');
    lines.push(`**${product.name} ${product.tier_label}**\n${plans}`);
  }
  const base = appBase(env, origin);
  const buttons = products.slice(0, 5).map((product) => ({
    type: MessageComponentTypes.BUTTON,
    style: ButtonStyleTypes.LINK,
    label: truncateText(`Buy ${product.name}`, 80),
    url: `${base}/checkout?product=${encodeURIComponent(product.slug)}`,
  }));
  const content = truncateText(
    `**Extended prices**\n${lines.join('\n\n')}\n\nSale prices include the current discount.`,
    1900,
  );
  return ephemeral(
    content,
    buttons.length > 0 ? [{ type: MessageComponentTypes.ACTION_ROW, components: buttons }] : undefined,
  );
}

async function handleFaqCommand(env: Env, interaction: DiscordInteraction): Promise<Response> {
  const topic = optionValue(interaction, 'topic').toLowerCase() || 'start';
  return ephemeral(faqAnswer(topic));
}

async function handleReferralCommand(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
): Promise<Response> {
  const user = interactionUser(interaction);
  if (!user.id) return ephemeral('Use `/referral` inside the Discord server.');
  const [verified, paid] = await Promise.all([
    env.DB.prepare('SELECT 1 AS hit FROM verifications WHERE discord_user_id = ? LIMIT 1')
      .bind(user.id)
      .first(),
    env.DB.prepare("SELECT 1 AS hit FROM orders WHERE discord_user_id = ? AND status = 'paid' LIMIT 1")
      .bind(user.id)
      .first(),
  ]);
  if (!verified && !paid) {
    return ephemeral(
      'Referral codes are for verified members and buyers. Run `/verify` or buy a license first, then run `/referral` again.',
    );
  }
  try {
    const referral = await getOrCreateReferralCode(env.DB, user.id, user.username);
    const link = `${appBase(env, origin)}/?ref=${encodeURIComponent(referral.code)}`;
    return ephemeral(
      `**Your referral code:** \`${referral.code}\`\n` +
        `Share link: ${link}\n\n` +
        `Your friend gets **${REFERRAL_PERCENT}% off** their first order.\n` +
        `When they buy, you get a **$5.00 coupon** by DM for your next order.\n\n` +
        `Purchases so far with your code: **${Number(referral.uses ?? 0)}**`,
      [
        {
          type: MessageComponentTypes.ACTION_ROW,
          components: [
            {
              type: MessageComponentTypes.BUTTON,
              style: ButtonStyleTypes.LINK,
              label: 'Open store with my code',
              url: link,
            },
          ],
        },
      ],
    );
  } catch (error) {
    return ephemeral(
      `Could not create your referral code: ${error instanceof Error ? error.message.slice(0, 180) : 'unknown error'}`,
    );
  }
}

async function handleSupportPanelButton(interaction: DiscordInteraction): Promise<Response> {
  if (interaction.data?.custom_id === 'support:open') {
    return jsonResponse({
      type: 9,
      data: {
        custom_id: 'support:ticket',
        title: 'Open a support ticket',
        components: [
          {
            type: MessageComponentTypes.ACTION_ROW,
            components: [
              {
                type: 4,
                custom_id: 'subject',
                label: 'Subject',
                style: 1,
                required: true,
                max_length: 120,
                placeholder: 'Short summary of the issue',
              },
            ],
          },
          {
            type: MessageComponentTypes.ACTION_ROW,
            components: [
              {
                type: 4,
                custom_id: 'message',
                label: 'Message',
                style: 2,
                required: true,
                max_length: 2000,
                placeholder: 'Describe what is happening',
              },
            ],
          },
          {
            type: MessageComponentTypes.ACTION_ROW,
            components: [
              {
                type: 4,
                custom_id: 'order',
                label: 'Order reference (optional)',
                style: 1,
                required: false,
                max_length: 16,
                placeholder: 'EX-XXXXXXXX',
              },
            ],
          },
        ],
      },
    } as unknown as InteractionResponse);
  }
  return ephemeral('This button is not recognized.');
}

function modalValue(interaction: DiscordInteraction, customId: string): string {
  for (const row of interaction.data?.components ?? []) {
    const found = (row.components ?? []).find((component) => component.custom_id === customId);
    if (found) return String(found.value ?? '').trim();
  }
  return '';
}

async function handleModalSubmit(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
): Promise<Response> {
  if (interaction.data?.custom_id !== 'support:ticket') {
    return ephemeral('This form is not recognized.');
  }
  const subject = modalValue(interaction, 'subject');
  const message = modalValue(interaction, 'message');
  const orderRef = normalizeOrderRef(modalValue(interaction, 'order'));
  if (subject.length < 3) return ephemeral('Add a subject with at least 3 characters.');
  if (message.length < 5) return ephemeral('Add a message with at least 5 characters.');
  if (subject.length > 120) return ephemeral('Keep the subject under 120 characters.');
  if (message.length > 2000) return ephemeral('Keep the message under 2000 characters.');

  const user = interactionUser(interaction);
  const guildId = interaction.guild_id ?? '';
  const channelId = interaction.channel_id ?? '';
  if (!user.id) return ephemeral('Use this button inside the Discord server.');

  const orders = (await getOrdersByDiscordUser(env.DB, user.id)).filter((order) => order.status === 'paid');
  let selected: OrderWithProduct | null = orders[0] ?? null;
  if (orderRef) {
    selected = orders.find((order) => order.order_ref === orderRef) ?? null;
    if (!selected) {
      return ephemeral(
        `Order \`${orderRef}\` is not linked to your Discord account. Use **Connect Discord** on the order page first.`,
      );
    }
  }

  const ticket = await createTicket(env.DB, {
    subject,
    message,
    email: selected?.email ?? null,
    source: 'discord',
    discordUserId: user.id,
    discordUsername: user.username,
    orderRef: selected?.order_ref ?? null,
  });

  try {
    if (!channelId) throw new Error('Run this button in the support channel.');
    const thread = await discordApi<{ id: string }>(env, 'POST', `/channels/${channelId}/threads`, {
      name: `ticket-${ticket.ticket_ref.toLowerCase()}`,
      type: 12,
      invitable: false,
      auto_archive_duration: 1440,
    });
    if (!thread?.id) throw new Error('Discord did not create the thread.');
    try {
      await discordApi(env, 'PUT', `/channels/${thread.id}/thread-members/${user.id}`);
    } catch {
      // Staff can still add the member; the thread stays private.
    }
    const payload = await buildTicketMessage(env, ticket, origin);
    const mention = env.DISCORD_STAFF_ROLE_ID ? `<@&${env.DISCORD_STAFF_ROLE_ID}> ` : '';
    const sent = await discordApi<{ id: string }>(env, 'POST', `/channels/${thread.id}/messages`, {
      ...payload,
      content: `${mention}New support ticket · \`${ticket.ticket_ref}\``,
      allowed_mentions: env.DISCORD_STAFF_ROLE_ID
        ? { parse: [], roles: [env.DISCORD_STAFF_ROLE_ID] }
        : { parse: [] },
    });
    await saveTicketThread(env.DB, ticket.id, thread.id, sent?.id ?? '');
    return ephemeral(
      `**Ticket created:** \`${ticket.ticket_ref}\`\nSupport can see your linked purchases. Staff will reply in <#${thread.id}>.`,
    );
  } catch (error) {
    console.error('Ticket thread creation failed:', error instanceof Error ? error.message : 'unknown error');
    await notifyNewTicket(env, ticket, origin).catch(() => undefined);
    return ephemeral(
      `**Ticket created:** \`${ticket.ticket_ref}\`\n` +
        `Open it here: ${appBase(env, origin)}/support/ticket?ref=${encodeURIComponent(ticket.ticket_ref)}&t=${ticket.access_token}`,
    );
  }
}

export async function postReviewToVouches(
  env: Env,
  review: {
    product_name: string;
    author_name: string;
    rating: number;
    body: string;
    created_at?: string;
  },
): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN?.trim()) return false;
  try {
    let guildId = env.DISCORD_GUILD_ID?.trim() ?? '';
    if (!/^\d{15,22}$/.test(guildId)) {
      const row = await env.DB.prepare('SELECT guild_id FROM guild_settings ORDER BY updated_at DESC LIMIT 1').first<{
        guild_id: string;
      }>();
      guildId = row?.guild_id ?? '';
    }
    if (!/^\d{15,22}$/.test(guildId)) return false;
    const channels = (await discordApi<GuildChannel[]>(env, 'GET', `/guilds/${guildId}/channels`)) ?? [];
    const channel = channels.find(
      (item) => item.type === 0 && normalizeChannelName(item.name).endsWith('vouches'),
    );
    if (!channel) return false;
    const stars = '⭐'.repeat(Math.max(1, Math.min(5, Math.round(review.rating))));
    await discordApi(env, 'POST', `/channels/${channel.id}/messages`, {
      embeds: [
        {
          title: truncateText(`${stars} Verified review · ${review.product_name}`, 250),
          description: truncateText(review.body, 1500),
          color: 0xb26bff,
          fields: [
            { name: 'Buyer', value: truncateText(review.author_name, 100), inline: true },
            { name: 'Product', value: truncateText(review.product_name, 100), inline: true },
          ],
          footer: { text: 'Extended · Verified Buyer Review' },
          timestamp: review.created_at ?? new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    });
    return true;
  } catch (error) {
    console.error('Vouch post failed:', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}

async function handleSupport(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
  background?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const subject = optionValue(interaction, 'subject').trim();
  const message = optionValue(interaction, 'message').trim();
  const orderRef = normalizeOrderRef(optionValue(interaction, 'order'));

  if (subject.length < 3 || message.length < 5) {
    return ephemeral('Add a short subject and a message with at least a few words.');
  }
  if (subject.length > 120 || message.length > 2000) {
    return ephemeral('Keep the subject under 120 characters and the message under 2000 characters.');
  }

  const user = interactionUser(interaction);
  const orders = await getOrdersByDiscordUser(env.DB, user.id);
  const paidOrders = orders.filter((order) => order.status === 'paid');
  let selected: OrderWithProduct | null = paidOrders[0] ?? null;

  if (orderRef) {
    selected = orders.find((order) => order.order_ref === orderRef) ?? null;
    if (!selected) {
      return ephemeral(
        `Order \`${orderRef}\` is not linked to your Discord account. Run \`/link\` with the code from that order first.`,
      );
    }
  }

  const ticket = await createTicket(env.DB, {
    subject,
    message,
    email: selected?.email ?? null,
    source: 'discord',
    discordUserId: user.id,
    discordUsername: user.username,
    orderRef: selected?.order_ref ?? null,
  });

  const promise = notifyNewTicket(env, ticket, origin).catch((error) =>
    console.error('Ticket notification failed:', error instanceof Error ? error.message : 'unknown error'),
  );
  if (background) background(promise);
  else await promise;

  return ephemeral(
    `**Ticket created:** \`${ticket.ticket_ref}\`\n` +
      'Support can see your linked purchases and license details automatically. ' +
      'We will reply in this thread and by DM.\n\n' +
      `[Open ticket thread](${ticketThreadUrl(env, ticket, origin)})`,
  );
}

async function handleStaffTicketCommand(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
  background?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  if (!isStaff(env, interaction)) {
    return ephemeral('Only support staff can use this command.');
  }
  const ticketRef = normalizeTicketRef(optionValue(interaction, 'ticket_id'));
  const status = optionValue(interaction, 'status') as TicketRow['status'];
  const note = optionValue(interaction, 'note').trim();
  if (!['open', 'in_progress', 'closed'].includes(status)) {
    return ephemeral('Choose a valid status: open, in_progress, or closed.');
  }
  const ticket = await getTicketByRef(env.DB, ticketRef);
  if (!ticket) return ephemeral(`Ticket \`${ticketRef}\` was not found.`);

  const user = interactionUser(interaction);
  const updated = await updateTicket(env.DB, ticket.id, { status });
  if (!updated) return ephemeral('Could not update that ticket.');
  await addTicketMessage(
    env.DB,
    ticket.id,
    'system',
    `@${user.username}`,
    `Status changed to ${statusLabel(status)}.${note ? ` Note: ${note}` : ''}`,
  );
  const refreshed = (await getTicketByRef(env.DB, ticket.ticket_ref)) ?? updated;

  const tasks = (async () => {
    await refreshTicketMessage(env, refreshed, origin);
    if (status === 'closed' && refreshed.thread_id) {
      try {
        await discordApi(env, 'PATCH', `/channels/${refreshed.thread_id}`, { locked: true, archived: true });
      } catch (error) {
        console.error('Ticket thread archive failed:', error instanceof Error ? error.message : 'unknown error');
      }
    }
    if (note) await sendStaffReplyDm(env, refreshed, note, origin);
  })().catch((error) =>
    console.error('Ticket update notify failed:', error instanceof Error ? error.message : 'unknown error'),
  );
  if (background) background(tasks);
  else await tasks;

  return ephemeral(
    `Updated \`${ticket.ticket_ref}\` to **${statusLabel(status)}**${note ? ' and queued the note for the customer.' : '.'}`,
  );
}

async function handleRolePingButton(
  env: Env,
  interaction: DiscordInteraction,
  customId: string,
): Promise<Response> {
  const gameKey = customId.slice('roleping:'.length) as GameUpdateKey;
  const game = GAME_UPDATES[gameKey];
  if (!game) return ephemeral('That ping button is not recognized.');
  const guildId = interaction.guild_id ?? '';
  const user = interactionUser(interaction);
  if (!isDiscordId(guildId) || !user.id) return ephemeral('Use this button inside the Discord server.');
  try {
    const roles = (await discordApi<GuildRole[]>(env, 'GET', `/guilds/${guildId}/roles`)) ?? [];
    const role = roles.find((item) => !item.managed && item.name === game.roleName);
    if (!role) {
      return ephemeral(`The **${game.roleName}** role is missing. Ask staff to run the server setup again.`);
    }
    const hasRole = (interaction.member?.roles ?? []).includes(role.id);
    if (hasRole) {
      await discordApi(env, 'DELETE', `/guilds/${guildId}/members/${user.id}/roles/${role.id}`);
    } else {
      await discordApi(env, 'PUT', `/guilds/${guildId}/members/${user.id}/roles/${role.id}`);
    }
    return ephemeral(
      hasRole
        ? `Removed **${game.roleName}**. You will not get ${game.label} update pings.`
        : `Added **${game.roleName}**. You will get pinged for ${game.label} updates.`,
    );
  } catch (error) {
    return ephemeral(
      `Could not update your ping role. Ask staff to check the bot role position. (${
        error instanceof Error ? error.message.slice(0, 180) : 'unknown error'
      })`,
    );
  }
}

async function handleGameUpdate(
  env: Env,
  interaction: DiscordInteraction,
  background?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  if (!isStaff(env, interaction)) return ephemeral('Only staff can post game updates.');
  const guildId = interaction.guild_id ?? '';
  if (!isDiscordId(guildId)) return ephemeral('Use `/update` inside the Discord server.');

  const gameKey = optionValue(interaction, 'game').toLowerCase() as GameUpdateKey;
  const game = GAME_UPDATES[gameKey];
  if (!game) return ephemeral('Choose Fortnite, Rust, Minecraft or Roblox.');

  const title = optionValue(interaction, 'title').trim();
  const details = optionValue(interaction, 'details').trim();
  const link = optionValue(interaction, 'link').trim();
  if (title.length < 3 || details.length < 5) {
    return ephemeral('Add a short title and at least a few words of details.');
  }
  if (title.length > 100) return ephemeral('Keep the title under 100 characters.');
  if (details.length > 1500) return ephemeral('Keep the details under 1500 characters.');

  let validLink: string | null = null;
  if (link) {
    try {
      const parsed = new URL(link);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return ephemeral('The link must start with https:// or http://.');
      }
      validLink = parsed.toString();
    } catch {
      return ephemeral('Enter a valid link, or leave it empty.');
    }
  }

  try {
    const [channels, roles] = await Promise.all([
      discordApi<GuildChannel[]>(env, 'GET', `/guilds/${guildId}/channels`),
      discordApi<GuildRole[]>(env, 'GET', `/guilds/${guildId}/roles`),
    ]);
    const channel = findUpdateChannel(channels ?? [], game.channelName);
    const role = (roles ?? []).find((item) => !item.managed && item.name === game.roleName);
    if (!channel || !role) {
      return ephemeral(
        `The server is missing #${game.channelName} or the ${game.roleName} role. Ask the owner to run the server setup first.`,
      );
    }

    const user = interactionUser(interaction);
    const fields: Array<{ name: string; value: string; inline?: boolean }> = [
      { name: 'Game', value: game.label, inline: true },
      { name: 'Posted by', value: `<@${user.id}>`, inline: true },
    ];
    if (validLink) fields.push({ name: 'Patch notes', value: validLink, inline: false });

    const embed: Embed = {
      title: truncateText(`${game.label} update · ${title}`, 250),
      color: game.color,
      description: truncateText(details, 4000),
      fields,
      footer: { text: `Extended · ${game.label} Updates` },
      timestamp: new Date().toISOString(),
    };
    const sent = await discordApi<{ id: string; channel_id?: string }>(
      env,
      'POST',
      `/channels/${channel.id}/messages`,
      {
        content: `<@&${role.id}>`,
        embeds: [embed],
        allowed_mentions: { parse: [], roles: [role.id] },
      },
    );
    const jump = sent?.id
      ? `\n[Jump to the update](https://discord.com/channels/${guildId}/${channel.id}/${sent.id})`
      : '';
    const statusMark = patchStatusCard(
      env,
      guildId,
      gameKey as StatusGameKey,
      'risk',
      `New ${game.label} update was posted. Auto status: Use at Risk for 24h.`,
      'Auto check',
    );
    let statusLine = '';
    if (background) {
      // Do not make Discord wait for the extra status calls before the reply.
      background(statusMark);
      statusLine = `\nStatus board: **${game.label}** is now marked 🟠 **Use at Risk** automatically.`;
    } else {
      const statusResult = await statusMark;
      statusLine = statusResult.ok
        ? `\nStatus board: **${game.label}** is now 🟠 **Use at Risk** automatically.`
        : `\nStatus board: could not change **${game.label}**. Staff can check it with \`/status\`.`;
    }
    return ephemeral(
      `Posted the ${game.label} update in <#${channel.id}> and pinged **${game.roleName}**.${jump}${statusLine}`,
    );
  } catch (error) {
    return ephemeral(
      `Could not post the update: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`,
    );
  }
}

function buildToolStatusEmbed(
  key: StatusGameKey,
  statusKey: ToolStatusKey,
  note: string,
  updatedBy: string,
): Embed {
  const game = STATUS_GAMES[key];
  const status = TOOL_STATUSES[statusKey];
  const now = new Date();
  const unix = Math.floor(now.getTime() / 1000);
  return {
    title: `${status.emoji} ${game.label} · ${status.label}`,
    description: truncateText(note.trim() || status.text, 300),
    color: status.color,
    fields: [
      { name: 'Status', value: `${status.emoji} **${status.label}**`, inline: true },
      { name: 'Updated', value: `<t:${unix}:R>`, inline: true },
      { name: 'Updated by', value: truncateText(updatedBy, 100), inline: true },
    ],
    footer: { text: `ExtendedStatus · ${key}` },
    timestamp: now.toISOString(),
  };
}

type StatusPatchResult = { ok: true; channelId: string } | { ok: false; error: string };

async function patchStatusCard(
  env: Env,
  guildId: string,
  gameKey: StatusGameKey,
  statusKey: ToolStatusKey,
  note: string,
  updatedBy: string,
): Promise<StatusPatchResult> {
  const game = STATUS_GAMES[gameKey];
  if (!game) return { ok: false, error: 'Choose a valid game and status.' };
  try {
    const channels =
      (await discordApi<GuildChannel[]>(env, 'GET', `/guilds/${guildId}/channels`)) ?? [];
    const channel = findUpdateChannel(channels, 'status');
    if (!channel) {
      return {
        ok: false,
        error: 'The status channel is missing. Ask the owner to run the server setup again.',
      };
    }
    const recent =
      (await discordApi<Array<{ id: string; embeds?: Embed[] }>>(
        env,
        'GET',
        `/channels/${channel.id}/messages?limit=50`,
      )) ?? [];
    const panel = recent.find((message) =>
      (message.embeds ?? []).some((item) => (item.footer?.text ?? '').startsWith('ExtendedStatus · ')),
    );
    if (!panel) {
      return {
        ok: false,
        error: 'The status board message is missing. Ask the owner to run the server setup again.',
      };
    }
    const embeds = panel.embeds ?? [];
    const marker = `ExtendedStatus · ${gameKey}`;
    if (!embeds.some((item) => item.footer?.text === marker)) {
      return {
        ok: false,
        error: `The status board has no card for ${game.label}. Ask the owner to run the server setup again.`,
      };
    }
    const nextEmbeds = embeds.map((item) =>
      item.footer?.text === marker
        ? buildToolStatusEmbed(gameKey, statusKey, note, updatedBy)
        : item,
    );
    await discordApi(env, 'PATCH', `/channels/${channel.id}/messages/${panel.id}`, {
      embeds: nextEmbeds,
      allowed_mentions: { parse: [] },
    });
    return { ok: true, channelId: channel.id };
  } catch (error) {
    return {
      ok: false,
      error: `Could not update the status board: ${
        error instanceof Error ? error.message.slice(0, 200) : 'unknown error'
      }`,
    };
  }
}

async function handleStatusCommand(env: Env, interaction: DiscordInteraction): Promise<Response> {
  if (!canManageToolStatus(env, interaction)) return ephemeral('Only staff can change tool status.');
  const guildId = interaction.guild_id ?? '';
  if (!isDiscordId(guildId)) return ephemeral('Use `/status` inside the Discord server.');
  const gameKey = optionValue(interaction, 'game').toLowerCase() as StatusGameKey;
  const statusKey = optionValue(interaction, 'status').toLowerCase() as ToolStatusKey;
  const note = optionValue(interaction, 'note').trim();
  const game = STATUS_GAMES[gameKey];
  const status = TOOL_STATUSES[statusKey];
  if (!game || !status) return ephemeral('Choose a valid game and status.');
  if (note.length > 200) return ephemeral('Keep the note under 200 characters.');

  const user = interactionUser(interaction);
  const result = await patchStatusCard(
    env,
    guildId,
    gameKey,
    statusKey,
    note,
    `@${user.username}`,
  );
  if (!result.ok) return ephemeral(result.error);
  return ephemeral(
    `Updated **${game.label}** to ${status.emoji} **${status.label}**.\nStatus board: <#${result.channelId}>${
      note ? `\nNote: ${note}` : ''
    }`,
  );
}

async function handleProductPanelCommand(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
): Promise<Response> {
  if (!isStaff(env, interaction)) return ephemeral('Only staff can refresh store product messages.');
  const guildId = interaction.guild_id ?? '';
  if (!isDiscordId(guildId)) return ephemeral('Use `/product` inside the Discord server.');

  const choice = (optionValue(interaction, 'game') || 'all').toLowerCase();
  const keys: ProductChannelKey[] =
    choice === 'all'
      ? (Object.keys(PRODUCT_CHANNELS) as ProductChannelKey[])
      : choice in PRODUCT_CHANNELS
        ? [choice as ProductChannelKey]
        : [];
  if (keys.length === 0) return ephemeral('Choose Fortnite, Rust, Minecraft, Roblox, or All.');

  try {
    const products = await listProducts(env.DB, true);
    const storeUrl = appBase(env, origin);
    const lines: string[] = [];
    for (const key of keys) {
      const def = PRODUCT_CHANNELS[key];
      const product = products.find((item) => item.slug === def.slug);
      if (!product) {
        lines.push(`${def.emoji} ${key}: product not found on the store.`);
        continue;
      }
      try {
        const result = await replaceProductPanel(env, guildId, key, product, storeUrl);
        lines.push(
          `${def.emoji} **${product.name}**: deleted ${result.deleted} old message${
            result.deleted === 1 ? '' : 's'
          } and posted a new panel in <#${result.channelId}>.`,
        );
      } catch (error) {
        lines.push(
          `${def.emoji} **${product.name}**: ${
            error instanceof Error ? error.message.slice(0, 180) : 'could not refresh the panel'
          }`,
        );
      }
    }
    return ephemeral(`**Store product panels refreshed**\n${lines.join('\n')}`);
  } catch (error) {
    return ephemeral(
      `Could not refresh product panels: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`,
    );
  }
}

async function findAnnouncementChannel(env: Env, guildId: string, fallbackChannelId: string): Promise<string> {
  const channels = (await discordApi<GuildChannel[]>(env, 'GET', `/guilds/${guildId}/channels`)) ?? [];
  const wanted = ['announcements', 'giveaways'];
  for (const name of wanted) {
    const found = channels.find(
      (channel) => channel.type === 0 && normalizeChannelName(channel.name).endsWith(name),
    );
    if (found) return found.id;
  }
  return fallbackChannelId;
}

async function handleGiveawayStartCommand(
  env: Env,
  interaction: DiscordInteraction,
): Promise<Response> {
  if (!isStaff(env, interaction)) return ephemeral('Only staff can start giveaways.');
  const guildId = interaction.guild_id ?? '';
  if (!isDiscordId(guildId)) return ephemeral('Use `/giveaway` inside the Discord server.');
  if (!env.DISCORD_BOT_TOKEN) return ephemeral('Discord bot token is not configured on the site.');

  const prize = optionValue(interaction, 'prize').trim();
  const title = optionValue(interaction, 'title').trim() || prize;
  const description = optionValue(interaction, 'description').trim();
  const winnersRaw = Number(optionValue(interaction, 'winners') || 1);
  const hoursRaw = Number(optionValue(interaction, 'hours') || 24);
  if (prize.length < 3 || prize.length > 100) return ephemeral('Keep the prize between 3 and 100 characters.');
  if (title.length > 100) return ephemeral('Keep the title under 100 characters.');
  if (description.length > 400) return ephemeral('Keep the description under 400 characters.');
  if (!Number.isInteger(winnersRaw) || winnersRaw < 1 || winnersRaw > 10) {
    return ephemeral('Winners must be a whole number from 1 to 10.');
  }
  if (!Number.isInteger(hoursRaw) || hoursRaw < 1 || hoursRaw > 720) {
    return ephemeral('Hours must be a whole number from 1 to 720 (30 days).');
  }

  const user = interactionUser(interaction);
  const fallbackChannelId = interaction.channel_id ?? '';
  if (!fallbackChannelId) return ephemeral('Run `/giveaway` in a text channel.');

  let giveawayId = 0;
  try {
    const channelId = await findAnnouncementChannel(env, guildId, fallbackChannelId);
    const endsAt = new Date(Date.now() + hoursRaw * 60 * 60 * 1000).toISOString();
    const giveaway = await createGiveaway(env.DB, {
      guildId,
      channelId,
      title,
      prize,
      description,
      winnersCount: winnersRaw,
      endsAt,
      createdBy: `@${user.username}`,
    });
    giveawayId = giveaway.id;
    const posted = await postGiveawayMessage(env, giveaway);
    return ephemeral(
      `🎉 Giveaway **#${giveaway.id}** is live in <#${posted.channelId}>.\n` +
        `Prize: **${prize}** · Winners: **${winnersRaw}** · Ends <t:${Math.floor(Date.parse(endsAt) / 1000)}:R>.\n` +
        'The bot picks winners automatically when it ends.',
    );
  } catch (error) {
    if (giveawayId > 0) {
      await env.DB.prepare("UPDATE giveaways SET status = 'canceled', ended_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), giveawayId)
        .run()
        .catch(() => undefined);
    }
    return ephemeral(
      `Could not start the giveaway: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`,
    );
  }
}

async function handleGiveawayEndCommand(
  env: Env,
  interaction: DiscordInteraction,
): Promise<Response> {
  if (!isStaff(env, interaction)) return ephemeral('Only staff can manage giveaways.');
  const giveawayId = normalizeGiveawayId(optionValue(interaction, 'id'));
  if (!giveawayId) return ephemeral('Give a valid giveaway ID, like `1`.');
  const action = (optionValue(interaction, 'action') || 'end').toLowerCase();
  if (!['end', 'reroll', 'cancel'].includes(action)) return ephemeral('Choose End, Reroll, or Cancel.');
  const giveaway = await getGiveawayById(env.DB, giveawayId);
  if (!giveaway) return ephemeral(`Giveaway #${giveawayId} was not found.`);

  try {
    if (action === 'cancel') {
      const result = await cancelGiveaway(env, giveaway);
      return ephemeral(
        `Canceled giveaway **#${result.giveaway.id}** · ${result.giveaway.title}.` +
          (result.warning ? `\n${result.warning}` : ''),
      );
    }
    const result = await endGiveaway(env, giveaway, { reroll: action === 'reroll' });
    const winnerLine =
      result.winners.length > 0
        ? result.winners.map((winner) => `<@${winner.discord_user_id}>`).join(', ')
        : 'No entries, so no winners were picked.';
    return ephemeral(
      `${action === 'reroll' ? 'Re-rolled' : 'Ended'} giveaway **#${result.giveaway.id}** · ${result.giveaway.title}.\n` +
        `Winners: ${winnerLine}` +
        (result.warning ? `\n${result.warning}` : ''),
    );
  } catch (error) {
    return ephemeral(
      `Could not ${action} the giveaway: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`,
    );
  }
}

async function handleGiveawayButton(
  env: Env,
  interaction: DiscordInteraction,
  customId: string,
): Promise<Response> {
  const match = /^giveaway:enter:(\d+)$/.exec(customId);
  if (!match) return ephemeral('This giveaway button is no longer active.');
  const guildId = interaction.guild_id ?? '';
  const user = interactionUser(interaction);
  if (!isDiscordId(guildId) || !user.id) return ephemeral('Use this button inside the Discord server.');

  const giveaway = await getGiveawayById(env.DB, Number(match[1]));
  if (!giveaway || giveaway.status !== 'active') {
    return ephemeral('This giveaway has ended.');
  }
  if (Date.parse(giveaway.ends_at) <= Date.now()) {
    try {
      await endGiveaway(env, giveaway);
    } catch {
      // The automatic draw will try again.
    }
    return ephemeral('This giveaway has ended. The winners are shown on the giveaway post.');
  }

  try {
    const result = await enterGiveaway(env.DB, giveaway.id, user.id, user.username);
    if (!result.alreadyEntered) await refreshGiveawayMessage(env, giveaway);
    return ephemeral(
      result.alreadyEntered
        ? `You are already entered in **${giveaway.title}** with **${result.entries}** total entries. Good luck!`
        : `🎉 You are in! **${giveaway.title}** now has **${result.entries}** entr${
            result.entries === 1 ? 'y' : 'ies'
          }. Winners are picked automatically when it ends.`,
    );
  } catch (error) {
    return ephemeral(
      `Could not enter the giveaway: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`,
    );
  }
}

async function handleButton(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
): Promise<Response> {
  const customId = interaction.data?.custom_id ?? '';
  if (customId === 'verify:start') {
    return respondVerification(env, interaction, origin);
  }
  if (customId.startsWith('roleping:')) {
    return handleRolePingButton(env, interaction, customId);
  }
  if (customId.startsWith('giveaway:enter:')) {
    return handleGiveawayButton(env, interaction, customId);
  }
  if (customId.startsWith('faq:')) {
    return ephemeral(faqAnswer(customId.slice('faq:'.length)));
  }
  if (customId === 'support:open') {
    return handleSupportPanelButton(interaction);
  }
  if (customId.startsWith('license:')) {
    return handleLicenseButton(env, interaction, customId, origin);
  }
  const match = /^ticket:(claim|close):((?:ET|VT)-[A-Z0-9]{8})$/.exec(customId);
  if (!match) return ephemeral('This button is not recognized.');

  if (!isStaff(env, interaction)) {
    return ephemeral('Only support staff can manage tickets.');
  }
  const action = match[1];
  const ticketRef = match[2];
  const ticket = await getTicketByRef(env.DB, ticketRef);
  if (!ticket) return ephemeral('That ticket no longer exists.');

  const user = interactionUser(interaction);

  if (action === 'claim') {
    if (ticket.status === 'closed') return ephemeral('That ticket is already closed.');
    if (ticket.assigned_to && ticket.assigned_to !== user.username) {
      return ephemeral(`That ticket is already claimed by @${ticket.assigned_to}.`);
    }
    if (ticket.assigned_to === user.username) {
      return ephemeral('You already claimed this ticket.');
    }
    await updateTicket(env.DB, ticket.id, {
      status: ticket.status === 'open' ? 'in_progress' : ticket.status,
      assignedTo: user.username,
    });
    await addTicketMessage(env.DB, ticket.id, 'system', `@${user.username}`, 'Claimed this ticket.');
  } else {
    if (ticket.status === 'closed') return ephemeral('That ticket is already closed.');
    await updateTicket(env.DB, ticket.id, { status: 'closed' });
    await addTicketMessage(env.DB, ticket.id, 'system', `@${user.username}`, 'Closed this ticket.');
  }

  const updated = await getTicketByRef(env.DB, ticket.ticket_ref);
  if (!updated) return ephemeral('That ticket no longer exists.');
  const payload = await buildTicketMessage(env, updated, origin);
  if (action === 'close' && updated.thread_id) {
    try {
      await discordApi(env, 'PATCH', `/channels/${updated.thread_id}`, { locked: true, archived: true });
    } catch (error) {
      console.error('Ticket thread archive failed:', error instanceof Error ? error.message : 'unknown error');
    }
  }
  if (action === 'claim' && updated.thread_id) {
    try {
      await discordApi(env, 'POST', `/channels/${updated.thread_id}/messages`, {
        content: `<@${user.id}> claimed this ticket.`,
        allowed_mentions: { parse: [] },
      });
    } catch {
      // The claim already saved; the thread note is optional.
    }
  }
  return jsonResponse({ type: InteractionResponseType.UPDATE_MESSAGE, data: payload });
}

async function handleCommand(
  env: Env,
  interaction: DiscordInteraction,
  origin: string,
  background?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const name = interaction.data?.name ?? '';
  switch (name) {
    case 'link':
      return handleLink(env, interaction);
    case 'orders':
      return handleOrders(env, interaction);
    case 'license':
      return handleLicenseCommand(env, interaction);
    case 'prices':
      return handlePricesCommand(env, interaction, origin);
    case 'faq':
      return handleFaqCommand(env, interaction);
    case 'referral':
      return handleReferralCommand(env, interaction, origin);
    case 'support':
      return handleSupport(env, interaction, origin, background);
    case 'verify':
      return respondVerification(env, interaction, origin);
    case 'lockdown':
      return handleLockdownCommand(env, interaction);
    case 'ticket':
      return handleStaffTicketCommand(env, interaction, origin, background);
    case 'update':
      return handleGameUpdate(env, interaction, background);
    case 'status':
      return handleStatusCommand(env, interaction);
    case 'product':
      return handleProductPanelCommand(env, interaction, origin);
    case 'giveaway':
      return handleGiveawayStartCommand(env, interaction);
    case 'giveaway-end':
      return handleGiveawayEndCommand(env, interaction);
    case 'store': {
      const base = appBase(env, origin);
      return ephemeral(`Extended store: ${base}\nPick a 1-day key, 3 days, 1 week, 2 weeks, monthly, or lifetime. Roblox is one-time.`, [
        {
          type: MessageComponentTypes.ACTION_ROW,
          components: [
            {
              type: MessageComponentTypes.BUTTON,
              style: ButtonStyleTypes.LINK,
              label: 'Open Extended store',
              url: base,
            },
          ],
        },
      ]);
    }
    case 'help':
      return ephemeral(
        '**Extended bot commands**\n' +
          '`/link code:<code>` — link a purchase to your Discord account\n' +
          '`/orders` — show your linked licenses\n' +
          '`/license` — view license status, reset your device lock, or resend your key by DM\n' +
          '`/prices` — show current plans and prices with buy buttons\n' +
          '`/faq topic:<payment|delivery|loader|verify|status|refund>` — quick answers to common questions\n' +
          '`/referral` — get your referral code and share link (friend gets 10% off, you get a $5 coupon)\n' +
          '`/support subject:<text> message:<text> [order:<ref>]` — open a support ticket\n' +
          '`/verify` — get your private verification link\n' +
          '`/update game:<Fortnite|Rust|Minecraft|Roblox> title:<text> details:<text> [link:<url>]` — staff: post an update in `#game-updates`, ping that game role and mark that game Use at Risk\n' +
          '`/status game:<game> status:<Undetectable|Use at Risk|Detected> [note:<text>]` — staff: optional manual override on the automatic `#status` board. Manual staff cards stay until staff change them (red Detected is manual only).\n' +
          'Status board: it updates itself. Games are green by default. A new update marks that game orange for 24 hours, then it returns to green.\n' +
          '`/product game:<Fortnite|Rust|Minecraft|Roblox|All>` — staff: delete the old store message and post the new product panel with current prices, keys, and features\n' +
          '`/giveaway prize:<text> [title:<text>] [description:<text>] [winners:<1-10>] [hours:<1-720>]` — staff: start a giveaway with an Enter button\n' +
          '`/giveaway-end id:<id> action:<End|Reroll|Cancel>` — staff: end, re-roll, or cancel a giveaway\n' +
          '`/store` — get the store link\n\n' +
          'Game pings: use the buttons in `#game-pings` to add or remove a game update role.\n' +
          'Support staff: use the Claim and Close buttons on a ticket, or `/ticket` to change its status.\n' +
          'Server owner: `/lockdown action:<on|off|status>` — freeze or restore dangerous role permissions.',
      );
    default:
      return ephemeral('Unknown command. Run `/help` to see what this bot can do.');
  }
}

export async function handleDiscordInteraction(
  request: Request,
  env: Env,
  background?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const signature = request.headers.get('x-signature-ed25519') ?? '';
  const timestamp = request.headers.get('x-signature-timestamp') ?? '';
  const rawBody = await request.text();
  if (!env.DISCORD_PUBLIC_KEY || !signature || !timestamp) {
    return new Response('Invalid request signature', { status: 401 });
  }
  const valid = await verifyKey(rawBody, signature, timestamp, env.DISCORD_PUBLIC_KEY).catch(() => false);
  if (!valid) return new Response('Invalid request signature', { status: 401 });

  let interaction: DiscordInteraction;
  try {
    interaction = JSON.parse(rawBody) as DiscordInteraction;
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  if (interaction.type === InteractionType.PING) {
    return jsonResponse({ type: InteractionResponseType.PONG });
  }

  const origin = new URL(request.url).origin;
  try {
    if (interaction.type === InteractionType.APPLICATION_COMMAND) {
      return await handleCommand(env, interaction, origin, background);
    }
    if (interaction.type === InteractionType.MESSAGE_COMPONENT) {
      return await handleButton(env, interaction, origin);
    }
    if (interaction.type === 5) {
      return await handleModalSubmit(env, interaction, origin);
    }
    return ephemeral('This interaction type is not supported.');
  } catch (error) {
    console.error('Discord interaction failed:', error instanceof Error ? error.message : 'unknown error');
    return ephemeral('Something went wrong on our side. Please try again in a moment.');
  }
}
