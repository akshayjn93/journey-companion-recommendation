import AsyncStorage from '@react-native-async-storage/async-storage';
import { ALL_INTERESTS, type Diet, type InterestKey } from './interests';
import type { StoryLanguage } from './types';

/**
 * The user's choices, saved on the phone. One small store that screens can
 * subscribe to, and that the background location task can read.
 */

// v2 is kept from the test builds, so their saved settings carry over.
const SETTINGS_KEY = 'journey-companion:settings:v2';

export const DEFAULT_API_BASE = 'https://journey-companion-recommendation.onrender.com';
const DEFAULT_JOURNEY_ID = 'a9aae4bc-9c19-4c95-b1d5-b0927c848125'; // Delhi to Chandigarh

/** How often stories are told. */
export type Talkativeness = 'quiet' | 'normal' | 'talkative';

/** Quiet time between stories in explore mode, for each setting. */
export const GAP_MINUTES: Record<Talkativeness, number> = { quiet: 8, normal: 5, talkative: 3 };

export type Settings = {
  apiBase: string;
  journeyId: string;
  storyLanguage: StoryLanguage;
  talkativeness: Talkativeness;
  /** The kinds of story the listener likes. All six by default. */
  interests: InterestKey[];
  /** Vegetarian only, or everything. Food stories are filtered by this. */
  diet: Diet;
  /** A soft chime before each story. */
  chime: boolean;
  /** Turn other apps' music down while a story is spoken. */
  lowerMusic: boolean;
  /** Save recorded voices on mobile data too. Off by default: they are saved on Wi-Fi. */
  audioOnMobileData: boolean;
  /** True once the first-run screens have been finished. */
  onboarded: boolean;
  /** True once the hidden developer menu has been unlocked. */
  developer: boolean;
};

const settings: Settings = {
  apiBase: DEFAULT_API_BASE,
  journeyId: DEFAULT_JOURNEY_ID,
  storyLanguage: 'en',
  talkativeness: 'normal',
  interests: [...ALL_INTERESTS],
  diet: 'all',
  chime: true,
  lowerMusic: true,
  audioOnMobileData: false,
  onboarded: false,
  developer: false,
};

type Listener = (next: Settings) => void;
const listeners = new Set<Listener>();
let loading: Promise<Settings> | null = null;

/** Safe to call many times. The background task calls it after a relaunch. */
export function loadSettings(): Promise<Settings> {
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(SETTINGS_KEY);
        const saved = raw ? JSON.parse(raw) : null;
        if (saved && typeof saved === 'object') {
          if (typeof saved.apiBase === 'string' && saved.apiBase) settings.apiBase = saved.apiBase;
          if (typeof saved.journeyId === 'string' && saved.journeyId) settings.journeyId = saved.journeyId;
          if (saved.storyLanguage === 'hi') settings.storyLanguage = 'hi';
          if (saved.talkativeness === 'quiet' || saved.talkativeness === 'talkative') {
            settings.talkativeness = saved.talkativeness;
          }
          if (Array.isArray(saved.interests)) {
            settings.interests = ALL_INTERESTS.filter(key => saved.interests.includes(key));
          }
          if (saved.diet === 'veg') settings.diet = 'veg';
          if (saved.chime === false) settings.chime = false;
          if (saved.lowerMusic === false) settings.lowerMusic = false;
          if (saved.audioOnMobileData === true) settings.audioOnMobileData = true;
          settings.onboarded = Boolean(saved.onboarded);
          settings.developer = Boolean(saved.developer);
        }
      } catch {
        // Unreadable settings: carry on with the defaults.
      }
      return { ...settings };
    })();
  }
  return loading;
}

export function getSettings(): Settings {
  return settings;
}

export function subscribeSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateSettings(partial: Partial<Settings>) {
  Object.assign(settings, partial);
  const snapshot = { ...settings };
  listeners.forEach(listener => listener(snapshot));
  AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(snapshot)).catch(() => {
    // The choice still applies until the app closes.
  });
}
