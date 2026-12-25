export type SarvamApiKind =
  | 'dictate'
  | 'realtime_stt'
  | 'stt_rest'
  | 'tts'
  | 'translate'
  | 'cloning';

export interface LanguageOption {
  code: string;
  label: string;
  nativeName: string;
  highlighted?: boolean;
}

export const SARVAM_LANGUAGES: readonly LanguageOption[] = [
  { code: 'hi-IN', label: 'Hindi / Hinglish', nativeName: 'हिन्दी', highlighted: true },
  { code: 'en-IN', label: 'English (India)', nativeName: 'English', highlighted: true },
  { code: 'mr-IN', label: 'Marathi', nativeName: 'मराठी' },
  { code: 'ta-IN', label: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'bn-IN', label: 'Bengali', nativeName: 'বাংলা' },
  { code: 'gu-IN', label: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'kn-IN', label: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'ml-IN', label: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'od-IN', label: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'pa-IN', label: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'te-IN', label: 'Telugu', nativeName: 'తెలుగు' },
] as const;

const VALID_CODES = new Set(SARVAM_LANGUAGES.map((l) => l.code));

export function isSupportedLanguageCode(code: string): boolean {
  return VALID_CODES.has(code) || code === 'or-IN';
}

export function normalizeLanguageCode(code: string): string {
  return code === 'or-IN' ? 'od-IN' : code;
}

/**
 * Maps Odia between Sarvam's two BCP-47 tags:
 * `or-IN` for Dictate and Realtime STT, `od-IN` for REST STT, TTS, Translate, and Cloning.
 */
export function getLanguageCode(lang: string, api: SarvamApiKind): string {
  if (lang === 'od-IN' || lang === 'or-IN') {
    return api === 'dictate' || api === 'realtime_stt' ? 'or-IN' : 'od-IN';
  }
  return lang;
}

const MS_PER_DAY = 86_400_000;

export function daysSinceLastCall(
  lastCalledAt: number | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (lastCalledAt == null || !Number.isFinite(lastCalledAt) || lastCalledAt <= 0) {
    return null;
  }
  return Math.max(0, Math.floor((nowMs - lastCalledAt) / MS_PER_DAY));
}
