import assert from 'assert';
import Coupon from '../src/models/Coupon.js';
import { computeTotals } from '../src/controllers/cartController.js';
import { checkReturnEligibility, computeReturnRefundAmount } from '../src/controllers/returnController.js';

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

async function runPriority2Tests() {
  console.log('🚀 Running FlashShop Priority 2 Returns, Refunds & Coupon Engine Tests...\n');

  await test('Returns: Enforces delivered status & 15-day return window', () => {
    const now = new Date();
    const recent = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
    const expired = new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000);

    assert.strictEqual(checkReturnEligibility({ status: 'shipped', deliveredAt: recent }, now).eligible, false);
    assert.strictEqual(checkReturnEligibility({ status: 'delivered', deliveredAt: recent }, now).eligible, true);
    assert.strictEqual(checkReturnEligibility({ status: 'delivered', deliveredAt: expired }, now).eligible, false);
  });

  await test('Returns: Applies ₹0 fee for defective/damaged and ₹100 fee for voluntary remorse', () => {
    const defective = computeReturnRefundAmount(2500, 'defective');
    assert.strictEqual(defective.deductionAmount, 0);
    assert.strictEqual(defective.refundAmount, 2500);

    const remorse = computeReturnRefundAmount(2500, 'changed_mind');
    assert.strictEqual(remorse.deductionAmount, 100);
    assert.strictEqual(remorse.refundAmount, 2400);
  });

  await test('Coupons: Evaluates category-specific and product-specific scopes accurately', () => {
    const catA = '65f1a2b3c4d5e6f7a8b9c111';
    const catB = '65f1a2b3c4d5e6f7a8b9c222';
    const prod1 = '65f1a2b3c4d5e6f7a8b9c333';
    const prod2 = '65f1a2b3c4d5e6f7a8b9c444';

    const items = [
      { savedForLater: false, quantity: 1, product: { _id: prod1, price: 1000, isActive: true, category: catA } },
      { savedForLater: false, quantity: 1, product: { _id: prod2, price: 2000, isActive: true, category: catB } },
    ];

    const catCoupon = new Coupon({
      code: 'CATA20',
      discountType: 'percent',
      discountValue: 20,
      scope: 'category',
      applicableCategories: [catA],
      expiresAt: new Date(Date.now() + 86400000),
    });
    const catRes = catCoupon.evaluateForCart(items, 'user1');
    assert.strictEqual(catRes.valid, true);
    assert.strictEqual(catRes.discount, 200); // 20% of ₹1000 only, not ₹3000

    const prodCoupon = new Coupon({
      code: 'PROD2FLAT',
      discountType: 'flat',
      discountValue: 300,
      scope: 'product',
      applicableProducts: [prod2],
      expiresAt: new Date(Date.now() + 86400000),
    });
    const prodRes = prodCoupon.evaluateForCart(items, 'user1');
    assert.strictEqual(prodRes.valid, true);
    assert.strictEqual(prodRes.discount, 300);
  });

  await test('Coupons: Supports free_shipping coupon and per-user / start-date rules', () => {
    const userId = '65f1a2b3c4d5e6f7a8b9c555';
    const items = [
      { savedForLater: false, quantity: 1, product: { _id: 'p1', price: 600, isActive: true } },
    ];

    const freeShipCoupon = new Coupon({
      code: 'FREESHIP',
      discountType: 'free_shipping',
      discountValue: 0,
      minOrderAmount: 499,
      perUserUsageLimit: 1,
      redeemedBy: [],
      expiresAt: new Date(Date.now() + 86400000),
    });

    const evalRes = freeShipCoupon.evaluateForCart(items, userId);
    assert.strictEqual(evalRes.valid, true);
    assert.strictEqual(evalRes.freeShipping, true);

    const totals = computeTotals({ items, coupon: { code: 'FREESHIP', discount: 0, freeShipping: true } }, 'standard');
    assert.strictEqual(totals.shippingPrice, 0);
    assert.strictEqual(totals.freeShipping, true);

    // Exhaust per-user limit
    freeShipCoupon.redeemedBy.push({ user: userId, count: 1 });
    assert.strictEqual(freeShipCoupon.evaluateForCart(items, userId).valid, false);

    // Future startsAt rejected
    const futureCoupon = new Coupon({
      code: 'FUTURE10',
      discountType: 'percent',
      discountValue: 10,
      startsAt: new Date(Date.now() + 86400000),
      expiresAt: new Date(Date.now() + 2 * 86400000),
    });
    assert.strictEqual(futureCoupon.evaluateForCart(items, userId).valid, false);
  });

  console.log('\n----------------------------------------');
  console.log(`🏁 Priority 2 Unit Test Summary: ${passed} Passed, ${failed} Failed`);
  console.log('----------------------------------------\n');

  if (failed > 0) process.exit(1);
}

runPriority2Tests();
