import React, { useState } from "react";
import { Share } from "react-native";
import {
  Save, Check, Globe, Lock, Share2, UserMinus } from "lucide-react-native";
import { Entry } from "./model";
import { Action, Field, Label, report, Row } from "../ui";
import { workspace } from "../services/workspace";
export function Sharing({ file }: { file: Entry }) {
  const [email, setEmail] = useState(""),
    [role, setRole] = useState<"Viewer" | "Editor">("Viewer");
  const people = file.people ?? [];
  const access = file.access ?? "Restricted";
  async function invite() {
    const address = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(address))
      throw Error("Enter a valid demo email address.");
    await workspace.tag(file.id, {
      shared: "by",
      people: [
        ...people.filter((p) => p.email !== address),
        { email: address, role },
      ],
    });
    setEmail("");
  }
  return (
    <>
      <Label muted>
        Access settings are stored on this device. Invitations and public links
        are simulated.
      </Label>
      <Label strong>Link access</Label>
      {(["Restricted", "Anyone with the link"] as const).map((a) => (
        <Row
          key={a}
          title={a}
          detail={access === a ? "Selected" : undefined}
          icon={a === "Restricted" ? Lock : Globe}
          onPress={() =>
            workspace.tag(file.id, { access: a, shared: "by" }).catch(report)
          }
        />
      ))}
      <Label strong>Invite by email</Label>
      <Field
        email
        hint="Demo email address"
        value={email}
        onChangeText={setEmail}
      />
      <Row
        title={"Permission · " + role}
        detail="Tap to change"
        icon={Check}
        onPress={() => setRole(role === "Viewer" ? "Editor" : "Viewer")}
      />
      <Action
        icon={Save}
        title="Save demo invitation"
        disabled={!email.trim()}
        onPress={() => invite().catch(report)}
      />
      <Label strong>Manage access</Label>
      {people.length ? (
        people.map((p) => (
          <Row
            key={p.email}
            title={p.email}
            detail={p.role + " · Tap to remove access"}
            icon={UserMinus}
            onPress={() =>
              workspace
                .tag(file.id, {
                  people: people.filter((x) => x.email !== p.email),
                })
                .catch(report)
            }
          />
        ))
      ) : (
        <Label muted>Only you have access.</Label>
      )}
      <Action
        title="Share demo details"
        icon={Share2}
        onPress={() =>
          workspace
            .share(file)
            .then((message) => Share.share({ message }))
            .catch(report)
        }
      />
    </>
  );
}
