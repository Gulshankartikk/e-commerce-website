import http from 'node:http';
import { defineConfig, createLogger } from 'vite';
import react from '@vitejs/plugin-react';

// Use a non-keep-alive agent for dev/preview proxying so Vite never reuses
// stale/half-closed TCP sockets across backend watch restarts on Windows/Node 24+.
const proxyAgent = new http.Agent({ keepAlive: false });

const logger = createLogger();
const origLoggerError = logger.error.bind(logger);
logger.error = (msg, options) => {
  // Suppress transient dev ws proxy noise when backend is restarting via node --watch
  const errCode = options?.error?.code;
  if (
    typeof msg === 'string' &&
    (msg.includes('ws proxy error') || msg.includes('ws proxy socket error')) &&
    (errCode === 'ECONNRESET' || errCode === 'ECONNREFUSED' || msg.includes('ECONNRESET') || msg.includes('ECONNREFUSED'))
  ) {
    return;
  }
  origLoggerError(msg, options);
};

const configureHttpProxy = (proxy) => {
  proxy.on('proxyReq', (proxyReq) => {
    if (!proxyReq.headersSent) {
      proxyReq.setHeader('Connection', 'close');
    }
  });
  proxy.on('error', (_err, _req, res) => {
    if (res && !res.headersSent && !res.writableEnded && typeof res.writeHead === 'function') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Backend service is starting up, please try again in a moment.' }));
    }
  });
};

const configureWsProxy = (proxy) => {
  proxy.on('error', (_err, _req, socket) => {
    if (socket && typeof socket.destroy === 'function' && !socket.destroyed) {
      socket.destroy();
    }
  });
  proxy.on('open', (proxySocket) => {
    proxySocket.on('error', () => {});
  });
  proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
    socket.on('error', () => {});
  });
};

// https://vite.dev/config/
export default defineConfig({
  customLogger: logger,
  plugins: [react()],
  server: {
    port: 5173,
    // Proxy API + uploaded assets to the Express backend in development
    // (127.0.0.1 instead of localhost avoids IPv6/IPv4 mismatch on Windows)
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        agent: proxyAgent,
        timeout: 120000,
        proxyTimeout: 120000,
        configure: configureHttpProxy,
      },
      '/uploads': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        agent: proxyAgent,
        configure: configureHttpProxy,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        ws: true,
        changeOrigin: true,
        configure: configureWsProxy,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        agent: proxyAgent,
        timeout: 120000,
        proxyTimeout: 120000,
        configure: configureHttpProxy,
      },
      '/uploads': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        agent: proxyAgent,
        configure: configureHttpProxy,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        ws: true,
        changeOrigin: true,
        configure: configureWsProxy,
      },
    },
  },
  build: {
    // Split heavy vendor libs into their own cacheable chunks
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          redux: ['@reduxjs/toolkit', 'react-redux'],
          motion: ['framer-motion'],
          charts: ['recharts'],
          swiper: ['swiper'],
        },
      },
    },
  },
});
