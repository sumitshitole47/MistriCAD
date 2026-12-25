import { GoogleGenAI, type Part } from '@google/genai';
import { NextResponse } from 'next/server';
import {
  PARSE_RESPONSE_SCHEMA,
  PARSE_SYSTEM_PROMPT,
  mapAiOutputToWardrobeSpec,
} from '@/lib/parseMapper';
import { WARDROBE_PRESETS } from '@/lib/presets';
import type { WardrobeSpec } from '@/lib/types';

export const runtime = 'nodejs';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const MAX_BODY_BYTES = 4_000_000;
const MAX_COMBINED_BASE64_CHARS = 3_500_000;
const MAX_TEXT_NOTE_CHARS = 2_000;
const ATTEMPT_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 2;

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
]);

const DATA_URL_PREFIX_RE = /^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]*)$/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const MASTER_PRESET = WARDROBE_PRESETS.find((preset) => preset.id === 'master-6x7') ?? WARDROBE_PRESETS[0];
if (!MASTER_PRESET) {
  throw new Error('Default master-6x7 wardrobe preset is missing');
}

interface MediaPayload {
  data: string;
  mimeType: string;
}

interface ValidatedInput {
  image?: MediaPayload;
  audio?: MediaPayload;
  textNote?: string;
}

type ParsePayloadResult =
  | { ok: true; value: ValidatedInput }
  | { ok: false; status: number; error: string };

function fallbackResponse(notice: string): NextResponse {
  return NextResponse.json(
    {
      spec: MASTER_PRESET.spec,
      fallback: true,
      notice,
    },
    { status: 200 },
  );
}

function normalizeMimeType(raw: string): string {
  return raw.split(';')[0]?.trim().toLowerCase() ?? '';
}

function parseMediaField(
  rawData: unknown,
  rawMime: unknown,
  allowedMimeTypes: Set<string>,
  label: string,
): { ok: true; value?: MediaPayload } | { ok: false; status: number; error: string } {
  if (rawData === undefined || rawData === null) {
    if (rawMime !== undefined && rawMime !== null) {
      return { ok: false, status: 400, error: `${label}MimeType provided without ${label}Base64` };
    }
    return { ok: true };
  }

  if (typeof rawData !== 'string') {
    return { ok: false, status: 400, error: `${label}Base64 must be a string` };
  }

  let dataPart = rawData.trim();
  let prefixMime = '';
  const dataUrlMatch = DATA_URL_PREFIX_RE.exec(dataPart);
  if (dataUrlMatch) {
    prefixMime = dataUrlMatch[1] ?? '';
    dataPart = dataUrlMatch[2] ?? '';
  }

  if (rawMime !== undefined && rawMime !== null && typeof rawMime !== 'string') {
    return { ok: false, status: 400, error: `${label}MimeType must be a string` };
  }

  const effectiveMime = normalizeMimeType(
    typeof rawMime === 'string' && rawMime.trim().length > 0 ? rawMime : prefixMime,
  );
  if (!allowedMimeTypes.has(effectiveMime)) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported or missing ${label} MIME type`,
    };
  }

  const cleanedBase64 = dataPart.replace(/\s+/g, '');
  if (
    cleanedBase64.length === 0 ||
    cleanedBase64.length % 4 !== 0 ||
    !BASE64_RE.test(cleanedBase64)
  ) {
    return {
      ok: false,
      status: 400,
      error: `Invalid or empty ${label}Base64 payload`,
    };
  }

  return { ok: true, value: { data: cleanedBase64, mimeType: effectiveMime } };
}

function validateBody(body: unknown): ParsePayloadResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object' };
  }

  const record = body as Record<string, unknown>;
  const imageResult = parseMediaField(
    record.imageBase64,
    record.imageMimeType,
    ALLOWED_IMAGE_MIME_TYPES,
    'image',
  );
  if (!imageResult.ok) return imageResult;

  const audioResult = parseMediaField(
    record.audioBase64,
    record.audioMimeType,
    ALLOWED_AUDIO_MIME_TYPES,
    'audio',
  );
  if (!audioResult.ok) return audioResult;

  const combinedLength =
    (imageResult.value?.data.length ?? 0) + (audioResult.value?.data.length ?? 0);
  if (combinedLength > MAX_COMBINED_BASE64_CHARS) {
    return { ok: false, status: 413, error: 'Combined media payload exceeds maximum allowed size' };
  }

  let textNote: string | undefined;
  if (record.textNote !== undefined && record.textNote !== null) {
    if (typeof record.textNote !== 'string') {
      return { ok: false, status: 400, error: 'textNote must be a string' };
    }
    if (record.textNote.length > MAX_TEXT_NOTE_CHARS) {
      return {
        ok: false,
        status: 400,
        error: `textNote exceeds ${MAX_TEXT_NOTE_CHARS} characters`,
      };
    }
    const trimmed = record.textNote.trim();
    if (trimmed.length > 0) {
      textNote = trimmed;
    }
  }

  if (!imageResult.value && !audioResult.value && !textNote) {
    return {
      ok: false,
      status: 400,
      error: 'Provide at least one of imageBase64, audioBase64, or a non-empty textNote',
    };
  }

  return {
    ok: true,
    value: {
      image: imageResult.value,
      audio: audioResult.value,
      textNote,
    },
  };
}

function buildParts(input: ValidatedInput): Part[] {
  const parts: Part[] = [];

  if (input.image) {
    parts.push({
      inlineData: {
        data: input.image.data,
        mimeType: input.image.mimeType,
      },
    });
  }

  if (input.audio) {
    parts.push({
      inlineData: {
        data: input.audio.data,
        mimeType: input.audio.mimeType,
      },
    });
  }

  if (input.textNote) {
    parts.push({ text: input.textNote });
  } else {
    parts.push({
      text: 'Parse the attached wardrobe sketch and/or audio into the strict JSON specification.',
    });
  }

  return parts;
}

async function runParseAttempt(
  ai: GoogleGenAI,
  model: string,
  parts: Part[],
): Promise<WardrobeSpec> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);

  try {
    const response = await ai.models.generateContent({
      model,
      contents: parts,
      config: {
        systemInstruction: PARSE_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: PARSE_RESPONSE_SCHEMA,
        temperature: 0.1,
        abortSignal: controller.signal,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error('Empty model response');
    }

    const parsedJson: unknown = JSON.parse(text);
    return mapAiOutputToWardrobeSpec(parsedJson);
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: 'Request body exceeds maximum allowed size' },
        { status: 413 },
      );
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json({ error: 'Failed to read request body' }, { status: 400 });
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: 'Request body exceeds maximum allowed size' },
      { status: 413 },
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const validated = validateBody(parsedBody);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: validated.status });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return fallbackResponse(
      'Live AI parsing is not configured (GEMINI_API_KEY is missing); loaded the 6×7 ft Master preset instead.',
    );
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey });
  const parts = buildParts(validated.value);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const spec = await runParseAttempt(ai, model, parts);
      return NextResponse.json({ spec, fallback: false }, { status: 200 });
    } catch {
      // Retry once; never expose internal error details or credentials to the client.
    }
  }

  return fallbackResponse(
    'Live AI parsing failed after retry; loaded the 6×7 ft Master preset instead.',
  );
}
