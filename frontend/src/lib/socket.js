import { io } from 'socket.io-client';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
let socket = null;

/** Shared authenticated Socket.io connection (lazy). */
export function getSocket() {
  const token = localStorage.getItem('hs_token');
  if (!token) return null;
  if (socket && socket.auth?.token === token) return socket;
  if (socket) socket.disconnect();
  socket = io(BASE_URL, { auth: { token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 10000 });
  return socket;
}

export function disconnectSocket() {
  if (socket) socket.disconnect();
  socket = null;
}
