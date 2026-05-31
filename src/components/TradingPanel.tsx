import React, { useState, useEffect } from 'react';
import { tradingEngine } from '../services/tradingEngine';
import type { AccountState } from '../services/tradingEngine';
import { replayEngine } from '../services/replayEngine';
import type { ReplayState } from '../services/replayEngine';
import { TrendingUp, DollarSign, Shield, RotateCcw, AlertTriangle } from 'lucide-react';

export const TradingPanel: React.FC = () => {
  const [tradeState, setTradeState] = useState<AccountState>({
    balance: 10000,
    equity: 10000,
    positions: [],
    trades: []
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

  const [lotSize, setLotSize] = useState(1.0);
  const [activeTab, setActiveTab] = useState<'positions' | 'history'>('positions');

  // Subscribe to changes in engines
  useEffect(() => {
    const unsubTrading = tradingEngine.subscribe(setTradeState);
    const unsubReplay = replayEngine.subscribe(setReplayState);

    tradingEngine.loadFromLocal();

    return () => {
      unsubTrading();
      unsubReplay();
    };
  }, []);

  // Sync tickers from replay changes
  useEffect(() => {
    if (replayState.currentBar) {
      tradingEngine.onReplayTick(replayState.currentBar);
    }
  }, [replayState.currentIndex, replayState.currentBar]);

  const handleOpenPosition = (type: 'BUY' | 'SELL') => {
    const bar = replayState.currentBar;
    if (!bar) {
      alert('Replay is not active. Please load a pair and start Replay mode first.');
      return;
    }
    tradingEngine.openPosition(
      replayState.activeSymbol,
      type,
      bar.close,
      lotSize,
      bar.time
    );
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

  const handleResetAccount = () => {
    if (confirm('Reset backtest account stats? Balance will reset to $10,000.')) {
      tradingEngine.resetAccount(10000);
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(val);
  };

  const formatTime = (seconds: number) => {
    const d = new Date(seconds * 1000);
    return `${d.getDate()}/${d.getMonth()+1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  return (
    <div className="glass-panel trading-panel-container">
      <div className="panel-header">
        <TrendingUp className="icon text-neon-green" />
        <h2>Simulated Trading</h2>
      </div>

      {/* Account Balance and Equity */}
      <div className="account-summary">
        <div className="summary-card">
          <div className="summary-label">
            <DollarSign size={14} className="text-gray" />
            <span>Balance</span>
          </div>
          <div className="summary-value text-neon-cyan">
            {formatCurrency(tradeState.balance)}
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-label">
            <Shield size={14} className="text-gray" />
            <span>Equity</span>
          </div>
          <div className={`summary-value ${tradeState.equity >= tradeState.balance ? 'text-neon-green' : 'text-neon-red'}`}>
            {formatCurrency(tradeState.equity)}
          </div>
        </div>
      </div>

      {/* Lot Sizing Controls */}
      <div className="trading-controls">
        <div className="lot-control">
          <label>Lot Size</label>
          <div className="lot-input-wrapper">
            <input 
              type="number" 
              step="0.01" 
              min="0.01" 
              max="100"
              value={lotSize} 
              onChange={e => setLotSize(Math.max(0.01, Number(e.target.value)))}
            />
          </div>
        </div>

        {/* Quick Lot Buttons */}
        <div className="quick-lots">
          {[0.1, 0.5, 1.0, 5.0, 10.0].map(val => (
            <button 
              key={val} 
              className={`lot-btn ${lotSize === val ? 'active' : ''}`}
              onClick={() => setLotSize(val)}
            >
              {val}
            </button>
          ))}
        </div>

        {/* Trade Execution Buttons */}
        {replayState.currentBar ? (
          <div className="execution-grid">
            <button 
              className="btn btn-buy flex-center text-neon-green"
              onClick={() => handleOpenPosition('BUY')}
            >
              <span>BUY</span>
              <span className="execution-price">@ {replayState.currentBar.close.toFixed(4)}</span>
            </button>

            <button 
              className="btn btn-sell flex-center text-neon-red"
              onClick={() => handleOpenPosition('SELL')}
            >
              <span>SELL</span>
              <span className="execution-price">@ {replayState.currentBar.close.toFixed(4)}</span>
            </button>
          </div>
        ) : (
          <div className="trade-disabled-banner">
            <AlertTriangle size={16} className="text-yellow margin-r-6" />
            <span>Load local chart and start replay to execute trades</span>
          </div>
        )}
      </div>

      {/* Positions and Trades Tabs */}
      <div className="trading-tabs">
        <div className="tab-buttons">
          <button 
            className={`tab-btn ${activeTab === 'positions' ? 'active' : ''}`}
            onClick={() => setActiveTab('positions')}
          >
            Positions ({tradeState.positions.length})
          </button>
          <button 
            className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            History ({tradeState.trades.length})
          </button>
        </div>

        <div className="tab-content">
          {activeTab === 'positions' ? (
            <div className="positions-list">
              {tradeState.positions.length === 0 ? (
                <div className="empty-tab">No open positions.</div>
              ) : (
                <>
                  <div className="flex-end margin-b-10">
                    <button className="btn btn-close-all btn-small" onClick={handleCloseAll}>
                      Close All Positions
                    </button>
                  </div>
                  <div className="trade-scroll">
                    {tradeState.positions.map(pos => (
                      <div key={pos.id} className={`position-row border-left-${pos.type.toLowerCase()}`}>
                        <div className="flex-between">
                          <span className="font-bold">{pos.symbol}</span>
                          <span className={`badge badge-${pos.type.toLowerCase()}`}>{pos.type}</span>
                        </div>
                        <div className="flex-between margin-t-4 text-small text-gray">
                          <span>{pos.size} Lots @ {pos.entryPrice.toFixed(4)}</span>
                          <span>{formatTime(pos.entryTime)}</span>
                        </div>
                        <div className="flex-between margin-t-6 align-center">
                          <span className={`pnl-value font-bold ${pos.floatingPnL >= 0 ? 'text-green' : 'text-red'}`}>
                            {pos.floatingPnL >= 0 ? '+' : ''}{formatCurrency(pos.floatingPnL)}
                          </span>
                          <button 
                            className="btn btn-close btn-small"
                            onClick={() => handleClosePosition(pos.id)}
                          >
                            Close
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="history-list">
              {tradeState.trades.length === 0 ? (
                <div className="empty-tab">No completed trades.</div>
              ) : (
                <div className="trade-scroll">
                  {tradeState.trades.slice().reverse().map(trade => (
                    <div key={trade.id} className="history-row">
                      <div className="flex-between">
                        <div className="flex-align-center">
                          <span className="font-bold margin-r-6">{trade.symbol}</span>
                          <span className={`badge badge-${trade.type.toLowerCase()} text-tiny`}>{trade.type}</span>
                        </div>
                        <span className={`pnl-value font-bold ${trade.pnl >= 0 ? 'text-green' : 'text-red'}`}>
                          {trade.pnl >= 0 ? '+' : ''}{formatCurrency(trade.pnl)}
                        </span>
                      </div>
                      <div className="flex-between margin-t-4 text-small text-gray">
                        <span>Size: {trade.size} lot</span>
                        <span>
                          {trade.entryPrice.toFixed(4)} → {trade.closePrice.toFixed(4)}
                        </span>
                      </div>
                      <div className="flex-between margin-t-4 text-tiny text-gray">
                        <span>In: {formatTime(trade.entryTime)}</span>
                        <span>Out: {formatTime(trade.closeTime)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="panel-footer">
        <button className="btn btn-reset flex-center text-red" onClick={handleResetAccount}>
          <RotateCcw size={14} className="margin-r-6" />
          <span>Reset Balance</span>
        </button>
      </div>
    </div>
  );
};
