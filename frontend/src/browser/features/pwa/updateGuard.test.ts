// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from "vitest";
import type { PwaPort, UpdateState } from "../../platform/contracts";
import { applyBrowserUpdateSafely } from "./updateGuard";

function createGate(
  initial: UpdateState = { registered: true, updateAvailable: true, activating: false },
) {
  let state: UpdateState = { ...initial };
  const applyUpdate = vi.fn(async () => {
    state = { ...state, activating: false, updateAvailable: false };
  });
  const pwa: Pick<PwaPort, "getUpdateState" | "applyUpdate"> = {
    getUpdateState: () => state,
    applyUpdate,
  };
  return {
    pwa,
    applyUpdate,
    setState(next: UpdateState) {
      state = next;
    },
  };
}

describe("applyBrowserUpdateSafely", () => {
  it("returns noUpdate without calling applyUpdate when no update is pending", async () => {
    const gate = createGate({ registered: true, updateAvailable: false, activating: false });
    const outcome = await applyBrowserUpdateSafely({ pwa: gate.pwa });
    expect(outcome).toBe("noUpdate");
    expect(gate.applyUpdate).not.toHaveBeenCalled();
  });

  it("applies directly when there are no unsaved edits", async () => {
    const gate = createGate();
    const outcome = await applyBrowserUpdateSafely({ pwa: gate.pwa, hasUnsavedChanges: false });
    expect(outcome).toBe("applied");
    expect(gate.applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("blocks dirty documents unless a save callback confirms persistence", async () => {
    const gate = createGate();
    const save = vi.fn(async () => true);
    const blocked = await applyBrowserUpdateSafely({ pwa: gate.pwa, hasUnsavedChanges: true });
    expect(blocked).toBe("blocked");
    expect(gate.applyUpdate).not.toHaveBeenCalled();
    const saved = await applyBrowserUpdateSafely({
      pwa: gate.pwa,
      hasUnsavedChanges: true,
      saveBeforeUpdate: save,
    });
    expect(saved).toBe("applied");
    expect(save).toHaveBeenCalledTimes(1);
    expect(gate.applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("reports saveFailed when saving returns false or throws, without applying", async () => {
    const gate = createGate();
    await expect(
      applyBrowserUpdateSafely({
        pwa: gate.pwa,
        hasUnsavedChanges: true,
        saveBeforeUpdate: async () => false,
      }),
    ).resolves.toBe("saveFailed");
    await expect(
      applyBrowserUpdateSafely({
        pwa: gate.pwa,
        hasUnsavedChanges: true,
        saveBeforeUpdate: async () => {
          throw new Error("disk full");
        },
      }),
    ).resolves.toBe("saveFailed");
    expect(gate.applyUpdate).not.toHaveBeenCalled();
  });

  it("accepts getter-style dirty checks and treats a throwing getter as dirty", async () => {
    const gate = createGate();
    await expect(
      applyBrowserUpdateSafely({ pwa: gate.pwa, hasUnsavedChanges: async () => false }),
    ).resolves.toBe("applied");
    const throwingGate = createGate();
    await expect(
      applyBrowserUpdateSafely({
        pwa: throwingGate.pwa,
        hasUnsavedChanges: () => {
          throw new Error("broken state");
        },
      }),
    ).resolves.toBe("blocked");
    expect(throwingGate.applyUpdate).not.toHaveBeenCalled();
    const saveGate = createGate();
    const save = vi.fn(async () => true);
    await expect(
      applyBrowserUpdateSafely({
        pwa: saveGate.pwa,
        hasUnsavedChanges: async () => true,
        saveBeforeUpdate: save,
      }),
    ).resolves.toBe("applied");
    expect(save).toHaveBeenCalledTimes(1);
    expect(saveGate.applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("blocks when another tab is unsafe, including when the probe throws", async () => {
    const gate = createGate();
    const outcome = await applyBrowserUpdateSafely({
      pwa: gate.pwa,
      hasUnsavedChanges: false,
      otherTabUnsafe: async () => true,
    });
    expect(outcome).toBe("blockedOtherTab");
    expect(gate.applyUpdate).not.toHaveBeenCalled();
    const throwing = createGate();
    await expect(
      applyBrowserUpdateSafely({
        pwa: throwing.pwa,
        otherTabUnsafe: () => {
          throw new Error("channel closed");
        },
      }),
    ).resolves.toBe("blockedOtherTab");
    expect(throwing.applyUpdate).not.toHaveBeenCalled();
    const clean = createGate();
    await expect(
      applyBrowserUpdateSafely({ pwa: clean.pwa, otherTabUnsafe: async () => false }),
    ).resolves.toBe("applied");
    expect(clean.applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("reports failed when applyUpdate rejects or leaves an error code", async () => {
    const rejecting = createGate();
    rejecting.applyUpdate.mockRejectedValueOnce(new Error("worker gone"));
    await expect(applyBrowserUpdateSafely({ pwa: rejecting.pwa })).resolves.toBe("failed");

    const failing = createGate();
    failing.applyUpdate.mockImplementationOnce(async () => {
      failing.setState({
        registered: true,
        updateAvailable: true,
        activating: false,
        errorCode: "pwa.activateTimeout",
      });
    });
    await expect(applyBrowserUpdateSafely({ pwa: failing.pwa })).resolves.toBe("failed");
  });
});
