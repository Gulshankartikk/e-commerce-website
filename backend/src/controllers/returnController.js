import Stripe from 'stripe';
import Razorpay from 'razorpay';
import Order from '../models/Order.js';
import User from '../models/User.js';
import Product from '../models/Product.js';
import ReturnRequest, { RETURN_REASONS } from '../models/ReturnRequest.js';
import Refund from '../models/Refund.js';
import Notification from '../models/Notification.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { storeImage } from '../middleware/upload.js';
import { sendEmail, emailTemplate } from '../utils/sendEmail.js';
import { emitOrderUpdate } from '../services/deliveryService.js';

export const RETURN_WINDOW_DAYS = 15;
export const VOLUNTARY_RETURN_FEE = 100; // ₹100 per FlashShop Return Policy

const makeReturnNumber = () =>
  `RET-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

const makeRefundNumber = () =>
  `RFD-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

/** Check if a delivered order is within the 15-day return window. */
export function checkReturnEligibility(order, now = new Date()) {
  if (!order) return { eligible: false, reason: 'Order not found' };
  if (order.status !== 'delivered') {
    return { eligible: false, reason: 'Only delivered orders can be returned' };
  }
  const deliveredDate = order.deliveredAt || order.updatedAt || order.createdAt;
  const elapsedMs = now.getTime() - new Date(deliveredDate).getTime();
  const maxMs = RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  if (elapsedMs > maxMs) {
    return { eligible: false, reason: `Return window of ${RETURN_WINDOW_DAYS} days from delivery has expired` };
  }
  return { eligible: true, reason: null };
}

/** Compute refund deduction & net refund amount based on reason and order total. */
export function computeReturnRefundAmount(orderTotal, reason) {
  const isFaultFree = ['defective', 'wrong_item', 'damaged', 'not_as_described'].includes(reason);
  const deduction = isFaultFree ? 0 : Math.min(VOLUNTARY_RETURN_FEE, Math.max(0, orderTotal - 1));
  const refundAmount = Math.max(0, Math.round(orderTotal - deduction));
  return { deductionAmount: deduction, refundAmount };
}

/* ---------------- CUSTOMER ENDPOINTS ---------------- */

/** POST /returns — customer submits a return request for a delivered order. */
export const createReturnRequest = catchAsync(async (req, res, next) => {
  const { orderId, reason, description } = req.body;
  if (!orderId || !reason || !description) {
    return next(new AppError('Order ID, return reason, and description are required', 400));
  }
  if (!RETURN_REASONS.includes(reason)) {
    return next(new AppError(`Invalid return reason. Allowed: ${RETURN_REASONS.join(', ')}`, 400));
  }

  const order = await Order.findById(orderId);
  if (!order) return next(new AppError('Order not found', 404));
  if (String(order.user) !== String(req.user._id)) {
    return next(new AppError('You do not have access to this order', 403));
  }

  const eligibility = checkReturnEligibility(order);
  if (!eligibility.eligible) {
    return next(new AppError(eligibility.reason, 400));
  }

  const existing = await ReturnRequest.findOne({
    order: order._id,
    status: { $nin: ['cancelled', 'rejected'] },
  });
  if (existing) {
    return next(new AppError('A return request already exists for this order', 409));
  }

  const images = req.files?.length
    ? await Promise.all(req.files.map((f) => storeImage(f, 'flashshop/returns')))
    : [];

  const { deductionAmount, refundAmount } = computeReturnRefundAmount(order.totalPrice, reason);

  const returnReq = await ReturnRequest.create({
    requestNumber: makeReturnNumber(),
    order: order._id,
    user: req.user._id,
    items: order.items.map((i) => ({
      product: i.product,
      name: i.name,
      quantity: i.quantity,
      price: i.price,
    })),
    reason,
    description: String(description).trim(),
    images,
    status: 'return-requested',
    refundStatus: 'Refund Requested',
    deductionAmount,
    refundAmount,
    timeline: [
      {
        status: 'return-requested',
        refundStatus: 'Refund Requested',
        note: 'Return request submitted by customer',
        actor: req.user._id,
      },
    ],
  });

  order.status = 'return-requested';
  order.statusHistory.push({
    status: 'return-requested',
    note: `Return requested (${returnReq.requestNumber}): ${reason}`,
    updatedBy: req.user._id,
  });
  await order.save();

  await Notification.create({
    user: req.user._id,
    title: `Return requested — ${returnReq.requestNumber}`,
    message: `We received your return request for order ${order.orderNumber}. Estimated refund: ₹${refundAmount}.`,
    type: 'order',
    link: `/dashboard/returns`,
  });

  emitOrderUpdate(req.app.get('io'), order);
  res.status(201).json({ success: true, returnRequest: returnReq });
});

/** GET /returns/my — customer's return requests. */
export const getMyReturns = catchAsync(async (req, res) => {
  const returns = await ReturnRequest.find({ user: req.user._id })
    .populate('order', 'orderNumber totalPrice paymentMethod paymentStatus deliveredAt')
    .populate('pickupAgent', 'name phone')
    .sort('-createdAt')
    .lean();
  res.json({ success: true, returns });
});

/** PUT /returns/:id/cancel — customer cancels an eligible pending return request. */
export const cancelMyReturn = catchAsync(async (req, res, next) => {
  const ret = await ReturnRequest.findById(req.params.id);
  if (!ret) return next(new AppError('Return request not found', 404));
  if (String(ret.user) !== String(req.user._id)) {
    return next(new AppError('You do not have access to this return request', 403));
  }
  if (!['return-requested', 'under-review'].includes(ret.status)) {
    return next(new AppError('This return request can no longer be cancelled', 400));
  }

  ret.status = 'cancelled';
  ret.timeline.push({
    status: 'cancelled',
    refundStatus: ret.refundStatus,
    note: 'Cancelled by customer',
    actor: req.user._id,
  });
  await ret.save();

  const order = await Order.findById(ret.order);
  if (order && order.status === 'return-requested') {
    order.status = 'delivered';
    order.statusHistory.push({
      status: 'delivered',
      note: `Return request ${ret.requestNumber} cancelled by customer`,
      updatedBy: req.user._id,
    });
    await order.save();
  }

  res.json({ success: true, returnRequest: ret });
});

/** GET /returns/refunds/my — customer's refund history. */
export const getMyRefunds = catchAsync(async (req, res) => {
  const refunds = await Refund.find({ user: req.user._id })
    .populate('order', 'orderNumber totalPrice paymentMethod')
    .populate('returnRequest', 'requestNumber reason status')
    .sort('-createdAt')
    .lean();
  res.json({ success: true, refunds });
});

/* ---------------- ADMIN / MANAGER ENDPOINTS ---------------- */

/** GET /returns — admin/manager lists all return requests. */
export const getAllReturns = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 15;
  const filter = {};
  if (req.query.status) filter.status = req.query.status;

  const [returns, total] = await Promise.all([
    ReturnRequest.find(filter)
      .populate('user', 'name email')
      .populate('order', 'orderNumber totalPrice paymentMethod paymentStatus shippingAddress')
      .populate('pickupAgent', 'name phone email')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ReturnRequest.countDocuments(filter),
  ]);

  res.json({ success: true, returns, total, page, pages: Math.ceil(total / limit) });
});

/** PUT /returns/:id/review — admin approves or rejects a return request. */
export const reviewReturnRequest = catchAsync(async (req, res, next) => {
  const { decision, rejectionReason = '', inspectionNotes = '' } = req.body;
  if (!['under-review', 'approve', 'reject'].includes(decision)) {
    return next(new AppError('Decision must be under-review, approve, or reject', 400));
  }

  const ret = await ReturnRequest.findById(req.params.id).populate('user', 'name email').populate('order');
  if (!ret) return next(new AppError('Return request not found', 404));
  if (['completed', 'cancelled', 'rejected'].includes(ret.status)) {
    return next(new AppError(`Return request is already ${ret.status}`, 400));
  }

  if (decision === 'under-review') {
    ret.status = 'under-review';
    ret.refundStatus = 'Under Review';
  } else if (decision === 'approve') {
    ret.status = 'approved';
    ret.refundStatus = 'Approved';
    ret.reviewedBy = req.user._id;
    ret.reviewedAt = new Date();
  } else {
    if (!String(rejectionReason).trim()) {
      return next(new AppError('Rejection reason is required when rejecting a return request', 400));
    }
    ret.status = 'rejected';
    ret.refundStatus = 'Rejected';
    ret.rejectionReason = String(rejectionReason).trim();
    ret.reviewedBy = req.user._id;
    ret.reviewedAt = new Date();

    if (ret.order && ret.order.status === 'return-requested') {
      ret.order.status = 'delivered';
      ret.order.statusHistory.push({
        status: 'delivered',
        note: `Return ${ret.requestNumber} rejected: ${ret.rejectionReason}`,
        updatedBy: req.user._id,
      });
      await ret.order.save();
    }
  }

  if (inspectionNotes) ret.inspectionNotes = inspectionNotes;
  ret.timeline.push({
    status: ret.status,
    refundStatus: ret.refundStatus,
    note: decision === 'reject' ? ret.rejectionReason : inspectionNotes || `Return ${ret.status}`,
    actor: req.user._id,
  });
  await ret.save();

  const customerId = ret.user?._id || ret.user;
  await Notification.create({
    user: customerId,
    title: `Return ${ret.requestNumber}: ${ret.refundStatus}`,
    message:
      decision === 'reject'
        ? `Your return request was rejected: ${ret.rejectionReason}`
        : `Your return request status updated to ${ret.refundStatus}.`,
    type: 'order',
    link: `/dashboard/returns`,
  });

  if (ret.user?.email && ['approve', 'reject'].includes(decision)) {
    sendEmail({
      to: ret.user.email,
      subject: `Return Request ${ret.requestNumber} — ${ret.refundStatus}`,
      html: emailTemplate(
        `Return ${ret.refundStatus}`,
        `Hi ${ret.user.name},<br/>Your return request <strong>${ret.requestNumber}</strong> has been <strong>${ret.refundStatus}</strong>.${
          decision === 'reject' ? `<br/>Reason: ${ret.rejectionReason}` : `<br/>Refund amount: ₹${ret.refundAmount}`
        }`
      ),
    }).catch((e) => console.warn('Return email failed:', e.message));
  }

  res.json({ success: true, returnRequest: ret });
});

/** PUT /returns/:id/assign-pickup — assign delivery agent for return pickup. */
export const assignReturnPickup = catchAsync(async (req, res, next) => {
  const { agentId, pickupScheduledAt } = req.body;
  if (!agentId) return next(new AppError('agentId is required', 400));

  const [ret, agent] = await Promise.all([
    ReturnRequest.findById(req.params.id).populate('order', 'orderNumber'),
    User.findOne({ _id: agentId, role: 'delivery_agent', isBlocked: false }),
  ]);
  if (!ret) return next(new AppError('Return request not found', 404));
  if (!agent) return next(new AppError('Active delivery agent not found', 404));
  if (!['approved', 'pickup-scheduled'].includes(ret.status)) {
    return next(new AppError('Return must be approved before scheduling pickup', 400));
  }

  ret.pickupAgent = agent._id;
  ret.status = 'pickup-scheduled';
  ret.refundStatus = 'Pickup Scheduled';
  ret.pickupScheduledAt = pickupScheduledAt ? new Date(pickupScheduledAt) : new Date(Date.now() + 24 * 60 * 60 * 1000);
  ret.timeline.push({
    status: 'pickup-scheduled',
    refundStatus: 'Pickup Scheduled',
    note: `Pickup assigned to ${agent.name}`,
    actor: req.user._id,
  });
  await ret.save();

  await Promise.all([
    Notification.create({
      user: ret.user,
      title: `Return pickup scheduled — ${ret.requestNumber}`,
      message: `${agent.name} is assigned to pick up your return for order ${ret.order?.orderNumber || ''}.`,
      type: 'order',
      link: `/dashboard/returns`,
    }),
    Notification.create({
      user: agent._id,
      title: `Return pickup assigned — ${ret.requestNumber}`,
      message: `Pick up returned items for order ${ret.order?.orderNumber || ''}.`,
      type: 'order',
      link: `/delivery`,
    }),
  ]);

  res.json({ success: true, returnRequest: ret });
});

/** PUT /returns/:id/received — mark returned items received & inspected at hub. */
export const markReturnReceived = catchAsync(async (req, res, next) => {
  const { inspectionNotes = 'Quality check passed', restock = true } = req.body;
  const ret = await ReturnRequest.findById(req.params.id);
  if (!ret) return next(new AppError('Return request not found', 404));
  if (!['approved', 'pickup-scheduled'].includes(ret.status)) {
    return next(new AppError(`Cannot mark product received from status "${ret.status}"`, 400));
  }

  ret.status = 'product-received';
  ret.refundStatus = 'Product Received';
  ret.receivedAt = new Date();
  ret.inspectionNotes = inspectionNotes;
  ret.timeline.push({
    status: 'product-received',
    refundStatus: 'Product Received',
    note: inspectionNotes,
    actor: req.user._id,
  });
  await ret.save();

  const order = await Order.findById(ret.order);
  if (order) {
    order.status = 'returned';
    order.statusHistory.push({
      status: 'returned',
      note: `Returned package received (${ret.requestNumber})`,
      updatedBy: req.user._id,
    });
    await order.save();
  }

  if (restock) {
    await Promise.all(
      ret.items.map((item) =>
        Product.findByIdAndUpdate(item.product, { $inc: { stock: item.quantity } })
      )
    );
  }

  await Notification.create({
    user: ret.user,
    title: `Return received — ${ret.requestNumber}`,
    message: 'Your returned item passed quality inspection. Refund will be initiated shortly.',
    type: 'order',
    link: `/dashboard/returns`,
  });

  res.json({ success: true, returnRequest: ret });
});

/** POST /returns/:id/refund — initiate refund via payment gateway or COD transfer; prevents duplicates. */
export const initiateRefund = catchAsync(async (req, res, next) => {
  const { method: requestedMethod } = req.body;
  const ret = await ReturnRequest.findById(req.params.id).populate('user', 'name email');
  if (!ret) return next(new AppError('Return request not found', 404));
  if (!['approved', 'pickup-scheduled', 'product-received'].includes(ret.status)) {
    return next(new AppError(`Cannot initiate refund when return status is "${ret.status}"`, 400));
  }

  const existingRefund = await Refund.findOne({ order: ret.order });
  if (existingRefund && ['Refund Processing', 'Refunded'].includes(existingRefund.status)) {
    return next(new AppError('A refund has already been processed or is in progress for this order', 409));
  }

  const order = await Order.findById(ret.order);
  if (!order) return next(new AppError('Associated order not found', 404));

  const method =
    order.paymentMethod === 'stripe' || order.paymentInfo?.provider === 'stripe'
      ? 'stripe'
      : order.paymentMethod === 'razorpay' || order.paymentInfo?.provider === 'razorpay'
      ? 'razorpay'
      : ['upi', 'card', 'netbanking'].includes(order.paymentMethod)
      ? requestedMethod === 'store_credit'
        ? 'store_credit'
        : 'bank_transfer'
      : requestedMethod === 'bank_transfer'
      ? 'bank_transfer'
      : 'store_credit';

  if (ret.refundAmount <= 0) {
    return next(new AppError('Refund amount must be greater than zero', 400));
  }

  let gatewayRefundId = '';
  let refundStatus = 'Refunded';
  let failureReason = '';

  if (method === 'stripe') {
    if (!order.paymentInfo?.id) {
      refundStatus = 'Refund Failed';
      failureReason = 'Missing Stripe payment reference on order';
    } else if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY === 'sk_test_xxx') {
      refundStatus = 'Refund Failed';
      failureReason = 'Stripe is not configured on this server';
    } else {
      try {
        const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
        const stripeRefund = await stripe.refunds.create({
          payment_intent: order.paymentInfo.id,
          amount: Math.round(ret.refundAmount * 100),
        });
        gatewayRefundId = stripeRefund.id;
        refundStatus = stripeRefund.status === 'failed' ? 'Refund Failed' : 'Refunded';
      } catch (err) {
        refundStatus = 'Refund Failed';
        failureReason = err.message;
      }
    }
  } else if (method === 'razorpay') {
    if (!order.paymentInfo?.id) {
      refundStatus = 'Refund Failed';
      failureReason = 'Missing Razorpay payment reference on order';
    } else if (!process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID === 'rzp_test_xxx') {
      refundStatus = 'Refund Failed';
      failureReason = 'Razorpay is not configured on this server';
    } else {
      try {
        const rzp = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
        const rzpRefund = await rzp.payments.refund(order.paymentInfo.id, {
          amount: Math.round(ret.refundAmount * 100),
        });
        gatewayRefundId = rzpRefund.id;
        refundStatus = 'Refunded';
      } catch (err) {
        refundStatus = 'Refund Failed';
        failureReason = err.message;
      }
    }
  } else {
    gatewayRefundId = `${method.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  }

  const now = new Date();
  const refundRecord = existingRefund
    ? await Refund.findByIdAndUpdate(
        existingRefund._id,
        {
          amount: ret.refundAmount,
          method,
          gatewayRefundId,
          status: refundStatus,
          failureReason,
          initiatedBy: req.user._id,
          processedAt: refundStatus === 'Refunded' ? now : null,
          $push: { transactionLog: { status: refundStatus, note: failureReason || `Processed via ${method}` } },
        },
        { new: true }
      )
    : await Refund.create({
        refundNumber: makeRefundNumber(),
        returnRequest: ret._id,
        order: order._id,
        user: ret.user._id || ret.user,
        amount: ret.refundAmount,
        method,
        gatewayRefundId,
        status: refundStatus,
        failureReason,
        initiatedBy: req.user._id,
        processedAt: refundStatus === 'Refunded' ? now : null,
        transactionLog: [{ status: refundStatus, note: failureReason || `Processed via ${method}` }],
      });

  ret.refundStatus = refundStatus;
  if (refundStatus === 'Refunded') {
    ret.status = 'completed';
    order.status = 'refunded';
    order.paymentStatus = 'refunded';
    order.statusHistory.push({
      status: 'refunded',
      note: `Refund ${refundRecord.refundNumber} (₹${ret.refundAmount}) completed via ${method}`,
      updatedBy: req.user._id,
    });
    await order.save();
  }
  ret.timeline.push({
    status: ret.status,
    refundStatus,
    note: failureReason || `Refund ${refundRecord.refundNumber} processed via ${method}`,
    actor: req.user._id,
  });
  await ret.save();

  await Notification.create({
    user: ret.user?._id || ret.user,
    title: `${refundStatus} — ${ret.requestNumber}`,
    message:
      refundStatus === 'Refunded'
        ? `₹${ret.refundAmount} has been refunded (${refundRecord.refundNumber}).`
        : `Refund attempt failed: ${failureReason}`,
    type: 'order',
    link: `/dashboard/returns`,
  });

  if (ret.user?.email && refundStatus === 'Refunded') {
    sendEmail({
      to: ret.user.email,
      subject: `Refund Processed — ${order.orderNumber}`,
      html: emailTemplate(
        'Refund Completed 💸',
        `Hi ${ret.user.name},<br/>Your refund of <strong>₹${ret.refundAmount.toLocaleString('en-IN')}</strong> for order <strong>${order.orderNumber}</strong> (${refundRecord.refundNumber}) has been processed via ${method}.`
      ),
    }).catch((e) => console.warn('Refund email failed:', e.message));
  }

  res.json({ success: refundStatus !== 'Refund Failed', returnRequest: ret, refund: refundRecord });
});

/** GET /returns/refunds/all — admin refund transaction history. */
export const getAllRefunds = catchAsync(async (req, res) => {
  const refunds = await Refund.find()
    .populate('user', 'name email')
    .populate('order', 'orderNumber totalPrice paymentMethod')
    .populate('returnRequest', 'requestNumber reason status')
    .sort('-createdAt')
    .limit(50)
    .lean();
  res.json({ success: true, refunds });
});
