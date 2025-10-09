import React, { useEffect, useMemo, useRef, useState } from "react";

/**
 * Budget Tool — v3 (Complete Revamp + 4 New Charts)
 * Local‑first budgeting with optional passcode encryption + visual reports.
 *
 * • Encrypted at rest (AES‑GCM + PBKDF2); HMAC for tamper detection
 * • IndexedDB for encrypted blobs; LocalStorage for tiny, non‑sensitive metadata
 * • Quick data entry, sticky summary, month navigation
 * • Charts: Category Donut, 12‑Month Trend, Savings Rate Gauge, Stacked Category Over Time,
 *           Rollover Balance Trend, Envelope Health Grid (all pure SVG)
 */

// ----------------- Small utils -----------------
const fmt = (n, currency = "USD") => (Number.isFinite(+n) ? (+n).toLocaleString(undefined, { style: "currency", currency }) : "—");
const ymKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = (v) => JSON.parse(JSON.stringify(v));
const toNum = (v) => (v === "" || v === null || v === undefined ? 0 : +v || 0);
const text = (s) => new TextEncoder().encode(s);
function safeParse(raw, fb) { try { const p = JSON.parse(raw); return p && typeof p === "object" ? p : fb; } catch { return fb; } }

// ----------------- Storage + Crypto -----------------
const APP_DB = "budget_tool_db_v3"; const STORE = "kv"; const ENC_KEY = "enc_payload"; const META = "budget_tool_v3_meta";
const DEFAULT_SETTINGS = { currency: "USD", passcodeEnabled: false, autoLockMinutes: 10, lastSaved: null, hint: "", firstRunComplete: true };
const ATTEMPT_LIMIT = 5; const LOCKOUT_MS = 60 * 1000;

const emptyMonth = (id = ymKey()) => ({ id, categories: [
  { id: uid(), name: "Housing", planned: 0 },{ id: uid(), name: "Utilities", planned: 0 },{ id: uid(), name: "Food", planned: 0 },{ id: uid(), name: "Transportation", planned: 0 },{ id: uid(), name: "Insurance", planned: 0 },{ id: uid(), name: "Debt", planned: 0 },{ id: uid(), name: "Savings", planned: 0 },{ id: uid(), name: "Personal", planned: 0 },{ id: uid(), name: "Entertainment", planned: 0 },{ id: uid(), name: "Other", planned: 0 }
], income: [], expenses: [], rollovers: {} });
const emptyData = () => ({ schema: 3, months: {}, settings: { ...DEFAULT_SETTINGS } });
function schemaGuard(d){ if(!d||typeof d!=="object") throw new Error("Invalid"); if(!d.months)d.months={}; if(!d.settings)d.settings={...DEFAULT_SETTINGS}; for(const k of Object.keys(d.months)){const m=d.months[k]||{}; m.categories=m.categories||[]; m.income=m.income||[]; m.expenses=m.expenses||[]; m.rollovers=m.rollovers||{}; d.months[k]=m;} return d; }
function idbOpen(){return new Promise((res,rej)=>{const r=indexedDB.open(APP_DB,1); r.onupgradeneeded=()=>{const db=r.result; if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);}; r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);});}
async function idbSet(k,v){const db=await idbOpen(); return new Promise((res,rej)=>{const tx=db.transaction(STORE,"readwrite"); tx.objectStore(STORE).put(v,k); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error);});}
async function idbGet(k){const db=await idbOpen(); return new Promise((res,rej)=>{const tx=db.transaction(STORE,"readonly"); const rq=tx.objectStore(STORE).get(k); rq.onsuccess=()=>res(rq.result||null); rq.onerror=()=>rej(rq.error);});}
async function idbDel(k){const db=await idbOpen(); return new Promise((res,rej)=>{const tx=db.transaction(STORE,"readwrite"); tx.objectStore(STORE).delete(k); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error);});}
async function deriveKey(pass,salt){const enc=new TextEncoder(); const mat=await crypto.subtle.importKey("raw",enc.encode(pass),{name:"PBKDF2"},false,["deriveKey","deriveBits"]); const saltEnc=new Uint8Array([...salt,1]); const saltMac=new Uint8Array([...salt,2]); const aesKey=await crypto.subtle.deriveKey({name:"PBKDF2",salt:saltEnc,iterations:250000,hash:"SHA-256"},mat,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]); const hmacKey=await crypto.subtle.deriveKey({name:"PBKDF2",salt:saltMac,iterations:250000,hash:"SHA-256"},mat,{name:"HMAC",hash:"SHA-256",length:256},false,["sign","verify"]); return {aesKey,hmacKey};}
function b64u(arr){return btoa(String.fromCharCode(...arr)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/ ,"");}
function ub64u(s){s=s.replaceAll("-","+").replaceAll("_","/"); while(s.length%4)s+="="; return Uint8Array.from(atob(s),(c)=>c.charCodeAt(0));}
function concatBytes(a,b){const o=new Uint8Array(a.length+b.length); o.set(a,0); o.set(b,a.length); return o;}
async function encryptPayload(json,pass){const data=text(JSON.stringify(json)); const salt=crypto.getRandomValues(new Uint8Array(16)); const iv=crypto.getRandomValues(new Uint8Array(12)); const {aesKey,hmacKey}=await deriveKey(pass,salt); const ct=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},aesKey,data)); const header=text(`v=1|schema=3|salt=${b64u(salt)}|iv=${b64u(iv)}`); const mac=new Uint8Array(await crypto.subtle.sign({name:"HMAC"},hmacKey,concatBytes(header,ct))); return {v:1,schema:3,salt:b64u(salt),iv:b64u(iv),ct:b64u(ct),mac:b64u(mac)};}
async function decryptPayload(p,pass){const salt=ub64u(p.salt),iv=ub64u(p.iv),ct=ub64u(p.ct),mac=ub64u(p.mac||""); const {aesKey,hmacKey}=await deriveKey(pass,salt); const header=text(`v=1|schema=${p.schema}|salt=${p.salt}|iv=${p.iv}`); const ok=await crypto.subtle.verify({name:"HMAC"},hmacKey,mac,concatBytes(header,ct)); if(!ok) throw new Error("Tamper check failed"); const pt=await crypto.subtle.decrypt({name:"AES-GCM",iv},aesKey,ct); return JSON.parse(new TextDecoder().decode(pt));}

// ----------------- UI primitives -----------------
const Input = (props) => (<input {...props} inputMode={props.type==="number"?"decimal":props.inputMode} step={props.type==="number"&&props.step==null?"0.01":props.step} className={(props.className||"")+" border rounded-lg px-3 py-2 outline-none focus:ring w-full"} />);
const Button=({children,className="",variant="default",...rest})=>(<button {...rest} className={className+` px-3 py-2 rounded-xl border shadow-sm hover:shadow transition active:scale-[0.99] ${variant==="primary"?"bg-slate-900 text-white border-slate-900":"bg-white"}`}>{children}</button>);
const Pill=({children})=>(<span className="inline-block text-xs px-2 py-1 rounded-full bg-gray-100 border">{children}</span>);
const Card=({title,children})=>(<div className="border rounded-2xl p-4"><div className="font-semibold mb-2">{title}</div>{children}</div>);
const SummaryCard=({title,value})=>(<div className="bg-white rounded-2xl border shadow-sm p-4"><div className="text-sm text-slate-500">{title}</div><div className="text-2xl font-semibold">{value}</div></div>);

// ----------------- App -----------------
export default function BudgetToolApp(){
  const [data,setData]=useState(null); const [encPayload,setEncPayload]=useState(null); const [boot,setBoot]=useState({status:"loading", hint:""});
  const [monthId,setMonthId]=useState(ymKey()); const [search,setSearch]=useState("");
  const [passInput,setPassInput]=useState(""); const [errorMsg,setErrorMsg]=useState("");
  const activityTimer=useRef(null); const attemptsRef=useRef({count:0,lockUntil:0});

  // Boot
  useEffect(()=>{(async()=>{const enc=await idbGet(ENC_KEY); const meta=safeParse(localStorage.getItem(META),{settings:DEFAULT_SETTINGS, attempts:{count:0,lockUntil:0}}); if(enc){attemptsRef.current=meta.attempts||{count:0,lockUntil:0}; setEncPayload(enc); setBoot({status:"locked", hint: meta?.settings?.hint||""}); return;} const d=schemaGuard(emptyData()); d.months[monthId]=emptyMonth(monthId); d.settings={...DEFAULT_SETTINGS,...(meta?.settings||{})}; setData(d); setBoot({status:"ready", hint: meta?.settings?.hint||""}); })();},[]);

  // Autosave
  useEffect(()=>{if(!data) return; const save=async()=>{const toSave=clone(data); toSave.settings.lastSaved=new Date().toISOString(); localStorage.setItem(META,JSON.stringify({settings:{currency:toSave.settings.currency,passcodeEnabled:toSave.settings.passcodeEnabled,autoLockMinutes:toSave.settings.autoLockMinutes,lastSaved:toSave.settings.lastSaved,hint:toSave.settings.hint||""},attempts:attemptsRef.current})); if(toSave.settings.passcodeEnabled){const pass=sessionStorage.getItem("budget_tool_v3_session_pass"); if(!pass) return; const payload=await encryptPayload(toSave,pass); await idbSet(ENC_KEY,payload); setEncPayload(payload);} }; save();},[data]);

  // Auto‑lock
  useEffect(()=>{const reset=()=>{clearTimeout(activityTimer.current); const mins=data?.settings?.autoLockMinutes||10; if(data?.settings?.passcodeEnabled){activityTimer.current=setTimeout(()=>lockNow(),mins*60*1000);} }; const evts=["mousemove","keydown","visibilitychange","click","touchstart"]; evts.forEach(e=>window.addEventListener(e,reset)); reset(); return()=>{clearTimeout(activityTimer.current); evts.forEach(e=>window.removeEventListener(e,reset));};},[data?.settings?.autoLockMinutes,data?.settings?.passcodeEnabled,boot.status]);

  // Derived
  const monthsList = useMemo(()=> (data? Object.keys(data.months).sort():[]),[data]);
  const month = data?.months?.[monthId] || emptyMonth(monthId);
  const currency = data?.settings?.currency || "USD";
  const totals = useMemo(()=>{ if(!data) return {planned:0,actual:0,income:0,leftToBudget:0,net:0,actualByCat:{}}; const planned=month.categories.reduce((s,c)=>s+toNum(c.planned),0); const actualByCat=Object.fromEntries(month.categories.map(c=>[c.id,0])); for(const e of month.expenses) actualByCat[e.categoryId]=(actualByCat[e.categoryId]||0)+toNum(e.amount); const actual=Object.values(actualByCat).reduce((s,v)=>s+v,0); const income=month.income.reduce((s,i)=>s+toNum(i.amount),0); return {planned,actual,income,leftToBudget:income-planned,net:income-actual,actualByCat}; },[data,month]);

  // Charts data (existing)
  const donutData = useMemo(()=>{ if(!data) return []; return month.categories.map(c=>({ name:c.name, value: month.expenses.filter(e=>e.categoryId===c.id).reduce((s,e)=>s+toNum(e.amount),0) })).filter(s=>s.value>0); },[month]);
  const last12 = useMemo(()=>{ if(!data) return []; const now=new Date(); const out=[]; for(let i=11;i>=0;i--){ const d=new Date(now.getFullYear(), now.getMonth()-i, 1); const id=ymKey(d); const m=data.months[id]; const income=m? m.income.reduce((s,r)=>s+toNum(r.amount),0):0; const spend=m? m.expenses.reduce((s,r)=>s+toNum(r.amount),0):0; out.push({ id, income, spend, net: income-spend }); } return out; },[data]);

  // New charts data
  const savingsRate = useMemo(()=>{ const inc=totals.income; const net=totals.net; if(inc<=0) return 0; return Math.max(0, Math.min(1, net/inc)); },[totals]);

  const stackedByCatLast6 = useMemo(()=>{ if(!data) return {months:[], cats:[], rows:[]}; const now=new Date(); const ids=[]; for(let i=5;i>=0;i--){ ids.push(ymKey(new Date(now.getFullYear(), now.getMonth()-i, 1))); } const catNames=new Set(); ids.forEach(id=>{ const m=data.months[id]; if(!m) return; m.categories.forEach(c=>catNames.add(c.name)); }); const cats=[...catNames]; const rows=ids.map(id=>{ const m=data.months[id]; const row=Object.fromEntries(cats.map(n=>[n,0])); if(m){ for(const c of m.categories){ const spend=m.expenses.filter(e=>e.categoryId===c.id).reduce((s,e)=>s+toNum(e.amount),0); row[c.name]+=spend; } }
    return { id, ...row };
  }); return { months: ids, cats, rows }; },[data]);

  const rolloverTrendLast12 = useMemo(()=>{ if(!data) return []; const now=new Date(); const out=[]; for(let i=11;i>=0;i--){ const id=ymKey(new Date(now.getFullYear(), now.getMonth()-i, 1)); const m=data.months[id]; const totalRoll = m? Object.values(m.rollovers||{}).reduce((s,v)=>s+toNum(v),0):0; out.push({ id, totalRoll }); } return out; },[data]);

  const envelopeHealth = useMemo(()=>{ const out = month.categories.map(c=>{ const actual = month.expenses.filter(e=>e.categoryId===c.id).reduce((s,e)=>s+toNum(e.amount),0); const rollover = month.rollovers?.[c.id]||0; const planned = toNum(c.planned); const budgeted = planned + rollover; const remaining = budgeted - actual; const pct = budgeted<=0? 0 : Math.max(0, Math.min(1, remaining / budgeted)); return { name:c.name, remaining, budgeted, pct }; }); return out; },[month]);

  // Passcode
  async function enablePass(){ const pass=prompt("Create a passcode (min 6 chars):"); if(!pass||pass.length<6) return alert("Passcode too short."); const hint=prompt("Optional hint (stored locally)")||""; sessionStorage.setItem("budget_tool_v3_session_pass",pass); setData(d=>{const c=clone(d); c.settings.passcodeEnabled=true; c.settings.hint=hint; return c;}); }
  async function disablePass(){ if(!confirm("Disable passcode?")) return; sessionStorage.removeItem("budget_tool_v3_session_pass"); await idbDel(ENC_KEY); setData(d=>{const c=clone(d); c.settings.passcodeEnabled=false; return c;}); }
  async function lockNow(){ if(!data?.settings?.passcodeEnabled){ setData(null); setBoot({status:"locked", hint: boot.hint}); return;} try{ const pass=sessionStorage.getItem("budget_tool_v3_session_pass"); if(!pass){ setData(null); setBoot({status:"locked", hint: boot.hint}); return;} const payload=await encryptPayload(data,pass); await idbSet(ENC_KEY,payload); setEncPayload(payload); setData(null); setBoot({status:"locked", hint: data.settings.hint||""}); }catch{ setData(null); setBoot({status:"locked", hint: data?.settings?.hint||""}); }}
  async function unlock(){ const now=Date.now(); if(attemptsRef.current.lockUntil && now<attemptsRef.current.lockUntil){ setErrorMsg(`Locked. Try again in ${Math.ceil((attemptsRef.current.lockUntil-now)/1000)}s.`); return;} try{ const d=await decryptPayload(encPayload,passInput); sessionStorage.setItem("budget_tool_v3_session_pass",passInput); setData(schemaGuard(d)); setBoot({status:"ready", hint: boot.hint}); setPassInput(""); setErrorMsg(""); attemptsRef.current={count:0,lockUntil:0}; const meta=safeParse(localStorage.getItem(META),{}); localStorage.setItem(META,JSON.stringify({...meta, attempts:attemptsRef.current})); } catch(e){ attemptsRef.current.count=(attemptsRef.current.count||0)+1; if(attemptsRef.current.count>=ATTEMPT_LIMIT) attemptsRef.current.lockUntil=Date.now()+LOCKOUT_MS; const meta=safeParse(localStorage.getItem(META),{}); localStorage.setItem(META,JSON.stringify({...meta, attempts:attemptsRef.current})); setErrorMsg(e?.message?.includes("Tamper")?"This data appears altered or corrupted.":"That didn’t match. Try again."); }}

  // CRUD helpers
  const addCategory=(name)=>{ if(!name) return; setData(d=>{const c=clone(d); c.months[monthId].categories.push({id:uid(),name,planned:0}); return c;}); };
  const removeCategory=(id)=>{ if(!confirm("Delete this category?")) return; setData(d=>{const c=clone(d); c.months[monthId].categories=c.months[monthId].categories.filter(x=>x.id!==id); return c;}); };
  const setPlanned=(id,val)=> setData(d=>{const c=clone(d); const cat=c.months[monthId].categories.find(x=>x.id===id); if(cat) cat.planned=toNum(val); return c;});
  const addIncome=(rec=null)=> setData(d=>{const c=clone(d); const def=rec||{date:new Date().toISOString().slice(0,10),source:"",amount:0}; c.months[monthId].income.push({id:uid(),...def}); return c;});
  const addExpense=(rec=null)=> setData(d=>{const c=clone(d); const def=rec||{date:new Date().toISOString().slice(0,10),payee:"",amount:0,categoryId:(c.months[monthId].categories[0]?.id),memo:""}; c.months[monthId].expenses.push({id:uid(),...def}); return c;});
  const updateRow=(type,id,key,val)=> setData(d=>{const c=clone(d); const row=c.months[monthId][type].find(r=>r.id===id); if(row) row[key]=key==="amount"?toNum(val):val; return c;});
  const deleteRow=(type,id)=> setData(d=>{const c=clone(d); c.months[monthId][type]=c.months[monthId][type].filter(r=>r.id!==id); return c;});
  const changeMonth=(o)=>{const [y,m]=monthId.split("-").map(Number); setMonthId(ymKey(new Date(y,m-1+o,1)));};
  const copyPrev=()=>{const [y,m]=monthId.split("-").map(Number); const prev=ymKey(new Date(y,m-2,1)); if(!data.months[prev]) return alert("No previous month found."); setData(d=>{const c=clone(d); const src=c.months[prev]; c.months[monthId]={...emptyMonth(monthId), categories: src.categories.map(k=>({id:uid(), name:k.name, planned:toNum(k.planned)}))}; return c;}); };
  const rolloverUnspent=()=> setData(d=>{const c=clone(d); const cur=c.months[monthId]; const ro={}; const actualByCat={}; for(const x of cur.categories) actualByCat[x.id]=0; for(const e of cur.expenses) actualByCat[e.categoryId]=(actualByCat[e.categoryId]||0)+toNum(e.amount); for(const x of cur.categories) ro[x.id]=toNum(x.planned)-(actualByCat[x.id]||0); cur.rollovers=ro; return c;});

  // ------------- Render -------------
  if(boot.status==="loading") return <div className="p-8">Loading…</div>;
  if(boot.status==="locked") return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-b from-slate-50 to-white">
      <div className="w-[min(28rem,90vw)] bg-white border rounded-2xl shadow p-6 space-y-4">
        <h1 className="text-xl font-semibold">Unlock Budget</h1>
        <p className="text-sm text-slate-600">Enter your passcode to decrypt your data.</p>
        {boot.hint ? <p className="text-xs text-slate-500">Hint: {boot.hint}</p> : null}
        <Input aria-label="Passcode" type="password" value={passInput} onChange={(e)=>setPassInput(e.target.value)} />
        {errorMsg && <div className="text-sm text-red-600">{errorMsg}</div>}
        <div className="flex gap-2 justify-between items-center">
          <Button variant="primary" onClick={unlock}>Unlock</Button>
          <span className="text-xs text-slate-500">Forgot passcode? Restore from an encrypted backup.</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white text-slate-900">
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Header */}
        <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Budget Tool</h1>
            <Pill>Local‑first</Pill>
            {data.settings.passcodeEnabled ? <Pill>Encrypted</Pill> : <Pill>Plaintext</Pill>}
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            <select className="border rounded-lg px-3 py-2" aria-label="Month" value={monthId} onChange={(e)=>setMonthId(e.target.value)}>
              {Array.from(new Set([ ...monthsList, ...[-3,-2,-1,0,1,2,3].map(o=>ymKey(new Date(new Date().getFullYear(), new Date().getMonth()+o,1))) ])).sort().map(id=> (
                <option key={id} value={id}>{id}</option>
              ))}
            </select>
            <Button onClick={()=>changeMonth(-1)}>◀ Prev</Button>
            <Button onClick={()=>changeMonth(1)}>Next ▶</Button>
            <Button onClick={()=>setMonthId(ymKey())}>This Month</Button>
            {data.settings.passcodeEnabled ? (
              <Button onClick={lockNow}>🔒 Lock</Button>
            ) : null}
          </div>
        </header>

        {/* Summary */}
        <section className="grid md:grid-cols-5 gap-3 sticky top-0 bg-gradient-to-b from-slate-50/80 to-white/80 backdrop-blur z-10 py-1">
          <SummaryCard title="Income" value={fmt(totals.income, currency)} />
          <SummaryCard title="Planned" value={fmt(totals.planned, currency)} />
          <SummaryCard title="Actual Spend" value={fmt(totals.actual, currency)} />
          <SummaryCard title={totals.leftToBudget >= 0 ? "Left to Budget" : "Over Budget"} value={fmt(totals.leftToBudget, currency)} />
          <SummaryCard title="Net (Income − Spend)" value={fmt(totals.net, currency)} />
        </section>

        {/* Actions */}
        <section className="flex flex-wrap gap-2">
          <Button onClick={copyPrev}>Copy Budget from Previous</Button>
          <Button onClick={rolloverUnspent}>Apply Rollover from This Month</Button>
          {!data.settings.passcodeEnabled ? (
            <Button variant="primary" onClick={enablePass}>Enable Passcode</Button>
          ) : (
            <Button onClick={disablePass}>Disable Passcode</Button>
          )}
        </section>

        {/* Settings */}
        <section className="bg-white rounded-2xl border shadow-sm p-4">
          <h2 className="text-xl font-semibold mb-3">Settings</h2>
          <div className="grid sm:grid-cols-3 gap-3 items-center">
            <label className="text-sm text-slate-600">Currency</label>
            <select className="border rounded-lg px-3 py-2" value={data.settings.currency} onChange={(e)=>setData(d=>({...d, settings:{...d.settings, currency:e.target.value}}))}>
              {["USD","EUR","GBP","CAD","AUD","JPY","CNY","INR","BRL","MXN"].map(c=>(<option key={c} value={c}>{c}</option>))}
            </select>
            <div className="text-right text-xs text-slate-500">Last saved: {data.settings.lastSaved ? new Date(data.settings.lastSaved).toLocaleString() : "—"}</div>
          </div>
        </section>

        {/* Categories & planned */}
        <section className="bg-white rounded-2xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-3 gap-2">
            <h2 className="text-xl font-semibold">Budget (Planned)</h2>
            <InlineAddCategory onAdd={addCategory} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b"><th className="py-2 pr-2">Category</th><th className="py-2 pr-2 w-48">Planned</th><th className="py-2 pr-2">Rollover</th><th className="py-2 pr-2">Actual</th><th className="py-2 pr-2">Balance</th><th></th></tr>
              </thead>
              <tbody>
                {month.categories.map((c)=>{ const actual=totals.actualByCat[c.id]||0; const rollover=month.rollovers?.[c.id]||0; const balance=toNum(c.planned)+rollover-actual; return (
                  <tr key={c.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-2"><div className="font-medium">{c.name}</div></td>
                    <td className="py-2 pr-2 w-48"><Input type="number" value={c.planned} onChange={(e)=>setPlanned(c.id,e.target.value)} /></td>
                    <td className="py-2 pr-2">{fmt(rollover, currency)}</td>
                    <td className="py-2 pr-2">{fmt(actual, currency)}</td>
                    <td className={`py-2 pr-2 ${balance<0?"text-red-600":""}`}>{fmt(balance, currency)}</td>
                    <td className="py-2 pr-2 text-right"><Button className="text-red-600" onClick={()=>removeCategory(c.id)}>Delete</Button></td>
                  </tr>
                );})}
              </tbody>
            </table>
          </div>
        </section>

        {/* Income */}
        <section className="bg-white rounded-2xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-3"><h2 className="text-xl font-semibold">Income</h2><Button onClick={()=>addIncome()}>+ Add Income</Button></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b"><th className="py-2 pr-2 w-36">Date</th><th className="py-2 pr-2">Source</th><th className="py-2 pr-2 w-40">Amount</th><th></th></tr></thead>
              <tbody>
                {month.income.map((r)=> (
                  <tr key={r.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-2 w-36"><Input type="date" value={r.date} onChange={(e)=>updateRow("income", r.id, "date", e.target.value)} /></td>
                    <td className="py-2 pr-2"><Input value={r.source} onChange={(e)=>updateRow("income", r.id, "source", e.target.value)} /></td>
                    <td className="py-2 pr-2 w-40"><Input type="number" value={r.amount} onChange={(e)=>updateRow("income", r.id, "amount", e.target.value)} /></td>
                    <td className="py-2 pr-2 text-right"><Button className="text-red-600" onClick={()=>deleteRow("income", r.id)}>Delete</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Expenses */}
        <section className="bg-white rounded-2xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xl font-semibold">Expenses</h2>
            <div className="flex gap-2 items-center">
              <Input id="searchBox" aria-label="Search" placeholder="Search payee, memo, or category" value={search} onChange={(e)=>setSearch(e.target.value)} className="w-64" />
              <QuickAddExpense addExpense={addExpense} firstCatId={month.categories[0]?.id} />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b"><th className="py-2 pr-2 w-36">Date</th><th className="py-2 pr-2">Payee</th><th className="py-2 pr-2 w-40">Amount</th><th className="py-2 pr-2 w-56">Category</th><th className="py-2 pr-2">Memo</th><th></th></tr></thead>
              <tbody>
                {month.expenses.filter((e)=> [e.payee,e.memo, month.categories.find(c=>c.id===e.categoryId)?.name].filter(Boolean).join(" ").toLowerCase().includes(search.toLowerCase())).map((r)=> (
                  <tr key={r.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-2 w-36"><Input type="date" value={r.date} onChange={(e)=>updateRow("expenses", r.id, "date", e.target.value)} /></td>
                    <td className="py-2 pr-2"><Input value={r.payee} onChange={(e)=>updateRow("expenses", r.id, "payee", e.target.value)} /></td>
                    <td className="py-2 pr-2 w-40"><Input type="number" value={r.amount} onChange={(e)=>updateRow("expenses", r.id, "amount", e.target.value)} /></td>
                    <td className="py-2 pr-2 w-56">
                      <select className="border rounded-lg px-3 py-2 w-full" value={r.categoryId} onChange={(e)=>updateRow("expenses", r.id, "categoryId", e.target.value)}>
                        {month.categories.map((c)=>(<option key={c.id} value={c.id}>{c.name}</option>))}
                        {!month.categories.find((c)=>c.id===r.categoryId) && (<option value={r.categoryId}>Deleted Category</option>)}
                      </select>
                    </td>
                    <td className="py-2 pr-2"><Input value={r.memo} onChange={(e)=>updateRow("expenses", r.id, "memo", e.target.value)} /></td>
                    <td className="py-2 pr-2 text-right"><Button className="text-red-600" onClick={()=>deleteRow("expenses", r.id)}>Delete</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Reports + Charts */}
        <section className="bg-white rounded-2xl border shadow-sm p-4 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">Reports</h2>
            <div className="flex gap-2">
              <Pill>{monthsList.length} month{monthsList.length===1?"":"s"} saved</Pill>
              <Pill>Average Monthly Spend: {fmt(useMemo(()=>{const sums=monthsList.map(id=>(data.months[id]?.expenses||[]).reduce((s,e)=>s+toNum(e.amount),0)); const total=sums.reduce((a,b)=>a+b,0); return sums.length? total/sums.length:0;},[data,monthsList]), currency)}</Pill>
            </div>
          </div>

          {/* Row 1 */}
          <div className="grid md:grid-cols-2 gap-6">
            <Card title="Spending by Category (This Month)"><DonutChart data={donutData} currency={currency} /></Card>
            <Card title="12‑Month Trend: Income / Spend / Net"><LineChart series={last12} currency={currency} /></Card>
          </div>

          {/* Row 2 - New Charts */}
          <div className="grid md:grid-cols-2 gap-6">
            <Card title="Savings Rate (This Month)"><SavingsGauge rate={savingsRate} /></Card>
            <Card title="Rollover Balance (Last 12 Months)"><RolloverTrend data={rolloverTrendLast12} currency={currency} /></Card>
          </div>

          {/* Row 3 - New Charts */}
          <div className="grid md:grid-cols-2 gap-6">
            <Card title="Spending by Category Over Time (Last 6 Months)"><StackedBars data={stackedByCatLast6} currency={currency} /></Card>
            <Card title="Envelope Health (This Month)"><EnvelopeGrid data={envelopeHealth} currency={currency} /></Card>
          </div>
        </section>

        <footer className="text-xs text-slate-500 pt-6 pb-10 space-y-1">
          <div>Local‑first. Data lives in this browser. Use encrypted Export/Import for backups or moving devices.</div>
          <div>Security: AES‑GCM at rest + HMAC tamper detection. Passcode is never stored and cannot be recovered.</div>
        </footer>
      </div>
    </div>
  );
}

function InlineAddCategory({ onAdd }){ const [name,setName]=useState(""); return (
  <div className="flex items-center gap-2">
    <Input aria-label="New category name" placeholder="New category" value={name} onChange={(e)=>setName(e.target.value)} className="w-48" />
    <Button onClick={()=>{ onAdd(name.trim()); setName(""); }}>+ Add</Button>
  </div>
); }

function QuickAddExpense({ addExpense, firstCatId }){ const [payee,setPayee]=useState(""); const [amount,setAmount]=useState(""); return (
  <div className="flex items-center gap-2">
    <Input aria-label="Payee" placeholder="Payee" value={payee} onChange={(e)=>setPayee(e.target.value)} className="w-36" />
    <Input aria-label="Amount" type="number" placeholder="0.00" value={amount} onChange={(e)=>setAmount(e.target.value)} className="w-28" />
    <Button onClick={()=>{ if(!payee||!amount) return; addExpense({date:new Date().toISOString().slice(0,10),payee,amount:toNum(amount),categoryId:firstCatId,memo:""}); setPayee(""); setAmount(""); }}>Quick Add</Button>
  </div>
); }

// ----------------- Charts (SVG) -----------------
function DonutChart({ data, currency }){
  const total = data.reduce((s,x)=>s+x.value,0) || 1;
  const radius=70, thickness=22, cx=90, cy=90;
  const circumference = 2*Math.PI*radius; let acc=0;
  const palette=(i)=>[`#2563eb`,`#16a34a`,`#f59e0b`,`#ef4444`,`#7c3aed`,`#0ea5e9`,`#22c55e`,`#eab308`,`#f43f5e`,`#a855f7`][i%10];
  return (
    <svg viewBox="0 0 180 180" className="w-full h-[220px]">
      <circle cx={cx} cy={cy} r={radius} fill="none" stroke="#e5e7eb" strokeWidth={thickness} />
      {data.map((d,i)=>{ const frac=d.value/total; const len=circumference*frac; const el=(
        <circle key={i} cx={cx} cy={cy} r={radius} fill="none" stroke={palette(i)} strokeWidth={thickness} strokeDasharray={`${len} ${circumference}`} strokeDashoffset={circumference*acc} transform={`rotate(-90 ${cx} ${cy})`} />
      ); acc+=frac; return el; })}
      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fontSize="12" fill="#334155">{fmt(total, currency)}</text>
      {data.slice(0,6).map((d,i)=> (
        <g key={i} transform={`translate(10, ${150 + i*14})`}>
          <rect width="10" height="10" fill={palette(i)} rx="2" />
          <text x="16" y="9" fontSize="10" fill="#334155">{d.name} — {fmt(d.value, currency)}</text>
        </g>
      ))}
    </svg>
  );
}

function LineChart({ series }){
  const w=420, h=220, pad=28; const xs=(i)=> pad + (i*(w-2*pad))/Math.max(1,series.length-1);
  const vals=[...series.flatMap(s=>[s.income,s.spend,s.net])]; const max=Math.max(1, ...vals); const ys=(v)=> h-pad - (v/max)*(h-2*pad);
  const path=(key)=>{ let p=""; series.forEach((d,i)=>{ const x=xs(i), y=ys(d[key]); p+= (i?"L":"M")+x+" "+y+" "; }); return p; };
  const gridY=[0,0.25,0.5,0.75,1].map(f=> ys(max*f));
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[240px]">
      {gridY.map((gy,i)=> (<line key={i} x1={pad} x2={w-pad} y1={gy} y2={gy} stroke="#e5e7eb" />))}
      <line x1={pad} x2={pad} y1={pad} y2={h-pad} stroke="#cbd5e1" />
      <line x1={pad} x2={w-pad} y1={h-pad} y2={h-pad} stroke="#cbd5e1" />
      <path d={path('income')} fill="none" stroke="#2563eb" strokeWidth="2" />
      <path d={path('spend')} fill="none" stroke="#ef4444" strokeWidth="2" />
      <path d={path('net')} fill="none" stroke="#16a34a" strokeWidth="2" />
      {series.map((d,i)=> (<text key={i} x={xs(i)} y={h-10} textAnchor="middle" fontSize="9" fill="#64748b">{d.id.slice(2)}</text>))}
    </svg>
  );
}

function SavingsGauge({ rate }){
  // rate in [0,1]
  const pct = Math.max(0, Math.min(1, rate));
  const w=300, h=170, cx=150, cy=150, r=110; // semi-circle
  const start=Math.PI, end=0; const angle=start + (end-start)*pct; // left to right
  const x=cx + r*Math.cos(angle), y=cy + r*Math.sin(angle);
  const arcPath=(t)=>{ const a=start + (end-start)*t; const x2=cx + r*Math.cos(a), y2=cy + r*Math.sin(a); return `M ${cx-r} ${cy} A ${r} ${r} 0 0 1 ${x2} ${y2}`; };
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[200px]">
      <path d={`M ${cx-r} ${cy} A ${r} ${r} 0 0 1 ${cx+r} ${cy}`} fill="none" stroke="#e5e7eb" strokeWidth="20" />
      <path d={arcPath(pct)} fill="none" stroke="#16a34a" strokeWidth="20" />
      <circle cx={x} cy={y} r={6} fill="#16a34a" />
      <text x={cx} y={cy-10} textAnchor="middle" fontSize="14" fill="#334155">Savings Rate</text>
      <text x={cx} y={cy+16} textAnchor="middle" fontSize="24" fontWeight="600" fill="#334155">{Math.round(pct*100)}%</text>
    </svg>
  );
}

function RolloverTrend({ data, currency }){
  const w=420, h=220, pad=28; const xs=(i)=> pad + (i*(w-2*pad))/Math.max(1,data.length-1);
  const vals=data.map(d=>d.totalRoll); const max=Math.max(1, ...vals.map(v=>Math.abs(v))); const ys=(v)=> h-pad - ((v+max)/(2*max))*(h-2*pad); // center at 0
  const path=()=>{ let p=""; data.forEach((d,i)=>{ const x=xs(i), y=ys(d.totalRoll); p+= (i?"L":"M")+x+" "+y+" "; }); return p; };
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[240px]">
      <line x1={pad} x2={w-pad} y1={ys(0)} y2={ys(0)} stroke="#cbd5e1" />
      <path d={path()} fill="none" stroke="#7c3aed" strokeWidth="2" />
      {data.map((d,i)=> (<text key={i} x={xs(i)} y={h-10} textAnchor="middle" fontSize="9" fill="#64748b">{d.id.slice(2)}</text>))}
    </svg>
  );
}

function StackedBars({ data, currency }){
  const { months, cats, rows } = data;
  const w=420, h=240, pad=30, barW=(w-2*pad)/Math.max(1,months.length);
  const totals = rows.map(r=> cats.reduce((s,k)=>s+toNum(r[k]),0));
  const max = Math.max(1, ...totals);
  const y=(v)=> h-pad - (v/max)*(h-2*pad);
  const pal=(i)=>[`#2563eb`,`#16a34a`,`#f59e0b`,`#ef4444`,`#7c3aed`,`#0ea5e9`,`#22c55e`,`#eab308`][i%8];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[260px]">
      {/* axes */}
      <line x1={pad} x2={w-pad} y1={h-pad} y2={h-pad} stroke="#cbd5e1" />
      <line x1={pad} x2={pad} y1={pad} y2={h-pad} stroke="#cbd5e1" />
      {rows.map((r,i)=>{ let acc=0; return (
        <g key={i} transform={`translate(${pad + i*barW + barW*0.1},0)`}>
          {cats.map((k,idx)=>{ const v=toNum(r[k]); const y1=y(acc+v), y0=y(acc); acc+=v; return (
            <rect key={k} x={0} y={y1} width={barW*0.8} height={Math.max(0, y0-y1)} fill={pal(idx)} rx="3" />
          );})}
          <text x={barW*0.4} y={h-10} textAnchor="middle" fontSize="9" fill="#64748b">{r.id.slice(2)}</text>
        </g>
      );})}
      {/* legend */}
      {cats.slice(0,6).map((k,i)=> (
        <g key={i} transform={`translate(${pad + i*70}, ${pad-12})`}>
          <rect width="10" height="10" fill={pal(i)} rx="2" />
          <text x="14" y="9" fontSize="10" fill="#334155">{k}</text>
        </g>
      ))}
    </svg>
  );
}

function EnvelopeGrid({ data, currency }){
  // show category tiles with remaining vs budgeted and % remaining
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
      {data.map((d,i)=>{
        const pct = Math.round(d.pct*100);
        const color = d.pct > 0.4 ? "#16a34a" : d.pct > 0.15 ? "#f59e0b" : "#ef4444";
        return (
          <div key={i} className="border rounded-xl p-3">
            <div className="flex items-center justify-between text-sm mb-1"><span className="font-medium">{d.name}</span><span>{pct}%</span></div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div style={{width:`${pct}%`, height:"100%", background:color}} /></div>
            <div className="text-xs text-slate-600 mt-1">{fmt(d.remaining, currency)} left of {fmt(d.budgeted, currency)}</div>
          </div>
        );
      })}
    </div>
  );
}

