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
    'Bias:',
    '',
    'Entry trigger:',
    '',
    'Risk:',
    '',
    'Management:',
    '',
    'Mistake / Lesson:'
  ].join('\n');
}

function seedWorkspace(): PlaybookWorkspace {
  const createdAt = now();

  return {
    updatedAt: createdAt,
    notes: [
      {
        id: makeId('note'),
        title: 'Mau review sau backtest',
        symbol: 'EURUSD',
        timeframe: 'H1',
        setup: 'Liquidity sweep',
        tags: ['Backtest', 'Review'],
        result: 'review',
        rr: '',
        body: backtestTemplate(),
        candleTime: null,
        createdAt,
        updatedAt: createdAt
      }
    ],
    setups: [
      {
        id: makeId('setup'),
        title: 'Asian range sweep',
        status: 'testing',
        market: 'London open',
        timeframe: 'M5-M15',
        checklist: [
          'Asian range ro rang',
          'Sweep mot dau range',
          'Dong nen quay lai trong range',
          'Target ve midpoint hoac dau doi dien'
        ],
        notes: 'Uu tien EUR/GBP pairs khi spread binh thuong. Bo qua luc tin manh.',
        sampleSize: 0,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: makeId('setup'),
        title: 'NY continuation',
        status: 'testing',
        market: 'New York open',
        timeframe: 'M5-M15',
        checklist: [
          'London impulse ro huong',
          'NY pullback sweep minor liquidity',
          'Structure shift ve lai huong London',
          'R:R toi thieu 1.5'
        ],
        notes: 'Chi dung khi London da co impulse sach va pullback khong pha cau truc lon.',
        sampleSize: 0,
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
      rr: note.rr ?? ''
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
