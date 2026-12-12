import { useSyncExternalStore } from 'react'

function subscribe() {
  // No external source: this only needs to flip once, after hydration.
  return () => {}
}

/**
 * True after hydration in the browser, false during SSR and on the server.
 * Used to avoid theme/icon hydration mismatches without a setState-in-effect.
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
}
