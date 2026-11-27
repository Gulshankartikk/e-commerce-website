import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  IconTruck,
  IconMapPin,
  IconCheck,
  IconClock,
  IconShieldCheck,
  IconPhone,
  IconExternalLink,
  IconRefreshCw,
} from '../../components/ui/icons.jsx';
import api from '../../api/axios.js';
import Breadcrumbs from '../../components/ui/Breadcrumbs.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import { formatDateTime, ORDER_STATUS_STEPS, STATUS_COLORS } from '../../utils/format.js';
import { getSocket } from '../../utils/socket.js';
import { poseContainer, poseCardItem, EASE_SLOW_IN_OUT } from '../../utils/motion.js';

/** Live Customer Order Tracking page with Socket.IO real-time location & status updates. */
export default function OrderTracking() {
  const { id } = useParams();
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);

  const loadTracking = useCallback(async () => {
    try {
      const { data } = await api.get(`/orders/${id}/tracking`);
      setTracking(data.tracking);
    } catch (err) {
      toast.error(err.message || 'Could not load order tracking');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadTracking();
  }, [loadTracking]);

  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    if (!socket) return;

    const joinRoom = () => {
      socket.emit('order:join', id, (ack) => {
        if (ack?.ok) setLiveConnected(true);
      });
    };

    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);

    const onStatus = (payload) => {
      if (payload.orderId !== id) return;
      loadTracking();
      toast(`Order update: ${String(payload.status).replace(/-/g, ' ')}`, { icon: '📦' });
    };

    const onLocationUpdate = (loc) => {
      if (loc.orderId !== id) return;
      setTracking((prev) => {
        if (!prev) return prev;
        const nextLocations = [
          ...(prev.locations || []),
          { lat: loc.lat, lng: loc.lng, etaMinutes: loc.etaMinutes, recordedAt: loc.recordedAt },
        ].slice(-40);
        return {
          ...prev,
          trackingActive: true,
          trackingMeta: {
            ...(prev.trackingMeta || {}),
            lastLat: loc.lat,
            lastLng: loc.lng,
            lastUpdatedAt: loc.recordedAt,
            etaMinutes: loc.etaMinutes ?? prev.trackingMeta?.etaMinutes,
            trackingActive: true,
          },
          locations: nextLocations,
        };
      });
    };

    const onTrackingStopped = (payload) => {
      if (payload.orderId !== id) return;
      setTracking((prev) =>
        prev
          ? {
              ...prev,
              status: payload.status || 'delivered',
              deliveredAt: payload.deliveredAt,
              trackingActive: false,
              otpVerified: true,
              trackingMeta: { ...(prev.trackingMeta || {}), trackingActive: false },
            }
          : prev
      );
      toast.success('Order delivered! Live tracking stopped.');
    };

    socket.on('order:status', onStatus);
    socket.on('delivery:location-update', onLocationUpdate);
    socket.on('tracking:stopped', onTrackingStopped);

    return () => {
      socket.emit('order:leave', id);
      socket.off('connect', joinRoom);
      socket.off('order:status', onStatus);
      socket.off('delivery:location-update', onLocationUpdate);
      socket.off('tracking:stopped', onTrackingStopped);
    };
  }, [id, loadTracking]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (!tracking) {
    return (
      <div className="py-24 text-center">
        <h1 className="text-xl font-bold text-[#202923]">Tracking unavailable</h1>
        <Link to="/dashboard/orders" className="btn-primary mt-4 inline-flex">
          Back to My Orders
        </Link>
      </div>
    );
  }

  const currentStep = ORDER_STATUS_STEPS.indexOf(
    tracking.status === 'shipped' ? 'dispatched' : tracking.status
  );
  const isTerminalIssue = ['cancelled', 'refunded', 'delivery-failed', 'returned'].includes(tracking.status);
  const lastLat = tracking.trackingMeta?.lastLat;
  const lastLng = tracking.trackingMeta?.lastLng;
  const hasCoords = Number.isFinite(lastLat) && Number.isFinite(lastLng);
  const googleMapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

  const mapEmbedUrl = hasCoords
    ? googleMapsKey
      ? `https://www.google.com/maps/embed/v1/place?key=${googleMapsKey}&q=${lastLat},${lastLng}&zoom=15`
      : `https://www.openstreetmap.org/export/embed.html?bbox=${lastLng - 0.015}%2C${lastLat - 0.015}%2C${lastLng + 0.015}%2C${lastLat + 0.015}&layer=mapnik&marker=${lastLat}%2C${lastLng}`
    : null;

  const googleMapsExternalUrl = hasCoords
    ? `https://www.google.com/maps/search/?api=1&query=${lastLat},${lastLng}`
    : null;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      <Breadcrumbs
        items={[
          { label: 'My Orders', to: '/dashboard/orders' },
          { label: tracking.orderNumber, to: `/dashboard/orders/${id}` },
          { label: 'Live Tracking' },
        ]}
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-mono text-2xl font-bold text-[#202923]">{tracking.orderNumber}</h1>
            <span className={`chip capitalize ${STATUS_COLORS[tracking.status]}`}>
              {tracking.status.replace(/-/g, ' ')}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#65716A]">
            {tracking.estimatedDeliveryAt
              ? `Estimated delivery: ${formatDateTime(tracking.estimatedDeliveryAt)}`
              : 'Real-time dispatch & delivery status'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              tracking.trackingActive && liveConnected
                ? 'border-[#087F65] bg-[#EAF4EF] text-[#075E4B]'
                : 'border-[#E4EAE6] bg-white text-[#65716A]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                tracking.trackingActive ? 'bg-[#168764] animate-pulse' : 'bg-[#89938D]'
              }`}
            />
            {tracking.trackingActive ? 'Live Tracking Active' : tracking.status === 'delivered' ? 'Delivered · Tracking Closed' : 'Awaiting Dispatch'}
          </span>
          <button onClick={loadTracking} className="btn-outline !py-1.5 !px-3 text-xs">
            <IconRefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* OTP Verification Banner when Out for Delivery */}
      {tracking.otpRequired && !tracking.otpVerified && (
        <div className="rounded-xl border border-[#087F65]/30 bg-[#EAF4EF] p-4 flex items-center gap-3 text-sm text-[#075E4B]">
          <IconShieldCheck size={22} className="shrink-0 text-[#087F65]" />
          <div>
            <p className="font-bold">OTP-Protected Handover</p>
            <p className="text-xs text-[#202923]">
              Check your email or <Link to="/dashboard/notifications" className="font-semibold underline text-[#087F65]">Notifications</Link> for your 6-digit delivery verification OTP. Share it with your courier only when receiving your parcel.
            </p>
          </div>
        </div>
      )}

      {/* Delivery Progress Timeline */}
      <div className="card-surface p-6">
        <h2 className="mb-5 text-base font-bold text-[#202923]">Delivery Progress</h2>
        {isTerminalIssue ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-[#B42318] font-semibold capitalize">
            Current status: {tracking.status.replace(/-/g, ' ')}
          </div>
        ) : (
          <motion.div
            variants={poseContainer}
            initial="hidden"
            animate="show"
            className="flex items-center"
          >
            {ORDER_STATUS_STEPS.map((step, i) => {
              const done = i <= currentStep;
              const isCurrent = i === currentStep;
              return (
                <motion.div key={step} variants={poseCardItem} className="flex flex-1 items-center last:flex-none">
                  <div className="flex flex-col items-center">
                    <div className="relative flex items-center justify-center">
                      {isCurrent && (
                        <motion.span
                          aria-hidden="true"
                          animate={{ scale: [1, 1.45, 1], opacity: [0.55, 0, 0.55] }}
                          transition={{ duration: 2, repeat: Infinity, ease: EASE_SLOW_IN_OUT }}
                          className="absolute inset-0 rounded-full bg-[#087F65]"
                        />
                      )}
                      <span
                        className={`relative flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                          done ? 'bg-[#087F65] text-white shadow-sm' : 'bg-[#E4EAE6] text-[#89938D]'
                        }`}
                      >
                        {done ? <IconCheck size={16} strokeWidth={2.2} /> : i + 1}
                      </span>
                    </div>
                    <span
                      className={`mt-2 hidden text-[11px] capitalize sm:block ${
                        done ? 'text-[#075E4B] font-semibold' : 'text-[#89938D]'
                      }`}
                    >
                      {step.replace(/-/g, ' ')}
                    </span>
                  </div>
                  {i < ORDER_STATUS_STEPS.length - 1 && (
                    <div className="relative mx-1 h-0.5 flex-1 overflow-hidden rounded bg-[#E4EAE6]">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: i < currentStep ? 1 : 0 }}
                        transition={{ duration: 0.45, ease: EASE_SLOW_IN_OUT }}
                        className="h-full w-full origin-left rounded bg-[#087F65]"
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </div>

      {/* Live Map & Route Visualization + Agent Info */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card-surface p-5 lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-base text-[#202923] flex items-center gap-2">
              <IconMapPin size={18} className="text-[#087F65]" /> Live Courier Route & Location
            </h2>
            {tracking.trackingMeta?.etaMinutes != null && tracking.trackingActive && (
              <span className="chip bg-[#EAF4EF] text-[#075E4B] border border-[#DDEBE3] flex items-center gap-1">
                <IconClock size={13} /> ETA ~{tracking.trackingMeta.etaMinutes} min
              </span>
            )}
          </div>

          {hasCoords && tracking.trackingActive ? (
            <>
              <div className="overflow-hidden rounded-xl border border-[#E4EAE6] bg-[#F1F7F4]">
                <iframe
                  title="Live delivery location map"
                  src={mapEmbedUrl}
                  className="h-72 w-full border-0"
                  loading="lazy"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#65716A]">
                <span className="font-mono">
                  Coordinates: {lastLat.toFixed(5)}, {lastLng.toFixed(5)}
                  {tracking.trackingMeta?.lastUpdatedAt && ` · Updated ${formatDateTime(tracking.trackingMeta.lastUpdatedAt)}`}
                </span>
                <a
                  href={googleMapsExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#087F65] hover:underline"
                >
                  Open in Google Maps <IconExternalLink size={13} />
                </a>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#DDEBE3] bg-[#F1F7F4]/60 py-14 text-center px-4">
              <IconTruck size={40} className="text-[#087F65] mb-3" />
              <p className="font-semibold text-sm text-[#202923]">
                {tracking.status === 'delivered'
                  ? 'Order Delivered — Live Location Sharing Ended'
                  : 'Waiting for Live GPS Ping from Delivery Partner'}
              </p>
              <p className="mt-1 max-w-md text-xs text-[#65716A]">
                Live courier coordinates appear automatically here as soon as the delivery partner starts GPS sharing during dispatch.
              </p>
            </div>
          )}

          {/* Route Breadcrumbs */}
          {tracking.locations?.length > 0 && (
            <div className="border-t border-[#E4EAE6] pt-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#65716A]">
                Recent GPS Checkpoints ({tracking.locations.length})
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1 text-xs">
                {[...tracking.locations].reverse().slice(0, 6).map((pt, idx) => (
                  <div key={idx} className="flex justify-between font-mono text-[#65716A]">
                    <span>
                      {Number(pt.lat).toFixed(4)}, {Number(pt.lng).toFixed(4)}
                    </span>
                    <span>{formatDateTime(pt.recordedAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Agent + Destination + History */}
        <div className="space-y-6">
          <div className="card-surface p-5 space-y-3">
            <h2 className="font-bold text-base text-[#202923]">Delivery Partner</h2>
            {tracking.agent ? (
              <div className="space-y-2 text-sm">
                <p className="font-semibold text-[#202923]">{tracking.agent.name}</p>
                <p className="text-xs capitalize text-[#65716A]">
                  Vehicle: {tracking.agent.vehicleType} {tracking.agent.vehicleNumber && `(${tracking.agent.vehicleNumber})`}
                </p>
                {tracking.agent.hubCity && <p className="text-xs text-[#65716A]">Hub: {tracking.agent.hubCity}</p>}
                {tracking.agent.phone && (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#087F65]">
                    <IconPhone size={13} /> {tracking.agent.phone}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#65716A]">A delivery partner will be assigned shortly.</p>
            )}
          </div>

          <div className="card-surface p-5 space-y-2">
            <h2 className="font-bold text-base text-[#202923]">Destination</h2>
            <p className="text-sm font-semibold text-[#202923]">{tracking.shippingAddress?.fullName}</p>
            <p className="text-xs text-[#65716A]">
              {tracking.shippingAddress?.city}, {tracking.shippingAddress?.state} — {tracking.shippingAddress?.pincode}
            </p>
          </div>

          <div className="card-surface p-5">
            <h2 className="mb-3 font-bold text-base text-[#202923]">Activity Timeline</h2>
            <div className="space-y-2.5 text-xs">
              {[...(tracking.statusHistory || [])].reverse().map((h, i) => (
                <div key={i} className="border-l-2 border-[#087F65] pl-3">
                  <p className="font-semibold text-[#202923] capitalize">{h.note || h.status.replace(/-/g, ' ')}</p>
                  <p className="text-[#89938D]">{formatDateTime(h.at)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
