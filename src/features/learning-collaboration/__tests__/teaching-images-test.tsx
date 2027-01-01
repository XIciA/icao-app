import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { TeachingFilePicker } from '../TeachingFilePicker';
import { pickTeachingFiles } from '../teaching-image-source';

let mockId = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => 'local-' + ++mockId }));
jest.mock('../client', () => ({ captureCollaborationOwner: () => () => {}, collaborationRequest: jest.fn() }));
jest.mock('../teaching-image-source', () => ({ pickTeachingFiles: jest.fn() }));
jest.mock('../teaching-attachment', () => ({ teachingAttachmentErrorMessage: () => '上传失败，请重试' }));

const file = (name: string) => ({
  name,
  uri: 'file://' + name,
  send: jest.fn(async (id: string) => ({
    id,
    url: 'https://example.org/' + name,
    name,
    durationMillis: 0,
    mimeType: 'image/jpeg',
  })),
});

it('keeps successful homework uploads through partial failure, retries with the same id and preserves order', async () => {
  const first = file('a.jpg'),
    second = file('b.jpg'),
    third = file('c.jpg');
  second.send.mockRejectedValueOnce(new Error('offline'));
  const change = jest.fn(),
    busy = jest.fn();
  jest.mocked(pickTeachingFiles).mockResolvedValueOnce([first, second, third]).mockResolvedValueOnce([]);
  const screen = await render(<TeachingFilePicker ids={[]} disabled={false} onChange={change} onBusy={busy} />);
  await fireEvent.press(screen.getByTestId('upload-action-album'));
  await screen.findByLabelText('重试上传 b.jpg');
  expect(pickTeachingFiles).toHaveBeenCalledWith('album', 9, false);
  expect(change).toHaveBeenLastCalledWith(['local-1', 'local-3']);
  expect(busy).toHaveBeenLastCalledWith(true);
  await fireEvent.press(screen.getByLabelText('重试上传 b.jpg'));
  await waitFor(() => expect(change).toHaveBeenLastCalledWith(['local-1', 'local-2', 'local-3']));
  expect(busy).toHaveBeenLastCalledWith(false);
  expect(second.send.mock.calls).toEqual([['local-2'], ['local-2']]);
  expect(first.send).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByLabelText('移除 a.jpg'));
  await fireEvent.press(screen.getByTestId('upload-action-camera'));
  expect(pickTeachingFiles).toHaveBeenLastCalledWith('camera', 7, false);
  expect(change).toHaveBeenLastCalledWith(['local-2', 'local-3']);
});

it('limits lesson notes to nine images and permits removing one and appending another', async () => {
  const change = jest.fn(),
    busy = jest.fn();
  jest
    .mocked(pickTeachingFiles)
    .mockClear()
    .mockResolvedValueOnce(Array.from({ length: 9 }, (_, i) => file(i + '.jpg')))
    .mockResolvedValueOnce([]);
  const screen = await render(
    <TeachingFilePicker ids={[]} disabled={false} imagesOnly onChange={change} onBusy={busy} />,
  );
  await fireEvent.press(screen.getByTestId('upload-action-file'));
  await screen.findByLabelText('移除 8.jpg');
  expect(pickTeachingFiles).toHaveBeenCalledWith('file', 9, true);
  await fireEvent.press(screen.getByTestId('upload-action-album'));
  expect(pickTeachingFiles).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByLabelText('移除 8.jpg'));
  await fireEvent.press(screen.getByTestId('upload-action-album'));
  expect(pickTeachingFiles).toHaveBeenLastCalledWith('album', 1, true);
});
