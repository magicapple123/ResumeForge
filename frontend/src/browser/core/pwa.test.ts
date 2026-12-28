// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from "vitest";
import type { UpdateState } from "../platform/contracts";
import {
  PWA_ERROR_CODES,
  PWA_MESSAGE_TYPES,
  PWA_SCOPE,
  createPwaController,
  resolvePwaRegistration,
  type BeforeInstallPromptEventLike,
  type EventTargetLike,
  type LocationLike,
  type PwaControllerDeps,
  type RegistrationLike,
  type ServiceWorkerContainerLike,
  type WorkerLike,
} from "./pwa";

const NOW = "2026-12-28T13:00:00.000Z";
const LOCATION: LocationLike = {
  origin: "https://resumeforge.test",
  href: "https://resumeforge.test/ResumeForge/",
  pathname: "/ResumeForge/",
  protocol: "https:",
};

function listenerBag() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  return {
    add(type: string, listener: (...args: unknown[]) => void) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    remove(type: string, listener: (...args: unknown[]) => void) {
      listeners.get(type)?.delete(listener);
    },
    emit(type: string, ...args: unknown[]) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(...args);
    },
    count(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createFakeWorker(initialState = "installing") {
  const bag = listenerBag();
  const messages: unknown[] = [];
  const postMessageMock = vi.fn((message: unknown) => {
    messages.push(message);
  });
  const worker = {
    state: initialState,
    postMessage: postMessageMock,
    addEventListener: (type: string, listener: () => void) => bag.add(type, listener),
    removeEventListener: (type: string, listener: () => void) => bag.remove(type, listener),
  };
  return {
    worker: worker as WorkerLike,
    postMessageMock,
    messages,
    setState(next: string) {
      worker.state = next;
      bag.emit("statechange");
    },
  };
}

function createFakeRegistration() {
  const bag = listenerBag();
  const updateMock = vi.fn(async () => undefined);
  const registration = {
    waiting: null as WorkerLike | null,
    installing: null as WorkerLike | null,
    active: null as WorkerLike | null,
    update: updateMock,
    addEventListener: (type: string, listener: () => void) => bag.add(type, listener),
    removeEventListener: (type: string, listener: () => void) => bag.remove(type, listener),
  };
  return { registration, updateMock, emit: bag.emit };
}

function createFakeContainer(registration: RegistrationLike) {
  const bag = listenerBag();
  const register = vi.fn(async () => registration);
  const container = {
    controller: null as WorkerLike | null,
    register,
    addEventListener: (type: string, listener: () => void) => bag.add(type, listener),
    removeEventListener: (type: string, listener: () => void) => bag.remove(type, listener),
  };
  return {
    container: container as unknown as ServiceWorkerContainerLike,
    register,
    emit: bag.emit,
    listenerCount: bag.count,
  };
}

function createFakeEventTarget() {
  const bag = listenerBag();
  const target: EventTargetLike = {
    addEventListener: (type, listener) => bag.add(type, listener),
    removeEventListener: (type, listener) => bag.remove(type, listener),
  };
  return { target, dispatch: bag.emit, listenerCount: bag.count };
}

function setup(overrides: Partial<PwaControllerDeps> = {}) {
  const reg = createFakeRegistration();
  const cont = createFakeContainer(reg.registration);
  const events = createFakeEventTarget();
  const nav = { onLine: true };
  const reload = vi.fn();
  const onUpdateState = vi.fn<(state: UpdateState) => void>();
  const pwa = createPwaController({
    container: cont.container,
    eventTarget: events.target,
    navigator: nav,
    location: LOCATION,
    reload,
    now: () => new Date(NOW),
    onUpdateState,
    ...overrides,
  });
  return { pwa, reg, cont, events, nav, reload, onUpdateState };
}

describe("resolvePwaRegistration", () => {
  it("resolves ./sw.js at the scope root for deep-linked pages", () => {
    expect(resolvePwaRegistration(LOCATION)).toEqual({
      scriptURL: `https://resumeforge.test${PWA_SCOPE}sw.js`,
      scope: PWA_SCOPE,
    });
    expect(resolvePwaRegistration({ ...LOCATION, pathname: "/ResumeForge/jobs/123" })).toEqual({
      scriptURL: `https://resumeforge.test${PWA_SCOPE}sw.js`,
      scope: PWA_SCOPE,
    });
  });

  it("rejects pages outside the scope, insecure protocols and cross-origin scripts", () => {
    expect(resolvePwaRegistration(null)).toBeNull();
    expect(resolvePwaRegistration({ ...LOCATION, pathname: "/" })).toBeNull();
    expect(resolvePwaRegistration({ ...LOCATION, pathname: "/other/ResumeForge/" })).toBeNull();
    expect(resolvePwaRegistration({ ...LOCATION, protocol: "file:" })).toBeNull();
    expect(resolvePwaRegistration(LOCATION, "https://evil.test/sw.js")).toBeNull();
    expect(resolvePwaRegistration(LOCATION, "/elsewhere/sw.js")).toBeNull();
    expect(
      resolvePwaRegistration(LOCATION, "./sw.js", "https://elsewhere.test/ResumeForge/"),
    ).toBeNull();
  });
});

describe("init and registration", () => {
  it("registers only the same-origin sw.js under /ResumeForge/ and is idempotent", async () => {
    const { pwa, cont, onUpdateState } = setup();
    const seen: UpdateState[] = [];
    pwa.subscribeUpdate((state) => seen.push(state));
    await pwa.init();
    expect(cont.register).toHaveBeenCalledTimes(1);
    expect(cont.register).toHaveBeenCalledWith(`https://resumeforge.test${PWA_SCOPE}sw.js`, {
      scope: PWA_SCOPE,
      updateViaCache: "none",
    });
    expect(pwa.getUpdateState()).toEqual({
      registered: true,
      updateAvailable: false,
      activating: false,
    });
    expect(seen[seen.length - 1]).toEqual(pwa.getUpdateState());
    expect(onUpdateState).toHaveBeenCalledWith(pwa.getUpdateState());
    await pwa.init();
    expect(cont.register).toHaveBeenCalledTimes(1);
  });

  it("reports unsupported environments, disabled registration and scope mismatches", async () => {
    const unsupported = createPwaController({
      container: null,
      eventTarget: null,
      navigator: { onLine: true },
      location: LOCATION,
      now: () => new Date(NOW),
    });
    await unsupported.init();
    expect(unsupported.getUpdateState()).toMatchObject({
      registered: false,
      errorCode: PWA_ERROR_CODES.unsupported,
    });
    await unsupported.checkForUpdate();
    expect(unsupported.getUpdateState()).toMatchObject({
      errorCode: PWA_ERROR_CODES.unsupported,
      lastCheckedAt: NOW,
    });

    const outside = setup({ location: { ...LOCATION, pathname: "/" } });
    await outside.pwa.init();
    expect(outside.cont.register).not.toHaveBeenCalled();
    expect(outside.pwa.getUpdateState().errorCode).toBe(PWA_ERROR_CODES.unsupported);

    const disabled = setup({ enabled: false });
    await disabled.pwa.init();
    expect(disabled.cont.register).not.toHaveBeenCalled();
    expect(disabled.pwa.getUpdateState()).toEqual({
      registered: false,
      updateAvailable: false,
      activating: false,
    });
  });

  it("reports registerFailed and retries registration on the next check", async () => {
    const { pwa, cont, reg } = setup();
    cont.register.mockRejectedValueOnce(new Error("404"));
    await pwa.init();
    expect(pwa.getUpdateState()).toMatchObject({
      registered: false,
      errorCode: PWA_ERROR_CODES.registerFailed,
    });
    await pwa.checkForUpdate();
    expect(cont.register).toHaveBeenCalledTimes(2);
    expect(reg.updateMock).toHaveBeenCalledTimes(1);
    expect(pwa.getUpdateState()).toMatchObject({
      registered: true,
      lastCheckedAt: NOW,
    });
    expect(pwa.getUpdateState().errorCode).toBeUndefined();
  });
});

describe("offline state", () => {
  it("initializes from navigator.onLine and follows online/offline events", async () => {
    const { pwa, events } = setup({ navigator: { onLine: false } });
    expect(pwa.isOffline()).toBe(true);
    const seen: boolean[] = [];
    const unsubscribe = pwa.subscribeOffline((offline) => seen.push(offline));
    await pwa.init();
    expect(pwa.isOffline()).toBe(true);
    events.dispatch("online");
    expect(pwa.isOffline()).toBe(false);
    events.dispatch("offline");
    events.dispatch("offline");
    expect(seen).toEqual([false, true]);
    unsubscribe();
    events.dispatch("online");
    expect(pwa.isOffline()).toBe(false);
    expect(seen).toEqual([false, true]);
  });

  it("does not call registration.update() while offline and preserves a waiting update", async () => {
    const { pwa, reg } = setup({ navigator: { onLine: false } });
    const waiting = createFakeWorker("installed");
    reg.registration.waiting = waiting.worker;
    await pwa.init();
    await pwa.checkForUpdate();
    expect(reg.updateMock).not.toHaveBeenCalled();
    expect(pwa.getUpdateState()).toMatchObject({
      updateAvailable: true,
      errorCode: PWA_ERROR_CODES.offline,
      lastCheckedAt: NOW,
    });
  });
});

describe("update detection", () => {
  it("detects a worker already waiting at registration time", async () => {
    const { pwa, reg } = setup();
    const waiting = createFakeWorker("installed");
    reg.registration.waiting = waiting.worker;
    await pwa.init();
    expect(pwa.getUpdateState()).toMatchObject({ registered: true, updateAvailable: true });
  });

  it("marks an update available when updatefound installs a worker behind an active one", async () => {
    const { pwa, reg } = setup();
    reg.registration.active = createFakeWorker("activated").worker;
    await pwa.init();
    expect(pwa.getUpdateState().updateAvailable).toBe(false);
    const installing = createFakeWorker("installing");
    reg.registration.installing = installing.worker;
    reg.emit("updatefound");
    reg.registration.waiting = installing.worker;
    installing.setState("installed");
    expect(pwa.getUpdateState().updateAvailable).toBe(true);
  });

  it("does not treat a first-install worker as an update", async () => {
    const { pwa, reg } = setup();
    await pwa.init();
    const installing = createFakeWorker("installing");
    reg.registration.installing = installing.worker;
    reg.emit("updatefound");
    installing.setState("installed");
    expect(pwa.getUpdateState().updateAvailable).toBe(false);
  });
});

describe("checkForUpdate", () => {
  it("registers lazily and waits for an installing worker to install", async () => {
    const { pwa, cont, reg } = setup();
    const installing = createFakeWorker("installing");
    reg.registration.installing = installing.worker;
    const pending = pwa.checkForUpdate();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cont.register).toHaveBeenCalledTimes(1);
    expect(reg.updateMock).toHaveBeenCalledTimes(1);
    reg.registration.waiting = installing.worker;
    installing.setState("installed");
    await pending;
    expect(pwa.getUpdateState()).toMatchObject({
      registered: true,
      updateAvailable: true,
      lastCheckedAt: NOW,
    });
    expect(pwa.getUpdateState().errorCode).toBeUndefined();
  });

  it("reports updateFailed without rejecting and clears the error after a later success", async () => {
    const { pwa, reg } = setup();
    await pwa.init();
    reg.updateMock.mockRejectedValueOnce(new Error("network"));
    await expect(pwa.checkForUpdate()).resolves.toBeUndefined();
    expect(pwa.getUpdateState()).toMatchObject({
      updateAvailable: false,
      lastCheckedAt: NOW,
      errorCode: PWA_ERROR_CODES.updateFailed,
    });
    await pwa.checkForUpdate();
    expect(pwa.getUpdateState().errorCode).toBeUndefined();
    expect(pwa.getUpdateState()).toMatchObject({ updateAvailable: false, lastCheckedAt: NOW });
  });
});

describe("applyUpdate", () => {
  it("sends SKIP_WAITING once, reloads on controllerchange and clears activating", async () => {
    const { pwa, reg, cont, reload } = setup();
    const waiting = createFakeWorker("installed");
    reg.registration.active = createFakeWorker("activated").worker;
    reg.registration.waiting = waiting.worker;
    await pwa.init();
    expect(pwa.getUpdateState().updateAvailable).toBe(true);
    const first = pwa.applyUpdate();
    const second = pwa.applyUpdate();
    expect(first).toBe(second);
    expect(waiting.postMessageMock).toHaveBeenCalledTimes(1);
    expect(waiting.postMessageMock).toHaveBeenCalledWith({ type: PWA_MESSAGE_TYPES.skipWaiting });
    expect(pwa.getUpdateState()).toMatchObject({ activating: true, updateAvailable: true });
    cont.emit("controllerchange");
    await first;
    expect(reload).toHaveBeenCalledTimes(1);
    expect(pwa.getUpdateState()).toMatchObject({ activating: false, updateAvailable: false });
    expect(pwa.getUpdateState().errorCode).toBeUndefined();
    cont.emit("controllerchange");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("also reloads when the waiting worker transitions to activated", async () => {
    const { pwa, reg, reload } = setup();
    const waiting = createFakeWorker("installed");
    reg.registration.waiting = waiting.worker;
    await pwa.init();
    const pending = pwa.applyUpdate();
    waiting.setState("activated");
    await pending;
    expect(reload).toHaveBeenCalledTimes(1);
    expect(pwa.getUpdateState()).toMatchObject({ activating: false, updateAvailable: false });
  });

  it("refuses to reload without a waiting worker", async () => {
    const { pwa, reload } = setup();
    await pwa.init();
    await pwa.applyUpdate();
    expect(reload).not.toHaveBeenCalled();
    expect(pwa.getUpdateState().errorCode).toBe(PWA_ERROR_CODES.noWaitingWorker);
  });

  it("times out without reloading and keeps the waiting update available", async () => {
    const { pwa, reg, reload } = setup({ activateTimeoutMs: 15 });
    const waiting = createFakeWorker("installed");
    reg.registration.waiting = waiting.worker;
    await pwa.init();
    await pwa.applyUpdate();
    expect(reload).not.toHaveBeenCalled();
    expect(pwa.getUpdateState()).toMatchObject({
      activating: false,
      updateAvailable: true,
      errorCode: PWA_ERROR_CODES.activateTimeout,
    });
  });

  it("reports applyFailed when postMessage or reload throws", async () => {
    const broken = createFakeWorker("installed");
    broken.postMessageMock.mockImplementationOnce(() => {
      throw new Error("worker closing");
    });
    const first = setup();
    first.reg.registration.waiting = broken.worker;
    await first.pwa.init();
    await first.pwa.applyUpdate();
    expect(first.pwa.getUpdateState()).toMatchObject({
      activating: false,
      errorCode: PWA_ERROR_CODES.applyFailed,
    });
    expect(first.reload).not.toHaveBeenCalled();

    const second = setup();
    second.reg.registration.waiting = createFakeWorker("installed").worker;
    second.reload.mockImplementationOnce(() => {
      throw new Error("navigation blocked");
    });
    await second.pwa.init();
    const pending = second.pwa.applyUpdate();
    second.cont.emit("controllerchange");
    await pending;
    expect(second.pwa.getUpdateState()).toMatchObject({
      activating: false,
      errorCode: PWA_ERROR_CODES.applyFailed,
    });
  });
});

describe("install prompt", () => {
  it("captures beforeinstallprompt, prompts once and clears on appinstalled", async () => {
    const { pwa, events } = setup();
    expect(pwa.canInstall()).toBe(false);
    await pwa.init();
    const availability: boolean[] = [];
    const unsubscribe = pwa.subscribeInstall((available) => availability.push(available));
    const prompt = vi.fn(async () => undefined);
    const event = {
      preventDefault: vi.fn(),
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" }),
    };
    events.dispatch("beforeinstallprompt", event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(pwa.canInstall()).toBe(true);
    expect(availability).toEqual([true]);
    await pwa.promptInstall();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(pwa.canInstall()).toBe(false);
    expect(availability).toEqual([true, false]);
    await pwa.promptInstall();
    expect(prompt).toHaveBeenCalledTimes(1);
    const second: BeforeInstallPromptEventLike = {
      preventDefault: vi.fn(),
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    };
    events.dispatch("beforeinstallprompt", second);
    expect(pwa.canInstall()).toBe(true);
    events.dispatch("appinstalled");
    expect(pwa.canInstall()).toBe(false);
    expect(availability).toEqual([true, false, true, false]);
    unsubscribe();
    events.dispatch("beforeinstallprompt", { ...second, preventDefault: vi.fn() });
    expect(availability).toEqual([true, false, true, false]);
  });
});
