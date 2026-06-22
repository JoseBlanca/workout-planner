// Small test-only helpers to access array elements without non-null assertions
// (the project enables `noUncheckedIndexedAccess`). A missing element is a test
// invariant violation, so throwing a real Error here is appropriate.

export function at<T>(array: readonly T[], index: number): T {
  const value = array[index];
  if (value === undefined) {
    throw new Error(`Expected an element at index ${index} (length ${array.length})`);
  }
  return value;
}

export function first<T>(array: readonly T[]): T {
  return at(array, 0);
}
