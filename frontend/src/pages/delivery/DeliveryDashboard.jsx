import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import {
  IconPackage,
  IconTruck,
  IconCheckCircle2,
  IconClock,
  IconXCircle,
  IconMapPin,
  IconPhone,
  IconShieldCheck,
} from '../../components/ui/icons.jsx';
import api from '../../api/axios.js';
import Modal from '../../components/ui/Modal.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import { formatPrice, formatDateTime, STATUS_COLORS } from '../../utils/format.js';
import { getSocket } from '../../utils/socket.js';

/** Delivery Agent main dashboard: daily stats, pending accept/reject, active GPS & OTP delivery verification. */
export default function DeliveryDashboard() {
  const [stats, setStats] = useState(null);
  const [pending, setPending] = useState([]);
  const [active, setActive] = useState([]);
  const [loading, setLoading] = useState(true);

  // GPS live broadcasting state
  const [trackingOrderId, setTrackingOrderId] = useState(null);
  const [lastCoords, setLastCoords] = useState(null);
  const watchIdRef = useRef(null);

  // Modals
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [otpTarget, setOtpTarget] = useState(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [failTarget, setFailTarget] = useState(null);
  const [failMode, setFailMode] = useState('delivery-failed');
  const [failReason, setFailReason] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDashboard = async () => {
    try {
      setLoading(true);
      const [statsRes, pendRes, actRes] = await Promise.all([
        api.get('/delivery/stats'),
        api.get('/delivery/assignments?bucket=pending'),
        api.get('/delivery/assignments?bucket=active'),
      ]);
      setStats(statsRes.data.stats);
      setPending(pendRes.data.assignments || []);
      setActive(actRes.data.assignments || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load courier dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    const socket = getSocket();
    if (socket) {
      const refresh = () => loadDashboard();
      socket.on('assignment:new', refresh);
      return () => socket.off('assignment:new', refresh);
    }
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const toggleAvailability = async () => {
    try {
      const next = !stats?.isAvailable;
      await api.put('/delivery/profile', { isAvailable: next });
      setStats((s) => ({ ...s, isAvailable: next }));
      toast.success(next ? 'You are now Available for dispatches' : 'Status set to Offline');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const respondAssignment = async (assignmentId, action, reason = '') => {
    setBusy(true);
    try {
      await api.put(`/delivery/assignments/${assignmentId}/respond`, { action, reason });
      toast.success(action === 'accept' ? 'Assignment accepted' : 'Assignment rejected');
      setRejectTarget(null);
      setRejectReason('');
      loadDashboard();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const updateOrderDeliveryStatus = async (orderId, status, extra = {}) => {
    setBusy(true);
    try {
      const { data } = await api.put(`/delivery/orders/${orderId}/status`, { status, ...extra });
      toast.success(
        status === 'out-for-delivery'
          ? `Order Out for Delivery${data.otpIssued ? ' · OTP sent to customer' : ''}`
          : `Status updated to ${status.replace(/-/g, ' ')}`
      );
      if (['delivery-failed', 'delivery-rescheduled'].includes(status) && trackingOrderId === orderId) {
        stopGpsTracking();
      }
      setFailTarget(null);
      setFailReason('');
      loadDashboard();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const publishLocationPoint = async (orderId, coords) => {
    const payload = {
      orderId,
      lat: coords.latitude,
      lng: coords.longitude,
      accuracy: coords.accuracy ?? null,
      heading: coords.heading ?? null,
      speed: coords.speed ?? null,
    };
    setLastCoords({ lat: payload.lat, lng: payload.lng, at: new Date().toISOString() });
    const socket = getSocket();
    if (socket?.connected) {
      socket.emit('delivery:location', payload);
    } else {
      await api.post(`/delivery/orders/${orderId}/location`, payload).catch(() => {});
    }
  };

  const startGpsTracking = (orderId) => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this browser. Use "Send GPS Ping" to update location.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    setTrackingOrderId(orderId);
    toast.success('Live GPS location sharing started');
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => publishLocationPoint(orderId, pos.coords),
      (err) => {
        toast.error(`Location permission issue: ${err.message}`);
        stopGpsTracking();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  };

  const stopGpsTracking = () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setTrackingOrderId(null);
    toast('Live GPS sharing stopped', { icon: '📍' });
  };

  const sendSingleGpsPing = (orderId) => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this browser');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await publishLocationPoint(orderId, pos.coords);
          toast.success('Current GPS coordinates broadcasted');
        } catch (err) {
          toast.error(err.message || 'Could not send GPS ping');
        }
      },
      (err) => {
        toast.error(`Location permission required: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSendOtp = async (orderId) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/delivery/orders/${orderId}/otp/send`);
      setOtpCooldown(data.cooldownSeconds || 60);
      toast.success('6-digit OTP sent to customer email & notifications');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!otpTarget || !/^\d{6}$/.test(otpCode.trim())) {
      toast.error('Enter the 6-digit delivery OTP');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/delivery/orders/${otpTarget._id}/otp/verify`, { otp: otpCode.trim() });
      toast.success('OTP verified! Order marked as Delivered');
      if (trackingOrderId === otpTarget._id) stopGpsTracking();
      setOtpTarget(null);
      setOtpCode('');
      loadDashboard();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <TableSkeleton rows={6} />;

  const kpis = [
    { label: 'Delivered Today', value: stats?.deliveredToday ?? 0, icon: IconCheckCircle2 },
    { label: 'Pending Requests', value: stats?.totalPending ?? 0, icon: IconClock },
    { label: 'Active Deliveries', value: stats?.totalActive ?? 0, icon: IconTruck },
    { label: 'Total Completed', value: stats?.totalCompleted ?? 0, icon: IconPackage },
    { label: 'Rejected / Failed', value: (stats?.totalRejected ?? 0) + (stats?.totalFailed ?? 0), icon: IconXCircle },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#202923]">Delivery Partner Dashboard</h1>
          <p className="text-xs text-[#65716A]">Manage assignments, broadcast live GPS, and complete OTP-verified deliveries</p>
        </div>
        <button
          onClick={toggleAvailability}
          className={`rounded-full border px-4 py-2 text-xs font-bold transition-all ${
            stats?.isAvailable
              ? 'border-[#087F65] bg-[#EAF4EF] text-[#075E4B]'
              : 'border-[#E4EAE6] bg-white text-[#65716A]'
          }`}
        >
          {stats?.isAvailable ? '● Online & Available' : '○ Offline'}
        </button>
      </div>

      {/* Stats */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-[#E4EAE6] bg-white p-4 shadow-sm flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]">
              <k.icon size={20} />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#65716A]">{k.label}</p>
              <p className="text-xl font-extrabold text-[#202923]">{k.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Pending Assignments */}
      <section className="rounded-xl border border-[#E4EAE6] bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-bold text-[#202923]">
          Pending Assignment Requests ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <p className="text-sm text-[#65716A]">No pending dispatch requests right now.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {pending.map((a) => {
              const o = a.order;
              if (!o) return null;
              return (
                <div key={a._id} className="rounded-xl border border-[#DDEBE3] bg-[#F1F7F4]/70 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-[#075E4B]">{o.orderNumber}</span>
                    <span className={`chip capitalize ${STATUS_COLORS[a.status]}`}>Pending Accept</span>
                  </div>
                  <div className="text-xs text-[#202923] space-y-1">
                    <p className="font-semibold">{o.shippingAddress?.fullName}</p>
                    <p className="text-[#65716A]">
                      {o.shippingAddress?.line1}, {o.shippingAddress?.city} — {o.shippingAddress?.pincode}
                    </p>
                    <p className="text-[#65716A]">
                      Contact: {o.shippingAddress?.phone} (revealed upon acceptance)
                    </p>
                    <p className="font-semibold text-[#087F65]">
                      {o.items?.length} item(s) · {formatPrice(o.totalPrice)} ({o.paymentMethod?.toUpperCase()} · {o.paymentStatus})
                    </p>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => respondAssignment(a._id, 'accept')}
                      disabled={busy}
                      className="btn-primary flex-1 !py-2 text-xs"
                    >
                      Accept Delivery
                    </button>
                    <button
                      onClick={() => setRejectTarget(a)}
                      disabled={busy}
                      className="btn-outline flex-1 !py-2 text-xs text-[#B42318] border-red-200 hover:bg-red-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Deliveries */}
      <section className="rounded-xl border border-[#E4EAE6] bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#202923]">Active Deliveries ({active.length})</h2>
          {lastCoords && (
            <span className="text-xs text-[#087F65] font-mono">
              Last GPS: {lastCoords.lat.toFixed(4)}, {lastCoords.lng.toFixed(4)}
            </span>
          )}
        </div>
        {active.length === 0 ? (
          <p className="text-sm text-[#65716A]">No active deliveries. Accept a pending assignment above to begin.</p>
        ) : (
          <div className="space-y-4">
            {active.map((a) => {
              const o = a.order;
              if (!o) return null;
              const isTrackingThis = trackingOrderId === o._id;
              const canOutForDelivery = ['confirmed', 'processing', 'packed', 'dispatched', 'delivery-rescheduled'].includes(o.status);
              const isOut = ['out-for-delivery', 'dispatched', 'shipped'].includes(o.status);

              return (
                <div key={a._id} className="rounded-xl border border-[#E4EAE6] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4EAE6] pb-3">
                    <div>
                      <span className="font-mono text-sm font-bold text-[#202923]">{o.orderNumber}</span>
                      <span className={`chip ml-2 capitalize ${STATUS_COLORS[o.status]}`}>{o.status.replace(/-/g, ' ')}</span>
                    </div>
                    <div className="text-right text-xs">
                      <span className="font-bold text-[#087F65]">{formatPrice(o.totalPrice)}</span>
                      <span className="ml-2 uppercase text-[#65716A]">
                        {o.paymentMethod} · {o.paymentStatus}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2 text-xs">
                    <div className="space-y-1">
                      <p className="font-bold text-[#202923] flex items-center gap-1.5">
                        <IconMapPin size={14} className="text-[#087F65]" /> {o.shippingAddress?.fullName}
                      </p>
                      <p className="text-[#65716A]">
                        {o.shippingAddress?.line1}
                        {o.shippingAddress?.line2 ? `, ${o.shippingAddress.line2}` : ''}, {o.shippingAddress?.city}, {o.shippingAddress?.state} — {o.shippingAddress?.pincode}
                      </p>
                      <p className="font-semibold text-[#075E4B] flex items-center gap-1.5">
                        <IconPhone size={14} className="text-[#087F65]" /> {o.shippingAddress?.phone}
                      </p>
                    </div>
                    <div className="text-[#65716A] space-y-1">
                      <p className="font-semibold text-[#202923]">Items ({o.items?.length})</p>
                      {o.items?.slice(0, 3).map((it, idx) => (
                        <p key={idx} className="truncate">• {it.name} × {it.quantity}</p>
                      ))}
                      {o.estimatedDeliveryAt && <p>ETA: {formatDateTime(o.estimatedDeliveryAt)}</p>}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E4EAE6]">
                    {canOutForDelivery && o.status !== 'out-for-delivery' && (
                      <button
                        onClick={() => updateOrderDeliveryStatus(o._id, 'out-for-delivery')}
                        disabled={busy}
                        className="btn-primary !py-2 !px-3.5 text-xs"
                      >
                        <IconTruck size={14} /> Start Out for Delivery (Send OTP)
                      </button>
                    )}

                    {isOut && (
                      <>
                        <button
                          onClick={() => {
                            setOtpTarget(o);
                            setOtpCode('');
                          }}
                          className="btn-accent !py-2 !px-3.5 text-xs"
                        >
                          <IconShieldCheck size={14} /> Verify OTP & Complete
                        </button>

                        <button
                          onClick={() => (isTrackingThis ? stopGpsTracking() : startGpsTracking(o._id))}
                          className={`btn-outline !py-2 !px-3.5 text-xs ${
                            isTrackingThis ? '!border-[#087F65] !bg-[#EAF4EF] text-[#075E4B]' : ''
                          }`}
                        >
                          {isTrackingThis ? 'Stop Live GPS' : 'Share Live GPS'}
                        </button>

                        <button
                          onClick={() => sendSingleGpsPing(o._id)}
                          className="btn-outline !py-2 !px-3 text-xs"
                          title="Send a single GPS coordinate update using browser Geolocation"
                        >
                          Send GPS Ping
                        </button>

                        <button
                          onClick={() => {
                            setFailTarget(o);
                            setFailMode('delivery-failed');
                          }}
                          className="btn-outline !py-2 !px-3 text-xs text-[#B42318] border-red-200 hover:bg-red-50"
                        >
                          Failed / Reschedule
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Reject Assignment Modal */}
      <Modal open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject Delivery Assignment" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rejectReason.trim()) {
              toast.error('Rejection reason is required');
              return;
            }
            respondAssignment(rejectTarget._id, 'reject', rejectReason);
          }}
          className="space-y-4"
        >
          <p className="text-sm text-[#65716A]">
            Provide a reason for rejecting order <span className="font-mono font-bold text-[#202923]">{rejectTarget?.order?.orderNumber}</span>.
          </p>
          <textarea
            rows="3"
            placeholder="e.g., Outside my current route / vehicle maintenance"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            className="input-field resize-none"
          />
          <div className="flex gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="btn-outline flex-1">Cancel</button>
            <button type="submit" disabled={busy} className="btn-primary flex-1 !bg-[#B42318] hover:!bg-red-800">
              Confirm Reject
            </button>
          </div>
        </form>
      </Modal>

      {/* OTP Verification Modal */}
      <Modal open={Boolean(otpTarget)} onClose={() => setOtpTarget(null)} title="Verify Customer Delivery OTP" maxWidth="max-w-md">
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <p className="text-sm text-[#65716A]">
            Ask the customer for the 6-digit OTP sent to their email/notifications for order{' '}
            <span className="font-mono font-bold text-[#202923]">{otpTarget?.orderNumber}</span>.
          </p>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="Enter 6-digit OTP"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="input-field text-center font-mono text-xl tracking-[0.4em]"
          />
          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={busy || otpCooldown > 0}
              onClick={() => handleSendOtp(otpTarget._id)}
              className="font-semibold text-[#087F65] hover:underline disabled:opacity-50"
            >
              {otpCooldown > 0 ? `Resend OTP in ${otpCooldown}s` : 'Send / Resend OTP to Customer'}
            </button>
            <span className="text-[#89938D]">Max 5 attempts</span>
          </div>
          <button type="submit" disabled={busy || otpCode.length !== 6} className="btn-primary w-full !py-3">
            {busy ? 'Verifying…' : 'Verify OTP & Mark Delivered'}
          </button>
        </form>
      </Modal>

      {/* Delivery Failed / Reschedule Modal */}
      <Modal open={Boolean(failTarget)} onClose={() => setFailTarget(null)} title="Update Delivery Exception" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!failReason.trim()) {
              toast.error('Please enter a reason');
              return;
            }
            updateOrderDeliveryStatus(failTarget._id, failMode, {
              reason: failReason.trim(),
              ...(failMode === 'delivery-rescheduled' && rescheduleDate ? { rescheduledFor: rescheduleDate } : {}),
            });
          }}
          className="space-y-4"
        >
          <select value={failMode} onChange={(e) => setFailMode(e.target.value)} className="input-field">
            <option value="delivery-failed">Delivery Failed (Customer unavailable / unreachable)</option>
            <option value="delivery-rescheduled">Delivery Rescheduled</option>
          </select>
          {failMode === 'delivery-rescheduled' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#65716A]">Rescheduled Date</label>
              <input
                type="datetime-local"
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="input-field"
              />
            </div>
          )}
          <textarea
            rows="3"
            placeholder="Reason / courier notes"
            value={failReason}
            onChange={(e) => setFailReason(e.target.value)}
            className="input-field resize-none"
          />
          <button type="submit" disabled={busy} className="btn-primary w-full">
            Save Update
          </button>
        </form>
      </Modal>
    </div>
  );
}
