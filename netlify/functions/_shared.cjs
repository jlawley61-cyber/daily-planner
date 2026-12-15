
const crypto = require('node:crypto');

const BASE = 'https://oauth2.googleapis.com/token';
const COOKIE = 'planner_session';

const json = (code, body, headers = {}) => ({
  statusCode: code,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...headers
  },
  body: JSON.stringify(body)
});

function env() {
  const required = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_REDIRECT_URI',
    'ALLOWED_GOOGLE_EMAIL',
    'SESSION_SECRET',
    'TOKEN_ENCRYPTION_KEY'
  ];

  for (const k of required) {
    if (!process.env[k]) {
      throw Error('Missing server configuration: ' + k);
    }
  }

  return process.env;
}

const b64 = s => Buffer.from(s).toString('base64url');

const mac = s =>
  crypto.createHmac('sha256', env().SESSION_SECRET)
    .update(s)
    .digest('base64url');

function sign(data) {
  const s = b64(JSON.stringify(data));
  return s + '.' + mac(s);
}

function verify(value) {
  try {
    if (typeof value !== 'string' || !value) return null;

    const parts = value.split('.');
    if (parts.length !== 2) return null;

    const [s, sig] = parts;

    if (!/^[A-Za-z0-9_-]+$/.test(s) ||
        !/^[A-Za-z0-9_-]+$/.test(sig)) {
      return null;
    }

    const expected = Buffer.from(mac(s));
    const supplied = Buffer.from(sig);

    if (expected.length !== supplied.length ||
        !crypto.timingSafeEqual(expected, supplied)) {
      return null;
    }

    const data = JSON.parse(
      Buffer.from(s, 'base64url').toString('utf8')
    );

    if (!data ||
        typeof data.exp !== 'number' ||
        !Number.isFinite(data.exp) ||
        data.exp <= Date.now()) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

function cookie(event, name) {
  const raw =
    event.headers?.cookie ||
    event.headers?.Cookie ||
    '';

  return raw.split(';')
    .map(x => x.trim())
    .find(x => x.startsWith(name + '='))
    ?.slice(name.length + 1) || '';
}

function secureCookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

async function store() {
  const { getStore } = await import('@netlify/blobs');

  const storeName = process.env.PLANNER_TOKEN_STORE ||
    (process.env.NETLIFY_DEV === 'true'
      ? 'planner-oauth-tokens-local'
      : 'planner-oauth-tokens');

  return getStore(storeName);
}

function key(email) {
  return 'user-' + crypto.createHash('sha256')
    .update(email.toLowerCase())
    .digest('hex');
}

function enc(value) {
  const iv = crypto.randomBytes(12);
  const secret = Buffer.from(
    env().TOKEN_ENCRYPTION_KEY, 'base64'
  );

  if (secret.length !== 32) {
    throw Error('Invalid token encryption key');
  }

  const cipher = crypto.createCipheriv(
    'aes-256-gcm', secret, iv
  );

  const ciphertext = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final()
  ]);

  return [iv, cipher.getAuthTag(), ciphertext]
    .map(x => x.toString('base64'))
    .join('.');
}

function dec(value) {
  const [i, t, c] = value.split('.')
    .map(x => Buffer.from(x, 'base64'));

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    Buffer.from(env().TOKEN_ENCRYPTION_KEY, 'base64'),
    i
  );

  decipher.setAuthTag(t);

  return Buffer.concat([
    decipher.update(c),
    decipher.final()
  ]).toString('utf8');
}

async function exchange(data) {
  const res = await fetch(BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams(data)
  });

  const body = await res.json();

  if (!res.ok) {
    const error = new Error('Google token exchange failed');
    error.oauthCode = body.error;
    throw error;
  }

  return body;
}

async function access(event) {
  const user = verify(cookie(event, COOKIE));

  if (!user ||
      typeof user.email !== 'string' ||
      user.email.toLowerCase() !==
        env().ALLOWED_GOOGLE_EMAIL.toLowerCase()) {
    return null;
  }

  const saved = await (await store()).get(
    key(user.email),
    { type: 'json' }
  );

  if (!saved?.refresh) return null;

  try {
    const tokens = await exchange({
      client_id: env().GOOGLE_CLIENT_ID,
      client_secret: env().GOOGLE_CLIENT_SECRET,
      refresh_token: dec(saved.refresh),
      grant_type: 'refresh_token'
    });

    return {
      user,
      token: tokens.access_token
    };
  } catch (error) {
    if (error.oauthCode === 'invalid_grant') {
      return null;
    }

    throw error;
  }
}

module.exports = {
  json,
  env,
  sign,
  verify,
  cookie,
  secureCookie,
  store,
  key,
  enc,
  exchange,
  access,
  COOKIE
};
