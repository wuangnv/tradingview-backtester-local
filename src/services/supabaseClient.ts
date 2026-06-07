import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { dbService } from './database';
import type { Position, CompletedTrade } from './tradingEngine';

export interface BacktestSession {
  id?: string;
  user_id?: string;
  symbol: string;
  timeframe: string;
  replay_index: number;
  chart_layout: any;
  account_balance: number;
  account_positions: Position[];
  account_trades: CompletedTrade[];
  updated_at?: string;
}

class SupabaseService {
  private client: SupabaseClient | null = null;
  public url = '';
  public anonKey = '';
  public isAuthenticated = false;
  public userEmail = '';

  constructor() {
    this.loadCredentials();
  }

  /**
   * Loads cached Supabase credentials and initializes client if available
   */
  public async loadCredentials(): Promise<void> {
    this.url = await dbService.getSetting('supabase_url', '');
    this.anonKey = await dbService.getSetting('supabase_anon_key', '');

    if (this.url && this.anonKey) {
      try {
        const sanitizedUrl = this.url.trim().replace(/\/+$/, "");
        this.client = createClient(sanitizedUrl, this.anonKey);
        // Check session
        const { data } = await this.client.auth.getSession();
        if (data?.session) {
          this.isAuthenticated = true;
          this.userEmail = data.session.user.email || '';
        }
      } catch (e) {
        console.error('[Supabase] Init failed:', e);
        this.client = null;
      }
    }
  }

  /**
   * Initializes client with new credentials and caches them
   */
  public async initClient(url: string, anonKey: string): Promise<boolean> {
    try {
      const sanitizedUrl = url.trim().replace(/\/+$/, "");
      const client = createClient(sanitizedUrl, anonKey);
      // Validate with a simple auth check
      await client.auth.getSession();
      
      this.client = client;
      this.url = sanitizedUrl;
      this.anonKey = anonKey;
      
      await dbService.saveSetting('supabase_url', sanitizedUrl);
      await dbService.saveSetting('supabase_anon_key', anonKey);
      return true;
    } catch (err) {
      console.error('[Supabase] validation failed:', err);
      return false;
    }
  }

  public isEnabled(): boolean {
    return this.client !== null;
  }

  /**
   * Signs in user
   */
  public async signIn(email: string, password: string): Promise<{ success: boolean; error?: string }> {
    if (!this.client) return { success: false, error: 'Supabase client is not configured.' };

    try {
      const { data, error } = await this.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      
      this.isAuthenticated = true;
      this.userEmail = data.user?.email || '';
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Signs up user
   */
  public async signUp(email: string, password: string): Promise<{ success: boolean; error?: string }> {
    if (!this.client) return { success: false, error: 'Supabase client is not configured.' };

    try {
      const { error } = await this.client.auth.signUp({ email, password });
      if (error) throw error;
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Signs out user
   */
  public async signOut(): Promise<void> {
    if (this.client) {
      await this.client.auth.signOut();
    }
    this.isAuthenticated = false;
    this.userEmail = '';
  }

  /**
   * Saves active session details, charts, drawings, balance, trades to Supabase
   */
  public async saveSession(session: BacktestSession): Promise<{ success: boolean; error?: string }> {
    if (!this.client) return { success: false, error: 'Supabase is not configured.' };
    
    try {
      const { data: { user } } = await this.client.auth.getUser();
      if (!user) throw new Error('User is not logged in.');

      const payload = {
        ...session,
        user_id: user.id,
        updated_at: new Date().toISOString()
      };

      // We upsert session based on user_id and symbol/timeframe, or single master session
      // For simplicity, we save one master backtest session per user
      const { error } = await this.client
        .from('backtest_sessions')
        .upsert(payload, { onConflict: 'user_id' });

      if (error) {
        // If table doesn't exist, log detailed error so user can create it in Supabase dashboard
        console.error('[Supabase] DB Upsert error:', error);
        throw new Error(
          `Failed to save: ${error.message}. Make sure the 'backtest_sessions' table exists in your Supabase database.`
        );
      }

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Loads backtest session from Supabase
   */
  public async loadSession(): Promise<{ success: boolean; data?: BacktestSession; error?: string }> {
    if (!this.client) return { success: false, error: 'Supabase is not configured.' };

    try {
      const { data: { user } } = await this.client.auth.getUser();
      if (!user) throw new Error('User is not logged in.');

      const { data, error } = await this.client
        .from('backtest_sessions')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) throw error;
      return { success: true, data: data as BacktestSession };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Provides the raw SQL script necessary to create the table on Supabase dashboard
   */
  public getTableSchemaSql(): string {
    return `
-- SQL Script to create the required table in your Supabase SQL Editor:

CREATE TABLE IF NOT EXISTS public.backtest_sessions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) UNIQUE,
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    replay_index INTEGER NOT NULL,
    chart_layout JSONB,
    account_balance NUMERIC NOT NULL,
    account_positions JSONB NOT NULL,
    account_trades JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.backtest_sessions ENABLE ROW LEVEL SECURITY;

-- Create policies so users can only access their own session row
CREATE POLICY "Users can insert their own session" 
    ON public.backtest_sessions FOR INSERT 
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can select their own session" 
    ON public.backtest_sessions FOR SELECT 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own session" 
    ON public.backtest_sessions FOR UPDATE 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own session" 
    ON public.backtest_sessions FOR DELETE 
    USING (auth.uid() = user_id);
    `.trim();
  }
}

export const supabaseService = new SupabaseService();
