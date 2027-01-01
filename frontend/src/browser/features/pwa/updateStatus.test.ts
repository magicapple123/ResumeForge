// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { PWA_ERROR_CODES } from "../../core/pwa";
import type { UpdateState } from "../../platform/contracts";
import { isWarningNotice, updateNoticeKey, updateStatusKey } from "./updateStatus";

const base: UpdateState = { registered: true, updateAvailable: false, activating: false };

describe("updateStatusKey", () => {
  it("maps idle, latest, available and activating states in priority order", () => {
    expect(updateStatusKey(base, false)).toBe("browserPwa.update.status.idle");
    expect(updateStatusKey({ ...base, lastCheckedAt: "2026-12-28T13:00:00.000Z" }, false)).toBe(
      "browserPwa.update.status.latest",
    );
    expect(
      updateStatusKey({ ...base, updateAvailable: true, errorCode: PWA_ERROR_CODES.offline }, true),
    ).toBe("browserPwa.update.status.available");
    expect(updateStatusKey({ ...base, updateAvailable: true, activating: true }, false)).toBe(
      "browserPwa.update.status.activating",
    );
  });

  it("maps error codes and offline state", () => {
    expect(updateStatusKey({ ...base, errorCode: PWA_ERROR_CODES.unsupported }, false)).toBe(
      "browserPwa.update.status.unsupported",
    );
    expect(updateStatusKey({ ...base, errorCode: PWA_ERROR_CODES.offline }, false)).toBe(
      "browserPwa.update.status.offline",
    );
    expect(updateStatusKey(base, true)).toBe("browserPwa.update.status.offline");
    for (const code of [
      PWA_ERROR_CODES.applyFailed,
      PWA_ERROR_CODES.activateTimeout,
      PWA_ERROR_CODES.noWaitingWorker,
    ]) {
      expect(updateStatusKey({ ...base, errorCode: code }, false)).toBe(
        "browserPwa.update.status.applyError",
      );
    }
    expect(updateStatusKey({ ...base, errorCode: PWA_ERROR_CODES.updateFailed }, false)).toBe(
      "browserPwa.update.status.error",
    );
    expect(updateStatusKey({ ...base, errorCode: PWA_ERROR_CODES.registerFailed }, false)).toBe(
      "browserPwa.update.status.error",
    );
  });
});

describe("updateNoticeKey", () => {
  it("maps blocked/saveFailed/failed outcomes and hides silent successes", () => {
    expect(updateNoticeKey("blocked")).toBe("browserPwa.update.blockedDirty");
    expect(updateNoticeKey("blockedOtherTab")).toBe("browserPwa.update.blockedOtherTab");
    expect(updateNoticeKey("saveFailed")).toBe("browserPwa.update.saveFailed");
    expect(updateNoticeKey("failed")).toBe("browserPwa.update.applyFailed");
    expect(updateNoticeKey("applied")).toBeNull();
    expect(updateNoticeKey("noUpdate")).toBeNull();
    expect(isWarningNotice("browserPwa.update.blockedDirty")).toBe(true);
    expect(isWarningNotice("browserPwa.update.blockedOtherTab")).toBe(true);
    expect(isWarningNotice("browserPwa.update.saveFailed")).toBe(false);
    expect(isWarningNotice(null)).toBe(false);
  });
});
