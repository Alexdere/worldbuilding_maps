import type { WorkspaceTab } from './types';

export interface VoiceCompanionSettings {
  autoSpeak: boolean;
  handsFreeLoop: boolean;
  rate: number;
  pitch: number;
  voiceURI: string;
  lang: string;
}

export interface VoiceCapabilities {
  sttSupported: boolean;
  ttsSupported: boolean;
}

export type VoiceIntent =
  | { kind: 'switch_tab'; tab: WorkspaceTab; spokenConfirmation: string }
  | {
      kind: 'action';
      action:
        | 'show_all_layers'
        | 'base_layers'
        | 'next_season'
        | 'open_chat'
        | 'close_chat'
        | 'dark_mode'
        | 'light_mode'
        | 'stop_speaking';
      spokenConfirmation: string;
    };

export const VOICE_SETTINGS_STORAGE_KEY = 'atlas_voice_companion_settings_v1';

export const DEFAULT_VOICE_SETTINGS: VoiceCompanionSettings = {
  autoSpeak: true,
  handsFreeLoop: false,
  rate: 1.04,
  pitch: 1.0,
  voiceURI: '',
  lang: 'en-US',
};

export const PANE_CONTEXT_LABELS: Record<WorkspaceTab, string> = {
  map: 'Situation Map',
  earth: 'Earth Scout',
  transport: 'Transport & Corridors Studio',
  industry: 'Industry & Production Studio',
  powers: 'Powers, Tech & World Progression Studio',
  timeline: 'Chronicle Timeline',
  regions: 'Regions & Order of Battle Studio',
  library: 'World Library & Memory Vault',
  settings: 'Studio Settings',
};

export function loadVoiceSettings(): VoiceCompanionSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_VOICE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VoiceCompanionSettings>;
    return {
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : DEFAULT_VOICE_SETTINGS.autoSpeak,
      handsFreeLoop:
        typeof parsed.handsFreeLoop === 'boolean' ? parsed.handsFreeLoop : DEFAULT_VOICE_SETTINGS.handsFreeLoop,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.7, Math.min(1.6, parsed.rate))
          : DEFAULT_VOICE_SETTINGS.rate,
      pitch:
        typeof parsed.pitch === 'number' && Number.isFinite(parsed.pitch)
          ? Math.max(0.7, Math.min(1.4, parsed.pitch))
          : DEFAULT_VOICE_SETTINGS.pitch,
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      lang: typeof parsed.lang === 'string' && parsed.lang.trim() ? parsed.lang : 'en-US',
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(settings: VoiceCompanionSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function getVoiceCapabilities(): VoiceCapabilities {
  if (typeof window === 'undefined') {
    return { sttSupported: false, ttsSupported: false };
  }
  const win = window as unknown as Record<string, unknown>;
  const sttSupported = Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  const ttsSupported = typeof window.speechSynthesis !== 'undefined';
  return { sttSupported, ttsSupported };
}

/**
 * Sanitize rich markdown + atlas-patch blocks into clean, natural spoken prose for TTS.
 */
export function markdownToSpokenText(
  markdown: string,
  opts?: { maxChars?: number; patchCount?: number }
): string {
  const maxChars = opts?.maxChars ?? 620;
  let text = (markdown || '')
    // Remove fenced code blocks (atlas-patch, json, etc.)
    .replace(/```[\s\S]*?```/g, ' ')
    // Replace markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove heading hashes, blockquote markers, horizontal rules
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*_]{3,}\s*$/gm, ' ')
    // Turn bullets into clean pauses
    .replace(/^\s*[-*+]\s+/gm, ' ')
    // Strip bold/italic/code symbols
    .replace(/[*_`~]+/g, '')
    // Strip coordinate tuples like (41.67°N, 26.55°E) so speech stays conversational
    .replace(/\(\s*-?\d+(?:\.\d+)?°[NS],?\s*-?\d+(?:\.\d+)?°[EW]\s*\)/gi, '')
    // Collapse table pipes & excessive whitespace
    .replace(/\|+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const lastPeriod = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    text = lastPeriod > 140 ? cut.slice(0, lastPeriod + 1) : `${cut.trimEnd()}…`;
  }

  if (opts?.patchCount && opts.patchCount > 0) {
    const tail = ` I also drafted ${opts.patchCount} map or system change${opts.patchCount === 1 ? '' : 's'} ready for your approval.`;
    text = `${text}${tail}`.trim();
  }

  return text;
}

/**
 * Detect instant hands-free studio voice commands before routing to conversational AI.
 */
export function parseVoiceIntent(transcript: string): VoiceIntent | null {
  const clean = (transcript || '').trim().toLowerCase().replace(/[.!?]+$/, '');
  if (!clean) return null;

  if (/^(stop|quiet|mute|be quiet|stop speaking|silence)$/.test(clean)) {
    return { kind: 'action', action: 'stop_speaking', spokenConfirmation: '' };
  }
  if (/^(show all layers|turn on all layers|all layers on)$/.test(clean)) {
    return { kind: 'action', action: 'show_all_layers', spokenConfirmation: 'Showing all map layers.' };
  }
  if (/^(base layers|clean map|hide overlays|minimal layers)$/.test(clean)) {
    return { kind: 'action', action: 'base_layers', spokenConfirmation: 'Switched to base geography layers.' };
  }
  if (/^(next season|advance season|tick season|unfold season)$/.test(clean)) {
    return { kind: 'action', action: 'next_season', spokenConfirmation: 'Advancing to the next season.' };
  }
  if (/^(open chat|show chat|expand chat|open narrative studio)$/.test(clean)) {
    return { kind: 'action', action: 'open_chat', spokenConfirmation: 'Opening full Narrative Studio.' };
  }
  if (/^(close chat|hide chat|minimize chat)$/.test(clean)) {
    return { kind: 'action', action: 'close_chat', spokenConfirmation: 'Minimized chat. I am still listening here.' };
  }
  if (/^(dark mode|night mode|switch to dark mode)$/.test(clean)) {
    return { kind: 'action', action: 'dark_mode', spokenConfirmation: 'Dark mode enabled.' };
  }
  if (/^(light mode|day mode|switch to light mode)$/.test(clean)) {
    return { kind: 'action', action: 'light_mode', spokenConfirmation: 'Light mode enabled.' };
  }

  const navMatch = clean.match(/^(?:go to|switch to|open|show)\s+(?:the\s+)?(.+?)(?:\s+(?:tab|pane|studio|view))?$/);
  if (navMatch) {
    const target = navMatch[1].trim();
    const map: Array<[RegExp, WorkspaceTab, string]> = [
      [/^(?:map|situation map|atlas)$/, 'map', 'Switching to the Situation Map.'],
      [/^(?:earth|earth scout|satellite)$/, 'earth', 'Opening Earth Scout.'],
      [/^(?:transport|rail|logistics|corridors)$/, 'transport', 'Opening Transport Studio.'],
      [/^(?:industry|factories|production|economy)$/, 'industry', 'Opening Industry Studio.'],
      [/^(?:powers|tech|technology|progression|dilemmas)$/, 'powers', 'Opening Powers and Tech Studio.'],
      [/^(?:timeline|chronicle|history)$/, 'timeline', 'Opening the Chronicle Timeline.'],
      [/^(?:regions|oob|order of battle)$/, 'regions', 'Opening Regions and Order of Battle.'],
      [/^(?:library|lore|memory|vault)$/, 'library', 'Opening the World Library.'],
      [/^(?:settings|preferences)$/, 'settings', 'Opening Studio Settings.'],
    ];
    for (const [re, tab, spokenConfirmation] of map) {
      if (re.test(target)) {
        return { kind: 'switch_tab', tab, spokenConfirmation };
      }
    }
  }

  return null;
}
