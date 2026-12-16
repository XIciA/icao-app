export const MEMBERSHIP_TERRITORIES = Object.freeze(['CHN', 'USA']);

export function createMembershipAvailabilityBody(productId) {
  if (typeof productId !== 'string' || productId.trim().length === 0) {
    throw new Error('App Store product ID is required for availability.');
  }
  return {
    data: {
      type: 'inAppPurchaseAvailabilities',
      attributes: { availableInNewTerritories: false },
      relationships: {
        inAppPurchase: { data: { type: 'inAppPurchases', id: productId } },
        availableTerritories: {
          data: MEMBERSHIP_TERRITORIES.map(id => ({ type: 'territories', id })),
        },
      },
    },
  };
}

export function matchesMembershipAvailability(availability, availableTerritories) {
  return availability?.data?.attributes?.availableInNewTerritories === false
    && Array.isArray(availableTerritories)
    && availableTerritories.length === MEMBERSHIP_TERRITORIES.length
    && MEMBERSHIP_TERRITORIES.every(id => availableTerritories.some(t => t?.id === id));
}
