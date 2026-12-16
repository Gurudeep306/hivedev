/** True in the static demo build (VITE_DEMO=1). A constant, so normal builds drop every demo-only branch. */
export const DEMO = import.meta.env.VITE_DEMO === '1';
