import { Linking, Platform } from 'react-native';

/**
 * What the App Store build offers. Apple requires In-App Purchase for digital
 * features a fee opens inside the app (3.1.1), and donations to be made
 * outside the app (3.2.2(iv)). The iPhone app has no In-App Purchase, so these
 * features are not part of it, for any member, paid or not. Android is unchanged.
 * Functions, not constants, so a test can switch platform.
 */

/** Member directory, messages, ACTIV Network, trust list, analytics, paid extra listings. */
export const hasPaidNetwork = (): boolean => Platform.OS !== 'ios';
/** Lifetime membership is arranged with the office, never sold in the iPhone app. */
export const hasLifetimeRequest = (): boolean => Platform.OS !== 'ios';
export const donatesInApp = (): boolean => Platform.OS !== 'ios';
/** A paid online event is a digital service (3.1.3(d)); venue events are not. */
export const canBookPaidEvent = (event: any): boolean =>
  Platform.OS !== 'ios' || String(event?.mode || '').toLowerCase() !== 'online';
export const PAID_ONLINE_EVENT_MESSAGE = 'Paid online events cannot be booked in the iPhone app.';

export const DONATE_URL = 'https://activ.org.in/donate';
export const openDonatePage = () => Linking.openURL(DONATE_URL);
