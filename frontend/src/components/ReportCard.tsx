import { useLegacyAppearance } from '../ui/legacyAppearance';
import React, { useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { GradientButton, Notice, PALETTE, PremiumInput, SIZE, SPACE, SurfaceCard, TYPE, errorText } from '../ui';
import { ReportReason, ReportTarget, reportContent } from '../services/memberApi';

/**
 * Report a member or one of their messages — shared by the message thread and
 * the directory profile. An inline card, never a transparent Modal (CLAUDE.md
 * Rule 2). POST /messages/report files it in the inbox ACTIV staff review.
 */
export const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: 'spam', label: 'Spam or scam' },
  { key: 'harassment', label: 'Harassment or bullying' },
  { key: 'offensive', label: 'Hateful, sexual or offensive content' },
  { key: 'impersonation', label: 'Fake profile or impersonation' },
  { key: 'other', label: 'Something else' },
];

export default function ReportCard({ title, target, onClose }: { title: string; target: ReportTarget; onClose: () => void }) {
  const styles = useLegacyAppearance(legacyAppearance_styles);
  const PALETTE = useLegacyAppearance(legacyAppearance_PALETTE);
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) return;
    if (!reason) { setError('Choose a reason for the report.'); return; }
    inFlight.current = true;
    setSending(true);
    setError('');
    try {
      await reportContent(target, reason, (details || '').trim());
      setSent(true);
    } catch (err) {
      setError(errorText(err, 'The report could not be sent. Please try again.'));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return (
    <SurfaceCard style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {sent ? (
        <>
          <Notice kind="success" title="Report received" text="Thank you. The ACTIV team will review it and take action where needed." style={styles.notice} />
          <GradientButton label="Done" onPress={onClose} />
        </>
      ) : (
        <>
          <Text style={styles.hint}>The ACTIV team reviews every report. The member is not told who reported them.</Text>
          <View accessibilityRole="radiogroup">
            {REPORT_REASONS.map((row) => {
              const picked = reason === row.key;
              return (
                <TouchableOpacity
                  key={row.key}
                  style={styles.reason}
                  disabled={sending}
                  onPress={() => { setReason(row.key); setError(''); }}
                  accessibilityRole="radio"
                  accessibilityLabel={row.label}
                  accessibilityState={{ checked: picked, disabled: sending }}
                >
                  <Icon name={picked ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={picked ? PALETTE.blue : PALETTE.textMuted} />
                  <Text style={styles.reasonText}>{row.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <PremiumInput label="Details (optional)" value={details} onChangeText={setDetails} multiline maxLength={1000} editable={!sending} textAlignVertical="top" accessibilityLabel="Report details" />
          {error ? <Notice kind="danger" text={error} style={styles.notice} /> : null}
          <GradientButton label="Send report" icon="flag" onPress={submit} loading={sending} />
          <GradientButton label="Cancel" variant="outline" onPress={onClose} disabled={sending} style={styles.cancel} />
        </>
      )}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: SPACE.lg },
  title: { ...TYPE.heading, fontSize: 18 },
  hint: { ...TYPE.caption, fontSize: 13, lineHeight: 18, marginTop: SPACE.xs, marginBottom: SPACE.sm },
  reason: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: SIZE.touch, paddingVertical: SPACE.xs },
  reasonText: { ...TYPE.body, flex: 1, minWidth: 0, color: PALETTE.text },
  notice: { marginHorizontal: 0, marginVertical: SPACE.md },
  cancel: { marginTop: SPACE.sm },
});

// Theme-aware aliases preserve the original styles for non-React helpers.
const legacyAppearance_styles = styles;
const legacyAppearance_PALETTE = PALETTE;
