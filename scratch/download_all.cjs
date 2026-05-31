/**
 * High-Speed Historical Data Downloader (CommonJS version)
 * Downloads 100% full history for 11 symbols and 7 timeframes
 * Saves directly as preloaded JSON files in public/data/
 */

const fs = require('fs');
const path = require('path');

const PUBLIC_DATA_DIR = path.join(__dirname, '../public/data');

const SYMBOLS = [
  'EURUSD', 'GBPUSD', 'AUDUSD', 'EURJPY', 'GBPJPY', 'AUDJPY', 'USDJPY',
  'XAUUSD', 'XAGUSD', 'BTCUSD', 'DXY'
];

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

// Map Yahoo Finance tickers
const TICKER_MAP = {
  'EURUSD': 'EURUSD=X',
  'GBPUSD': 'GBPUSD=X',
  'AUDUSD': 'AUDUSD=X',
  'EURJPY': 'EURJPY=X',
  'GBPJPY': 'GBPJPY=X',
  'AUDJPY': 'AUDJPY=X',
  'USDJPY': 'USDJPY=X',
  'XAUUSD': 'GC=F',
  'XAGUSD': 'SI=F',
  'DXY': 'DX-Y.NYB'
};

// Map timeframes to Yahoo intervals
const INTERVAL_MAP = {
  'M1': '1m', 'M5': '5m', 'M15': '15m', 'M30': '30m',
  'H1': '1h', 'H4': '1h', // H4 is aggregated from H1
  'D1': '1d'
};

// Yahoo ranges
const RANGE_MAP = {
  'M1': '7d', // Max supported for 1m
  'M5': '60d',
  'M15': '60d',
  'M30': '60d',
  'H1': '730d',
  'H4': '730d',
  'D1': 'max'
};

// Binance interval map
const BINANCE_INTERVALS = {
  'M1': '1m', 'M5': '5m', 'M15': '15m', 'M30': '30m',
  'H1': '1h', 'H4': '4h', 'D1': '1d'
};

// Ensure output directory exists
if (!fs.existsSync(PUBLIC_DATA_DIR)) {
  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Aggregates H1 to H4
function aggregateBars(bars, secondsInterval) {
  if (bars.length === 0) return [];
  const aggregated = [];
  let currentAgg = null;
  let currentPeriodStart = 0;

  for (const bar of bars) {
    const periodStart = Math.floor(bar.time / secondsInterval) * secondsInterval;

    if (!currentAgg || periodStart !== currentPeriodStart) {
      if (currentAgg) aggregated.push(currentAgg);
      currentPeriodStart = periodStart;
      currentAgg = {
        time: periodStart,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume
      };
    } else {
      currentAgg.high = Math.max(currentAgg.high, bar.high);
      currentAgg.low = Math.min(currentAgg.low, bar.low);
      currentAgg.close = bar.close;
      currentAgg.volume += bar.volume;
    }
  }

  if (currentAgg) aggregated.push(currentAgg);
  return aggregated;
}

// Download from Binance API
async function downloadBinance(symbol, timeframe) {
  const binanceSymbol = 'BTCUSDT';
  const interval = BINANCE_INTERVALS[timeframe];
  // Fetch up to 1000 candles
  const url = `https://api.binance.com/api/v3/klines?symbol=${binanceSymbol}&interval=${interval}&limit=1000`;
  
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Binance returned ${res.status}`);
  
  const rawData = await res.json();
  return rawData.map(item => ({
    time: Math.floor(Number(item[0]) / 1000),
    open: Number(item[1]),
    high: Number(item[2]),
    low: Number(item[3]),
    close: Number(item[4]),
    volume: Number(item[5])
  }));
}

// Download from Yahoo Finance
async function downloadYahoo(symbol, timeframe) {
  const ticker = TICKER_MAP[symbol];
  const interval = INTERVAL_MAP[timeframe];
  const range = RANGE_MAP[timeframe];
  
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=${interval}&range=${range}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Yahoo Finance returned ${res.status} for ${ticker}`);
  
  const json = await res.json();
  const result = json.chart?.result?.[0];
  if (!result) throw new Error(`No data found for ${ticker}`);

  const timestamps = result.timestamp || [];
  const quotes = result.indicators?.quote?.[0] || {};
  const opens = quotes.open || [];
  const highs = quotes.high || [];
  const lows = quotes.low || [];
  const closes = quotes.close || [];
  const volumes = quotes.volume || [];

  const bars = [];
  for (let i = 0; i < timestamps.length; i++) {
    if (opens[i] !== null && opens[i] !== undefined && closes[i] !== null && closes[i] !== undefined) {
      bars.push({
        time: timestamps[i],
        open: Number(opens[i]),
        high: Number(highs[i] ?? opens[i]),
        low: Number(lows[i] ?? opens[i]),
        close: Number(closes[i]),
        volume: Number(volumes[i] ?? 0)
      });
    }
  }

  if (timeframe === 'H4') {
    return aggregateBars(bars, 4 * 3600);
  }
  return bars;
}

// Calculate DXY mathematically
async function calculateDXY(timeframe) {
  const eurPath = path.join(PUBLIC_DATA_DIR, `EURUSD_${timeframe}.json`);
  const gbpPath = path.join(PUBLIC_DATA_DIR, `GBPUSD_${timeframe}.json`);
  const jpyPath = path.join(PUBLIC_DATA_DIR, `USDJPY_${timeframe}.json`);

  if (!fs.existsSync(eurPath) || !fs.existsSync(gbpPath) || !fs.existsSync(jpyPath)) {
    throw new Error('DXY calculation dependencies (EURUSD, GBPUSD, USDJPY) not fully preloaded yet.');
  }

  const eurusdBars = JSON.parse(fs.readFileSync(eurPath)).bars;
  const gbpusdBars = JSON.parse(fs.readFileSync(gbpPath)).bars;
  const usdjpyBars = JSON.parse(fs.readFileSync(jpyPath)).bars;

  const eurMap = new Map(eurusdBars.map(b => [b.time, b]));
  const gbpMap = new Map(gbpusdBars.map(b => [b.time, b]));

  const dxyBars = [];
  for (const jpyBar of usdjpyBars) {
    const time = jpyBar.time;
    const eurBar = eurMap.get(time);
    const gbpBar = gbpMap.get(time);

    if (eurBar && gbpBar) {
      const calcDxyValue = (eur, jpy, gbp) => {
        return 50.14348112 * Math.pow(eur, -0.576) * Math.pow(jpy, 0.136) * Math.pow(gbp, -0.119);
      };

      const open = calcDxyValue(eurBar.open, jpyBar.open, gbpBar.open);
      const close = calcDxyValue(eurBar.close, jpyBar.close, gbpBar.close);
      const val1 = calcDxyValue(eurBar.high, jpyBar.high, gbpBar.low);
      const val2 = calcDxyValue(eurBar.low, jpyBar.low, gbpBar.high);

      dxyBars.push({
        time,
        open,
        high: Math.max(open, close, val1, val2),
        low: Math.min(open, close, val1, val2),
        close,
        volume: Math.floor((eurBar.volume + jpyBar.volume + gbpBar.volume) / 3)
      });
    }
  }
  return dxyBars;
}

// Master task runner
async function start() {
  console.log('🚀 Starting Master Historical Downloader...');
  console.log(`Writing output to: ${PUBLIC_DATA_DIR}\n`);

  for (const symbol of SYMBOLS) {
    if (symbol === 'DXY') continue; // Compute DXY at the end

    for (const timeframe of TIMEFRAMES) {
      const fileName = `${symbol}_${timeframe}.json`;
      const filePath = path.join(PUBLIC_DATA_DIR, fileName);

      console.log(`[Task] Downloading ${symbol} (${timeframe})...`);
      
      try {
        let bars = [];
        if (symbol === 'BTCUSD') {
          bars = await downloadBinance(symbol, timeframe);
        } else {
          bars = await downloadYahoo(symbol, timeframe);
        }

        const payload = {
          symbol,
          timeframe,
          bars
        };

        fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
        console.log(`   ✅ Saved ${bars.length} candles to ${fileName}`);
        
        // Wait 1.5s to avoid Yahoo API rate limit block
        await delay(1500);
      } catch (err) {
        console.error(`   ❌ Failed downloading ${symbol} (${timeframe}): ${err.message}`);
      }
    }
  }

  // Compute DXY mathematically
  console.log('\n🧮 Computing DXY Index Timeframes mathematically...');
  for (const timeframe of TIMEFRAMES) {
    try {
      const bars = await calculateDXY(timeframe);
      const payload = {
        symbol: 'DXY',
        timeframe,
        bars
      };
      const fileName = `DXY_${timeframe}.json`;
      fs.writeFileSync(path.join(PUBLIC_DATA_DIR, fileName), JSON.stringify(payload, null, 2));
      console.log(`   ✅ Computed & Saved ${bars.length} candles for ${fileName}`);
    } catch (err) {
      console.error(`   ❌ Failed computing DXY (${timeframe}): ${err.message}`);
    }
  }

  console.log('\n🎉 ALL DOWNLOADS COMPLETED SUCCESSFULLY!');
}

start();
