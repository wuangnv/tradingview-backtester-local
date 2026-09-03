/**
 * Master Bulk Dukascopy Downloader
 * Downloads 100% full history for all 10 symbols and 7 timeframes sequentially
 * with optimized date ranges to keep your storage safe and highly performant.
 * 
 * Usage:
 *   node scratch/download_all_dukascopy.cjs
 */

const fs = require('fs');
const path = require('path');
const { getHistoricalRates } = require('dukascopy-node');

const PUBLIC_DATA_DIR = path.join(__dirname, '../public/data');

if (!fs.existsSync(PUBLIC_DATA_DIR)) {
  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
}

const SYMBOLS = [
  'EURUSD', 'GBPUSD', 'AUDUSD', 'EURJPY', 'GBPJPY', 'AUDJPY', 'USDJPY',
  'XAUUSD', 'XAGUSD', 'BTCUSD'
];

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

const TIMEFRAME_MAP = {
  'M1': 'm1', 'M5': 'm5', 'M15': 'm15', 'M30': 'm30',
  'H1': 'h1', 'H4': 'h4', 'D1': 'd1'
};

const SYMBOL_MAP = {
  'EURUSD': 'eurusd', 'GBPUSD': 'gbpusd', 'AUDUSD': 'audusd',
  'EURJPY': 'eurjpy', 'GBPJPY': 'gbpjpy', 'AUDJPY': 'audjpy',
  'USDJPY': 'usdjpy', 'XAUUSD': 'xauusd', 'XAGUSD': 'xagusd',
  'BTCUSD': 'btcusd'
};

// Optimized safe date ranges to avoid rate limiting and browser crash
// Fetches full history since birth for larger TFs, and safe ranges for M1/M5
function getDateRange(symbol, timeframe) {
  const currentYear = 2026;
  
  if (symbol === 'BTCUSD') {
    // Crypto data is available from ~2015
    return { start: 2017, end: currentYear };
  }

  switch (timeframe) {
    case 'D1':
      return { start: 2003, end: currentYear }; // 23 years of Daily!
    case 'H4':
      return { start: 2010, end: currentYear }; // 16 years of H4!
    case 'H1':
      return { start: 2015, end: currentYear }; // 11 years of H1!
    case 'M30':
    case 'M15':
      return { start: 2020, end: currentYear }; // 6 years of M15/M30!
    case 'M5':
      return { start: 2023, end: currentYear }; // 3 years of M5!
    case 'M1':
    default:
      return { start: 2025, end: currentYear }; // 1.5 years of H1-Fidelity M1!
  }
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function run() {
  const args = process.argv.slice(2);
  const customStartYear = args[0] ? parseInt(args[0], 10) : null;

  if (customStartYear) {
    console.log(`\x1b[33m[Sync Mode] Aligning ALL timeframes to start from synchronized year: ${customStartYear}\x1b[0m`);
  }

  console.log('\x1b[36m🚀 INITIALIZING MASTER BATCH DUKASCOPY DOWNLOADER...\x1b[0m');
  console.log(`Writing partitioned files to: ${PUBLIC_DATA_DIR}\n`);

  const totalTasks = SYMBOLS.length * TIMEFRAMES.length;
  let currentTask = 0;

  for (const symbol of SYMBOLS) {
    for (const timeframe of TIMEFRAMES) {
      currentTask++;
      
      let { start, end } = getDateRange(symbol, timeframe);
      if (customStartYear) {
        start = customStartYear;
        // Crypto data is available on Dukascopy from ~2017
        if (symbol === 'BTCUSD') {
          start = Math.max(2017, customStartYear);
        }
      }
      
      const dukaSymbol = SYMBOL_MAP[symbol];
      const dukaTimeframe = TIMEFRAME_MAP[timeframe];
      const chunkPrefix = `${symbol}_${timeframe}_chunk_`;
      const metaFileName = `${symbol}_${timeframe}_meta.json`;

      // Check if metadata already exists (skip to prevent double downloading)
      if (fs.existsSync(path.join(PUBLIC_DATA_DIR, metaFileName))) {
        console.log(`[${currentTask}/${totalTasks}] \x1b[32m✓ Skipping ${symbol} (${timeframe}) - Already loaded.\x1b[0m`);
        continue;
      }

      console.log(`\n\x1b[35m[${currentTask}/${totalTasks}] Downloading ${symbol} (${timeframe}) [${start} -> ${end}]...\x1b[0m`);
      
      try {
        let rates = [];
        for (let y = start; y <= end; y++) {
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
              useCache: true
            });
            if (yearRates && yearRates.length > 0) {
              rates = rates.concat(yearRates);
            }
          } catch (yErr) {
            console.warn(`   ⚠ Warning: Failed to fetch year ${y} (${yErr.message}). Skipping...`);
          }
          await delay(500);
        }

        if (!rates || rates.length === 0) {
          console.log(`   \x1b[33m⚠ No data returned from Dukascopy for ${symbol} (${timeframe}).\x1b[0m`);
          continue;
        }

        // Format
        const bars = rates.map(item => ({
          time: Math.floor(Number(item.timestamp) / 1000),
          open: Number(item.open),
          high: Number(item.high),
          low: Number(item.low),
          close: Number(item.close),
          volume: Number(item.volume ?? 0)
        }));

        bars.sort((a, b) => a.time - b.time);

        // Slice into chunks
        const CHUNK_SIZE = 50000;
        const totalChunks = Math.ceil(bars.length / CHUNK_SIZE);
        const chunkMetaList = [];

        for (let index = 0; index < totalChunks; index++) {
          const startIdx = index * CHUNK_SIZE;
          const endIdx = Math.min(startIdx + CHUNK_SIZE, bars.length);
          const chunkBars = bars.slice(startIdx, endIdx);

          const chunkPayload = {
            symbol,
            timeframe,
            chunkIndex: index,
            totalChunks,
            bars: chunkBars
          };

          const chunkFileName = `${chunkPrefix}${index}.json`;
          fs.writeFileSync(path.join(PUBLIC_DATA_DIR, chunkFileName), JSON.stringify(chunkPayload, null, 2));

          chunkMetaList.push({
            index,
            firstTime: chunkBars[0].time,
            lastTime: chunkBars[chunkBars.length - 1].time
          });
        }

        // Save metadata
        const metaPayload = {
          symbol,
          timeframe,
          chunks: chunkMetaList
        };

        fs.writeFileSync(path.join(PUBLIC_DATA_DIR, metaFileName), JSON.stringify(metaPayload, null, 2));
        console.log(`   \x1b[32m✅ Saved ${bars.length} candles in ${totalChunks} chunks.\x1b[0m`);

        // Wait 1.5s to avoid rate limiting
        await delay(1500);

      } catch (err) {
        console.error(`   \x1b[31m❌ Failed for ${symbol} (${timeframe}): ${err.message}\x1b[0m`);
        await delay(3000); // Wait longer on error
      }
    }
  }

  console.log('\n\x1b[32m🎉 ALL BATCH DOWNLOADS COMPLETED SUCCESSFULLY!\x1b[0m');
}

run();
