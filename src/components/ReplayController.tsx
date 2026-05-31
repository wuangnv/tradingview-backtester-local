import React, { useState, useEffect } from 'react';
import { replayEngine } from '../services/replayEngine';
import type { ReplayState } from '../services/replayEngine';
import { Play, Pause, SkipBack, SkipForward, ArrowRight, Keyboard, Calendar, Gauge } from 'lucide-react';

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
      // Only active if replay has active data
      if (replayEngine.fullData.length === 0) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          replayEngine.isPlaying ? replayEngine.pause() : replayEngine.play();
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

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      unsub();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const speedsList = [4000, 2000, 1000, 500, 200, 100, 50]; // in ms per bar

  const changeSpeedStep = (delta: number) => {
    const activeIdx = speedsList.indexOf(replayEngine.speed);
    const newIdx = Math.max(0, Math.min(activeIdx + delta, speedsList.length - 1));
    replayEngine.changeSpeed(speedsList[newIdx]);
  };

  const handlePlayPause = () => {
    state.isPlaying ? replayEngine.pause() : replayEngine.play();
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    replayEngine.seekTo(parseInt(e.target.value));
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
  };

  if (state.totalBars === 0) return null;

  const progressPct = state.totalBars > 1 ? (state.currentIndex / (state.totalBars - 1)) * 100 : 0;

  return (
    <div className="replay-controller-bar glass-panel-floating">
      {/* Dynamic Progress Slider */}
      <div className="slider-container">
        <input 
          type="range"
          min="0"
          max={state.totalBars - 1}
          value={state.currentIndex}
          onChange={handleSliderChange}
          className="replay-slider"
          style={{
            background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${progressPct}%, var(--border) ${progressPct}%, var(--border) 100%)`
          }}
        />
        <div className="slider-labels flex-between text-tiny text-gray margin-t-2">
          <span>Bar 0</span>
          <span className="text-neon-cyan font-bold">
            {state.currentIndex + 1} / {state.totalBars} ({progressPct.toFixed(0)}%)
          </span>
          <span>Bar {state.totalBars}</span>
        </div>
      </div>

      <div className="controls-row flex-between align-center margin-t-6">
        {/* Active Time Indicators */}
        <div className="time-display flex-align-center">
          <div className="active-symbol-badge text-neon-cyan font-bold">{state.activeSymbol}</div>
          <div className="active-timeframe-badge text-neon-blue font-bold">{state.activeTimeframe}</div>
          <span className="text-small text-neon-white font-mono">
            {state.currentBar ? formatUnixWithTime(state.currentBar.time) : '-'}
          </span>
        </div>

        {/* Main Controls */}
        <div className="play-navigation flex-align-center">
          <button 
            className="ctrl-btn flex-center"
            onClick={() => replayEngine.seekTo(replayEngine.currentIndex - 1)}
            disabled={state.currentIndex <= 10}
            title="Step Back"
          >
            <SkipBack size={16} />
          </button>

          <button 
            className={`ctrl-btn btn-main-play flex-center ${state.isPlaying ? 'playing' : ''}`}
            onClick={handlePlayPause}
            title="Play / Pause (Space)"
          >
            {state.isPlaying ? <Pause size={18} /> : <Play size={18} />}
          </button>

          <button 
            className="ctrl-btn flex-center"
            onClick={() => replayEngine.stepNext()}
            disabled={state.currentIndex >= state.totalBars - 1}
            title="Step Forward"
          >
            <SkipForward size={16} />
          </button>
        </div>

        {/* Secondary controls (Speed, Jump Date, Shortcuts) */}
        <div className="secondary-controls flex-align-center">
          {/* Speed Selector */}
          <div className="ctrl-group">
            <Gauge size={14} className="text-gray margin-r-4" />
            <select 
              value={state.speed} 
              onChange={e => replayEngine.changeSpeed(Number(e.target.value))}
              title="Change Speed (Up/Down Arrow)"
            >
              <option value="4000">4s / bar</option>
              <option value="2000">2s / bar</option>
              <option value="1000">1s / bar</option>
              <option value="500">0.5s / bar</option>
              <option value="200">0.2s / bar</option>
              <option value="100">0.1s / bar</option>
              <option value="50">0.05s / bar</option>
            </select>
          </div>

          {/* Jump to Date Input */}
          <div className="ctrl-group jump-date-wrapper">
            <Calendar size={14} className="text-gray margin-r-4" />
            <input 
              type="text"
              placeholder="DD/MM/YYYY HH:MM"
              value={dateInput}
              onChange={e => setDateInput(e.target.value)}
              title="Jump to date"
            />
            <button className="btn-jump-trigger" onClick={handleJumpDate}>
              <ArrowRight size={14} />
            </button>
          </div>

          {/* Keyboard Shortcuts tips */}
          <button 
            className={`ctrl-btn btn-keyboard flex-center ${showShortcuts ? 'active' : ''}`}
            onClick={() => setShowShortcuts(!showShortcuts)}
            title="Keyboard Shortcuts Guide"
          >
            <Keyboard size={16} />
          </button>
        </div>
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
  );
};

// Formats seconds timestamp to ICT time
function formatUnixWithTime(timestamp: number) {
  const tzOffset = 7; // Vietnam ICT
  const d = new Date(timestamp * 1000);
  d.setUTCHours(d.getUTCHours() + tzOffset);

  const pad = (n: number) => String(n).padStart(2, '0');
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  
  return `${weekdays[d.getUTCDay()]} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
