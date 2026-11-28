import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as shiprocket from '../controllers/shiprocketController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = Router();

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many webhook requests' },
});

// Public webhook endpoint (authenticated via Shiprocket x-api-key header)
router.post('/webhook', webhookLimiter, shiprocket.handleShiprocketWebhook);

// Protected endpoints
router.use(protect);

// Customer + Staff tracking & manual refresh
router.get('/track/:orderId', shiprocket.getShiprocketTracking);
router.post('/refresh-tracking/:orderId', shiprocket.refreshTracking);
router.post('/returns/:returnId/refresh-tracking', shiprocket.refreshReverseTracking);

// Admin & Manager operations
router.use(authorize('admin', 'manager'));
router.get('/config', shiprocket.getShiprocketStatusConfig);
router.post('/auth', shiprocket.verifyShiprocketAuth);
router.get('/pickup-locations', shiprocket.listPickupLocations);
router.get('/serviceability', shiprocket.getServiceabilityAndRates);
router.get('/shipping-rates', shiprocket.getServiceabilityAndRates);
router.post('/create-shipment', shiprocket.createShipment);
router.post('/generate-awb', shiprocket.generateAwb);
router.post('/schedule-pickup', shiprocket.schedulePickup);
router.post('/generate-label', shiprocket.generateLabel);
router.post('/cancel-shipment', shiprocket.cancelShipment);
router.post('/returns/:returnId/reverse-shipment', shiprocket.createReverseShipment);
router.get('/admin/shipments', shiprocket.getAdminShipments);
router.get('/admin/shipments/:orderId', shiprocket.getAdminShipmentByOrder);

export default router;
