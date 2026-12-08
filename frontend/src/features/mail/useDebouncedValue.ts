// SPDX-License-Identifier: Apache-2.0
/** Debounced mirror of a value (search box -> list query without a request per key). */
import { useEffect, useState } from "react";

export function useDebouncedValue<T>(value: T, delay = 320): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
