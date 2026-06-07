import React, { useState, useEffect } from 'react';
import { tradingEngine, getSpread } from '../services/tradingEngine';
import type { AccountState } from '../services/tradingEngine';
import { replayEngine } from '../services/replayEngine';
import type { ReplayState } from '../services/replayEngine';
import { AlertTriangle } from 'lucide-react';

export const OrderPanel: React.FC = () => {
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

  const [orderType, setOrderType] = useState<'market' | 'limit' | 'stop'>('market');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [lotSize, setLotSize] = useState(1.0);
  const [stopLoss, setStopLoss] = useState<string>('');
  const [takeProfit, setTakeProfit] = useState<string>('');
  
  // Limit/Stop pending orders simulation triggers
  const [pendingPrice, setPendingPrice] = useState<string>('');

  useEffect(() => {
    const unsubTrading = tradingEngine.subscribe(setTradeState);
    const unsubReplay = replayEngine.subscribe(setReplayState);

    tradingEngine.loadFromLocal();

    return () => {
      unsubTrading();
      unsubReplay();
    };
  }, []);

  // Sync tick for SL/TP scans
  useEffect(() => {
    if (replayState.currentBar) {
      tradingEngine.onReplayTick(replayState.currentBar);
    }
  }, [replayState.currentIndex, replayState.currentBar]);

  const handlePlaceOrder = () => {
    const bar = replayState.currentBar;
    if (!bar) {
      alert('Chưa tải replay nến. Vui lòng nạp cặp tiền và chạy replay trước.');
      return;
    }

    const slVal = stopLoss ? parseFloat(stopLoss) : undefined;
    const tpVal = takeProfit ? parseFloat(takeProfit) : undefined;

    if (slVal && slVal <= 0) {
      alert('Stop Loss phải lớn hơn 0');
      return;
    }
    if (tpVal && tpVal <= 0) {
      alert('Take Profit phải lớn hơn 0');
      return;
    }

    if (orderType === 'market') {
      tradingEngine.openPosition(
        replayState.activeSymbol,
        side,
        bar.close,
        lotSize,
        bar.time,
        slVal,
        tpVal
      );
      
      // Clear SL/TP inputs
      setStopLoss('');
      setTakeProfit('');
    } else {
      // Limit or Stop
      alert(`Đơn đặt lệnh ${orderType.toUpperCase()} hiện đang chạy thử nghiệm. Trình backtest ưu tiên lệnh Market để khớp tức thì.`);
    }
  };

  const getActiveSpreadPips = () => {
    if (!replayState.activeSymbol) return 0;
    const rawSpread = getSpread(replayState.activeSymbol, tradeState.brokerConfig.accountType);
    if (replayState.activeSymbol.toUpperCase().includes('XAUUSD')) {
      return (rawSpread).toFixed(1) + ' USD';
    }
    if (replayState.activeSymbol.toUpperCase().includes('BTCUSD')) {
      return (rawSpread).toFixed(2) + ' USD';
    }
    // Forex
    const pipFactor = replayState.activeSymbol.toUpperCase().includes('JPY') ? 0.01 : 0.0001;
    return (rawSpread / pipFactor).toFixed(1) + ' pips';
  };

  const getEstimatedCostAndMargin = () => {
    const bar = replayState.currentBar;
    if (!bar) return { estPrice: 0, estMargin: 0, openFee: 0 };
    
    const spread = getSpread(replayState.activeSymbol, tradeState.brokerConfig.accountType);
    const estPrice = side === 'BUY' ? bar.close + spread : bar.close;
    
    // Margin required
    let lev = 200;
    if (tradeState.brokerConfig.leverage === 'UNLIMITED') {
      lev = 1000000;
    } else {
      const match = tradeState.brokerConfig.leverage.match(/:(\d+)$/);
      if (match) {
        lev = parseInt(match[1], 10);
      }
    }
    
    const contractSize = replayState.activeSymbol.toUpperCase() === 'XAUUSD' ? 100 : replayState.activeSymbol.toUpperCase() === 'BTCUSD' ? 1 : 100000;
    const estMargin = (lotSize * contractSize * estPrice) / lev;
    const openFee = tradeState.brokerConfig.accountType === 'RAW_SPREAD' ? lotSize * 3.5 : 0;

    return { estPrice, estMargin, openFee };
  };

  const { estPrice, estMargin, openFee } = getEstimatedCostAndMargin();
  const symbol = replayState.activeSymbol || 'EURUSD';

  return (
    <div className="glass-panel order-panel-container flex-column" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Side Selectors (BUY / SELL) Tabs */}
      <div className="side-tabs-wrapper" style={{ display: 'flex', borderRadius: '8px', overflow: 'hidden', marginBottom: '16px', background: '#1c1c1e', padding: '3px' }}>
        <button
          className={`side-tab-btn buy-tab ${side === 'BUY' ? 'active' : ''}`}
          onClick={() => setSide('BUY')}
          style={{
            flex: 1,
            padding: '10px',
            border: 'none',
            outline: 'none',
            fontWeight: 'bold',
            fontSize: '13px',
            cursor: 'pointer',
            borderRadius: '6px',
            transition: 'var(--transition)',
            background: side === 'BUY' ? 'var(--neon-green)' : 'transparent',
            color: side === 'BUY' ? '#000' : 'var(--text-muted)'
          }}
        >
          MUA (BUY)
        </button>
        <button
          className={`side-tab-btn sell-tab ${side === 'SELL' ? 'active' : ''}`}
          onClick={() => setSide('SELL')}
          style={{
            flex: 1,
            padding: '10px',
            border: 'none',
            outline: 'none',
            fontWeight: 'bold',
            fontSize: '13px',
            cursor: 'pointer',
            borderRadius: '6px',
            transition: 'var(--transition)',
            background: side === 'SELL' ? 'var(--neon-red)' : 'transparent',
            color: side === 'SELL' ? '#fff' : 'var(--text-muted)'
          }}
        >
          BÁN (SELL)
        </button>
      </div>

      {/* Order Type Tabs */}
      <div className="order-type-tabs" style={{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.06)', marginBottom: '16px' }}>
        {(['market', 'limit', 'stop'] as const).map(t => (
          <button
            key={t}
            className={`type-tab ${orderType === t ? 'active' : ''}`}
            onClick={() => setOrderType(t)}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              padding: '8px 0',
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
              cursor: 'pointer',
              color: orderType === t ? 'var(--neon-cyan)' : 'var(--text-muted)',
              borderBottom: orderType === t ? '2px solid var(--neon-cyan)' : 'none',
              transition: 'var(--transition)'
            }}
          >
            {t === 'market' ? 'Thị trường' : t === 'limit' ? 'Giới hạn' : 'Dừng'}
          </button>
        ))}
      </div>

      {/* Inputs Form */}
      <div className="order-inputs-form" style={{ display: 'flex', flexDirection: 'column', gap: '14px', flex: 1 }}>
        {/* Pending price input if not market */}
        {orderType !== 'market' && (
          <div className="input-group">
            <label className="input-label" style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-muted)' }}>Mức Giá Kích Hoạt</label>
            <input
              type="number"
              step="0.0001"
              placeholder="0.00000"
              value={pendingPrice}
              onChange={e => setPendingPrice(e.target.value)}
              style={{
                width: '100%',
                background: '#1c1c1e',
                border: '1px solid rgba(255,255,255,0.08)',
                padding: '10px',
                borderRadius: '6px',
                color: 'var(--neon-white)',
                fontWeight: 600,
                outline: 'none',
                marginTop: '4px'
              }}
            />
          </div>
        )}

        {/* Lot Size Selection */}
        <div className="input-group">
          <div className="flex-between" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="input-label" style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-muted)' }}>Khối lượng (Lots)</label>
            <span className="text-tiny text-neon-cyan" style={{ fontSize: '11px', fontWeight: 'bold' }}>1 Lot = {symbol === 'XAUUSD' ? '100oz' : symbol === 'BTCUSD' ? '1BTC' : '100k units'}</span>
          </div>
          <input
            type="number"
            step="0.01"
            min="0.01"
            max="100"
            value={lotSize}
            onChange={e => setLotSize(Math.max(0.01, Number(e.target.value)))}
            style={{
              width: '100%',
              background: '#1c1c1e',
              border: '1px solid rgba(255,255,255,0.08)',
              padding: '10px',
              borderRadius: '6px',
              color: 'var(--neon-white)',
              fontWeight: 600,
              outline: 'none',
              marginTop: '4px'
            }}
          />
          {/* Quick Lot Buttons */}
          <div className="quick-lots-grid" style={{ display: 'flex', gap: '4px', marginTop: '6px' }}>
            {[0.1, 0.5, 1.0, 5.0, 10.0].map(val => (
              <button
                key={val}
                className={`quick-lot-btn ${lotSize === val ? 'active' : ''}`}
                onClick={() => setLotSize(val)}
                style={{
                  flex: 1,
                  background: lotSize === val ? 'rgba(0,188,212,0.15)' : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${lotSize === val ? 'var(--neon-cyan)' : 'rgba(255,255,255,0.06)'}`,
                  color: lotSize === val ? 'var(--neon-cyan)' : 'var(--text-normal)',
                  padding: '6px 0',
                  borderRadius: '4px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'var(--transition)'
                }}
              >
                {val}
              </button>
            ))}
          </div>
        </div>

        {/* Stop Loss Input */}
        <div className="input-group">
          <label className="input-label" style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-muted)' }}>Chặn Lỗ (Stop Loss)</label>
          <input
            type="number"
            step="0.0001"
            placeholder="Không cài đặt SL"
            value={stopLoss}
            onChange={e => setStopLoss(e.target.value)}
            style={{
              width: '100%',
              background: '#1c1c1e',
              border: '1px solid rgba(255,255,255,0.08)',
              padding: '10px',
              borderRadius: '6px',
              color: 'var(--neon-white)',
              fontWeight: 600,
              outline: 'none',
              marginTop: '4px'
            }}
          />
        </div>

        {/* Take Profit Input */}
        <div className="input-group">
          <label className="input-label" style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-muted)' }}>Chốt Lời (Take Profit)</label>
          <input
            type="number"
            step="0.0001"
            placeholder="Không cài đặt TP"
            value={takeProfit}
            onChange={e => setTakeProfit(e.target.value)}
            style={{
              width: '100%',
              background: '#1c1c1e',
              border: '1px solid rgba(255,255,255,0.08)',
              padding: '10px',
              borderRadius: '6px',
              color: 'var(--neon-white)',
              fontWeight: 600,
              outline: 'none',
              marginTop: '4px'
            }}
          />
        </div>

        {/* Live Info card (Exness configuration) */}
        <div className="info-summary-card" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', padding: '10px', borderRadius: '6px', fontSize: '11px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div className="info-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Tài khoản:</span>
            <span style={{ color: 'var(--neon-white)', fontWeight: 600 }}>Exness {tradeState.brokerConfig.accountType === 'STANDARD_PRO' ? 'Standard Pro' : 'Raw Spread'}</span>
          </div>
          <div className="info-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Đòn bẩy (Leverage):</span>
            <span style={{ color: 'var(--neon-white)', fontWeight: 600 }}>{tradeState.brokerConfig.leverage}</span>
          </div>
          <div className="info-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Chênh lệch (Spread):</span>
            <span style={{ color: 'var(--neon-cyan)', fontWeight: 600 }}>{getActiveSpreadPips()}</span>
          </div>
          {openFee > 0 && (
            <div className="info-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Phí mở lệnh (Commission):</span>
              <span style={{ color: 'var(--neon-red)', fontWeight: 600 }}>${openFee.toFixed(2)}</span>
            </div>
          )}
          <div className="info-row" style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '6px', marginTop: '2px' }}>
            <span>Ký quỹ ước tính:</span>
            <span style={{ color: 'var(--neon-green)', fontWeight: 600 }}>${estMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>
      </div>

      {/* Place Order Exec Button */}
      <div className="execution-action-wrapper" style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        {replayState.currentBar ? (
          <button
            className={`btn-order-execution ${side === 'BUY' ? 'btn-order-buy' : 'btn-order-sell'}`}
            onClick={handlePlaceOrder}
            style={{
              width: '100%',
              padding: '12px',
              border: 'none',
              outline: 'none',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              transition: 'var(--transition)',
              boxShadow: side === 'BUY' ? '0 4px 12px rgba(52,199,89,0.3)' : '0 4px 12px rgba(255,69,58,0.3)',
              background: side === 'BUY' ? 'var(--neon-green)' : 'var(--neon-red)',
              color: side === 'BUY' ? '#000' : '#fff'
            }}
          >
            <span>Đặt Lệnh {side === 'BUY' ? 'MUA' : 'BÁN'} (Market)</span>
            <span className="price-tag" style={{ fontSize: '11px', opacity: 0.85 }}>@ {estPrice.toFixed(symbol === 'USDJPY' ? 3 : symbol === 'XAUUSD' || symbol === 'BTCUSD' ? 2 : 5)}</span>
          </button>
        ) : (
          <div className="trade-disabled-banner" style={{ background: 'rgba(255,193,7,0.1)', border: '1px solid rgba(255,193,7,0.2)', borderRadius: '8px', padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffb300', fontSize: '11px', fontWeight: 600 }}>
            <AlertTriangle size={14} style={{ marginRight: '6px' }} />
            <span>Vui lòng chạy Replay để mở đặt lệnh</span>
          </div>
        )}
      </div>
    </div>
  );
};
