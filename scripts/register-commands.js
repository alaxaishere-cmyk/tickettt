/**
 * Registers slash commands with Discord.
 *   node scripts/register-commands.js          → global commands (may take up to 1h to propagate)
 *   GUILD_ID=123 node scripts/register-commands.js  → instant guild (test) commands
 */
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) {
  console.error('❌ DISCORD_BOT_TOKEN missing. Run: DISCORD_BOT_TOKEN=... node scripts/register-commands.js');
  process.exit(1);
}

const API = 'https://discord.com/api/v10';

const commands = [
  {
    name: 'panel',
    description: '🎫 Post the premium ticket panel (admin only)',
    default_member_permissions: '0', // administrator
    options: [
      {
        type: 7, // CHANNEL
        name: 'category',
        description: 'Category where new tickets will be created',
        required: true,
        channel_types: [0], // guild text channels
      },
      {
        type: 8, // ROLE
        name: 'staff_role',
        description: 'Role that can see & manage tickets',
        required: true,
      },
      {
        type: 7, // CHANNEL
        name: 'log_channel',
        description: 'Where transcripts are posted when a ticket closes (optional — else DM)',
        required: false,
        channel_types: [0],
      },
      {
        type: 3, // STRING
        name: 'types',
        description: 'Custom ticket types, comma separated (e.g. "Support,Billing,Appeal")',
        required: false,
        max_length: 400,
      },
    ],
  },
  {
    name: 'close',
    description: '🔒 Close the current ticket and save a transcript',
    options: [
      {
        type: 3,
        name: 'reason',
        description: 'Reason for closing',
        required: false,
        max_length: 500,
      },
    ],
  },
];

async function main() {
  // Resolve application id from the bot token itself
  const me = await fetch(`${API}/oauth2/applications/@me`, {
    headers: { authorization: `Bot ${token}` },
  });
  if (!me.ok) {
    console.error(`❌ Failed to fetch application info (${me.status}): ${await me.text()}`);
    process.exit(1);
  }
  const { id: appId } = await me.json();

  const guildId = process.env.GUILD_ID;
  const url = guildId
    ? `${API}/applications/${appId}/guilds/${guildId}/commands`
    : `${API}/applications/${appId}/commands`;

  const res = await fetch(url, {
    method: 'PUT',
    headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
  });
  const body = await res.text();
  if (!res.ok) {
    console.error(`❌ Registration failed (${res.status}): ${body}`);
    process.exit(1);
  }
  console.log(`✅ ${commands.length} commands registered ${guildId ? `to guild ${guildId}` : 'GLOBALLY'} (app ${appId})`);
  console.log('   Commands:', commands.map((c) => `/${c.name}`).join(', '));
}

main().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
