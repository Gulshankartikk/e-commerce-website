import { useEffect } from 'react';
import Breadcrumbs from '../../components/ui/Breadcrumbs.jsx';

/* Content for About / Privacy / Terms / Returns pages. */
const PAGES = {
  about: {
    title: 'About FlashShop',
    sections: [
      { h: 'Who we are', p: 'FlashShop is a curated AI-powered e-commerce store built around one idea: fewer, better products. Instead of listing everything, we hand-pick electronics, fashion, home and fitness gear that clears our quality bar — then negotiate prices worth your attention.' },
      { h: 'What we stand for', p: 'Honest product pages with real photos and verified reviews. Transparent pricing with taxes included. Fast dispatch from regional warehouses, and an AI Shopping Copilot that assists your decision making.' },
      { h: 'Our promise', p: 'Every order is backed by a 7-day no-questions return window, secure payments, and doorstep pickup for returns. If something goes wrong, we make it right — that is the whole policy.' },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      { h: 'Data we collect', p: 'We collect the information you provide directly: your name, email, delivery addresses, and order history. Payment card details are processed by our payment partners (Stripe, Razorpay) and never touch our servers.' },
      { h: 'How we use it', p: 'Your data is used to fulfil orders, provide support, and — only if you opt in — send offers by email. We never sell personal data to third parties. Order data is retained for tax and warranty purposes as required by law.' },
      { h: 'Cookies & sessions', p: 'We use a single authentication cookie to keep you signed in and local storage for preferences like theme. No third-party advertising trackers run on this site.' },
      { h: 'Your rights', p: 'You may request a copy or deletion of your personal data at any time by writing to privacy@flashshop.com. Account deletion removes your profile, addresses and wishlist; order records are anonymized.' },
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    sections: [
      { h: 'Using FlashShop', p: 'By creating an account you confirm you are at least 18 years old or shopping under adult supervision. You are responsible for keeping your login credentials confidential.' },
      { h: 'Orders & pricing', p: 'All prices are listed in Indian Rupees and include GST. An order is confirmed only after payment authorisation (or COD verification). We reserve the right to cancel orders affected by pricing errors, with a full refund.' },
      { h: 'Delivery', p: 'Standard delivery takes 4–6 business days; express delivery takes 1–2. Risk in the goods passes to you on delivery. Please inspect packages before accepting visibly damaged shipments.' },
      { h: 'Liability', p: 'Products carry their manufacturer warranty where stated. Our liability for any claim is limited to the amount paid for the product in question.' },
    ],
  },
  returns: {
    title: 'Return & Refund Policy',
    sections: [
      { h: '15-day easy returns', p: 'Most items can be returned within 15 days of delivery for a full refund — unused, with tags, manuals, and original packaging. Start a return directly from My Orders and we will arrange doorstep pickup.' },
      { h: 'Return shipping fees', p: 'For defective, damaged, or incorrect items, FlashShop covers 100% of return pickup logistics. For voluntary buyer-remorse returns, a nominal ₹100 reverse-shipping fee is deducted from the refund.' },
      { h: 'Refund timelines', p: 'Once inspected (24–48 hours), prepaid refunds are credited within 3–5 business days. COD orders are refunded via instant Store Credit or NEFT/UPI bank transfer within 3 business days.' },
      { h: 'Non-returnable items', p: 'Personalized items, unsealed intimate wear, and Final Clearance items cannot be returned unless defective on arrival.' },
    ],
  },
  shipping: {
    title: 'Shipping & Delivery Guidelines',
    sections: [
      { h: 'Shipping rates & free threshold', p: 'FlashShop provides free standard shipping on all domestic orders of ₹999 or more. Orders below ₹999 incur a flat standard shipping charge, and Express 2-day delivery is available at checkout.' },
      { h: 'Dispatch & transit timelines', p: 'In-stock orders placed before 3:00 PM IST (Mon–Sat) ship within 24 hours. Delivery takes 2–3 business days in metros, 4–6 business days in Tier 2/3 cities, and 6–8 days in remote regions.' },
      { h: 'Damaged or tampered parcels', p: 'If an outer package arrives visibly opened or tampered with, refuse delivery or record a quick unboxing video and notify support within 24 hours with your order number.' },
    ],
  },
  warranty: {
    title: '1-Year Hardware Warranty',
    sections: [
      { h: 'Warranty coverage', p: 'All FlashShop electronics and smart gadgets (including Nova audio and Pulse smartwatches) carry a 1-Year Comprehensive Manufacturer Warranty from the date of delivery.' },
      { h: 'What is covered', p: 'Internal component failures, audio driver/mic defects, Bluetooth or mainboard issues, charging dock faults, and battery capacity dropping below 70% within 1 year.' },
      { h: 'What is not covered', p: 'Accidental drops, physical cracks, liquid submersion beyond stated IP ratings, unauthorized repairs, and normal cosmetic wear.' },
      { h: 'Filing a warranty claim', p: 'Email support@flashshop.com with your Order ID and a 30-second video of the issue. Our team responds within 24 business hours with troubleshooting or complimentary pickup.' },
    ],
  },
  payments: {
    title: 'Payment Methods & Security',
    sections: [
      { h: 'Supported payment options', p: 'We accept UPI (Google Pay, PhonePe, Paytm, BHIM), Visa/MasterCard/RuPay/Amex cards with 3D Secure, Net Banking via Razorpay/Stripe, and Cash on Delivery (COD) on eligible orders.' },
      { h: 'Zero card data storage', p: 'FlashShop never stores your card numbers, CVV, or banking credentials. All transactions are processed over 256-bit encrypted PCI-DSS Level 1 compliant gateways.' },
      { h: 'Failed transactions', p: 'If your account is debited during a network disruption without order confirmation, your bank automatically reverses the amount within 24–48 hours.' },
    ],
  },
};

/** Renders one of the static content pages. */
export default function StaticPage({ page }) {
  const content = PAGES[page] || PAGES.about;
  useEffect(() => { document.title = `${content.title} — FlashShop`; }, [content]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Breadcrumbs items={[{ label: content.title }]} />
      <h1 className="section-title mb-8">{content.title}</h1>
      <div className="space-y-8">
        {content.sections.map((s) => (
          <section key={s.h} className="card-surface p-6">
            <h2 className="mb-2 text-lg font-bold text-[#202923]">{s.h}</h2>
            <p className="text-sm leading-relaxed text-[#65716A]">{s.p}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
