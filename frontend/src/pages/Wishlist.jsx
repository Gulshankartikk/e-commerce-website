import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { IconHeart, IconShoppingCart, IconTrash2, IconTrendingUp, IconCheckCircle2 } from '../components/ui/icons.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import Breadcrumbs from '../components/ui/Breadcrumbs.jsx';
import Rating from '../components/ui/Rating.jsx';
import { toggleWishlist, moveWishlistToCart } from '../features/wishlistSlice.js';
import { formatPrice, imgUrl } from '../utils/format.js';

/** Smart Wishlist dashboard: price drop & back-in-stock alerts, one-click move to cart. */
export default function Wishlist() {
  const dispatch = useDispatch();
  const { wishlist, alerts } = useSelector((s) => s.wishlist);
  const products = wishlist?.products || [];
  const priceDropMap = new Map((alerts?.priceDrops || []).map((a) => [String(a.productId), a]));
  const restockSet = new Set((alerts?.backInStock || []).map((a) => String(a.productId)));

  useEffect(() => {
    document.title = 'Smart Wishlist — FlashShop';
  }, []);

  if (!products.length) {
    return (
      <EmptyState
        icon={IconHeart}
        title="Your wishlist is empty"
        message="Tap the heart on any product to save it here and receive price-drop & restock alerts."
      />
    );
  }

  const handleMoveToCart = async (p) => {
    const res = await dispatch(moveWishlistToCart(p._id));
    if (res.error) toast.error(res.payload);
    else toast.success(`${p.name} moved to cart`);
  };

  const handleRemove = async (p) => {
    const res = await dispatch(toggleWishlist(p._id));
    if (!res.error) toast.success('Removed from wishlist');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 space-y-6">
      <Breadcrumbs items={[{ label: 'Wishlist' }]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="section-title !mb-0">
          Smart Wishlist <span className="text-sm font-normal text-[#65716A]">({products.length} {products.length === 1 ? 'item' : 'items'})</span>
        </h1>
      </div>

      {/* Price Drop & Back-in-Stock Alert Banners */}
      {(alerts?.priceDrops?.length > 0 || alerts?.backInStock?.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {alerts?.priceDrops?.length > 0 && (
            <div className="rounded-xl border border-[#DDEBE3] bg-[#EAF4EF] p-4 text-xs text-[#075E4B]">
              <p className="font-bold flex items-center gap-1.5 text-sm">
                <IconTrendingUp size={16} className="text-[#087F65]" /> Price Drop Alerts ({alerts.priceDrops.length})
              </p>
              <ul className="mt-1.5 space-y-1">
                {alerts.priceDrops.map((d) => (
                  <li key={d.productId}>
                    <strong>{d.name}</strong> dropped by {formatPrice(d.dropAmount)} (now {formatPrice(d.currentPrice)})
                  </li>
                ))}
              </ul>
            </div>
          )}
          {alerts?.backInStock?.length > 0 && (
            <div className="rounded-xl border border-[#DDEBE3] bg-[#F1F7F4] p-4 text-xs text-[#075E4B]">
              <p className="font-bold flex items-center gap-1.5 text-sm">
                <IconCheckCircle2 size={16} className="text-[#168764]" /> Back in Stock ({alerts.backInStock.length})
              </p>
              <ul className="mt-1.5 space-y-1">
                {alerts.backInStock.map((b) => (
                  <li key={b.productId}>
                    <strong>{b.name}</strong> is available again ({b.stock} units left)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((p) => {
          const drop = priceDropMap.get(String(p._id));
          const isRestocked = restockSet.has(String(p._id));
          return (
            <div key={p._id} className="card-surface flex flex-col overflow-hidden p-4">
              <div className="relative mb-3 rounded-xl bg-[#F1F7F4] p-3">
                <Link to={`/product/${p.slug}`}>
                  <img src={imgUrl(p.images?.[0]?.url)} alt={p.name} className="aspect-square w-full object-contain" />
                </Link>
                {drop && (
                  <span className="chip absolute left-2 top-2 bg-[#168764] text-white text-[10px]">
                    ↓ Save {formatPrice(drop.dropAmount)}
                  </span>
                )}
                {isRestocked && (
                  <span className="chip absolute right-2 top-2 bg-[#075E4B] text-white text-[10px]">
                    Back in Stock
                  </span>
                )}
              </div>

              <Link to={`/product/${p.slug}`} className="font-semibold text-sm text-[#202923] hover:text-[#087F65] line-clamp-2">
                {p.name}
              </Link>
              <div className="mt-1.5">
                <Rating value={p.ratingsAverage} count={p.ratingsCount} size="text-xs" />
              </div>

              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-base font-bold text-[#087F65]">{formatPrice(p.price)}</span>
                {p.mrp > p.price && <span className="text-xs text-[#89938D] line-through">{formatPrice(p.mrp)}</span>}
              </div>
              <p className={`mt-1 text-xs font-medium ${p.stock > 0 ? 'text-[#168764]' : 'text-[#B42318]'}`}>
                {p.stock > 0 ? `In stock (${p.stock})` : 'Out of stock'}
              </p>

              <div className="mt-auto flex gap-2 pt-4">
                <button
                  onClick={() => handleMoveToCart(p)}
                  disabled={p.stock <= 0}
                  className="btn-primary flex-1 !py-2 text-xs"
                >
                  <IconShoppingCart size={14} /> Move to Cart
                </button>
                <button
                  onClick={() => handleRemove(p)}
                  aria-label="Remove from wishlist"
                  className="btn-outline !px-2.5 !py-2 text-[#B42318] hover:bg-red-50"
                >
                  <IconTrash2 size={15} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
