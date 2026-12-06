const BASE_URL = 'https://ir.railcore.tech/v1';

function send(res, status, body, startedAt, providerMs = null) {
  const totalMs = Date.now() - startedAt;
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-RailMate-Total-Ms', String(totalMs));
  if (providerMs !== null) {
    res.setHeader('X-RailMate-Provider-Ms', String(providerMs));
    res.setHeader('Server-Timing', `provider;dur=${providerMs}, app;dur=${Math.max(0, totalMs - providerMs)}`);
  } else {
    res.setHeader('Server-Timing', `app;dur=${totalMs}`);
  }
  return res.status(status).json(body);
}

function fail(res, status, code, message, startedAt, providerMs = null) {
  return send(res, status, { code, message }, startedAt, providerMs);
}

async function railCore(path, timing) {
  const key = process.env.RAILCORE_KEY;
  if (!key) {
    const e = new Error('Railway data provider is not configured.');
    e.status = 503;
    throw e;
  }
  const startedAt = Date.now();
  try {
    const response = await fetch(BASE_URL + path, {
      headers: { 'X-RailCore-Key': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.success === false) {
      const e = new Error(body?.error?.message || body?.message || 'Railway data provider error');
      e.status = response.status;
      throw e;
    }
    return body.data ?? body;
  } finally {
    timing.providerMs = Date.now() - startedAt;
  }
}

function validDate(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) &&
    !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Pragma', 'no-cache');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET.', startedAt);
  }

  const q = req.query || {};
  const timing = { providerMs: null };

  try {
    if (q.action === 'stations') {
      const term = String(q.q || '').trim();
      if (term.length < 2 || term.length > 80) {
        return fail(res, 400, 'INVALID_QUERY', 'Enter at least two characters.', startedAt);
      }
      const data = await railCore('/stations/search?q=' + encodeURIComponent(term) + '&limit=7', timing);
      return send(res, 200, { stations: data.results || [], source: 'RailCore' }, startedAt, timing.providerMs);
    }

    const from = String(q.from || '').trim().toUpperCase();
    const to = String(q.to || '').trim().toUpperCase();
    const date = String(q.date || '');
    const quota = String(q.quota || 'GN').toUpperCase();

    if (!/^[A-Z0-9]{2,6}$/.test(from) || !/^[A-Z0-9]{2,6}$/.test(to) || from === to || !validDate(date)) {
      return fail(res, 400, 'INVALID_SEARCH', 'Provide valid station codes and journey date.', startedAt);
    }
    if (!['GN', 'TQ'].includes(quota)) {
      return fail(res, 422, 'QUOTA_NOT_SUPPORTED', 'Only General and Tatkal quotas are supported.', startedAt);
    }

    if (q.action === 'availability') {
      const train = String(q.train || '').trim().toUpperCase();
      const travelClass = String(q.class || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{4,6}$/.test(train) || !/^[A-Z0-9]{2,3}$/.test(travelClass)) {
        return fail(res, 400, 'INVALID_AVAILABILITY_QUERY', 'Train number and class are required.', startedAt);
      }
      const params = new URLSearchParams({ train_number: train, from, to, date, class: travelClass, quota });
      const data = await railCore('/availability/seats?' + params.toString(), timing);
      return send(res, 200, { ...data, source: 'RailCore', checkedAt: new Date().toISOString() }, startedAt, timing.providerMs);
    }

    if (q.action && q.action !== 'search') {
      return fail(res, 400, 'UNKNOWN_ACTION', 'Supported actions: search, stations, availability.', startedAt);
    }

    const params = new URLSearchParams({ from, to, date, quota, match: 'station' });
    const data = await railCore('/routes/trains?' + params.toString(), timing);
    if ((data.from_station_code && String(data.from_station_code).toUpperCase() !== from) || (data.to_station_code && String(data.to_station_code).toUpperCase() !== to)) {
      return fail(res, 502, 'ROUTE_MISMATCH', 'The train provider returned a different route. Please retry or choose another station pair.', startedAt, timing.providerMs);
    }
    const sourceTrains = Array.isArray(data.trains) ? data.trains : Array.isArray(data.results) ? data.results : [];
    const trains = sourceTrains.map(t => {
      const summary = (t.availability_summary || []).find(a => a.class_code === String(q.class || '').toUpperCase());
      return {
        number: String(t.train_number || ''),
        name: t.extended_train_name || t.train_name || 'Train',
        departure: t.departure_time,
        arrival: t.arrival_time,
        duration: Number.isFinite(t.duration_minutes)
          ? Math.floor(t.duration_minutes / 60) + 'h ' + (t.duration_minutes % 60) + 'm'
          : null,
        from,
        to,
        availability: summary?.text || summary?.status || 'Refresh for latest availability',
        fare: summary?.fare ?? null,
        classes: Array.isArray(t.classes) ? t.classes : []
      };
    }).filter(t => !q.class || t.classes.length === 0 || t.classes.map(c => String(c).toUpperCase()).includes(String(q.class).toUpperCase()));

    return send(res, 200, { trains, source: 'RailCore', checkedAt: new Date().toISOString() }, startedAt, timing.providerMs);
  } catch (e) {
    const status = e.status || (e.name === 'TimeoutError' ? 504 : 502);
    return fail(res, status, 'PROVIDER_UNAVAILABLE', e.message || 'Provider temporarily unavailable.', startedAt, timing.providerMs);
  }
}
