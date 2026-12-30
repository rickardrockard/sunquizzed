/** A text that must say something, of at most `max` characters. */
export function textFaults(value: string, max: number) {
  if (!value.trim()) {
    return { kind: 'required' };
  }
  return value.length > max ? { kind: 'too_long', max } : undefined;
}

const WHOLE = /^-?\d+$/;

/** The number a field holds, or null when its text is not a whole number. */
export function wholeNumber(text: string): number | null {
  return WHOLE.test(text.trim()) ? Number(text) : null;
}

/**
 * A whole number within limits, as typed: the text is kept as it is, so that "2,5" is refused
 * rather than read as something else.
 */
export function numberFaults(text: string, min: number, max: number) {
  if (!text.trim()) {
    return { kind: 'required' };
  }
  const value = wholeNumber(text);
  if (value === null) {
    return { kind: 'number' };
  }
  return value < min || value > max ? { kind: 'out_of_range', min, max } : undefined;
}
