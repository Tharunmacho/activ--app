import { useLegacyAppearance } from '../../../ui/legacyAppearance';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  CardSkeletons, Notice, PALETTE, PREMIUM_OVERLAP, PremiumInput, PremiumPage, PremiumPageHeader, SPACE, StateView, SurfaceCard, TYPE, errorText,
} from '../../../ui';
import { deleteOwnAccount, getMyProfile } from '../../../services/memberApi';
import { STORAGE_KEYS } from '../../../services/api';
import { clearSession } from '../../../services/session';
import { useAuthStore } from '../../../stores/exampleStore';
import { accountPasswordStatus } from '../../../utils/authCapabilities';
import { useLoad } from '../useLoad';

/**
 * A signed-in member permanently deletes their own account, in the app and at
 * once: DELETE /auth/account { confirmation: 'DELETE', password? }.
 *
 * The password is asked for only when the account is known to have one; the
 * server applies the same rule. Someone who cannot sign in uses the request
 * form on the public "Delete account" page instead.
 */
const REMOVED = [
  'Your sign-in, including linked Google, Facebook or LinkedIn sign-in',
  'Your profile, membership, application and personal details',
  'Your business details, companies and catalogue',
  'Your messages, conversations and connections',
  'Your notifications and activity history',
];

const DeleteAccountScreen = ({ navigation }: any) => {
  const styles = useLegacyAppearance(legacyAppearance_styles);
  const PALETTE = useLegacyAppearance(legacyAppearance_PALETTE);
  const { logout } = useAuthStore();
  const { data: profile, loading, error, reload } = useLoad<any>(() => getMyProfile(), [], null);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const inFlight = useRef(false);

  const needsPassword = accountPasswordStatus(profile) === 'set';
  const ready = (confirmation || '').trim().toUpperCase() === 'DELETE' && (!needsPassword || !!password);

  const submit = async () => {
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    setBusy(true);
    setFailure('');
    try {
      await deleteOwnAccount(needsPassword ? password : undefined);
    } catch (err) {
      setFailure(errorText(err, 'Your account could not be deleted. Please try again.'));
      inFlight.current = false;
      setBusy(false);
      return;
    }
    // The account no longer exists: drop its token first, so nothing below
    // calls the server with it. Local cleanup can never undo the deletion.
    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
      await clearSession();
      await logout();
    } catch (err) { console.warn('Session clear safely caught:', err); }
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    Alert.alert('Account deleted', 'Your ACTIV account has been permanently deleted.');
  };

  const header = <PremiumPageHeader eyebrow="Settings" title="Delete account" subtitle="Permanently delete your account and data" onBack={() => { if (!busy) navigation.goBack(); }} />;

  if (loading) return <PremiumPage safeBottom header={header}><View style={styles.overlap}><CardSkeletons rows={3} /></View></PremiumPage>;
  if (error || !profile) {
    return (
      <PremiumPage safeBottom header={header}>
        <StateView kind="error" title="Could not load your account" message={error || 'Check your connection and try again.'} onAction={() => reload()} />
      </PremiumPage>
    );
  }

  return (
    <PremiumPage safeBottom header={header}>
      <SurfaceCard style={[styles.block, styles.overlap]}>
        <Text style={styles.heading} accessibilityRole="header">What is deleted</Text>
        {REMOVED.map((line) => (
          <View key={line} style={styles.line}>
            <Icon name="remove-circle-outline" size={18} color={PALETTE.red} style={styles.lineIcon} />
            <Text style={styles.text}>{line}</Text>
          </View>
        ))}
        <Text style={styles.note}>Event booking, donation and some payment records may be kept where the law or accounting rules require it. Reports about abuse, including reported messages and files, and messages sent through our public contact form are also kept. Your membership number is retained so it is never reused.</Text>
        <Notice kind="warning" title="This cannot be undone" text="Deletion happens immediately. It does not refund a membership payment, and joining again needs a new registration." style={styles.notice} />
      </SurfaceCard>

      <SurfaceCard style={[styles.block, styles.gap]}>
        <Text style={styles.heading} accessibilityRole="header">Confirm it is you</Text>
        {profile?.email ? <Text style={styles.note}>Account: {String(profile.email)}</Text> : null}
        {needsPassword ? (
          <PremiumInput
            label="Password"
            value={password}
            onChangeText={(value) => { setPassword(value); setFailure(''); }}
            secureTextEntry={!shown}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy}
            icon="lock-outline"
            right={(
              <TouchableOpacity onPress={() => setShown((v) => !v)} accessibilityRole="button" accessibilityLabel={shown ? 'Hide password' : 'Show password'} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Icon name={shown ? 'visibility-off' : 'visibility'} size={20} color={PALETTE.textFaint} />
              </TouchableOpacity>
            )}
          />
        ) : null}
        <PremiumInput label="Type DELETE to confirm" value={confirmation} onChangeText={(value) => { setConfirmation(value); setFailure(''); }} autoCapitalize="characters" autoCorrect={false} editable={!busy} icon="edit" />
        {failure ? <Notice kind="danger" text={failure} style={styles.notice} /> : null}
        <TouchableOpacity
          style={[styles.danger, (!ready || busy) && styles.off]}
          disabled={!ready || busy}
          onPress={submit}
          accessibilityRole="button"
          accessibilityLabel="Delete my account permanently"
          accessibilityState={{ disabled: !ready || busy, busy }}
        >
          {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.dangerText}>Delete my account permanently</Text>}
        </TouchableOpacity>
      </SurfaceCard>
    </PremiumPage>
  );
};

const styles = StyleSheet.create({
  overlap: { marginTop: -PREMIUM_OVERLAP },
  block: { marginHorizontal: SPACE.lg },
  gap: { marginTop: SPACE.lg },
  heading: { ...TYPE.heading, fontSize: 17, marginBottom: SPACE.sm },
  line: { flexDirection: 'row', gap: SPACE.sm, paddingVertical: SPACE.xs },
  lineIcon: { marginTop: 2 },
  text: { ...TYPE.body, flex: 1, minWidth: 0, color: PALETTE.text },
  note: { ...TYPE.caption, fontSize: 13, lineHeight: 18, marginVertical: SPACE.sm },
  notice: { marginHorizontal: 0, marginVertical: SPACE.sm },
  danger: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.lg, marginTop: SPACE.sm, backgroundColor: '#C62828' },
  off: { opacity: 0.45 },
  dangerText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
});

export default DeleteAccountScreen;

// Theme-aware aliases preserve the original styles for non-React helpers.
const legacyAppearance_styles = styles;
const legacyAppearance_PALETTE = PALETTE;
