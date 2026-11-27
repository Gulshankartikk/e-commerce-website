const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Chainable query builder for list endpoints.
 * Supports: keyword search, field filters (category/brand/color/size/rating/price/stock),
 * sorting presets, and pagination.
 */
export default class ApiFeatures {
  constructor(query, queryString) {
    this.query = query;        // Mongoose query
    this.queryString = queryString; // req.query
    this.filterConditions = {};
  }

  /** Full-text keyword search on name/description/tags with regex fallback. */
  search() {
    if (this.queryString.keyword) {
      const kw = escapeRegex(String(this.queryString.keyword).trim());
      if (kw) {
        this.filterConditions.$or = [
          { name: { $regex: kw, $options: 'i' } },
          { tags: { $regex: kw, $options: 'i' } },
          { description: { $regex: kw, $options: 'i' } },
        ];
      }
    }
    return this;
  }

  /** Apply category/brand/color/size/rating/price/availability filters. */
  filter() {
    const q = this.queryString;
    const splitCsv = (val) => String(val).split(',').map((v) => v.trim()).filter(Boolean);
    if (q.category) {
      const cats = splitCsv(q.category);
      if (cats.length) this.filterConditions.category = { $in: cats };
    }
    if (q.brand) {
      const brands = splitCsv(q.brand);
      if (brands.length) this.filterConditions.brand = { $in: brands };
    }
    if (q.color) {
      const colors = splitCsv(q.color).map((c) => new RegExp(`^${escapeRegex(c)}$`, 'i'));
      if (colors.length) this.filterConditions.colors = { $in: colors };
    }
    if (q.size) {
      const sizes = splitCsv(q.size);
      if (sizes.length) this.filterConditions.sizes = { $in: sizes };
    }
    if (q.rating && Number.isFinite(Number(q.rating))) {
      this.filterConditions.ratingsAverage = { $gte: Number(q.rating) };
    }
    const minP = q.minPrice !== undefined && q.minPrice !== '' ? Number(q.minPrice) : NaN;
    const maxP = q.maxPrice !== undefined && q.maxPrice !== '' ? Number(q.maxPrice) : NaN;
    if (Number.isFinite(minP) || Number.isFinite(maxP)) {
      this.filterConditions.price = {};
      if (Number.isFinite(minP)) this.filterConditions.price.$gte = minP;
      if (Number.isFinite(maxP)) this.filterConditions.price.$lte = maxP;
    }
    if (q.inStock === 'true') this.filterConditions.stock = { $gt: 0 };
    if (q.flashSale === 'true') this.filterConditions.isFlashSale = true;
    if (q.featured === 'true') this.filterConditions.isFeatured = true;
    this.query = this.query.find(this.filterConditions);
    return this;
  }

  /** Sorting presets matching the storefront dropdown. */
  sort() {
    const map = {
      'price-asc': 'price',
      'price-desc': '-price',
      newest: '-createdAt',
      'best-selling': '-sold',
      'most-rated': '-ratingsCount -ratingsAverage',
      rating: '-ratingsAverage',
    };
    this.query = this.query.sort(map[this.queryString.sort] || '-createdAt');
    return this;
  }

  /** Page/limit pagination (limit capped at 48). */
  paginate() {
    const page = Math.max(1, Number(this.queryString.page) || 1);
    const limit = Math.min(48, Number(this.queryString.limit) || 12);
    this.page = page;
    this.limit = limit;
    this.query = this.query.skip((page - 1) * limit).limit(limit);
    return this;
  }
}
