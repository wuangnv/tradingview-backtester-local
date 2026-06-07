import React, { useState, useEffect } from 'react';
import { tradingEngine } from '../services/tradingEngine';
import type { AccountState } from '../services/tradingEngine';
import { replayEngine } from '../services/replayEngine';
import type { ReplayState } from '../services/replayEngine';
import { Settings, RotateCcw, X } from 'lucide-react';

export const PaperTradingPanel: React.FC = () => {
  const [tradeState, setTradeState] = useState<AccountState>({
    balance: 100000,
    equity: 100000,
    positions: [],
    trades: [],
    totalMargin: 0,
    freeMargin: 100000,
    marginLevel: 0,
    brokerConfig: {
      accountType: 'STANDARD_PRO',
      leverage: '1:200',
      accountName: 'wuang1712'
    }
  });

  const [replayState, setReplayState] = useState<ReplayState>({
    isPlaying: false,
    currentIndex: 0,
    totalBars: 0,
    speed: 1000,
    activeSymbol: '',
    activeTimeframe: '',
    currentBar: null
  });

  const [activeSubTab, setActiveSubTab] = useState<'positions' | 'orders' | 'history' | 'balance' | 'journal'>('positions');
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Settings form states
  const [accName, setAccName] = useState('wuang1712');
  const [accType, setAccType] = useState<'STANDARD_PRO' | 'RAW_SPREAD'>('STANDARD_PRO');
  const [accLeverage, setAccLeverage] = useState('1:200');
  const [resetBalanceAmount, setResetBalanceAmount] = useState('100000');

  useEffect(() => {
    const unsubTrading = tradingEngine.subscribe(s => {
      setTradeState(s);
      setAccName(s.brokerConfig.accountName);
      setAccType(s.brokerConfig.accountType);
      setAccLeverage(s.brokerConfig.leverage);
    });

    const unsubReplay = replayEngine.subscribe(setReplayState);
    return () => {
      unsubTrading();
      unsubReplay();
    };
  }, []);

  const handleSaveSettings = () => {
    tradingEngine.updateBrokerConfig({
      accountName: accName,
      accountType: accType,
      leverage: accLeverage
    });
    setShowSettingsModal(false);
  };

  const handleResetAccount = () => {
    const amount = parseFloat(resetBalanceAmount) || 100000;
    if (confirm(`Đặt lại tài khoản Paper Trading? Tất cả lịch sử sẽ bị xóa và số dư đặt về $${amount.toLocaleString()}.`)) {
      tradingEngine.resetAccount(amount);
      setShowSettingsModal(false);
    }
  };

  const handleClosePosition = (id: string) => {
    const bar = replayState.currentBar;
    if (!bar) return;
    tradingEngine.closePosition(id, bar.close, bar.time);
  };

  const handleCloseAll = () => {
    const bar = replayState.currentBar;
    if (!bar) return;
    tradingEngine.closeAll(bar.close, bar.time);
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(val);
  };

  const formatTime = (seconds: number) => {
    const d = new Date(seconds * 1000);
    return `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // Unrealized PnL sum
  const totalUnrealizedPnL = tradeState.positions.reduce((acc, pos) => acc + pos.floatingPnL, 0);

  // Realized PnL sum
  const totalRealizedPnL = tradeState.trades.reduce((acc, trade) => acc + trade.pnl, 0);

  return (
    <div className="glass-panel paper-trading-dashboard-container" style={{ background: '#131722', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', height: '240px', minHeight: '240px', width: '100%', overflow: 'hidden' }}>
      {/* Paper Trading Upper Bar */}
      <div className="dashboard-upper-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 16px', borderBottom: '1px solid rgba(255,255,255,0.05)', background: '#1c2030' }}>
        
        {/* Left Side: Account Name and Config Gear */}
        <div className="account-title-area" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#86868b', fontWeight: 700 }}>Paper Trading</span>
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#f5f5f7' }}>{tradeState.brokerConfig.accountName} USD</span>
          <button 
            onClick={() => setShowSettingsModal(true)}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', padding: '2px', borderRadius: '4px', transition: 'var(--transition)' }}
            className="hover-bright"
            title="Cài đặt tài khoản Exness"
          >
            <Settings size={14} />
          </button>
        </div>

        {/* Center: Live Horizontal Metrics */}
        <div className="account-live-metrics" style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
          
          <div className="metric-item" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#86868b', fontWeight: 700 }}>Số dư (Balance)</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--neon-white)' }}>{formatCurrency(tradeState.balance)}</span>
          </div>

          <div className="metric-item" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#86868b', fontWeight: 700 }}>Vốn khả dụng (Equity)</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--neon-cyan)' }}>{formatCurrency(tradeState.equity)}</span>
          </div>

          <div className="metric-item" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#86868b', fontWeight: 700 }}>PnL Thực tế</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: totalRealizedPnL >= 0 ? 'var(--neon-green)' : 'var(--neon-red)' }}>
              {totalRealizedPnL >= 0 ? '+' : ''}{formatCurrency(totalRealizedPnL)}
            </span>
          </div>

          <div className="metric-item" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#86868b', fontWeight: 700 }}>PnL Tạm tính (Floating)</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: totalUnrealizedPnL >= 0 ? 'var(--neon-green)' : 'var(--neon-red)' }}>
              {totalUnrealizedPnL >= 0 ? '+' : ''}{formatCurrency(totalUnrealizedPnL)}
            </span>
          </div>

          <div className="metric-item" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#86868b', fontWeight: 700 }}>Ký quỹ (Margin)</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--neon-white)' }}>
              {formatCurrency(tradeState.totalMargin)}
              {tradeState.totalMargin > 0 && (
                <span style={{ fontSize: '10px', color: '#86868b', marginLeft: '6px' }}>
                  (Mức: {tradeState.marginLevel.toFixed(1)}%)
                </span>
              )}
            </span>
          </div>

        </div>

        {/* Right Side: Account type label */}
        <div style={{ fontSize: '10px', fontWeight: 700, padding: '3px 8px', borderRadius: '4px', background: tradeState.brokerConfig.accountType === 'STANDARD_PRO' ? 'rgba(0,188,212,0.15)' : 'rgba(191,90,242,0.15)', color: tradeState.brokerConfig.accountType === 'STANDARD_PRO' ? 'var(--neon-cyan)' : 'var(--neon-purple)', border: `1px solid ${tradeState.brokerConfig.accountType === 'STANDARD_PRO' ? 'rgba(0,188,212,0.3)' : 'rgba(191,90,242,0.3)'}` }}>
          Exness {tradeState.brokerConfig.accountType === 'STANDARD_PRO' ? 'Standard Pro' : 'Raw Spread'}
        </div>

      </div>

      {/* Main Bottom Tabs and Content area */}
      <div className="dashboard-tabs-section flex-grow" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        
        {/* Tab Headers */}
        <div className="tabs-header-row" style={{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.05)', background: '#161925', padding: '0 8px' }}>
          {[
            { id: 'positions', label: `Vị thế (${tradeState.positions.length})` },
            { id: 'orders', label: 'Lệnh chờ (0)' },
            { id: 'history', label: `Lịch sử giao dịch (${tradeState.trades.length})` },
            { id: 'balance', label: 'Lịch sử số dư' },
            { id: 'journal', label: 'Nhật ký giao dịch' }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setActiveSubTab(t.id as any)}
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                padding: '10px 14px',
                fontSize: '11px',
                fontWeight: activeSubTab === t.id ? 700 : 500,
                cursor: 'pointer',
                color: activeSubTab === t.id ? '#f5f5f7' : 'var(--text-muted)',
                borderBottom: activeSubTab === t.id ? '2px solid var(--apple-blue)' : 'none',
                transition: 'var(--transition)'
              }}
            >
              {t.label}
            </button>
          ))}

          {tradeState.positions.length > 0 && activeSubTab === 'positions' && (
            <button
              onClick={handleCloseAll}
              style={{
                marginLeft: 'auto',
                alignSelf: 'center',
                background: 'rgba(255,69,58,0.1)',
                border: '1px solid rgba(255,69,58,0.2)',
                borderRadius: '4px',
                color: 'var(--neon-red)',
                padding: '4px 10px',
                fontSize: '10px',
                fontWeight: 'bold',
                cursor: 'pointer',
                transition: 'var(--transition)'
              }}
              className="hover-red-bg"
            >
              Đóng toàn bộ vị thế
            </button>
          )}
        </div>

        {/* Tab Contents View */}
        <div className="tab-viewport flex-grow" style={{ overflowY: 'auto', padding: '10px 16px', boxSizing: 'border-box' }}>
          
          {activeSubTab === 'positions' && (
            <div className="positions-tab-wrapper" style={{ height: '100%' }}>
              {tradeState.positions.length === 0 ? (
                <div style={{ display: 'flex', height: '100px', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '11px' }}>
                  Không có vị thế mở nào. Sử dụng Bảng Đặt Lệnh bên phải để mở vị thế.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', color: 'var(--text-muted)', paddingBottom: '6px' }}>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Cặp Tiền</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Loại</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Khối lượng (Lot)</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Giá Mở Cửa</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Stop Loss (SL)</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Take Profit (TP)</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Giá Hiện Tại</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Ký Quỹ</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Phí Spread</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Lợi Nhuận (Floating)</th>
                      <th style={{ padding: '6px 0', fontWeight: 600, textAlign: 'center' }}>Hành động</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tradeState.positions.map(pos => {
                      return (
                        <tr key={pos.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                          <td style={{ padding: '8px 0', fontWeight: 'bold', color: '#f5f5f7' }}>{pos.symbol}</td>
                          <td style={{ padding: '8px 0' }}>
                            <span style={{ color: pos.type === 'BUY' ? 'var(--neon-green)' : 'var(--neon-red)', fontWeight: 'bold' }}>{pos.type}</span>
                          </td>
                          <td style={{ padding: '8px 0', fontWeight: 600 }}>{pos.size}</td>
                          <td style={{ padding: '8px 0', fontFamily: 'var(--font-mono)' }}>{pos.entryPrice.toFixed(pos.symbol === 'USDJPY' ? 3 : pos.symbol === 'XAUUSD' || pos.symbol === 'BTCUSD' ? 2 : 5)}</td>
                          <td style={{ padding: '8px 0', color: pos.sl ? 'var(--neon-red)' : 'var(--text-muted)' }}>{pos.sl ? pos.sl.toFixed(pos.symbol === 'USDJPY' ? 3 : pos.symbol === 'XAUUSD' || pos.symbol === 'BTCUSD' ? 2 : 5) : 'Không cài'}</td>
                          <td style={{ padding: '8px 0', color: pos.tp ? 'var(--neon-green)' : 'var(--text-muted)' }}>{pos.tp ? pos.tp.toFixed(pos.symbol === 'USDJPY' ? 3 : pos.symbol === 'XAUUSD' || pos.symbol === 'BTCUSD' ? 2 : 5) : 'Không cài'}</td>
                          <td style={{ padding: '8px 0', fontFamily: 'var(--font-mono)', color: 'var(--neon-cyan)' }}>{(replayState.currentBar?.close || pos.entryPrice).toFixed(pos.symbol === 'USDJPY' ? 3 : pos.symbol === 'XAUUSD' || pos.symbol === 'BTCUSD' ? 2 : 5)}</td>
                          <td style={{ padding: '8px 0' }}>{formatCurrency((pos.size * (pos.symbol === 'XAUUSD' ? 100 : pos.symbol === 'BTCUSD' ? 1 : 100000) * pos.entryPrice) / (tradeState.brokerConfig.leverage === 'UNLIMITED' ? 1000000 : parseInt(tradeState.brokerConfig.leverage.split(':')[1] || '200')))}</td>
                          <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>{pos.commission > 0 ? `$${pos.commission.toFixed(2)}` : 'Miễn phí'}</td>
                          <td style={{ padding: '8px 0', fontWeight: 'bold', color: pos.floatingPnL >= 0 ? 'var(--neon-green)' : 'var(--neon-red)' }}>
                            {pos.floatingPnL >= 0 ? '+' : ''}{formatCurrency(pos.floatingPnL)}
                          </td>
                          <td style={{ padding: '8px 0', textAlign: 'center' }}>
                            <button
                              onClick={() => handleClosePosition(pos.id)}
                              style={{
                                background: 'rgba(255,255,255,0.05)',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '4px',
                                color: 'var(--neon-white)',
                                padding: '3px 8px',
                                fontSize: '10px',
                                cursor: 'pointer',
                                transition: 'var(--transition)'
                              }}
                              className="hover-red-bg"
                            >
                              Đóng lệnh
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeSubTab === 'orders' && (
            <div style={{ display: 'flex', height: '100px', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '11px' }}>
              Không có lệnh giới hạn (Limit) hoặc lệnh dừng (Stop) đang chờ kích hoạt.
            </div>
          )}

          {activeSubTab === 'history' && (
            <div className="history-tab-wrapper">
              {tradeState.trades.length === 0 ? (
                <div style={{ display: 'flex', height: '100px', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '11px' }}>
                  Chưa có lịch sử giao dịch. Các lệnh giao dịch đã đóng sẽ hiển thị ở đây.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', color: 'var(--text-muted)', paddingBottom: '6px' }}>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Mã</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Cặp Tiền</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Loại</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Lot</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Giá Vào</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Giá Đóng</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Hoa Hồng</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Lợi Nhuận (PnL)</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Thời Gian Vào</th>
                      <th style={{ padding: '6px 0', fontWeight: 600 }}>Thời Gian Đóng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tradeState.trades.slice().reverse().map(trade => (
                      <tr key={trade.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                        <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>{trade.id}</td>
                        <td style={{ padding: '8px 0', fontWeight: 'bold', color: '#f5f5f7' }}>{trade.symbol}</td>
                        <td style={{ padding: '8px 0' }}>
                          <span style={{ color: trade.type === 'BUY' ? 'var(--neon-green)' : 'var(--neon-red)', fontWeight: 'bold' }}>{trade.type}</span>
                        </td>
                        <td style={{ padding: '8px 0', fontWeight: 600 }}>{trade.size}</td>
                        <td style={{ padding: '8px 0', fontFamily: 'var(--font-mono)' }}>{trade.entryPrice.toFixed(trade.symbol === 'USDJPY' ? 3 : trade.symbol === 'XAUUSD' || trade.symbol === 'BTCUSD' ? 2 : 5)}</td>
                        <td style={{ padding: '8px 0', fontFamily: 'var(--font-mono)' }}>{trade.closePrice.toFixed(trade.symbol === 'USDJPY' ? 3 : trade.symbol === 'XAUUSD' || trade.symbol === 'BTCUSD' ? 2 : 5)}</td>
                        <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>{trade.commission > 0 ? `$${trade.commission.toFixed(2)}` : 'Miễn phí'}</td>
                        <td style={{ padding: '8px 0', fontWeight: 'bold', color: trade.pnl >= 0 ? 'var(--neon-green)' : 'var(--neon-red)' }}>
                          {trade.pnl >= 0 ? '+' : ''}{formatCurrency(trade.pnl)}
                        </td>
                        <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>{formatTime(trade.entryTime)}</td>
                        <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>{formatTime(trade.closeTime)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeSubTab === 'balance' && (
            <div className="balance-tab-wrapper">
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', color: 'var(--text-muted)', paddingBottom: '6px' }}>
                    <th style={{ padding: '6px 0', fontWeight: 600 }}>Hành Động</th>
                    <th style={{ padding: '6px 0', fontWeight: 600 }}>Thay Đổi</th>
                    <th style={{ padding: '6px 0', fontWeight: 600 }}>Số Dư Mới</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                    <td style={{ padding: '8px 0', color: 'var(--neon-green)', fontWeight: 'bold' }}>Khởi Tạo Tài Khoản</td>
                    <td style={{ padding: '8px 0', color: 'var(--neon-green)', fontWeight: 'bold' }}>+$100,000.00</td>
                    <td style={{ padding: '8px 0', fontWeight: 'bold' }}>$100,000.00</td>
                  </tr>
                  {tradeState.trades.map(trade => (
                    <tr key={trade.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                      <td style={{ padding: '8px 0' }}>Đóng giao dịch #{trade.id} ({trade.symbol})</td>
                      <td style={{ padding: '8px 0', color: trade.pnl >= 0 ? 'var(--neon-green)' : 'var(--neon-red)', fontWeight: 'bold' }}>
                        {trade.pnl >= 0 ? '+' : ''}{formatCurrency(trade.pnl)}
                      </td>
                      <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>--</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeSubTab === 'journal' && (
            <div style={{ fontSize: '11px', color: 'var(--text-normal)' }}>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <span className="text-neon-cyan" style={{ fontWeight: 'bold' }}>[Hệ thống]</span>
                <span style={{ color: 'var(--text-muted)' }}>Nhật ký hoạt động backtesting hoạt động bình thường.</span>
              </div>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <span className="text-neon-green" style={{ fontWeight: 'bold' }}>[Exness]</span>
                <span>Tài khoản {tradeState.brokerConfig.accountName} sử dụng đòn bẩy {tradeState.brokerConfig.leverage} đang kết nối trực tuyến.</span>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Account Settings Overlay Modal (Premium Custom Popover) */}
      {showSettingsModal && (
        <div className="settings-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1500 }}>
          <div className="glass-panel-floating settings-modal-body" style={{ width: '400px', background: '#1c1c1e', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '14px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            
            {/* Modal Header */}
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '10px' }}>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--neon-white)' }}>Cài đặt tài khoản (Account settings)</h3>
              <button 
                onClick={() => setShowSettingsModal(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Form inputs */}
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              
              <div className="form-group flex-column" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Tên tài khoản (Account name)</label>
                <input 
                  type="text" 
                  value={accName}
                  onChange={e => setAccName(e.target.value)}
                  style={{ background: '#2c2c2e', border: '1px solid rgba(255,255,255,0.08)', padding: '8px 12px', borderRadius: '6px', color: 'var(--neon-white)', fontSize: '12px', outline: 'none' }}
                />
              </div>

              <div className="form-group flex-column" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Loại tài khoản (Exness Broker Account Type)</label>
                <select 
                  value={accType}
                  onChange={e => setAccType(e.target.value as any)}
                  style={{ background: '#2c2c2e', border: '1px solid rgba(255,255,255,0.08)', padding: '8px 12px', borderRadius: '6px', color: 'var(--neon-white)', fontSize: '12px', outline: 'none', cursor: 'pointer' }}
                >
                  <option value="STANDARD_PRO">Exness Standard Pro (Spread thấp, Miễn phí qua đêm, Miễn hoa hồng)</option>
                  <option value="RAW_SPREAD">Exness Raw Spread (Spread = 0.0, Hoa hồng $7.00 round turn)</option>
                </select>
              </div>

              <div className="form-group flex-column" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Đòn bẩy ngoại hối (Forex Leverage)</label>
                <select 
                  value={accLeverage}
                  onChange={e => setAccLeverage(e.target.value)}
                  style={{ background: '#2c2c2e', border: '1px solid rgba(255,255,255,0.08)', padding: '8px 12px', borderRadius: '6px', color: 'var(--neon-white)', fontSize: '12px', outline: 'none', cursor: 'pointer' }}
                >
                  <option value="1:1">Đòn bẩy 1:1</option>
                  <option value="1:50">Đòn bẩy 1:50</option>
                  <option value="1:200">Đòn bẩy 1:200 (Khuyên dùng)</option>
                  <option value="1:2000">Đòn bẩy 1:2000</option>
                  <option value="UNLIMITED">Đòn bẩy Vô hạn (Exness Unlimited)</option>
                </select>
              </div>

              <div className="form-group flex-column" style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px', marginTop: '6px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Số dư đặt lại (Reset Account Balance amount)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input 
                    type="number" 
                    value={resetBalanceAmount}
                    onChange={e => setResetBalanceAmount(e.target.value)}
                    style={{ flex: 1, background: '#2c2c2e', border: '1px solid rgba(255,255,255,0.08)', padding: '8px 12px', borderRadius: '6px', color: 'var(--neon-white)', fontSize: '12px', outline: 'none' }}
                  />
                  <button
                    onClick={handleResetAccount}
                    style={{ background: 'rgba(255,69,58,0.1)', border: '1px solid rgba(255,69,58,0.2)', color: 'var(--neon-red)', borderRadius: '6px', padding: '0 12px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', transition: 'var(--transition)' }}
                    className="hover-red-bg"
                  >
                    <RotateCcw size={12} />
                    Đặt lại
                  </button>
                </div>
              </div>

            </div>

            {/* Modal Footer actions */}
            <div className="modal-footer" style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px', marginTop: '4px' }}>
              <button
                onClick={() => setShowSettingsModal(false)}
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', padding: '8px 16px', color: 'var(--neon-white)', fontSize: '11px', fontWeight: 600, cursor: 'pointer', transition: 'var(--transition)' }}
              >
                Hủy bỏ
              </button>
              <button
                onClick={handleSaveSettings}
                style={{ background: 'var(--apple-blue)', border: 'none', borderRadius: '6px', padding: '8px 16px', color: '#fff', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', transition: 'var(--transition)' }}
              >
                Lưu cài đặt
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
