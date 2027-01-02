#!/usr/bin/env node
/**
 * Registers the Extended slash commands with Discord.
 *
 * Required environment variables (put them in .dev.vars locally, or pass them inline):
 *   DISCORD_APPLICATION_ID, DISCORD_BOT_TOKEN
 * Optional:
 *   DISCORD_GUILD_ID  — register only in this server (updates appear instantly)
 *   DISCORD_API_BASE  — override https://discord.com/api/v10
 *
 * Usage: npm run discord:register
 */

const appId = process.env.DISCORD_APPLICATION_ID?.trim();
const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
const guildId = process.env.DISCORD_GUILD_ID?.trim();
const apiBase = (process.env.DISCORD_API_BASE?.trim() || 'https://discord.com/api/v10').replace(/\/+$/, '');

if (!appId || !botToken) {
  console.error('Missing DISCORD_APPLICATION_ID or DISCORD_BOT_TOKEN.');
  console.error('Add them to .dev.vars (or your environment) and run: npm run discord:register');
  process.exit(1);
}

const commands = [
  {
    name: 'link',
    description: 'Link an Extended purchase to your Discord account',
    options: [
      {
        type: 3,
        name: 'code',
        description: 'The link code shown on your order page (like ABCD-EFGH)',
        required: true,
        min_length: 4,
        max_length: 24,
      },
    ],
  },
  {
    name: 'orders',
    description: 'Show licenses linked to your Discord account',
  },
  {
    name: 'license',
    description: 'View license status, reset your device lock, or resend your key by DM',
  },
  {
    name: 'prices',
    description: 'Show current plans and prices with buy buttons',
  },
  {
    name: 'faq',
    description: 'Quick answers to common questions',
    options: [
      {
        type: 3,
        name: 'topic',
        description: 'Pick a topic (defaults to a quick support summary)',
        required: false,
        choices: [
          { name: 'Payment', value: 'payment' },
          { name: 'Delivery', value: 'delivery' },
          { name: 'Loader', value: 'loader' },
          { name: 'Verification', value: 'verify' },
          { name: 'Tool status', value: 'status' },
          { name: 'Refunds', value: 'refund' },
        ],
      },
    ],
  },
  {
    name: 'referral',
    description: 'Get your referral code and share link (verified members and buyers)',
  },
  {
    name: 'support',
    description: 'Open a support ticket with your purchases attached',
    options: [
      {
        type: 3,
        name: 'subject',
        description: 'Short summary of the issue',
        required: true,
        max_length: 120,
      },
      {
        type: 3,
        name: 'message',
        description: 'Describe what is happening',
        required: true,
        max_length: 2000,
      },
      {
        type: 3,
        name: 'order',
        description: 'Optional order reference (EX-XXXXXXXX) to attach',
        required: false,
        max_length: 16,
      },
    ],
  },
  {
    name: 'ticket',
    description: 'Staff: change a ticket status or add a note',
    options: [
      {
        type: 3,
        name: 'ticket_id',
        description: 'Ticket reference (ET-XXXXXXXX)',
        required: true,
        max_length: 16,
      },
      {
        type: 3,
        name: 'status',
        description: 'New status',
        required: true,
        choices: [
          { name: 'Open', value: 'open' },
          { name: 'In progress', value: 'in_progress' },
          { name: 'Closed', value: 'closed' },
        ],
      },
      {
        type: 3,
        name: 'note',
        description: 'Optional reply to send to the customer',
        required: false,
        max_length: 500,
      },
    ],
  },
  {
    name: 'verify',
    description: 'Get your private member verification link',
  },
  {
    name: 'lockdown',
    description: 'Server owner: freeze or restore dangerous role permissions',
    options: [
      {
        type: 3,
        name: 'action',
        description: 'Turn lockdown on or off, or check its status',
        required: true,
        choices: [
          { name: 'Check status', value: 'status' },
          { name: 'Lockdown on', value: 'on' },
          { name: 'Lockdown off', value: 'off' },
        ],
      },
    ],
  },
  {
    name: 'update',
    description: 'Staff: post an update, ping that game role and mark it Use at Risk',
    options: [
      {
        type: 3,
        name: 'game',
        description: 'Which game is this update for?',
        required: true,
        choices: [
          { name: 'Fortnite', value: 'fortnite' },
          { name: 'Rust', value: 'rust' },
          { name: 'Minecraft', value: 'minecraft' },
          { name: 'Roblox', value: 'roblox' },
        ],
      },
      {
        type: 3,
        name: 'title',
        description: 'Short update title',
        required: true,
        min_length: 3,
        max_length: 100,
      },
      {
        type: 3,
        name: 'details',
        description: 'What changed? Players will see this in the update post',
        required: true,
        min_length: 5,
        max_length: 1500,
      },
      {
        type: 3,
        name: 'link',
        description: 'Optional link to the patch notes',
        required: false,
        max_length: 300,
      },
    ],
  },
  {
    name: 'status',
    description: 'Staff: optional manual override on the automatic status board',
    options: [
      {
        type: 3,
        name: 'game',
        description: 'Which game or product?',
        required: true,
        choices: [
          { name: 'Fortnite', value: 'fortnite' },
          { name: 'Rust', value: 'rust' },
          { name: 'Minecraft', value: 'minecraft' },
          { name: 'Roblox', value: 'roblox' },
        ],
      },
      {
        type: 3,
        name: 'status',
        description: 'New status: Undetectable (green), Use at Risk (orange), Detected (red)',
        required: true,
        choices: [
          { name: 'Undetectable (green)', value: 'undetectable' },
          { name: 'Use at Risk (orange)', value: 'risk' },
          { name: 'Detected (red)', value: 'detected' },
        ],
      },
      {
        type: 3,
        name: 'note',
        description: 'Optional note shown on the status board',
        required: false,
        max_length: 200,
      },
    ],
  },
  {
    name: 'product',
    description: 'Staff: replace a store product message with fresh prices and features',
    options: [
      {
        type: 3,
        name: 'game',
        description: 'Which product channel should get the new message?',
        required: true,
        choices: [
          { name: 'Fortnite', value: 'fortnite' },
          { name: 'Rust', value: 'rust' },
          { name: 'Minecraft', value: 'minecraft' },
          { name: 'Roblox', value: 'roblox' },
          { name: 'All products', value: 'all' },
        ],
      },
    ],
  },
  {
    name: 'giveaway',
    description: 'Staff: start a giveaway with an Enter button',
    options: [
      {
        type: 3,
        name: 'prize',
        description: 'What can members win?',
        required: true,
        min_length: 3,
        max_length: 100,
      },
      {
        type: 3,
        name: 'title',
        description: 'Short giveaway title (defaults to the prize)',
        required: false,
        max_length: 100,
      },
      {
        type: 3,
        name: 'description',
        description: 'Optional extra details shown on the giveaway post',
        required: false,
        max_length: 400,
      },
      {
        type: 4,
        name: 'winners',
        description: 'How many winners? (1-10, default 1)',
        required: false,
        min_value: 1,
        max_value: 10,
      },
      {
        type: 4,
        name: 'hours',
        description: 'How long should it run in hours? (1-720, default 24)',
        required: false,
        min_value: 1,
        max_value: 720,
      },
    ],
  },
  {
    name: 'giveaway-end',
    description: 'Staff: end, re-roll, or cancel a giveaway',
    options: [
      {
        type: 4,
        name: 'id',
        description: 'Giveaway number shown at the bottom of the giveaway post',
        required: true,
        min_value: 1,
      },
      {
        type: 3,
        name: 'action',
        description: 'What should happen to the giveaway?',
        required: true,
        choices: [
          { name: 'End and pick winners now', value: 'end' },
          { name: 'Re-roll winners', value: 'reroll' },
          { name: 'Cancel giveaway', value: 'cancel' },
        ],
      },
    ],
  },
  {
    name: 'store',
    description: 'Get the Extended store link',
  },
  {
    name: 'help',
    description: 'Show Extended bot commands',
  },
];

const url = guildId
  ? `${apiBase}/applications/${appId}/guilds/${guildId}/commands`
  : `${apiBase}/applications/${appId}/commands`;

const response = await fetch(url, {
  method: 'PUT',
  headers: {
    Authorization: `Bot ${botToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(commands),
});

const text = await response.text();
if (!response.ok) {
  console.error(`Discord rejected command registration (HTTP ${response.status}).`);
  console.error(text.slice(0, 600));
  process.exit(1);
}

let registered = [];
try {
  registered = JSON.parse(text);
} catch {
  // Discord normally returns the command list.
}

console.log(
  `Registered ${Array.isArray(registered) ? registered.length : commands.length} commands ${
    guildId ? `in guild ${guildId}` : 'globally'
  }.`,
);
