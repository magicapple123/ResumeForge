// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  blockReasonOf,
  createUpdateTabCoordinator,
  interviewUpdateHold,
  type UpdateTabChannel,
} from "./updateTabs";

type Listener = (event: { data: unknown }) => void;

class FakeBus {
  private readonly channels = new Set<FakeChannel>();

  create(): UpdateTabChannel {
    const channel = new FakeChannel(this);
    this.channels.add(channel);
    return channel;
  }

  deliver(sender: FakeChannel, data: unknown): void {
    queueMicrotask(() => {
      for (const channel of this.channels) {
        if (channel !== sender && !channel.closed) channel.emit(data);
      }
    });
  }

  remove(channel: FakeChannel): void {
    this.channels.delete(channel);
  }
}

class FakeChannel implements UpdateTabChannel {
  closed = false;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly bus: FakeBus) {}

  postMessage(message: unknown): void {
    if (this.closed) throw new Error("channel closed");
    this.bus.deliver(this, message);
  }

  addEventListener(_type: "message", listener: Listener): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: "message", listener: Listener): void {
    this.listeners.delete(listener);
  }

  emit(data: unknown): void {
    for (const listener of this.listeners) listener({ data });
  }

  close(): void {
    this.closed = true;
    this.bus.remove(this);
  }
}

function makeCoordinator(bus: FakeBus, tabId: string, probeTimeoutMs = 20) {
  return createUpdateTabCoordinator({
    tabId,
    createChannel: () => bus.create(),
    probeTimeoutMs,
    heartbeatMs: 10000,
  });
}

const idle = { dirty: false, saving: false, interviewing: false };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("updateTabs coordinator", () => {
  it("reports a dirty peer during probe and clears after it saves", async () => {
    const bus = new FakeBus();
    const peer = makeCoordinator(bus, "peer-a");
    const current = makeCoordinator(bus, "current");
    peer.start();
    current.start();
    peer.setLocalHold({ dirty: true, saving: false, interviewing: false });
    await tick();
    await expect(current.probePeers(20)).resolves.toEqual([{ tabId: "peer-a", reason: "dirty" }]);
    peer.setLocalHold(idle);
    await tick();
    await expect(current.probePeers(20)).resolves.toEqual([]);
    current.close();
    peer.close();
  });

  it("answers a late-opening tab that probes after the hold was announced", async () => {
    const bus = new FakeBus();
    const peer = makeCoordinator(bus, "peer-interview");
    peer.start();
    peer.setLocalHold({ dirty: false, saving: false, interviewing: true });
    const late = makeCoordinator(bus, "late-tab");
    late.start();
    await expect(late.probePeers(20)).resolves.toEqual([
      { tabId: "peer-interview", reason: "interview" },
    ]);
    late.close();
    peer.close();
  });

  it("prioritizes interview over saving over dirty", async () => {
    const bus = new FakeBus();
    const peer = makeCoordinator(bus, "peer-mixed");
    const current = makeCoordinator(bus, "current");
    peer.start();
    current.start();
    peer.setLocalHold({ dirty: true, saving: true, interviewing: false });
    await expect(current.probePeers(20)).resolves.toEqual([
      { tabId: "peer-mixed", reason: "saving" },
    ]);
    peer.setLocalHold({ dirty: true, saving: true, interviewing: true });
    await expect(current.probePeers(20)).resolves.toEqual([
      { tabId: "peer-mixed", reason: "interview" },
    ]);
    expect(blockReasonOf(idle)).toBeNull();
    current.close();
    peer.close();
  });

  it("forgets peers that closed their tab", async () => {
    const bus = new FakeBus();
    const peer = makeCoordinator(bus, "peer-bye");
    const current = makeCoordinator(bus, "current");
    peer.start();
    current.start();
    peer.setLocalHold({ dirty: true, saving: false, interviewing: false });
    await tick();
    await expect(current.probePeers(20)).resolves.toHaveLength(1);
    peer.close();
    await tick();
    await expect(current.probePeers(20)).resolves.toEqual([]);
    current.close();
  });

  it("works without BroadcastChannel", async () => {
    const coordinator = createUpdateTabCoordinator({ tabId: "solo", createChannel: () => null });
    coordinator.start();
    coordinator.setLocalHold({ dirty: true, saving: false, interviewing: false });
    expect(coordinator.getLocalHold().dirty).toBe(true);
    await expect(coordinator.probePeers(5)).resolves.toEqual([]);
    coordinator.close();
  });

  it("tracks the interview room hold flag with subscribers", () => {
    const seen: boolean[] = [];
    const unsubscribe = interviewUpdateHold.subscribe((value) => seen.push(value));
    interviewUpdateHold.setActive(true);
    interviewUpdateHold.setActive(true);
    interviewUpdateHold.setActive(false);
    unsubscribe();
    interviewUpdateHold.setActive(true);
    interviewUpdateHold.setActive(false);
    expect(seen).toEqual([true, false]);
    expect(interviewUpdateHold.isActive()).toBe(false);
  });
});
