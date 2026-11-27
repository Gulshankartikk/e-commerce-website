import assert from 'assert';
import {
  isValidOrderTransition,
  maskCustomerContact,
  computeEtaMinutes,
} from '../src/services/deliveryService.js';
import {
  generateOtpCode,
  hashDeliveryOtp,
  compareOtpHash,
  verifyDeliveryOtpForOrder,
  OTP_EXPIRY_MS,
} from '../src/services/otpService.js';
import { canUserAccessOrderRoom } from '../src/services/socketService.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

async function runDeliveryUnitSuite() {
  console.log('🚀 Running FlashShop Priority 1 Delivery, OTP & Tracking Test Suite...\n');

  await test('Workflow: Permits valid forward dispatch & delivery transitions', () => {
    assert.strictEqual(isValidOrderTransition('confirmed', 'processing'), true);
    assert.strictEqual(isValidOrderTransition('processing', 'packed'), true);
    assert.strictEqual(isValidOrderTransition('packed', 'dispatched'), true);
    assert.strictEqual(isValidOrderTransition('dispatched', 'out-for-delivery'), true);
    assert.strictEqual(isValidOrderTransition('out-for-delivery', 'delivered'), true);
    assert.strictEqual(isValidOrderTransition('out-for-delivery', 'delivery-failed'), true);
    assert.strictEqual(isValidOrderTransition('delivery-failed', 'delivery-rescheduled'), true);
    assert.strictEqual(isValidOrderTransition('delivered', 'return-requested'), true);
  });

  await test('Workflow: Blocks invalid order status transitions', () => {
    assert.strictEqual(isValidOrderTransition('pending', 'delivered'), false);
    assert.strictEqual(isValidOrderTransition('confirmed', 'delivered'), false);
    assert.strictEqual(isValidOrderTransition('delivered', 'processing'), false);
    assert.strictEqual(isValidOrderTransition('cancelled', 'out-for-delivery'), false);
    assert.strictEqual(isValidOrderTransition('refunded', 'confirmed'), false);
    assert.strictEqual(isValidOrderTransition('confirmed', 'made-up-status'), false);
  });

  await test('Privacy: Masks customer phone when assignment is pending or delivered', () => {
    const addr = { fullName: 'Demo', phone: '9876543210', line1: '123 Main', city: 'Mumbai', state: 'MH', pincode: '400001' };

    const pendingView = maskCustomerContact(addr, 'assignment-pending', 'packed');
    assert.strictEqual(pendingView.contactVisible, false);
    assert.ok(!pendingView.phone.includes('987654'));
    assert.ok(pendingView.phone.endsWith('3210'));

    const activeView = maskCustomerContact(addr, 'out-for-delivery', 'out-for-delivery');
    assert.strictEqual(activeView.contactVisible, true);
    assert.strictEqual(activeView.phone, '9876543210');

    const deliveredView = maskCustomerContact(addr, 'delivered', 'delivered');
    assert.strictEqual(deliveredView.contactVisible, false);
    assert.ok(!deliveredView.phone.includes('987654'));
  });

  await test('OTP Security: Generates 6-digit OTP and verifies constant-time HMAC hash', () => {
    const otp = generateOtpCode();
    assert.match(otp, /^\d{6}$/);
    const orderId = '65f1a2b3c4d5e6f7a8b9c0d1';
    const hash = hashDeliveryOtp(orderId, otp);
    assert.strictEqual(compareOtpHash(orderId, otp, hash), true);
    assert.strictEqual(compareOtpHash(orderId, '000000', hash), false);
    assert.strictEqual(compareOtpHash('other-order', otp, hash), false);
  });

  await test('OTP Verification: Enforces attempt limits, expiry, and marks verifiedAt', async () => {
    const orderId = '65f1a2b3c4d5e6f7a8b9c0d2';
    const agentId = '65f1a2b3c4d5e6f7a8b9c0a1';
    const otp = '482910';
    let saves = 0;

    const mockOrder = {
      _id: orderId,
      deliveryOtp: {
        codeHash: hashDeliveryOtp(orderId, otp),
        expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
        attempts: 0,
        maxAttempts: 2,
        verifiedAt: null,
        verifiedBy: null,
      },
      async save() {
        saves++;
        return this;
      },
    };

    // Wrong OTP #1
    await assert.rejects(() => verifyDeliveryOtpForOrder(mockOrder, '111111', agentId), /1 attempt\(s\) remaining/);
    assert.strictEqual(mockOrder.deliveryOtp.attempts, 1);
    assert.strictEqual(saves, 1);

    // Wrong OTP #2 hits maxAttempts
    await assert.rejects(() => verifyDeliveryOtpForOrder(mockOrder, '222222', agentId), /Maximum OTP attempts exceeded/);
    assert.strictEqual(mockOrder.deliveryOtp.attempts, 2);

    // Even valid OTP is blocked once attempts exceeded
    await assert.rejects(() => verifyDeliveryOtpForOrder(mockOrder, otp, agentId), /Maximum OTP verification attempts exceeded/);

    // Reset attempts and verify expiry check
    mockOrder.deliveryOtp.attempts = 0;
    mockOrder.deliveryOtp.expiresAt = new Date(Date.now() - 1000);
    await assert.rejects(() => verifyDeliveryOtpForOrder(mockOrder, otp, agentId), /expired/);

    // Valid OTP succeeds and clears codeHash
    mockOrder.deliveryOtp.expiresAt = new Date(Date.now() + OTP_EXPIRY_MS);
    const result = await verifyDeliveryOtpForOrder(mockOrder, otp, agentId);
    assert.ok(result.verifiedAt instanceof Date);
    assert.strictEqual(mockOrder.deliveryOtp.codeHash, undefined);
    assert.strictEqual(mockOrder.deliveryOtp.verifiedBy, agentId);
  });

  await test('Socket.IO Security: Authorizes only order owner, assigned agent, and admin/manager', () => {
    const order = { user: 'u1', assignedAgent: 'a1' };
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'u1', role: 'user' }, order), true);
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'a1', role: 'delivery_agent' }, order), true);
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'adm1', role: 'admin' }, order), true);
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'mgr1', role: 'manager' }, order), true);
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'u2', role: 'user' }, order), false);
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'a2', role: 'delivery_agent' }, order), false);
    assert.strictEqual(canUserAccessOrderRoom({ _id: 'sel1', role: 'seller' }, order), false);
  });

  await test('Tracking Math: Computes bounded ETA minutes from GPS coordinates', () => {
    const eta = computeEtaMinutes(19.076, 72.8777, 19.086, 72.8877);
    assert.ok(Number.isFinite(eta) && eta >= 3 && eta < 60);
    assert.strictEqual(computeEtaMinutes(null, 72.87, 19.08, 72.88), null);
  });

  console.log('\n----------------------------------------');
  console.log(`🏁 Priority 1 Unit Test Summary: ${passed} Passed, ${failed} Failed`);
  console.log('----------------------------------------\n');

  if (failed > 0) process.exit(1);
}

runDeliveryUnitSuite();
