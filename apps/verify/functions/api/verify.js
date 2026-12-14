/**
 * Cloudflare Pages Function: /api/verify
 * Securely verifies Nova Green Zest (Pvt) Ltd. official payment receipts (?r=&p=)
 * AND official legal investment agreements (?a=&p=) against Supabase.
 */

import worker from '../../public/_worker.js';

export async function onRequestGet(context) {
  return worker.fetch(context.request, context.env);
}
