/**
 * The editor's review of every story: read each one in the app, mark it, and
 * share the marks. This file has no phone-specific code, so the filtering and
 * the report are easy to test. Downloading and saving are in reviewStore.ts.
 */

export type ReviewStory = {
  id: string;
  title: string;
  text: string;
  category: string;
  tags: string[];
  language: string;
  sourceName: string;
  sourceUrl: string | null;
  point: { lng: number; lat: number };
  coordinateQuality: 'exact' | 'approximate' | null;
  confidence: number;
  storyType: string;
  isRoadStory: boolean;
};

export type Verdict = 'good' | 'fix' | 'remove';

export type ReviewMark = { verdict: Verdict | null; note: string; at: number };

/** The marks by story id. */
export type ReviewMarks = Record<string, ReviewMark>;

export type ReviewFilter = 'all' | 'todo' | 'good' | 'fix' | 'remove' | 'food';

export const VERDICT_LABEL: Record<Verdict, string> = {
  good: 'Good',
  fix: 'Needs a change',
  remove: 'Remove',
};

/** A mark with neither a verdict nor a note counts as not reviewed. */
export function isMarked(mark: ReviewMark | undefined): boolean {
  return Boolean(mark && (mark.verdict || mark.note.trim()));
}

/** Stories that match what the person typed and the chosen filter. */
export function filterStories(
  stories: readonly ReviewStory[],
  marks: ReviewMarks,
  query: string,
  filter: ReviewFilter,
): ReviewStory[] {
  const q = query.trim().toLowerCase();
  return stories.filter(story => {
    const mark = marks[story.id];
    if (filter === 'todo' && isMarked(mark)) return false;
    if ((filter === 'good' || filter === 'fix' || filter === 'remove') && mark?.verdict !== filter) return false;
    if (filter === 'food' && story.category !== 'food') return false;
    if (!q) return true;
    return (
      story.title.toLowerCase().includes(q) ||
      story.text.toLowerCase().includes(q) ||
      story.tags.some(tag => tag.toLowerCase().includes(q)) ||
      story.category.toLowerCase().includes(q)
    );
  });
}

/** How many stories have been marked, and how many are in each verdict. */
export function reviewCounts(stories: readonly ReviewStory[], marks: ReviewMarks) {
  const counts = { total: stories.length, marked: 0, good: 0, fix: 0, remove: 0 };
  for (const story of stories) {
    const mark = marks[story.id];
    if (!isMarked(mark)) continue;
    counts.marked++;
    if (mark?.verdict) counts[mark.verdict]++;
  }
  return counts;
}

/**
 * The text that is shared after a review: one line per marked story, with the
 * id first so it can be matched to the database. Tab separated.
 */
export function reviewReport(stories: readonly ReviewStory[], marks: ReviewMarks): string {
  const clean = (text: string) => text.replace(/[\t\r\n]+/g, ' ').trim();
  const lines = ['verdict\tid\tcategory\ttitle\tnote'];
  for (const story of stories) {
    const mark = marks[story.id];
    if (!isMarked(mark)) continue;
    lines.push(
      [
        mark!.verdict ?? 'note',
        story.id,
        story.category,
        clean(story.title),
        clean(mark!.note),
      ].join('\t'),
    );
  }
  return lines.join('\n');
}
