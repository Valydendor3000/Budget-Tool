// FILE: src/components/Charts.tsx  (TypeScript React)
import React, { useMemo } from 'react';
import type { AppData } from '../utils/schema';

function progress(percent: number) {
  return Math.max(0, Math.min(100, percent));
}

export default function Charts({ data, monthId }: { data: AppData; monthId: string }) {
  const m = data.months[monthId] || { expenses: [], income: 0, budget: 0, id: monthId };
  const total = m.expenses.reduce((s, e) => s + e.amount, 0);
  const byCat = useMemo(() => {
    const map = new Map<string, number>();
    m.expenses.forEach(e => map.set(e.category, (map.get(e.category) || 0) + e.amount));
    return Array.from(map.entries()).sort((a,b) => b[1]-a[1]);
  }, [m.expenses]);

  // 1) Budget vs Actual (bar)
  const budgetPct = m.budget ? Math.min(100, (total / m.budget) * 100) : 0;

  // 2) Spending by Category (pie)
  const pieTotal = byCat.reduce((s, [,v]) => s+v, 0) || 1;
  let acc = 0;

  // 3) Cashflow (income vs expenses)
  const income = m.income || 0;
  const cf = income - total;

  // 4) Cumulative spend (line) — simple daily bins
  const days = 30;
  const bins = new Array(days).fill(0);
  m.expenses.forEach(e => {
    const d = new Date(e.ts || Date.now());
    const idx = Math.min(days-1, d.getDate()-1);
    bins[idx] += e.amount;
  });
  for (let i=1; i<days; i++) bins[i] += bins[i-1];
  const maxY = Math.max(1, ...bins);

  return (
    <div className="charts">
      {/* 1) Budget vs Actual */}
      <div className="chart card">
        <h3>Budget vs Actual</h3>
        <div className="bar">
          <div className="bar-fill" style={{width: `${progress(budgetPct)}%`}} />
        </div>
        <div className="legend">
          <span>Budget: ${m.budget.toFixed(2)}</span>
          <span>Actual: ${total.toFixed(2)}</span>
        </div>
      </div>

      {/* 2) Spending by Category (pie) */}
      <div className="chart card">
        <h3>Spending by Category</h3>
        <svg viewBox="0 0 42 42" className="pie">
          {byCat.map(([cat, val], i) => {
            const frac = val / pieTotal;
            const dash = frac * 100;
            const gap = 0.5;
            const circle = (
              <circle
                key={cat}
                r="15.9"
                cx="21"
                cy="21"
                strokeWidth="8"
                strokeDasharray={`${dash} ${100 - dash}`}
                strokeDashoffset={-acc}
                className={`s${(i%8)+1}`}
                fill="transparent"
              />
            );
            acc += dash + gap;
            return circle;
          })}
        </svg>
        <ul className="legend-col">
          {byCat.map(([cat, val], i) => (
            <li key={cat}><span className={`swatch s${(i%8)+1}`} /> {cat}: ${val.toFixed(2)}</li>
          ))}
        </ul>
      </div>

      {/* 3) Cashflow */}
      <div className="chart card">
        <h3>Cashflow</h3>
        <div className="grid2">
          <div>Income</div><div className="r">${income.toFixed(2)}</div>
          <div>Expenses</div><div className="r">${total.toFixed(2)}</div>
          <div className={cf < 0 ? 'neg' : ''}>Net</div><div className={`r ${cf<0?'neg':''}`}>${cf.toFixed(2)}</div>
        </div>
      </div>

      {/* 4) Cumulative Spend (line) */}
      <div className="chart card">
        <h3>Cumulative Spend</h3>
        <svg viewBox="0 0 300 100" className="line">
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            points={bins.map((y, i) => {
              const x = (i/(days-1))*300;
              const yy = 100 - (y/maxY)*100;
              return `${x},${yy}`;
            }).join(' ')}
          />
        </svg>
      </div>
    </div>
  );
}
