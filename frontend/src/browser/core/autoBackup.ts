// SPDX-License-Identifier: Apache-2.0
/** Optional auto-backup to a user-chosen file; only runs while this app is open. */
import { BrowserError } from "./errors";
import { sha256Hex } from "./hash";
import type { DatasetStore } from "./datasetStore";
import type { BrowserDatabase } from "./database";
import type { BackupExportResult } from "./backup/types";
import type { RecoveryPoint } from "./model";
import type { AutoBackupPort, AutoBackupStatus } from "../platform/contracts";

const HANDLE_KEY = "autoBackupTarget";
const PREVIOUS_POINT_ID = "auto-backup-previous";
const SAVE_DEBOUNCE_MS = 1200;

type PermissionState = "granted" | "prompt" | "denied";
interface WritableLike {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}
interface HandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<WritableLike>;
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
}

export interface AutoBackupDeps {
  store: DatasetStore;
  db: BrowserDatabase;
  buildBackup: () => Promise<BackupExportResult>;
  recordAutoSuccess: (result: BackupExportResult, completedAt: string) => Promise<void>;
  recordFailure: (errorCode: string) => Promise<void>;
  picker?: () => Promise<HandleLike>;
  supported?: boolean;
  now?: () => Date;
}

type PickerWindow = Window & { showSaveFilePicker?: (options?: unknown) => Promise<HandleLike> };

export class AutoBackupManager implements AutoBackupPort {
  private readonly deps: AutoBackupDeps;
  private listeners = new Set<(status: AutoBackupStatus) => void>();
  private timer: number | undefined;
  private running: Promise<void> | null = null;
  private statusWaiters = 0;

  constructor(deps: AutoBackupDeps) {
    this.deps = deps;
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))();
  }

  private supported(): boolean {
    if (this.deps.supported !== undefined) return this.deps.supported;
    return (
      typeof window !== "undefined" &&
      typeof (window as PickerWindow).showSaveFilePicker === "function"
    );
  }

  private async getHandle(): Promise<HandleLike | undefined> {
    const handle = await this.deps.store.getHandle(HANDLE_KEY);
    return handle as unknown as HandleLike | undefined;
  }

  async initialize(): Promise<void> {
    this.deps.db.subscribeSave((status) => {
      if (status.status === "saved") {
        this.scheduleAfterSave();
        void this.emitStatus();
      } else if (status.status === "error") {
        void this.emitStatus();
      }
    });
    const enabled = await this.deps.store.getPref<boolean>("autoBackupEnabled", false);
    if (enabled && this.supported()) {
      const handle = await this.getHandle();
      if (handle) {
        try {
          const permission = await handle.queryPermission({ mode: "readwrite" });
          if (permission === "granted") void this.runAuto("startup");
        } catch {
          // Permission state is surfaced through getStatus; startup never prompts.
        }
      }
    }
    await this.emitStatus();
  }

  private scheduleAfterSave(): void {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      void this.runAuto("save");
    }, SAVE_DEBOUNCE_MS);
  }

  private async permissionOf(handle: HandleLike): Promise<PermissionState | "error"> {
    try {
      return await handle.queryPermission({ mode: "readwrite" });
    } catch {
      return "error";
    }
  }

  async getStatus(): Promise<AutoBackupStatus> {
    this.statusWaiters += 1;
    try {
      const store = this.deps.store;
      const supported = this.supported();
      const enabled = await store.getPref<boolean>("autoBackupEnabled", false);
      const handle = await this.getHandle();
      const targetName = await store.getPref<string>("autoBackupTargetName", "");
      const overwritePolicyAcknowledged = await store.getPref<boolean>(
        "autoBackupOverwritePolicy",
        false,
      );
      const lastBackupAt = (await store.getPref<string>("lastBackupAt", "")) || undefined;
      const lastDataChangeAt = (await store.getPref<string>("lastDataChangeAt", "")) || undefined;
      const lastBackupMethodRaw = await store.getPref<string>("lastBackupMethod", "");
      const lastBackupMethod =
        lastBackupMethodRaw === "auto" || lastBackupMethodRaw === "manual"
          ? lastBackupMethodRaw
          : undefined;
      let permission: AutoBackupStatus["permission"];
      if (!supported) permission = "unsupported";
      else if (!enabled || !handle) permission = "none";
      else permission = (await this.permissionOf(handle)) as AutoBackupStatus["permission"];
      return {
        supported,
        enabled,
        targetName: targetName || handle?.name || undefined,
        permission,
        overwritePolicyAcknowledged,
        lastAttemptAt: (await store.getPref<string>("autoBackupLastAttemptAt", "")) || undefined,
        lastSuccessAt: (await store.getPref<string>("autoBackupLastSuccessAt", "")) || undefined,
        lastErrorCode: (await store.getPref<string>("autoBackupLastErrorCode", "")) || undefined,
        lastBackupAt,
        lastBackupMethod,
        lastBackupFilename: (await store.getPref<string>("lastBackupFilename", "")) || undefined,
        hasPendingChanges: Boolean(
          lastDataChangeAt && (!lastBackupAt || lastDataChangeAt > lastBackupAt),
        ),
        canAutoWrite:
          supported && enabled && permission === "granted" && overwritePolicyAcknowledged,
      };
    } finally {
      this.statusWaiters -= 1;
    }
  }

  private async emitStatus(): Promise<void> {
    const status = await this.getStatus();
    for (const listener of this.listeners) listener(status);
  }

  subscribe(listener: (status: AutoBackupStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called by the manual export path so the status panel refreshes immediately. */
  notifyExternalBackup(): void {
    void this.emitStatus();
  }

  async acknowledgeOverwritePolicy(): Promise<void> {
    await this.deps.store.setPref("autoBackupOverwritePolicy", true);
    await this.emitStatus();
  }

  async chooseTarget(): Promise<AutoBackupStatus> {
    if (!this.supported())
      throw new BrowserError("storage.unsupported", {
        detail: "File System Access API unavailable",
      });
    const picker =
      this.deps.picker ??
      (() =>
        (window as PickerWindow).showSaveFilePicker!({
          suggestedName: "resumeforge-auto-backup.zip",
          types: [{ accept: { "application/zip": [".zip"] } }],
        }));
    let handle: HandleLike;
    try {
      handle = await picker();
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return this.getStatus();
      throw new BrowserError("storage.writeFailed", { detail: "file picker failed", cause: error });
    }
    await this.deps.store.setHandle(HANDLE_KEY, handle as unknown as FileSystemFileHandle);
    await this.deps.store.setPref("autoBackupEnabled", true);
    await this.deps.store.setPref("autoBackupTargetName", handle.name);
    await this.deps.store.setPref("autoBackupOverwritePolicy", true);
    await this.deps.store.setPref("autoBackupLastErrorCode", "");
    await this.runAuto("manual");
    return this.getStatus();
  }

  async reauthorize(): Promise<AutoBackupStatus> {
    const handle = await this.getHandle();
    if (!handle)
      throw new BrowserError("backup.importFailed", { detail: "no auto-backup target selected" });
    let permission: PermissionState;
    try {
      permission = await handle.requestPermission({ mode: "readwrite" });
    } catch (error) {
      await this.deps.store.setPref("autoBackupLastErrorCode", "storage.writeFailed");
      throw new BrowserError("storage.writeFailed", {
        detail: "permission request failed",
        cause: error,
      });
    }
    if (permission === "granted") await this.runAuto("reauthorize");
    else await this.emitStatus();
    return this.getStatus();
  }

  async disable(): Promise<void> {
    await this.deps.store.setPref("autoBackupEnabled", false);
    await this.deps.store.setPref("autoBackupTargetName", "");
    await this.deps.store.setPref("autoBackupOverwritePolicy", false);
    await this.deps.store.setPref("autoBackupLastErrorCode", "");
    await this.deps.store.deleteHandle(HANDLE_KEY);
    await this.emitStatus();
  }

  async runAutoNow(): Promise<AutoBackupStatus> {
    await this.runAuto("manual");
    return this.getStatus();
  }

  private async runAuto(reason: "startup" | "save" | "manual" | "reauthorize"): Promise<void> {
    if (this.running) {
      await this.running;
      return;
    }
    const task = this.performAuto(reason);
    this.running = task;
    try {
      await task;
    } finally {
      this.running = null;
    }
  }

  private async performAuto(reason: "startup" | "save" | "manual" | "reauthorize"): Promise<void> {
    const store = this.deps.store;
    const enabled = await store.getPref<boolean>("autoBackupEnabled", false);
    const handle = await this.getHandle();
    if (!enabled || !handle) return;
    const nowIso = this.now().toISOString();
    await store.setPref("autoBackupLastAttemptAt", nowIso);
    const permission = await this.permissionOf(handle);
    if (permission !== "granted") {
      if (reason !== "startup")
        await store.setPref("autoBackupLastErrorCode", "storage.writeFailed");
      await this.emitStatus();
      return;
    }
    let writable: WritableLike | null = null;
    try {
      const result = await this.deps.buildBackup();
      // Preserve the previous generation before overwriting the target file.
      try {
        const existing = await handle.getFile();
        const previousBytes = await existing.arrayBuffer();
        if (previousBytes.byteLength > 0) {
          const previous: RecoveryPoint = {
            id: PREVIOUS_POINT_ID,
            reason: "auto-backup-previous",
            label: existing.name || handle.name,
            createdAt: nowIso,
            kind: "backup-file",
            datasetName: existing.name || handle.name,
            sizeBytes: previousBytes.byteLength,
            backupFile: {
              filename: existing.name || handle.name,
              bytes: previousBytes,
              sha256: await sha256Hex(previousBytes),
              formatVersion: 0,
            },
          };
          await store.putRecoveryPoint(previous);
        }
      } catch (error) {
        // If the old file cannot be read, do not overwrite it silently.
        throw new BrowserError("storage.writeFailed", {
          detail: "cannot read previous backup generation",
          cause: error,
        });
      }
      writable = await handle.createWritable();
      await writable.write(result.blob);
      await writable.close();
      writable = null;
      const completedAt = this.now().toISOString();
      await this.deps.recordAutoSuccess(result, completedAt);
      await store.setPref("autoBackupLastAttemptAt", completedAt);
    } catch (error) {
      if (writable?.abort) {
        try {
          await writable.abort();
        } catch {
          /* ignore abort failures */
        }
      }
      const code = error instanceof BrowserError ? error.code : "storage.writeFailed";
      await store.setPref("autoBackupLastErrorCode", code);
      await this.deps.recordFailure(code);
    }
    await this.emitStatus();
  }
}
