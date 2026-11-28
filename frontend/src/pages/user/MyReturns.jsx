import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { IconRefreshCw, IconXCircle, IconDollarSign } from '../../components/ui/icons.jsx';
import useFetch from '../../hooks/useFetch.js';
import api from '../../api/axios.js';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import { formatPrice, formatDateTime, imgUrl, SHIPMENT_STATUS_COLORS, formatShipmentStatus } from '../../utils/format.js';

const REFUND_BADGE = {
  'Refund Requested': 'bg-amber-50 text-amber-800 border border-amber-200',
  'Under Review': 'bg-amber-50 text-amber-800 border border-amber-200',
  Approved: 'bg-[#EAF4EF] text-[#075E4B] border border-[#DDEBE3]',
  Rejected: 'bg-red-50 text-[#B42318] border border-red-200',
  'Pickup Scheduled': 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  'Product Received': 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  'Refund Processing': 'bg-[#EAF4EF] text-[#075E4B] border border-[#DDEBE3]',
  Refunded: 'bg-[#EAF4EF] text-[#168764] border border-[#DDEBE3] font-bold',
  'Refund Failed': 'bg-red-50 text-[#B42318] border border-red-200',
};

/** Customer Returns & Refunds tracker (/dashboard/returns). */
export default function MyReturns() {
  const { data, loading, refetch } = useFetch('/returns/my');
  const { data: refundData } = useFetch('/returns/refunds/my');

  const cancelReturn = async (id) => {
    if (!window.confirm('Cancel this return request?')) return;
    try {
      await api.put(`/returns/${id}/cancel`);
      toast.success('Return request cancelled');
      refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (loading) return <TableSkeleton rows={4} />;

  const returns = data?.returns || [];
  const refunds = refundData?.refunds || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[#202923]">Returns & Refunds ({returns.length})</h2>
        <Link to="/dashboard/orders" className="text-xs font-semibold text-[#087F65] hover:underline">
          Select an order to return →
        </Link>
      </div>

      {returns.length === 0 ? (
        <EmptyState
          icon={IconRefreshCw}
          title="No return requests"
          message="Delivered orders within 15 days of delivery can be returned directly from Order Details."
          ctaText="View My Orders"
          ctaLink="/dashboard/orders"
        />
      ) : (
        <div className="space-y-4">
          {returns.map((r) => (
            <div key={r._id} className="card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4EAE6] pb-3">
                <div>
                  <p className="font-mono text-sm font-bold text-[#075E4B]">{r.requestNumber}</p>
                  <p className="text-xs text-[#65716A]">
                    Order <Link to={`/dashboard/orders/${r.order?._id}`} className="font-semibold text-[#087F65] hover:underline">{r.order?.orderNumber}</Link> · Submitted {formatDateTime(r.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`chip ${REFUND_BADGE[r.refundStatus] || ''}`}>{r.refundStatus}</span>
                  {['return-requested', 'under-review'].includes(r.status) && (
                    <button onClick={() => cancelReturn(r._id)} className="btn-outline !py-1 !px-2.5 text-xs text-[#B42318]">
                      <IconXCircle size={13} /> Cancel
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-[#202923] capitalize">Reason: {r.reason.replace(/_/g, ' ')}</p>
                  <p className="text-[#65716A]">{r.description}</p>
                  {r.rejectionReason && (
                    <p className="text-[#B42318] font-semibold">Rejection reason: {r.rejectionReason}</p>
                  )}
                </div>
                <div className="space-y-1 sm:text-right">
                  <p className="font-bold text-[#087F65] text-sm">Net Refund: {formatPrice(r.refundAmount)}</p>
                  {r.deductionAmount > 0 && (
                    <p className="text-[#65716A]">Includes ₹{r.deductionAmount} voluntary return fee</p>
                  )}
                  {r.pickupAgent && (
                    <p className="text-[#075E4B] font-semibold">
                      Pickup Agent: {r.pickupAgent.name} {r.pickupScheduledAt && `(${formatDateTime(r.pickupScheduledAt)})`}
                    </p>
                  )}
                  {r.reverseShipment?.shipmentId && (
                    <div className="mt-1 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-[#F1F7F4] border border-[#E4EAE6] px-2.5 py-1">
                      <span className="font-semibold text-[#075E4B]">Reverse AWB:</span>
                      <span className="font-mono">{r.reverseShipment.awbCode || r.reverseShipment.shipmentId}</span>
                      <span className={`chip !px-2 !py-0.5 text-[10px] ${SHIPMENT_STATUS_COLORS[r.reverseShipment.shipmentStatus] || ''}`}>
                        {formatShipmentStatus(r.reverseShipment.shipmentStatus)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {r.images?.length > 0 && (
                <div className="flex gap-2">
                  {r.images.map((img, idx) => (
                    <img key={idx} src={imgUrl(img.url)} alt="Return evidence" className="h-14 w-14 rounded-lg object-cover border border-[#E4EAE6]" />
                  ))}
                </div>
              )}

              {r.timeline?.length > 0 && (
                <div className="border-t border-[#E4EAE6] pt-3 space-y-1.5 text-xs">
                  {[...r.timeline].reverse().slice(0, 4).map((t, i) => (
                    <div key={i} className="flex justify-between text-[#65716A]">
                      <span>{t.note || t.refundStatus}</span>
                      <span>{formatDateTime(t.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {refunds.length > 0 && (
        <div className="card-surface p-5">
          <h3 className="mb-3 font-bold text-sm text-[#202923] flex items-center gap-1.5">
            <IconDollarSign size={16} className="text-[#087F65]" /> Refund Transactions
          </h3>
          <div className="space-y-2 text-xs">
            {refunds.map((rf) => (
              <div key={rf._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4EAE6] bg-[#F1F7F4]/60 p-3">
                <div>
                  <span className="font-mono font-bold text-[#075E4B]">{rf.refundNumber}</span>
                  <span className="ml-2 text-[#65716A]">Order {rf.order?.orderNumber} · via {rf.method}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#087F65]">{formatPrice(rf.amount)}</span>
                  <span className={`chip ${REFUND_BADGE[rf.status] || ''}`}>{rf.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
