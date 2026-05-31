import React, { useState, useEffect } from 'react';
import { supabaseService } from '../services/supabaseClient';
import type { BacktestSession } from '../services/supabaseClient';
import { replayEngine } from '../services/replayEngine';
import { tradingEngine } from '../services/tradingEngine';
import { Cloud, CloudLightning, Key, LogIn, UserPlus, LogOut, CheckCircle, Copy, AlertCircle } from 'lucide-react';

interface AuthSyncProps {
  onSyncLoaded: (session: BacktestSession) => void;
}

export const AuthSync: React.FC<AuthSyncProps> = ({ onSyncLoaded }) => {
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseKey, setSupabaseKey] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  
  const [isConfigured, setIsConfigured] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userEmail, setUserEmail] = useState('');
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'success' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');

  const [activeView, setActiveView] = useState<'login' | 'signup' | 'config'>('login');

  const refreshState = () => {
    setIsConfigured(supabaseService.isEnabled());
    setIsLoggedIn(supabaseService.isAuthenticated);
    setUserEmail(supabaseService.userEmail);
    setSupabaseUrl(supabaseService.url);
    setSupabaseKey(supabaseService.anonKey);
  };

  useEffect(() => {
    // Wait for dbService to initialize, then load supabase
    supabaseService.loadCredentials().then(() => {
      refreshState();
    });
  }, []);

  const handleConfigure = async () => {
    if (!supabaseUrl || !supabaseKey) {
      alert('Please enter both Supabase URL and Anon Key.');
      return;
    }
    const ok = await supabaseService.initClient(supabaseUrl.trim(), supabaseKey.trim());
    if (ok) {
      alert('Supabase client initialized successfully!');
      refreshState();
    } else {
      alert('Failed to initialize Supabase. Check your credentials and CORS settings.');
    }
  };

  const handleAuth = async (action: 'login' | 'signup') => {
    if (!email || !password) {
      alert('Please enter email and password.');
      return;
    }

    setSyncStatus('syncing');
    setStatusMessage(action === 'login' ? 'Logging in...' : 'Registering account...');

    const res = action === 'login' 
      ? await supabaseService.signIn(email, password)
      : await supabaseService.signUp(email, password);

    if (res.success) {
      setSyncStatus('success');
      setStatusMessage(action === 'login' ? 'Logged in successfully!' : 'Registration email sent!');
      refreshState();
      
      // Auto-load session if logging in
      if (action === 'login') {
        handleLoadFromCloud();
      }
    } else {
      setSyncStatus('error');
      setStatusMessage(res.error || 'Authentication failed.');
    }
  };

  const handleLogout = async () => {
    await supabaseService.signOut();
    refreshState();
    setSyncStatus('idle');
  };

  const handleSaveToCloud = async () => {
    if (!supabaseService.isAuthenticated) return;

    setSyncStatus('syncing');
    setStatusMessage('Serializing chart drawings and positions...');

    const tvWidget = (window as any).tvWidget;

    const saveStateWithLayout = (layout: any) => {
      const session: BacktestSession = {
        symbol: replayEngine.activeSymbol || 'EURUSD',
        timeframe: replayEngine.activeTimeframe || 'H1',
        replay_index: replayEngine.currentIndex,
        chart_layout: layout,
        account_balance: tradingEngine.balance,
        account_positions: tradingEngine.positions,
        account_trades: tradingEngine.trades
      };

      supabaseService.saveSession(session).then(res => {
        if (res.success) {
          setSyncStatus('success');
          setStatusMessage('All progress & chart drawings backed up to cloud!');
        } else {
          setSyncStatus('error');
          setStatusMessage(res.error || 'Failed to sync to Supabase.');
        }
      });
    };

    if (tvWidget) {
      try {
        tvWidget.save((layout: any) => {
          saveStateWithLayout(layout);
        });
      } catch (err) {
        console.error('Error saving chart layout:', err);
        // Fallback save without layout if widget failed
        saveStateWithLayout(null);
      }
    } else {
      // Fallback save without layout
      saveStateWithLayout(null);
    }
  };

  const handleLoadFromCloud = async () => {
    if (!supabaseService.isAuthenticated) return;

    setSyncStatus('syncing');
    setStatusMessage('Downloading cloud backup...');

    const res = await supabaseService.loadSession();
    if (res.success && res.data) {
      const session = res.data;
      
      // Load balance, positions, history into trading engine
      tradingEngine.balance = session.account_balance;
      tradingEngine.positions = session.account_positions;
      tradingEngine.trades = session.account_trades;
      tradingEngine.equity = session.account_balance;
      tradingEngine.saveToLocal();

      // Trigger sync callback in main App to reload chart symbol, timeframe & layout
      onSyncLoaded(session);

      setSyncStatus('success');
      setStatusMessage('Progress, trades & chart drawings successfully restored!');
    } else {
      setSyncStatus('error');
      setStatusMessage(res.error || 'No cloud session found for this user.');
    }
  };

  const copySqlSchema = () => {
    navigator.clipboard.writeText(supabaseService.getTableSchemaSql());
    alert('SQL Schema script copied to clipboard! Paste it into your Supabase SQL Editor.');
  };

  return (
    <div className="glass-panel auth-sync-container">
      <div className="panel-header">
        {isLoggedIn ? (
          <Cloud className="icon text-neon-green pulsing" />
        ) : (
          <CloudLightning className="icon text-neon-blue" />
        )}
        <h2>Supabase Cloud Sync</h2>
      </div>

      {/* Sync State Status Message */}
      {syncStatus !== 'idle' && (
        <div className={`sync-banner banner-${syncStatus}`}>
          {syncStatus === 'syncing' && <div className="spinner margin-r-6"></div>}
          {syncStatus === 'success' && <CheckCircle size={16} className="margin-r-6" />}
          {syncStatus === 'error' && <AlertCircle size={16} className="margin-r-6" />}
          <span>{statusMessage}</span>
        </div>
      )}

      {!isConfigured ? (
        /* Configuration needed view */
        <div className="auth-form config-view">
          <div className="form-alert">
            <Key size={14} className="text-neon-blue margin-r-6" />
            <span>Connect to your private Supabase instance</span>
          </div>

          <div className="form-group">
            <label>Supabase Project URL</label>
            <input 
              type="text" 
              placeholder="https://xxxx.supabase.co" 
              value={supabaseUrl} 
              onChange={e => setSupabaseUrl(e.target.value)} 
            />
          </div>

          <div className="form-group">
            <label>Supabase Public Anon Key</label>
            <input 
              type="password" 
              placeholder="eyJhbGciOi..." 
              value={supabaseKey} 
              onChange={e => setSupabaseKey(e.target.value)} 
            />
          </div>

          <button className="btn btn-primary width-full flex-center" onClick={handleConfigure}>
            Save and Connect
          </button>

          <button className="btn-schema flex-center width-full margin-t-10 text-small text-gray" onClick={copySqlSchema}>
            <Copy size={12} className="margin-r-4" />
            Copy Required SQL Table Schema
          </button>
        </div>
      ) : !isLoggedIn ? (
        /* Authenticate needed view */
        <div className="auth-form">
          <div className="flex-between margin-b-10 text-small">
            <span className="text-neon-cyan font-bold">Cloud Sync Enabled</span>
            <button className="btn-link" onClick={() => setIsConfigured(false)}>
              Edit Config
            </button>
          </div>

          <div className="form-group">
            <label>Email Address</label>
            <input 
              type="email" 
              placeholder="email@example.com" 
              value={email} 
              onChange={e => setEmail(e.target.value)} 
            />
          </div>

          <div className="form-group">
            <label>Password</label>
            <input 
              type="password" 
              placeholder="••••••••" 
              value={password} 
              onChange={e => setPassword(e.target.value)} 
            />
          </div>

          {activeView === 'login' ? (
            <>
              <button className="btn btn-primary width-full flex-center" onClick={() => handleAuth('login')}>
                <LogIn size={16} className="margin-r-6" />
                Sign In
              </button>
              <p className="auth-footer text-small margin-t-10">
                New to Backtester?{' '}
                <button className="btn-link" onClick={() => setActiveView('signup')}>
                  Sign Up Here
                </button>
              </p>
            </>
          ) : (
            <>
              <button className="btn btn-accent width-full flex-center" onClick={() => handleAuth('signup')}>
                <UserPlus size={16} className="margin-r-6" />
                Sign Up
              </button>
              <p className="auth-footer text-small margin-t-10">
                Already have an account?{' '}
                <button className="btn-link" onClick={() => setActiveView('login')}>
                  Log In Here
                </button>
              </p>
            </>
          )}
        </div>
      ) : (
        /* Logged In sync dashboard */
        <div className="sync-dashboard">
          <div className="logged-profile flex-between align-center">
            <div className="profile-details">
              <span className="text-small text-gray">Logged in as</span>
              <div className="user-email font-bold">{userEmail}</div>
            </div>
            <button className="btn-logout" onClick={handleLogout} title="Log out">
              <LogOut size={14} />
            </button>
          </div>

          <div className="cloud-actions margin-t-10">
            <button className="btn btn-primary width-full flex-center margin-b-8" onClick={handleSaveToCloud}>
              Backup State to Cloud
            </button>
            <button className="btn btn-secondary width-full flex-center" onClick={handleLoadFromCloud}>
              Restore State from Cloud
            </button>
          </div>

          <div className="sync-info text-tiny text-gray margin-t-10">
            Your current drawings (Line, Fibo), active timeframe, balance, open trades, and trade logs will sync flawlessly across Web & Mobile platforms.
          </div>
        </div>
      )}
    </div>
  );
};
