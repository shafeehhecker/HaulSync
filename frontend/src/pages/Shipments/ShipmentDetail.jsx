import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../../api/client';
import { getSocket } from '../../lib/socket';
import { fetchObjectUrl } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge, Button, Modal, FormField, Spinner, Alert, apiError } from '../../components/common';
import {
  ChevronLeft, Navigation, Clock, Share2, Copy, Check, Link2Off, MapPin, Upload, Satellite, Radio, FileText,
} from 'lucide-react';

const TRACKING_EVENTS = ['PICKED_UP', 'DEPARTED', 'REACHED_CHECKPOINT', 'HALTED', 'RESUMED', 'DELAYED', 'EXCEPTION', 'REACHED_DESTINATION', 'DELIVERED'];
const EMPTY_TRACK = { eventType: 'REACHED_CHECKPOINT', location: '', city: '', state: '', notes: '' };
const SOURCE_ICON = { TELEMATICS: Satellite, API: Radio };

function PodThumb({ shipmentId, pod }) {
  const [src, setSrc] = useState(null);
  const filename = pod.imageUrl.split('/').pop();
  const isPdf = filename.toLowerCase().endsWith('.pdf');
  useEffect(() => {
    let url;
    fetchObjectUrl(`/shipments/${shipmentId}/pod/${filename}`).then((u) => { url = u; setSrc(u); }).catch(() => {});
    return () => url && URL.revokeObjectURL(url);
  }, [shipmentId, filename]);
  return (
    <a href={src || '#'} target="_blank" rel="noopener noreferrer"
      className="block rounded-lg overflow-hidden border border-zinc-800 hover:border-amber-500/50 transition-colors">
      {isPdf || !src
        ? <div className="w-full h-32 bg-zinc-800 flex items-center justify-center text-zinc-500"><FileText size={28} /></div>
        : <img src={src} alt="Proof of delivery" className="w-full h-32 object-cover bg-zinc-800" />}
      <div className="px-3 py-2">
        <p className="text-xs text-zinc-400">Signed by: {pod.signedBy || '—'}</p>
        {pod.receivedAt && <p className="text-xs text-zinc-600">{new Date(pod.receivedAt).toLocaleDateString('en-IN')}</p>}
      </div>
    </a>
  );
}

export default function ShipmentDetail() {
  const { id } = useParams();
  const { hasRole } = useAuth();
  const canWrite = hasRole('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR');
  const canTrack = canWrite || hasRole('TRANSPORTER');
  const [shipment, setShipment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [trackModal, setTrackModal] = useState(false);
  const [trackForm, setTrackForm] = useState(EMPTY_TRACK);
  const [podModal, setPodModal] = useState(false);
  const [podForm, setPodForm] = useState({ signedBy: '', notes: '', file: null });
  const [shareModal, setShareModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);

  const load = useCallback(() => api.get(`/shipments/${id}`).then(r => setShipment(r.data)).finally(() => setLoading(false)), [id]);
  useEffect(() => { load(); }, [load]);

  // Live updates over Socket.io (tracking events, status changes, POD uploads)
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    const join = () => { socket.emit('join_shipment', id); setLive(true); };
    const onEvent = () => load();
    const onDisconnect = () => setLive(false);
    if (socket.connected) join();
    socket.on('connect', join);
    socket.on('disconnect', onDisconnect);
    socket.on('shipment_event', onEvent);
    return () => {
      socket.emit('leave_shipment', id);
      socket.off('connect', join);
      socket.off('disconnect', onDisconnect);
      socket.off('shipment_event', onEvent);
    };
  }, [id, load]);

  const addTracking = async (e) => {
    e.preventDefault();
    setSubmitting(true); setError('');
    try {
      await api.post(`/shipments/${id}/tracking`, trackForm);
      setTrackModal(false);
      setTrackForm(EMPTY_TRACK);
      load();
    } catch (err) { setError(apiError(err)); } finally { setSubmitting(false); }
  };

  const uploadPod = async (e) => {
    e.preventDefault();
    if (!podForm.file) return;
    setSubmitting(true); setError('');
    try {
      const fd = new FormData();
      fd.append('podImage', podForm.file);
      if (podForm.signedBy) fd.append('signedBy', podForm.signedBy);
      if (podForm.notes) fd.append('notes', podForm.notes);
      await api.post(`/shipments/${id}/pod`, fd);
      setPodModal(false);
      setPodForm({ signedBy: '', notes: '', file: null });
      load();
    } catch (err) { setError(apiError(err)); } finally { setSubmitting(false); }
  };

  const createShareLink = async () => {
    setSubmitting(true);
    try { await api.post(`/shipments/${id}/share`); await load(); } finally { setSubmitting(false); }
  };
  const revokeShareLink = async () => {
    if (!window.confirm('Revoke this tracking link? Anyone using it will lose access.')) return;
    await api.delete(`/shipments/${id}/share`);
    load();
  };

  if (loading) return <Spinner />;
  if (!shipment) return <div className="text-zinc-400">Shipment not found</div>;

  const s = shipment;
  const shareUrl = s.trackingToken ? `${window.location.origin}/track/${s.trackingToken}` : null;
  const v = s.vehicle;
  const delivered = ['DELIVERED', 'POD_UPLOADED', 'COMPLETED'].includes(s.status);

  return (
    <div className="max-w-4xl animate-fade-in space-y-5">
      <Link to="/shipments" className="text-zinc-500 hover:text-zinc-300 flex items-center gap-1 text-sm w-fit"><ChevronLeft size={16} />Back</Link>

      {/* Header */}
      <div className="card p-6">
        <div className="flex items-start justify-between mb-5 gap-4 flex-wrap">
          <div>
            <p className="font-mono text-xs text-amber-400 mb-1">{s.shipmentNumber}{s.externalRef && <span className="text-zinc-500"> · ref {s.externalRef}</span>}</p>
            <h1 className="font-display text-xl font-bold text-zinc-100">{s.originCity} → {s.destCity}</h1>
            <p className="text-zinc-500 text-sm mt-0.5">{s.shipper?.name}</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {s.isDelayed && !delivered && <StatusBadge status="DELAYED" />}
            <StatusBadge status={s.status} />
            {live && <span className="flex items-center gap-1 text-[11px] text-green-400"><span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />Live</span>}
            {canWrite && <Button size="sm" variant="secondary" onClick={() => setShareModal(true)}><Share2 size={14} /> Share</Button>}
            {canTrack && !delivered && <Button size="sm" variant="secondary" onClick={() => { setError(''); setPodModal(true); }}><Upload size={14} /> POD</Button>}
            {canTrack && <Button size="sm" onClick={() => { setError(''); setTrackModal(true); }}><Navigation size={14} /> Update Tracking</Button>}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-5 pt-4 border-t border-zinc-800">
          <Detail label="Vehicle" value={v?.registrationNo || '—'} mono />
          <Detail label="Driver" value={s.driver?.name || '—'} />
          <Detail label="Loading Date" value={new Date(s.loadingDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} />
          <Detail label="Expected Delivery" value={s.expectedDelivery ? new Date(s.expectedDelivery).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'} />
          <Detail label="Freight Amount" value={s.freightAmount ? `₹${s.freightAmount.toLocaleString('en-IN')}` : '—'} mono />
          <Detail label="Goods Type" value={s.goodsType?.name || '—'} />
          <Detail label="Weight" value={s.weight ? `${s.weight} T` : '—'} />
          <Detail label="LR Number" value={s.lrNumber || '—'} mono />
          <Detail label="E-Way Bill" value={s.ewayBillNo || '—'} mono />
          <Detail label="E-Way Bill Valid Until" value={s.ewayBillExpiry ? new Date(s.ewayBillExpiry).toLocaleString('en-IN') : '—'}
            warn={s.ewayBillExpiry && !delivered && new Date(s.ewayBillExpiry) < new Date(Date.now() + 86400000)} />
          {s.actualDelivery && <Detail label="Delivered" value={new Date(s.actualDelivery).toLocaleString('en-IN')} />}
        </div>

        {v?.lastPingAt && (
          <div className="mt-4 pt-4 border-t border-zinc-800 flex items-center justify-between text-sm flex-wrap gap-2">
            <span className="flex items-center gap-2 text-zinc-400">
              <Satellite size={14} className="text-amber-400" />
              Last GPS fix {new Date(v.lastPingAt).toLocaleString('en-IN')}
              {v.lastSpeedKmph != null && <span className="text-zinc-500">· {v.lastSpeedKmph} km/h</span>}
            </span>
            <a className="flex items-center gap-1 text-amber-400 hover:underline" target="_blank" rel="noreferrer"
              href={`https://www.openstreetmap.org/?mlat=${v.lastLatitude}&mlon=${v.lastLongitude}#map=12/${v.lastLatitude}/${v.lastLongitude}`}>
              <MapPin size={13} /> View on map
            </a>
          </div>
        )}
      </div>

      {/* Tracking Timeline */}
      <div className="card p-5">
        <h2 className="font-display font-semibold text-zinc-200 mb-4 flex items-center gap-2">
          <Navigation size={16} className="text-amber-400" /> Tracking Timeline
        </h2>
        {s.trackingEvents?.length === 0 ? (
          <div className="text-center py-8 text-zinc-500 text-sm">No tracking events yet</div>
        ) : (
          <div className="space-y-0">
            {s.trackingEvents?.map((ev, i) => {
              const SourceIcon = SOURCE_ICON[ev.source];
              return (
                <div key={ev.id} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <div className={`w-3 h-3 rounded-full mt-1 flex-shrink-0 ${i === 0 ? 'bg-amber-400 pulse-amber' : 'bg-zinc-600'}`} />
                    {i < s.trackingEvents.length - 1 && <div className="w-px flex-1 bg-zinc-800 my-1" />}
                  </div>
                  <div className="pb-4">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-medium text-amber-400">{ev.eventType.replace(/_/g, ' ')}</span>
                      <span className="text-xs text-zinc-500 flex items-center gap-1"><Clock size={10} /> {new Date(ev.recordedAt).toLocaleString('en-IN')}</span>
                      {SourceIcon && <span className="text-[10px] text-zinc-500 flex items-center gap-1 badge-zinc px-1.5 rounded"><SourceIcon size={10} />{ev.source}</span>}
                    </div>
                    <p className="text-sm text-zinc-300 mt-0.5">{ev.location}</p>
                    {ev.city && <p className="text-xs text-zinc-500">{ev.city}{ev.state && `, ${ev.state}`}</p>}
                    {ev.notes && <p className="text-xs text-zinc-500 mt-1 italic">{ev.notes}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* PODs */}
      {s.pods?.length > 0 && (
        <div className="card p-5">
          <h2 className="font-display font-semibold text-zinc-200 mb-4">Proof of Delivery ({s.pods.length})</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {s.pods.map(pod => <PodThumb key={pod.id} shipmentId={s.id} pod={pod} />)}
          </div>
        </div>
      )}

      {/* Tracking Modal */}
      <Modal open={trackModal} onClose={() => setTrackModal(false)} title="Add Tracking Event">
        <form onSubmit={addTracking} className="space-y-4">
          <Alert>{error}</Alert>
          <FormField label="Event Type" required>
            <select className="input-field" value={trackForm.eventType} onChange={e => setTrackForm(f => ({ ...f, eventType: e.target.value }))}>
              {TRACKING_EVENTS.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
          </FormField>
          <FormField label="Location / Description" required>
            <input className="input-field" value={trackForm.location} onChange={e => setTrackForm(f => ({ ...f, location: e.target.value }))} placeholder="Near Pune Toll Plaza" required />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="City">
              <input className="input-field" value={trackForm.city} onChange={e => setTrackForm(f => ({ ...f, city: e.target.value }))} placeholder="Pune" />
            </FormField>
            <FormField label="State">
              <input className="input-field" value={trackForm.state} onChange={e => setTrackForm(f => ({ ...f, state: e.target.value }))} placeholder="Maharashtra" />
            </FormField>
          </div>
          <FormField label="Notes">
            <textarea className="input-field" rows={2} value={trackForm.notes} onChange={e => setTrackForm(f => ({ ...f, notes: e.target.value }))} placeholder="Any additional info..." />
          </FormField>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setTrackModal(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Add Event'}</Button>
          </div>
        </form>
      </Modal>

      {/* POD Modal */}
      <Modal open={podModal} onClose={() => setPodModal(false)} title="Upload Proof of Delivery">
        <form onSubmit={uploadPod} className="space-y-4">
          <Alert>{error}</Alert>
          <FormField label="POD image or PDF" required>
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="input-field"
              onChange={e => setPodForm(f => ({ ...f, file: e.target.files?.[0] || null }))} required />
            <p className="text-xs text-zinc-500 mt-1">JPEG, PNG, WebP or PDF · max 5 MB</p>
          </FormField>
          <FormField label="Received / signed by"><input className="input-field" value={podForm.signedBy} onChange={e => setPodForm(f => ({ ...f, signedBy: e.target.value }))} placeholder="Consignee name" /></FormField>
          <FormField label="Notes"><textarea className="input-field" rows={2} value={podForm.notes} onChange={e => setPodForm(f => ({ ...f, notes: e.target.value }))} placeholder="Shortages, damages, remarks…" /></FormField>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setPodModal(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting || !podForm.file}>{submitting ? 'Uploading...' : 'Upload POD'}</Button>
          </div>
        </form>
      </Modal>

      {/* Share Modal */}
      <Modal open={shareModal} onClose={() => setShareModal(false)} title="Share live tracking">
        <div className="space-y-4">
          <p className="text-sm text-zinc-400">Give consignees a read-only tracking page. It shows status, ETA and journey — never prices, contacts or notes.</p>
          {shareUrl ? (
            <>
              <div className="flex items-center gap-2 input-field font-mono text-xs break-all">
                <span className="flex-1">{shareUrl}</span>
                <button onClick={() => { navigator.clipboard?.writeText(shareUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                  className="p-1 text-zinc-400 hover:text-amber-400">{copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}</button>
              </div>
              <div className="flex justify-between">
                <Button variant="danger" size="sm" onClick={revokeShareLink}><Link2Off size={13} /> Revoke link</Button>
                <Button variant="secondary" size="sm" onClick={createShareLink} disabled={submitting}>Generate new link</Button>
              </div>
            </>
          ) : (
            <Button onClick={createShareLink} disabled={submitting}><Share2 size={14} /> {submitting ? 'Creating…' : 'Create tracking link'}</Button>
          )}
        </div>
      </Modal>
    </div>
  );
}

function Detail({ label, value, mono, warn }) {
  return (
    <div>
      <p className="text-xs text-zinc-500 mb-0.5">{label}</p>
      <p className={`text-sm ${warn ? 'text-red-400' : 'text-zinc-200'} ${mono ? 'font-mono' : 'font-medium'}`}>{value}</p>
    </div>
  );
}
