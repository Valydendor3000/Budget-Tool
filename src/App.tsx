// FILE: src/App.tsx  (TypeScript React)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { loadBrand, applyBrandVars, currentBrandSlug } from './utils/brand';
import { encryptData, decryptData, deriveKey } from './utils/crypto';
import { idbGet, idbSet } from './utils/idb';
import { emptyData, ensureSchema, makeMonthId, type AppData, type Expense } from './utils/schema';
import Charts from './components/Charts';

const DB_ENC_KEY = (slug: string) => `enc_payload:${slug}`;
const DB_META_KEY = (slug: string) => `meta:${slug}`;

type BootState =
  | { status: 'loading' }
  | { status: 'locked'; hint?: string }
  | { status: 'ready' };

export default function App() {
  const slug = useMemo(() => currentBrandSlug(), []);
  const [boot, setBoot] = useState<BootState>({ status: 'loading' });
  const [data, setData] = useState<AppData | null>(null);
  const [pass, setPass] = useState('');
  const [hint, setHint] = useState('');
  const [brandName, setBrandName] = useState('Budget Tool');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);

  // BRAND: load on mount
  useEffect(() => {
    (async () => {
      const brand = await loadBrand(slug);
      applyBrandVars(brand);
      setBrandName(brand.appName || 'Budget Tool');
      setLogoUrl(brand.logoUrl || null);
      setHint(brand.hint || '');
    })();
  }, [slug]);

  // BOOT: check encrypted blob
  useEffect(() => {
    (async () => {
      const enc = await idbGet(DB_ENC_KEY(slug));
      if (enc) {
        setBoot({ status: 'locked', hint });
      } else {
        const init = ensureSchema(emptyData());
        // create current month
        const m = makeMonthId(new Date());
        if (!init.months[m]) init.months[m] = { id: m, expenses: [], income: 0, budget: 0 };
        setData(init);
        setBoot({ status: 'ready' });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // UNLOCK
  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const enc = await idbGet(DB_ENC_KEY(slug));
    if (!enc) return;
    try {
      const key = await deriveKey(pass, enc.salt);
      const bytes = await decryptData(key, enc);
      const obj = JSON.parse(new TextDecoder().decode(bytes));
      setData(ensureSchema(obj));
      keyRef.current = key;
      setBoot({ status: 'ready' });
    } catch {
      alert('Incorrect passcode or data corrupted.');
    }
  }

  // SAVE (encrypt)
  async function saveAll() {
    if (!data) return;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = keyRef.current || (await deriveKey(pass || '', salt));
    keyRef.current = key;
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const enc = await encryptData(key, bytes, salt);
    await idbSet(DB_ENC_KEY(slug), enc);
    await idbSet(DB_META_KEY(slug), { savedAt: Date.now() });
    alert('Saved securely.');
  }

  // RESET (clear encryption for testing)
  async function clearEncrypted() {
    await idbSet(DB_ENC_KEY(slug), null);
    await idbSet(DB_META_KEY(slug), null);
    setBoot({ status: 'ready' });
  }

  // Mutations
  function addExpense(exp: Omit<Expense, 'id' | 'ts'>) {
    if (!data) return;
    const id = crypto.randomUUID();
    const ts = Date.now();
    const m = makeMonthId(new Date(exp.date || Date.now()));
    const next = structuredClone(data);
    if (!next.months[m]) next.months[m] = { id: m, expenses: [], income: 0, budget: 0 };
    next.months[m].expenses.push({ ...exp, id, ts });
    setData(next);
  }

  function setMonthBudget(monthId: string, budget: number) {
    if (!data) return;
    const next = structuredClone(data);
    if (!next.months[monthId]) next.months[monthId] = { id: monthId, expenses: [], income: 0, budget: 0 };
    next.months[monthId].budget = budget;
    setData(next);
  }

  function setMonthIncome(monthId: string, income: number) {
    if (!data) return;
    const next = structuredClone(data);
    if (!next.months[monthId]) next.months[monthId] = { id: monthId, expenses: [], income: 0, budget: 0 };
    next.months[monthId].income = income;
    setData(next);
  }

  if (boot.status === 'loading') {
    return <div className="screen"><div className="card">Loading…</div></div>;
    console.log('✅ React is rendering');
  }

  if (boot.status === 'locked') {
    return (
      <div className="screen">
        <div className="card">
          <header className="brand">
            {logoUrl ? <img src={logoUrl} alt="" /> : null}
            <h1>{brandName}</h1>
          </header>
          <h2>Unlock</h2>
          {hint ? <p className="hint">Hint: {hint}</p> : null}
          <form onSubmit={handleUnlock}>
            <input
              type="password"
              placeholder="Passcode"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
            <button type="submit">Unlock</button>
            <button type="button" onClick={clearEncrypted} className="linky">Reset (dev)</button>
          </form>
        </div>
      </div>
    );
  }

  // READY
  const monthId = makeMonthId(new Date());
  const month = data!.months[monthId] || { id: monthId, expenses: [], income: 0, budget: 0 };
  const total = month.expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const remaining = (month.budget || 0) - total;

  return (
    <div className="app">
      <header className="appbar">
        <div className="brand-l">
          {logoUrl ? <img src={logoUrl} alt="" /> : <div className="logo-fallback" />}
          <div>
            <h1>{brandName}</h1>
            <div className="subtitle">{slug}</div>
          </div>
        </div>
        <div className="actions">
          <button onClick={saveAll}>Save (Encrypt)</button>
        </div>
      </header>

      <main className="content">
        <section className="panel">
          <h2>{monthId}</h2>
          <div className="grid">
            <label>Budget
              <input type="number" step="0.01" value={month.budget || 0}
                     onChange={e => setMonthBudget(monthId, Number(e.target.value))} />
            </label>
            <label>Income
              <input type="number" step="0.01" value={month.income || 0}
                     onChange={e => setMonthIncome(monthId, Number(e.target.value))} />
            </label>
          </div>

          <form className="addrow" onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget as HTMLFormElement);
            const amount = Number(fd.get('amount') as string);
            const category = (fd.get('category') as string) || 'General';
            const note = (fd.get('note') as string) || '';
            addExpense({ amount, category, note, date: Date.now() });
            (e.currentTarget as HTMLFormElement).reset();
          }}>
            <input name="amount" type="number" step="0.01" placeholder="Amount" required />
            <input name="category" type="text" placeholder="Category" />
            <input name="note" type="text" placeholder="Note (optional)" />
            <button type="submit">Add</button>
          </form>

          <div className="summary">
            <div>Total spent: <strong>${total.toFixed(2)}</strong></div>
            <div>Remaining: <strong className={remaining < 0 ? 'neg' : ''}>${remaining.toFixed(2)}</strong></div>
          </div>

          <ul className="list">
            {month.expenses.slice().reverse().map((e) => (
              <li key={e.id}>
                <div>${e.amount.toFixed(2)}</div>
                <div>{e.category}</div>
                <div className="muted">{e.note}</div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2>Reports</h2>
          <Charts data={data!} monthId={monthId} />
        </section>
      </main>
    </div>
  );
}
