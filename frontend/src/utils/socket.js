import { io } from 'socket.io-client';

let socketInstance = null;

function resolveSocketUrl() {
  const explicit = (import.meta.env.VITE_SOCKET_URL || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;

  const rawApi = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (rawApi.startsWith('http')) {
    return rawApi.replace(/\/api(\/v1)?$/, '');
  }
  if (import.meta.env.PROD || !import.meta.env.DEV) {
    return 'https://e-commerce-website-4-zrlh.onrender.com';
  }
  return undefined; // connects to same-origin Vite dev server (/socket.io proxied to backend)
}

/** Connect (or return existing) authenticated Socket.IO client. */
export function getSocket() {
  const token = localStorage.getItem('lx_token');
  if (!token) return null;

  if (socketInstance) {
    if (socketInstance.auth?.token !== token) {
      socketInstance.auth = { token };
      if (socketInstance.connected) socketInstance.disconnect();
      socketInstance.connect();
    }
    return socketInstance;
  }

  const url = resolveSocketUrl();
  socketInstance = io(url, {
    auth: { token },
    withCredentials: true,
    // Start with HTTP polling so Vite dev proxy handles backend startup/restarts cleanly before upgrading to WebSocket
    transports: ['polling', 'websocket'],
    timeout: 60000,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 10000,
    autoConnect: true,
  });

  return socketInstance;
}

/** Disconnect and clear cached Socket.IO instance (e.g. on logout). */
export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
