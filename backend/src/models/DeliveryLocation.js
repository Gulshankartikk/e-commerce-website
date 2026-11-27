import mongoose from 'mongoose';

const deliveryLocationSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    accuracy: { type: Number, default: null },
    heading: { type: Number, default: null },
    speed: { type: Number, default: null },
    etaMinutes: { type: Number, default: null },
    recordedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

deliveryLocationSchema.index({ order: 1, recordedAt: -1 });

export default mongoose.model('DeliveryLocation', deliveryLocationSchema);
