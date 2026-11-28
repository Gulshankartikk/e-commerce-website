import crypto from 'crypto';
import Notification from '../models/Notification.js';
import AppError from '../utils/AppError.js';
import { sendEmail, emailTemplate } from '../utils/sendEmail.js';

export const OTP_EXPIRY_MS = 60 * 60 * 1000; // 60 minutes
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const OTP_MAX_ATTEMPTS = 10;

const getOtpSecret = () => process.env.OTP_SECRET || process.env.JWT_SECRET || 'flashshop-delivery-otp-secret';

/** Generate a cryptographically random 6-digit numeric OTP. */
export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

/** Hash an OTP scoped to a specific order using HMAC-SHA256. */
export function hashDeliveryOtp(orderId, otp) {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${String(orderId)}:${String(otp).trim()}`)
    .digest('hex');
}

/** Constant-time verification of a candidate OTP against a stored HMAC hash. */
export function compareOtpHash(orderId, candidateOtp, storedHash) {
  if (!storedHash || !candidateOtp) return false;
  const candidateHash = hashDeliveryOtp(orderId, candidateOtp);
  const bufA = Buffer.from(candidateHash, 'hex');
  const bufB = Buffer.from(storedHash, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generate, store (hashed), and dispatch a delivery verification OTP to the customer.
 * Enforces resend cooldown unless `ignoreCooldown` is explicitly passed.
 */
export async function issueDeliveryOtp(order, customer, { ignoreCooldown = false } = {}) {
  const now = Date.now();
  if (!ignoreCooldown && order.deliveryOtp?.lastSentAt) {
    const elapsed = now - new Date(order.deliveryOtp.lastSentAt).getTime();
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new AppError(`Please wait ${waitSec}s before requesting a new OTP`, 429);
    }
  }

  const rawOtp = generateOtpCode();
  const codeHash = hashDeliveryOtp(order._id, rawOtp);
  const expiresAt = new Date(now + OTP_EXPIRY_MS);

  order.deliveryOtp = {
    codeHash,
    expiresAt,
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    lastSentAt: new Date(now),
    verifiedAt: null,
    verifiedBy: null,
  };
  await order.save();

  const recipientEmail = customer?.email;
  const recipientName = customer?.name || order.shippingAddress?.fullName || 'Customer';

  // In-app notification for the customer (never exposed to delivery agent)
  await Notification.create({
    user: order.user?._id || order.user,
    title: `Delivery OTP for ${order.orderNumber}`,
    message: `Share OTP ${rawOtp} with your FlashShop delivery partner only upon receiving your order. Valid for 60 minutes.`,
    type: 'order',
    link: `/track-order/${order._id}`,
  });

  if (recipientEmail) {
    sendEmail({
      to: recipientEmail,
      subject: `Your FlashShop Delivery OTP — ${order.orderNumber}`,
      html: emailTemplate(
        'Delivery Verification OTP 🔐',
        `Hi ${recipientName},<br/><br/>Your order <strong>${order.orderNumber}</strong> is out for delivery. Share this 6-digit verification code with the delivery partner when your package arrives:<br/><div style="margin:20px 0;padding:16px;background:#0F172A;border-radius:12px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#34D399">${rawOtp}</div>Expires in <strong>60 minutes</strong>. Never share this code before receiving your parcel.`
      ),
    }).catch((e) => console.warn('Delivery OTP email failed:', e.message));
  }

  return {
    expiresAt,
    cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
    sentToEmail: Boolean(recipientEmail),
  };
}

/**
 * Verify a candidate OTP for an order. Expects `order` loaded with `+deliveryOtp.codeHash`.
 * Enforces expiry and max attempt limits.
 */
export async function verifyDeliveryOtpForOrder(order, candidateOtp, agentId) {
  const otpStr = String(candidateOtp || '').trim();
  if (!/^\d{6}$/.test(otpStr)) {
    throw new AppError('Please enter a valid 6-digit OTP', 400);
  }
  const otpMeta = order.deliveryOtp;
  if (!otpMeta?.codeHash) {
    throw new AppError('No active delivery OTP found. Send an OTP to the customer first', 400);
  }
  if (otpMeta.verifiedAt) {
    return { alreadyVerified: true, verifiedAt: otpMeta.verifiedAt };
  }
  if (!otpMeta.expiresAt || new Date(otpMeta.expiresAt).getTime() < Date.now()) {
    throw new AppError('Delivery OTP has expired. Please resend a new OTP', 400);
  }
  const maxAttempts = otpMeta.maxAttempts || OTP_MAX_ATTEMPTS;
  if ((otpMeta.attempts || 0) >= maxAttempts) {
    throw new AppError('Maximum OTP verification attempts exceeded. Please resend a new OTP', 429);
  }

  const matched = compareOtpHash(order._id, otpStr, otpMeta.codeHash);
  if (!matched) {
    order.deliveryOtp.attempts = (otpMeta.attempts || 0) + 1;
    await order.save();
    const remaining = Math.max(0, maxAttempts - order.deliveryOtp.attempts);
    throw new AppError(
      remaining > 0 ? `Invalid OTP. ${remaining} attempt(s) remaining` : 'Maximum OTP attempts exceeded. Please resend a new OTP',
      400
    );
  }

  order.deliveryOtp.verifiedAt = new Date();
  order.deliveryOtp.verifiedBy = agentId;
  order.deliveryOtp.codeHash = undefined;
  return { alreadyVerified: false, verifiedAt: order.deliveryOtp.verifiedAt };
}
