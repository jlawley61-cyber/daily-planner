
const s = require('./_shared.cjs');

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

    if (!eventId || !etag) {
      return s.json(400, {
        error: 'Appointment ID and version are required.'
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

    const response = await fetch(url, {
      method: 'DELETE',
      headers: {
        ...headers,
        'If-Match': current.etag
      }
    });

    if (response.status === 412) {
      return s.json(409, {
        error: 'Appointment has changed. Refresh and try again.'
      });
    }

    if (!response.ok) {
      console.error(
        'Google Calendar deletion failed:',
        response.status
      );

      return s.json(502, {
        error: 'Google Calendar could not delete the appointment.'
      });
    }

    return s.json(200, {
      success: true,
      googleEventId: eventId
    });

  } catch (err) {
    console.error('Calendar deletion failed');

    return s.json(500, {
      error: 'Unable to delete appointment.'
    });
  }
};
