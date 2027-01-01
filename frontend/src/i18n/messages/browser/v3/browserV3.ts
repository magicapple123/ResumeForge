// SPDX-License-Identifier: Apache-2.0
/** Browser edition v3 UI copy (excluded from the migration ratchet like other message catalogs). */
import { LOCALE_STORAGE_KEY } from "../../../localeStore";
import { V3Part1 } from "./browserV3Part1";
import { V3Part2 } from "./browserV3Part2";
import { V3Part3 } from "./browserV3Part3";
import { V3Part4 } from "./browserV3Part4";
import { V3_EN } from "./browserV3En";
import { V3LiteZh } from "./browserV3Lite";
import { V3LiteExtraZh } from "./browserV3LiteExtra";
import { V3LiteEn } from "./browserV3LiteEn";
import { V3LiteExtraEn } from "./browserV3LiteExtraEn";

export const V3_ZH = {
  ...V3Part1,
  ...V3Part2,
  ...V3Part3,
  ...V3Part4,
  ...V3LiteZh,
  ...V3LiteExtraZh,
};

function isEnglishSelected(): boolean {
  try {
    return (
      typeof window !== "undefined" && window.localStorage.getItem(LOCALE_STORAGE_KEY) === "en-US"
    );
  } catch {
    return false;
  }
}

/**
 * The v3 catalog evaluates once at boot. Switching language persists the choice
 * and reloads the page so module-level navigation and settings labels are rebuilt
 * in the selected locale too; the English catalog stays small and lazy.
 */
export const V3: typeof V3_ZH = isEnglishSelected()
  ? ({ ...V3_ZH, ...V3_EN, ...V3LiteEn, ...V3LiteExtraEn } as typeof V3_ZH)
  : V3_ZH;
