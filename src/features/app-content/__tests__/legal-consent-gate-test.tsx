import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { AppContentLegalDocument, LegalConsentReceipt, LegalConsentStatus } from '@icao/contracts/app-content';
import { ApiClientError } from '@/platform/api-client';
import { LegalConsentGate } from '../LegalConsentGate.native';
import { acceptLegalDocuments, getLegalConsentStatus } from '../legal-consent.native';

jest.mock('expo-router', () => ({ usePathname: () => '/profile' }));
jest.mock('../legal-consent.native', () => ({ acceptLegalDocuments: jest.fn(), getLegalConsentStatus: jest.fn() }));
jest.mock('@/components/navigation/TopBar', () => ({
  TopBar: ({ onBack }: { onBack: () => void }) => {
    const { Button } = jest.requireActual('react-native');
    return <Button title="返回" onPress={onBack} />;
  },
}));
jest.mock('@/components/platform/AppModal', () => ({ AppModal: jest.requireActual('react-native').View }));
jest.mock('@/components/ui', () => {
  const { Text, View, Button } = jest.requireActual('react-native');
  return {
    AppText: Text,
    Screen: ({ children, header }: React.PropsWithChildren<{ header?: React.ReactNode }>) => <View>{header}{children}</View>,
    Button: ({ children, onPress, disabled }: { children: string; onPress: () => void; disabled?: boolean }) =>
      <Button title={children} disabled={disabled} onPress={onPress} />,
  };
});

function document(id: 'agreement' | 'privacy'): AppContentLegalDocument {
  return { id, title: id, intro: '当前版本内容', version: '2', consentVersion: '2', effectiveAt: '2026-12-15',
    requiresReconsent: true, changeSummary: '文档更新说明', sections: [{ title: '正文', body: id + '-v2' }] };
}
const status: LegalConsentStatus = { accountId: 'one', required: true, releaseVersion: 2, receipt: null,
  agreement: document('agreement'), privacy: document('privacy') };
const receipt: LegalConsentReceipt = { accountId: 'one', acceptedAt: '2026-12-15T00:00:00Z', releaseVersion: 2,
  agreementVersion: '2', agreementConsentVersion: '2', privacyVersion: '2', privacyConsentVersion: '2' };
const props = { accountId: 'one', status, onStatus: jest.fn(), onSignOut: jest.fn() };

beforeEach(() => { jest.clearAllMocks(); });

it('shows both documents without accepting them, then submits the versions the user reviewed', async () => {
  jest.mocked(acceptLegalDocuments).mockResolvedValueOnce(receipt);
  const view = await render(<LegalConsentGate {...props} />);
  expect(view.getByText('确认用户协议')).toBeTruthy();
  for (const [button, body] of [['查看用户协议', 'agreement-v2'], ['查看隐私政策', 'privacy-v2']]) {
    await fireEvent.press(view.getByText(button));
    expect(view.getByText(body)).toBeTruthy();
    expect(view.queryByText('同意并继续')).toBeNull();
    await fireEvent.press(view.getByText('返回'));
    expect(acceptLegalDocuments).not.toHaveBeenCalled();
  }
  await fireEvent.press(view.getByText('同意并继续'));
  await waitFor(() => expect(props.onStatus).toHaveBeenCalledWith({ ...status, required: false, receipt }));
  expect(acceptLegalDocuments).toHaveBeenCalledWith('one', status);
});

it('keeps confirmation required if versions changed on the server', async () => {
  const fresh = { ...status, releaseVersion: 3, agreement: { ...status.agreement, version: '3' } };
  jest.mocked(acceptLegalDocuments).mockRejectedValueOnce(new ApiClientError('legal_version_changed', 409));
  jest.mocked(getLegalConsentStatus).mockResolvedValueOnce(fresh);
  const view = await render(<LegalConsentGate {...props} status={{ ...status, receipt }} />);
  expect(view.getByText('协议已更新')).toBeTruthy();
  expect(view.getAllByText('文档更新说明')).toHaveLength(1);
  await fireEvent.press(view.getByText('同意并继续'));
  await waitFor(() => expect(props.onStatus).toHaveBeenCalledWith(fresh));
  expect(props.onStatus).toHaveBeenCalledTimes(1);
  expect(view.getByText(/协议有新的更新/)).toBeTruthy();
});

it('does not display a previous account’s agreement and preserves the decline path', async () => {
  const view = await render(<LegalConsentGate {...props} accountId="two" />);
  expect(view.queryByText('同意并继续')).toBeNull();
  await view.rerender(<LegalConsentGate {...props} />);
  await fireEvent.press(view.getByText('不同意，退出登录'));
  expect(props.onSignOut).toHaveBeenCalledTimes(1);
  expect(acceptLegalDocuments).not.toHaveBeenCalled();
});
