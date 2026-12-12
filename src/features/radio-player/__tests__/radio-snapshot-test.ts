import { migrateRadioIntervalSeconds, parseRadioSnapshot } from '../radio-snapshot';

describe('radio snapshot interval migration', () => {
  it('keeps old snapshots compatible with the original zero-second behavior', () => {
    expect(migrateRadioIntervalSeconds({ schemaVersion: 1, rate: 1 })).toBe(0);
  });

  it('restores and normalizes the interval added by schema version 2', () => {
    expect(migrateRadioIntervalSeconds({ schemaVersion: 2, intervalSeconds: 5 })).toBe(5);
    expect(migrateRadioIntervalSeconds({ schemaVersion: 2, intervalSeconds: 99 })).toBe(30);
    expect(migrateRadioIntervalSeconds({ schemaVersion: 2, intervalSeconds: '5' })).toBe(0);
  });
});

it('preserves a legacy identity and position without inventing autoplay or accepting another owner', () => {
  expect(parseRadioSnapshot(JSON.stringify({schemaVersion:2,bankId:'opi',trackId:'stable',position:18}), 'A')).toMatchObject({trackId:'stable',position:18,playing:false});
  expect(parseRadioSnapshot(JSON.stringify({schemaVersion:3,userId:'B',bankId:'opi',trackId:'stable'}), 'A')).toBeUndefined();
  expect(parseRadioSnapshot('{invalid')).toBeUndefined();
});
