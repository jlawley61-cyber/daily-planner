
const s = require('./_shared.cjs');

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const timestamp = Date.parse(
    value + 'T00:00:00Z'
  );

  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== 'POST') {
      return s.json(405, {
        error: 'Only POST requests are allowed.'
      }, { Allow: 'POST' });
    }

    const origin = event.headers?.origin;
    const host = event.headers?.host;

    const isLocalDevelopment =
      process.env.NETLIFY_DEV === 'true' &&
      origin === 'http://localhost:8888' &&
      host === 'localhost:8888';

    const isSecureOrigin =
      Boolean(host) &&
      origin === 'https://' + host;

    if (!isLocalDevelopment && !isSecureOrigin) {
      return s.json(403, {
        error: 'Request origin not authorized.'
      });
    }

    const a = await s.access(event);

    if (!a) {
      return s.json(401, {
        error: 'Please connect Google Calendar in Settings.'
      });
    }

    let data;

    try {
      data = JSON.parse(event.body || '{}');
    } catch {
      return s.json(400, {
        error: 'Invalid appointment data.'
      });
    }

    if (!data ||
        typeof data !== 'object' ||
        Array.isArray(data)) {
      return s.json(400, {
        error: 'Invalid appointment data.'
      });
    }

    const title =
      typeof data.title === 'string'
        ? data.title.trim()
        : '';

    const date =
      typeof data.date === 'string'
        ? data.date
        : '';

    const start =
      typeof data.start === 'string'
        ? data.start
        : '';

    const end =
      typeof data.end === 'string'
        ? data.end
        : '';

    const location =
      typeof data.location === 'string'
        ? data.location
        : '';

    const details =
      typeof data.details === 'string'
        ? data.details
        : '';

    const category =
      data.category === 'business'
        ? 'business'
        : 'personal';

    if (
      !title ||
      title.length > 150 ||
      !validDate(date) ||
      !validTime(start) ||
      !validTime(end) ||
      end <= start
    ) {
      return s.json(400, {
        error: 'Please enter a valid title, date and appointment times.'
      });
    }

    const timezone = 'America/Chicago';

    const appointment = {
      summary: title,
      location,
      description: details,

      extendedProperties: {
        private: {
          plannerCategory: category
        }
      },

      start: {
        dateTime: date + 'T' + start + ':00',
        timeZone: timezone
      },

      end: {
        dateTime: date + 'T' + end + ':00',
        timeZone: timezone
      }
    };

    const response = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + a.token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(appointment)
      }
    );

    if (!response.ok) {
      console.error(
        'Google Calendar creation failed:',
        response.status
      );

      return s.json(502, {
        error: 'Google Calendar could not save the appointment.'
      });
    }

    const result = await response.json();

    return s.json(201, {
      success: true,
      googleEventId: result.id,
      url: result.htmlLink || ''
    });

  } catch (err) {
    console.error('Calendar creation failed');

    return s.json(500, {
      error: 'Unable to create appointment.'
    });
  }
};
