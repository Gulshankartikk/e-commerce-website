import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Order from '../models/Order.js';
import DeliveryAgent from '../models/DeliveryAgent.js';
import DeliveryLocation from '../models/DeliveryLocation.js';
import { computeEtaMinutes } from './deliveryService.js';

function parseTokenFromCookieHeader(cookieHeader = '') {
  const parts = String(cookieHeader).split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'token') return decodeURIComponent(rest.join('='));
  }
  return null;
}

/** Extract and verify JWT from a Socket.IO handshake. */
export async function authenticateSocketHandshake(handshake) {
  let token = handshake.auth?.token;
  if (!token && handshake.headers?.authorization?.startsWith('Bearer ')) {
    token = handshake.headers.authorization.split(' ')[1];
  }
  if (!token && handshake.headers?.cookie) {
    token = parseTokenFromCookieHeader(handshake.headers.cookie);
  }
  if (!token) {
    throw new Error('Authentication required');
  }
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  const user = await User.findById(decoded.id).select('_id name email role isBlocked');
  if (!user || user.isBlocked) {
    throw new Error('Unauthorized or blocked account');
  }
  return user;
}

/** Check whether a socket user is authorized to join an order's live tracking room. */
export function canUserAccessOrderRoom(user, order) {
  if (!user || !order) return false;
  if (['admin', 'manager'].includes(user.role)) return true;
  if (String(order.user) === String(user._id)) return true;
  if (order.assignedAgent && String(order.assignedAgent) === String(user._id)) return true;
  return false;
}

/**
 * Configure Socket.IO authentication, room authorization, and live GPS tracking events.
 */
export function setupSocketHandlers(io) {
  io.use(async (socket, next) => {
    try {
      socket.user = await authenticateSocketHandshake(socket.handshake);
      next();
    } catch (err) {
      next(new Error(err.message || 'Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const userId = String(socket.user._id);
    socket.join(`user:${userId}`);
    if (socket.user.role === 'delivery_agent') {
      socket.join(`agent:${userId}`);
    }
    if (['admin', 'manager'].includes(socket.user.role)) {
      socket.join('staff');
    }

    // Backward-compatible join event, strictly locked to the authenticated user's own room
    socket.on('join', (requestedId) => {
      if (String(requestedId) === userId) {
        socket.join(`user:${userId}`);
      }
    });

    // Join order-specific live tracking room after verifying ownership / assignment
    socket.on('order:join', async (orderId, ack) => {
      try {
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Invalid order ID' });
          return;
        }
        const order = await Order.findById(orderId).select('user assignedAgent status trackingMeta');
        if (!order || !canUserAccessOrderRoom(socket.user, order)) {
          const msg = 'Unauthorized to track this order';
          socket.emit('order:error', { orderId, message: msg });
          if (typeof ack === 'function') ack({ ok: false, message: msg });
          return;
        }
        socket.join(`order:${orderId}`);
        if (typeof ack === 'function') {
          ack({ ok: true, orderId, status: order.status, trackingMeta: order.trackingMeta });
        }
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, message: err.message });
      }
    });

    socket.on('order:leave', (orderId) => {
      if (orderId) socket.leave(`order:${orderId}`);
    });

    // Real-time delivery agent GPS broadcast
    socket.on('delivery:location', async (payload = {}, ack) => {
      try {
        const { orderId, lat, lng, accuracy = null, heading = null, speed = null } = payload;
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Invalid order ID' });
          return;
        }
        const numLat = Number(lat);
        const numLng = Number(lng);
        if (!Number.isFinite(numLat) || !Number.isFinite(numLng) || numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Valid latitude and longitude are required' });
          return;
        }

        const order = await Order.findById(orderId);
        if (!order) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Order not found' });
          return;
        }
        const isAssignedAgent =
          socket.user.role === 'delivery_agent' &&
          order.assignedAgent &&
          String(order.assignedAgent) === userId;
        if (!isAssignedAgent) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Only the assigned delivery agent can publish location' });
          return;
        }
        if (!['dispatched', 'out-for-delivery'].includes(order.status)) {
          if (typeof ack === 'function') ack({ ok: false, message: `Live location tracking is inactive for status "${order.status}"` });
          return;
        }

        const etaMinutes = computeEtaMinutes(
          numLat,
          numLng,
          order.trackingMeta?.destinationLat,
          order.trackingMeta?.destinationLng
        );
        const recordedAt = new Date();

        await DeliveryLocation.create({
          order: order._id,
          agent: socket.user._id,
          lat: numLat,
          lng: numLng,
          accuracy,
          heading,
          speed,
          etaMinutes,
          recordedAt,
        });

        order.trackingMeta = {
          ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}),
          lastLat: numLat,
          lastLng: numLng,
          lastUpdatedAt: recordedAt,
          etaMinutes: etaMinutes ?? order.trackingMeta?.etaMinutes ?? 18,
          trackingActive: true,
        };
        await order.save();

        await DeliveryAgent.findOneAndUpdate(
          { user: socket.user._id },
          { currentLocation: { lat: numLat, lng: numLng, updatedAt: recordedAt } }
        );

        const updatePayload = {
          orderId: String(order._id),
          lat: numLat,
          lng: numLng,
          accuracy,
          heading,
          speed,
          etaMinutes: order.trackingMeta.etaMinutes,
          recordedAt: recordedAt.toISOString(),
          trackingActive: true,
        };

        io.to(`order:${orderId}`).emit('delivery:location-update', updatePayload);
        if (typeof ack === 'function') ack({ ok: true, ...updatePayload });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, message: err.message });
      }
    });

    socket.on('disconnect', () => {
      socket.leave(`user:${userId}`);
      socket.leave(`agent:${userId}`);
      socket.leave('staff');
    });
  });
}
