import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env regardless of working directory (root vs backend/)
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();
import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import mongoSanitize from 'express-mongo-sanitize';
import { Server as SocketServer } from 'socket.io';

import { connectDB } from './src/config/db.js';
import { configureCloudinary } from './src/config/cloudinary.js';
import { notFound, errorHandler } from './src/middleware/errorHandler.js';
import { sanitizeInput } from './src/middleware/validate.js';
import { compressResponse } from './src/middleware/compress.js';

import authRoutes from './src/routes/authRoutes.js';
import productRoutes from './src/routes/productRoutes.js';
import categoryRoutes from './src/routes/categoryRoutes.js';
import brandRoutes from './src/routes/brandRoutes.js';
import cartRoutes from './src/routes/cartRoutes.js';
import wishlistRoutes from './src/routes/wishlistRoutes.js';
import orderRoutes from './src/routes/orderRoutes.js';
import reviewRoutes from './src/routes/reviewRoutes.js';
import couponRoutes from './src/routes/couponRoutes.js';
import paymentRoutes from './src/routes/paymentRoutes.js';
import addressRoutes from './src/routes/addressRoutes.js';
import bannerRoutes from './src/routes/bannerRoutes.js';
import notificationRoutes from './src/routes/notificationRoutes.js';
import adminRoutes from './src/routes/adminRoutes.js';
import aiRoutes from './src/routes/aiRoutes.js';
import deliveryRoutes from './src/routes/deliveryRoutes.js';
import returnRoutes from './src/routes/returnRoutes.js';
import shiprocketRoutes from './src/routes/shiprocketRoutes.js';
import { handleShiprocketWebhook } from './src/controllers/shiprocketController.js';
import { getPaymentConfig } from './src/controllers/paymentController.js';
import Product from './src/models/Product.js';
import { seedData } from './seed/seed.js';
import { setupSocketHandlers } from './src/services/socketService.js';

const app = express();
const server = http.createServer(app);

/* ---------- CORS Configuration for Production (Vercel + Localhost) ---------- */
const allowedOrigins = [
  process.env.FRONTEND_URL,
  process.env.CLIENT_URL,
  'https://e-commerce-website-seven-steel.vercel.app',
  'http://localhost:5173',
]
  .filter(Boolean)
  .flatMap((o) => o.split(','))
  .map((o) => o.trim().replace(/\/+$/, ''));

const corsOriginDelegate = (origin, callback) => {
  if (!origin) return callback(null, true);
  const normalized = origin.replace(/\/+$/, '');
  if (
    allowedOrigins.includes(normalized) ||
    normalized.endsWith('.vercel.app') ||
    normalized.endsWith('.onrender.com') ||
    process.env.NODE_ENV !== 'production'
  ) {
    return callback(null, true);
  }
  return callback(new Error(`CORS policy blocked origin: ${origin}`));
};

/* ---------- Socket.io: authenticated real-time tracking & notifications ---------- */
const io = new SocketServer(server, {
  cors: { origin: corsOriginDelegate, credentials: true },
});
setupSocketHandlers(io);
// Make io available to controllers via req.app.get('io')
app.set('io', io);

/* ---------- Security & parsing middleware ---------- */
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: corsOriginDelegate, credentials: true }));
app.use(compressResponse);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
// NoSQL injection protection (strips $ and . operators from user input)
app.use((req, res, next) => {
  if (req.body) mongoSanitize.sanitize(req.body);
  if (req.params) mongoSanitize.sanitize(req.params);
  next();
});
// Basic XSS input hardening
app.use(sanitizeInput);
// Global API rate limit
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please slow down' },
}));

/* ---------- Static & Health (non-blocking — never wait for DB) ---------- */
const API = '/api/v1';
const healthHandler = (req, res) =>
  res.json({ success: true, status: 'ok', service: 'FlashShop AI Shopping API', uptime: process.uptime() });
app.get('/api/health', healthHandler);
app.get(`${API}/health`, healthHandler);
app.get(`${API}/payments/config`, getPaymentConfig);
app.use('/uploads', express.static(path.resolve(__dirname, 'uploads'), { maxAge: '7d', immutable: true }));
app.use('/uploads', express.static(path.resolve('uploads'), { maxAge: '7d', immutable: true }));

/* ---------- Database connection guard for serverless/Vercel ---------- */
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

/* ---------- Routes ---------- */
app.use(`${API}/auth`, authRoutes);
app.use(`${API}/products`, productRoutes);
app.use(`${API}/categories`, categoryRoutes);
app.use(`${API}/brands`, brandRoutes);
app.use(`${API}/cart`, cartRoutes);
app.use(`${API}/wishlist`, wishlistRoutes);
app.use(`${API}/orders`, orderRoutes);
app.use(`${API}/reviews`, reviewRoutes);
app.use(`${API}/coupons`, couponRoutes);
app.use(`${API}/payments`, paymentRoutes);
app.use(`${API}/addresses`, addressRoutes);
app.use(`${API}/banners`, bannerRoutes);
app.use(`${API}/notifications`, notificationRoutes);
app.use(`${API}/admin`, adminRoutes);
app.use(`${API}/ai`, aiRoutes);
app.use(`${API}/delivery`, deliveryRoutes);
app.use(`${API}/returns`, returnRoutes);
app.use(`${API}/shiprocket`, shiprocketRoutes);
app.use('/api/shiprocket', shiprocketRoutes);
app.use('/api/admin', adminRoutes);
// Non-restricted webhook alias (Shiprocket rejects callback URLs containing "shiprocket", "sr", etc.)
app.post(`${API}/webhooks/logistics`, handleShiprocketWebhook);
app.post('/api/webhooks/logistics', handleShiprocketWebhook);

// Optional helper to populate initial catalog on remote deployments
app.get(`${API}/seed-database`, async (req, res) => {
  try {
    await seedData();
    res.json({ success: true, message: 'Database successfully seeded with demo catalog and accounts!' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.use(notFound);
app.use(errorHandler);

/* ---------- Boot ---------- */
const PORT = process.env.PORT || 5000;

// Prevent keep-alive timeout mismatch ECONNRESET between proxies (Vite/Render) and Node
server.keepAliveTimeout = 120000;
server.headersTimeout = 125000;
server.requestTimeout = 120000;

// Ignore aborted/reset client sockets cleanly instead of letting socket errors destabilize the server
server.on('clientError', (err, socket) => {
  if (err.code === 'ECONNRESET' || !socket.writable) return;
  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

let listenRetryTimer = null;
let listenRetries = 0;
let isShuttingDown = false;
const MAX_LISTEN_RETRIES = 15;

const listenServer = () => {
  if (isShuttingDown || server.listening) return;
  server.listen(PORT, '0.0.0.0', () => {
    listenRetries = 0;
    console.log(`🚀 FlashShop API running on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
  });
};

// Handle port busy gracefully during hot-reloads / watch restarts / OS wakeups
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !isShuttingDown) {
    listenRetries += 1;
    if (listenRetries > MAX_LISTEN_RETRIES) {
      console.error(`❌ Port ${PORT} is still in use after ${MAX_LISTEN_RETRIES} retries. Please stop the existing process on port ${PORT}.`);
      process.exit(1);
    }
    console.warn(`⚠️ Port ${PORT} is temporarily busy. Retrying (${listenRetries}/${MAX_LISTEN_RETRIES}) in 350ms...`);
    if (listenRetryTimer) clearTimeout(listenRetryTimer);
    listenRetryTimer = setTimeout(listenServer, 350);
  } else {
    console.error('Server error:', err);
  }
});

// Bind port immediately so incoming Vite proxy requests never encounter ECONNREFUSED during startup
if (!process.env.VERCEL) {
  listenServer();
}

const start = async (retryAttempt = 0) => {
  configureCloudinary();
  try {
    await connectDB();
    const productCount = await Product.countDocuments();
    if (productCount === 0) {
      console.log('🌱 Catalog is empty. Auto-seeding FlashShop demo products & accounts...');
      await seedData();
    }
  } catch (err) {
    console.warn('⚠️ Startup DB/seed check warning:', err.message);
    if (!isShuttingDown && !process.env.VERCEL && retryAttempt < 6) {
      const delayMs = Math.min(15000, (retryAttempt + 1) * 3000);
      console.log(`🔄 Retrying DB connection in ${delayMs / 1000}s...`);
      setTimeout(() => start(retryAttempt + 1), delayMs).unref();
    }
  }
};
start();

// Graceful cleanup on shutdown — disconnect active Socket.IO/HTTP sockets immediately so watch restarts rebind port 5000 instantaneously
const shutdown = () => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (listenRetryTimer) {
    clearTimeout(listenRetryTimer);
    listenRetryTimer = null;
  }
  const forceExitTimer = setTimeout(() => {
    server.closeAllConnections?.();
    process.exit(0);
  }, 300);
  forceExitTimer.unref();

  try {
    io.disconnectSockets?.(true);
    io.close();
    server.closeAllConnections?.();
    server.close(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
  } catch (_) {
    process.exit(0);
  }
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Crash safety
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION 💥', err);
});

export default app;
