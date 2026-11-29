import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { FormError } from '../components/ui';
import { useSeo } from '../hooks/useSeo';
import { ApiError, api } from '../services/api';

type Forecast = {
  place: { name: string; country: string };
  current: { temperature: number | null; windspeed: number | null };
  forecast: Array<{ date: string; tempMax: number | null; tempMin: number | null; precipitation: number | null }>;
  weekRainMm: number;
  weekHotDays: number;
  weekColdNights: number;
  recommendations: string[];
};

const dayName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function Climate() {
  useSeo('Climate Intelligence', {
    description: 'Check the weather forecast for your farm and see how the conditions suit dragon fruit and avocado growing.',
  });
  const [town, setTown] = useState('');
  const [data, setData] = useState<Forecast | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = async (qs: string) => {
    setBusy(true);
    setError(null);
    try {
      setData(await api<Forecast>(`/api/climate?${qs}`));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const byTown = (e: FormEvent) => {
    e.preventDefault();
    if (town.trim()) void load(new URLSearchParams({ location: town.trim() }).toString());
  };
  const byGps = () => {
    if (!navigator.geolocation) {
      setError(new ApiError(400, 'Location is not available on this device. Type your town instead.'));
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => void load(`lat=${pos.coords.latitude.toFixed(4)}&lon=${pos.coords.longitude.toFixed(4)}`),
      () => {
        setBusy(false);
        setError(new ApiError(400, 'We could not get your location. Type your town or city instead.'));
      },
      { timeout: 15000, maximumAge: 600000 },
    );
  };

  return (
    <section className="mx-auto max-w-4xl">
      <h1 className="mb-2 text-3xl font-bold">Climate Intelligence</h1>
      <p className="mb-6 text-slate-600">Get the 7-day forecast for your farm and practical advice for dragon fruit, avocado and other crops.</p>
      <div className="card">
        <form onSubmit={byTown} className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="town" className="sr-only">Town or city</label>
          <input id="town" value={town} onChange={(e) => setTown(e.target.value)} placeholder="Town or city, e.g. Thika" className="input mt-0 flex-1 py-2.5" />
          <button type="submit" disabled={busy || !town.trim()} className="btn-primary px-6 py-2.5">Get Forecast</button>
          <button type="button" onClick={byGps} disabled={busy} className="btn-outline px-6 py-2.5">Use my location</button>
        </form>
      </div>
      <div className="mt-6" aria-live="polite">
        {busy && <p className="text-center font-semibold text-amber-700">Fetching the forecast…</p>}
        {!busy && <FormError error={error} />}
        {data && !busy && (
          <div className="space-y-6">
            <div className="card">
              <h2 className="text-xl font-bold">
                {data.place.name}
                {data.place.country ? `, ${data.place.country}` : ''}
              </h2>
              <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Now" value={data.current.temperature !== null ? `${data.current.temperature}°C` : '-'} />
                <Stat label="Wind" value={data.current.windspeed !== null ? `${data.current.windspeed} km/h` : '-'} />
                <Stat label="Rain this week" value={`${data.weekRainMm} mm`} />
                <Stat label="Hot days (30°C+)" value={String(data.weekHotDays)} />
              </div>
            </div>
            <div className="card">
              <h2 className="mb-3 text-lg font-bold">7-day outlook</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {data.forecast.map((d) => (
                  <div key={d.date} className="rounded border border-slate-200 p-3 text-center">
                    <p className="text-xs font-semibold text-slate-500">{dayName(d.date)}</p>
                    <p className="mt-1 font-bold text-slate-900">{d.tempMax ?? '-'}° / {d.tempMin ?? '-'}°</p>
                    <p className="text-sm text-sky-700">{d.precipitation ?? 0} mm</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="card">
              <h2 className="mb-3 text-lg font-bold">Recommendations</h2>
              <ul className="list-disc space-y-2 pl-5 text-slate-700">
                {data.recommendations.map((r) => <li key={r}>{r}</li>)}
              </ul>
              <p className="mt-4 text-sm text-slate-600">
                Spotted something unusual on your plants? Try our <Link to="/disease-detection" className="font-semibold text-amber-700 underline">Crop AI tool</Link>.
              </p>
            </div>
            <p className="text-xs text-slate-500">Weather data: Open-Meteo.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-slate-50 p-3">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-lg font-bold text-slate-900">{value}</p>
    </div>
  );
}
