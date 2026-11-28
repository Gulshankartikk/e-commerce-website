import crypto from 'crypto';

/**
 * Canonical shipment lifecycle milestones shown on the customer tracking timeline.
 */
export const TRACKING_MILESTONES = [
  { key: 'order_confirmed', step: 1, label: 'Order Confirmed', description: 'Order validated and confirmed' },
  { key: 'created', step: 2, label: 'Shipment Created', description: 'Shipment registered with carrier partner' },
  { key: 'ready_for_pickup', step: 3, label: 'Ready for Pickup', description: 'AWB assigned and pickup scheduled' },
  { key: 'picked_up', step: 4, label: 'Picked Up', description: 'Parcel collected by courier partner' },
  { key: 'in_transit', step: 5, label: 'In Transit', description: 'Parcel is moving across logistics hubs' },
  { key: 'reached_destination_hub', step: 6, label: 'Reached Destination Hub', description: 'Arrived at local delivery facility' },
  { key: 'out_for_delivery', step: 7, label: 'Out for Delivery', description: 'Courier is on the way to your address' },
  { key: 'delivered', step: 8, label: 'Delivered', description: 'Package delivered successfully' },
];

export const EXCEPTION_SHIPMENT_STATUSES = [
  'pickup_failed',
  'delivery_failed',
  'delayed',
  'rto_initiated',
  'rto_delivered',
  'cancelled',
  'lost_damaged',
  'creation_failed',
];

/**
 * Forward progression rank for out-of-order webhook protection.
 * Higher rank supersedes lower rank during normal forward transit.
 */
export const SHIPMENT_STATUS_RANK = {
  not_created: 0,
  creation_failed: 0,
  pending: 1,
  created: 2,
  awb_assigned: 3,
  pickup_scheduled: 4,
  pickup_queued: 4,
  ready_for_pickup: 4,
  picked_up: 5,
  in_transit: 6,
  delayed: 6,
  reached_destination_hub: 7,
  out_for_delivery: 8,
  delivery_failed: 8,
  pickup_failed: 4,
  rto_initiated: 9,
  rto_delivered: 10,
  delivered: 11,
  cancelled: 11,
  lost_damaged: 11,
};

/**
 * Shiprocket numeric status ID mapping per Shiprocket tracking API & webhook specs.
 * Multiple couriers map to these canonical status IDs inside Shiprocket.
 */
const SHIPROCKET_STATUS_ID_MAP = {
  1: 'awb_assigned',
  2: 'pickup_scheduled',
  3: 'pickup_scheduled',
  4: 'pickup_queued',
  5: 'cancelled',
  6: 'in_transit',
  7: 'delivered',
  8: 'cancelled',
  9: 'rto_initiated',
  10: 'rto_initiated',
  11: 'rto_initiated',
  12: 'lost_damaged',
  13: 'pickup_failed',
  14: 'rto_delivered',
  15: 'pickup_failed',
  16: 'cancelled',
  17: 'out_for_delivery',
  18: 'in_transit',
  19: 'out_for_delivery',
  20: 'in_transit',
  21: 'delivery_failed',
  22: 'in_transit',
  23: 'delivered',
  24: 'rto_delivered',
  25: 'lost_damaged',
  26: 'delivered',
  27: 'pickup_failed',
  38: 'reached_destination_hub',
  39: 'delivered',
  40: 'rto_initiated',
  41: 'rto_initiated',
  42: 'picked_up',
  43: 'delayed',
  44: 'lost_damaged',
  45: 'cancelled',
  46: 'rto_delivered',
};

/**
 * Keyword rules for normalizing heterogeneous carrier status strings / scan activities.
 * Evaluated in priority order from most specific to general.
 */
const KEYWORD_RULES = [
  { pattern: /rto\s*delivered|returned\s*to\s*(origin|shipper|seller)|return\s*delivered/i, status: 'rto_delivered' },
  { pattern: /\brto\b|return\s*to\s*origin|undelivered.*return|returning/i, status: 'rto_initiated' },
  { pattern: /lost|damaged|destroyed|pilfered/i, status: 'lost_damaged' },
  { pattern: /cancel(led|ed)?/i, status: 'cancelled' },
  { pattern: /pickup\s*failed|pickup\s*exception|not\s*picked|re-?attempt\s*pickup/i, status: 'pickup_failed' },
  { pattern: /delivery\s*failed|undelivered|customer\s*unavailable|refused|attempted|ndr|consignee\s*not\s*available/i, status: 'delivery_failed' },
  { pattern: /delay(ed)?|misrouted|hold|weather|customs\s*hold/i, status: 'delayed' },
  { pattern: /\bdelivered\b|pod\s*captured|handed\s*over\s*to\s*consignee/i, status: 'delivered' },
  { pattern: /out\s*for\s*delivery|\bofd\b|with\s*delivery\s*courier/i, status: 'out_for_delivery' },
  { pattern: /(reached|arrived)\s*(at)?\s*(destination|delivery)\s*(hub|centre|center|facility|station)|destination\s*hub|received\s*at\s*destination/i, status: 'reached_destination_hub' },
  { pattern: /in\s*transit|dispatched|shipped|bagged|departed|arrived\s*at\s*hub|linehaul|manifested\s*in\s*transit/i, status: 'in_transit' },
  { pattern: /picked\s*up|pickup\s*completed|shipment\s*picked|collected\s*from\s*seller/i, status: 'picked_up' },
  { pattern: /ready\s*for\s*pickup|pickup\s*scheduled|out\s*for\s*pickup|pickup\s*queued|pickup\s*generated|manifest\s*generated/i, status: 'ready_for_pickup' },
  { pattern: /awb\s*assigned|courier\s*assigned/i, status: 'awb_assigned' },
  { pattern: /new|order\s*created|shipment\s*created|pending/i, status: 'created' },
];

/**
 * Normalize a Shiprocket status ID + raw status string + activity text into a canonical shipmentStatus.
 */
export function normalizeShiprocketStatus({ statusId, statusText = '', activity = '' } = {}) {
  const combinedText = `${statusText || ''} ${activity || ''}`.trim();

  // Check explicit exception/specific text first when statusId could be ambiguous across couriers
  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(combinedText)) {
      return rule.status;
    }
  }

  const numericId = Number(statusId);
  if (Number.isFinite(numericId) && SHIPROCKET_STATUS_ID_MAP[numericId]) {
    return SHIPROCKET_STATUS_ID_MAP[numericId];
  }

  return 'in_transit';
}

/**
 * Determine whether incoming status should replace current status without regressing
 * on out-of-order webhooks.
 */
export function shouldAdvanceShipmentStatus(currentStatus, incomingStatus) {
  if (!incomingStatus) return false;
  if (!currentStatus || currentStatus === 'not_created' || currentStatus === 'creation_failed') return true;
  if (currentStatus === incomingStatus) return false;

  // Terminal states should not be overwritten by delayed transit events
  if (['delivered', 'rto_delivered', 'cancelled', 'lost_damaged'].includes(currentStatus)) {
    return false;
  }

  // Exception states during active shipment are always recorded immediately
  if (EXCEPTION_SHIPMENT_STATUSES.includes(incomingStatus)) {
    return true;
  }

  // Allow recovery from temporary exceptions (e.g. delivery_failed -> out_for_delivery/delivered, delayed -> in_transit)
  if (['delivery_failed', 'pickup_failed', 'delayed'].includes(currentStatus)) {
    return true;
  }

  const currentRank = SHIPMENT_STATUS_RANK[currentStatus] ?? 0;
  const incomingRank = SHIPMENT_STATUS_RANK[incomingStatus] ?? 0;
  return incomingRank >= currentRank;
}

/**
 * Map a normalized shipment status to a compatible FlashShop Order.status
 * without breaking the existing order workflow or mixing payment/return/refund statuses.
 */
export function mapShipmentToOrderStatus(normalizedShipmentStatus, currentOrderStatus) {
  // Never overwrite terminal or return/refund states via forward shipment webhook
  if (['delivered', 'cancelled', 'return-requested', 'returned', 'refunded'].includes(currentOrderStatus)) {
    return null;
  }

  switch (normalizedShipmentStatus) {
    case 'created':
    case 'awb_assigned':
      return ['pending', 'confirmed'].includes(currentOrderStatus) ? 'processing' : null;
    case 'pickup_scheduled':
    case 'pickup_queued':
    case 'ready_for_pickup':
      return ['pending', 'confirmed', 'processing'].includes(currentOrderStatus) ? 'packed' : null;
    case 'picked_up':
    case 'in_transit':
    case 'reached_destination_hub':
    case 'delayed':
      return ['pending', 'confirmed', 'processing', 'packed'].includes(currentOrderStatus) ? 'dispatched' : null;
    case 'out_for_delivery':
      return 'out-for-delivery';
    case 'delivered':
      return 'delivered';
    case 'delivery_failed':
      return 'delivery-failed';
    case 'cancelled':
      return 'cancelled';
    default:
      return null;
  }
}

/**
 * Compute deterministic SHA-256 hash for a tracking event to prevent duplicate entries.
 */
export function computeTrackingEventHash({ status = '', activity = '', location = '', timestamp = '' }) {
  const normalizedTs = timestamp ? new Date(timestamp).toISOString().slice(0, 19) : '';
  const raw = `${String(status).trim().toLowerCase()}|${String(activity).trim().toLowerCase()}|${String(location).trim().toLowerCase()}|${normalizedTs}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

/**
 * Build milestone timeline state for customer UI consumption.
 */
export function buildShipmentTimelineState(order) {
  const shipmentStatus = order?.shipment?.shipmentStatus || 'not_created';
  const orderStatus = order?.status || 'pending';
  const isException = EXCEPTION_SHIPMENT_STATUSES.includes(shipmentStatus) && shipmentStatus !== 'creation_failed';

  // Map order + shipment state to highest completed milestone step (1..8)
  let completedStep = 0;
  if (orderStatus !== 'pending' || order?.paymentStatus === 'paid') completedStep = 1;
  if (['created', 'awb_assigned'].includes(shipmentStatus) || order?.shipment?.shipmentId) {
    completedStep = Math.max(completedStep, 2);
  }
  if (['pickup_scheduled', 'pickup_queued', 'ready_for_pickup'].includes(shipmentStatus) || orderStatus === 'packed') {
    completedStep = Math.max(completedStep, 3);
  }
  if (shipmentStatus === 'picked_up') {
    completedStep = Math.max(completedStep, 4);
  }
  if (['in_transit', 'delayed'].includes(shipmentStatus) || ['dispatched', 'shipped'].includes(orderStatus)) {
    completedStep = Math.max(completedStep, 5);
  }
  if (shipmentStatus === 'reached_destination_hub') {
    completedStep = Math.max(completedStep, 6);
  }
  if (shipmentStatus === 'out_for_delivery' || orderStatus === 'out-for-delivery') {
    completedStep = Math.max(completedStep, 7);
  }
  if (shipmentStatus === 'delivered' || orderStatus === 'delivered') {
    completedStep = 8;
  }

  // Also infer completed steps from historical events if shipment ended in exception
  const history = order?.shipment?.trackingHistory || [];
  const stepTimestamps = {};
  const stepLocations = {};
  if (order?.createdAt) stepTimestamps[1] = order.createdAt;
  if (order?.shipment?.createdAt) stepTimestamps[2] = order.shipment.createdAt;
  if (order?.shipment?.pickupScheduledDate) stepTimestamps[3] = order.shipment.pickupScheduledDate;

  const statusToStep = {
    created: 2,
    awb_assigned: 3,
    pickup_scheduled: 3,
    pickup_queued: 3,
    ready_for_pickup: 3,
    picked_up: 4,
    in_transit: 5,
    reached_destination_hub: 6,
    out_for_delivery: 7,
    delivered: 8,
  };

  for (const ev of history) {
    const step = statusToStep[ev.normalizedStatus];
    if (step) {
      if (!stepTimestamps[step] && ev.timestamp) stepTimestamps[step] = ev.timestamp;
      if (!stepLocations[step] && ev.location) stepLocations[step] = ev.location;
      if (!isException) completedStep = Math.max(completedStep, step);
    }
  }

  const milestones = TRACKING_MILESTONES.map((m) => ({
    ...m,
    completed: m.step <= completedStep,
    current: !isException && m.step === completedStep,
    pending: m.step > completedStep,
    timestamp: stepTimestamps[m.step] || null,
    location: stepLocations[m.step] || null,
  }));

  return {
    currentStatus: shipmentStatus,
    isException,
    completedStep,
    milestones,
  };
}
