import { useEffect, useState } from 'react';

export function previewPrefix(id: string) {
  return 'fuse.preview.v1:' + id + ':';
}

export function forgetPreviews(id: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(previewPrefix(id))) localStorage.removeItem(key);
    }
  } catch { /* Storage can be disabled. */ }
}

// Each preview is keyed by build, so a new build starts with fresh state.
export function usePreviewSave<T>(key: string, fallback: T, valid: (value: T) => boolean) {
  const [initial] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const value = JSON.parse(raw) as T;
        if (valid(value)) return value;
      }
    } catch { /* Ignore unreadable snapshots. */ }
    return fallback;
  });
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      setSaved(true);
    } catch { setSaved(false); }
  }, [key, value]);
  return [value, setValue, saved] as const;
}
