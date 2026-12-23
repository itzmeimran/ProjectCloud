import React, { createContext, useState, type PropsWithChildren } from "react";

type Metadata = { width?: number; height?: number; duration?: number; fps?: number | null };
export const MediaMetadata = createContext<Metadata>({});
export const ReportMetadata = createContext<(data: Metadata) => void>(() => {});

export function MediaMetadataProvider({ id, children }: PropsWithChildren<{ id: string }>) {
  const [value, setValue] = useState<{ id: string; data: Metadata }>();
  const report = React.useCallback((data: Metadata) => setValue({ id, data }), [id]);
  return (
    <ReportMetadata.Provider value={report}>
      <MediaMetadata.Provider value={value?.id === id ? value.data : {}}>
        {children}
      </MediaMetadata.Provider>
    </ReportMetadata.Provider>
  );
}
