// SPDX-License-Identifier: Apache-2.0
/**
 * Mail center types - single entry point.
 *
 * The shapes are a one-to-one mirror of the backend Pydantic schemas. They are split
 * across three files only to stay inside the 500-line budget; every other module in
 * this feature imports from `./types` so the import surface stays one file.
 *
 * - `typesAccount`: provider/account/folder/sync/settings/assistant scope
 * - `typesContent`: messages, threads, recognition, job context, attachments
 * - `typesCompose`: compose/send/draft/attachment sources/AI drafting
 */
export * from "./typesAccount";
export * from "./typesContent";
export * from "./typesCompose";
