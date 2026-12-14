import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must contain at least 8 characters.'),
});

export const requestResetSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, 'Valid reset token is required.'),
  newPassword: z.string().min(8, 'New password must contain at least 8 characters.'),
  email: z.string().trim().email('Valid email is required.').optional(),
});

export const billStatusSchema = z.object({
  status: z.enum(['Pending', 'Paid', 'Failed', 'Cancelled']),
  paymentMethod: z.string().trim().max(120).optional(),
});

export const verifyPaymentSchema = z
  .object({
    orderId: z.string().trim().min(1).optional(),
    razorpay_order_id: z.string().trim().min(1).optional(),
    paymentId: z.string().trim().min(1).optional(),
    razorpay_payment_id: z.string().trim().min(1).optional(),
    signature: z.string().trim().min(1).optional(),
    razorpay_signature: z.string().trim().min(1).optional(),
    paymentMethod: z.string().trim().max(120).optional(),
    currency: z.string().trim().max(10).optional(),
    amount: z.union([z.number(), z.string()]).optional(),
  })
  .passthrough();

export const knowledgeQuerySchema = z.object({
  question: z.string().trim().min(2, 'Question must be at least 2 characters.').max(1000),
  limit: z.coerce.number().int().min(1).max(20).optional(),
  mode: z.enum(['hybrid', 'hybrid_weighted', 'rrf', 'semantic', 'dense', 'bm25', 'keyword', 'vector']).optional(),
});
