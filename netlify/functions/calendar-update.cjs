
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

    const eventId =
      typeof data.googleEventId === 'string'
        ? data.googleEventId.trim()
        : '';

    const etag =
      typeof data.etag === 'string'
        ? data.etag
        : '';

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
      !eventId ||
      !etag ||
      !title ||
      title.length > 150 ||
      !validDate(date) ||
      !validTime(start) ||
      !validTime(end) ||
      end <= start
    ) {
      return s.json(400, {
        error: 'Please enter valid appointment information.'
      });
    }

    const timezone = 'America/Chicago';

    const url =
      'https://www.googleapis.com/calendar/v3/calendars/primary/events/' +
      encodeURIComponent(eventId);

    const headers = {
      Authorization: 'Bearer ' + a.token
    };

    const currentResponse = await fetch(
      url,
      { headers }
    );

    if (!currentResponse.ok) {
      return s.json(409, {
        error: 'Appointment unavailable. Refresh the calendar.'
      });
    }

    const current = await currentResponse.json();

    const dateOf = value =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date(value));

    if (
      !current.organizer?.self ||
      current.recurringEventId ||
      current.recurrence ||
      current.attendees?.length ||
      current.attendeesOmitted ||
      current.locked ||
      (current.eventType &&
        current.eventType !== 'default') ||
      !current.start?.dateTime ||
      !current.end?.dateTime ||
      dateOf(current.start.dateTime) !==
        dateOf(current.end.dateTime) ||
      current.status === 'cancelled' ||
      current.etag !== etag
    ) {
      return s.json(409, {
        error: 'Appointment is read-only or has changed. Refresh and try again.'
      });
    }

    const appointment = {
      summary: title,
      location,
      description: details,

      extendedProperties: {
        private: {
          ...current.extendedProperties?.private,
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

    const response = await fetch(url, {
      method: 'PATCH',

      headers: {
        Authorization: 'Bearer ' + a.token,
        'Content-Type': 'application/json',
        'If-Match': current.etag
      },

      body: JSON.stringify(appointment)
    });

    if (response.status === 412) {
      return s.json(409, {
        error: 'This appointment has changed in Google Calendar. Refresh before editing again.'
      });
    }

    if (!response.ok) {
      console.error(
        'Google Calendar update failed:',
        response.status
      );

      return s.json(502, {
        error: 'Google Calendar could not update the appointment.'
      });
    }

    const result = await response.json();

    return s.json(200, {
      success: true,
      googleEventId: result.id,
      url: result.htmlLink || ''
    });

  } catch (err) {
    console.error('Calendar update failed');

    return s.json(500, {
      error: 'Unable to update appointment.'
    });
  }
};
