import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Plus,
  Save,
  Target,
  Trash2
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
  if (!seconds) return 'No candle';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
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
    const rrValues = notes
      .map(note => Number(note.rr.replace(/[rR]/g, '')))
      .filter(value => Number.isFinite(value));
    const avgR = rrValues.length
      ? rrValues.reduce((sum, value) => sum + value, 0) / rrValues.length
      : 0;

    return {
      notes: notes.length,
      wins,
      losses,
      reviewed,
      winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0,
      avgR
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
    const titleTime = candleTime ? formatCandleTime(candleTime) : 'New idea';
    const setupTitle = workspace?.setups[0]?.title ?? '';
    const note = playbookService.createNote({
      title: `${symbol} ${timeframe} - ${titleTime}`,
      symbol,
      timeframe,
      setup: setupTitle,
      candleTime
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
    if (!confirm('Xoa note nay?')) return;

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
      title: 'New liquidity setup',
      timeframe: activeTimeframe,
      market: activeSymbol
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
    if (!confirm('Xoa setup nay?')) return;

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

  if (!workspace) {
    return (
      <div className="glass-panel playbook-panel">
        <div className="panel-header">
          <BookOpen className="icon text-neon-blue" />
          <h2>Playbook</h2>
        </div>
        <div className="empty-tab">Loading playbook...</div>
      </div>
    );
  }

  return (
    <div className="glass-panel playbook-panel">
      <div className="panel-header playbook-header">
        <div className="flex-align-center">
          <BookOpen className="icon text-neon-blue margin-r-6" />
          <h2>Playbook</h2>
        </div>
        <div className={`playbook-save-state ${saveState}`}>
          {saveState === 'saving' ? <Save size={12} /> : <CheckCircle2 size={12} />}
          <span>{saveState === 'saving' ? 'Saving' : 'Saved'}</span>
        </div>
      </div>

      <div className="playbook-tabs">
        <button className={`playbook-tab-btn ${activeView === 'journal' ? 'active' : ''}`} onClick={() => setActiveView('journal')}>
          <ClipboardList size={14} />
          <span>Journal</span>
        </button>
        <button className={`playbook-tab-btn ${activeView === 'setups' ? 'active' : ''}`} onClick={() => setActiveView('setups')}>
          <Target size={14} />
          <span>Setups</span>
        </button>
        <button className={`playbook-tab-btn ${activeView === 'scorecard' ? 'active' : ''}`} onClick={() => setActiveView('scorecard')}>
          <BarChart3 size={14} />
          <span>Score</span>
        </button>
      </div>

      {activeView === 'journal' && (
        <div className="playbook-journal-layout">
          <div className="playbook-list">
            <div className="playbook-list-actions">
              <button className="btn btn-primary btn-small" onClick={handleNewNote}>
                <Plus size={13} />
                Capture
              </button>
              <span className="playbook-context-pill">{replayState.activeSymbol || activeSymbol} {replayState.activeTimeframe || activeTimeframe}</span>
            </div>

            <div className="playbook-note-list">
              {workspace.notes.map(note => (
                <button
                  key={note.id}
                  className={`playbook-note-item ${activeNote?.id === note.id ? 'active' : ''}`}
                  onClick={() => setActiveNoteId(note.id)}
                >
                  <span className="note-title">{note.title}</span>
                  <span className="note-meta">
                    {note.symbol || '--'} {note.timeframe || '--'} · {resultLabels[note.result]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {activeNote ? (
            <div className="playbook-editor">
              <div className="playbook-editor-top">
                <input
                  className="playbook-title-input"
                  value={activeNote.title}
                  onChange={e => updateNote(activeNote.id, { title: e.target.value })}
                />
                <button className="btn-delete" title="Xoa note" onClick={() => handleDeleteNote(activeNote.id)}>
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="playbook-field-grid">
                <label>
                  <span>Symbol</span>
                  <input value={activeNote.symbol} onChange={e => updateNote(activeNote.id, { symbol: e.target.value.toUpperCase() })} />
                </label>
                <label>
                  <span>TF</span>
                  <input value={activeNote.timeframe} onChange={e => updateNote(activeNote.id, { timeframe: e.target.value.toUpperCase() })} />
                </label>
                <label>
                  <span>Setup</span>
                  <input value={activeNote.setup} onChange={e => updateNote(activeNote.id, { setup: e.target.value })} />
                </label>
                <label>
                  <span>Result</span>
                  <select value={activeNote.result} onChange={e => updateNote(activeNote.id, { result: e.target.value as PlaybookResult })}>
                    {(Object.keys(resultLabels) as PlaybookResult[]).map(result => (
                      <option key={result} value={result}>{resultLabels[result]}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>R</span>
                  <input value={activeNote.rr} placeholder="1.8R" onChange={e => updateNote(activeNote.id, { rr: e.target.value })} />
                </label>
                <label>
                  <span>Tags</span>
                  <input value={activeNote.tags.join(', ')} onChange={e => updateNote(activeNote.id, { tags: parseTags(e.target.value) })} />
                </label>
              </div>

              <div className="playbook-candle-line">
                <Clock size={13} />
                <span>{formatCandleTime(activeNote.candleTime)}</span>
              </div>

              <textarea
                className="playbook-body-input"
                value={activeNote.body}
                onChange={e => updateNote(activeNote.id, { body: e.target.value })}
              />
            </div>
          ) : (
            <div className="empty-tab">No notes yet.</div>
          )}
        </div>
      )}

      {activeView === 'setups' && (
        <div className="playbook-journal-layout">
          <div className="playbook-list">
            <div className="playbook-list-actions">
              <button className="btn btn-secondary btn-small" onClick={handleNewSetup}>
                <Plus size={13} />
                Setup
              </button>
            </div>

            <div className="playbook-note-list">
              {workspace.setups.map(setup => (
                <button
                  key={setup.id}
                  className={`playbook-note-item ${activeSetup?.id === setup.id ? 'active' : ''}`}
                  onClick={() => setActiveSetupId(setup.id)}
                >
                  <span className="note-title">{setup.title}</span>
                  <span className="note-meta">{statusLabels[setup.status]} · {setup.sampleSize} samples</span>
                </button>
              ))}
            </div>
          </div>

          {activeSetup ? (
            <div className="playbook-editor">
              <div className="playbook-editor-top">
                <input
                  className="playbook-title-input"
                  value={activeSetup.title}
                  onChange={e => updateSetup(activeSetup.id, { title: e.target.value })}
                />
                <button className="btn-delete" title="Xoa setup" onClick={() => handleDeleteSetup(activeSetup.id)}>
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="playbook-field-grid">
                <label>
                  <span>Status</span>
                  <select value={activeSetup.status} onChange={e => updateSetup(activeSetup.id, { status: e.target.value as SetupStatus })}>
                    {(Object.keys(statusLabels) as SetupStatus[]).map(status => (
                      <option key={status} value={status}>{statusLabels[status]}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Market</span>
                  <input value={activeSetup.market} onChange={e => updateSetup(activeSetup.id, { market: e.target.value })} />
                </label>
                <label>
                  <span>TF</span>
                  <input value={activeSetup.timeframe} onChange={e => updateSetup(activeSetup.id, { timeframe: e.target.value })} />
                </label>
                <label>
                  <span>Samples</span>
                  <input
                    type="number"
                    min="0"
                    value={activeSetup.sampleSize}
                    onChange={e => updateSetup(activeSetup.id, { sampleSize: Math.max(0, Number(e.target.value)) })}
                  />
                </label>
              </div>

              <div className="setup-checklist">
                {activeSetup.checklist.map((item, index) => (
                  <label key={`${activeSetup.id}-${index}`}>
                    <CheckCircle2 size={13} />
                    <input
                      value={item}
                      onChange={e => {
                        const next = [...activeSetup.checklist];
                        next[index] = e.target.value;
                        updateSetup(activeSetup.id, { checklist: next });
                      }}
                    />
                  </label>
                ))}
                <button
                  className="btn btn-secondary btn-small"
                  onClick={() => updateSetup(activeSetup.id, { checklist: [...activeSetup.checklist, ''] })}
                >
                  <Plus size={12} />
                  Rule
                </button>
              </div>

              <textarea
                className="playbook-body-input setup-notes"
                value={activeSetup.notes}
                onChange={e => updateSetup(activeSetup.id, { notes: e.target.value })}
              />
            </div>
          ) : (
            <div className="empty-tab">No setups yet.</div>
          )}
        </div>
      )}

      {activeView === 'scorecard' && (
        <div className="playbook-scorecard">
          <div className="score-grid">
            <div><span>Notes</span><strong>{score.notes}</strong></div>
            <div><span>Reviewed</span><strong>{score.reviewed}</strong></div>
            <div><span>Win rate</span><strong>{score.winRate.toFixed(1)}%</strong></div>
            <div><span>Avg R</span><strong>{score.avgR.toFixed(2)}R</strong></div>
          </div>

          <div className="score-history">
            {workspace.notes.slice(0, 12).map(note => (
              <div key={note.id} className="score-history-row">
                <span className={`result-dot result-${note.result}`}></span>
                <div>
                  <strong>{note.title}</strong>
                  <span>{note.symbol || '--'} {note.timeframe || '--'} · {note.rr || 'No R'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
