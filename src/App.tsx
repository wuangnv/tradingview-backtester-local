import { useState, useEffect, useRef } from 'react';
import { dbService } from './services/database';
import { replayEngine } from './services/replayEngine';
import { datafeedService } from './services/datafeed';
import type { BacktestSession } from './services/supabaseClient';
import { DataManager } from './components/DataManager';
import { TradingPanel } from './components/TradingPanel';
import { ReplayController } from './components/ReplayController';
import { AuthSync } from './components/AuthSync';
import { 
  TrendingUp, BarChart2, Database, Cloud, 
  Menu, X
} from 'lucide-react';
import './App.css';

declare global {
  interface Window {
    TradingView: any;
    tvWidget: any;
  }
}

function App() {
  const [activeSymbol, setActiveSymbol] = useState('EURUSD');
  const [activeTimeframe, setActiveTimeframe] = useState('H1');
  const [activeTab, setActiveTab] = useState<'chart' | 'data' | 'trading' | 'sync'>('chart');
  
  const [isMobile, setIsMobile] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);


  const containerRef = useRef<HTMLDivElement>(null);

  // Responsive layout check
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 1024;
      setIsMobile(mobile);
      if (mobile) {
        setSidebarOpen(false);
      } else {
        setSidebarOpen(true);
      }
    };

    window.addEventListener('resize', handleResize);
    handleResize();

    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Initialize defaults
  useEffect(() => {
    const initDefaults = async () => {
      const sym = await dbService.getSetting('active_symbol', 'EURUSD');
      const tf = await dbService.getSetting('active_timeframe', 'H1');
      const idx = await dbService.getSetting('active_replay_index', 10);

      setActiveSymbol(sym);
      setActiveTimeframe(tf);

      // Initialize Replay engine for the cached symbol/timeframe
      try {
        await replayEngine.startReplay(sym, tf, idx);
      } catch (e) {
        console.log('No local cache found initially. Waiting for user import...');
      }
    };
    initDefaults();
  }, []);

  // Initialize and reload TradingView Widget
  useEffect(() => {
    if (!activeSymbol || !activeTimeframe) return;
    
    // Create widget once library script has loaded on window
    const timer = setTimeout(() => {
      if (!window.TradingView) {
        console.error('TradingView Advanced Charting Library not loaded yet.');
        return;
      }

      // Widget creation starts here

      const widget = new window.TradingView.widget({
        symbol: activeSymbol,
        interval: datafeedService.mapTimeframeToResolution(activeTimeframe),
        container: 'tv_chart_container',
        datafeed: datafeedService,
        library_path: '/charting_library/',
        locale: 'vi',
        disabled_features: [
          'use_localstorage_for_settings',
          'header_symbol_search',
          'header_compare',
          'timeframes_filter'
        ],
        enabled_features: [
          'study_templates',
          'drawings_featured_image-tool'
        ],
        fullscreen: false,
        autosize: true,
        theme: 'Dark',
        overrides: {
          'paneProperties.background': '#16171d',
          'paneProperties.backgroundType': 'solid',
          'paneProperties.vertGridProperties.color': '#21222b',
          'paneProperties.horzGridProperties.color': '#21222b',
          'scalesProperties.lineColor': '#2e303a',
          'scalesProperties.textColor': '#9ca3af',
          'mainSeriesProperties.candleStyle.upColor': '#26a69a',
          'mainSeriesProperties.candleStyle.downColor': '#ef5350',
          'mainSeriesProperties.candleStyle.drawWick': true,
          'mainSeriesProperties.candleStyle.drawBorder': true,
          'mainSeriesProperties.candleStyle.borderColor': '#378658',
          'mainSeriesProperties.candleStyle.borderUpColor': '#26a69a',
          'mainSeriesProperties.candleStyle.borderDownColor': '#ef5350',
          'mainSeriesProperties.candleStyle.wickUpColor': '#26a69a',
          'mainSeriesProperties.candleStyle.wickDownColor': '#ef5350'
        }
      });

      widget.onChartReady(() => {
        window.tvWidget = widget;
      });
    }, 400);

    return () => clearTimeout(timer);
  }, [activeSymbol, activeTimeframe]);

  // Handler when data is preloaded or downloaded
  const handleDataLoaded = async () => {
    try {
      await replayEngine.startReplay(activeSymbol, activeTimeframe, 10);
    } catch (e) {
      console.error(e);
    }
  };

  // Handler when symbol selection is changed from header bar
  const handleSymbolChange = async (symbol: string) => {
    setActiveSymbol(symbol);
    await dbService.saveSetting('active_symbol', symbol);
    try {
      await replayEngine.startReplay(symbol, activeTimeframe, 10);
    } catch (e) {
      console.log(`No cache found for ${symbol} yet.`);
    }
  };

  // Handler when timeframe is changed from header bar
  const handleTimeframeChange = async (timeframe: string) => {
    setActiveTimeframe(timeframe);
    await dbService.saveSetting('active_timeframe', timeframe);
    try {
      await replayEngine.startReplay(activeSymbol, timeframe, 10);
    } catch (e) {
      console.log(`No cache found for ${timeframe} yet.`);
    }
  };

  // Handler when Supabase sync triggers layout restore
  const handleSyncLoaded = async (session: BacktestSession) => {
    setActiveSymbol(session.symbol);
    setActiveTimeframe(session.timeframe);

    // Initialize replay engine at restored index
    await replayEngine.startReplay(session.symbol, session.timeframe, session.replay_index);

    // Wait a brief delay for chart to complete reloading, then apply saved drawings layout
    setTimeout(() => {
      const widget = window.tvWidget;
      if (widget && session.chart_layout) {
        try {
          widget.load(session.chart_layout);
        } catch (e) {
          console.error('Error applying drawing layout:', e);
        }
      }
    }, 1800);
  };

  return (
    <div className={`app-container ${isMobile ? 'mobile-mode' : 'desktop-mode'}`}>
      {/* Premium Neon Header */}
      <header className="app-header glass-panel">
        <div className="header-left flex-align-center">
          <button className="sidebar-toggle" onClick={() => setSidebarOpen(!sidebarOpen)}>
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="logo-section">
            <TrendingUp className="text-neon-cyan" size={24} />
            <span className="logo-text">
              TV<span className="text-neon-blue">Backtester</span>
            </span>
            <span className="logo-badge">PRO</span>
          </div>
        </div>

        {/* Dynamic Selector Bars in Header */}
        <div className="header-center flex-align-center">
          <div className="selector-group">
            <label>Asset</label>
            <select value={activeSymbol} onChange={e => handleSymbolChange(e.target.value)}>
              {['EURUSD', 'GBPUSD', 'AUDUSD', 'EURJPY', 'GBPJPY', 'AUDJPY', 'USDJPY', 'XAUUSD', 'XAGUSD', 'BTCUSD', 'DXY'].map(sym => (
                <option key={sym} value={sym}>{sym}</option>
              ))}
            </select>
          </div>

          <div className="selector-group">
            <label>TF</label>
            <select value={activeTimeframe} onChange={e => handleTimeframeChange(e.target.value)}>
              {['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'].map(tf => (
                <option key={tf} value={tf}>{tf}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="header-right text-tiny text-gray flex-align-center">
          <div className="status-indicator">
            <div className="status-dot pulsing"></div>
            <span>Local DB Ready</span>
          </div>
        </div>
      </header>

      {/* Main Workspace Frame */}
      <main className="app-workspace">
        {/* Left Responsive Sidebar (Auth & Data) */}
        {sidebarOpen && !isMobile && (
          <aside className="sidebar-aside flex-column">
            <AuthSync onSyncLoaded={handleSyncLoaded} />
            <DataManager onDataLoaded={handleDataLoaded} />
          </aside>
        )}

        {/* Central Component (Chart View or Tabs on Mobile) */}
        <div className="main-viewport flex-column" ref={containerRef}>
          {isMobile ? (
            /* Mobile Layout Tab Contents */
            <div className="mobile-tab-viewport flex-column">
              {activeTab === 'chart' && (
                <div className="chart-wrapper flex-column flex-grow">
                  <div id="tv_chart_container" className="chart-container"></div>
                </div>
              )}
              {activeTab === 'data' && (
                <div className="mobile-tab-content">
                  <DataManager onDataLoaded={handleDataLoaded} />
                </div>
              )}
              {activeTab === 'trading' && (
                <div className="mobile-tab-content">
                  <TradingPanel />
                </div>
              )}
              {activeTab === 'sync' && (
                <div className="mobile-tab-content">
                  <AuthSync onSyncLoaded={handleSyncLoaded} />
                </div>
              )}
            </div>
          ) : (
            /* Desktop Layout Grid */
            <div className="desktop-layout flex-grow">
              <div className="chart-wrapper flex-column">
                <div id="tv_chart_container" className="chart-container"></div>
              </div>
              <aside className="trading-aside">
                <TradingPanel />
              </aside>
            </div>
          )}

          {/* Bottom Floating Play Controller */}
          <ReplayController />
        </div>
      </main>

      {/* Mobile Sticky Footer Tab Bar */}
      {isMobile && (
        <nav className="mobile-footer-nav glass-panel">
          <button 
            className={`nav-item ${activeTab === 'chart' ? 'active' : ''}`}
            onClick={() => setActiveTab('chart')}
          >
            <BarChart2 size={20} />
            <span>Chart</span>
          </button>

          <button 
            className={`nav-item ${activeTab === 'trading' ? 'active' : ''}`}
            onClick={() => setActiveTab('trading')}
          >
            <TrendingUp size={20} />
            <span>Trading</span>
          </button>

          <button 
            className={`nav-item ${activeTab === 'data' ? 'active' : ''}`}
            onClick={() => setActiveTab('data')}
          >
            <Database size={20} />
            <span>Data</span>
          </button>

          <button 
            className={`nav-item ${activeTab === 'sync' ? 'active' : ''}`}
            onClick={() => setActiveTab('sync')}
          >
            <Cloud size={20} />
            <span>Sync</span>
          </button>
        </nav>
      )}
    </div>
  );
}

export default App;
