"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, PauseCircle, Play, RotateCcw, Wrench } from "lucide-react";
import {
  confirmLabWorkStartedAction,
  reportLabDelayAction,
  restartLabAfterFixAction,
} from "@/app/lab-timer-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";

export type LabTimerData = {
  labWorkStartedAt: string | null;
  labTimerDurationSeconds: number;
  labTimerState: string;
  labPausedAt: string | null;
  labDelayReason: string | null;
  labDelayType: string | null;
  labDelayStartedAt: string | null;
  labAccumulatedSeconds: number;
};

function formatMMSS(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function LabCountdownTimer({
  stageId,
  timer,
  canAct,
  onChanged,
}: {
  stageId: string;
  timer: LabTimerData;
  canAct: boolean;
  onChanged: (message: string, kind: "success" | "error") => void;
}) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [showEarlyStop, setShowEarlyStop] = useState(false);
  const [delayType, setDelayType] = useState<"NORMAL_DELAY" | "TECHNICAL_PROBLEM">("NORMAL_DELAY");
  const [delayReason, setDelayReason] = useState("");
  const [fixNote, setFixNote] = useState("");

  useEffect(() => {
    if (timer.labTimerState !== "RUNNING" && timer.labTimerState !== "DELAYED") return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [timer.labTimerState]);

  const duration = timer.labTimerDurationSeconds > 0 ? timer.labTimerDurationSeconds : 900;
  const startedMs = timer.labWorkStartedAt ? new Date(timer.labWorkStartedAt).getTime() : 0;
  const elapsedSeconds = startedMs ? Math.max(0, Math.floor((now - startedMs) / 1000)) : 0;
  const remainingSeconds = Math.max(0, duration - elapsedSeconds);
  const expired = timer.labTimerState === "RUNNING" && startedMs > 0 && remainingSeconds === 0;

  const delayBaseMs = timer.labDelayStartedAt
    ? new Date(timer.labDelayStartedAt).getTime()
    : startedMs + duration * 1000;
  const delayElapsedSeconds = timer.labTimerState === "DELAYED" && delayBaseMs
    ? Math.max(0, Math.floor((now - delayBaseMs) / 1000))
    : 0;

  const progress = timer.labTimerState === "RUNNING" ? Math.min(1, remainingSeconds / duration) : timer.labTimerState === "COMPLETED" ? 1 : 0;
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const toneColor =
    timer.labTimerState === "PAUSED_TECHNICAL" ? "#dc2626"
    : timer.labTimerState === "DELAYED" || expired ? "#d97706"
    : timer.labTimerState === "RUNNING" && remainingSeconds <= 60 ? "#dc2626"
    : timer.labTimerState === "RUNNING" && remainingSeconds <= 180 ? "#d97706"
    : timer.labTimerState === "COMPLETED" ? "#059669"
    : "#0284c7";

  const surfaceBg =
    timer.labTimerState === "PAUSED_TECHNICAL" ? "#fef2f2"
    : timer.labTimerState === "DELAYED" || expired ? "#fffbeb"
    : timer.labTimerState === "COMPLETED" ? "#ecfdf5"
    : "#f0f9ff";

  async function handleStart() {
    setBusy(true);
    try {
      const result = await confirmLabWorkStartedAction({ stageId });
      onChanged(result.error ?? result.success ?? "Timer started.", result.error ? "error" : "success");
    } finally {
      setBusy(false);
    }
  }

  async function handleReportDelay(event: React.FormEvent) {
    event.preventDefault();
    if (delayReason.trim().length < 3) return;
    setBusy(true);
    try {
      const result = await reportLabDelayAction({ stageId, delayType, reason: delayReason.trim() });
      onChanged(result.error ?? result.success ?? "Updated.", result.error ? "error" : "success");
      if (!result.error) {
        setDelayReason("");
        setShowEarlyStop(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRestart(event: React.FormEvent) {
    event.preventDefault();
    if (fixNote.trim().length < 3) return;
    setBusy(true);
    try {
      const result = await restartLabAfterFixAction({ stageId, resolutionNote: fixNote.trim() });
      onChanged(result.error ?? result.success ?? "Restarted.", result.error ? "error" : "success");
      if (!result.error) setFixNote("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        borderRadius: 14,
        border: `1.5px solid ${toneColor}33`,
        background: surfaceBg,
        marginBottom: 12,
      }}
      aria-live="polite"
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div style={{ position: "relative", width: 92, height: 92, flexShrink: 0 }}>
          <svg width="92" height="92" viewBox="0 0 92 92" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="46" cy="46" r={radius} fill="none" stroke={`${toneColor}22`} strokeWidth="7" />
            <circle
              cx="46"
              cy="46"
              r={radius}
              fill="none"
              stroke={toneColor}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={timer.labTimerState === "IDLE" ? 0 : dashOffset}
              style={{ transition: "stroke-dashoffset 0.8s linear, stroke 0.3s ease" }}
            />
          </svg>
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              fontVariantNumeric: "tabular-nums",
              fontWeight: 800,
              fontSize: 17,
              color: toneColor,
            }}
          >
            {timer.labTimerState === "IDLE" && formatMMSS(duration)}
            {timer.labTimerState === "RUNNING" && formatMMSS(remainingSeconds)}
            {timer.labTimerState === "DELAYED" && `+${formatMMSS(delayElapsedSeconds)}`}
            {timer.labTimerState === "PAUSED_TECHNICAL" && <PauseCircle size={28} />}
            {timer.labTimerState === "COMPLETED" && <CheckCircle2 size={28} />}
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, color: toneColor, fontSize: 14 }}>
            <Clock3 size={15} />
            {timer.labTimerState === "IDLE" && <LocalizedText>15-minute lab cutting timer (ready)</LocalizedText>}
            {timer.labTimerState === "RUNNING" && !expired && <LocalizedText>Laboratory cutting in progress</LocalizedText>}
            {expired && <LocalizedText>Time is up — select delay reason</LocalizedText>}
            {timer.labTimerState === "DELAYED" && <LocalizedText>Normal delay — overtime counting</LocalizedText>}
            {timer.labTimerState === "PAUSED_TECHNICAL" && <LocalizedText>Laboratory STOPPED — technical problem</LocalizedText>}
            {timer.labTimerState === "COMPLETED" && <LocalizedText>Cutting & frame fitting completed</LocalizedText>}
          </div>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#475569" }}>
            {timer.labTimerState === "IDLE" && <LocalizedText>The 15:00 countdown starts only after you confirm the laboratory has started cutting these lenses to match the frame size.</LocalizedText>}
            {timer.labTimerState === "RUNNING" && !expired && <LocalizedText>Cut the lenses and edge them to fit the frame size. Target time: 15 minutes.</LocalizedText>}
            {expired && <LocalizedText>15 minutes have passed. Please record whether this is a normal delay or a technical problem.</LocalizedText>}
            {timer.labTimerState === "DELAYED" && timer.labDelayReason && <><LocalizedText>Reason</LocalizedText>: <strong>{timer.labDelayReason}</strong></>}
            {timer.labTimerState === "PAUSED_TECHNICAL" && timer.labDelayReason && <><LocalizedText>Problem</LocalizedText>: <strong>{timer.labDelayReason}</strong> · <LocalizedText>Fix the issue and restart to continue.</LocalizedText></>}
          </p>
        </div>

        {canAct && timer.labTimerState === "IDLE" && (
          <button type="button" className="primary-button action-button" disabled={busy} onClick={() => void handleStart()}>
            <Play size={15} />
            <LocalizedText>Verify lab started (start 15:00)</LocalizedText>
          </button>
        )}

        {canAct && timer.labTimerState === "RUNNING" && !expired && (
          <button type="button" className="secondary-button action-button" disabled={busy} onClick={() => setShowEarlyStop((v) => !v)}>
            <Wrench size={14} />
            <LocalizedText>Stop / report problem</LocalizedText>
          </button>
        )}
      </div>

      {canAct && (expired || showEarlyStop) && timer.labTimerState === "RUNNING" && (
        <form
          onSubmit={handleReportDelay}
          style={{
            display: "grid",
            gap: 10,
            padding: 12,
            borderRadius: 10,
            background: "#ffffff",
            border: "1px solid #e2e8f0",
          }}
        >
          <strong style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <AlertTriangle size={15} color="#d97706" />
            <LocalizedText>What caused the delay?</LocalizedText>
          </strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13 }}>
              <input
                type="radio"
                name={`delay-type-${stageId}`}
                checked={delayType === "NORMAL_DELAY"}
                onChange={() => setDelayType("NORMAL_DELAY")}
              />
              <LocalizedText>Normal delay (keep working & count delay time)</LocalizedText>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13 }}>
              <input
                type="radio"
                name={`delay-type-${stageId}`}
                checked={delayType === "TECHNICAL_PROBLEM"}
                onChange={() => setDelayType("TECHNICAL_PROBLEM")}
              />
              <LocalizedText>Technical problem (stop lab until fixed & restarted)</LocalizedText>
            </label>
          </div>
          <textarea
            rows={2}
            required
            minLength={3}
            maxLength={500}
            value={delayReason}
            onChange={(e) => setDelayReason(e.target.value)}
            placeholder={t(delayType === "TECHNICAL_PROBLEM" ? "Describe the technical problem (machine, edger, broken lens...)" : "Describe the reason for delay (queue, busy, awaiting frame...)")}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" className={delayType === "TECHNICAL_PROBLEM" ? "primary-button action-button" : "secondary-button action-button"} disabled={busy}>
              {delayType === "TECHNICAL_PROBLEM" ? <PauseCircle size={14} /> : <Clock3 size={14} />}
              <LocalizedText>{delayType === "TECHNICAL_PROBLEM" ? "Stop laboratory for technical fix" : "Save delay reason & count delay"}</LocalizedText>
            </button>
            {!expired && (
              <button type="button" className="text-button" onClick={() => setShowEarlyStop(false)}>
                <LocalizedText>Cancel</LocalizedText>
              </button>
            )}
          </div>
        </form>
      )}

      {canAct && timer.labTimerState === "PAUSED_TECHNICAL" && (
        <form
          onSubmit={handleRestart}
          style={{
            display: "grid",
            gap: 8,
            padding: 12,
            borderRadius: 10,
            background: "#ffffff",
            border: "1px solid #fecaca",
          }}
        >
          <strong style={{ fontSize: 13, color: "#991b1b" }}>
            <LocalizedText>Issue fixed? Restart laboratory cutting timer (15:00)</LocalizedText>
          </strong>
          <textarea
            rows={2}
            required
            minLength={3}
            maxLength={500}
            value={fixNote}
            onChange={(e) => setFixNote(e.target.value)}
            placeholder={t("Describe what was fixed before restarting...")}
          />
          <div>
            <button type="submit" className="primary-button action-button" disabled={busy}>
              <RotateCcw size={14} />
              <LocalizedText>Issue fixed — Restart laboratory</LocalizedText>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
