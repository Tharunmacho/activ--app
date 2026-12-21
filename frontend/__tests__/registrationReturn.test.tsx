import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Notice, PremiumInput, PremiumFooter } from '../src/ui';
import api from '../src/services/api';
import { takePublicAction } from '../src/services/publicNavigation';
import RegistrationStep2Screen from '../src/screens/registration/RegistrationStep2Screen';

jest.mock('../src/services/api', () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock('../src/services/session', () => ({ clearSession: jest.fn(), sanitizeUser: (user: any) => user }));
jest.mock('../src/stores/exampleStore', () => ({ useAuthStore: () => ({ login: jest.fn() }) }));
jest.mock('../src/services/publicNavigation', () => ({ takePublicAction: jest.fn() }));
jest.mock('../src/hooks/useRegionCascade', () => ({ __esModule: true, default: () => ({ states: [], districts: [], blocks: [], state: '', district: '', block: '', reload: jest.fn() }) }));

test.each([null, { name: 'EventBooking', params: { eventId: 'fixture-event' } }])('registration resumes only an explicitly selected public action: %j', async resume => {
  jest.useFakeTimers();
  (api.get as jest.Mock).mockReset().mockResolvedValueOnce({ data: { data: { available: false } } }).mockResolvedValue({ data: { data: { available: true } } });
  (api.post as jest.Mock).mockReset()
    .mockRejectedValueOnce(new Error('Delivery temporarily unavailable'))
    .mockResolvedValueOnce({ data: { data: { challengeId: 'initial' } } })
    .mockResolvedValueOnce({ data: { data: { challengeId: 'resent' } } })
    .mockRejectedValueOnce(new Error('Invalid code'))
    .mockResolvedValueOnce({ data: { data: { registrationProof: 'fixture-proof' } } })
    .mockResolvedValueOnce({ data: { data: { token: 'fixture-token', user: { role: 'member', fullName: 'Fixture Member' } } } });
  (takePublicAction as jest.Mock).mockReturnValue(resume);
  const navigation = { reset: jest.fn(), navigate: jest.fn(), goBack: jest.fn() };
  let tree!: Renderer.ReactTestRenderer;
  try {
    await act(async () => { tree = Renderer.create(<RegistrationStep2Screen navigation={navigation as any} route={{ params: { email: 'fixture@example.test', password: 'Fixture-only-123', fullName: 'Fixture Member', phoneNumber: '9000000001' } } as any} />); });
    const submit = () => act(async () => { await tree.root.findByType(PremiumFooter).props.onPrimary(); });
    await submit();
    expect(api.post).not.toHaveBeenCalled();
    await submit();
    expect(navigation.reset).not.toHaveBeenCalled();
    await submit();
    await submit();
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post).toHaveBeenCalledWith('/auth/registration/challenges', { email: 'fixture@example.test', phone: '+919000000001' });
    const resend = tree.root.findAllByType(Notice).find(n => n.props.action === 'Resend codes')!;
    await act(async () => { await resend.props.onAction(); });
    for (const [label, code] of [['Email code', '111111'], ['WhatsApp code', '222222']]) {
      await act(async () => { tree.root.findAllByType(PremiumInput).find(n => n.props.label === label)!.props.onChangeText(code); });
    }
    await submit();
    expect(navigation.reset).not.toHaveBeenCalled();
    await submit();
    expect(api.post).toHaveBeenCalledWith('/auth/registration/challenges/resent/verify', { emailCode: '111111', phoneCode: '222222' });
    expect(api.post).toHaveBeenCalledWith('/auth/register/verified', expect.objectContaining({ email: 'fixture@example.test', phoneNumber: '9000000001', registrationProof: 'fixture-proof' }));
    expect(navigation.reset).toHaveBeenCalledWith(resume
      ? { index: 1, routes: [{ name: 'MemberMain' }, resume] }
      : { index: 0, routes: [{ name: 'MemberMain' }] });
  } finally { if (tree) act(() => tree.unmount()); jest.useRealTimers(); }
});
