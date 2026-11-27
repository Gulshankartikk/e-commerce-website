import { useState, useEffect } from 'react';
import { NavLink, Route, Routes, Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  IconLayoutDashboard,
  IconTruck,
  IconPackage,
  IconUserRound,
  IconLogOut,
  IconArrowLeft,
  IconMenu,
  IconX,
} from '../../components/ui/icons.jsx';
import { logoutUser } from '../../features/authSlice.js';
import { getSocket } from '../../utils/socket.js';
import DeliveryDashboard from './DeliveryDashboard.jsx';
import DeliveryAssignments from './DeliveryAssignments.jsx';
import DeliveryProfile from './DeliveryProfile.jsx';

const LINKS = [
  { to: '', end: true, icon: IconLayoutDashboard, label: 'Dashboard' },
  { to: 'assignments', icon: IconPackage, label: 'All Assignments' },
  { to: 'history', icon: IconTruck, label: 'Delivery History' },
  { to: 'profile', icon: IconUserRound, label: 'Agent Profile' },
];

/** Dedicated shell for Delivery Agents (/delivery/*). */
export default function DeliveryLayout() {
  const [open, setOpen] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((s) => s.auth.user);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onNewAssignment = (data) => {
      toast.success(`New delivery assignment: ${data.orderNumber}`, { icon: '📦' });
    };
    socket.on('assignment:new', onNewAssignment);
    return () => socket.off('assignment:new', onNewAssignment);
  }, []);

  const handleLogout = async () => {
    await dispatch(logoutUser());
    toast.success('Signed out');
    navigate('/delivery/login');
  };

  return (
    <div className="flex min-h-screen bg-[#F1F7F4]">
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 transform border-r border-[#E4EAE6] bg-white transition-transform lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#E4EAE6] p-5">
          <Link to="/delivery" className="flex items-center gap-2 font-display text-base font-bold">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#087F65] text-white text-xs font-bold">
              <IconTruck size={15} />
            </span>
            <span className="text-[#075E4B] font-extrabold text-lg">
              FLASH<span className="text-[#087F65]">SHOP</span>
            </span>
            <span className="rounded bg-[#EAF4EF] px-1.5 py-0.5 text-[10px] font-bold text-[#075E4B]">
              Courier
            </span>
          </Link>
          <button
            className="lg:hidden text-[#202923] p-1.5 rounded-lg hover:bg-[#EAF4EF]"
            onClick={() => setOpen(false)}
            aria-label="Close sidebar"
          >
            <IconX size={20} />
          </button>
        </div>

        <div className="border-b border-[#E4EAE6] bg-[#F1F7F4]/60 px-5 py-3">
          <p className="truncate text-sm font-bold text-[#202923]">{user?.name}</p>
          <p className="truncate text-xs text-[#65716A]">{user?.email}</p>
        </div>

        <nav className="space-y-1 p-3">
          {LINKS.map((l) => (
            <NavLink
              key={l.label}
              to={l.to}
              end={l.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-[#087F65] text-white font-semibold shadow-sm'
                    : 'text-[#202923] hover:bg-[#F1F7F4] hover:text-[#087F65]'
                }`
              }
            >
              <l.icon size={18} /> {l.label}
            </NavLink>
          ))}
          <Link
            to="/"
            className="mt-4 flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm font-semibold text-[#087F65] transition-colors hover:bg-[#EAF4EF]"
          >
            <IconArrowLeft size={18} /> Storefront
          </Link>
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-sm font-semibold text-[#B42318] transition-colors hover:bg-red-50"
          >
            <IconLogOut size={18} /> Logout
          </button>
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-[#202923]/40 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[#E4EAE6] bg-white px-6 py-3.5 lg:hidden">
          <button
            onClick={() => setOpen(true)}
            aria-label="Open sidebar"
            className="text-[#202923] p-1.5 rounded-lg hover:bg-[#EAF4EF]"
          >
            <IconMenu size={22} />
          </button>
          <span className="font-display font-bold text-[#202923]">Delivery Partner</span>
        </header>
        <main className="p-6">
          <Routes>
            <Route index element={<DeliveryDashboard />} />
            <Route path="assignments" element={<DeliveryAssignments mode="all" />} />
            <Route path="history" element={<DeliveryAssignments mode="history" />} />
            <Route path="profile" element={<DeliveryProfile />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
