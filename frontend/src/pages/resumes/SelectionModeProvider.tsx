// SPDX-License-Identifier: Apache-2.0
/** 多选态上下文（#6）的 Provider。语义与"为什么要有它"见 `selectionModeContext.ts`。 */
import type { ReactNode } from "react";
import { SelectionModeContext } from "./selectionModeContext";

export default function SelectionModeProvider({
  selecting,
  children,
}: {
  selecting: boolean;
  children: ReactNode;
}) {
  return (
    <SelectionModeContext.Provider value={selecting}>{children}</SelectionModeContext.Provider>
  );
}
