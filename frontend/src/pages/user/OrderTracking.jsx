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
  IconPackage,
  IconAlertCircle,
} from '../../components/ui/icons.jsx';
import api from '../../api/axios.js';
import Breadcrumbs from '../../components/ui/Breadcrumbs.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import {
  formatDate,
  formatDateTime,
  formatPrice,
  ORDER_STATUS_STEPS,
  STATUS_COLORS,
  SHIPMENT_STATUS_COLORS,
  formatShipmentStatus,
  imgUrl,
} from '../../utils/format.js';
import { getSocket } from '../../utils/socket.js';
import { poseContainer, poseCardItem, EASE_SLOW_IN_OUT } from '../../utils/motion.js';

const EXCEPTION_LABELS = {
  pickup_failed: 'Pickup Failed — Carrier could not collect the parcel from warehouse',
  delivery_failed: 'Delivery Attempt Failed — Recipient unavailable or address issue',
  delayed: 'Shipment Delayed — Carrier reported transit delay',
  rto_initiated: 'Return to Origin (RTO) Initiated — Returning parcel to warehouse',
  rto_delivered: 'Returned to Origin (RTO Delivered)',
  cancelled: 'Shipment Cancelled',
  lost_damaged: 'Carrier Exception — Lost or Damaged reported by carrier',
};

/** Live Customer Order Tracking page with Shiprocket milestones + Socket.IO real-time updates. */
export default function OrderTracking() {
  const { id } = useParams();
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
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

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      if (tracking?.shipment?.awbCode || tracking?.shipment?.shipmentId) {
        await api.post(`/shiprocket/refresh-tracking/${id}`);
      }
      await loadTracking();
      toast.success('Tracking refreshed');
    } catch (err) {
      await loadTracking();
      toast.error(err.message || 'Could not sync with carrier');
    } finally {
      setSyncing(false);
    }
  };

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

    const onOrderTrackingUpdated = (payload) => {
      if (payload.orderId !== id) return;
      setTracking((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: payload.status || prev.status,
          estimatedDeliveryAt: payload.estimatedDeliveryAt || prev.estimatedDeliveryAt,
          deliveredAt: payload.deliveredAt || prev.deliveredAt,
          shipment: payload.shipment ? { ...(prev.shipment || {}), ...payload.shipment } : prev.shipment,
          shipmentTimeline: payload.timeline || prev.shipmentTimeline,
        };
      });
      loadTracking();
      const label = payload.shipment?.shipmentStatus
        ? formatShipmentStatus(payload.shipment.shipmentStatus)
        : String(payload.status || '').replace(/-/g, ' ');
      toast(`Live tracking update: ${label}`, { icon: '📦' });
    };

    const onStatus = (payload) => {
      if (payload.orderId !== id) return;
      loadTracking();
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

    socket.on('orderTrackingUpdated', onOrderTrackingUpdated);
    socket.on('order:status', onStatus);
    socket.on('delivery:location-update', onLocationUpdate);
    socket.on('tracking:stopped', onTrackingStopped);

    return () => {
      socket.emit('order:leave', id);
      socket.off('connect', joinRoom);
      socket.off('orderTrackingUpdated', onOrderTrackingUpdated);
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

  const shipment = tracking.shipment;
  const shipmentStatus = shipment?.shipmentStatus || 'not_created';
  const timelineState = tracking.shipmentTimeline;
  const milestones = timelineState?.milestones || [];
  const hasShiprocketTimeline = milestones.length > 0;
  const isException = timelineState?.isException;
  const exceptionText = EXCEPTION_LABELS[shipmentStatus];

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
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-bold text-[#202923]">{tracking.orderNumber}</h1>
            <span className={`chip capitalize ${STATUS_COLORS[tracking.status]}`}>
              {tracking.status.replace(/-/g, ' ')}
            </span>
            {shipmentStatus !== 'not_created' && (
              <span className={`chip ${SHIPMENT_STATUS_COLORS[shipmentStatus] || ''}`}>
                {formatShipmentStatus(shipmentStatus)}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#65716A]">
            {tracking.orderDate && `Ordered ${formatDate(tracking.orderDate)} · `}
            {tracking.paymentMethod && (
              <>
                Payment: <span className="uppercase font-semibold text-[#202923]">{tracking.paymentMethod}</span>{' '}
                <span className="capitalize">({tracking.paymentStatus})</span> ·{' '}
              </>
            )}
            {tracking.estimatedDeliveryAt
              ? `Estimated delivery: ${formatDate(tracking.estimatedDeliveryAt)}`
              : 'Real-time dispatch & carrier tracking'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              liveConnected
                ? 'border-[#087F65] bg-[#EAF4EF] text-[#075E4B]'
                : 'border-[#E4EAE6] bg-white text-[#65716A]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                liveConnected ? 'bg-[#168764] animate-pulse' : 'bg-[#89938D]'
              }`}
            />
            {liveConnected ? 'Real-Time Sync Active' : 'Connecting Live Sync…'}
          </span>
          <button onClick={handleRefresh} disabled={syncing} className="btn-outline !py-1.5 !px-3 text-xs">
            <IconRefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Carrier & AWB Summary Card */}
      <div className="card-surface p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div>
          <p className="text-[#65716A] uppercase font-semibold text-[10px]">Courier Partner</p>
          <p className="mt-1 text-sm font-bold text-[#202923]">
            {shipment?.courierName || tracking.agent?.name || 'Assigning Carrier'}
          </p>
          {shipment?.shipmentId && (
            <p className="mt-0.5 font-mono text-[11px] text-[#65716A]">Shipment ID: {shipment.shipmentId}</p>
          )}
        </div>
        <div>
          <p className="text-[#65716A] uppercase font-semibold text-[10px]">AWB / Tracking Number</p>
          <p className="mt-1 font-mono text-sm font-bold text-[#087F65]">
            {shipment?.awbCode || 'Awaiting AWB'}
          </p>
          {shipment?.trackingUrl && (
            <a
              href={shipment.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 font-semibold text-[#087F65] hover:underline"
            >
              Track on Courier Site <IconExternalLink size={12} />
            </a>
          )}
        </div>
        <div>
          <p className="text-[#65716A] uppercase font-semibold text-[10px]">Estimated Delivery</p>
          <p className="mt-1 text-sm font-bold text-[#202923]">
            {tracking.deliveredAt
              ? `Delivered ${formatDate(tracking.deliveredAt)}`
              : tracking.estimatedDeliveryAt
              ? formatDate(tracking.estimatedDeliveryAt)
              : 'Updating soon'}
          </p>
          {shipment?.lastTrackingUpdate && (
            <p className="mt-0.5 text-[11px] text-[#65716A]">Last update: {formatDateTime(shipment.lastTrackingUpdate)}</p>
          )}
        </div>
        <div>
          <p className="text-[#65716A] uppercase font-semibold text-[10px]">Shipping Address</p>
          <p className="mt-1 text-sm font-bold text-[#202923]">{tracking.shippingAddress?.fullName}</p>
          <p className="mt-0.5 text-[11px] text-[#65716A]">
            {tracking.shippingAddress?.city}, {tracking.shippingAddress?.state} — {tracking.shippingAddress?.pincode}
          </p>
        </div>
      </div>

      {/* Exception Alert Banner */}
      {isException && exceptionText && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3 text-sm text-[#B42318]">
          <IconAlertCircle size={20} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{formatShipmentStatus(shipmentStatus)}</p>
            <p className="text-xs mt-0.5">{exceptionText}</p>
          </div>
        </div>
      )}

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

      {/* 8-Step Shipment Progress Timeline */}
      <div className="card-surface p-6">
        <h2 className="mb-5 text-base font-bold text-[#202923]">Shipment Progress Timeline</h2>
        {hasShiprocketTimeline ? (
          <motion.div
            variants={poseContainer}
            initial="hidden"
            animate="show"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            {milestones.map((m) => (
              <motion.div
                key={m.key}
                variants={poseCardItem}
                className={`rounded-xl border p-3.5 transition-all ${
                  m.current
                    ? 'border-[#087F65] bg-[#EAF4EF] shadow-xs'
                    : m.completed
                    ? 'border-[#DDEBE3] bg-[#F1F7F4]'
                    : 'border-[#E4EAE6] bg-white opacity-65'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      m.completed ? 'bg-[#087F65] text-white' : 'bg-[#E4EAE6] text-[#89938D]'
                    }`}
                  >
                    {m.completed ? <IconCheck size={14} strokeWidth={2.4} /> : m.step}
                  </span>
                  <span className={`text-[10px] font-bold uppercase ${m.completed ? 'text-[#087F65]' : 'text-[#89938D]'}`}>
                    {m.current ? 'Current' : m.completed ? 'Completed' : 'Pending'}
                  </span>
                </div>
                <p className="mt-2.5 text-sm font-bold text-[#202923]">{m.label}</p>
                <p className="mt-0.5 text-[11px] text-[#65716A]">{m.description}</p>
                {(m.timestamp || m.location) && (
                  <div className="mt-2 border-t border-[#E4EAE6] pt-1.5 text-[10px] text-[#65716A]">
                    {m.location && <p className="font-semibold text-[#075E4B]">{m.location}</p>}
                    {m.timestamp && <p>{formatDateTime(m.timestamp)}</p>}
                  </div>
                )}
              </motion.div>
            ))}
          </motion.div>
        ) : isTerminalIssue ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-[#B42318] font-semibold capitalize">
            Current status: {tracking.status.replace(/-/g, ' ')}
          </div>
        ) : (
          <div className="flex items-center">
            {ORDER_STATUS_STEPS.map((step, i) => {
              const done = i <= currentStep;
              return (
                <div key={step} className="flex flex-1 items-center last:flex-none">
                  <div className="flex flex-col items-center">
                    <span className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-[#087F65] text-white' : 'bg-[#E4EAE6] text-[#89938D]'}`}>
                      {done ? <IconCheck size={16} /> : i + 1}
                    </span>
                    <span className={`mt-2 hidden text-[11px] capitalize sm:block ${done ? 'text-[#075E4B] font-semibold' : 'text-[#89938D]'}`}>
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
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Content: Carrier Scans / Live GPS Map + Order Items & Activity */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          {/* Carrier Scan History */}
          {shipment?.trackingHistory?.length > 0 && (
            <div className="card-surface p-5 space-y-4">
              <h2 className="font-bold text-base text-[#202923] flex items-center gap-2">
                <IconTruck size={18} className="text-[#087F65]" /> Carrier Tracking Scans ({shipment.trackingHistory.length})
              </h2>
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {[...shipment.trackingHistory].reverse().map((scan, idx) => (
                  <div key={idx} className="flex items-start gap-3 border-l-2 border-[#087F65] pl-3.5 text-xs">
                    <div className="flex-1">
                      <p className="font-semibold text-[#202923]">{scan.activity || scan.status}</p>
                      <p className="text-[#65716A] mt-0.5">
                        {scan.location ? `📍 ${scan.location} · ` : ''}
                        {formatDateTime(scan.timestamp)}
                      </p>
                    </div>
                    {scan.normalizedStatus && (
                      <span className={`chip !px-2 !py-0.5 text-[10px] ${SHIPMENT_STATUS_COLORS[scan.normalizedStatus] || ''}`}>
                        {formatShipmentStatus(scan.normalizedStatus)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live GPS Map (for internal delivery partner dispatch) */}
          {(hasCoords || tracking.agent) && (
            <div className="card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-base text-[#202923] flex items-center gap-2">
                  <IconMapPin size={18} className="text-[#087F65]" /> Live Courier Route & GPS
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
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#DDEBE3] bg-[#F1F7F4]/60 py-10 text-center px-4">
                  <IconTruck size={36} className="text-[#087F65] mb-2" />
                  <p className="font-semibold text-sm text-[#202923]">
                    {tracking.status === 'delivered'
                      ? 'Order Delivered — Live GPS Sharing Ended'
                      : 'Waiting for Live GPS Ping from Delivery Partner'}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Ordered Items */}
          {tracking.items?.length > 0 && (
            <div className="card-surface p-5 space-y-3">
              <h2 className="font-bold text-base text-[#202923] flex items-center gap-2">
                <IconPackage size={18} className="text-[#087F65]" /> Package Contents ({tracking.items.length})
              </h2>
              <ul className="divide-y divide-[#E4EAE6]">
                {tracking.items.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-3 py-2.5 text-xs">
                    <img src={imgUrl(item.image)} alt={item.name} className="h-12 w-12 rounded-lg object-cover border border-[#E4EAE6]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[#202923]">{item.name}</p>
                      <p className="text-[#65716A]">Qty {item.quantity}</p>
                    </div>
                    <span className="font-bold text-[#087F65]">{formatPrice(item.price * item.quantity)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Sidebar: Partner + Destination + Order Status History */}
        <div className="space-y-6">
          {tracking.agent && (
            <div className="card-surface p-5 space-y-2">
              <h2 className="font-bold text-base text-[#202923]">Local Delivery Partner</h2>
              <p className="text-sm font-semibold text-[#202923]">{tracking.agent.name}</p>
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
          )}

          <div className="card-surface p-5 space-y-1.5 text-xs">
            <h2 className="font-bold text-base text-[#202923] mb-2">Delivery Destination</h2>
            <p className="text-sm font-semibold text-[#202923]">{tracking.shippingAddress?.fullName}</p>
            {tracking.shippingAddress?.line1 && (
              <p className="text-[#65716A]">
                {tracking.shippingAddress.line1}
                {tracking.shippingAddress.line2 && `, ${tracking.shippingAddress.line2}`}
              </p>
            )}
            <p className="text-[#65716A]">
              {tracking.shippingAddress?.city}, {tracking.shippingAddress?.state} — {tracking.shippingAddress?.pincode}
            </p>
          </div>

          <div className="card-surface p-5">
            <h2 className="mb-3 font-bold text-base text-[#202923]">Order Activity Log</h2>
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
