# FLASHSHOP — AI-Powered E-Commerce & Live Delivery Platform

A production-grade, full-stack MERN e-commerce platform powered by **Google Gemini AI**, featuring **Order Dispatch & Socket.IO Live GPS Tracking**, **OTP-Verified Deliveries**, **Return & Refund Management**, **Smart Shopping & Personalization**, **Production RAG with Verified Citations**, and an **Automated LLM Evaluation Framework**.

---

## 🔗 Live Production Deployments

| Service | Environment | Direct URL | Status |
|---|---|---|---|
| 🛍️ **Storefront** | **Vercel** | [https://e-commerce-website-seven-steel.vercel.app](https://e-commerce-website-seven-steel.vercel.app) | 🟢 **Live & Operational** |
| ⚙️ **REST API** | **Render** | [https://e-commerce-website-4-zrlh.onrender.com](https://e-commerce-website-4-zrlh.onrender.com) | 🟢 **Live & Connected to MongoDB Atlas** |
| 🩺 **API Health Check** | **Render** | [https://e-commerce-website-4-zrlh.onrender.com/api/health](https://e-commerce-website-4-zrlh.onrender.com/api/health) | 🟢 **200 OK** |
| 📦 **GitHub Repository** | **GitHub** | [https://github.com/Gulshankartikk/e-commerce-website](https://github.com/Gulshankartikk/e-commerce-website) | 🟢 **Production Monorepo** |

---

## 👥 Demo Accounts (1-Click Login Ready)

Pre-seeded credentials are available via `npm run seed`. Use the **1-Click Multi-User Quick Login** on `/login` (or `/delivery/login` for couriers):

| Role | Email | Password | Portal & Capabilities |
|---|---|---|---|
| **🛍️ Customer** | `demo@flashshop.com` | `Demo@12345` | Storefront, Smart Wishlist, 4-Product Compare, Checkout, Live Order Tracking (`/track-order/:id`), Returns & Refunds (`/dashboard/returns`), Grounded AI Copilot |
| **👑 Admin** | `admin@flashshop.com` | `Admin@12345` | Full admin panel (`/admin`), Order Dispatch & Agent Assignment, Return/Refund Ledger, Advanced Coupons, AI RAG & Evals (`/admin/evals`) |
| **👔 Manager** | `manager@flashshop.com` | `Manager@12345` | Analytics, catalog CRUD, order status & delivery dispatch, return review & refunds, review moderation, AI evals |
| **🏪 Seller** | `seller@flashshop.com` | `Seller@12345` | Dedicated Seller product & stock management inside `/admin/products` |
| **🚚 Delivery Agent** | `agent@flashshop.com` | `Agent@12345` | Dedicated Courier Portal (`/delivery/login` → `/delivery`), accept/reject dispatches, live Browser GPS streaming, OTP delivery verification |

> 🏷️ **Demo Coupons:** `WELCOME10` (10% off on ₹999+, max ₹500) · `FREESHIP` (Free standard shipping on ₹499+)

---

## ✨ Core Features

### 🚚 Order Dispatch, Delivery Partner Portal & Live Tracking
- **Dedicated Delivery Agent Portal (`/delivery/login` & `/delivery`):** Role-guarded dashboard for `delivery_agent` users with daily & lifetime KPIs, vehicle/pincode profile management, online availability toggle, and assignment queues (`Pending`, `Active`, `History`).
- **Assignment Workflow & Privacy Guard:** Couriers can accept or reject assignments (rejection requires a reason). Customer phone numbers are masked while `assignment-pending` or post-delivery and revealed only during active delivery windows (`assignment-accepted`, `out-for-delivery`, `delivery-rescheduled`).
- **Validated Order Lifecycle State Machine:** Enforces valid transitions across `pending → confirmed → processing → packed → dispatched → out-for-delivery → delivered` plus `delivery-failed`, `delivery-rescheduled`, `cancelled`, `return-requested`, `returned`, and `refunded`.
- **OTP-Based Delivery Verification:** Generates a cryptographically random 6-digit OTP when an order moves to `out-for-delivery`, stores it as an HMAC-SHA256 hash with a 15-minute expiry, 5-attempt limit, and 60-second resend cooldown, and delivers it via email + in-app notification. Orders cannot be marked `delivered` without verified OTP confirmation.
- **Authenticated Socket.IO Live Tracking (`/track-order/:id`):**
  - JWT handshake authentication and strict room authorization (`order:<orderId>` restricted to order owner, assigned agent, admin, and manager).
  - Delivery agents stream live browser Geolocation coordinates (`delivery:location`), persisted in `DeliveryLocation`, updating customer route maps, Haversine ETA, and status timelines in real time.
  - Tracking automatically closes and emits `tracking:stopped` upon OTP-verified delivery.

### 📦 Shiprocket Automated Shipping, AWB & Webhook Tracking
- **Official Shiprocket API v2 & Built-in Demo Mode:** Automatic JWT authentication with 9.5-day token caching, timeout/retry resilience, auto pickup-location resolution, non-blocking post-payment shipment creation (`orders/create/adhoc`, `courier/assign/awb`, `courier/generate/pickup`), and `SHIPROCKET_DEMO_MODE=true` for instant local/sandbox shipments without external credentials.
- **Admin Shipment Management (`/admin/shipments`):** 10 shipment analytics cards, courier serviceability & rate comparison, manual shipment creation/retry, AWB assignment, pickup scheduling, label generation, tracking refresh, and shipment cancellation.
- **Webhook & Real-Time Sync:** `x-api-key`-verified Shiprocket webhook receiver (`POST /api/v1/webhooks/logistics` & `POST /api/v1/shiprocket/webhook`) with scan deduplication, out-of-order protection, email/in-app milestone notifications, and Socket.IO `orderTrackingUpdated` broadcasts.
- **Reverse Return Pickups:** Create and track Shiprocket reverse pickup shipments (`orders/create/return`) directly from `/admin/returns` while keeping return and refund statuses strictly separated. See [`SHIPROCKET_INTEGRATION.md`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/SHIPROCKET_INTEGRATION.md).

### 💳 Multi-Gateway Checkout & UPI QR Payments
- **Razorpay, Stripe, Direct UPI / Card / NetBanking & COD:** Supports live gateway checkouts plus built-in Demo/Sandbox authorization flows (`PAYMENT_DEMO_MODE`).
- **Scannable UPI QR Code (`UpiQrCard`):** Both **UPI** (toggle between *Scan UPI QR Code* and *Enter UPI ID / VPA*) and **Razorpay Checkout** display a scannable `upi://pay` QR code compatible with GPay, PhonePe, Paytm, and BHIM, alongside Razorpay's native UPI QR block.

### ↩️ Return & Refund Management
- **Customer Workflow (`/dashboard/orders/:id` & `/dashboard/returns`):** Submit return requests for `delivered` orders within the 15-day return window with reason selection, description, and up to 4 image uploads; cancel eligible pending requests; track pickup & refund progress.
- **Refund Policy Enforcement:** ₹0 fee for defective, damaged, or wrong items; ₹100 reverse-shipping deduction for voluntary buyer-remorse returns.
- **Admin Workflow (`/admin/returns`):** Review requests (approve/reject with reason), assign delivery agents for return pickup, mark items received & restock inventory, and execute refunds via Stripe, Razorpay, or COD transfer with duplicate-refund prevention (`Refund` ledger).

### 🛍️ Advanced Shopping & Personalization
- **Smart Wishlist (`/wishlist`):** Captures baseline price and stock on add to surface **Price Drop Alerts** and **Back-in-Stock Alerts**, with one-click **Move to Cart**.
- **2–4 Product Comparison (`/compare`):** Responsive comparison matrix supporting up to 4 products, **"Highlight differences only"** toggle, **Best Price** / **Top Rating** badges, and AI Executive Comparison Verdict.
- **Verified Purchase Reviews (`/product/:slug`):** Enforces a `delivered` order before posting a review, displays **✓ Verified Purchase** badges, 5★-to-1★ rating distribution bars, image uploads, and Helpful/Unhelpful votes.
- **Recently Viewed & Privacy Controls (`/dashboard/recently-viewed`):** Tracks authenticated browsing history with individual entry removal and full history clear controls.
- **Personalized Recommendations:** Homepage **Recommended for you** carousel (scored from browsing history, past orders, and popularity) and product-page **Frequently bought together** co-occurrence recommendations.
- **Advanced Coupon Engine (`/admin/coupons` & `/cart`):** Supports `percent`, `flat`, and `free_shipping` coupons; `all`, `category`, and `product` scopes; start/expiry dates; minimum eligible subtotal; max discount cap; global usage limits; and per-user redemption limits.

### 🧠 Production RAG, Verified Citations & Automated Evals
- **Dual-Mode Semantic Vector Search:** Embeds canonical store policies, FAQs, warranty terms, and product technical manuals with Google's `gemini-embedding-001` (768-d), querying MongoDB Atlas `$vectorSearch` with hybrid cosine + lexical fallback.
- **Server-Side Citation Validation & Policy Links:** Verifies chunk IDs and verbatim snippets server-side, stripping fabricated citations. Interactive citation cards link directly to `/policies/returns`, `/policies/shipping`, `/policies/warranty`, `/policies/payments`, and product pages.
- **Automated Evaluation Suite (`/admin/evals`):** Evaluates a 17-case benchmark (`v1.2.0`) across Recall@k, MRR, Citation Precision/Coverage, Faithfulness, Answer Correctness, Abstention Accuracy, Latency, and USD Cost with CI Quality Gate assertions.

---

## 🏗️ System Architecture & Database Models

```mermaid
flowchart TD
    Client["Customer / Admin / Courier Browser\n(React 18 + Redux Toolkit + Socket.IO Client)"] -->|"REST API + JWT"| API["Express.js REST API\n(/api/v1/* + Rate Limiting + RBAC)"]
    Client <-->|"Authenticated WebSocket\n(order:join, delivery:location)"| IO["Socket.IO Server\n(JWT Handshake + Room Auth)"]

    API --> Services["Services Layer\n(deliveryService, otpService, recommendationService,\ngeminiService, retrievalService, citationValidator)"]
    IO --> Services

    Services --> DB[("MongoDB Atlas\nUser, Product, Category, Brand, Cart, Wishlist,\nOrder, DeliveryAgent, DeliveryAssignment, DeliveryLocation,\nReturnRequest, Refund, Coupon, Review, Notification,\nKnowledgeDocument, KnowledgeChunk, AIEvalRun")]
    Services --> Gemini["Google Gemini API\n(gemini-4-hydrogen / gemini-3.5-flash-lite & gemini-embedding-001)"]
    Services --> Gateways["Payment & Media Gateways\n(Stripe, Razorpay, Cloudinary, Nodemailer)"]
```

---

## 🔌 REST API & Socket.IO Reference

### Key REST Endpoints (`/api/v1`)

| Domain | Endpoints |
|---|---|
| **Auth & History** | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `PUT /auth/profile`, `PUT /auth/change-password`, `POST /auth/forgot-password`, `POST /auth/reset-password/:token`, `DELETE /auth/recently-viewed/:productId`, `DELETE /auth/recently-viewed` |
| **Catalog & AI Recs** | `GET /products`, `GET /products/home`, `GET /products/suggestions`, `GET /products/recommendations`, `GET /products/:slug`, `POST/PUT/DELETE /products` |
| **Cart & Coupons** | `GET/POST/DELETE /cart`, `PUT /cart/:itemId`, `PUT /cart/:itemId/save-for-later`, `POST/DELETE /cart/coupon`, `GET/POST/PUT/DELETE /coupons` |
| **Wishlist** | `GET /wishlist`, `POST /wishlist/:productId`, `POST /wishlist/:productId/move-to-cart` |
| **Orders & Tracking** | `POST /orders`, `GET /orders/my`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/tracking`, `GET /orders/:id/invoice`, `PUT /orders/:id/cancel`, `PUT /orders/:id/status` |
| **Delivery & OTP** | `POST /delivery/auth/login`, `POST /delivery/auth/register`, `GET/PUT /delivery/profile`, `GET /delivery/stats`, `GET /delivery/assignments`, `PUT /delivery/assignments/:id/respond`, `PUT /delivery/orders/:orderId/status`, `POST /delivery/orders/:orderId/location`, `POST /delivery/orders/:orderId/otp/send`, `POST /delivery/orders/:orderId/otp/verify`, `GET/POST /delivery/admin/agents`, `POST /delivery/admin/assign`, `GET /delivery/admin/assignments` |
| **Returns & Refunds** | `POST /returns`, `GET /returns/my`, `PUT /returns/:id/cancel`, `GET /returns/refunds/my`, `GET /returns`, `GET /returns/refunds/all`, `PUT /returns/:id/review`, `PUT /returns/:id/assign-pickup`, `PUT /returns/:id/received`, `POST /returns/:id/refund` |
| **Reviews** | `GET /reviews/product/:productId`, `POST /reviews`, `POST /reviews/:id/vote`, `PUT/DELETE /reviews/:id`, `GET /reviews/admin`, `PUT /reviews/:id/approve` |
| **AI & Evals** | `POST /ai/chat`, `POST /ai/compare`, `GET/POST /ai/review-summary/:productId`, `GET/DELETE /ai/history`, `GET /admin/rag/documents`, `POST /admin/rag/reindex`, `GET /admin/rag/evals`, `POST /admin/rag/evals/trigger` |

### Socket.IO Events (`/socket.io`)
- **Handshake Auth:** Requires JWT via `socket.handshake.auth.token`, `Authorization: Bearer ...`, or `token` cookie.
- **Client → Server:** `order:join` (verified against order owner, assigned agent, or admin/manager), `order:leave`, `delivery:location` (verified assigned agent during `dispatched` / `out-for-delivery`).
- **Server → Client:** `order:status`, `delivery:location-update`, `tracking:stopped`, `assignment:new`, `delivery:assignment-response`.

---

## 🛠️ Tech Stack

- **Frontend:** React 18, Vite 6, Tailwind CSS, Redux Toolkit, React Router v7, Socket.IO Client, Framer Motion, Lucide Icons (`react-icons/lu`), Recharts, Swiper
- **Backend:** Node.js, Express.js, MongoDB (Mongoose), Socket.IO, JSON Web Tokens (JWT), bcryptjs, Multer, PDFKit, Nodemailer
- **Payments & Storage:** Stripe, Razorpay, Cloudinary (with local `/uploads` fallback)
- **AI & RAG:** Google Gemini API (`gemini-4-hydrogen` primary with `gemini-3.5-flash-lite` / `gemini-3.8-flash` / `gemini-flash-latest` fallback, `gemini-embedding-001`), MongoDB Atlas Vector Search with in-memory chunk caching

---

## 🚀 Local Development Setup

### 1. Prerequisites
- **Node.js 18+** and **npm**
- **MongoDB** (Atlas URI or local `mongodb://127.0.0.1:27017/flashshop`)

### 2. Environment Variables
Copy the example templates without committing real credentials:
- Backend template: [`backend/.env.example`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/backend/.env.example) → `backend/.env`
  - Key variables: `PORT`, `NODE_ENV`, `CLIENT_URL`, `MONGODB_URI` (or `MONGO_URI`), `JWT_SECRET`, `OTP_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL`, `ATLAS_VECTOR_INDEX_NAME`, optional `CLOUDINARY_*`, `SMTP_*`, `STRIPE_*`, `RAZORPAY_*`.
- Frontend template: [`frontend/.env.example`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/frontend/.env.example) → `frontend/.env`
  - Key variables: `VITE_API_URL` (`/api/v1` in dev), `VITE_SOCKET_URL` (optional override), `VITE_GOOGLE_MAPS_API_KEY` (optional; falls back to OpenStreetMap embed when unset), `VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_RAZORPAY_KEY_ID`.

### 3. Install, Seed & Start
```bash
# Install root, backend, and frontend dependencies
npm run install:all

# Seed products, multi-role demo accounts (including delivery agent), reviews, and coupons
npm run seed

# Chunk, embed (768-d), and ingest RAG knowledge documents
npm run rag:ingest

# Run backend (port 5000) and frontend (port 5173) concurrently
npm run dev
```

- **Storefront:** [http://localhost:5173](http://localhost:5173)
- **Admin / Seller Panel:** [http://localhost:5173/admin](http://localhost:5173/admin)
- **Delivery Partner Portal:** [http://localhost:5173/delivery/login](http://localhost:5173/delivery/login)
- **Backend Health Check:** [http://localhost:5000/api/health](http://localhost:5000/api/health)

---

## 🧪 Testing & Build Verification

| Command | Scope |
|---|---|
| `npm run test:delivery` | Priority 1 unit tests: order workflow state machine, customer contact privacy masking, 6-digit OTP HMAC verification/expiry/attempts, Socket.IO room authorization, GPS ETA math (**7/7 passed**) |
| `npm run test:p2` | Priority 2 unit tests: 15-day return eligibility, voluntary vs. defective return deductions, category/product/free-shipping coupons, start-date & per-user limits (**4/4 passed**) |
| `npm run test:shiprocket` | Shiprocket integration suite: auth token caching & 401 refresh, package dimensions, idempotent shipment/AWB/pickup creation, downtime resilience, webhook `x-api-key` verification & deduplication, cancellation, reverse return pickups, demo modes (**12/12 passed**) |
| `npm run test:unit` | RAG chunking, 768-d embeddings, cosine similarity, prompt-injection sanitization, citation integrity, and MongoDB RAG retrieval (**8/8 passed**) |
| `npm run test:api` | End-to-end REST API & multi-user integration tests against running backend (`http://127.0.0.1:5000`) |
| `npm run test:evals` | Automated LLM RAG benchmark & Quality Gate evaluation |
| `npm run build` | Production Vite SPA build (`frontend/dist`) |

---

## 🌐 Deployment Architecture

- **Frontend (Vercel):** Configured via [`vercel.json`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/vercel.json) and [`frontend/vercel.json`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/frontend/vercel.json) with SPA rewrites and `/api/*` + `/uploads/*` proxy rules to Render.
- **Backend (Render):** Configured via [`render.yaml`](file:///c:/Users/kg872/Desktop/Ecommerce%20Website/render.yaml) running `node server.js` with health check `/api/health` and WebSocket support for Socket.IO.

---

## 📄 License
MIT License. Developed for the FLASHSHOP e-commerce ecosystem.
