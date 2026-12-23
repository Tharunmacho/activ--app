import { NativeModules } from 'react-native';
import api from './api';
import { errorText } from '../ui/data';

/**
 * Apple In-App Purchase (ios/Activ/ActivStore.swift).
 *
 *   POST /payment/order { store: 'apple' }   -> order + App Store product
 *   StoreKit payment sheet                   -> signed transaction
 *   POST /payment/apple/complete             -> server verifies and activates
 *   finish                                   -> only after the server accepted it
 *
 * A purchase that was interrupted anywhere stays "unfinished" on the phone and
 * is sent again by `recoverPurchases`.
 */
export interface AppStoreOrder { orderId: string; productId: string; appAccountToken: string; planName: string; displayPrice: string }
interface Signed { id: string; signed: string }

/** `errorText` reads any error without an HTTP response as "no connection"; ours say what happened. */
export const storeError = (message: string) => Object.assign(new Error(message), { appStore: true });
const NATIVE_CODES = ['STORE_UNAVAILABLE', 'PRODUCT_UNAVAILABLE', 'PURCHASE_FAILED'];
export const storeErrorText = (err: any, fallback: string): string =>
  ((err?.appStore || NATIVE_CODES.includes(err?.code)) && err?.message) || errorText(err, fallback);

const store = (): any => {
  const native = NativeModules.ActivStore;
  if (!native?.purchase) throw storeError('App Store payments are not available in this version. Please update ACTIV.');
  return native;
};

export async function createAppStoreOrder(input: {
  planId?: string; companyId?: string; applicationId?: string; upgrade?: boolean; commencementYear?: string;
}): Promise<AppStoreOrder> {
  const native = store();
  const res = await api.post('/payment/order', { ...input, store: 'apple' });
  const order = res?.data?.data || res?.data || {};
  // An older server would answer with a web order, which this phone cannot pay.
  if (!order?.orderId || !order?.productId || !order?.appAccountToken) throw storeError('App Store payments are not ready yet. Please try again later.');
  const product = await native.product(order.productId);
  if (!product?.displayPrice) throw storeError('This plan is not available in the App Store right now. Please contact the ACTIV office.');
  return {
    orderId: String(order.orderId), productId: String(order.productId), appAccountToken: String(order.appAccountToken),
    planName: String(order.planName || ''), displayPrice: String(product.displayPrice),
  };
}

const confirm = async (transaction: Signed) => {
  await api.post('/payment/apple/complete', { transaction: transaction.signed });
  await store().finish(transaction.id);
};

export async function payWithAppStore(order: AppStoreOrder): Promise<'paid' | 'pending' | 'cancelled'> {
  const result = await store().purchase(order.productId, order.appAccountToken);
  if (result?.status === 'cancelled') return 'cancelled';
  if (result?.status !== 'purchased' || !result?.transaction?.signed) return 'pending';
  try { await confirm(result.transaction); }
  catch (err: any) {
    if (err?.response?.data?.message && Number(err.response.status) < 500) throw err;
    throw storeError('Your payment went through, but ACTIV could not confirm it yet. Please try again. You will not be charged twice.');
  }
  return 'paid';
}

/**
 * Send any purchase the server has not confirmed. `waiting` is true when one
 * may still belong to this member, so nobody is asked to pay twice.
 */
export async function recoverPurchases(): Promise<{ recovered: number; waiting: boolean }> {
  const list: Signed[] = (await store().unfinished()) || [];
  let recovered = 0;
  let waiting = false;
  for (const transaction of list) {
    try { await confirm(transaction); recovered += 1; }
    catch (err: any) {
      // Refused for good (another member's, refunded or a test payment); anything else is retried.
      if (![400, 403, 404].includes(Number(err?.response?.status))) waiting = true;
    }
  }
  return { recovered, waiting };
}
