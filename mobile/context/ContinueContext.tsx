import React, { createContext, useContext, useState } from 'react';

export interface ContinueFile {
  name: string;
  uri: string;
}

interface ContinueContextValue {
  continueFile: ContinueFile | null;
  setContinueFile: (file: ContinueFile | null) => void;
  clearContinueFile: () => void;
}

const ContinueContext = createContext<ContinueContextValue>({
  continueFile: null,
  setContinueFile: () => {},
  clearContinueFile: () => {},
});

export function ContinueProvider({ children }: { children: React.ReactNode }) {
  const [continueFile, setContinueFileState] = useState<ContinueFile | null>(null);

  const setContinueFile = (file: ContinueFile | null) => setContinueFileState(file);
  const clearContinueFile = () => setContinueFileState(null);

  return (
    <ContinueContext.Provider value={{ continueFile, setContinueFile, clearContinueFile }}>
      {children}
    </ContinueContext.Provider>
  );
}

export function useContinue() {
  return useContext(ContinueContext);
}
