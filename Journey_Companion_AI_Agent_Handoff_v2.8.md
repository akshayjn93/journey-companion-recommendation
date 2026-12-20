# Journey Companion (Safarnama) — Handoff v2.8

**Date:** 2026-12-05
**Replaces:** v2.7 where the two differ. v2.7 (2026-09-27, last edited 2026-11-22) is still the long spec for the backend model. This file is the current state. Where this file and v2.7 disagree, this file wins.

Written in plain English on purpose. Short sentences.

---

## 1. What the product is today

A phone app, called Safarnama, that tells a driver short stories by voice about the places they pass. It works from the phone's position and heading. It does not need a route.

There are two ways to use it:
- **Drive mode (Explore):** stories play on their own, picked by distance, direction, and story kind.
- **Stories around you:** a list of stories close to the person, for passengers and for people on foot or in a town.

The main product idea has not changed: "Navigation tells you where to go. Journey Companion tells you what you are passing through."

## 2. How the live system is set up

| Part | What it is |
|---|---|
| Backend | Node, TypeScript, Fastify. Folder `backend/`. |
| Database | PostgreSQL with PostGIS, on Supabase. Table `content`. |
| Hosting | Render. It deploys from the **`main`** branch. |
| App | Expo SDK 57, React Native 0.86. Folder `mobile-app/`. |
| Phone updates | EAS Update, channel `preview`, runtime version 2.1.0, Android. |
| Branch | `safarnama-mobile-app`. Latest commit when this was written: `8dfc60b`. |
| App version label | `UPDATE_NUMBER` in `mobile-app/App.tsx`. Last published: **18**. Update 19 (new build 2.2.0, see below) is written but not built or published. |

Live API for the app:
`GET /v1/content/nearby?lat&lng&radiusMeters&lang&limit`
- `radiusMeters` max 300000. `limit` max 1000. `lang` is `en` or `hi`.
- Road stories also return `routeLine`.
- The app downloads everything within 100 km of the person and refreshes as they move.

### Live content on 2026-12-05
- **467 active stories**, all `verified` and all with Hindi.
- Road stories (with a line): 37 (31 until 2026-12-20, when 3 spot stories were converted and the Shimla road stories were counted; see below)
- `area`: 137, `detour`: 5, `nearby-town`: 43 (14 Ganga Expressway stories + 29 older whole-town stories tagged on 2026-12-05), `must-hear`: 30
- Food: 79 (60 `veg`, 19 `non-veg`)
- The 29 older stories were whole-town (`area`) stories 5 to 15 km from an expressway or highway line: Amroha 7, Rewari 5, Kannauj 3, Mathura 2, and others. 36 spot stories in towns off the road (Mathura, Vrindavan, Tijara, Abhaneri and more) were left untagged on purpose. The list is in `nearby-town-candidates.md`.

(An earlier estimate of "about 427" in chat was wrong. These numbers come from the database.)

## 3. How v2.8 differs from v2.7 (decisions we changed)

| v2.7 said | Now |
|---|---|
| Journeys with a route line, simulator, ranking later. | The live app does not use a route. It uses position and heading ("Explore"). The journey simulator still exists in the backend but is not the product. |
| No ranking. `interestingness` not needed. | Still no ranking. But the database column `interestingness` is `NOT NULL`, so the importer needs a number. We set 8.0 for normal stories, 7.5 for weaker ones, 7.6 for road stories. Nothing reads it for ordering. |
| One distance rule for every story. | Distance rules by story kind (see section 4). |
| Stories only about places near the road. | Added road stories (about the road itself), a destination choice, and a tier for towns up to 15 km off a road that bypasses them. |
| Speak sentence by sentence (tried). | Reverted. The whole story is spoken in one go. Sentence-by-sentence made long pauses. The English voice is the phone default. |

## 4. How the app picks a story (Explore mode)

Code: `mobile-app/src/ahead.ts`, `explore.ts`, `interests.ts`, `places.ts`.

The app checks two distances for each story: how far **ahead** of the car it is, and how far to the **side**. Behind the car does not count, except a small allowance for GPS error. A story gets the **widest** limit that its tags allow.

| Kind | How to mark it | Ahead | Side |
|---|---|---|---|
| Spot (fort, bridge, temple, shop) | no tag | 2 km | 1 km |
| Whole town or region | `area` | 5 km | 5 km |
| Food | category `food` (also needs `veg` or `non-veg`) | 5 km | 5 km |
| Worth a short detour | `detour` (text must say it is a short detour and how far) | 4 km | 4 km |
| Must hear | `must-hear` (editor only, helpers never choose it) | 3 km | 3 km |
| Town far off a bypass road | `nearby-town` (text must name the town) | 10 km | 15 km |
| Road story | `routeLine` + tags `road` and `expressway` or `highway` | told when the car is within 400 m of its line | |

Other rules:
- **Road stories** play either direction, only as filler (a normal story always goes first), and only after **12 quiet minutes**. They are ignored at walking pace and when a destination is set.
- **Gap between stories** is the listener's setting: Quiet 8, Normal 5, Talkative 3 minutes (`settings.ts`; Normal is the default). Close stories at walking pace use 2 minutes at most; destination stories 60 seconds. Idea not built: halve the gap when 8 or more stories are in reach (a Delhi ride on 2026-12-06 showed 7 to 18 stories in reach but one story per 8.6 minutes; the user wants to re-test and check which setting was on).
- **Played stories** are remembered, so a story does not repeat on the same device. A played story comes back after **14 days** (`playedMemory.ts`; built in update 13, 2026-12-06). The time each story was told is stored under `journey-companion:explore-played-at`. Stories saved by an older version count as told on the day of the update. "Forget played stories" clears everything.
- **Destination ("Heading somewhere?")**: the person picks a place from `places.ts` (A to Z). Town-level stories inside that place's radius (`area`, `must-hear`, food and `nearby-town`; not spot stories, which wait for the normal 2 km rule) play first, starting 10 km from the place's edge (update 17, 2026-12-20; it was 20 km and included spot stories, which played Noida's bridge and barrage 27 km out on the 19 December ride), with at least 2 minutes between them. Places list has 39 entries (Shimla and Solan added in update 11). A place's radius is set per place in `places.ts`.
- **Voice**: `keepVoiceWarm` plays a silent utterance every 2.5 minutes so the voice does not go cold (it took about 10 seconds to start after long silence). The English rate is 0.85. Whether the keep-warm fix works on the phone is **not confirmed**.
- **Vegetarian setting**: when on, non-veg food stories are skipped.
- **Review of every story (developer menu, update 15, built 2026-12-07):** Settings, then Developer menu, then "Review all stories". It lists every active story (532 on that day, all with Hindi), in English or Hindi, with search and filters (All, Not reviewed, Food, Good, Needs a change, Remove). Tap a story to read it in full, see its tags, pin, source and id, open the pin on the map (update 16: "Show the pin on the map", to check where a pin really is), mark it Good, Change or Remove, and add a note. Marks are saved on the phone (`journey-companion:review-marks`). "Share my review" sends a tab-separated text (verdict, id, category, title, note) that can be pasted back to match stories by id. Server: `GET /v1/content/all?lang=en|hi` returns every active, verified story (no radius, no confidence floor, copies collapsed by title). Files: `src/review.ts` (logic), `src/reviewStore.ts` (download and saving), `src/screens/Review.tsx`. Needs the branch merged to `main` first.
- **Road story wording and direction (2026-12-20):** a road story plays in either direction, so its title and text must not point one way ("to Lucknow", "out of Delhi", "You are near Tappal"). A title that names both ends is fine. All 34 road stories were checked; 4 were reworded and 3 spot stories that were really about a road ("165 kilometres of concrete to Agra", "Why this road slows down every winter", "You Are on the Road Built to Reach Mumbai") were given a road line and the tags `road` and `expressway`. The edits are in `road-wording-edits-v1.json` and were applied with `npm run update-road-stories -- <file> [--dry-run]` (it needs every old text to be found, writes in one transaction, and copies a line from a named road story). Do not import the old content files for these stories again, because the content key includes the title and a copy would come back. Not converted: "India's First 14-Lane National Highway" (an 8 km spot; a candidate for a tight `here` tier) and "The new road that skips the Dausa jams" (held until the Bandikui to Jaipur link is confirmed open). A road story still waits 12 quiet minutes, so a short stretch story rarely plays at speed.
- **Look of the app ("Mughal evening", update 18, built 2026-12-20):** the old navy and orange theme was replaced in `src/theme.ts` and `src/ui.tsx`. Colours: wine background `#2A0F1E`, cards `#3A1829`, border `#9A6579`, text cream `#F6EBDD`, muted `#C9A9A0`, gold `#D9A441` (title, main button, picked language), teal `#1F5C63` (second action buttons, picked place chips). Shapes: radius 10 and 12, serif titles (`fontFamily: 'serif'`), a gold hairline above Start drive. The foreground-service notification colour is gold too. All text pairs pass 4.5:1. The launcher icon (navy `#1B2A4E` adaptive background, orange mark in `assets/`) and any splash are baked into the installed app, so changing them needs a new build (1 of the 4 free ones): a wine and gold icon is planned after the user has seen the theme on the phone. Light pastel directions (mint and peach, lavender and butter, sand and sea-glass) were shown and not chosen.
- **Play log** (`playLog.ts`, `locationTask.ts`): from update 13 each story event also records the voice used (`voice`, `voiceNeedsInternet`) and whether the last story download reached the server (`lastDownloadOk`, `lastDownloadMinutesAgo`; a clue to whether the phone had internet, with no extra package). It records `drive_started`, `drive_stopped`, a `position` event every 2 minutes (with heading and what was tellable), and `startDelaySeconds`. Maximum 1500 entries. Use it to check a drive. Two drives (2026-11-29 and 2026-12-01) shaped most of these rules.

## 5. Story data and how stories get in

### The row
Table `content`: id, `content_key` (unique, made from title, source, lng and lat), category, tags, location (PostGIS point), interestingness, confidence, source name and URL, review status, `verified`, family friendly, `active`, `story_type`, `route_line` (LineString, only for road stories). English and Hindi text sit in the translation tables.

- `story_type` must be `verified_fact` or `local_tradition`. Anything else makes the whole import fail. (This bit us on 2026-12-05.)
- Migrations are in `db/migrations/`. `007_content_route_line.sql` added `route_line`; `008_content_coordinate_quality.sql` added `coordinate_quality` (`exact`, `approximate`, or empty = not known). Both are applied on the live database (008 on 2026-12-06). The nearby API returns `coordinateQuality` once the branch is merged to `main` and deployed (the server code reads the new column, so run the migration before merging). The importer saves `coordinateQuality` when a file has it. `npm run backfill-quality -- <files>` copies it from content files into stories already live, changing only that column (use `xargs`, not a shell variable, to pass many files in zsh). On 2026-12-06 it set 263 stories (112 exact, 151 approximate); 269 active stories stay not known, most of them older food stories. Purpose: the planned "Take me there" button shows only for exact pins.

### Import
```bash
cd backend
DATABASE_URL='<the live connection string>' node --import tsx scripts/import-content.ts ../<file>.json
```
- Safe to run again. It matches by `content_key`.
- All or nothing: if one story fails, nothing is written.
- It accepts `routeLine` as `[[lng,lat], ...]` and writes it in a second UPDATE.
- It does not read a `facts` field. `facts` and `note` are for editors only.

### Writing rules (these hold for every batch)
- **Two independent sources**, both opened and read, for every story. One may be Wikipedia. The other must not be Wikipedia or a copy of it. One source only: leave it out or word it "said to".
- **English** `longDescription`: 45 to 80 words (aim for 75 or less). `title`: at most 9 words, no full stop. Spoken, plain, short sentences.
- **Hindi**: simple Devanagari, no Latin letters, sentences end with "।", numbers as digits.
- Do not name Wikipedia or "according to" inside the story text.
- Do not write crash or death numbers, news that will go out of date (tolls, planned openings), or one-off events.
- Legends are worded as legends (`local_tradition`).
- Hedge claims that sources dispute ("said to", "described as").
- Whole-road stories never say "ahead", "behind", "start", "end", "entered".
- **Wording of spot stories (decided 2026-12-20):** a spot story is told up to 2 km before its pin (and 1 km to the side), so it must not say "here", "the station you are passing" or "under your wheels". Write "near here", "just ahead" or "a little way ahead", and "there" for the place itself. Words that say the listener is at the spot belong only to road stories (told on the road). A tight `here` tier (600 m ahead, 400 m side) was considered and not built: the user preferred fixing the wording. The two stories that triggered this (the Formula One track and Afghanistan's home cricket ground) were reworded on 2026-12-20 (`spot-wording-edits-v1.json`). The 17 other spot stories with that wording (the Hindon river, Badli and Kurukshetra stations, Okhla barrage, Jal Mahal, Rumi Darwaza, Hawa Mahal and others) were reworded the same way on 2026-12-20 after the user approved the draft (`spot-wording-edits-v2.json`, English and Hindi, applied with `npm run update-road-stories`). Town-level (`area`) stories that say "this town" were left as they are.
- Religious or political places (for example Ayodhya, Sambhal): neutral, well-sourced facts only.
- Coordinates: real, from Wikipedia or OpenStreetMap. Never guess. Mark `coordinateQuality` honestly. Town-centre pins are `approximate`.
- Food: only famous, real, still-running places, confirmed by a major newspaper, magazine or official tourism page. Travel blogs and listing sites alone are not enough.

### Road lines
- Built from the public OSRM router (`router.project-osrm.org`), cut between named endpoints, then simplified (Douglas–Peucker, 0.0003 degrees). `location` is the middle of the line.
- Check the line with the step names OSRM returns. Lines went through the wrong road several times when the waypoints were off the highway. Use waypoints on the highway.
- OpenStreetMap (Overpass) can confirm a road exists. The Overpass servers time out often. Retry on the second server.
- Lines are approximate. The 400 m rule absorbs small errors.

## 6. What is covered (content files in the repo root)

| File | Stories | Notes |
|---|---|---|
| `delhi-ncr-food-content-v1.json` | 37 | Delhi NCR food |
| `delhi-agra-content-v1.json` | 66 | Delhi to Agra |
| `delhi-chandigarh-nh44-content-v1.json` | 54 | Delhi to Chandigarh |
| `delhi-nainital-content-v1.json`, `…-gap-fill-v1.json` | 99, 13 | Delhi to Nainital |
| `delhi-rishikesh-roorkee-haridwar-content-v1.json` | 16 | |
| `noida-extension-to-muzaffarnagar-content-v1.json` and gap fills | 184 + two files | |
| `casa-greens-…` files | 16, 3, 11 | First test routes |
| `weak-stories-rewritten-v1.json` | 59 | Rewrites of weak stories |
| `delhi-jaipur-content-v1.json`, `…-gap-fill-v1.json` | 42, 7 | Delhi to Jaipur (several roads) |
| `delhi-jaipur-road-stories-v1.json` | 8 road | |
| `delhi-agra-chandigarh-road-stories-v1.json` | 6 road | Yamuna Expressway, Delhi to Chandigarh |
| `delhi-meerut-road-stories-v1.json` | 4 road | |
| `delhi-mussoorie-content-v1.json` | 30 | Delhi to Mussoorie, Dehradun |
| `delhi-lucknow-ayodhya-content-v1.json` | 61 | Muzaffarnagar and Delhi to Lucknow, Lucknow to Ayodhya, 5 road stories (Agra–Lucknow Expressway, old Delhi to Lucknow road) |
| `delhi-ganga-expressway-content-v1.json` | 40 | Ganga Expressway, 5 road stories |
| `chandigarh-shimla-v1.json` | 33 | Chandigarh to Shimla on NH5 (Kalka, Parwanoo, Solan, Shimla): 7 Chandigarh to Kalka, 8 Solan to Taradevi, 11 Shimla sights, 4 Shimla food (relaxed source rule), 3 road stories (NH5 line, 118 km). Live 2026-12-06. Not written: Parwanoo, Dharampur, Kaithlighat, Shoghi, Kufri, Mashobra (no two sources), Baljees (closed), Trishool Bakers (newest source over 18 months). Second road not checked |
| `town-food-v2.json` | 8 | Mussoorie 3 (Landour Bakehouse, Chick Chocolate, Kalsang), Nainital 2 (Sakley's, Mamu's bal mithai), Mathura 2 (Oma Pehlwan kachori, Brijwasi Mithai Wala), Agra 1 (Bhagat Halwai). Relaxed source rule, live 2026-12-06. Skipped as weak: Shankar Mithai Wala, Govinda's thali. Not written: Mama Chicken and the Sadar Bazaar chaat lane in Agra (sources older than 18 months), Lovely Omelette Centre and The Tavern in Mussoorie (two sources but no map pin) |
| `haridwar-food-v1.json` | 4 | Hoshiyar Puri, Mohan Ji Puri Wale, Mathura Walon Ki Pracheen Dukan, Prakash Lok (relaxed source rule, live 2026-12-06; the newest sources are tour-operator pages and a shop site). Not written: Pandit Sevaram Doodhwale, Kashyap Kachori, Pehlwan ki Kachori (no recent or second source), langar and ashram food (no readable source) |
| `rishikesh-food-v1.json` | 3 | Chotiwala, Pappu Lassi, Geeta Bhawan (relaxed source rule, live 2026-12-06). Not written: Madras Cafe, Beatles Cafe, German bakeries, Pandit Ji Puri Bhandar (no recent or second source) |
| `chandigarh-food-v1.json` | 1 | Sindhi Sweets, Sector 17 (relaxed source rule, live 2026-12-06). Not written: Capital Bakery (needs a second independent source), Puran Singh Dhaba in Ambala Cantt (no recent source shows it open), Resham Dhaba in Murthal (veg or non-veg unconfirmed) |
| `dehradun-food-v1.json` | 3 | Dehradun food under a relaxed source rule (live 2026-12-06): two readable sources, which may be local food blogs, local news or city guides; one dated within 18 months; every claim hedged; confidence 0.78 to 0.85 |
| `delhi-ambala-rail-stories-v1.json` | 13 | First train-passenger batch, Delhi to Ambala railway (live 2026-12-05) |

Some of these overlap or were later replaced. The database total (467) is the truth, not the sum of this table.

`stories-*.md` files (repo root, not committed) are readable copies of these files for review.

### Routes by road
- **Delhi to Lucknow:** Google (2026-12) offers three, all through the Ganga Expressway. Meerut to Lucknow uses the Ganga Expressway for about 371 km, then joins the Agra–Lucknow Expressway near Unnao (about 80.34 E, 26.91 N) for the last 49 km. The older Yamuna and Agra–Lucknow route is also covered.
- **Muzaffarnagar to Lucknow:** same road after Meerut.
- **Ganga Expressway:** phase 1 (Meerut to Prayagraj, 594 km) opened 2026-04-29, per the user and press. OpenStreetMap maps it as a motorway from Meerut to past Unnao. Our line stops at the Unnao junction because we only cover Lucknow.
- The expressway runs through open country and bypasses towns. Most towns are 10 to 50 km from it. That is why the `nearby-town` tier was added.

## 7. Known gaps and weak spots

- **Not written:** town food stories for Delhi to Chandigarh (Karnal and others) — helpers found no qualifying sources; only Puran Singh Dhaba (Ambala Cantt) is ready and not imported.
- **Not written:** Eastern Peripheral Expressway and NH334 links for the Delhi to Lucknow routes. Meerut and Muzaffarnagar already have stories.
- **Silence:** NH48 beyond Neemrana to Jaipur has almost nothing (about 131 minutes of quiet in a test). Karnal to Chandigarh has no road stories. Roorkee to Haridwar is thin. The Ganga Expressway stays quiet for long stretches: nearly all villages beside it are unnamed and have no history in any source.
- **Ganga Expressway Lucknow side:** Havelock, Badarka and Nawabganj stories belong to the Kanpur–Lucknow road, 25 to 45 km from the Ganga route. They show in "Stories around you".
- **Sources:** many stories rely on Wikipedia plus one weaker source (exam-prep sites, tourism sites). The Kakori story's second source is an exam-prep site.
- **Pins:** many pins are town or market centres, not the exact shop or site.
- **Human review:** most stories have never been read by a person. Hindi has not been read by a native speaker.
- **Unverified on a phone:** the voice keep-warm fix, and the `nearby-town` tier (update 10).
- **Kanwar story:** seasonal. Not decided how to handle.
- **Godavari Market story:** waiting for a description from the user.
- **Lucknow to Ayodhya:** no road story found.

## 8. Open work (not started unless noted)

1. Town food stories for the Delhi to Chandigarh road towns (Karnal, Panipat, Kurukshetra, Ambala): searched under the relaxed rule on 2026-12-06 and almost nothing qualified. Needs places from the user. Chandigarh itself, Dehradun, Rishikesh, Haridwar, Mussoorie, Nainital, Mathura, Agra and Shimla now have food stories.
2. Road stories for Delhi to Nainital, Delhi to Haridwar and Karnal to Chandigarh.
3. (Built in update 14: "Take me there" for food stories with exact pins. Still open: check the 64 food stories with no pin quality against the map.)
4. (Done in update 12: a search box on the home screen.) Still open: a "Show all places" button, and Hindi place names for search.
5. (Done in update 13: played stories come back after 14 days.)
6. Features that need a new native build (4 free EAS builds left in this period): a chime before a story, audio focus and music ducking, spoken yes or no.
7. Bigger projects: recorded audio (it would add to app size), Android Auto and CarPlay, train mode, an iOS test route. See section 12.
8. Human review of stories and Hindi.
9. **Rotate the database password.** It was shown in chat on an earlier day. Never write it into a file.

## 9. How to do common jobs

**Publish a phone update** (from `mobile-app/`):
```bash
npx eas-cli@latest update --channel preview --environment preview --platform android --message "<text>" --non-interactive
```
`--environment preview` is required. Bump `UPDATE_NUMBER` in `App.tsx` first. Close and reopen the app twice to get it.

**Ship server or content changes:** content goes straight into the live database with the importer (no deploy). Server code deploys when `main` is merged. Open the pull request here:
`https://github.com/akshayjn93/journey-companion-recommendation/compare/main...safarnama-mobile-app?expand=1`
(`gh` is not signed in on this machine.)

**Run backend tests:** they need PostGIS. A throwaway container works:
```bash
docker run -d --name road-test-db -e POSTGRES_PASSWORD=journey -p 55432:5432 postgis/postgis:16-3.4
```
Then `DATABASE_URL=postgres://postgres:journey@localhost:55432/postgres node --import tsx --test <test files>` from `backend/`. (41 tests passed at the last run. The first start can race on `CREATE EXTENSION`; wait and retry.)

**Typecheck:** backend `../mobile-app/node_modules/.bin/tsc --noEmit -p tsconfig.json`; app `npx tsc --noEmit` from `mobile-app/`.

**Read a drive:** export the play log from the app and read `drive_started`, `position` and `startDelaySeconds` events. See `logs.txt` and `logs1.txt` in the repo root for two examples.

**Write a new route's stories:** (1) list the major roads a map app offers, and cover all of them (shared stretches once); (2) check what is already live; (3) give helpers a written brief with the rules in section 5 and a coordinate box; (4) check every draft for word count, Hindi script, tags, and distance from the road; (5) show the user the titles; (6) import only after the user says go live.

## 10. Things that went wrong and the fix (so they are not repeated)

- A guess about the gap in NH48 silence was wrong (said 50 km, measured 147 km). Measure with a simulation (drive a road line at 70 km/h against the live stories) before claiming a gap size.
- Helpers write 90 to 100 words when the brief is missing or vague. Put the rules in the brief itself.
- Long-session briefs saved in a temporary folder can vanish. The rules are now in section 5 of this file.
- Whole-road stories that said "you have just entered" were wrong. Use road-wide wording.
- A wrong claim ("Grand Trunk Road is now India's longest highway") was caught on review. Always check "longest" and "first" claims against two sources.
- A story far from the road never plays on that road. Check each draft's distance against the real line before promising coverage. Expressways bypass towns.
- Do not store the live database password in any file or message.

## 11. Rules the user has set

- Use simple, everyday English. Short sentences.
- Ask before: importing to the live database, pushing, merging, or sending a phone update. Wait for "yes, go live".
- Ask before long jobs, and explain reasons before making changes when the user asks "why" about a problem.
- Cover every major road to a destination, not just one.
- Distinguish what is confirmed from what is guessed. Say what was not checked.

---

## 12. Ideas and future plans

These are ideas we talked about. None is promised. Order is set by the user.

### 12.1 Train mode (user idea, 2026-12-01)

The user asked: "we covered only road trips. what about train travel?" My answer was: a good fit, in some ways better than cars. Add it after the road version feels right.

**Why trains suit the app**
- The listener is a passenger. They have hours and a window. No driving safety limits, so they can read text, look at a picture and tap.
- Most people use earphones, so the car-voice problem is smaller.
- A train runs on a fixed line. If we know the train, we know every place it passes and when. That is the road story idea in its cleanest form.

**What already works**
- The app picks stories from location and heading. It does not care if the person is in a car or a coach.
- Town and area stories (Panipat, Karnal, Mathura, Agra) apply to trains too.

**What needs work**
- **Stories are in the wrong place.** Ours sit along highways. The railway often runs a few km away. With the 1 km spot rule, many stories would not play from a train.
- **New kinds of stories:** stations and their history, big rail bridges, junctions, what each station is known for eating.
- **Signal.** Mobile data drops a lot on trains. The app would have to download the whole line before the trip, not just 100 km around the person.
- **GPS.** It is weaker inside a coach, away from the window. Not tested.
- **Pace.** A passenger can take more stories than a driver, so a shorter gap makes sense.
- Each rail line needs its own line geometry (like road lines) and the `nearby-town` idea may help for towns near the track.

**Progress (2026-12-05):** the Delhi to Agra and Delhi to Chandigarh rail lines were measured from OpenStreetMap. Today's live stories would play about 64 times on Delhi to Agra (longest quiet stretch 42 km) and about 47 times on Delhi to Ambala (longest 38 km). A first batch of 13 rail stories for Delhi to Ambala is live (`delhi-ambala-rail-stories-v1.json`); it cut the longest quiet stretches to 26 km and 21 km. The rail line file is in the old scratchpad only; rebuild it from OpenStreetMap `railway=rail` ways with a shortest-path search between New Delhi and Ambala Cantt. The Ambala to Chandigarh branch was disconnected in the OpenStreetMap data used. The batch yield was thin (13 of 15 to 25 hoped for) because station histories usually have one source only. Still quiet: km 28 to 65 (Narela to Sonipat). No app change was needed. Train mode itself (pick a line, whole-line download) is not built.

**Plan**
1. Add a "Train" choice next to driving. The person picks a line or a train from a list, like the destination list.
2. Start with one line where we already have nearby content: Delhi to Agra or Delhi to Chandigarh.
3. Write 30 to 40 stories placed on that rail line, and reuse town stories we already have.

**A free first test (not done yet)**
- Next time the user rides a train on Delhi to Agra or Delhi to Chandigarh, run the app as it is today.
- The play log will show how GPS behaves in a coach and which road stories still play. That tells us how much work it is.

**Where it fits:** after the "Take me there" button and road stories, and not before the road ride feels right to the user.

### 12.2 Ideas from RoadTales (competitor, added 2026-11-22, status checked 2026-12-05)

RoadTales is the closest product we know (iPhone, CarPlay, AI-written stories from Wikipedia sources, no Hindi). Its details are in v2.7, section "Competitor reference". Those details are from its own website and were not tested by us. Some v2.7 statements about our own app are out of date (Hindi is live now; no route is needed; the distances and route coverage have changed).

| Idea | Status in our app |
|---|---|
| Work from location and heading, no route | **Built** (Explore mode) |
| Show the source of each story | **Built** in "Stories around you" (source name and link). Not shown in drive mode, by design. |
| Quiet / Normal / Talkative setting | **Built** (Settings). The gap between stories is 8, 5 or 3 minutes; Normal is the default. |
| Pause stories when the car is parked | Not built. There is a walking-pace behaviour and "Stories around you" for parked use, but no automatic pause. |
| Wait for the navigation voice to finish, lower music | Not built. Needs a new native build (audio focus and ducking). |
| "Something's wrong" report button on each story | Not built. Idea only. |
| Trip journal of stories heard | Not built. |
| Offline | **We are better here.** Stories download for 100 km and play offline. |
| Android and Hindi | **We are better here.** |

**Our edge (do not lose it):** content Wikipedia does not have (local food, small temples, dhabas), verified facts, offline use, Android and Hindi. We should not compete on coverage.

### 12.3 Feature list discussed with the user (as of 2026-12-04)

Waiting for the user's yes:
- (Built in update 13: played stories come back after 14 days.)
- (Built in update 12, 2026-12-06: a search box replaces the long list of place chips. Type a name, or another spelling such as Gurgaon, Simla or Dehra Dun, and pick a result. Hindi spelling is not searchable yet.)
- Shorter gap between stories when many are in reach (for example Meerut).

Planned for later:
- **"Take me there" button** (built in update 14, not yet published): on the story card in "Stories around you" only (never in drive mode), for **food stories** whose pin is exact (the user chose food only on 2026-12-06; other kinds of story may get it later). It opens Google Maps driving directions. It needs the server to return `coordinateQuality`, so merge the branch to `main` first. 64 food stories and 205 others have no pin quality yet, so they get no button until checked.
- Road stories for more roads (Delhi to Nainital, Delhi to Haridwar, Karnal to Chandigarh).

Need a new native build (4 free EAS builds left in this period):
- Soft chime before a story.
- Lower the music, and wait while Google Maps speaks.
- Spoken "say yes" for directions (needs speech recognition).

Bigger projects:
- **Recorded audio files.** Better voice, stored on a server and fetched for nearby stories.
- **Android Auto and CarPlay.** Needs the audio files first. CarPlay also needs an iPhone app and Apple approval.
- **Train mode** (12.1).
- **iOS testing** without the App Store: possible ways were discussed in chat; not set up.

Content and other open items:
- Town food stories for the Chandigarh road (waiting for the user's places or a decision on the source rule). Puran Singh Dhaba in Ambala is ready.
- The Godavari Market story (waiting for the user's description).
- The branch is ahead of `main` only by content files, app code and docs. The server code (road lines, nearby API) is already merged and deployed. Merge the branch when convenient to keep `main` current.
- Rotate the database password.
- A human read of the stories, and exact coordinates for many places.


(Update 16 also raised the bottom padding of every screen to 120 so the three-button Android navigation bar does not cover the last buttons. Note: "Take me there" is only on the story card in "Stories around you", not on the review card.)


## Build 2.2.0 (written 2026-12-20, NOT yet built or committed)
- **Chime before each story** and **music turned down during a story**. New files: `mobile-app/src/audioFocus.ts`, `mobile-app/assets/sounds/chime.wav` (two soft notes, 0.95 s, made with a script) and `silence.wav` (1 s, looped to hold the audio focus). `narration.ts` `speakStory` holds focus, plays the chime, then speaks. The voice test (`plain: true`) skips both. The "slow start" time is counted from when the phone was asked to speak, so the chime is not counted.
- Two new settings, both On by default: `chime` and `lowerMusic` (Settings screen).
- Packages: `expo-audio ~57.0.5`, `expo-asset ~57.0.22` (needed by expo-audio). Plugin in `app.json` with no microphone and no recording, background playback on (adds the media playback foreground service).
- `app.json`: version **2.2.0**, versionCode **9**. Runtime policy is `appVersion`, so later updates reach only phones with this build.
- **Icon and splash (user asked for both, 2026-12-20):** same S-road mark, recoloured: wine background (`#3A1829` to `#2A0F1E`), gold road (`#F2CC6E` to `#D9A441`), cream dot. Files in `mobile-app/assets/` (`icon.png`, `android-icon-*.png`, `splash-icon.png`) and the SVG sources in `assets/safarnama/`. Adaptive icon background colour `#2A0F1E`. New package `expo-splash-screen ~57.0.12` with plugin config (wine background, `splash-icon.png`, width 200). The user rejected an "SN" icon with a spoon. Pictures were made with `@resvg/resvg-js` installed in the scratchpad only. A test prebuild showed the splash colour and logo generated correctly.
- **Not done:** waiting while Google Maps speaks. It needs a custom native module (Android `AudioManager.getActivePlaybackConfigurations`), which cannot be compiled on this Mac (no Android SDK). The "turn music down" setting also turns Maps voice down only if Maps does not itself take focus; it does not make Safarnama wait.
- Checked: typecheck passes; Android bundle includes both sounds; a test prebuild showed the expected permissions (FOREGROUND_SERVICE_MEDIA_PLAYBACK, MODIFY_AUDIO_SETTINGS) and no microphone permission. Not tested on a phone.
- Needs one EAS build (1 of the 4 free ones): `npx eas-cli@latest build --profile preview --platform android` from `mobile-app/`.
