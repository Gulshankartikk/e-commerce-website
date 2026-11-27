import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useForm } from 'react-hook-form';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { IconTruck, IconZap } from '../../components/ui/icons.jsx';
import { loginDeliveryAgent, clearError } from '../../features/authSlice.js';

/** Dedicated Delivery Partner Login page (/delivery/login). */
export default function DeliveryLogin() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, loading, error } = useSelector((s) => s.auth);
  const { register, handleSubmit, setValue, formState: { errors } } = useForm();

  useEffect(() => {
    document.title = 'Delivery Partner Login — FlashShop';
    dispatch(clearError());
  }, [dispatch]);

  useEffect(() => {
    if (user?.role === 'delivery_agent') {
      toast.success(`Welcome, ${user.name.split(' ')[0]}!`);
      navigate('/delivery', { replace: true });
    }
  }, [user, navigate]);

  const onSubmit = (form) => dispatch(loginDeliveryAgent(form));

  const quickLogin = () => {
    setValue('email', 'agent@flashshop.com');
    setValue('password', 'Agent@12345');
    dispatch(loginDeliveryAgent({ email: 'agent@flashshop.com', password: 'Agent@12345' }));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F1F7F4] px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-2xl border border-[#E4EAE6] bg-white p-8 shadow-[0_8px_30px_rgba(21,61,43,0.08)]"
      >
        <div className="mb-4 flex items-center justify-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#087F65] text-white shadow-sm">
            <IconTruck size={20} />
          </span>
          <span className="font-display text-xl font-extrabold text-[#075E4B]">
            FLASH<span className="text-[#087F65]">COURIER</span>
          </span>
        </div>

        <h1 className="text-center font-display text-2xl font-bold text-[#202923]">Delivery Partner Portal</h1>
        <p className="mt-1 text-center text-sm text-[#65716A]">Sign in to manage dispatches, live GPS & OTP deliveries</p>

        <div className="mt-5 rounded-xl border border-[#DDEBE3] bg-[#EAF4EF] p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#075E4B]">
                <IconZap size={14} className="text-[#087F65]" /> Demo Delivery Partner
              </p>
              <p className="mt-0.5 text-xs text-[#65716A]">agent@flashshop.com · Rohan Courier</p>
            </div>
            <button
              type="button"
              onClick={quickLogin}
              disabled={loading}
              className="btn-primary !py-2 !px-3.5 text-xs"
            >
              Quick Login
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-4 rounded-lg border border-[#B42318]/20 bg-[#B42318]/10 px-4 py-2.5 text-sm text-[#B42318]">
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-[#202923]">Agent Email</label>
            <input
              type="email"
              placeholder="agent@flashshop.com"
              className="input-field"
              {...register('email', { required: 'Email is required' })}
            />
            {errors.email && <p className="mt-1 text-xs text-[#B42318]">{errors.email.message}</p>}
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-[#202923]">Password</label>
            <input
              type="password"
              placeholder="••••••••"
              className="input-field"
              {...register('password', { required: 'Password is required' })}
            />
            {errors.password && <p className="mt-1 text-xs text-[#B42318]">{errors.password.message}</p>}
          </div>
          <button type="submit" disabled={loading} className="btn-primary w-full !py-3 font-semibold shadow-sm">
            {loading ? 'Signing in…' : 'Sign in to Courier Panel'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between text-xs text-[#65716A]">
          <Link to="/login" className="font-semibold text-[#087F65] hover:underline">
            ← Customer / Admin Login
          </Link>
          <Link to="/" className="hover:underline">
            Back to Storefront
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
