import { useScreenEvent } from "../services/screenEvents";
import React, { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react-native";
import { api } from "../services/supabase";
import { Action, Label, report } from "../ui";
export function OriginalLimit({ id }: { id: string }) {
  const [limited, set] = useState<boolean>();
  const [busy, wait] = useState(false);
  const revision = useScreenEvent("shares");
  useEffect(() => {
    let active = true;
    void api
      .from("cloud_original_limits")
      .select("item")
      .eq("item", id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error) set(!!data);
      });
    return () => {
      active = false;
    };
  }, [id, revision]);
  if (limited === undefined) return null;
  return (
    <>
      <Action
        small
        outline
        disabled={busy}
        icon={ShieldCheck}
        title={limited ? "Allow original downloads" : "Restrict to thumbnails"}
        onPress={async () => {
          wait(true);
          try {
            const table = api.from("cloud_original_limits");
            const { error } = await (
              limited
                ? table.delete().eq("item", id)
                : table.insert({ item: id })
            )
              .select("item")
              .single();
            if (error) throw Error(error.message);
            set(!limited);
          } catch (e) {
            report(e);
          } finally {
            wait(false);
          }
        }}
      />
      <Label muted size={12}>
        {limited
          ? "Recipients can access metadata and thumbnails only. Existing copies and active links are unaffected."
          : "Recipients can open and download originals."}
      </Label>
    </>
  );
}
