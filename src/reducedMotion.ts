/** Whether the device asks for less movement. Then nothing should move just for show. */
export function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
