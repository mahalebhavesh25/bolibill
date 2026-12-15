import { afterEach, describe, expect, it, vi } from "vitest";
import {
  playAudioBase64,
  speakReadback,
  stopSpeaking,
  targetLangToSpeechLocale,
} from "./speech";

interface MockAudioInstance {
  src: string;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}

function createAudioMock() {
  const instances: MockAudioInstance[] = [];
  class FakeAudio implements MockAudioInstance {
    src: string;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();

    constructor(src: string) {
      this.src = src;
      instances.push(this);
    }
  }
  return { FakeAudio, instances };
}

class FakeUtterance {
  text: string;
  lang = "";
  rate = 1;
  pitch = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

describe("Speech & Audio Playback Engine (lib/speech.ts)", () => {
  afterEach(() => {
    stopSpeaking();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("maps all 5 target languages to regional speech locales", () => {
    expect(targetLangToSpeechLocale("en")).toBe("en-IN");
    expect(targetLangToSpeechLocale("hi")).toBe("hi-IN");
    expect(targetLangToSpeechLocale("mr")).toBe("mr-IN");
    expect(targetLangToSpeechLocale("kn")).toBe("kn-IN");
    expect(targetLangToSpeechLocale("ta")).toBe("ta-IN");
  });

  it("handles SSR (typeof window === 'undefined') safely without throwing", async () => {
    expect(typeof window).toBe("undefined");
    expect(() => stopSpeaking()).not.toThrow();

    await expect(playAudioBase64("UklGRg==")).resolves.toBeUndefined();

    const onStart = vi.fn();
    const onEnd = vi.fn();
    await speakReadback("Namaste", "hi-IN", "local-zero-key", onStart, onEnd);
    expect(onStart).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("plays base64 audio via playAudioBase64 and pauses cleanly on stopSpeaking()", async () => {
    const { FakeAudio, instances } = createAudioMock();
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal("Audio", FakeAudio);

    // Data URI prefix is added automatically and settles on onended
    const p1 = playAudioBase64("BASE64_WAV");
    expect(instances).toHaveLength(1);
    expect(instances[0]?.src).toBe("data:audio/wav;base64,BASE64_WAV");
    expect(instances[0]?.play).toHaveBeenCalledTimes(1);
    instances[0]?.onended?.();
    await expect(p1).resolves.toBeUndefined();

    // Existing data: URI is preserved; stopSpeaking pauses active audio and resolves pending promise
    const p2 = playAudioBase64("data:audio/mp3;base64,MP3DATA");
    expect(instances).toHaveLength(2);
    expect(instances[1]?.src).toBe("data:audio/mp3;base64,MP3DATA");
    stopSpeaking();
    expect(instances[1]?.pause).toHaveBeenCalledTimes(1);
    await expect(p2).resolves.toBeUndefined();
  });

  it("cancels in-flight Sarvam TTS fetch via AbortController & monotonic playbackSeq on stopSpeaking()", async () => {
    const { FakeAudio, instances } = createAudioMock();
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal("Audio", FakeAudio);

    let capturedSignal: AbortSignal | undefined;
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    });

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const pending = speakReadback(
      "Bill ready for Ramesh",
      "hi-IN",
      "sarvam-cloud",
      onStart,
      onEnd
    );

    // Abort in-flight Sarvam TTS request via stopSpeaking()
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);
    stopSpeaking();
    expect(capturedSignal?.aborted).toBe(true);

    // Even if stale fetch resolves later with valid audio, stale playbackSeq blocks playback
    resolveFetch(
      new Response(
        JSON.stringify({ mode: "sarvam-cloud", audioBase64: "STALE_AUDIO" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    await pending;

    expect(instances).toHaveLength(0);
    expect(onStart).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("invokes phonetic fallback notice for Kannada and clears 12s safety timer on natural end", async () => {
    vi.useFakeTimers();

    const spokenUtterances: FakeUtterance[] = [];
    const mockSynth = {
      getVoices: vi.fn(() => [{ lang: "en-IN", name: "English India" } as SpeechSynthesisVoice]),
      speak: vi.fn((u: FakeUtterance) => {
        spokenUtterances.push(u);
      }),
      cancel: vi.fn(),
      addEventListener: vi.fn(),
    };
    vi.stubGlobal("window", {
      speechSynthesis: mockSynth,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const onFallbackNotice = vi.fn();

    await speakReadback(
      "ನಮಸ್ಕಾರ ರಮೇಶ್",
      "kn-IN",
      "local-zero-key",
      onStart,
      onEnd,
      {
        fallbackText: "Namaskara Ramesh",
        onFallbackNotice,
      }
    );

    expect(onFallbackNotice).toHaveBeenCalledTimes(1);
    expect(spokenUtterances).toHaveLength(1);
    expect(spokenUtterances[0]?.text).toBe("Namaskara Ramesh");
    expect(spokenUtterances[0]?.lang).toBe("en-IN");

    // Natural onend clears the 12s safety timer so advancing timers does NOT re-fire onEnd
    spokenUtterances[0]?.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15_000);
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Headless environment where onend never fires settles via 12s safety timer
    const onEnd2 = vi.fn();
    await speakReadback("Second readback", "en-IN", "local-zero-key", undefined, onEnd2);
    expect(onEnd2).not.toHaveBeenCalled();
    vi.advanceTimersByTime(12_000);
    expect(onEnd2).toHaveBeenCalledTimes(1);
  });
});
