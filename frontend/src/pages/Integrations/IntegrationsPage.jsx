import { useEffect, useState } from 'react';
import {
  KeyRound, Webhook, Plus, Copy, Check, Trash2, Send, RotateCw, History, Power, BookOpen, Satellite,
} from 'lucide-react';
import api from '../../api/client';
import {
  PageHeader, Button, Modal, FormField, Spinner, EmptyState, StatusBadge, Tabs, Alert, apiError,
} from '../../components/common';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000') + '/api/v1';

function fmt(d) { return d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'; }

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="p-1.5 rounded text-zinc-400 hover:text-amber-400 hover:bg-zinc-800"
      onClick={() => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
      title="Copy">
      {done ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
    </button>
  );
}

function SecretReveal({ label, value, note }) {
  return (
    <div className="space-y-2">
      <Alert type="warning">{note}</Alert>
      <p className="text-xs text-zinc-500 uppercase tracking-wider">{label}</p>
      <div className="flex items-center gap-2 input-field font-mono text-xs break-all">
        <span className="flex-1">{value}</span><CopyButton text={value} />
      </div>
    </div>
  );
}

// ── API keys ──────────────────────────────────────────────────────────────────
function ApiKeysTab({ catalog, companies }) {
  const [keys, setKeys] = useState(null);
  const [modal, setModal] = useState(false);
  const [created, setCreated] = useState(null);
  const [form, setForm] = useState({ name: '', scopes: [], companyId: '', expiresAt: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.get('/integrations/api-keys').then((r) => setKeys(r.data));
  useEffect(() => { load(); }, []);

  const toggleScope = (s) => setForm((f) => ({ ...f, scopes: f.scopes.includes(s) ? f.scopes.filter((x) => x !== s) : [...f.scopes, s] }));

  const create = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/integrations/api-keys', form);
      setCreated(data);
      setForm({ name: '', scopes: [], companyId: '', expiresAt: '' });
      load();
    } catch (err) { setError(apiError(err)); } finally { setBusy(false); }
  };

  const revoke = async (k) => {
    if (!window.confirm(`Revoke "${k.name}"? Integrations using it will stop working immediately.`)) return;
    await api.delete(`/integrations/api-keys/${k.id}`);
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-zinc-400">Keys let ERP, WMS and GPS/telematics systems call the HaulSync API. Send as <code className="font-mono text-amber-400">X-API-Key</code>.</p>
        <Button onClick={() => { setCreated(null); setModal(true); }}><Plus size={16} /> New API Key</Button>
      </div>
      <div className="card overflow-hidden">
        {!keys ? <Spinner /> : keys.length === 0 ? (
          <EmptyState icon={KeyRound} title="No API keys yet" description="Create a key to connect an external system." />
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-zinc-800">
              {['Name', 'Key', 'Scopes', 'Last used', 'Expires', 'Status', ''].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 uppercase tracking-wider">{h}</th>))}
            </tr></thead>
            <tbody className="divide-y divide-zinc-800/60">
              {keys.map((k) => (
                <tr key={k.id} className={k.revokedAt ? 'opacity-50' : ''}>
                  <td className="px-4 py-3 text-zinc-200">{k.name}<p className="text-xs text-zinc-600">by {k.createdBy?.name}</p></td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-400">hs_live_{k.prefix}_••••</td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{k.scopes.map((s) => <span key={s} className="badge-zinc px-1.5 py-0.5 rounded text-[11px] font-mono">{s}</span>)}</div></td>
                  <td className="px-4 py-3 text-xs text-zinc-400">{fmt(k.lastUsedAt)}</td>
                  <td className="px-4 py-3 text-xs text-zinc-400">{k.expiresAt ? fmt(k.expiresAt) : 'Never'}</td>
                  <td className="px-4 py-3">{k.revokedAt ? <span className="badge-red px-2 py-0.5 rounded text-xs">REVOKED</span> : <span className="badge-green px-2 py-0.5 rounded text-xs">ACTIVE</span>}</td>
                  <td className="px-4 py-3 text-right">{!k.revokedAt && <Button size="sm" variant="danger" onClick={() => revoke(k)}><Trash2 size={13} /> Revoke</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={modal} onClose={() => setModal(false)} title={created ? 'API key created' : 'New API key'} width="max-w-xl">
        {created ? (
          <div className="space-y-4">
            <SecretReveal label="API key" value={created.key} note="Copy this key now — it will not be shown again. Store it in your integration's secret manager." />
            <div className="text-xs text-zinc-500 space-y-1">
              <p>Example:</p>
              <pre className="input-field font-mono text-[11px] whitespace-pre-wrap">{`curl -H "X-API-Key: ${created.key.slice(0, 18)}…" \\\n  ${API_BASE}/shipments?limit=5`}</pre>
            </div>
            <div className="flex justify-end"><Button onClick={() => setModal(false)}>Done</Button></div>
          </div>
        ) : (
          <form onSubmit={create} className="space-y-4">
            <Alert>{error}</Alert>
            <FormField label="Name" required><input className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="SAP ERP production" required /></FormField>
            <FormField label="Scopes" required>
              <div className="space-y-1.5">
                {catalog?.scopes.map(({ scope, description }) => (
                  <label key={scope} className="flex items-start gap-2 text-sm cursor-pointer">
                    <input type="checkbox" className="mt-1 accent-amber-500" checked={form.scopes.includes(scope)} onChange={() => toggleScope(scope)} />
                    <span><span className="font-mono text-amber-400 text-xs">{scope}</span> <span className="text-zinc-500 text-xs">— {description}</span></span>
                  </label>
                ))}
              </div>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Restrict to company">
                <select className="input-field" value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })}>
                  <option value="">Any (no restriction)</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
              <FormField label="Expires"><input type="date" className="input-field" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></FormField>
            </div>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
              <Button type="submit" disabled={busy || !form.scopes.length}>{busy ? 'Creating…' : 'Create key'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ── Webhooks ──────────────────────────────────────────────────────────────────
const EMPTY_WEBHOOK = { name: '', url: '', events: [], format: 'JSON' };

function WebhooksTab({ catalog }) {
  const [list, setList] = useState(null);
  const [modal, setModal] = useState(null); // 'create' | {secret}
  const [form, setForm] = useState(EMPTY_WEBHOOK);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [logFor, setLogFor] = useState(null);
  const [deliveries, setDeliveries] = useState(null);
  const [testResult, setTestResult] = useState({});

  const load = () => api.get('/integrations/webhooks').then((r) => setList(r.data));
  useEffect(() => { load(); }, []);

  const toggleEvent = (ev) => setForm((f) => ({ ...f, events: f.events.includes(ev) ? f.events.filter((x) => x !== ev) : [...f.events, ev] }));

  const create = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/integrations/webhooks', form);
      setModal({ secret: data.secret, name: data.name });
      setForm(EMPTY_WEBHOOK);
      load();
    } catch (err) { setError(apiError(err)); } finally { setBusy(false); }
  };

  const test = async (w) => {
    setTestResult((t) => ({ ...t, [w.id]: 'sending' }));
    try {
      const { data } = await api.post(`/integrations/webhooks/${w.id}/test`);
      setTestResult((t) => ({ ...t, [w.id]: data.status === 'SUCCESS' ? `✓ ${data.responseCode}` : `✗ ${data.error || data.responseCode}` }));
    } catch (err) { setTestResult((t) => ({ ...t, [w.id]: `✗ ${apiError(err)}` })); }
    load();
  };

  const toggleActive = async (w) => { await api.put(`/integrations/webhooks/${w.id}`, { isActive: !w.isActive }); load(); };
  const remove = async (w) => { if (window.confirm(`Delete webhook "${w.name}"?`)) { await api.delete(`/integrations/webhooks/${w.id}`); load(); } };
  const rotate = async (w) => {
    if (!window.confirm('Rotate signing secret? The receiver must be updated with the new secret.')) return;
    const { data } = await api.post(`/integrations/webhooks/${w.id}/rotate-secret`);
    setModal({ secret: data.secret, name: data.name });
  };
  const reveal = async (w) => {
    const { data } = await api.get(`/integrations/webhooks/${w.id}/secret`);
    setModal({ secret: data.secret, name: w.name });
  };
  const openLog = async (w) => {
    setLogFor(w); setDeliveries(null);
    const { data } = await api.get(`/integrations/webhooks/${w.id}/deliveries`, { params: { limit: 100 } });
    setDeliveries(data);
  };
  const redeliver = async (d) => {
    await api.post(`/integrations/webhooks/deliveries/${d.id}/redeliver`);
    openLog(logFor);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-zinc-400">Push HaulSync events to your systems, Slack or Microsoft Teams. Deliveries are signed and retried with backoff.</p>
        <Button onClick={() => { setError(''); setModal('create'); }}><Plus size={16} /> New Webhook</Button>
      </div>

      <div className="grid gap-3">
        {!list ? <Spinner /> : list.length === 0 ? (
          <div className="card"><EmptyState icon={Webhook} title="No webhooks yet" description="Subscribe an endpoint to shipment, RFQ, invoice and compliance events." /></div>
        ) : list.map((w) => (
          <div key={w.id} className={`card p-4 ${w.isActive ? '' : 'opacity-60'}`}>
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium text-zinc-100">{w.name}</p>
                  <span className="badge-zinc px-1.5 py-0.5 rounded text-[11px] font-mono">{w.format}</span>
                  {w.isActive ? <span className="badge-green px-1.5 py-0.5 rounded text-[11px]">ACTIVE</span> : <span className="badge-red px-1.5 py-0.5 rounded text-[11px]">DISABLED</span>}
                  {w.failureCount > 0 && <span className="text-[11px] text-amber-400">{w.failureCount} consecutive failures</span>}
                </div>
                <p className="font-mono text-xs text-zinc-500 mt-1 break-all">{w.url}</p>
                <div className="flex flex-wrap gap-1 mt-2">{w.events.map((e) => <span key={e} className="badge-blue px-1.5 py-0.5 rounded text-[11px] font-mono">{e}</span>)}</div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {testResult[w.id] && <span className={`text-xs font-mono ${String(testResult[w.id]).startsWith('✓') ? 'text-green-400' : 'text-amber-400'}`}>{testResult[w.id]}</span>}
                <Button size="sm" variant="secondary" onClick={() => test(w)} disabled={testResult[w.id] === 'sending'}><Send size={13} /> Test</Button>
                <Button size="sm" variant="ghost" onClick={() => openLog(w)}><History size={13} /> Log</Button>
                <Button size="sm" variant="ghost" onClick={() => reveal(w)} title="Show signing secret"><KeyRound size={13} /></Button>
                <Button size="sm" variant="ghost" onClick={() => rotate(w)} title="Rotate secret"><RotateCw size={13} /></Button>
                <Button size="sm" variant="ghost" onClick={() => toggleActive(w)} title={w.isActive ? 'Disable' : 'Enable'}><Power size={13} /></Button>
                <Button size="sm" variant="danger" onClick={() => remove(w)}><Trash2 size={13} /></Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <Modal open={modal === 'create'} onClose={() => setModal(null)} title="New webhook" width="max-w-2xl">
        <form onSubmit={create} className="space-y-4">
          <Alert>{error}</Alert>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Name" required><input className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ops Slack channel" required /></FormField>
            <FormField label="Format">
              <select className="input-field" value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>
                <option value="JSON">JSON (signed event envelope)</option>
                <option value="SLACK">Slack incoming webhook</option>
                <option value="TEAMS">Microsoft Teams incoming webhook</option>
              </select>
            </FormField>
          </div>
          <FormField label="Endpoint URL" required><input className="input-field font-mono text-xs" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://erp.example.com/hooks/haulsync" required /></FormField>
          <FormField label="Events" required>
            <label className="flex items-center gap-2 text-sm mb-2 cursor-pointer">
              <input type="checkbox" className="accent-amber-500" checked={form.events.includes('*')} onChange={() => setForm((f) => ({ ...f, events: f.events.includes('*') ? [] : ['*'] }))} />
              <span className="text-zinc-300">All events <span className="font-mono text-xs text-zinc-500">*</span></span>
            </label>
            {!form.events.includes('*') && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-1">
                {catalog?.events.map(({ type, description }) => (
                  <label key={type} className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" className="mt-1 accent-amber-500" checked={form.events.includes(type)} onChange={() => toggleEvent(type)} />
                    <span><span className="font-mono text-amber-400 text-xs">{type}</span><span className="block text-zinc-500 text-[11px]">{description}</span></span>
                  </label>
                ))}
              </div>
            )}
          </FormField>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.events.length}>{busy ? 'Saving…' : 'Create webhook'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!modal?.secret} onClose={() => setModal(null)} title={`Signing secret · ${modal?.name || ''}`} width="max-w-xl">
        <div className="space-y-4">
          <SecretReveal label="Secret" value={modal?.secret || ''} note="Use this secret to verify the X-HaulSync-Signature header on every request. See docs/INTEGRATIONS.md for verification code." />
          <div className="flex justify-end"><Button onClick={() => setModal(null)}>Done</Button></div>
        </div>
      </Modal>

      <Modal open={!!logFor} onClose={() => setLogFor(null)} title={`Delivery log · ${logFor?.name || ''}`} width="max-w-4xl">
        {!deliveries ? <Spinner /> : deliveries.length === 0 ? <p className="text-sm text-zinc-500 py-8 text-center">No deliveries yet</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-zinc-800">{['Time', 'Event', 'Status', 'Attempts', 'Response', 'Next retry', ''].map((h) => <th key={h} className="px-3 py-2 text-left text-zinc-500 uppercase tracking-wider">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-zinc-800/60">
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2 text-zinc-400 whitespace-nowrap">{fmt(d.createdAt)}</td>
                    <td className="px-3 py-2 font-mono text-amber-400">{d.eventType}</td>
                    <td className="px-3 py-2"><StatusBadge status={d.status} /></td>
                    <td className="px-3 py-2 font-mono text-zinc-300">{d.attempts}</td>
                    <td className="px-3 py-2 text-zinc-400 max-w-[220px] truncate" title={d.error || d.responseBody || ''}>{d.responseCode ?? '—'} {d.error && <span className="text-red-400">{d.error}</span>}</td>
                    <td className="px-3 py-2 text-zinc-500 whitespace-nowrap">{d.status === 'FAILED' ? fmt(d.nextAttemptAt) : '—'}</td>
                    <td className="px-3 py-2 text-right">{d.status !== 'SUCCESS' && <Button size="sm" variant="ghost" onClick={() => redeliver(d)}><RotateCw size={12} /> Retry</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ── Developer guide ───────────────────────────────────────────────────────────
function GuideTab() {
  const snippet = (s) => <pre className="input-field font-mono text-[11px] whitespace-pre-wrap overflow-x-auto">{s}</pre>;
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="card p-5 space-y-3">
        <h3 className="font-display font-semibold text-zinc-100 flex items-center gap-2"><Satellite size={16} className="text-amber-400" /> GPS / telematics pings</h3>
        <p className="text-sm text-zinc-400">Point your GPS vendor or driver app at this endpoint with a key that has <code className="font-mono text-amber-400">telematics:write</code>. Vehicles are matched by registration number or GPS device ID. Arrival is auto-detected near the destination.</p>
        {snippet(`POST ${API_BASE}/integrations/telematics/ping
X-API-Key: hs_live_…
Content-Type: application/json

{ "registrationNo": "KA01AB1234",
  "latitude": 19.0760, "longitude": 72.8777,
  "speedKmph": 42, "recordedAt": "2026-11-28T10:15:00Z" }`)}
        <p className="text-xs text-zinc-500">Batch up to 500 pings with <code className="font-mono">{'{ "pings": [ … ] }'}</code>.</p>
      </div>
      <div className="card p-5 space-y-3">
        <h3 className="font-display font-semibold text-zinc-100 flex items-center gap-2"><Webhook size={16} className="text-amber-400" /> Verifying webhooks</h3>
        <p className="text-sm text-zinc-400">Every JSON delivery carries <code className="font-mono text-amber-400">X-HaulSync-Signature: t=…,v1=…</code>. Compute HMAC-SHA256 of <code className="font-mono">{'`${t}.${rawBody}`'}</code> with your secret and compare.</p>
        {snippet(`const [t, v1] = header.split(',').map(p => p.split('=')[1]);
const expected = crypto.createHmac('sha256', SECRET)
  .update(\`\${t}.\${rawBody}\`).digest('hex');
const ok = crypto.timingSafeEqual(Buffer.from(v1), Buffer.from(expected))
  && Math.abs(Date.now()/1000 - t) < 300;`)}
      </div>
      <div className="card p-5 space-y-3 lg:col-span-2">
        <h3 className="font-display font-semibold text-zinc-100 flex items-center gap-2"><BookOpen size={16} className="text-amber-400" /> Reference</h3>
        <p className="text-sm text-zinc-400">
          OpenAPI 3.1 spec: <a className="text-amber-400 hover:underline font-mono" href={`${API_BASE.replace('/api/v1', '')}/api/openapi.json`} target="_blank" rel="noreferrer">/api/openapi.json</a>
          {' '}· Create shipments idempotently by sending your own <code className="font-mono text-amber-400">externalRef</code>.
          {' '}· Full guide in <code className="font-mono">docs/INTEGRATIONS.md</code>.
        </p>
      </div>
    </div>
  );
}

export default function IntegrationsPage() {
  const [tab, setTab] = useState('webhooks');
  const [catalog, setCatalog] = useState(null);
  const [companies, setCompanies] = useState([]);

  useEffect(() => {
    api.get('/integrations/catalog').then((r) => setCatalog(r.data));
    api.get('/companies', { params: { limit: 200 } }).then((r) => setCompanies(r.data.data || []));
  }, []);

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader title="Integrations" subtitle="Connect ERP, WMS, GPS/telematics, Slack and Teams" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'webhooks', label: 'Webhooks', icon: Webhook },
        { id: 'keys', label: 'API Keys', icon: KeyRound },
        { id: 'guide', label: 'Developer Guide', icon: BookOpen },
      ]} />
      {tab === 'webhooks' && <WebhooksTab catalog={catalog} />}
      {tab === 'keys' && <ApiKeysTab catalog={catalog} companies={companies} />}
      {tab === 'guide' && <GuideTab />}
    </div>
  );
}
