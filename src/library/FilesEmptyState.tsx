import React from "react";
import { Folder, ListFilter, Plus, Search, X } from "lucide-react-native";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import { Action } from "../ui";

export function FilesEmptyState({ query, filtered, folder, searching, clear, add }: {
  query: string;
  filtered: boolean;
  folder: boolean;
  searching: boolean;
  clear: () => void;
  add: () => void;
}) {
  if (query.trim() || filtered) {
    return (
      <AnimatedEmptyState icon={query.trim() ? Search : ListFilter} title="No matching files"
        detail={filtered ? "Try a different file type, size or date range." : "Try a different file or folder name."}>
        <Action small outline icon={X} title={filtered ? (query.trim() ? "Clear search and filters" : "Clear filters") : "Clear search"} onPress={clear} />
      </AnimatedEmptyState>
    );
  }
  if (searching) {
    return <AnimatedEmptyState icon={Search} title="Find your files" detail="Search by file or folder name." />;
  }
  return (
    <AnimatedEmptyState icon={Folder} title={folder ? "This folder is empty" : "No files yet"}
      detail="Upload a file or create a folder to get started.">
      <Action small outline icon={Plus} title="Add files or folders" onPress={add} />
    </AnimatedEmptyState>
  );
}
