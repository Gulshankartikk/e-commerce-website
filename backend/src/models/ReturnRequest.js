import mongoose from 'mongoose';

const RETURN_REASONS = [
  'defective',
  'wrong_item',
  'damaged',
  'not_as_described',
  'size_fit',
  'changed_mind',
  'other',
];

const RETURN_STATUSES = [
  'return-requested',
  'under-review',
  'approved',
  'rejected',
  'pickup-scheduled',
  'product-received',
  'completed',
  'cancelled',
];

const REFUND_STATUSES = [
  'Refund Requested',
  'Under Review',
  'Approved',
  'Rejected',
  'Pickup Scheduled',
  'Product Received',
  'Refund Processing',
  'Refunded',
  'Refund Failed',
];

const returnRequestSchema = new mongoose.Schema(
  {
    requestNumber: { type: String, unique: true, required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
        name: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
        price: { type: Number, required: true },
      },
    ],
    reason: { type: String, enum: RETURN_REASONS, required: true },
    description: { type: String, trim: true, maxlength: 1500, required: true },
    images: [{ url: { type: String, required: true }, publicId: { type: String, default: '' } }],
    status: { type: String, enum: RETURN_STATUSES, default: 'return-requested', index: true },
    refundStatus: { type: String, enum: REFUND_STATUSES, default: 'Refund Requested', index: true },
    rejectionReason: { type: String, trim: true, default: '' },
    inspectionNotes: { type: String, trim: true, default: '' },
    pickupAgent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    pickupScheduledAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    deductionAmount: { type: Number, default: 0, min: 0 },
    refundAmount: { type: Number, required: true, min: 0 },
    reverseShipment: {
      provider: { type: String, enum: ['shiprocket', 'internal', 'none'], default: 'none' },
      shiprocketOrderId: { type: String, default: null },
      shipmentId: { type: String, default: null },
      awbCode: { type: String, default: null },
      courierName: { type: String, default: null },
      courierCompanyId: { type: String, default: null },
      trackingUrl: { type: String, default: null },
      shipmentStatus: { type: String, default: 'not_created' },
      pickupScheduledDate: { type: Date, default: null },
      lastTrackingUpdate: { type: Date, default: null },
      lastError: { type: String, default: null },
      trackingHistory: [
        {
          status: String,
          normalizedStatus: String,
          activity: String,
          location: String,
          timestamp: { type: Date, default: Date.now },
          eventHash: String,
        },
      ],
    },
    timeline: [
      {
        status: String,
        refundStatus: String,
        note: String,
        at: { type: Date, default: Date.now },
        actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      },
    ],
  },
  { timestamps: true }
);

returnRequestSchema.index({ user: 1, createdAt: -1 });
returnRequestSchema.index({ order: 1, status: 1 });
returnRequestSchema.index({ 'reverseShipment.shipmentId': 1 }, { sparse: true });
returnRequestSchema.index({ 'reverseShipment.awbCode': 1 }, { sparse: true });

export { RETURN_REASONS, RETURN_STATUSES, REFUND_STATUSES };
export default mongoose.model('ReturnRequest', returnRequestSchema);
