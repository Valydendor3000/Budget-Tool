// FILE: src/utils/schema.ts  (TypeScript)
export type Expense = {
  id: string;
  amount: number;
  category: string;
  note?: string;
  date?: number;
  ts?: number;
};

export type Month = {
  id: string;
  budget: number;
  income: number;
  expenses: Expense[];
};

export type AppData = {
  version: number;
  months: Record<string, Month>;
  settings?: Record<string, any>;
};

export function emptyData(): AppData {
  return { version: 3, months: {}, settings: {} };
}

export function ensureSchema(d: any): AppData {
  const base = emptyData();
  if (!d || typeof d !== 'object') return base;
  const out: AppData = {
    version: 3,
    months: {},
    settings: d.settings || {},
  };
  const months = d.months || {};
  for (const k of Object.keys(months)) {
    const m = months[k] || {};
    out.months[k] = {
      id: String(m.id || k),
      budget: Number(m.budget || 0),
      income: Number(m.income || 0),
      expenses: Array.isArray(m.expenses) ? m.expenses.map((e: any) => ({
        id: e.id || crypto.randomUUID(),
        amount: Number(e.amount || 0),
        category: String(e.category || 'General'),
        note: e.note ? String(e.note) : undefined,
        date: e.date ? Number(e.date) : undefined,
        ts: e.ts ? Number(e.ts) : undefined,
      })) : [],
    };
  }
  return out;
}

export function makeMonthId(d: Date): string {
  const y = d.getFullYear();
  const m = (d.getMonth() + 1).toString().padStart(2, '0');
  return `${y}-${m}`;
}
