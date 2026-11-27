import mongoose from 'mongoose';
import Review from '../models/Review.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { storeImage, removeImage } from '../middleware/upload.js';

/** Compute 5..1 star rating distribution for a product. */
export async function getRatingDistribution(productId) {
  const agg = await Review.aggregate([
    { $match: { product: new mongoose.Types.ObjectId(String(productId)), isApproved: true } },
    { $group: { _id: '$rating', count: { $sum: 1 } } },
  ]);
  const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  agg.forEach((row) => {
    if (dist[row._id] !== undefined) dist[row._id] = row.count;
  });
  return dist;
}

/** GET /reviews/product/:productId */
export const getProductReviews = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 10;
  const [reviews, total, ratingDistribution] = await Promise.all([
    Review.find({ product: req.params.productId, isApproved: true })
      .populate('user', 'name avatar')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Review.countDocuments({ product: req.params.productId, isApproved: true }),
    getRatingDistribution(req.params.productId),
  ]);
  res.json({ success: true, reviews, total, pages: Math.ceil(total / limit), ratingDistribution });
});

/** POST /reviews — verified purchase required; one review per user per product. */
export const createReview = catchAsync(async (req, res, next) => {
  const { productId, rating, title, comment } = req.body;
  if (!productId || !rating || !comment) return next(new AppError('Product, rating and comment are required', 400));
  const numRating = Number(rating);
  if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
    return next(new AppError('Rating must be between 1 and 5', 400));
  }
  const product = await Product.findById(productId).select('_id');
  if (!product) return next(new AppError('Product not found', 404));

  // Enforce verified purchase: user must have a delivered order containing this product
  const verifiedOrder = await Order.findOne({
    user: req.user._id,
    'items.product': productId,
    status: 'delivered',
  }).select('_id');
  if (!verifiedOrder) {
    return next(new AppError('Only customers who purchased and received this product can post a review', 403));
  }

  const existing = await Review.findOne({ product: productId, user: req.user._id });
  if (existing) return next(new AppError('You have already reviewed this product. Edit your review instead', 409));

  const images = req.files?.length ? await Promise.all(req.files.map((f) => storeImage(f, 'flashshop/reviews'))) : [];
  const review = await Review.create({
    product: productId,
    user: req.user._id,
    rating: numRating,
    title,
    comment,
    images,
    isVerifiedPurchase: true,
  });
  await Review.recalcProductRating(productId);
  await review.populate('user', 'name avatar');
  res.status(201).json({ success: true, review });
});

/** POST /reviews/:id/vote — toggle helpful / unhelpful vote on a review. */
export const voteReview = catchAsync(async (req, res, next) => {
  const { vote } = req.body;
  if (!['helpful', 'unhelpful'].includes(vote)) {
    return next(new AppError('Vote must be helpful or unhelpful', 400));
  }
  const review = await Review.findById(req.params.id);
  if (!review) return next(new AppError('Review not found', 404));

  const uid = String(req.user._id);
  const inHelpful = review.helpfulVotes.some((id) => String(id) === uid);
  const inUnhelpful = review.unhelpfulVotes.some((id) => String(id) === uid);

  review.helpfulVotes = review.helpfulVotes.filter((id) => String(id) !== uid);
  review.unhelpfulVotes = review.unhelpfulVotes.filter((id) => String(id) !== uid);

  if (vote === 'helpful' && !inHelpful) review.helpfulVotes.push(req.user._id);
  if (vote === 'unhelpful' && !inUnhelpful) review.unhelpfulVotes.push(req.user._id);

  await review.save();
  res.json({
    success: true,
    helpfulCount: review.helpfulVotes.length,
    unhelpfulCount: review.unhelpfulVotes.length,
  });
});

/** PUT /reviews/:id — author only. */
export const updateReview = catchAsync(async (req, res, next) => {
  const review = await Review.findById(req.params.id);
  if (!review) return next(new AppError('Review not found', 404));
  if (String(review.user) !== String(req.user._id)) return next(new AppError('You can only edit your own review', 403));

  if (req.body.rating) review.rating = Number(req.body.rating);
  if (req.body.title !== undefined) review.title = req.body.title;
  if (req.body.comment !== undefined) review.comment = req.body.comment;
  if (req.files?.length) {
    const uploaded = await Promise.all(req.files.map((f) => storeImage(f, 'flashshop/reviews')));
    review.images.push(...uploaded);
  }
  await review.save();
  await Review.recalcProductRating(review.product);
  await review.populate('user', 'name avatar');
  res.json({ success: true, review });
});

/** DELETE /reviews/:id — author or admin. */
export const deleteReview = catchAsync(async (req, res, next) => {
  const review = await Review.findById(req.params.id);
  if (!review) return next(new AppError('Review not found', 404));
  if (String(review.user) !== String(req.user._id) && req.user.role !== 'admin') {
    return next(new AppError('You can only delete your own review', 403));
  }
  await Promise.all(review.images.map((img) => removeImage(img.publicId)));
  const productId = review.product;
  await review.deleteOne();
  await Review.recalcProductRating(productId);
  res.json({ success: true, message: 'Review deleted' });
});

/** GET /reviews/admin (admin) — moderation list. */
export const getAllReviews = catchAsync(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 15;
  const [reviews, total] = await Promise.all([
    Review.find().populate('user', 'name email').populate('product', 'name slug').sort('-createdAt').skip((page - 1) * limit).limit(limit),
    Review.countDocuments(),
  ]);
  res.json({ success: true, reviews, total, pages: Math.ceil(total / limit) });
});

/** PUT /reviews/:id/approve (admin) — toggle approval. */
export const toggleApproval = catchAsync(async (req, res, next) => {
  const review = await Review.findById(req.params.id);
  if (!review) return next(new AppError('Review not found', 404));
  review.isApproved = !review.isApproved;
  await review.save();
  await Review.recalcProductRating(review.product);
  res.json({ success: true, review });
});
