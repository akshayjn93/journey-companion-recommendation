# Plan: recorded audio for every story

Status: PLAN ONLY. Nothing is built. Written 2026-12-22.

## Why
- Phone voices skip words and say Hindi badly, and they differ from phone to phone.
- Listener test (2026-12-22): the Microsoft neural voices (en-IN-Neerja, hi-IN-Swara) sound better than the iPhone voice.
- Recorded audio sounds the same on every phone, starts at once (no slow start), and works offline once downloaded.

## How it will work
1. **Make audio once, on the server side.** A script reads every story, sends the text to Microsoft's official Azure speech service, and saves one mp3 per story and language.
2. **Store the files** in a public storage bucket. Each story gets: audio link, voice name, and a hash of the text it was made from.
3. **Tell the app.** The story download (`/v1/content/nearby`) adds an `audioUrl` field. Old app versions ignore it and keep using the phone voice.
4. **App downloads and plays.** After the story text arrives, the app downloads the audio files for the area (nearest first). It plays the file with the chime and the music lowering we already built. If a file is missing, it falls back to the phone voice.
5. **Stay in step.** If a story's text changes, the hash no longer matches, and the script makes new audio for that story only.

## Work, in order
**Phase 1: Audio script and storage (backend, no app change)**
- Add columns to `content_translations`: `audio_url`, `audio_voice`, `audio_text_hash`, `audio_seconds`. This is a database migration.
- New script `backend/scripts/make-audio.ts`: dry run first, only makes missing or out-of-date audio, no key written to any file.
- Make audio for all live stories (about 550 stories x 2 languages).
- Check a sample of 20 by ear, especially place names. Fix with a small pronunciation list (SSML) if needed.

**Phase 2: API**
- Add `audioUrl` to the nearby-stories response. Needs a merge to `main` so Render deploys it.

**Phase 3: App**
- Download manager: queue by distance, save files on the phone, delete the oldest when a size limit is reached, retry on failure.
- Player using `expo-audio`: play, pause, skip, replay, end event. Keep chime and music lowering.
- Fallback to phone voice when the file is not there.
- Settings: remove the voice picker from the main settings. Keep a small "phone voice" option under advanced for the fallback.
- New option: download audio on Wi-Fi only (default on), with a "download now" button.
- Version bump (2.3.0) and a new TestFlight and Android build. This is a native change, so an over-the-air update is not enough.

**Phase 4: Test**
- Drive test on iPhone and Android: start delay, locked screen, Maps open, offline, low storage.

## Size and cost (rough, from general knowledge, please verify)
- Text: about 420 characters per story, so about 460,000 characters for 1,100 audio files.
- Azure neural voices: a free monthly allowance (about 500,000 characters) may cover the first run. Otherwise it is a few dollars. Check Azure's current price page.
- Files: about 150 to 230 KB each, so about 170 to 250 MB in storage.
- One 100 km area is about 200 stories, so about 30 to 45 MB per download. That is why Wi-Fi only should be the default, and why we need a low bitrate (mono).
- Storage and downloads: Supabase's free tier has a small download limit. With many users, move audio to a cheaper download host (for example Cloudflare R2, which has no download fee).

## Risks
- Some Hindi words or place names may still be said wrongly. Fix with the pronunciation list.
- Data use: 30 to 45 MB per area on mobile data. Wi-Fi only default and a clear size message.
- More stories later (rail, towns, food) mean more audio to make. The script handles it, with a small cost each time.
- Terms of use: the test samples used a free unofficial tool. For the real app use Azure's official service and read its terms for apps before launch.

## Decisions needed from you
1. **Azure account.** You create it and keep the key. I never see or store the key.
2. **One voice or two.** One voice per language (Neerja, Swara) means half the cost and size. Male and female choice doubles both. I suggest one voice at launch.
3. **Where to store audio.** Supabase storage now (simple), move later if downloads grow.
4. **Order.** Phase 1 and 2 first (no app change), then listen to results before building the app part.

## Not changed by this plan
- Stories, tags, reach rules, the chime, and the way the app picks stories.
