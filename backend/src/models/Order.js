import mongoose from 'mongoose';

/** Snapshot of a purchased product — immutable even if the product changes later. */
const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    image: { type: String, default: '' },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    variant: { color: { type: String, default: '' }, size: { type: String, default: '' } },
  },
  { _id: true }
);

const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'packed',
  'dispatched',
  'shipped',
  'out-for-delivery',
  'delivered',
  'delivery-failed',
  'delivery-rescheduled',
  'cancelled',
  'return-requested',
  'returned',
  'refunded',
];

const DELIVERY_ASSIGNMENT_STATUSES = [
  'unassigned',
  'assignment-pending',
  'assignment-accepted',
  'assignment-rejected',
  'out-for-delivery',
  'delivered',
  'delivery-failed',
  'delivery-rescheduled',
  'cancelled',
];

const SHIPMENT_STATUSES = [
  'not_created',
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
  'lost_damaged',
  'creation_failed',
];

const shipmentTrackingEventSchema = new mongoose.Schema(
  {
    status: { type: String, default: '' },
    normalizedStatus: { type: String, default: '' },
    rawStatusId: { type: Number, default: null },
    activity: { type: String, default: '' },
    location: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now },
    eventHash: { type: String, default: '' },
    source: {
      type: String,
      enum: ['shiprocket_api', 'shiprocket_webhook', 'admin', 'system'],
      default: 'shiprocket_api',
    },
  },
  { _id: false }
);

const shipmentAuditSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    note: { type: String, default: '' },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    at: { type: Date, default: Date.now },
    success: { type: Boolean, default: true },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, unique: true, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    items: [orderItemSchema],
    shippingAddress: {
      fullName: String, phone: String, line1: String, line2: String,
      city: String, state: String, pincode: String, country: { type: String, default: 'India' },
    },
    deliveryOption: { type: String, enum: ['standard', 'express'], default: 'standard' },
    paymentMethod: { type: String, enum: ['stripe', 'razorpay', 'cod', 'upi', 'card', 'netbanking'], required: true },
    paymentStatus: { type: String, enum: ['pending', 'paid', 'failed', 'refunded'], default: 'pending' },
    paymentInfo: {
      id: String,
      provider: String,
      signature: String,
      methodDetail: String,
      last4: String,
      brand: String,
      bankCode: String,
      upiId: String,
    },
    itemsPrice: { type: Number, required: true },
    shippingPrice: { type: Number, default: 0 },
    taxPrice: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    couponCode: { type: String, default: null },
    totalPrice: { type: Number, required: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending' },
    deliveryAssignmentStatus: { type: String, enum: DELIVERY_ASSIGNMENT_STATUSES, default: 'unassigned' },
    assignedAgent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    estimatedDeliveryAt: { type: Date, default: null },
    dispatchedAt: { type: Date, default: null },
    outForDeliveryAt: { type: Date, default: null },
    trackingMeta: {
      lastLat: { type: Number, default: null },
      lastLng: { type: Number, default: null },
      lastUpdatedAt: { type: Date, default: null },
      destinationLat: { type: Number, default: null },
      destinationLng: { type: Number, default: null },
      etaMinutes: { type: Number, default: null },
      trackingActive: { type: Boolean, default: false },
    },
    deliveryOtp: {
      codeHash: { type: String, select: false },
      expiresAt: { type: Date, default: null },
      attempts: { type: Number, default: 0 },
      maxAttempts: { type: Number, default: 5 },
      lastSentAt: { type: Date, default: null },
      verifiedAt: { type: Date, default: null },
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    statusHistory: [
      {
        status: { type: String, enum: ORDER_STATUSES },
        at: { type: Date, default: Date.now },
        note: String,
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      },
    ],
    deliveredAt: Date,
    cancelledAt: Date,
    shipment: {
      provider: { type: String, enum: ['shiprocket', 'internal', 'none'], default: 'none' },
      shiprocketOrderId: { type: String, default: null },
      shipmentId: { type: String, default: null },
      awbCode: { type: String, default: null },
      courierName: { type: String, default: null },
      courierCompanyId: { type: String, default: null },
      trackingUrl: { type: String, default: null },
      labelUrl: { type: String, default: null },
      manifestUrl: { type: String, default: null },
      pickupLocation: { type: String, default: null },
      pickupStatus: { type: String, default: null },
      pickupTokenNumber: { type: String, default: null },
      shipmentStatus: { type: String, enum: SHIPMENT_STATUSES, default: 'not_created' },
      rawStatus: { type: String, default: null },
      rawStatusId: { type: Number, default: null },
      createdAt: { type: Date, default: null },
      estimatedDeliveryDate: { type: Date, default: null },
      pickupScheduledDate: { type: Date, default: null },
      lastTrackingUpdate: { type: Date, default: null },
      lastWebhookEventAt: { type: Date, default: null },
      lastError: { type: String, default: null },
      retryCount: { type: Number, default: 0 },
      idempotencyKey: { type: String, default: null },
      dimensions: {
        lengthCm: { type: Number, default: 15 },
        breadthCm: { type: Number, default: 12 },
        heightCm: { type: Number, default: 10 },
        weightKg: { type: Number, default: 0.5 },
      },
      trackingHistory: [shipmentTrackingEventSchema],
      auditLog: [shipmentAuditSchema],
      notificationsSent: [{ type: String }],
    },
  },
  { timestamps: true }
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1 });
orderSchema.index({ assignedAgent: 1, status: 1 });
orderSchema.index({ deliveryAssignmentStatus: 1 });
orderSchema.index({ 'shipment.shipmentId': 1 }, { sparse: true });
orderSchema.index({ 'shipment.awbCode': 1 }, { sparse: true });
orderSchema.index({ 'shipment.shiprocketOrderId': 1 }, { sparse: true });
orderSchema.index({ 'shipment.shipmentStatus': 1 });
orderSchema.index({ 'shipment.idempotencyKey': 1 }, { sparse: true });

export { ORDER_STATUSES, DELIVERY_ASSIGNMENT_STATUSES, SHIPMENT_STATUSES };
export default mongoose.model('Order', orderSchema);
