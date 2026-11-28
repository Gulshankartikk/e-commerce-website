# Shiprocket Shipping, Dispatch & Live Tracking Integration Guide

This document details the official **Shiprocket API v2** integration embedded into the existing FlashShop MERN E-commerce platform.

---

## 1. Shiprocket Account & API User Setup

1. Create or log into your [Shiprocket](https://app.shiprocket.in/) merchant account.
2. Add your warehouse pickup address under **Settings → Pickup Addresses** (note the exact **Pickup Location** nickname, e.g., `Primary`, and its **6-digit pincode**).
3. Create a dedicated API user (do **not** use your primary dashboard login):
   - Go to **Settings → API → Configure → Create an API User**.
   - Enter a dedicated email and strong password, and grant API access permissions.

---

## 2. Environment Configuration (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and configure:

```env
SHIPROCKET_EMAIL=your-api-user@yourdomain.com
SHIPROCKET_PASSWORD=your-api-user-password
SHIPROCKET_BASE_URL=https://apiv2.shiprocket.in/v1/external
SHIPROCKET_PICKUP_LOCATION=Primary
SHIPROCKET_PICKUP_PINCODE=400001
SHIPROCKET_WEBHOOK_TOKEN=your-strong-webhook-secret
SHIPROCKET_AUTO_CREATE=true

# Warehouse address for reverse return pickups
SHIPROCKET_WAREHOUSE_NAME=FlashShop Fulfillment Center
SHIPROCKET_WAREHOUSE_ADDRESS=Plot 12, Logistics Park
SHIPROCKET_WAREHOUSE_CITY=Mumbai
SHIPROCKET_WAREHOUSE_STATE=Maharashtra
SHIPROCKET_WAREHOUSE_PINCODE=400001
SHIPROCKET_WAREHOUSE_PHONE=9800000000
SHIPROCKET_WAREHOUSE_EMAIL=logistics@flashshop.com
```

### Security Rules
- Never commit `backend/.env` or expose Shiprocket credentials/tokens in React (`frontend/`).
- The backend never logs passwords or Shiprocket JWT tokens.
- `POST /api/v1/shiprocket/auth` returns cache status and expiration timestamp only—never the raw token.

---

## 3. Authentication & Token Caching

Implemented in [`shiprocketService.js`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/backend/src/services/shiprocketService.js):
- Calls `POST /auth/login` against `SHIPROCKET_BASE_URL`.
- Caches the Bearer JWT in memory for 9.5 days (Shiprocket tokens expire after 10 days / 240 hours).
- Uses an in-flight promise lock to prevent concurrent login stampedes.
- Enforces 15-second request timeouts via `AbortController`, retries transient 5xx/429/network errors with backoff, and automatically refreshes the token once on HTTP `401`.

---

## 4. Shipment Creation, AWB & Courier Assignment Workflow

Implemented in [`shipmentOrchestrator.js`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/backend/src/services/shipmentOrchestrator.js):
1. **Automatic Trigger:** Upon successful order confirmation (`createCodOrder`, `confirmStripePayment`, `verifyRazorpayPayment`), if `SHIPROCKET_EMAIL`/`SHIPROCKET_PASSWORD` are set and `SHIPROCKET_AUTO_CREATE=true`, `createShipmentForOrder` runs with `throwOnError: false`.
   - If Shiprocket API is unreachable, the customer's paid/confirmed order is **never** rolled back or marked failed; `shipment.shipmentStatus` records `creation_failed` for admin retry.
2. **Idempotency:** Uses an atomic `Order.findOneAndUpdate` lock and `idempotencyKey` (`SR-<orderNumber>`) so retried requests never create duplicate Shiprocket orders.
3. **Package Metrics:** Computes total parcel weight (`weightKg`) and bounding box dimensions (`lengthCm`, `breadthCm`, `heightCm`) from `Product.shipping` metadata (defaulting safely when absent).
4. **Shiprocket Endpoints Called:**
   - `POST /orders/create/adhoc` → stores `shiprocketOrderId`, `shipmentId`.
   - `POST /courier/assign/awb` → stores `awbCode`, `courierName`, `courierCompanyId`, `trackingUrl`, `estimatedDeliveryDate`.
   - `POST /courier/generate/pickup` → stores `pickupStatus`, `pickupScheduledDate`, `pickupTokenNumber`.

---

## 5. Webhook Setup & Verification

### Important Shiprocket Callback URL Rule
Shiprocket rejects webhook callback URLs containing the words `shiprocket`, `kartrocket`, `sr`, or `kr`.
For live Shiprocket panel registration, FlashShop exposes an alias without restricted keywords alongside the standard route:

- **Recommended Live Shiprocket Webhook URL:** `https://<your-api-domain>/api/v1/webhooks/logistics` (or `/api/webhooks/logistics`)
- **Standard API Route (also supported for testing):** `POST /api/v1/shiprocket/webhook` (and `POST /api/shiprocket/webhook`)

### Configuration Steps in Shiprocket Panel
1. Go to **Settings → API → Webhooks**.
2. Enable the webhook toggle.
3. Set Callback URL to `https://<your-api-domain>/api/v1/webhooks/logistics`.
4. Set Security Token to the exact value of `SHIPROCKET_WEBHOOK_TOKEN` in `backend/.env`.
   - Shiprocket automatically sends this token in the **`x-api-key`** HTTP header.
   - FlashShop verifies `x-api-key` using constant-time `crypto.timingSafeEqual` and returns `401 Unauthorized` on mismatch.

---

## 6. REST API & Socket.IO Reference

### Shiprocket & Shipment Endpoints (`/api/v1/shiprocket` and `/api/shiprocket`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/webhook` | Webhook (`x-api-key`) | Receive real-time Shiprocket scan updates |
| `GET` | `/track/:orderId` | Owner / Agent / Admin | Get full order, shipment & 8-step milestone timeline |
| `POST` | `/refresh-tracking/:orderId` | Owner / Admin | Manual fallback tracking sync from Shiprocket API |
| `GET` | `/config` | Admin / Manager | Non-sensitive Shiprocket configuration status |
| `POST` | `/auth` | Admin / Manager | Verify or force-refresh Shiprocket auth token |
| `GET` | `/pickup-locations` | Admin / Manager | Fetch registered Shiprocket pickup warehouses |
| `GET` | `/serviceability` | Admin / Manager | Check courier availability & shipping rates |
| `GET` | `/shipping-rates` | Admin / Manager | Alias for `/serviceability` |
| `POST` | `/create-shipment` | Admin / Manager | Manually create or retry shipment for an order |
| `POST` | `/generate-awb` | Admin / Manager | Assign courier partner & generate AWB code |
| `POST` | `/schedule-pickup` | Admin / Manager | Schedule or reschedule courier pickup |
| `POST` | `/generate-label` | Admin / Manager | Generate shipping label PDF URL |
| `POST` | `/cancel-shipment` | Admin / Manager | Cancel eligible shipment (does not auto-refund) |
| `POST` | `/returns/:returnId/reverse-shipment` | Admin / Manager | Create Shiprocket reverse pickup for approved return |
| `POST` | `/returns/:returnId/refresh-tracking` | Owner / Admin | Refresh reverse pickup tracking from Shiprocket |

### Admin Shipment Endpoints (`/api/v1/admin` and `/api/admin`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/shipments` | Admin / Manager | Paginated, searchable, sortable shipments + 10 overview KPIs |
| `GET` | `/shipments/:orderId` | Admin / Manager | Detailed shipment, scans, and audit log view |

### Real-Time Socket.IO Events
- Event **`orderTrackingUpdated`** (plus `order:status`) is emitted to `order:<orderId>`, `user:<userId>`, and `staff` rooms whenever shipments are created, updated by webhook, manually refreshed, or cancelled.
- Room membership is strictly enforced in [`socketService.js`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/backend/src/services/socketService.js).

---

## 7. Frontend Workflows

- **Admin Panel (`/admin/shipments` & `/admin/shipments/:orderId`):**
  - 10 overview KPI cards, search/filter/sort table, Shiprocket auth verifier, courier rate & serviceability checker, manual shipment creation, AWB assignment, pickup scheduler, tracking refresh, and shipment cancellation.
- **Admin Returns (`/admin/returns`):**
  - One-click **Create Shiprocket Reverse Pickup** and **Refresh Reverse Tracking** for approved returns.
- **Customer Live Tracking (`/track-order/:orderId`):**
  - Displays Order ID, Order Date, Product details, Shipping address, Courier partner, AWB number, Estimated delivery date, Carrier tracking link, 8-step milestone timeline (plus exception banners), carrier scan logs, and real-time Socket.IO updates.

---

## 8. Testing Instructions

Run the Shiprocket unit & workflow integration suite (uses mocked HTTP transport so no live paid shipments are required):

```bash
npm run test:shiprocket
```

Also run the existing delivery, return, and build checks:

```bash
npm run test:delivery
npm run test:p2
npm run build
```

---

## 9. Deployment Notes

1. Add all `SHIPROCKET_*` variables to your Render / backend host environment settings.
2. Ensure WebSockets (`Socket.IO`) are enabled on your backend host (Render supports this natively).
3. Register `https://<your-backend-domain>/api/v1/webhooks/logistics` in Shiprocket's Webhook settings with `SHIPROCKET_WEBHOOK_TOKEN`.
