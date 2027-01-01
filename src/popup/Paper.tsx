import { useLayoutEffect, useRef } from "react";
import { clamp, ease } from "./folds.ts";
import { render } from "./paperLight.ts";

interface Anchor {
  x: number;
  y: number;
  width: number;
}
interface PaperProps {
  step: number;
  replay?: number;
  theme: string;
  manual?: boolean;
  large?: boolean;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Measure once in popup coordinates. The surrounding page and Chrome zoom
// should have no influence on the launch path.
function anchorIn(summary: HTMLElement, el: HTMLCanvasElement): Anchor {
  const box = summary.getBoundingClientRect();
  const paper = el.getBoundingClientRect();
  const zoom = box.width / summary.offsetWidth || 1;
  return {
    x: (paper.left + paper.width / 2 - box.left) / zoom,
    y: (paper.top + paper.height / 2 - box.top) / zoom,
    width: paper.width / zoom,
  };
}

function takeOff(
  summary: HTMLElement,
  el: HTMLCanvasElement,
  start: Anchor,
  end: Anchor,
  from: number,
  position: { current: number },
  dark: boolean,
) {
  const wing = document.createElement("canvas");
  wing.width = el.width;
  wing.height = el.height;
  wing.setAttribute("aria-hidden", "true");
  wing.className = "departing-paper";
  const bounds = summary.clientWidth;
  const flyTo = { x: bounds * 0.91, y: end.y * 0.29 };
  const size = Math.min(end.width, bounds * 0.53, 2.4 * end.y);
  const reduce = matchMedia("(prefers-reduced-motion:reduce)");
  const inbox = summary.closest(".inbox-keep");
  const begin = performance.now();
  // A single remaining message starts with a folded spine. Batch completion
  // and replay get extra time to finish any earlier folds.
  const folding = 400 + Math.max(0, 2.5 - from) * 420;
  const launchAt = folding + 150;
  let frame = 0;

  summary.dataset.flight = "folding";
  render(el, dark, 3, 0);
  summary.appendChild(wing);
  function settle() {
    position.current = 3;
    wing.remove();
    summary.dataset.flight = "away";
  }
  function tick(now: number) {
    if (inbox?.hasAttribute("hidden") || reduce.matches) {
      settle();
      return;
    }
    const elapsed = Math.max(0, now - begin);
    const fold = clamp(elapsed / folding);
    const move = ease(fold);
    const ready = ease((elapsed - folding) / 150);
    const flight = clamp((elapsed - launchAt) / 550);
    const glide = flight * flight * (2 - flight);
    const fade = ease((elapsed - launchAt - 400) / 150);
    const lift = ready * (1 - glide);
    const turn = Math.sin(Math.PI * flight);
    const bank = 0.065 * Math.sin(Math.PI * fold) - 0.29 * turn;
    const spring = 0.045 * Math.sin(ready * Math.PI);
    // A small wind-up and a rising arc. Perspective shortens the projected
    // wingspan as the plane recedes. The resting illustration stays in place.
    const width = lerp(start.width, size, move) * (1 - 0.84 * ease(flight));
    const angle = 5 * Math.sin(Math.PI * fold) - 7 * lift + 12 * turn;
    const x = lerp(lerp(start.x, end.x, move), flyTo.x, glide) - 6 * lift;
    const y = lerp(lerp(start.y, end.y, move), flyTo.y, glide) + 4 * lift + end.y * 0.095 * turn;
    position.current = lerp(from, 3, fold);
    render(wing, dark, position.current, lift, bank, spring);
    wing.style.transform =
      "translate3d(" + x + "px," + y + "px,0) translate(-50%,-50%) rotate(" + angle + "deg) scale(" + width / 200 + ")";
    wing.style.opacity = String(1 - fade);
    if (flight > 0 && summary.dataset.flight === "folding") summary.dataset.flight = "flying";
    if (flight < 1) frame = requestAnimationFrame(tick);
    else settle();
  }
  tick(begin);
  return () => {
    cancelAnimationFrame(frame);
    wing.remove();
    delete summary.dataset.flight;
  };
}

export function Paper({ step, replay = 0, theme, manual = false, large = manual }: PaperProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef({ step, replay });
  const position = useRef(step);
  const anchor = useRef<Anchor | null>(null);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const dark = theme === "dark";
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const last = previous.current;
    previous.current = { step, replay };
    const playing = replay !== last.replay;
    const from = playing ? 0 : position.current;
    const summary = el.closest<HTMLElement>(".summary");
    const old = anchor.current;
    const end = summary && anchorIn(summary, el);
    if (end?.width) anchor.current = end;
    if (manual || motion.matches) {
      position.current = step;
      render(el, dark, step, 0);
      return;
    }
    if (step === 3 && summary && end?.width && (playing || last.step < 3)) {
      const start = playing || !old || old.x > summary.clientWidth ? end : old;
      return takeOff(summary, el, start, end, from, position, dark);
    }
    if (from === step || (end && !end.width) || (step === 3 && summary)) {
      position.current = step;
      render(el, dark, step, 0);
      return;
    }
    const begin = performance.now();
    const duration = Math.min(1420, 175 + 560 * Math.abs(step - from));
    let frame = 0;
    function draw(now: number) {
      const t = clamp((now - begin) / duration);
      const f = lerp(from, step, Math.abs(step - from) < 0.6 ? ease(t) : t);
      position.current = f;
      // Small advances lift the sheet a little and let it settle on the crease.
      const lift = Math.abs(step - from) < 0.16 ? 0.53 * Math.sin(Math.PI * t) ** 2 : 0;
      render(el, dark, f, lift);
      if (t < 1) frame = requestAnimationFrame(draw);
    }
    draw(begin);
    return () => cancelAnimationFrame(frame);
  }, [step, replay, theme, manual]);
  return <canvas className="paper" aria-hidden="true" width={large ? 720 : 396} height={large ? 560 : 308} ref={canvas} />;
}
