// SPDX-License-Identifier: Apache-2.0
/**
 * Cross-tab update coordination. Every browser tab broadcasts whether it currently has unsaved
 * edits, an in-flight save or an active interview room; a tab about to activate a waiting service
 * worker probes its peers so a reload in one tab never discards work in another.
 */
export interface UpdateHoldState {
  dirty: boolean;
  saving: boolean;
  interviewing: boolean;
}

export type UpdateBlockReason = "dirty" | "saving" | "interview";

export interface UpdateTabPeer {
  tabId: string;
  reason: UpdateBlockReason;
}

export interface UpdateTabChannel {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  close?: () => void;
}

export interface UpdateTabCoordinatorOptions {
  tabId?: string;
  createChannel?: () => UpdateTabChannel | null;
  now?: () => number;
  heartbeatMs?: number;
  probeTimeoutMs?: number;
  staleMs?: number;
}

export interface UpdateTabCoordinator {
  tabId: string;
  start(): void;
  close(): void;
  setLocalHold(hold: UpdateHoldState): void;
  getLocalHold(): UpdateHoldState;
  probePeers(timeoutMs?: number): Promise<UpdateTabPeer[]>;
}

const CHANNEL_NAME = "resumeforge-browser-update-holds";
const DEFAULT_HEARTBEAT_MS = 3000;
const DEFAULT_PROBE_MS = 280;
const DEFAULT_STALE_MS = 15000;

const EMPTY_HOLD: UpdateHoldState = { dirty: false, saving: false, interviewing: false };

export function isHoldActive(hold: UpdateHoldState): boolean {
  return hold.dirty || hold.saving || hold.interviewing;
}

export function blockReasonOf(hold: UpdateHoldState): UpdateBlockReason | null {
  if (hold.interviewing) return "interview";
  if (hold.saving) return "saving";
  if (hold.dirty) return "dirty";
  return null;
}

export function holdFromUnknown(value: unknown): UpdateHoldState {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    dirty: record.dirty === true,
    saving: record.saving === true,
    interviewing: record.interviewing === true,
  };
}

function defaultCreateChannel(): UpdateTabChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(CHANNEL_NAME) as unknown as UpdateTabChannel;
  } catch {
    return null;
  }
}

function randomTabId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to a timestamp-based identifier.
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ProbeWaiter {
  peers: Map<string, UpdateTabPeer>;
  finish: () => void;
}

export function createUpdateTabCoordinator(
  options: UpdateTabCoordinatorOptions = {},
): UpdateTabCoordinator {
  const tabId = options.tabId ?? randomTabId();
  const now = options.now ?? (() => Date.now());
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  const probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_MS;
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS;
  const factory = options.createChannel ?? defaultCreateChannel;

  let channel: UpdateTabChannel | null = null;
  let localHold: UpdateHoldState = { ...EMPTY_HOLD };
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let sequence = 0;
  const peers = new Map<string, { hold: UpdateHoldState; seenAt: number }>();
  const waiters = new Map<string, ProbeWaiter>();

  const send = (message: Record<string, unknown>): void => {
    if (!channel) return;
    try {
      channel.postMessage(message);
    } catch {
      // A closed channel must not break the caller (e.g. during unload).
    }
  };

  const prune = (): void => {
    const cutoff = now() - staleMs;
    for (const [id, entry] of peers) {
      if (entry.seenAt < cutoff) peers.delete(id);
    }
  };

  const upsertPeer = (id: string, hold: UpdateHoldState): void => {
    if (id === tabId) return;
    if (isHoldActive(hold)) peers.set(id, { hold, seenAt: now() });
    else peers.delete(id);
  };

  const onMessage = (event: { data: unknown }): void => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    const message = data as Record<string, unknown>;
    const sender = typeof message.tabId === "string" ? message.tabId : "";
    if (!sender || sender === tabId) return;
    const type = message.type;
    if (type === "hold" || type === "hello") {
      upsertPeer(sender, holdFromUnknown(message.hold));
      return;
    }
    if (type === "bye") {
      peers.delete(sender);
      return;
    }
    if (type === "probe") {
      const requestId = typeof message.requestId === "string" ? message.requestId : "";
      if (!requestId) return;
      send({ type: "reply", requestId, tabId, hold: localHold });
      return;
    }
    if (type === "reply") {
      const requestId = typeof message.requestId === "string" ? message.requestId : "";
      const waiter = requestId ? waiters.get(requestId) : undefined;
      if (!waiter) return;
      const hold = holdFromUnknown(message.hold);
      upsertPeer(sender, hold);
      const reason = blockReasonOf(hold);
      if (reason) waiter.peers.set(sender, { tabId: sender, reason });
    }
  };

  const start = (): void => {
    if (channel) return;
    channel = factory();
    channel?.addEventListener("message", onMessage);
    send({ type: "hello", tabId, hold: localHold });
    if (typeof setInterval === "function") {
      heartbeat = setInterval(
        () => {
          prune();
          if (isHoldActive(localHold)) send({ type: "hold", tabId, hold: localHold });
        },
        Math.max(50, heartbeatMs),
      );
      const timer = heartbeat as unknown as { unref?: () => void };
      timer.unref?.();
    }
  };

  const close = (): void => {
    send({ type: "bye", tabId });
    if (heartbeat && typeof clearInterval === "function") clearInterval(heartbeat);
    heartbeat = null;
    channel?.removeEventListener("message", onMessage);
    try {
      channel?.close?.();
    } catch {
      // Ignore close errors during teardown.
    }
    channel = null;
    peers.clear();
    for (const waiter of waiters.values()) waiter.finish();
  };

  const setLocalHold = (hold: UpdateHoldState): void => {
    const next: UpdateHoldState = {
      dirty: hold.dirty === true,
      saving: hold.saving === true,
      interviewing: hold.interviewing === true,
    };
    if (
      next.dirty === localHold.dirty &&
      next.saving === localHold.saving &&
      next.interviewing === localHold.interviewing
    ) {
      return;
    }
    localHold = next;
    if (channel) send({ type: "hold", tabId, hold: localHold });
  };

  const probePeers = (timeoutMs = probeTimeoutMs): Promise<UpdateTabPeer[]> => {
    prune();
    const collected = new Map<string, UpdateTabPeer>();
    for (const [id, entry] of peers) {
      const reason = blockReasonOf(entry.hold);
      if (reason) collected.set(id, { tabId: id, reason });
    }
    if (!channel) return Promise.resolve([...collected.values()]);
    return new Promise((resolve) => {
      sequence += 1;
      const requestId = `${tabId}:${sequence}`;
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        waiters.delete(requestId);
        resolve([...collected.values()]);
      };
      const timer = setTimeout(finish, Math.max(0, timeoutMs));
      waiters.set(requestId, { peers: collected, finish });
      send({ type: "probe", requestId, tabId });
    });
  };

  return {
    tabId,
    start,
    close,
    setLocalHold,
    getLocalHold: () => ({ ...localHold }),
    probePeers,
  };
}

type InterviewListener = (active: boolean) => void;
let interviewActive = false;
const interviewListeners = new Set<InterviewListener>();

/** Component-facing hold flag for the active interview room; the shell mirrors it to sibling tabs. */
export const interviewUpdateHold = {
  isActive: (): boolean => interviewActive,
  setActive(active: boolean): void {
    if (interviewActive === active) return;
    interviewActive = active;
    for (const listener of interviewListeners) listener(active);
  },
  subscribe(listener: InterviewListener): () => void {
    interviewListeners.add(listener);
    return () => interviewListeners.delete(listener);
  },
};
