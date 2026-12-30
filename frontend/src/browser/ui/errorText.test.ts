// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { browserErrorKey } from "./errorText";

describe("browserErrorKey", () => {
  it("maps PWA update failures to user-facing PWA copy instead of the generic fallback", () => {
    expect(browserErrorKey("pwa.offline")).toBe("browserPwa.update.status.offline");
    expect(browserErrorKey("pwa.unsupported")).toBe("browserPwa.update.status.unsupported");
    expect(browserErrorKey("pwa.applyFailed")).toBe("browserPwa.update.applyFailed");
    expect(browserErrorKey("pwa.noWaitingWorker")).toBe("browserPwa.update.applyFailed");
    expect(browserErrorKey("pwa.registerFailed")).toBe("browserPwa.update.status.error");
  });

  it("keeps the safe generic fallback for unknown codes", () => {
    expect(browserErrorKey("unknown.code")).toBe("browserCommon.error.generic");
  });
});
