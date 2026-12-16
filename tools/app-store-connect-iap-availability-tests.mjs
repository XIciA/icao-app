import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMembershipAvailabilityBody,
  matchesMembershipAvailability,
} from './lib/app-store-connect-iap-availability.mjs';

test('membership availability covers only China mainland and the United States', () => {
  const { data } = createMembershipAvailabilityBody('iap-record-id');
  assert.equal(data.attributes.availableInNewTerritories, false);
  assert.deepEqual(data.relationships.inAppPurchase.data, { type: 'inAppPurchases', id: 'iap-record-id' });
  assert.deepEqual(data.relationships.availableTerritories.data, [
    { type: 'territories', id: 'CHN' },
    { type: 'territories', id: 'USA' },
  ]);
  assert.throws(() => createMembershipAvailabilityBody(''));
});

test('accepts either order and rejects missing, duplicate, extra or future territories', () => {
  const matches = (ids, future = false) => matchesMembershipAvailability(
    { data: { attributes: { availableInNewTerritories: future } } },
    ids.map(id => ({ id })),
  );
  assert.equal(matches(['USA', 'CHN']), true);
  assert.equal(matches(['CHN', 'USA']), true);
  for (const ids of [[], ['CHN'], ['USA'], ['CHN', 'CHN'], ['USA', 'GBR'], ['CHN', 'USA', 'HKG']]) {
    assert.equal(matches(ids), false);
  }
  assert.equal(matches(['CHN', 'USA'], true), false);
});
