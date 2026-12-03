import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useForm } from 'react-hook-form';
import {
  IconMapPin,
  IconPlus,
  IconTruck,
  IconZap,
  IconCreditCard,
  IconSmartphone,
  IconShieldCheck,
  IconLock,
} from '../components/ui/icons.jsx';
import toast from 'react-hot-toast';
import api from '../api/axios.js';
import useFetch from '../hooks/useFetch.js';
import { fetchCart } from '../features/cartSlice.js';
import Breadcrumbs from '../components/ui/Breadcrumbs.jsx';
import Modal from '../components/ui/Modal.jsx';
import UpiQrCard from '../components/ui/UpiQrCard.jsx';
import { formatPrice } from '../utils/format.js';

/** Load the Razorpay checkout script on demand. */
const loadRazorpay = () =>
  new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

const POPULAR_BANKS = [
  { code: 'HDFC', name: 'HDFC Bank' },
  { code: 'ICICI', name: 'ICICI Bank' },
  { code: 'SBI', name: 'State Bank of India (SBI)' },
  { code: 'AXIS', name: 'Axis Bank' },
  { code: 'KOTAK', name: 'Kotak Mahindra Bank' },
  { code: 'YES', name: 'Yes Bank' },
];

function detectCardBrand(num = '') {
  const clean = num.replace(/\D/g, '');
  if (clean.startsWith('4')) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(clean)) return 'Mastercard';
  if (/^(60|65|81|82|508)/.test(clean)) return 'RuPay';
  if (/^3[47]/.test(clean)) return 'Amex';
  return 'Card';
}

/** Checkout: address → delivery → payment (UPI / Card / Net Banking / COD / Razorpay / Stripe). */
export default function Checkout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((s) => s.auth.user);
  const { cart, totals } = useSelector((s) => s.cart);
  const { data: payConfig } = useFetch('/payments/config');

  const [addresses, setAddresses] = useState([]);
  const [selectedAddress, setSelectedAddress] = useState(null);
  const [delivery, setDelivery] = useState('standard');
  const [payment, setPayment] = useState('upi');
  const [placing, setPlacing] = useState(false);
  const [addressModal, setAddressModal] = useState(false);

  // Payment method detail inputs (sensitive PAN/CVV validated locally, never transmitted)
  const [upiMode, setUpiMode] = useState('qr'); // 'qr' | 'vpa'
  const [upiId, setUpiId] = useState('');
  const [cardForm, setCardForm] = useState({ holder: '', number: '', expiry: '', cvv: '' });
  const [bankCode, setBankCode] = useState('HDFC');

  // Sandbox verification modal state
  const [pendingSandboxPay, setPendingSandboxPay] = useState(null);
  const [confirmingPay, setConfirmingPay] = useState(false);

  const { register, handleSubmit, reset, formState: { errors } } = useForm();
  const activeItems = cart?.items?.filter((i) => !i.savedForLater && i.product) || [];

  useEffect(() => {
    api.get('/addresses').then(({ data }) => {
      setAddresses(data.addresses);
      const def = data.addresses.find((a) => a.isDefault) || data.addresses[0];
      if (def) setSelectedAddress(def._id);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeItems.length && cart) {
      toast('Your cart is empty');
      navigate('/cart');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart]);

  const deliveryTotals = totals
    ? {
        ...totals,
        shippingPrice: totals.shippingPrice + (delivery === 'express' ? 99 : 0),
        totalPrice: totals.totalPrice + (delivery === 'express' ? 99 : 0),
      }
    : null;

  const saveAddress = async (form) => {
    try {
      const { data } = await api.post('/addresses', form);
      setAddresses(data.addresses);
      setSelectedAddress(data.addresses[data.addresses.length - 1]._id);
      setAddressModal(false);
      reset();
      toast.success('Address saved');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const launchRazorpayCheckout = async (rzpData) => {
    const ok = await loadRazorpay();
    if (!ok) throw new Error('Could not load Razorpay. Check your connection');
    const selectedAddrObj = addresses.find((a) => a._id === selectedAddress);
    const rzp = new window.Razorpay({
      key: rzpData.keyId,
      amount: rzpData.amount,
      currency: rzpData.currency,
      name: 'FlashShop',
      description: `Order ${rzpData.orderNumber || ''} payment`,
      order_id: rzpData.razorpayOrderId,
      prefill: {
        name: user.name,
        email: user.email,
        contact: selectedAddrObj?.phone || user.phone || '',
      },
      config: {
        display: {
          blocks: {
            upi: {
              name: 'Pay via UPI / QR Code',
              instruments: [{ method: 'upi' }],
            },
          },
          sequence: ['block.upi'],
          preferences: { show_default_blocks: true },
        },
      },
      theme: { color: '#087F65' },
      handler: async (resp) => {
        try {
          await api.post('/payments/razorpay/verify', { orderId: rzpData.orderId, ...resp });
          await dispatch(fetchCart());
          navigate(`/order-success/${rzpData.orderId}`);
        } catch (e) {
          toast.error(e.message);
        }
      },
      modal: { ondismiss: () => toast('Payment cancelled', { icon: 'ℹ️' }) },
    });
    rzp.open();
  };

  /** Validate direct online method inputs before submitting. */
  const buildDirectPaymentPayload = () => {
    if (payment === 'upi') {
      if (upiMode === 'qr') {
        return { method: 'upi', paymentDetails: { upiId: 'qrscan@upi' } };
      }
      const trimmed = upiId.trim();
      if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(trimmed)) {
        toast.error('Please enter a valid UPI ID (e.g. rahul@okaxis)');
        return null;
      }
      return { method: 'upi', paymentDetails: { upiId: trimmed } };
    }
    if (payment === 'card') {
      const digits = cardForm.number.replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 19) {
        toast.error('Enter a valid 16-digit card number');
        return null;
      }
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(cardForm.expiry.trim())) {
        toast.error('Enter card expiry as MM/YY');
        return null;
      }
      if (!/^\d{3,4}$/.test(cardForm.cvv.trim())) {
        toast.error('Enter a valid 3 or 4 digit CVV');
        return null;
      }
      if (!cardForm.holder.trim()) {
        toast.error('Enter the cardholder name');
        return null;
      }
      return {
        method: 'card',
        paymentDetails: {
          cardLast4: digits.slice(-4),
          cardBrand: detectCardBrand(digits),
        },
      };
    }
    if (payment === 'netbanking') {
      if (!bankCode) {
        toast.error('Please select your bank');
        return null;
      }
      return { method: 'netbanking', paymentDetails: { bankCode } };
    }
    return null;
  };

  /** Place the order via the selected gateway. */
  const placeOrder = async () => {
    if (!selectedAddress) {
      toast.error('Please select a delivery address');
      return;
    }

    const body = { addressId: selectedAddress, deliveryOption: delivery };

    if (['upi', 'card', 'netbanking'].includes(payment)) {
      const directPayload = buildDirectPaymentPayload();
      if (!directPayload) return;
      setPlacing(true);
      try {
        const { data } = await api.post('/payments/direct/create', { ...body, ...directPayload });
        if (data.mode === 'razorpay') {
          await launchRazorpayCheckout(data);
        } else {
          setPendingSandboxPay(data);
        }
      } catch (e) {
        toast.error(e.message);
      } finally {
        setPlacing(false);
      }
      return;
    }

    setPlacing(true);
    try {
      if (payment === 'cod') {
        const { data } = await api.post('/orders', body);
        await dispatch(fetchCart());
        navigate(`/order-success/${data.order._id}`);
      } else if (payment === 'razorpay') {
        const { data } = await api.post('/payments/razorpay/create-order', body);
        if (data.mode === 'demo') {
          setPendingSandboxPay(data);
        } else {
          await launchRazorpayCheckout(data);
        }
      } else if (payment === 'stripe') {
        const { data } = await api.post('/payments/stripe/create-intent', body);
        if (data.mode === 'demo') {
          setPendingSandboxPay(data);
        } else {
          toast('Stripe test mode: confirming payment…', { icon: '💳' });
          await api.post('/payments/stripe/confirm', { orderId: data.orderId });
          await dispatch(fetchCart());
          navigate(`/order-success/${data.orderId}`);
        }
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setPlacing(false);
    }
  };

  const confirmSandboxAuthorization = async () => {
    if (!pendingSandboxPay) return;
    setConfirmingPay(true);
    try {
      const endpoint =
        pendingSandboxPay.method === 'stripe'
          ? '/payments/stripe/confirm'
          : pendingSandboxPay.method === 'razorpay'
          ? '/payments/razorpay/verify'
          : '/payments/direct/confirm';

      await api.post(endpoint, {
        orderId: pendingSandboxPay.orderId,
        paymentRef: pendingSandboxPay.paymentRef,
        signature: pendingSandboxPay.signature,
      });
      await dispatch(fetchCart());
      const oid = pendingSandboxPay.orderId;
      setPendingSandboxPay(null);
      toast.success('Payment verified & order confirmed!');
      navigate(`/order-success/${oid}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setConfirmingPay(false);
    }
  };

  const isSandboxMode = payConfig?.directMode !== 'razorpay';

  const paymentOptions = [
    {
      id: 'upi',
      label: 'UPI (GPay, PhonePe, Paytm, BHIM)',
      desc: isSandboxMode ? 'Instant UPI verification (Sandbox / Test Ready)' : 'Instant UPI via Razorpay',
      icon: IconSmartphone,
      enabled: true,
    },
    {
      id: 'card',
      label: 'Credit / Debit Card',
      desc: isSandboxMode ? 'Visa, Mastercard, RuPay (Sandbox / Test Ready)' : 'Visa, Mastercard, RuPay via Razorpay',
      icon: IconCreditCard,
      enabled: true,
    },
    {
      id: 'netbanking',
      label: 'Net Banking',
      desc: isSandboxMode ? 'All major Indian banks (Sandbox / Test Ready)' : 'All major Indian banks via Razorpay',
      icon: IconShieldCheck,
      enabled: true,
    },
    {
      id: 'cod',
      label: 'Cash on Delivery (COD)',
      desc: 'Pay in cash or UPI when your order arrives',
      icon: IconTruck,
      enabled: true,
    },
    ...(payConfig?.razorpay
      ? [{
          id: 'razorpay',
          label: 'Razorpay Checkout',
          desc: payConfig?.razorpayMode === 'demo' ? 'Razorpay Checkout (Demo / Test Ready)' : 'All-in-one Razorpay gateway',
          icon: IconSmartphone,
          enabled: true,
        }]
      : []),
    ...(payConfig?.stripe
      ? [{
          id: 'stripe',
          label: 'Stripe',
          desc: payConfig?.stripeMode === 'demo' ? 'Stripe Card Checkout (Demo / Test Ready)' : 'International credit & debit cards',
          icon: IconCreditCard,
          enabled: true,
        }]
      : []),
  ];

  const inputCls = (err) => `input-field ${err ? '!border-[#B42318]' : ''}`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Breadcrumbs items={[{ label: 'Cart', to: '/cart' }, { label: 'Checkout' }]} />
      <h1 className="section-title mb-8 text-[#202923]">Checkout</h1>

      <div className="grid gap-8 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          {/* 1 — Address */}
          <section className="rounded-xl border border-[#E4EAE6] bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold text-[#202923]">
                <IconMapPin size={20} className="text-[#087F65]" /> Delivery Address
              </h2>
              <button onClick={() => setAddressModal(true)} className="btn-outline !py-1.5 text-xs font-semibold flex items-center gap-1">
                <IconPlus size={14} /> Add new
              </button>
            </div>
            {addresses.length === 0 ? (
              <p className="text-sm text-[#65716A]">No saved addresses yet. Add one to continue.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {addresses.map((a) => (
                  <button
                    key={a._id}
                    onClick={() => setSelectedAddress(a._id)}
                    className={`rounded-xl border p-4 text-left text-sm transition-all ${
                      selectedAddress === a._id
                        ? 'border-[#087F65] bg-[#EAF4EF] shadow-xs'
                        : 'border-[#E4EAE6] bg-white hover:border-[#087F65]'
                    }`}
                  >
                    <p className="font-semibold text-[#202923]">
                      {a.fullName}{' '}
                      {a.isDefault && <span className="chip ml-1 bg-[#DDEBE3] text-[10px] text-[#075E4B]">Default</span>}
                    </p>
                    <p className="mt-1 text-[#65716A]">
                      {a.line1}
                      {a.line2 && `, ${a.line2}`}
                    </p>
                    <p className="text-[#65716A]">
                      {a.city}, {a.state} — {a.pincode}
                    </p>
                    <p className="mt-1 text-[#65716A]">📞 {a.phone}</p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 2 — Delivery */}
          <section className="rounded-xl border border-[#E4EAE6] bg-white p-6 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-[#202923]">
              <IconTruck size={20} className="text-[#087F65]" /> Delivery Option
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { id: 'standard', label: 'Standard Delivery', desc: '4–6 business days', extra: 'FREE over ₹999', icon: IconTruck },
                { id: 'express', label: 'Express Delivery', desc: '1–2 business days', extra: '+ ₹99', icon: IconZap },
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setDelivery(opt.id)}
                  className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-all ${
                    delivery === opt.id ? 'border-[#087F65] bg-[#EAF4EF]' : 'border-[#E4EAE6] bg-white hover:border-[#087F65]'
                  }`}
                >
                  <opt.icon size={20} className="text-[#087F65]" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-[#202923]">{opt.label}</p>
                    <p className="text-xs text-[#65716A]">{opt.desc}</p>
                  </div>
                  <span className="text-xs font-bold text-[#168764]">{opt.extra}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 3 — Payment */}
          <section className="rounded-xl border border-[#E4EAE6] bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-bold text-[#202923]">
                <IconCreditCard size={20} className="text-[#087F65]" /> Payment Method
              </h2>
              {isSandboxMode && (
                <span className="chip bg-amber-50 text-amber-800 border border-amber-200 text-[11px]">
                  Sandbox Test Checkout Active
                </span>
              )}
            </div>

            <div className="space-y-3">
              {paymentOptions.map((opt) => {
                const selected = payment === opt.id;
                return (
                  <div
                    key={opt.id}
                    className={`rounded-xl border transition-all ${
                      selected ? 'border-[#087F65] bg-[#EAF4EF]/60' : 'border-[#E4EAE6] bg-white hover:border-[#087F65]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => opt.enabled && setPayment(opt.id)}
                      disabled={!opt.enabled}
                      className="flex w-full items-center gap-3 p-4 text-left disabled:opacity-40"
                    >
                      <opt.icon size={20} className="text-[#087F65]" />
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-[#202923]">{opt.label}</p>
                        <p className="text-xs text-[#65716A]">{opt.desc}</p>
                      </div>
                      <span className={`h-4 w-4 rounded-full border-2 ${selected ? 'border-[#087F65] bg-[#087F65]' : 'border-[#E4EAE6]'}`} />
                    </button>

                    {/* UPI details (QR Scan + VPA ID) */}
                    {selected && opt.id === 'upi' && (
                      <div className="border-t border-[#DDEBE3] px-4 pb-4 pt-3 space-y-3">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setUpiMode('qr')}
                            className={`flex-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              upiMode === 'qr'
                                ? 'border-[#087F65] bg-[#087F65] text-white'
                                : 'border-[#DDEBE3] bg-white text-[#202923] hover:bg-[#EAF4EF]'
                            }`}
                          >
                            Scan UPI QR Code
                          </button>
                          <button
                            type="button"
                            onClick={() => setUpiMode('vpa')}
                            className={`flex-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              upiMode === 'vpa'
                                ? 'border-[#087F65] bg-[#087F65] text-white'
                                : 'border-[#DDEBE3] bg-white text-[#202923] hover:bg-[#EAF4EF]'
                            }`}
                          >
                            Enter UPI ID / VPA
                          </button>
                        </div>

                        {upiMode === 'qr' ? (
                          <UpiQrCard amount={deliveryTotals?.totalPrice || 0} orderNumber="CHECKOUT" />
                        ) : (
                          <div className="space-y-2">
                            <label className="block text-xs font-semibold text-[#202923]">Enter UPI ID / VPA</label>
                            <div className="flex flex-wrap gap-2">
                              <input
                                type="text"
                                placeholder="yourname@okaxis"
                                value={upiId}
                                onChange={(e) => setUpiId(e.target.value)}
                                className="input-field flex-1 min-w-[200px] !py-2 text-sm bg-white"
                              />
                              {['@okaxis', '@ybl', '@paytm'].map((suffix) => (
                                <button
                                  key={suffix}
                                  type="button"
                                  onClick={() => {
                                    const base = (upiId.split('@')[0] || user?.name?.toLowerCase().replace(/\s+/g, '') || 'flashshop').trim();
                                    setUpiId(`${base}${suffix}`);
                                  }}
                                  className="rounded-lg border border-[#DDEBE3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#075E4B] hover:bg-[#EAF4EF]"
                                >
                                  {suffix}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Razorpay UPI QR Preview */}
                    {selected && opt.id === 'razorpay' && (
                      <div className="border-t border-[#DDEBE3] px-4 pb-4 pt-3 space-y-2.5">
                        <UpiQrCard
                          amount={deliveryTotals?.totalPrice || 0}
                          orderNumber="RAZORPAY"
                          label="Razorpay Instant UPI QR"
                        />
                        <p className="text-[11px] text-center text-[#65716A]">
                          Click Place Order to pay via Razorpay UPI QR, GPay, PhonePe, Cards, or NetBanking.
                        </p>
                      </div>
                    )}

                    {/* Card details */}
                    {selected && opt.id === 'card' && (
                      <div className="border-t border-[#DDEBE3] px-4 pb-4 pt-3 grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-semibold text-[#202923]">Cardholder Name</label>
                          <input
                            type="text"
                            placeholder="Name on card"
                            value={cardForm.holder}
                            onChange={(e) => setCardForm((f) => ({ ...f, holder: e.target.value }))}
                            className="input-field !py-2 text-sm bg-white"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-semibold text-[#202923]">Card Number</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={19}
                            placeholder="4532 •••• •••• 1234"
                            value={cardForm.number}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '').slice(0, 16);
                              const grouped = raw.replace(/(.{4})/g, '$1 ').trim();
                              setCardForm((f) => ({ ...f, number: grouped }));
                            }}
                            className="input-field !py-2 text-sm font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#202923]">Expiry (MM/YY)</label>
                          <input
                            type="text"
                            maxLength={5}
                            placeholder="08/29"
                            value={cardForm.expiry}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
                              const formatted = raw.length > 2 ? `${raw.slice(0, 2)}/${raw.slice(2)}` : raw;
                              setCardForm((f) => ({ ...f, expiry: formatted }));
                            }}
                            className="input-field !py-2 text-sm font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#202923]">CVV</label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={4}
                            placeholder="•••"
                            value={cardForm.cvv}
                            onChange={(e) => setCardForm((f) => ({ ...f, cvv: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                            className="input-field !py-2 text-sm font-mono bg-white"
                          />
                        </div>
                        <p className="sm:col-span-2 flex items-center gap-1.5 text-[11px] text-[#65716A]">
                          <IconLock size={12} className="text-[#087F65]" /> Full card numbers and CVVs are never stored or sent to our server.
                        </p>
                      </div>
                    )}

                    {/* Net banking details */}
                    {selected && opt.id === 'netbanking' && (
                      <div className="border-t border-[#DDEBE3] px-4 pb-4 pt-3 space-y-2">
                        <label className="block text-xs font-semibold text-[#202923]">Select Your Bank</label>
                        <select
                          value={bankCode}
                          onChange={(e) => setBankCode(e.target.value)}
                          className="input-field !py-2 text-sm bg-white"
                        >
                          {POPULAR_BANKS.map((b) => (
                            <option key={b.code} value={b.code}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Summary */}
        {deliveryTotals && (
          <aside className="sticky top-24 h-fit rounded-xl border border-[#E4EAE6] bg-white p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-bold text-[#202923]">Order Summary</h2>
            <ul className="mb-4 max-h-56 space-y-3 overflow-y-auto pr-1 text-sm text-[#202923]">
              {activeItems.map((i) => (
                <li key={i._id} className="flex justify-between gap-2">
                  <span className="truncate text-[#202923]">
                    {i.product.name} <span className="text-[#65716A]">×{i.quantity}</span>
                  </span>
                  <span className="shrink-0 font-semibold">{formatPrice(i.product.price * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-2.5 border-t border-[#E4EAE6] pt-4 text-sm text-[#202923]">
              <div className="flex justify-between"><dt className="text-[#65716A]">Subtotal</dt><dd className="font-semibold">{formatPrice(deliveryTotals.itemsPrice)}</dd></div>
              {deliveryTotals.discount > 0 && <div className="flex justify-between text-[#087F65] font-semibold"><dt>Discount</dt><dd>− {formatPrice(deliveryTotals.discount)}</dd></div>}
              <div className="flex justify-between"><dt className="text-[#65716A]">Shipping</dt><dd>{deliveryTotals.shippingPrice === 0 ? <span className="font-bold text-[#168764]">FREE</span> : formatPrice(deliveryTotals.shippingPrice)}</dd></div>
              <div className="flex justify-between"><dt className="text-[#65716A]">GST (18%)</dt><dd>{formatPrice(deliveryTotals.taxPrice)}</dd></div>
              <div className="flex justify-between border-t border-[#E4EAE6] pt-3 text-base font-bold text-[#202923]"><dt>Grand Total</dt><dd className="text-xl text-[#087F65]">{formatPrice(deliveryTotals.totalPrice)}</dd></div>
            </dl>
            <button onClick={placeOrder} disabled={placing || !activeItems.length} className="btn-primary mt-5 w-full !py-3.5 font-semibold shadow-sm">
              {placing
                ? 'Processing…'
                : payment === 'cod'
                ? `Place COD order · ${formatPrice(deliveryTotals.totalPrice)}`
                : `Pay ${formatPrice(deliveryTotals.totalPrice)} via ${payment.toUpperCase()}`}
            </button>
            <p className="mt-3 text-center text-xs text-[#65716A]">🔒 Payments are encrypted and secure</p>
          </aside>
        )}
      </div>

      {/* Sandbox Authorization Modal for UPI / Card / Net Banking */}
      <Modal
        open={Boolean(pendingSandboxPay)}
        onClose={() => !confirmingPay && setPendingSandboxPay(null)}
        title="Authorize Payment"
        maxWidth="max-w-md"
      >
        {pendingSandboxPay && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-[#DDEBE3] bg-[#F1F7F4] p-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#65716A]">Order Number</span>
                <span className="font-mono font-bold text-[#075E4B]">{pendingSandboxPay.orderNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#65716A]">Payment Method</span>
                <span className="uppercase font-semibold text-[#202923]">{pendingSandboxPay.method}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#65716A]">Account / Detail</span>
                <span className="font-semibold text-[#202923]">{pendingSandboxPay.methodDetail}</span>
              </div>
              <div className="flex justify-between border-t border-[#DDEBE3] pt-2 text-sm font-bold">
                <span>Payable Amount</span>
                <span className="text-[#087F65]">{formatPrice(pendingSandboxPay.amount)}</span>
              </div>
            </div>

            {['upi', 'razorpay'].includes(pendingSandboxPay.method) && (
              <UpiQrCard
                amount={pendingSandboxPay.amount}
                orderNumber={pendingSandboxPay.orderNumber}
                label={pendingSandboxPay.method === 'razorpay' ? 'Razorpay UPI QR Payment' : 'Scan UPI QR to Pay'}
              />
            )}

            <p className="text-xs text-[#65716A]">
              {pendingSandboxPay.method === 'upi'
                ? 'Scan the UPI QR code above or approve the simulated UPI request to complete your order.'
                : pendingSandboxPay.method === 'razorpay'
                ? 'Scan the Razorpay UPI QR code above or click Authorize & Pay to complete demo checkout.'
                : pendingSandboxPay.method === 'card'
                ? 'Complete simulated 3D Secure verification to authorize your card payment.'
                : 'Confirm simulated Net Banking authorization to complete your order.'}
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                disabled={confirmingPay}
                onClick={() => {
                  setPendingSandboxPay(null);
                  toast('Payment cancelled — order remains unpaid', { icon: 'ℹ️' });
                }}
                className="btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmingPay}
                onClick={confirmSandboxAuthorization}
                className="btn-primary flex-1"
              >
                {confirmingPay ? 'Verifying…' : 'Authorize & Pay'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* New address modal */}
      <Modal open={addressModal} onClose={() => setAddressModal(false)} title="Add delivery address">
        <form onSubmit={handleSubmit(saveAddress)} className="grid gap-4 sm:grid-cols-2">
          <div>
            <input placeholder="Full name" className={inputCls(errors.fullName)} {...register('fullName', { required: true })} />
            {errors.fullName && <p className="mt-1 text-xs text-red-400">Full name is required</p>}
          </div>
          <div>
            <input placeholder="Mobile number" className={inputCls(errors.phone)} {...register('phone', { required: true, pattern: /^[6-9]\d{9}$/ })} />
            {errors.phone && <p className="mt-1 text-xs text-red-400">Enter a valid 10-digit mobile number</p>}
          </div>
          <div className="sm:col-span-2">
            <input placeholder="Address line 1 (house, street)" className={inputCls(errors.line1)} {...register('line1', { required: true })} />
            {errors.line1 && <p className="mt-1 text-xs text-red-400">Address is required</p>}
          </div>
          <input placeholder="Address line 2 (optional)" className="input-field sm:col-span-2" {...register('line2')} />
          <div>
            <input placeholder="City" className={inputCls(errors.city)} {...register('city', { required: true })} />
            {errors.city && <p className="mt-1 text-xs text-red-400">City is required</p>}
          </div>
          <div>
            <input placeholder="State" className={inputCls(errors.state)} {...register('state', { required: true })} />
            {errors.state && <p className="mt-1 text-xs text-red-400">State is required</p>}
          </div>
          <div>
            <input placeholder="Pincode" className={inputCls(errors.pincode)} {...register('pincode', { required: true, pattern: /^\d{6}$/ })} />
            {errors.pincode && <p className="mt-1 text-xs text-red-400">Enter a valid 6-digit pincode</p>}
          </div>
          <label className="flex items-center gap-2 text-sm text-[#202923]">
            <input type="checkbox" className="h-4 w-4 accent-[#087F65]" {...register('isDefault')} /> Set as default
          </label>
          <button type="submit" className="btn-primary sm:col-span-2">Save address</button>
        </form>
      </Modal>
    </div>
  );
}
