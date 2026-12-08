// SPDX-License-Identifier: Apache-2.0
/** Cross-file AI preference shape shared by account/content/compose types. */

export interface MailAiPreferences {
  tone: string;
  length: string;
  language: string;
  instruction: string;
  updated_at?: string | null;
}
