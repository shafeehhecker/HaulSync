import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Zap, MapPin, Clock, Navigation, AlertTriangle, CheckCircle2 } from 'lucide-react';
import api from '../../api/client';
import { StatusBadge, Spinner } from '../../components/common';

const STEPS = ['ASSIGNED', 'IN_TRANSIT', 'REACHED_DESTINATION', 'DELIVERED'];
const stepIndex = (status) => {
  if (['DELIVERED', 'POD_UPLOADED', 'COMPLETED'].includes(status)) return 3;
  return Math.max(0, STEPS.indexOf(status));
};
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export default function TrackShipment() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => api.get(`/public/track/${token}`)
      .then((r) => { setData(r.data); setError(''); })
      .catch((err) => setError(err.response?.status === 404 ? 'This tracking link is invalid or has been revoked.' : 'Unable to load tracking right now.'));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [token]);

  return (
    <div className="min-h-screen bg-zinc-950 px-4 py-8">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-amber-500 rounded-lg flex items-center justify-center"><Zap size={16} className="text-zinc-950 fill-zinc-950" /></div>
          <p className="font-display font-bold text-zinc-100">HaulSync <span className="text-zinc-500 font-normal text-sm">Shipment tracking</span></p>
        </div>

        {error ? <div className="card p-8 text-center text-zinc-400">{error}</div> : !data ? <Spinner /> : (
          <>
            <div className="card p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs text-amber-400">{data.shipmentNumber}</p>
                  <h1 className="font-display text-xl font-bold text-zinc-100 mt-1">{data.origin.city} → {data.destination.city}</h1>
                  {data.shipper && <p className="text-sm text-zinc-500">{data.shipper}</p>}
                </div>
                <StatusBadge status={data.status} />
              </div>

              {data.isDelayed && !['DELIVERED', 'POD_UPLOADED', 'COMPLETED'].includes(data.status) && (
                <div className="flex items-center gap-2 text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                  <AlertTriangle size={15} /> Running behind the expected delivery date.
                </div>
              )}

              <div className="flex items-center">
                {STEPS.map((s, i) => (
                  <div key={s} className="flex-1 flex items-center">
                    <div className={`w-3 h-3 rounded-full flex-shrink-0 ${i <= stepIndex(data.status) ? 'bg-amber-400' : 'bg-zinc-700'}`} />
                    {i < STEPS.length - 1 && <div className={`h-0.5 flex-1 ${i < stepIndex(data.status) ? 'bg-amber-400' : 'bg-zinc-800'}`} />}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-4 text-[11px] text-zinc-500 -mt-3">
                <span>Assigned</span><span>In transit</span><span>Arrived</span><span className="text-right">Delivered</span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-zinc-800 text-sm">
                <div><p className="text-xs text-zinc-500">Dispatched</p><p className="text-zinc-200">{fmtDate(data.loadingDate)}</p></div>
                <div><p className="text-xs text-zinc-500">Expected</p><p className="text-zinc-200">{fmtDate(data.expectedDelivery)}</p></div>
                <div><p className="text-xs text-zinc-500">Delivered</p><p className="text-zinc-200 flex items-center gap-1">{data.actualDelivery ? <><CheckCircle2 size={13} className="text-green-400" />{fmtDate(data.actualDelivery)}</> : '—'}</p></div>
              </div>

              {data.vehicle?.lastPosition && (
                <a className="flex items-center gap-2 text-sm text-amber-400 hover:underline" target="_blank" rel="noreferrer"
                  href={`https://www.openstreetmap.org/?mlat=${data.vehicle.lastPosition.latitude}&mlon=${data.vehicle.lastPosition.longitude}#map=11/${data.vehicle.lastPosition.latitude}/${data.vehicle.lastPosition.longitude}`}>
                  <MapPin size={14} /> Last GPS position · {new Date(data.vehicle.lastPosition.at).toLocaleString('en-IN')}
                </a>
              )}
            </div>

            <div className="card p-5">
              <h2 className="font-display font-semibold text-zinc-200 mb-4 flex items-center gap-2"><Navigation size={15} className="text-amber-400" /> Journey</h2>
              {data.events.length === 0 ? <p className="text-sm text-zinc-500 text-center py-6">No updates yet</p> : data.events.map((ev, i) => (
                <div key={i} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <div className={`w-2.5 h-2.5 rounded-full mt-1.5 ${i === 0 ? 'bg-amber-400' : 'bg-zinc-600'}`} />
                    {i < data.events.length - 1 && <div className="w-px flex-1 bg-zinc-800 my-1" />}
                  </div>
                  <div className="pb-4">
                    <p className="text-xs font-mono text-amber-400">{ev.eventType.replace(/_/g, ' ')}</p>
                    <p className="text-sm text-zinc-300">{ev.location}</p>
                    <p className="text-xs text-zinc-500 flex items-center gap-1"><Clock size={10} /> {new Date(ev.recordedAt).toLocaleString('en-IN')}{ev.city && ` · ${ev.city}`}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="text-center text-xs text-zinc-600">Powered by HaulSync · open-source logistics OS</p>
      </div>
    </div>
  );
}
