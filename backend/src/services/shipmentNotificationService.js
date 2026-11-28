import Notification from '../models/Notification.js';
import { sendEmail, emailTemplate } from '../utils/sendEmail.js';

const getFrontendBaseUrl = () =>
  (process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');

const MILESTONE_MESSAGES = {
  created: {
    title: 'Shipment created 📦',
    subject: (num) => `Shipment Created — ${num}`,
    body: (order) =>
      `A shipment has been created for your order <strong>${order.orderNumber}</strong>${
        order.shipment?.courierName ? ` with <strong>${order.shipment.courierName}</strong>` : ''
      }.`,
    email: true,
  },
  ready_for_pickup: {
    title: 'Ready for pickup 📋',
    subject: (num) => `Order Ready for Pickup — ${num}`,
    body: (order) =>
      `Your order <strong>${order.orderNumber}</strong> is packed and scheduled for courier pickup${
        order.shipment?.awbCode ? ` (AWB: <code>${order.shipment.awbCode}</code>)` : ''
      }.`,
    email: false,
  },
  picked_up: {
    title: 'Order picked up 🚚',
    subject: (num) => `Order Picked Up — ${num}`,
    body: (order) =>
      `Your order <strong>${order.orderNumber}</strong> has been picked up by ${
        order.shipment?.courierName || 'our courier partner'
      }${order.shipment?.awbCode ? ` (AWB: <code>${order.shipment.awbCode}</code>)` : ''}.`,
    email: true,
  },
  in_transit: {
    title: 'Order in transit 🛣️',
    subject: (num) => `Order In Transit — ${num}`,
    body: (order) =>
      `Your order <strong>${order.orderNumber}</strong> is in transit and heading toward your city.`,
    email: true,
  },
  reached_destination_hub: {
    title: 'Arrived at local hub 📍',
    subject: (num) => `Arrived at Destination Hub — ${num}`,
    body: (order) =>
      `Your order <strong>${order.orderNumber}</strong> has reached the local delivery hub near you.`,
    email: false,
  },
  out_for_delivery: {
    title: 'Out for delivery 🛵',
    subject: (num) => `Out for Delivery — ${num}`,
    body: (order) =>
      `Great news! Your order <strong>${order.orderNumber}</strong> is out for delivery today via ${
        order.shipment?.courierName || 'courier'
      }.`,
    email: true,
  },
  delivered: {
    title: 'Order delivered ✅',
    subject: (num) => `Order Delivered — ${num}`,
    body: (order) =>
      `Your order <strong>${order.orderNumber}</strong> has been delivered. Thank you for shopping with FlashShop!`,
    email: true,
  },
  delivery_failed: {
    title: 'Delivery attempt failed ⚠️',
    subject: (num) => `Delivery Attempt Failed — ${num}`,
    body: (order) =>
      `A delivery attempt for order <strong>${order.orderNumber}</strong> was unsuccessful. Please check tracking details for the next attempt.`,
    email: true,
  },
  cancelled: {
    title: 'Shipment cancelled ❌',
    subject: (num) => `Shipment Cancelled — ${num}`,
    body: (order) =>
      `The shipment for order <strong>${order.orderNumber}</strong> has been cancelled.`,
    email: true,
  },
  rto_initiated: {
    title: 'Return to origin initiated ↩️',
    subject: (num) => `Return to Origin Initiated — ${num}`,
    body: (order) =>
      `Shipment for order <strong>${order.orderNumber}</strong> could not be delivered and is returning to origin.`,
    email: true,
  },
};

/**
 * Send deduplicated in-app + email notification for a shipment milestone.
 * Avoids sending duplicate notifications for repeated webhook events.
 */
export async function notifyShipmentMilestone(order, milestoneKey, customerEmail, customerName = 'Customer') {
  const spec = MILESTONE_MESSAGES[milestoneKey];
  if (!spec || !order) return false;

  if (!order.shipment) order.shipment = {};
  const sentList = order.shipment.notificationsSent || [];
  if (sentList.includes(milestoneKey)) {
    return false;
  }

  order.shipment.notificationsSent = [...sentList, milestoneKey];

  const userId = order.user?._id || order.user;
  const trackUrl = `${getFrontendBaseUrl()}/track-order/${order._id}`;
  const plainSummary = spec.body(order).replace(/<[^>]+>/g, '');

  if (userId) {
    await Notification.create({
      user: userId,
      title: `${spec.title} (${order.orderNumber})`,
      message: plainSummary,
      type: 'order',
      link: `/track-order/${order._id}`,
    }).catch((err) => console.warn('Shipment notification creation failed:', err.message));
  }

  if (spec.email && customerEmail) {
    await sendEmail({
      to: customerEmail,
      subject: spec.subject(order.orderNumber),
      html: emailTemplate(
        spec.title,
        `Hi ${customerName},<br/><br/>${spec.body(order)}${
          order.shipment?.estimatedDeliveryDate
            ? `<br/><br/>Estimated Delivery: <strong>${new Date(order.shipment.estimatedDeliveryDate).toLocaleDateString('en-IN')}</strong>`
            : ''
        }`,
        'Track Live Order',
        trackUrl
      ),
    }).catch((err) => console.warn('Shipment email failed:', err.message));
  }

  return true;
}
