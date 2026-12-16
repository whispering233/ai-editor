import { useState } from "react";

export function useLocalPref<T>(read: () => T, write: (next: T) => void): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(read);
  return [
    value,
    (next) => {
      setValue(next);
      write(next);
    },
  ];
}
