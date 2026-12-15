
const crypto = require('node:crypto');
const s = require('./_shared.cjs');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return s.json(405, {
      error: 'Method not allowed'
    });
  }

  try {
    const e = s.env();

    const state = crypto.randomBytes(24)
      .toString('hex');

    const verifier = crypto.randomBytes(32)
      .toString('base64url');

    const challenge = crypto.createHash('sha256')
      .update(verifier)
      .digest('base64url');

    const params = new URLSearchParams({
      client_id: e.GOOGLE_CLIENT_ID,
      redirect_uri: e.GOOGLE_REDIRECT_URI,
      response_type: 'code',
      scope: 'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events',
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });

    return {
      statusCode: 302,
      headers: {
        Location:
          'https://accounts.google.com/o/oauth2/v2/auth?' +
          params.toString(),

        'Set-Cookie': s.secureCookie(
          'planner_oauth_state',
          s.sign({
            state,
            verifier,
            exp: Date.now() + 600000
          }),
          600
        ),

        'Cache-Control': 'no-store'
      },
      body: ''
    };

  } catch (error) {
    console.error('Google authentication start failed');

    return s.json(500, {
      error: 'Unable to start Google authentication.'
    });
  }
};
