/** Whether two collections hold the same values, ignoring order. */
export function sameMembers<T>(
  left: Iterable<T>,
  right: Iterable<T>,
): boolean {
  const a = new Set(left);
  const b = new Set(right);

  return a.size === b.size && [...a].every((value) => b.has(value));
}
