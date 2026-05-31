import React, { useState, useEffect } from 'react';
import { dbService } from '../services/database';
import type { DatabaseStatus } from '../services/database';
import { downloaderService } from '../services/downloader';
import type { DownloadProgress } from '../services/downloader';
import { Database, Download, FileJson, AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';

interface DataManagerProps {
  onDataLoaded: () => void;
}

const SUPPORTED_SYMBOLS = [
  'EURUSD', 'GBPUSD', 'AUDUSD', 'EURJPY', 'GBPJPY', 'AUDJPY', 'USDJPY',
  'XAUUSD', 'XAGUSD', 'BTCUSD', 'DXY'
];

const SUPPORTED_TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

export const DataManager: React.FC<DataManagerProps> = ({ onDataLoaded }) => {
  const [selectedSymbol, setSelectedSymbol] = useState('EURUSD');
  const [selectedTimeframe, setSelectedTimeframe] = useState('H1');
  const [dbStatuses, setDbStatuses] = useState<DatabaseStatus[]>([]);
  
  const [progress, setProgress] = useState<DownloadProgress>({
    status: 'idle',
    progress: 0,
    message: ''
  });

  const [isLoadingStatus, setIsLoadingStatus] = useState(false);

  const refreshStatus = async () => {
    setIsLoadingStatus(true);
    try {
      const stats = await dbService.getDatabaseStatus();
      setDbStatuses(stats);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingStatus(false);
    }
  };

  useEffect(() => {
    refreshStatus();
  }, []);

  const handleLocalPreload = async () => {
    try {
      await downloaderService.preloadLocalData(selectedSymbol, selectedTimeframe, setProgress);
      await refreshStatus();
      onDataLoaded();
    } catch (e: any) {
      console.error(e);
    }
  };

  const handleOnlineDownload = async () => {
    try {
      const sym = selectedSymbol.toUpperCase();
      if (sym === 'BTCUSD') {
        await downloaderService.downloadBinance(selectedSymbol, selectedTimeframe, setProgress);
      } else {
        await downloaderService.downloadYahoo(selectedSymbol, selectedTimeframe, setProgress);
      }
      await refreshStatus();
      onDataLoaded();
    } catch (e: any) {
      console.error(e);
    }
  };

  const handleCalculateDXY = async () => {
    try {
      await downloaderService.calculateDXY(selectedTimeframe, setProgress);
      await refreshStatus();
      onDataLoaded();
    } catch (e: any) {
      console.error(e);
    }
  };

  const handleClearData = async (symbol: string, timeframe: string) => {
    if (confirm(`Are you sure you want to delete local cache for ${symbol} (${timeframe})?`)) {
      await dbService.clearCandles(symbol, timeframe);
      await refreshStatus();
      onDataLoaded();
    }
  };

  const formatUnix = (timestamp: number | null) => {
    if (!timestamp) return '-';
    const d = new Date(timestamp * 1000);
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  };

  return (
    <div className="glass-panel data-manager-container">
      <div className="panel-header">
        <Database className="icon text-neon-blue" />
        <h2>Local Data Manager</h2>
      </div>

      <p className="panel-description">
        Backtest runs 100% on high-speed offline cached candles. Download/preload your symbols below.
      </p>

      {/* Control Selector Form */}
      <div className="data-form">
        <div className="form-group">
          <label>Instrument</label>
          <select value={selectedSymbol} onChange={e => setSelectedSymbol(e.target.value)}>
            {SUPPORTED_SYMBOLS.map(sym => (
              <option key={sym} value={sym}>{sym}</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label>Timeframe</label>
          <select value={selectedTimeframe} onChange={e => setSelectedTimeframe(e.target.value)}>
            {SUPPORTED_TIMEFRAMES.map(tf => (
              <option key={tf} value={tf}>{tf}</option>
            ))}
          </select>
        </div>

        {/* Action Buttons */}
        <div className="button-grid">
          <button 
            className="btn btn-secondary flex-center" 
            onClick={handleLocalPreload}
            disabled={progress.status === 'downloading' || progress.status === 'processing'}
            title="Import matching JSON file from public/data/ folder instantly"
          >
            <FileJson size={16} className="margin-r-6" />
            <span>Preload Local File</span>
          </button>

          <button 
            className="btn btn-primary flex-center"
            onClick={handleOnlineDownload}
            disabled={progress.status === 'downloading' || progress.status === 'processing'}
            title="Fetch recent candles from Binance or Yahoo Finance API"
          >
            <Download size={16} className="margin-r-6" />
            <span>Download Online</span>
          </button>
        </div>

        {selectedSymbol === 'DXY' && (
          <button
            className="btn btn-accent flex-center width-full margin-t-10"
            onClick={handleCalculateDXY}
            disabled={progress.status === 'downloading' || progress.status === 'processing'}
            title="Calculate DXY mathematically from EURUSD, GBPUSD, and USDJPY caches"
          >
            <RefreshCw size={16} className="margin-r-6" />
            <span>Compute DXY from Major Pairs</span>
          </button>
        )}
      </div>

      {/* Download Progress Neon Bar */}
      {progress.status !== 'idle' && (
        <div className={`progress-container progress-${progress.status}`}>
          <div className="progress-details">
            <span className="progress-message">{progress.message}</span>
            <span className="progress-pct">{progress.progress}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress.progress}%` }}></div>
          </div>
        </div>
      )}

      {/* Database Cache Grid */}
      <div className="cache-list-container">
        <div className="flex-between margin-b-10">
          <h3>Local Storage Status</h3>
          <button 
            className={`btn-icon ${isLoadingStatus ? 'rotating' : ''}`}
            onClick={refreshStatus}
            title="Refresh database"
          >
            <RefreshCw size={14} />
          </button>
        </div>

        {dbStatuses.length === 0 ? (
          <div className="empty-cache">
            <AlertTriangle className="text-yellow" size={18} />
            <span>No data cached in IndexedDB. Use Preload or Download.</span>
          </div>
        ) : (
          <div className="cache-table-wrapper">
            <table className="cache-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>TF</th>
                  <th>Bars</th>
                  <th>Coverage</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {dbStatuses.map(stat => (
                  <tr key={`${stat.symbol}-${stat.timeframe}`}>
                    <td className="font-bold">{stat.symbol}</td>
                    <td className="text-neon-cyan">{stat.timeframe}</td>
                    <td>{stat.count.toLocaleString()}</td>
                    <td className="text-small">
                      {formatUnix(stat.firstTime)} – {formatUnix(stat.lastTime)}
                    </td>
                    <td>
                      <button 
                        className="btn-delete"
                        onClick={() => handleClearData(stat.symbol, stat.timeframe)}
                        title="Delete cache"
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
