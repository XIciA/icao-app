import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AudioMessageComposer } from '../AudioMessageComposer';
const mockUpload = jest.fn();
const mockCleanup = jest.fn();
let mockOwner = { accountId: 'student-a', generation: 1, status: 'active' };
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++mockUuid}` }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => undefined }));
jest.mock('../client', () => ({ captureCollaborationOwner: () => { const owner = mockOwner; return () => { if (owner.accountId !== mockOwner.accountId || owner.generation !== mockOwner.generation) throw new Error('account_changed'); }; } }));
jest.mock('../recording-archive', () => ({ uploadCollaborationAudio: (...args: unknown[]) => mockUpload(...args) }));
jest.mock('@/features/question-bank/recording/recording-repository', () => ({ recordingRepository: { cleanupSession: (...args: unknown[]) => mockCleanup(...args), discard: jest.fn() } }));
jest.mock('@/features/question-bank/components/StudyAudioPlayer', () => ({ StudyAudioPlayer: () => null }));
jest.mock('../TeachingRecordingControl', () => ({ TeachingRecordingControl: ({ onRecorded }: { onRecorded: (asset: unknown) => void }) => { const { Button } = jest.requireActual('react-native'); return <Button title="test-record" onPress={() => onRecorded({ id: 'one-recording', uri: 'file:///one.m4a', durationMillis: 1000 })}/>; } }));
beforeEach(() => { jest.clearAllMocks(); mockOwner = { accountId: 'student-a', generation: 1, status: 'active' }; });
it('retries a lost upload response with the same media ID, without duplicating submission', async () => {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  mockUpload.mockRejectedValueOnce(new Error('response_lost')).mockResolvedValue({ id: 'saved' });
  const screen = await render(<AudioMessageComposer onSubmit={onSubmit}/>);
  await fireEvent.press(screen.getByText('test-record'));
  await fireEvent.press(screen.getByText('发送'));
  await waitFor(() => expect(screen.getByText('未发送成功，文字和录音已保留，请重试。')).toBeTruthy());
  expect(onSubmit).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('发送'));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('', ['saved']));
  expect(mockUpload.mock.calls[0][1]).toBe(mockUpload.mock.calls[1][1]);
  expect(onSubmit).toHaveBeenCalledTimes(1);
});
it('drops draft UI on account switch and cannot submit old audio after an in-flight upload', async () => {
  let finish!: (value: unknown) => void;
  mockUpload.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const onSubmit = jest.fn();
  const screen = await render(<AudioMessageComposer onSubmit={onSubmit}/>);
  await fireEvent.changeText(screen.getByLabelText('文字内容'), 'private draft');
  await fireEvent.press(screen.getByText('test-record'));
  await fireEvent.press(screen.getByText('发送'));
  await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
  mockOwner = { accountId: 'student-b', generation: 2, status: 'active' };
  await screen.rerender(<AudioMessageComposer onSubmit={onSubmit}/>);
  expect(screen.getByLabelText('文字内容').props.value).toBe('');
  await act(async () => { finish({ id: 'saved' }); });
  expect(onSubmit).not.toHaveBeenCalled();
  expect(mockCleanup).toHaveBeenCalled();
});

it('places recording/file tools on the left and the submit button on the right in one toolbar', async () => {
  const screen = await render(<AudioMessageComposer allowFiles onSubmit={jest.fn()} label="发送回复" />);
  const toolbar = screen.getByTestId('audio-composer-toolbar');
  const tools = screen.getByTestId('audio-composer-tools');
  const submit = screen.getByTestId('audio-composer-submit');
  expect(toolbar.children[0]).toBe(tools);
  expect(toolbar.children[1]).toBe(submit);
  expect(screen.getByText('test-record')).toBeTruthy();
  expect(screen.getByText('添加附件')).toBeTruthy();
  expect(screen.getByText('发送回复')).toBeTruthy();
});

let mockFileId = 0;
jest.mock('../TeachingFilePicker', () => ({
  TeachingFilePicker: ({ disabled, ids, onChange }: { disabled: boolean; ids:string[]; onChange: (ids:string[]) => void }) => {
    const { Button } = jest.requireActual('react-native');
    return <>
      <Button title="添加附件" disabled={disabled || ids.length >= 9} onPress={() => onChange([...ids, 'file-' + ++mockFileId])} />
      {ids.map(id=><Button key={id} title="移除附件" onPress={()=>onChange(ids.filter(other=>other!==id))}/>)}
    </>;
  },
}));
it('F11 blocks whitespace, sends trimmed text only once and can re-record after removal', async () => {
  let resolve!: () => void;
  const onSubmit = jest.fn(() => new Promise<void>(end => { resolve = end; }));
  const screen = await render(<AudioMessageComposer onSubmit={onSubmit} />);
  await fireEvent.changeText(screen.getByLabelText('文字内容'), '   ');
  await fireEvent.press(screen.getByText('发送'));
  expect(onSubmit).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('文字内容'), ' 作业内容 ');
  await fireEvent.press(screen.getByText('发送'));
  await fireEvent.press(screen.getByRole('button', { busy: true }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(onSubmit).toHaveBeenCalledWith('作业内容', []);
  await act(async () => resolve());
  await fireEvent.press(screen.getByText('test-record'));
  await fireEvent.press(screen.getByText('移除语音'));
  expect(screen.queryByText('移除语音')).toBeNull();
  await fireEvent.press(screen.getByText('test-record'));
  expect(screen.getByText('移除语音')).toBeTruthy();
});
it('F11 enforces nine attachments, removes by position and accepts a files-only message', async () => {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  mockFileId = 0;
  const screen = await render(<AudioMessageComposer allowFiles onSubmit={onSubmit} />);
  for (let i = 0; i < 10; i++) await fireEvent.press(screen.getByText('添加附件'));
  expect(screen.getAllByText('移除附件')).toHaveLength(9);
  await fireEvent.press(screen.getAllByText('移除附件')[1]);
  await fireEvent.press(screen.getByText('添加附件'));
  await fireEvent.press(screen.getByText('发送'));
  expect(onSubmit).toHaveBeenCalledWith('', [1,3,4,5,6,7,8,9,10].map(i => 'file-' + i));
});
