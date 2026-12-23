import React, { useState } from "react";
import { View } from "react-native";
import { ArrowRight, CloudUpload, Files, HardDrive, Search, Share2, ShieldCheck, X } from "lucide-react-native";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import type { Props } from "../routes";
import { Action, Field, Label } from "../ui";
import { findHelpTopics } from "./helpTopics";
import { ProfilePage } from "./ProfilePage";
import { ExpandableRow, SettingsGroup } from "./SettingsGroup";

const icons = { files: Files, backup: CloudUpload, sharing: Share2, storage: HardDrive, security: ShieldCheck };

export function HelpScreen({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const topics = findHelpTopics(query);
  function search(value: string) {
    setQuery(value);
    setExpanded("");
  }
  return (
    <ProfilePage title="Help and support" navigation={navigation}>
      <Field variant="auth" hint="How can we help?" placeholder="Search questions and answers"
        value={query} onChangeText={search}
        trailing={query ? <Action plain iconOnly icon={X} title="Clear search" onPress={() => search("")} /> : undefined} />
      <View style={{ gap: 22, paddingTop: 8, paddingBottom: 24 }}>
        {topics.map(topic => (
          <SettingsGroup key={topic.icon} title={topic.title} icon={icons[topic.icon]} inset={16}>
            {topic.questions.map(([question, answer, page]) => (
              <ExpandableRow key={question} title={question} expanded={expanded === question}
                toggle={() => setExpanded(expanded === question ? "" : question)}>
                <Label muted size={14}>{answer}</Label>
                <Action small plain icon={ArrowRight} iconPosition="end" style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
                  title={"Open " + (page === "Shared" ? "Shared files" : page === "Automatic backup" ? "Backup" : page)}
                  onPress={() => {
                    if (page === "Files" || page === "Shared" || page === "Favorites") {
                      navigation.push("Workspace", { tab: page });
                    } else navigation.push("Utility", { page });
                  }} />
              </ExpandableRow>
            ))}
          </SettingsGroup>
        ))}
        {!topics.length && (
          <AnimatedEmptyState icon={Search} title="No matching questions" detail="Try a shorter search like “backup” or “sharing”.">
            <Action small plain icon={X} title="Clear search" onPress={() => search("")} />
          </AnimatedEmptyState>
        )}
      </View>
    </ProfilePage>
  );
}
