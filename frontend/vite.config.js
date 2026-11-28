import http from 'node:http';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Use a non-keep-alive agent for dev/preview proxying so Vite never reuses
// stale/half-closed TCP sockets across backend watch restarts on Windows/Node 24+.
const proxyAgent = new http.Agent({ keepAlive: false });

const configureHttpProxy = (proxy) => {
  proxy.on('proxyReq', (proxyReq) => {
    // Prevent backend from keeping proxied dev sockets open after responding
    if (!proxyReq.headersSent) {
      proxyReq.setHeader('Connection', 'close');
    }
  });
  proxy.on('error', (err, req, res) => {
    if (res && !res.headersSent && !res.writableEnded && typeof res.writeHead === 'function') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Backend service is starting up, please try again in a moment.' }));
    }
  });
};

const configureWsProxy = (proxy) => {
  proxy.on('error', (_err, _req, res) => {
    if (res && typeof res.end === 'function' && !res.writableEnded) {
      res.end();
    }
  });
};

// https://vite.dev/config/
export default defineConfig({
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
        timeout: 30000,
        proxyTimeout: 30000,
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
        timeout: 30000,
        proxyTimeout: 30000,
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
