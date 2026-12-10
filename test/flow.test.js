/* Local end-to-end test of api/interactions.js with mocked Discord REST. */
import nacl from 'tweetnacl';
import assert from 'node:assert';

const kp = nacl.sign.keyPair();
const b64 = (u8) => Buffer.from(u8).toString('base64');
const PUBLIC_KEY = b64(kp.publicKey);
process.env.DISCORD_PUBLIC_KEY = PUBLIC_KEY;
process.env.DISCORD_BOT_TOKEN = 'test-token';

/* ---- mock Discord REST ---- */
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  calls.push({ url: u, method: opts.method || 'GET', body: opts.body });
  const ok = (json) => new Response(JSON.stringify(json ?? {}), { status: 200 });
  if (u.includes('/messages') && (!opts.method || opts.method === 'GET')) {
    return ok([
      { id: '123456789012345678', content: 'Hello, I need help', author: { id: '111', username: 'alice' }, embeds: [], attachments: [] },
      { id: '123456789012345679', content: 'Sure, what is it?', author: { id: '222', username: 'mod', bot: false }, embeds: [], attachments: [] },
    ]);
  }
  if (u.endsWith('/guilds/999')) return ok({ name: 'Test Guild' });
  if (u.includes('/guilds/999/channels') && opts.method === 'POST') {
    return ok({ id: '555555555555555555', name: 'ticket-general-ab12' });
  }
  if (u.includes('/channels/') && (!opts.method || opts.method === 'GET')) {
    return ok({ id: '444444444444444444', name: 'ticket-general-ab12', topic: 'tt|111|444|222|333|General Support' });
  }
  if (u.includes('/channels/') && opts.method === 'DELETE') return ok(null);
  if (u.includes('/users/@me/channels')) return ok({ id: '777777777777777777' });
  if (u.includes('/webhooks/')) return ok({ id: '888' });
  if (u.includes('/channels/')) return ok({ id: '666', name: 'somewhere' });
  return ok({});
};

/* ---- helpers ---- */
function signPayload(payload) {
  const raw = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = b64(nacl.sign.detached(new TextEncoder().encode(ts + raw), kp.secretKey));
  return { raw, headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': ts, 'content-type': 'application/json' } };
}

async function post(payload) {
  const { raw, headers } = signPayload(payload);
  const req = {
    method: 'POST',
    headers,
    body: raw,
    readableEnded: true, // simulate already-parsed body path
  };
  const out = { status: null, json: null };
  const res = {
    status(c) { out.status = c; return this; },
    json(j) { out.json = j; return this; },
  };
  const { default: handler } = await import('../api/interactions.js');
  await handler(req, res);
  return out;
}

const base = {
  application_id: '100000000000000001',
  token: 'interaction-token',
  guild_id: '999',
  channel_id: '444444444444444444',
  member: { user: { id: '111', username: 'alice' } },
  locale: 'en-US',
};

let pass = 0;
const t = (name, fn) => fn().then(() => { pass++; console.log('  ✅', name); }).catch((e) => { console.error('  ❌', name, '\n', e); process.exitCode = 1; });

/* ---- tests ---- */

await t('GET returns status', async () => {
  const req = { method: 'GET', headers: {} };
  const out = {};
  const res = { status(c) { out.status = c; return this; }, json(j) { out.json = j; return this; } };
  const { default: handler } = await import('../api/interactions.js');
  await handler(req, res);
  assert.equal(out.status, 200);
  assert.equal(out.json.ok, true);
});

await t('rejects bad signature', async () => {
  const req = { method: 'POST', headers: { 'x-signature-ed25519': 'AAAA', 'x-signature-timestamp': '1' }, body: '{}' };
  const out = {};
  const res = { status(c) { out.status = c; return this; }, json(j) { out.json = j; return this; } };
  const { default: handler } = await import('../api/interactions.js');
  await handler(req, res);
  assert.equal(out.status, 401);
});

await t('PING → PONG', async () => {
  const out = await post({ type: 1, ...base });
  assert.equal(out.status, 200);
  assert.deepEqual(out.json, { type: 1 });
});

await t('/panel → defer + followup with banner + delete original', async () => {
  calls.length = 0;
  const out = await post({
    type: 2, ...base,
    data: {
      name: 'panel',
      options: [
        { name: 'category', value: '444' },
        { name: 'staff_role', value: '222' },
        { name: 'log_channel', value: '333' },
        { name: 'types', value: 'Support, Billing' },
      ],
    },
  });
  assert.equal(out.json.type, 5); // deferred
  const follow = calls.find((c) => c.url.includes('/webhooks/100000000000000001/interaction-token') && c.method === 'POST');
  assert.ok(follow, 'followup missing');
  assert.ok(follow.body instanceof FormData, 'followup should be multipart');
  const payload = JSON.parse(follow.body.get('payload_json'));
  assert.equal(payload.embeds[0].image.url, 'attachment://panel.jpg');
  assert.equal(payload.components[0].components[0].options.length, 2);
  assert.equal(payload.components[0].components[0].custom_id, 'ticket:panel:444:222:333');
  assert.ok(calls.some((c) => c.url.includes('/messages/@original') && c.method === 'DELETE'));
});

await t('select → creates private channel + welcome message', async () => {
  calls.length = 0;
  const out = await post({
    type: 3, ...base,
    data: { custom_id: 'ticket:panel:444:222:333', values: ['Support'] },
  });
  assert.equal(out.json.type, 5);
  assert.equal(out.json.data.flags, 64); // ephemeral
  const create = calls.find((c) => c.url.includes('/guilds/999/channels') && c.method === 'POST');
  assert.ok(create, 'channel create missing');
  const ch = JSON.parse(create.body ?? create.body);
  const topic = create.body && JSON.parse(create.body).topic;
  assert.ok(topic.startsWith('tt|111|444|222|333|Support'), `bad topic: ${topic}`);
  const ow = JSON.parse(create.body).permission_overwrites;
  assert.ok(ow.some((o) => o.id === '999' && o.deny === 1024), '@everyone must be denied');
  assert.ok(ow.some((o) => o.id === '111' && o.allow === 117760));
  assert.ok(ow.some((o) => o.id === '222' && o.allow === 117760));
  const welcome = calls.find((c) => c.url.includes('/channels/555555555555555555/messages') && c.method === 'POST');
  assert.ok(welcome, 'welcome message missing');
  const w = JSON.parse(welcome.body);
  assert.ok(w.embeds[0].title.includes('Ticket Has Been Created'));
  assert.equal(w.components[0].components.length, 3);
});

await t('claim button → UPDATE_MESSAGE with golden status', async () => {
  const out = await post({
    type: 3, ...base,
    message: { embeds: [{ title: 'x', fields: [{ name: '📌 Status', value: '🟢 Open' }] }] },
    data: { custom_id: 'ticket:claim' },
  });
  assert.equal(out.json.type, 7);
  const emb = out.json.data.embeds[0];
  assert.equal(emb.color, 0xfee75c);
  assert.ok(emb.fields.find((f) => f.name === '📌 Status').value.includes('Claimed by <@111>'));
  const claimBtn = out.json.data.components[0].components.find((c) => c.custom_id === 'ticket:claim');
  assert.equal(claimBtn.disabled, true);
});

await t('close button → modal', async () => {
  const out = await post({ type: 3, ...base, data: { custom_id: 'ticket:close' } });
  assert.equal(out.json.type, 9);
  assert.equal(out.json.data.custom_id, 'ticket:close');
  assert.equal(out.json.data.components[0].components[0].custom_id, 'reason');
});

await t('add-user button → modal', async () => {
  const out = await post({ type: 3, ...base, data: { custom_id: 'ticket:add' } });
  assert.equal(out.json.type, 9);
});

await t('add-user modal → grants permission', async () => {
  calls.length = 0;
  const out = await post({
    type: 5, ...base,
    data: { custom_id: 'ticket:add', components: [{ type: 1, components: [{ custom_id: 'userid', value: '313373133731337313' }] }] },
  });
  assert.equal(out.json.type, 4);
  assert.ok(out.json.data.content.includes('has been added'));
  const put = calls.find((c) => c.method === 'PUT' && c.url.includes('/permissions/313373133731337313'));
  assert.ok(put, 'permission PUT missing');
  assert.equal(JSON.parse(put.body).allow, 117760);
});

await t('close modal → transcript to log channel + channel deleted', async () => {
  calls.length = 0;
  const out = await post({
    type: 5, ...base,
    data: { custom_id: 'ticket:close', components: [{ type: 1, components: [{ custom_id: 'reason', value: 'resolved' }] }] },
  });
  assert.equal(out.json.type, 5); // deferred
  // transcript uploaded to log channel 333
  const log = calls.find((c) => c.url.includes('/channels/333/messages') && c.method === 'POST');
  assert.ok(log, 'log transcript missing');
  const pl = JSON.parse(log.body.get('payload_json'));
  assert.ok(pl.content.includes('resolved'));
  const f = log.body.get('files[0]');
  assert.ok(f.name.endsWith('.html'));
  const html = await f.text();
  assert.ok(html.includes('Hello, I need help'));
  assert.ok(html.includes('Test Guild'));
  // channel deleted
  assert.ok(calls.some((c) => c.url.includes('/channels/444444444444444444') && c.method === 'DELETE'), 'channel delete missing');
  // confirmation followup posted before delete
  const done = calls.find((c) => c.url.includes('/webhooks/') && c.method === 'POST'
    && String(c.body?.get?.('payload_json') || '').includes('Ticket closed'));
  assert.ok(done, 'close confirmation followup missing');
});

await t('/close slash (non-ticket channel) → error', async () => {
  // channel without tt| topic
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('/channels/444444444444444444') && (!opts.method || opts.method === 'GET')) {
      return new Response(JSON.stringify({ id: '444', topic: 'general chat' }), { status: 200 });
    }
    return orig(url, opts);
  };
  const out = await post({ type: 2, ...base, data: { name: 'close', options: [] } });
  globalThis.fetch = orig;
  assert.equal(out.json.type, 4);
  assert.ok(out.json.data.content.includes('not a TicketTT ticket'));
});

await t('bad signature body → 401 (raw bytes path)', async () => {
  const req = {
    method: 'POST',
    headers: { 'x-signature-ed25519': 'x'.repeat(64), 'x-signature-timestamp': '1' },
    body: '{"type":1}',
    readableEnded: true,
  };
  const out = {};
  const res = { status(c) { out.status = c; return this; }, json(j) { out.json = j; return this; } };
  const { default: handler } = await import('../api/interactions.js');
  await handler(req, res);
  assert.equal(out.status, 401);
});

console.log(process.exitCode ? '\nFAILED' : `\n🎉 All ${pass} tests passed`);
