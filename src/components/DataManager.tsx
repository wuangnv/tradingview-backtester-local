import React, { useState, useEffect } from 'react';
import { dbService } from '../services/database';
import type { DatabaseStatus } from '../services/database';
import { Database, AlertTriangle, RefreshCw, Trash2, ShieldCheck } from 'lucide-react';

interface DataManagerProps {
  onDataLoaded: () => void;
}

export const DataManager: React.FC<DataManagerProps> = ({ onDataLoaded }) => {
  const [dbStatuses, setDbStatuses] = useState<DatabaseStatus[]>([]);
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

  const handleClearData = async (symbol: string, timeframe: string) => {
    if (confirm(`Bạn có chắc chắn muốn xóa bộ nhớ đệm cho ${symbol} (${timeframe})?`)) {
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
        <h2>Dữ liệu Cục bộ</h2>
      </div>

      {/* Dynamic Status Card */}
      <div className="lazy-status-card glass-panel-inner margin-b-12">
        <div className="flex-align-center text-neon-cyan font-bold margin-b-6">
          <ShieldCheck size={16} className="margin-r-6" />
          <span>Tải lười Tự động (Lazy Loading)</span>
        </div>
        <p className="panel-description" style={{ fontSize: '11px', margin: 0 }}>
          Dữ liệu nến chất lượng cao từ Dukascopy sẽ được tự động tải ngầm theo phân khối (Chunks) khi bạn mở biểu đồ hoặc cuộn thời gian. 100% tự động, không cần thao tác tải thủ công.
        </p>
      </div>

      {/* Database Cache Grid */}
      <div className="cache-list-container">
        <div className="flex-between margin-b-10">
          <h3>Bộ nhớ tạm (IndexedDB)</h3>
          <button 
            className={`btn-icon ${isLoadingStatus ? 'rotating' : ''}`}
            onClick={refreshStatus}
            title="Làm mới cơ sở dữ liệu"
          >
            <RefreshCw size={14} />
          </button>
        </div>

        {dbStatuses.length === 0 ? (
          <div className="empty-cache">
            <AlertTriangle className="text-yellow" size={18} />
            <span>Bộ nhớ đệm hiện đang trống. Hãy chọn một cặp tiền và khung thời gian ở thanh Tiêu đề để bắt đầu.</span>
          </div>
        ) : (
          <div className="cache-table-wrapper">
            <table className="cache-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>TF</th>
                  <th>Nến nạp</th>
                  <th>Phạm vi</th>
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
                        title="Xóa bộ nhớ đệm"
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
