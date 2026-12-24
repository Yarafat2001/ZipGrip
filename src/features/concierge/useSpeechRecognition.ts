import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceTarget = "chat" | "search";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function mapSpeechError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access was blocked. Allow mic permission in your browser to dictate.";
    case "audio-capture":
      return "No microphone was found. Check your audio device and try again.";
    case "no-speech":
      return "No speech detected. Tap the microphone and try again.";
    case "network":
      return "Voice recognition needs an active connection. Please try again.";
    case "aborted":
      return "";
    default:
      return "Couldn't capture voice right now. Please try typing instead.";
  }
}

interface UseSpeechRecognitionOptions {
  onTranscript: (target: VoiceTarget, text: string, isFinal: boolean) => void;
}

export function useSpeechRecognition({ onTranscript }: UseSpeechRecognitionOptions) {
  const isSupported = Boolean(getSpeechRecognitionConstructor());
  const [activeTarget, setActiveTarget] = useState<VoiceTarget | null>(null);
  const [interimText, setInterimText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeTargetRef = useRef<VoiceTarget | null>(null);
  const baseTextRef = useRef("");
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore if already stopped
      }
    }
    activeTargetRef.current = null;
    setActiveTarget(null);
    setInterimText("");
  }, []);

  const abort = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore if already stopped
      }
    }
    activeTargetRef.current = null;
    setActiveTarget(null);
    setInterimText("");
  }, []);

  const start = useCallback(
    (target: VoiceTarget, initialText = "") => {
      const Ctor = getSpeechRecognitionConstructor();
      if (!Ctor) {
        setError("Voice input isn't supported in this browser. Try Chrome, Edge, or Safari.");
        return;
      }

      // Stop any previous session cleanly before starting a new one
      if (recognitionRef.current) {
        const previousTarget = activeTargetRef.current;
        abort();
        if (previousTarget === target) {
          return;
        }
      }

      setError(null);
      setInterimText("");
      baseTextRef.current = initialText.trim();
      activeTargetRef.current = target;

      const recognition = new Ctor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang =
        typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";

      let accumulatedFinal = "";

      recognition.onstart = () => {
        setActiveTarget(target);
      };

      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (!result || result.length === 0) continue;
          const chunk = result[0]?.transcript ?? "";
          if (result.isFinal) {
            accumulatedFinal += chunk;
          } else {
            interim += chunk;
          }
        }

        const spoken = `${accumulatedFinal}${interim}`.replace(/\s+/g, " ").trim();
        const combined = baseTextRef.current && spoken
          ? `${baseTextRef.current} ${spoken}`
          : baseTextRef.current || spoken;

        setInterimText(interim.trim());
        onTranscriptRef.current(target, combined, interim.trim().length === 0 && accumulatedFinal.trim().length > 0);
      };

      recognition.onerror = (event) => {
        const message = mapSpeechError(event.error);
        if (message) setError(message);
        recognitionRef.current = null;
        activeTargetRef.current = null;
        setActiveTarget(null);
        setInterimText("");
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        activeTargetRef.current = null;
        setActiveTarget(null);
        setInterimText("");
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        recognitionRef.current = null;
        activeTargetRef.current = null;
        setActiveTarget(null);
        setError("Couldn't start microphone. Please try again.");
      }
    },
    [abort]
  );

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => () => abort(), [abort]);

  return {
    isSupported,
    isListening: activeTarget !== null,
    activeTarget,
    interimText,
    error,
    start,
    stop,
    abort,
    clearError,
  };
}
