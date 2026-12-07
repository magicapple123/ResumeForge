// SPDX-License-Identifier: Apache-2.0
/** Renders exactly one overlay for the current state-machine value. */
import MailAccountsModal from "./MailAccountsModal";
import MailAssistantScopeModal from "./MailAssistantScopeModal";
import MailBindAccountModal from "./MailBindAccountModal";
import MailClassifierInfoModal from "./MailClassifierInfoModal";
import MailComposeModal from "./MailComposeModal";
import MailLinkJobModal from "./MailLinkJobModal";
import MailRecognitionConfirmModal from "./MailRecognitionConfirmModal";
import type { MailOverlay } from "./mailOverlay";
import type {
  MailAccount,
  MailAiStatus,
  MailMessageDetail,
  MailRecognitionConfirmIn,
} from "./types";

interface Props {
  overlay: MailOverlay;
  accounts: MailAccount[];
  aiStatus: MailAiStatus | undefined;
  detail: MailMessageDetail | undefined;
  selectedAccountId: number | "all";
  accountsLoading: boolean;
  accountsError: string;
  removing: boolean;
  recognitionSubmitting: boolean;
  recognitionError: string;
  linkSubmitting: boolean;
  linkError: string;
  onClose: () => void;
  onSelectAccount: (id: number | "all") => void;
  onOpenBind: (mode: "create" | "reauth", account: MailAccount | null) => void;
  onRemoveAccount: (account: MailAccount) => void;
  onReloadAccounts: () => void;
  onBindSaved: (account: MailAccount, mode: "create" | "reauth") => void;
  onComposeSent: (threadId: number | null) => void;
  onDraftChanged: () => void;
  onRecognitionSubmit: (payload: MailRecognitionConfirmIn) => void;
  onLinkSubmit: (payload: { jobId: number | null; createJob: boolean }) => void;
  onScopeSaved: () => void;
}

export default function MailOverlays({
  overlay,
  accounts,
  aiStatus,
  detail,
  selectedAccountId,
  accountsLoading,
  accountsError,
  removing,
  recognitionSubmitting,
  recognitionError,
  linkSubmitting,
  linkError,
  onClose,
  onSelectAccount,
  onOpenBind,
  onRemoveAccount,
  onReloadAccounts,
  onBindSaved,
  onComposeSent,
  onDraftChanged,
  onRecognitionSubmit,
  onLinkSubmit,
  onScopeSaved,
}: Props) {
  if (!overlay) return null;

  switch (overlay.kind) {
    case "accounts":
      return (
        <MailAccountsModal
          accounts={accounts}
          selectedAccountId={selectedAccountId}
          loading={accountsLoading}
          error={accountsError}
          removing={removing}
          onClose={onClose}
          onSelect={(id) => {
            onSelectAccount(id);
            onClose();
          }}
          onBind={() => onOpenBind("create", null)}
          onReauth={(account) => onOpenBind("reauth", account)}
          onRemove={onRemoveAccount}
        />
      );
    case "bind":
      return (
        <MailBindAccountModal
          mode={overlay.mode}
          account={overlay.account}
          onClose={onClose}
          onSaved={onBindSaved}
        />
      );
    case "compose":
      return (
        <MailComposeModal
          seed={overlay.seed}
          accounts={accounts}
          aiStatus={aiStatus}
          onClose={onClose}
          onSent={onComposeSent}
          onDraftChanged={onDraftChanged}
        />
      );
    case "recognition":
      return detail ? (
        <MailRecognitionConfirmModal
          detail={detail}
          submitting={recognitionSubmitting}
          error={recognitionError}
          onClose={onClose}
          onSubmit={onRecognitionSubmit}
        />
      ) : null;
    case "linkJob":
      return (
        <MailLinkJobModal
          submitting={linkSubmitting}
          error={linkError}
          onClose={onClose}
          onSubmit={onLinkSubmit}
        />
      );
    case "assistantScope":
      return (
        <MailAssistantScopeModal
          accounts={accounts}
          aiStatus={aiStatus}
          initialThreadId={overlay.threadId}
          onClose={onClose}
          onSaved={() => {
            onScopeSaved();
            onReloadAccounts();
          }}
        />
      );
    case "classifier":
      return <MailClassifierInfoModal onClose={onClose} />;
    default:
      return null;
  }
}
