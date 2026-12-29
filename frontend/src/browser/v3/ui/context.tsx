import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
// SPDX-License-Identifier: Apache-2.0
/** Shared app context for the browser edition v3 UI (mirrors the reviewed prototype's app context). */
import type { MessageInstance } from "antd/es/message/interface";
import { createContext, useContext } from "react";

export type ThemeMode = string;

export interface GlobalOverlay {
  id: string;
  item?: unknown;
}

export interface V3ContextValue {
  path: string;
  tab: string | null;
  go: (to: string) => void;
  open: (id: string, item?: unknown) => void;
  close: () => void;
  overlay: GlobalOverlay | null;
  small: boolean;
  narrow: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  /** Increments after any write so read-only views can refresh. */
  refreshKey: number;
  refresh: () => void;
  message: MessageInstance;
}

export const V3Context = createContext<V3ContextValue | null>(null);

export function useV3(): V3ContextValue {
  const value = useContext(V3Context);
  if (!value) throw new Error(V3.s_ctx_error);
  return value;
}
