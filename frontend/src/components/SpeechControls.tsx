import { useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle, Pause, Play, RotateCcw, Square, Volume2 } from "lucide-react";

type Props = {
  text: string;
  language: "en" | "ta";
};

export default function SpeechControls({ text, language }: Props) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState("");
  const [rate, setRate] = useState(1);
  const [state, setState] = useState<"idle" | "speaking" | "paused">("idle");
  const [error, setError] = useState("");
  const [localBusy, setLocalBusy] = useState(false);
  const [engine, setEngine] = useState<"browser" | "espeak">("browser");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef("");

  const languageVoices = useMemo(
    () => voices.filter((voice) => voice.lang.toLowerCase().startsWith(language)),
    [language, voices],
  );
  const selectedVoice = languageVoices.find((voice) => voice.voiceURI === voiceURI);
  const hasSpeech = typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof SpeechSynthesisUtterance !== "undefined";
  const localSpeechUrl = useMemo(() => {
    const configured = import.meta.env.VITE_ESPEAK_URL;
    if (!configured) return "";
    try {
      const url = new URL(configured);
      return url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
        url.pathname === "/speech"
        ? url.toString()
        : "";
    } catch {
      return "";
    }
  }, []);

  function stopLocalAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = "";
    }
  }

  useEffect(() => {
    if (!hasSpeech) return;
    const updateVoices = () => setVoices(window.speechSynthesis.getVoices());
    updateVoices();
    window.speechSynthesis.addEventListener("voiceschanged", updateVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", updateVoices);
      window.speechSynthesis.cancel();
      if (audioRef.current) audioRef.current.pause();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, [hasSpeech]);

  useEffect(() => {
    setVoiceURI("");
    setError("");
    if (hasSpeech) window.speechSynthesis.cancel();
    stopLocalAudio();
    setEngine("browser");
    setState("idle");
  }, [hasSpeech, language, text]);

  function play() {
    if (!hasSpeech) {
      setError("Speech synthesis is not available in this browser.");
      return;
    }
    if (language === "ta" && languageVoices.length === 0) {
      setError("No Tamil voice is installed on this device. Choose English or add a Tamil system voice.");
      return;
    }
    stopLocalAudio();
    setEngine("browser");
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === "ta" ? "ta-IN" : "en-US";
    utterance.rate = rate;
    if (selectedVoice) utterance.voice = selectedVoice;
    utterance.onstart = () => {
      setError("");
      setState("speaking");
    };
    utterance.onend = () => setState("idle");
    utterance.onerror = (event) => {
      setState("idle");
      setError(event.error === "canceled" ? "" : "The selected voice could not read this text.");
    };
    window.speechSynthesis.speak(utterance);
  }

  async function playLocal() {
    if (!localSpeechUrl) {
      setError("Local eSpeak is not configured. Set VITE_ESPEAK_URL to the loopback speech server.");
      return;
    }
    if (!text.trim()) return;
    if (hasSpeech) window.speechSynthesis.cancel();
    stopLocalAudio();
    setLocalBusy(true);
    setError("");
    setEngine("espeak");
    try {
      const response = await fetch(localSpeechUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language, rate }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error ?? `Local eSpeak failed (${response.status}).`);
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      objectUrlRef.current = objectUrl;
      const audio = new Audio(objectUrl);
      audioRef.current = audio;
      audio.onplay = () => setState("speaking");
      audio.onended = () => {
        setState("idle");
        stopLocalAudio();
      };
      audio.onerror = () => {
        setState("idle");
        setError("Local eSpeak audio could not be played.");
        stopLocalAudio();
      };
      await audio.play();
    } catch (reason) {
      setState("idle");
      setError(reason instanceof Error ? reason.message : "Local eSpeak is unavailable.");
    } finally {
      setLocalBusy(false);
    }
  }

  function stop() {
    if (hasSpeech) window.speechSynthesis.cancel();
    stopLocalAudio();
    setState("idle");
  }

  return (
    <section className="speech-controls" aria-label="Read this text aloud">
      <div className="speech-controls__heading">
        <Volume2 size={16} aria-hidden="true" />
        <span>READ ALOUD</span>
      </div>
      <div className="speech-controls__actions">
        <button className="icon-button" type="button" onClick={play} disabled={!text.trim()} aria-label="Play speech">
          <Play size={16} aria-hidden="true" />
        </button>
        <button
          className="icon-button"
          type="button"
          onClick={() => {
            if (state === "paused") {
              if (engine === "espeak") void audioRef.current?.play();
              else window.speechSynthesis.resume();
              setState("speaking");
            } else {
              if (engine === "espeak") audioRef.current?.pause();
              else window.speechSynthesis.pause();
              setState("paused");
            }
          }}
          disabled={state === "idle"}
          aria-label={state === "paused" ? "Resume speech" : "Pause speech"}
        >
          {state === "paused" ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>
        <button className="icon-button" type="button" onClick={stop} disabled={state === "idle"} aria-label="Stop speech">
          <Square size={15} aria-hidden="true" />
        </button>
        <button className="icon-button" type="button" onClick={play} disabled={!text.trim()} aria-label="Restart speech">
          <RotateCcw size={16} aria-hidden="true" />
        </button>
        {localSpeechUrl && (
          <button className="speech-local-button" type="button" onClick={() => void playLocal()} disabled={localBusy || !text.trim()}>
            {localBusy ? <LoaderCircle className="spin" size={14} /> : <Volume2 size={14} />}
            Local eSpeak
          </button>
        )}
        <span className="speech-controls__state" aria-live="polite">
          {localBusy ? "Preparing audio" : state === "speaking" ? "Speaking" : state === "paused" ? "Paused" : "Ready"}
        </span>
      </div>
      <div className="speech-controls__settings">
        <label>
          <span>VOICE</span>
          <select
            value={voiceURI}
            onChange={(event) => setVoiceURI(event.target.value)}
            disabled={!languageVoices.length}
          >
            <option value="">{languageVoices.length ? "System default" : "No voice available"}</option>
            {languageVoices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>SPEED · {rate.toFixed(1)}×</span>
          <input
            aria-label="Speech speed"
            type="range"
            min="0.7"
            max="1.3"
            step="0.1"
            value={rate}
            onChange={(event) => setRate(Number(event.target.value))}
          />
        </label>
      </div>
      {error && <p className="inline-notice inline-notice--error" role="status">{error}</p>}
      {language === "ta" && languageVoices.length === 0 && !error && (
        <p className="muted-copy">Tamil speech depends on the voices installed on this device.</p>
      )}
    </section>
  );
}
