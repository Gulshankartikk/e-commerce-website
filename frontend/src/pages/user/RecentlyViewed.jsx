import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { IconTrash2, IconEye } from '../../components/ui/icons.jsx';
import api from '../../api/axios.js';
import { setUser } from '../../features/authSlice.js';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { formatPrice, imgUrl } from '../../utils/format.js';

/** Recently Viewed browsing history with privacy controls (remove single / clear all). */
export default function RecentlyViewed() {
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);
  const items = user?.recentlyViewed || [];

  const removeOne = async (productId) => {
    try {
      const { data } = await api.delete(`/auth/recently-viewed/${productId}`);
      dispatch(setUser({ ...user, recentlyViewed: data.recentlyViewed }));
      toast.success('Removed from browsing history');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const clearAll = async () => {
    if (!window.confirm('Clear your entire browsing history?')) return;
    try {
      await api.delete('/auth/recently-viewed');
      dispatch(setUser({ ...user, recentlyViewed: [] }));
      toast.success('Browsing history cleared');
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (!items.length) {
    return (
      <EmptyState
        icon={IconEye}
        title="No browsing history"
        message="Products you view while signed in appear here so you can easily pick up where you left off."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[#202923]">Recently Viewed ({items.length})</h2>
        <button onClick={clearAll} className="btn-outline !py-1.5 !px-3 text-xs text-[#B42318]">
          <IconTrash2 size={14} /> Clear history
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((p) => (
          <div key={p._id} className="card-surface relative flex flex-col p-3">
            <button
              onClick={() => removeOne(p._id)}
              aria-label="Remove from history"
              className="absolute right-2 top-2 rounded-full border border-[#E4EAE6] bg-white p-1.5 text-[#65716A] hover:text-[#B42318]"
            >
              <IconTrash2 size={13} />
            </button>
            <Link to={`/product/${p.slug}`} className="rounded-lg bg-[#F1F7F4] p-2">
              <img src={imgUrl(p.images?.[0]?.url)} alt={p.name} className="aspect-square w-full object-contain" />
            </Link>
            <Link to={`/product/${p.slug}`} className="mt-2 line-clamp-2 text-xs font-semibold text-[#202923] hover:text-[#087F65]">
              {p.name}
            </Link>
            <p className="mt-auto pt-2 text-sm font-bold text-[#087F65]">{formatPrice(p.price)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
