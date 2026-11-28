import crypto from 'crypto';
import Order from '../models/Order.js';
import ReturnRequest from '../models/ReturnRequest.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import {
  authenticateShiprocket,
  checkCourierServiceability,
  getPickupLocations,
  getShiprocketConfig,
  trackShiprocketByAwb,
  trackShiprocketByShipmentId,
} from '../services/shiprocketService.js';
import {
  createShipmentForOrder,
  assignAwbForOrder,
  schedulePickupForOrder,
  generateLabelForOrder,
  refreshTrackingForOrder,
  cancelShipmentForOrder,
  applyTrackingUpdateToOrder,
  calculatePackageMetrics,
  createReverseShipmentForReturn,
} from '../services/shipmentOrchestrator.js';
import {
  buildShipmentTimelineState,
  normalizeShiprocketStatus,
  computeTrackingEventHash,
} from '../services/shiprocketStatusMapper.js';
import { emitOrderUpdate } from '../services/deliveryService.js';

function timingSafeEquals(a = '', b = '') {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** GET /shiprocket/config — non-sensitive Shiprocket status for Admin UI. */
export const getShiprocketStatusConfig = (req, res) => {
  const cfg = getShiprocketConfig();
  res.json({
    success: true,
    configured: cfg.configured,
    demoMode: cfg.demoMode,
    baseUrl: cfg.baseUrl,
    pickupLocation: cfg.pickupLocation,
    pickupPincode: cfg.pickupPincode,
    autoCreate: cfg.autoCreate,
    webhookSecured: Boolean(cfg.webhookToken),
  });
};

/** POST /shiprocket/auth — verify & refresh Shiprocket API token (never returns raw token). */
export const verifyShiprocketAuth = catchAsync(async (req, res) => {
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const authResult = await authenticateShiprocket({ forceRefresh });
  res.json({
    success: true,
    message: authResult.cached ? 'Using valid cached Shiprocket session' : 'Authenticated with Shiprocket API',
    cached: authResult.cached,
    expiresAt: authResult.expiresAt,
  });
});

/** GET /shiprocket/pickup-locations */
export const listPickupLocations = catchAsync(async (req, res) => {
  const data = await getPickupLocations();
  const locations = data?.data?.shipping_address || data?.shipping_address || [];
  res.json({ success: true, locations });
});

/** GET /shiprocket/serviceability & /shiprocket/shipping-rates */
export const getServiceabilityAndRates = catchAsync(async (req, res, next) => {
  const config = getShiprocketConfig();
  let {
    orderId,
    pickup_postcode: pickupPostcode,
    delivery_postcode: deliveryPostcode,
    weight,
    cod,
    declared_value: declaredValue,
    length,
    breadth,
    height,
    is_return: isReturn = 0,
  } = req.query;

  if (orderId) {
    const order = await Order.findById(orderId).lean();
    if (!order) return next(new AppError('Order not found', 404));
    const { dimensions } = await calculatePackageMetrics(order);
    pickupPostcode = pickupPostcode || config.pickupPincode;
    deliveryPostcode = deliveryPostcode || order.shippingAddress?.pincode;
    weight = weight || dimensions.weightKg;
    cod = cod !== undefined ? cod : order.paymentMethod === 'cod' ? 1 : 0;
    declaredValue = declaredValue || order.totalPrice;
    length = length || dimensions.lengthCm;
    breadth = breadth || dimensions.breadthCm;
    height = height || dimensions.heightCm;
  } else {
    pickupPostcode = pickupPostcode || config.pickupPincode;
  }

  if (!pickupPostcode || !deliveryPostcode) {
    return next(new AppError('pickup_postcode and delivery_postcode (or orderId) are required', 400));
  }

  const resData = await checkCourierServiceability({
    pickupPostcode,
    deliveryPostcode,
    weight: Number(weight) || 0.5,
    cod: Number(cod) ? 1 : 0,
    declaredValue: declaredValue ? Number(declaredValue) : undefined,
    length: length ? Number(length) : undefined,
    breadth: breadth ? Number(breadth) : undefined,
    height: height ? Number(height) : undefined,
    isReturn: Number(isReturn) ? 1 : 0,
  });

  const couriers = (resData?.data?.available_courier_companies || []).map((c) => ({
    courierCompanyId: c.courier_company_id,
    courierName: c.courier_name,
    rate: c.rate,
    freightCharge: c.freight_charge,
    codCharges: c.cod_charges,
    estimatedDeliveryDays: c.estimated_delivery_days,
    etd: c.etd,
    rating: c.rating,
    isSurface: c.is_surface,
    recommended: c.courier_company_id === resData?.data?.recommended_courier_company_id,
  }));

  res.json({
    success: true,
    pickupPostcode: String(pickupPostcode),
    deliveryPostcode: String(deliveryPostcode),
    recommendedCourierId: resData?.data?.recommended_courier_company_id || null,
    couriers,
  });
});

/** POST /shiprocket/create-shipment — manual or retry shipment creation. */
export const createShipment = catchAsync(async (req, res, next) => {
  const {
    orderId,
    courierId = null,
    pickupLocation = null,
    autoAssignAwb = true,
    autoSchedulePickup = false,
    forceRetry = true,
  } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));

  const result = await createShipmentForOrder(orderId, {
    courierId,
    pickupLocation,
    autoAssignAwb,
    autoSchedulePickup,
    forceRetry,
    actorId: req.user._id,
    io: req.app.get('io'),
    throwOnError: true,
  });

  res.status(result.created ? 201 : 200).json({
    success: true,
    idempotent: Boolean(result.idempotent),
    order: result.order,
    shipment: result.order.shipment,
    timeline: buildShipmentTimelineState(result.order),
  });
});

/** POST /shiprocket/generate-awb — assign courier & generate AWB for an existing shipment. */
export const generateAwb = catchAsync(async (req, res, next) => {
  const { orderId, courierId = null } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));

  const order = await assignAwbForOrder(orderId, {
    courierId,
    actorId: req.user._id,
    io: req.app.get('io'),
  });

  res.json({
    success: true,
    order,
    shipment: order.shipment,
    timeline: buildShipmentTimelineState(order),
  });
});

/** POST /shiprocket/schedule-pickup */
export const schedulePickup = catchAsync(async (req, res, next) => {
  const { orderId, pickupDate = null } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));

  const order = await schedulePickupForOrder(orderId, {
    pickupDate,
    actorId: req.user._id,
    io: req.app.get('io'),
  });

  res.json({
    success: true,
    order,
    shipment: order.shipment,
    timeline: buildShipmentTimelineState(order),
  });
});

/** POST /shiprocket/generate-label */
export const generateLabel = catchAsync(async (req, res, next) => {
  const { orderId } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));

  const result = await generateLabelForOrder(orderId, { actorId: req.user._id });
  res.json({
    success: true,
    labelUrl: result.labelUrl,
    shipment: result.order.shipment,
  });
});

/** POST /shiprocket/cancel-shipment */
export const cancelShipment = catchAsync(async (req, res, next) => {
  const { orderId, reason = 'Cancelled by admin' } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));

  const result = await cancelShipmentForOrder(orderId, {
    reason,
    actorId: req.user._id,
    io: req.app.get('io'),
  });

  res.json({
    success: true,
    idempotent: Boolean(result.idempotent),
    order: result.order,
    shipment: result.order.shipment,
    timeline: buildShipmentTimelineState(result.order),
  });
});

/** POST /shiprocket/refresh-tracking/:orderId — manual fallback refresh from Shiprocket API. */
export const refreshTracking = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.orderId).select('user assignedAgent');
  if (!order) return next(new AppError('Order not found', 404));

  const isOwner = String(order.user) === String(req.user._id);
  const isStaff = ['admin', 'manager'].includes(req.user.role);
  if (!isOwner && !isStaff) {
    return next(new AppError('You do not have access to refresh tracking for this order', 403));
  }

  const result = await refreshTrackingForOrder(req.params.orderId, {
    actorId: req.user._id,
    io: req.app.get('io'),
  });

  res.json({
    success: true,
    statusChanged: result.statusChanged,
    newEventsAdded: result.newEventsAdded,
    shipment: result.order.shipment,
    timeline: buildShipmentTimelineState(result.order),
  });
});

/** GET /shiprocket/track/:orderId — customer & admin shipment tracking endpoint. */
export const getShiprocketTracking = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.orderId)
    .populate('user', 'name email')
    .select('-deliveryOtp.codeHash');
  if (!order) return next(new AppError('Order not found', 404));

  const isOwner = String(order.user?._id || order.user) === String(req.user._id);
  const isAgent = order.assignedAgent && String(order.assignedAgent) === String(req.user._id);
  const isStaff = ['admin', 'manager'].includes(req.user.role);
  if (!isOwner && !isAgent && !isStaff) {
    return next(new AppError('You do not have access to track this order', 403));
  }

  res.json({
    success: true,
    tracking: {
      orderId: order._id,
      orderNumber: order.orderNumber,
      orderDate: order.createdAt,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      totalPrice: order.totalPrice,
      items: order.items,
      shippingAddress: order.shippingAddress,
      estimatedDeliveryAt: order.shipment?.estimatedDeliveryDate || order.estimatedDeliveryAt,
      shipment: order.shipment || null,
      timeline: buildShipmentTimelineState(order),
      statusHistory: order.statusHistory || [],
    },
  });
});

/**
 * POST /shiprocket/webhook — Official Shiprocket Webhook Receiver
 * Verifies x-api-key header when SHIPROCKET_WEBHOOK_TOKEN is configured.
 */
export const handleShiprocketWebhook = catchAsync(async (req, res, next) => {
  const config = getShiprocketConfig();
  if (config.webhookToken) {
    const incomingKey = req.get('x-api-key') || '';
    if (!incomingKey || !timingSafeEquals(incomingKey, config.webhookToken)) {
      console.warn('⚠️ Rejected Shiprocket webhook with invalid x-api-key');
      return next(new AppError('Unauthorized webhook request', 401));
    }
  }

  const payload = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return next(new AppError('Invalid webhook payload structure', 400));
  }

  const awb = payload.awb || payload.awb_code || '';
  const shipmentId = payload.shipment_id != null ? String(payload.shipment_id) : '';
  const srOrderId = payload.sr_order_id != null ? String(payload.sr_order_id) : '';
  const merchantOrderId = payload.order_id != null ? String(payload.order_id) : '';

  if (!awb && !shipmentId && !srOrderId && !merchantOrderId) {
    return next(new AppError('Webhook payload must contain awb, shipment_id, sr_order_id, or order_id', 400));
  }

  // Build safe lookup clauses
  const orderOr = [];
  if (awb) orderOr.push({ 'shipment.awbCode': String(awb) });
  if (shipmentId) orderOr.push({ 'shipment.shipmentId': shipmentId });
  if (srOrderId) orderOr.push({ 'shipment.shiprocketOrderId': srOrderId });
  if (merchantOrderId) orderOr.push({ orderNumber: merchantOrderId });

  const isReturnFlag = Number(payload.is_return) === 1 || String(merchantOrderId).startsWith('RET-');

  if (!isReturnFlag && orderOr.length) {
    const order = await Order.findOne({ $or: orderOr }).populate('user', 'name email phone');
    if (order) {
      const result = await applyTrackingUpdateToOrder(order, payload, 'shiprocket_webhook', req.app.get('io'));
      return res.status(200).json({
        success: true,
        matched: 'order',
        orderNumber: order.orderNumber,
        shipmentStatus: result.order.shipment?.shipmentStatus,
        statusChanged: result.statusChanged,
        newEventsAdded: result.newEventsAdded,
      });
    }
  }

  // Try matching ReturnRequest reverse shipment
  const returnOr = [];
  if (awb) returnOr.push({ 'reverseShipment.awbCode': String(awb) });
  if (shipmentId) returnOr.push({ 'reverseShipment.shipmentId': shipmentId });
  if (srOrderId) returnOr.push({ 'reverseShipment.shiprocketOrderId': srOrderId });
  if (merchantOrderId) returnOr.push({ requestNumber: merchantOrderId });

  if (returnOr.length) {
    const ret = await ReturnRequest.findOne({ $or: returnOr }).populate('order');
    if (ret) {
      const normalized = normalizeShiprocketStatus({
        statusId: payload.current_status_id ?? payload.shipment_status_id,
        statusText: payload.current_status || payload.shipment_status || '',
      });
      const now = new Date();
      if (!ret.reverseShipment) ret.reverseShipment = { provider: 'shiprocket', trackingHistory: [] };
      ret.reverseShipment.shipmentStatus = normalized;
      if (awb && !ret.reverseShipment.awbCode) ret.reverseShipment.awbCode = String(awb);
      if (payload.courier_name) ret.reverseShipment.courierName = String(payload.courier_name);
      ret.reverseShipment.lastTrackingUpdate = now;

      const eventHash = computeTrackingEventHash({
        status: payload.current_status || normalized,
        activity: payload.current_status || normalized,
        location: payload.location || '',
        timestamp: payload.current_timestamp || now,
      });
      const history = ret.reverseShipment.trackingHistory || [];
      if (!history.some((h) => h.eventHash === eventHash)) {
        history.push({
          status: payload.current_status || normalized,
          normalizedStatus: normalized,
          activity: payload.current_status || `Reverse shipment ${normalized.replace(/_/g, ' ')}`,
          location: payload.location || '',
          timestamp: payload.current_timestamp ? new Date(payload.current_timestamp) : now,
          eventHash,
        });
        ret.reverseShipment.trackingHistory = history;
      }

      if (normalized === 'delivered' && ret.status === 'pickup-scheduled') {
        ret.status = 'product-received';
        ret.refundStatus = 'Product Received';
        ret.receivedAt = now;
        ret.timeline.push({
          status: 'product-received',
          refundStatus: 'Product Received',
          note: 'Reverse shipment delivered to warehouse via Shiprocket webhook',
        });
      }

      await ret.save();
      if (ret.order) emitOrderUpdate(req.app.get('io'), ret.order);
      return res.status(200).json({
        success: true,
        matched: 'return',
        requestNumber: ret.requestNumber,
        reverseShipmentStatus: ret.reverseShipment.shipmentStatus,
      });
    }
  }

  return res.status(200).json({
    success: true,
    matched: null,
    message: 'Webhook received; no matching order or return record found',
  });
});

/** POST /shiprocket/returns/:returnId/reverse-shipment */
export const createReverseShipment = catchAsync(async (req, res) => {
  const { courierId = null } = req.body || {};
  const result = await createReverseShipmentForReturn(req.params.returnId, {
    courierId,
    actorId: req.user._id,
    io: req.app.get('io'),
  });
  res.status(result.created ? 201 : 200).json({
    success: true,
    idempotent: Boolean(result.idempotent),
    returnRequest: result.returnRequest,
  });
});

/** POST /shiprocket/returns/:returnId/refresh-tracking */
export const refreshReverseTracking = catchAsync(async (req, res, next) => {
  const ret = await ReturnRequest.findById(req.params.returnId);
  if (!ret) return next(new AppError('Return request not found', 404));
  const isOwner = String(ret.user) === String(req.user._id);
  if (!isOwner && !['admin', 'manager'].includes(req.user.role)) {
    return next(new AppError('Unauthorized', 403));
  }
  if (!ret.reverseShipment?.awbCode && !ret.reverseShipment?.shipmentId) {
    return next(new AppError('No reverse shipment tracking ID available', 400));
  }

  const apiRes = ret.reverseShipment.awbCode
    ? await trackShiprocketByAwb(ret.reverseShipment.awbCode)
    : await trackShiprocketByShipmentId(ret.reverseShipment.shipmentId);

  const trackData = apiRes?.tracking_data || apiRes;
  const summary = Array.isArray(trackData?.shipment_track) ? trackData.shipment_track[0] : trackData?.shipment_track || {};
  const normalized = normalizeShiprocketStatus({
    statusId: trackData?.shipment_status ?? summary?.current_status_id,
    statusText: summary?.current_status || '',
  });
  ret.reverseShipment.shipmentStatus = normalized;
  ret.reverseShipment.lastTrackingUpdate = new Date();
  await ret.save();

  res.json({ success: true, returnRequest: ret });
});

/* ---------------- ADMIN SHIPMENT MANAGEMENT PANEL ---------------- */

/** GET /admin/shipments — overview metrics + searchable, filterable, sortable, paginated shipments. */
export const getAdminShipments = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  const {
    search = '',
    shipmentStatus = '',
    paymentStatus = '',
    paymentMethod = '',
    courierName = '',
    sortBy = 'createdAt',
    sortOrder = 'desc',
    onlyShipments = '',
  } = req.query;

  const filter = {};
  if (onlyShipments === 'true') {
    filter['shipment.shipmentId'] = { $ne: null };
  }
  if (shipmentStatus) {
    if (shipmentStatus === 'not_created') {
      filter.$or = [
        { 'shipment.shipmentStatus': 'not_created' },
        { 'shipment.shipmentStatus': { $exists: false } },
      ];
    } else {
      filter['shipment.shipmentStatus'] = shipmentStatus;
    }
  }
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  if (paymentMethod) filter.paymentMethod = paymentMethod;
  if (courierName) {
    const escaped = String(courierName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter['shipment.courierName'] = { $regex: escaped, $options: 'i' };
  }
  if (search && String(search).trim()) {
    const kw = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchOr = [
      { orderNumber: { $regex: kw, $options: 'i' } },
      { 'shipment.awbCode': { $regex: kw, $options: 'i' } },
      { 'shipment.shipmentId': { $regex: kw, $options: 'i' } },
      { 'shipment.shiprocketOrderId': { $regex: kw, $options: 'i' } },
      { 'shippingAddress.fullName': { $regex: kw, $options: 'i' } },
      { 'shippingAddress.phone': { $regex: kw, $options: 'i' } },
    ];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
      delete filter.$or;
    } else {
      filter.$or = searchOr;
    }
  }

  const sortMap = {
    createdAt: 'createdAt',
    totalPrice: 'totalPrice',
    shipmentStatus: 'shipment.shipmentStatus',
    estimatedDeliveryDate: 'shipment.estimatedDeliveryDate',
  };
  const sortField = sortMap[sortBy] || 'createdAt';
  const sortDir = sortOrder === 'asc' ? 1 : -1;

  const [orders, total, statusAgg, returnedCount] = await Promise.all([
    Order.find(filter)
      .populate('user', 'name email phone')
      .select('-deliveryOtp.codeHash')
      .sort({ [sortField]: sortDir })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
    Order.aggregate([
      {
        $group: {
          _id: { $ifNull: ['$shipment.shipmentStatus', 'not_created'] },
          count: { $sum: 1 },
        },
      },
    ]),
    ReturnRequest.countDocuments({ status: { $nin: ['cancelled', 'rejected'] } }),
  ]);

  const counts = Object.fromEntries(statusAgg.map((s) => [s._id, s.count]));
  const countOf = (...keys) => keys.reduce((acc, k) => acc + (counts[k] || 0), 0);

  const overview = {
    totalShipments: countOf(
      'pending',
      'created',
      'awb_assigned',
      'pickup_scheduled',
      'pickup_queued',
      'ready_for_pickup',
      'picked_up',
      'in_transit',
      'reached_destination_hub',
      'out_for_delivery',
      'delivered',
      'pickup_failed',
      'delivery_failed',
      'delayed',
      'rto_initiated',
      'rto_delivered',
      'cancelled',
      'lost_damaged'
    ),
    pendingShipments: countOf('not_created', 'pending', 'created', 'awb_assigned', 'creation_failed'),
    readyForPickup: countOf('pickup_scheduled', 'pickup_queued', 'ready_for_pickup'),
    pickedUp: countOf('picked_up'),
    inTransit: countOf('in_transit', 'reached_destination_hub', 'delayed'),
    outForDelivery: countOf('out_for_delivery'),
    delivered: countOf('delivered'),
    failedDeliveries: countOf('pickup_failed', 'delivery_failed', 'lost_damaged'),
    cancelledShipments: countOf('cancelled'),
    returnedShipments: countOf('rto_initiated', 'rto_delivered') + returnedCount,
  };

  res.json({
    success: true,
    overview,
    shipments: orders,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

/** GET /admin/shipments/:orderId — single order shipment detail + audit & tracking history. */
export const getAdminShipmentByOrder = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.orderId)
    .populate('user', 'name email phone')
    .populate('assignedAgent', 'name email phone')
    .select('-deliveryOtp.codeHash');
  if (!order) return next(new AppError('Order not found', 404));

  res.json({
    success: true,
    order,
    shipment: order.shipment || null,
    timeline: buildShipmentTimelineState(order),
  });
});
