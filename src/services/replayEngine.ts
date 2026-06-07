import { dbService } from './database';
import type { Bar } from './database';
import { datafeedService } from './datafeed';

import { tradingEngine } from './tradingEngine';

export type ReplayListener = (state: ReplayState) => void;

export interface ReplayState {
  isPlaying: boolean;
  currentIndex: number;
  totalBars: number;
  speed: number; // in milliseconds
  activeSymbol: string;
  activeTimeframe: string;
  currentBar: Bar | null;
}

class ReplayEngine {
  private listeners = new Set<ReplayListener>();
  
  public fullData: Bar[] = [];
  public currentIndex = 0;
  public isPlaying = false;
  public speed = 1000; // default 1 second per bar
  public activeSymbol = '';
  public activeTimeframe = '';
  
  private playInterval: any = null;
  private activeTicks: number[] = [];
  private activeTickIndex = 0;

  public subscribe(listener: ReplayListener): () => void {
    this.listeners.add(listener);
    // Push immediate initial state
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const state = this.getState();
    this.listeners.forEach(listener => listener(state));
  }

  public getState(): ReplayState {
    return {
      isPlaying: this.isPlaying,
      currentIndex: this.currentIndex,
      totalBars: this.fullData.length,
      speed: this.speed,
      activeSymbol: this.activeSymbol,
      activeTimeframe: this.activeTimeframe,
      currentBar: this.fullData[this.currentIndex] || null
    };
  }

  /**
   * Initializes Replay mode for a given set of bars
   */
  public async startReplay(
    symbol: string,
    timeframe: string,
    startIndex = 10,
    options?: {
      chunkIndexes?: number[];
      targetTime?: number | null;
    }
  ): Promise<void> {
    this.pause(); // Pause any active automatic playback, but keep replay mode enabled

    // Synchronously update active target info immediately to prevent race conditions during DB read
    this.activeSymbol = symbol;
    this.activeTimeframe = timeframe;
    this.fullData = []; // Clear current fullData synchronously
    
    // Synchronously configure datafeed to run on replay mode for the new target symbol/timeframe
    datafeedService.isReplayMode = true;
    datafeedService.replaySymbol = symbol;
    datafeedService.replayTimeframe = timeframe;
    datafeedService.replayFullData = []; // Clear old data synchronously to prevent leakage
    datafeedService.clearCache();

    const bars = options?.chunkIndexes && options.chunkIndexes.length > 0
      ? await dbService.getCandlesForChunks(symbol, timeframe, options.chunkIndexes)
      : await dbService.getCandles(symbol, timeframe);
    if (bars.length === 0) {
      datafeedService.isReplayMode = false;
      throw new Error(`No bars found locally for ${symbol} (${timeframe}) to replay.`);
    }

    this.fullData = bars;
    
    let resolvedStartIndex = startIndex;
    if (options?.targetTime) {
      let closestIdx = 0;
      let minDiff = Infinity;

      for (let i = 0; i < bars.length; i++) {
        if (bars[i].time <= options.targetTime) {
          const diff = options.targetTime - bars[i].time;
          if (diff < minDiff) {
            minDiff = diff;
            closestIdx = i;
          }
        }
      }

      resolvedStartIndex = closestIdx;
    }

    // Clamp start index while keeping enough warm-up bars when available.
    const lowerBound = Math.min(10, bars.length - 1);
    this.currentIndex = Math.max(lowerBound, Math.min(resolvedStartIndex, bars.length - 1));
    
    // Set final active index and full data list on datafeed
    datafeedService.replayCurrentIndex = this.currentIndex;
    datafeedService.replayFullData = this.fullData;
    datafeedService.clearCache();

    // Reset chart cache to load bars up to the replay start point
    datafeedService.resetChartCache(symbol, timeframe);
    if ((window as any).tvWidget) {
      try {
        (window as any).tvWidget.activeChart().resetData();
      } catch (e) {
        console.log('Failed to resetData on startReplay:', e);
      }
    }

    // Save states to DB
    await dbService.saveSetting('active_symbol', symbol);
    await dbService.saveSetting('active_timeframe', timeframe);
    await dbService.saveSetting('active_replay_index', this.currentIndex);

    this.notify();
    console.log(`[ReplayEngine] Initialized: ${symbol} (${timeframe}), index: ${this.currentIndex}`);
  }

  /**
   * Play automatic stepping with real-time sub-tick simulation
   */
  public play(): void {
    if (this.isPlaying || this.fullData.length === 0) return;

    this.isPlaying = true;
    this.notify();

    // Only run intra-bar tick simulation if speed is slow enough (>= 500ms)
    const useSubTicks = this.speed >= 500;

    if (useSubTicks) {
      // Determine number of ticks and tick interval
      let numTicks = 20;
      if (this.speed === 500) {
        numTicks = 10;
      }
      
      const tickInterval = this.speed / numTicks;
      
      // Initialize ticks for the first bar
      let nextBarIndex = this.currentIndex + 1;
      let nextBar = this.fullData[nextBarIndex];
      if (!nextBar) {
        this.pause();
        return;
      }

      this.activeTicks = generateTicksForBar(nextBar, numTicks);
      this.activeTickIndex = 0;

      let currentHigh = nextBar.open;
      let currentLow = nextBar.open;

      this.playInterval = setInterval(() => {
        if (this.activeTickIndex >= this.activeTicks.length) {
          // Finished the current bar, move to the next
          this.currentIndex++;
          datafeedService.replayCurrentIndex = this.currentIndex;
          dbService.saveSetting('active_replay_index', this.currentIndex);
          
          this.notify();

          // Prepare next bar
          nextBarIndex = this.currentIndex + 1;
          nextBar = this.fullData[nextBarIndex];
          if (!nextBar) {
            this.pause();
            return;
          }

          this.activeTicks = generateTicksForBar(nextBar, numTicks);
          this.activeTickIndex = 0;
          currentHigh = nextBar.open;
          currentLow = nextBar.open;
        }

        const tickPrice = this.activeTicks[this.activeTickIndex];
        currentHigh = Math.max(currentHigh, tickPrice);
        currentLow = Math.min(currentLow, tickPrice);

        const simBar: Bar = {
          ...nextBar,
          high: currentHigh,
          low: currentLow,
          close: tickPrice
        };

        // Push tick to datafeed
        datafeedService.pushNextBar(this.activeSymbol, this.activeTimeframe, simBar);
        
        // Drive trading engine updates for floating PnL & SL/TP checks in real-time
        tradingEngine.onReplayTick(simBar);

        this.activeTickIndex++;
      }, tickInterval);
    } else {
      // High-speed playback: print 1 full bar instantly per cycle
      this.playInterval = setInterval(() => {
        if (this.currentIndex < this.fullData.length - 1) {
          this.stepNext();
        } else {
          this.pause();
        }
      }, this.speed);
    }
  }

  /**
   * Pause automatic stepping
   */
  public pause(): void {
    this.isPlaying = false;
    if (this.playInterval) {
      clearInterval(this.playInterval);
      this.playInterval = null;
    }
    this.notify();
  }

  /**
   * Step single candle forward (O(1) update)
   */
  public stepNext(): void {
    if (this.currentIndex >= this.fullData.length - 1) return;

    this.currentIndex++;
    datafeedService.replayCurrentIndex = this.currentIndex;

    const nextBar = this.fullData[this.currentIndex];
    
    // Smooth step forward: push next candle via subscriber callback
    datafeedService.pushNextBar(this.activeSymbol, this.activeTimeframe, nextBar);
    // Save to settings
    dbService.saveSetting('active_replay_index', this.currentIndex);
    
    this.notify();
  }

  /**
   * Step single candle backward
   */
  public stepPrev(): void {
    if (this.currentIndex <= 10) return; // Keep at least 10 bars on chart

    this.currentIndex--;
    this.seekTo(this.currentIndex);
  }

  /**
   * Seek to arbitrary index (O(n) complete redraw)
   */
  public seekTo(index: number): void {
    if (this.fullData.length === 0) return;
    
    this.currentIndex = Math.max(10, Math.min(index, this.fullData.length - 1));
    datafeedService.replayCurrentIndex = this.currentIndex;

    // Reset chart cache to force TradingView to request getBars up to the new cursor index
    datafeedService.resetChartCache(this.activeSymbol, this.activeTimeframe);
    if ((window as any).tvWidget) {
      try {
        (window as any).tvWidget.activeChart().resetData();
      } catch (e) {
        console.log('Failed to resetData on seekTo:', e);
      }
    }
    dbService.saveSetting('active_replay_index', this.currentIndex);
    this.notify();
  }

  /**
   * Binary searches timestamp and seeks to nearest match
   */
  public seekToTime(timestamp: number): void {
    if (this.fullData.length === 0) return;

    let lo = 0;
    let hi = this.fullData.length - 1;

    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.fullData[mid].time < timestamp) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    this.seekTo(lo);
  }

  /**
   * Updates timer playback speed
   */
  public changeSpeed(speedMs: number): void {
    this.speed = speedMs;
    if (this.isPlaying) {
      this.pause();
      this.play();
    } else {
      this.notify();
    }
  }

  /**
   * Shuts down replay mode
   */
  public stop(): void {
    this.pause();
    this.fullData = [];
    this.currentIndex = 0;
    this.activeSymbol = '';
    this.activeTimeframe = '';

    datafeedService.isReplayMode = false;
    datafeedService.replaySymbol = '';
    datafeedService.replayTimeframe = '';
    datafeedService.replayCurrentIndex = 0;
    datafeedService.replayFullData = [];
    datafeedService.clearCache();

    // Reset chart cache to show full series again on exit
    datafeedService.resetChartCache(this.activeSymbol, this.activeTimeframe);
    if ((window as any).tvWidget) {
      try {
        (window as any).tvWidget.activeChart().resetData();
      } catch (e) {
        console.log('Failed to resetData on stop:', e);
      }
    }

    this.notify();
  }
}

function generateTicksForBar(bar: Bar, numTicks: number): number[] {
  const { open, high, low, close } = bar;
  const ticks: number[] = [];
  
  // Decide the order of extremes
  const isBullish = close >= open;
  const targets = isBullish ? [open, low, high, close] : [open, high, low, close];
  
  // Distribute numTicks among the three segments
  const seg1Ticks = Math.max(2, Math.floor(numTicks * 0.25));
  const seg2Ticks = Math.max(3, Math.floor(numTicks * 0.5));
  const seg3Ticks = numTicks - seg1Ticks - seg2Ticks;
  
  const generateSegment = (start: number, end: number, steps: number) => {
    const segment: number[] = [];
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      let val = start + (end - start) * t;
      if (i > 0 && i < steps - 1) {
        const range = Math.max(0.0001, high - low);
        const noise = (Math.random() - 0.5) * range * 0.15;
        val += noise;
        val = Math.max(low, Math.min(high, val));
      }
      segment.push(val);
    }
    return segment;
  };
  
  const part1 = generateSegment(targets[0], targets[1], seg1Ticks);
  const part2 = generateSegment(targets[1], targets[2], seg2Ticks);
  const part3 = generateSegment(targets[2], targets[3], seg3Ticks);
  
  ticks.push(...part1);
  ticks.push(...part2.slice(1));
  ticks.push(...part3.slice(1));
  
  if (ticks.length > 0) {
    ticks[ticks.length - 1] = close;
  }
  
  return ticks;
}

export const replayEngine = new ReplayEngine();
datafeedService.replayEngine = replayEngine;
