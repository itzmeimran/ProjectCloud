import { create } from "zustand";

export const topics = ["shares", "inbox", "devices", "settings"] as const;
export type Topic = typeof topics[number];
type Counters = Partial<Record<Topic, number>>;
const initial = { shares: 0, inbox: 0, devices: 0, settings: 0 };
export const screens = create(() => ({ ...initial, connected: false }));
export function useScreenEvent(topic: Topic) {
  return screens(s => s[topic]);
}
export function signalScreen(topic: Topic) {
  screens.setState(s => ({ [topic]: s[topic] + 1 }));
}

// Counters belong to a signed-in account. Duplicate and out-of-order
// deliveries, including catch-up reads racing Realtime, are harmless.
export function screenCursor() {
  const seen = { ...initial };
  return (row: Counters) => {
    for (const topic of topics) {
      const value = row[topic] ?? 0;
      if (value > seen[topic]) {
        seen[topic] = value;
        signalScreen(topic);
      }
    }
  };
}
