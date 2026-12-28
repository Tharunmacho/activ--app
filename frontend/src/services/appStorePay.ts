import { useEffect, useState } from 'react';
import { Alert, AppState, NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';
import { errorText, money } from '../ui/data';
import { paysWithAppStore } from '../config/storeFeatures';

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

/* ------------------------------------------------------------------- prices
 *
 * The App Store sets its own price for a product, taxes included, so it is not
 * the association's fee. On iPhone the fee is only ever used to name the product.
 */
export const PRICE_LOADING = 'Loading price…';
export const PRICE_AT_CHECKOUT = 'Price shown at checkout';
export const STORE_PRICE_NOTE = 'App Store price, including taxes.';
export const APPLE_RECEIPT = 'See your Apple receipt';

/** Must match `productIdFor` in backend/src/modules/payment/appleTransaction.js. */
export const storeProductId = (planId: string, fee: number, kind: 'membership' | 'company' = 'membership'): string =>
  `activ.${kind}.${String(planId || '').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.${Number(fee)}`;

/** Apple's price for a product, already formatted; '' when it cannot be read. */
export async function storePrice(productId: string): Promise<string> {
  try {
    const native = NativeModules.ActivStore;
    if (typeof native?.product !== 'function') return '';
    return String((await native.product(productId))?.displayPrice || '');
  } catch { return ''; }
}

type PricedPlan = { key: string; price: number };

/**
 * The price to print for a plan: the server's on Android, Apple's on iPhone.
 * `known` is false while Apple's is missing, when the text is not a figure.
 * Pass the loaded data as `version` so a refresh asks Apple again.
 */
export function useStorePrices(plans: PricedPlan[], version?: unknown) {
  const onStore = paysWithAppStore();
  const [prices, setPrices] = useState<Record<string, string>>({});
  // A string, so a new array with the same plans does not start another read.
  const ids = onStore ? Array.from(new Set((plans || []).map(p => storeProductId(p?.key, p?.price)))).join('|') : '';
  useEffect(() => {
    if (!ids) return undefined;
    let active = true;
    ids.split('|').forEach(id => {
      storePrice(id).then(price => {
        if (active) setPrices(current => ({ ...current, [id]: price || current[id] || '' }));
      });
    });
    return () => { active = false; };
  }, [ids, version]);
  const read = (plan?: PricedPlan | null) => (plan ? prices[storeProductId(plan.key, plan.price)] : '');
  return {
    onStore,
    known: (plan?: PricedPlan | null): boolean => !onStore || !!read(plan),
    priceText: (plan?: PricedPlan | null): string => {
      if (!onStore) return money(plan?.price);
      const price = read(plan);
      return price || (price === undefined ? PRICE_LOADING : PRICE_AT_CHECKOUT);
    },
  };
}

/** Was this order (its `paymentMethod`, else `provider`) paid through the App Store? */
export const paidWithAppStore = (method?: string | null): boolean =>
  ['app_store', 'app_store_test', 'apple'].includes(String(method || '').toLowerCase());

/** What Apple charged: the server's verified figure, else the price the checkout showed, else no figure. */
export const storeCharge = (order?: any, shown?: string | null): string => {
  const amount = order?.storeAmount;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    const currency = String(order?.storeCurrency || '').toUpperCase();
    if (currency === 'INR') return money(amount);
    if (currency) return `${currency} ${amount.toLocaleString('en-IN')}`;
  }
  return String(shown || '') || APPLE_RECEIPT;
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
  if (!product?.displayPrice) throw storeError('This plan is not available in the App Store right now. Please try again later.');
  return {
    orderId: String(order.orderId), productId: String(order.productId), appAccountToken: String(order.appAccountToken),
    planName: String(order.planName || ''), displayPrice: String(product.displayPrice),
  };
}

const confirm = async (transaction: Signed) => {
  await api.post('/payment/apple/complete', { transaction: transaction.signed });
  await store().finish(transaction.id);
};

/** Refusals that are final for this phone. Any other may be money Apple has taken, so it is never ignored. */
const FINAL = ['other_member', 'refunded', 'test_payment'];
const refusal = (err: any): string => {
  const status = Number(err?.response?.status || 0);
  return status >= 400 && status < 500 && status !== 401 && status !== 429 ? String(err?.response?.data?.message || '') : '';
};

let paying = false;
let recovering: Promise<Recovery> | null = null;
export interface Recovery { recovered: number; waiting: boolean; problem: string }

const PENDING_KEY = 'activ_app_store_pending';
const DAY = 24 * 60 * 60 * 1000;

/** A payment waiting for a parent or a bank is not listed by StoreKit, so it is remembered here for a day. */
export async function pendingPurchase(): Promise<boolean> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) || 'null');
    if (!saved?.orderId || Date.now() - Number(saved.at || 0) > DAY) return false;
    const res = await api.get(`/payment/order/${encodeURIComponent(saved.orderId)}`);
    return (res?.data?.data || res?.data || {}).status === 'created';
  } catch (err: any) {
    if (!err?.response) throw err; // offline: unknown is not "no"
    return false; // another member's order, or gone
  }
}

export async function payWithAppStore(order: AppStoreOrder): Promise<'paid' | 'pending' | 'cancelled'> {
  if (recovering) await recovering.catch(() => undefined);
  paying = true;
  try {
    const result = await store().purchase(order.productId, order.appAccountToken);
    if (result?.status === 'cancelled') return 'cancelled';
    if (result?.status !== 'purchased' || !result?.transaction?.signed) {
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify({ orderId: order.orderId, at: Date.now() })).catch(() => undefined);
      return 'pending';
    }
    try { await confirm(result.transaction); }
    catch (err: any) {
      if (refusal(err)) throw storeError(`${refusal(err)} App Store payment ${result.transaction.id}.`);
      throw storeError('Your payment went through, but ACTIV could not confirm it yet. Please try again. You will not be charged twice.');
    }
    return 'paid';
  } finally { paying = false; }
}

/**
 * Send any purchase the server has not confirmed. `waiting` is true when one
 * may still belong to this member, so nobody is asked to pay twice; `problem`
 * is what the server said about it. Callers share one run.
 */
export function recoverPurchases(): Promise<Recovery> {
  // The payment sheet closing also counts as "app opened"; the checkout confirms its own purchase.
  if (paying) return Promise.resolve({ recovered: 0, waiting: false, problem: '' });
  if (!recovering) recovering = recover().finally(() => { recovering = null; });
  return recovering;
}

async function recover(): Promise<Recovery> {
  const list: Signed[] = (await store().unfinished()) || [];
  const result: Recovery = { recovered: 0, waiting: false, problem: '' };
  for (const transaction of list) {
    try { await confirm(transaction); result.recovered += 1; }
    catch (err: any) {
      if (FINAL.includes(String(err?.response?.data?.reason || ''))) continue;
      result.waiting = true;
      if (refusal(err)) result.problem = `${refusal(err)} Please contact ACTIV with App Store payment ${transaction.id}.`;
    }
  }
  if (result.recovered) await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
  return result;
}

const MEMBER_HOMES = ['MemberMain', 'PaidDashboard'];

/** Finish interrupted or later-approved purchases whenever a signed-in member opens the app. */
export function useAppStoreRecovery(home: string) {
  useEffect(() => {
    if (!paysWithAppStore() || !MEMBER_HOMES.includes(home) || !NativeModules.ActivStore?.unfinished) return undefined;
    const run = () => {
      recoverPurchases()
        .then(r => { if (r.recovered) Alert.alert('Payment confirmed', 'Your App Store payment has been confirmed. Thank you.'); })
        .catch(() => undefined);
    };
    run();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') run(); });
    return () => listener.remove();
  }, [home]);
}
