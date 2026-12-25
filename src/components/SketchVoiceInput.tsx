'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ImagePlus,
  Loader2,
  Mic,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { WARDROBE_PRESETS } from '@/lib/presets';
import type { WardrobeSpec } from '@/lib/types';

export interface ParsedSpecResult {
  spec: WardrobeSpec;
  fallback: boolean;
  notice?: string;
  presetId?: string;
}

export interface SketchVoiceInputProps {
  currentSpec?: WardrobeSpec;
  onSpecParsed: (result: ParsedSpecResult) => void;
}

interface CompressedImage {
  base64: string;
  mimeType: 'image/jpeg';
  previewUrl: string;
  sizeKb: number;
  fileName: string;
}

interface RecordedAudio {
  base64: string;
  mimeType: string;
  previewUrl: string;
  durationSec: number;
}

interface ParseApiResponse {
  spec?: WardrobeSpec;
  fallback?: boolean;
  notice?: string;
  error?: string;
}

const MAX_IMAGE_EDGE_PX = 1280;
const JPEG_QUALITY = 0.78;
const MAX_RECORDING_SECONDS = 25;
const MAX_TEXT_NOTE_CHARS = 2000;

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
] as const;

const DEMO_PRESET_CONFIG = [
  { id: 'two-door-4x7', label: '4×7 ft' },
  { id: 'master-6x7', label: '6×7 ft' },
  { id: 'family-8x7', label: '8×7 ft' },
] as const;

function stripDataUrlPrefix(dataUrl: string): string {
  const commaIndex = dataUrl.indexOf(',');
  return commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
}

function normalizeMimeType(raw: string): string {
  return raw.split(';')[0]?.trim().toLowerCase() ?? '';
}

function base64SizeKb(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const bytes = Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
  return Math.max(1, Math.round(bytes / 1024));
}

function formatTimer(seconds: number): string {
  const clamped = Math.max(0, Math.min(MAX_RECORDING_SECONDS, Math.floor(seconds)));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function pickAudioMimeType(): { recorderMime?: string; apiMime: string } | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported === 'function') {
    for (const candidate of AUDIO_MIME_CANDIDATES) {
      if (MediaRecorder.isTypeSupported(candidate)) {
        return {
          recorderMime: candidate,
          apiMime: normalizeMimeType(candidate) || 'audio/webm',
        };
      }
    }
  }
  return { recorderMime: undefined, apiMime: 'audio/webm' };
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read audio data'));
        return;
      }
      resolve(stripDataUrlPrefix(reader.result));
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording'));
    reader.readAsDataURL(blob);
  });
}

async function compressImageToJpeg(file: File): Promise<CompressedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image'));
      el.src = objectUrl;
    });

    const naturalWidth = img.naturalWidth;
    const naturalHeight = img.naturalHeight;
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      throw new Error('Invalid image dimensions');
    }

    const longestEdge = Math.max(naturalWidth, naturalHeight);
    const scale = longestEdge > MAX_IMAGE_EDGE_PX ? MAX_IMAGE_EDGE_PX / longestEdge : 1;
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const previewUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const base64 = stripDataUrlPrefix(previewUrl);
    if (!base64) {
      throw new Error('Image compression produced empty output');
    }

    return {
      base64,
      mimeType: 'image/jpeg',
      previewUrl,
      sizeKb: base64SizeKb(base64),
      fileName: file.name || 'sketch.jpg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function getMicErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'Microphone permission was denied. Allow mic access in your browser, or use a sketch/text note instead.';
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'No microphone was found on this device. Upload a sketch or type a text note instead.';
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'Microphone is busy in another app. Close it and try again, or use a sketch/text note.';
    }
  }
  return 'Could not start voice recording. Upload a sketch or type a text note instead.';
}

export function SketchVoiceInput({ currentSpec, onSpecParsed }: SketchVoiceInputProps) {
  const fileInputId = useId();
  const noteInputId = useId();
  const dropHintId = useId();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<number | null>(null);
  const autoStopTimeoutRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const audioPreviewUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const discardRecordingRef = useRef(false);
  const imageSeqRef = useRef(0);
  const audioSeqRef = useRef(0);
  const parseAbortRef = useRef<AbortController | null>(null);

  const [image, setImage] = useState<CompressedImage | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [audio, setAudio] = useState<RecordedAudio | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isEncodingAudio, setIsEncodingAudio] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [textNote, setTextNote] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const demoPresets = useMemo(() => {
    return DEMO_PRESET_CONFIG.map((cfg) => {
      const preset = WARDROBE_PRESETS.find((item) => item.id === cfg.id);
      return preset ? { ...cfg, preset } : null;
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, []);

  const clearRecordingTimers = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (autoStopTimeoutRef.current !== null) {
      window.clearTimeout(autoStopTimeoutRef.current);
      autoStopTimeoutRef.current = null;
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    const stream = mediaStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const revokeAudioPreview = useCallback(() => {
    if (audioPreviewUrlRef.current) {
      URL.revokeObjectURL(audioPreviewUrlRef.current);
      audioPreviewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      discardRecordingRef.current = true;
      clearRecordingTimers();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore teardown errors during unmount.
        }
      }
      mediaRecorderRef.current = null;
      stopMediaTracks();
      revokeAudioPreview();
      parseAbortRef.current?.abort();
    };
  }, [clearRecordingTimers, revokeAudioPreview, stopMediaTracks]);

  const handleImageFile = useCallback(async (file: File) => {
    if (file.type && !file.type.startsWith('image/')) {
      setErrorMessage('Please select a valid image file (JPEG, PNG, or WebP).');
      return;
    }

    const seq = ++imageSeqRef.current;
    setErrorMessage(null);
    setFallbackNotice(null);
    setIsCompressing(true);

    try {
      const compressed = await compressImageToJpeg(file);
      if (!mountedRef.current || imageSeqRef.current !== seq) return;
      setImage(compressed);
    } catch {
      if (!mountedRef.current || imageSeqRef.current !== seq) return;
      setErrorMessage(
        'Could not read that image file. Try a different JPG, PNG, or WebP photo.',
      );
    } finally {
      if (mountedRef.current && imageSeqRef.current === seq) {
        setIsCompressing(false);
      }
    }
  }, []);

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleImageFile(file);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const related = event.relatedTarget as Node | null;
    if (!event.currentTarget.contains(related)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleImageFile(file);
    }
  };

  const handleClearImage = () => {
    imageSeqRef.current += 1;
    setImage(null);
    setIsCompressing(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const stopRecording = useCallback(() => {
    clearRecordingTimers();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        stopMediaTracks();
        if (mountedRef.current) {
          setIsRecording(false);
        }
      }
    } else {
      stopMediaTracks();
      if (mountedRef.current) {
        setIsRecording(false);
      }
    }
  }, [clearRecordingTimers, stopMediaTracks]);

  const clearAudio = useCallback(() => {
    audioSeqRef.current += 1;
    discardRecordingRef.current = true;
    clearRecordingTimers();

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors while discarding audio.
      }
    }
    mediaRecorderRef.current = null;
    stopMediaTracks();
    revokeAudioPreview();

    setAudio(null);
    setIsRecording(false);
    setIsEncodingAudio(false);
    setElapsedSec(0);
  }, [clearRecordingTimers, revokeAudioPreview, stopMediaTracks]);

  const startRecording = useCallback(async () => {
    setErrorMessage(null);
    setFallbackNotice(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setErrorMessage(
        'Voice recording is not supported in this browser. Upload a sketch or type a text note instead.',
      );
      return;
    }

    const mimeConfig = pickAudioMimeType();
    if (!mimeConfig) {
      setErrorMessage(
        'Voice recording is not supported in this browser. Upload a sketch or type a text note instead.',
      );
      return;
    }

    revokeAudioPreview();
    setAudio(null);
    setElapsedSec(0);
    discardRecordingRef.current = false;
    const seq = ++audioSeqRef.current;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (mountedRef.current && audioSeqRef.current === seq) {
        setErrorMessage(getMicErrorMessage(error));
      }
      return;
    }

    if (!mountedRef.current || audioSeqRef.current !== seq) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return;
    }

    let recorder: MediaRecorder;
    try {
      recorder = mimeConfig.recorderMime
        ? new MediaRecorder(stream, { mimeType: mimeConfig.recorderMime })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        setErrorMessage(
          'Could not initialize audio recorder in this browser. Upload a sketch or type a text note instead.',
        );
        return;
      }
    }

    mediaStreamRef.current = stream;
    mediaRecorderRef.current = recorder;
    audioChunksRef.current = [];
    recordingStartRef.current = Date.now();

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        audioChunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      clearRecordingTimers();
      stopMediaTracks();
      mediaRecorderRef.current = null;
      if (mountedRef.current && audioSeqRef.current === seq) {
        setIsRecording(false);
        setErrorMessage('Recording failed unexpectedly. Please try again or type a text note.');
      }
    };

    recorder.onstop = () => {
      clearRecordingTimers();
      stopMediaTracks();
      mediaRecorderRef.current = null;

      const durationSec = Math.max(
        1,
        Math.min(MAX_RECORDING_SECONDS, Math.round((Date.now() - recordingStartRef.current) / 1000)),
      );
      const chunks = audioChunksRef.current;
      audioChunksRef.current = [];

      if (discardRecordingRef.current || !mountedRef.current || audioSeqRef.current !== seq) {
        return;
      }

      setIsRecording(false);

      const effectiveMime =
        normalizeMimeType(chunks[0]?.type || recorder.mimeType || mimeConfig.apiMime) ||
        mimeConfig.apiMime;
      const blob = new Blob(chunks, { type: effectiveMime });

      if (blob.size === 0) {
        setErrorMessage('No audio was captured. Please try recording again.');
        return;
      }

      setIsEncodingAudio(true);
      void readBlobAsBase64(blob)
        .then((base64) => {
          if (!mountedRef.current || audioSeqRef.current !== seq) return;
          const previewUrl = URL.createObjectURL(blob);
          audioPreviewUrlRef.current = previewUrl;
          setAudio({
            base64,
            mimeType: effectiveMime,
            previewUrl,
            durationSec,
          });
        })
        .catch(() => {
          if (!mountedRef.current || audioSeqRef.current !== seq) return;
          setErrorMessage('Could not process the recorded audio. Please try again.');
        })
        .finally(() => {
          if (mountedRef.current && audioSeqRef.current === seq) {
            setIsEncodingAudio(false);
          }
        });
    };

    try {
      recorder.start();
    } catch {
      clearRecordingTimers();
      stopMediaTracks();
      mediaRecorderRef.current = null;
      setErrorMessage('Could not start voice recording. Please try again or type a text note.');
      return;
    }

    setIsRecording(true);
    timerIntervalRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordingStartRef.current) / 1000);
      setElapsedSec(Math.min(MAX_RECORDING_SECONDS, elapsed));
    }, 250);

    autoStopTimeoutRef.current = window.setTimeout(() => {
      stopRecording();
    }, MAX_RECORDING_SECONDS * 1000);
  }, [clearRecordingTimers, revokeAudioPreview, stopMediaTracks, stopRecording]);

  const handlePresetClick = (presetId: string) => {
    const found = demoPresets.find((entry) => entry.id === presetId);
    if (!found) return;
    parseAbortRef.current?.abort();
    parseAbortRef.current = null;
    setIsParsing(false);
    setErrorMessage(null);
    setFallbackNotice(null);
    onSpecParsed({
      spec: found.preset.spec,
      fallback: false,
      presetId: found.preset.id,
    });
  };

  const trimmedNote = textNote.trim();
  const hasAnyInput = Boolean(image || audio || trimmedNote.length > 0);
  const canSubmit =
    hasAnyInput && !isParsing && !isRecording && !isCompressing && !isEncodingAudio;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;

    setErrorMessage(null);
    setFallbackNotice(null);
    setIsParsing(true);

    parseAbortRef.current?.abort();
    const controller = new AbortController();
    parseAbortRef.current = controller;

    const payload: Record<string, unknown> = {};
    if (image) {
      payload.imageBase64 = image.base64;
      payload.imageMimeType = image.mimeType;
    }
    if (audio) {
      payload.audioBase64 = audio.base64;
      payload.audioMimeType = audio.mimeType;
    }
    if (trimmedNote.length > 0) {
      payload.textNote = trimmedNote;
    }
    if (currentSpec) {
      payload.currentSpec = currentSpec;
    }

    try {
      const response = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      let data: ParseApiResponse | null = null;
      try {
        data = (await response.json()) as ParseApiResponse;
      } catch {
        data = null;
      }

      if (!response.ok) {
        const message =
          data?.error && typeof data.error === 'string'
            ? data.error
            : `Request failed (HTTP ${response.status}). Please try again.`;
        setErrorMessage(message);
        return;
      }

      if (!data?.spec) {
        setErrorMessage('Received an unexpected response from the parser. Please try again.');
        return;
      }

      const isFallback = Boolean(data.fallback);
      if (isFallback) {
        setFallbackNotice(
          data.notice || 'Live AI parsing was unavailable; loaded a fallback wardrobe preset.',
        );
      }

      onSpecParsed({
        spec: data.spec,
        fallback: isFallback,
        ...(data.notice ? { notice: data.notice } : {}),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setErrorMessage('Network error while contacting the parser. Check your connection and retry.');
    } finally {
      if (parseAbortRef.current === controller) {
        parseAbortRef.current = null;
      }
      if (mountedRef.current) {
        setIsParsing(false);
      }
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-stone-300/80 bg-white/95 p-3.5 text-stone-900 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-tight text-stone-900">
          Sketch, Voice &amp; Note
        </span>
        <div
          className="inline-flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Quick demo presets"
        >
          {demoPresets.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => handlePresetClick(id)}
              className="rounded-md border border-stone-300 bg-stone-100/90 px-2 py-1 text-[11px] font-medium text-stone-700 transition hover:border-stone-400 hover:bg-stone-200/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
        {/* Sketch upload */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-700">Sketch photo</span>
            {image ? (
              <span className="font-mono text-[11px] tabular-nums text-stone-500">
                {image.sizeKb} KB
              </span>
            ) : null}
          </div>

          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            accept="image/*"
            onChange={handleFileInputChange}
            className="sr-only"
          />

          {image ? (
            <div className="relative overflow-hidden rounded-lg border border-stone-300 bg-stone-50">
              <img
                src={image.previewUrl}
                alt={`Preview of uploaded sketch ${image.fileName}`}
                className="h-36 w-full object-contain p-1.5"
              />
              <button
                type="button"
                onClick={handleClearImage}
                aria-label="Clear uploaded sketch"
                className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white/95 px-2 py-1 text-[11px] font-medium text-stone-700 shadow-sm transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            </div>
          ) : (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              aria-describedby={dropHintId}
              className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-4 text-center transition ${
                isDragging
                  ? 'border-stone-900 bg-stone-100'
                  : 'border-stone-300 bg-stone-50/70 hover:border-stone-400 hover:bg-stone-50'
              }`}
            >
              {isCompressing ? (
                <div className="flex items-center gap-2 text-xs text-stone-600">
                  <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Compressing sketch...
                </div>
              ) : (
                <>
                  <ImagePlus className="h-5 w-5 text-stone-500" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-800 shadow-xs transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
                  >
                    Upload or capture sketch
                  </button>
                  <p id={dropHintId} className="text-[11px] text-stone-500">
                    Drop an image here (auto-resized to 1280px JPEG)
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        {/* Voice note capture */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-700">Voice note</span>
            {isRecording ? (
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tabular-nums text-red-700"
                aria-live="off"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-600 motion-reduce:animate-none" />
                {formatTimer(elapsedSec)} / {formatTimer(MAX_RECORDING_SECONDS)}
              </span>
            ) : audio ? (
              <span className="font-mono text-[11px] tabular-nums text-stone-500">
                {formatTimer(audio.durationSec)}
              </span>
            ) : (
              <span className="text-[11px] text-stone-500">Max 25s</span>
            )}
          </div>

          {isRecording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              Stop recording
            </button>
          ) : isEncodingAudio ? (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Preparing audio...
            </div>
          ) : audio ? (
            <div className="flex items-center gap-2 rounded-lg border border-stone-300 bg-stone-50 p-2">
              <audio
                controls
                src={audio.previewUrl}
                className="h-8 min-w-0 flex-1"
                aria-label="Recorded voice note preview"
              />
              <button
                type="button"
                onClick={clearAudio}
                aria-label="Clear voice note"
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-stone-300 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-800 transition hover:border-stone-400 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              <Mic className="h-3.5 w-3.5 text-stone-600" aria-hidden="true" />
              Record voice note
            </button>
          )}
        </div>

        {/* Text note */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor={noteInputId} className="text-xs font-medium text-stone-700">
              Text note <span className="font-normal text-stone-500">(optional)</span>
            </label>
            <span className="font-mono text-[11px] tabular-nums text-stone-500">
              {textNote.length}/{MAX_TEXT_NOTE_CHARS}
            </span>
          </div>
          <textarea
            id={noteInputId}
            value={textNote}
            onChange={(event) => setTextNote(event.target.value)}
            maxLength={MAX_TEXT_NOTE_CHARS}
            rows={3}
            placeholder="6 ft wide, 7 ft tall, 3 bottom drawers, 18 mm BWP (मराठी / हिंदी / English)"
            className="w-full resize-y rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus-visible:border-stone-900 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-stone-900/20"
          />
        </div>

        {/* Inline error alert */}
        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-800"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {/* Amber fallback notice */}
        {fallbackNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-900"
          >
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <span>{fallbackNotice}</span>
          </div>
        ) : null}

        {/* Submit */}
        <button
          type="submit"
          disabled={!canSubmit}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-stone-50 shadow-sm transition hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-500 disabled:shadow-none"
        >
          {isParsing ? (
            <>
              <Loader2
                className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              Parsing wardrobe...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Generate Wardrobe
            </>
          )}
        </button>
      </form>
    </div>
  );
}
