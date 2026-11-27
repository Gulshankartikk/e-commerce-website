import { Navigate, Outlet } from 'react-router-dom';
import { useSelector } from 'react-redux';
import PageLoader from '../ui/PageLoader.jsx';

/** Route guard restricted to authenticated delivery_agent accounts. */
export default function DeliveryRoute() {
  const { user, initialized } = useSelector((s) => s.auth);
  if (!initialized) return <PageLoader />;
  if (!user) return <Navigate to="/delivery/login" state={{ from: '/delivery' }} replace />;
  if (user.role !== 'delivery_agent') return <Navigate to="/" replace />;
  return <Outlet />;
}
