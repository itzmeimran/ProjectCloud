export function recipientCode(id: string) {
  const digits = id.replace(/-/g, "").slice(0, 12).toUpperCase();
  return [digits.slice(0, 4), digits.slice(4, 8), digits.slice(8)].join("-");
}

export function shortCode(input: string) {
  const digits = input.replace(/[-\s]/g, "");
  return /^[a-f\d]{12}$/i.test(digits) ? digits.toUpperCase() : undefined;
}
