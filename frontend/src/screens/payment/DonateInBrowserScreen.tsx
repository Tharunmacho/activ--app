import React from 'react';
import { Alert } from 'react-native';
import { DonateHeart3D, PremiumPage, PremiumPageHeader, StateView } from '../../ui';
import { openDonatePage } from '../../config/storeFeatures';

/** iPhone: donations are made on the ACTIV website in the browser, never in the app. */
export default function DonateInBrowserScreen({ navigation }: { navigation: any }) {
  const open = async () => {
    try { await openDonatePage(); }
    catch { Alert.alert('Could not open the browser', 'Please try again.'); }
  };
  return (
    <PremiumPage header={<PremiumPageHeader onBack={() => navigation.goBack()} eyebrow="Support ACTIV" title="Donate" />}>
      <StateView
        art={<DonateHeart3D size={84} />}
        title="Donate on the ACTIV website"
        message="Donations are made in your browser at activ.org.in. Your receipt is sent to you by email."
        action="Open in browser" actionIcon="open-in-new" onAction={open}
      />
    </PremiumPage>
  );
}
