"use client";

import type { ReactNode } from "react";

export function VoiceLanguage({
  label, value, disabled, onChange,
}: {
  label: string;
  value: "en" | "hi";
  disabled?: boolean;
  onChange: (language: "en" | "hi") => void;
}) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={event => {
        onChange(event.target.value === "hi" ? "hi" : "en");
      }}>
        <option value="en">English</option>
        <option value="hi" lang="hi">हिन्दी — Hindi</option>
      </select>
    </label>
  );
}

export function VoiceActions({ children }: { children: ReactNode }) {
  return <div className="voice-actions">{children}</div>;
}

export function VoiceStatus({ children }: { children: ReactNode }) {
  return <p className="voice-status" role="status">{children}</p>;
}
