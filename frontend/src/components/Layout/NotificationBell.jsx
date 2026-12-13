import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, AlertTriangle, CheckCircle2, Info, AlertOctagon } from 'lucide-react';
import api from '../../api/client';
import { getSocket } from '../../lib/socket';

const ICONS = {
  INFO: { icon: Info, cls: 'text-blue-400' },
  SUCCESS: { icon: CheckCircle2, cls: 'text-green-400' },
  WARNING: { icon: AlertTriangle, cls: 'text-amber-400' },
  CRITICAL: { icon: AlertOctagon, cls: 'text-red-400' },
};

function timeAgo(d) {
  const s = Math.floor((Date.now() - new Date(d)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = () =>
    api.get('/notifications', { params: { limit: 30 } })
      .then((r) => { setItems(r.data.data); setUnread(r.data.unread); })
      .catch(() => {});

  useEffect(() => {
    load();
    const socket = getSocket();
    const onNew = (n) => {
      setItems((prev) => [n, ...prev].slice(0, 30));
      setUnread((u) => u + 1);
    };
    socket?.on('notification', onNew);
    // Fallback poll in case the socket is blocked by a proxy.
    const t = setInterval(load, 120000);
    return () => { socket?.off('notification', onNew); clearInterval(t); };
  }, []);

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const markRead = async (n) => {
    if (!n.readAt) {
      await api.post(`/notifications/${n.id}/read`).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
    }
    if (n.link) { setOpen(false); navigate(n.link); }
  };

  const markAll = async () => {
    await api.post('/notifications/read-all').catch(() => {});
    setItems((prev) => prev.map((x) => ({ ...x, readAt: x.readAt || new Date().toISOString() })));
    setUnread(0);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] card shadow-2xl z-40 animate-fade-in overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
            <p className="font-display font-semibold text-zinc-100 text-sm">Notifications</p>
            {unread > 0 && (
              <button onClick={markAll} className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1">
                <CheckCheck size={12} /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[420px] overflow-y-auto divide-y divide-zinc-800/60">
            {items.length === 0 ? (
              <p className="py-10 text-center text-sm text-zinc-500">You're all caught up</p>
            ) : items.map((n) => {
              const { icon: Icon, cls } = ICONS[n.severity] || ICONS.INFO;
              return (
                <button key={n.id} onClick={() => markRead(n)}
                  className={`w-full text-left px-4 py-3 flex gap-3 hover:bg-zinc-800/50 transition-colors ${n.readAt ? 'opacity-60' : ''}`}>
                  <Icon size={16} className={`${cls} flex-shrink-0 mt-0.5`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-zinc-200 leading-snug">{n.title}</p>
                    {n.body && <p className="text-xs text-zinc-500 mt-0.5 line-clamp-2">{n.body}</p>}
                    <p className="text-[11px] text-zinc-600 mt-1">{timeAgo(n.createdAt)}</p>
                  </div>
                  {!n.readAt && <span className="w-2 h-2 rounded-full bg-amber-400 mt-1.5 flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
