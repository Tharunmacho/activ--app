import { Linking, Platform } from 'react-native';

/**
 * Where the iPhone app differs from Android. The features are the same on both;
 * what differs is how money is taken, because Apple requires In-App Purchase for
 * digital features (3.1.1, so no Lifetime request there) and donations outside the app (3.2.2(iv)).
 * Functions, not constants, so a test can switch platform.
 */

/** Member directory, messages, ACTIV Network, trust list, analytics, extra listings. */
export const hasPaidNetwork = (): boolean => true;
/** Lifetime is paid at the office, which 3.1.1 does not allow an iPhone app to offer. Existing Lifetime members keep everything. */
export const hasLifetimeRequest = (): boolean => Platform.OS !== 'ios';
/** Memberships and company listings are bought through the App Store on iPhone. */
export const paysWithAppStore = (orderType?: string): boolean => Platform.OS === 'ios' && orderType !== 'event_booking';
export const donatesInApp = (): boolean => Platform.OS !== 'ios';
/** A paid online event is a digital service (3.1.3(d)); venue events are not. */
export const canBookPaidEvent = (event: any): boolean =>
  Platform.OS !== 'ios' || String(event?.mode || '').toLowerCase() !== 'online';
export const PAID_ONLINE_EVENT_MESSAGE = 'Paid online events cannot be booked in the iPhone app.';

export const DONATE_URL = 'https://activ.org.in/donate';
export const openDonatePage = () => Linking.openURL(DONATE_URL);
