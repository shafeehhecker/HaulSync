import { Fragment, useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import api from '../../api/client';
import { PageHeader, Spinner, EmptyState, Button, SearchInput } from '../../components/common';

const ENTITIES = ['', 'shipment', 'tracking', 'pod', 'rfq', 'invoice', 'vehicle', 'driver', 'user', 'apiKey', 'webhook', 'compliance', 'shipments', 'vehicles', 'drivers', 'invoices'];

export default function AuditLog() {
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [expanded, setExpanded] = useState(null);
  const limit = 50;

  const load = () => {
    setRows(null);
    api.get('/audit', { params: { page, limit, ...(entity && { entity }), ...(action && { action }) } })
      .then((r) => { setRows(r.data.data); setTotal(r.data.total); });
  };
  useEffect(() => { load(); }, [page, entity]);
  useEffect(() => { const t = setTimeout(() => { setPage(1); load(); }, 400); return () => clearTimeout(t); }, [action]);

  const pages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader title="Audit Log" subtitle={`${total} recorded actions — who did what, when and from where`} />
      <div className="flex flex-wrap gap-3">
        <SearchInput value={action} onChange={setAction} placeholder="Filter by action…" />
        <select className="input-field w-44" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          {ENTITIES.map((e) => <option key={e} value={e}>{e || 'All entities'}</option>)}
        </select>
      </div>
      <div className="card overflow-hidden">
        {!rows ? <Spinner /> : rows.length === 0 ? <EmptyState icon={ScrollText} title="No audit entries" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-zinc-800">
                {['Time', 'User', 'Action', 'Entity', 'IP', ''].map((h) => <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 uppercase tracking-wider">{h}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-zinc-800/60">
                {rows.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="hover:bg-zinc-900/40">
                      <td className="px-4 py-2.5 text-xs text-zinc-400 whitespace-nowrap">{new Date(r.createdAt).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-xs text-zinc-200">{r.user?.name}<span className="block text-zinc-600">{r.metadata?.apiKeyName ? `via ${r.metadata.apiKeyName}` : r.user?.role}</span></td>
                      <td className="px-4 py-2.5 font-mono text-xs text-amber-400">{r.action}</td>
                      <td className="px-4 py-2.5 text-xs text-zinc-400">{r.entity}{r.entityId && <span className="block font-mono text-zinc-600 truncate max-w-[180px]">{r.entityId}</span>}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-zinc-500">{r.ipAddress || '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        {r.metadata && Object.keys(r.metadata).length > 0 && (
                          <button className="text-xs text-zinc-500 hover:text-zinc-200" onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
                            {expanded === r.id ? 'Hide' : 'Details'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {expanded === r.id && (
                      <tr><td colSpan={6} className="px-4 pb-3">
                        <pre className="input-field font-mono text-[11px] whitespace-pre-wrap">{JSON.stringify(r.metadata, null, 2)}</pre>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-xs text-zinc-500">Page {page} of {pages}</span>
          <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
