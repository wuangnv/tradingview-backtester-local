import { useState, useEffect, useRef } from 'react';
import { dbService } from './services/database';
import { replayEngine } from './services/replayEngine';
import { downloaderService } from './services/downloader';
import type { ChunkMetadata } from './services/downloader';
import { datafeedService } from './services/datafeed';
import { tradingEngine } from './services/tradingEngine';
import type { BacktestSession } from './services/supabaseClient';
import { DataManager } from './components/DataManager';
import { OrderPanel } from './components/OrderPanel';
import { PaperTradingPanel } from './components/PaperTradingPanel';
import { ReplayController } from './components/ReplayController';
import { AuthSync } from './components/AuthSync';
import { PlaybookPanel } from './components/PlaybookPanel';
import { 
  TrendingUp, BarChart2, Database, Cloud, 
  PanelRightOpen, PanelRightClose, BookOpen, Download, Play, Power
} from 'lucide-react';
import './App.css';

declare global {
  interface Window {
    TradingView: any;
    tvWidget: any;
  }
}

interface EnsureDataResult {
  ok: boolean;
  chunkIndexes: number[];
  targetChunkIndex: number | null;
}

function App() {
  const [activeSymbol, setActiveSymbol] = useState('EURUSD');
  const [activeTimeframe, setActiveTimeframe] = useState('H1');
  const [activeTab, setActiveTab] = useState<'chart' | 'data' | 'trading' | 'playbook' | 'sync'>('chart');
  const [toolPanel, setToolPanel] = useState<'data' | 'playbook' | 'sync' | null>(null);
  
  const [isMobile, setIsMobile] = useState(false);
  const [tradingPanelOpen, setTradingPanelOpen] = useState(true);
  const [isPreloading, setIsPreloading] = useState(true);

  const containerRef = useRef<HTMLDivElement>(null);
  const activeSymbolRef = useRef(activeSymbol);
  const activeTimeframeRef = useRef(activeTimeframe);
  const preloadTokenRef = useRef(0);
  
  // Track shapes drawn on the chart: positionId -> { entry?: shapeId, sl?: shapeId, tp?: shapeId }
  const positionShapesRef = useRef<Record<string, { entry?: any; sl?: any; tp?: any }>>({});

  useEffect(() => {
    activeSymbolRef.current = activeSymbol;
  }, [activeSymbol]);

  useEffect(() => {
    activeTimeframeRef.current = activeTimeframe;
  }, [activeTimeframe]);

  const beginPreload = () => {
    const token = preloadTokenRef.current + 1;
    preloadTokenRef.current = token;
    setIsPreloading(true);
    return token;
  };

  const endPreload = (token: number) => {
    if (preloadTokenRef.current === token) {
      setIsPreloading(false);
    }
  };

  // Synchronize trading positions with TradingView chart drawings
  const syncPositionLines = () => {
    const widget = window.tvWidget;
    if (!widget) return;

    try {
      const chart = widget.activeChart();
      const activePositions = tradingEngine.positions;
      const currentPosIds = new Set(activePositions.map(p => p.id));
      const positionShapes = positionShapesRef.current;

      // 1. Remove shapes for positions that no longer exist (e.g. closed or SL/TP hit)
      for (const posId in positionShapes) {
        if (!currentPosIds.has(posId)) {
          const shapes = positionShapes[posId];
          try {
            if (shapes.entry) chart.removeEntity(shapes.entry);
            if (shapes.sl) chart.removeEntity(shapes.sl);
            if (shapes.tp) chart.removeEntity(shapes.tp);
          } catch (e) {
            console.log('Failed to remove shape entities for closed position:', posId, e);
          }
          delete positionShapes[posId];
        }
      }

      // 2. Draw lines for active positions that match activeSymbol
      for (const pos of activePositions) {
        if (pos.symbol.toUpperCase() === activeSymbol.toUpperCase()) {
          if (!positionShapes[pos.id]) {
            positionShapes[pos.id] = {};
          }
          const shapes = positionShapes[pos.id];

          // 2a. Draw Entry line
          if (!shapes.entry) {
            try {
              shapes.entry = chart.createShape(
                { time: pos.entryTime, price: pos.entryPrice },
                {
                  shape: 'horizontal_line',
                  text: `${pos.type} ${pos.size} Lot @ ${pos.entryPrice.toFixed(4)}`,
                  overrides: {
                    linecolor: pos.type === 'BUY' ? '#26a69a' : '#ef5350',
                    linewidth: 1,
                    linestyle: 1, // dashed
                    textcolor: pos.type === 'BUY' ? '#26a69a' : '#ef5350',
                    fontsize: 10,
                    showLabel: true,
                    horzLabelsAlign: 'left'
                  }
                }
              );
            } catch (e) {
              console.log('Failed to draw entry shape:', pos.id, e);
            }
          }

          // 2b. Draw Stop Loss (SL) line
          if (pos.sl && !shapes.sl) {
            try {
              shapes.sl = chart.createShape(
                { time: pos.entryTime, price: pos.sl },
                {
                  shape: 'horizontal_line',
                  text: `SL @ ${pos.sl.toFixed(4)}`,
                  overrides: {
                    linecolor: '#ef5350',
                    linewidth: 1,
                    linestyle: 2, // dotted
                    textcolor: '#ef5350',
                    fontsize: 10,
                    showLabel: true,
                    horzLabelsAlign: 'left'
                  }
                }
              );
            } catch (e) {
              console.log('Failed to draw SL shape:', pos.id, e);
            }
          }

          // 2c. Draw Take Profit (TP) line
          if (pos.tp && !shapes.tp) {
            try {
              shapes.tp = chart.createShape(
                { time: pos.entryTime, price: pos.tp },
                {
                  shape: 'horizontal_line',
                  text: `TP @ ${pos.tp.toFixed(4)}`,
                  overrides: {
                    linecolor: '#26a69a',
                    linewidth: 1,
                    linestyle: 2, // dotted
                    textcolor: '#26a69a',
                    fontsize: 10,
                    showLabel: true,
                    horzLabelsAlign: 'left'
                  }
                }
              );
            } catch (e) {
              console.log('Failed to draw TP shape:', pos.id, e);
            }
          }
        }
      }
    } catch (err) {
      console.warn('[SyncShapes] Error executing syncPositionLines:', err);
    }
  };

  // Subscribe to trading positions to sync visual lines on chart
  useEffect(() => {
    const unsubscribe = tradingEngine.subscribe(() => {
      syncPositionLines();
    });
    return () => unsubscribe();
  }, [activeSymbol]);

  // Responsive layout check
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 1024;
      setIsMobile(mobile);
    };

    window.addEventListener('resize', handleResize);
    handleResize();

    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Helper to ensure data is loaded automatically for symbol and timeframe
  const ensureDataLoaded = async (symbol: string, timeframe: string, targetTime?: number | null): Promise<EnsureDataResult> => {
    try {
      const meta = await downloaderService.loadMetadata(symbol, timeframe);
      if (!meta || !meta.chunks || meta.chunks.length === 0) {
        return { ok: false, chunkIndexes: [], targetChunkIndex: null };
      }

      // Find the appropriate chunk to load based on the target timestamp
      let targetChunkIndex = meta.chunks[meta.chunks.length - 1].index;
      if (targetTime) {
        // Find the chunk containing targetTime
        const matchingChunk = meta.chunks.find(
          c => c.firstTime <= targetTime && c.lastTime >= targetTime
        );
        if (matchingChunk) {
          targetChunkIndex = matchingChunk.index;
        } else {
          // If targetTime is greater than the last chunk's lastTime, load the last chunk
          const lastChunk = meta.chunks[meta.chunks.length - 1];
          if (targetTime > lastChunk.lastTime) {
            targetChunkIndex = lastChunk.index;
          } else {
            // Find closest chunk
            let minDiff = Infinity;
            let closestIdx = 0;
            for (const chunk of meta.chunks) {
              const diff = Math.min(Math.abs(chunk.firstTime - targetTime), Math.abs(chunk.lastTime - targetTime));
              if (diff < minDiff) {
                minDiff = diff;
                closestIdx = chunk.index;
              }
            }
            targetChunkIndex = closestIdx;
          }
        }
      } else {
        // If no targetTime is provided, load the latest chunk so the chart opens with current data
        targetChunkIndex = meta.chunks[meta.chunks.length - 1].index;
      }

      const hasChunk = await dbService.hasCandlesChunk(symbol, timeframe, targetChunkIndex);
      if (!hasChunk) {
        console.log(`[Auto-Loader] Downloading missing target chunk ${targetChunkIndex} for ${symbol} (${timeframe})...`);
        await downloaderService.loadCandlesChunk(symbol, timeframe, targetChunkIndex);
      }

      const neighborChunks = meta.chunks.filter((chunk: ChunkMetadata) => (
        chunk.index === targetChunkIndex - 1 || chunk.index === targetChunkIndex + 1
      ));

      for (const chunk of neighborChunks) {
        dbService.hasCandlesChunk(symbol, timeframe, chunk.index)
          .then(hasNeighbor => {
            if (!hasNeighbor) {
              return downloaderService.loadCandlesChunk(symbol, timeframe, chunk.index);
            }
            return null;
          })
          .catch((err: any) => {
            console.warn(`[Auto-Loader] Background prefetch failed for chunk ${chunk.index}:`, err.message);
          });
      }

      return { ok: true, chunkIndexes: [targetChunkIndex], targetChunkIndex };
    } catch (err) {
      console.error('[Auto-Loader] Failed to auto-load data:', err);
      return { ok: false, chunkIndexes: [], targetChunkIndex: null };
    }
  };

  // Register global hooks for bottom-up datafeed auto-sync notifications
  useEffect(() => {
    (window as any).syncTimeframeState = (tf: string) => {
      setActiveTimeframe(tf);
    };
    (window as any).syncSymbolState = (sym: string) => {
      setActiveSymbol(sym);
    };
    (window as any).loadPlaybookChartState = async (symbol: string, timeframe: string, candleTime: number | null, chartLayout: any) => {
      const preloadToken = beginPreload();
      setActiveSymbol(symbol);
      setActiveTimeframe(timeframe);

      await dbService.saveSetting('active_symbol', symbol);
      await dbService.saveSetting('active_timeframe', timeframe);

      const preload = await ensureDataLoaded(symbol, timeframe, candleTime);

      try {
        await replayEngine.startReplay(symbol, timeframe, 10, {
          chunkIndexes: preload.chunkIndexes,
          targetTime: candleTime
        });

        if (chartLayout && window.tvWidget) {
          setTimeout(() => {
            try {
              window.tvWidget.load(chartLayout);
            } catch (e) {
              console.log('Failed to apply chart layout:', e);
            }
          }, 1200);
        }
      } catch (e) {
        console.warn('Failed to load playbook chart state:', e);
      } finally {
        endPreload(preloadToken);
      }
    };

    return () => {
      delete (window as any).syncTimeframeState;
      delete (window as any).syncSymbolState;
      delete (window as any).loadPlaybookChartState;
    };
  }, []);

  // Initialize defaults
  useEffect(() => {
    const initDefaults = async () => {
      const preloadToken = beginPreload();
      const sym = await dbService.getSetting('active_symbol', 'EURUSD');
      const tf = await dbService.getSetting('active_timeframe', 'H1');
      const idx = await dbService.getSetting('active_replay_index', 10);

      setActiveSymbol(sym);
      setActiveTimeframe(tf);

      // Automatically ensure data is loaded before starting replay
      const preload = await ensureDataLoaded(sym, tf);

      // Initialize Replay engine for the cached symbol/timeframe
      try {
        await replayEngine.startReplay(sym, tf, idx, {
          chunkIndexes: preload.chunkIndexes
        });
      } catch (e) {
        console.log('Failed to initialize Replay engine on default load:', e);
      } finally {
        endPreload(preloadToken);
      }
    };
    initDefaults();
  }, []);

  // Initialize and reload TradingView Widget
  useEffect(() => {
    if (!activeSymbol || !activeTimeframe) return;

    if (window.tvWidget) {
      try {
        const chart = window.tvWidget.activeChart();
        const currentSymbol = chart.symbol();
        const currentRes = chart.resolution();
        const targetRes = datafeedService.mapTimeframeToResolution(activeTimeframe);
        
        if (currentSymbol.toUpperCase() !== activeSymbol.toUpperCase()) {
          console.log(`[Widget Update] Dynamically setting symbol to ${activeSymbol}`);
          chart.setSymbol(activeSymbol);
        }
        if (currentRes !== targetRes) {
          console.log(`[Widget Update] Dynamically setting resolution to ${targetRes} (${activeTimeframe})`);
          chart.setResolution(targetRes);
        }
        syncPositionLines();
      } catch (e) {
        console.warn('[Widget Update] Error setting symbol/resolution dynamically:', e);
      }
      return;
    }
    
    // Clear tracked shapes on reload since the old iframe is destroyed
    positionShapesRef.current = {};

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
        custom_formatters: {
          dateFormatter: {
            format: (date: Date) => {
              const weekdays = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
              const dayName = weekdays[date.getDay()];
              const pad = (n: number) => String(n).padStart(2, '0');
              return `${dayName}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
            }
          }
        },
        disabled_features: [],
        enabled_features: [
          'study_templates',
          'drawings_featured_image-tool',
          'header_symbol_search',
          'header_compare',
          'header_indicators',
          'header_undo_redo',
          'header_screenshot',
          'header_settings',
          'header_fullscreen_button',
          'left_toolbar',
          'show_interval_dialog_on_key_press',
          'header_chart_type',
          'header_resolutions',
          'header_saveload',
          'items_favoriting',
          'drawing_templates',
          'side_toolbar_in_fullscreen_mode',
          'legend_context_menu',
          'edit_buttons_in_legend',
          'context_menus',
          'scales_context_menu'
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

        try {
          const chart = widget.activeChart();
          
          // Subscribe to crosshair movement to track current hovered bar time
          chart.crossHairMoved().subscribe(null, (params: any) => {
            if (params && params.time) {
              // params.time is in milliseconds, convert to seconds
              (window as any).lastCrosshairTime = params.time / 1000;
            }
          });

          // Subscribe to mouse click release on the chart widget
          widget.subscribe('mouse_up', () => {
            if ((window as any).isSelectingCutPoint && (window as any).lastCrosshairTime) {
              const cutTime = (window as any).lastCrosshairTime;
              
              // Jump replay engine to clicked timestamp
              replayEngine.seekToTime(cutTime);
              
              // Reset selection status
              (window as any).isSelectingCutPoint = false;
              
              // Dispatch custom event to let ReplayController React UI update
              window.dispatchEvent(new CustomEvent('cut_point_selected'));
            }
          });

          // Subscribe to Symbol changes inside the chart
          chart.onSymbolChanged().subscribe(null, async (symbolInfo: any) => {
            if (symbolInfo && symbolInfo.name) {
              const sym = symbolInfo.name.toUpperCase();
              console.log('[Chart Callback] Symbol changed to:', sym);
              
              if (sym !== activeSymbolRef.current) {
                const preloadToken = beginPreload();
                // Keep active candle timestamp before switching
                const currentBarTime = replayEngine.getState().currentBar?.time;
                const currentTimeframe = activeTimeframeRef.current;
                
                setActiveSymbol(sym);
                await dbService.saveSetting('active_symbol', sym);
                
                // Clear shapes for the old asset
                positionShapesRef.current = {};
                
                // Ensure data is loaded (passing currentBarTime to load target chunk)
                const preload = await ensureDataLoaded(sym, currentTimeframe, currentBarTime);
                
                try {
                  await replayEngine.startReplay(sym, currentTimeframe, 10, {
                    chunkIndexes: preload.chunkIndexes,
                    targetTime: currentBarTime
                  });
                } catch (_e) {
                  console.log(`Failed to load replay for ${sym} timeframe ${currentTimeframe}.`);
                } finally {
                  endPreload(preloadToken);
                }
              }
            }
          });

          // Subscribe to Timeframe (Interval) changes inside the chart
          chart.onIntervalChanged().subscribe(null, async (interval: string) => {
            const tf = datafeedService.mapResolutionToTimeframe(interval);
            console.log('[Chart Callback] Interval changed to:', interval, 'Mapped to:', tf);
            
            if (tf !== activeTimeframeRef.current) {
              const preloadToken = beginPreload();
              // Keep active candle timestamp before switching
              const currentBarTime = replayEngine.getState().currentBar?.time;
              const currentSymbol = activeSymbolRef.current;
              
              setActiveTimeframe(tf);
              await dbService.saveSetting('active_timeframe', tf);
              
              // Ensure data is loaded (passing currentBarTime to load target chunk)
              const preload = await ensureDataLoaded(currentSymbol, tf, currentBarTime);
              
              try {
                await replayEngine.startReplay(currentSymbol, tf, 10, {
                  chunkIndexes: preload.chunkIndexes,
                  targetTime: currentBarTime
                });
              } catch (_e) {
                console.log(`Failed to load replay for ${currentSymbol} timeframe ${tf}.`);
              } finally {
                endPreload(preloadToken);
              }
            }
          });

          // Dynamically draw position lines on load
          syncPositionLines();

        } catch (err) {
          console.error('[TradingView Widget] Failed to subscribe to chart events:', err);
        }
      });
    }, 400);

    return () => clearTimeout(timer);
  }, [activeSymbol, activeTimeframe]);

  // Handler when data is preloaded or downloaded
  const handleDataLoaded = async () => {
    try {
      const preload = await ensureDataLoaded(activeSymbol, activeTimeframe);
      await replayEngine.startReplay(activeSymbol, activeTimeframe, 10, {
        chunkIndexes: preload.chunkIndexes
      });
    } catch (e) {
      console.error(e);
    }
  };



  // Handler when Supabase sync triggers layout restore
  const handleSyncLoaded = async (session: BacktestSession) => {
    setIsPreloading(true);
    setActiveSymbol(session.symbol);
    setActiveTimeframe(session.timeframe);

    try {
      // Pre-load the target chunk/meta
      await ensureDataLoaded(session.symbol, session.timeframe, null);
      // Initialize replay engine at restored index
      await replayEngine.startReplay(session.symbol, session.timeframe, session.replay_index);
    } catch (e) {
      console.error(e);
    }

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
      setIsPreloading(false);
    }, 1800);
  };

  return (
    <div className={`app-container ${isMobile ? 'mobile-mode' : 'desktop-mode'}`}>
      <header className="top-toolbar">
        <div className="toolbar-group brand-group">
          <div className="brand-container">
            <TrendingUp className="brand-mark" size={18} />
            <span className="brand-name">WuangVibeTrading</span>
          </div>
        </div>

        <div className="toolbar-separator-v" />

        <div className="toolbar-group market-group">
          <button className="symbol-chip" onClick={() => window.tvWidget?.activeChart()?.executeActionById?.('symbolSearch')}>
            {activeSymbol}
          </button>
          <span className="timeframe-chip">{activeTimeframe}</span>
        </div>

        <div className="toolbar-separator-v" />

        <div className="toolbar-group actions-group">
          <button className="toolbar-btn" onClick={() => replayEngine.startReplay(activeSymbol, activeTimeframe).catch(console.error)}>
            <Play size={13} /> Replay
          </button>
          <button className={`toolbar-btn ${toolPanel === 'data' ? 'active' : ''}`} onClick={() => setToolPanel(toolPanel === 'data' ? null : 'data')}>
            <Download size={13} /> History
          </button>
          <button className={`toolbar-btn ${tradingPanelOpen ? 'active' : ''}`} onClick={() => setTradingPanelOpen(!tradingPanelOpen)}>
            {tradingPanelOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />} Order Panel
          </button>
          <button className={`toolbar-btn ${toolPanel === 'playbook' ? 'active' : ''}`} onClick={() => setToolPanel(toolPanel === 'playbook' ? null : 'playbook')}>
            <BookOpen size={13} /> Playbook
          </button>
        </div>

        <div className="toolbar-group right-aligned">
          <button className={`toolbar-btn ${toolPanel === 'sync' ? 'active' : ''}`} onClick={() => setToolPanel(toolPanel === 'sync' ? null : 'sync')}>
            <Cloud size={13} /> Sync
          </button>
          <div className="status-indicator">
            <span className="status-dot connected"></span>
            <span className="status-text">LOCAL</span>
          </div>
          <button className="toolbar-btn quit-btn" title="Local app">
            <Power size={14} />
          </button>
        </div>
      </header>

      {/* Main Workspace Frame */}
      <main className="main-layout">
        {/* Central Component (Chart View or Tabs on Mobile) */}
        <div className={`main-viewport flex-column ${tradingPanelOpen && activeTab === 'chart' ? 'panel-open' : 'panel-closed'}`} ref={containerRef}>
          {isMobile ? (
            /* Mobile Layout Tab Contents */
            <div className="mobile-tab-viewport flex-column">
              {/* Keep chart wrapper always in the DOM to prevent iframe destruction on tab switches */}
              <div 
                className={`chart-wrapper flex-column flex-grow ${activeTab === 'chart' ? 'tab-visible' : 'tab-hidden'}`}
                style={{ position: 'relative' }}
              >
                {isPreloading && (
                  <div className="chart-preloader-overlay">
                    <div className="chart-preloader-spinner animate-pulse"></div>
                    <span>Đồng bộ dữ liệu Cloud...</span>
                  </div>
                )}
                <div id="tv_chart_container" className="chart-container"></div>
              </div>
              
              {activeTab === 'data' && (
                <div className="mobile-tab-content">
                  <DataManager onDataLoaded={handleDataLoaded} />
                </div>
              )}
              {activeTab === 'trading' && (
                <div className="mobile-tab-content" style={{ display: 'flex', flexDirection: 'column', gap: '16px', height: '100%', overflowY: 'auto' }}>
                  <OrderPanel />
                  <PaperTradingPanel />
                </div>
              )}
              {activeTab === 'sync' && (
                <div className="mobile-tab-content">
                  <AuthSync onSyncLoaded={handleSyncLoaded} />
                </div>
              )}
              {activeTab === 'playbook' && (
                <div className="mobile-tab-content">
                  <PlaybookPanel activeSymbol={activeSymbol} activeTimeframe={activeTimeframe} />
                </div>
              )}
            </div>
          ) : (
            /* Desktop Layout Grid */
            <>
              {/* Playbook Workspace */}
              <div 
                className={`playbook-full-workspace flex-column flex-grow ${activeTab === 'playbook' ? 'tab-visible' : 'tab-hidden'}`} 
                style={{ padding: '24px', boxSizing: 'border-box', height: '100%', overflow: 'hidden' }}
              >
                <PlaybookPanel activeSymbol={activeSymbol} activeTimeframe={activeTimeframe} />
              </div>

              {/* Chart & Trading Workspace */}
              <div 
                className={`desktop-layout flex-grow ${activeTab === 'chart' ? 'tab-visible' : 'tab-hidden'}`} 
                style={{ display: 'flex', flexDirection: 'row', width: '100%', height: '100%', overflow: 'hidden' }}
              >
                <div className="chart-and-bottom flex-column flex-grow" style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, height: '100%', overflow: 'hidden', position: 'relative' }}>
                  {isPreloading && (
                    <div className="chart-preloader-overlay">
                      <div className="chart-preloader-spinner animate-pulse"></div>
                      <span>Đồng bộ dữ liệu Cloud...</span>
                    </div>
                  )}
                  <div id="tv_chart_container" className="chart-container" style={{ flex: 1 }}></div>
                  {tradingPanelOpen && <PaperTradingPanel />}
                </div>
                {tradingPanelOpen && (
                  <aside className="trading-aside">
                    <OrderPanel />
                  </aside>
                )}
              </div>
            </>
          )}

          {/* Bottom Floating Play Controller - only visible on desktop OR on chart tab in mobile */}
          {(!isMobile || activeTab === 'chart') && <ReplayController />}
        </div>
      </main>

      {!isMobile && toolPanel && (
        <aside className="tool-drawer">
          <div className="tool-drawer-header">
            <div>
              <span className="drawer-kicker">Trading Workspace</span>
              <h2>{toolPanel === 'data' ? 'History Data' : toolPanel === 'playbook' ? 'Playbook Notes' : 'Cloud Sync'}</h2>
            </div>
            <button className="panel-close-btn" onClick={() => setToolPanel(null)} title="Close">×</button>
          </div>
          <div className="tool-drawer-body">
            {toolPanel === 'data' && <DataManager onDataLoaded={handleDataLoaded} />}
            {toolPanel === 'playbook' && <PlaybookPanel activeSymbol={activeSymbol} activeTimeframe={activeTimeframe} />}
            {toolPanel === 'sync' && <AuthSync onSyncLoaded={handleSyncLoaded} />}
          </div>
        </aside>
      )}
 


      {/* Mobile Sticky Footer Tab Bar */}
      {isMobile && (
        <nav className="mobile-footer-nav">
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
            className={`nav-item ${activeTab === 'playbook' ? 'active' : ''}`}
            onClick={() => setActiveTab('playbook')}
          >
            <BookOpen size={20} />
            <span>Book</span>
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
