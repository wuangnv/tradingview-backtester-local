import { dbService } from './database';
import type { Bar } from './database';

export interface Position {
  id: string;
  symbol: string;
  type: 'BUY' | 'SELL';
  entryPrice: number;
  size: number; // in lots (1 lot = 100,000 units for Forex, 100 units for Gold, 1 unit for Crypto)
  entryTime: number;
  floatingPnL: number;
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
}

export interface AccountState {
  balance: number;
  equity: number;
  positions: Position[];
  trades: CompletedTrade[];
}

export type TradingListener = (state: AccountState) => void;

class TradingEngine {
  private listeners = new Set<TradingListener>();

  public balance = 10000;
  public equity = 10000;
  public positions: Position[] = [];
  public trades: CompletedTrade[] = [];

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

  public getState(): AccountState {
    return {
      balance: this.balance,
      equity: this.equity,
      positions: [...this.positions],
      trades: [...this.trades]
    };
  }

  /**
   * Reset account stats
   */
  public resetAccount(startBalance = 10000): void {
    this.balance = startBalance;
    this.equity = startBalance;
    this.positions = [];
    this.trades = [];
    
    this.saveToLocal();
    this.notify();
  }

  /**
   * Opens a new market position (BUY or SELL)
   */
  public openPosition(
    symbol: string,
    type: 'BUY' | 'SELL',
    price: number,
    size: number, // lots
    time: number
  ): void {
    const id = Math.random().toString(36).substring(2, 11);
    
    const newPosition: Position = {
      id,
      symbol: symbol.toUpperCase(),
      type,
      entryPrice: price,
      size,
      entryTime: time,
      floatingPnL: 0
    };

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

    const completed: CompletedTrade = {
      id: pos.id,
      symbol: pos.symbol,
      type: pos.type,
      entryPrice: pos.entryPrice,
      closePrice: price,
      size: pos.size,
      entryTime: pos.entryTime,
      closeTime: time,
      pnl
    };

    this.balance += pnl;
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

    // Clone array since we are mutating it inside loop
    const active = [...this.positions];
    for (const pos of active) {
      this.closePosition(pos.id, price, time);
    }
  }

  /**
   * Recalculates floating PnL on every new tick/bar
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

    for (const pos of this.positions) {
      if (pos.symbol === replayCandleSymbolMatch(pos.symbol)) {
        const pnl = this.calculatePnL(pos, bar.close);
        if (pos.floatingPnL !== pnl) {
          pos.floatingPnL = pnl;
          hasChanged = true;
        }
      }
    }

    if (hasChanged) {
      this.recalculateEquity(bar.close);
      this.notify();
    }
  }

  private calculatePnL(pos: Position, currentPrice: number): number {
    const lotSize = pos.symbol === 'XAUUSD' ? 100 : pos.symbol === 'XAGUSD' ? 5000 : pos.symbol === 'BTCUSD' ? 1 : 100000;
    
    let pipDiff = 0;
    if (pos.type === 'BUY') {
      pipDiff = currentPrice - pos.entryPrice;
    } else {
      pipDiff = pos.entryPrice - currentPrice;
    }

    // PnL = pipDiff * size * lotSize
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
  }

  /**
   * Load account state
   */
  public async loadFromLocal(): Promise<void> {
    this.balance = await dbService.getSetting<number>('account_balance', 10000);
    this.positions = await dbService.getSetting<Position[]>('account_positions', []);
    this.trades = await dbService.getSetting<CompletedTrade[]>('account_trades', []);
    this.equity = this.balance;
    this.notify();
  }
}

// Simple helper
function replayCandleSymbolMatch(symbol: string): string {
  return symbol.toUpperCase();
}

export const tradingEngine = new TradingEngine();
