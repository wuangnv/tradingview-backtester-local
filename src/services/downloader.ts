import { dbService } from './database';
import type { Bar } from './database';

export interface DownloadProgress {
  status: 'idle' | 'downloading' | 'processing' | 'done' | 'error';
  progress: number; // 0 to 100
  message: string;
}

export interface ChunkMetadata {
  index: number;
  firstTime: number;
  lastTime: number;
}

export interface SymbolMetadata {
  symbol: string;
  timeframe: string;
  chunks: ChunkMetadata[];
}

// Memory cache for metadata
const metaCache = new Map<string, SymbolMetadata>();

// Active downloads cache to prevent duplicate parallel fetches
const activeMetaDownloads = new Map<string, Promise<SymbolMetadata>>();
const activeChunkDownloads = new Map<string, Promise<Bar[]>>();

// Dynamically configure base URL for data loading, stripping trailing slashes if any
const DATA_BASE_URL = (import.meta.env.VITE_DATA_BASE_URL || '').replace(/\/$/, '');

/**
 * Fetch helper with transient network failure retry capabilities
 */
async function fetchWithRetry(url: string, options: RequestInit = {}, retries = 3, delay = 1000): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    try {
      const response = await fetch(url, options);
      if (response.ok || response.status === 404) {
        return response; // Return 2xx or 404 immediately (no need to retry 404 as it is likely a missing file)
      }
    } catch (err) {
      if (i === retries - 1) throw err;
    }
    console.log(`[Downloader] Tải thất bại. Thử lại sau ${delay}ms... (Lần ${i + 1}/${retries})`);
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  throw new Error(`Không thể kết nối đến máy chủ Cloud sau ${retries} lần thử.`);
}

export const downloaderService = {
  /**
   * Fetches symbol metadata from server containing chunk index bounds
   */
  async loadMetadata(symbol: string, timeframe: string): Promise<SymbolMetadata> {
    const sym = symbol.toUpperCase();
    const tf = timeframe.toUpperCase();
    const cacheKey = `${sym}::${tf}`;

    const cached = metaCache.get(cacheKey);
    if (cached) return cached;

    if (activeMetaDownloads.has(cacheKey)) {
      console.log(`[Downloader] Coalescing parallel metadata request for: ${cacheKey}`);
      return activeMetaDownloads.get(cacheKey)!;
    }

    const downloadPromise = (async () => {
      try {
        const filePath = `${DATA_BASE_URL}/data/${sym}_${tf}_meta.json`;
        const response = await fetchWithRetry(filePath);

        if (!response.ok) {
          throw new Error(`Metadata file ${filePath} not found. Make sure data is preloaded.`);
        }

        const result: SymbolMetadata = await response.json();
        metaCache.set(cacheKey, result);
        return result;
      } catch (err: any) {
        console.error('[Downloader] Failed to load metadata:', err);
        throw err;
      }
    })();

    activeMetaDownloads.set(cacheKey, downloadPromise);

    try {
      return await downloadPromise;
    } finally {
      activeMetaDownloads.delete(cacheKey);
    }
  },

  /**
   * Fetches a specific chunk from the server and caches it in IndexedDB
   */
  async loadCandlesChunk(
    symbol: string,
    timeframe: string,
    chunkIndex: number,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<Bar[]> {
    const sym = symbol.toUpperCase();
    const tf = timeframe.toUpperCase();
    const downloadKey = `${sym}::${tf}::chunk_${chunkIndex}`;

    // If this chunk is already downloading, return the existing active promise
    if (activeChunkDownloads.has(downloadKey)) {
      console.log(`[Downloader] Coalescing parallel chunk request for: ${downloadKey}`);
      return activeChunkDownloads.get(downloadKey)!;
    }

    const downloadPromise = (async () => {
      if (onProgress) {
        onProgress({
          status: 'downloading',
          progress: 20,
          message: `Tải phân khối nến ${sym} ${tf} [Khối ${chunkIndex}]...`
        });
      }

      try {
        const filePath = `${DATA_BASE_URL}/data/${sym}_${tf}_chunk_${chunkIndex}.json`;
        const response = await fetchWithRetry(filePath);

        if (!response.ok) {
          throw new Error(`Khối dữ liệu ${filePath} không khả dụng.`);
        }

        if (onProgress) {
          onProgress({ status: 'processing', progress: 50, message: `Giải nén phân khối nến...` });
        }

        const result = await response.json();
        let bars: Bar[] = [];

        if (result.bars && Array.isArray(result.bars)) {
          bars = result.bars;
        } else if (Array.isArray(result)) {
          bars = result;
        } else {
          throw new Error('Định dạng JSON khối không hợp lệ.');
        }

        if (onProgress) {
          onProgress({ status: 'processing', progress: 80, message: `Nạp ${bars.length} nến vào Local DB...` });
        }

        await dbService.saveCandlesChunk(sym, tf, chunkIndex, bars);

        if (onProgress) {
          onProgress({
            status: 'done',
            progress: 100,
            message: `Nạp thành công ${bars.length} nến của Khối ${chunkIndex}.`
          });
        }

        return bars;
      } catch (err: any) {
        console.warn(`[Downloader] Cảnh báo lỗi tải Chunk ${chunkIndex}:`, err.message);
        if (onProgress) {
          onProgress({ status: 'error', progress: 100, message: `Lỗi: ${err.message}` });
        }
        throw err;
      }
    })();

    activeChunkDownloads.set(downloadKey, downloadPromise);

    try {
      return await downloadPromise;
    } finally {
      activeChunkDownloads.delete(downloadKey);
    }
  }
};
