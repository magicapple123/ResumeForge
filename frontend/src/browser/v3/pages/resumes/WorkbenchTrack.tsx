// SPDX-License-Identifier: Apache-2.0
/** Touch-aware slider track: vertical pans scroll, horizontal drags change the value. */
import { Slider } from "antd";
import { useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export default function Track({
  name,
  value,
  min,
  max,
  step,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const touch = useRef<{ x: number; y: number; box: DOMRect; drag: boolean } | null>(null);

  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && !window.matchMedia("(pointer: coarse)").matches) return;
    touch.current = {
      x: event.clientX,
      y: event.clientY,
      box: event.currentTarget.getBoundingClientRect(),
      drag: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* jsdom */
    }
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>, up = false) => {
    const state = touch.current;
    if (!state) return;
    const dx = Math.abs(event.clientX - state.x);
    const dy = Math.abs(event.clientY - state.y);
    if (!state.drag && dy > 5 && dy > dx) {
      touch.current = null;
      return;
    }
    if (!up && !state.drag && dx < 7) return;
    state.drag = true;
    const ratio = Math.max(
      0,
      Math.min(1, (event.clientX - state.box.left - 6) / (state.box.width - 12)),
    );
    const next = Number((min + Math.round(((max - min) * ratio) / step) * step).toFixed(2));
    if (next !== value) onChange(next);
    if (up) touch.current = null;
  };

  return (
    <div
      className="dragtrack"
      onPointerDown={start}
      onPointerMove={(e) => move(e)}
      onPointerUp={(e) => move(e, true)}
      onPointerCancel={() => {
        touch.current = null;
      }}
    >
      <Slider aria-label={name} value={value} min={min} max={max} step={step} onChange={onChange} />
    </div>
  );
}
