// The App Store price is not the association's fee. On iPhone the fee must never be shown for something Apple sells.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert, NativeModules, Platform, Share, Text } from 'react-native';
import api from '../src/services/api';
import { storeCharge, storeProductId, useStorePrices } from '../src/services/appStorePay';
import MembershipPlansScreen from '../src/screens/payment/MembershipPlansScreen';
import PaymentResultScreen from '../src/screens/payment/PaymentResultScreen';
import PaymentSuccessScreen from '../src/screens/payment/PaymentSuccessScreen';
import MembershipPlanDetailsScreen from '../src/screens/member/plan/MembershipPlanDetailsScreen';
import SettingsScreen from '../src/screens/business/SettingsScreen';
import { GradientButton, ReceiptLine, ToggleRow } from '../src/ui';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: (cb: () => any) => require('react').useEffect(() => cb(), [cb]),
}));
jest.mock('../src/services/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, getAuthToken: jest.fn(async () => 'token'), getUserRole: jest.fn(async () => 'member'), getUserData: jest.fn(async () => ({ _id: 'm' })) }));
jest.mock('../src/stores/exampleStore', () => ({ useAuthStore: (select?: any) => { const state = { isAuthenticated: true, logout: jest.fn() }; return select ? select(state) : state; } }));
const mockCompany = { _id: 'company-one', businessName: 'Test Company', status: 'inactive', isActive: false, publication: { published: false, paymentRequired: true } };
jest.mock('../src/stores/activeCompanyStore', () => {
  const state = { companies: [mockCompany], activeCompanyId: 'company-one', loadCompanies: jest.fn(async () => []), setActiveCompany: jest.fn() };
  return { useActiveCompany: () => mockCompany, useActiveCompanyStore: Object.assign((select: any) => select(state), { getState: () => state }) };
});

const FEE = /10,000/;
/** Apple guideline 3.1.1 / 3.1.3: no steering and no talk of a commission. */
const FORBIDDEN = /android|website|cheaper|commission|instamojo/i;
const plan = { key: 'Neo-Plus', name: 'Neo', price: 10000, audience: 'business', membershipType: 'annual', features: [], minYears: 0, maxYears: 5 };
const PRODUCT = 'activ.membership.neo_plus.10000';
let profile: any; let order: any; let product: jest.Mock;
const navigation: any = { navigate: jest.fn(), replace: jest.fn(), reset: jest.fn(), goBack: jest.fn(), canGoBack: () => true };
let tree: any;
const settle = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };
const mount = async (Screen: any, params: any = {}) => {
  await act(async () => { tree = renderer.create(<Screen navigation={navigation} route={{ params }} />); await settle(); });
};
const texts = () => tree.root.findAllByType(Text).map((n: any) => [n.props.children].flat(9).join('')).join(' | ');
const labels = () => tree.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string').map((n: any) => n.props.accessibilityLabel).join(' | ');
const buttons = () => tree.root.findAllByType(GradientButton).map((b: any) => b.props.label);

const original = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'ios';
  product = jest.fn(async (id: string) => ({ id, displayPrice: '₹13,900.00' }));
  (NativeModules as any).ActivStore = { product };
  order = { orderId: 'ord_1', orderType: 'membership', status: 'paid', amount: 10000, provider: 'apple', paymentMethod: 'app_store', storeAmount: 13900, storeCurrency: 'INR', planName: 'Neo', membershipType: 'annual' };
  profile = { fullName: 'Test Member', membershipStatus: 'active', membershipType: 'annual', paymentMethod: 'app_store', lastPaymentAmount: 10000, renewal: { state: 'active', canRenew: true, daysLeft: 10 }, paidMembership: { orderId: 'ord_1', planId: plan.key, planName: 'Neo' } };
  (api.get as jest.Mock).mockImplementation(async (url: string) => ({ data: { data:
    url.includes('/payment/return/') ? { orderId: 'ord_1', orderType: 'membership', status: 'paid', amount: 10000, planName: 'Neo' }
      : url.includes('/payment/order/') ? order
      : url.includes('/plans/mine') ? { plans: [plan], matched: plan }
      : url === '/membership/plans' ? [plan]
      : url.includes('/my-profile') ? profile
      : url.includes('/publishing') ? { paymentRequired: true, planId: plan.key, amount: 10000, term: 'One year from payment', message: 'Own membership ID.' } : [] } }));
});
afterEach(async () => { if (tree) await act(async () => { tree.unmount(); }); tree = null; jest.restoreAllMocks(); });
afterAll(() => { Platform.OS = original; delete (NativeModules as any).ActivStore; });

test('product ids are the ones the server builds', () => {
  expect(storeProductId('Neo-Plus', 10000)).toBe(PRODUCT);
  expect(storeProductId('neo', 500, 'company')).toBe('activ.company.neo.500');
  expect(storeProductId(null as any, NaN)).toBe('activ.membership..NaN');
});

test('the charge prefers the verified figure, then the checkout price, then the Apple receipt', () => {
  expect(storeCharge(order, '₹1')).toBe('₹13,900');
  expect(storeCharge({ storeAmount: 14.99, storeCurrency: 'USD' })).toBe('USD 14.99');
  expect(storeCharge({ amount: 10000, storeAmount: null }, '₹13,900.00')).toBe('₹13,900.00');
  expect(storeCharge(null)).toBe('See your Apple receipt');
});

test('plans on iPhone show the App Store price everywhere and never the fee', async () => {
  await mount(MembershipPlansScreen, { renew: true });
  expect(product).toHaveBeenCalledTimes(1);
  expect(product).toHaveBeenCalledWith(PRODUCT);
  expect(texts()).toContain('₹13,900.00');
  expect(texts()).toContain('App Store price, including taxes.');
  expect(labels()).toContain('Neo, ₹13,900.00');
  expect(buttons()).toContain('Renew ₹13,900.00');
  expect(tree.root.findAllByType(ReceiptLine).map((l: any) => l.props.label)).not.toEqual(expect.arrayContaining(['Tax']));
  expect(`${texts()} ${labels()}`).not.toMatch(FEE);
  expect(texts()).not.toMatch(/set by ACTIV|confirmed by ACTIV/i);
  expect(texts()).not.toMatch(FORBIDDEN);
});

test.each([['no product', async () => null], ['store offline', async () => { throw new Error('offline'); }], ['still loading', () => new Promise(() => undefined)]])(
  'plans on iPhone without a price (%s) show no figure and still continue', async (kind, reply) => {
    product.mockImplementation(reply as any);
    await mount(MembershipPlansScreen, { renew: true });
    expect(texts()).toContain(kind === 'still loading' ? 'Loading price…' : 'Price shown at checkout');
    expect(buttons()).toContain('Continue');
    expect(`${texts()} ${labels()}`).not.toMatch(FEE);
  });

test('an iPhone build without the native module does not crash', async () => {
  delete (NativeModules as any).ActivStore;
  await mount(MembershipPlansScreen, { renew: true });
  expect(texts()).toContain('Price shown at checkout');
});

test('Android keeps the server price, subtotal and tax and never asks for a store price', async () => {
  Platform.OS = 'android';
  await mount(MembershipPlansScreen, { renew: true });
  expect(product).not.toHaveBeenCalled();
  expect(buttons()).toContain('Renew ₹10,000');
  expect(texts()).toContain('Confirmed by ACTIV at payment');
  expect(texts()).not.toContain('App Store');
  expect(tree.root.findAllByType(ReceiptLine).map((l: any) => l.props.label)).toEqual(expect.arrayContaining(['Subtotal', 'Tax']));
});

test('a slow answer for an earlier plan is ignored, and an inline list does not loop', async () => {
  const waiting: Record<string, (v: any) => void> = {};
  product.mockImplementation((id: string) => new Promise(resolve => { waiting[id] = resolve; }));
  const Probe = ({ fee }: any) => { const { priceText } = useStorePrices([{ key: 'neo', price: fee }]); return <Text>{priceText({ key: 'neo', price: fee })}</Text>; };
  await act(async () => { tree = renderer.create(<Probe fee={1} />); });
  await act(async () => { tree.update(<Probe fee={2} />); });
  await act(async () => { waiting['activ.membership.neo.2']({ displayPrice: 'NEW' }); waiting['activ.membership.neo.1']({ displayPrice: 'OLD' }); });
  expect(texts()).toBe('NEW');
  expect(product).toHaveBeenCalledTimes(2);
});

test('the result shows what Apple charged, from the checkout or the order', async () => {
  await mount(PaymentResultScreen, { orderId: 'ord_1', orderType: 'membership', storePrice: '₹13,900.00' });
  expect(texts()).toContain('₹13,900.00');
  expect(texts()).not.toMatch(FEE);
  await act(async () => { tree.unmount(); });
  await mount(PaymentResultScreen, { orderId: 'ord_1', orderType: 'membership' });
  expect(texts()).toContain('₹13,900');
  await act(async () => { tree.unmount(); });
  order.storeAmount = null;
  await mount(PaymentResultScreen, { orderId: 'ord_1', orderType: 'membership' });
  expect(texts()).toContain('See your Apple receipt');
  expect(texts()).not.toMatch(FEE);
});

test('the result for a payment made outside the App Store keeps its own amount', async () => {
  order = { ...order, provider: 'gateway', paymentMethod: 'instamojo', storeAmount: null };
  await mount(PaymentResultScreen, { orderId: 'ord_1', orderType: 'membership' });
  expect(texts()).toContain('₹10,000');
});

test.each([[13900, '₹13,900'], [null, 'See your Apple receipt']])('the receipt and its shared text never print the fee (charged %s)', async (storeAmount, shown) => {
  order.storeAmount = storeAmount;
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction } as any);
  await mount(PaymentSuccessScreen, { orderId: 'ord_1' });
  expect(texts()).toContain(shown);
  expect(texts()).not.toMatch(FEE);
  await act(async () => { await tree.root.findAllByType(GradientButton).find((b: any) => b.props.label === 'Share receipt').props.onPress(); });
  const message = (share.mock.calls[0][0] as any).message;
  expect(message).toContain(`Amount: ${shown}`);
  expect(message).not.toMatch(FEE);
});

test('plan details show the App Store rate and what Apple charged', async () => {
  await mount(MembershipPlanDetailsScreen);
  expect(texts()).toContain('₹13,900.00 | per year');
  expect(texts()).toContain('Amount paid | ₹13,900 |');
  expect(texts()).not.toMatch(FEE);
  expect(texts()).not.toMatch(FORBIDDEN);
});

test('plan details on Android are unchanged for an online payment', async () => {
  Platform.OS = 'android';
  profile.paymentMethod = 'instamojo';
  await mount(MembershipPlanDetailsScreen);
  expect(texts()).toContain('₹10,000 | per year');
  expect(texts()).toContain('Amount paid | ₹10,000');
  expect(product).not.toHaveBeenCalled();
  expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('/payment/order/'));
});

test.each([['ios', true], ['ios', false], ['android', true]])('company listing alert on %s (store price available: %s)', async (os, available) => {
  Platform.OS = os as any;
  if (!available) product.mockResolvedValue(null);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await mount(SettingsScreen);
  await act(async () => { await tree.root.findAllByType(ToggleRow)[0].props.onValueChange(true); await settle(); });
  const message = String(alert.mock.calls[0]?.[1]);
  if (os === 'android') { expect(message).toBe('₹10,000 · One year from payment\n\nOwn membership ID.'); expect(product).not.toHaveBeenCalled(); return; }
  expect(product).toHaveBeenCalledWith('activ.company.neo_plus.10000');
  expect(message).toContain(available ? '₹13,900.00' : 'The price is shown on the next screen');
  expect(message).not.toMatch(FEE);
  expect(message).not.toMatch(FORBIDDEN);
});
