/**
 * Premium Dukascopy High-Fidelity Historical Data Downloader
 * Downloads historical OHLC data directly from Dukascopy's servers, nices it,
 * and saves it into public/data/ as preloaded JSON files for instant DB import.
 * 
 * Usage:
 *   node scratch/download_dukascopy.cjs <SYMBOL> <TIMEFRAME> <START_YEAR> <END_YEAR>
 * 
 * Examples:
 *   node scratch/download_dukascopy.cjs EURUSD H1 2015 2026   (11 years of H1 data!)
 *   node scratch/download_dukascopy.cjs XAUUSD D1 2005 2026   (21 years of Daily Gold data!)
 *   node scratch/download_dukascopy.cjs GBPUSD M15 2024 2026  (2 years of M15 data!)
 */

const fs = require('fs');
const path = require('path');
const { getHistoricalRates } = require('dukascopy-node');

const PUBLIC_DATA_DIR = path.join(__dirname, '../public/data');

// Ensure output directory exists
if (!fs.existsSync(PUBLIC_DATA_DIR)) {
  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
}

// Map app timeframes to dukascopy-node timeframe identifiers
const TIMEFRAME_MAP = {
  'M1': 'm1',
  'M5': 'm5',
  'M15': 'm15',
  'M30': 'm30',
  'H1': 'h1',
  'H4': 'h4',
  'D1': 'd1'
};

// Map app symbols to Dukascopy instrument names
const SYMBOL_MAP = {
  'EURUSD': 'eurusd',
  'GBPUSD': 'gbpusd',
  'AUDUSD': 'audusd',
  'EURJPY': 'eurjpy',
  'GBPJPY': 'gbpjpy',
  'AUDJPY': 'audjpy',
  'USDJPY': 'usdjpy',
  'XAUUSD': 'xauusd',
  'XAGUSD': 'xagusd',
  'BTCUSD': 'btcusd'
};

async function download() {
  const args = process.argv.slice(2);
  
  if (args.length < 1) {
    console.log(`
\x1b[36mPremium Dukascopy Data Downloader\x1b[0m
----------------------------------
Usage:
  node scratch/download_dukascopy.cjs <SYMBOL> <TIMEFRAME> <START_YEAR> [END_YEAR]

Available Symbols:
  ${Object.keys(SYMBOL_MAP).join(', ')}

Available Timeframes:
  ${Object.keys(TIMEFRAME_MAP).join(', ')}

Examples:
  node scratch/download_dukascopy.cjs EURUSD H1 2015 2026
  node scratch/download_dukascopy.cjs XAUUSD D1 2005 2026
  node scratch/download_dukascopy.cjs GBPUSD M5 2025 2026
`);
    process.exit(0);
  }

  const rawSymbol = args[0].toUpperCase();
  const rawTimeframe = (args[1] || 'H1').toUpperCase();
  const startYear = parseInt(args[2] || '2023', 10);
  const endYear = parseInt(args[3] || '2026', 10);

  // Validation
  const dukaSymbol = SYMBOL_MAP[rawSymbol];
  const dukaTimeframe = TIMEFRAME_MAP[rawTimeframe];

  if (!dukaSymbol) {
    console.error(`\x1b[31mError: Symbol "${rawSymbol}" is not supported.\x1b[0m`);
    process.exit(1);
  }

  if (!dukaTimeframe) {
    console.error(`\x1b[31mError: Timeframe "${rawTimeframe}" is not supported.\x1b[0m`);
    process.exit(1);
  }

  console.log(`\n\x1b[35m[Dukascopy Downloader] Initializing task...\x1b[0m`);
  console.log(`-----------------------------------------------`);
  console.log(`Asset:       \x1b[36m${rawSymbol}\x1b[0m (Dukascopy ID: ${dukaSymbol})`);
  console.log(`Timeframe:   \x1b[36m${rawTimeframe}\x1b[0m (Dukascopy ID: ${dukaTimeframe})`);
  console.log(`Date Range:  \x1b[32m01/01/${startYear} -> 01/06/${endYear}\x1b[0m`);
  console.log(`Destination: \x1b[33mpublic/data/${rawSymbol}_${rawTimeframe}.json\x1b[0m`);
  console.log(`-----------------------------------------------`);

  if (rawTimeframe === 'M1' && (endYear - startYear > 2)) {
    console.log(`\x1b[33m[Warning] Downloading more than 2 years of M1 data might exceed browser storage limits (~500,000 bars per year). Proceeding...\x1b[0m`);
  }

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

  try {
    console.log(`⏳ Fetching data from Dukascopy servers... (This can take up to a minute for large ranges)`);
    
    let rates = [];
    for (let y = startYear; y <= endYear; y++) {
      console.log(`   ⏳ Fetching Year ${y}...`);
      try {
        const yearRates = await getHistoricalRates({
          instrument: dukaSymbol,
          dates: {
            from: new Date(`${y}-01-01T00:00:00Z`),
            to: new Date(`${y}-12-31T23:59:59Z`)
          },
          timeframe: dukaTimeframe,
          format: 'json',
          useCache: true // Enable caching to speed up retries
        });
        if (yearRates && yearRates.length > 0) {
          rates = rates.concat(yearRates);
        }
      } catch (yearErr) {
        console.warn(`   ⚠ Warning: Failed to fetch year ${y} (${yearErr.message}). Skipping...`);
      }
      await delay(500);
    }

    if (!rates || rates.length === 0) {
      throw new Error('Dukascopy returned an empty list of candles.');
    }

    console.log(`\x1b[32m✓ Download completed! Received ${rates.length} raw candles.\x1b[0m`);
    console.log(`⏳ Formatting rates to app database standard...`);

    // Format rates to fit TVBacktester Bar standard
    // Dukascopy JSON format returns fields: { timestamp, open, high, low, close, volume }
    const bars = rates.map(item => ({
      time: Math.floor(Number(item.timestamp) / 1000), // convert ms to seconds
      open: Number(item.open),
      high: Number(item.high),
      low: Number(item.low),
      close: Number(item.close),
      volume: Number(item.volume ?? 0)
    }));

    // Ensure sorted chronologically
    bars.sort((a, b) => a.time - b.time);

    const CHUNK_SIZE = 50000;
    const totalChunks = Math.ceil(bars.length / CHUNK_SIZE);
    
    console.log(`⏳ Partitioning ${bars.length} candles into ${totalChunks} chunks of ${CHUNK_SIZE} bars each...`);

    const chunkMetaList = [];

    for (let index = 0; index < totalChunks; index++) {
      const startIdx = index * CHUNK_SIZE;
      const endIdx = Math.min(startIdx + CHUNK_SIZE, bars.length);
      const chunkBars = bars.slice(startIdx, endIdx);

      const chunkPayload = {
        symbol: rawSymbol,
        timeframe: rawTimeframe,
        chunkIndex: index,
        totalChunks,
        bars: chunkBars
      };

      const chunkFileName = `${rawSymbol}_${rawTimeframe}_chunk_${index}.json`;
      fs.writeFileSync(path.join(PUBLIC_DATA_DIR, chunkFileName), JSON.stringify(chunkPayload, null, 2));

      chunkMetaList.push({
        index,
        firstTime: chunkBars[0].time,
        lastTime: chunkBars[chunkBars.length - 1].time
      });

      console.log(`   📦 Saved Chunk ${index}/${totalChunks - 1} (${chunkBars.length} candles) -> ${chunkFileName}`);
    }

    // Save metadata file
    const metaPayload = {
      symbol: rawSymbol,
      timeframe: rawTimeframe,
      chunks: chunkMetaList
    };

    const metaFileName = `${rawSymbol}_${rawTimeframe}_meta.json`;
    fs.writeFileSync(path.join(PUBLIC_DATA_DIR, metaFileName), JSON.stringify(metaPayload, null, 2));
    
    console.log(`\n\x1b[32m🎉 SUCCESS! Stored total ${bars.length} candles across ${totalChunks} chunks.\x1b[0m`);
    console.log(`\x1b[32m✓ Meta index saved to ${metaFileName}.\x1b[0m`);
    console.log(`👉 In the app, select \x1b[36m${rawSymbol}\x1b[0m and \x1b[36m${rawTimeframe}\x1b[0m. Loading will be 100% automatic!\n`);

  } catch (err) {
    console.error(`\x1b[31m❌ Failed to download from Dukascopy: ${err.message}\x1b[0m\n`);
    process.exit(1);
  }
}

download();
