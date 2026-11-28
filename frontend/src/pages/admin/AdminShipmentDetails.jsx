import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  IconArrowLeft,
  IconTruck,
  IconRefreshCw,
  IconExternalLink,
  IconMapPin,
  IconPackage,
  IconClock,
  IconCheck,
  IconXCircle,
} from '../../components/ui/icons.jsx';
import useFetch from '../../hooks/useFetch.js';
import api from '../../api/axios.js';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import {
  formatPrice,
  formatDateTime,
  SHIPMENT_STATUS_COLORS,
  formatShipmentStatus,
  imgUrl,
} from '../../utils/format.js';
import { getSocket } from '../../utils/socket.js';

/** Admin Shipment Detail page (/admin/shipments/:orderId). */
export default function AdminShipmentDetails() {
  const { orderId } = useParams();
  const { data, loading, error, refetch } = useFetch(`/admin/shipments/${orderId}`, [orderId]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !orderId) return;
    socket.emit('order:join', orderId);
    const onUpdate = (payload) => {
      if (payload.orderId === orderId) refetch();
    };
    socket.on('orderTrackingUpdated', onUpdate);
    return () => {
      socket.emit('order:leave', orderId);
      socket.off('orderTrackingUpdated', onUpdate);
    };
  }, [orderId, refetch]);

  const runAction = async (fn, successMsg) => {
    setBusy(true);
    try {
      await fn();
      toast.success(successMsg);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <TableSkeleton rows={6} />;
  if (error || !data?.order) {
    return (
      <div className="card-surface p-10 text-center space-y-3">
        <p className="text-base font-bold text-[#202923]">{error || 'Shipment record not found'}</p>
        <Link to="/admin/shipments" className="btn-primary inline-flex">
          <IconArrowLeft size={16} /> Back to Shipments
        </Link>
      </div>
    );
  }

  const { order, shipment, timeline } = data;
  const shipStatus = shipment?.shipmentStatus || 'not_created';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/admin/shipments" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F65] hover:underline mb-2">
            <IconArrowLeft size={14} /> Back to Shipment Management
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="font-mono text-2xl font-bold text-[#202923]">{order.orderNumber}</h1>
            <span className={`chip ${SHIPMENT_STATUS_COLORS[shipStatus] || ''}`}>
              {formatShipmentStatus(shipStatus)}
            </span>
          </div>
          <p className="text-xs text-[#65716A] mt-1">
            Order placed {formatDateTime(order.createdAt)} · Order Status: <span className="capitalize font-semibold">{order.status}</span> · Payment:{' '}
            <span className="uppercase font-semibold">{order.paymentMethod}</span> ({order.paymentStatus})
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(!shipment?.shipmentId || ['not_created', 'creation_failed', 'cancelled'].includes(shipStatus)) &&
            !['cancelled', 'refunded'].includes(order.status) && (
              <button
                disabled={busy}
                onClick={() =>
                  runAction(
                    () => api.post('/shiprocket/create-shipment', { orderId: order._id, autoAssignAwb: true, forceRetry: true }),
                    'Shiprocket shipment created'
                  )
                }
                className="btn-primary !py-2 text-xs"
              >
                Create Shiprocket Shipment
              </button>
            )}
          {shipment?.shipmentId && !shipment?.awbCode && shipStatus !== 'cancelled' && (
            <button
              disabled={busy}
              onClick={() =>
                runAction(() => api.post('/shiprocket/generate-awb', { orderId: order._id }), 'AWB assigned')
              }
              className="btn-primary !py-2 text-xs"
            >
              Generate AWB
            </button>
          )}
          {shipment?.shipmentId && shipment?.awbCode && !['delivered', 'cancelled', 'rto_delivered'].includes(shipStatus) && (
            <button
              disabled={busy}
              onClick={() =>
                runAction(() => api.post('/shiprocket/schedule-pickup', { orderId: order._id }), 'Pickup scheduled')
              }
              className="btn-outline !py-2 text-xs"
            >
              Schedule Pickup
            </button>
          )}
          {(shipment?.awbCode || shipment?.shipmentId) && (
            <button
              disabled={busy}
              onClick={() =>
                runAction(() => api.post(`/shiprocket/refresh-tracking/${order._id}`), 'Tracking refreshed')
              }
              className="btn-outline !py-2 text-xs"
            >
              <IconRefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refresh Tracking
            </button>
          )}
          {shipment?.shipmentId && !['delivered', 'cancelled', 'rto_delivered'].includes(shipStatus) && (
            <button
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`Cancel Shiprocket shipment for ${order.orderNumber}?`)) return;
                runAction(
                  () => api.post('/shiprocket/cancel-shipment', { orderId: order._id, reason: 'Cancelled from Admin Detail' }),
                  'Shipment cancelled'
                );
              }}
              className="btn-outline !py-2 text-xs text-[#B42318]"
            >
              <IconXCircle size={14} /> Cancel Shipment
            </button>
          )}
        </div>
      </div>

      {/* Milestone Progress */}
      {timeline?.milestones && (
        <div className="card-surface p-6">
          <h2 className="mb-4 text-sm font-bold text-[#202923]">Shipment Milestones</h2>
          <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {timeline.milestones.map((m) => (
              <div
                key={m.key}
                className={`rounded-xl border p-3 text-xs ${
                  m.completed ? 'border-[#087F65]/40 bg-[#EAF4EF]' : 'border-[#E4EAE6] bg-white opacity-70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                    m.completed ? 'bg-[#087F65] text-white' : 'bg-[#E4EAE6] text-[#65716A]'
                  }`}>
                    {m.completed ? <IconCheck size={12} /> : m.step}
                  </span>
                  {m.current && <span className="text-[10px] font-bold text-[#087F65]">Current</span>}
                </div>
                <p className="mt-2 font-bold text-[#202923]">{m.label}</p>
                {m.timestamp && <p className="mt-0.5 text-[10px] text-[#65716A]">{formatDateTime(m.timestamp)}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Shipment & Courier Info */}
        <div className="card-surface p-5 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#202923] flex items-center gap-2">
            <IconTruck size={18} className="text-[#087F65]" /> Carrier & AWB Details
          </h2>
          <dl className="space-y-2">
            <div className="flex justify-between"><dt className="text-[#65716A]">Provider</dt><dd className="font-semibold uppercase">{shipment?.provider || 'none'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">Shiprocket Order ID</dt><dd className="font-mono font-semibold">{shipment?.shiprocketOrderId || '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">Shipment ID</dt><dd className="font-mono font-semibold">{shipment?.shipmentId || '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">AWB Number</dt><dd className="font-mono font-bold text-[#087F65]">{shipment?.awbCode || '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">Courier Partner</dt><dd className="font-semibold">{shipment?.courierName || '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">Pickup Status</dt><dd className="capitalize">{shipment?.pickupStatus || '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">Est. Delivery</dt><dd>{shipment?.estimatedDeliveryDate ? formatDateTime(shipment.estimatedDeliveryDate) : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-[#65716A]">Dimensions (cm / kg)</dt><dd>{shipment?.dimensions ? `${shipment.dimensions.lengthCm}×${shipment.dimensions.breadthCm}×${shipment.dimensions.heightCm} · ${shipment.dimensions.weightKg}kg` : '—'}</dd></div>
          </dl>
          {shipment?.trackingUrl && (
            <a
              href={shipment.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline w-full !py-2 text-xs justify-center"
            >
              Open Shiprocket Tracking <IconExternalLink size={13} />
            </a>
          )}
          {shipment?.lastError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-[#B42318]">
              <strong>Last Error:</strong> {shipment.lastError}
            </div>
          )}
        </div>

        {/* Customer & Items */}
        <div className="card-surface p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-bold text-[#202923] flex items-center gap-2 mb-2">
              <IconMapPin size={18} className="text-[#087F65]" /> Customer & Address
            </h2>
            <p className="font-semibold text-[#202923]">{order.shippingAddress?.fullName}</p>
            <p className="text-[#65716A]">{order.shippingAddress?.line1}{order.shippingAddress?.line2 && `, ${order.shippingAddress.line2}`}</p>
            <p className="text-[#65716A]">{order.shippingAddress?.city}, {order.shippingAddress?.state} — {order.shippingAddress?.pincode}</p>
            <p className="text-[#65716A] mt-1">📞 {order.shippingAddress?.phone} · {order.user?.email}</p>
          </div>
          <div className="border-t border-[#E4EAE6] pt-3">
            <h3 className="text-sm font-bold text-[#202923] flex items-center gap-2 mb-2">
              <IconPackage size={18} className="text-[#087F65]" /> Ordered Items ({order.items.length})
            </h3>
            <ul className="space-y-2.5">
              {order.items.map((item, idx) => (
                <li key={idx} className="flex items-center gap-2.5">
                  <img src={imgUrl(item.image)} alt={item.name} className="h-10 w-10 rounded-lg object-cover border border-[#E4EAE6]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[#202923]">{item.name}</p>
                    <p className="text-[#65716A]">Qty {item.quantity} × {formatPrice(item.price)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Tracking Scan History & Audit Log */}
        <div className="card-surface p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-bold text-[#202923] flex items-center gap-2 mb-3">
              <IconClock size={18} className="text-[#087F65]" /> Tracking History
            </h2>
            {!shipment?.trackingHistory?.length ? (
              <p className="text-[#65716A]">No carrier scan events recorded yet.</p>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-3 pr-1">
                {[...shipment.trackingHistory].reverse().map((ev, i) => (
                  <div key={i} className="border-l-2 border-[#087F65] pl-3">
                    <p className="font-semibold text-[#202923]">{ev.activity || ev.status}</p>
                    <p className="text-[#65716A]">
                      {ev.location ? `${ev.location} · ` : ''}{formatDateTime(ev.timestamp)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {shipment?.auditLog?.length > 0 && (
            <div className="border-t border-[#E4EAE6] pt-3">
              <h3 className="text-xs font-bold uppercase text-[#65716A] mb-2">Admin Audit Log</h3>
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {[...shipment.auditLog].reverse().map((log, i) => (
                  <div key={i} className="flex justify-between gap-2 text-[11px]">
                    <span className={log.success ? 'text-[#202923]' : 'text-[#B42318]'}>
                      <strong>{log.action}:</strong> {log.note}
                    </span>
                    <span className="shrink-0 text-[#89938D]">{formatDateTime(log.at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
