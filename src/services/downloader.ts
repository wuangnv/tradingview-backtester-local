import { dbService } from './database';
import type { Bar } from './database';

export interface DownloadProgress {
  status: 'idle' | 'downloading' | 'processing' | 'done' | 'error';
  progress: number; // 0 to 100
  message: string;
}

export const downloaderService = {
  /**
   * Imports a preloaded JSON file from public/data folder into IndexedDB
   */
  async preloadLocalData(
    symbol: string,
    timeframe: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<Bar[]> {
    const sym = symbol.toUpperCase();
    const tf = timeframe.toUpperCase();

    if (onProgress) {
      onProgress({ status: 'downloading', progress: 20, message: `Loading preloaded file for ${sym} (${tf})...` });
    }

    try {
      const filePath = `/data/${sym}_${tf}.json`;
      const response = await fetch(filePath);

      if (!response.ok) {
        throw new Error(`File ${filePath} not found on server. Make sure it is preloaded.`);
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 60, message: `Parsing JSON data...` });
      }

      const result = await response.json();
      let bars: Bar[] = [];

      // Structure check (check if wrapped in {"bars": [...]})
      if (result.bars && Array.isArray(result.bars)) {
        bars = result.bars;
      } else if (Array.isArray(result)) {
        bars = result;
      } else {
        throw new Error('Unsupported JSON format. Must be an array or { bars: [...] }');
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 80, message: `Storing ${bars.length} candles locally...` });
      }

      await dbService.saveCandles(sym, tf, bars);

      if (onProgress) {
        onProgress({ status: 'done', progress: 100, message: `Successfully loaded ${bars.length} bars into Local DB.` });
      }

      return bars;
    } catch (err: any) {
      console.error('[Downloader] preloadLocalData error:', err);
      if (onProgress) {
        onProgress({ status: 'error', progress: 100, message: `Error preloading: ${err.message}` });
      }
      throw err;
    }
  },

  /**
   * Downloads crypto historical bars from Binance
   */
  async downloadBinance(
    symbol: string,
    timeframe: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<Bar[]> {
    const sym = symbol.toUpperCase();
    const tf = timeframe.toUpperCase();

    if (onProgress) {
      onProgress({ status: 'downloading', progress: 10, message: `Connecting to Binance API...` });
    }

    // Map timeframes to Binance intervals
    const intervalMap: Record<string, string> = {
      'M1': '1m', 'M5': '5m', 'M15': '15m', 'M30': '30m',
      'H1': '1h', 'H4': '4h', 'D1': '1d'
    };

    const interval = intervalMap[tf] || '1h';
    const binanceSymbol = sym === 'BTCUSD' ? 'BTCUSDT' : `${sym}T`;

    try {
      // Fetch maximum 1000 bars from Binance
      const url = `https://api.binance.com/api/v3/klines?symbol=${binanceSymbol}&interval=${interval}&limit=1000`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Binance API returned status: ${res.status}`);
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 50, message: `Parsing candles...` });
      }

      const rawData = await res.json();
      if (!Array.isArray(rawData)) {
        throw new Error('Invalid Binance API response format.');
      }

      const bars: Bar[] = rawData.map((item: any) => ({
        time: Math.floor(Number(item[0]) / 1000), // Open time in seconds
        open: Number(item[1]),
        high: Number(item[2]),
        low: Number(item[3]),
        close: Number(item[4]),
        volume: Number(item[5])
      }));

      if (onProgress) {
        onProgress({ status: 'processing', progress: 80, message: `Caching ${bars.length} candles to IndexedDB...` });
      }

      await dbService.saveCandles(sym, tf, bars);

      if (onProgress) {
        onProgress({ status: 'done', progress: 100, message: `Successfully loaded ${bars.length} Binance bars.` });
      }

      return bars;
    } catch (err: any) {
      console.error('[Downloader] downloadBinance error:', err);
      if (onProgress) {
        onProgress({ status: 'error', progress: 100, message: `Binance Error: ${err.message}` });
      }
      throw err;
    }
  },

  /**
   * Downloads Forex / Metals / Index data from Yahoo Finance
   */
  async downloadYahoo(
    symbol: string,
    timeframe: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<Bar[]> {
    const sym = symbol.toUpperCase();
    const tf = timeframe.toUpperCase();

    if (onProgress) {
      onProgress({ status: 'downloading', progress: 10, message: `Requesting Yahoo Finance...` });
    }

    // Map Yahoo Finance tickers
    const tickerMap: Record<string, string> = {
      'EURUSD': 'EURUSD=X',
      'GBPUSD': 'GBPUSD=X',
      'AUDUSD': 'AUDUSD=X',
      'EURJPY': 'EURJPY=X',
      'GBPJPY': 'GBPJPY=X',
      'AUDJPY': 'AUDJPY=X',
      'XAUUSD': 'GC=F', // Spot or Futures
      'XAGUSD': 'SI=F',
      'DXY': 'DX-Y.NYB',
      'USDJPY': 'USDJPY=X'
    };

    const ticker = tickerMap[sym] || `${sym}=X`;

    // Map timeframes
    const intervalMap: Record<string, string> = {
      'M1': '1m', 'M5': '5m', 'M15': '15m', 'M30': '30m',
      'H1': '1h', 'H4': '1h', // Yahoo doesn't support 4h directly easily, we fetch 1h and we aggregate later if needed, or query 1h
      'D1': '1d'
    };

    const interval = intervalMap[tf] || '1d';
    // Choose appropriate range to get good history
    const rangeMap: Record<string, string> = {
      'M1': '7d', // Yahoo only supports M1 up to 7 days
      'M5': '60d',
      'M15': '60d',
      'M30': '60d',
      'H1': '730d',
      'H4': '730d',
      'D1': 'max'
    };
    const range = rangeMap[tf] || '1mo';

    try {
      const rawUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=${interval}&range=${range}`;
      // On Web, route through a fast CORS proxy
      // Check if running on Capacitor (which has capacitor in global or uses file://)
      const isMobile = window.location.protocol === 'file:' || (window as any).Capacitor;
      const url = isMobile 
        ? rawUrl 
        : `https://corsproxy.io/?url=${encodeURIComponent(rawUrl)}`;

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Yahoo Finance API returned status: ${res.status}`);
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 50, message: `Decoding Yahoo response...` });
      }

      const json = await res.json();
      const result = json.chart?.result?.[0];
      if (!result) {
        throw new Error('No historical data found in Yahoo Finance response.');
      }

      const timestamps = result.timestamp || [];
      const quotes = result.indicators?.quote?.[0] || {};
      const opens = quotes.open || [];
      const highs = quotes.high || [];
      const lows = quotes.low || [];
      const closes = quotes.close || [];
      const volumes = quotes.volume || [];

      const bars: Bar[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        // Filter out nulls
        if (
          opens[i] !== null && opens[i] !== undefined &&
          closes[i] !== null && closes[i] !== undefined
        ) {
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

      // If timeframe is H4, we can aggregate H1 bars into H4
      let processedBars = bars;
      if (tf === 'H4') {
        processedBars = this.aggregateBars(bars, 4 * 3600);
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 80, message: `Caching ${processedBars.length} candles locally...` });
      }

      await dbService.saveCandles(sym, tf, processedBars);

      if (onProgress) {
        onProgress({ status: 'done', progress: 100, message: `Successfully loaded ${processedBars.length} Yahoo bars.` });
      }

      return processedBars;
    } catch (err: any) {
      console.error('[Downloader] downloadYahoo error:', err);
      if (onProgress) {
        onProgress({ status: 'error', progress: 100, message: `Yahoo Error: ${err.message}` });
      }
      throw err;
    }
  },

  /**
   * Helper to aggregate candles (e.g. H1 to H4)
   */
  aggregateBars(bars: Bar[], secondsInterval: number): Bar[] {
    if (bars.length === 0) return [];
    
    const aggregated: Bar[] = [];
    let currentAgg: Bar | null = null;
    let currentPeriodStart = 0;

    for (const bar of bars) {
      const periodStart = Math.floor(bar.time / secondsInterval) * secondsInterval;

      if (!currentAgg || periodStart !== currentPeriodStart) {
        if (currentAgg) {
          aggregated.push(currentAgg);
        }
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

    if (currentAgg) {
      aggregated.push(currentAgg);
    }

    return aggregated;
  },

  /**
   * Calculates DXY (US Dollar Index) based on major currency pairs
   * Weightings: EURUSD 57.6%, USDJPY 13.6%, GBPUSD 11.9%
   * We approximate DXY = 50.143 * (EURUSD^-0.576) * (USDJPY^0.136) * (GBPUSD^-0.119)
   */
  async calculateDXY(
    timeframe: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<Bar[]> {
    const tf = timeframe.toUpperCase();

    if (onProgress) {
      onProgress({ status: 'processing', progress: 10, message: 'Reading EURUSD, GBPUSD, and USDJPY data...' });
    }

    try {
      const eurusdBars = await dbService.getCandles('EURUSD', tf);
      const gbpusdBars = await dbService.getCandles('GBPUSD', tf);
      const usdjpyBars = await dbService.getCandles('USDJPY', tf);

      if (eurusdBars.length === 0 || gbpusdBars.length === 0 || usdjpyBars.length === 0) {
        throw new Error(
          'EURUSD, GBPUSD, and USDJPY datasets must all be loaded in IndexedDB before calculating mathematical DXY!'
        );
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 40, message: 'Aligning timestamps...' });
      }

      // Map by time for quick lookup
      const eurMap = new Map(eurusdBars.map(b => [b.time, b]));
      const gbpMap = new Map(gbpusdBars.map(b => [b.time, b]));

      const dxyBars: Bar[] = [];

      for (const jpyBar of usdjpyBars) {
        const time = jpyBar.time;
        const eurBar = eurMap.get(time);
        const gbpBar = gbpMap.get(time);

        if (eurBar && gbpBar) {
          // Calculate DXY components for Open, High, Low, Close
          const calcDxyValue = (eur: number, jpy: number, gbp: number) => {
            // Formula: 50.14348112 * (EURUSD^-0.576) * (USDJPY^0.136) * (GBPUSD^-0.119)
            // Normalized to fit historical levels
            return 50.14348112 * Math.pow(eur, -0.576) * Math.pow(jpy, 0.136) * Math.pow(gbp, -0.119);
          };

          const open = calcDxyValue(eurBar.open, jpyBar.open, gbpBar.open);
          const close = calcDxyValue(eurBar.close, jpyBar.close, gbpBar.close);
          
          // High/Low can be estimated
          const val1 = calcDxyValue(eurBar.high, jpyBar.high, gbpBar.low); // Inverted relations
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

      if (dxyBars.length === 0) {
        throw new Error('No overlapping timestamps found to calculate DXY index.');
      }

      if (onProgress) {
        onProgress({ status: 'processing', progress: 80, message: `Caching ${dxyBars.length} calculated DXY bars...` });
      }

      await dbService.saveCandles('DXY', tf, dxyBars);

      if (onProgress) {
        onProgress({ status: 'done', progress: 100, message: `DXY successfully calculated mathematically with ${dxyBars.length} candles.` });
      }

      return dxyBars;
    } catch (err: any) {
      console.error('[Downloader] calculateDXY error:', err);
      if (onProgress) {
        onProgress({ status: 'error', progress: 100, message: `DXY Calc Error: ${err.message}` });
      }
      throw err;
    }
  }
};
