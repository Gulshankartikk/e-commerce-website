import { ORDER_STATUSES } from '../models/Order.js';

/**
 * Valid order status transition table enforcing strict lifecycle integrity.
 * Preserves backward compatibility with legacy 'shipped' while supporting the
 * full dispatch & delivery workflow.
 */
export const VALID_ORDER_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'packed', 'cancelled'],
  processing: ['packed', 'dispatched', 'shipped', 'cancelled'],
  packed: ['dispatched', 'shipped', 'cancelled'],
  dispatched: ['out-for-delivery', 'delivery-rescheduled', 'cancelled'],
  shipped: ['out-for-delivery', 'delivered', 'delivery-rescheduled', 'cancelled'],
  'out-for-delivery': ['delivered', 'delivery-failed', 'delivery-rescheduled'],
  'delivery-failed': ['out-for-delivery', 'delivery-rescheduled', 'cancelled'],
  'delivery-rescheduled': ['dispatched', 'out-for-delivery', 'cancelled'],
  delivered: ['return-requested', 'refunded'],
  'return-requested': ['returned', 'refunded'],
  returned: ['refunded'],
  cancelled: ['refunded'],
  refunded: [],
};

/**
 * Validate whether transitioning an order from `currentStatus` to `nextStatus` is permitted.
 */
export function isValidOrderTransition(currentStatus, nextStatus) {
  if (!ORDER_STATUSES.includes(nextStatus)) return false;
  if (currentStatus === nextStatus) return true;
  const allowed = VALID_ORDER_TRANSITIONS[currentStatus] || [];
  return allowed.includes(nextStatus);
}

/**
 * Mask customer contact details unless the delivery agent has accepted the assignment
 * and the order is actively in the delivery window.
 */
export function maskCustomerContact(shippingAddress = {}, assignmentStatus, orderStatus) {
  const activeDeliveryStatuses = ['assignment-accepted', 'out-for-delivery', 'delivery-rescheduled'];
  const terminalOrderStatuses = ['delivered', 'cancelled', 'returned', 'refunded'];
  const revealPhone =
    activeDeliveryStatuses.includes(assignmentStatus) && !terminalOrderStatuses.includes(orderStatus);

  const rawPhone = String(shippingAddress?.phone || '');
  const maskedPhone = rawPhone.length >= 4 ? `${'•'.repeat(Math.max(4, rawPhone.length - 4))}${rawPhone.slice(-4)}` : 'Hidden';

  return {
    fullName: shippingAddress?.fullName || '',
    line1: shippingAddress?.line1 || '',
    line2: shippingAddress?.line2 || '',
    city: shippingAddress?.city || '',
    state: shippingAddress?.state || '',
    pincode: shippingAddress?.pincode || '',
    country: shippingAddress?.country || 'India',
    phone: revealPhone ? rawPhone : maskedPhone,
    contactVisible: revealPhone,
  };
}

/**
 * Compute rough ETA in minutes from current coordinates to destination coordinates.
 */
export function computeEtaMinutes(lat1, lng1, lat2, lng2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371; // km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const distKm = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // Assume average urban courier speed ~24 km/h (0.4 km/min) + 4 min handover buffer
  return Math.max(3, Math.round(distKm / 0.4 + 4));
}

/**
 * Broadcast an order status / tracking update to authorized Socket.IO rooms.
 */
export function emitOrderUpdate(io, order, extra = {}) {
  if (!io || !order) return;
  const payload = {
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    status: order.status,
    deliveryAssignmentStatus: order.deliveryAssignmentStatus,
    estimatedDeliveryAt: order.estimatedDeliveryAt,
    trackingMeta: order.trackingMeta,
    shipment: order.shipment
      ? {
          provider: order.shipment.provider,
          shiprocketOrderId: order.shipment.shiprocketOrderId,
          shipmentId: order.shipment.shipmentId,
          awbCode: order.shipment.awbCode,
          courierName: order.shipment.courierName,
          trackingUrl: order.shipment.trackingUrl,
          shipmentStatus: order.shipment.shipmentStatus,
          pickupStatus: order.shipment.pickupStatus,
          estimatedDeliveryDate: order.shipment.estimatedDeliveryDate,
          pickupScheduledDate: order.shipment.pickupScheduledDate,
          lastTrackingUpdate: order.shipment.lastTrackingUpdate,
          trackingHistory: order.shipment.trackingHistory || [],
        }
      : null,
    deliveredAt: order.deliveredAt,
    updatedAt: new Date().toISOString(),
    ...extra,
  };
  io.to(`order:${order._id}`).emit('order:status', payload);
  io.to(`order:${order._id}`).emit('orderTrackingUpdated', payload);
  if (order.user) {
    const uid = String(order.user._id || order.user);
    io.to(`user:${uid}`).emit('order:status', payload);
    io.to(`user:${uid}`).emit('orderTrackingUpdated', payload);
  }
  if (order.assignedAgent) {
    io.to(`agent:${order.assignedAgent._id || order.assignedAgent}`).emit('order:status', payload);
  }
  io.to('staff').emit('orderTrackingUpdated', payload);
}
