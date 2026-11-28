import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IconDownload, IconXCircle, IconCheck, IconTruck, IconRefreshCw, IconExternalLink } from '../../components/ui/icons.jsx';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch.js';
import api from '../../api/axios.js';
import Breadcrumbs from '../../components/ui/Breadcrumbs.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';
import {
  formatPrice,
  formatDate,
  formatDateTime,
  ORDER_STATUS_STEPS,
  STATUS_COLORS,
  SHIPMENT_STATUS_COLORS,
  formatShipmentStatus,
  imgUrl,
} from '../../utils/format.js';

/** Full order view: status timeline, items, address, totals, invoice, cancel & return request. */
export default function OrderDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, loading, refetch } = useFetch(`/orders/${id}`);
  const order = data?.order;

  const [returnModal, setReturnModal] = useState(false);
  const [returnReason, setReturnReason] = useState('defective');
  const [returnDesc, setReturnDesc] = useState('');
  const [returnFiles, setReturnFiles] = useState([]);
  const [submittingReturn, setSubmittingReturn] = useState(false);

  if (loading) return <div className="mx-auto max-w-4xl px-4 py-8"><TableSkeleton rows={5} /></div>;
  if (!order) {
    return (
      <div className="py-24 text-center">
        <h1 className="text-xl font-bold">Order not found</h1>
        <Link to="/dashboard/orders" className="btn-primary mt-4 inline-flex">Back to orders</Link>
      </div>
    );
  }

  const isCancelled = ['cancelled', 'refunded'].includes(order.status);
  const currentStep = ORDER_STATUS_STEPS.indexOf(order.status === 'shipped' ? 'dispatched' : order.status);
  const canCancel = ['pending', 'confirmed', 'processing'].includes(order.status);

  const cancelOrder = async () => {
    if (!window.confirm('Cancel this order? Any payment will be refunded.')) return;
    try {
      await api.put(`/orders/${id}/cancel`);
      toast.success('Order cancelled');
      refetch();
    } catch (e) { toast.error(e.message); }
  };

  const downloadInvoice = async () => {
    try {
      const res = await api.get(`/orders/${id}/invoice`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoice-${order.orderNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch { toast.error('Could not download the invoice'); }
  };

  const submitReturn = async (e) => {
    e.preventDefault();
    if (!returnDesc.trim()) {
      toast.error('Please describe the issue for your return');
      return;
    }
    setSubmittingReturn(true);
    try {
      const fd = new FormData();
      fd.append('orderId', order._id);
      fd.append('reason', returnReason);
      fd.append('description', returnDesc.trim());
      returnFiles.forEach((f) => fd.append('images', f));
      await api.post('/returns', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast.success('Return request submitted!');
      setReturnModal(false);
      navigate('/dashboard/returns');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingReturn(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'My Orders', to: '/dashboard/orders' }, { label: order.orderNumber }]} />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-mono text-xl font-bold">{order.orderNumber}</h1>
          <p className="text-sm text-[#65716A]">Placed {formatDateTime(order.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/track-order/${id}`} className="btn-primary !py-2 text-sm"><IconTruck size={16} /> Live Tracking</Link>
          <button onClick={downloadInvoice} className="btn-outline !py-2 text-sm"><IconDownload size={16} /> Invoice</button>
          {order.status === 'delivered' && (
            <button onClick={() => setReturnModal(true)} className="btn-outline !py-2 text-sm text-[#075E4B]">
              <IconRefreshCw size={16} /> Request Return
            </button>
          )}
          {canCancel && <button onClick={cancelOrder} className="btn-outline !py-2 text-sm text-[#B42318]"><IconXCircle size={16} /> Cancel order</button>}
        </div>
      </div>

      {/* Status timeline */}
      <div className="card-surface mb-6 p-6">
        {isCancelled ? (
          <p className={`chip capitalize ${STATUS_COLORS[order.status]}`}>{order.status}</p>
        ) : (
          <div className="flex items-center">
            {ORDER_STATUS_STEPS.map((step, i) => {
              const done = i <= currentStep;
              return (
                <div key={step} className="flex flex-1 items-center last:flex-none">
                  <div className="flex flex-col items-center">
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-all ${done ? 'bg-[#087F65] text-white shadow-sm' : 'bg-[#E4EAE6] text-[#89938D]'}`}>
                      {done ? <IconCheck size={16} strokeWidth={2.2} /> : i + 1}
                    </span>
                    <span className={`mt-1.5 hidden text-[10px] capitalize sm:block ${done ? 'text-[#075E4B] font-semibold' : 'text-[#89938D]'}`}>{step.replace(/-/g, ' ')}</span>
                  </div>
                  {i < ORDER_STATUS_STEPS.length - 1 && <div className={`mx-1 h-0.5 flex-1 rounded ${i < currentStep ? 'bg-[#087F65]' : 'bg-[#E4EAE6]'}`} />}
                </div>
              );
            })}
          </div>
        )}
        {/* History log */}
        <div className="mt-5 space-y-2 border-t border-[#E4EAE6] pt-4">
          {[...(order.statusHistory || [])].reverse().map((h, i) => (
            <div key={i} className="flex items-center justify-between text-xs">
              <span className="capitalize text-[#202923]">{h.note || h.status.replace(/-/g, ' ')}</span>
              <span className="text-[#65716A]">{formatDateTime(h.at)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Shiprocket Shipment Summary */}
      {order.shipment?.shipmentId && (
        <div className="card-surface mb-6 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-[#202923]">Shipment Tracking</span>
              <span className={`chip !px-2.5 !py-0.5 text-[11px] ${SHIPMENT_STATUS_COLORS[order.shipment.shipmentStatus] || ''}`}>
                {formatShipmentStatus(order.shipment.shipmentStatus)}
              </span>
            </div>
            <p className="text-[#65716A]">
              {order.shipment.courierName && <>Courier: <strong className="text-[#202923]">{order.shipment.courierName}</strong> · </>}
              {order.shipment.awbCode && <>AWB: <strong className="font-mono text-[#087F65]">{order.shipment.awbCode}</strong> · </>}
              {order.shipment.estimatedDeliveryDate && <>Est. Delivery: <strong>{formatDate(order.shipment.estimatedDeliveryDate)}</strong></>}
            </p>
          </div>
          <div className="flex gap-2">
            <Link to={`/track-order/${order._id}`} className="btn-primary !py-1.5 !px-3 text-xs">
              <IconTruck size={14} /> Track Progress
            </Link>
            {order.shipment.trackingUrl && (
              <a
                href={order.shipment.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline !py-1.5 !px-3 text-xs"
              >
                Carrier Link <IconExternalLink size={13} />
              </a>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        {/* Items */}
        <div className="card-surface p-6 md:col-span-2">
          <h2 className="mb-4 font-bold">Items</h2>
          <ul className="space-y-4">
            {order.items.map((item, i) => (
              <li key={i} className="flex items-center gap-4">
                <img src={imgUrl(item.image)} alt={item.name} className="h-16 w-16 rounded-xl object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{item.name}</p>
                  {(item.variant?.color || item.variant?.size) && (
                    <p className="text-xs text-slate-400">{[item.variant.color, item.variant.size].filter(Boolean).join(' · ')}</p>
                  )}
                  <p className="text-xs text-slate-400">Qty {item.quantity}</p>
                </div>
                <span className="font-semibold">{formatPrice(item.price * item.quantity)}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Address + totals */}
        <div className="space-y-6">
          <div className="card-surface p-6">
            <h2 className="mb-2 font-bold">Delivery address</h2>
            <p className="text-sm font-semibold">{order.shippingAddress?.fullName}</p>
            <p className="text-sm text-[#65716A]">{order.shippingAddress?.line1}{order.shippingAddress?.line2 && `, ${order.shippingAddress.line2}`}</p>
            <p className="text-sm text-[#65716A]">{order.shippingAddress?.city}, {order.shippingAddress?.state} — {order.shippingAddress?.pincode}</p>
            <p className="mt-1 text-sm text-[#65716A]">📞 {order.shippingAddress?.phone}</p>
          </div>
          <div className="card-surface p-6">
            <h2 className="mb-3 font-bold">Payment</h2>
            <p className="text-sm uppercase text-[#65716A]">{order.paymentMethod} · <span className="capitalize">{order.paymentStatus}</span></p>
            <dl className="mt-3 space-y-2 border-t border-[#E4EAE6] pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-[#65716A]">Subtotal</dt><dd>{formatPrice(order.itemsPrice)}</dd></div>
              {order.discount > 0 && <div className="flex justify-between text-[#087F65]"><dt>Discount</dt><dd>− {formatPrice(order.discount)}</dd></div>}
              <div className="flex justify-between"><dt className="text-[#65716A]">Shipping</dt><dd>{order.shippingPrice ? formatPrice(order.shippingPrice) : 'FREE'}</dd></div>
              <div className="flex justify-between"><dt className="text-[#65716A]">GST</dt><dd>{formatPrice(order.taxPrice)}</dd></div>
              <div className="flex justify-between border-t border-[#E4EAE6] pt-2 font-bold"><dt>Total</dt><dd className="text-[#087F65]">{formatPrice(order.totalPrice)}</dd></div>
            </dl>
          </div>
        </div>
      </div>

      <Modal open={returnModal} onClose={() => setReturnModal(false)} title={`Request Return — ${order.orderNumber}`} maxWidth="max-w-lg">
        <form onSubmit={submitReturn} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Reason for Return</label>
            <select value={returnReason} onChange={(e) => setReturnReason(e.target.value)} className="input-field">
              <option value="defective">Defective / Not working</option>
              <option value="damaged">Damaged on arrival</option>
              <option value="wrong_item">Wrong item delivered</option>
              <option value="not_as_described">Not as described</option>
              <option value="size_fit">Size / fit issue</option>
              <option value="changed_mind">Changed mind (₹100 return pickup fee)</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Description</label>
            <textarea
              rows="3"
              placeholder="Explain the issue or reason for returning..."
              value={returnDesc}
              onChange={(e) => setReturnDesc(e.target.value)}
              className="input-field resize-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#65716A]">Upload photos (optional, up to 4)</label>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setReturnFiles([...e.target.files].slice(0, 4))}
              className="block w-full text-xs text-[#65716A] file:mr-3 file:rounded-lg file:border-0 file:bg-[#087F65] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
            />
          </div>
          <button type="submit" disabled={submittingReturn} className="btn-primary w-full !py-3">
            {submittingReturn ? 'Submitting…' : 'Submit Return Request'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
