/**
 * Centralized Shiprocket REST API Service (Official API v2: https://apidocs.shiprocket.in/)
 *
 * Security & Reliability guarantees:
 * - Reads credentials exclusively from backend environment variables.
 * - Never logs passwords, raw credentials, or JWT auth tokens.
 * - Caches auth token in memory with proactive expiry refresh + concurrent stampede lock.
 * - Handles timeouts via AbortController and retries transient 5xx / 429 / network failures.
 * - Transparently re-authenticates once on HTTP 401 token expiry.
 */

const DEFAULT_BASE_URL = 'https://apiv2.shiprocket.in/v1/external';
const DEFAULT_TIMEOUT_MS = 15000;
const TOKEN_TTL_MS = 9.5 * 24 * 60 * 60 * 1000; // Shiprocket tokens last 10 days; refresh proactively at 9.5 days
const MAX_RETRIES = 2;

let tokenCache = {
  token: null,
  obtainedAt: 0,
  expiresAt: 0,
};

let inFlightAuthPromise = null;
let customTransport = null; // Test injection hook for unit/integration suites

export class ShiprocketError extends Error {
  constructor(message, { statusCode = 502, code = 'SHIPROCKET_ERROR', retryable = false, details = null } = {}) {
    super(message);
    this.name = 'ShiprocketError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
  }
}

/**
 * Validate Shiprocket environment configuration without exposing secret values.
 */
export function getShiprocketConfig() {
  const email = (process.env.SHIPROCKET_EMAIL || '').trim();
  const password = process.env.SHIPROCKET_PASSWORD || '';
  const baseUrl = (process.env.SHIPROCKET_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const pickupLocation = (process.env.SHIPROCKET_PICKUP_LOCATION || 'Primary').trim();
  const pickupPincode = (process.env.SHIPROCKET_PICKUP_PINCODE || process.env.SHIPROCKET_WAREHOUSE_PINCODE || '400001').trim();
  const webhookToken = (process.env.SHIPROCKET_WEBHOOK_TOKEN || '').trim();
  const autoCreate = String(process.env.SHIPROCKET_AUTO_CREATE ?? 'true').toLowerCase() !== 'false';

  const configured = Boolean(email && password);
  return {
    configured,
    email,
    password,
    baseUrl,
    pickupLocation,
    pickupPincode,
    webhookToken,
    autoCreate,
  };
}

/** Clear cached token (used on 401 or in tests). */
export function resetShiprocketAuthCache() {
  tokenCache = { token: null, obtainedAt: 0, expiresAt: 0 };
  inFlightAuthPromise = null;
}

/** Allow test suites to inject a mock HTTP transport. Pass null to restore native fetch. */
export function setShiprocketTransport(transportFn) {
  customTransport = transportFn;
}

function isTokenCacheValid() {
  return Boolean(tokenCache.token && Date.now() < tokenCache.expiresAt);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Execute an HTTP call to Shiprocket with timeout and retry support.
 */
async function executeHttp(url, { method = 'GET', headers = {}, body = null, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const transport = customTransport || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await transport(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...headers,
      },
      body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const rawText = await response.text();
    let data = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { message: rawText };
      }
    }

    return { ok: response.ok, status: response.status, data };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ShiprocketError('Shiprocket API request timed out', {
        statusCode: 504,
        code: 'SHIPROCKET_TIMEOUT',
        retryable: true,
      });
    }
    throw new ShiprocketError(`Shiprocket network error: ${err.message}`, {
      statusCode: 503,
      code: 'SHIPROCKET_NETWORK_ERROR',
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Authenticate with Shiprocket POST /auth/login and cache the token.
 * Safe against concurrent refresh stampedes.
 */
export async function authenticateShiprocket({ forceRefresh = false } = {}) {
  if (!forceRefresh && isTokenCacheValid()) {
    return {
      token: tokenCache.token,
      cached: true,
      expiresAt: new Date(tokenCache.expiresAt).toISOString(),
    };
  }

  if (inFlightAuthPromise && !forceRefresh) {
    return inFlightAuthPromise;
  }

  const config = getShiprocketConfig();
  if (!config.configured) {
    throw new ShiprocketError('Shiprocket credentials are not configured in backend environment', {
      statusCode: 503,
      code: 'SHIPROCKET_NOT_CONFIGURED',
      retryable: false,
    });
  }

  inFlightAuthPromise = (async () => {
    let lastErr = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await executeHttp(`${config.baseUrl}/auth/login`, {
          method: 'POST',
          body: { email: config.email, password: config.password },
        });

        if (!res.ok || !res.data?.token) {
          const msg = res.data?.message || `Shiprocket authentication failed (${res.status})`;
          const retryable = res.status >= 500 || res.status === 429;
          throw new ShiprocketError(msg, {
            statusCode: res.status === 401 || res.status === 403 ? 401 : 502,
            code: 'SHIPROCKET_AUTH_FAILED',
            retryable,
            details: res.data,
          });
        }

        const now = Date.now();
        tokenCache = {
          token: res.data.token,
          obtainedAt: now,
          expiresAt: now + TOKEN_TTL_MS,
        };

        return {
          token: tokenCache.token,
          cached: false,
          expiresAt: new Date(tokenCache.expiresAt).toISOString(),
        };
      } catch (err) {
        lastErr = err;
        if (!err.retryable || attempt === MAX_RETRIES) break;
        await sleep(350 * (attempt + 1));
      }
    }
    throw lastErr;
  })();

  try {
    return await inFlightAuthPromise;
  } finally {
    inFlightAuthPromise = null;
  }
}

/**
 * Perform an authenticated Shiprocket API request with automatic token injection,
 * 401 token regeneration, and retry on transient failures.
 */
export async function shiprocketRequest(endpoint, { method = 'GET', body = null, query = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const config = getShiprocketConfig();
  if (!config.configured) {
    throw new ShiprocketError('Shiprocket credentials are not configured', {
      statusCode: 503,
      code: 'SHIPROCKET_NOT_CONFIGURED',
      retryable: false,
    });
  }

  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  let url = `${config.baseUrl}${normalizedPath}`;
  if (query && typeof query === 'object') {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') params.append(k, String(v));
    }
    const qs = params.toString();
    if (qs) url += `${url.includes('?') ? '&' : '?'}${qs}`;
  }

  let authRetried = false;
  let lastError = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const { token } = await authenticateShiprocket({ forceRefresh: authRetried });
      const res = await executeHttp(url, {
        method,
        headers: { Authorization: `Bearer ${token}` },
        body,
        timeoutMs,
      });

      if (res.status === 401 && !authRetried) {
        authRetried = true;
        resetShiprocketAuthCache();
        continue;
      }

      if (!res.ok) {
        const errMsg =
          res.data?.message ||
          (res.data?.errors ? JSON.stringify(res.data.errors) : `Shiprocket API error (${res.status})`);
        const retryable = res.status >= 500 || res.status === 429;
        throw new ShiprocketError(errMsg, {
          statusCode: res.status >= 400 && res.status < 500 ? res.status : 502,
          code: 'SHIPROCKET_API_ERROR',
          retryable,
          details: res.data,
        });
      }

      return res.data;
    } catch (err) {
      lastError = err;
      if (!err.retryable || attempt === MAX_RETRIES) break;
      await sleep(400 * (attempt + 1));
    }
  }

  throw lastError;
}

/* ---------------- Official Shiprocket Endpoints ---------------- */

export async function getPickupLocations() {
  return shiprocketRequest('/settings/company/pickup', { method: 'GET' });
}

export async function checkCourierServiceability({
  pickupPostcode,
  deliveryPostcode,
  weight = 0.5,
  cod = 0,
  declaredValue,
  length,
  breadth,
  height,
  isReturn = 0,
}) {
  return shiprocketRequest('/courier/serviceability/', {
    method: 'GET',
    query: {
      pickup_postcode: pickupPostcode,
      delivery_postcode: deliveryPostcode,
      weight,
      cod,
      declared_value: declaredValue,
      length,
      breadth,
      height,
      is_return: isReturn,
    },
  });
}

export async function createAdhocShiprocketOrder(orderPayload) {
  return shiprocketRequest('/orders/create/adhoc', {
    method: 'POST',
    body: orderPayload,
  });
}

export async function assignShiprocketAwb({ shipmentId, courierId }) {
  const payload = { shipment_id: Number(shipmentId) || shipmentId };
  if (courierId) payload.courier_id = Number(courierId) || courierId;
  return shiprocketRequest('/courier/assign/awb', {
    method: 'POST',
    body: payload,
  });
}

export async function scheduleShiprocketPickup({ shipmentIds, pickupDate }) {
  const ids = Array.isArray(shipmentIds) ? shipmentIds : [shipmentIds];
  const payload = {
    shipment_id: ids.map((id) => Number(id) || id),
  };
  if (pickupDate) payload.pickup_date = Array.isArray(pickupDate) ? pickupDate : [pickupDate];
  return shiprocketRequest('/courier/generate/pickup', {
    method: 'POST',
    body: payload,
  });
}

export async function generateShiprocketLabel({ shipmentIds }) {
  const ids = Array.isArray(shipmentIds) ? shipmentIds : [shipmentIds];
  return shiprocketRequest('/courier/generate/label', {
    method: 'POST',
    body: { shipment_id: ids.map((id) => Number(id) || id) },
  });
}

export async function generateShiprocketManifest({ shipmentIds }) {
  const ids = Array.isArray(shipmentIds) ? shipmentIds : [shipmentIds];
  return shiprocketRequest('/manifests/generate', {
    method: 'POST',
    body: { shipment_id: ids.map((id) => Number(id) || id) },
  });
}

export async function trackShiprocketByAwb(awbCode) {
  return shiprocketRequest(`/courier/track/awb/${encodeURIComponent(awbCode)}`, {
    method: 'GET',
  });
}

export async function trackShiprocketByShipmentId(shipmentId) {
  return shiprocketRequest(`/courier/track/shipment/${encodeURIComponent(shipmentId)}`, {
    method: 'GET',
  });
}

export async function cancelShiprocketOrders(shiprocketOrderIds) {
  const ids = Array.isArray(shiprocketOrderIds) ? shiprocketOrderIds : [shiprocketOrderIds];
  return shiprocketRequest('/orders/cancel', {
    method: 'POST',
    body: { ids: ids.map((id) => Number(id) || id) },
  });
}

export async function cancelShiprocketShipmentAwbs(awbs) {
  const list = Array.isArray(awbs) ? awbs : [awbs];
  return shiprocketRequest('/orders/cancel/shipment/awbs', {
    method: 'POST',
    body: { awbs: list.map(String) },
  });
}

export async function createShiprocketReturnOrder(returnPayload) {
  return shiprocketRequest('/orders/create/return', {
    method: 'POST',
    body: returnPayload,
  });
}
