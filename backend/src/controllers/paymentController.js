import Stripe from 'stripe';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Order from '../models/Order.js';
import Cart from '../models/Cart.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { buildOrderFromCart, finalizeOrder, sendOrderEmail } from './orderController.js';
import { getShiprocketConfig } from '../services/shiprocketService.js';
import { createShipmentForOrder } from '../services/shipmentOrchestrator.js';

const isStripeLive = () =>
  Boolean(process.env.STRIPE_SECRET_KEY && !/^(sk_test_xxx|your_|change_this)/i.test(process.env.STRIPE_SECRET_KEY));

const isRazorpayLive = () =>
  Boolean(
    process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      !/^(rzp_test_xxx|your_|change_this)/i.test(process.env.RAZORPAY_KEY_ID) &&
      !/^(xxx|your_|change_this)/i.test(process.env.RAZORPAY_KEY_SECRET)
  );

const isPaymentDemoEnabled = () => String(process.env.PAYMENT_DEMO_MODE || 'false').toLowerCase() === 'true';

// Prevents concurrent double-confirmation race conditions (double-click stock decrement)
const confirmingOrdersInFlight = new Set();

const stripe = () => {
  if (!isStripeLive()) {
    throw new AppError('Stripe is not configured on this server', 503);
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY);
};

const razorpay = () => {
  if (!isRazorpayLive()) {
    throw new AppError('Razorpay is not configured on this server', 503);
  }
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
};

/**
 * POST /payments/stripe/create-intent
 * Creates the order (pending payment) + a Stripe PaymentIntent (or HMAC demo intent when PAYMENT_DEMO_MODE=true).
 */
export const createStripeIntent = catchAsync(async (req, res, next) => {
  const { orderData } = await buildOrderFromCart(req.user, { ...req.body, paymentMethod: 'stripe' });
  const order = await Order.create(orderData);

  if (!isStripeLive()) {
    if (!isPaymentDemoEnabled()) {
      return next(new AppError('Stripe is not configured on this server', 503));
    }
    const paymentRef = `STRIPE-DEMO-${Date.now().toString(36).toUpperCase()}`;
    const signature = signDirectPaymentRef(String(order._id), paymentRef, 'stripe');
    order.paymentInfo = { id: paymentRef, provider: 'sandbox', signature, methodDetail: 'Stripe Demo Checkout' };
    await order.save();
    return res.json({
      success: true,
      mode: 'demo',
      orderId: order._id,
      orderNumber: order.orderNumber,
      paymentRef,
      signature,
      amount: order.totalPrice,
      method: 'stripe',
      methodDetail: 'Stripe Demo Checkout',
    });
  }

  const intent = await stripe().paymentIntents.create({
    amount: Math.round(order.totalPrice * 100), // paise
    currency: 'inr',
    metadata: { orderId: String(order._id), orderNumber: order.orderNumber, userId: String(req.user._id) },
    description: `FlashShop order ${order.orderNumber}`,
  });
  order.paymentInfo = { id: intent.id, provider: 'stripe' };
  await order.save();
  res.json({ success: true, mode: 'live', clientSecret: intent.client_secret, orderId: order._id });
});

async function triggerAutoShipment(order, io) {
  const srConfig = getShiprocketConfig();
  if (!srConfig.configured || !srConfig.autoCreate) return order;

  if (process.env.SHIPROCKET_SYNC_CREATE === 'true') {
    const srResult = await createShipmentForOrder(order._id, { io, throwOnError: false });
    return srResult?.order || order;
  }

  setImmediate(() => {
    createShipmentForOrder(order._id, { io, throwOnError: false }).catch((err) =>
      console.warn('Background Shiprocket creation warning:', err.message)
    );
  });
  return order;
}

/** POST /payments/stripe/confirm — verify the intent server-side, then finalize. */
export const confirmStripePayment = catchAsync(async (req, res, next) => {
  const { orderId, paymentRef, signature } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));
  if (confirmingOrdersInFlight.has(String(orderId))) {
    return next(new AppError('Payment confirmation already in progress for this order', 409));
  }
  confirmingOrdersInFlight.add(String(orderId));
  try {
    const order = await Order.findById(orderId);
    if (!order) return next(new AppError('Order not found', 404));
    if (String(order.user) !== String(req.user._id)) return next(new AppError('Not your order', 403));
    if (order.paymentStatus === 'paid') return res.json({ success: true, order });
    if (!order.paymentInfo?.id) return next(new AppError('Payment intent not found for this order', 400));

    if (order.paymentInfo.provider === 'sandbox' && isPaymentDemoEnabled()) {
      const ref = paymentRef || order.paymentInfo.id;
      const expected = signDirectPaymentRef(String(order._id), ref, 'stripe');
      const sigBuf = Buffer.from(String(signature || ''));
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return next(new AppError('Invalid demo payment signature', 400));
      }
    } else {
      const intent = await stripe().paymentIntents.retrieve(order.paymentInfo.id);
      if (intent.status !== 'succeeded') return next(new AppError(`Payment not completed (status: ${intent.status})`, 400));
    }

    order.paymentStatus = 'paid';
    order.status = 'confirmed';
    order.statusHistory.push({ status: 'confirmed', note: 'Payment received via Stripe' });
    await order.save();
    const cart = await Cart.findOne({ user: order.user });
    await finalizeOrder(order, cart);
    sendOrderEmail(order, req.user.email, req.user.name);

    const updatedOrder = await triggerAutoShipment(order, req.app.get('io'));

    res.json({ success: true, order: updatedOrder });
  } finally {
    confirmingOrdersInFlight.delete(String(orderId));
  }
});

/** POST /payments/razorpay/create-order */
export const createRazorpayOrder = catchAsync(async (req, res, next) => {
  const { orderData } = await buildOrderFromCart(req.user, { ...req.body, paymentMethod: 'razorpay' });
  const order = await Order.create(orderData);

  if (!isRazorpayLive()) {
    if (!isPaymentDemoEnabled()) {
      return next(new AppError('Razorpay is not configured on this server', 503));
    }
    const paymentRef = `RZP-DEMO-${Date.now().toString(36).toUpperCase()}`;
    const signature = signDirectPaymentRef(String(order._id), paymentRef, 'razorpay');
    order.paymentInfo = { id: paymentRef, provider: 'sandbox', signature, methodDetail: 'Razorpay Demo Checkout' };
    await order.save();
    return res.json({
      success: true,
      mode: 'demo',
      orderId: order._id,
      orderNumber: order.orderNumber,
      paymentRef,
      signature,
      amount: order.totalPrice,
      method: 'razorpay',
      methodDetail: 'Razorpay Demo Checkout',
    });
  }

  const rzpOrder = await razorpay().orders.create({
    amount: Math.round(order.totalPrice * 100), // paise
    currency: 'INR',
    receipt: order.orderNumber,
    notes: { orderId: String(order._id) },
  });
  order.paymentInfo = { id: rzpOrder.id, provider: 'razorpay' };
  await order.save();
  res.json({
    success: true,
    mode: 'live',
    orderId: order._id,
    razorpayOrderId: rzpOrder.id,
    amount: rzpOrder.amount,
    currency: rzpOrder.currency,
    keyId: process.env.RAZORPAY_KEY_ID,
  });
});

/** POST /payments/razorpay/verify — HMAC signature check, then finalize. */
export const verifyRazorpayPayment = catchAsync(async (req, res, next) => {
  const { orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature, paymentRef, signature } = req.body;
  if (!orderId) return next(new AppError('orderId is required', 400));
  if (confirmingOrdersInFlight.has(String(orderId))) {
    return next(new AppError('Payment confirmation already in progress for this order', 409));
  }
  confirmingOrdersInFlight.add(String(orderId));
  try {
    const order = await Order.findById(orderId);
    if (!order) return next(new AppError('Order not found', 404));
    if (String(order.user) !== String(req.user._id)) return next(new AppError('Not your order', 403));
    if (order.paymentStatus === 'paid') return res.json({ success: true, order });

    if (order.paymentInfo?.provider === 'sandbox' && isPaymentDemoEnabled()) {
      const ref = paymentRef || order.paymentInfo.id;
      const expected = signDirectPaymentRef(String(order._id), ref, 'razorpay');
      const sigBuf = Buffer.from(String(signature || ''));
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return next(new AppError('Invalid demo payment signature', 400));
      }
    } else {
      if (!orderId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return next(new AppError('Missing Razorpay payment verification parameters', 400));
      }
      if (!isRazorpayLive()) {
        return next(new AppError('Razorpay is not configured on this server', 503));
      }
      if (order.paymentInfo?.id && order.paymentInfo.id !== razorpay_order_id) {
        return next(new AppError('Order mismatch during payment verification', 400));
      }
      const expected = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');
      if (expected !== razorpay_signature) return next(new AppError('Payment verification failed', 400));
      order.paymentInfo = { id: razorpay_payment_id, provider: 'razorpay', signature: razorpay_signature };
    }

    order.paymentStatus = 'paid';
    order.status = 'confirmed';
    order.statusHistory.push({ status: 'confirmed', note: 'Payment received via Razorpay' });
    await order.save();
    const cart = await Cart.findOne({ user: order.user });
    await finalizeOrder(order, cart);
    sendOrderEmail(order, req.user.email, req.user.name);

    const updatedOrder = await triggerAutoShipment(order, req.app.get('io'));

    res.json({ success: true, order: updatedOrder });
  } finally {
    confirmingOrdersInFlight.delete(String(orderId));
  }
});

const DIRECT_METHODS = ['upi', 'card', 'netbanking'];

function signDirectPaymentRef(orderId, paymentRef, method) {
  const secret = process.env.JWT_SECRET || 'flashshop-payment-hmac-fallback';
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentRef}|${method}`).digest('hex');
}

function validateDirectPaymentInput(method, details = {}) {
  if (!DIRECT_METHODS.includes(method)) {
    throw new AppError(`Unsupported payment method: ${method}`, 400);
  }
  if (method === 'upi') {
    const upiId = String(details.upiId || '').trim();
    if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
      throw new AppError('Please enter a valid UPI ID (e.g. name@okaxis)', 400);
    }
    return { upiId, methodDetail: upiId };
  }
  if (method === 'card') {
    const last4 = String(details.cardLast4 || '').replace(/\D/g, '');
    const brand = String(details.cardBrand || 'Card').trim();
    if (last4.length !== 4) {
      throw new AppError('Valid card last 4 digits are required', 400);
    }
    return { last4, brand, methodDetail: `${brand} •••• ${last4}` };
  }
  const bankCode = String(details.bankCode || '').trim().toUpperCase();
  if (!bankCode || bankCode.length < 2) {
    throw new AppError('Please select a bank for Net Banking', 400);
  }
  return { bankCode, methodDetail: `${bankCode} NetBanking` };
}

/**
 * POST /payments/direct/create
 * Initiates a UPI, Card, or Net Banking payment session.
 * Uses Razorpay when configured, otherwise creates an HMAC-signed sandbox intent.
 */
export const createDirectPayment = catchAsync(async (req, res, next) => {
  const { addressId, deliveryOption = 'standard', method, paymentDetails = {} } = req.body;
  const meta = validateDirectPaymentInput(method, paymentDetails);

  const { orderData } = await buildOrderFromCart(req.user, { addressId, deliveryOption, paymentMethod: method });
  const order = await Order.create(orderData);

  const hasRazorpay = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_ID !== 'rzp_test_xxx' && process.env.RAZORPAY_KEY_SECRET);
  if (hasRazorpay) {
    const rzpOrder = await razorpay().orders.create({
      amount: Math.round(order.totalPrice * 100),
      currency: 'INR',
      receipt: order.orderNumber,
      notes: { orderId: String(order._id), preferredMethod: method },
    });
    order.paymentInfo = { id: rzpOrder.id, provider: 'razorpay', ...meta };
    await order.save();
    return res.json({
      success: true,
      mode: 'razorpay',
      orderId: order._id,
      orderNumber: order.orderNumber,
      razorpayOrderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
      preferredMethod: method,
    });
  }

  const paymentRef = `PAY-${method.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const signature = signDirectPaymentRef(String(order._id), paymentRef, method);
  order.paymentInfo = {
    id: paymentRef,
    provider: 'sandbox',
    signature,
    ...meta,
  };
  await order.save();

  res.json({
    success: true,
    mode: 'sandbox',
    orderId: order._id,
    orderNumber: order.orderNumber,
    paymentRef,
    signature,
    amount: order.totalPrice,
    method,
    methodDetail: meta.methodDetail,
  });
});

/**
 * POST /payments/direct/confirm
 * Verifies the HMAC-signed direct payment intent, marks order paid, finalizes stock/cart,
 * and triggers Shiprocket shipment creation.
 */
export const confirmDirectPayment = catchAsync(async (req, res, next) => {
  const { orderId, paymentRef, signature } = req.body;
  if (!orderId || !paymentRef || !signature) {
    return next(new AppError('orderId, paymentRef, and signature are required', 400));
  }
  if (confirmingOrdersInFlight.has(String(orderId))) {
    return next(new AppError('Payment confirmation already in progress for this order', 409));
  }
  confirmingOrdersInFlight.add(String(orderId));
  try {
    const order = await Order.findById(orderId);
    if (!order) return next(new AppError('Order not found', 404));
    if (String(order.user) !== String(req.user._id)) return next(new AppError('Not your order', 403));
    if (order.paymentStatus === 'paid') return res.json({ success: true, order });

    if (!DIRECT_METHODS.includes(order.paymentMethod)) {
      return next(new AppError('Order does not use a direct online payment method', 400));
    }
    if (order.paymentInfo?.id !== paymentRef) {
      return next(new AppError('Payment reference mismatch', 400));
    }

    const expected = signDirectPaymentRef(String(order._id), paymentRef, order.paymentMethod);
    const sigBuf = Buffer.from(String(signature));
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return next(new AppError('Payment verification signature invalid', 400));
    }

    order.paymentStatus = 'paid';
    order.status = 'confirmed';
    order.statusHistory.push({
      status: 'confirmed',
      note: `Payment received via ${order.paymentMethod.toUpperCase()} (${order.paymentInfo?.methodDetail || paymentRef})`,
    });
    await order.save();

    const cart = await Cart.findOne({ user: order.user });
    await finalizeOrder(order, cart);
    sendOrderEmail(order, req.user.email, req.user.name);

    const updatedOrder = await triggerAutoShipment(order, req.app.get('io'));

    res.json({ success: true, order: updatedOrder });
  } finally {
    confirmingOrdersInFlight.delete(String(orderId));
  }
});

/** GET /payments/config — which gateways are live or demo-ready (frontend adapts checkout UI). */
export const getPaymentConfig = (req, res) => {
  const stripeLive = isStripeLive();
  const razorpayLive = isRazorpayLive();
  const demo = isPaymentDemoEnabled();
  res.json({
    success: true,
    stripe: stripeLive || demo,
    razorpay: razorpayLive || demo,
    stripeMode: stripeLive ? 'live' : demo ? 'demo' : 'disabled',
    razorpayMode: razorpayLive ? 'live' : demo ? 'demo' : 'disabled',
    razorpayKeyId: razorpayLive ? process.env.RAZORPAY_KEY_ID : null,
    upi: true,
    card: true,
    netbanking: true,
    directMode: razorpayLive ? 'razorpay' : 'sandbox',
    cod: true,
  });
};
