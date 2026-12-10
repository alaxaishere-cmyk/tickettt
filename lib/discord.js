import nacl from 'tweetnacl';

export const API = 'https://discord.com/api/v10';

/* ---------- signature verification (Ed25519) ---------- */

function b64ToBytes(b64) {
  return Uint8Array.from(Buffer.from(b64, 'base64'));
}

export function verifyKey(rawBody, signature, timestamp, publicKey) {
  try {
    return nacl.sign.detached.verify(
      new TextEncoder().encode(timestamp + rawBody),
      b64ToBytes(signature),
      b64ToBytes(publicKey)
    );
  } catch {
    return false;
  }
}

/* ---------- raw body ---------- */

export async function getRawBody(req) {
  // Vercel may hand us a web Request-like object
  if (typeof req.text === 'function') {
    try {
      const t = await req.text();
      if (t) return t;
    } catch { /* fall through */ }
  }
  // Node IncomingMessage not yet consumed
  if (!req.readableEnded && typeof req[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  // Body already parsed by the platform
  if (typeof req.body === 'string') return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (req.rawBody) return Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : String(req.rawBody);
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  return '';
}

/* ---------- REST helper ---------- */

/**
 * Call the Discord REST API.
 * `files` = [{ name, data:Buffer, contentType }] triggers multipart.
 */
export async function api(path, { method, body, token, files } = {}) {
  // Default: POST when there is something to send, GET otherwise.
  const m = method || (body !== undefined || (files && files.length) ? 'POST' : 'GET');
  const headers = { authorization: `Bot ${process.env.DISCORD_BOT_TOKEN || token}` };
  let payload;

  if (files && files.length) {
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify(body ?? {}));
    files.forEach((f, i) => {
      fd.append(`files[${i}]`, new Blob([f.data], { type: f.contentType || 'application/octet-stream' }), f.name);
    });
    payload = fd;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${API}${path}`, { method: m, headers, body: payload });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  if (!res.ok) {
    const err = new Error(`Discord API ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

/** Follow-up to an interaction (interaction token, no bot auth needed). */
export async function followup(appId, interactionToken, body, files) {
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify(body ?? {}));
  (files || []).forEach((f, i) => {
    fd.append(`files[${i}]`, new Blob([f.data], { type: f.contentType || 'application/octet-stream' }), f.name);
  });
  const res = await fetch(`${API}/webhooks/${appId}/${interactionToken}`, { method: 'POST', body: fd });
  const text = await res.text();
  if (!res.ok) throw new Error(`followup ${res.status}: ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { return null; }
}

export async function deleteOriginal(appId, interactionToken) {
  try {
    await fetch(`${API}/webhooks/${appId}/${interactionToken}/messages/@original`, { method: 'DELETE' });
  } catch { /* ignore */ }
}

export async function editOriginal(appId, interactionToken, body) {
  const res = await fetch(`${API}/webhooks/${appId}/${interactionToken}/messages/@original`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`editOriginal ${res.status}`);
  return res.json();
}

/* ---------- constants ---------- */

export const InteractionType = {
  PING: 1,
  APPLICATION_COMMAND: 2,
  MESSAGE_COMPONENT: 3,
  AUTOCOMPLETE: 4,
  MODAL_SUBMIT: 5,
};

export const ResponseType = {
  PONG: 1,
  CHANNEL_MESSAGE_WITH_SOURCE: 4,
  DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE: 5,
  DEFERRED_UPDATE_MESSAGE: 6,
  UPDATE_MESSAGE: 7,
  MODAL: 9,
};

export const ComponentType = { ACTION_ROW: 1, BUTTON: 2, SELECT_MENU: 3, INPUT_TEXT: 4 };
export const ButtonStyle = { PRIMARY: 1, SECONDARY: 2, SUCCESS: 3, DANGER: 4, LINK: 5 };

export const Colors = {
  BRAND: 0x5865f2,
  SUCCESS: 0x57f287,
  DANGER: 0xed4245,
  GOLD: 0xfee75c,
  DARK: 0x2f3136,
};

export const FLAGS = { EPHEMERAL: 1 << 6 };

/** Permissions a ticket channel grants (view/send/history/embed/attach) */
export const TICKET_ALLOW = 1024 | 2048 | 65536 | 16384 | 32768; // 117760
export const VIEW_CHANNEL = 1024;
