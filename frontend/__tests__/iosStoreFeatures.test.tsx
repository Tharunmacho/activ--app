import React from 'react';
import { Linking, Platform } from 'react-native';
import * as features from '../src/config/storeFeatures';
import NotInAppScreen from '../src/screens/shared/NotInAppScreen';
import DonateInBrowserScreen from '../src/screens/payment/DonateInBrowserScreen';
import { memberScreens } from '../src/navigation/routes/memberRoutes';
import { businessScreens } from '../src/navigation/routes/businessRoutes';
import { paymentScreens } from '../src/navigation/routes/paymentRoutes';
import { parseDeepLink } from '../src/navigation/deepLinks';

const on = (os: string) => { Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os }); };
const Stack = { Screen: () => null };
const componentOf = (screens: any, name: string) =>
  React.Children.toArray(screens(Stack).props.children).map((c: any) => c.props).find((p: any) => p.name === name)?.component;

afterEach(() => on('ios'));

const NETWORK: [any, string][] = [
  [memberScreens, 'MemberDirectory'], [memberScreens, 'DirectoryProfile'], [memberScreens, 'MemberMessages'],
  [memberScreens, 'MessageThread'], [memberScreens, 'PlatinumRequest'], [businessScreens, 'TrustList'],
];

test.each(NETWORK)('%# paid digital screen is absent on iPhone and kept on Android: %s', (screens, name) => {
  on('ios');
  expect(componentOf(screens, name)).toBe(NotInAppScreen);
  on('android');
  expect(componentOf(screens, name)).toBeDefined();
  expect(componentOf(screens, name)).not.toBe(NotInAppScreen);
});

test('donations leave the iPhone app for the browser', async () => {
  on('ios');
  expect(componentOf(paymentScreens, 'Donate')).toBe(DonateInBrowserScreen);
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  await features.openDonatePage();
  expect(open).toHaveBeenCalledWith('https://activ.org.in/donate');
  open.mockRestore();
  on('android');
  expect(componentOf(paymentScreens, 'Donate')).not.toBe(DonateInBrowserScreen);
});

test('only paid ONLINE events are refused, and only on iPhone', () => {
  on('ios');
  expect(features.canBookPaidEvent({ mode: 'online' })).toBe(false);
  expect(features.canBookPaidEvent({ mode: 'offline' })).toBe(true);
  expect(features.canBookPaidEvent(null)).toBe(true);
  on('android');
  expect(features.canBookPaidEvent({ mode: 'online' })).toBe(true);
});

test('the social sign-in link does nothing on iPhone', () => {
  on('ios');
  expect(parseDeepLink('activ://auth/social?code=x')).toBeNull();
  on('android');
  expect(parseDeepLink('activ://auth/social?code=x')?.name).toBe('SocialSignIn');
});
