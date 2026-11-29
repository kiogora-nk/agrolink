import { HttpError } from '../utils/http.js';

/**
 * Climate checker: Open-Meteo forecast (free, no key) turned into practical
 * farming advice. Ported from climate_service.py; results cached 10 minutes.
 */
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const TIMEOUT_MS = 8000;
const TTL_MS = 10 * 60 * 1000;
const MAX_CACHE = 500;
const cache = new Map<string, { at: number; value: unknown }>();

export class ClimateError extends HttpError {
  constructor(message: string, status = 502) {
    super(status, message, 'climate_error');
  }
}

async function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await fetcher();
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function getJson(url: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok && res.status >= 500) throw new Error(String(res.status));
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new ClimateError('Could not reach the weather service. Please check your internet connection and try again.');
  }
}

export type Place = { name: string; latitude: number; longitude: number; country: string };

export async function geocode(name: string): Promise<Place> {
  const q = (name || '').trim().slice(0, 100);
  if (!q) throw new ClimateError('Please enter a town or city name.', 400);
  return cached(`geo:${q.toLowerCase()}`, async () => {
    const data = await getJson(`${GEOCODING_URL}?${new URLSearchParams({ name: q, count: '1', language: 'en', format: 'json' })}`);
    const results = (data.results as Array<Record<string, unknown>>) || [];
    if (!results.length) throw new ClimateError(`We could not find "${q}". Try a nearby larger town.`, 404);
    const r = results[0];
    return {
      name: String(r.name ?? q),
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      country: String(r.country ?? ''),
    };
  });
}

export function recommendations(weekRain: number, hotDays: number, coldNights: number, currentTemp: number | null): string[] {
  const tips: string[] = [];
  if (weekRain < 5) {
    tips.push('Dry week ahead (under 5 mm of rain expected). Increase irrigation and mulch around plants to hold soil moisture.');
  } else if (weekRain > 50) {
    tips.push('Heavy rain expected this week. Check drainage channels, stake young seedlings, and delay fertilizer application to avoid runoff.');
  } else {
    tips.push('Moderate rainfall expected. A good week for transplanting seedlings and applying fertilizer.');
  }
  if (hotDays >= 3) {
    tips.push('Several hot days above 30°C. Water early morning or late evening, and shade young dragon fruit plants to prevent sunburn.');
  }
  if (coldNights >= 3) {
    tips.push('Cold nights below 10°C expected. Protect sensitive crops with covers and delay planting warm-season crops.');
  }
  if (currentTemp !== null && currentTemp >= 35) {
    tips.push('It is very hot right now. Avoid field work in the midday sun and keep both workers and livestock hydrated.');
  }
  if (!tips.some((t) => t.startsWith('Heavy'))) {
    tips.push('Inspect leaves and fruit regularly this week — changing weather is when pests and disease appear. Use our Crop AI tool if you spot anything unusual.');
  }
  return tips;
}

const r1 = (v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : null);

export async function forecast(lat: unknown, lon: unknown) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
    throw new ClimateError('Invalid coordinates.', 400);
  }
  return cached(`wx:${la.toFixed(2)}:${lo.toFixed(2)}`, async () => {
    const params = new URLSearchParams({
      latitude: String(la),
      longitude: String(lo),
      current_weather: 'true',
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum',
      timezone: 'auto',
      forecast_days: '7',
    });
    const data = await getJson(`${FORECAST_URL}?${params}`);
    if (data.error) throw new ClimateError(String(data.reason || 'The weather service rejected the request.'));
    const current = (data.current_weather as Record<string, number>) || {};
    const daily = (data.daily as Record<string, Array<number | string | null>>) || {};
    const max = (daily.temperature_2m_max || []) as Array<number | null>;
    const min = (daily.temperature_2m_min || []) as Array<number | null>;
    const rain = (daily.precipitation_sum || []) as Array<number | null>;
    const dates = (daily.time || []) as string[];
    const days = dates.map((d, i) => ({ date: d, tempMax: r1(max[i]), tempMin: r1(min[i]), precipitation: r1(rain[i]) }));
    const weekRain = rain.reduce<number>((a, p) => a + (p ?? 0), 0);
    const hot = max.filter((t) => t !== null && t >= 30).length;
    const cold = min.filter((t) => t !== null && t <= 10).length;
    const currentTemp = typeof current.temperature === 'number' ? current.temperature : null;
    return {
      latitude: la,
      longitude: lo,
      current: { temperature: r1(current.temperature), windspeed: r1(current.windspeed) },
      forecast: days,
      weekRainMm: Math.round(weekRain * 10) / 10,
      weekHotDays: hot,
      weekColdNights: cold,
      recommendations: recommendations(weekRain, hot, cold, currentTemp),
    };
  });
}
