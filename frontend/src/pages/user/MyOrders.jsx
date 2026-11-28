import { useState } from 'react';
import { Link } from 'react-router-dom';
import { IconPackage, IconTruck } from '../../components/ui/icons.jsx';
import useFetch from '../../hooks/useFetch.js';
import Pagination from '../../components/ui/Pagination.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import {
  formatPrice,
  formatDate,
  STATUS_COLORS,
  SHIPMENT_STATUS_COLORS,
  formatShipmentStatus,
  imgUrl,
} from '../../utils/format.js';

/** Order history list with pagination and direct Track Order action. */
export default function MyOrders() {
  const [page, setPage] = useState(1);
  const { data, loading } = useFetch(`/orders/my?page=${page}`, [page]);

  if (loading) return <TableSkeleton rows={4} />;
  if (!data?.orders?.length) {
    return <EmptyState icon={IconPackage} title="No orders yet" message="When you place an order, it will show up here with live tracking." />;
  }

  return (
    <div className="space-y-4">
      {data.orders.map((order) => (
        <div key={order._id} className="card-surface p-5 transition-all hover:border-[#087F65] hover:shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Link to={`/dashboard/orders/${order._id}`} className="font-mono text-sm font-semibold text-[#202923] hover:text-[#087F65] hover:underline">
                {order.orderNumber}
              </Link>
              <p className="text-xs text-[#65716A]">
                {formatDate(order.createdAt)} · {order.items.length} item{order.items.length > 1 ? 's' : ''}
                {order.shipment?.awbCode && (
                  <span className="ml-2 font-mono text-[#087F65]">· AWB {order.shipment.awbCode}</span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`chip capitalize ${STATUS_COLORS[order.status]}`}>{order.status.replace(/-/g, ' ')}</span>
              {order.shipment?.shipmentStatus && order.shipment.shipmentStatus !== 'not_created' && (
                <span className={`chip !px-2.5 !py-0.5 text-[11px] ${SHIPMENT_STATUS_COLORS[order.shipment.shipmentStatus] || ''}`}>
                  {formatShipmentStatus(order.shipment.shipmentStatus)}
                </span>
              )}
              <span className="font-bold text-[#087F65]">{formatPrice(order.totalPrice)}</span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              {order.items.slice(0, 4).map((item, i) => (
                <img key={i} src={imgUrl(item.image)} alt={item.name} className="h-14 w-14 rounded-lg object-cover bg-[#F1F7F4] p-1 border border-[#E4EAE6]" loading="lazy" />
              ))}
              {order.items.length > 4 && (
                <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#F1F7F4] text-xs font-semibold text-[#65716A] border border-[#E4EAE6]">+{order.items.length - 4}</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Link to={`/track-order/${order._id}`} className="btn-primary !py-1.5 !px-3 text-xs">
                <IconTruck size={14} /> Track Order
              </Link>
              <Link to={`/dashboard/orders/${order._id}`} className="btn-outline !py-1.5 !px-3 text-xs">
                View Details
              </Link>
            </div>
          </div>
        </div>
      ))}
      <Pagination page={page} pages={data.pages} onChange={setPage} />
    </div>
  );
}
