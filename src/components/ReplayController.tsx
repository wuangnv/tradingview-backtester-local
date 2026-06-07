import React, { useState, useEffect, useRef } from 'react';
import { replayEngine } from '../services/replayEngine';
import type { ReplayState } from '../services/replayEngine';
import { 
  Play, Pause, SkipBack, SkipForward, ArrowLeftToLine, 
  Calendar, CornerDownLeft, Sparkles, Shuffle, X, 
  ChevronDown, Keyboard, ArrowRight 
} from 'lucide-react';

export const ReplayController: React.FC = () => {
  const [state, setState] = useState<ReplayState>({
    isPlaying: false,
    currentIndex: 0,
    totalBars: 0,
    speed: 1000,
    activeSymbol: '',
    activeTimeframe: '',
    currentBar: null
  });

  const [dateInput, setDateInput] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const [showStartMenu, setShowStartMenu] = useState(false);
  const [showDateInput, setShowDateInput] = useState(false);

  const startMenuRef = useRef<HTMLDivElement>(null);

  const handleToggleCutMode = () => {
    const newState = !isSelecting;
    setIsSelecting(newState);
    (window as any).isSelectingCutPoint = newState;
    setShowStartMenu(false);
  };

  const handleCancelCut = () => {
    setIsSelecting(false);
    (window as any).isSelectingCutPoint = false;
  };

  // Close menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (startMenuRef.current && !startMenuRef.current.contains(e.target as Node)) {
        setShowStartMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Subscribe to changes in the replay engine
  useEffect(() => {
    const unsub = replayEngine.subscribe(s => {
      setState(s);
      
      // Auto-set the date input value to the current active candle time
      if (s.currentBar) {
        const d = new Date(s.currentBar.time * 1000);
        const pad = (n: number) => String(n).padStart(2, '0');
        const formatted = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        setDateInput(formatted);
      }
    });

    // Setup global keyboard listeners
    const handleKeyDown = (e: KeyboardEvent) => {
      if (replayEngine.fullData.length === 0) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          if (replayEngine.isPlaying) {
            replayEngine.pause();
          } else {
            replayEngine.play();
          }
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (e.shiftKey) {
            replayEngine.seekTo(replayEngine.currentIndex + 10);
          } else {
            replayEngine.stepNext();
          }
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (e.shiftKey) {
            replayEngine.seekTo(replayEngine.currentIndex - 10);
          } else {
            replayEngine.stepPrev();
          }
          break;
        case 'ArrowUp':
          e.preventDefault();
          changeSpeedStep(-1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          changeSpeedStep(1);
          break;
      }
    };

    const handleCutPointSelected = () => {
      setIsSelecting(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('cut_point_selected', handleCutPointSelected);
 
    return () => {
      unsub();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('cut_point_selected', handleCutPointSelected);
    };
  }, []);

  const speedsList = [4000, 2000, 1000, 500, 200, 100, 50]; // in ms per bar

  const changeSpeedStep = (delta: number) => {
    const activeIdx = speedsList.indexOf(replayEngine.speed);
    const newIdx = Math.max(0, Math.min(activeIdx + delta, speedsList.length - 1));
    replayEngine.changeSpeed(speedsList[newIdx]);
  };

  const handlePlayPause = () => {
    if (state.isPlaying) {
      replayEngine.pause();
    } else {
      replayEngine.play();
    }
  };

  const handleJumpDate = () => {
    if (!dateInput) return;
    
    // Parse DD/MM/YYYY HH:MM
    const match = dateInput.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?$/);
    if (!match) {
      alert('Invalid date format. Please use DD/MM/YYYY HH:MM');
      return;
    }

    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const year = parseInt(match[3], 10);
    const hour = match[4] ? parseInt(match[4], 10) : 0;
    const minute = match[5] ? parseInt(match[5], 10) : 0;

    const date = new Date(year, month, day, hour, minute);
    if (isNaN(date.getTime())) {
      alert('Invalid Date');
      return;
    }

    // Convert local time to UTC timestamp
    const tzOffset = 7; // Vietnam ICT UTC+7
    const timestamp = Math.floor(date.getTime() / 1000) - (tzOffset * 3600);
    
    replayEngine.seekToTime(timestamp);
    setShowDateInput(false);
  };

  const handleFirstDate = () => {
    replayEngine.seekTo(10);
    setShowStartMenu(false);
  };

  const handleRandomBar = () => {
    if (replayEngine.fullData.length > 30) {
      const idx = Math.floor(15 + Math.random() * (replayEngine.fullData.length - 30));
      replayEngine.seekTo(idx);
    }
    setShowStartMenu(false);
  };

  const handleCloseReplay = () => {
    if (confirm('Thoát chế độ Replay và tải lại biểu đồ thời gian thực?')) {
      replayEngine.stop();
    }
  };

  if (state.totalBars === 0) return null;

  return (
    <>
      {isSelecting && (
        <div className="cut-mode-guide-overlay glass-panel pulsing-border">
          <div className="guide-content flex-align-center">
            <CornerDownLeft className="icon text-neon-orange animate-pulse margin-r-8" size={16} />
            <span>Nhấp vào bất kỳ nến nào trên biểu đồ để bắt đầu Replay từ đó</span>
            <button className="btn btn-cancel-cut btn-small margin-l-12" onClick={handleCancelCut}>
              Hủy
            </button>
          </div>
        </div>
      )}

      <div className="replay-controller-bar glass-panel-floating">
        <div className="controls-row flex-between align-center">
          
          {/* 1. SELECT STARTING POINT DROPDOWN */}
          <div className="start-picker-wrapper" ref={startMenuRef}>
            <button 
              className={`ctrl-btn dropdown-trigger-btn flex-align-center ${showStartMenu ? 'active' : ''}`}
              onClick={() => setShowStartMenu(!showStartMenu)}
              title="Chọn điểm bắt đầu Replay"
            >
              <ArrowLeftToLine size={15} style={{ marginRight: '6px' }} />
              <span className="dropdown-label">Jump to</span>
              <ChevronDown size={12} style={{ marginLeft: '4px', opacity: 0.7 }} />
            </button>

            {showStartMenu && (
              <div className="starting-point-dropdown-menu">
                <div className="dropdown-header">SELECT STARTING POINT</div>
                <button className="dropdown-item flex-align-center" onClick={handleToggleCutMode}>
                  <CornerDownLeft size={14} className="dropdown-icon" />
                  <span>Bar</span>
                </button>
                <button className="dropdown-item flex-align-center" onClick={() => { setShowDateInput(!showDateInput); setShowStartMenu(false); }}>
                  <Calendar size={14} className="dropdown-icon" />
                  <span>Date...</span>
                </button>
                <button className="dropdown-item flex-align-center" onClick={handleFirstDate}>
                  <Shuffle size={14} className="dropdown-icon" style={{ transform: 'rotate(90deg)' }} />
                  <span>First available date</span>
                </button>
                <button className="dropdown-item flex-align-center" onClick={handleRandomBar}>
                  <Sparkles size={14} className="dropdown-icon" />
                  <span>Random bar</span>
                </button>
              </div>
            )}
          </div>

          <div className="vertical-divider"></div>

          {/* 2. PLAYBACK NAVIGATION */}
          <div className="playback-controls flex-align-center">
            {/* Step Back */}
            <button 
              className="ctrl-btn flex-center"
              onClick={() => replayEngine.seekTo(replayEngine.currentIndex - 1)}
              disabled={state.currentIndex <= 10}
              title="Step Back"
            >
              <SkipBack size={15} />
            </button>
  
            {/* Play / Pause */}
            <button 
              className={`ctrl-btn btn-main-play flex-center ${state.isPlaying ? 'playing' : ''}`}
              onClick={handlePlayPause}
              title="Play / Pause (Space)"
            >
              {state.isPlaying ? <Pause size={16} /> : <Play size={16} />}
            </button>
   
            {/* Step Forward */}
            <button 
              className="ctrl-btn flex-center"
              onClick={() => replayEngine.stepNext()}
              disabled={state.currentIndex >= state.totalBars - 1}
              title="Step Forward"
            >
              <SkipForward size={15} />
            </button>
          </div>

          <div className="vertical-divider"></div>

          {/* 3. MULTIPLIER SPEED SELECTOR */}
          <div className="speed-picker flex-align-center">
            <select 
              value={state.speed} 
              onChange={e => replayEngine.changeSpeed(Number(e.target.value))}
              title="Tốc độ Replay (Up/Down Arrow)"
              className="speed-select-tv"
            >
              <option value="4000">0.25x</option>
              <option value="2000">0.5x</option>
              <option value="1000">1x</option>
              <option value="500">2x</option>
              <option value="200">5x</option>
              <option value="100">10x</option>
              <option value="50">20x</option>
            </select>
          </div>

          <div className="vertical-divider"></div>

          {/* 4. ACTIVE TIMEFRAME INDICATOR */}
          <div className="timeframe-indicator flex-align-center">
            <span className="timeframe-badge">{state.activeTimeframe}</span>
          </div>

          {/* Inline Jump to Date panel */}
          {showDateInput && (
            <div className="inline-date-picker-overlay glass-panel flex-align-center">
              <Calendar size={14} className="text-neon-cyan margin-r-6" />
              <input 
                type="text"
                placeholder="DD/MM/YYYY HH:MM"
                value={dateInput}
                onChange={e => setDateInput(e.target.value)}
                style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', fontSize: '11px', padding: '4px 8px', borderRadius: '4px', width: '130px', marginRight: '6px' }}
              />
              <button className="btn btn-small" onClick={handleJumpDate} style={{ padding: '4px 8px', display: 'flex', alignItems: 'center' }}>
                <ArrowRight size={12} />
              </button>
              <button className="ctrl-btn text-gray margin-l-6 flex-center" onClick={() => setShowDateInput(false)} style={{ padding: '4px' }}>
                <X size={12} />
              </button>
            </div>
          )}

          <div className="vertical-divider"></div>

          {/* 5. HOTKEYS TIPS */}
          <button 
            className={`ctrl-btn btn-keyboard flex-center ${showShortcuts ? 'active' : ''}`}
            onClick={() => setShowShortcuts(!showShortcuts)}
            title="Keyboard Shortcuts Guide"
          >
            <Keyboard size={15} />
          </button>

          <div className="vertical-divider"></div>

          {/* 6. CLOSE / STOP REPLAY BUTTON */}
          <button 
            className="ctrl-btn btn-close-replay flex-center text-red"
            onClick={handleCloseReplay}
            title="Thoát Replay"
          >
            <X size={15} />
          </button>
        </div>

        {/* Floating Keyboard Tooltip */}
        {showShortcuts && (
          <div className="keyboard-shortcuts-tooltip glass-panel">
            <h3>Keyboard Shortcuts</h3>
            <ul>
              <li><span className="key">Space</span> : Play / Pause</li>
              <li><span className="key">→</span> : Next Bar</li>
              <li><span className="key">←</span> : Previous Bar</li>
              <li><span className="key">Shift + →</span> : Fast-forward 10 Bars</li>
              <li><span className="key">Shift + ←</span> : Rewind 10 Bars</li>
              <li><span className="key">↑</span> : Faster Playback</li>
              <li><span className="key">↓</span> : Slower Playback</li>
            </ul>
          </div>
        )}
      </div>
    </>
  );
};
