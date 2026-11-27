import mongoose from 'mongoose';

const ASSIGNMENT_STATUSES = [
  'assignment-pending',
  'assignment-accepted',
  'assignment-rejected',
  'out-for-delivery',
  'delivered',
  'delivery-failed',
  'delivery-rescheduled',
  'cancelled',
];

const deliveryAssignmentSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ASSIGNMENT_STATUSES, default: 'assignment-pending', index: true },
    rejectionReason: { type: String, trim: true, default: '' },
    failureReason: { type: String, trim: true, default: '' },
    deliveryNote: { type: String, trim: true, default: '' },
    rescheduledFor: { type: Date, default: null },
    assignedAt: { type: Date, default: Date.now },
    respondedAt: { type: Date, default: null },
    pickedUpAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    otpVerified: { type: Boolean, default: false },
    otpVerifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

deliveryAssignmentSchema.index({ agent: 1, status: 1, createdAt: -1 });
deliveryAssignmentSchema.index({ order: 1, createdAt: -1 });

export { ASSIGNMENT_STATUSES };
export default mongoose.model('DeliveryAssignment', deliveryAssignmentSchema);
