import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import compression from 'compression';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS for mobile app shells (Capacitor runs on local webview origins like localhost)
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Enable GZIP compression to shrink the large candle JSON chunks (shrinks size by 80-90%!)
app.use(compression({
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  },
  level: 6 // Balanced compression level (CPU speed vs compression ratio)
}));

// Serve static candles data directly from public/data with long-term caching
app.use('/data', express.static(path.join(__dirname, 'public/data'), {
  maxAge: '7d', // Cache chunks for 7 days in browser/webview client to reduce reload network traffic
  immutable: true
}));

// Serve built React UI static files
app.use(express.static(path.join(__dirname, 'dist')));

// Fallback to index.html for Single Page Application routing
app.get('/*splat', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n\x1b[32m==================================================\x1b[0m`);
  console.log(`\x1b[36m🚀 TVBacktester Production Server is running!\x1b[0m`);
  console.log(`--------------------------------------------------`);
  console.log(`Web Interface:   \x1b[33mhttp://localhost:${PORT}\x1b[0m`);
  console.log(`Remote Data API: \x1b[33mhttp://localhost:${PORT}/data\x1b[0m`);
  console.log(`GZIP Compression: \x1b[32mENABLED (High Performance)\x1b[0m`);
  console.log(`CORS Policy:      \x1b[32mENABLED (Mobile App Friendly)\x1b[0m`);
  console.log(`==================================================\n`);
});
