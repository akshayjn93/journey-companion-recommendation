import { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { AppButton, Card, Chips, Choice, Gap, Label, Screen } from '../ui';
import { findPlace, PLACES, searchPlaces } from '../places';
import { colors, radius, space, type } from '../theme';
import type { StoryLanguage } from '../types';

/** The first screen people see: one big button to start a drive. */
export function Home({
  language,
  onLanguage,
  loading,
  error,
  savedStories,
  destinationId,
  onDestination,
  onStart,
  onUseSaved,
  onAround,
  onSettings,
  version,
  onVersionTap,
}: {
  language: StoryLanguage;
  onLanguage: (language: StoryLanguage) => void;
  loading: boolean;
  error: string | null;
  /** Stories already saved on the phone from the last drive. */
  savedStories: number;
  /** The place the listener is heading to, or null for none. */
  destinationId: string | null;
  onDestination: (id: string | null) => void;
  onStart: () => void;
  onUseSaved: () => void;
  onAround: () => void;
  onSettings: () => void;
  version: string;
  onVersionTap: () => void;
}) {
  const [search, setSearch] = useState('');
  const query = search.trim();
  const results = useMemo(() => searchPlaces(query), [query]);
  const chosen = findPlace(destinationId);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={type.hero}>Safarnama</Text>
        <AppButton label="Settings" kind="ghost" onPress={onSettings} />
      </View>
      <Gap size={space.sm} />
      <Text style={[type.body, { color: colors.textMuted }]}>
        Stories about the places you pass, told as you drive.
      </Text>

      <Gap size={space.xxl} />
      <Choice
        value={language}
        onChange={onLanguage}
        options={[
          { value: 'en', label: 'English' },
          { value: 'hi', label: 'हिंदी' },
        ]}
      />

      <Gap size={space.xl} />
      <Label>Heading somewhere? (optional)</Label>
      <Gap size={space.sm} />
      {chosen ? (
        <View>
          <Chips
            options={[{ key: chosen.id, label: chosen.name }]}
            values={[chosen.id]}
            onToggle={() => onDestination(null)}
          />
          <Gap size={space.sm} />
        </View>
      ) : null}
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder={chosen ? 'Search another place' : 'Search a place, like Shimla'}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        accessibilityLabel="Search for the place you are heading to"
        style={{
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: radius.md,
          color: colors.text,
          fontSize: 16,
          paddingHorizontal: space.md,
          paddingVertical: space.md,
        }}
      />
      <Gap size={space.sm} />
      {query ? (
        results.length ? (
          <Chips
            options={results.map(place => ({ key: place.id, label: place.name }))}
            values={chosen ? [chosen.id] : []}
            onToggle={id => {
              onDestination(id === destinationId ? null : id);
              setSearch('');
            }}
          />
        ) : (
          <Text style={type.small}>No place called "{search.trim()}" yet. We add places over time.</Text>
        )
      ) : null}
      <Gap size={space.sm} />
      <Text style={type.small}>
        Type the place you are going to and pick it. Its best stories play as you get close. Skip
        it to hear stories about whatever you pass. {PLACES.length} places so far.
      </Text>

      <Gap size={space.xl} />
      <View style={{ borderTopWidth: 1, borderTopColor: colors.accent, opacity: 0.6, marginBottom: space.lg }} />
      <AppButton label={loading ? 'Getting stories…' : 'Start drive'} big loading={loading} onPress={onStart} />
      <Gap size={space.md} />
      <Text style={type.small}>
        Tap Start while you have internet. Safarnama saves the stories for the road ahead, so they
        keep playing where there is no signal.
      </Text>

      <Gap size={space.xl} />
      <AppButton label="Stories around you" kind="secondary" disabled={loading} onPress={onAround} />
      <Gap size={space.sm} />
      <Text style={type.small}>Not driving? See what is near you and pick a story to hear.</Text>

      {error ? (
        <View>
          <Gap />
          <Card>
            <Text style={[type.body, { color: colors.danger }]}>{error}</Text>
            {savedStories ? (
              <View>
                <Gap size={space.md} />
                <AppButton
                  label={`Drive with ${savedStories} saved stories`}
                  kind="secondary"
                  onPress={onUseSaved}
                />
              </View>
            ) : null}
          </Card>
        </View>
      ) : null}

      <View style={{ flex: 1, minHeight: space.xxl }} />
      <Pressable onPress={onVersionTap} accessibilityLabel={`Version ${version}`}>
        <Text style={[type.small, { textAlign: 'center' }]}>Version {version}</Text>
      </Pressable>
    </Screen>
  );
}
