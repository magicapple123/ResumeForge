// SPDX-License-Identifier: Apache-2.0
/**
 * RE-02: the interview room clock and its leave guard.
 *
 * The interval only exists while the room is visible and running; hiding the tab, navigating
 * away or unmounting fires the auto-pause handler so the persisted `_state` carries
 * `paused: true` together with the elapsed seconds. The clock never resumes by itself —
 * only an explicit "resume" click does.
 */
import { useEffect, useRef, useState } from "react";

function pageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/**
 * Ticks once per second while `running`. Re-runs of the effect always clear the previous
 * interval first, so StrictMode double-mounts and pause toggles never stack timers.
 */
export function useRoomTimer(options: { running: boolean; onTick: () => void }): void {
  const tickRef = useRef(options.onTick);
  useEffect(() => {
    tickRef.current = options.onTick;
  });
  useEffect(() => {
    if (!options.running || pageHidden()) return;
    const timer = window.setInterval(() => {
      // A tick that slips in while the tab is hidden must not accumulate time.
      if (pageHidden()) return;
      tickRef.current();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [options.running]);
}

export interface RoomLeaveHandlers {
  /** Tab became hidden (phone backgrounded, tab switched). */
  onHidden: () => void;
  /** Page is being navigated away from or reloaded. */
  onPageHide: () => void;
  /** Component unmounted (route change, back button, closing the room). */
  onUnmount: () => void;
}

/** Tracks page visibility and reports hide / pagehide / unmount to the room. */
export function useRoomLeaveGuard(handlers: RoomLeaveHandlers): boolean {
  const [hidden, setHidden] = useState(pageHidden);
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  useEffect(() => {
    const onVisibility = () => {
      const next = pageHidden();
      setHidden(next);
      if (next) handlersRef.current.onHidden();
    };
    const onPageHide = () => handlersRef.current.onPageHide();
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  useEffect(
    () => () => {
      handlersRef.current.onUnmount();
    },
    [],
  );
  return hidden;
}
