// SPDX-License-Identifier: Apache-2.0
/** React binding for the browser platform (the only data/network boundary for pages). */
import { createContext, useContext, type ReactNode } from "react";
import type { BrowserPlatform } from "./contracts";

const BrowserPlatformContext = createContext<BrowserPlatform | null>(null);

export function BrowserPlatformProvider({
  platform,
  children,
}: {
  platform: BrowserPlatform;
  children: ReactNode;
}) {
  return (
    <BrowserPlatformContext.Provider value={platform}>{children}</BrowserPlatformContext.Provider>
  );
}

export function useBrowserPlatform(): BrowserPlatform {
  const value = useContext(BrowserPlatformContext);
  if (!value) {
    throw new Error("browser.platform.providerMissing");
  }
  return value;
}
