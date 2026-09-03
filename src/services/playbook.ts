import localforage from 'localforage';

export type PlaybookResult = 'idea' | 'win' | 'loss' | 'breakeven' | 'review';
export type SetupStatus = 'testing' | 'active' | 'paused';

export interface PlaybookNote {
  id: string;
  title: string;
  symbol: string;
  timeframe: string;
  setup: string;
  tags: string[];
  result: PlaybookResult;
  rr: string;
  body: string;
  candleTime: number | null;
  direction?: 'BUY' | 'SELL' | '';
  chartLayout?: any;
  createdAt: number;
  updatedAt: number;
}

export interface PlaybookSetup {
  id: string;
  title: string;
  status: SetupStatus;
  market: string;
  timeframe: string;
  checklist: string[];
  notes: string;
  sampleSize: number;
  createdAt: number;
  updatedAt: number;
}

export interface PlaybookWorkspace {
  notes: PlaybookNote[];
  setups: PlaybookSetup[];
  updatedAt: number;
}

const playbookStore = localforage.createInstance({
  name: 'TVBacktester',
  storeName: 'playbook'
});

const WORKSPACE_KEY = 'workspace_v1';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function now(): number {
  return Date.now();
}

function backtestTemplate(): string {
  return [
    '# Bias:',
    'Bullish / Bearish daily structural alignment...',
    '',
    '# Entry trigger:',
    'Details on lower timeframe confirmation...',
    '',
    '# Risk & Management:',
    'Stop loss location, partial target zones...',
    '',
    '# Lesson:',
    'Any execution error or psychological review...'
  ].join('\n');
}

function seedWorkspace(): PlaybookWorkspace {
  const createdAt = now();

  return {
    updatedAt: createdAt,
    notes: [
      {
        id: makeId('note'),
        title: 'Review: XAUUSD Buy Setup',
        symbol: 'XAUUSD',
        timeframe: 'M5',
        setup: 'Asian range sweep',
        tags: ['Live Trade', 'XAUUSD', 'Sweep'],
        result: 'win',
        rr: '3.5',
        direction: 'BUY',
        body: [
          '# Bias:',
          'Bullish bias following daily market structure break.',
          '',
          '# Entry trigger:',
          'Price swept London low / Asian Range low and showed a strong bullish structural shift (MSB) on M1 timeframe with a fair value gap (FVG) retest.',
          '',
          '# Risk & Management:',
          '10 pip stop below the swing low. Managed to secure partials at 2R, runner hit target at 3.5R.',
          '',
          '# Lesson:',
          'Clean sweep with high volume. Patience pays off.'
        ].join('\n'),
        candleTime: null,
        chartLayout: null,
        createdAt,
        updatedAt: createdAt
      }
    ],
    setups: [
      {
        id: makeId('setup'),
        title: 'Asian range sweep',
        status: 'active',
        market: 'London / NY Session',
        timeframe: 'M5-M15',
        checklist: [
          'Asian range is clearly defined with clean highs/lows.',
          'Price sweeps either the high or low of the Asian range at London Open.',
          'Candle closes back inside the Asian range (rejection).',
          'Target the midpoint or the opposite end of the range.',
          'Stop loss placed just outside the sweep candle wick.'
        ],
        notes: 'Best performed on EURUSD and GBPUSD. Avoid trading during major high-impact news.',
        sampleSize: 12,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: makeId('setup'),
        title: 'NY continuation',
        status: 'testing',
        market: 'New York Session',
        timeframe: 'M5-M15',
        checklist: [
          'London session established a clear, strong impulse trend.',
          'NY pullback sweeps a minor structure point (inducement).',
          'Market structure shift (MSS) occurs on M1/M5 back in the direction of the London trend.',
          'Minimum Risk to Reward (R:R) ratio of 1:2.'
        ],
        notes: 'NY session usually continues London direction if there is no major counter-trend daily bias.',
        sampleSize: 5,
        createdAt,
        updatedAt: createdAt
      }
    ]
  };
}

function normalizeWorkspace(workspace: PlaybookWorkspace): PlaybookWorkspace {
  return {
    updatedAt: workspace.updatedAt || now(),
    notes: (workspace.notes || []).map(note => ({
      ...note,
      candleTime: note.candleTime ?? null,
      tags: note.tags ?? [],
      result: note.result ?? 'idea',
      rr: note.rr ?? '',
      direction: note.direction ?? '',
      chartLayout: note.chartLayout ?? null
    })),
    setups: (workspace.setups || []).map(setup => ({
      ...setup,
      checklist: setup.checklist ?? [],
      notes: setup.notes ?? '',
      sampleSize: setup.sampleSize ?? 0,
      status: setup.status ?? 'testing'
    }))
  };
}

export const playbookService = {
  async loadWorkspace(): Promise<PlaybookWorkspace> {
    const saved = await playbookStore.getItem<PlaybookWorkspace>(WORKSPACE_KEY);
    if (saved) {
      return normalizeWorkspace(saved);
    }

    const seeded = seedWorkspace();
    await this.saveWorkspace(seeded);
    return seeded;
  },

  async saveWorkspace(workspace: PlaybookWorkspace): Promise<void> {
    await playbookStore.setItem(WORKSPACE_KEY, {
      ...workspace,
      updatedAt: now()
    });
  },

  createNote(input: Partial<PlaybookNote> = {}): PlaybookNote {
    const createdAt = now();
    return {
      id: makeId('note'),
      title: 'Backtest note',
      symbol: '',
      timeframe: '',
      setup: '',
      tags: ['Backtest'],
      result: 'idea',
      rr: '',
      body: backtestTemplate(),
      candleTime: null,
      direction: '',
      chartLayout: null,
      createdAt,
      updatedAt: createdAt,
      ...input
    };
  },

  createSetup(input: Partial<PlaybookSetup> = {}): PlaybookSetup {
    const createdAt = now();
    return {
      id: makeId('setup'),
      title: 'New setup',
      status: 'testing',
      market: '',
      timeframe: '',
      checklist: [''],
      notes: '',
      sampleSize: 0,
      createdAt,
      updatedAt: createdAt,
      ...input
    };
  },

  getBacktestTemplate(): string {
    return backtestTemplate();
  }
};
