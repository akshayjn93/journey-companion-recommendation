import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppButton, Card, Choice, Chips, Gap, Screen } from '../ui';
import { pinUrl } from '../directions';
import { colors, radius, space, type } from '../theme';
import {
  filterStories,
  isMarked,
  reviewCounts,
  VERDICT_LABEL,
  type ReviewFilter,
  type ReviewMarks,
  type ReviewStory,
  type Verdict,
} from '../review';
import type { StoryLanguage } from '../types';

/**
 * The editor's review of every story. The list is searchable. Tap a story to
 * read it in full, mark it Good, Needs a change or Remove, and add a note.
 * Marks are saved on the phone and can be shared.
 */

const FILTERS: { key: ReviewFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'todo', label: 'Not reviewed' },
  { key: 'food', label: 'Food' },
  { key: 'good', label: 'Good' },
  { key: 'fix', label: 'Needs a change' },
  { key: 'remove', label: 'Remove' },
];

const SHOWN_AT_A_TIME = 60;

export function Review({
  stories,
  marks,
  language,
  loading,
  error,
  onLanguage,
  onMark,
  onShare,
  onBack,
}: {
  stories: ReviewStory[];
  marks: ReviewMarks;
  language: StoryLanguage;
  loading: boolean;
  error: string | null;
  onLanguage: (language: StoryLanguage) => void;
  onMark: (id: string, change: { verdict?: Verdict | null; note?: string }) => void;
  onShare: () => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [shown, setShown] = useState(SHOWN_AT_A_TIME);

  const matches = useMemo(() => filterStories(stories, marks, query, filter), [stories, marks, query, filter]);
  const counts = useMemo(() => reviewCounts(stories, marks), [stories, marks]);

  useEffect(() => setShown(SHOWN_AT_A_TIME), [query, filter]);

  const openIndex = openId ? matches.findIndex(story => story.id === openId) : -1;
  const open = openId ? (stories.find(story => story.id === openId) ?? null) : null;

  if (open) {
    const mark = marks[open.id];
    const next = openIndex >= 0 ? matches[openIndex + 1] : undefined;
    const previous = openIndex > 0 ? matches[openIndex - 1] : undefined;
    return (
      <Screen>
        <AppButton label="‹ Back to the list" kind="ghost" onPress={() => setOpenId(null)} />
        <Text style={styles.chip}>
          {open.category} · {open.storyType.replace('_', ' ')} · confidence {open.confidence}
        </Text>
        <Gap size={space.sm} />
        <Text style={type.title} selectable>
          {open.title}
        </Text>
        <Gap size={space.md} />
        <Text style={type.story} selectable>
          {open.text}
        </Text>
        {open.language !== language ? (
          <View>
            <Gap size={space.sm} />
            <Text style={[type.small, { color: colors.danger }]}>
              No {language === 'hi' ? 'Hindi' : 'English'} text for this story, so this is{' '}
              {open.language === 'hi' ? 'Hindi' : 'English'}.
            </Text>
          </View>
        ) : null}

        <Gap />
        <Card>
          <Text style={type.small} selectable>
            Tags: {open.tags.join(', ') || 'none'}
          </Text>
          <Text style={type.small} selectable>
            Pin: {open.point.lat.toFixed(4)}, {open.point.lng.toFixed(4)} ·{' '}
            {open.coordinateQuality ?? 'quality not known'}
            {open.isRoadStory ? ' · road story' : ''}
          </Text>
          <Text style={type.small} selectable>
            Source: {open.sourceName}
          </Text>
          <Text style={type.small} selectable>
            Id: {open.id}
          </Text>
          {pinUrl(open) ? (
            <View>
              <Gap size={space.sm} />
              <AppButton
                label="Show the pin on the map"
                kind="secondary"
                onPress={() => {
                  Linking.openURL(pinUrl(open)!).catch(() => {});
                }}
              />
            </View>
          ) : null}
          {open.sourceUrl ? (
            <View>
              <Gap size={space.sm} />
              <AppButton
                label="Open the source"
                kind="secondary"
                onPress={() => {
                  Linking.openURL(open.sourceUrl!).catch(() => {});
                }}
              />
            </View>
          ) : null}
        </Card>

        <Gap />
        <Text style={type.heading}>Your verdict</Text>
        <Gap size={space.sm} />
        <Choice
          value={(mark?.verdict ?? 'none') as Verdict | 'none'}
          onChange={value => onMark(open.id, { verdict: value === 'none' ? null : value })}
          options={[
            { value: 'good', label: VERDICT_LABEL.good },
            { value: 'fix', label: 'Change' },
            { value: 'remove', label: VERDICT_LABEL.remove },
            { value: 'none', label: 'Clear' },
          ]}
        />
        <Gap size={space.md} />
        <TextInput
          value={mark?.note ?? ''}
          onChangeText={note => onMark(open.id, { note })}
          placeholder="Note: what is wrong, or what to change"
          placeholderTextColor={colors.textMuted}
          multiline
          style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
          accessibilityLabel="Note about this story"
        />

        <Gap />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <AppButton
              label="‹ Previous"
              kind="secondary"
              disabled={!previous}
              onPress={() => previous && setOpenId(previous.id)}
            />
          </View>
          <View style={{ flex: 1 }}>
            <AppButton label="Next ›" disabled={!next} onPress={() => next && setOpenId(next.id)} />
          </View>
        </View>
        <Gap size={space.sm} />
        <Text style={[type.small, { textAlign: 'center' }]}>
          {openIndex >= 0 ? `${openIndex + 1} of ${matches.length} in this list` : 'Not in the current list'}
        </Text>
      </Screen>
    );
  }

  return (
    <Screen>
      <AppButton label="‹ Back" kind="ghost" onPress={onBack} />
      <Text style={type.title}>Review stories</Text>
      <Gap size={space.sm} />
      <Text style={type.small}>
        {counts.total} stories. Reviewed {counts.marked}: {counts.good} good, {counts.fix} need a change,{' '}
        {counts.remove} to remove.
      </Text>

      <Gap />
      <Choice
        value={language}
        onChange={onLanguage}
        options={[
          { value: 'en', label: 'English' },
          { value: 'hi', label: 'हिंदी' },
        ]}
      />
      <Gap size={space.md} />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search a title, a word in the story, or a tag"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        style={styles.input}
        accessibilityLabel="Search stories"
      />
      <Gap size={space.sm} />
      <Chips
        options={FILTERS}
        values={[filter]}
        onToggle={key => setFilter(key)}
      />
      <Gap size={space.sm} />
      <AppButton label="Share my review" kind="secondary" onPress={onShare} disabled={!counts.marked} />

      {loading ? (
        <View>
          <Gap />
          <Text style={type.body}>Getting the stories…</Text>
        </View>
      ) : null}
      {error ? (
        <View>
          <Gap />
          <Text style={[type.body, { color: colors.danger }]}>{error}</Text>
        </View>
      ) : null}

      <Gap />
      <Text style={type.small}>
        {matches.length} {matches.length === 1 ? 'story' : 'stories'} in this list.
      </Text>
      {matches.slice(0, shown).map(story => {
        const mark = marks[story.id];
        return (
          <Pressable
            key={story.id}
            accessibilityRole="button"
            accessibilityLabel={story.title}
            onPress={() => setOpenId(story.id)}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{story.title}</Text>
              <Text style={type.small}>
                {story.category}
                {story.isRoadStory ? ' · road' : ''}
                {mark?.note.trim() ? ' · has a note' : ''}
              </Text>
            </View>
            <Text
              style={[
                styles.badge,
                mark?.verdict === 'good' && { color: colors.good },
                mark?.verdict === 'remove' && { color: colors.danger },
              ]}
            >
              {mark?.verdict ? VERDICT_LABEL[mark.verdict] : isMarked(mark) ? 'Note' : ''}
            </Text>
          </Pressable>
        );
      })}
      {matches.length > shown ? (
        <View>
          <Gap size={space.md} />
          <AppButton
            label={`Show ${Math.min(SHOWN_AT_A_TIME, matches.length - shown)} more`}
            kind="secondary"
            onPress={() => setShown(count => count + SHOWN_AT_A_TIME)}
          />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chip: { fontSize: 12, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    marginTop: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  badge: { fontSize: 13, fontWeight: '700', color: colors.accent },
});
