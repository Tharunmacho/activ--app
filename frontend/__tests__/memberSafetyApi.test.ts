import api from '../src/services/api';
import { blockConversation, deleteOwnAccount, reportContent, unblockConversation } from '../src/services/memberApi';

jest.mock('../src/services/api', () => ({ __esModule: true, default: { post: jest.fn(async () => ({ data: { data: {} } })), delete: jest.fn(async () => ({ data: { data: {} } })) } }));
beforeEach(() => jest.clearAllMocks());

test('account deletion, block and report send exactly what the server expects', async () => {
  await deleteOwnAccount('pw');
  expect(api.delete).toHaveBeenLastCalledWith('/auth/account', expect.objectContaining({ data: { confirmation: 'DELETE', password: 'pw' } }));
  await deleteOwnAccount();
  expect(api.delete).toHaveBeenLastCalledWith('/auth/account', expect.objectContaining({ data: { confirmation: 'DELETE' } }));
  await blockConversation('c1'); expect(api.post).toHaveBeenLastCalledWith('/messages/c1/block');
  await unblockConversation('c1'); expect(api.delete).toHaveBeenLastCalledWith('/messages/c1/block');
  await reportContent({ conversationId: 'c1', messageId: 'm1' }, 'spam', 'why');
  expect(api.post).toHaveBeenLastCalledWith('/messages/report', { conversationId: 'c1', messageId: 'm1', reason: 'spam', details: 'why' });
});
