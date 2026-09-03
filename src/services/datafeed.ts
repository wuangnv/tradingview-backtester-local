import { dbService } from './database';
import type { Bar } from './database';
import { downloaderService } from './downloader';
import type { ChunkMetadata, SymbolMetadata } from './downloader';

const MAX_SYNC_CHUNKS_PER_REQUEST = 3;
const EXTRA_COUNTBACK_FACTOR = 1.2;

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
  
  public replayEngine: any = null;

  // ─── Replay State Integration ──────────────────────────────────────────
  // The datafeed reads these active values from our React/Replay engine
  public isReplayMode = false;
  public replaySymbol = '';
  public replayTimeframe = '';
  public replayCurrentIndex = 0;
  public replayFullData: Bar[] = [];

  private _historyKey(symbol: string, timeframe: string): string {
    return `${symbol.toUpperCase()}::${timeframe.toUpperCase()}`;
  }

  private findClosestChunk(meta: SymbolMetadata, timestamp: number): ChunkMetadata | null {
    if (!meta.chunks.length) return null;

    let closest = meta.chunks[0];
    let minDistance = Infinity;

    for (const chunk of meta.chunks) {
      const distance = timestamp < chunk.firstTime
        ? chunk.firstTime - timestamp
        : timestamp > chunk.lastTime
          ? timestamp - chunk.lastTime
          : 0;

      if (distance < minDistance) {
        minDistance = distance;
        closest = chunk;
      }
    }

    return closest;
  }

  private selectChunksForRequest(
    meta: SymbolMetadata,
    from: number,
    to: number,
    anchorTime?: number | null
  ): ChunkMetadata[] {
    if (!meta.chunks.length) return [];

    const anchor = anchorTime ?? to;
    const overlapping = meta.chunks.filter(
      chunk => chunk.firstTime <= to && chunk.lastTime >= from
    );

    if (overlapping.length === 0) {
      const closest = this.findClosestChunk(meta, anchor);
      return closest ? [closest] : [];
    }

    if (overlapping.length <= MAX_SYNC_CHUNKS_PER_REQUEST) {
      return overlapping;
    }

    const anchoredIndex = overlapping.findIndex(
      chunk => chunk.firstTime <= anchor && chunk.lastTime >= anchor
    );
    const centerIndex = anchoredIndex >= 0
      ? anchoredIndex
      : overlapping.indexOf(this.findClosestChunk({ ...meta, chunks: overlapping }, anchor) ?? overlapping[0]);

    const halfWindow = Math.floor(MAX_SYNC_CHUNKS_PER_REQUEST / 2);
    const start = Math.max(
      0,
      Math.min(centerIndex - halfWindow, overlapping.length - MAX_SYNC_CHUNKS_PER_REQUEST)
    );

    return overlapping.slice(start, start + MAX_SYNC_CHUNKS_PER_REQUEST);
  }

  private expandChunkWindow(meta: SymbolMetadata, chunkIndex: number, radius = 1): ChunkMetadata[] {
    const indexes = new Set<number>();
    for (let idx = chunkIndex - radius; idx <= chunkIndex + radius; idx++) {
      if (idx >= 0 && idx < meta.chunks.length) {
        indexes.add(idx);
      }
    }

    return meta.chunks.filter(chunk => indexes.has(chunk.index));
  }

  private async loadMissingChunks(
    symbol: string,
    timeframe: string,
    chunks: ChunkMetadata[],
    blocking: boolean
  ): Promise<boolean> {
    const missing: ChunkMetadata[] = [];

    for (const chunk of chunks) {
      const hasChunk = await dbService.hasCandlesChunk(symbol, timeframe, chunk.index);
      if (!hasChunk) {
        missing.push(chunk);
      }
    }

    if (missing.length === 0) return false;

    const jobs = missing.map(chunk => downloaderService.loadCandlesChunk(symbol, timeframe, chunk.index));

    if (blocking) {
      await Promise.all(jobs);
      return true;
    }

    Promise.all(jobs)
      .then(() => {
        this.clearCache();
        this.resetChartCache(symbol, timeframe);
      })
      .catch((err: any) => {
        console.warn(`[LazyLoader] Background chunk download failed for ${symbol} (${timeframe}):`, err.message);
      });

    return false;
  }

  private getReplayWindowBars(
    symbol: string,
    timeframe: string,
    from: number,
    to: number,
    countBack?: number,
    firstDataRequest?: boolean
  ): { bars: Bar[]; noData: boolean } | null {
    if (
      !this.isReplayMode ||
      symbol.toUpperCase() !== this.replaySymbol.toUpperCase() ||
      timeframe.toUpperCase() !== this.replayTimeframe.toUpperCase() ||
      !this.replayFullData ||
      this.replayFullData.length === 0
    ) {
      return null;
    }

    const endIndex = Math.max(0, Math.min(this.replayCurrentIndex, this.replayFullData.length - 1));
    const firstBarTime = this.replayFullData[0]?.time || 0;

    // Stop TradingView pagination loop when asking for data before the start of our dataset
    if (to < firstBarTime) {
      return { bars: [], noData: true };
    }

    const allowedBars = this.replayFullData.slice(0, endIndex + 1);

    if (firstDataRequest) {
      const requestedCount = countBack ? Math.ceil(countBack * EXTRA_COUNTBACK_FACTOR) : 250;
      const warmupCount = Math.max(80, requestedCount);
      const startIndex = Math.max(0, endIndex - warmupCount + 1);
      const bars = allowedBars.slice(startIndex);
      return { bars, noData: bars.length === 0 };
    } else {
      const ranged = allowedBars.filter(bar => bar.time >= from && bar.time <= to);
      return { bars: ranged, noData: ranged.length === 0 };
    }
  }

  /**
   * Filter bars based on Replay mode and current playback cursor index
   */
  public filterReplayBars(symbol: string, timeframe: string, bars: Bar[]): Bar[] {
    if (!this.isReplayMode) {
      return bars;
    }

    // Verify if the requested symbol/timeframe matches the active replay target
    if (
      symbol.toUpperCase() !== this.replaySymbol.toUpperCase() ||
      timeframe.toUpperCase() !== this.replayTimeframe.toUpperCase()
    ) {
      return bars; // Skip filtering if datafeed is querying background/old assets
    }

    if (!this.replayFullData || this.replayFullData.length === 0) {
      // Safe default: return only the first 10 bars during DB preloading to avoid leaks
      return bars.slice(0, Math.min(10, bars.length));
    }

    const currentBar = this.replayFullData[this.replayCurrentIndex];
    if (!currentBar) {
      return bars;
    }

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
    symbolType: string,
    onResultReadyCallback: (result: any[]) => void
  ): void {
    const allSymbols = [
      { symbol: 'EURUSD', type: 'forex', description: 'EURUSD (Euro / US Dollar)' },
      { symbol: 'GBPUSD', type: 'forex', description: 'GBPUSD (Great Britain Pound / US Dollar)' },
      { symbol: 'USDJPY', type: 'forex', description: 'USDJPY (US Dollar / Japanese Yen)' },
      { symbol: 'EURJPY', type: 'forex', description: 'EURJPY (Euro / Japanese Yen)' },
      { symbol: 'GBPJPY', type: 'forex', description: 'GBPJPY (Great Britain Pound / Japanese Yen)' },
      { symbol: 'AUDUSD', type: 'forex', description: 'AUDUSD (Australian Dollar / US Dollar)' },
      { symbol: 'AUDJPY', type: 'forex', description: 'AUDJPY (Australian Dollar / Japanese Yen)' },
      { symbol: 'BTCUSD', type: 'crypto', description: 'BTCUSD (Bitcoin / US Dollar)' },
      { symbol: 'XAUUSD', type: 'commodity', description: 'XAUUSD (Gold / US Dollar)' },
      { symbol: 'XAGUSD', type: 'commodity', description: 'XAGUSD (Silver / US Dollar)' }
    ];

    dbService.getDatabaseStatus()
      .then(statuses => {
        const uniqueSymbols = new Set(statuses.map(s => s.symbol.toUpperCase()));
        
        const symbols = allSymbols.map(s => {
          const isLocal = uniqueSymbols.has(s.symbol.toUpperCase());
          return {
            symbol: s.symbol,
            full_name: s.symbol,
            description: `${s.description} [${isLocal ? 'Local DB' : 'B2 Cloud'}]`,
            exchange: 'Local',
            type: s.type
          };
        });

        const filtered = symbols.filter(s => {
          const matchInput = s.symbol.toLowerCase().includes(userInput.toLowerCase()) || 
                             s.description.toLowerCase().includes(userInput.toLowerCase());
          const matchType = !symbolType || symbolType === '' || symbolType === 'all' || 
                            s.type.toLowerCase() === symbolType.toLowerCase();
          return matchInput && matchType;
        });

        onResultReadyCallback(filtered);
      })
      .catch(() => {
        // Fallback in case IndexedDB fails
        const symbols = allSymbols.map(s => ({
          symbol: s.symbol,
          full_name: s.symbol,
          description: `${s.description} [B2 Cloud]`,
          exchange: 'Local',
          type: s.type
        }));
        const filtered = symbols.filter(s => {
          const matchInput = s.symbol.toLowerCase().includes(userInput.toLowerCase());
          const matchType = !symbolType || symbolType === '' || symbolType === 'all' || 
                            s.type.toLowerCase() === symbolType.toLowerCase();
          return matchInput && matchType;
        });
        onResultReadyCallback(filtered);
      });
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

    // Dynamic Timeframe switch synchronization inside Replay Mode (Zero Race-Conditions!)
    if (this.isReplayMode && sym.toUpperCase() === this.replaySymbol.toUpperCase()) {
      if (timeframe.toUpperCase() !== this.replayTimeframe.toUpperCase()) {
        console.log(`[Datafeed Auto-Sync] Timeframe changed from ${this.replayTimeframe} to ${timeframe}. Synchronizing candle timestamp...`);
        
        const currentBar = this.replayFullData[this.replayCurrentIndex];
        const currentBarTime = currentBar ? currentBar.time : null;
        
        if (currentBarTime) {
          let replayChunkWindow: ChunkMetadata[] = [];

          // Pre-download the target chunk containing currentBarTime to IndexedDB to ensure O(1) sync
          try {
            const meta = await downloaderService.loadMetadata(sym, timeframe);
            const targetChunk = meta.chunks.find(
              c => c.firstTime <= currentBarTime && c.lastTime >= currentBarTime
            ) || meta.chunks[meta.chunks.length - 1];

            if (targetChunk) {
              replayChunkWindow = this.expandChunkWindow(meta, targetChunk.index);
              console.log(`[Datafeed Auto-Sync] Preparing chunk window around ${targetChunk.index} for ${sym} (${timeframe})...`);
              await this.loadMissingChunks(sym, timeframe, replayChunkWindow, true);
            }
          } catch (e: any) {
            console.warn(`[Datafeed Auto-Sync] Pre-loading target chunk failed:`, e.message);
          }

          const newBars = replayChunkWindow.length > 0
            ? await dbService.getCandlesForChunks(sym, timeframe, replayChunkWindow.map(chunk => chunk.index))
            : await dbService.getCandles(sym, timeframe);
          if (newBars.length > 0) {
            let closestIdx = 0;
            let minDiff = Infinity;
            for (let i = 0; i < newBars.length; i++) {
              if (newBars[i].time <= currentBarTime) {
                const diff = currentBarTime - newBars[i].time;
                if (diff < minDiff) {
                  minDiff = diff;
                  closestIdx = i;
                }
              }
            }
            closestIdx = Math.max(10, closestIdx);
            
            this.replayTimeframe = timeframe;
            this.replayCurrentIndex = closestIdx;
            this.replayFullData = newBars;
            this.clearCache();
            
            if (this.replayEngine) {
              this.replayEngine.currentIndex = closestIdx;
              this.replayEngine.activeTimeframe = timeframe;
              this.replayEngine.fullData = newBars;
              this.replayEngine.notify();
            }
            
            await dbService.saveSetting('active_timeframe', timeframe);
            await dbService.saveSetting('active_replay_index', closestIdx);
            
            if ((window as any).syncTimeframeState) {
              (window as any).syncTimeframeState(timeframe);
            }
          }
        }
      }
    }

    try {
      const countBack = Number(periodParams.countBack) || undefined;
      const countLimit = countBack ? Math.ceil(countBack * EXTRA_COUNTBACK_FACTOR) : undefined;

      const replayResult = this.getReplayWindowBars(sym, timeframe, from, to, countBack, firstDataRequest);
      if (replayResult) {
        const tvBars = this.toTradingViewBars(replayResult.bars);
        if (replayResult.bars.length > 0) {
          this.historyCache.set(this._historyKey(sym, timeframe), replayResult.bars);
        }
        console.log(`[Datafeed] getBars returning ${tvBars.length} replay-window candles (noData: ${replayResult.noData}) for ${sym} (${timeframe})`);
        onHistoryCallback(tvBars, { noData: replayResult.noData });
        return;
      }

      const meta = await downloaderService.loadMetadata(sym, timeframe);
      const replayAnchor = this.isReplayMode && sym.toUpperCase() === this.replaySymbol.toUpperCase()
        ? this.replayFullData[this.replayCurrentIndex]?.time
        : null;
      const selectedChunks = this.selectChunksForRequest(meta, from, to, replayAnchor ?? to);
      const selectedIndexes = selectedChunks.map(chunk => chunk.index);
      const requestOverlapsData = selectedChunks.some(
        chunk => chunk.firstTime <= to && chunk.lastTime >= from
      );

      if (selectedIndexes.length === 0) {
        console.warn(`[Datafeed] No metadata chunks match ${sym} (${timeframe})`);
        onHistoryCallback([], { noData: true });
        return;
      }

      const loadedIndexes = await dbService.getLoadedChunkIndexes(sym, timeframe);
      const loadedSet = new Set(loadedIndexes);
      const hasLocalSelection = selectedIndexes.some(index => loadedSet.has(index));
      const shouldBlockForData = firstDataRequest || !hasLocalSelection || loadedIndexes.length === 0;

      await this.loadMissingChunks(sym, timeframe, selectedChunks, shouldBlockForData);

      let localBars = requestOverlapsData
        ? await dbService.getCandlesInRange(
          sym,
          timeframe,
          selectedIndexes,
          from,
          to,
          countLimit
        )
        : await dbService.getCandlesForChunks(sym, timeframe, selectedIndexes);

      if (!requestOverlapsData && countLimit && localBars.length > countLimit) {
        localBars = localBars.slice(-countLimit);
      }

      if (localBars.length === 0 && loadedIndexes.length > 0) {
        const fallbackIndex = await dbService.findClosestLoadedIndex(sym, timeframe, replayAnchor ?? to);
        if (fallbackIndex !== null) {
          localBars = requestOverlapsData
            ? await dbService.getCandlesInRange(
              sym,
              timeframe,
              [fallbackIndex],
              from,
              to,
              countLimit
            )
            : await dbService.getCandlesForChunks(sym, timeframe, [fallbackIndex]);

          if (!requestOverlapsData && countLimit && localBars.length > countLimit) {
            localBars = localBars.slice(-countLimit);
          }
        }
      }

      if (localBars.length === 0) {
        const oldFlatBars = await dbService.getCandles(sym, timeframe);
        localBars = oldFlatBars.filter(bar => bar.time >= from && bar.time <= to);
        if (countLimit && localBars.length > countLimit) {
          localBars = localBars.slice(-countLimit);
        }
      }

      if (localBars.length === 0) {
        console.warn(`[Datafeed] No candles available for requested range ${sym} (${timeframe})`);
        onHistoryCallback([], { noData: true });
        return;
      }

      const filtered = this.filterReplayBars(sym, timeframe, localBars);
      const tvBars = this.toTradingViewBars(filtered);

      this.historyCache.set(this._historyKey(sym, timeframe), filtered);

      console.log(`[Datafeed] getBars returning ${tvBars.length} candles to TradingView from chunks [${selectedIndexes.join(', ')}]`);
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
    for (const uid in this.subscribers) {
      const sub = this.subscribers[uid];
      const subTf = this.mapResolutionToTimeframe(sub.resolution);
      if (
        sub.symbolInfo.name.toUpperCase() === symbol.toUpperCase() &&
        subTf.toUpperCase() === timeframe.toUpperCase()
      ) {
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
    for (const uid in this.subscribers) {
      const sub = this.subscribers[uid];
      const subTf = this.mapResolutionToTimeframe(sub.resolution);
      if (
        sub.symbolInfo.name.toUpperCase() === symbol.toUpperCase() &&
        subTf.toUpperCase() === timeframe.toUpperCase()
      ) {
        if (sub.onResetCacheNeededCallback) {
          sub.onResetCacheNeededCallback();
        }
      }
    }
  }
}

export const datafeedService = new TVDatafeed();
