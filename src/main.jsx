import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const today = new Date();
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const IRCTC = 'https://www.irctc.co.in/nget/train-search';

function App() {
  const [from, setFrom] = useState('PUNE');
  const [to, setTo] = useState('CSMT');
  const [fromInput, setFromInput] = useState('Pune Junction (PUNE)');
  const [toInput, setToInput] = useState('Mumbai CSMT (CSMT)');
  const [fromSuggestions, setFromSuggestions] = useState([]);
  const [toSuggestions, setToSuggestions] = useState([]);
  const [stationLoading, setStationLoading] = useState({ from: false, to: false });
  const [date, setDate] = useState(plusDays(1));
  const [quota, setQuota] = useState('TQ');
  const [travelClass, setTravelClass] = useState('SL');
  const [trains, setTrains] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshingTrain, setRefreshingTrain] = useState('');
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState(() => JSON.parse(localStorage.getItem('railmate-journey') || 'null'));
  const [passengers, setPassengers] = useState(() => JSON.parse(localStorage.getItem('railmate-passengers') || '[]'));
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [tatkalTime, setTatkalTime] = useState('10:00');
  const [now, setNow] = useState(Date.now());
  const [installPrompt, setInstallPrompt] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    const onInstall = (event) => { event.preventDefault(); setInstallPrompt(event); };
    window.addEventListener('beforeinstallprompt', onInstall);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => window.removeEventListener('beforeinstallprompt', onInstall);
  }, []);
  useEffect(() => {
    const term = fromInput.trim();
    if (term.length < 2 || (from && term === 'Pune Junction (PUNE)')) { setFromSuggestions([]); return; }
    let active = true;
    const timer = setTimeout(async () => {
      setStationLoading(s => ({ ...s, from: true }));
      try {
        const response = await fetch('/api/trains?action=stations&q=' + encodeURIComponent(term), { cache: 'no-store' });
        const data = await response.json();
        if (active) setFromSuggestions(Array.isArray(data.stations) ? data.stations : []);
      } catch { if (active) setFromSuggestions([]); }
      finally { if (active) setStationLoading(s => ({ ...s, from: false })); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [fromInput]);
  useEffect(() => {
    const term = toInput.trim();
    if (term.length < 2 || (to && term === 'Mumbai CSMT (CSMT)')) { setToSuggestions([]); return; }
    let active = true;
    const timer = setTimeout(async () => {
      setStationLoading(s => ({ ...s, to: true }));
      try {
        const response = await fetch('/api/trains?action=stations&q=' + encodeURIComponent(term), { cache: 'no-store' });
        const data = await response.json();
        if (active) setToSuggestions(Array.isArray(data.stations) ? data.stations : []);
      } catch { if (active) setToSuggestions([]); }
      finally { if (active) setStationLoading(s => ({ ...s, to: false })); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [toInput]);
  function stationFields(station) {
    const code = String(station.station_code || station.code || station.stationCode || station.station?.code || '').toUpperCase();
    const name = station.station_name || station.name || station.stationName || station.station?.name || '';
    const city = station.city || station.city_name || station.cityName || '';
    return { code, name: String(name || city || code), city: String(city) };
  }
  function chooseStation(which, station) {
    const { code, name, city } = stationFields(station);
    if (!code) return;
    const label = city && city.toLowerCase() !== name.toLowerCase() ? name + ', ' + city + ' (' + code + ')' : name + ' (' + code + ')';
    if (which === 'from') { setFrom(code); setFromInput(label); setFromSuggestions([]); }
    else { setTo(code); setToInput(label); setToSuggestions([]); }
  }
  const countdown = useMemo(() => {
    const [h, m] = tatkalTime.split(':').map(Number);
    const target = new Date(date + 'T00:00:00');
    target.setDate(target.getDate() - 1);
    target.setHours(h, m, 0, 0);
    let ms = target.getTime() - now;
    if (ms < 0) return 'Tatkal opening time has passed for this journey date';
    const hrs = Math.floor(ms / 3600000); ms %= 3600000;
    const mins = Math.floor(ms / 60000); const secs = Math.floor((ms % 60000) / 1000);
    return `${String(hrs).padStart(2,'0')}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
  }, [date, tatkalTime, now]);

  async function search(e) {
    e?.preventDefault();
    if (!from || !to) { setError('Please select both stations from the suggestions so we use the correct station codes.'); return; }
    setLoading(true); setError(''); setTrains([]);
    const params = new URLSearchParams({ action: 'search', from, to, date, quota, class: travelClass });
    try {
      const r = await fetch('/api/trains?' + params.toString(), { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || 'Train search failed. Please try again.');
      setTrains(data.trains || []); setLastUpdated(new Date().toLocaleTimeString());
      if (!(data.trains || []).length) setError('No trains found for these filters. Try another class or date.');
    } catch (err) { setError(err.message || 'Network error. Check your connection and retry.'); }
    finally { setLoading(false); }
  }

  async function refreshAvailability(train) {
    if (refreshingTrain) return;
    setRefreshingTrain(train.number);
    const params = new URLSearchParams({ action: 'availability', train: train.number, from, to, date, quota, class: travelClass });
    try {
      const r = await fetch('/api/trains?' + params.toString(), { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || 'Could not refresh availability');
      setTrains(old => old.map(t => t.number === train.number ? {
        ...t,
        liveAvailability: data.availability || data.status || data,
        refreshedAt: new Date().toLocaleTimeString(),
        providerMs: r.headers.get('X-RailMate-Provider-Ms'),
        totalMs: r.headers.get('X-RailMate-Total-Ms')
      } : t));
    } catch (err) { setError(err.message); }
    finally { setRefreshingTrain(''); }
  }

  async function installApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }
  async function prepareBooking(train) {
    const passengerText = passengers.length
      ? passengers.map((p, i) => (i + 1) + '. ' + p.name + ', ' + p.age + ', ' + (p.gender || 'Gender not set')).join('\n')
      : 'No saved passengers yet';
    const details = [
      'RailMate booking preparation',
      'From: ' + fromInput,
      'To: ' + toInput,
      'Journey date: ' + date,
      'Train: ' + (train.name || 'Train') + ' (' + train.number + ')',
      'Class: ' + travelClass,
      'Quota: ' + (quota === 'TQ' ? 'Tatkal' : 'General'),
      'Passengers:',
      passengerText,
      '',
      'Complete booking, CAPTCHA, OTP and payment on the official IRCTC website.'
    ].join('\n');
    const bookingTab = window.open(IRCTC, '_blank', 'noopener,noreferrer');
    try {
      await navigator.clipboard.writeText(details);
      setNotice('Journey and passenger summary copied. Complete the protected booking steps on IRCTC.');
    } catch {
      setNotice('Booking details prepared. If clipboard access is unavailable, use your saved passenger list below.');
    }
    if (!bookingTab) setNotice(current => current + ' If IRCTC did not open, use the Open IRCTC link at the top.');
  }
  function saveJourney() {
    const value = { from, to, date, quota, travelClass };
    localStorage.setItem('railmate-journey', JSON.stringify(value)); setSaved(value);
  }
  function addPassenger(e) {
    e.preventDefault(); if (!name.trim() || !age || !gender) return;
    const next = [...passengers, { name: name.trim(), age: Number(age), gender }];
    setPassengers(next); localStorage.setItem('railmate-passengers', JSON.stringify(next)); setName(''); setAge(''); setGender('');
  }
  function updatePassengerGender(index, value) {
    const next = passengers.map((p, i) => i === index ? { ...p, gender: value } : p);
    setPassengers(next); localStorage.setItem('railmate-passengers', JSON.stringify(next));
  }

  return <main className="shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">R</span> RailMate</a><span className="top-note">FAST JOURNEY PREPARATION</span><div className="header-actions">{installPrompt && <button className="install-button" onClick={installApp}>Install app</button>}<a className="irctc-link" href={IRCTC} target="_blank" rel="noreferrer">Open IRCTC ↗</a></div></header>
    <section className="hero">
      <div className="eyebrow">LESS WAITING. BETTER PREPARATION.</div>
      <h1>Be ready before<br/><em>the Tatkal rush.</em></h1>
      <p>Search trains, refresh availability and keep your journey details ready in one place.</p>
    </section>
    <section className="planner panel">
      <div className="panel-heading"><div><span className="eyebrow">01 / JOURNEY</span><h2>Find your train</h2></div><button className="text-button" onClick={saveJourney}>Save journey</button></div>
      <form onSubmit={search}>
        <div className="field-grid">
          <label className="station-field">FROM <input value={fromInput} onChange={e=>{setFromInput(e.target.value);setFrom('');}} placeholder="Type station name or code" autoComplete="off" required aria-label="From station"/>{stationLoading.from && <small>Finding stations…</small>}{fromSuggestions.length > 0 && <div className="station-suggestions">{fromSuggestions.map((s,i)=>{const f=stationFields(s);return <button type="button" key={f.code || i} onMouseDown={e=>e.preventDefault()} onClick={()=>chooseStation('from',s)}><strong>{f.name}</strong><span>{f.city && f.city !== f.name ? f.city + ' · ' : ''}{f.code}</span></button>;})}</div>}</label>
          <label className="station-field">TO <input value={toInput} onChange={e=>{setToInput(e.target.value);setTo('');}} placeholder="Type station name or code" autoComplete="off" required aria-label="To station"/>{stationLoading.to && <small>Finding stations…</small>}{toSuggestions.length > 0 && <div className="station-suggestions">{toSuggestions.map((s,i)=>{const f=stationFields(s);return <button type="button" key={f.code || i} onMouseDown={e=>e.preventDefault()} onClick={()=>chooseStation('to',s)}><strong>{f.name}</strong><span>{f.city && f.city !== f.name ? f.city + ' · ' : ''}{f.code}</span></button>;})}</div>}</label>
          <label>JOURNEY DATE <input type="date" value={date} min={iso(today)} onChange={e=>setDate(e.target.value)} required/></label>
          <label>CLASS <select value={travelClass} onChange={e=>setTravelClass(e.target.value)}><option>SL</option><option>3A</option><option>2A</option><option>1A</option><option>3E</option><option>CC</option><option>2S</option><option>EC</option></select></label>
          <label>QUOTA <select value={quota} onChange={e=>setQuota(e.target.value)}><option value="TQ">Tatkal</option><option value="GN">General</option></select></label>
        </div>
        <div className="action-row"><button className="primary" type="submit" disabled={loading}>{loading ? 'Searching…' : 'Search trains'} <span>→</span></button><span className="microcopy">Direct API request · no page reload</span></div>
      </form>
      {saved && <p className="saved-note">Saved: {saved.from} → {saved.to} · {saved.date}</p>}
    </section>
    <section className="tatkal panel">
      <div><span className="eyebrow">02 / TATKAL READINESS</span><h2>Know your opening time</h2><p>AC Tatkal typically opens at 10:00 AM and non-AC at 11:00 AM, one day before the journey date. Verify current IRCTC rules before booking.</p></div>
      <div className="timer-side"><div className="timer-label">COUNTDOWN TO SELECTED OPENING</div><div className="timer">{countdown}</div><label className="time-select">Opening time <select value={tatkalTime} onChange={e=>setTatkalTime(e.target.value)}><option value="10:00">AC · 10:00 AM</option><option value="11:00">Non-AC · 11:00 AM</option></select></label></div>
    </section>
    <section className="results">
      <div className="panel-heading"><div><span className="eyebrow">03 / LIVE SEARCH RESULTS</span><h2>Available trains</h2></div>{lastUpdated && <span className="updated">Search updated {lastUpdated}</span>}</div>
      {loading && <div className="empty">Fetching trains…</div>}
      {error && <div className="error">{error}</div>}
      {!loading && !error && trains.length === 0 && <div className="empty">Your train results will appear here. Search above to begin.</div>}
      {trains.map(train => <article className="train-card" key={train.number}>
        <div className="train-main"><div><strong>{train.name || 'Train'}</strong><span className="train-number">{train.number}</span></div><div className="route-time"><strong>{train.departure || '--:--'}</strong><span>{train.from || from}</span><b>→</b><strong>{train.arrival || '--:--'}</strong><span>{train.to || to}</span></div></div>
        <div className="train-meta"><span>{train.duration || 'Duration unavailable'}</span><span>{train.availability || 'Refresh for latest availability'}</span>{train.fare != null && <span>₹{train.fare}</span>}</div>
        {train.liveAvailability && <div className="live-result">Latest enquiry: {typeof train.liveAvailability === 'string' ? train.liveAvailability : JSON.stringify(train.liveAvailability)} · {train.refreshedAt} · API {train.providerMs ?? '—'} ms · total {train.totalMs ?? '—'} ms</div>}
        <div className="train-actions"><button className="secondary" disabled={Boolean(refreshingTrain)} onClick={()=>refreshAvailability(train)}>{refreshingTrain === train.number ? "Checking live availability…" : "Refresh availability"}</button><button className="book-link book-action" onClick={()=>prepareBooking(train)}>Prepare &amp; open IRCTC ↗</button></div>
      </article>)}
    </section>
    {notice && <div className="notice-bar" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss">×</button></div>}
    <section className="panel passenger-panel">
      <div className="panel-heading"><div><span className="eyebrow">04 / PREPARATION</span><h2>Saved passengers</h2></div><span className="microcopy">Stored only in this browser</span></div>
      <form className="passenger-form" onSubmit={addPassenger}><input placeholder="Passenger name" value={name} onChange={e=>setName(e.target.value)} required/><input type="number" placeholder="Age" min="1" max="120" value={age} onChange={e=>setAge(e.target.value)} required/><select value={gender} onChange={e=>setGender(e.target.value)} required aria-label="Passenger gender"><option value="">Gender</option><option value="Male">Male</option><option value="Female">Female</option><option value="Transgender">Transgender</option></select><button className="secondary" type="submit">Add passenger</button></form>
      {passengers.length > 0 ? <ul className="passenger-list">{passengers.map((p,i)=><li key={i}>{p.name}<span>{p.age} years</span><select aria-label={"Gender for " + p.name} value={p.gender || ""} onChange={e=>updatePassengerGender(i,e.target.value)}><option value="">Set gender</option><option value="Male">Male</option><option value="Female">Female</option><option value="Transgender">Transgender</option></select><button onClick={()=>{const next=passengers.filter((_,j)=>j!==i);setPassengers(next);localStorage.setItem('railmate-passengers',JSON.stringify(next));}}>Remove</button></li>)}</ul> : <p className="microcopy">Add passenger details ahead of time so you can refer to them quickly. RailMate does not submit passenger data to IRCTC.</p>}
    </section>
    <footer>RailMate is a journey-preparation tool, not an IRCTC service. Availability can change rapidly and is not a booking guarantee. Never share OTPs or payment credentials with third parties.</footer>
  </main>;
}
createRoot(document.getElementById('root')).render(<App/>);