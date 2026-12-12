import { Router } from 'express';
import {
  createBill,
  createCheckoutOrder,
  generateMonthlyBills,
  getTaxInvoiceData,
  handlePaymentWebhook,
  listBills,
  residentBills,
  updateBillStatus,
  verifyCheckoutPayment,
} from '../controllers/billController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { billStatusSchema, verifyPaymentSchema } from '../validation/schemas.js';

const router = Router();

// Verified payment gateway webhook (signature checked against raw request body in handlePaymentWebhook).
router.post('/webhook', handlePaymentWebhook);

router.use(authenticate);
router.get('/', listBills);
router.get('/resident/:residentId', residentBills);
router.get('/:id/tax-invoice', getTaxInvoiceData);
router.post('/:id/create-order', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'RESIDENT'), createCheckoutOrder);
router.post('/:id/verify-payment', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'RESIDENT'), validate(verifyPaymentSchema), verifyCheckoutPayment);
router.post('/', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'), createBill);
router.post('/monthly-generate', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN'), generateMonthlyBills);
// Only authorized administrators can manually alter payment status (residents must pay via verified checkout).
router.patch('/:id/status', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN'), validate(billStatusSchema), updateBillStatus);

export default router;
