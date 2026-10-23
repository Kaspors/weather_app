const $ = (id) => document.getElementById(id);
const DEFAULT_PLACE = { name: "Copenhagen", lat: 55.68, lon: 12.57 };

let place = null;
let forecast = null;
let sunny = false;

// ---------- Illustrations (inline SVG, 100x100 canvas) ----------
const CLOUD = "M26 80 A14 14 0 0 1 28 52.5 A20 20 0 0 1 66 46 A16 16 0 0 1 76 80 Z";

const sun = (cx = 50, cy = 50, s = 1) => `
  <g transform="translate(${cx} ${cy}) scale(${s}) translate(-50 -50)">
    <circle cx="50" cy="50" r="44" fill="url(#g-glow)"/>
    <g class="spin" stroke="#ffc53d" stroke-width="5" stroke-linecap="round">
      ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="50" y1="15" x2="50" y2="22" transform="rotate(${a} 50 50)"/>`).join("")}
    </g>
    <circle cx="50" cy="50" r="21" fill="url(#g-sun)"/>
  </g>`;

const cloud = (dark = false, tx = 0, ty = 0, s = 1) =>
  `<path d="${CLOUD}" transform="translate(${tx} ${ty}) scale(${s})" fill="url(#${dark ? "g-cloud-dark" : "g-cloud"})" filter="url(#f-soft)"/>`;

const drops = () => [32, 50, 68].map((x, i) =>
  `<path class="drop" style="animation-delay:${i * 0.35}s" d="M${x} 84 q-4 6 0 9 q4 -3 0 -9z" fill="url(#g-rain)" transform="translate(0 0)"/>`).join("");

const flakes = () => [34, 50, 66].map((x, i) =>
  `<circle class="drop" style="animation-delay:${i * 0.4}s" cx="${x}" cy="88" r="3.5" fill="#fff"/>`).join("");

const ART = {
  sun: () => sun(),
  partly: () => sun(64, 38, 0.72) + cloud(false, -6, 6),
  cloud: () => cloud(true, 10, -8, 0.8) + cloud(false, -4, 4),
  rain: () => cloud(true, 0, -6) + drops(),
  storm: () => cloud(true, 0, -6) + `<path d="M52 72 L42 88 H50 L46 100 L60 82 H52 L56 72 Z" fill="url(#g-bolt)"/>`,
  snow: () => cloud(false, 0, -6) + flakes(),
  fog: () => cloud(false, 0, -10) + [80, 88, 96].map((y, i) =>
    `<line x1="${24 + i * 6}" y1="${y}" x2="${78 - i * 4}" y2="${y}" stroke="#fff" stroke-opacity=".8" stroke-width="4" stroke-linecap="round"/>`).join(""),
};

const svg = (kind) => `<svg viewBox="0 0 100 100" aria-hidden="true">${ART[kind]()}</svg>`;

// WMO weather code → illustration, sky palette and label
function describe(code) {
  if (code == null) return { kind: "cloud", sky: "cloudy", label: "—" };
  if (code === 0) return { kind: "sun", sky: "clear", label: "Clear" };
  if (code === 1) return { kind: "sun", sky: "clear", label: "Mostly Sunny" };
  if (code === 2) return { kind: "partly", sky: "clear", label: "Partly Cloudy" };
  if (code === 3) return { kind: "cloud", sky: "cloudy", label: "Cloudy" };
  if (code === 45 || code === 48) return { kind: "fog", sky: "fog", label: "Fog" };
  if (code >= 51 && code <= 57) return { kind: "rain", sky: "rain", label: "Drizzle" };
  if (code >= 61 && code <= 67) return { kind: "rain", sky: "rain", label: code >= 65 ? "Heavy Rain" : "Rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: "snow", sky: "snow", label: "Snow" };
  if (code >= 80 && code <= 82) return { kind: "rain", sky: "rain", label: "Showers" };
  if (code >= 95) return { kind: "storm", sky: "storm", label: "Thunderstorm" };
  return { kind: "cloud", sky: "cloudy", label: "Cloudy" };
}

// ---------- The gimmick: everything is sunny ----------
function sunnify(data) {
  return {
    ...data,
    current: { ...data.current, code: 0, temp: Math.max(data.current.temp ?? 0, 24), feelsLike: Math.max(data.current.feelsLike ?? 0, 25) },
    days: data.days.map((d) => ({
      ...d, code: 0, max: Math.max(d.max ?? 0, 24), min: Math.max(d.min ?? 0, 15), rain: 0, rainChance: 0,
      providers: d.providers.map((p) => ({ ...p, code: 0, max: Math.max(p.max ?? 0, 24), min: Math.max(p.min ?? 0, 15), rain: 0 })),
    })),
  };
}

// ---------- Rendering ----------
const deg = (x) => (x == null ? "--" : `${Math.round(x)}°`);
const dayName = (iso, i) => (i === 0 ? "Today" : new Date(iso + "T12:00").toLocaleDateString(undefined, { weekday: "short" }));

function render() {
  if (!forecast) return;
  const data = sunny ? sunnify(forecast) : forecast;
  const openDays = [...document.querySelectorAll(".day")].map((el) => el.classList.contains("open"));
  const now = describe(data.current.code);
  const today = data.days[0];

  document.body.dataset.sky = now.sky;
  document.body.classList.toggle("sunny-mode", sunny);
  $("heroArt").innerHTML = svg(now.kind);
  $("heroTemp").textContent = deg(data.current.temp);
  $("heroCond").textContent = sunny ? "Sunny. Obviously." : now.label;
  $("heroRange").textContent = `H:${deg(today.max)}  L:${deg(today.min)}`;

  $("stats").innerHTML = [
    ["Feels like", deg(data.current.feelsLike)],
    ["Rain", `${today.rainChance ?? 0}%`],
    ["Wind", data.current.wind == null ? "--" : `${data.current.wind} km/h`],
    ["Humidity", data.current.humidity == null ? "--" : `${data.current.humidity}%`],
  ].map(([l, v]) => `<div><div class="stat-label">${l}</div><div class="stat-value">${v}</div></div>`).join("");

  const lo = Math.min(...data.days.map((d) => d.min ?? Infinity));
  const hi = Math.max(...data.days.map((d) => d.max ?? -Infinity));
  const pct = (t) => ((t - lo) / (hi - lo || 1)) * 100;

  $("days").innerHTML = data.days.map((d, i) => {
    const desc = describe(d.code);
    const rain = d.rainChance >= 30 ? `${d.rainChance}%` : "";
    const providers = d.providers.map((p) => `
      <div class="prov"><span>${p.provider}</span>${svg(describe(p.code).kind)}
        <span><b>${deg(p.max)}</b> / ${deg(p.min)}</span><span>${p.rain ?? 0} mm</span></div>`).join("");
    const agree = sunny ? "All providers agree: sunshine." : d.agreement ? `Provider agreement: ${d.agreement}` : "";
    return `
      <li class="day${openDays[i] ? " open" : ""}">
        <button class="day-row" aria-expanded="${!!openDays[i]}">
          <span class="day-name">${dayName(d.date, i)}</span>
          <span class="day-icon">${svg(desc.kind)}</span>
          <span class="day-rain">${rain}</span>
          <span class="day-temps">
            <span class="lo">${deg(d.min)}</span>
            <span class="bar"><i style="left:${pct(d.min)}%;right:${100 - pct(d.max)}%"></i></span>
            <span class="hi">${deg(d.max)}</span>
          </span>
        </button>
        <div class="detail">${providers}<div class="agree">${agree}</div></div>
      </li>`;
  }).join("");

  $("providers").innerHTML = data.providers.map((p) => `<span class="chip">${p.name} <small>${p.origin}</small></span>`).join("");
}

$("days").addEventListener("click", (e) => {
  const row = e.target.closest(".day-row");
  if (!row) return;
  const open = row.parentElement.classList.toggle("open");
  row.setAttribute("aria-expanded", open);
});

$("sunnyBtn").addEventListener("click", () => {
  sunny = !sunny;
  $("sunnyBtn").setAttribute("aria-pressed", sunny);
  $("sunnyBtn").querySelector(".sunny-label").textContent = sunny ? "Back to reality" : "Make it sunny";
  render();
  $("heroArt").classList.remove("pop");
  void $("heroArt").offsetWidth;
  $("heroArt").classList.add("pop");
});

// ---------- Data ----------
async function load(p) {
  place = p;
  try { localStorage.setItem("place", JSON.stringify(p)); } catch {}
  $("placeName").textContent = p.name;
  $("error").hidden = true;
  try {
    const res = await fetch(`/api/forecast?lat=${p.lat}&lon=${p.lon}`);
    if (!res.ok) throw new Error((await res.json()).error);
    forecast = await res.json();
    render();
  } catch (e) {
    $("error").textContent = `Couldn't load the forecast. ${e.message || ""}`;
    $("error").hidden = false;
  }
}

function locate() {
  if (!navigator.geolocation) return load(DEFAULT_PLACE);
  navigator.geolocation.getCurrentPosition(
    (pos) => load({ name: "My Location", lat: +pos.coords.latitude.toFixed(3), lon: +pos.coords.longitude.toFixed(3) }),
    () => load(place || DEFAULT_PLACE),
    { timeout: 8000 },
  );
}

// ---------- Location sheet ----------
const openSheet = () => { $("sheet").hidden = false; $("searchInput").value = ""; $("results").innerHTML = ""; $("searchInput").focus(); };
const closeSheet = () => { $("sheet").hidden = true; };
$("placeBtn").addEventListener("click", openSheet);
$("sheetClose").addEventListener("click", closeSheet);
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) closeSheet(); });
$("locateBtn").addEventListener("click", () => { closeSheet(); locate(); });

let searchTimer;
$("searchInput").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  searchTimer = setTimeout(async () => {
    if (q.length < 2) return ($("results").innerHTML = "");
    const results = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => []);
    $("results").innerHTML = results.map((r, i) =>
      `<li data-i="${i}">${r.name} <small>${[r.region, r.country].filter(Boolean).join(", ")}</small></li>`).join("");
    $("results").onclick = (ev) => {
      const li = ev.target.closest("li");
      if (!li) return;
      const r = results[li.dataset.i];
      closeSheet();
      load({ name: r.name, lat: r.lat, lon: r.lon });
    };
  }, 250);
});

// ---------- Start ----------
let saved = null;
try { saved = JSON.parse(localStorage.getItem("place")); } catch {}
if (saved) load(saved); else locate();
