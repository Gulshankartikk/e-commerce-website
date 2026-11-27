import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as delivery from '../controllers/deliveryController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: { success: false, message: 'Too many attempts. Try again in 15 minutes' },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { success: false, message: 'Too many OTP requests. Please wait before trying again' },
});

// Dedicated Delivery Agent auth
router.post('/auth/login', authLimiter, delivery.deliveryLogin);
router.post('/auth/register', authLimiter, delivery.deliveryRegister);

// Admin & Manager Dispatch Management
router.get('/admin/agents', protect, authorize('admin', 'manager'), delivery.getDeliveryAgents);
router.post('/admin/agents', protect, authorize('admin'), delivery.createDeliveryAgent);
router.post('/admin/assign', protect, authorize('admin', 'manager'), delivery.assignOrderToAgent);
router.get('/admin/assignments', protect, authorize('admin', 'manager'), delivery.getAllAssignments);

// OTP Endpoints (Agent or Admin/Manager for send; Agent only for verify)
router.post('/orders/:orderId/otp/send', protect, authorize('delivery_agent', 'admin', 'manager'), otpLimiter, delivery.sendDeliveryOtp);
router.post('/orders/:orderId/otp/verify', protect, authorize('delivery_agent'), otpLimiter, delivery.verifyDeliveryOtpAndComplete);

// Delivery Agent Operations
router.use(protect, authorize('delivery_agent'));
router.get('/profile', delivery.getAgentProfile);
router.put('/profile', delivery.updateAgentProfile);
router.get('/stats', delivery.getAgentStats);
router.get('/assignments', delivery.getAgentAssignments);
router.get('/assignments/:id', delivery.getAgentAssignmentById);
router.put('/assignments/:id/respond', delivery.respondToAssignment);
router.put('/orders/:orderId/status', delivery.updateDeliveryOrderStatus);
router.post('/orders/:orderId/location', delivery.updateDeliveryLocation);

export default router;
