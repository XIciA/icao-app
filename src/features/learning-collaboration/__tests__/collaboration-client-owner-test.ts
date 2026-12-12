import React from 'react';
import { render, act } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { collaborationRequest, currentTeachingProfile, refreshTeachingDashboard, useTeachingDashboard } from '../client';
let mockOwner = { accountId: 'student-a', generation: 1, status: 'active' };
const mockRequest = jest.fn();
const mockSet = jest.fn();
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('@/platform/storage', () => ({ __esModule: true, default: { setItem: (...args: unknown[]) => mockSet(...args) } }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => undefined }));
jest.mock('@/features/sync/learning-sync.native', () => ({ runLearningSync: jest.fn() }));
it('a same-account new login cannot reuse a previous session dashboard as current identity', async () => {
  mockRequest.mockResolvedValue({ profile: { role: 'student', status: 'approved' }, relations: [], items: [] });
  await refreshTeachingDashboard();
  expect(currentTeachingProfile()?.role).toBe('student');
  mockOwner = { ...mockOwner, generation: 2 };
  expect(currentTeachingProfile()).toBeUndefined();
  mockRequest.mockResolvedValue({ profile: null, relations: [], items: [] });
  await refreshTeachingDashboard();
  expect(currentTeachingProfile()).toBeNull();
});
it('an old dashboard response cannot overwrite the new account or cache its profile', async () => {
  let finish!: (value: unknown) => void;
  mockOwner = { accountId: 'old-student', generation: 3, status: 'active' };
  mockRequest.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  mockSet.mockClear();
  const previous = refreshTeachingDashboard();
  mockOwner = { accountId: 'new-student', generation: 4, status: 'active' };
  finish({ profile: { role: 'student', status: 'approved' }, relations: [], items: [] });
  await previous;
  expect(currentTeachingProfile()).toBeUndefined();
  expect(mockSet).not.toHaveBeenCalled();
});

it('sends JSON content type only when the teaching request has a JSON body', async () => {
  mockRequest.mockResolvedValue({ ok: true });
  await collaborationRequest('/homework-templates/template', { method: 'DELETE' });
  expect(mockRequest.mock.calls.at(-1)?.[1]).toEqual(expect.objectContaining({ method: 'DELETE', body: undefined, headers: {} }));
  await collaborationRequest('/homework-templates', { method: 'POST', body: { title: '通话练习' } });
  expect(mockRequest.mock.calls.at(-1)?.[1]).toEqual(expect.objectContaining({ body: JSON.stringify({ title: '通话练习' }), headers: { 'content-type': 'application/json' } }));
});

it('refreshes admin access changes while the existing app stays open and on foreground', async () => {
  jest.useFakeTimers();
  const previousState = AppState.currentState; AppState.currentState = 'active';
  let foreground: ((state: string) => void) | undefined;
  const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, handler: (state: string) => void) => { foreground = handler; return {remove: jest.fn()}; }) as never);
  mockOwner = {accountId:'live-student',generation:5,status:'active'};
  mockRequest.mockResolvedValue({profile:{role:'student',status:'approved'},relations:[],items:[]});
  function Observer() {useTeachingDashboard();return null;}
  const view = await render(React.createElement(Observer));
  await act(async () => {for(let i=0;i<10;i++)await Promise.resolve();});
  expect(currentTeachingProfile()?.status).toBe('approved');
  mockRequest.mockResolvedValue({profile:{role:'student',status:'rejected',accessSuspended:true},relations:[],items:[]});
  await act(async () => {await jest.advanceTimersByTimeAsync(30000);});
  expect(currentTeachingProfile()?.accessSuspended).toBe(true);
  mockRequest.mockResolvedValue({profile:{role:'student',status:'approved',accessSuspended:false},relations:[],items:[]});
  await act(async () => {foreground?.('active');for(let i=0;i<10;i++)await Promise.resolve();});
  expect(currentTeachingProfile()?.status).toBe('approved');
  await view.unmount();listener.mockRestore();AppState.currentState = previousState;jest.useRealTimers();
});
