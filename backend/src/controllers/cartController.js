import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';

const CART_POPULATE = { path: 'items.product', select: 'name slug price mrp images stock isActive variants category' };

// Pricing rules (INR): free shipping over ₹999, express adds ₹99, GST 18% included in listed price presentation
export const SHIPPING_FREE_ABOVE = 999;
export const SHIPPING_FLAT = 79;
export const EXPRESS_EXTRA = 99;
export const TAX_RATE = 0.18;

/** Compute cart totals server-side (single source of truth for pricing). */
export const computeTotals = (cart, deliveryOption = 'standard') => {
  const active = cart.items.filter((i) => !i.savedForLater && i.product && i.product.isActive);
  const itemsPrice = active.reduce((sum, i) => sum + i.product.price * i.quantity, 0);
  let shippingPrice =
    itemsPrice === 0 || itemsPrice >= SHIPPING_FREE_ABOVE || cart.coupon?.freeShipping
      ? 0
      : SHIPPING_FLAT;
  if (deliveryOption === 'express' && itemsPrice > 0) shippingPrice += EXPRESS_EXTRA;
  const discount = Math.min(cart.coupon?.discount || 0, itemsPrice);
  // GST computed on the discounted goods value
  const taxPrice = Math.round((itemsPrice - discount) * TAX_RATE);
  const totalPrice = itemsPrice - discount + shippingPrice + taxPrice;
  return { itemsPrice, shippingPrice, taxPrice, discount, freeShipping: Boolean(cart.coupon?.freeShipping), totalPrice };
};

/** Find or create the user's cart (race-safe under concurrent initial requests). */
const getOrCreateCart = async (userId) => {
  let cart = await Cart.findOne({ user: userId }).populate(CART_POPULATE);
  if (!cart) {
    try {
      cart = await Cart.create({ user: userId, items: [] });
    } catch (err) {
      if (err.code === 11000) {
        cart = await Cart.findOne({ user: userId }).populate(CART_POPULATE);
      } else {
        throw err;
      }
    }
  }
  return cart;
};

const respond = (res, cart, deliveryOption) =>
  res.json({ success: true, cart, totals: computeTotals(cart, deliveryOption) });

/** Recompute or clear applied coupon whenever active cart subtotal changes. */
const syncCoupon = async (cart) => {
  if (!cart.coupon?.code) return;
  const coupon = await Coupon.findOne({ code: cart.coupon.code });
  const activeItems = cart.items.filter((i) => !i.savedForLater && i.product && i.product.isActive);
  if (!coupon) {
    cart.coupon = { code: null, discount: 0, freeShipping: false };
    return;
  }
  const evalRes = coupon.evaluateForCart(activeItems, cart.user);
  cart.coupon = evalRes.valid
    ? { code: coupon.code, discount: evalRes.discount, freeShipping: evalRes.freeShipping }
    : { code: null, discount: 0, freeShipping: false };
};

/** GET /cart */
export const getCart = catchAsync(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id);
  respond(res, cart, req.query.delivery);
});

/** Retry a cart mutation if Mongoose throws VersionError under rapid concurrent clicks. */
const withVersionRetry = async (fn, maxRetries = 2) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err.name === 'VersionError' && attempt < maxRetries) continue;
      throw err;
    }
  }
};

/** POST /cart — add item (or bump quantity if same product+variant). */
export const addToCart = catchAsync(async (req, res, next) => {
  const { productId, quantity = 1, variant = {} } = req.body;
  if (!productId) return next(new AppError('Product ID is required', 400));
  const addQty = Math.floor(Number(quantity));
  if (!Number.isFinite(addQty) || addQty < 1) return next(new AppError('Quantity must be at least 1', 400));

  const product = await Product.findById(productId).lean();
  if (!product || !product.isActive) return next(new AppError('Product is unavailable', 404));
  if (product.stock < 1) return next(new AppError('Product is out of stock', 400));

  const cart = await withVersionRetry(async () => {
    const c = await getOrCreateCart(req.user._id);
    const existing = c.items.find(
      (i) =>
        i.product &&
        String(i.product._id || i.product) === String(productId) &&
        (i.variant?.color || '') === (variant.color || '') &&
        (i.variant?.size || '') === (variant.size || '') &&
        !i.savedForLater
    );
    const newQty = (existing?.quantity || 0) + addQty;
    if (newQty > product.stock) throw new AppError(`Only ${product.stock} left in stock`, 400);
    if (newQty > 100) throw new AppError('Maximum 100 units per product', 400);

    if (existing) existing.quantity = newQty;
    else c.items.push({ product: productId, quantity: addQty, variant });
    await c.save();
    await c.populate(CART_POPULATE);
    if (c.coupon?.code) {
      await syncCoupon(c);
      await c.save();
    }
    return c;
  });
  respond(res, cart);
});

/** PUT /cart/:itemId — update quantity. */
export const updateCartItem = catchAsync(async (req, res, next) => {
  const { quantity } = req.body;
  const cart = await getOrCreateCart(req.user._id);
  const item = cart.items.id(req.params.itemId);
  if (!item) return next(new AppError('Cart item not found', 404));
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 1) return next(new AppError('Quantity must be at least 1', 400));
  if (qty > 100) return next(new AppError('Maximum 100 units per product', 400));
  if (item.product?.stock !== undefined && qty > item.product.stock) {
    return next(new AppError(`Only ${item.product.stock} left in stock`, 400));
  }
  item.quantity = qty;
  await syncCoupon(cart);
  await cart.save();
  respond(res, cart);
});

/** PUT /cart/:itemId/save-for-later — toggle. */
export const toggleSaveForLater = catchAsync(async (req, res, next) => {
  const cart = await getOrCreateCart(req.user._id);
  const item = cart.items.id(req.params.itemId);
  if (!item) return next(new AppError('Cart item not found', 404));
  item.savedForLater = !item.savedForLater;
  await syncCoupon(cart);
  await cart.save();
  respond(res, cart);
});

/** DELETE /cart/:itemId */
export const removeCartItem = catchAsync(async (req, res, next) => {
  const cart = await getOrCreateCart(req.user._id);
  const item = cart.items.id(req.params.itemId);
  if (!item) return next(new AppError('Cart item not found', 404));
  item.deleteOne();
  await syncCoupon(cart);
  await cart.save();
  respond(res, cart);
});

/** DELETE /cart — clear all items. */
export const clearCart = catchAsync(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id);
  cart.items = [];
  cart.coupon = { code: null, discount: 0, freeShipping: false };
  await cart.save();
  respond(res, cart);
});

/** POST /cart/coupon — apply a coupon code. */
export const applyCoupon = catchAsync(async (req, res, next) => {
  const { code } = req.body;
  if (!code) return next(new AppError('Coupon code is required', 400));
  const coupon = await Coupon.findOne({ code: String(code).trim().toUpperCase() });
  if (!coupon) return next(new AppError('Invalid coupon code', 404));

  const cart = await getOrCreateCart(req.user._id);
  const activeItems = cart.items.filter((i) => !i.savedForLater && i.product && i.product.isActive);
  const evalRes = coupon.evaluateForCart(activeItems, req.user._id);
  if (!evalRes.valid) {
    return next(new AppError(evalRes.reason || 'Coupon is no longer valid', 400));
  }
  cart.coupon = { code: coupon.code, discount: evalRes.discount, freeShipping: evalRes.freeShipping };
  await cart.save();
  respond(res, cart);
});

/** DELETE /cart/coupon */
export const removeCoupon = catchAsync(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id);
  cart.coupon = { code: null, discount: 0, freeShipping: false };
  await cart.save();
  respond(res, cart);
});
