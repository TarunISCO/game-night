import { useState } from 'react';

export function useLocalToggle(key: string) {
  const [{ enabled, unsaved }, setPreference] = useState(() => {
    try {
      return { enabled: window.localStorage.getItem(key) === 'on', unsaved: false };
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
      return { enabled: false, unsaved: true };
    }
  });

  function change(enabled: boolean) {
    try {
      window.localStorage.setItem(key, enabled ? 'on' : 'off');
      setPreference({ enabled, unsaved: false });
    } catch (error) {
      if (
        !(error instanceof DOMException) ||
        !['SecurityError', 'QuotaExceededError'].includes(error.name)
      ) {
        throw error;
      }
      setPreference({ enabled, unsaved: true });
    }
  }

  return { enabled, unsaved, change };
}
