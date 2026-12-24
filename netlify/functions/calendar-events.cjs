
const s = require('./_shared.cjs');

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== 'GET') {
      return s.json(405, {
        error: 'Only GET requests are allowed.'
      }, { Allow: 'GET' });
    }

    const a = await s.access(event);

    if (!a) {
      return s.json(401, {
        error: 'Connect Google Calendar in Settings.'
      });
    }

    const from = new Date();
    from.setMonth(from.getMonth() - 3);

    const to = new Date();
    to.setMonth(to.getMonth() + 12);

    const zone = 'America/Chicago';

    const dateFormatter = new Intl.DateTimeFormat(
      'en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }
    );

    const timeFormatter = new Intl.DateTimeFormat(
      'en-GB', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }
    );

    const dateOf = value =>
      dateFormatter.format(new Date(value));

    const timeOf = value =>
      timeFormatter.format(new Date(value));

    async function api(url) {
      const response = await fetch(url, {
        headers: {
          Authorization: 'Bearer ' + a.token
        }
      });

      if (!response.ok) {
        console.error(
          'Google Calendar API request failed:',
          response.status
        );

        const error = new Error(
          'Google Calendar request failed.'
        );

        error.googleStatus = response.status;

        throw error;
      }

      return response.json();
    }

    const calendars = [];
    let page;

    do {
      const url = new URL(
        'https://www.googleapis.com/calendar/v3/users/me/calendarList'
      );

      if (page) {
        url.searchParams.set('pageToken', page);
      }

      const data = await api(url);

      calendars.push(...(data.items || []));
      page = data.nextPageToken;

    } while (page);

    const events = [];
    const seenEventIds = new Set();
    const seenHolidays = new Set();

    // CalendarList.selected is optional and defaults false. Match what Google
    // Calendar actually displays instead of treating omitted values as enabled.
    const visibleCalendars = calendars.filter(
      c => c.selected === true && !c.hidden && !c.deleted
    );

    for (const c of visibleCalendars) {
      let page;

      do {
        const url = new URL(
          'https://www.googleapis.com/calendar/v3/calendars/' +
          encodeURIComponent(c.id) +
          '/events'
        );

        url.searchParams.set(
          'timeMin',
          from.toISOString()
        );

        url.searchParams.set(
          'timeMax',
          to.toISOString()
        );

        url.searchParams.set(
          'singleEvents',
          'true'
        );

        url.searchParams.set(
          'orderBy',
          'startTime'
        );

        url.searchParams.set(
          'maxResults',
          '2500'
        );

        if (page) {
          url.searchParams.set('pageToken', page);
        }

        const data = await api(url);

        for (const e of data.items || []) {
          if (
            e.status === 'cancelled' ||
            !e.start
          ) {
            continue;
          }

          const raw =
            e.start.dateTime || e.start.date;

          if (!raw) continue;

          // Ignore repeated exact event IDs from a paginated calendar list.
          // Distinct events on a personal/work calendar remain separate.
          const eventKey = JSON.stringify([c.id, e.id]);
          if (e.id && seenEventIds.has(eventKey)) continue;
          if (e.id) seenEventIds.add(eventKey);

          // Google's public holiday feeds can overlap (for example, an all-
          // holidays feed and an official-holidays feed). Deduplicate only their
          // identical all-day holiday appearances, never personal/work entries.
          const isHolidayFeed =
            typeof c.id === 'string' &&
            /#holiday@group\.v\.calendar\.google\.com$/i.test(c.id) &&
            ['reader', 'freeBusyReader'].includes(c.accessRole) && !c.primary;
          if (isHolidayFeed && e.start.date && e.end?.date &&
              !e.start.dateTime && !e.end.dateTime &&
              typeof e.summary === 'string' && e.summary.trim()) {
            const holidayKey = JSON.stringify([
              e.summary.trim().replace(/\s+/g, ' ').toLowerCase(),
              e.start.date,
              e.end.date
            ]);
            if (seenHolidays.has(holidayKey)) continue;
            seenHolidays.add(holidayKey);
          }

          const date =
            e.start.date || dateOf(raw);

          const start =
            e.start.dateTime
              ? timeOf(raw)
              : '';

          const end =
            e.end?.dateTime
              ? timeOf(e.end.dateTime)
              : '';

          const editable = Boolean(
            c.primary &&
            ['owner', 'writer'].includes(c.accessRole) &&
            e.organizer?.self &&
            !e.recurringEventId &&
            !e.recurrence &&
            !e.attendees?.length &&
            !e.locked &&
            !e.attendeesOmitted &&
            (!e.eventType ||
              e.eventType === 'default') &&
            start &&
            end &&
            dateOf(e.end.dateTime) === date &&
            end > start &&
            e.etag
          );

          events.push({
            id: c.id + ':' + e.id,
            googleEventId: e.id,
            editable,
            etag: e.etag,
            details: e.description || '',
            title: e.summary || '(Untitled)',
            date,
            start,
            end,
            location: e.location || '',

            category:
              e.extendedProperties?.private?.plannerCategory
                === 'business'
                ? 'business'
                : 'personal',

            source: 'google',
            url: e.htmlLink || ''
          });
        }

        page = data.nextPageToken;

      } while (page);
    }

    return s.json(200, {
      events,
      calendarCount: visibleCalendars.length,
      refreshedAt: new Date().toISOString()
    }, {
      'Cache-Control': 'no-store'
    });

  } catch (err) {
    if (err.googleStatus === 401) {
      return s.json(401, {
        error: 'Google Calendar authorization expired. Please reconnect in Settings.'
      });
    }

    console.error('Calendar retrieval failed');

    return s.json(502, {
      error: 'Unable to retrieve Google Calendar appointments. Please try again.'
    });
  }
};
