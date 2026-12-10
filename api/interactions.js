import {
  verifyKey,
  getRawBody,
  api,
  followup,
  deleteOriginal,
  InteractionType,
  ResponseType,
  ComponentType,
  ButtonStyle,
  Colors,
  FLAGS,
  TICKET_ALLOW,
  VIEW_CHANNEL,
} from '../lib/discord.js';
import { buildTranscript, fetchMessages } from '../lib/transcript.js';
import { PANEL_IMAGE_BASE64 } from '../lib/panelAsset.js';

const DEFAULT_TYPES = [
  { label: 'General Support', emoji: '🎫' },
  { label: 'Technical Issue', emoji: '🛠️' },
  { label: 'Billing & Payments', emoji: '💳' },
  { label: 'Report a User', emoji: '🛡️' },
  { label: 'Other', emoji: '📋' },
];

const rand = () => Math.random().toString(36).slice(2, 6);
const slugify = (s) =>
  String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ticket';

/* ---------------- topic helpers: tt|creator|cat|staff|log|type ---------------- */

function parseTopic(topic) {
  if (!topic || !topic.startsWith('tt|')) return null;
  const [, creator, cat, staff, log, ...rest] = topic.split('|');
  return { creator, cat, staff, log: log && log !== 'none' ? log : '', type: rest.join('|') || 'General' };
}

/* ---------------- embed builders ---------------- */

function welcomeEmbed({ creator, type, ticketId }) {
  return {
    title: '🎫 Your Ticket Has Been Created',
    color: Colors.BRAND,
    description:
      `Hey <@${creator}>, a staff member will be with you shortly.\n\n` +
      '**How it works**\n' +
      '• Describe your issue clearly and politely\n' +
      '• A staff member will **claim** the ticket\n' +
      '• Hit **Close** once everything is resolved — you\'ll get the transcript',
    fields: [
      { name: '📂 Type', value: type, inline: true },
      { name: '🆔 Ticket ID', value: `\`${ticketId}\``, inline: true },
      { name: '📌 Status', value: '🟢 Open', inline: true },
    ],
    footer: { text: 'TicketTT • Premium ticket system' },
    timestamp: new Date().toISOString(),
  };
}

function ticketComponents(state = {}) {
  return [
    {
      type: ComponentType.ACTION_ROW,
      components: [
        { type: ComponentType.BUTTON, style: ButtonStyle.DANGER, emoji: '🔒', label: 'Close Ticket', custom_id: 'ticket:close' },
        state.claimedBy
          ? { type: ComponentType.BUTTON, style: ButtonStyle.SECONDARY, emoji: '✅', label: 'Claimed', custom_id: 'ticket:claim', disabled: true }
          : { type: ComponentType.BUTTON, style: ButtonStyle.SUCCESS, emoji: '🤝', label: 'Claim', custom_id: 'ticket:claim' },
        { type: ComponentType.BUTTON, style: ButtonStyle.PRIMARY, emoji: '➕', label: 'Add User', custom_id: 'ticket:add' },
      ],
    },
  ];
}

function panelEmbed(typeCount) {
  return {
    title: '🎫 Open a Support Ticket',
    color: Colors.BRAND,
    description:
      'Need a hand? Pick a category below and our team will jump right in.\n\n' +
      '✨ *Premium support — tickets are private, claimed, logged & transcribed.*',
    image: { url: 'attachment://panel.jpg' },
    fields: [
      { name: '⚡ Average response', value: 'A few minutes', inline: true },
      { name: '📂 Categories', value: String(typeCount), inline: true },
      { name: '🔒 Privacy', value: 'Only you & staff', inline: true },
    ],
    footer: { text: 'TicketTT • Secured by Vercel serverless' },
    timestamp: new Date().toISOString(),
  };
}

/* ---------------- close flow ---------------- */

async function closeTicket(ctx, { guildId, channelId, reason }) {
  const channel = await api(`/channels/${channelId}`);
  const meta = parseTopic(channel.topic);
  if (!meta) throw new Error('This channel is not a TicketTT ticket.');

  const [messages, guild] = await Promise.all([
    fetchMessages(api, channelId, 300),
    api(`/guilds/${guildId}`).catch(() => null),
  ]);

  const html = buildTranscript({
    channel,
    guildName: guild?.name,
    messages,
    opener: meta.creator ? `<@${meta.creator}>` : 'unknown',
    ticketType: meta.type,
  });
  const file = {
    name: `transcript-${slugify(channel.name)}-${Date.now()}.html`,
    data: Buffer.from(html, 'utf8'),
    contentType: 'text/html',
  };
  const header = `📄 **Transcript** — \`#${channel.name}\` (${messages.length} messages)${reason ? `\n**Reason:** ${reason}` : ''}`;

  // 1) configured log channel, 2) fallback: DM the opener, 3) keep channel + transcript inside
  let delivered = false;
  if (meta.log) {
    try {
      await api(`/channels/${meta.log}/messages`, { body: { content: header }, files: [file] });
      delivered = true;
    } catch { /* fall through */ }
  }
  if (!delivered && meta.creator) {
    try {
      const dm = await api('/users/@me/channels', { method: 'POST', body: { recipient_id: meta.creator } });
      await api(`/channels/${dm.id}/messages`, { body: { content: header }, files: [file] });
      delivered = true;
    } catch { /* DMs closed */ }
  }

  if (!delivered) {
    await api(`/channels/${channelId}/messages`, {
      body: { content: `${header}\n⚠️ Log channel/DM unavailable — transcript kept here.` },
      files: [file],
    });
    await ctx.followup({ content: '⚠️ Could not deliver the transcript anywhere safe, so the ticket was **kept open**.', flags: FLAGS.EPHEMERAL });
    return;
  }

  await ctx.followup({
    content: `🔒 **Ticket closed**${reason ? `\n**Reason:** ${reason}` : ''}\nTranscript delivered — this channel will be deleted in a moment.`,
  });
  await new Promise((r) => setTimeout(r, 1200));
  await api(`/channels/${channelId}`, { method: 'DELETE' }).catch(() => {});
}

/* ---------------- handlers ---------------- */

async function handlePanel(payload, ctx) {
  const opts = Object.fromEntries((payload.data.options || []).map((o) => [o.name, o.value]));
  const cat = opts.category;
  const staff = opts.staff_role;
  const log = opts.log_channel || 'none';

  const types = (opts.types ? opts.types.split(',') : [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 25)
    .map((label) => ({ label: label.slice(0, 100), emoji: '🎫' }));
  const list = types.length ? types : DEFAULT_TYPES;

  const panel = {
    embeds: [panelEmbed(list.length)],
    components: [
      {
        type: ComponentType.ACTION_ROW,
        components: [
          {
            type: ComponentType.SELECT_MENU,
            custom_id: `ticket:panel:${cat}:${staff}:${log}`,
            placeholder: '📂 Select a ticket type…',
            min_values: 1,
            max_values: 1,
            options: list.map((t) => ({
              label: t.label,
              value: t.label,
              emoji: { name: t.emoji },
              description: `Open a “${t.label}” ticket`.slice(0, 100),
            })),
          },
        ],
      },
    ],
  };

  const image = {
    name: 'panel.jpg',
    data: Buffer.from(PANEL_IMAGE_BASE64, 'base64'),
    contentType: 'image/jpeg',
  };

  // Defer first (instant), then publish the panel with its banner, then drop the "thinking" message.
  await ctx.respond(ResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, {});
  await followup(payload.application_id, payload.token, panel, [image]);
  await deleteOriginal(payload.application_id, payload.token);
}

async function handleCloseCommand(payload, ctx) {
  const opts = Object.fromEntries((payload.data.options || []).map((o) => [o.name, o.value]));
  if (!payload.guild_id) {
    return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
      content: '❌ This command only works inside a ticket channel.', flags: FLAGS.EPHEMERAL,
    });
  }
  const meta = parseTopic((await api(`/channels/${payload.channel_id}`)).topic);
  if (!meta) {
    return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
      content: '❌ This channel is not a TicketTT ticket.', flags: FLAGS.EPHEMERAL,
    });
  }
  await ctx.respond(ResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, {});
  await closeTicket(ctx, { guildId: payload.guild_id, channelId: payload.channel_id, reason: opts.reason });
}

async function handleSelect(payload, ctx) {
  const [, , cat, staff, log] = payload.data.custom_id.split(':');
  const typeLabel = payload.data.values?.[0] || 'General';
  const guildId = payload.guild_id;
  const userId = payload.member.user.id;

  // Ack instantly so Discord never times out while the channel is created.
  await ctx.respond(ResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, { flags: FLAGS.EPHEMERAL });

  const name = `ticket-${slugify(typeLabel)}-${rand()}`.slice(0, 100);
  const topic = ['tt', userId, cat, staff, log || 'none', typeLabel.replace(/\|/g, '/')].join('|');

  const overwrites = [{ id: guildId, type: 0, deny: VIEW_CHANNEL }];
  if (staff === guildId) {
    overwrites[0] = { id: guildId, type: 0, allow: TICKET_ALLOW, deny: 0 };
  } else {
    overwrites.push({ id: staff, type: 1, allow: TICKET_ALLOW });
  }
  overwrites.push({ id: userId, type: 1, allow: TICKET_ALLOW });

  const channel = await api(`/guilds/${guildId}/channels`, {
    method: 'POST',
    body: { name, type: 0, parent_id: cat, topic, permission_overwrites: overwrites },
  });

  await ctx.followup({
    content: `✅ Ticket created: <#${channel.id}> — jump in and describe your issue!`,
    components: [
      {
        type: ComponentType.ACTION_ROW,
        components: [
          {
            type: ComponentType.BUTTON,
            style: ButtonStyle.LINK,
            label: 'Open Ticket',
            url: `https://discord.com/channels/${guildId}/${channel.id}`,
          },
        ],
      },
    ],
    flags: FLAGS.EPHEMERAL,
  });

  await api(`/channels/${channel.id}/messages`, {
    body: {
      content: `<@${userId}>`,
      embeds: [welcomeEmbed({ creator: userId, type: typeLabel, ticketId: name.split('-').pop() })],
      components: ticketComponents(),
    },
  }).catch(() => {});
}

async function handleButton(payload, ctx) {
  const id = payload.data.custom_id;

  if (id === 'ticket:close') {
    return ctx.respond(ResponseType.MODAL, {
      custom_id: 'ticket:close',
      title: '🔒 Close Ticket',
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.INPUT_TEXT,
              custom_id: 'reason',
              label: 'Reason for closing (optional)',
              style: 2,
              required: false,
              max_length: 500,
              placeholder: 'e.g. Issue resolved, user was helped…',
            },
          ],
        },
      ],
    });
  }

  if (id === 'ticket:claim') {
    const embed = JSON.parse(JSON.stringify(payload.message?.embeds?.[0] || { title: '🎫 Ticket', fields: [] }));
    embed.color = Colors.GOLD;
    const status = (embed.fields || []).find((f) => f.name === '📌 Status');
    if (status) status.value = `🟡 Claimed by <@${payload.member.user.id}>`;
    else (embed.fields ||= []).push({ name: '📌 Status', value: `🟡 Claimed by <@${payload.member.user.id}>`, inline: true });
    embed.footer = { text: `Claimed by ${payload.member.user.username} • TicketTT` };

    return ctx.respond(ResponseType.UPDATE_MESSAGE, {
      embeds: [embed],
      components: ticketComponents({ claimedBy: payload.member.user.id }),
    });
  }

  if (id === 'ticket:add') {
    return ctx.respond(ResponseType.MODAL, {
      custom_id: 'ticket:add',
      title: '➕ Add User to Ticket',
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.INPUT_TEXT,
              custom_id: 'userid',
              label: 'User ID',
              style: 1,
              required: true,
              max_length: 20,
              placeholder: 'Right-click the user → Copy User ID',
            },
          ],
        },
      ],
    });
  }

  return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
    content: 'Unknown action.', flags: FLAGS.EPHEMERAL,
  });
}

async function handleModal(payload, ctx) {
  const id = payload.data.custom_id;
  const values = Object.fromEntries(
    (payload.data.components || []).flatMap((row) => row.components || []).map((c) => [c.custom_id, c.value])
  );

  if (id === 'ticket:close') {
    await ctx.respond(ResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, {});
    await closeTicket(ctx, {
      guildId: payload.guild_id,
      channelId: payload.channel_id,
      reason: values.reason || '',
    });
    return;
  }

  if (id === 'ticket:add') {
    const uid = (values.userid || '').trim();
    if (!/^\d{17,20}$/.test(uid)) {
      return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
        content: "❌ That doesn't look like a valid User ID. Right-click a user → *Copy User ID*.",
        flags: FLAGS.EPHEMERAL,
      });
    }
    try {
      await api(`/channels/${payload.channel_id}/permissions/${uid}`, {
        method: 'PUT',
        body: { type: 1, allow: TICKET_ALLOW, deny: '0' },
      });
    } catch (e) {
      return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
        content: `❌ Failed to add that user: \`${String(e.message).slice(0, 100)}\``,
        flags: FLAGS.EPHEMERAL,
      });
    }
    return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
      content: `✅ <@${uid}> has been added to this ticket.`,
      flags: FLAGS.EPHEMERAL,
    });
  }

  return ctx.respond(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, {
    content: 'Unknown action.', flags: FLAGS.EPHEMERAL,
  });
}

async function run(payload, ctx) {
  const { type, data } = payload;

  if (type === InteractionType.PING) return { type: ResponseType.PONG };

  if (type === InteractionType.APPLICATION_COMMAND) {
    if (data.name === 'panel') return handlePanel(payload, ctx);
    if (data.name === 'close') return handleCloseCommand(payload, ctx);
  }
  if (type === InteractionType.MESSAGE_COMPONENT) {
    if (data.custom_id?.startsWith('ticket:panel:')) return handleSelect(payload, ctx);
    if (data.custom_id?.startsWith('ticket:')) return handleButton(payload, ctx);
  }
  if (type === InteractionType.MODAL_SUBMIT) {
    if (data.custom_id?.startsWith('ticket:')) return handleModal(payload, ctx);
  }
  return { type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'Unknown interaction.', flags: FLAGS.EPHEMERAL } };
}

/* ---------------- Vercel entry point ---------------- */

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      bot: 'TicketTT',
      runtime: 'vercel-serverless',
      public_key_set: !!process.env.DISCORD_PUBLIC_KEY,
      bot_token_set: !!process.env.DISCORD_BOT_TOKEN,
    });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });

  const raw = await getRawBody(req);
  const signature = req.headers['x-signature-ed25519'];
  const timestamp = req.headers['x-signature-timestamp'];
  const publicKey = process.env.DISCORD_PUBLIC_KEY;

  if (!publicKey || !signature || !timestamp || !verifyKey(raw, signature, timestamp, publicKey)) {
    return res.status(401).json({ error: 'invalid request signature' });
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: 'invalid json' });
  }

  // First `send()` reaches Discord instantly (Discord allows 3s); later replies use followups.
  let sent = false;
  const send = (type, data) => {
    if (sent) return;
    sent = true;
    const body = data === undefined ? { type } : { type, data };
    try { res.status(200).json(body); } catch { /* already sent */ }
  };

  const ctx = {
    respond: async (type, data) => send(type, data),
    followup: (body, files) => followup(payload.application_id, payload.token, body, files),
    get responded() { return sent; },
  };

  try {
    const result = await run(payload, ctx);
    if (!sent && result) send(result.type, result.data);
    if (!sent) send(ResponseType.PONG);
  } catch (err) {
    console.error('interaction error:', err);
    const msg = '⚠️ Something went wrong handling that interaction. Please try again.';
    if (!sent) {
      send(ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, { content: msg, flags: FLAGS.EPHEMERAL });
    } else {
      try { await ctx.followup({ content: msg, flags: FLAGS.EPHEMERAL }); } catch { /* ignore */ }
    }
  }
}
