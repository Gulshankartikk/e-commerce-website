import Wishlist from '../models/Wishlist.js';
import Product from '../models/Product.js';
import Cart from '../models/Cart.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';

const POPULATE = { path: 'products', select: 'name slug price mrp images ratingsAverage ratingsCount stock isActive' };

const getOrCreate = async (userId) =>
  Wishlist.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId, products: [], itemsMeta: [] } },
    { upsert: true, new: true }
  ).populate(POPULATE);

/** Build smart price-drop & back-in-stock alerts from wishlist metadata. */
const buildWishlistAlerts = (wishlist) => {
  const metaMap = new Map((wishlist.itemsMeta || []).map((m) => [String(m.product), m]));
  const priceDrops = [];
  const backInStock = [];

  for (const p of wishlist.products || []) {
    if (!p || !p._id) continue;
    const m = metaMap.get(String(p._id));
    if (!m) continue;
    if (m.alertPriceDrop !== false && m.addedPrice > 0 && p.price < m.addedPrice) {
      priceDrops.push({
        productId: p._id,
        name: p.name,
        slug: p.slug,
        previousPrice: m.addedPrice,
        currentPrice: p.price,
        dropAmount: m.addedPrice - p.price,
      });
    }
    if (m.alertRestock !== false && m.wasOutOfStock && p.stock > 0) {
      backInStock.push({
        productId: p._id,
        name: p.name,
        slug: p.slug,
        stock: p.stock,
      });
    }
  }
  return { priceDrops, backInStock };
};

/** GET /wishlist */
export const getWishlist = catchAsync(async (req, res) => {
  const wishlist = await getOrCreate(req.user._id);
  const alerts = buildWishlistAlerts(wishlist);
  res.json({ success: true, wishlist, alerts });
});

/** POST /wishlist/:productId — atomic toggle add/remove while capturing price/stock baseline for alerts. */
export const toggleWishlist = catchAsync(async (req, res, next) => {
  const product = await Product.findById(req.params.productId).lean();
  if (!product) return next(new AppError('Product not found', 404));

  await Wishlist.findOneAndUpdate(
    { user: req.user._id },
    { $setOnInsert: { user: req.user._id, products: [], itemsMeta: [] } },
    { upsert: true, new: true }
  );

  // Try atomic remove first
  let wishlist = await Wishlist.findOneAndUpdate(
    { user: req.user._id, products: product._id },
    { $pull: { products: product._id, itemsMeta: { product: product._id } } },
    { new: true }
  ).populate(POPULATE);

  let added = false;
  if (!wishlist) {
    // Atomic add when not present
    added = true;
    wishlist = await Wishlist.findOneAndUpdate(
      { user: req.user._id, products: { $ne: product._id } },
      {
        $addToSet: { products: product._id },
        $push: {
          itemsMeta: {
            product: product._id,
            addedPrice: product.price,
            wasOutOfStock: product.stock <= 0,
            alertPriceDrop: true,
            alertRestock: true,
          },
        },
      },
      { new: true }
    ).populate(POPULATE);

    if (!wishlist) {
      wishlist = await getOrCreate(req.user._id);
    }
  }

  const alerts = buildWishlistAlerts(wishlist);
  res.json({ success: true, wishlist, alerts, added });
});

/** POST /wishlist/:productId/move-to-cart — move item from wishlist into active cart. */
export const moveWishlistItemToCart = catchAsync(async (req, res, next) => {
  const product = await Product.findById(req.params.productId);
  if (!product || !product.isActive) return next(new AppError('Product is unavailable', 404));
  if (product.stock < 1) return next(new AppError('Product is currently out of stock', 400));

  let cart = await Cart.findOne({ user: req.user._id });
  if (!cart) cart = await Cart.create({ user: req.user._id, items: [] });

  const existing = cart.items.find((i) => String(i.product) === String(product._id) && !i.savedForLater);
  if (existing) {
    if (existing.quantity + 1 > product.stock) return next(new AppError(`Only ${product.stock} left in stock`, 400));
    if (existing.quantity + 1 > 10) return next(new AppError('Maximum 10 units per product', 400));
    existing.quantity += 1;
  } else {
    cart.items.push({ product: product._id, quantity: 1 });
  }
  await cart.save();

  const wishlist =
    (await Wishlist.findOneAndUpdate(
      { user: req.user._id },
      { $pull: { products: product._id, itemsMeta: { product: product._id } } },
      { new: true }
    ).populate(POPULATE)) || (await getOrCreate(req.user._id));

  res.json({ success: true, wishlist, alerts: buildWishlistAlerts(wishlist), message: 'Moved to cart' });
});
