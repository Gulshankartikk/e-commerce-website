import Product from '../models/Product.js';
import Order from '../models/Order.js';

const PRODUCT_SELECT = 'name slug price mrp images ratingsAverage ratingsCount sold stock isFeatured isFlashSale flashSaleEndsAt category brand colors';

/**
 * Compute personalized product recommendations for a user using:
 * - Recently viewed product categories, brands, and tags
 * - Past order history categories and brands
 * - Best-selling popularity fallback
 */
export async function getPersonalizedRecommendations(user = null, { limit = 8, excludeIds = [] } = {}) {
  const excluded = new Set(excludeIds.map((id) => String(id)));
  const preferredCategories = new Set();
  const preferredBrands = new Set();
  const preferredTags = new Set();

  if (user) {
    // 1. From recentlyViewed
    if (Array.isArray(user.recentlyViewed) && user.recentlyViewed.length > 0) {
      const recentProducts = await Product.find({ _id: { $in: user.recentlyViewed } })
        .select('category brand tags')
        .lean();
      recentProducts.forEach((p) => {
        if (p.category) preferredCategories.add(String(p.category));
        if (p.brand) preferredBrands.add(String(p.brand));
        (p.tags || []).forEach((t) => preferredTags.add(t));
      });
    }

    // 2. From purchase history
    const pastOrders = await Order.find({
      user: user._id,
      status: { $nin: ['cancelled', 'refunded'] },
    })
      .sort('-createdAt')
      .limit(10)
      .select('items.product')
      .lean();

    const purchasedIds = [];
    pastOrders.forEach((o) => o.items?.forEach((it) => it.product && purchasedIds.push(it.product)));

    if (purchasedIds.length > 0) {
      const purchasedProducts = await Product.find({ _id: { $in: purchasedIds } })
        .select('category brand tags')
        .lean();
      purchasedProducts.forEach((p) => {
        if (p.category) preferredCategories.add(String(p.category));
        if (p.brand) preferredBrands.add(String(p.brand));
        (p.tags || []).forEach((t) => preferredTags.add(t));
      });
    }
  }

  const filter = { isActive: true, stock: { $gt: 0 } };
  if (excluded.size > 0) {
    filter._id = { $nin: Array.from(excluded) };
  }

  const candidates = await Product.find(filter)
    .populate('category', 'name slug')
    .populate('brand', 'name slug')
    .select(`${PRODUCT_SELECT} tags`)
    .sort('-sold -ratingsAverage')
    .limit(40)
    .lean({ virtuals: true });

  const scored = candidates.map((p) => {
    let score = (p.sold || 0) * 0.02 + (p.ratingsAverage || 0) * 2;
    if (p.category && preferredCategories.has(String(p.category._id || p.category))) score += 12;
    if (p.brand && preferredBrands.has(String(p.brand._id || p.brand))) score += 8;
    const tagHits = (p.tags || []).filter((t) => preferredTags.has(t)).length;
    score += tagHits * 3;
    if (p.isFeatured) score += 2;
    return { product: p, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.product);
}

/**
 * Compute "Frequently Bought Together" products from historical order co-occurrences,
 * falling back to complementary active products in related/popular categories.
 */
export async function getFrequentlyBoughtTogether(productId, { limit = 4 } = {}) {
  const target = await Product.findById(productId).select('category brand').lean();
  if (!target) return [];

  const coOrders = await Order.aggregate([
    { $match: { 'items.product': target._id, status: { $nin: ['cancelled', 'refunded'] } } },
    { $unwind: '$items' },
    { $match: { 'items.product': { $ne: target._id } } },
    { $group: { _id: '$items.product', coCount: { $sum: '$items.quantity' } } },
    { $sort: { coCount: -1 } },
    { $limit: limit },
  ]);

  let results = [];
  if (coOrders.length > 0) {
    const ids = coOrders.map((c) => c._id);
    const docs = await Product.find({ _id: { $in: ids }, isActive: true, stock: { $gt: 0 } })
      .populate('category', 'name slug')
      .populate('brand', 'name slug')
      .select(PRODUCT_SELECT)
      .lean({ virtuals: true });
    const docMap = new Map(docs.map((d) => [String(d._id), d]));
    results = ids.map((id) => docMap.get(String(id))).filter(Boolean);
  }

  if (results.length < limit) {
    const existingIds = [target._id, ...results.map((r) => r._id)];
    const fallback = await Product.find({
      _id: { $nin: existingIds },
      isActive: true,
      stock: { $gt: 0 },
    })
      .populate('category', 'name slug')
      .populate('brand', 'name slug')
      .select(PRODUCT_SELECT)
      .sort('-sold -ratingsAverage')
      .limit(limit - results.length)
      .lean({ virtuals: true });
    results = [...results, ...fallback];
  }

  return results;
}
