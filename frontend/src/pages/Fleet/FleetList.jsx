import { useState, useEffect } from 'react';
import { Truck, Plus, MapPin, Pencil } from 'lucide-react';
import api from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, Button, SearchInput, EmptyState, Spinner, Modal, FormField, Alert, apiError } from '../../components/common';
import { ExportButton, ImportButton } from '../../components/common/ImportExport';

const VEHICLE_TYPES = ['TRUCK', 'TRAILER', 'CONTAINER', 'TANKER', 'REFRIGERATED', 'FLATBED', 'MINI_TRUCK', 'TEMPO'];
const DOCS = [
  ['insuranceExpiry', 'Insurance'],
  ['pucExpiry', 'PUC'],
  ['fitnessExpiry', 'Fitness'],
  ['permitExpiry', 'Permit'],
];
const EMPTY = { registrationNo: '', type: 'TRUCK', capacity: '', make: '', model: '', year: '', companyId: '', gpsDeviceId: '', insuranceExpiry: '', pucExpiry: '', fitnessExpiry: '', permitExpiry: '' };
const toInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function DocChip({ label, date }) {
  if (!date) return null;
  const days = Math.floor((new Date(date) - new Date()) / 86400000);
  const cls = days < 0 ? 'badge-red' : days <= 30 ? 'badge-amber' : 'badge-green';
  return (
    <span className={`${cls} px-1.5 py-0.5 rounded text-[10px] font-mono`} title={`${label}: ${new Date(date).toLocaleDateString('en-IN')}`}>
      {label} {days < 0 ? 'EXP' : `${days}d`}
    </span>
  );
}

function lastSeen(v) {
  if (!v.lastPingAt) return null;
  const mins = Math.floor((Date.now() - new Date(v.lastPingAt)) / 60000);
  const label = mins < 60 ? `${mins}m ago` : mins < 1440 ? `${Math.floor(mins / 60)}h ago` : `${Math.floor(mins / 1440)}d ago`;
  return { label, live: mins < 30 };
}

export default function FleetList() {
  const [vehicles, setVehicles] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // null | 'new' | vehicle
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [companies, setCompanies] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const { canManage } = useAuth();

  const load = () => {
    setLoading(true);
    const params = { limit: 100, ...(search && { search }) };
    api.get('/fleet', { params }).then(r => { setVehicles(r.data.data); setTotal(r.data.total); }).finally(() => setLoading(false));
  };

  useEffect(() => { const t = setTimeout(load, search ? 400 : 0); return () => clearTimeout(t); }, [search]);
  useEffect(() => { api.get('/companies', { params: { limit: 200 } }).then(r => setCompanies(r.data.data || [])); }, []);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const openNew = () => { setForm(EMPTY); setError(''); setModal('new'); };
  const openEdit = (v) => {
    setForm({
      registrationNo: v.registrationNo, type: v.type, capacity: v.capacity ?? '', make: v.make || '', model: v.model || '',
      year: v.year || '', companyId: v.companyId || '', gpsDeviceId: v.gpsDeviceId || '',
      ...Object.fromEntries(DOCS.map(([k]) => [k, toInput(v[k])])),
    });
    setError(''); setModal(v);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSubmitting(true); setError('');
    const payload = { ...form, capacity: Number(form.capacity), year: form.year ? Number(form.year) : undefined };
    try {
      if (modal === 'new') await api.post('/fleet', payload);
      else { const { registrationNo, ...rest } = payload; await api.put(`/fleet/${modal.id}`, rest); }
      setModal(null);
      load();
    } catch (err) { setError(apiError(err, 'Failed to save vehicle')); } finally { setSubmitting(false); }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader title="Fleet Management" subtitle={`${total} vehicles registered`}
        action={
          <div className="flex gap-2">
            <ExportButton entity="vehicles" />
            {canManage() && <ImportButton entity="vehicles" onDone={load} />}
            {canManage() && <Button onClick={openNew}><Plus size={16} /> Add Vehicle</Button>}
          </div>
        } />

      <SearchInput value={search} onChange={setSearch} placeholder="Search by registration..." />

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800">
                {['Registration', 'Type', 'Capacity', 'Make/Model', 'Company', 'Documents', 'GPS', 'Trips', ''].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {loading ? <tr><td colSpan={9}><Spinner /></td></tr>
                : vehicles.length === 0 ? <tr><td colSpan={9}><EmptyState icon={Truck} title="No vehicles" description="Add your first vehicle to the fleet" /></td></tr>
                : vehicles.map(v => {
                  const seen = lastSeen(v);
                  return (
                    <tr key={v.id} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-amber-400 font-medium">{v.registrationNo}</td>
                      <td className="px-4 py-3 text-zinc-300 text-xs">{v.type}</td>
                      <td className="px-4 py-3 text-zinc-400 text-xs">{v.capacity ? `${v.capacity}T` : '—'}</td>
                      <td className="px-4 py-3 text-zinc-400 text-xs">{v.make} {v.model}</td>
                      <td className="px-4 py-3 text-zinc-400 text-xs">{v.company?.name || '—'}</td>
                      <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{DOCS.map(([k, l]) => <DocChip key={k} label={l} date={v[k]} />)}{DOCS.every(([k]) => !v[k]) && <span className="text-xs text-zinc-600">—</span>}</div></td>
                      <td className="px-4 py-3 text-xs">
                        {seen ? (
                          <a className="flex items-center gap-1 text-zinc-400 hover:text-amber-400" target="_blank" rel="noreferrer"
                            href={`https://www.openstreetmap.org/?mlat=${v.lastLatitude}&mlon=${v.lastLongitude}#map=12/${v.lastLatitude}/${v.lastLongitude}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${seen.live ? 'bg-green-400' : 'bg-zinc-600'}`} />
                            <MapPin size={11} /> {seen.label}
                          </a>
                        ) : <span className="text-zinc-600">{v.gpsDeviceId ? 'No pings' : '—'}</span>}
                      </td>
                      <td className="px-4 py-3 text-zinc-300 font-mono text-xs">{v._count?.trips || 0}</td>
                      <td className="px-4 py-3 text-right">{canManage() && <button onClick={() => openEdit(v)} className="text-zinc-500 hover:text-amber-400 p-1" title="Edit"><Pencil size={13} /></button>}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!modal} onClose={() => setModal(null)} title={modal === 'new' ? 'Add Vehicle' : `Edit ${modal?.registrationNo || ''}`} width="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-4">
          <Alert>{error}</Alert>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2"><FormField label="Registration No" required><input className="input-field font-mono" value={form.registrationNo} onChange={set('registrationNo')} placeholder="KA01AB1234" required disabled={modal !== 'new'} /></FormField></div>
            <FormField label="Type" required><select className="input-field" value={form.type} onChange={set('type')}>{VEHICLE_TYPES.map(t => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}</select></FormField>
            <FormField label="Capacity (tonnes)" required><input type="number" step="0.1" className="input-field" value={form.capacity} onChange={set('capacity')} placeholder="10" required /></FormField>
            <FormField label="Make"><input className="input-field" value={form.make} onChange={set('make')} placeholder="Tata" /></FormField>
            <FormField label="Model"><input className="input-field" value={form.model} onChange={set('model')} placeholder="LPT 1613" /></FormField>
            <FormField label="Year"><input type="number" className="input-field" value={form.year} onChange={set('year')} placeholder="2022" /></FormField>
            <FormField label="Company"><select className="input-field" value={form.companyId} onChange={set('companyId')}><option value="">Select...</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FormField>
            <div className="col-span-2"><FormField label="GPS device ID"><input className="input-field font-mono" value={form.gpsDeviceId} onChange={set('gpsDeviceId')} placeholder="IMEI or telematics device ID (optional)" /></FormField></div>
            {DOCS.map(([k, l]) => (
              <FormField key={k} label={`${l} expiry`}><input type="date" className="input-field" value={form[k]} onChange={set(k)} /></FormField>
            ))}
          </div>
          <div className="flex justify-end gap-3"><Button type="button" variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Save Vehicle'}</Button></div>
        </form>
      </Modal>
    </div>
  );
}
