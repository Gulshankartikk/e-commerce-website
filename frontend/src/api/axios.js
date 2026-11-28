import axios from 'axios';

// Use explicit VITE_API_URL when provided; otherwise default to same-origin /api/v1
// (proxied by Vite in dev and by Vercel rewrites in production — avoids CORS preflight latency).
const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

let normalizedBaseURL;
if (rawApiUrl.startsWith('http')) {
  normalizedBaseURL = rawApiUrl.endsWith('/api/v1')
    ? rawApiUrl
    : rawApiUrl.endsWith('/api')
    ? `${rawApiUrl}/v1`
    : `${rawApiUrl}/api/v1`;
} else {
  normalizedBaseURL = '/api/v1';
}

/** Pre-configured axios instance — cookies + JSON, base /api/v1. */
const api = axios.create({
  baseURL: normalizedBaseURL,
  timeout: 90000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

// Attach bearer token from localStorage as a cookie fallback (e.g. cross-origin deploys)
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('lx_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const RETRYABLE_METHODS = new Set(['get', 'head', 'options']);
const RETRY_DELAYS_MS = [600, 1500, 3000, 5000];

// Normalize error messages and retry transient startup / cold-start failures on safe idempotent requests
api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const config = err.config;
    const method = config?.method?.toLowerCase();
    const status = err.response?.status;
    const isTransientFailure =
      err.code === 'ERR_NETWORK' ||
      err.code === 'ECONNABORTED' ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      (status === 500 && !err.response?.data?.message);

    if (config && RETRYABLE_METHODS.has(method) && isTransientFailure) {
      config.__retryCount = config.__retryCount || 0;
      if (config.__retryCount < RETRY_DELAYS_MS.length) {
        const delay = RETRY_DELAYS_MS[config.__retryCount];
        config.__retryCount += 1;
        await new Promise((r) => setTimeout(r, delay));
        return api(config);
      }
    }

    const message =
      err.response?.data?.message ||
      (err.code === 'ECONNABORTED'
        ? 'Server is waking up and took too long to respond. Please try again.'
        : err.code === 'ERR_NETWORK'
        ? 'Cannot reach the server. Is the backend running?'
        : 'Something went wrong');
    return Promise.reject(Object.assign(new Error(message), { status: err.response?.status, data: err.response?.data }));
  }
);

export default api;
