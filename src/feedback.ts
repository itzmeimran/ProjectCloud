import { create } from "zustand";

type Message = { undo?:()=>Promise<void>; account?:string; text: string; kind: "error" | "success" };
export const useFeedback = create<{ message?: Message }>(() => ({}));
export function notify(text: string,undo?:()=>Promise<void>,account?:string) {
  if (text) useFeedback.setState({ message: { text, kind: "success",undo,account } });
}
export function report(error: unknown) {
  useFeedback.setState({ message: {
    kind: "error", text: error instanceof Error && error.message ? error.message : "Please try again.",
  } });
}
