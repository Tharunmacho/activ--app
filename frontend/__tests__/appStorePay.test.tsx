import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { NativeModules, Text } from 'react-native';
import api from '../src/services/api';
import { createAppStoreOrder, payWithAppStore, recoverPurchases } from '../src/services/appStorePay';
import PaymentCheckoutScreen from '../src/screens/payment/PaymentCheckoutScreen';

jest.mock('../src/services/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() }, getAuthToken: jest.fn(async () => 'token'), getUserRole: jest.fn(async () => 'member') }));

const post = api.post as jest.Mock;
const native = { product: jest.fn(), purchase: jest.fn(), unfinished: jest.fn(), finish: jest.fn() };
const serverOrder = { orderId: 'ord_1', productId: 'activ.membership.neo.10000', appAccountToken: 'uuid', planName: 'Neo' };
const signed = { id: '77', signed: 'jws' };
const refused = (status: number) => Object.assign(new Error('refused'), { response: { status } });

beforeEach(() => {
  jest.clearAllMocks();
  (NativeModules as any).ActivStore = native;
  native.product.mockResolvedValue({ id: serverOrder.productId, displayPrice: '₹10,000.00' });
  native.unfinished.mockResolvedValue([]);
  native.finish.mockResolvedValue(true);
  post.mockReset();
  post.mockResolvedValue({ data: { data: serverOrder } });
});
afterAll(() => { delete (NativeModules as any).ActivStore; });

test('the order asks for the App Store and never sends a price', async () => {
  const order = await createAppStoreOrder({ planId: 'neo' });
  expect(post).toHaveBeenCalledWith('/payment/order', { planId: 'neo', store: 'apple' });
  expect(order.displayPrice).toBe('₹10,000.00');
});

test('a missing product or an older server stops before any payment', async () => {
  native.product.mockResolvedValue(null);
  await expect(createAppStoreOrder({ planId: 'neo' })).rejects.toThrow('not available in the App Store');
  post.mockResolvedValue({ data: { data: { orderId: 'ord_1' } } });
  await expect(createAppStoreOrder({ planId: 'neo' })).rejects.toThrow('not ready yet');
  expect(native.purchase).not.toHaveBeenCalled();
});

test('a purchase is finished only after the server accepts it', async () => {
  native.purchase.mockResolvedValue({ status: 'purchased', transaction: signed });
  const order = { ...serverOrder, displayPrice: '₹10,000.00' };
  post.mockRejectedValueOnce(refused(503));
  await expect(payWithAppStore(order)).rejects.toThrow('Your payment went through');
  expect(native.finish).not.toHaveBeenCalled();
  post.mockResolvedValueOnce({ data: {} });
  await expect(payWithAppStore(order)).resolves.toBe('paid');
  expect(post).toHaveBeenLastCalledWith('/payment/apple/complete', { transaction: 'jws' });
  expect(native.finish).toHaveBeenCalledWith('77');
});

test('cancelled and pending purchases activate nothing', async () => {
  const order = { ...serverOrder, displayPrice: 'x' };
  native.purchase.mockResolvedValueOnce({ status: 'cancelled' }).mockResolvedValueOnce({ status: 'pending' });
  await expect(payWithAppStore(order)).resolves.toBe('cancelled');
  await expect(payWithAppStore(order)).resolves.toBe('pending');
  expect(post).not.toHaveBeenCalled();
});

test('interrupted purchases are recovered, and an unconfirmed one blocks a second payment', async () => {
  native.unfinished.mockResolvedValue([signed]);
  post.mockResolvedValueOnce({ data: {} });
  await expect(recoverPurchases()).resolves.toEqual({ recovered: 1, waiting: false });
  post.mockRejectedValueOnce(new Error('offline'));
  await expect(recoverPurchases()).resolves.toEqual({ recovered: 0, waiting: true });
  post.mockRejectedValueOnce(refused(403));
  await expect(recoverPurchases()).resolves.toEqual({ recovered: 0, waiting: false });
});

const render = async (params: any) => {
  const navigation = { navigate: jest.fn(), replace: jest.fn(), goBack: jest.fn(), isFocused: () => true };
  let tree: any;
  await act(async () => { tree = renderer.create(<PaymentCheckoutScreen navigation={navigation} route={{ params }} />); });
  const texts = () => tree.root.findAllByType(Text).map((n: any) => [n.props.children].flat(9).join('')).join(' | ');
  const press = async (label: RegExp) => { const b = tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && label.test(String(n.props.label || '')))[0]; await act(async () => { await b.props.onPress(); }); };
  return { navigation, texts, press, done: () => act(async () => { tree.unmount(); }) };
};

test('checkout on iPhone shows the Apple price, pays and opens the result', async () => {
  const view = await render({ orderType: 'membership', planId: 'neo' });
  expect(view.texts()).toContain('₹10,000.00');
  expect(view.texts()).not.toMatch(/Instamojo|Test mode/);
  native.purchase.mockResolvedValue({ status: 'purchased', transaction: signed });
  await view.press(/^Pay/);
  expect(view.navigation.replace).toHaveBeenCalledWith('PaymentResult', expect.objectContaining({ orderId: 'ord_1' }));
  await view.done();
});

test('checkout never offers a second payment while one is unconfirmed', async () => {
  native.unfinished.mockResolvedValue([signed]);
  post.mockRejectedValue(new Error('offline'));
  const view = await render({ orderType: 'membership', planId: 'neo' });
  expect(view.texts()).toContain('You will not be charged twice');
  expect(post).not.toHaveBeenCalledWith('/payment/order', expect.anything());
  await view.done();
});

test('checkout says what is wrong when Apple does not have the plan', async () => {
  native.product.mockResolvedValue(null);
  const view = await render({ orderType: 'membership', planId: 'neo' });
  expect(view.texts()).toContain('not available in the App Store');
  await view.done();
});
