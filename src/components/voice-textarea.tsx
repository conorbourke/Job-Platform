"use client";

import { useDictation } from "@/components/use-dictation";

/** A textarea with a 🎤 button: talk or type. Spoken words are appended. */
export function VoiceTextarea({
  id,
  value,
  onChange,
  placeholder,
  maxLength = 4000,
  className = "min-h-[9rem]",
  disabled = false,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  disabled?: boolean;
}) {
  const dictation = useDictation((text) =>
    onChange((value && !/\s$/.test(value) ? `${value} ${text}` : value + text).slice(0, maxLength))
  );
  const shown = dictation.interim
    ? `${value}${value && !/\s$/.test(value) ? " " : ""}${dictation.interim}`
    : value;

  return (
    <div>
      <div className="relative">
        <textarea
          id={id}
          className={`input pr-14 ${className} ${dictation.listening ? "ring-2 ring-red-300" : ""}`}
          placeholder={placeholder}
          maxLength={maxLength}
          value={shown}
          readOnly={dictation.listening}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
        {dictation.supported && !disabled && (
          <button
            type="button"
            onClick={dictation.listening ? dictation.stop : dictation.start}
            className={`absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full text-lg transition-colors ${
              dictation.listening
                ? "animate-pulse bg-red-600 text-white"
                : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200"
            }`}
            aria-label={dictation.listening ? "Stop voice input" : "Speak instead of typing"}
            title={dictation.listening ? "Stop" : "Speak"}
          >
            {dictation.listening ? "■" : "🎤"}
          </button>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
        <span>
          {dictation.listening
            ? "Listening… tap ■ when you're done."
            : dictation.supported
              ? "Tap 🎤 to talk, or type."
              : "Type here, or use your keyboard's mic to dictate."}
        </span>
        <span>
          {value.length}/{maxLength}
        </span>
      </div>
      {dictation.error && <p className="mt-1 text-xs text-red-600">{dictation.error}</p>}
    </div>
  );
}
