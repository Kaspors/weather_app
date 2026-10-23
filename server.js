// Weather MVP: blends forecasts from 4 weather providers into one "best" forecast.
// Zero dependencies — runs on Node 18+ (uses built-in fetch).
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const MOCK = process.env.MOCK === "1";
const PUBLIC = path.join(__dirname, "public");

// The four providers, all served through Open-Meteo's free API (no key needed).
const PROVIDERS = [
  { id: "ecmwf_ifs025", name: "ECMWF", origin: "European Centre" },
  { id: "gfs_seamless", name: "NOAA GFS", origin: "United States" },
  { id: "icon_seamless", name: "DWD ICON", origin: "Germany" },
  { id: "meteofrance_seamless", name: "Météo-France", origin: "France" },
];

const DAILY = ["weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum", "precipitation_probability_max", "wind_speed_10m_max"];
const CURRENT = ["temperature_2m", "apparent_temperature", "weather_code", "wind_speed_10m", "relative_humidity_2m"];

const cache = new Map();
const CACHE_MS = 15 * 60 * 1000;

const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const avg = (xs) => {
  const v = xs.filter((x) => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const round = (x, d = 0) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

// Most common weather code; on a tie, the more severe (higher) code wins.
function consensusCode(codes) {
  const counts = {};
  codes.filter((c) => c != null).forEach((c) => (counts[c] = (counts[c] || 0) + 1));
  const entries = Object.entries(counts).map(([c, n]) => [Number(c), n]);
  if (!entries.length) return null;
  entries.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  return entries[0][0];
}

function pick(obj, key, model) {
  return obj?.[`${key}_${model}`] ?? null;
}

function blend(raw) {
  const days = raw.daily.time.map((date, i) => {
    const per = PROVIDERS.map((p) => ({
      provider: p.name,
      code: pick(raw.daily, "weather_code", p.id)?.[i] ?? null,
      max: pick(raw.daily, "temperature_2m_max", p.id)?.[i] ?? null,
      min: pick(raw.daily, "temperature_2m_min", p.id)?.[i] ?? null,
      rain: pick(raw.daily, "precipitation_sum", p.id)?.[i] ?? null,
      rainChance: pick(raw.daily, "precipitation_probability_max", p.id)?.[i] ?? null,
      wind: pick(raw.daily, "wind_speed_10m_max", p.id)?.[i] ?? null,
    }));
    const maxes = per.map((p) => p.max).filter((x) => x != null);
    const spread = maxes.length ? Math.max(...maxes) - Math.min(...maxes) : null;
    return {
      date,
      code: consensusCode(per.map((p) => p.code)),
      max: round(avg(per.map((p) => p.max))),
      min: round(avg(per.map((p) => p.min))),
      rain: round(avg(per.map((p) => p.rain)), 1),
      rainChance: round(avg(per.map((p) => p.rainChance))),
      wind: round(avg(per.map((p) => p.wind))),
      // How much the providers agree: high when max temps are within ~2°.
      agreement: spread == null ? null : spread <= 2 ? "high" : spread <= 5 ? "medium" : "low",
      providers: per,
    };
  });

  const c = raw.current || {};
  const current = {
    temp: round(avg(PROVIDERS.map((p) => pick(c, "temperature_2m", p.id)))),
    feelsLike: round(avg(PROVIDERS.map((p) => pick(c, "apparent_temperature", p.id)))),
    code: consensusCode(PROVIDERS.map((p) => pick(c, "weather_code", p.id))),
    wind: round(avg(PROVIDERS.map((p) => pick(c, "wind_speed_10m", p.id)))),
    humidity: round(avg(PROVIDERS.map((p) => pick(c, "relative_humidity_2m", p.id)))),
  };
  if (current.temp == null) current.temp = days[0].max;
  if (current.code == null) current.code = days[0].code;

  return { timezone: raw.timezone, providers: PROVIDERS.map(({ name, origin }) => ({ name, origin })), current, days };
}

function mockRaw() {
  const daily = { time: [] };
  const current = {};
  const today = new Date();
  const codes = [1, 2, 3, 61, 0, 80, 2];
  PROVIDERS.forEach((p, k) => {
    DAILY.forEach((key) => (daily[`${key}_${p.id}`] = []));
    for (let i = 0; i < 7; i++) {
      daily[`weather_code_${p.id}`].push(k === 3 && i === 2 ? 63 : codes[i]);
      daily[`temperature_2m_max_${p.id}`].push(14 + i * 0.6 + k * 0.8);
      daily[`temperature_2m_min_${p.id}`].push(7 + i * 0.3 + k * 0.4);
      daily[`precipitation_sum_${p.id}`].push(codes[i] >= 61 ? 3 + k : 0);
      daily[`precipitation_probability_max_${p.id}`].push(codes[i] >= 61 ? 70 + k * 5 : 10);
      daily[`wind_speed_10m_max_${p.id}`].push(12 + k * 2);
    }
    current[`temperature_2m_${p.id}`] = 13 + k * 0.5;
    current[`apparent_temperature_${p.id}`] = 11 + k * 0.5;
    current[`weather_code_${p.id}`] = 2;
    current[`wind_speed_10m_${p.id}`] = 10;
    current[`relative_humidity_2m_${p.id}`] = 70;
  });
  for (let i = 0; i < 7; i++) daily.time.push(new Date(today.getTime() + i * 864e5).toISOString().slice(0, 10));
  return { timezone: "Europe/Copenhagen", daily, current };
}

async function getForecast(lat, lon) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

  let raw;
  if (MOCK) raw = mockRaw();
  else {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: lat, longitude: lon, timezone: "auto", forecast_days: 7,
      daily: DAILY.join(","), current: CURRENT.join(","),
      models: PROVIDERS.map((p) => p.id).join(","),
    });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Forecast API ${res.status}`);
    raw = await res.json();
  }
  const data = blend(raw);
  cache.set(key, { at: Date.now(), data });
  return data;
}

async function searchPlaces(q) {
  if (MOCK) return [{ name: "Copenhagen", country: "Denmark", lat: 55.68, lon: 12.57 }];
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: q, count: 6, language: "en" });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocoding API ${res.status}`);
  const json = await res.json();
  return (json.results || []).map((r) => ({ name: r.name, country: r.country, region: r.admin1, lat: r.latitude, lon: r.longitude }));
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/api/forecast") {
      const lat = Number(url.searchParams.get("lat"));
      const lon = Number(url.searchParams.get("lon"));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return sendJson(res, 400, { error: "lat and lon required" });
      return sendJson(res, 200, await getForecast(lat, lon));
    }
    if (url.pathname === "/api/search") {
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length < 2) return sendJson(res, 200, []);
      return sendJson(res, 200, await searchPlaces(q));
    }
    if (url.pathname === "/health") return sendJson(res, 200, { ok: true });

    // Static files
    const file = path.normalize(path.join(PUBLIC, url.pathname === "/" ? "index.html" : url.pathname));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(buf);
    });
  } catch (e) {
    console.error(e);
    sendJson(res, 502, { error: "Could not reach weather providers" });
  }
}).listen(PORT, () => console.log(`Weather app on :${PORT}${MOCK ? " (mock data)" : ""}`));
