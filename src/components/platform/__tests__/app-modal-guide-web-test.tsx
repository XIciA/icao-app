import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AppModal } from '../AppModal.web';
import { AppModalHostContext } from '../modal-host-context';
import { GuideBindingContext, type GuideBinding } from '@/features/usage-guide/GuideBindings';

jest.mock('react-dom', () => ({ createPortal: (children: React.ReactNode) => children }));

it('moves web teaching into the modal layer and releases it when dismissed', async () => {
  const previous = globalThis.document;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { addEventListener: jest.fn(), removeEventListener: jest.fn() } });
  const modal = jest.fn(), surface = jest.fn(() => <Text>弹层教学</Text>);
  const guide = { modal, surface } as unknown as GuideBinding;
  const host = {} as HTMLElement;
  const tree = (visible: boolean) => <GuideBindingContext.Provider value={guide}><AppModalHostContext.Provider value={host}><AppModal visible={visible}><Text>真实弹层控件</Text></AppModal></AppModalHostContext.Provider></GuideBindingContext.Provider>;
  try {
    const screen = await render(tree(true));
    expect(screen.getByText('真实弹层控件')).toBeTruthy();
    expect(screen.getByText('弹层教学')).toBeTruthy();
    const id = modal.mock.calls.find(([, open]) => open)?.[0];
    expect(id).toEqual(expect.any(String));
    expect(surface).toHaveBeenCalledWith(id);
    await screen.rerender(tree(false));
    expect(modal).toHaveBeenLastCalledWith(id, false);
    expect(screen.queryByText('弹层教学')).toBeNull();
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: previous });
  }
});

it('does not dismiss or re-present a visible modal when its callbacks change on rerender', async () => {
  const previous=globalThis.document;
  Object.defineProperty(globalThis,'document',{configurable:true,value:{addEventListener:jest.fn(),removeEventListener:jest.fn()}});
  const show=jest.fn(),dismiss=jest.fn();
  const tree=()=> <AppModalHostContext.Provider value={{} as HTMLElement}><AppModal visible onShow={()=>show()} onDismiss={()=>dismiss()} onRequestClose={()=>undefined}><Text>词义</Text></AppModal></AppModalHostContext.Provider>;
  try {
    const screen=await render(tree());await screen.rerender(tree());
    expect(show).toHaveBeenCalledTimes(1);expect(dismiss).not.toHaveBeenCalled();
    await screen.unmount();expect(dismiss).toHaveBeenCalledTimes(1);
  } finally {Object.defineProperty(globalThis,'document',{configurable:true,value:previous});}
});

it('overlays the full sheet and sends Escape only to the top confirmation', async () => {
  const previous = globalThis.document;
  const add = jest.fn(), remove = jest.fn();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { addEventListener: add, removeEventListener: remove } });
  const host = {} as HTMLElement;
  const sheet = jest.fn(), confirm = jest.fn();
  const tree = (open: boolean) => <AppModalHostContext.Provider value={host}>
    <AppModal onRequestClose={sheet}><Text>正在保存</Text></AppModal>
    <AppModal visible={open} onRequestClose={confirm}><Text>仍然返回？</Text></AppModal>
  </AppModalHostContext.Provider>;
  try {
    const screen = await render(tree(true));
    for (const label of ['正在保存', '仍然返回？']) {
      expect(screen.getByText(label).parent).toHaveStyle({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 });
    }
    expect(add).toHaveBeenCalledTimes(1);
    const key = add.mock.calls[0][1];
    key({ key: 'Escape', preventDefault: jest.fn() });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sheet).not.toHaveBeenCalled();
    await screen.rerender(tree(false));
    key({ key: 'Escape', repeat: true });
    expect(sheet).not.toHaveBeenCalled();
    key({ key: 'Escape', preventDefault: jest.fn() });
    expect(sheet).toHaveBeenCalledTimes(1);
    await screen.unmount();
    expect(remove).toHaveBeenCalledWith('keydown', key);
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: previous });
  }
});
