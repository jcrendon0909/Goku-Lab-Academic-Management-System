export function maxNumericIdSuffix(values, prefix) {
  if (!Array.isArray(values) || typeof prefix !== "string" || !prefix) return 0;

  return values.reduce((maximum, value) => {
    if (typeof value !== "string" || !value.startsWith(prefix)) return maximum;
    const suffix = value.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) return maximum;

    const sequence = Number(suffix);
    return Number.isSafeInteger(sequence) ? Math.max(maximum, sequence) : maximum;
  }, 0);
}
