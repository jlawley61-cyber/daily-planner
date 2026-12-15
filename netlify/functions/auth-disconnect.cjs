
const s = require('./_shared.cjs');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return s.json(405, {
      error: 'Method not allowed'
    });
  }

  try {
    const origin = event.headers?.origin;
    const host = event.headers?.host;

    const localAllowed =
      process.env.NETLIFY_DEV === 'true' &&
      origin === 'http://localhost:8888' &&
      host === 'localhost:8888';

    const hostedAllowed =
      Boolean(host) &&
      origin === 'https://' + host;

    if (!localAllowed && !hostedAllowed) {
      return s.json(403, {
        error: 'Invalid origin'
      });
    }

    return s.json(
      200,
      { connected: false },
      {
        'Set-Cookie': s.secureCookie(
          s.COOKIE,
          '',
          0
        )
      }
    );

  } catch (error) {
    console.error('Authentication disconnect failed');

    return s.json(500, {
      error: 'Unable to disconnect'
    });
  }
};
