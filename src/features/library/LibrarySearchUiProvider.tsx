import { createContext, useContext, useMemo, useState, type PropsWithChildren } from "react";

interface LibrarySearchStatus {
  count: number;
  error: string;
  indexing: boolean;
}

interface LibrarySearchUiContextValue extends LibrarySearchStatus {
  setStatus: (status: LibrarySearchStatus) => void;
}

const LibrarySearchUiContext = createContext<LibrarySearchUiContextValue | null>(null);

export const LibrarySearchUiProvider = ({ children }: PropsWithChildren) => {
  const [status, setStatus] = useState<LibrarySearchStatus>({ count: 0, error: "", indexing: false });
  const value = useMemo(() => ({ ...status, setStatus }), [status]);

  return <LibrarySearchUiContext.Provider value={value}>{children}</LibrarySearchUiContext.Provider>;
};

export const useLibrarySearchUi = () => {
  const context = useContext(LibrarySearchUiContext);

  if (!context) {
    throw new Error("useLibrarySearchUi must be used within LibrarySearchUiProvider");
  }

  return context;
};
