import mongoose from 'mongoose';
import { REFUND_STATUSES } from './ReturnRequest.js';

const refundSchema = new mongoose.Schema(
  {
    refundNumber: { type: String, unique: true, required: true },
    returnRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ReturnRequest', required: true, unique: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: ['stripe', 'razorpay', 'store_credit', 'bank_transfer'], required: true },
    gatewayRefundId: { type: String, default: '' },
    status: { type: String, enum: REFUND_STATUSES, default: 'Refund Requested', index: true },
    failureReason: { type: String, default: '' },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    processedAt: { type: Date, default: null },
    transactionLog: [
      {
        status: String,
        note: String,
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

refundSchema.index({ order: 1 }, { unique: true });

export default mongoose.model('Refund', refundSchema);
