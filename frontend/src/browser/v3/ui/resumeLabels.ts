// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Shared display labels for browser v3 resume views. */
export const TEMPLATE_KEYS = [
  "classic",
  "modern",
  "compact",
  "elegant",
  "minimal",
  "scholar",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const TEMPLATE_NAMES: Record<string, string> = {
  classic: V3.s_c0ca4b88,
  modern: V3.s_78884eaf,
  compact: V3.s_d0e259b0,
  elegant: V3.s_63f46c4b,
  minimal: V3.s_4d9492c5,
  scholar: V3.s_38dd307f,
};

export function templateName(key: string | null | undefined): string {
  return TEMPLATE_NAMES[String(key ?? "")] ?? V3.s_c0ca4b88;
}

const NAME_TO_KEY: Record<string, TemplateKey> = {
  [V3.s_c0ca4b88]: "classic",
  [V3.s_78884eaf]: "modern",
  [V3.s_d0e259b0]: "compact",
  [V3.s_63f46c4b]: "elegant",
  [V3.s_4d9492c5]: "minimal",
  [V3.s_38dd307f]: "scholar",
};

export function templateKeyFrom(value: unknown): TemplateKey {
  if (typeof value !== "string") return "classic";
  if ((TEMPLATE_KEYS as readonly string[]).includes(value)) return value as TemplateKey;
  return NAME_TO_KEY[value] ?? "classic";
}
