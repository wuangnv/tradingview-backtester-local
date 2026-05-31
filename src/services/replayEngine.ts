import { dbService } from './database';
import type { Bar } from './database';
import { datafeedService } from './datafeed';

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
    startIndex = 10
  ): Promise<void> {
    this.stop(); // Stop any active playback

    const bars = await dbService.getCandles(symbol, timeframe);
    if (bars.length === 0) {
      throw new Error(`No bars found locally for ${symbol} (${timeframe}) to replay.`);
    }

    this.fullData = bars;
    this.activeSymbol = symbol;
    this.activeTimeframe = timeframe;
    
    // Clamp start index
    this.currentIndex = Math.max(10, Math.min(startIndex, bars.length - 1));
    // Configure Datafeed to run on Replay mode
    datafeedService.isReplayMode = true;
    datafeedService.replayCurrentIndex = this.currentIndex;
    datafeedService.replayFullData = this.fullData;
    datafeedService.clearCache();

    // Reset chart cache to load bars up to the replay start point
    datafeedService.resetChartCache(symbol, timeframe);

    // Save states to DB
    await dbService.saveSetting('active_symbol', symbol);
    await dbService.saveSetting('active_timeframe', timeframe);
    await dbService.saveSetting('active_replay_index', this.currentIndex);

    this.notify();
    console.log(`[ReplayEngine] Initialized: ${symbol} (${timeframe}), index: ${this.currentIndex}`);
  }

  /**
   * Play automatic stepping
   */
  public play(): void {
    if (this.isPlaying || this.fullData.length === 0) return;

    this.isPlaying = true;
    this.notify();

    this.playInterval = setInterval(() => {
      if (this.currentIndex < this.fullData.length - 1) {
        this.stepNext();
      } else {
        this.pause();
      }
    }, this.speed);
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
    datafeedService.replayCurrentIndex = 0;
    datafeedService.replayFullData = [];
    datafeedService.clearCache();

    this.notify();
  }
}

export const replayEngine = new ReplayEngine();
