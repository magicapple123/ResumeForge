// SPDX-License-Identifier: Apache-2.0
/** Service Worker client: same-origin registration, offline state, safe update activation and install prompt. */
import type { PwaPort, UpdateState } from "../platform/contracts";

export const PWA_SCOPE = "/ResumeForge/";
export const PWA_SERVICE_WORKER_URL = "./sw.js";
export const PWA_MESSAGE_TYPES = {
  skipWaiting: "SKIP_WAITING",
  getVersion: "GET_VERSION",
  swVersion: "SW_VERSION",
  swActivated: "SW_ACTIVATED",
} as const;

/** Stable error codes surfaced through UpdateState.errorCode; UI maps them to localized copy. */
export const PWA_ERROR_CODES = {
  unsupported: "pwa.unsupported",
  offline: "pwa.offline",
  registerFailed: "pwa.registerFailed",
  updateFailed: "pwa.updateFailed",
  applyFailed: "pwa.applyFailed",
  noWaitingWorker: "pwa.noWaitingWorker",
  activateTimeout: "pwa.activateTimeout",
} as const;

export interface ServiceWorkerVersionInfo {
  version: string;
  commit: string;
  builtAt: string;
  cacheName: string;
  base: string;
}

export interface ServiceWorkerMessage {
  type: string;
  version?: ServiceWorkerVersionInfo;
}

export interface WorkerLike {
  state?: string | null;
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface RegistrationLike {
  waiting: WorkerLike | null;
  installing: WorkerLike | null;
  active: WorkerLike | null;
  update(): Promise<void>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface ServiceWorkerContainerLike {
  controller?: WorkerLike | null;
  register(
    scriptURL: string,
    options?: { scope?: string; updateViaCache?: "imports" | "all" | "none" },
  ): Promise<RegistrationLike>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface BeforeInstallPromptEventLike {
  preventDefault(): void;
  prompt(): Promise<void>;
  userChoice?: Promise<{ outcome?: string; platform?: string }>;
}

export interface EventTargetLike {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener?(type: string, listener: (event: unknown) => void): void;
}

export interface LocationLike {
  origin: string;
  href: string;
  pathname: string;
  protocol: string;
}

export interface PwaControllerDeps {
  /** Called on every update-state change (also available via subscribeUpdate). */
  onUpdateState?: (state: UpdateState) => void;
  container?: ServiceWorkerContainerLike | null;
  eventTarget?: EventTargetLike | null;
  navigator?: { onLine?: boolean } | null;
  location?: LocationLike | null;
  reload?: () => void;
  now?: () => Date;
  /** Defaults to ./sw.js resolved against the fixed /ResumeForge/ scope. */
  serviceWorkerUrl?: string;
  scope?: string;
  /** Set false to disable registration (for example in a development shell). */
  enabled?: boolean;
  updateTimeoutMs?: number;
  activateTimeoutMs?: number;
}

function defaultContainer(): ServiceWorkerContainerLike | null {
  if (typeof navigator === "undefined") return null;
  const candidate = (navigator as Navigator & { serviceWorker?: ServiceWorkerContainerLike })
    .serviceWorker;
  return candidate ?? null;
}

function defaultEventTarget(): EventTargetLike | null {
  return typeof window === "undefined" ? null : (window as unknown as EventTargetLike);
}

function defaultLocation(): LocationLike | null {
  return typeof window === "undefined" ? null : window.location;
}

function defaultNavigator(): { onLine?: boolean } | null {
  return typeof navigator === "undefined" ? null : navigator;
}

function defaultReload(): void {
  if (typeof window !== "undefined") window.location.reload();
}

function onlineOf(nav: { onLine?: boolean } | null | undefined): boolean {
  return nav?.onLine !== false;
}

/**
 * Resolve the registration against the fixed scope. Only a same-origin `./sw.js` inside the
 * `/ResumeForge/` scope is accepted; pages outside the scope or non-HTTP(S) origins are refused.
 */
export function resolvePwaRegistration(
  location: LocationLike | null | undefined,
  serviceWorkerUrl = PWA_SERVICE_WORKER_URL,
  scope = PWA_SCOPE,
): { scriptURL: string; scope: string } | null {
  if (!location) return null;
  if (location.protocol !== "https:" && location.protocol !== "http:") return null;
  try {
    const scopeUrl = new URL(scope, location.origin);
    if (scopeUrl.origin !== location.origin) return null;
    if (!location.pathname.startsWith(scopeUrl.pathname)) return null;
    const scriptUrl = new URL(serviceWorkerUrl, scopeUrl);
    if (scriptUrl.origin !== location.origin) return null;
    if (!scriptUrl.pathname.startsWith(scopeUrl.pathname)) return null;
    return { scriptURL: scriptUrl.href, scope: scopeUrl.pathname };
  } catch {
    return null;
  }
}

function cleanPatch(current: UpdateState, patch: Partial<UpdateState>): UpdateState {
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as unknown as UpdateState;
}

function sameUpdateState(left: UpdateState, right: UpdateState): boolean {
  const leftKeys = Object.keys(left) as (keyof UpdateState)[];
  const rightKeys = Object.keys(right) as (keyof UpdateState)[];
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => left[key] === right[key]);
}

const WORKER_SETTLED_STATES = new Set(["installed", "activated", "redundant"]);

export function createPwaController(deps: PwaControllerDeps = {}): PwaPort {
  const enabled = deps.enabled !== false;
  const serviceWorkerUrl = deps.serviceWorkerUrl ?? PWA_SERVICE_WORKER_URL;
  const scope = deps.scope ?? PWA_SCOPE;
  const now = deps.now ?? (() => new Date());
  const reload = deps.reload ?? defaultReload;

  let offline = !onlineOf(deps.navigator === undefined ? defaultNavigator() : deps.navigator);
  let state: UpdateState = { registered: false, updateAvailable: false, activating: false };
  let registration: RegistrationLike | null = null;
  let deferredPrompt: BeforeInstallPromptEventLike | null = null;
  let initPromise: Promise<void> | null = null;
  let applyPromise: Promise<void> | null = null;
  let eventsAttached = false;
  const updateListeners = new Set<(value: UpdateState) => void>();
  const offlineListeners = new Set<(value: boolean) => void>();
  const installListeners = new Set<(value: boolean) => void>();
  const trackedWorkers = new Set<WorkerLike>();

  const container = (): ServiceWorkerContainerLike | null =>
    deps.container === undefined ? defaultContainer() : deps.container;
  const eventTarget = (): EventTargetLike | null =>
    deps.eventTarget === undefined ? defaultEventTarget() : deps.eventTarget;
  const location = (): LocationLike | null =>
    deps.location === undefined ? defaultLocation() : deps.location;
  const nowIso = (): string => now().toISOString();

  const emit = <T>(listeners: Set<(value: T) => void>, value: T): void => {
    for (const listener of [...listeners]) {
      try {
        listener(value);
      } catch {
        // A broken subscriber must not prevent other listeners or the controller from updating.
      }
    }
  };

  const setUpdate = (patch: Partial<UpdateState>): void => {
    const next = cleanPatch(state, patch);
    if (sameUpdateState(state, next)) return;
    state = next;
    emit(updateListeners, state);
    try {
      deps.onUpdateState?.(state);
    } catch {
      // Callback failures are isolated from controller state.
    }
  };

  const setOffline = (next: boolean): void => {
    if (offline === next) return;
    offline = next;
    emit(offlineListeners, offline);
  };

  const setDeferredPrompt = (prompt: BeforeInstallPromptEventLike | null): void => {
    const wasAvailable = deferredPrompt !== null;
    deferredPrompt = prompt;
    const available = prompt !== null;
    if (wasAvailable !== available) emit(installListeners, available);
  };

  const onOnline = (): void => setOffline(false);
  const onOffline = (): void => setOffline(true);
  const onBeforeInstallPrompt = (event: unknown): void => {
    const promptEvent = event as BeforeInstallPromptEventLike;
    try {
      promptEvent.preventDefault();
    } catch {
      // Some browsers ignore preventDefault; capturing still works.
    }
    setDeferredPrompt(promptEvent);
  };
  const onAppInstalled = (): void => setDeferredPrompt(null);

  const attachEvents = (): void => {
    if (eventsAttached) return;
    eventsAttached = true;
    const target = eventTarget();
    if (!target) return;
    target.addEventListener("online", onOnline);
    target.addEventListener("offline", onOffline);
    target.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    target.addEventListener("appinstalled", onAppInstalled);
  };

  const trackInstallingWorker = (worker: WorkerLike): void => {
    if (trackedWorkers.has(worker)) return;
    trackedWorkers.add(worker);
    const syncUpdate = (): void => {
      if (!registration) return;
      // A worker is only an *update* when an active worker already controls the scope; a first
      // install briefly passes through "installed" without any active worker and must not show
      // the update banner. `activated`/`redundant` clear stale waiting flags after promotion.
      setUpdate({
        updateAvailable: Boolean(registration.waiting && registration.active),
        errorCode: undefined,
      });
    };
    const onStateChange = (): void => {
      if (
        worker.state === "installed" ||
        worker.state === "activated" ||
        worker.state === "redundant"
      ) {
        syncUpdate();
      }
    };
    worker.addEventListener("statechange", onStateChange);
  };

  const attachRegistration = (next: RegistrationLike): void => {
    next.addEventListener("updatefound", () => {
      if (next.installing) trackInstallingWorker(next.installing);
    });
    if (next.installing) trackInstallingWorker(next.installing);
  };

  const registerWorker = async (): Promise<void> => {
    if (!enabled) {
      setUpdate({ registered: false, errorCode: undefined });
      return;
    }
    const serviceWorker = container();
    if (!serviceWorker || typeof serviceWorker.register !== "function") {
      setUpdate({ registered: false, errorCode: PWA_ERROR_CODES.unsupported });
      return;
    }
    const resolved = resolvePwaRegistration(location(), serviceWorkerUrl, scope);
    if (!resolved) {
      setUpdate({ registered: false, errorCode: PWA_ERROR_CODES.unsupported });
      return;
    }
    try {
      const next = await serviceWorker.register(resolved.scriptURL, {
        scope: resolved.scope,
        updateViaCache: "none",
      });
      registration = next;
      attachRegistration(next);
      setUpdate({ registered: true, updateAvailable: Boolean(next.waiting), errorCode: undefined });
    } catch {
      registration = null;
      setUpdate({
        registered: false,
        updateAvailable: false,
        errorCode: PWA_ERROR_CODES.registerFailed,
      });
    }
  };

  const init = (): Promise<void> => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const nav = deps.navigator === undefined ? defaultNavigator() : deps.navigator;
      if (nav && typeof nav.onLine === "boolean") setOffline(!nav.onLine);
      attachEvents();
      await registerWorker();
    })();
    return initPromise;
  };

  const waitForInstalling = (worker: WorkerLike, timeoutMs: number): Promise<void> => {
    if (worker.state && WORKER_SETTLED_STATES.has(worker.state)) return Promise.resolve();
    return new Promise((resolve) => {
      let finished = false;
      const onStateChange = (): void => {
        if (worker.state && WORKER_SETTLED_STATES.has(worker.state)) finish();
      };
      const finish = (): void => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        worker.removeEventListener?.("statechange", onStateChange);
        resolve();
      };
      const timer = setTimeout(finish, Math.max(0, timeoutMs));
      worker.addEventListener("statechange", onStateChange);
    });
  };

  const checkForUpdate = async (): Promise<void> => {
    const checkedAt = nowIso();
    if (!enabled) {
      setUpdate({ lastCheckedAt: checkedAt, errorCode: PWA_ERROR_CODES.unsupported });
      return;
    }
    if (!registration && !initPromise) {
      await init();
    } else if (!registration) {
      attachEvents();
      await registerWorker();
    }
    if (!registration) {
      setUpdate({
        lastCheckedAt: checkedAt,
        errorCode: state.errorCode ?? PWA_ERROR_CODES.registerFailed,
      });
      return;
    }
    if (offline) {
      setUpdate({
        updateAvailable: Boolean(registration.waiting),
        lastCheckedAt: checkedAt,
        errorCode: PWA_ERROR_CODES.offline,
      });
      return;
    }
    try {
      await registration.update();
      const installing = registration.installing;
      if (installing && !registration.waiting) {
        await waitForInstalling(installing, deps.updateTimeoutMs ?? 15000);
      }
      setUpdate({
        updateAvailable: Boolean(registration.waiting),
        lastCheckedAt: checkedAt,
        errorCode: undefined,
      });
    } catch {
      setUpdate({
        updateAvailable: Boolean(registration.waiting),
        lastCheckedAt: checkedAt,
        errorCode: PWA_ERROR_CODES.updateFailed,
      });
    }
  };

  /** Call only after confirming no unsaved edits; sends SKIP_WAITING and reloads once the new worker claims the page. */
  const applyUpdate = (): Promise<void> => {
    if (applyPromise) return applyPromise;
    const waiting = registration?.waiting ?? null;
    if (!registration || !waiting) {
      setUpdate({ errorCode: PWA_ERROR_CODES.noWaitingWorker });
      return Promise.resolve();
    }
    const serviceWorker = container();
    const timeoutMs = deps.activateTimeoutMs ?? 10000;
    applyPromise = new Promise<void>((resolve) => {
      let settled = false;
      const cleanup = (): void => {
        clearTimeout(timer);
        serviceWorker?.removeEventListener?.("controllerchange", onActivated);
        waiting.removeEventListener?.("statechange", onWorkerStateChange);
      };
      const finish = (errorCode?: string): void => {
        if (settled) return;
        settled = true;
        cleanup();
        applyPromise = null;
        if (errorCode) setUpdate({ activating: false, errorCode });
        else setUpdate({ activating: false, updateAvailable: false, errorCode: undefined });
        resolve();
      };
      const onActivated = (): void => {
        if (settled) return;
        try {
          reload();
        } catch {
          finish(PWA_ERROR_CODES.applyFailed);
          return;
        }
        finish();
      };
      const onWorkerStateChange = (): void => {
        if (waiting.state === "activated") onActivated();
      };
      const timer = setTimeout(
        () => finish(PWA_ERROR_CODES.activateTimeout),
        Math.max(0, timeoutMs),
      );
      serviceWorker?.addEventListener?.("controllerchange", onActivated);
      waiting.addEventListener("statechange", onWorkerStateChange);
      setUpdate({ activating: true, errorCode: undefined });
      try {
        waiting.postMessage({ type: PWA_MESSAGE_TYPES.skipWaiting });
      } catch {
        finish(PWA_ERROR_CODES.applyFailed);
      }
    });
    return applyPromise;
  };

  const promptInstall = async (): Promise<void> => {
    const prompt = deferredPrompt;
    if (!prompt) return;
    setDeferredPrompt(null);
    try {
      await prompt.prompt();
      if (prompt.userChoice) await prompt.userChoice;
    } catch {
      // The prompt can only be used once; the browser reports installation via appinstalled.
    }
  };

  return {
    isOffline: () => offline,
    subscribeOffline: (listener) => {
      offlineListeners.add(listener);
      return () => offlineListeners.delete(listener);
    },
    getUpdateState: () => state,
    subscribeUpdate: (listener) => {
      updateListeners.add(listener);
      return () => updateListeners.delete(listener);
    },
    init,
    checkForUpdate,
    applyUpdate,
    canInstall: () => deferredPrompt !== null,
    promptInstall,
    subscribeInstall: (listener) => {
      installListeners.add(listener);
      return () => installListeners.delete(listener);
    },
  };
}
