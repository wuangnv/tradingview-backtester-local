import { dbService } from './database';
import type { Bar } from './database';

const configurationData = {
  supported_resolutions: ['1', '5', '15', '30', '60', '240', 'D'],
  exchanges: [{
    value: 'Local',
    name: 'Local Database',
    desc: 'Pure Local High-Fidelity Data'
  }],
  symbols_types: [{
    name: 'forex',
    value: 'forex'
  }, {
    name: 'crypto',
    value: 'crypto'
  }, {
    name: 'commodity',
    value: 'commodity'
  }, {
    name: 'index',
    value: 'index'
  }]
};

export interface DatafeedSubscriber {
  symbolInfo: any;
  resolution: string;
  onRealtimeCallback: (bar: any) => void;
  onResetCacheNeededCallback: () => void;
}

class TVDatafeed {
  private subscribers: Record<string, DatafeedSubscriber> = {};
  private historyCache = new Map<string, Bar[]>();

  // ─── Replay State Integration ──────────────────────────────────────────
  // The datafeed reads these active values from our React/Replay engine
  public isReplayMode = false;
  public replayCurrentIndex = 0;
  public replayFullData: Bar[] = [];

  private _historyKey(symbol: string, timeframe: string): string {
    return `${symbol.toUpperCase()}::${timeframe.toUpperCase()}`;
  }

  /**
   * Filter bars based on Replay mode and current playback cursor index
   */
  public filterReplayBars(_symbol: string, _timeframe: string, bars: Bar[]): Bar[] {
    if (!this.isReplayMode || !this.replayFullData || this.replayFullData.length === 0) {
      return bars;
    }

    const currentBar = this.replayFullData[this.replayCurrentIndex];
    if (!currentBar) return bars;

    // Filter: return only bars whose timestamp is less than or equal to current active bar time
    return bars.filter(bar => bar.time <= currentBar.time);
  }

  /**
   * Clears in-memory history cache to force a fresh pull from IndexedDB
   */
  public clearCache(): void {
    this.historyCache.clear();
  }

  /**
   * Converts local seconds-based bars into millisecond-based bars expected by TradingView
   */
  private toTradingViewBars(bars: Bar[]): any[] {
    return bars.map(bar => ({
      time: bar.time * 1000,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume
    }));
  }

  public mapResolutionToTimeframe(resolution: string): string {
    const map: Record<string, string> = {
      '1': 'M1',
      '5': 'M5',
      '15': 'M15',
      '30': 'M30',
      '60': 'H1',
      '240': 'H4',
      'D': 'D1',
      '1D': 'D1'
    };
    return map[resolution] || 'H1';
  }

  public mapTimeframeToResolution(timeframe: string): string {
    const map: Record<string, string> = {
      'M1': '1',
      'M5': '5',
      'M15': '15',
      'M30': '30',
      'H1': '60',
      'H4': '240',
      'D1': 'D'
    };
    return map[timeframe.toUpperCase()] || '60';
  }

  // ─── IBasicDatafeed Implementation ──────────────────────────────────────

  onReady(callback: (config: typeof configurationData) => void): void {
    setTimeout(() => callback(configurationData), 0);
  }

  searchSymbols(
    userInput: string,
    _exchange: string,
    _symbolType: string,
    onResultReadyCallback: (result: any[]) => void
  ): void {
    dbService.getDatabaseStatus()
      .then(statuses => {
        const uniqueSymbols = [...new Set(statuses.map(s => s.symbol))];
        const symbols = uniqueSymbols.map(sym => ({
          symbol: sym,
          full_name: sym,
          description: `${sym} (Local Database)`,
          exchange: 'Local',
          type: sym === 'BTCUSD' ? 'crypto' : sym === 'DXY' ? 'index' : 'forex'
        }));

        const filtered = symbols.filter(s =>
          s.symbol.toLowerCase().includes(userInput.toLowerCase())
        );
        onResultReadyCallback(filtered);
      })
      .catch(() => onResultReadyCallback([]));
  }

  resolveSymbol(
    symbolName: string,
    onSymbolResolvedCallback: (symbolInfo: any) => void,
    _onResolveErrorCallback: (error: string) => void
  ): void {
    const sym = symbolName.toUpperCase();
    let precision = 5;

    if (
      sym.includes('JPY') ||
      sym.includes('XAU') ||
      sym.includes('GOLD') ||
      sym.includes('BTC')
    ) {
      precision = 2;
    } else if (sym.includes('XAG') || sym.includes('SILVER')) {
      precision = 3;
    }

    const symbolInfo = {
      name: sym,
      full_name: sym,
      description: `${sym} Local Data`,
      ticker: sym,
      type: sym === 'BTCUSD' ? 'crypto' : sym === 'DXY' ? 'index' : 'forex',
      session: '24x7',
      timezone: 'Asia/Ho_Chi_Minh',
      exchange: 'Local',
      minmov: 1,
      pricescale: Math.pow(10, precision),
      has_intraday: true,
      has_daily: true,
      has_weekly_and_monthly: false,
      supported_resolutions: configurationData.supported_resolutions,
      volume_precision: 0,
      data_status: 'streaming'
    };

    setTimeout(() => onSymbolResolvedCallback(symbolInfo), 0);
  }

  async getBars(
    symbolInfo: any,
    resolution: string,
    periodParams: any,
    onHistoryCallback: (bars: any[], meta: { noData: boolean }) => void,
    onErrorCallback: (error: any) => void
  ): Promise<void> {
    const { from, to, firstDataRequest } = periodParams;
    const timeframe = this.mapResolutionToTimeframe(resolution);
    const sym = symbolInfo.name;

    console.log(
      `[Datafeed] getBars: ${sym} (${timeframe}), from: ${new Date(from * 1000).toISOString()}, to: ${new Date(to * 1000).toISOString()}, first: ${firstDataRequest}`
    );

    // If it's pagination/older request and not first request, check if we have older bars
    if (!firstDataRequest) {
      const cacheKey = this._historyKey(sym, timeframe);
      const cached = this.historyCache.get(cacheKey);
      
      if (cached && cached.length > 0 && cached[0].time < from) {
        let older = cached.filter(b => b.time >= from && b.time <= to);
        older = this.filterReplayBars(sym, timeframe, older);
        if (older.length > 0) {
          onHistoryCallback(this.toTradingViewBars(older), { noData: false });
          return;
        }
      }
      onHistoryCallback([], { noData: true });
      return;
    }

    try {
      // Pull candles from IndexedDB
      let localBars = await dbService.getCandles(sym, timeframe);

      if (localBars.length === 0) {
        console.warn(`[Datafeed] No local candles found in DB for ${sym} (${timeframe})`);
        onHistoryCallback([], { noData: true });
        return;
      }

      // Cache it in memory for fast pagination access
      this.historyCache.set(this._historyKey(sym, timeframe), localBars);

      // Store in ReplayEngine fullData if this matches the active replay target
      if (this.isReplayMode && this.replayFullData.length === 0) {
        this.replayFullData = localBars;
      }

      // Filter candles based on Replay mode
      const filtered = this.filterReplayBars(sym, timeframe, localBars);
      const tvBars = this.toTradingViewBars(filtered);

      console.log(`[Datafeed] getBars returning ${tvBars.length} candles to TradingView`);
      onHistoryCallback(tvBars, { noData: tvBars.length === 0 });
    } catch (err: any) {
      console.error('[Datafeed] getBars failed:', err);
      onErrorCallback(err);
    }
  }

  subscribeBars(
    symbolInfo: any,
    resolution: string,
    onRealtimeCallback: (bar: any) => void,
    subscriberUID: string,
    onResetCacheNeededCallback: () => void
  ): void {
    this.subscribers[subscriberUID] = {
      symbolInfo,
      resolution,
      onRealtimeCallback,
      onResetCacheNeededCallback
    };
    console.log(`[Datafeed] subscribeBars: ${subscriberUID} for ${symbolInfo.name}`);
  }

  unsubscribeBars(subscriberUID: string): void {
    delete this.subscribers[subscriberUID];
    console.log(`[Datafeed] unsubscribeBars: ${subscriberUID}`);
  }

  // ─── Real-Time Replay Notification Methods ──────────────────────────────

  /**
   * Pushes a single next bar to the chart interface programmatically
   */
  public pushNextBar(symbol: string, timeframe: string, bar: Bar): void {
    const resStr = this.mapTimeframeToResolution(timeframe);

    for (const uid in this.subscribers) {
      const sub = this.subscribers[uid];
      if (sub.symbolInfo.name.toUpperCase() === symbol.toUpperCase() && sub.resolution === resStr) {
        sub.onRealtimeCallback({
          time: bar.time * 1000,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume
        });
      }
    }
  }

  /**
   * Tells the Charting Widget to reset its cached data and query getBars again
   */
  public resetChartCache(symbol: string, timeframe: string): void {
    const resStr = this.mapTimeframeToResolution(timeframe);

    for (const uid in this.subscribers) {
      const sub = this.subscribers[uid];
      if (sub.symbolInfo.name.toUpperCase() === symbol.toUpperCase() && sub.resolution === resStr) {
        if (sub.onResetCacheNeededCallback) {
          sub.onResetCacheNeededCallback();
        }
      }
    }
  }
}

export const datafeedService = new TVDatafeed();
