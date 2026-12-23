import React from 'react';
import { PremiumPage, PremiumPageHeader, StateView } from '../../ui';

/** Where an old notification or link to a feature this build does not have ends up. */
export default function NotInAppScreen({ navigation }: { navigation: any }) {
  const home = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate?.('MemberNotifications'));
  return (
    <PremiumPage header={<PremiumPageHeader title="Not available" onBack={home} />}>
      <StateView title="Not part of the iPhone app" message="This feature is not included in the ACTIV iPhone app." action="Go back" onAction={home} />
    </PremiumPage>
  );
}
