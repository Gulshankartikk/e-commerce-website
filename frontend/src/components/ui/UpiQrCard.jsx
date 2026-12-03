import { useState } from 'react';
import toast from 'react-hot-toast';
import { formatPrice } from '../../utils/format.js';

const MERCHANT_VPA = 'flashshop@icici';

/**
 * Renders a scannable UPI QR code for `upi://pay?...` with an offline SVG fallback.
 */
export default function UpiQrCard({ amount = 0, orderNumber = 'FLASHSHOP', label = 'Scan & Pay with any UPI App' }) {
  const [imgError, setImgError] = useState(false);

  const upiUri = `upi://pay?pa=${encodeURIComponent(MERCHANT_VPA)}&pn=FlashShop&am=${Number(amount || 0).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order ${orderNumber}`)}`;
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=192x192&margin=6&data=${encodeURIComponent(upiUri)}`;

  const copyVpa = () => {
    navigator.clipboard?.writeText(MERCHANT_VPA).then(
      () => toast.success(`Copied UPI ID: ${MERCHANT_VPA}`),
      () => toast.error('Could not copy UPI ID')
    );
  };

  return (
    <div className="flex flex-col items-center rounded-xl border border-[#DDEBE3] bg-white p-4 text-center shadow-xs">
      <p className="text-xs font-bold uppercase tracking-wider text-[#075E4B]">{label}</p>
      <p className="mt-0.5 text-[11px] text-[#65716A]">GPay · PhonePe · Paytm · BHIM · Razorpay UPI</p>

      <div className="mt-3 flex h-44 w-44 items-center justify-center rounded-xl border border-[#E4EAE6] bg-[#F1F7F4] p-2">
        {!imgError ? (
          <img
            src={qrSrc}
            alt={`UPI QR Code for ${formatPrice(amount)}`}
            width={160}
            height={160}
            onError={() => setImgError(true)}
            className="h-40 w-40 rounded-lg bg-white object-contain"
          />
        ) : (
          <svg viewBox="0 0 100 100" className="h-36 w-36 text-[#202923]" aria-label="UPI QR Code">
            <rect width="100" height="100" fill="#ffffff" rx="6" />
            <rect x="8" y="8" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="4" />
            <rect x="14" y="14" width="12" height="12" fill="currentColor" />
            <rect x="68" y="8" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="4" />
            <rect x="74" y="14" width="12" height="12" fill="currentColor" />
            <rect x="8" y="68" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="4" />
            <rect x="14" y="74" width="12" height="12" fill="currentColor" />
            <path d="M40 12h8v8h-8zm12 0h8v12h-8zm-12 16h12v8H40zm16 12h12v8H56zM12 40h16v8H12zm24 0h12v16H36zm20 12h12v12H56zm16-12h16v12H72zm0 20h12v16H72zm-16 12h12v16H56zm-16 8h12v12H40z" fill="currentColor" />
          </svg>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#E4EAE6] bg-[#F1F7F4] px-3 py-1.5 text-xs">
        <span className="font-mono font-semibold text-[#202923]">{MERCHANT_VPA}</span>
        <button type="button" onClick={copyVpa} className="font-semibold text-[#087F65] hover:underline">
          Copy
        </button>
      </div>
      {amount > 0 && (
        <p className="mt-2 text-xs font-bold text-[#087F65]">Amount: {formatPrice(amount)}</p>
      )}
    </div>
  );
}
