import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Platform, Share } from 'react-native';
import appConfig from './app.json';
import { fetchJourneySimulation } from './src/api';
import {
  clearLastRun,
  installGlobalErrorHandler,
  markStep,
  readLastRun,
  recordError,
  type LastRun,
} from './src/diagnostics';
import { fetchNearbyForPreview, prepareExplore, setDestination } from './src/explore';
import { findPlace } from './src/places';
import './src/locationTask';
import { isTrackingActive, startDriving, stopDriving } from './src/locationTask';
import { speakStory, stopSpeaking } from './src/narration';
import {
  getLastPosition,
  playStoryNow,
  replayCurrentStory,
  setPaused,
  skipCurrentStory,
} from './src/playback';
import { clearPlayLog, readPlayLog, type PlayLogEntry } from './src/playLog';
import { PreviewScreen } from './src/PreviewScreen';
import { getRatings, loadRatings, rateStory, subscribeRatings, type Rating } from './src/ratings';
import { Around } from './src/screens/Around';
import { Developer } from './src/screens/Developer';
import { Review } from './src/screens/Review';
import { reviewReport, type ReviewMarks, type ReviewStory, type Verdict } from './src/review';
import { fetchAllStories, readMarks, saveMarks } from './src/reviewStore';
import { Driving } from './src/screens/Driving';
import { Home } from './src/screens/Home';
import { Onboarding } from './src/screens/Onboarding';
import { SettingsScreen } from './src/screens/Settings';
import { Summary } from './src/screens/Summary';
import {
  getSettings,
  loadSettings,
  subscribeSettings,
  updateSettings,
  type Settings,
} from './src/settings';
import {
  forgetExplorePlayed,
  getState,
  hydrate,
  readExplorePlayed,
  resetJourneyState,
  setState,
  subscribe,
  type DrivingState,
} from './src/store';
import { buildTripSummary, type TripSummary } from './src/trip';
import type { Story, StoryLanguage, TriggerPoint } from './src/types';
import { fitsDiet, type InterestKey } from './src/interests';
import { countAudio, downloadAudioFor } from './src/storyAudio';
import { Screen } from './src/ui';
import { hasVoiceFor, loadVoiceSettings } from './src/voice';

installGlobalErrorHandler();

// Changes sent through Expo Update keep the same version and build number, so
// this counter is the only way to see on the phone that an update arrived.
const UPDATE_NUMBER = 20;

const BUILD_NUMBER =
  Platform.OS === 'ios' ? appConfig.expo.ios.buildNumber : appConfig.expo.android.versionCode;
const VERSION = `${appConfig.expo.version} (build ${BUILD_NUMBER}, update ${UPDATE_NUMBER})`;

type Page = 'home' | 'settings' | 'developer' | 'review';

const NO_HINDI_VOICE =
  'This phone has no Hindi voice yet. Open Settings in Safarnama to see how to add one, or switch to English.';

/** Turns a technical error into something a driver can act on. */
function friendly(err: any, fallback: string): string {
  if (err?.name === 'AbortError') {
    return 'The stories took too long to arrive. Check your internet and try again.';
  }
  const message = String(err?.message ?? '');
  if (/network request failed|failed to fetch/i.test(message)) {
    return 'No internet right now. Connect and try again.';
  }
  return message || fallback;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>({ ...getSettings() });
  const [drivingState, setDrivingState] = useState<DrivingState>(getState());
  const [ratings, setRatings] = useState<Record<string, Rating>>(getRatings());
  const [page, setPage] = useState<Page>('home');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Where the listener says they are heading. Optional, and for one drive only.
  const [destinationId, setDestinationId] = useState<string | null>(null);
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [preview, setPreview] = useState<{ title: string; stories: Story[] } | null>(null);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [playLog, setPlayLog] = useState<PlayLogEntry[]>([]);
  const [playedCount, setPlayedCount] = useState(0);
  const versionTaps = useRef<number[]>([]);
  // "Stories around you". During a drive it uses the stories already saved;
  // from the home screen it downloads the ones near the phone.
  const [aroundOpen, setAroundOpen] = useState(false);
  const [reviewStories, setReviewStories] = useState<ReviewStory[]>([]);
  const [reviewMarks, setReviewMarks] = useState<ReviewMarks>({});
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewLanguage, setReviewLanguage] = useState<StoryLanguage>('en');
  const [around, setAround] = useState<{ stories: Story[]; position: TriggerPoint } | null>(null);
  const [aroundPlayingId, setAroundPlayingId] = useState<string | null>(null);
  const [heardIds, setHeardIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const stopSettings = subscribeSettings(setSettings);
    const stopDrivingState = subscribe(setDrivingState);
    const stopRatings = subscribeRatings(setRatings);

    (async () => {
      setSettings(await loadSettings());
      await loadRatings();
      setRatings(getRatings());
      // If the app was closed mid-drive and tracking is still running, go
      // straight back to the driving screen. We never restart tracking without
      // a tap, so a crash can not turn into a crash loop.
      await hydrate();
      const active = await isTrackingActive();
      if (getState().isDriving !== active) setState({ isDriving: active });
      if (!active) setLastRun(await readLastRun());
      setPlayedCount((await readExplorePlayed()).length);
      setReady(true);
      // Stories saved from the last drive get their recorded voices when on Wi-Fi.
      downloadAudioFor(getState().stories).catch(() => {});
    })();

    return () => {
      stopSettings();
      stopDrivingState();
      stopRatings();
    };
  }, []);

  // The phone's Back button steps back through our screens before leaving the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (getState().isDriving) {
        if (!aroundOpen) return false;
        setAroundOpen(false);
        return true;
      }
      if (around) {
        closeAround();
        return true;
      }
      if (preview) {
        setPreview(null);
        return true;
      }
      if (trip) {
        setTrip(null);
        return true;
      }
      if (page === 'review') {
        setPage('developer');
        return true;
      }
      if (page === 'developer') {
        setPage('settings');
        return true;
      }
      if (page === 'settings') {
        setPage('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [page, preview, trip, around, aroundOpen]);

  /** Checks the phone can speak the chosen language before a drive starts. */
  const voiceProblem = async (): Promise<string | null> => {
    await loadVoiceSettings();
    return settings.storyLanguage === 'hi' && !hasVoiceFor('hi') ? NO_HINDI_VOICE : null;
  };

  const handleStart = async () => {
    setLoading(true);
    setError(null);
    try {
      const problem = await voiceProblem();
      if (problem) {
        setError(problem);
        return;
      }
      setDestination(findPlace(destinationId));
      const prepared = await prepareExplore(settings.apiBase, settings.storyLanguage);
      if (!prepared.ok) {
        setError(prepared.message);
        return;
      }
      const outcome = await startDriving();
      if (!outcome.ok) setError(outcome.message);
    } catch (err: any) {
      await recordError('Start drive', err);
      setError(friendly(err, 'Could not get the stories. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Starts a drive with the stories already on the phone, for when there is no internet.
  const handleUseSaved = async () => {
    setLoading(true);
    setError(null);
    try {
      setDestination(findPlace(destinationId));
      const outcome = await startDriving();
      if (!outcome.ok) setError(outcome.message);
    } catch (err: any) {
      await recordError('Drive with saved stories', err);
      setError(friendly(err, 'Could not start the drive.'));
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    setAroundOpen(false);
    setDestination(null);
    setDestinationId(null);
    const state = getState();
    let summary: TripSummary = { minutes: 0, stories: [] };
    try {
      summary = await buildTripSummary(state.driveStartedAt, state.stories);
    } catch (err) {
      await recordError('Trip summary', err);
    }
    await stopDriving();
    await clearLastRun();
    setLastRun(null);
    setPlayedCount((await readExplorePlayed()).length);
    setError(null);
    setPage('home');
    setTrip(summary);
  };

  // ---- "Stories around you" ----------------------------------------------

  const closeAround = () => {
    stopSpeaking('stopped');
    setAroundPlayingId(null);
    setAround(null);
  };

  // From the home screen: find the phone and get the stories near it.
  const handleAround = async () => {
    setLoading(true);
    setError(null);
    try {
      const problem = await voiceProblem();
      if (problem) {
        setError(problem);
        return;
      }
      const result = await fetchNearbyForPreview(settings.apiBase, settings.storyLanguage);
      if (!result.stories.length) {
        setError('No stories within 100 km of you yet.');
        return;
      }
      setHeardIds(new Set(await readExplorePlayed()));
      setAround({ stories: result.stories, position: result.center });
    } catch (err: any) {
      await recordError('Stories around you', err);
      setError(friendly(err, 'Could not get the stories near you. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Outside a drive, a picked story is simply spoken. It is not marked as heard.
  const playAround = (story: Story) => {
    setAroundPlayingId(story.id);
    speakStory(
      story.summary,
      () => setAroundPlayingId(current => (current === story.id ? null : current)),
      story.language ?? 'en',
      { audio: story },
    );
  };

  // Five quick taps on the version number unlock the developer menu.
  const handleVersionTap = () => {
    const now = Date.now();
    versionTaps.current = [...versionTaps.current.filter(at => now - at < 3000), now];
    if (versionTaps.current.length >= 5 && !settings.developer) {
      versionTaps.current = [];
      updateSettings({ developer: true });
      Alert.alert('Developer menu unlocked', 'You will find it at the bottom of Settings.');
    }
  };

  const toggleInterest = (key: InterestKey) => {
    const current = getSettings().interests;
    updateSettings({
      interests: current.includes(key) ? current.filter(item => item !== key) : [...current, key],
    });
  };

  const handleForgetPlayed = async () => {
    await forgetExplorePlayed();
    setPlayedCount(0);
  };

  /** Settings: "Download voices now". Works on any network, because the listener asked for it. */
  const handleDownloadAudio = async (): Promise<string> => {
    const near = await fetchNearbyForPreview(settings.apiBase, settings.storyLanguage);
    const total = countAudio(near.stories).total;
    if (!total) return 'No recorded voices are available near you yet.';
    const result = await downloadAudioFor(near.stories, { force: true });
    return result.saved >= result.total
      ? `All ${result.total} voices around you are saved.`
      : `Saved ${result.saved} of ${result.total}. Try again to save the rest.`;
  };

  // ---- Developer menu actions -------------------------------------------

  const handleStartPlanned = async () => {
    setLoading(true);
    setError(null);
    try {
      await markStep('Downloading the journey');
      const result = await fetchJourneySimulation(
        settings.apiBase,
        settings.journeyId,
        settings.storyLanguage,
      );
      await markStep(`Journey downloaded, ${result.stories.length} stories`);
      if (!result.stories.length) {
        setError('This journey returned no stories. Check the journey ID and backend address.');
        return;
      }
      resetJourneyState(result.journeyId, result.stories);
      const outcome = await startDriving();
      if (!outcome.ok) setError(outcome.message);
    } catch (err: any) {
      await recordError('Start planned journey', err);
      setError(friendly(err, 'Failed to load the journey.'));
    } finally {
      setLoading(false);
    }
  };

  const handlePreview = async (source: 'journey' | 'nearby') => {
    setLoading(true);
    setError(null);
    try {
      const languageName = settings.storyLanguage === 'hi' ? 'Hindi' : 'English';
      if (source === 'journey') {
        const result = await fetchJourneySimulation(
          settings.apiBase,
          settings.journeyId,
          settings.storyLanguage,
        );
        if (!result.stories.length) {
          setError('This journey returned no stories. Check the journey ID and backend address.');
          return;
        }
        setPreview({
          title: `Planned journey, in the order they would play (${languageName})`,
          stories: result.stories,
        });
      } else {
        const result = await fetchNearbyForPreview(settings.apiBase, settings.storyLanguage);
        if (!result.stories.length) {
          setError('No stories within 100 km of you yet.');
          return;
        }
        setPreview({
          title: `Stories within 100 km of you, nearest first (${languageName})`,
          stories: result.stories,
        });
      }
    } catch (err: any) {
      await recordError('Preview stories', err);
      setError(friendly(err, 'Failed to load stories.'));
    } finally {
      setLoading(false);
    }
  };

  const handleShareLog = async () => {
    const entries = await readPlayLog();
    setPlayLog(entries);
    try {
      await Share.share({ title: 'Safarnama play log', message: JSON.stringify(entries) });
    } catch (err) {
      await recordError('Share play log', err);
    }
  };

  const handleClearLog = () => {
    Alert.alert('Clear play log?', 'This removes the saved drive log from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await clearPlayLog();
          setPlayLog([]);
        },
      },
    ]);
  };

  // ---- Review of every story (developer menu) ---------------------------
  const loadReview = async (language: StoryLanguage) => {
    setReviewLanguage(language);
    setReviewLoading(true);
    setReviewError(null);
    try {
      setReviewStories(await fetchAllStories(settings.apiBase, language));
    } catch (err: any) {
      await recordError('Review stories', err);
      setReviewError(friendly(err, 'Could not get the stories. Please try again.'));
    } finally {
      setReviewLoading(false);
    }
  };

  const openReview = async () => {
    setReviewMarks(await readMarks());
    setPage('review');
    await loadReview(settings.storyLanguage);
  };

  const markStory = (id: string, change: { verdict?: Verdict | null; note?: string }) => {
    setReviewMarks(current => {
      const before = current[id] ?? { verdict: null, note: '', at: 0 };
      const next = {
        ...current,
        [id]: {
          verdict: change.verdict !== undefined ? change.verdict : before.verdict,
          note: change.note !== undefined ? change.note : before.note,
          at: Date.now(),
        },
      };
      saveMarks(next);
      return next;
    });
  };

  const shareReview = async () => {
    try {
      await Share.share({ title: 'Safarnama story review', message: reviewReport(reviewStories, reviewMarks) });
    } catch (err) {
      await recordError('Share review', err);
    }
  };

  const openDeveloper = async () => {
    setError(null);
    setPlayLog(await readPlayLog());
    setLastRun(await readLastRun());
    setPage('developer');
  };

  // ---- Which screen to show ---------------------------------------------

  if (!ready) return <Screen>{null}</Screen>;

  if (drivingState.isDriving && aroundOpen) {
    const here = getLastPosition();
    return (
      <Around
        stories={drivingState.stories.filter(item => fitsDiet(item, settings.diet))}
        position={here ? { lng: here.lng, lat: here.lat } : null}
        heardIds={drivingState.triggeredIds}
        playingId={drivingState.isSpeaking ? drivingState.currentStoryId : null}
        onPlay={playStoryNow}
        onStop={skipCurrentStory}
        onBack={() => setAroundOpen(false)}
      />
    );
  }

  if (drivingState.isDriving) {
    const story = drivingState.stories.find(item => item.id === drivingState.currentStoryId);
    return (
      <Driving
        state={drivingState}
        story={story}
        rating={story ? ratings[story.id] : undefined}
        onRate={rating => story && rateStory(story, rating)}
        onSkip={skipCurrentStory}
        onReplay={replayCurrentStory}
        onPause={setPaused}
        onAround={() => setAroundOpen(true)}
        onStop={handleStop}
      />
    );
  }

  if (trip) return <Summary trip={trip} onDone={() => setTrip(null)} />;

  if (around) {
    return (
      <Around
        stories={around.stories.filter(item => fitsDiet(item, settings.diet))}
        position={around.position}
        heardIds={heardIds}
        playingId={aroundPlayingId}
        onPlay={playAround}
        onStop={() => {
          stopSpeaking('stopped');
          setAroundPlayingId(null);
        }}
        onBack={closeAround}
      />
    );
  }

  if (preview) {
    return (
      <PreviewScreen
        title={preview.title}
        stories={preview.stories}
        onClose={() => setPreview(null)}
      />
    );
  }

  if (!settings.onboarded) {
    return (
      <Onboarding
        language={settings.storyLanguage}
        onLanguage={storyLanguage => updateSettings({ storyLanguage })}
        interests={settings.interests}
        onToggleInterest={toggleInterest}
        diet={settings.diet}
        onDiet={diet => updateSettings({ diet })}
        onDone={() => updateSettings({ onboarded: true })}
      />
    );
  }

  if (page === 'settings') {
    return (
      <SettingsScreen
        settings={settings}
        onLanguage={storyLanguage => updateSettings({ storyLanguage })}
        onTalkativeness={talkativeness => updateSettings({ talkativeness })}
        onToggleInterest={toggleInterest}
        onDiet={diet => updateSettings({ diet })}
        onChime={chime => updateSettings({ chime })}
        onLowerMusic={lowerMusic => updateSettings({ lowerMusic })}
        onAudioOnMobileData={audioOnMobileData => updateSettings({ audioOnMobileData })}
        onDownloadAudio={handleDownloadAudio}
        playedCount={playedCount}
        onForgetPlayed={handleForgetPlayed}
        onDeveloper={openDeveloper}
        onBack={() => setPage('home')}
        version={VERSION}
      />
    );
  }

  if (page === 'review') {
    return (
      <Review
        stories={reviewStories}
        marks={reviewMarks}
        language={reviewLanguage}
        loading={reviewLoading}
        error={reviewError}
        onLanguage={loadReview}
        onMark={markStory}
        onShare={shareReview}
        onBack={() => setPage('developer')}
      />
    );
  }

  if (page === 'developer') {
    return (
      <Developer
        settings={settings}
        onChange={updateSettings}
        loading={loading}
        error={error}
        onStartPlanned={handleStartPlanned}
        onPreviewJourney={() => handlePreview('journey')}
        onPreviewNearby={() => handlePreview('nearby')}
        onReview={openReview}
        playLog={playLog}
        onShareLog={handleShareLog}
        onClearLog={handleClearLog}
        lastRun={lastRun}
        onHide={() => {
          updateSettings({ developer: false });
          setPage('home');
        }}
        onBack={() => {
          setError(null);
          setPage('settings');
        }}
      />
    );
  }

  return (
    <Home
      language={settings.storyLanguage}
      onLanguage={storyLanguage => {
        setError(null);
        updateSettings({ storyLanguage });
      }}
      loading={loading}
      error={error}
      savedStories={drivingState.stories.length}
      destinationId={destinationId}
      onDestination={setDestinationId}
      onStart={handleStart}
      onUseSaved={handleUseSaved}
      onAround={handleAround}
      onSettings={() => {
        setError(null);
        setPage('settings');
      }}
      version={VERSION}
      onVersionTap={handleVersionTap}
    />
  );
}
