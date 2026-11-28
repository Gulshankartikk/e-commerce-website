import assert from 'assert';
import {
  authenticateShiprocket,
  resetShiprocketAuthCache,
  setShiprocketTransport,
  shiprocketRequest,
} from '../src/services/shiprocketService.js';
import {
  normalizeShiprocketStatus,
  shouldAdvanceShipmentStatus,
  mapShipmentToOrderStatus,
  computeTrackingEventHash,
  buildShipmentTimelineState,
} from '../src/services/shiprocketStatusMapper.js';
import {
  calculatePackageMetrics,
  buildShiprocketAdhocPayload,
  validateOrderForShipment,
  createShipmentForOrder,
  assignAwbForOrder,
  schedulePickupForOrder,
  refreshTrackingForOrder,
  cancelShipmentForOrder,
  applyTrackingUpdateToOrder,
  createReverseShipmentForReturn,
} from '../src/services/shipmentOrchestrator.js';
import { handleShiprocketWebhook } from '../src/controllers/shiprocketController.js';
import { createDirectPayment, confirmDirectPayment, getPaymentConfig } from '../src/controllers/paymentController.js';
import { emitOrderUpdate } from '../src/services/deliveryService.js';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import Cart from '../src/models/Cart.js';
import ReturnRequest from '../src/models/ReturnRequest.js';
import Notification from '../src/models/Notification.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.stack || err.message}`);
    failed++;
  }
}

function makeMockOrder(overrides = {}) {
  const doc = {
    _id: '65f1a2b3c4d5e6f7a8b90001',
    orderNumber: 'FS-TEST-1001',
    user: { _id: '65f1a2b3c4d5e6f7a8b90002', name: 'Aarav Sharma', email: 'aarav@example.com', phone: '9876543210' },
    items: [
      {
        product: '65f1a2b3c4d5e6f7a8b90003',
        name: 'Nova AirBeat Pro',
        price: 2999,
        quantity: 2,
      },
    ],
    shippingAddress: {
      fullName: 'Aarav Sharma',
      phone: '9876543210',
      line1: '42 MG Road',
      line2: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560038',
      country: 'India',
    },
    paymentMethod: 'razorpay',
    paymentStatus: 'paid',
    itemsPrice: 5998,
    shippingPrice: 0,
    taxPrice: 1080,
    discount: 0,
    totalPrice: 7078,
    status: 'confirmed',
    statusHistory: [{ status: 'confirmed', note: 'Payment received via Razorpay' }],
    shipment: {
      provider: 'none',
      shipmentStatus: 'not_created',
      trackingHistory: [],
      auditLog: [],
      notificationsSent: [],
    },
    createdAt: new Date('2026-11-28T06:00:00Z'),
    async save() {
      return this;
    },
    ...overrides,
  };
  return doc;
}

function makeJsonRes(statusCode, data) {
  return {
    ok: statusCode >= 200 && statusCode < 300,
    status: statusCode,
    async text() {
      return JSON.stringify(data);
    },
  };
}

async function runShiprocketSuite() {
  console.log('🚀 Running FlashShop Shiprocket Integration & Reliability Test Suite...\n');

  // Set test env defaults without touching real secrets
  const prevEnv = {
    SHIPROCKET_EMAIL: process.env.SHIPROCKET_EMAIL,
    SHIPROCKET_PASSWORD: process.env.SHIPROCKET_PASSWORD,
    SHIPROCKET_BASE_URL: process.env.SHIPROCKET_BASE_URL,
    SHIPROCKET_WEBHOOK_TOKEN: process.env.SHIPROCKET_WEBHOOK_TOKEN,
    SMTP_USER: process.env.SMTP_USER,
  };
  process.env.SHIPROCKET_EMAIL = 'api-test@flashshop.local';
  process.env.SHIPROCKET_PASSWORD = 'mock-secret-password-never-logged';
  process.env.SHIPROCKET_BASE_URL = 'https://apiv2.shiprocket.in/v1/external';
  process.env.SHIPROCKET_WEBHOOK_TOKEN = 'sr-webhook-secret-123';
  delete process.env.SMTP_USER;

  // Save originals for clean monkey-patching
  const origOrderFindById = Order.findById;
  const origOrderFindOne = Order.findOne;
  const origOrderFindOneAndUpdate = Order.findOneAndUpdate;
  const origProductFind = Product.find;
  const origReturnFindById = ReturnRequest.findById;
  const origNotifCreate = Notification.create;

  Notification.create = async (doc) => ({ _id: 'notif-1', ...doc });
  Product.find = () => ({
    select: () => ({
      lean: async () => [
        {
          _id: '65f1a2b3c4d5e6f7a8b90003',
          name: 'Nova AirBeat Pro',
          shipping: { weightKg: 0.4, lengthCm: 16, breadthCm: 12, heightCm: 8, sku: 'NOVA-ABP-01', hsn: '8518' },
        },
      ],
    }),
  });

  try {
    await test('1. Auth & Token Caching: Authenticates once, caches token, and regenerates on 401', async () => {
      resetShiprocketAuthCache();
      let loginCalls = 0;
      let trackCalls = 0;

      setShiprocketTransport(async (url) => {
        if (url.endsWith('/auth/login')) {
          loginCalls++;
          return makeJsonRes(200, { token: `jwt-token-${loginCalls}` });
        }
        if (url.includes('/courier/track/awb/')) {
          trackCalls++;
          if (trackCalls === 1) {
            return makeJsonRes(401, { message: 'Token expired' });
          }
          return makeJsonRes(200, { tracking_data: { shipment_status: 20 } });
        }
        return makeJsonRes(404, {});
      });

      const first = await authenticateShiprocket();
      assert.strictEqual(first.cached, false);
      assert.strictEqual(loginCalls, 1);

      const second = await authenticateShiprocket();
      assert.strictEqual(second.cached, true);
      assert.strictEqual(loginCalls, 1);

      const trackRes = await shiprocketRequest('/courier/track/awb/AWB123');
      assert.strictEqual(trackRes.tracking_data.shipment_status, 20);
      assert.strictEqual(loginCalls, 2); // regenerated on 401
    });

    await test('2. Invalid Credentials: Handles 401 auth failure without leaking password/token', async () => {
      resetShiprocketAuthCache();
      setShiprocketTransport(async () => makeJsonRes(401, { message: 'Invalid email or password' }));

      await assert.rejects(
        () => authenticateShiprocket({ forceRefresh: true }),
        (err) => {
          assert.strictEqual(err.code, 'SHIPROCKET_AUTH_FAILED');
          assert.ok(!err.message.includes('mock-secret-password-never-logged'));
          return true;
        }
      );
    });

    await test('3. Package Metrics & Adhoc Payload: Computes weight/dimensions and formats payload', async () => {
      const order = makeMockOrder();
      const { productMap, dimensions } = await calculatePackageMetrics(order);
      assert.strictEqual(dimensions.weightKg, 0.8);
      assert.strictEqual(dimensions.lengthCm, 16);
      assert.strictEqual(dimensions.breadthCm, 12);
      assert.strictEqual(dimensions.heightCm, 16);

      const payload = buildShiprocketAdhocPayload(order, productMap, dimensions);
      assert.strictEqual(payload.order_id, 'FS-TEST-1001');
      assert.strictEqual(payload.payment_method, 'Prepaid');
      assert.strictEqual(payload.billing_pincode, '560038');
      assert.strictEqual(payload.order_items[0].sku, 'NOVA-ABP-01');
    });

    await test('4. Payment Validation: Blocks shipment creation for unpaid online orders', () => {
      const unpaidOrder = makeMockOrder({ paymentMethod: 'stripe', paymentStatus: 'pending', status: 'pending' });
      assert.throws(() => validateOrderForShipment(unpaidOrder), /Online payment must be confirmed/);
    });

    await test('5. End-to-End Shipment Creation, AWB, Courier & Pickup Scheduling + Idempotency', async () => {
      resetShiprocketAuthCache();
      const order = makeMockOrder();
      let createCalls = 0;

      Order.findById = () => ({
        populate: async () => order,
      });
      Order.findOneAndUpdate = async () => {
        if (order.shipment?.shipmentId && order.shipment.shipmentStatus !== 'creation_failed') return null;
        order.shipment.shipmentStatus = 'pending';
        return order;
      };

      setShiprocketTransport(async (url, opts) => {
        if (url.endsWith('/auth/login')) return makeJsonRes(200, { token: 'sr-tok' });
        if (url.endsWith('/orders/create/adhoc')) {
          createCalls++;
          return makeJsonRes(200, { order_id: 990011, shipment_id: 880022, status: 'NEW', status_code: 1 });
        }
        if (url.endsWith('/courier/assign/awb')) {
          const body = JSON.parse(opts.body);
          assert.strictEqual(body.shipment_id, 880022);
          return makeJsonRes(200, {
            awb_assign_status: 1,
            response: {
              data: {
                awb_code: 'AWB77889900',
                courier_company_id: 51,
                courier_name: 'Delhivery Surface',
                estimated_delivery_date: '2026-12-03',
              },
            },
          });
        }
        if (url.endsWith('/courier/generate/pickup')) {
          return makeJsonRes(200, {
            pickup_status: 1,
            response: { pickup_status: 'scheduled', pickup_token_number: 'PKP-4411', pickup_scheduled_date: '2026-11-29' },
          });
        }
        return makeJsonRes(404, {});
      });

      const emittedEvents = [];
      const mockIo = {
        to: (room) => ({
          emit: (event, data) => emittedEvents.push({ room, event, data }),
        }),
      };

      const res1 = await createShipmentForOrder(order._id, { io: mockIo, autoAssignAwb: true });
      assert.strictEqual(res1.created, true);
      assert.strictEqual(order.shipment.shiprocketOrderId, '990011');
      assert.strictEqual(order.shipment.shipmentId, '880022');
      assert.strictEqual(order.shipment.awbCode, 'AWB77889900');
      assert.strictEqual(order.shipment.courierName, 'Delhivery Surface');
      assert.strictEqual(order.shipment.shipmentStatus, 'awb_assigned');
      assert.ok(emittedEvents.some((e) => e.event === 'orderTrackingUpdated' && e.room === `order:${order._id}`));

      // Duplicate API call must be idempotent and NOT call Shiprocket create again
      const res2 = await createShipmentForOrder(order._id, { io: mockIo });
      assert.strictEqual(res2.idempotent, true);
      assert.strictEqual(res2.skipped, true);
      assert.strictEqual(createCalls, 1);

      // Schedule pickup
      await schedulePickupForOrder(order._id, { io: mockIo });
      assert.strictEqual(order.shipment.shipmentStatus, 'ready_for_pickup');
      assert.strictEqual(order.shipment.pickupTokenNumber, 'PKP-4411');
      assert.strictEqual(order.status, 'packed');
    });

    await test('6. Downtime Resilience: Shiprocket API failure does not corrupt paid/confirmed order', async () => {
      resetShiprocketAuthCache();
      const order = makeMockOrder({ paymentStatus: 'paid', status: 'confirmed' });
      Order.findById = () => ({ populate: async () => order });
      Order.findOneAndUpdate = async () => order;

      setShiprocketTransport(async (url) => {
        if (url.endsWith('/auth/login')) return makeJsonRes(200, { token: 'sr-tok' });
        return makeJsonRes(503, { message: 'Shiprocket temporarily unavailable' });
      });

      const res = await createShipmentForOrder(order._id, { throwOnError: false });
      assert.strictEqual(res.created, false);
      assert.strictEqual(order.paymentStatus, 'paid'); // Untouched!
      assert.strictEqual(order.status, 'confirmed'); // Untouched!
      assert.strictEqual(order.shipment.shipmentStatus, 'creation_failed');
      assert.ok(order.shipment.lastError.includes('Shiprocket temporarily unavailable'));
    });

    await test('7. Status Mapper & Out-of-Order Protection: Normalizes heterogeneous carrier codes & builds 8 milestones', () => {
      assert.strictEqual(normalizeShiprocketStatus({ statusId: 17, statusText: 'OFD' }), 'out_for_delivery');
      assert.strictEqual(normalizeShiprocketStatus({ statusText: 'Reached delivery facility', activity: 'Arrived at hub' }), 'reached_destination_hub');
      assert.strictEqual(normalizeShiprocketStatus({ statusText: 'RTO Initiated by Courier' }), 'rto_initiated');
      assert.strictEqual(normalizeShiprocketStatus({ statusText: 'Customer Unavailable - Delivery Failed' }), 'delivery_failed');

      assert.strictEqual(shouldAdvanceShipmentStatus('out_for_delivery', 'picked_up'), false);
      assert.strictEqual(shouldAdvanceShipmentStatus('delivered', 'in_transit'), false);
      assert.strictEqual(shouldAdvanceShipmentStatus('picked_up', 'in_transit'), true);
      assert.strictEqual(shouldAdvanceShipmentStatus('delivery_failed', 'out_for_delivery'), true);
      assert.strictEqual(mapShipmentToOrderStatus('delivered', 'out-for-delivery'), 'delivered');

      const hash1 = computeTrackingEventHash({ status: 'In Transit', activity: 'Departed Hub', location: 'Mumbai', timestamp: '2026-11-28T10:00:00Z' });
      const hash2 = computeTrackingEventHash({ status: 'in transit', activity: 'departed hub', location: 'mumbai', timestamp: '2026-11-28T10:00:00Z' });
      assert.strictEqual(hash1, hash2);

      const timeline = buildShipmentTimelineState({
        status: 'dispatched',
        paymentStatus: 'paid',
        createdAt: new Date(),
        shipment: { shipmentId: '880022', shipmentStatus: 'in_transit', trackingHistory: [] },
      });
      assert.strictEqual(timeline.milestones.length, 8);
      assert.strictEqual(timeline.completedStep, 5);
      assert.strictEqual(timeline.milestones[4].current, true);
    });

    await test('8. Webhook Security, Deduplication & Out-of-Order Handling', async () => {
      const order = makeMockOrder({
        status: 'dispatched',
        shipment: {
          provider: 'shiprocket',
          shiprocketOrderId: '990011',
          shipmentId: '880022',
          awbCode: 'AWB77889900',
          shipmentStatus: 'in_transit',
          trackingHistory: [],
          auditLog: [],
          notificationsSent: [],
        },
      });
      Order.findOne = () => ({ populate: async () => order });

      // Invalid x-api-key rejected with 401
      let nextErr = null;
      await handleShiprocketWebhook(
        { get: () => 'wrong-token', body: { awb: 'AWB77889900' }, app: { get: () => null } },
        { status: () => ({ json: () => {} }) },
        (err) => { nextErr = err; }
      );
      assert.strictEqual(nextErr?.statusCode, 401);

      // Valid webhook updates order, emits Socket.IO, and deduplicates repeat events
      const emitted = [];
      const mockIo = { to: (room) => ({ emit: (ev, p) => emitted.push({ room, ev, p }) }) };
      let jsonResp = null;
      const validReq = {
        get: (h) => (h.toLowerCase() === 'x-api-key' ? 'sr-webhook-secret-123' : ''),
        body: {
          awb: 'AWB77889900',
          current_status: 'Out for Delivery',
          current_status_id: 17,
          current_timestamp: '2026-11-28 11:30:00',
          scans: [
            { date: '2026-11-28 11:30:00', status: 'OUT_FOR_DELIVERY', activity: 'Out for delivery', location: 'Bengaluru Hub' },
          ],
        },
        app: { get: () => mockIo },
      };
      const mockRes = { status: () => ({ json: (d) => { jsonResp = d; } }) };

      await handleShiprocketWebhook(validReq, mockRes, (err) => { if (err) throw err; });
      assert.strictEqual(jsonResp.success, true);
      assert.strictEqual(jsonResp.shipmentStatus, 'out_for_delivery');
      assert.strictEqual(order.status, 'out-for-delivery');
      assert.strictEqual(order.shipment.trackingHistory.length, 1);
      assert.ok(emitted.some((e) => e.ev === 'orderTrackingUpdated'));

      // Replay identical webhook -> 0 duplicate events added
      await handleShiprocketWebhook(validReq, mockRes, (err) => { if (err) throw err; });
      assert.strictEqual(jsonResp.newEventsAdded, 0);
      assert.strictEqual(order.shipment.trackingHistory.length, 1);

      // Out-of-order delayed webhook ("Picked Up") must not regress out_for_delivery
      await applyTrackingUpdateToOrder(order, {
        awb: 'AWB77889900',
        current_status: 'Picked Up',
        current_status_id: 42,
        current_timestamp: '2026-11-28 08:00:00',
      }, 'shiprocket_webhook', mockIo);
      assert.strictEqual(order.shipment.shipmentStatus, 'out_for_delivery');
    });

    await test('9. Manual Tracking Refresh & Shipment Cancellation (Never Auto-Refunds Payment)', async () => {
      resetShiprocketAuthCache();
      const order = makeMockOrder({
        status: 'packed',
        paymentStatus: 'paid',
        shipment: {
          provider: 'shiprocket',
          shiprocketOrderId: '990011',
          shipmentId: '880022',
          awbCode: 'AWB77889900',
          shipmentStatus: 'ready_for_pickup',
          trackingHistory: [],
          auditLog: [],
          notificationsSent: [],
        },
      });
      Order.findById = () => ({ populate: async () => order });

      setShiprocketTransport(async (url) => {
        if (url.endsWith('/auth/login')) return makeJsonRes(200, { token: 'sr-tok' });
        if (url.includes('/courier/track/awb/')) {
          return makeJsonRes(200, {
            tracking_data: {
              shipment_status: 20,
              shipment_track: [{ awb_code: 'AWB77889900', current_status: 'In Transit', courier_name: 'Delhivery' }],
              shipment_track_activities: [{ date: '2026-11-28 12:00:00', status: 'In Transit', activity: 'Left Mumbai Hub', location: 'Mumbai' }],
            },
          });
        }
        if (url.endsWith('/orders/cancel/shipment/awbs')) {
          return makeJsonRes(200, { message: 'Cancelled' });
        }
        return makeJsonRes(404, {});
      });

      const refreshRes = await refreshTrackingForOrder(order._id);
      assert.strictEqual(refreshRes.order.shipment.shipmentStatus, 'in_transit');

      await cancelShipmentForOrder(order._id, { reason: 'Customer requested hold' });
      assert.strictEqual(order.shipment.shipmentStatus, 'cancelled');
      assert.strictEqual(order.paymentStatus, 'paid'); // Crucial business rule: never auto-refund!
      assert.ok(order.shipment.auditLog.some((a) => a.action === 'cancel_shipment'));
    });

    await test('10. Reverse Return Shipment Creation & Separate Refund Status', async () => {
      resetShiprocketAuthCache();
      const order = makeMockOrder({ status: 'delivered', paymentStatus: 'paid' });
      const retDoc = {
        _id: '65f1a2b3c4d5e6f7a8b90099',
        requestNumber: 'RET-TEST-99',
        user: { _id: '65f1a2b3c4d5e6f7a8b90002', name: 'Aarav Sharma', email: 'aarav@example.com', phone: '9876543210' },
        order,
        items: order.items,
        status: 'approved',
        refundStatus: 'Approved',
        refundAmount: 7078,
        timeline: [],
        reverseShipment: { provider: 'none', shipmentStatus: 'not_created', trackingHistory: [] },
        async save() { return this; },
      };

      ReturnRequest.findById = () => ({
        populate: () => ({
          populate: async () => retDoc,
        }),
      });

      setShiprocketTransport(async (url) => {
        if (url.endsWith('/auth/login')) return makeJsonRes(200, { token: 'sr-tok' });
        if (url.endsWith('/orders/create/return')) {
          return makeJsonRes(200, { order_id: 771122, shipment_id: 661122 });
        }
        if (url.endsWith('/courier/assign/awb')) {
          return makeJsonRes(200, {
            response: { data: { awb_code: 'RVP554433', courier_name: 'Xpressbees Reverse', courier_company_id: 29 } },
          });
        }
        return makeJsonRes(404, {});
      });

      const res = await createReverseShipmentForReturn(retDoc._id);
      assert.strictEqual(res.created, true);
      assert.strictEqual(retDoc.reverseShipment.shipmentId, '661122');
      assert.strictEqual(retDoc.reverseShipment.awbCode, 'RVP554433');
      assert.strictEqual(retDoc.status, 'pickup-scheduled');
      assert.strictEqual(retDoc.refundStatus, 'Pickup Scheduled'); // Not auto-refunded!
    });

    await test('11. Direct Payment Methods (UPI/Card/NetBanking): Validates, signs HMAC, and triggers Shiprocket Prepaid shipment', async () => {
      resetShiprocketAuthCache();
      const origOrderCreate = Order.create;
      const origCartFindOne = Cart.findOne;
      const origProductUpdate = Product.findByIdAndUpdate;

      const userId = '65f1a2b3c4d5e6f7a8b90002';
      const mockCart = {
        user: userId,
        items: [
          {
            savedForLater: false,
            quantity: 1,
            product: { _id: '65f1a2b3c4d5e6f7a8b90003', name: 'Nova AirBeat Pro', price: 2999, stock: 10, isActive: true, images: [] },
            variant: {},
          },
        ],
        coupon: { code: null, discount: 0, freeShipping: false },
        async save() { return this; },
      };

      Cart.findOne = () => ({ populate: async () => mockCart, then: (resolve) => resolve(mockCart) });
      Product.findByIdAndUpdate = async () => ({});

      const createdOrder = makeMockOrder({
        paymentMethod: 'upi',
        paymentStatus: 'pending',
        status: 'pending',
      });
      Order.create = async (data) => {
        Object.assign(createdOrder, data);
        return createdOrder;
      };
      Order.findById = () => {
        const p = Promise.resolve(createdOrder);
        p.populate = async () => createdOrder;
        return p;
      };
      Order.findOneAndUpdate = async () => {
        if (createdOrder.shipment?.shipmentId) return null;
        createdOrder.shipment.shipmentStatus = 'pending';
        return createdOrder;
      };

      setShiprocketTransport(async (url, opts) => {
        if (url.endsWith('/auth/login')) return makeJsonRes(200, { token: 'sr-tok' });
        if (url.endsWith('/orders/create/adhoc')) {
          const body = JSON.parse(opts.body);
          assert.strictEqual(body.payment_method, 'Prepaid');
          return makeJsonRes(200, { order_id: 991234, shipment_id: 881234 });
        }
        if (url.endsWith('/courier/assign/awb')) {
          return makeJsonRes(200, { response: { data: { awb_code: 'AWBUPI123', courier_name: 'Bluedart' } } });
        }
        return makeJsonRes(404, {});
      });

      const reqUser = {
        _id: userId,
        name: 'Aarav Sharma',
        email: 'aarav@example.com',
        addresses: {
          id: () => ({
            toObject: () => createdOrder.shippingAddress,
          }),
        },
      };

      let createJson = null;
      await createDirectPayment(
        {
          user: reqUser,
          body: {
            addressId: 'addr1',
            deliveryOption: 'standard',
            method: 'upi',
            paymentDetails: { upiId: 'aarav@okaxis' },
          },
        },
        { json: (d) => { createJson = d; } },
        (err) => { if (err) throw err; }
      );
      assert.strictEqual(createJson.success, true);
      assert.strictEqual(createJson.mode, 'sandbox');
      assert.ok(createJson.signature);

      // Tampered signature must fail
      let sigErr = null;
      await confirmDirectPayment(
        { user: reqUser, body: { orderId: createdOrder._id, paymentRef: createJson.paymentRef, signature: 'tampered' }, app: { get: () => null } },
        { json: () => {} },
        (err) => { sigErr = err; }
      );
      assert.strictEqual(sigErr?.statusCode, 400);

      // Valid confirmation marks order paid and auto-creates Shiprocket shipment
      process.env.SHIPROCKET_SYNC_CREATE = 'true';
      let confirmJson = null;
      await confirmDirectPayment(
        { user: reqUser, body: { orderId: createdOrder._id, paymentRef: createJson.paymentRef, signature: createJson.signature }, app: { get: () => null } },
        { json: (d) => { confirmJson = d; } },
        (err) => { if (err) throw err; }
      );
      delete process.env.SHIPROCKET_SYNC_CREATE;
      assert.strictEqual(confirmJson.success, true);
      assert.strictEqual(createdOrder.paymentStatus, 'paid');
      assert.strictEqual(createdOrder.status, 'processing');
      assert.strictEqual(createdOrder.shipment.awbCode, 'AWBUPI123');

      Order.create = origOrderCreate;
      Cart.findOne = origCartFindOne;
      Product.findByIdAndUpdate = origProductUpdate;
    });

    await test('12. Demo Modes: SHIPROCKET_DEMO_MODE and PAYMENT_DEMO_MODE work without external credentials', async () => {
      resetShiprocketAuthCache();
      setShiprocketTransport(null);
      const savedEmail = process.env.SHIPROCKET_EMAIL;
      const savedPass = process.env.SHIPROCKET_PASSWORD;
      const savedSrDemo = process.env.SHIPROCKET_DEMO_MODE;
      const savedPayDemo = process.env.PAYMENT_DEMO_MODE;

      delete process.env.SHIPROCKET_EMAIL;
      delete process.env.SHIPROCKET_PASSWORD;
      process.env.SHIPROCKET_DEMO_MODE = 'true';
      process.env.PAYMENT_DEMO_MODE = 'true';

      const authRes = await authenticateShiprocket({ forceRefresh: true });
      assert.strictEqual(authRes.token, 'demo-shiprocket-jwt-token');

      let cfgJson = null;
      getPaymentConfig({}, { json: (d) => { cfgJson = d; } });
      assert.strictEqual(cfgJson.stripe, true);
      assert.strictEqual(cfgJson.razorpay, true);
      assert.strictEqual(cfgJson.stripeMode, 'demo');
      assert.strictEqual(cfgJson.razorpayMode, 'demo');

      process.env.SHIPROCKET_EMAIL = savedEmail;
      process.env.SHIPROCKET_PASSWORD = savedPass;
      if (savedSrDemo === undefined) delete process.env.SHIPROCKET_DEMO_MODE;
      else process.env.SHIPROCKET_DEMO_MODE = savedSrDemo;
      if (savedPayDemo === undefined) delete process.env.PAYMENT_DEMO_MODE;
      else process.env.PAYMENT_DEMO_MODE = savedPayDemo;
    });
  } finally {
    // Restore original methods & env
    setShiprocketTransport(null);
    resetShiprocketAuthCache();
    Order.findById = origOrderFindById;
    Order.findOne = origOrderFindOne;
    Order.findOneAndUpdate = origOrderFindOneAndUpdate;
    Product.find = origProductFind;
    ReturnRequest.findById = origReturnFindById;
    Notification.create = origNotifCreate;

    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  console.log('\n----------------------------------------');
  console.log(`🏁 Shiprocket Integration Test Summary: ${passed} Passed, ${failed} Failed`);
  console.log('----------------------------------------\n');

  if (failed > 0) process.exit(1);
}

runShiprocketSuite();
