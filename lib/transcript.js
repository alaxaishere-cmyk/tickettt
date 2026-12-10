/* Lightweight HTML transcript builder — no external deps, dark premium theme. */

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const DISCORD_EPOCH = 1420070400000n;
function tsToIso(id) {
  try {
    const ms = (BigInt(id) >> 22n) + DISCORD_EPOCH;
    return new Date(Number(ms));
  } catch {
    return new Date();
  }
}

function avatarUrl(author) {
  if (author?.avatar) {
    return `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.png?size=64`;
  }
  const idx = author?.username ? (BigInt(author.id) >> 22n) % 6n : 0n;
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

function attachmentList(msg) {
  if (!msg.attachments?.length) return '';
  return `<div class="atts">${msg.attachments
    .map(
      (a) =>
        `<a class="att" href="${esc(a.url)}" target="_blank" rel="noopener">📎 ${esc(a.filename)}${
          a.size ? ` <span>(${(a.size / 1024).toFixed(1)} KB)</span>` : ''
        }</a>`
    )
    .join('')}</div>`;
}

function embedList(msg) {
  if (!msg.embeds?.length) return '';
  return msg.embeds
    .map((e) => {
      const color = e.color ? e.color.toString(16).padStart(6, '0') : '5865f2';
      const fields = (e.fields || [])
        .map((f) => `<div class="ef"><div class="efn">${esc(f.name)}</div><div class="efv">${esc(f.value)}</div></div>`)
        .join('');
      return `<div class="embed" style="border-left-color:#${color}">
        ${e.author?.name ? `<div class="ea">${esc(e.author.name)}</div>` : ''}
        ${e.title ? `<div class="et">${esc(e.title)}</div>` : ''}
        ${e.description ? `<div class="ed">${esc(e.description)}</div>` : ''}
        ${fields}
        ${e.footer?.text ? `<div class="efoot">${esc(e.footer.text)}</div>` : ''}
      </div>`;
    })
    .join('');
}

function messageBlock(msg) {
  const when = tsToIso(msg.id);
  const time = when.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
  const edited = msg.edited_timestamp ? ' <span class="edited">(edited)</span>' : '';
  const bot = msg.author?.bot ? '<span class="bot">BOT</span>' : '';
  const sys = msg.type === 6
    ? `<div class="sys">⤴️ <b>${esc(msg.author?.username || 'Someone')}</b> pinned a message.</div>`
    : '';
  return `<div class="msg">
    ${sys}
    <img class="av" src="${esc(avatarUrl(msg.author))}" alt="" loading="lazy"/>
    <div class="body">
      <div class="head"><span class="name">${esc(msg.author?.username || 'Unknown')}</span>${bot}
        <span class="time">${esc(time)}</span></div>
      ${msg.content ? `<div class="content">${esc(msg.content).replace(/\n/g, '<br/>')}</div>` : ''}
      ${embedList(msg)}
      ${attachmentList(msg)}
      ${edited}
    </div>
  </div>`;
}

export function buildTranscript({ channel, guildName, messages, opener, ticketType }) {
  const rows = [...messages].reverse().map(messageBlock).join('\n');
  const opened = messages.length ? tsToIso(messages[messages.length - 1].id) : new Date();
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Transcript — ${esc(channel.name)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin:0; background:#0b0d12; color:#dcddde;
    font-family:'gg sans','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
  .top { position:sticky; top:0; z-index:5; background:linear-gradient(135deg,#1b1f2a,#12141c);
    border-bottom:1px solid #2b2f3d; padding:18px 24px; }
  .top h1 { margin:0 0 4px; font-size:18px; color:#fff; letter-spacing:.3px; }
  .top .sub { font-size:12.5px; color:#8e9297; }
  .badge { display:inline-block; background:#5865f2; color:#fff; font-size:11px; font-weight:700;
    padding:2px 8px; border-radius:99px; margin-right:8px; vertical-align:middle; }
  .wrap { max-width:900px; margin:0 auto; padding:20px 16px 60px; }
  .msg { display:flex; gap:12px; padding:8px 10px; border-radius:8px; }
  .msg:hover { background:#14161d; }
  .av { width:40px; height:40px; border-radius:50%; flex:none; background:#2b2f3d; }
  .body { min-width:0; flex:1; }
  .head { display:flex; align-items:baseline; gap:8px; flex-wrap:wrap; }
  .name { font-weight:600; color:#fff; font-size:15px; }
  .bot { background:#5865f2; color:#fff; font-size:10px; font-weight:700; padding:1px 5px; border-radius:4px; }
  .time { font-size:11.5px; color:#72767d; }
  .edited { font-size:11px; color:#72767d; }
  .content { font-size:14.5px; line-height:1.45; margin-top:2px; white-space:normal; word-wrap:break-word; }
  .embed { background:#1b1d26; border-left:4px solid #5865f2; border-radius:6px;
    padding:10px 14px; margin-top:8px; max-width:520px; }
  .ea { font-size:13px; color:#fff; font-weight:600; margin-bottom:4px; }
  .et { font-size:15px; font-weight:700; color:#fff; margin-bottom:4px; }
  .ed { font-size:14px; color:#c9ccd1; }
  .ef { margin-top:6px; } .efn { font-size:13px; font-weight:700; color:#fff; }
  .efv { font-size:13.5px; color:#c9ccd1; }
  .efoot { font-size:11.5px; color:#8e9297; margin-top:8px; }
  .atts { margin-top:6px; display:flex; flex-direction:column; gap:4px; }
  .att { font-size:13px; color:#00a8fc; text-decoration:none; }
  .att span { color:#72767d; }
  .sys { font-size:13px; color:#8e9297; margin-bottom:4px; }
  .empty { text-align:center; color:#72767d; padding:60px 0; }
  footer { text-align:center; font-size:12px; color:#4e5058; padding:24px; }
</style></head><body>
<div class="top">
  <h1><span class="badge">TICKET</span>#${esc(channel.name)}</h1>
  <div class="sub">
    ${esc(guildName || 'Discord server')} &nbsp;•&nbsp; Type: <b>${esc(ticketType || 'General')}</b>
    &nbsp;•&nbsp; Opened by <b>${esc(opener || 'unknown')}</b> &nbsp;•&nbsp;
    ${messages.length} message${messages.length === 1 ? '' : 's'} &nbsp;•&nbsp;
    ${esc(opened.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}
  </div>
</div>
<div class="wrap">
${rows || '<div class="empty">No messages were sent in this ticket.</div>'}
</div>
<footer>Generated by TicketTT • ${new Date().toISOString().slice(0, 10)}</footer>
</body></html>`;
}

/** Fetch up to `max` recent messages from a channel (newest first). */
export async function fetchMessages(api, channelId, max = 300) {
  const all = [];
  let before;
  while (all.length < max) {
    const qs = new URLSearchParams({ limit: '100' });
    if (before) qs.set('before', before);
    const batch = await api(`/channels/${channelId}/messages?${qs}`);
    if (!batch?.length) break;
    all.push(...batch);
    if (batch.length < 100) break;
    before = batch[batch.length - 1].id;
  }
  return all.slice(0, max);
}
