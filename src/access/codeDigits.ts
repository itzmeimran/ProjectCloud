export function clipboardCode(text: string, length: number) {
  const digits = text.replace(/[\s-]/g, "");
  return digits.length === length && /^\d+$/.test(digits) ? digits : undefined;
}

// Native paste can insert a complete code in the middle of an existing entry.
export function codeDigits(previous: string, input: string, length: number) {
  const digits = input.replace(/\D/g, "");
  if (digits.length === length + previous.length) {
    // The input normally keeps its cursor at the end. Prefer that position
    // when the pasted code and the existing digits have a common suffix.
    for (let start = previous.length; start >= 0; start--) {
      if (digits.slice(0, start) + digits.slice(start + length) === previous)
        return digits.slice(start, start + length);
    }
  }
  return digits.slice(0, length);
}
