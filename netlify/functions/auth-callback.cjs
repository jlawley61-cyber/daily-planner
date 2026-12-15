
const s = require('./_shared.cjs');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return s.json(405, {
      error: 'Method not allowed'
    });
  }

  try {
    const p = event.queryStringParameters || {};

    const st = s.verify(
      s.cookie(event, 'planner_oauth_state')
    );

    if (
      p.error ||
      !p.code ||
      !st ||
      typeof st.state !== 'string' ||
      typeof st.verifier !== 'string' ||
      st.state !== p.state
    ) {
      return s.json(400, {
        error: 'Authorization was cancelled or state validation failed. Try Connect again.'
      });
    }

    const e = s.env();

    const t = await s.exchange({
      code: p.code,
      client_id: e.GOOGLE_CLIENT_ID,
      client_secret: e.GOOGLE_CLIENT_SECRET,
      redirect_uri: e.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
      code_verifier: st.verifier
    });

    const profileResponse = await fetch(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      {
        headers: {
          Authorization: 'Bearer ' + t.access_token
        }
      }
    );

    if (!profileResponse.ok) {
      throw Error('Unable to verify Google account');
    }

    const profile = await profileResponse.json();

    if (
      profile.email_verified !== true ||
      typeof profile.email !== 'string' ||
      profile.email.toLowerCase() !==
        e.ALLOWED_GOOGLE_EMAIL.toLowerCase()
    ) {
      return s.json(403, {
        error: 'This Google account is not authorized for this planner.'
      });
    }

    const tokenStore = await s.store();

    if (t.refresh_token) {
      await tokenStore.setJSON(
        s.key(profile.email),
        {
          refresh: s.enc(t.refresh_token)
        }
      );
    } else {
      return s.json(400, {
        error: 'Google did not return a refresh token. Please try connecting again.'
      });
    }

    return {
      statusCode: 302,

      multiValueHeaders: {
        'Set-Cookie': [
          s.secureCookie(
            s.COOKIE,
            s.sign({
              email: profile.email,
              exp: Date.now() + 30 * 86400000
            }),
            30 * 86400
          ),

          s.secureCookie(
            'planner_oauth_state',
            '',
            0
          )
        ]
      },

      headers: {
        Location: '/?google_connected=1',
        'Cache-Control': 'no-store'
      },

      body: ''
    };

  } catch (error) {
    console.error('Google authentication callback failed');

    return s.json(500, {
      error: 'Unable to complete Google authentication. Please try connecting again.'
    });
  }
};
