import mongoose from 'mongoose';

const deliveryAgentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    phone: { type: String, trim: true, default: '' },
    vehicleType: { type: String, enum: ['bike', 'scooter', 'van', 'car', 'bicycle'], default: 'bike' },
    vehicleNumber: { type: String, trim: true, uppercase: true, default: '' },
    hubCity: { type: String, trim: true, default: 'Mumbai' },
    servicePincodes: [{ type: String, trim: true }],
    isAvailable: { type: Boolean, default: true, index: true },
    isActive: { type: Boolean, default: true, index: true },
    currentLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      updatedAt: { type: Date, default: null },
    },
    stats: {
      totalAssigned: { type: Number, default: 0 },
      totalAccepted: { type: Number, default: 0 },
      totalRejected: { type: Number, default: 0 },
      totalDelivered: { type: Number, default: 0 },
      totalFailed: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

deliveryAgentSchema.index({ hubCity: 1, isAvailable: 1 });

export default mongoose.model('DeliveryAgent', deliveryAgentSchema);
