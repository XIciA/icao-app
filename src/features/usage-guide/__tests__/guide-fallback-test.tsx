import { act, fireEvent, render } from '@testing-library/react-native';
import { GuideOverlay } from '../GuideOverlay';
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
it.each([false, true])('handles returning to the foreground with Keyboard.metrics available: %s', async available => {
  const { AppState, Keyboard } = jest.requireActual('react-native') as typeof import('react-native');
  const original = Object.getOwnPropertyDescriptor(Keyboard, 'metrics');
  const metrics = jest.fn(() => ({ screenY: 480, screenX: 0, width: 390, height: 364 }));
  let onChange: ((state: import('react-native').AppStateStatus) => void) | undefined;
  const remove = jest.fn();
  const originalAddListener = AppState.addEventListener;
  AppState.addEventListener = (_event, listener) => { onChange = listener; return { remove }; };
  Object.defineProperty(Keyboard, 'metrics', { configurable: true, value: available ? metrics : undefined });
  try {
    const screen = await render(<GuideOverlay layer="root" topLayer="root" nodes={new Map()} prompt={null} />);
    await act(async () => { onChange?.('background'); });
    await act(async () => { onChange?.('active'); });
    expect(metrics).toHaveBeenCalledTimes(available ? 1 : 0);
    expect(screen.toJSON()).toBeNull();
    await screen.unmount();
    expect(remove).toHaveBeenCalled();
  } finally {
    AppState.addEventListener = originalAddListener;
    if (original) Object.defineProperty(Keyboard, 'metrics', original);
    else Reflect.deleteProperty(Keyboard, 'metrics');
  }
});
it('never flashes or advances an unmeasured fallback card and always allows leaving', async () => {
  jest.useFakeTimers();
  const next = jest.fn(), skip = jest.fn();
  try {
    const screen = await render(<GuideOverlay layer="root" topLayer="root" nodes={new Map()} prompt={{target:'study-open',title:'题库学习',text:'等待真实题目。',index:0,total:1,next,skip,exit:skip}} />);
    await fireEvent(screen.getByTestId('guide-overlay'), 'layout', {nativeEvent:{layout:{x:0,y:0,width:390,height:844}}});
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(screen.queryByText('等待真实题目。')).toBeNull();
    expect(screen.queryByTestId('guide-compact-hint')).toBeNull();
    expect(screen.queryByTestId('guide-hint')).toBeNull();
    await act(async () => { jest.advanceTimersByTime(8000); });
    expect(screen.getByText('当前目标尚未就绪，可返回重试或跳过教学。')).toBeTruthy();
    expect(screen.queryByText('继续')).toBeNull(); expect(next).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', {name:'跳过教学'}));
    expect(skip).toHaveBeenCalledTimes(1);
    await screen.unmount();
  } finally { jest.useRealTimers(); }
});

it('keeps one full-height backdrop through step changes, keyboard events, scoring and navigation', async () => {
  const { Keyboard, StyleSheet } = jest.requireActual('react-native') as typeof import('react-native');
  const listeners = new Map<string,(event: import('react-native').KeyboardEvent)=>void>();
  const addListener = Keyboard.addListener.bind(Keyboard);
  const subscription = jest.spyOn(Keyboard,'addListener').mockImplementation((name, callback) => {
    listeners.set(name,callback); return addListener(name,callback);
  });
  const base={target:'sentence-play',title:'题库学习',text:'点播放',index:0,total:2,skip:jest.fn(),exit:jest.fn()};
  try {
    const tree=(changes:object={})=><GuideOverlay layer="root" topLayer="root" nodes={new Map()} prompt={{...base,...changes}}/>;
    const screen=await render(tree());
    await fireEvent(screen.getByTestId('guide-overlay'),'layout',{nativeEvent:{layout:{x:0,y:0,width:390,height:844}}});
    const check=()=>{
      expect(screen.getByTestId('guide-mask').props.height).toBe(844);
      const style=StyleSheet.flatten(screen.getByRole('button',{name:'跳过教学'}).props.style);
      expect(style.width).toBe(112);expect(style.right).toBeUndefined();
      expect(screen.getByTestId('guide-backdrop')).toBeTruthy();
    };
    check();
    await act(async()=>listeners.get('keyboardDidShow')?.({duration:0,easing:'keyboard',endCoordinates:{screenY:480,screenX:0,width:390,height:364}})); check();
    await screen.rerender(tree({identity:'next',target:'sentence-text'})); check();
    await act(async()=>listeners.get('keyboardDidHide')?.({duration:0,easing:'keyboard',endCoordinates:{screenY:844,screenX:0,width:390,height:0}})); check();
    await screen.rerender(tree({activity:'waiting',next:jest.fn(),nextLabel:'暂不评分，继续教学'})); check();
    expect(screen.getByText('暂不评分，继续教学')).toBeTruthy();
    await screen.rerender(tree({transitioning:true})); check();
    expect(screen.queryByTestId('guide-hint')).toBeNull();
    await screen.unmount();
  } finally { subscription.mockRestore(); }
});


it('retains the page backdrop behind a native modal without a second set of actions', async () => {
  const prompt={target:'export-levels',text:'选择范围',index:0,total:2,skip:jest.fn(),exit:jest.fn()};
  const tree=(topLayer:string)=><GuideOverlay layer="root" topLayer={topLayer} nodes={new Map()} prompt={prompt}/>;
  const screen=await render(tree('root'));
  expect(screen.getByRole('button',{name:'跳过教学'})).toBeTruthy();
  await screen.rerender(tree('sheet'));
  expect(screen.getByTestId('guide-backdrop')).toBeTruthy();
  expect(screen.queryByRole('button',{name:'跳过教学'})).toBeNull();
  await screen.rerender(tree('root'));
  expect(screen.getByTestId('guide-backdrop')).toBeTruthy();
  expect(screen.getByRole('button',{name:'跳过教学'})).toBeTruthy();
  await screen.unmount();
});


it('uses only the foreground portal backdrop on Web', async () => {
  const {Platform}=jest.requireActual('react-native') as typeof import('react-native');
  const previous=Platform.OS;
  Object.defineProperty(Platform,'OS',{configurable:true,value:'web'});
  try {
    const prompt={target:'export-levels',text:'选择范围',index:0,total:2,skip:jest.fn(),exit:jest.fn()};
    const screen=await render(<GuideOverlay layer="root" topLayer="sheet" nodes={new Map()} prompt={prompt}/>);
    expect(screen.queryByTestId('guide-backdrop')).toBeNull();
    await screen.unmount();
  } finally {Object.defineProperty(Platform,'OS',{configurable:true,value:previous});}
});

it('keeps the moving sheet mask local and the modal controls free of a second backdrop',async()=>{
 const prompt={target:'export-levels',text:'选择范围',index:0,total:2,skip:jest.fn(),exit:jest.fn()};
 const backdrop={current:null};
 const controls=await render(<GuideOverlay layer="sheet" topLayer="sheet" backdrop={backdrop} nodes={new Map()} prompt={prompt}/>);
 expect(controls.queryByTestId('guide-backdrop')).toBeNull();
 expect(controls.getByRole('button',{name:'跳过教学'})).toBeTruthy();
 const local=await render(<GuideOverlay layer="sheet" topLayer="sheet" backdropOnly nodes={new Map()} prompt={prompt}/>);
 await fireEvent(local.getByTestId('guide-overlay'),'layout',{nativeEvent:{layout:{x:0,y:0,width:390,height:260}}});
 expect(local.getByTestId('guide-mask').props.height).toBe(260);
 expect(local.queryByRole('button',{name:'跳过教学'})).toBeNull();
 expect(local.queryByTestId('guide-hint')).toBeNull();
 await controls.unmount();await local.unmount();
});
