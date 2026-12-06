import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReviewMarks, ReviewStory } from './review';
import type { StoryLanguage } from './types';

const MARKS_KEY = 'journey-companion:review-marks';

/** Downloads every active story, in one language. */
export async function fetchAllStories(apiBase: string, language: StoryLanguage): Promise<ReviewStory[]> {
  const base = apiBase.trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(`${base}/v1/content/all?lang=${language}`, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(
        response.status === 404
          ? 'The server does not have the story list yet. Merge the latest server code and try again.'
          : `Story list request failed: ${response.status}`,
      );
    }
    const data = await response.json();
    const items: any[] = Array.isArray(data.stories) ? data.stories : [];
    return items
      .filter(item => item && typeof item.id === 'string' && typeof item.title === 'string')
      .map(item => ({
        id: item.id,
        title: item.title,
        text: typeof item.text === 'string' ? item.text : '',
        category: item.category ?? '',
        tags: Array.isArray(item.tags) ? item.tags : [],
        language: item.language ?? 'en',
        sourceName: item.sourceName ?? '',
        sourceUrl: item.sourceUrl ?? null,
        point: { lng: Number(item.point?.lng), lat: Number(item.point?.lat) },
        coordinateQuality:
          item.coordinateQuality === 'exact' || item.coordinateQuality === 'approximate'
            ? item.coordinateQuality
            : null,
        confidence: Number(item.confidence ?? 0),
        storyType: item.storyType ?? '',
        isRoadStory: Boolean(item.isRoadStory),
      }));
  } finally {
    clearTimeout(timer);
  }
}

export async function readMarks(): Promise<ReviewMarks> {
  try {
    const raw = await AsyncStorage.getItem(MARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveMarks(marks: ReviewMarks): Promise<void> {
  try {
    await AsyncStorage.setItem(MARKS_KEY, JSON.stringify(marks));
  } catch {
    // The review must never break the app.
  }
}

