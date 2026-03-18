import React, { createContext, useContext, useState } from 'react';

interface PasswordContextValue {
  getPassword: (filename: string) => string;
  setPassword: (filename: string, password: string) => void;
  clearPassword: (filename: string) => void;
}

const PasswordContext = createContext<PasswordContextValue>({
  getPassword: () => '',
  setPassword: () => {},
  clearPassword: () => {},
});

export function PasswordProvider({ children }: { children: React.ReactNode }) {
  const [passwords, setPasswords] = useState<Record<string, string>>({});

  const getPassword = (filename: string) => passwords[filename] ?? '';

  const setPassword = (filename: string, password: string) => {
    setPasswords(prev => ({ ...prev, [filename]: password }));
  };

  const clearPassword = (filename: string) => {
    setPasswords(prev => {
      const next = { ...prev };
      delete next[filename];
      return next;
    });
  };

  return (
    <PasswordContext.Provider value={{ getPassword, setPassword, clearPassword }}>
      {children}
    </PasswordContext.Provider>
  );
}

export function usePassword() {
  return useContext(PasswordContext);
}
