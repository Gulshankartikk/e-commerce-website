import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch.js';
import api from '../../api/axios.js';
import Modal from '../../components/ui/Modal.jsx';
import Pagination from '../../components/ui/Pagination.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import { formatPrice, formatDate, STATUS_COLORS, SHIPMENT_STATUS_COLORS, formatShipmentStatus } from '../../utils/format.js';

const STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'packed',
  'dispatched',
  'shipped',
  'out-for-delivery',
  'delivered',
  'delivery-failed',
  'delivery-rescheduled',
  'cancelled',
  'return-requested',
  'returned',
  'refunded',
];

/** Admin order management: filter by status, inline status updates, and delivery agent dispatch. */
export default function AdminOrders() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, loading, refetch } = useFetch(`/orders?page=${page}${status ? `&status=${status}` : ''}`, [page, status]);
  const { data: agentsData } = useFetch('/delivery/admin/agents');

  const [assignModalOrder, setAssignModalOrder] = useState(null);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [assigning, setAssigning] = useState(false);

  const updateStatus = async (order, newStatus) => {
    if (newStatus === order.status) return;
    if (['cancelled', 'refunded'].includes(newStatus) && !window.confirm(`Mark ${order.orderNumber} as ${newStatus}?`)) {
      refetch();
      return;
    }
    try {
      await api.put(`/orders/${order._id}/status`, { status: newStatus });
      toast.success(`Order ${newStatus}`);
      refetch();
    } catch (e) {
      toast.error(e.message);
      refetch();
    }
  };

  const openAssignModal = (order) => {
    setAssignModalOrder(order);
    setSelectedAgentId(order.assignedAgent?._id || agentsData?.agents?.[0]?._id || '');
  };

  const submitAssign = async (e) => {
    e.preventDefault();
    if (!selectedAgentId || !assignModalOrder) return;
    setAssigning(true);
    try {
      await api.post('/delivery/admin/assign', {
        orderId: assignModalOrder._id,
        agentId: selectedAgentId,
      });
      toast.success(`Assigned delivery partner to ${assignModalOrder.orderNumber}`);
      setAssignModalOrder(null);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-[#202923]">
          Orders & Dispatch {data && <span className="text-sm font-normal text-[#65716A]">({data.total})</span>}
        </h1>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="input-field w-auto !py-2 text-sm"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s} className="capitalize">
              {s.replace(/-/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead>
              <tr className="border-b border-[#E4EAE6] text-left text-xs uppercase text-[#65716A]">
                <th className="p-4">Order</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Items</th>
                <th className="p-4">Payment</th>
                <th className="p-4">Total</th>
                <th className="p-4">Delivery Dispatch</th>
                <th className="p-4">Shiprocket</th>
                <th className="p-4">Status</th>
              </tr>
            </thead>
            <tbody>
              {(data?.orders || []).map((o) => (
                <tr key={o._id} className="border-b border-[#E4EAE6]/60 transition-colors hover:bg-[#F1F7F4]/60">
                  <td className="p-4">
                    <Link to={`/dashboard/orders/${o._id}`} className="font-mono text-xs font-semibold text-[#087F65] hover:underline">
                      {o.orderNumber}
                    </Link>
                    <p className="text-xs text-[#65716A]">{formatDate(o.createdAt)}</p>
                  </td>
                  <td className="p-4">
                    <p className="font-medium text-[#202923]">{o.user?.name || '—'}</p>
                    <p className="text-xs text-[#65716A]">{o.user?.email}</p>
                  </td>
                  <td className="p-4 text-[#202923]">{o.items.length}</td>
                  <td className="p-4">
                    <span className="uppercase text-[#202923]">{o.paymentMethod}</span>
                    <p className={`text-xs capitalize ${o.paymentStatus === 'paid' ? 'text-[#168764] font-semibold' : 'text-[#65716A]'}`}>
                      {o.paymentStatus}
                    </p>
                  </td>
                  <td className="p-4 font-semibold text-[#087F65]">{formatPrice(o.totalPrice)}</td>
                  <td className="p-4">
                    <div className="space-y-1">
                      {o.assignedAgent ? (
                        <p className="text-xs font-semibold text-[#202923]">{o.assignedAgent.name}</p>
                      ) : (
                        <p className="text-xs text-[#89938D]">Unassigned</p>
                      )}
                      <div className="flex items-center gap-2">
                        {o.deliveryAssignmentStatus && o.deliveryAssignmentStatus !== 'unassigned' && (
                          <span className={`chip !px-2 !py-0.5 text-[10px] capitalize ${STATUS_COLORS[o.deliveryAssignmentStatus] || ''}`}>
                            {o.deliveryAssignmentStatus.replace(/-/g, ' ')}
                          </span>
                        )}
                        {!['delivered', 'cancelled', 'returned', 'refunded'].includes(o.status) && (
                          <button
                            onClick={() => openAssignModal(o)}
                            className="text-xs font-semibold text-[#087F65] hover:underline"
                          >
                            {o.assignedAgent ? 'Reassign' : 'Assign Agent'}
                          </button>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="p-4">
                    <div className="space-y-1">
                      <span className={`chip !px-2 !py-0.5 text-[10px] ${SHIPMENT_STATUS_COLORS[o.shipment?.shipmentStatus || 'not_created'] || ''}`}>
                        {formatShipmentStatus(o.shipment?.shipmentStatus || 'not_created')}
                      </span>
                      {o.shipment?.awbCode && (
                        <p className="font-mono text-[10px] text-[#075E4B]">{o.shipment.awbCode}</p>
                      )}
                      <div>
                        <Link to={`/admin/shipments/${o._id}`} className="text-[11px] font-semibold text-[#087F65] hover:underline">
                          Manage Shipment →
                        </Link>
                      </div>
                    </div>
                  </td>
                  <td className="p-4">
                    {['cancelled', 'refunded'].includes(o.status) ? (
                      <span className={`chip capitalize ${STATUS_COLORS[o.status]}`}>{o.status}</span>
                    ) : (
                      <select
                        value={o.status}
                        onChange={(e) => updateStatus(o, e.target.value)}
                        className={`rounded-lg border border-[#E4EAE6] px-2.5 py-1.5 text-xs font-semibold capitalize outline-none ${STATUS_COLORS[o.status] || ''}`}
                        aria-label="Update status"
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s} className="bg-white capitalize text-[#202923]">
                            {s.replace(/-/g, ' ')}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={data?.pages} onChange={setPage} />

      <Modal open={Boolean(assignModalOrder)} onClose={() => setAssignModalOrder(null)} title="Assign Delivery Partner" maxWidth="max-w-md">
        <form onSubmit={submitAssign} className="space-y-4">
          <div className="rounded-xl border border-[#E4EAE6] bg-[#F1F7F4] p-3 text-xs">
            <p className="font-mono font-bold text-[#075E4B]">{assignModalOrder?.orderNumber}</p>
            <p className="mt-1 text-[#65716A]">
              Destination: {assignModalOrder?.shippingAddress?.city} — {assignModalOrder?.shippingAddress?.pincode}
            </p>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-[#202923]">Select Courier Partner</label>
            <select
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="input-field"
              required
            >
              <option value="">Choose an agent…</option>
              {(agentsData?.agents || []).map((ag) => (
                <option key={ag._id} value={ag._id}>
                  {ag.name} ({ag.hubCity} · {ag.vehicleType} · {ag.activeDeliveries} active)
                  {ag.isAvailable ? '' : ' [Offline]'}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={assigning || !selectedAgentId} className="btn-primary w-full">
            {assigning ? 'Dispatching…' : 'Dispatch to Agent'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
