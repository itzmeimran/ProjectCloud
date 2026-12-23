import { create } from "zustand";

type Message = { text: string; kind: "error" | "success" };
export const useFeedback = create<{ message?: Message }>(() => ({}));
export function notify(text: string) {
  if (text) useFeedback.setState({ message: { text, kind: "success" } });
}
export function report(error: unknown) {
  useFeedback.setState({ message: {
    kind: "error", text: error instanceof Error && error.message ? error.message : "Please try again.",
  } });
}
