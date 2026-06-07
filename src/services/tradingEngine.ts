import { dbService } from './database';
import type { Bar } from './database';

export interface BrokerConfig {
  accountType: 'STANDARD_PRO' | 'RAW_SPREAD';
  leverage: string; // e.g. "1:1", "1:50", "1:200", "1:2000", "UNLIMITED"
  accountName: string;
}

export interface Position {
  id: string;
  symbol: string;
  type: 'BUY' | 'SELL';
  entryPrice: number;
  size: number; // in lots
  entryTime: number;
  floatingPnL: number;
  sl?: number;
  tp?: number;
  commission: number; // commission charged so far
}

export interface CompletedTrade {
  id: string;
  symbol: string;
  type: 'BUY' | 'SELL';
  entryPrice: number;
  closePrice: number;
  size: number;
  entryTime: number;
  closeTime: number;
  pnl: number;
  sl?: number;
  tp?: number;
  commission: number;
}

export interface AccountState {
  balance: number;
  equity: number;
  positions: Position[];
  trades: CompletedTrade[];
  totalMargin: number;
  freeMargin: number;
  marginLevel: number;
  brokerConfig: BrokerConfig;
}

export type TradingListener = (state: AccountState) => void;

export function getSpread(symbol: string, accountType: 'STANDARD_PRO' | 'RAW_SPREAD'): number {
  if (accountType === 'RAW_SPREAD') return 0;
  
  const sym = symbol.toUpperCase();
  if (sym.includes('EURUSD')) return 0.00006;
  if (sym.includes('GBPUSD')) return 0.00007;
  if (sym.includes('AUDUSD')) return 0.00008;
  if (sym.includes('USDJPY')) return 0.007;
  if (sym.includes('XAUUSD')) return 1.2;
  if (sym.includes('BTCUSD')) return 2.50;
  
  // Fallback for 5-decimal pairs
  return 0.0001;
}

class TradingEngine {
  private listeners = new Set<TradingListener>();

  public balance = 100000;
  public equity = 100000;
  public positions: Position[] = [];
  public trades: CompletedTrade[] = [];
  
  public brokerConfig: BrokerConfig = {
    accountType: 'STANDARD_PRO',
    leverage: '1:200',
    accountName: 'wuang1712'
  };

  public subscribe(listener: TradingListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const state = this.getState();
    this.listeners.forEach(listener => listener(state));
  }

  public getMarginMetrics() {
    let totalMargin = 0;
    
    // Parse leverage
    let lev = 200;
    if (this.brokerConfig.leverage === 'UNLIMITED') {
      lev = 1000000;
    } else {
      const match = this.brokerConfig.leverage.match(/:(\d+)$/);
      if (match) {
        lev = parseInt(match[1], 10);
      }
    }
    
    for (const pos of this.positions) {
      const contractSize = pos.symbol === 'XAUUSD' ? 100 : pos.symbol === 'BTCUSD' ? 1 : 100000;
      // Margin = (Size * ContractSize * EntryPrice) / Leverage
      const margin = (pos.size * contractSize * pos.entryPrice) / lev;
      totalMargin += margin;
    }
    
    const freeMargin = this.equity - totalMargin;
    const marginLevel = totalMargin > 0 ? (this.equity / totalMargin) * 100 : 0;
    
    return { totalMargin, freeMargin, marginLevel };
  }

  public getState(): AccountState {
    const { totalMargin, freeMargin, marginLevel } = this.getMarginMetrics();
    return {
      balance: this.balance,
      equity: this.equity,
      positions: [...this.positions],
      trades: [...this.trades],
      totalMargin,
      freeMargin,
      marginLevel,
      brokerConfig: this.brokerConfig
    };
  }

  /**
   * Reset account stats
   */
  public resetAccount(startBalance = 100000): void {
    this.balance = startBalance;
    this.equity = startBalance;
    this.positions = [];
    this.trades = [];
    
    this.saveToLocal();
    this.notify();
  }

  public updateBrokerConfig(config: Partial<BrokerConfig>): void {
    this.brokerConfig = { ...this.brokerConfig, ...config };
    
    // Recalculate equity and margins
    if (this.positions.length > 0) {
      const lastPrice = this.positions[this.positions.length - 1].entryPrice;
      this.recalculateEquity(lastPrice);
    } else {
      this.equity = this.balance;
    }
    
    this.saveToLocal();
    this.notify();
  }

  /**
   * Opens a new market position (BUY or SELL)
   */
  public openPosition(
    symbol: string,
    type: 'BUY' | 'SELL',
    price: number, // current bid price (bar.close)
    size: number, // lots
    time: number,
    sl?: number,
    tp?: number
  ): void {
    const id = Math.random().toString(36).substring(2, 11);
    const sym = symbol.toUpperCase();
    const spread = getSpread(sym, this.brokerConfig.accountType);
    
    // BUY executed at Ask = Bid + Spread
    // SELL executed at Bid = price
    const entryPrice = type === 'BUY' ? price + spread : price;
    
    // Open commission for Raw Spread
    const openComm = this.brokerConfig.accountType === 'RAW_SPREAD' ? size * 3.5 : 0;
    this.balance -= openComm;

    const newPosition: Position = {
      id,
      symbol: sym,
      type,
      entryPrice,
      size,
      entryTime: time,
      floatingPnL: 0,
      sl: sl && sl > 0 ? sl : undefined,
      tp: tp && tp > 0 ? tp : undefined,
      commission: openComm
    };

    // Calculate initial floating PnL (which will be negative due to spread)
    newPosition.floatingPnL = this.calculatePnL(newPosition, price);

    this.positions.push(newPosition);
    this.recalculateEquity(price);
    this.saveToLocal();
    this.notify();
  }

  /**
   * Closes an active position by ID
   */
  public closePosition(id: string, price: number, time: number): void {
    const posIndex = this.positions.findIndex(p => p.id === id);
    if (posIndex === -1) return;

    const pos = this.positions[posIndex];
    const pnl = this.calculatePnL(pos, price);

    const closeComm = this.brokerConfig.accountType === 'RAW_SPREAD' ? pos.size * 3.5 : 0;
    this.balance -= closeComm;
    this.balance += pnl;

    const completed: CompletedTrade = {
      id: pos.id,
      symbol: pos.symbol,
      type: pos.type,
      entryPrice: pos.entryPrice,
      closePrice: pos.type === 'BUY' ? price : price + getSpread(pos.symbol, this.brokerConfig.accountType),
      size: pos.size,
      entryTime: pos.entryTime,
      closeTime: time,
      pnl,
      sl: pos.sl,
      tp: pos.tp,
      commission: pos.commission + closeComm
    };

    this.trades.push(completed);
    this.positions.splice(posIndex, 1);

    this.recalculateEquity(price);
    this.saveToLocal();
    this.notify();
  }

  /**
   * Closes all active positions
   */
  public closeAll(price: number, time: number): void {
    if (this.positions.length === 0) return;

    const active = [...this.positions];
    for (const pos of active) {
      this.closePosition(pos.id, price, time);
    }
  }

  /**
   * Recalculates floating PnL and processes SL/TP hits on every new tick/bar
   */
  public onReplayTick(bar: Bar): void {
    if (this.positions.length === 0) {
      if (this.equity !== this.balance) {
        this.equity = this.balance;
        this.notify();
      }
      return;
    }

    let hasChanged = false;
    const active = [...this.positions];

    for (const pos of active) {
      if (pos.symbol === replayCandleSymbolMatch(pos.symbol)) {
        let hitSL = false;
        let hitTP = false;

        const spread = getSpread(pos.symbol, this.brokerConfig.accountType);

        if (pos.type === 'BUY') {
          // BUY closes at Bid = bar.close
          if (pos.sl && bar.low <= pos.sl) {
            hitSL = true;
          } else if (pos.tp && bar.high >= pos.tp) {
            hitTP = true;
          }
        } else {
          // SELL closes at Ask = Bid + Spread
          // SL triggered if Ask high >= SL
          // TP triggered if Ask low <= TP
          if (pos.sl && (bar.high + spread) >= pos.sl) {
            hitSL = true;
          } else if (pos.tp && (bar.low + spread) <= pos.tp) {
            hitTP = true;
          }
        }

        if (hitSL) {
          console.log(`[SL HIT] Position ${pos.id} (${pos.symbol} ${pos.type}) hit Stop Loss at ${pos.sl}`);
          // Close at the SL price
          this.closePosition(pos.id, pos.sl!, bar.time);
          hasChanged = true;
        } else if (hitTP) {
          console.log(`[TP HIT] Position ${pos.id} (${pos.symbol} ${pos.type}) hit Take Profit at ${pos.tp}`);
          // Close at the TP price
          this.closePosition(pos.id, pos.tp!, bar.time);
          hasChanged = true;
        } else {
          const pnl = this.calculatePnL(pos, bar.close);
          if (pos.floatingPnL !== pnl) {
            pos.floatingPnL = pnl;
            hasChanged = true;
          }
        }
      }
    }

    if (hasChanged) {
      const latestClose = bar.close;
      this.recalculateEquity(latestClose);
      this.notify();
    }
  }

  private calculatePnL(pos: Position, currentPrice: number): number {
    const lotSize = pos.symbol === 'XAUUSD' ? 100 : pos.symbol === 'XAGUSD' ? 5000 : pos.symbol === 'BTCUSD' ? 1 : 100000;
    
    let pipDiff = 0;
    if (pos.type === 'BUY') {
      // Entry was Ask. Close is Bid = currentPrice.
      pipDiff = currentPrice - pos.entryPrice;
    } else {
      // Entry was Bid. Close is Ask = currentPrice + Spread.
      const spread = getSpread(pos.symbol, this.brokerConfig.accountType);
      const currentAsk = currentPrice + spread;
      pipDiff = pos.entryPrice - currentAsk;
    }

    return pipDiff * pos.size * lotSize;
  }

  private recalculateEquity(_currentPrice: number): void {
    let totalFloating = 0;
    for (const pos of this.positions) {
      totalFloating += pos.floatingPnL;
    }
    this.equity = this.balance + totalFloating;
  }

  /**
   * Cache account state locally
   */
  public async saveToLocal(): Promise<void> {
    await dbService.saveSetting('account_balance', this.balance);
    await dbService.saveSetting('account_positions', this.positions);
    await dbService.saveSetting('account_trades', this.trades);
    await dbService.saveSetting('broker_config', this.brokerConfig);
  }

  /**
   * Load account state
   */
  public async loadFromLocal(): Promise<void> {
    this.balance = await dbService.getSetting<number>('account_balance', 100000);
    this.positions = await dbService.getSetting<Position[]>('account_positions', []);
    this.trades = await dbService.getSetting<CompletedTrade[]>('account_trades', []);
    this.brokerConfig = await dbService.getSetting<BrokerConfig>('broker_config', {
      accountType: 'STANDARD_PRO',
      leverage: '1:200',
      accountName: 'wuang1712'
    });
    
    let totalFloating = 0;
    for (const pos of this.positions) {
      totalFloating += pos.floatingPnL;
    }
    this.equity = this.balance + totalFloating;
    
    this.notify();
  }
}

function replayCandleSymbolMatch(symbol: string): string {
  return symbol.toUpperCase();
}

export const tradingEngine = new TradingEngine();

