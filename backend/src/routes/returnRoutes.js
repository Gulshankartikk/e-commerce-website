import { Router } from 'express';
import * as ret from '../controllers/returnController.js';
import { protect, authorize } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = Router();
router.use(protect);

// Customer return & refund endpoints
router.get('/my', ret.getMyReturns);
router.get('/refunds/my', ret.getMyRefunds);
router.post('/', upload.array('images', 4), ret.createReturnRequest);
router.put('/:id/cancel', ret.cancelMyReturn);

// Admin & Manager return/refund management
router.get('/', authorize('admin', 'manager'), ret.getAllReturns);
router.get('/refunds/all', authorize('admin', 'manager'), ret.getAllRefunds);
router.put('/:id/review', authorize('admin', 'manager'), ret.reviewReturnRequest);
router.put('/:id/assign-pickup', authorize('admin', 'manager'), ret.assignReturnPickup);
router.put('/:id/received', authorize('admin', 'manager'), ret.markReturnReceived);
router.post('/:id/refund', authorize('admin', 'manager'), ret.initiateRefund);

export default router;
