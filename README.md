# weather_app

A mobile-first weather app that blends forecasts from **4 weather providers** into one "best" forecast.

- **Providers:** ECMWF (Europe), NOAA GFS (USA), DWD ICON (Germany) and Météo-France. All four come through the free [Open-Meteo](https://open-meteo.com) API, so no API keys are needed.
- **Best forecast:** temperature, rain and wind are averaged across the four. The weather icon is the one most providers agree on. Tap a day to see each provider and how closely they agree.
- **☀️ Make it sunny:** a button that turns every day sunny. Just for fun.
- Location comes from GPS or a city search. It can be added to the iPhone home screen.

## Run locally

```bash
npm start        # real data, http://localhost:3000
npm run dev      # mock data (no internet needed)
```

Zero dependencies; needs Node 18+.

## Deploy on Railway

1. In Railway: **New Project → Deploy from GitHub repo → kaspors/weather_app**.
2. Railway detects Node, runs `npm start` and health-checks `/health` (see `railway.json`).
3. Under **Settings → Networking**, click **Generate Domain** and open it on your phone.
