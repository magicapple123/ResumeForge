// SPDX-License-Identifier: Apache-2.0
/** Minimal typings for the Node built-ins used by browser unit tests (Vitest runs in Node).
 * The project intentionally does not depend on @types/node, which would change global typings
 * for every existing test and component. Keep this surface limited to what new tests import;
 * do NOT declare modules already imported with @ts-expect-error elsewhere (node:fs, node:path,
 * node:url) or those existing guards become unused. */
declare module "node:fs/promises" {
  export function readFile(path: string): Promise<Uint8Array>;
}
declare module "node:crypto" {
  export const webcrypto: Crypto;
}
declare const process: { cwd(): string };
