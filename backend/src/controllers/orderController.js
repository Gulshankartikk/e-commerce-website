import Order, { ORDER_STATUSES } from '../models/Order.js';
import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import Notification from '../models/Notification.js';
import DeliveryAgent from '../models/DeliveryAgent.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryLocation from '../models/DeliveryLocation.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { computeTotals } from './cartController.js';
import { generateInvoicePDF } from '../utils/invoice.js';
import { sendEmail, emailTemplate } from '../utils/sendEmail.js';
import { isValidOrderTransition, emitOrderUpdate } from '../services/deliveryService.js';
import { issueDeliveryOtp } from '../services/otpService.js';
import { getShiprocketConfig } from '../services/shiprocketService.js';
import { createShipmentForOrder, cancelShipmentForOrder } from '../services/shipmentOrchestrator.js';
import { buildShipmentTimelineState } from '../services/shiprocketStatusMapper.js';

const CART_POPULATE = { path: 'items.product', select: 'name slug price mrp images stock isActive' };

/** Generate a human-friendly unique order number, e.g. FS-M3K9F2-8341. */
const makeOrderNumber = () =>
  `FS-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

/**
 * Build an order document from the user's cart (shared by COD + payment flows).
 * Validates stock, prices from DB, and coupon — never trusts client totals.
 */
export const buildOrderFromCart = async (user, { addressId, deliveryOption = 'standard', paymentMethod }) => {
  const cart = await Cart.findOne({ user: user._id }).populate(CART_POPULATE);
  const active = cart?.items.filter((i) => !i.savedForLater && i.product && i.product.isActive) || [];
  if (!active.length) throw new AppError('Your cart is empty', 400);

  const address = typeof user.addresses?.id === 'function'
    ? user.addresses.id(addressId)
    : Array.isArray(user.addresses)
    ? user.addresses.find((a) => String(a._id) === String(addressId))
    : null;
  if (!address) throw new AppError('Please select a valid delivery address', 400);

  // Stock validation
  for (const item of active) {
    if (item.quantity > item.product.stock) {
      throw new AppError(`"${item.product.name}" has only ${item.product.stock} left in stock`, 400);
    }
  }

  const totals = computeTotals(cart, deliveryOption);
  const items = active.map((i) => ({
    product: i.product._id,
    name: i.product.name,
    image: i.product.images?.[0]?.url || '',
    price: i.product.price,
    quantity: i.quantity,
    variant: i.variant,
  }));

  return {
    orderData: {
      orderNumber: makeOrderNumber(),
      user: user._id,
      items,
      shippingAddress: typeof address.toObject === 'function' ? address.toObject() : { ...address },
      deliveryOption,
      paymentMethod,
      couponCode: cart.coupon?.code || null,
      ...totals,
      statusHistory: [{ status: 'pending', note: 'Order placed' }],
    },
    cart,
  };
};

/** Post-payment bookkeeping: decrement stock, bump sold, clear cart, count coupon use, notify. */
export const finalizeOrder = async (order, cart) => {
  await Promise.all(
    order.items.map((i) =>
      Product.findByIdAndUpdate(i.product, { $inc: { stock: -i.quantity, sold: i.quantity } })
    )
  );
  if (order.couponCode) {
    const coupon = await Coupon.findOne({ code: order.couponCode });
    if (coupon) {
      coupon.usedCount += 1;
      const existingRedeemer = coupon.redeemedBy.find((r) => String(r.user) === String(order.user));
      if (existingRedeemer) existingRedeemer.count += 1;
      else coupon.redeemedBy.push({ user: order.user, count: 1 });
      await coupon.save();
    }
  }
  if (cart) {
    cart.items = cart.items.filter((i) => i.savedForLater);
    cart.coupon = { code: null, discount: 0, freeShipping: false };
    await cart.save();
  }
  await Notification.create({
    user: order.user,
    title: 'Order placed 🎉',
    message: `Order ${order.orderNumber} has been placed successfully.`,
    type: 'order',
    link: `/dashboard/orders/${order._id}`,
  });
};

/** Email the order confirmation (best-effort). */
export const sendOrderEmail = (order, email, name) => {
  const clientBase = (process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const rows = order.items.map((i) => `<tr><td style="padding:6px 0">${i.name} × ${i.quantity}</td><td style="text-align:right">₹${(i.price * i.quantity).toLocaleString('en-IN')}</td></tr>`).join('');
  sendEmail({
    to: email,
    subject: `Order confirmed — ${order.orderNumber}`,
    html: emailTemplate(
      'Order confirmed ✅',
      `Hi ${name}, your order is confirmed.<table style="width:100%;margin-top:12px">${rows}<tr><td style="padding-top:10px;font-weight:700">Total</td><td style="text-align:right;font-weight:700;padding-top:10px">₹${order.totalPrice.toLocaleString('en-IN')}</td></tr></table>`,
      'Track Order',
      `${clientBase}/dashboard/orders/${order._id}`
    ),
  }).catch((e) => console.warn('Order email failed:', e.message));
};

/** POST /orders — Cash on Delivery checkout. */
export const createCodOrder = catchAsync(async (req, res) => {
  const { orderData, cart } = await buildOrderFromCart(req.user, { ...req.body, paymentMethod: 'cod' });
  orderData.status = 'confirmed';
  orderData.statusHistory.push({ status: 'confirmed', note: 'Confirmed — payment on delivery' });
  let order = await Order.create(orderData);
  await finalizeOrder(order, cart);
  sendOrderEmail(order, req.user.email, req.user.name);

  const srConfig = getShiprocketConfig();
  if (srConfig.configured && srConfig.autoCreate) {
    if (process.env.SHIPROCKET_SYNC_CREATE === 'true') {
      const srResult = await createShipmentForOrder(order._id, {
        io: req.app.get('io'),
        throwOnError: false,
      });
      if (srResult?.order) order = srResult.order;
    } else {
      setImmediate(() => {
        createShipmentForOrder(order._id, {
          io: req.app.get('io'),
          throwOnError: false,
        }).catch((err) => console.warn('Background Shiprocket creation warning:', err.message));
      });
    }
  }

  res.status(201).json({ success: true, order });
});

/** GET /orders/my */
export const getMyOrders = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 8;
  const [orders, total] = await Promise.all([
    Order.find({ user: req.user._id }).sort('-createdAt').skip((page - 1) * limit).limit(limit),
    Order.countDocuments({ user: req.user._id }),
  ]);
  res.json({ success: true, orders, total, pages: Math.ceil(total / limit) });
});

/** GET /orders/:id — owner, assigned delivery agent, or admin/manager. */
export const getOrder = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.id)
    .populate('user', 'name email')
    .populate('assignedAgent', 'name phone');
  if (!order) return next(new AppError('Order not found', 404));
  const isOwner = String(order.user?._id || order.user) === String(req.user._id);
  const isAgent = order.assignedAgent && String(order.assignedAgent._id || order.assignedAgent) === String(req.user._id);
  if (!isOwner && !isAgent && !['admin', 'manager'].includes(req.user.role)) {
    return next(new AppError('You do not have access to this order', 403));
  }
  res.json({ success: true, order });
});

/** GET /orders/:id/tracking — live tracking state, route history, and agent details. */
export const getOrderTracking = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.id)
    .populate('user', 'name email')
    .populate('assignedAgent', 'name phone');
  if (!order) return next(new AppError('Order not found', 404));

  const isOwner = String(order.user?._id || order.user) === String(req.user._id);
  const isAgent = order.assignedAgent && String(order.assignedAgent._id || order.assignedAgent) === String(req.user._id);
  if (!isOwner && !isAgent && !['admin', 'manager'].includes(req.user.role)) {
    return next(new AppError('You do not have access to track this order', 403));
  }

  const [agentProfile, assignment, locations] = await Promise.all([
    order.assignedAgent ? DeliveryAgent.findOne({ user: order.assignedAgent._id }).select('vehicleType vehicleNumber hubCity phone isAvailable').lean() : null,
    DeliveryAssignment.findOne({ order: order._id }).sort('-createdAt').select('status assignedAt respondedAt pickedUpAt completedAt otpVerified otpVerifiedAt').lean(),
    DeliveryLocation.find({ order: order._id }).sort('-recordedAt').limit(40).lean(),
  ]);

  const activeDelivery = ['dispatched', 'shipped', 'out-for-delivery'].includes(order.status);

  res.json({
    success: true,
    tracking: {
      orderId: order._id,
      orderNumber: order.orderNumber,
      orderDate: order.createdAt,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      totalPrice: order.totalPrice,
      items: order.items,
      deliveryAssignmentStatus: order.deliveryAssignmentStatus,
      deliveryOption: order.deliveryOption,
      estimatedDeliveryAt: order.shipment?.estimatedDeliveryDate || order.estimatedDeliveryAt,
      dispatchedAt: order.dispatchedAt,
      outForDeliveryAt: order.outForDeliveryAt,
      deliveredAt: order.deliveredAt,
      statusHistory: order.statusHistory,
      shippingAddress: {
        fullName: order.shippingAddress?.fullName,
        line1: order.shippingAddress?.line1,
        line2: order.shippingAddress?.line2,
        city: order.shippingAddress?.city,
        state: order.shippingAddress?.state,
        pincode: order.shippingAddress?.pincode,
      },
      shipment: order.shipment || null,
      shipmentTimeline: buildShipmentTimelineState(order),
      trackingActive: Boolean(order.trackingMeta?.trackingActive && activeDelivery),
      trackingMeta: order.trackingMeta,
      otpRequired: activeDelivery,
      otpVerified: Boolean(order.deliveryOtp?.verifiedAt),
      otpVerifiedAt: order.deliveryOtp?.verifiedAt || null,
      agent: order.assignedAgent
        ? {
            name: order.assignedAgent.name,
            vehicleType: agentProfile?.vehicleType || 'bike',
            vehicleNumber: agentProfile?.vehicleNumber || '',
            hubCity: agentProfile?.hubCity || '',
            phone: activeDelivery ? agentProfile?.phone || order.assignedAgent.phone || '' : '',
          }
        : null,
      assignment,
      locations: locations.reverse(),
    },
  });
});

/** GET /orders/:id/invoice — streams a PDF. */
export const downloadInvoice = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.id);
  if (!order) return next(new AppError('Order not found', 404));
  if (String(order.user) !== String(req.user._id) && !['admin', 'manager'].includes(req.user.role)) {
    return next(new AppError('You do not have access to this order', 403));
  }
  generateInvoicePDF(order, res);
});

/** PUT /orders/:id/cancel — user cancels own pending order. */
export const cancelMyOrder = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.id);
  if (!order) return next(new AppError('Order not found', 404));
  if (String(order.user) !== String(req.user._id)) return next(new AppError('You do not have access to this order', 403));
  if (!['pending', 'confirmed', 'processing'].includes(order.status)) {
    return next(new AppError('This order can no longer be cancelled', 400));
  }
  const wasFinalized = order.status !== 'pending' || order.paymentMethod === 'cod' || order.paymentStatus === 'paid';
  order.status = 'cancelled';
  order.cancelledAt = new Date();
  order.statusHistory.push({ status: 'cancelled', note: 'Cancelled by customer' });
  // Restock only if stock was previously deducted
  if (wasFinalized) {
    await Promise.all(order.items.map((i) => Product.findByIdAndUpdate(i.product, { $inc: { stock: i.quantity, sold: -i.quantity } })));
  }
  await order.save();
  if (order.shipment?.shipmentId && order.shipment?.shipmentStatus !== 'cancelled') {
    await cancelShipmentForOrder(order._id, {
      reason: 'Order cancelled by customer',
      actorId: req.user._id,
      io: req.app.get('io'),
    }).catch((err) => console.warn('Shiprocket cancel on order cancel failed:', err.message));
  }
  await Notification.create({
    user: order.user, title: 'Order cancelled', type: 'order',
    message: `Order ${order.orderNumber} was cancelled. Any payment will be refunded in 5–7 business days.`,
    link: `/dashboard/orders/${order._id}`,
  });
  res.json({ success: true, order });
});

/* ---------------- ADMIN ---------------- */

/** GET /orders (admin) */
export const getAllOrders = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 12;
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('user', 'name email')
      .populate('assignedAgent', 'name email phone')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);
  res.json({ success: true, orders, total, pages: Math.ceil(total / limit) });
});

/** PUT /orders/:id/status (admin) */
export const updateOrderStatus = catchAsync(async (req, res, next) => {
  const { status, note } = req.body;
  if (!ORDER_STATUSES.includes(status)) return next(new AppError('Invalid order status', 400));
  const order = await Order.findById(req.params.id).populate('user', 'name email');
  if (!order) return next(new AppError('Order not found', 404));
  if (['cancelled', 'refunded'].includes(order.status) && order.status !== status) {
    return next(new AppError(`Order is already ${order.status}`, 400));
  }
  if (!isValidOrderTransition(order.status, status)) {
    return next(new AppError(`Invalid order status transition from "${order.status}" to "${status}"`, 400));
  }
  if (status === 'delivered' && !order.deliveryOtp?.verifiedAt) {
    return next(new AppError('Delivery OTP verification is required before marking an order as delivered', 400));
  }

  const now = new Date();
  const wasFinalized = order.status !== 'pending' || order.paymentMethod === 'cod' || order.paymentStatus === 'paid';
  order.status = status;
  order.statusHistory.push({ status, note: note || `Status updated to ${status}`, updatedBy: req.user._id });
  if (status === 'dispatched') {
    order.dispatchedAt = order.dispatchedAt || now;
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: true };
  }
  if (status === 'out-for-delivery') {
    order.outForDeliveryAt = now;
    order.deliveryAssignmentStatus = 'out-for-delivery';
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: true };
    await issueDeliveryOtp(order, order.user, { ignoreCooldown: true }).catch((e) => console.warn('OTP issue warning:', e.message));
  }
  if (status === 'delivered') {
    order.deliveredAt = now;
    order.deliveryAssignmentStatus = 'delivered';
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: false };
    if (order.paymentMethod === 'cod') order.paymentStatus = 'paid';
  }
  if (status === 'cancelled') {
    order.cancelledAt = now;
    order.deliveryAssignmentStatus = 'cancelled';
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: false };
    await DeliveryAssignment.updateMany(
      { order: order._id, status: { $in: ['assignment-pending', 'assignment-accepted', 'out-for-delivery'] } },
      { status: 'cancelled' }
    );
    if (wasFinalized) {
      await Promise.all(order.items.map((i) => Product.findByIdAndUpdate(i.product, { $inc: { stock: i.quantity, sold: -i.quantity } })));
    }
  }
  if (status === 'refunded') order.paymentStatus = 'refunded';
  await order.save();

  const titles = {
    confirmed: 'Order confirmed',
    processing: 'Order is being packed',
    packed: 'Order packed 📦',
    dispatched: 'Order dispatched 🚚',
    shipped: 'Order shipped 🚚',
    'out-for-delivery': 'Out for delivery 📦',
    delivered: 'Order delivered ✅',
    'delivery-failed': 'Delivery attempt failed',
    'delivery-rescheduled': 'Delivery rescheduled',
    cancelled: 'Order cancelled',
    'return-requested': 'Return requested',
    returned: 'Order returned',
    refunded: 'Refund processed 💸',
  };
  await Notification.create({
    user: order.user?._id || order.user,
    title: titles[status] || 'Order update',
    type: 'order',
    message: `Order ${order.orderNumber}: ${note || titles[status] || status}`,
    link: `/track-order/${order._id}`,
  });

  emitOrderUpdate(req.app.get('io'), order);
  res.json({ success: true, order });
});
