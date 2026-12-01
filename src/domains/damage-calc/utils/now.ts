export function nowMs(): number {
  return typeof performance !== 'undefined' &&
    performance !== null &&
    typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}
