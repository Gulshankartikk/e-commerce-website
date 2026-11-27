import { useState } from 'react';
import useFetch from '../../hooks/useFetch.js';
import Pagination from '../../components/ui/Pagination.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import { formatPrice, formatDateTime, STATUS_COLORS } from '../../utils/format.js';

const FILTERS = [
  { key: '', label: 'All' },
  { key: 'assignment-pending', label: 'Pending' },
  { key: 'assignment-accepted,out-for-delivery', label: 'Active' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'assignment-rejected', label: 'Rejected' },
  { key: 'delivery-failed', label: 'Failed' },
  { key: 'cancelled', label: 'Cancelled' },
];

/** Delivery Agent assignments & delivery history log. */
export default function DeliveryAssignments({ mode = 'all' }) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');

  const query =
    mode === 'history'
      ? `/delivery/assignments?bucket=history&page=${page}`
      : `/delivery/assignments?page=${page}${statusFilter ? `&status=${statusFilter}` : ''}`;

  const { data, loading } = useFetch(query, [mode, page, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-[#202923]">
          {mode === 'history' ? 'Delivery History' : 'All Assignments'}{' '}
          {data && <span className="text-sm font-normal text-[#65716A]">({data.total})</span>}
        </h1>
        {mode !== 'history' && (
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.label}
                onClick={() => {
                  setStatusFilter(f.key);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  statusFilter === f.key
                    ? 'bg-[#087F65] text-white'
                    : 'border border-[#E4EAE6] bg-white text-[#65716A] hover:border-[#087F65]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-[#E4EAE6] text-left text-xs uppercase text-[#65716A]">
                <th className="p-4">Order</th>
                <th className="p-4">Customer & Destination</th>
                <th className="p-4">Payment</th>
                <th className="p-4">Assignment</th>
                <th className="p-4">OTP</th>
                <th className="p-4">Assigned</th>
              </tr>
            </thead>
            <tbody>
              {(data?.assignments || []).map((a) => (
                <tr key={a._id} className="border-b border-[#E4EAE6]/60 hover:bg-[#F1F7F4]/50">
                  <td className="p-4 font-mono text-xs font-bold text-[#075E4B]">
                    {a.order?.orderNumber || '—'}
                  </td>
                  <td className="p-4">
                    <p className="font-semibold text-[#202923]">{a.order?.shippingAddress?.fullName}</p>
                    <p className="text-xs text-[#65716A]">
                      {a.order?.shippingAddress?.city} — {a.order?.shippingAddress?.pincode} · {a.order?.shippingAddress?.phone}
                    </p>
                    {a.rejectionReason && <p className="mt-1 text-xs text-[#B42318]">Rejected: {a.rejectionReason}</p>}
                    {a.failureReason && <p className="mt-1 text-xs text-[#B42318]">Failed: {a.failureReason}</p>}
                  </td>
                  <td className="p-4">
                    <span className="font-semibold text-[#202923]">{formatPrice(a.order?.totalPrice)}</span>
                    <p className="text-xs uppercase text-[#65716A]">
                      {a.order?.paymentMethod} · {a.order?.paymentStatus}
                    </p>
                  </td>
                  <td className="p-4">
                    <span className={`chip capitalize ${STATUS_COLORS[a.status]}`}>{a.status.replace(/-/g, ' ')}</span>
                  </td>
                  <td className="p-4 text-xs">
                    {a.otpVerified ? (
                      <span className="font-bold text-[#168764]">✓ Verified</span>
                    ) : (
                      <span className="text-[#89938D]">Pending</span>
                    )}
                  </td>
                  <td className="p-4 text-xs text-[#65716A]">{formatDateTime(a.assignedAt)}</td>
                </tr>
              ))}
              {!data?.assignments?.length && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-[#65716A]">
                    No assignments found for this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={data?.pages} onChange={setPage} />
    </div>
  );
}
