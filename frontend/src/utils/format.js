/** Currency + misc formatting helpers (INR locale). */
export const formatPrice = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export const formatDate = (d) =>
  new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export const formatDateTime = (d) =>
  new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Resolve image URLs — local /images or /uploads paths pass through the Vite proxy in dev. */
export const imgUrl = (url) => {
  if (!url) return '/images/products/nova-airbeat-pro.jpg';
  if (url.startsWith('http') || url.startsWith('/')) return url;
  return `/uploads/${url}`;
};

export const ORDER_STATUS_STEPS = ['confirmed', 'processing', 'packed', 'dispatched', 'out-for-delivery', 'delivered'];

export const STATUS_COLORS = {
  pending: 'bg-[#F1F7F4] text-[#65716A] border border-[#E4EAE6]',
  confirmed: 'bg-[#EAF4EF] text-[#075E4B] border border-[#DDEBE3]',
  processing: 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  packed: 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  dispatched: 'bg-[#EAF4EF] text-[#168764] border border-[#DDEBE3]',
  shipped: 'bg-[#EAF4EF] text-[#168764] border border-[#DDEBE3]',
  'out-for-delivery': 'bg-[#EAF4EF] text-[#075E4B] border border-[#087F65]/40 font-semibold',
  delivered: 'bg-[#EAF4EF] text-[#168764] border border-[#DDEBE3] font-semibold',
  'delivery-failed': 'bg-red-50 text-[#B42318] border border-red-200',
  'delivery-rescheduled': 'bg-amber-50 text-amber-800 border border-amber-200',
  cancelled: 'bg-red-50 text-[#B42318] border border-red-200',
  'return-requested': 'bg-amber-50 text-amber-800 border border-amber-200',
  returned: 'bg-stone-100 text-[#65716A] border border-[#E4EAE6]',
  refunded: 'bg-stone-100 text-[#65716A] border border-[#E4EAE6]',
  'assignment-pending': 'bg-amber-50 text-amber-800 border border-amber-200',
  'assignment-accepted': 'bg-[#EAF4EF] text-[#075E4B] border border-[#DDEBE3]',
  'assignment-rejected': 'bg-red-50 text-[#B42318] border border-red-200',
  unassigned: 'bg-[#F1F7F4] text-[#65716A] border border-[#E4EAE6]',
};

export const SHIPMENT_STATUS_COLORS = {
  not_created: 'bg-stone-100 text-[#65716A] border border-[#E4EAE6]',
  pending: 'bg-amber-50 text-amber-800 border border-amber-200',
  created: 'bg-[#EAF4EF] text-[#075E4B] border border-[#DDEBE3]',
  awb_assigned: 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  pickup_scheduled: 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  pickup_queued: 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  ready_for_pickup: 'bg-[#EAF4EF] text-[#087F65] border border-[#DDEBE3]',
  picked_up: 'bg-teal-50 text-teal-800 border border-teal-200',
  in_transit: 'bg-sky-50 text-sky-800 border border-sky-200',
  reached_destination_hub: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
  out_for_delivery: 'bg-[#EAF4EF] text-[#075E4B] border border-[#087F65]/40 font-semibold',
  delivered: 'bg-[#EAF4EF] text-[#168764] border border-[#DDEBE3] font-semibold',
  pickup_failed: 'bg-red-50 text-[#B42318] border border-red-200',
  delivery_failed: 'bg-red-50 text-[#B42318] border border-red-200',
  delayed: 'bg-amber-50 text-amber-800 border border-amber-200',
  rto_initiated: 'bg-orange-50 text-orange-800 border border-orange-200',
  rto_delivered: 'bg-stone-100 text-[#65716A] border border-[#E4EAE6]',
  cancelled: 'bg-red-50 text-[#B42318] border border-red-200',
  lost_damaged: 'bg-red-50 text-[#B42318] border border-red-200',
  creation_failed: 'bg-red-50 text-[#B42318] border border-red-200',
};

export const formatShipmentStatus = (status = 'not_created') =>
  String(status || 'not_created')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
