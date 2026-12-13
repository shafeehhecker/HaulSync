import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, ShieldCheck, Truck, UserCheck, FileText } from 'lucide-react';
import api from '../../api/client';
import { PageHeader, Spinner, EmptyState, StatCard } from '../../components/common';

const KIND_ICON = { VEHICLE: Truck, DRIVER: UserCheck, SHIPMENT: FileText };
const SEVERITY = {
  EXPIRED: 'badge-red',
  CRITICAL: 'badge-red',
  WARNING: 'badge-amber',
};

export default function CompliancePage() {
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    setData(null);
    api.get('/compliance/alerts', { params: { days } }).then((r) => setData(r.data));
  }, [days]);

  const items = (data?.items || []).filter((i) => !kind || i.kind === kind);

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader title="Compliance" subtitle="Vehicle documents, driver licences and e-way bills that need attention" />

      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 stagger">
          <StatCard label="Needs attention" value={data.summary.total} icon={ShieldAlert} color="amber" />
          <StatCard label="Expired" value={data.summary.expired} icon={ShieldAlert} color="red" />
          <StatCard label="Due ≤ 7 days" value={data.summary.critical} icon={ShieldAlert} color="red" />
          <StatCard label={`Due ≤ ${days} days`} value={data.summary.warning} icon={ShieldAlert} color="blue" />
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <select className="input-field w-44" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 15, 30, 60, 90].map((d) => <option key={d} value={d}>Next {d} days</option>)}
        </select>
        <select className="input-field w-44" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All documents</option>
          <option value="VEHICLE">Vehicles</option>
          <option value="DRIVER">Drivers</option>
          <option value="SHIPMENT">E-way bills</option>
        </select>
      </div>

      <div className="card overflow-hidden">
        {!data ? <Spinner /> : items.length === 0 ? (
          <EmptyState icon={ShieldCheck} title="All clear" description="No documents expire in this window." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-zinc-800">
                {['', 'Document', 'Subject', 'Company', 'Expiry', 'Status'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 uppercase tracking-wider">{h}</th>))}
              </tr></thead>
              <tbody className="divide-y divide-zinc-800/60">
                {items.map((i) => {
                  const Icon = KIND_ICON[i.kind] || FileText;
                  return (
                    <tr key={`${i.kind}-${i.subjectId}-${i.field}`} className="hover:bg-zinc-900/40">
                      <td className="px-4 py-3"><Icon size={15} className="text-zinc-500" /></td>
                      <td className="px-4 py-3 text-zinc-200">{i.document}</td>
                      <td className="px-4 py-3"><Link to={i.link} className="text-amber-400 hover:underline font-mono text-xs">{i.subject}</Link></td>
                      <td className="px-4 py-3 text-xs text-zinc-400">{i.company || '—'}</td>
                      <td className="px-4 py-3 text-xs text-zinc-400">{new Date(i.expiresAt).toLocaleDateString('en-IN')}</td>
                      <td className="px-4 py-3">
                        <span className={`${SEVERITY[i.severity]} px-2 py-0.5 rounded text-xs font-mono`}>
                          {i.daysLeft < 0 ? `Expired ${-i.daysLeft}d ago` : i.daysLeft === 0 ? 'Expires today' : `${i.daysLeft}d left`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-zinc-600">Managers and the owning transporter are notified automatically at 30, 7 and 1 day(s) before expiry, and on expiry.</p>
    </div>
  );
}
