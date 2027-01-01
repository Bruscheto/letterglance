import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { ArrowCounterClockwise, Pause, Play, X } from "@phosphor-icons/react";
import { useI18n } from "../i18n/react.tsx";
import { foldStep } from "./folds.ts";
import { Paper } from "./Paper.tsx";

interface FoldPlayerProps {
  theme: string;
  total: number;
  remaining: number;
  close: () => void;
}

export function FoldPlayer({ theme, total, remaining, close }: FoldPlayerProps) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const reduce = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const [byMail, setByMail] = useState(total > 3);
  const [handled, setHandled] = useState(total - remaining);
  const [scrubbing, setScrubbing] = useState(false);
  const [time, setTime] = useState(reduce ? 3 : 0);
  const [playing, setPlaying] = useState(!reduce);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (byMail) {
      const timer = setInterval(() => setHandled((n) => Math.min(total, n + 1)), slow ? 980 : total <= 5 ? 795 : 495);
      return () => clearInterval(timer);
    }
    let last = performance.now(),
      frame = 0;
    const tick = (now: number) => {
      const elapsed = Math.max(0, now - last);
      last = now;
      setTime((old) => Math.min(3, old + elapsed / (slow ? 3500 : 1350)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [slow, playing, byMail, total]);
  const finished = byMail ? handled === total : time === 3;
  useEffect(() => {
    if (finished) setPlaying(false);
  }, [finished]);
  const step = byMail ? foldStep(total - handled, total) : time;
  const stage =
    step < 1 ? "flight.corners" : step < 2 ? "flight.nose" : step < 2.5 ? "flight.spine" : step < 3 ? "flight.wings" : "flight.done";
  const action = t(playing ? "flight.pause" : finished ? "study.play" : "flight.play");
  const Control = playing ? Pause : finished ? ArrowCounterClockwise : Play;
  const progress = t("flight.handled", { done: handled, total });
  const toggle = () => {
    if (finished) {
      if (byMail) setHandled(0);
      else setTime(0);
    }
    setPlaying(!playing);
  };
  return (
    <dialog
      ref={dialog}
      className="fold-demo"
      aria-label={t("air.replay")}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="dialog-heading">
          {total > 0 ? (
            <div className="segments" role="group" aria-label={t("air.replay")}>
              {[true, false].map((mode) => (
                <button
                  key={String(mode)}
                  type="button"
                  aria-pressed={mode === byMail}
                  onClick={() => {
                    if (mode === byMail) return;
                    setByMail(mode);
                    setPlaying(!reduce);
                    setScrubbing(false);
                    setTime(0);
                    setHandled(total - remaining);
                  }}
                >
                  {t(mode ? "flight.byMail" : "flight.continuous")}
                </button>
              ))}
            </div>
          ) : (
            <h2>{t(stage)}</h2>
          )}
          <button type="button" aria-label={t("study.close")} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <Paper key={String(byMail)} large manual={!byMail || scrubbing || (playing && handled === 0)} step={step} theme={theme} />
        {total > 0 && (
          <div className="fold-caption">
            <h2>{t(stage)}</h2>
            {byMail && <span>{progress}</span>}
          </div>
        )}
        <div className="transport">
          <button type="button" title={action} aria-label={action} onClick={toggle}>
            <Control size={18} weight={finished ? "regular" : "fill"} />
          </button>
          <input
            type="range"
            min="0"
            max={byMail ? total : 3}
            step={byMail ? 1 : 0.001}
            aria-label={t("flight.progress")}
            aria-valuetext={byMail ? progress : undefined}
            style={{
              backgroundSize: 100 * (byMail ? handled / total : time / 3) + "% 3px, 100% 3px",
            }}
            value={byMail ? handled : time}
            onPointerDown={() => {
              setPlaying(false);
              setScrubbing(true);
            }}
            onPointerUp={() => setScrubbing(false)}
            onPointerCancel={() => setScrubbing(false)}
            onChange={(e) => {
              setPlaying(false);
              (byMail ? setHandled : setTime)(e.target.valueAsNumber);
            }}
          />
          <button type="button" aria-pressed={slow} onClick={() => setSlow(!slow)}>
            {t("flight.slow")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
