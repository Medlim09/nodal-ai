// Shared server-side auth for NODAL AI (used by Vercel /api/* and Netlify functions).
// Secrets live only in env vars:
//   NODAL_AUTH_SECRET  (required) long random string used to sign codes and sessions
//   ANTHROPIC_API_KEY  (required for AI) operator key, never sent to the browser
//   REVOKED_CODES      (optional) comma-separated codes to reject
//   DEMO_AI            (optional) "true" to let demo sessions use AI (costs your key)
//   AI_MODEL           (optional) model id, defaults to claude-sonnet-4-6
const crypto = require('crypto');

const COOKIE = 'nodal_session';
const SESSION_DAYS = 7;
const DEMO_DAYS = 3;
const TIERS = { B: 'basic', P: 'premium' };
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid typos

// AI panels that need a Premium session (match targetEl / feature names in the page)
const PREMIUM_AI_FEATURES = ['crisisAIBody', 'crisisQA', 'companyAIBody', 'scannerAIBody', 'macroAIBody', 'liqAIBody'];

function secret() {
  const s = process.env.NODAL_AUTH_SECRET;
  if (!s || s.length < 16) throw new Error('NODAL_AUTH_SECRET is not set (min 16 chars)');
  return s;
}

function hmac(data) {
  return crypto.createHmac('sha256', secret()).update(data).digest();
}

function b32(buf, len) {
  let out = '';
  for (let i = 0; i < len; i++) out += B32[buf[i] % 32];
  return out;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ── Access codes ─────────────────────────────────────────
// Format: NODAL-<T><YYMMDD>-<12 chars>, e.g. NODAL-P271231-7K3F9QX2MAHD
// T = B|P, YYMMDD = last valid day (UTC). Bound to the subscriber's email.
function makeCode(email, tier, expiry /* Date */) {
  const t = tier === 'premium' ? 'P' : 'B';
  const d = expiry.toISOString().slice(2, 10).replace(/-/g, '');
  const sig = b32(hmac(`code|${email.trim().toLowerCase()}|${t}|${d}`), 12);
  return `NODAL-${t}${d}-${sig}`;
}

function verifyCode(email, code, now = new Date()) {
  const c = String(code || '').trim().toUpperCase();
  const m = /^NODAL-([BP])(\d{6})-([A-Z0-9]{12})$/.exec(c);
  if (!m) return null;
  const revoked = (process.env.REVOKED_CODES || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  if (revoked.includes(c)) return null;
  const [, t, d, sig] = m;
  const expected = b32(hmac(`code|${String(email).trim().toLowerCase()}|${t}|${d}`), 12);
  if (!safeEqual(sig, expected)) return null;
  const expiry = new Date(Date.UTC(2000 + +d.slice(0, 2), +d.slice(2, 4) - 1, +d.slice(4, 6), 23, 59, 59));
  if (isNaN(expiry) || expiry < now) return null;
  return { tier: TIERS[t], expiry };
}

// ── Sessions (signed cookie) ─────────────────────────────
function b64u(s) { return Buffer.from(s).toString('base64url'); }

function makeSession(payload) {
  const body = b64u(JSON.stringify(payload));
  return `${body}.${hmac('sess|' + body).toString('base64url')}`;
}

function readSession(token, now = Date.now()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!safeEqual(sig, hmac('sess|' + body).toString('base64url'))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < now) return null;
    return p;
  } catch { return null; }
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function sessionCookie(token, maxAgeSec) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

function getSession(req) {
  return readSession(parseCookies(req.headers.cookie)[COOKIE]);
}

function publicSession(s) {
  return s ? { email: s.e, tier: s.t, demo: !!s.d, exp: s.exp } : null;
}

// ── Handlers (framework-neutral) ─────────────────────────
// req: { method, headers (lower-case), body (object) } -> { status, headers, body }
function json(status, body, extra = {}) {
  return { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra }, body: JSON.stringify(body) };
}

function login(req) {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const { email, code, demo } = req.body || {};
  const now = Date.now();

  if (demo) {
    const tier = demo === 'premium' ? 'premium' : 'basic';
    const s = { e: tier === 'premium' ? 'demo@nodalai.com' : 'basic@nodalai.com', t: tier, d: 1, exp: now + DEMO_DAYS * 864e5 };
    return json(200, { session: publicSession(s) }, { 'Set-Cookie': sessionCookie(makeSession(s), DEMO_DAYS * 86400) });
  }

  if (!email || !String(email).includes('@')) return json(400, { error: 'Please enter a valid email address.' });
  const v = verifyCode(email, code);
  if (!v) return json(401, { error: 'Invalid or expired access code. Check your email or contact support.' });

  const exp = Math.min(now + SESSION_DAYS * 864e5, v.expiry.getTime());
  const s = { e: String(email).trim().toLowerCase(), t: v.tier, exp };
  const maxAge = Math.max(1, Math.floor((exp - now) / 1000));
  return json(200, { session: publicSession(s) }, { 'Set-Cookie': sessionCookie(makeSession(s), maxAge) });
}

function session(req) {
  return json(200, { session: publicSession(getSession(req)) });
}

function logout() {
  return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
}

async function ai(req) {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const s = getSession(req);
  if (!s) return json(401, { error: 'Please sign in to use AI analysis.' });
  if (s.d && process.env.DEMO_AI !== 'true') return json(403, { error: 'AI analysis is available to subscribers. Subscribe to unlock it.' });

  const { feature = '', system = '', messages, max_tokens } = req.body || {};
  if (PREMIUM_AI_FEATURES.includes(feature) && s.t !== 'premium') return json(403, { error: 'This AI feature requires a Premium subscription.' });
  if (!Array.isArray(messages) || !messages.length || messages.length > 30) return json(400, { error: 'Invalid messages.' });
  const clean = messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 8000) }));

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(503, { error: 'AI is not configured on the server yet.' });

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-sonnet-4-6',
      max_tokens: Math.min(Math.max(+max_tokens || 500, 50), 1000),
      system: String(system).slice(0, 6000),
      messages: clean,
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return json(502, { error: data.error?.message || 'AI request failed.' });
  return json(200, { text: data.content?.[0]?.text || '' });
}

const handlers = { login, session, logout, ai };

// Adapters
function vercel(name) {
  return async (req, res) => {
    try {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const out = await handlers[name]({ method: req.method, headers: req.headers, body: body || {} });
      res.status(out.status);
      Object.entries(out.headers).forEach(([k, v]) => res.setHeader(k, v));
      res.end(out.body);
    } catch (e) {
      res.status(500).setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Server error' }));
      console.error(e);
    }
  };
}

function netlify(name) {
  return async (event) => {
    try {
      let body = {};
      try { body = event.body ? JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body) : {}; } catch { body = {}; }
      const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      const out = await handlers[name]({ method: event.httpMethod, headers, body });
      return { statusCode: out.status, headers: out.headers, body: out.body };
    } catch (e) {
      console.error(e);
      return { statusCode: 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Server error' }) };
    }
  };
}

module.exports = { makeCode, verifyCode, makeSession, readSession, handlers, vercel, netlify, PREMIUM_AI_FEATURES };
