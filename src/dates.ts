export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Calendar dates follow the device's local day. Only API payloads use UTC.
export function formatDate(value: number | string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return date.getDate() + " " + months[date.getMonth()] + " " + date.getFullYear();
}

export function endOfLocalDay(day: number) {
  const date = new Date(day);
  date.setHours(23, 59, 59, 999);
  return date.toISOString();
}
