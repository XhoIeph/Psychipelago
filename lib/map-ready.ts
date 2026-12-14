export type BaseLayerState = 'ready' | 'pending' | 'unknown'

export function canUsePaintedMapFallback(
  tileStates: readonly BaseLayerState[],
  dynamicStates: readonly unknown[],
  requestsSucceeded: boolean,
) {
  return !tileStates.includes('pending') && !dynamicStates.includes(false) && requestsSucceeded
}
