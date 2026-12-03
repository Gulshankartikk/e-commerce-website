import Order from '../models/Order.js';
import Product from '../models/Product.js';
import ReturnRequest from '../models/ReturnRequest.js';
import Notification from '../models/Notification.js';
import AppError from '../utils/AppError.js';
import { emitOrderUpdate, isValidOrderTransition } from './deliveryService.js';
import {
  getShiprocketConfig,
  getPickupLocations,
  createAdhocShiprocketOrder,
  assignShiprocketAwb,
  scheduleShiprocketPickup,
  trackShiprocketByAwb,
  trackShiprocketByShipmentId,
  cancelShiprocketOrders,
  cancelShiprocketShipmentAwbs,
  createShiprocketReturnOrder,
  generateShiprocketLabel,
} from './shiprocketService.js';
import {
  normalizeShiprocketStatus,
  shouldAdvanceShipmentStatus,
  mapShipmentToOrderStatus,
  computeTrackingEventHash,
  buildShipmentTimelineState,
} from './shiprocketStatusMapper.js';
import { notifyShipmentMilestone } from './shipmentNotificationService.js';

function splitName(fullName = '') {
  const parts = String(fullName || 'Customer').trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] || 'Customer';
  const lastName = parts.length > 1 ? parts.slice(1).join(' ') : 'User';
  return { firstName, lastName };
}

function formatShiprocketDate(dateInput = new Date()) {
  const d = new Date(dateInput);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Calculate total parcel weight (kg) and volumetric box dimensions (cm) from product metadata.
 */
export async function calculatePackageMetrics(order) {
  const productIds = (order.items || []).map((i) => i.product).filter(Boolean);
  const products = productIds.length
    ? await Product.find({ _id: { $in: productIds } }).select('shipping name').lean()
    : [];
  const productMap = new Map(products.map((p) => [String(p._id), p]));

  let totalWeightKg = 0;
  let maxLength = 15;
  let maxBreadth = 12;
  let totalHeight = 0;

  for (const item of order.items || []) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const prod = productMap.get(String(item.product));
    const ship = prod?.shipping || {};
    const weight = Math.max(0.05, Number(ship.weightKg) || 0.5);
    const length = Math.max(1, Number(ship.lengthCm) || 15);
    const breadth = Math.max(1, Number(ship.breadthCm) || 12);
    const height = Math.max(1, Number(ship.heightCm) || 10);

    totalWeightKg += weight * qty;
    maxLength = Math.max(maxLength, length);
    maxBreadth = Math.max(maxBreadth, breadth);
    totalHeight += height * qty;
  }

  return {
    productMap,
    dimensions: {
      weightKg: Math.max(0.5, Math.round(totalWeightKg * 100) / 100),
      lengthCm: Math.min(120, Math.round(maxLength)),
      breadthCm: Math.min(120, Math.round(maxBreadth)),
      heightCm: Math.min(120, Math.max(10, Math.round(totalHeight))),
    },
  };
}

/**
 * Build Shiprocket /orders/create/adhoc payload from a FlashShop order.
 */
export function buildShiprocketAdhocPayload(order, productMap, dimensions, { pickupLocation } = {}) {
  const config = getShiprocketConfig();
  const addr = order.shippingAddress || {};
  const { firstName, lastName } = splitName(addr.fullName || order.user?.name);
  const phone = String(addr.phone || '9800000000').replace(/\D/g, '').slice(-10) || '9800000000';

  const orderItems = (order.items || []).map((item, idx) => {
    const prod = productMap.get(String(item.product));
    const sku = prod?.shipping?.sku || `FS-${String(item.product || idx).slice(-8).toUpperCase()}`;
    return {
      name: item.name,
      sku,
      units: item.quantity,
      selling_price: Number(item.price),
      discount: 0,
      tax: 0,
      hsn: prod?.shipping?.hsn || '',
    };
  });

  const paymentMethod = order.paymentMethod === 'cod' ? 'COD' : 'Prepaid';

  return {
    order_id: order.orderNumber,
    order_date: formatShiprocketDate(order.createdAt || new Date()),
    pickup_location: pickupLocation || config.pickupLocation,
    billing_customer_name: firstName,
    billing_last_name: lastName,
    billing_address: addr.line1 || 'Address Line 1',
    billing_address_2: addr.line2 || '',
    billing_city: addr.city || '',
    billing_pincode: String(addr.pincode || '').replace(/\D/g, '').slice(0, 6),
    billing_state: addr.state || '',
    billing_country: addr.country || 'India',
    billing_email: order.user?.email || 'customer@flashshop.com',
    billing_phone: phone,
    shipping_is_billing: true,
    order_items: orderItems,
    payment_method: paymentMethod,
    shipping_charges: Number(order.shippingPrice || 0),
    total_discount: Number(order.discount || 0),
    sub_total: Math.max(1, Number(order.itemsPrice || order.totalPrice || 1)),
    length: dimensions.lengthCm,
    breadth: dimensions.breadthCm,
    height: dimensions.heightCm,
    weight: dimensions.weightKg,
  };
}

function appendAudit(order, action, note, actor = null, success = true) {
  if (!order.shipment) order.shipment = {};
  const log = order.shipment.auditLog || [];
  log.push({ action, note, actor, at: new Date(), success });
  order.shipment.auditLog = log.slice(-40);
}

function pushTrackingEvent(shipment, event) {
  const hash = computeTrackingEventHash({
    status: event.status,
    activity: event.activity,
    location: event.location,
    timestamp: event.timestamp,
  });
  const history = shipment.trackingHistory || [];
  if (history.some((h) => h.eventHash === hash)) {
    return false;
  }
  history.push({
    status: event.status || '',
    normalizedStatus: event.normalizedStatus || 'in_transit',
    rawStatusId: event.rawStatusId ?? null,
    activity: event.activity || '',
    location: event.location || '',
    timestamp: event.timestamp ? new Date(event.timestamp) : new Date(),
    eventHash: hash,
    source: event.source || 'shiprocket_api',
  });
  history.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  shipment.trackingHistory = history;
  return true;
}

/**
 * Validate whether an order is eligible for Shiprocket shipment creation.
 */
export function validateOrderForShipment(order) {
  if (!order) throw new AppError('Order not found', 404);
  if (['cancelled', 'refunded'].includes(order.status)) {
    throw new AppError(`Cannot create shipment for a ${order.status} order`, 400);
  }
  if (order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid') {
    throw new AppError('Online payment must be confirmed before creating shipment', 400);
  }
  if (!order.shippingAddress?.pincode || !order.shippingAddress?.line1) {
    throw new AppError('Order is missing a complete shipping address', 400);
  }
}

/**
 * Idempotent Shiprocket shipment creation + optional AWB & pickup scheduling.
 * Never corrupts the order's paymentStatus or order.status if Shiprocket API fails.
 */
export async function createShipmentForOrder(
  orderId,
  {
    courierId = null,
    pickupLocation = null,
    autoAssignAwb = true,
    autoSchedulePickup = false,
    actorId = null,
    io = null,
    forceRetry = false,
    throwOnError = true,
  } = {}
) {
  const order = await Order.findById(orderId).populate('user', 'name email phone');
  validateOrderForShipment(order);

  const existingStatus = order.shipment?.shipmentStatus || 'not_created';
  if (
    order.shipment?.shipmentId &&
    !['not_created', 'creation_failed', 'cancelled'].includes(existingStatus)
  ) {
    return { order, idempotent: true, skipped: true };
  }

  // Guard against concurrent duplicate creation calls
  const idempotencyKey = `SR-${order.orderNumber}`;
  const locked = await Order.findOneAndUpdate(
    {
      _id: order._id,
      $or: [
        { 'shipment.shipmentStatus': { $exists: false } },
        { 'shipment.shipmentStatus': { $in: ['not_created', 'creation_failed', 'cancelled'] } },
        ...(forceRetry ? [{ 'shipment.shipmentStatus': 'pending' }] : []),
      ],
    },
    {
      $set: {
        'shipment.provider': 'shiprocket',
        'shipment.shipmentStatus': 'pending',
        'shipment.idempotencyKey': idempotencyKey,
      },
    },
    { new: true }
  );

  if (!locked) {
    const fresh = await Order.findById(order._id).populate('user', 'name email phone');
    return { order: fresh, idempotent: true, skipped: true };
  }

  const config = getShiprocketConfig();
  if (!config.configured) {
    order.shipment = {
      ...(order.shipment?.toObject?.() || order.shipment || {}),
      provider: 'shiprocket',
      shipmentStatus: 'creation_failed',
      lastError: 'Shiprocket credentials are not configured',
      idempotencyKey,
    };
    appendAudit(order, 'create_shipment', 'Skipped: Shiprocket credentials not configured', actorId, false);
    await order.save();
    if (throwOnError) {
      throw new AppError('Shiprocket credentials are not configured in backend environment', 503);
    }
    return { order, created: false, error: 'Shiprocket credentials are not configured' };
  }

  try {
    const { productMap, dimensions } = await calculatePackageMetrics(order);
    let payload = buildShiprocketAdhocPayload(order, productMap, dimensions, { pickupLocation });
    let srRes;
    try {
      srRes = await createAdhocShiprocketOrder(payload);
    } catch (createErr) {
      const msg = String(createErr.message || '').toLowerCase();
      if (!pickupLocation && (msg.includes('pickup') || msg.includes('address'))) {
        const locData = await getPickupLocations().catch(() => null);
        const locations = locData?.data?.shipping_address || locData?.shipping_address || [];
        const fallbackPickup = locations.find((l) => l.pickup_location)?.pickup_location;
        if (fallbackPickup && fallbackPickup !== payload.pickup_location) {
          payload = { ...payload, pickup_location: fallbackPickup };
          srRes = await createAdhocShiprocketOrder(payload);
        } else {
          throw createErr;
        }
      } else {
        throw createErr;
      }
    }

    const srOrderId = srRes?.order_id != null ? String(srRes.order_id) : null;
    const shipmentId = srRes?.shipment_id != null ? String(srRes.shipment_id) : null;
    if (!shipmentId) {
      throw new AppError(srRes?.message || 'Shiprocket did not return a shipment_id', 502);
    }

    const now = new Date();
    order.shipment = {
      ...(order.shipment?.toObject?.() || order.shipment || {}),
      provider: 'shiprocket',
      shiprocketOrderId: srOrderId,
      shipmentId,
      pickupLocation: payload.pickup_location,
      shipmentStatus: 'created',
      rawStatus: srRes?.status || 'NEW',
      rawStatusId: srRes?.status_code ?? 1,
      createdAt: now,
      lastTrackingUpdate: now,
      lastError: null,
      idempotencyKey,
      dimensions,
    };

    if (srRes?.awb_code) {
      order.shipment.awbCode = String(srRes.awb_code);
      order.shipment.courierName = srRes.courier_name || null;
      order.shipment.courierCompanyId = srRes.courier_company_id ? String(srRes.courier_company_id) : null;
      order.shipment.trackingUrl = `https://shiprocket.co/tracking/${srRes.awb_code}`;
      order.shipment.shipmentStatus = 'awb_assigned';
    }

    pushTrackingEvent(order.shipment, {
      status: 'Shipment Created',
      normalizedStatus: 'created',
      activity: `Shiprocket shipment ${shipmentId} created`,
      location: payload.pickup_location,
      timestamp: now,
      source: 'shiprocket_api',
    });
    appendAudit(order, 'create_shipment', `Created Shiprocket order ${srOrderId} / shipment ${shipmentId}`, actorId, true);

    if (autoAssignAwb && !order.shipment.awbCode) {
      try {
        await applyAwbAssignment(order, { shipmentId, courierId, actorId });
      } catch (awbErr) {
        order.shipment.lastError = `Shipment created, AWB pending: ${awbErr.message}`;
        appendAudit(order, 'assign_awb', awbErr.message, actorId, false);
      }
    }

    if (autoSchedulePickup && order.shipment.awbCode) {
      try {
        await applyPickupScheduling(order, { shipmentId, actorId });
      } catch (pickupErr) {
        order.shipment.lastError = `Pickup pending: ${pickupErr.message}`;
        appendAudit(order, 'schedule_pickup', pickupErr.message, actorId, false);
      }
    }

    if (isValidOrderTransition(order.status, 'processing')) {
      order.status = 'processing';
      order.statusHistory.push({
        status: 'processing',
        note: `Shiprocket shipment ${shipmentId} created`,
        updatedBy: actorId,
      });
    }

    await notifyShipmentMilestone(order, 'created', order.user?.email, order.user?.name);
    await order.save();
    emitOrderUpdate(io, order, { source: 'shiprocket', timeline: buildShipmentTimelineState(order) });
    return { order, created: true };
  } catch (err) {
    order.shipment = {
      ...(order.shipment?.toObject?.() || order.shipment || {}),
      provider: 'shiprocket',
      shipmentStatus: order.shipment?.shipmentId ? order.shipment.shipmentStatus : 'creation_failed',
      lastError: err.message,
      retryCount: (order.shipment?.retryCount || 0) + 1,
      idempotencyKey,
    };
    appendAudit(order, 'create_shipment', err.message, actorId, false);
    await order.save();
    if (throwOnError) throw err;
    return { order, created: false, error: err.message };
  }
}

async function applyAwbAssignment(order, { shipmentId, courierId = null, actorId = null }) {
  const awbRes = await assignShiprocketAwb({ shipmentId, courierId });
  const awbData = awbRes?.response?.data || awbRes?.data || awbRes;
  const awbCode = awbData?.awb_code ? String(awbData.awb_code) : null;
  if (!awbCode) {
    throw new AppError(awbRes?.message || awbData?.message || 'Shiprocket did not return an AWB code', 502);
  }

  const now = new Date();
  order.shipment.awbCode = awbCode;
  order.shipment.courierName = awbData.courier_name || order.shipment.courierName;
  order.shipment.courierCompanyId = awbData.courier_company_id
    ? String(awbData.courier_company_id)
    : order.shipment.courierCompanyId;
  order.shipment.trackingUrl = awbData.tracking_url || `https://shiprocket.co/tracking/${awbCode}`;
  order.shipment.shipmentStatus = shouldAdvanceShipmentStatus(order.shipment.shipmentStatus, 'awb_assigned')
    ? 'awb_assigned'
    : order.shipment.shipmentStatus;
  order.shipment.lastTrackingUpdate = now;
  order.shipment.lastError = null;
  if (awbData.estimated_delivery_date || awbData.etd) {
    const etd = new Date(awbData.estimated_delivery_date || awbData.etd);
    if (!Number.isNaN(etd.getTime())) {
      order.shipment.estimatedDeliveryDate = etd;
      order.estimatedDeliveryAt = etd;
    }
  }

  pushTrackingEvent(order.shipment, {
    status: 'AWB Assigned',
    normalizedStatus: 'awb_assigned',
    activity: `AWB ${awbCode} assigned via ${order.shipment.courierName || 'courier'}`,
    location: order.shipment.pickupLocation || '',
    timestamp: now,
    source: 'shiprocket_api',
  });
  appendAudit(order, 'assign_awb', `Assigned AWB ${awbCode} (${order.shipment.courierName || 'Auto'})`, actorId, true);
}

async function applyPickupScheduling(order, { shipmentId, pickupDate = null, actorId = null }) {
  const pickupRes = await scheduleShiprocketPickup({ shipmentIds: [shipmentId], pickupDate });
  const respData = pickupRes?.response || pickupRes;
  const now = new Date();

  order.shipment.pickupStatus = respData?.pickup_status || 'scheduled';
  order.shipment.pickupTokenNumber = respData?.pickup_token_number ? String(respData.pickup_token_number) : order.shipment.pickupTokenNumber;
  const scheduledRaw = respData?.pickup_scheduled_date || pickupDate || now;
  const scheduledDate = new Date(scheduledRaw);
  order.shipment.pickupScheduledDate = Number.isNaN(scheduledDate.getTime()) ? now : scheduledDate;

  if (shouldAdvanceShipmentStatus(order.shipment.shipmentStatus, 'ready_for_pickup')) {
    order.shipment.shipmentStatus = 'ready_for_pickup';
  }
  order.shipment.lastTrackingUpdate = now;
  order.shipment.lastError = null;

  pushTrackingEvent(order.shipment, {
    status: 'Pickup Scheduled',
    normalizedStatus: 'ready_for_pickup',
    activity: `Pickup scheduled${order.shipment.pickupTokenNumber ? ` (Token: ${order.shipment.pickupTokenNumber})` : ''}`,
    location: order.shipment.pickupLocation || '',
    timestamp: now,
    source: 'shiprocket_api',
  });
  appendAudit(order, 'schedule_pickup', 'Pickup scheduled with courier partner', actorId, true);
}

/**
 * Admin: Generate / assign AWB & courier for an existing Shiprocket shipment.
 */
export async function assignAwbForOrder(orderId, { courierId = null, actorId = null, io = null } = {}) {
  const order = await Order.findById(orderId).populate('user', 'name email phone');
  if (!order) throw new AppError('Order not found', 404);
  if (!order.shipment?.shipmentId) {
    throw new AppError('Create a Shiprocket shipment before assigning an AWB', 400);
  }
  if (order.shipment.shipmentStatus === 'cancelled') {
    throw new AppError('Cannot assign AWB to a cancelled shipment', 400);
  }

  await applyAwbAssignment(order, { shipmentId: order.shipment.shipmentId, courierId, actorId });
  await order.save();
  emitOrderUpdate(io, order, { source: 'shiprocket', timeline: buildShipmentTimelineState(order) });
  return order;
}

/**
 * Admin: Schedule or re-request pickup for an order's shipment.
 */
export async function schedulePickupForOrder(orderId, { pickupDate = null, actorId = null, io = null } = {}) {
  const order = await Order.findById(orderId).populate('user', 'name email phone');
  if (!order) throw new AppError('Order not found', 404);
  if (!order.shipment?.shipmentId) {
    throw new AppError('Create a Shiprocket shipment before scheduling pickup', 400);
  }
  if (!order.shipment?.awbCode) {
    throw new AppError('Generate/assign an AWB before scheduling pickup', 400);
  }
  if (['delivered', 'cancelled', 'rto_delivered'].includes(order.shipment.shipmentStatus)) {
    throw new AppError(`Cannot schedule pickup when shipment is ${order.shipment.shipmentStatus}`, 400);
  }

  await applyPickupScheduling(order, { shipmentId: order.shipment.shipmentId, pickupDate, actorId });

  if (isValidOrderTransition(order.status, 'packed')) {
    order.status = 'packed';
    order.statusHistory.push({
      status: 'packed',
      note: 'Packed and ready for courier pickup',
      updatedBy: actorId,
    });
  }

  await notifyShipmentMilestone(order, 'ready_for_pickup', order.user?.email, order.user?.name);
  await order.save();
  emitOrderUpdate(io, order, { source: 'shiprocket', timeline: buildShipmentTimelineState(order) });
  return order;
}

/**
 * Admin / System: Generate shipping label PDF URL for a shipment.
 */
export async function generateLabelForOrder(orderId, { actorId = null } = {}) {
  const order = await Order.findById(orderId);
  if (!order) throw new AppError('Order not found', 404);
  if (!order.shipment?.shipmentId) {
    throw new AppError('Shipment must exist before generating label', 400);
  }
  const labelRes = await generateShiprocketLabel({ shipmentIds: [order.shipment.shipmentId] });
  const labelUrl = labelRes?.label_url || labelRes?.response?.label_url || null;
  if (labelUrl) {
    order.shipment.labelUrl = labelUrl;
    appendAudit(order, 'generate_label', 'Generated shipping label URL', actorId, true);
    await order.save();
  }
  return { order, labelUrl, raw: labelRes };
}

/**
 * Apply normalized Shiprocket tracking payload (from webhook or manual refresh) to an Order.
 * Handles deduplication, out-of-order protection, notifications, and Socket.IO broadcasts.
 */
export async function applyTrackingUpdateToOrder(order, rawPayload, source = 'shiprocket_webhook', io = null) {
  if (!order) throw new AppError('Order not found', 404);
  if (!order.shipment) order.shipment = { provider: 'shiprocket', trackingHistory: [] };

  const statusId = rawPayload?.current_status_id ?? rawPayload?.shipment_status_id ?? null;
  const statusText = rawPayload?.current_status || rawPayload?.shipment_status || '';
  const scans = Array.isArray(rawPayload?.scans) ? rawPayload.scans : [];
  const latestScan = scans[scans.length - 1] || scans[0] || null;

  const incomingNormalized = normalizeShiprocketStatus({
    statusId,
    statusText,
    activity: latestScan?.activity || latestScan?.status || '',
  });

  // Merge scan events safely with deduplication
  let newEventsAdded = 0;
  for (const scan of scans) {
    const scanText = scan?.['sr-status-label'] || scan?.status || statusText;
    const scanNorm = normalizeShiprocketStatus({
      statusId: scan?.['sr-status'] ?? statusId,
      statusText: scanText,
      activity: scan?.activity || '',
    });
    const added = pushTrackingEvent(order.shipment, {
      status: scanText || incomingNormalized,
      normalizedStatus: scanNorm,
      rawStatusId: scan?.['sr-status'] ? Number(scan['sr-status']) : statusId ? Number(statusId) : null,
      activity: scan?.activity || scanText || 'Tracking update',
      location: scan?.location || '',
      timestamp: scan?.date || rawPayload?.current_timestamp || new Date(),
      source,
    });
    if (added) newEventsAdded += 1;
  }

  // If payload had no scans array, record the top-level event
  if (!scans.length && (statusText || statusId != null)) {
    const added = pushTrackingEvent(order.shipment, {
      status: statusText || incomingNormalized,
      normalizedStatus: incomingNormalized,
      rawStatusId: statusId != null ? Number(statusId) : null,
      activity: statusText || `Shipment ${incomingNormalized.replace(/_/g, ' ')}`,
      location: rawPayload?.location || '',
      timestamp: rawPayload?.current_timestamp || new Date(),
      source,
    });
    if (added) newEventsAdded += 1;
  }

  const prevStatus = order.shipment.shipmentStatus;
  let statusChanged = false;
  if (shouldAdvanceShipmentStatus(prevStatus, incomingNormalized)) {
    order.shipment.shipmentStatus = incomingNormalized;
    statusChanged = prevStatus !== incomingNormalized;
  }

  if (rawPayload?.awb && !order.shipment.awbCode) {
    order.shipment.awbCode = String(rawPayload.awb);
  }
  if (rawPayload?.courier_name) {
    order.shipment.courierName = String(rawPayload.courier_name);
  }
  if (rawPayload?.track_url) {
    order.shipment.trackingUrl = String(rawPayload.track_url);
  } else if (order.shipment.awbCode && !order.shipment.trackingUrl) {
    order.shipment.trackingUrl = `https://shiprocket.co/tracking/${order.shipment.awbCode}`;
  }

  const etdRaw = rawPayload?.etd || rawPayload?.edd;
  if (etdRaw) {
    const etd = new Date(etdRaw);
    if (!Number.isNaN(etd.getTime())) {
      order.shipment.estimatedDeliveryDate = etd;
      order.estimatedDeliveryAt = etd;
    }
  }

  const now = new Date();
  order.shipment.rawStatus = statusText || order.shipment.rawStatus;
  if (statusId != null && Number.isFinite(Number(statusId))) {
    order.shipment.rawStatusId = Number(statusId);
  }
  order.shipment.lastTrackingUpdate = now;
  if (source === 'shiprocket_webhook') {
    order.shipment.lastWebhookEventAt = now;
  }

  // Sync high-level Order.status safely along valid transitions (never mixes payment/refund statuses)
  const targetOrderStatus = mapShipmentToOrderStatus(order.shipment.shipmentStatus, order.status);
  if (targetOrderStatus && targetOrderStatus !== order.status && isValidOrderTransition(order.status, targetOrderStatus)) {
    order.status = targetOrderStatus;
    order.statusHistory.push({
      status: targetOrderStatus,
      note: `Shiprocket update: ${(statusText || order.shipment.shipmentStatus).replace(/_/g, ' ')}`,
    });
    if (targetOrderStatus === 'dispatched' && !order.dispatchedAt) order.dispatchedAt = now;
    if (targetOrderStatus === 'out-for-delivery' && !order.outForDeliveryAt) order.outForDeliveryAt = now;
    if (targetOrderStatus === 'delivered' && !order.deliveredAt) order.deliveredAt = now;
  }

  if (statusChanged) {
    await notifyShipmentMilestone(order, order.shipment.shipmentStatus, order.user?.email, order.user?.name);
  }

  await order.save();

  if (statusChanged || newEventsAdded > 0) {
    emitOrderUpdate(io, order, {
      source,
      newEventsAdded,
      timeline: buildShipmentTimelineState(order),
    });
  }

  return { order, statusChanged, newEventsAdded };
}

/**
 * Fallback manual tracking refresh from Shiprocket Tracking API.
 */
export async function refreshTrackingForOrder(orderId, { actorId = null, io = null } = {}) {
  const order = await Order.findById(orderId).populate('user', 'name email phone');
  if (!order) throw new AppError('Order not found', 404);
  if (!order.shipment?.awbCode && !order.shipment?.shipmentId) {
    throw new AppError('No AWB or Shiprocket shipment ID associated with this order', 400);
  }

  const apiRes = order.shipment.awbCode
    ? await trackShiprocketByAwb(order.shipment.awbCode)
    : await trackShiprocketByShipmentId(order.shipment.shipmentId);

  const trackData = apiRes?.tracking_data || apiRes;
  const summary = Array.isArray(trackData?.shipment_track) ? trackData.shipment_track[0] : trackData?.shipment_track || {};
  const activities = Array.isArray(trackData?.shipment_track_activities) ? trackData.shipment_track_activities : [];

  const normalizedPayload = {
    awb: summary?.awb_code || order.shipment.awbCode,
    courier_name: summary?.courier_name || order.shipment.courierName,
    current_status: summary?.current_status || trackData?.shipment_status || '',
    current_status_id: trackData?.shipment_status ?? summary?.current_status_id ?? null,
    etd: trackData?.etd || summary?.edd || null,
    track_url: trackData?.track_url || null,
    scans: activities.map((act) => ({
      date: act.date,
      status: act.status || act['sr-status-label'] || '',
      'sr-status': act['sr-status'],
      'sr-status-label': act['sr-status-label'],
      activity: act.activity || act.status || '',
      location: act.location || '',
    })),
  };

  appendAudit(order, 'refresh_tracking', 'Manual tracking refresh from Shiprocket API', actorId, true);
  return applyTrackingUpdateToOrder(order, normalizedPayload, 'shiprocket_api', io);
}

/**
 * Cancel an eligible shipment on Shiprocket without touching paymentStatus/refunds.
 */
export async function cancelShipmentForOrder(orderId, { reason = 'Cancelled by admin', actorId = null, io = null } = {}) {
  const order = await Order.findById(orderId).populate('user', 'name email phone');
  if (!order) throw new AppError('Order not found', 404);
  if (!order.shipment?.shipmentId && !order.shipment?.shiprocketOrderId) {
    throw new AppError('No Shiprocket shipment exists for this order', 400);
  }

  const currentShipStatus = order.shipment.shipmentStatus;
  if (currentShipStatus === 'cancelled') {
    return { order, idempotent: true };
  }
  const nonCancellable = ['delivered', 'rto_delivered', 'lost_damaged'];
  if (nonCancellable.includes(currentShipStatus)) {
    throw new AppError(`Cannot cancel shipment with status "${currentShipStatus}"`, 400);
  }

  if (order.shipment.awbCode) {
    await cancelShiprocketShipmentAwbs([order.shipment.awbCode]).catch(async (err) => {
      if (order.shipment.shiprocketOrderId) {
        await cancelShiprocketOrders([order.shipment.shiprocketOrderId]);
      } else {
        throw err;
      }
    });
  } else if (order.shipment.shiprocketOrderId) {
    await cancelShiprocketOrders([order.shipment.shiprocketOrderId]);
  }

  const now = new Date();
  order.shipment.shipmentStatus = 'cancelled';
  order.shipment.pickupStatus = 'cancelled';
  order.shipment.lastTrackingUpdate = now;
  order.shipment.lastError = null;

  pushTrackingEvent(order.shipment, {
    status: 'Cancelled',
    normalizedStatus: 'cancelled',
    activity: reason || 'Shipment cancelled by administrator',
    location: '',
    timestamp: now,
    source: 'admin',
  });
  appendAudit(order, 'cancel_shipment', reason || 'Shipment cancelled', actorId, true);

  // Never automatically refund paymentStatus on shipment cancellation
  await notifyShipmentMilestone(order, 'cancelled', order.user?.email, order.user?.name);
  await order.save();
  emitOrderUpdate(io, order, { source: 'shiprocket', timeline: buildShipmentTimelineState(order) });
  return { order, cancelled: true };
}

/**
 * Create a reverse pickup shipment in Shiprocket for an approved ReturnRequest.
 * Keeps ReturnRequest.status / refundStatus separate from reverseShipment tracking.
 */
export async function createReverseShipmentForReturn(returnId, { courierId = null, actorId = null, io = null } = {}) {
  const ret = await ReturnRequest.findById(returnId)
    .populate('user', 'name email phone')
    .populate('order');
  if (!ret) throw new AppError('Return request not found', 404);
  if (!['approved', 'pickup-scheduled'].includes(ret.status)) {
    throw new AppError(`Return request must be approved before creating reverse shipment (current: ${ret.status})`, 400);
  }
  if (ret.reverseShipment?.shipmentId && ret.reverseShipment.shipmentStatus !== 'creation_failed') {
    return { returnRequest: ret, idempotent: true };
  }

  const config = getShiprocketConfig();
  if (!config.configured) {
    throw new AppError('Shiprocket credentials are not configured in backend environment', 503);
  }

  const order = ret.order;
  const addr = order?.shippingAddress || {};
  const { firstName, lastName } = splitName(addr.fullName || ret.user?.name);
  const customerPhone = String(addr.phone || ret.user?.phone || '9800000000').replace(/\D/g, '').slice(-10) || '9800000000';

  const warehouseName = (process.env.SHIPROCKET_WAREHOUSE_NAME || 'FlashShop Warehouse').trim();
  const { firstName: whFirst, lastName: whLast } = splitName(warehouseName);

  const payload = {
    order_id: ret.requestNumber,
    order_date: formatShiprocketDate(ret.createdAt || new Date()),
    pickup_customer_name: firstName,
    pickup_last_name: lastName,
    pickup_address: addr.line1 || 'Customer Address',
    pickup_address_2: addr.line2 || '',
    pickup_city: addr.city || '',
    pickup_state: addr.state || '',
    pickup_pincode: String(addr.pincode || ''),
    pickup_email: ret.user?.email || 'customer@flashshop.com',
    pickup_phone: customerPhone,
    pickup_is_ad_hoc: 1,
    shipping_customer_name: whFirst,
    shipping_last_name: whLast,
    shipping_address: (process.env.SHIPROCKET_WAREHOUSE_ADDRESS || 'Plot 12, Logistics Park').trim(),
    shipping_city: (process.env.SHIPROCKET_WAREHOUSE_CITY || 'Mumbai').trim(),
    shipping_state: (process.env.SHIPROCKET_WAREHOUSE_STATE || 'Maharashtra').trim(),
    shipping_pincode: (process.env.SHIPROCKET_WAREHOUSE_PINCODE || config.pickupPincode).trim(),
    shipping_email: (process.env.SHIPROCKET_WAREHOUSE_EMAIL || 'logistics@flashshop.com').trim(),
    shipping_phone: (process.env.SHIPROCKET_WAREHOUSE_PHONE || '9800000000').trim(),
    order_items: (ret.items || []).map((item, idx) => ({
      name: item.name,
      sku: `RET-${String(item.product || idx).slice(-8).toUpperCase()}`,
      units: item.quantity,
      selling_price: Number(item.price),
    })),
    payment_method: 'Prepaid',
    sub_total: Number(ret.refundAmount || order?.totalPrice || 0),
    length: order?.shipment?.dimensions?.lengthCm || 15,
    breadth: order?.shipment?.dimensions?.breadthCm || 12,
    height: order?.shipment?.dimensions?.heightCm || 10,
    weight: order?.shipment?.dimensions?.weightKg || 0.5,
  };

  try {
    const srRes = await createShiprocketReturnOrder(payload);
    const shipmentId = srRes?.shipment_id != null ? String(srRes.shipment_id) : null;
    const srOrderId = srRes?.order_id != null ? String(srRes.order_id) : null;
    if (!shipmentId) {
      throw new AppError(srRes?.message || 'Shiprocket did not return a reverse shipment_id', 502);
    }

    const now = new Date();
    ret.reverseShipment = {
      provider: 'shiprocket',
      shiprocketOrderId: srOrderId,
      shipmentId,
      awbCode: srRes?.awb_code ? String(srRes.awb_code) : null,
      courierName: srRes?.courier_name || null,
      courierCompanyId: srRes?.courier_company_id ? String(srRes.courier_company_id) : null,
      trackingUrl: srRes?.awb_code ? `https://shiprocket.co/tracking/${srRes.awb_code}` : null,
      shipmentStatus: 'created',
      pickupScheduledDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
      lastTrackingUpdate: now,
      lastError: null,
      trackingHistory: [
        {
          status: 'Reverse Shipment Created',
          normalizedStatus: 'created',
          activity: `Reverse pickup order ${ret.requestNumber} created on Shiprocket`,
          location: addr.city || '',
          timestamp: now,
          eventHash: computeTrackingEventHash({ status: 'Reverse Shipment Created', timestamp: now }),
        },
      ],
    };

    if (!ret.reverseShipment.awbCode) {
      try {
        const awbRes = await assignShiprocketAwb({ shipmentId, courierId });
        const awbData = awbRes?.response?.data || awbRes?.data || awbRes;
        if (awbData?.awb_code) {
          ret.reverseShipment.awbCode = String(awbData.awb_code);
          ret.reverseShipment.courierName = awbData.courier_name || null;
          ret.reverseShipment.courierCompanyId = awbData.courier_company_id ? String(awbData.courier_company_id) : null;
          ret.reverseShipment.trackingUrl = `https://shiprocket.co/tracking/${awbData.awb_code}`;
          ret.reverseShipment.shipmentStatus = 'pickup_scheduled';
        }
      } catch (awbErr) {
        ret.reverseShipment.lastError = `Reverse shipment created, AWB pending: ${awbErr.message}`;
      }
    }

    ret.status = 'pickup-scheduled';
    ret.refundStatus = 'Pickup Scheduled';
    ret.pickupScheduledAt = ret.reverseShipment.pickupScheduledDate;
    ret.timeline.push({
      status: 'pickup-scheduled',
      refundStatus: 'Pickup Scheduled',
      note: `Shiprocket reverse pickup created (${ret.reverseShipment.awbCode || shipmentId})`,
      actor: actorId,
    });
    await ret.save();

    await Notification.create({
      user: ret.user?._id || ret.user,
      title: `Return pickup scheduled — ${ret.requestNumber}`,
      message: `Courier reverse pickup scheduled${ret.reverseShipment.awbCode ? ` (AWB: ${ret.reverseShipment.awbCode})` : ''}.`,
      type: 'order',
      link: '/dashboard/returns',
    });

    if (order) emitOrderUpdate(io, order);
    return { returnRequest: ret, created: true };
  } catch (err) {
    ret.reverseShipment = {
      ...(ret.reverseShipment?.toObject?.() || ret.reverseShipment || {}),
      provider: 'shiprocket',
      shipmentStatus: 'creation_failed',
      lastError: err.message,
    };
    await ret.save();
    throw err;
  }
}
