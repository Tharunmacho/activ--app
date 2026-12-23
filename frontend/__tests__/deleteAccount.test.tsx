import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DeleteAccountScreen from '../src/screens/member/settings/DeleteAccountScreen';
import { PremiumInput } from '../src/ui';
import { deleteOwnAccount, getMyProfile } from '../src/services/memberApi';
import { clearSession } from '../src/services/session';

const mockOrder: string[] = [];
const mockLogout = jest.fn(async () => { mockOrder.push('logout'); });
jest.mock('../src/services/memberApi', () => ({ getMyProfile: jest.fn(), deleteOwnAccount: jest.fn() }));
jest.mock('../src/services/api', () => ({ __esModule: true, default: {}, STORAGE_KEYS: { AUTH_TOKEN: 'token-key' } }));
jest.mock('../src/services/session', () => ({ clearSession: jest.fn(async () => { mockOrder.push('clearSession'); }) }));
jest.mock('../src/stores/exampleStore', () => ({ useAuthStore: () => ({ logout: mockLogout }) }));

let screen: Renderer.ReactTestRenderer | undefined;
const navigation = { reset: jest.fn(), goBack: jest.fn() };
const texts = () => screen!.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join('')).join('\n');
const field = (label: string) => screen!.root.findAllByType(PremiumInput).find(node => node.props.label === label);
const type = (label: string, value: string) => act(async () => { field(label)!.props.onChangeText(value); });
const submit = () => screen!.root.findAll(node => node.props.accessibilityLabel === 'Delete my account permanently' && typeof node.props.onPress === 'function')[0];
const mount = async (profile: any) => {
  (getMyProfile as jest.Mock).mockResolvedValue({ email: 'fixture@example.test', ...profile });
  await act(async () => { screen = Renderer.create(<DeleteAccountScreen navigation={navigation} />); });
};
beforeEach(() => {
  jest.clearAllMocks(); mockOrder.length = 0;
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(AsyncStorage, 'removeItem').mockImplementation(async key => { mockOrder.push(`remove:${key}`); });
  (deleteOwnAccount as jest.Mock).mockResolvedValue({ deleted: true });
});
afterEach(async () => { await act(async () => screen?.unmount()); screen = undefined; jest.restoreAllMocks(); });

test('a password account needs its password and the typed word, then is signed out to Login', async () => {
  await mount({ passwordStatus: 'set', hasPassword: true });
  expect(texts()).toContain('does not refund'); expect(texts()).toContain('may be kept where the law');
  await type('Type DELETE to confirm', 'delete');
  expect(submit().props.disabled).toBe(true);
  await type('Password', 'secret-1');
  expect(submit().props.disabled).toBe(false);
  await act(async () => { await submit().props.onPress(); });
  expect(deleteOwnAccount).toHaveBeenCalledWith('secret-1');
  expect(mockOrder).toEqual(['remove:token-key', 'clearSession', 'logout']);
  expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Login' }] });
  expect(Alert.alert).toHaveBeenCalledWith('Account deleted', expect.any(String));
});

test.each(['not_set', 'legacy_unknown'])('%s accounts confirm with the typed word only', async passwordStatus => {
  await mount({ passwordStatus });
  expect(field('Password')).toBeUndefined();
  await type('Type DELETE to confirm', 'REMOVE');
  expect(submit().props.disabled).toBe(true);
  await type('Type DELETE to confirm', 'DELETE');
  await act(async () => { await submit().props.onPress(); });
  expect(deleteOwnAccount).toHaveBeenCalledWith(undefined);
});

test('a refused deletion keeps the member signed in and shows the reason', async () => {
  (deleteOwnAccount as jest.Mock).mockRejectedValue({ response: { status: 400, data: { message: 'Your password is incorrect.' } } });
  await mount({ passwordStatus: 'set' });
  await type('Password', 'wrong'); await type('Type DELETE to confirm', 'DELETE');
  await act(async () => { await submit().props.onPress(); });
  expect(texts()).toContain('Your password is incorrect.');
  expect(clearSession).not.toHaveBeenCalled(); expect(navigation.reset).not.toHaveBeenCalled();
  expect(submit().props.disabled).toBe(false);
});

test('a failed profile load offers a retry instead of guessing about the password', async () => {
  (getMyProfile as jest.Mock).mockRejectedValue(new Error('offline'));
  await act(async () => { screen = Renderer.create(<DeleteAccountScreen navigation={navigation} />); });
  expect(texts()).toContain('Could not load your account'); expect(field('Type DELETE to confirm')).toBeUndefined();
});
