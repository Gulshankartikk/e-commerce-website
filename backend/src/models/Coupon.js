import mongoose from 'mongoose';

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, default: '' },
    discountType: { type: String, enum: ['percent', 'flat', 'free_shipping'], required: true },
    discountValue: { type: Number, required: true, min: 0, default: 0 },
    scope: { type: String, enum: ['all', 'category', 'product'], default: 'all' },
    applicableCategories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    applicableProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    minOrderAmount: { type: Number, default: 0 },
    maxDiscount: { type: Number, default: null }, // cap for percent coupons
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    usageLimit: { type: Number, default: null }, // total redemptions allowed
    perUserUsageLimit: { type: Number, default: null }, // per-user redemptions allowed
    usedCount: { type: Number, default: 0 },
    redeemedBy: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, count: { type: Number, default: 0 } }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

/** Compute simple discount for a given subtotal (backward-compatible helper). */
couponSchema.methods.computeDiscount = function (subtotal) {
  const now = new Date();
  if (!this.isActive || this.expiresAt < now) return 0;
  if (this.startsAt && this.startsAt > now) return 0;
  if (this.usageLimit !== null && this.usedCount >= this.usageLimit) return 0;
  if (subtotal < this.minOrderAmount) return 0;
  if (this.discountType === 'free_shipping') return 0;
  let discount = this.discountType === 'percent' ? (subtotal * this.discountValue) / 100 : this.discountValue;
  if (this.discountType === 'percent' && this.maxDiscount) discount = Math.min(discount, this.maxDiscount);
  return Math.min(Math.round(discount), subtotal);
};

/**
 * Evaluate coupon eligibility and exact discount against active cart items and user.
 * Supports percentage, flat, category-specific, product-specific, and free-shipping coupons.
 */
couponSchema.methods.evaluateForCart = function (activeItems = [], userId = null) {
  const now = new Date();
  if (!this.isActive) return { valid: false, discount: 0, freeShipping: false, reason: 'Coupon is inactive' };
  if (this.startsAt && this.startsAt > now) return { valid: false, discount: 0, freeShipping: false, reason: 'Coupon is not active yet' };
  if (this.expiresAt < now) return { valid: false, discount: 0, freeShipping: false, reason: 'Coupon has expired' };
  if (this.usageLimit !== null && this.usedCount >= this.usageLimit) {
    return { valid: false, discount: 0, freeShipping: false, reason: 'Coupon usage limit reached' };
  }
  if (userId && this.perUserUsageLimit !== null) {
    const entry = (this.redeemedBy || []).find((r) => String(r.user) === String(userId));
    if (entry && entry.count >= this.perUserUsageLimit) {
      return { valid: false, discount: 0, freeShipping: false, reason: 'You have reached the usage limit for this coupon' };
    }
  }

  let eligibleSubtotal = 0;
  const catSet = new Set((this.applicableCategories || []).map((id) => String(id)));
  const prodSet = new Set((this.applicableProducts || []).map((id) => String(id)));

  for (const item of activeItems) {
    const prod = item.product;
    if (!prod || !prod.isActive) continue;
    const lineTotal = (prod.price || 0) * item.quantity;
    if (this.scope === 'all') {
      eligibleSubtotal += lineTotal;
    } else if (this.scope === 'category') {
      const prodCat = String(prod.category?._id || prod.category || '');
      if (catSet.has(prodCat)) eligibleSubtotal += lineTotal;
    } else if (this.scope === 'product') {
      if (prodSet.has(String(prod._id))) eligibleSubtotal += lineTotal;
    }
  }

  if (eligibleSubtotal <= 0) {
    return { valid: false, discount: 0, freeShipping: false, reason: 'Coupon does not apply to items in your cart' };
  }
  if (eligibleSubtotal < this.minOrderAmount) {
    return {
      valid: false,
      discount: 0,
      freeShipping: false,
      reason: `Minimum eligible order of ₹${this.minOrderAmount} required`,
    };
  }

  if (this.discountType === 'free_shipping') {
    return { valid: true, discount: 0, freeShipping: true, reason: null };
  }

  let discount = this.discountType === 'percent' ? (eligibleSubtotal * this.discountValue) / 100 : this.discountValue;
  if (this.discountType === 'percent' && this.maxDiscount) discount = Math.min(discount, this.maxDiscount);
  discount = Math.min(Math.round(discount), eligibleSubtotal);
  if (discount <= 0) {
    return { valid: false, discount: 0, freeShipping: false, reason: 'Coupon is not applicable' };
  }
  return { valid: true, discount, freeShipping: false, reason: null };
};

export default mongoose.model('Coupon', couponSchema);
