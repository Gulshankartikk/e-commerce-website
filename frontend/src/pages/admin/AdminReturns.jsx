import { useState } from 'react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch.js';
import api from '../../api/axios.js';
import Modal from '../../components/ui/Modal.jsx';
import Pagination from '../../components/ui/Pagination.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import { formatPrice, formatDateTime, imgUrl, SHIPMENT_STATUS_COLORS, formatShipmentStatus } from '../../utils/format.js';

/** Admin Return & Refund Management dashboard (/admin/returns). */
export default function AdminReturns() {
  const [tab, setTab] = useState('returns');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');

  const { data, loading, refetch } = useFetch(
    `/returns?page=${page}${statusFilter ? `&status=${statusFilter}` : ''}`,
    [page, statusFilter]
  );
  const { data: refundsData, refetch: refetchRefunds } = useFetch('/returns/refunds/all');
  const { data: agentsData } = useFetch('/delivery/admin/agents');

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [pickupTarget, setPickupTarget] = useState(null);
  const [pickupAgentId, setPickupAgentId] = useState('');
  const [busy, setBusy] = useState(false);

  const handleReview = async (retId, decision, reason = '') => {
    setBusy(true);
    try {
      await api.put(`/returns/${retId}/review`, { decision, rejectionReason: reason });
      toast.success(`Return ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'under review'}`);
      setRejectTarget(null);
      setRejectionReason('');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignPickup = async (e) => {
    e.preventDefault();
    if (!pickupTarget || !pickupAgentId) return;
    setBusy(true);
    try {
      await api.put(`/returns/${pickupTarget._id}/assign-pickup`, { agentId: pickupAgentId });
      toast.success('Return pickup agent assigned');
      setPickupTarget(null);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkReceived = async (retId) => {
    setBusy(true);
    try {
      await api.put(`/returns/${retId}/received`, { restock: true });
      toast.success('Product marked received & restocked');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReverseShipment = async (retId) => {
    setBusy(true);
    try {
      const { data: resData } = await api.post(`/shiprocket/returns/${retId}/reverse-shipment`, {});
      toast.success(`Reverse pickup created (${resData.returnRequest?.reverseShipment?.awbCode || resData.returnRequest?.reverseShipment?.shipmentId})`);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshReverseTracking = async (retId) => {
    setBusy(true);
    try {
      await api.post(`/shiprocket/returns/${retId}/refresh-tracking`);
      toast.success('Reverse shipment tracking updated');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async (ret) => {
    if (!window.confirm(`Initiate refund of ${formatPrice(ret.refundAmount)} for ${ret.requestNumber}?`)) return;
    setBusy(true);
    try {
      const { data: resData } = await api.post(`/returns/${ret._id}/refund`, {});
      toast.success(`Refund ${resData.refund?.status}: ${resData.refund?.refundNumber}`);
      refetch();
      refetchRefunds();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-[#202923]">Returns & Refunds</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setTab('returns')}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${tab === 'returns' ? 'bg-[#087F65] text-white' : 'bg-white border border-[#E4EAE6] text-[#65716A]'}`}
          >
            Return Requests ({data?.total ?? 0})
          </button>
          <button
            onClick={() => setTab('refunds')}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${tab === 'refunds' ? 'bg-[#087F65] text-white' : 'bg-white border border-[#E4EAE6] text-[#65716A]'}`}
          >
            Refund Ledger ({refundsData?.refunds?.length ?? 0})
          </button>
        </div>
      </div>

      {tab === 'returns' ? (
        <>
          <div className="flex justify-end">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="input-field w-auto !py-2 text-xs"
            >
              <option value="">All return statuses</option>
              {['return-requested', 'under-review', 'approved', 'pickup-scheduled', 'product-received', 'completed', 'rejected', 'cancelled'].map((s) => (
                <option key={s} value={s} className="capitalize">
                  {s.replace(/-/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <TableSkeleton rows={5} />
          ) : (
            <div className="space-y-4">
              {(data?.returns || []).map((r) => (
                <div key={r._id} className="card-surface p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4EAE6] pb-3">
                    <div>
                      <span className="font-mono text-sm font-bold text-[#075E4B]">{r.requestNumber}</span>
                      <span className="ml-2 text-xs text-[#65716A]">
                        Order {r.order?.orderNumber} · {r.user?.name} ({r.user?.email})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="chip bg-[#EAF4EF] text-[#075E4B]">{r.refundStatus}</span>
                      <span className="font-bold text-[#087F65]">{formatPrice(r.refundAmount)}</span>
                    </div>
                  </div>

                  <div className="text-xs text-[#202923] space-y-1">
                    <p className="font-semibold capitalize">Reason: {r.reason.replace(/_/g, ' ')}</p>
                    <p className="text-[#65716A]">{r.description}</p>
                    {r.rejectionReason && <p className="text-[#B42318]">Rejection: {r.rejectionReason}</p>}
                    {r.pickupAgent && <p className="text-[#075E4B]">Pickup Agent: {r.pickupAgent.name}</p>}
                    {r.reverseShipment?.shipmentId && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-[#F1F7F4] border border-[#E4EAE6] p-2">
                        <span className="font-semibold text-[#075E4B]">Shiprocket Reverse Pickup:</span>
                        <span className="font-mono">{r.reverseShipment.awbCode || r.reverseShipment.shipmentId}</span>
                        {r.reverseShipment.courierName && <span>({r.reverseShipment.courierName})</span>}
                        <span className={`chip !px-2 !py-0.5 text-[10px] ${SHIPMENT_STATUS_COLORS[r.reverseShipment.shipmentStatus] || ''}`}>
                          {formatShipmentStatus(r.reverseShipment.shipmentStatus)}
                        </span>
                      </div>
                    )}
                  </div>

                  {r.images?.length > 0 && (
                    <div className="flex gap-2">
                      {r.images.map((img, idx) => (
                        <img key={idx} src={imgUrl(img.url)} alt="Return" className="h-14 w-14 rounded-lg object-cover border border-[#E4EAE6]" />
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E4EAE6]">
                    {['return-requested', 'under-review'].includes(r.status) && (
                      <>
                        <button onClick={() => handleReview(r._id, 'approve')} disabled={busy} className="btn-primary !py-1.5 !px-3 text-xs">
                          Approve Return
                        </button>
                        <button onClick={() => setRejectTarget(r)} disabled={busy} className="btn-outline !py-1.5 !px-3 text-xs text-[#B42318]">
                          Reject
                        </button>
                      </>
                    )}
                    {['approved', 'pickup-scheduled'].includes(r.status) && (
                      <>
                        {!r.reverseShipment?.shipmentId ? (
                          <button onClick={() => handleCreateReverseShipment(r._id)} disabled={busy} className="btn-outline !py-1.5 !px-3 text-xs text-[#087F65]">
                            Create Shiprocket Reverse Pickup
                          </button>
                        ) : (
                          <button onClick={() => handleRefreshReverseTracking(r._id)} disabled={busy} className="btn-outline !py-1.5 !px-3 text-xs">
                            Refresh Reverse Tracking
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setPickupTarget(r);
                            setPickupAgentId(agentsData?.agents?.[0]?._id || '');
                          }}
                          className="btn-outline !py-1.5 !px-3 text-xs"
                        >
                          {r.pickupAgent ? 'Reassign Pickup' : 'Assign Pickup Agent'}
                        </button>
                        <button onClick={() => handleMarkReceived(r._id)} disabled={busy} className="btn-primary !py-1.5 !px-3 text-xs">
                          Mark Received & Restock
                        </button>
                      </>
                    )}
                    {['approved', 'pickup-scheduled', 'product-received'].includes(r.status) && r.refundStatus !== 'Refunded' && (
                      <button onClick={() => handleRefund(r)} disabled={busy} className="btn-accent !py-1.5 !px-3 text-xs">
                        Initiate Refund ({formatPrice(r.refundAmount)})
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {!data?.returns?.length && (
                <div className="card-surface p-10 text-center text-sm text-[#65716A]">No return requests found.</div>
              )}
            </div>
          )}
          <Pagination page={page} pages={data?.pages} onChange={setPage} />
        </>
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead>
              <tr className="border-b border-[#E4EAE6] text-left text-xs uppercase text-[#65716A]">
                <th className="p-4">Refund #</th>
                <th className="p-4">Order</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Method</th>
                <th className="p-4">Amount</th>
                <th className="p-4">Status</th>
                <th className="p-4">Date</th>
              </tr>
            </thead>
            <tbody>
              {(refundsData?.refunds || []).map((rf) => (
                <tr key={rf._id} className="border-b border-[#E4EAE6]/60">
                  <td className="p-4 font-mono text-xs font-bold text-[#075E4B]">{rf.refundNumber}</td>
                  <td className="p-4 font-mono text-xs">{rf.order?.orderNumber}</td>
                  <td className="p-4 text-xs">{rf.user?.name}</td>
                  <td className="p-4 text-xs uppercase">{rf.method}</td>
                  <td className="p-4 font-bold text-[#087F65]">{formatPrice(rf.amount)}</td>
                  <td className="p-4"><span className="chip bg-[#EAF4EF] text-[#075E4B]">{rf.status}</span></td>
                  <td className="p-4 text-xs text-[#65716A]">{formatDateTime(rf.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Reject modal */}
      <Modal open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject Return Request" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rejectionReason.trim()) {
              toast.error('Please enter a rejection reason');
              return;
            }
            handleReview(rejectTarget._id, 'reject', rejectionReason);
          }}
          className="space-y-4"
        >
          <textarea
            rows="3"
            placeholder="Reason for rejecting this return request"
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            className="input-field resize-none"
          />
          <button type="submit" disabled={busy} className="btn-primary w-full !bg-[#B42318]">
            Confirm Reject
          </button>
        </form>
      </Modal>

      {/* Assign pickup agent modal */}
      <Modal open={Boolean(pickupTarget)} onClose={() => setPickupTarget(null)} title="Assign Return Pickup Agent" maxWidth="max-w-md">
        <form onSubmit={handleAssignPickup} className="space-y-4">
          <select value={pickupAgentId} onChange={(e) => setPickupAgentId(e.target.value)} className="input-field" required>
            <option value="">Choose courier partner…</option>
            {(agentsData?.agents || []).map((ag) => (
              <option key={ag._id} value={ag._id}>
                {ag.name} ({ag.hubCity} · {ag.vehicleType})
              </option>
            ))}
          </select>
          <button type="submit" disabled={busy || !pickupAgentId} className="btn-primary w-full">
            Schedule Pickup
          </button>
        </form>
      </Modal>
    </div>
  );
}
