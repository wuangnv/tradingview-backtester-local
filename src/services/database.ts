import localforage from 'localforage';

export interface Bar {
  time: number; // in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DatabaseStatus {
  symbol: string;
  timeframe: string;
  count: number;
  firstTime: number | null;
  lastTime: number | null;
}

// Config stores
const candlesStore = localforage.createInstance({
  name: 'TVBacktester',
  storeName: 'candles'
});

const settingsStore = localforage.createInstance({
  name: 'TVBacktester',
  storeName: 'settings'
});

export const dbService = {
  /**
   * Generates a key for a specific symbol and timeframe
   */
  makeKey(symbol: string, timeframe: string): string {
    return `${symbol.toUpperCase()}::${timeframe.toUpperCase()}`;
  },

  /**
   * Saves candles for a symbol and timeframe into IndexedDB
   */
  async saveCandles(symbol: string, timeframe: string, bars: Bar[]): Promise<void> {
    const key = this.makeKey(symbol, timeframe);
    // Sort bars by time ascending before saving
    const sorted = [...bars].sort((a, b) => a.time - b.time);
    await candlesStore.setItem(key, sorted);
  },

  /**
   * Retreives candles for a symbol and timeframe
   */
  async getCandles(symbol: string, timeframe: string): Promise<Bar[]> {
    const key = this.makeKey(symbol, timeframe);
    const cached = await candlesStore.getItem<Bar[]>(key);
    return cached || [];
  },

  /**
   * Clears candles for a specific pair & timeframe
   */
  async clearCandles(symbol: string, timeframe: string): Promise<void> {
    const key = this.makeKey(symbol, timeframe);
    await candlesStore.removeItem(key);
  },

  /**
   * Retrieves status for all downloaded candles
   */
  async getDatabaseStatus(): Promise<DatabaseStatus[]> {
    const keys = await candlesStore.keys();
    const statuses: DatabaseStatus[] = [];

    for (const key of keys) {
      const parts = key.split('::');
      if (parts.length === 2) {
        const [symbol, timeframe] = parts;
        const bars = await candlesStore.getItem<Bar[]>(key);
        if (bars && bars.length > 0) {
          statuses.push({
            symbol,
            timeframe,
            count: bars.length,
            firstTime: bars[0].time,
            lastTime: bars[bars.length - 1].time
          });
        }
      }
    }
    return statuses;
  },

  /**
   * General purpose setting accessors
   */
  async saveSetting<T>(key: string, value: T): Promise<void> {
    await settingsStore.setItem(key, value);
  },

  async getSetting<T>(key: string, defaultValue: T): Promise<T> {
    const val = await settingsStore.getItem<T>(key);
    return val !== null && val !== undefined ? val : defaultValue;
  }
};
