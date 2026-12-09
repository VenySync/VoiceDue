import { io } from 'socket.io-client';

/** Stable random id for this browser - used to reclaim the same speaker after a reconnect. */
export function getDeviceId() {
  const KEY = 'voiceduo.deviceId';
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = globalThis.crypto?.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(KEY, id);
  }
  return id;
}

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || undefined; // undefined = same origin

export const socket = io(BACKEND_URL, {
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 10000,
  auth: { deviceId: getDeviceId() },
});

/** emit with acknowledgement + timeout, returns a promise */
export function emitAck(event, payload, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!socket.connected) return resolve({ ok: false, error: 'Not connected to the server yet. Check your internet.' });
    socket.timeout(timeoutMs).emit(event, payload, (err, res) => {
      if (err) resolve({ ok: false, error: 'Server did not respond. Check your connection.' });
      else resolve(res || { ok: true });
    });
  });
}
