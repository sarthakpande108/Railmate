const BASE_URL = 'https://ir.railcore.tech/v1';
function fail(res, status, code, message) { return res.status(status).json({ code, message }); }
async function railCore(path) {
  const key = process.env.RAILCORE_KEY;
  if (!key) { const e = new Error('Railway data provider is not configured.'); e.status = 503; throw e; }
  const response = await fetch(BASE_URL + path, { headers: { 'X-RailCore-Key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) { const e = new Error(body?.error?.message || body?.message || 'Railway data provider error'); e.status = response.status; throw e; }
  return body.data ?? body;
}
function validDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')); }
export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET.'); }
  const q = req.query || {};
  try {
    if (q.action === 'stations') {
      const term = String(q.q || '').trim();
      if (term.length < 2 || term.length > 80) return fail(res, 400, 'INVALID_QUERY', 'Enter at least two characters.');
      const data = await railCore('/stations/search?q=' + encodeURIComponent(term) + '&limit=7');
      return res.status(200).json({ stations: data.results || [], source: 'RailCore' });
    }
    const from = String(q.from || '').trim().toUpperCase(), to = String(q.to || '').trim().toUpperCase();
    const date = String(q.date || ''), quota = String(q.quota || 'GN').toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(from) || !/^[A-Z0-9]{2,6}$/.test(to) || from === to || !validDate(date)) return fail(res, 400, 'INVALID_SEARCH', 'Provide valid station codes and journey date.');
    if (!['GN','TQ'].includes(quota)) return fail(res, 422, 'QUOTA_NOT_SUPPORTED', 'Only General and Tatkal quotas are supported.');
    if (q.action === 'availability') {
      const train = String(q.train || '').trim().toUpperCase(), travelClass = String(q.class || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{4,6}$/.test(train) || !/^[A-Z0-9]{2,3}$/.test(travelClass)) return fail(res, 400, 'INVALID_AVAILABILITY_QUERY', 'Train number and class are required.');
      const params = new URLSearchParams({ train_number: train, from, to, date, class: travelClass, quota });
      const data = await railCore('/availability/seats?' + params.toString());
      return res.status(200).json({ ...data, source: 'RailCore', checkedAt: new Date().toISOString() });
    }
    if (q.action && q.action !== 'search') return fail(res, 400, 'UNKNOWN_ACTION', 'Supported actions: search, stations, availability.');
    const params = new URLSearchParams({ from, to, date, quota, match: 'station' });
    const data = await railCore('/routes/trains?' + params.toString());
    const trains = (data.trains || []).map(t => {
      const summary = (t.availability_summary || []).find(a => a.class_code === String(q.class || '').toUpperCase());
      return { number: String(t.train_number || ''), name: t.extended_train_name || t.train_name || 'Train', departure: t.departure_time, arrival: t.arrival_time, duration: Number.isFinite(t.duration_minutes) ? Math.floor(t.duration_minutes/60)+'h '+(t.duration_minutes%60)+'m' : null, from: t.from_station_name || from, to: t.to_station_name || to, availability: summary?.text || summary?.status || 'Refresh for latest availability', fare: summary?.fare ?? null, classes: t.classes || [] };
    }).filter(t => !q.class || t.classes.map(c=>String(c).toUpperCase()).includes(String(q.class).toUpperCase()));
    return res.status(200).json({ trains, source: 'RailCore', checkedAt: new Date().toISOString() });
  } catch (e) { return fail(res, e.status || (e.name === 'TimeoutError' ? 504 : 502), 'PROVIDER_UNAVAILABLE', e.message || 'Provider temporarily unavailable.'); }
}