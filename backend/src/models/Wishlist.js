import mongoose from 'mongoose';

const wishlistSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    products: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    itemsMeta: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
        addedPrice: { type: Number, default: 0 },
        wasOutOfStock: { type: Boolean, default: false },
        alertPriceDrop: { type: Boolean, default: true },
        alertRestock: { type: Boolean, default: true },
        addedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

export default mongoose.model('Wishlist', wishlistSchema);
