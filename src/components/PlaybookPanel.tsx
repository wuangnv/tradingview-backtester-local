import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Plus,
  Target,
  Trash2,
  Camera,
  MapPin,
  RefreshCw,
  TrendingUp,
  Tag,
  AlertCircle,
  FolderMinus,
  Sparkles
} from 'lucide-react';
import { playbookService } from '../services/playbook';
import type { PlaybookNote, PlaybookResult, PlaybookSetup, PlaybookWorkspace, SetupStatus } from '../services/playbook';
import { replayEngine } from '../services/replayEngine';
import type { ReplayState } from '../services/replayEngine';

interface PlaybookPanelProps {
  activeSymbol: string;
  activeTimeframe: string;
}

type PlaybookView = 'journal' | 'setups' | 'scorecard';

const resultLabels: Record<PlaybookResult, string> = {
  idea: 'Idea',
  win: 'Win',
  loss: 'Loss',
  breakeven: 'BE',
  review: 'Review'
};

const statusLabels: Record<SetupStatus, string> = {
  testing: 'Testing',
  active: 'Active',
  paused: 'Paused'
};

function formatCandleTime(seconds: number | null): string {
  if (!seconds) return 'NULL_TIME';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(seconds * 1000));
}

function parseTags(value: string): string[] {
  return value
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)
    .slice(0, 8);
}

export const PlaybookPanel: React.FC<PlaybookPanelProps> = ({ activeSymbol, activeTimeframe }) => {
  const [workspace, setWorkspace] = useState<PlaybookWorkspace | null>(null);
  const [activeView, setActiveView] = useState<PlaybookView>('journal');
  const [activeNoteId, setActiveNoteId] = useState<string>('');
  const [activeSetupId, setActiveSetupId] = useState<string>('');
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [replayState, setReplayState] = useState<ReplayState>(replayEngine.getState());

  useEffect(() => {
    let mounted = true;
    playbookService.loadWorkspace().then(loaded => {
      if (!mounted) return;
      setWorkspace(loaded);
      setActiveNoteId(loaded.notes[0]?.id ?? '');
      setActiveSetupId(loaded.setups[0]?.id ?? '');
    });

    const unsubscribe = replayEngine.subscribe(setReplayState);

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!workspace) return;

    setSaveState('saving');
    const timer = window.setTimeout(() => {
      playbookService.saveWorkspace(workspace)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('saved'));
    }, 350);

    return () => window.clearTimeout(timer);
  }, [workspace]);

  const activeNote = useMemo(
    () => workspace?.notes.find(note => note.id === activeNoteId) ?? workspace?.notes[0] ?? null,
    [activeNoteId, workspace]
  );

  const activeSetup = useMemo(
    () => workspace?.setups.find(setup => setup.id === activeSetupId) ?? workspace?.setups[0] ?? null,
    [activeSetupId, workspace]
  );

  const score = useMemo(() => {
    const notes = workspace?.notes ?? [];
    const wins = notes.filter(note => note.result === 'win').length;
    const losses = notes.filter(note => note.result === 'loss').length;
    const reviewed = notes.filter(note => note.result !== 'idea').length;
    
    // Profit Factor calculation
    let winRSum = 0;
    let lossRSum = 0;
    const winRValues: number[] = [];
    
    notes.forEach(note => {
      const rVal = Number(note.rr.replace(/[rR]/g, ''));
      if (Number.isFinite(rVal) && rVal > 0) {
        if (note.result === 'win') {
          winRSum += rVal;
          winRValues.push(rVal);
        } else if (note.result === 'loss') {
          lossRSum += rVal;
        }
      }
    });

    const avgWinR = winRValues.length 
      ? winRValues.reduce((sum, v) => sum + v, 0) / winRValues.length 
      : 0;

    const profitFactor = lossRSum > 0 ? winRSum / lossRSum : winRSum;

    return {
      notes: notes.length,
      wins,
      losses,
      reviewed,
      winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0,
      avgWinR,
      profitFactor
    };
  }, [workspace]);

  const updateNote = (id: string, patch: Partial<PlaybookNote>) => {
    setWorkspace(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        updatedAt: Date.now(),
        notes: prev.notes.map(note => (
          note.id === id ? { ...note, ...patch, updatedAt: Date.now() } : note
        ))
      };
    });
  };

  const updateSetup = (id: string, patch: Partial<PlaybookSetup>) => {
    setWorkspace(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        updatedAt: Date.now(),
        setups: prev.setups.map(setup => (
          setup.id === id ? { ...setup, ...patch, updatedAt: Date.now() } : setup
        ))
      };
    });
  };

  const handleNewNote = () => {
    const candleTime = replayState.currentBar?.time ?? null;
    const symbol = replayState.activeSymbol || activeSymbol;
    const timeframe = replayState.activeTimeframe || activeTimeframe;
    const titleTime = candleTime ? formatCandleTime(candleTime) : 'Ý tưởng mới';
    const setupTitle = workspace?.setups[0]?.title ?? '';
    const note = playbookService.createNote({
      title: `Nhật ký ${symbol} ${timeframe} - ${titleTime.split(' ')[0]}`,
      symbol,
      timeframe,
      setup: setupTitle,
      candleTime,
      direction: ''
    });

    setWorkspace(prev => prev ? {
      ...prev,
      updatedAt: Date.now(),
      notes: [note, ...prev.notes]
    } : prev);
    setActiveNoteId(note.id);
    setActiveView('journal');
  };

  const handleDeleteNote = (id: string) => {
    if (!confirm('Xóa nhật ký này?')) return;

    setWorkspace(prev => {
      if (!prev) return prev;
      const nextNotes = prev.notes.filter(note => note.id !== id);
      setActiveNoteId(nextNotes[0]?.id ?? '');
      return {
        ...prev,
        updatedAt: Date.now(),
        notes: nextNotes
      };
    });
  };

  const handleNewSetup = () => {
    const setup = playbookService.createSetup({
      title: 'Setup mới',
      timeframe: activeTimeframe,
      market: activeSymbol,
      checklist: ['Quy tắc 1', 'Quy tắc 2']
    });

    setWorkspace(prev => prev ? {
      ...prev,
      updatedAt: Date.now(),
      setups: [setup, ...prev.setups]
    } : prev);
    setActiveSetupId(setup.id);
    setActiveView('setups');
  };

  const handleDeleteSetup = (id: string) => {
    if (!confirm('Xóa Setup này?')) return;

    setWorkspace(prev => {
      if (!prev) return prev;
      const nextSetups = prev.setups.filter(setup => setup.id !== id);
      setActiveSetupId(nextSetups[0]?.id ?? '');
      return {
        ...prev,
        updatedAt: Date.now(),
        setups: nextSetups
      };
    });
  };

  // Capture current TradingView Widget Drawings layout & states
  const handleCaptureChartState = () => {
    if (!activeNote) return;
    const widget = (window as any).tvWidget;
    if (!widget) {
      alert('Không tìm thấy biểu đồ TradingView Widget để chụp vẽ!');
      return;
    }

    try {
      widget.save((layout: any) => {
        const symbol = replayState.activeSymbol || activeSymbol;
        const timeframe = replayState.activeTimeframe || activeTimeframe;
        const candleTime = replayState.currentBar?.time ?? null;

        updateNote(activeNote.id, {
          chartLayout: layout,
          symbol,
          timeframe,
          candleTime
        });
        alert('Đã lưu trạng thái vẽ của biểu đồ vào ghi chú!');
      });
    } catch (e) {
      console.warn('Failed to capture widget state:', e);
      alert('Có lỗi xảy ra khi chụp hình vẽ biểu đồ.');
    }
  };

  // Restore captured state back into TradingView
  const handleRestoreChartState = () => {
    if (!activeNote || !activeNote.chartLayout) return;
    const loader = (window as any).loadPlaybookChartState;
    if (loader) {
      loader(activeNote.symbol, activeNote.timeframe, activeNote.candleTime, activeNote.chartLayout);
    } else {
      alert('Chức năng khôi phục biểu đồ chưa sẵn sàng.');
    }
  };

  // Sync symbol & timeframe inputs to the active chart
  const handleSyncNoteToChart = () => {
    if (!activeNote) return;
    const symbol = replayState.activeSymbol || activeSymbol;
    const timeframe = replayState.activeTimeframe || activeTimeframe;
    const candleTime = replayState.currentBar?.time ?? null;
    
    updateNote(activeNote.id, {
      symbol,
      timeframe,
      candleTime
    });
  };

  if (!workspace) {
    return (
      <div className="glass-panel playbook-panel cyberpunk-scanlines">
        <div className="panel-header">
          <BookOpen className="icon text-cyber-cyan" />
          <h2 className="text-cyber-cyan">Playbook</h2>
        </div>
        <div className="empty-tab">Đang tải dữ liệu Playbook...</div>
      </div>
    );
  }

  return (
    <div className="glass-panel playbook-panel cyberpunk-scanlines">
      <div className="panel-header playbook-header">
        <div className="flex-align-center text-cyber-cyan font-mono" style={{ gap: '6px' }}>
          <BookOpen className="icon animate-pulse" size={16} />
          <span style={{ fontSize: '13px', fontWeight: 'bold', letterSpacing: '1px' }}>WORKSPACE://PLAYBOOK.SYS</span>
        </div>
        <div className={`playbook-save-state ${saveState}`} style={{ fontFamily: 'monospace' }}>
          {saveState === 'saving' ? (
            <>
              <div className="spinner margin-r-4 text-cyber-cyan"></div>
              <span className="text-cyber-cyan">COMMIT_STATE...</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={12} className="text-cyber-green margin-r-4" />
              <span className="text-cyber-green">STORAGE_OK</span>
            </>
          )}
        </div>
      </div>

      <div className="playbook-tabs">
        <button className={`playbook-tab-btn ${activeView === 'journal' ? 'active' : ''}`} onClick={() => setActiveView('journal')}>
          <ClipboardList size={13} className={activeView === 'journal' ? 'text-cyber-cyan' : ''} />
          <span>JOURNAL.LOG</span>
        </button>
        <button className={`playbook-tab-btn ${activeView === 'setups' ? 'active' : ''}`} onClick={() => setActiveView('setups')}>
          <Target size={13} className={activeView === 'setups' ? 'text-cyber-cyan' : ''} />
          <span>SETUPS.CFG</span>
        </button>
        <button className={`playbook-tab-btn ${activeView === 'scorecard' ? 'active' : ''}`} onClick={() => setActiveView('scorecard')}>
          <BarChart3 size={13} className={activeView === 'scorecard' ? 'text-cyber-cyan' : ''} />
          <span>METRICS.PF</span>
        </button>
      </div>

      {activeView === 'journal' && (
        <div className="playbook-journal-layout">
          <div className="playbook-list">
            <div className="playbook-list-actions">
              <button className="btn btn-primary btn-small flex-align-center" onClick={handleNewNote} style={{ border: '1px solid rgba(0, 240, 255, 0.3)', background: 'rgba(0, 240, 255, 0.08)' }}>
                <Plus size={13} style={{ marginRight: '4px' }} className="text-cyber-cyan" />
                CREATE_LOG
              </button>
              <span className="playbook-context-pill text-cyber-cyan font-mono" style={{ borderColor: 'rgba(0, 240, 255, 0.15)' }}>
                {replayState.activeSymbol || activeSymbol} : {replayState.activeTimeframe || activeTimeframe}
              </span>
            </div>

            <div className="playbook-note-list">
              {workspace.notes.map(note => {
                const badgeClass = `cyber-badge cyber-badge-${note.result}`;
                return (
                  <button
                    key={note.id}
                    className={`playbook-note-item cyber-hud-card ${activeNote?.id === note.id ? 'active' : ''}`}
                    onClick={() => setActiveNoteId(note.id)}
                  >
                    <span className="note-title">{note.title}</span>
                    <div className="flex-between" style={{ width: '100%', marginTop: '6px' }}>
                      <span className="note-meta font-mono" style={{ fontSize: '9px' }}>
                        {note.symbol || '--'} · {note.timeframe || '--'} {note.rr ? `· ${note.rr}R` : ''}
                      </span>
                      <span className={badgeClass}>
                        {resultLabels[note.result]}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {activeNote ? (
            <div className="playbook-editor notion-editor cyber-hud-card" style={{ padding: '16px', background: 'rgba(10,10,16,0.5)' }}>
              <div className="playbook-editor-top" style={{ borderBottom: '1px solid rgba(0, 240, 255, 0.1)', paddingBottom: '10px' }}>
                <input
                  className="playbook-title-input text-cyber-cyan"
                  value={activeNote.title}
                  placeholder="Ghi chú nhật ký..."
                  onChange={e => updateNote(activeNote.id, { title: e.target.value })}
                  style={{ textShadow: 'var(--cyber-glow-cyan)' }}
                />
                <button className="btn-delete" title="Xóa ghi chép" onClick={() => handleDeleteNote(activeNote.id)} style={{ padding: '6px', border: '1px solid rgba(255, 0, 127, 0.2)', background: 'rgba(255, 0, 127, 0.05)', borderRadius: '4px' }}>
                  <Trash2 size={14} className="text-cyber-pink" />
                </button>
              </div>

              {/* Properties Grid */}
              <div className="notion-properties-container" style={{ borderBottom: 'none' }}>
                <div className="notion-property-row">
                  <span className="property-label font-mono"><Tag size={12} className="text-cyber-cyan" /> SYMBOL</span>
                  <div className="property-value flex-align-center" style={{ gap: '6px' }}>
                    <input 
                      value={activeNote.symbol} 
                      className="property-input font-mono text-cyber-cyan" 
                      onChange={e => updateNote(activeNote.id, { symbol: e.target.value.toUpperCase() })} 
                    />
                    <button className="btn-icon-sync" onClick={handleSyncNoteToChart} title="Đồng bộ biểu đồ">
                      <RefreshCw size={12} />
                    </button>
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Clock size={12} className="text-cyber-cyan" /> TIMEFRAME</span>
                  <div className="property-value">
                    <input 
                      value={activeNote.timeframe} 
                      className="property-input font-mono" 
                      onChange={e => updateNote(activeNote.id, { timeframe: e.target.value.toUpperCase() })} 
                    />
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono">
                    {activeNote.direction === 'BUY' ? (
                      <TrendingUp size={12} className="text-cyber-green" />
                    ) : activeNote.direction === 'SELL' ? (
                      <TrendingUp size={12} className="text-cyber-pink" style={{ transform: 'rotate(180deg)' }} />
                    ) : (
                      <TrendingUp size={12} className="text-gray" />
                    )}
                    <span> DIRECTION</span>
                  </span>
                  <div className="property-value">
                    <select 
                      value={activeNote.direction || ''} 
                      className="property-select font-mono"
                      style={{ color: activeNote.direction === 'BUY' ? 'var(--cyber-green)' : activeNote.direction === 'SELL' ? 'var(--cyber-pink)' : '#fff' }}
                      onChange={e => updateNote(activeNote.id, { direction: e.target.value as 'BUY' | 'SELL' | '' })}
                    >
                      <option value="" style={{ color: '#fff' }}>[UNDEFINED]</option>
                      <option value="BUY" style={{ color: 'var(--cyber-green)' }}>BUY / LONG</option>
                      <option value="SELL" style={{ color: 'var(--cyber-pink)' }}>SELL / SHORT</option>
                    </select>
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Target size={12} className="text-cyber-cyan" /> SETUP_MAP</span>
                  <div className="property-value">
                    <select 
                      value={activeNote.setup} 
                      className="property-select font-mono"
                      onChange={e => updateNote(activeNote.id, { setup: e.target.value })}
                    >
                      <option value="">Chưa liên kết Setup</option>
                      {workspace.setups.map(s => (
                        <option key={s.id} value={s.title}>{s.title}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Sparkles size={12} className="text-cyber-cyan" /> OUTCOME</span>
                  <div className="property-value">
                    <select 
                      value={activeNote.result} 
                      className="property-select font-mono"
                      style={{ color: resultStyles[activeNote.result]?.color || '#fff' }}
                      onChange={e => updateNote(activeNote.id, { result: e.target.value as PlaybookResult })}
                    >
                      {(Object.keys(resultLabels) as PlaybookResult[]).map(result => (
                        <option key={result} value={result}>{resultLabels[result].toUpperCase()}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono">RISK_REWARD</span>
                  <div className="property-value">
                    <input 
                      value={activeNote.rr} 
                      className="property-input font-mono text-cyber-cyan" 
                      placeholder="e.g. 3.0" 
                      onChange={e => updateNote(activeNote.id, { rr: e.target.value })} 
                    />
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Tag size={12} className="text-cyber-cyan" /> METATAGS</span>
                  <div className="property-value">
                    <input 
                      value={activeNote.tags.join(', ')} 
                      className="property-input font-mono" 
                      placeholder="e.g. Sweep, News, FVG" 
                      onChange={e => updateNote(activeNote.id, { tags: parseTags(e.target.value) })} 
                    />
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Camera size={12} className="text-cyber-cyan" /> VECTOR_MAP</span>
                  <div className="property-value flex-align-center" style={{ gap: '8px' }}>
                    {activeNote.chartLayout ? (
                      <>
                        <button className="btn btn-secondary btn-small flex-align-center text-cyber-cyan" style={{ border: '1px solid rgba(0,240,255,0.3)', background: 'rgba(0,240,255,0.05)' }} onClick={handleRestoreChartState}>
                          <MapPin size={12} className="margin-r-4 text-cyber-cyan animate-pulse" /> RESTORE_CANVAS
                        </button>
                        <button className="btn-icon-sync text-gray" onClick={handleCaptureChartState} title="Ghi đè hình vẽ mới">
                          <Camera size={12} />
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-secondary btn-small flex-align-center text-gray" onClick={handleCaptureChartState}>
                        <Camera size={12} className="margin-r-4" /> COMMIT_CANVAS
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Cyber HUD Terminal log console for techy feel */}
              <div className="cyber-terminal-log">
                <div className="cyber-terminal-row">SYSTEM: PLAYBOOK_LOG INITIALIZED</div>
                <div className="cyber-terminal-row">LINK: ACTIVE CHART [{activeNote.symbol} · {activeNote.timeframe}]</div>
                <div className="cyber-terminal-row">TIMECODE: [{formatCandleTime(activeNote.candleTime)}]</div>
                {activeNote.chartLayout ? (
                  <div className="cyber-terminal-row text-cyber-green">VECTOR_MAP: ENCRYPTED DATA DETECTED [LOAD_OK]</div>
                ) : (
                  <div className="cyber-terminal-row text-cyber-pink">VECTOR_MAP: UNMAPPED DATA [READY_FOR_COMMIT]</div>
                )}
              </div>

              <textarea
                className="playbook-body-input notion-textarea font-mono"
                style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,240,255,0.06)', color: '#fff' }}
                placeholder="Ghi chú phân tích, kịch bản giao dịch..."
                value={activeNote.body}
                onChange={e => updateNote(activeNote.id, { body: e.target.value })}
              />
            </div>
          ) : (
            <div className="empty-tab">Chưa chọn ghi chép. Hãy tạo mới.</div>
          )}
        </div>
      )}

      {activeView === 'setups' && (
        <div className="playbook-journal-layout">
          <div className="playbook-list">
            <div className="playbook-list-actions">
              <button className="btn btn-secondary btn-small flex-align-center" onClick={handleNewSetup} style={{ border: '1px solid rgba(0,240,255,0.2)', background: 'rgba(255,255,255,0.02)' }}>
                <Plus size={13} style={{ marginRight: '4px' }} className="text-cyber-cyan" />
                NEW_SETUP
              </button>
            </div>

            <div className="playbook-note-list">
              {workspace.setups.map(setup => {
                let badgeClass = `cyber-badge`;
                if (setup.status === 'active') badgeClass += ' cyber-badge-win';
                else if (setup.status === 'testing') badgeClass += ' cyber-badge-be';
                else badgeClass += ' cyber-badge-review';

                return (
                  <button
                    key={setup.id}
                    className={`playbook-note-item cyber-hud-card ${activeSetup?.id === setup.id ? 'active' : ''}`}
                    onClick={() => setActiveSetupId(setup.id)}
                  >
                    <span className="note-title">{setup.title}</span>
                    <div className="flex-between" style={{ width: '100%', marginTop: '6px' }}>
                      <span className="note-meta font-mono" style={{ fontSize: '9px' }}>{setup.market} · {setup.sampleSize} mẫu</span>
                      <span className={badgeClass}>
                        {statusLabels[setup.status]}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {activeSetup ? (
            <div className="playbook-editor notion-editor cyber-hud-card" style={{ padding: '16px', background: 'rgba(10,10,16,0.5)' }}>
              <div className="playbook-editor-top" style={{ borderBottom: '1px solid rgba(0, 240, 255, 0.1)', paddingBottom: '10px' }}>
                <input
                  className="playbook-title-input text-cyber-cyan"
                  value={activeSetup.title}
                  onChange={e => updateSetup(activeSetup.id, { title: e.target.value })}
                  style={{ textShadow: 'var(--cyber-glow-cyan)' }}
                />
                <button className="btn-delete" title="Xóa setup" onClick={() => handleDeleteSetup(activeSetup.id)} style={{ padding: '6px', border: '1px solid rgba(255, 0, 127, 0.2)', background: 'rgba(255, 0, 127, 0.05)', borderRadius: '4px' }}>
                  <Trash2 size={14} className="text-cyber-pink" />
                </button>
              </div>

              {/* Setup properties */}
              <div className="notion-properties-container" style={{ borderBottom: 'none' }}>
                <div className="notion-property-row">
                  <span className="property-label font-mono"><AlertCircle size={12} className="text-cyber-cyan" /> STATUS</span>
                  <div className="property-value">
                    <select 
                      value={activeSetup.status} 
                      className="property-select font-mono"
                      style={{ color: activeSetup.status === 'active' ? 'var(--cyber-green)' : activeSetup.status === 'testing' ? 'var(--cyber-cyan)' : '#a1a1a6' }}
                      onChange={e => updateSetup(activeSetup.id, { status: e.target.value as SetupStatus })}
                    >
                      {(Object.keys(statusLabels) as SetupStatus[]).map(status => (
                        <option key={status} value={status}>{statusLabels[status].toUpperCase()}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Target size={12} className="text-cyber-cyan" /> SESSION</span>
                  <div className="property-value">
                    <input 
                      value={activeSetup.market} 
                      className="property-input font-mono" 
                      placeholder="Phiên London, NY..." 
                      onChange={e => updateSetup(activeSetup.id, { market: e.target.value })} 
                    />
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><Clock size={12} className="text-cyber-cyan" /> TIMEFRAME</span>
                  <div className="property-value">
                    <input 
                      value={activeSetup.timeframe} 
                      className="property-input font-mono" 
                      placeholder="M5 - M15..." 
                      onChange={e => updateSetup(activeSetup.id, { timeframe: e.target.value })} 
                    />
                  </div>
                </div>

                <div className="notion-property-row">
                  <span className="property-label font-mono"><FolderMinus size={12} className="text-cyber-cyan" /> SAMPLES</span>
                  <div className="property-value">
                    <input
                      type="number"
                      min="0"
                      className="property-input font-mono text-cyber-cyan"
                      value={activeSetup.sampleSize}
                      onChange={e => updateSetup(activeSetup.id, { sampleSize: Math.max(0, Number(e.target.value)) })}
                    />
                  </div>
                </div>
              </div>

              <div className="setup-rules-section">
                <span className="section-title font-mono text-cyber-cyan" style={{ textShadow: 'var(--cyber-glow-cyan)', fontSize: '9px' }}>CRITICAL_RULES (CHECKLIST)</span>
                <div className="setup-checklist">
                  {activeSetup.checklist.map((item, index) => (
                    <div className="checklist-row cyber-checklist flex-align-center" key={`${activeSetup.id}-${index}`}>
                      <CheckCircle2 size={13} className="text-cyber-cyan margin-r-6 animate-pulse" />
                      <input
                        value={item}
                        className="checklist-input font-mono"
                        placeholder="Quy tắc giao dịch..."
                        onChange={e => {
                          const next = [...activeSetup.checklist];
                          next[index] = e.target.value;
                          updateSetup(activeSetup.id, { checklist: next });
                        }}
                      />
                      <button 
                        className="btn-remove-rule" 
                        onClick={() => {
                          const next = activeSetup.checklist.filter((_, idx) => idx !== index);
                          updateSetup(activeSetup.id, { checklist: next });
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="btn btn-secondary btn-small flex-align-center"
                    style={{ marginTop: '4px', width: 'fit-content', border: '1px solid rgba(0, 240, 255, 0.15)' }}
                    onClick={() => updateSetup(activeSetup.id, { checklist: [...activeSetup.checklist, ''] })}
                  >
                    <Plus size={12} className="margin-r-4 text-cyber-cyan" />
                    ADD_RULE
                  </button>
                </div>
              </div>

              <div className="setup-rules-section" style={{ marginTop: '8px' }}>
                <span className="section-title font-mono text-cyber-cyan" style={{ textShadow: 'var(--cyber-glow-cyan)', fontSize: '9px' }}>DETAILED_NOTES</span>
                <textarea
                  className="playbook-body-input setup-notes notion-textarea font-mono"
                  style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,240,255,0.06)' }}
                  placeholder="Các lưu ý về mức giãn lệnh, tin tức..."
                  value={activeSetup.notes}
                  onChange={e => updateSetup(activeSetup.id, { notes: e.target.value })}
                />
              </div>
            </div>
          ) : (
            <div className="empty-tab">Chưa chọn Setup. Hãy tạo mới.</div>
          )}
        </div>
      )}

      {activeView === 'scorecard' && (
        <div className="playbook-scorecard">
          <div className="notion-callout cyber-callout">
            <Sparkles size={16} className="text-cyber-cyan margin-r-8 animate-pulse" />
            <div className="font-mono">
              <strong style={{ display: 'block', marginBottom: '2px', color: '#fff', fontSize: '11px', textShadow: 'var(--cyber-glow-cyan)' }}>COGNITIVE HUD INTERFACE V1.0</strong>
              <span style={{ fontSize: '9px' }}>Dữ liệu đồng bộ thành công. Chỉ số hiệu suất tổng hợp dựa trên nhật ký lưu trữ.</span>
            </div>
          </div>

          <div className="score-grid">
            <div className="cyber-hud-card">
              <span className="font-mono" style={{ color: 'var(--cyber-muted)' }}>TOTAL_LOGS</span>
              <strong>{score.notes}</strong>
              <div className="cyber-stat-bar-container">
                <div className="cyber-stat-bar-fill" style={{ width: `${Math.min(100, (score.notes / 30) * 100)}%` }}></div>
              </div>
            </div>
            <div className="cyber-hud-card">
              <span className="font-mono" style={{ color: 'var(--cyber-muted)' }}>WIN_RATE</span>
              <strong className={score.winRate >= 50 ? 'text-cyber-green' : 'text-cyber-pink'}>
                {score.winRate.toFixed(1)}%
              </strong>
              <div className="cyber-stat-bar-container">
                <div className="cyber-stat-bar-fill" style={{ 
                  width: `${score.winRate}%`,
                  background: score.winRate >= 50 ? 'var(--cyber-green)' : 'var(--cyber-pink)',
                  boxShadow: score.winRate >= 50 ? 'var(--cyber-glow-green)' : 'var(--cyber-glow-pink)'
                }}></div>
              </div>
            </div>
            <div className="cyber-hud-card">
              <span className="font-mono" style={{ color: 'var(--cyber-muted)' }}>AVG_WIN_RR</span>
              <strong className="text-cyber-cyan">{score.avgWinR.toFixed(2)}R</strong>
              <div className="cyber-stat-bar-container">
                <div className="cyber-stat-bar-fill" style={{ width: `${Math.min(100, (score.avgWinR / 5.0) * 100)}%` }}></div>
              </div>
            </div>
            <div className="cyber-hud-card">
              <span className="font-mono" style={{ color: 'var(--cyber-muted)' }}>PROFIT_FACTOR</span>
              <strong className={score.profitFactor >= 1.5 ? 'text-cyber-green' : score.profitFactor >= 1.0 ? 'text-cyber-cyan' : 'text-cyber-pink'}>
                {score.profitFactor.toFixed(2)}
              </strong>
              <div className="cyber-stat-bar-container">
                <div className="cyber-stat-bar-fill" style={{ 
                  width: `${Math.min(100, (score.profitFactor / 3.0) * 100)}%`,
                  background: score.profitFactor >= 1.5 ? 'var(--cyber-green)' : score.profitFactor >= 1.0 ? 'var(--cyber-cyan)' : 'var(--cyber-pink)',
                  boxShadow: score.profitFactor >= 1.5 ? 'var(--cyber-glow-green)' : score.profitFactor >= 1.0 ? 'var(--cyber-glow-cyan)' : 'var(--cyber-glow-pink)'
                }}></div>
              </div>
            </div>
          </div>

          <div className="setup-rules-section">
            <span className="section-title font-mono text-cyber-cyan" style={{ textShadow: 'var(--cyber-glow-cyan)', fontSize: '9px' }}>COMMITTED_HISTORICAL_LOGS</span>
            <div className="score-history">
              {workspace.notes.filter(n => n.result !== 'idea').slice(0, 12).map(note => {
                const badgeClass = `cyber-badge cyber-badge-${note.result}`;
                return (
                  <div key={note.id} className="score-history-row cyber-hud-card flex-between align-center" style={{ background: 'rgba(0,0,0,0.2)' }}>
                    <div className="flex-align-center" style={{ minWidth: 0, flex: 1 }}>
                      <span className={`result-dot result-${note.result} margin-r-8`}></span>
                      <div className="flex-column" style={{ minWidth: 0 }}>
                        <strong className="score-history-title">{note.title}</strong>
                        <span className="score-history-sub font-mono" style={{ fontSize: '9px' }}>
                          {note.symbol} · {note.timeframe} {note.setup ? `· ${note.setup}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="flex-align-center" style={{ gap: '8px' }}>
                      {note.rr && <span className="r-tag text-cyber-cyan" style={{ borderColor: 'rgba(0,240,255,0.1)' }}>{note.rr}R</span>}
                      <span className={badgeClass} style={{ fontSize: '8px' }}>
                        {resultLabels[note.result]}
                      </span>
                    </div>
                  </div>
                );
              })}
              {workspace.notes.filter(n => n.result !== 'idea').length === 0 && (
                <div className="empty-tab">Chưa có kết quả giao dịch nào được ghi lại.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Result helper map for rendering text styles inside components
const resultStyles: Record<PlaybookResult, { color: string }> = {
  idea: { color: '#a1a1a6' },
  win: { color: 'var(--cyber-green)' },
  loss: { color: 'var(--cyber-pink)' },
  breakeven: { color: 'var(--cyber-cyan)' },
  review: { color: 'var(--cyber-purple)' }
};
