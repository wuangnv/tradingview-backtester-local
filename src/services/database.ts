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

interface ChunkStats {
  symbol: string;
  timeframe: string;
  chunkIndex: number;
  count: number;
  firstTime: number | null;
  lastTime: number | null;
  updatedAt: number;
}

const candlesStore = localforage.createInstance({
  name: 'TVBacktester',
  storeName: 'candles'
});

const chunkStatsStore = localforage.createInstance({
  name: 'TVBacktester',
  storeName: 'candleChunkStats'
});

const settingsStore = localforage.createInstance({
  name: 'TVBacktester',
  storeName: 'settings'
});

const MAX_MEMORY_CHUNKS = 24;
const memoryChunkCache = new Map<string, Bar[]>();

function normalizeKeyPart(value: string): string {
  return value.toUpperCase();
}

function parseChunkIndex(key: string): number | null {
  const match = key.match(/::chunk_(\d+)$/);
  return match ? Number(match[1]) : null;
}

function rememberChunk(key: string, bars: Bar[]): void {
  if (memoryChunkCache.has(key)) {
    memoryChunkCache.delete(key);
  }

  memoryChunkCache.set(key, bars);

  while (memoryChunkCache.size > MAX_MEMORY_CHUNKS) {
    const oldestKey = memoryChunkCache.keys().next().value;
    if (!oldestKey) break;
    memoryChunkCache.delete(oldestKey);
  }
}

function dedupeAndSort(bars: Bar[]): Bar[] {
  if (bars.length <= 1) return bars;

  const unique = new Map<number, Bar>();
  for (const bar of bars) {
    unique.set(bar.time, bar);
  }

  return Array.from(unique.values()).sort((a, b) => a.time - b.time);
}

export const dbService = {
  makeKey(symbol: string, timeframe: string): string {
    return `${normalizeKeyPart(symbol)}::${normalizeKeyPart(timeframe)}`;
  },

  makeChunkKey(symbol: string, timeframe: string, chunkIndex: number): string {
    return `${normalizeKeyPart(symbol)}::${normalizeKeyPart(timeframe)}::chunk_${chunkIndex}`;
  },

  async saveCandlesChunk(symbol: string, timeframe: string, chunkIndex: number, bars: Bar[]): Promise<void> {
    const key = this.makeChunkKey(symbol, timeframe, chunkIndex);
    const sorted = [...bars].sort((a, b) => a.time - b.time);

    await candlesStore.setItem(key, sorted);
    rememberChunk(key, sorted);

    await chunkStatsStore.setItem<ChunkStats>(key, {
      symbol: normalizeKeyPart(symbol),
      timeframe: normalizeKeyPart(timeframe),
      chunkIndex,
      count: sorted.length,
      firstTime: sorted[0]?.time ?? null,
      lastTime: sorted[sorted.length - 1]?.time ?? null,
      updatedAt: Date.now()
    });
  },

  async hasCandlesChunk(symbol: string, timeframe: string, chunkIndex: number): Promise<boolean> {
    const key = this.makeChunkKey(symbol, timeframe, chunkIndex);
    const stat = await chunkStatsStore.getItem<ChunkStats>(key);
    if (stat && stat.count > 0) return true;

    const cached = await candlesStore.getItem<Bar[]>(key);
    if (!cached || cached.length === 0) return false;

    await chunkStatsStore.setItem<ChunkStats>(key, {
      symbol: normalizeKeyPart(symbol),
      timeframe: normalizeKeyPart(timeframe),
      chunkIndex,
      count: cached.length,
      firstTime: cached[0]?.time ?? null,
      lastTime: cached[cached.length - 1]?.time ?? null,
      updatedAt: Date.now()
    });
    rememberChunk(key, cached);
    return true;
  },

  async hasAnyCandles(symbol: string, timeframe: string): Promise<boolean> {
    const indexes = await this.getLoadedChunkIndexes(symbol, timeframe);
    if (indexes.length > 0) return true;

    const oldBars = await candlesStore.getItem<Bar[]>(this.makeKey(symbol, timeframe));
    return !!(oldBars && oldBars.length > 0);
  },

  async getCandlesChunk(symbol: string, timeframe: string, chunkIndex: number): Promise<Bar[]> {
    const key = this.makeChunkKey(symbol, timeframe, chunkIndex);
    const cached = memoryChunkCache.get(key);
    if (cached) {
      rememberChunk(key, cached);
      return cached;
    }

    const bars = await candlesStore.getItem<Bar[]>(key);
    if (!bars || bars.length === 0) return [];

    rememberChunk(key, bars);
    return bars;
  },

  async getLoadedChunkIndexes(symbol: string, timeframe: string): Promise<number[]> {
    const prefix = `${normalizeKeyPart(symbol)}::${normalizeKeyPart(timeframe)}::chunk_`;
    const statKeys = await chunkStatsStore.keys();
    const candleKeys = await candlesStore.keys();
    const indexes = new Set<number>();

    for (const key of [...statKeys, ...candleKeys]) {
      if (!key.startsWith(prefix)) continue;
      const index = parseChunkIndex(key);
      if (index !== null && Number.isFinite(index)) {
        indexes.add(index);
      }
    }

    return Array.from(indexes).sort((a, b) => a - b);
  },

  async getCandlesForChunks(symbol: string, timeframe: string, chunkIndexes: number[]): Promise<Bar[]> {
    const uniqueIndexes = Array.from(new Set(chunkIndexes))
      .filter(index => Number.isFinite(index) && index >= 0)
      .sort((a, b) => a - b);

    if (uniqueIndexes.length === 0) return [];

    const chunks = await Promise.all(
      uniqueIndexes.map(index => this.getCandlesChunk(symbol, timeframe, index))
    );

    return chunks.flat();
  },

  async getCandlesInRange(
    symbol: string,
    timeframe: string,
    chunkIndexes: number[],
    from: number,
    to: number,
    countBack?: number
  ): Promise<Bar[]> {
    const bars = await this.getCandlesForChunks(symbol, timeframe, chunkIndexes);
    if (bars.length === 0) return [];

    let ranged = bars.filter(bar => bar.time >= from && bar.time <= to);
    if (countBack && ranged.length > countBack) {
      ranged = ranged.slice(-countBack);
    }

    return dedupeAndSort(ranged);
  },

  async getCandles(symbol: string, timeframe: string): Promise<Bar[]> {
    const oldBars = await candlesStore.getItem<Bar[]>(this.makeKey(symbol, timeframe));
    let allBars: Bar[] = oldBars || [];

    const indexes = await this.getLoadedChunkIndexes(symbol, timeframe);
    if (indexes.length > 0) {
      allBars = allBars.concat(await this.getCandlesForChunks(symbol, timeframe, indexes));
    }

    return dedupeAndSort(allBars);
  },

  async getChunkStats(symbol: string, timeframe: string, chunkIndex: number): Promise<ChunkStats | null> {
    const key = this.makeChunkKey(symbol, timeframe, chunkIndex);
    const stat = await chunkStatsStore.getItem<ChunkStats>(key);
    if (stat) return stat;

    const bars = await candlesStore.getItem<Bar[]>(key);
    if (!bars || bars.length === 0) return null;

    const migrated: ChunkStats = {
      symbol: normalizeKeyPart(symbol),
      timeframe: normalizeKeyPart(timeframe),
      chunkIndex,
      count: bars.length,
      firstTime: bars[0]?.time ?? null,
      lastTime: bars[bars.length - 1]?.time ?? null,
      updatedAt: Date.now()
    };
    await chunkStatsStore.setItem(key, migrated);
    return migrated;
  },

  async findClosestLoadedIndex(symbol: string, timeframe: string, timestamp: number): Promise<number | null> {
    const indexes = await this.getLoadedChunkIndexes(symbol, timeframe);
    let closest: number | null = null;
    let minDistance = Infinity;

    for (const index of indexes) {
      const stat = await this.getChunkStats(symbol, timeframe, index);
      if (!stat || stat.firstTime === null || stat.lastTime === null) continue;

      const distance = timestamp < stat.firstTime
        ? stat.firstTime - timestamp
        : timestamp > stat.lastTime
          ? timestamp - stat.lastTime
          : 0;

      if (distance < minDistance) {
        minDistance = distance;
        closest = index;
      }
    }

    return closest;
  },

  async clearCandles(symbol: string, timeframe: string): Promise<void> {
    const prefix = `${normalizeKeyPart(symbol)}::${normalizeKeyPart(timeframe)}`;

    const keys = await candlesStore.keys();
    for (const key of keys) {
      if (key.startsWith(prefix)) {
        await candlesStore.removeItem(key);
        memoryChunkCache.delete(key);
      }
    }

    const statKeys = await chunkStatsStore.keys();
    for (const key of statKeys) {
      if (key.startsWith(prefix)) {
        await chunkStatsStore.removeItem(key);
      }
    }
  },

  async clearAllCandles(): Promise<void> {
    const candleKeys = await candlesStore.keys();
    await Promise.all(candleKeys.map(key => candlesStore.removeItem(key)));

    const statKeys = await chunkStatsStore.keys();
    await Promise.all(statKeys.map(key => chunkStatsStore.removeItem(key)));

    memoryChunkCache.clear();
  },

  async getDatabaseStatus(): Promise<DatabaseStatus[]> {
    const statsKeys = await chunkStatsStore.keys();
    const statsMap = new Map<string, { count: number; firstTime: number | null; lastTime: number | null }>();

    const addStat = (stat: ChunkStats) => {
      const mapKey = `${stat.symbol}::${stat.timeframe}`;
      const existing = statsMap.get(mapKey);

      if (existing) {
        existing.count += stat.count;
        existing.firstTime = existing.firstTime && stat.firstTime
          ? Math.min(existing.firstTime, stat.firstTime)
          : existing.firstTime ?? stat.firstTime;
        existing.lastTime = existing.lastTime && stat.lastTime
          ? Math.max(existing.lastTime, stat.lastTime)
          : existing.lastTime ?? stat.lastTime;
      } else {
        statsMap.set(mapKey, {
          count: stat.count,
          firstTime: stat.firstTime,
          lastTime: stat.lastTime
        });
      }
    };

    const statKeySet = new Set(statsKeys);
    for (const key of statsKeys) {
      const stat = await chunkStatsStore.getItem<ChunkStats>(key);
      if (stat && stat.count > 0) {
        addStat(stat);
      }
    }

    const candleKeys = await candlesStore.keys();
    for (const key of candleKeys) {
      if (statKeySet.has(key)) continue;

      const parts = key.split('::');
      const chunkIndex = parseChunkIndex(key);
      const bars = await candlesStore.getItem<Bar[]>(key);

      if (!bars || bars.length === 0 || parts.length < 2) continue;

      const stat: ChunkStats = {
        symbol: parts[0],
        timeframe: parts[1],
        chunkIndex: chunkIndex ?? -1,
        count: bars.length,
        firstTime: bars[0]?.time ?? null,
        lastTime: bars[bars.length - 1]?.time ?? null,
        updatedAt: Date.now()
      };

      if (chunkIndex !== null) {
        await chunkStatsStore.setItem(key, stat);
      }

      addStat(stat);
    }

    const statuses: DatabaseStatus[] = [];
    statsMap.forEach((val, key) => {
      const [symbol, timeframe] = key.split('::');
      statuses.push({
        symbol,
        timeframe,
        count: val.count,
        firstTime: val.firstTime,
        lastTime: val.lastTime
      });
    });

    return statuses.sort((a, b) => {
      const symCompare = a.symbol.localeCompare(b.symbol);
      if (symCompare !== 0) return symCompare;
      return a.timeframe.localeCompare(b.timeframe);
    });
  },

  async getCacheSummary(symbol: string, timeframe: string): Promise<DatabaseStatus | null> {
    const statuses = await this.getDatabaseStatus();
    return statuses.find(
      stat => stat.symbol === normalizeKeyPart(symbol) && stat.timeframe === normalizeKeyPart(timeframe)
    ) ?? null;
  },

  async saveSetting<T>(key: string, value: T): Promise<void> {
    await settingsStore.setItem(key, value);
  },

  async getSetting<T>(key: string, defaultValue: T): Promise<T> {
    const val = await settingsStore.getItem<T>(key);
    return val !== null && val !== undefined ? val : defaultValue;
  }
};
