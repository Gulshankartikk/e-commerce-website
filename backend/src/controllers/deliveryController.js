import User from '../models/User.js';
import Order from '../models/Order.js';
import DeliveryAgent from '../models/DeliveryAgent.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryLocation from '../models/DeliveryLocation.js';
import Notification from '../models/Notification.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { sendToken } from '../utils/sendToken.js';
import { sendEmail, emailTemplate } from '../utils/sendEmail.js';
import {
  isValidOrderTransition,
  maskCustomerContact,
  computeEtaMinutes,
  emitOrderUpdate,
} from '../services/deliveryService.js';
import { issueDeliveryOtp, verifyDeliveryOtpForOrder } from '../services/otpService.js';

const getFrontendBaseUrl = () =>
  (process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');

/** Ensure a DeliveryAgent profile exists for a delivery_agent user. */
const ensureAgentProfile = async (userId, defaults = {}) => {
  let profile = await DeliveryAgent.findOne({ user: userId });
  if (!profile) {
    profile = await DeliveryAgent.create({ user: userId, ...defaults });
  }
  return profile;
};

/* ---------------- AUTH & PROFILE ---------------- */

/** POST /delivery/auth/login — dedicated login verifying delivery_agent role. */
export const deliveryLogin = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;
  if (!email || !password) return next(new AppError('Please provide email and password', 400));

  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    return next(new AppError('Invalid email or password', 401));
  }
  if (user.isBlocked) return next(new AppError('Your account has been blocked. Contact support', 403));
  if (user.role !== 'delivery_agent') {
    return next(new AppError('This portal is restricted to delivery agents', 403));
  }

  await ensureAgentProfile(user._id, { phone: user.phone || '' });
  sendToken(user, 200, res);
});

/** POST /delivery/auth/register — register a delivery agent account + profile. */
export const deliveryRegister = catchAsync(async (req, res, next) => {
  const { name, email, password, phone = '', vehicleType = 'bike', vehicleNumber = '', hubCity = 'Mumbai', servicePincodes = [] } = req.body;
  if (!name || !email || !password) return next(new AppError('Name, email and password are required', 400));
  if (String(password).length < 8) return next(new AppError('Password must be at least 8 characters', 400));

  const existing = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (existing) return next(new AppError('An account with this email already exists', 409));

  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    password,
    phone: String(phone).trim(),
    role: 'delivery_agent',
    isVerified: true,
  });

  await DeliveryAgent.create({
    user: user._id,
    phone: String(phone).trim(),
    vehicleType,
    vehicleNumber: String(vehicleNumber).trim().toUpperCase(),
    hubCity: String(hubCity).trim(),
    servicePincodes: Array.isArray(servicePincodes) ? servicePincodes : [],
  });

  sendToken(user, 201, res);
});

/** GET /delivery/profile */
export const getAgentProfile = catchAsync(async (req, res) => {
  const profile = await ensureAgentProfile(req.user._id, { phone: req.user.phone || '' });
  await profile.populate('user', 'name email phone role isVerified createdAt');
  res.json({ success: true, profile });
});

/** PUT /delivery/profile */
export const updateAgentProfile = catchAsync(async (req, res, next) => {
  const { name, phone, vehicleType, vehicleNumber, hubCity, servicePincodes, isAvailable } = req.body;
  if (name !== undefined) {
    const trimmed = String(name).trim();
    if (trimmed.length < 2) return next(new AppError('Name must be at least 2 characters', 400));
    await User.findByIdAndUpdate(req.user._id, { name: trimmed, ...(phone !== undefined ? { phone: String(phone).trim() } : {}) });
  } else if (phone !== undefined) {
    await User.findByIdAndUpdate(req.user._id, { phone: String(phone).trim() });
  }

  const profile = await ensureAgentProfile(req.user._id);
  if (phone !== undefined) profile.phone = String(phone).trim();
  if (vehicleType !== undefined) profile.vehicleType = vehicleType;
  if (vehicleNumber !== undefined) profile.vehicleNumber = String(vehicleNumber).trim().toUpperCase();
  if (hubCity !== undefined) profile.hubCity = String(hubCity).trim();
  if (servicePincodes !== undefined) {
    profile.servicePincodes = Array.isArray(servicePincodes)
      ? servicePincodes.map((p) => String(p).trim()).filter(Boolean)
      : String(servicePincodes).split(',').map((p) => p.trim()).filter(Boolean);
  }
  if (isAvailable !== undefined) profile.isAvailable = Boolean(isAvailable);

  await profile.save();
  await profile.populate('user', 'name email phone role isVerified createdAt');
  res.json({ success: true, profile });
});

/* ---------------- AGENT STATS & ASSIGNMENTS ---------------- */

/** GET /delivery/stats — daily & lifetime delivery performance. */
export const getAgentStats = catchAsync(async (req, res) => {
  const profile = await ensureAgentProfile(req.user._id);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [statusCounts, deliveredToday, assignedToday] = await Promise.all([
    DeliveryAssignment.aggregate([
      { $match: { agent: req.user._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    DeliveryAssignment.countDocuments({
      agent: req.user._id,
      status: 'delivered',
      completedAt: { $gte: startOfToday },
    }),
    DeliveryAssignment.countDocuments({
      agent: req.user._id,
      assignedAt: { $gte: startOfToday },
    }),
  ]);

  const counts = Object.fromEntries(statusCounts.map((s) => [s._id, s.count]));
  const totalCompleted = counts.delivered || 0;
  const totalPending = counts['assignment-pending'] || 0;
  const totalActive = (counts['assignment-accepted'] || 0) + (counts['out-for-delivery'] || 0) + (counts['delivery-rescheduled'] || 0);
  const totalRejected = counts['assignment-rejected'] || 0;
  const totalFailed = counts['delivery-failed'] || 0;
  const totalCancelled = counts.cancelled || 0;

  res.json({
    success: true,
    stats: {
      deliveredToday,
      assignedToday,
      totalCompleted,
      totalPending,
      totalActive,
      totalRejected,
      totalFailed,
      totalCancelled,
      isAvailable: profile.isAvailable,
      profileStats: profile.stats,
    },
  });
});

/** Format assignment safely for delivery agent (masks customer phone unless active delivery). */
const serializeAssignmentForAgent = (assignment) => {
  const obj = assignment.toObject ? assignment.toObject() : { ...assignment };
  if (obj.order) {
    obj.order.shippingAddress = maskCustomerContact(
      obj.order.shippingAddress,
      obj.status,
      obj.order.status
    );
    delete obj.order.deliveryOtp;
  }
  return obj;
};

/** GET /delivery/assignments — agent's assignments (filterable by status or bucket). */
export const getAgentAssignments = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Number(req.query.limit) || 15);
  const filter = { agent: req.user._id };

  if (req.query.bucket === 'pending') {
    filter.status = 'assignment-pending';
  } else if (req.query.bucket === 'active') {
    filter.status = { $in: ['assignment-accepted', 'out-for-delivery', 'delivery-rescheduled'] };
  } else if (req.query.bucket === 'history') {
    filter.status = { $in: ['delivered', 'assignment-rejected', 'delivery-failed', 'cancelled'] };
  } else if (req.query.status) {
    filter.status = { $in: String(req.query.status).split(',').filter(Boolean) };
  }

  const [assignments, total] = await Promise.all([
    DeliveryAssignment.find(filter)
      .populate({
        path: 'order',
        select: 'orderNumber status deliveryAssignmentStatus paymentMethod paymentStatus totalPrice itemsPrice shippingPrice items shippingAddress estimatedDeliveryAt trackingMeta deliveryOption createdAt deliveredAt',
      })
      .sort('-assignedAt')
      .skip((page - 1) * limit)
      .limit(limit),
    DeliveryAssignment.countDocuments(filter),
  ]);

  res.json({
    success: true,
    assignments: assignments.map(serializeAssignmentForAgent),
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

/** GET /delivery/assignments/:id */
export const getAgentAssignmentById = catchAsync(async (req, res, next) => {
  const assignment = await DeliveryAssignment.findOne({ _id: req.params.id, agent: req.user._id }).populate({
    path: 'order',
    select: '-deliveryOtp.codeHash',
  });
  if (!assignment) return next(new AppError('Delivery assignment not found', 404));
  res.json({ success: true, assignment: serializeAssignmentForAgent(assignment) });
});

/** PUT /delivery/assignments/:id/respond — accept or reject delivery assignment. */
export const respondToAssignment = catchAsync(async (req, res, next) => {
  const { action, reason = '' } = req.body;
  if (!['accept', 'reject'].includes(action)) {
    return next(new AppError('Action must be accept or reject', 400));
  }

  const assignment = await DeliveryAssignment.findOne({ _id: req.params.id, agent: req.user._id });
  if (!assignment) return next(new AppError('Delivery assignment not found', 404));
  if (assignment.status !== 'assignment-pending') {
    return next(new AppError(`Assignment already responded (${assignment.status})`, 400));
  }

  const order = await Order.findById(assignment.order);
  if (!order) return next(new AppError('Associated order not found', 404));
  if (['cancelled', 'delivered', 'refunded'].includes(order.status)) {
    return next(new AppError(`Order is already ${order.status}`, 400));
  }

  const now = new Date();
  const profile = await ensureAgentProfile(req.user._id);

  if (action === 'accept') {
    assignment.status = 'assignment-accepted';
    assignment.respondedAt = now;
    order.deliveryAssignmentStatus = 'assignment-accepted';
    order.assignedAgent = req.user._id;
    order.statusHistory.push({
      status: order.status,
      note: `Delivery partner ${req.user.name} accepted assignment`,
      updatedBy: req.user._id,
    });
    profile.stats.totalAccepted += 1;
  } else {
    if (!String(reason).trim()) {
      return next(new AppError('Please provide a reason when rejecting a delivery assignment', 400));
    }
    assignment.status = 'assignment-rejected';
    assignment.rejectionReason = String(reason).trim();
    assignment.respondedAt = now;
    order.deliveryAssignmentStatus = 'assignment-rejected';
    order.assignedAgent = null;
    order.statusHistory.push({
      status: order.status,
      note: `Delivery assignment rejected by ${req.user.name}: ${assignment.rejectionReason}`,
      updatedBy: req.user._id,
    });
    profile.stats.totalRejected += 1;
  }

  await Promise.all([assignment.save(), order.save(), profile.save()]);

  const io = req.app.get('io');
  emitOrderUpdate(io, order, { assignmentStatus: assignment.status });
  io?.to('staff').emit('delivery:assignment-response', {
    assignmentId: String(assignment._id),
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    agentId: String(req.user._id),
    agentName: req.user.name,
    status: assignment.status,
    rejectionReason: assignment.rejectionReason,
  });

  await assignment.populate('order');
  res.json({ success: true, assignment: serializeAssignmentForAgent(assignment) });
});

/* ---------------- DELIVERY STATUS & LIVE LOCATION ---------------- */

/** PUT /delivery/orders/:orderId/status — agent updates active delivery progress. */
export const updateDeliveryOrderStatus = catchAsync(async (req, res, next) => {
  const { status, note = '', reason = '', rescheduledFor } = req.body;
  const allowedAgentStatuses = ['dispatched', 'out-for-delivery', 'delivery-failed', 'delivery-rescheduled', 'delivered'];
  if (!allowedAgentStatuses.includes(status)) {
    return next(new AppError(`Delivery agents can only set status to: ${allowedAgentStatuses.join(', ')}`, 400));
  }

  const order = await Order.findById(req.params.orderId).populate('user', 'name email');
  if (!order) return next(new AppError('Order not found', 404));
  if (!order.assignedAgent || String(order.assignedAgent) !== String(req.user._id)) {
    return next(new AppError('You are not assigned to this order', 403));
  }

  const assignment = await DeliveryAssignment.findOne({ order: order._id, agent: req.user._id }).sort('-createdAt');
  if (!assignment || assignment.status === 'assignment-pending' || assignment.status === 'assignment-rejected') {
    return next(new AppError('Accept the delivery assignment before updating delivery status', 400));
  }

  if (status === 'delivered') {
    return next(new AppError('Use OTP verification (/delivery/orders/:orderId/otp/verify) to mark order as delivered', 400));
  }

  if (!isValidOrderTransition(order.status, status)) {
    return next(new AppError(`Invalid order transition from "${order.status}" to "${status}"`, 400));
  }

  const now = new Date();
  order.status = status;

  if (status === 'dispatched') {
    order.dispatchedAt = order.dispatchedAt || now;
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: true };
  }
  if (status === 'out-for-delivery') {
    order.outForDeliveryAt = now;
    order.deliveryAssignmentStatus = 'out-for-delivery';
    order.trackingMeta = {
      ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}),
      trackingActive: true,
      etaMinutes: order.trackingMeta?.etaMinutes || 25,
    };
    assignment.status = 'out-for-delivery';
    assignment.pickedUpAt = assignment.pickedUpAt || now;
  } else if (status === 'delivery-failed') {
    order.deliveryAssignmentStatus = 'delivery-failed';
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: false };
    assignment.status = 'delivery-failed';
    assignment.failureReason = String(reason || note || 'Customer unavailable').trim();
    await DeliveryAgent.findOneAndUpdate({ user: req.user._id }, { $inc: { 'stats.totalFailed': 1 } });
  } else if (status === 'delivery-rescheduled') {
    order.deliveryAssignmentStatus = 'delivery-rescheduled';
    order.trackingMeta = { ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}), trackingActive: false };
    assignment.status = 'delivery-rescheduled';
    if (rescheduledFor) {
      assignment.rescheduledFor = new Date(rescheduledFor);
      order.estimatedDeliveryAt = new Date(rescheduledFor);
    }
  }

  const historyNote = note || reason || `Status updated to ${status.replace(/-/g, ' ')}`;
  order.statusHistory.push({ status, note: historyNote, updatedBy: req.user._id });
  assignment.deliveryNote = historyNote;

  await Promise.all([order.save(), assignment.save()]);

  // Automatically issue delivery OTP and notify customer when Out for Delivery
  let otpDispatchInfo = null;
  if (status === 'out-for-delivery') {
    otpDispatchInfo = await issueDeliveryOtp(order, order.user, { ignoreCooldown: true }).catch((e) => {
      console.warn('Auto OTP issue warning:', e.message);
      return null;
    });
  }

  const customerId = order.user?._id || order.user;
  const titles = {
    dispatched: 'Order dispatched 🚚',
    'out-for-delivery': 'Out for delivery 📦',
    'delivery-failed': 'Delivery attempt failed',
    'delivery-rescheduled': 'Delivery rescheduled',
  };

  await Notification.create({
    user: customerId,
    title: titles[status] || 'Delivery update',
    message: `Order ${order.orderNumber}: ${historyNote}`,
    type: 'order',
    link: `/track-order/${order._id}`,
  });

  if (order.user?.email && status === 'dispatched') {
    sendEmail({
      to: order.user.email,
      subject: `Order Dispatched — ${order.orderNumber}`,
      html: emailTemplate(
        'Your order is on its way 🚚',
        `Hi ${order.user.name},<br/>Order <strong>${order.orderNumber}</strong> has been dispatched with delivery partner <strong>${req.user.name}</strong>.`,
        'Track Live Order',
        `${getFrontendBaseUrl()}/track-order/${order._id}`
      ),
    }).catch((e) => console.warn('Dispatch email failed:', e.message));
  }

  emitOrderUpdate(req.app.get('io'), order, { assignmentStatus: assignment.status });

  res.json({
    success: true,
    order: { ...order.toObject(), deliveryOtp: undefined },
    assignment,
    otpIssued: Boolean(otpDispatchInfo),
  });
});

/** POST /delivery/orders/:orderId/location — HTTP fallback/explicit GPS push from agent. */
export const updateDeliveryLocation = catchAsync(async (req, res, next) => {
  const { lat, lng, accuracy = null, heading = null, speed = null } = req.body;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng) || numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) {
    return next(new AppError('Valid latitude and longitude are required', 400));
  }

  const order = await Order.findById(req.params.orderId);
  if (!order) return next(new AppError('Order not found', 404));
  if (!order.assignedAgent || String(order.assignedAgent) !== String(req.user._id)) {
    return next(new AppError('Only the assigned delivery agent can update location', 403));
  }
  if (!['dispatched', 'out-for-delivery'].includes(order.status)) {
    return next(new AppError(`Location tracking is closed for order status "${order.status}"`, 400));
  }

  const etaMinutes = computeEtaMinutes(
    numLat,
    numLng,
    order.trackingMeta?.destinationLat,
    order.trackingMeta?.destinationLng
  );
  const recordedAt = new Date();

  const point = await DeliveryLocation.create({
    order: order._id,
    agent: req.user._id,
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
    { user: req.user._id },
    { currentLocation: { lat: numLat, lng: numLng, updatedAt: recordedAt } }
  );

  const payload = {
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

  req.app.get('io')?.to(`order:${order._id}`).emit('delivery:location-update', payload);
  res.json({ success: true, location: point, trackingMeta: order.trackingMeta });
});

/* ---------------- OTP DELIVERY VERIFICATION ---------------- */

/** POST /delivery/orders/:orderId/otp/send — generate/resend 6-digit OTP to customer. */
export const sendDeliveryOtp = catchAsync(async (req, res, next) => {
  const order = await Order.findById(req.params.orderId).populate('user', 'name email');
  if (!order) return next(new AppError('Order not found', 404));

  const isStaff = ['admin', 'manager'].includes(req.user.role);
  const isAssignedAgent = order.assignedAgent && String(order.assignedAgent) === String(req.user._id);
  if (!isStaff && !isAssignedAgent) {
    return next(new AppError('Unauthorized to send OTP for this order', 403));
  }
  if (!['dispatched', 'shipped', 'out-for-delivery', 'delivery-rescheduled'].includes(order.status)) {
    return next(new AppError(`Cannot issue delivery OTP while order status is "${order.status}"`, 400));
  }

  const info = await issueDeliveryOtp(order, order.user);
  res.json({
    success: true,
    message: 'Delivery verification OTP sent to customer',
    expiresAt: info.expiresAt,
    cooldownSeconds: info.cooldownSeconds,
  });
});

/** POST /delivery/orders/:orderId/otp/verify — verify OTP & complete delivery. */
export const verifyDeliveryOtpAndComplete = catchAsync(async (req, res, next) => {
  const { otp, note = '' } = req.body;
  const order = await Order.findById(req.params.orderId)
    .select('+deliveryOtp.codeHash')
    .populate('user', 'name email');
  if (!order) return next(new AppError('Order not found', 404));

  if (!order.assignedAgent || String(order.assignedAgent) !== String(req.user._id)) {
    return next(new AppError('Only the assigned delivery partner can verify delivery OTP', 403));
  }
  if (!['out-for-delivery', 'shipped', 'dispatched'].includes(order.status)) {
    return next(new AppError(`Order cannot be marked delivered from status "${order.status}"`, 400));
  }

  const verification = await verifyDeliveryOtpForOrder(order, otp, req.user._id);
  const now = new Date();

  order.status = 'delivered';
  order.deliveryAssignmentStatus = 'delivered';
  order.deliveredAt = now;
  if (order.paymentMethod === 'cod') {
    order.paymentStatus = 'paid';
  }
  order.trackingMeta = {
    ...(order.trackingMeta?.toObject?.() || order.trackingMeta || {}),
    trackingActive: false,
    etaMinutes: 0,
  };
  order.statusHistory.push({
    status: 'delivered',
    note: note || `Delivered & OTP verified by ${req.user.name}`,
    updatedBy: req.user._id,
  });

  await order.save();

  const assignment = await DeliveryAssignment.findOne({ order: order._id, agent: req.user._id }).sort('-createdAt');
  if (assignment) {
    assignment.status = 'delivered';
    assignment.completedAt = now;
    assignment.otpVerified = true;
    assignment.otpVerifiedAt = verification.verifiedAt;
    if (note) assignment.deliveryNote = note;
    await assignment.save();
  }

  await DeliveryAgent.findOneAndUpdate(
    { user: req.user._id },
    { $inc: { 'stats.totalDelivered': 1 } }
  );

  const customerId = order.user?._id || order.user;
  await Notification.create({
    user: customerId,
    title: 'Order delivered ✅',
    message: `Order ${order.orderNumber} has been delivered and OTP-verified.`,
    type: 'order',
    link: `/track-order/${order._id}`,
  });

  if (order.user?.email) {
    sendEmail({
      to: order.user.email,
      subject: `Order Delivered — ${order.orderNumber}`,
      html: emailTemplate(
        'Order Delivered ✅',
        `Hi ${order.user.name},<br/>Your order <strong>${order.orderNumber}</strong> was successfully delivered on ${now.toLocaleString('en-IN')}.`,
        'View Order',
        `${getFrontendBaseUrl()}/dashboard/orders/${order._id}`
      ),
    }).catch((e) => console.warn('Delivery confirmation email failed:', e.message));
  }

  const io = req.app.get('io');
  emitOrderUpdate(io, order, { assignmentStatus: 'delivered', trackingActive: false });
  io?.to(`order:${order._id}`).emit('tracking:stopped', {
    orderId: String(order._id),
    status: 'delivered',
    deliveredAt: now.toISOString(),
  });

  res.json({
    success: true,
    message: 'OTP verified. Order marked as delivered.',
    verifiedAt: verification.verifiedAt,
    order: { ...order.toObject(), deliveryOtp: { verifiedAt: verification.verifiedAt, verifiedBy: req.user._id } },
  });
});

/* ---------------- ADMIN / MANAGER DISPATCH ---------------- */

/** GET /delivery/admin/agents — list delivery agents + active load for dispatch. */
export const getDeliveryAgents = catchAsync(async (req, res) => {
  const users = await User.find({ role: 'delivery_agent', isBlocked: false }).select('name email phone isVerified createdAt').lean();
  const profiles = await DeliveryAgent.find({ user: { $in: users.map((u) => u._id) } }).lean();
  const activeCounts = await DeliveryAssignment.aggregate([
    { $match: { status: { $in: ['assignment-pending', 'assignment-accepted', 'out-for-delivery'] } } },
    { $group: { _id: '$agent', activeCount: { $sum: 1 } } },
  ]);

  const profileMap = new Map(profiles.map((p) => [String(p.user), p]));
  const loadMap = new Map(activeCounts.map((c) => [String(c._id), c.activeCount]));

  const agents = users.map((u) => {
    const profile = profileMap.get(String(u._id)) || {};
    return {
      _id: u._id,
      name: u.name,
      email: u.email,
      phone: profile.phone || u.phone || '',
      vehicleType: profile.vehicleType || 'bike',
      vehicleNumber: profile.vehicleNumber || '',
      hubCity: profile.hubCity || 'Mumbai',
      servicePincodes: profile.servicePincodes || [],
      isAvailable: profile.isAvailable !== false,
      stats: profile.stats || {},
      activeDeliveries: loadMap.get(String(u._id)) || 0,
    };
  });

  res.json({ success: true, agents });
});

/** POST /delivery/admin/agents — admin creates a delivery agent account. */
export const createDeliveryAgent = catchAsync(async (req, res, next) => {
  const { name, email, password, phone = '', vehicleType = 'bike', vehicleNumber = '', hubCity = 'Mumbai', servicePincodes = [] } = req.body;
  if (!name || !email || !password) return next(new AppError('Name, email and password are required', 400));

  const existing = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (existing) return next(new AppError('An account with this email already exists', 409));

  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    password,
    phone: String(phone).trim(),
    role: 'delivery_agent',
    isVerified: true,
  });

  const profile = await DeliveryAgent.create({
    user: user._id,
    phone: String(phone).trim(),
    vehicleType,
    vehicleNumber: String(vehicleNumber).trim().toUpperCase(),
    hubCity: String(hubCity).trim(),
    servicePincodes: Array.isArray(servicePincodes) ? servicePincodes : String(servicePincodes).split(',').map((s) => s.trim()).filter(Boolean),
  });

  const safeUser = user.toObject();
  delete safeUser.password;
  res.status(201).json({ success: true, agent: { ...safeUser, profile } });
});

/** POST /delivery/admin/assign — assign an order to a delivery agent. */
export const assignOrderToAgent = catchAsync(async (req, res, next) => {
  const { orderId, agentId, estimatedDeliveryAt } = req.body;
  if (!orderId || !agentId) return next(new AppError('orderId and agentId are required', 400));

  const [order, agent] = await Promise.all([
    Order.findById(orderId),
    User.findOne({ _id: agentId, role: 'delivery_agent', isBlocked: false }),
  ]);
  if (!order) return next(new AppError('Order not found', 404));
  if (!agent) return next(new AppError('Active delivery agent not found', 404));
  if (['delivered', 'cancelled', 'returned', 'refunded'].includes(order.status)) {
    return next(new AppError(`Cannot assign delivery agent to a ${order.status} order`, 400));
  }

  // Cancel any open pending/accepted assignment if re-assigning
  await DeliveryAssignment.updateMany(
    { order: order._id, status: { $in: ['assignment-pending', 'assignment-accepted'] } },
    { status: 'cancelled', deliveryNote: 'Reassigned by dispatch' }
  );

  const assignment = await DeliveryAssignment.create({
    order: order._id,
    agent: agent._id,
    assignedBy: req.user._id,
    status: 'assignment-pending',
    assignedAt: new Date(),
  });

  order.assignedAgent = agent._id;
  order.deliveryAssignmentStatus = 'assignment-pending';
  if (estimatedDeliveryAt) {
    order.estimatedDeliveryAt = new Date(estimatedDeliveryAt);
  } else if (!order.estimatedDeliveryAt) {
    order.estimatedDeliveryAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  }
  order.statusHistory.push({
    status: order.status,
    note: `Assigned to delivery partner ${agent.name}`,
    updatedBy: req.user._id,
  });

  await Promise.all([
    order.save(),
    DeliveryAgent.findOneAndUpdate(
      { user: agent._id },
      { $inc: { 'stats.totalAssigned': 1 } },
      { upsert: true }
    ),
  ]);

  await Notification.create({
    user: agent._id,
    title: `New delivery assignment: ${order.orderNumber}`,
    message: `Deliver to ${order.shippingAddress?.city || ''} (${order.shippingAddress?.pincode || ''}). Accept or reject in your dashboard.`,
    type: 'order',
    link: '/delivery/assignments',
  });

  const io = req.app.get('io');
  io?.to(`agent:${agent._id}`).emit('assignment:new', {
    assignmentId: String(assignment._id),
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    city: order.shippingAddress?.city,
    pincode: order.shippingAddress?.pincode,
  });
  emitOrderUpdate(io, order, { assignmentStatus: 'assignment-pending' });

  res.status(201).json({ success: true, assignment, order: { ...order.toObject(), deliveryOtp: undefined } });
});

/** GET /delivery/admin/assignments — list all assignments for staff dispatch view. */
export const getAllAssignments = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 20;
  const filter = {};
  if (req.query.status) filter.status = req.query.status;

  const [assignments, total] = await Promise.all([
    DeliveryAssignment.find(filter)
      .populate('agent', 'name email phone')
      .populate('order', 'orderNumber status totalPrice paymentMethod paymentStatus shippingAddress')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    DeliveryAssignment.countDocuments(filter),
  ]);

  res.json({ success: true, assignments, total, page, pages: Math.ceil(total / limit) });
});
