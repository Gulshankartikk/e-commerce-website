import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  IconTruck,
  IconSearch,
  IconRefreshCw,
  IconCheckCircle2,
  IconAlertCircle,
  IconPackage,
  IconClock,
  IconXCircle,
  IconExternalLink,
  IconEye,
  IconArrowUpDown,
} from '../../components/ui/icons.jsx';
import useFetch from '../../hooks/useFetch.js';
import useDebounce from '../../hooks/useDebounce.js';
import api from '../../api/axios.js';
import Modal from '../../components/ui/Modal.jsx';
import Pagination from '../../components/ui/Pagination.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import {
  formatDate,
  formatDateTime,
  formatPrice,
  SHIPMENT_STATUS_COLORS,
  formatShipmentStatus,
} from '../../utils/format.js';
import { getSocket } from '../../utils/socket.js';

const SHIPMENT_FILTERS = [
  'not_created',
  'created',
  'awb_assigned',
  'pickup_scheduled',
  'ready_for_pickup',
  'picked_up',
  'in_transit',
  'reached_destination_hub',
  'out_for_delivery',
  'delivered',
  'pickup_failed',
  'delivery_failed',
  'delayed',
  'rto_initiated',
  'rto_delivered',
  'cancelled',
  'creation_failed',
];

/**
 * Admin Shipment Management Panel (/admin/shipments)
 * Includes analytics overview cards, Shiprocket auth check, serviceability/rates checker,
 * manual shipment creation, AWB/courier assignment, pickup scheduling, cancellation, and live updates.
 */
export default function AdminShipments() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [shipmentStatus, setShipmentStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');

  const queryStr = new URLSearchParams({
    page: String(page),
    limit: '12',
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(shipmentStatus ? { shipmentStatus } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    sortBy,
    sortOrder,
  }).toString();

  const { data, loading, error, refetch } = useFetch(`/admin/shipments?${queryStr}`, [
    page,
    debouncedSearch,
    shipmentStatus,
    paymentStatus,
    paymentMethod,
    sortBy,
    sortOrder,
  ]);
  const { data: srConfig, refetch: refetchConfig } = useFetch('/shiprocket/config');

  const [busyId, setBusyId] = useState(null);
  const [authChecking, setAuthChecking] = useState(false);

  // Create Shipment Modal
  const [createTarget, setCreateTarget] = useState(null);
  const [createForm, setCreateForm] = useState({
    autoAssignAwb: true,
    autoSchedulePickup: false,
    courierId: '',
    pickupLocation: '',
  });

  // Serviceability & Courier Assignment Modal
  const [rateTarget, setRateTarget] = useState(null);
  const [rateCouriers, setRateCouriers] = useState([]);
  const [loadingRates, setLoadingRates] = useState(false);
  const [selectedCourierId, setSelectedCourierId] = useState('');
  const [manualServiceQuery, setManualServiceQuery] = useState({
    pickup_postcode: '400001',
    delivery_postcode: '',
    weight: '0.5',
    cod: '0',
  });

  // Schedule Pickup Modal
  const [pickupTarget, setPickupTarget] = useState(null);
  const [pickupDate, setPickupDate] = useState('');

  // Cancel Shipment Modal
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  // Live Socket.IO updates for admin staff room
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onTrackingUpdated = () => {
      refetch();
    };
    socket.on('orderTrackingUpdated', onTrackingUpdated);
    return () => {
      socket.off('orderTrackingUpdated', onTrackingUpdated);
    };
  }, [refetch]);

  const verifyAuth = async () => {
    setAuthChecking(true);
    try {
      const { data: res } = await api.post('/shiprocket/auth', { forceRefresh: true });
      toast.success(res.message || 'Shiprocket authentication verified');
      refetchConfig();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAuthChecking(false);
    }
  };

  const openCreateModal = async (order) => {
    setCreateTarget(order);
    setCreateForm({
      autoAssignAwb: true,
      autoSchedulePickup: false,
      courierId: '',
      pickupLocation: srConfig?.pickupLocation || 'Primary',
    });
    setRateCouriers([]);
    if (order?.shippingAddress?.pincode && srConfig?.configured) {
      try {
        const { data: res } = await api.get(`/shiprocket/serviceability?orderId=${order._id}`);
        setRateCouriers(res.couriers || []);
        if (res.recommendedCourierId) setCreateForm((f) => ({ ...f, courierId: String(res.recommendedCourierId) }));
      } catch {
        /* optional pre-check */
      }
    }
  };

  const submitCreateShipment = async (e) => {
    e.preventDefault();
    if (!createTarget) return;
    setBusyId(createTarget._id);
    try {
      const { data: res } = await api.post('/shiprocket/create-shipment', {
        orderId: createTarget._id,
        courierId: createForm.courierId || null,
        pickupLocation: createForm.pickupLocation || null,
        autoAssignAwb: createForm.autoAssignAwb,
        autoSchedulePickup: createForm.autoSchedulePickup,
        forceRetry: true,
      });
      toast.success(res.idempotent ? 'Shipment already exists for this order' : `Shipment created (${res.shipment?.shipmentId})`);
      setCreateTarget(null);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const openRateModal = async (order = null) => {
    setRateTarget(order || { standalone: true });
    setRateCouriers([]);
    setSelectedCourierId('');
    if (order?._id) {
      setLoadingRates(true);
      try {
        const { data: res } = await api.get(`/shiprocket/serviceability?orderId=${order._id}`);
        setRateCouriers(res.couriers || []);
        if (res.recommendedCourierId) setSelectedCourierId(String(res.recommendedCourierId));
      } catch (err) {
        toast.error(err.message);
      } finally {
        setLoadingRates(false);
      }
    }
  };

  const checkManualServiceability = async (e) => {
    e.preventDefault();
    setLoadingRates(true);
    try {
      const qs = new URLSearchParams(manualServiceQuery).toString();
      const { data: res } = await api.get(`/shiprocket/serviceability?${qs}`);
      setRateCouriers(res.couriers || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingRates(false);
    }
  };

  const handleAssignAwb = async (orderId, courierId = null) => {
    setBusyId(orderId);
    try {
      const { data: res } = await api.post('/shiprocket/generate-awb', { orderId, courierId });
      toast.success(`AWB assigned: ${res.shipment?.awbCode}`);
      setRateTarget(null);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const submitSchedulePickup = async (e) => {
    e.preventDefault();
    if (!pickupTarget) return;
    setBusyId(pickupTarget._id);
    try {
      await api.post('/shiprocket/schedule-pickup', {
        orderId: pickupTarget._id,
        pickupDate: pickupDate || null,
      });
      toast.success(`Pickup scheduled for ${pickupTarget.orderNumber}`);
      setPickupTarget(null);
      setPickupDate('');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshTracking = async (orderId) => {
    setBusyId(orderId);
    try {
      const { data: res } = await api.post(`/shiprocket/refresh-tracking/${orderId}`);
      toast.success(
        res.statusChanged
          ? `Tracking updated: ${formatShipmentStatus(res.shipment?.shipmentStatus)}`
          : 'Tracking is up to date'
      );
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const submitCancelShipment = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setBusyId(cancelTarget._id);
    try {
      await api.post('/shiprocket/cancel-shipment', {
        orderId: cancelTarget._id,
        reason: cancelReason.trim() || 'Cancelled by admin',
      });
      toast.success(`Shipment cancelled for ${cancelTarget.orderNumber}`);
      setCancelTarget(null);
      setCancelReason('');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const ov = data?.overview || {};
  const overviewCards = [
    { label: 'Total Shipments', value: ov.totalShipments ?? 0, tone: 'text-[#087F65] bg-[#EAF4EF]' },
    { label: 'Pending Shipments', value: ov.pendingShipments ?? 0, tone: 'text-amber-800 bg-amber-50' },
    { label: 'Ready for Pickup', value: ov.readyForPickup ?? 0, tone: 'text-[#075E4B] bg-[#EAF4EF]' },
    { label: 'Picked Up', value: ov.pickedUp ?? 0, tone: 'text-teal-800 bg-teal-50' },
    { label: 'In Transit', value: ov.inTransit ?? 0, tone: 'text-sky-800 bg-sky-50' },
    { label: 'Out for Delivery', value: ov.outForDelivery ?? 0, tone: 'text-[#075E4B] bg-[#EAF4EF]' },
    { label: 'Delivered', value: ov.delivered ?? 0, tone: 'text-[#168764] bg-[#EAF4EF]' },
    { label: 'Failed Deliveries', value: ov.failedDeliveries ?? 0, tone: 'text-[#B42318] bg-red-50' },
    { label: 'Cancelled', value: ov.cancelledShipments ?? 0, tone: 'text-[#B42318] bg-red-50' },
    { label: 'Returned / RTO', value: ov.returnedShipments ?? 0, tone: 'text-orange-800 bg-orange-50' },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Shiprocket Connection Status */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#202923] flex items-center gap-2">
            <IconTruck size={24} className="text-[#087F65]" />
            Shipment Management
          </h1>
          <p className="text-xs text-[#65716A]">
            Shiprocket dispatch, AWB generation, courier rate comparison, pickup scheduling, and live tracking
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              srConfig?.demoMode
                ? 'border-sky-200 bg-sky-50 text-sky-800'
                : srConfig?.configured
                ? 'border-[#087F65]/30 bg-[#EAF4EF] text-[#075E4B]'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {srConfig?.configured ? <IconCheckCircle2 size={14} /> : <IconAlertCircle size={14} />}
            {srConfig?.demoMode
              ? `Shiprocket Demo Mode (${srConfig.pickupLocation})`
              : srConfig?.configured
              ? `Shiprocket Connected (${srConfig.pickupLocation})`
              : 'Shiprocket Credentials Missing'}
          </span>

          <button onClick={verifyAuth} disabled={authChecking} className="btn-outline !py-1.5 !px-3 text-xs">
            <IconRefreshCw size={14} className={authChecking ? 'animate-spin' : ''} /> Verify Auth
          </button>

          <button onClick={() => openRateModal(null)} className="btn-primary !py-1.5 !px-3 text-xs">
            Check Rates & Serviceability
          </button>
        </div>
      </div>

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {overviewCards.map((c) => (
          <div key={c.label} className="card-surface p-4 flex flex-col justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#65716A]">{c.label}</span>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-2xl font-extrabold text-[#202923]">{c.value}</span>
              <span className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${c.tone}`}>
                {c.label.split(' ')[0]}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Search, Filters & Sorting */}
      <div className="card-surface p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <IconSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#65716A]" />
          <input
            type="text"
            placeholder="Search Order ID, AWB, Shipment ID, Customer name or phone..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="input-field !pl-9 !py-2 text-xs"
          />
        </div>

        <select
          value={shipmentStatus}
          onChange={(e) => {
            setShipmentStatus(e.target.value);
            setPage(1);
          }}
          className="input-field w-auto !py-2 text-xs"
          aria-label="Filter by shipment status"
        >
          <option value="">All shipment statuses</option>
          {SHIPMENT_FILTERS.map((s) => (
            <option key={s} value={s}>
              {formatShipmentStatus(s)}
            </option>
          ))}
        </select>

        <select
          value={paymentStatus}
          onChange={(e) => {
            setPaymentStatus(e.target.value);
            setPage(1);
          }}
          className="input-field w-auto !py-2 text-xs"
          aria-label="Filter by payment status"
        >
          <option value="">All payment statuses</option>
          <option value="paid">Paid</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>

        <select
          value={paymentMethod}
          onChange={(e) => {
            setPaymentMethod(e.target.value);
            setPage(1);
          }}
          className="input-field w-auto !py-2 text-xs"
          aria-label="Filter by payment method"
        >
          <option value="">All payment methods</option>
          <option value="cod">COD</option>
          <option value="upi">UPI</option>
          <option value="card">Card</option>
          <option value="netbanking">Net Banking</option>
          <option value="razorpay">Razorpay</option>
          <option value="stripe">Stripe</option>
        </select>

        <div className="flex items-center gap-1.5">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="input-field w-auto !py-2 text-xs"
            aria-label="Sort field"
          >
            <option value="createdAt">Sort: Order Date</option>
            <option value="estimatedDeliveryDate">Sort: Est. Delivery</option>
            <option value="shipmentStatus">Sort: Shipment Status</option>
            <option value="totalPrice">Sort: Order Value</option>
          </select>
          <button
            onClick={() => setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
            className="btn-outline !py-2 !px-2.5 text-xs"
            title="Toggle sort direction"
          >
            <IconArrowUpDown size={14} /> {sortOrder.toUpperCase()}
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-[#B42318] flex items-center justify-between">
          <span>Failed to load shipments: {error}</span>
          <button onClick={refetch} className="btn-outline !py-1 !px-3 text-xs">Retry</button>
        </div>
      )}

      {/* Shipments Table */}
      {loading ? (
        <TableSkeleton rows={7} />
      ) : !data?.shipments?.length ? (
        <EmptyState
          icon={IconPackage}
          title="No shipments match your filters"
          message="Try clearing your search or status filter to see all orders and Shiprocket shipments."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[1100px] text-xs">
            <thead>
              <tr className="border-b border-[#E4EAE6] text-left uppercase text-[#65716A]">
                <th className="p-3.5">Order ID / Date</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5">Shipment / SR ID</th>
                <th className="p-3.5">AWB / Courier</th>
                <th className="p-3.5">Payment</th>
                <th className="p-3.5">Shipment Status</th>
                <th className="p-3.5">Est. Delivery</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.shipments.map((o) => {
                const ship = o.shipment || {};
                const shipStatus = ship.shipmentStatus || 'not_created';
                const canCreate =
                  ['not_created', 'creation_failed', 'cancelled'].includes(shipStatus) &&
                  !['cancelled', 'refunded'].includes(o.status) &&
                  (o.paymentMethod === 'cod' || o.paymentStatus === 'paid');
                const canAssignAwb = ship.shipmentId && !ship.awbCode && shipStatus !== 'cancelled';
                const canSchedulePickup =
                  ship.shipmentId &&
                  ship.awbCode &&
                  !['delivered', 'cancelled', 'rto_delivered'].includes(shipStatus);
                const canRefresh = Boolean(ship.awbCode || ship.shipmentId);
                const canCancel =
                  Boolean(ship.shipmentId || ship.shiprocketOrderId) &&
                  !['delivered', 'cancelled', 'rto_delivered', 'lost_damaged'].includes(shipStatus);
                const isBusy = busyId === o._id;

                return (
                  <tr key={o._id} className="border-b border-[#E4EAE6]/60 hover:bg-[#F1F7F4]/60 transition-colors">
                    <td className="p-3.5">
                      <Link to={`/admin/shipments/${o._id}`} className="font-mono font-bold text-[#087F65] hover:underline">
                        {o.orderNumber}
                      </Link>
                      <p className="text-[11px] text-[#65716A] mt-0.5">{formatDate(o.createdAt)}</p>
                      <p className="text-[11px] font-semibold text-[#202923]">{formatPrice(o.totalPrice)}</p>
                    </td>

                    <td className="p-3.5">
                      <p className="font-semibold text-[#202923]">{o.shippingAddress?.fullName || o.user?.name || '—'}</p>
                      <p className="text-[11px] text-[#65716A]">{o.shippingAddress?.phone || o.user?.phone || '—'}</p>
                      <p className="text-[11px] text-[#89938D]">
                        {o.shippingAddress?.city} {o.shippingAddress?.pincode && `(${o.shippingAddress.pincode})`}
                      </p>
                    </td>

                    <td className="p-3.5 font-mono">
                      {ship.shipmentId ? (
                        <div>
                          <p className="font-semibold text-[#202923]">SHP: {ship.shipmentId}</p>
                          {ship.shiprocketOrderId && (
                            <p className="text-[11px] text-[#65716A]">SR: {ship.shiprocketOrderId}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#89938D]">Not created</span>
                      )}
                    </td>

                    <td className="p-3.5">
                      {ship.awbCode ? (
                        <div>
                          <p className="font-mono font-semibold text-[#075E4B]">{ship.awbCode}</p>
                          <p className="text-[11px] text-[#65716A]">{ship.courierName || 'Assigned Courier'}</p>
                          {ship.trackingUrl && (
                            <a
                              href={ship.trackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F65] hover:underline"
                            >
                              Carrier Link <IconExternalLink size={11} />
                            </a>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#89938D]">{ship.courierName || 'AWB Pending'}</span>
                      )}
                    </td>

                    <td className="p-3.5">
                      <span className="uppercase font-semibold text-[#202923]">{o.paymentMethod}</span>
                      <p className={`text-[11px] capitalize ${o.paymentStatus === 'paid' ? 'text-[#168764] font-semibold' : 'text-[#65716A]'}`}>
                        {o.paymentStatus}
                      </p>
                    </td>

                    <td className="p-3.5">
                      <span className={`chip !px-2.5 !py-0.5 text-[11px] ${SHIPMENT_STATUS_COLORS[shipStatus] || ''}`}>
                        {formatShipmentStatus(shipStatus)}
                      </span>
                      {ship.lastError && (
                        <p className="mt-1 max-w-[180px] truncate text-[10px] text-[#B42318]" title={ship.lastError}>
                          {ship.lastError}
                        </p>
                      )}
                    </td>

                    <td className="p-3.5 text-[#65716A]">
                      {ship.estimatedDeliveryDate ? (
                        <span className="inline-flex items-center gap-1 text-[#202923] font-medium">
                          <IconClock size={12} className="text-[#087F65]" />
                          {formatDate(ship.estimatedDeliveryDate)}
                        </span>
                      ) : (
                        '—'
                      )}
                      {ship.lastTrackingUpdate && (
                        <p className="text-[10px] text-[#89938D] mt-0.5">Sync: {formatDateTime(ship.lastTrackingUpdate)}</p>
                      )}
                    </td>

                    <td className="p-3.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canCreate && (
                          <button
                            onClick={() => openCreateModal(o)}
                            disabled={isBusy}
                            className="btn-primary !py-1 !px-2.5 text-[11px]"
                          >
                            {shipStatus === 'creation_failed' ? 'Retry Shipment' : 'Create Shipment'}
                          </button>
                        )}
                        {canAssignAwb && (
                          <button
                            onClick={() => openRateModal(o)}
                            disabled={isBusy}
                            className="btn-outline !py-1 !px-2.5 text-[11px]"
                          >
                            Assign AWB
                          </button>
                        )}
                        {canSchedulePickup && (
                          <button
                            onClick={() => {
                              setPickupTarget(o);
                              setPickupDate('');
                            }}
                            disabled={isBusy}
                            className="btn-outline !py-1 !px-2.5 text-[11px]"
                          >
                            {ship.pickupScheduledDate ? 'Reschedule Pickup' : 'Schedule Pickup'}
                          </button>
                        )}
                        {canRefresh && (
                          <button
                            onClick={() => handleRefreshTracking(o._id)}
                            disabled={isBusy}
                            className="btn-outline !py-1 !px-2 text-[11px]"
                            title="Refresh tracking from Shiprocket"
                          >
                            <IconRefreshCw size={12} className={isBusy ? 'animate-spin' : ''} />
                          </button>
                        )}
                        {canCancel && (
                          <button
                            onClick={() => {
                              setCancelTarget(o);
                              setCancelReason('');
                            }}
                            disabled={isBusy}
                            className="btn-outline !py-1 !px-2 text-[11px] text-[#B42318]"
                            title="Cancel shipment"
                          >
                            <IconXCircle size={12} />
                          </button>
                        )}
                        <Link
                          to={`/admin/shipments/${o._id}`}
                          className="btn-outline !py-1 !px-2.5 text-[11px] inline-flex items-center gap-1"
                        >
                          <IconEye size={12} /> Details
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} pages={data?.pages} onChange={setPage} />

      {/* Create Shipment Modal */}
      <Modal
        open={Boolean(createTarget)}
        onClose={() => setCreateTarget(null)}
        title={`Create Shiprocket Shipment — ${createTarget?.orderNumber || ''}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={submitCreateShipment} className="space-y-4 text-sm">
          <div className="rounded-xl border border-[#E4EAE6] bg-[#F1F7F4] p-3 text-xs space-y-1">
            <p className="font-bold text-[#075E4B]">
              {createTarget?.shippingAddress?.fullName} ({createTarget?.shippingAddress?.phone})
            </p>
            <p className="text-[#65716A]">
              {createTarget?.shippingAddress?.line1}, {createTarget?.shippingAddress?.city}, {createTarget?.shippingAddress?.state} —{' '}
              {createTarget?.shippingAddress?.pincode}
            </p>
            <p className="text-[#202923] font-semibold">
              Payment: <span className="uppercase">{createTarget?.paymentMethod}</span> ({createTarget?.paymentStatus}) ·{' '}
              {formatPrice(createTarget?.totalPrice)}
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Pickup Location Name</label>
            <input
              type="text"
              value={createForm.pickupLocation}
              onChange={(e) => setCreateForm((f) => ({ ...f, pickupLocation: e.target.value }))}
              placeholder="Primary"
              className="input-field text-sm"
            />
          </div>

          {rateCouriers.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">
                Courier Partner (Optional — Auto-select if blank)
              </label>
              <select
                value={createForm.courierId}
                onChange={(e) => setCreateForm((f) => ({ ...f, courierId: e.target.value }))}
                className="input-field text-sm"
              >
                <option value="">Shiprocket Recommended / Auto-Assign</option>
                {rateCouriers.map((c) => (
                  <option key={c.courierCompanyId} value={c.courierCompanyId}>
                    {c.courierName} — ₹{c.rate} ({c.estimatedDeliveryDays}d) {c.recommended ? '★ Recommended' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs text-[#202923]">
              <input
                type="checkbox"
                checked={createForm.autoAssignAwb}
                onChange={(e) => setCreateForm((f) => ({ ...f, autoAssignAwb: e.target.checked }))}
                className="h-4 w-4 accent-[#087F65]"
              />
              Automatically assign courier & generate AWB
            </label>
            <label className="flex items-center gap-2 text-xs text-[#202923]">
              <input
                type="checkbox"
                checked={createForm.autoSchedulePickup}
                onChange={(e) => setCreateForm((f) => ({ ...f, autoSchedulePickup: e.target.checked }))}
                className="h-4 w-4 accent-[#087F65]"
              />
              Automatically schedule courier pickup
            </label>
          </div>

          <button type="submit" disabled={busyId === createTarget?._id} className="btn-primary w-full">
            {busyId === createTarget?._id ? 'Creating Shipment…' : 'Create Shipment'}
          </button>
        </form>
      </Modal>

      {/* Serviceability & Rates + Assign AWB Modal */}
      <Modal
        open={Boolean(rateTarget)}
        onClose={() => setRateTarget(null)}
        title={rateTarget?.orderNumber ? `Assign AWB & Courier — ${rateTarget.orderNumber}` : 'Courier Serviceability & Shipping Rates'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {rateTarget?.standalone && (
            <form onSubmit={checkManualServiceability} className="grid gap-3 sm:grid-cols-4">
              <input
                type="text"
                placeholder="Pickup Pincode"
                value={manualServiceQuery.pickup_postcode}
                onChange={(e) => setManualServiceQuery((q) => ({ ...q, pickup_postcode: e.target.value }))}
                className="input-field text-xs"
                required
              />
              <input
                type="text"
                placeholder="Delivery Pincode"
                value={manualServiceQuery.delivery_postcode}
                onChange={(e) => setManualServiceQuery((q) => ({ ...q, delivery_postcode: e.target.value }))}
                className="input-field text-xs"
                required
              />
              <input
                type="number"
                step="0.1"
                min="0.1"
                placeholder="Weight (kg)"
                value={manualServiceQuery.weight}
                onChange={(e) => setManualServiceQuery((q) => ({ ...q, weight: e.target.value }))}
                className="input-field text-xs"
              />
              <button type="submit" disabled={loadingRates} className="btn-primary text-xs">
                {loadingRates ? 'Checking…' : 'Check Rates'}
              </button>
            </form>
          )}

          {loadingRates ? (
            <TableSkeleton rows={4} />
          ) : rateCouriers.length === 0 ? (
            <p className="text-xs text-[#65716A] py-4 text-center">
              {rateTarget?.standalone
                ? 'Enter pickup and delivery pincodes above to check available Shiprocket couriers and rates.'
                : 'No courier rate list loaded. You can still auto-assign the recommended courier below.'}
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-2">
              {rateCouriers.map((c) => (
                <label
                  key={c.courierCompanyId}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs cursor-pointer transition-all ${
                    selectedCourierId === String(c.courierCompanyId)
                      ? 'border-[#087F65] bg-[#EAF4EF]'
                      : 'border-[#E4EAE6] hover:border-[#087F65]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {!rateTarget?.standalone && (
                      <input
                        type="radio"
                        name="courier"
                        checked={selectedCourierId === String(c.courierCompanyId)}
                        onChange={() => setSelectedCourierId(String(c.courierCompanyId))}
                        className="accent-[#087F65]"
                      />
                    )}
                    <div>
                      <p className="font-bold text-[#202923]">
                        {c.courierName}{' '}
                        {c.recommended && (
                          <span className="ml-1 rounded bg-[#087F65] px-1.5 py-0.5 text-[10px] text-white">Recommended</span>
                        )}
                      </p>
                      <p className="text-[#65716A]">
                        ETA: {c.estimatedDeliveryDays || '—'} days {c.etd && `(${c.etd})`} · Rating: {c.rating || 'N/A'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-[#087F65]">{formatPrice(c.rate)}</p>
                    {c.codCharges > 0 && <p className="text-[10px] text-[#65716A]">COD fee: ₹{c.codCharges}</p>}
                  </div>
                </label>
              ))}
            </div>
          )}

          {!rateTarget?.standalone && rateTarget?._id && (
            <button
              onClick={() => handleAssignAwb(rateTarget._id, selectedCourierId || null)}
              disabled={busyId === rateTarget._id}
              className="btn-primary w-full"
            >
              {busyId === rateTarget._id ? 'Assigning AWB…' : 'Generate AWB & Assign Courier'}
            </button>
          )}
        </div>
      </Modal>

      {/* Schedule Pickup Modal */}
      <Modal
        open={Boolean(pickupTarget)}
        onClose={() => setPickupTarget(null)}
        title={`Schedule Courier Pickup — ${pickupTarget?.orderNumber || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={submitSchedulePickup} className="space-y-4">
          <div className="rounded-xl border border-[#E4EAE6] bg-[#F1F7F4] p-3 text-xs">
            <p className="font-mono font-bold text-[#075E4B]">AWB: {pickupTarget?.shipment?.awbCode}</p>
            <p className="text-[#65716A] mt-1">Courier: {pickupTarget?.shipment?.courierName || 'Assigned'}</p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Pickup Date (Optional)</label>
            <input
              type="date"
              value={pickupDate}
              onChange={(e) => setPickupDate(e.target.value)}
              className="input-field text-sm"
            />
            <p className="mt-1 text-[11px] text-[#65716A]">Leave blank to schedule for the next available pickup slot.</p>
          </div>
          <button type="submit" disabled={busyId === pickupTarget?._id} className="btn-primary w-full">
            {busyId === pickupTarget?._id ? 'Scheduling…' : 'Confirm Pickup Schedule'}
          </button>
        </form>
      </Modal>

      {/* Cancel Shipment Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel Shipment — ${cancelTarget?.orderNumber || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={submitCancelShipment} className="space-y-4">
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#B42318]">
            This will cancel the shipment in Shiprocket. It will <strong>not</strong> automatically issue a payment refund.
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Cancellation Reason</label>
            <textarea
              rows="3"
              placeholder="Reason for cancelling this shipment..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="input-field resize-none text-sm"
            />
          </div>
          <button type="submit" disabled={busyId === cancelTarget?._id} className="btn-primary w-full !bg-[#B42318]">
            {busyId === cancelTarget?._id ? 'Cancelling…' : 'Confirm Cancel Shipment'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
