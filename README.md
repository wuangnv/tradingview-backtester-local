# wuangvibebacktest

TradingView-style backtester for web and Capacitor mobile. Candle data is loaded lazily from fixed Dukascopy chunks, usually hosted outside the app bundle on Backblaze B2.

## Local Run

```bash
npm install
npm run dev
```

For production preview:

```bash
npm run build
npm run preview
```

The build script temporarily moves `public/data` out of the Vite build and restores it afterwards, so the 5GB+ local dataset is not copied into `dist`.

## Data Hosting

Create `.env` from `.env.example`:

```bash
VITE_DATA_BASE_URL=https://your-public-backblaze-url
```

The app will request files like:

```text
{VITE_DATA_BASE_URL}/data/EURUSD_H1_meta.json
{VITE_DATA_BASE_URL}/data/EURUSD_H1_chunk_0.json
```

If `VITE_DATA_BASE_URL` is empty, the app falls back to `/data/...`, which works with the included Express server while `public/data` exists locally.

## Deploy

Vercel settings:

- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `VITE_DATA_BASE_URL`

Large local folders are excluded by `.vercelignore`.

## Mobile

```bash
npm run build
npx cap sync
```

Then open `android/` or `ios/` with the native IDE.
