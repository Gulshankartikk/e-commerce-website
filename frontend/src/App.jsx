import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { MotionConfig } from 'framer-motion';
import { fetchMe } from './features/authSlice.js';
import { fetchCart } from './features/cartSlice.js';
import { fetchWishlist } from './features/wishlistSlice.js';
import Layout from './components/layout/Layout.jsx';
import ProtectedRoute from './components/layout/ProtectedRoute.jsx';
import AdminRoute from './components/layout/AdminRoute.jsx';
import DeliveryRoute from './components/layout/DeliveryRoute.jsx';
import PageLoader from './components/ui/PageLoader.jsx';
import QuickViewModal from './components/product/QuickViewModal.jsx';

/** Retry lazy chunk imports once (handles stale CDN hashes after a new deploy). */
const lazyRetry = (importer) =>
  lazy(() =>
    importer().catch((err) => {
      const key = 'fs_chunk_retry';
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        window.location.reload();
        return new Promise(() => {});
      }
      sessionStorage.removeItem(key);
      throw err;
    })
  );

/* ---------- Code-split pages ---------- */
const Home = lazyRetry(() => import('./pages/Home.jsx'));
const Products = lazyRetry(() => import('./pages/Products.jsx'));
const ProductDetails = lazyRetry(() => import('./pages/ProductDetails.jsx'));
const Cart = lazyRetry(() => import('./pages/Cart.jsx'));
const Wishlist = lazyRetry(() => import('./pages/Wishlist.jsx'));
const Checkout = lazyRetry(() => import('./pages/Checkout.jsx'));
const OrderSuccess = lazyRetry(() => import('./pages/OrderSuccess.jsx'));
const Compare = lazyRetry(() => import('./pages/Compare.jsx'));
const NotFound = lazyRetry(() => import('./pages/NotFound.jsx'));

const Login = lazyRetry(() => import('./pages/auth/Login.jsx'));
const Signup = lazyRetry(() => import('./pages/auth/Signup.jsx'));
const ForgotPassword = lazyRetry(() => import('./pages/auth/ForgotPassword.jsx'));
const ResetPassword = lazyRetry(() => import('./pages/auth/ResetPassword.jsx'));
const VerifyEmail = lazyRetry(() => import('./pages/auth/VerifyEmail.jsx'));

const Dashboard = lazyRetry(() => import('./pages/user/Dashboard.jsx'));
const OrderDetails = lazyRetry(() => import('./pages/user/OrderDetails.jsx'));
const OrderTracking = lazyRetry(() => import('./pages/user/OrderTracking.jsx'));

const AdminLayout = lazyRetry(() => import('./pages/admin/AdminLayout.jsx'));
const DeliveryLogin = lazyRetry(() => import('./pages/delivery/DeliveryLogin.jsx'));
const DeliveryLayout = lazyRetry(() => import('./pages/delivery/DeliveryLayout.jsx'));

const StaticPage = lazyRetry(() => import('./pages/static/StaticPage.jsx'));
const Contact = lazyRetry(() => import('./pages/static/Contact.jsx'));
const FAQ = lazyRetry(() => import('./pages/static/FAQ.jsx'));

/** Scroll to top on route change. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);
  return null;
}

export default function App() {
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);

  // Restore session on load
  useEffect(() => {
    if (localStorage.getItem('lx_token')) dispatch(fetchMe());
    else dispatch({ type: 'auth/me/rejected' });
  }, [dispatch]);

  // Load cart + wishlist once authenticated
  useEffect(() => {
    if (user) {
      dispatch(fetchCart());
      dispatch(fetchWishlist());
    }
  }, [user, dispatch]);

  return (
    <MotionConfig reducedMotion="user">
      <ScrollToTop />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Home />} />
            <Route path="/products" element={<Products />} />
            <Route path="/product/:slug" element={<ProductDetails />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:token" element={<ResetPassword />} />
            <Route path="/verify-email/:token" element={<VerifyEmail />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/about" element={<StaticPage page="about" />} />
            <Route path="/privacy" element={<StaticPage page="privacy" />} />
            <Route path="/terms" element={<StaticPage page="terms" />} />
            <Route path="/returns" element={<StaticPage page="returns" />} />
            <Route path="/policies/returns" element={<StaticPage page="returns" />} />
            <Route path="/policies/shipping" element={<StaticPage page="shipping" />} />
            <Route path="/policies/warranty" element={<StaticPage page="warranty" />} />
            <Route path="/policies/payments" element={<StaticPage page="payments" />} />

            {/* Authenticated */}
            <Route element={<ProtectedRoute />}>
              <Route path="/wishlist" element={<Wishlist />} />
              <Route path="/checkout" element={<Checkout />} />
              <Route path="/order-success/:id" element={<OrderSuccess />} />
              <Route path="/track-order/:id" element={<OrderTracking />} />
              <Route path="/dashboard/orders/:id/track" element={<OrderTracking />} />
              <Route path="/dashboard/orders/:id" element={<OrderDetails />} />
              <Route path="/dashboard/*" element={<Dashboard />} />
            </Route>

            {/* 404 within the storefront chrome */}
            <Route path="*" element={<NotFound />} />
          </Route>

          {/* Admin (own layout, no storefront chrome) */}
          <Route element={<AdminRoute />}>
            <Route path="/admin/*" element={<AdminLayout />} />
          </Route>

          {/* Delivery Partner Portal (own auth & layout) */}
          <Route path="/delivery/login" element={<DeliveryLogin />} />
          <Route element={<DeliveryRoute />}>
            <Route path="/delivery/*" element={<DeliveryLayout />} />
          </Route>
        </Routes>
      </Suspense>
      <QuickViewModal />
    </MotionConfig>
  );
}
