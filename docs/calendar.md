# Calendar

The episode Calendar follows series in the local library, Continue Watching and
watched history. It opens inside the Saved tab of Library from a Calendar button
at the right end of the toolbar. While open, the Month/Agenda switch takes the
place of the Saved filters and the button becomes a back arrow to Saved. It opens
the existing Detail screen for an episode and caches each fetched series schedule
locally.

## Data flow

- `CalendarRepository.getTargets()` builds the followed-series set from the
  local library, recent progress and watched items through `calendarTargets()`
  and adds premiere candidates that are not followed under a sibling id.
- `CalendarRepository.refresh()` pulls newer cloud rows when signed in, fetches
  due schedules through `metaRepository.getEpisodeSchedule()`, saves snapshots
  after each batch, then pushes changed rows and prunes series that are no
  longer followed.
- `CalendarStore` keeps snapshots per account and profile:
  - signed out: `local_p<profileId>`;
  - signed in: `<account>_p<profileId>`, using the JWT `sub` claim.
- The screen renders immediately from the cached snapshot. Failed schedule reads
  remain retryable and do not erase the cached series.
- Profile deletion removes that profile's Calendar scopes; account sign-out
  removes the whole snapshot store through the existing local-data reset.

## Settings

- **Hide Calendar** hides the Calendar button in Library Saved and redirects away
  from the route if it is reached while hidden.
- The last view (Month or Agenda) is stored in `LayoutPreferences` and included
  in profile settings sync as `calendar_view_mode`. `hide_calendar` is synced
  the same way.
- Calendar episode artwork follows the existing Continue Watching preferences
  (`use_episode_thumbnails_in_cw`, `blur_continue_watching_next_up`). When the
  Continue Watching card style is Poster, the Settings labels describe the
  Calendar-specific effect.

## Tracker integration

- Trakt watched shows provide sibling id aliases.
- Simkl entries provide sibling id aliases and On Hold/Dropped exclusions.
- MDBList watched/playback rows are used for targets and watched state. This
  checkout's MDBList bridge does not expose `/sync/dropped` or
  `/sync/seasons/dropped`, so MDBList hidden/dropped exclusions and provider-id
  sibling aliases are not applied by the Calendar yet. The repository already
  has the `loadSiblings`/`droppedResolver` hooks for a future MDBList tracking
  port.

## Cloud-sync backend requirement

Calendar snapshots sync only when the user is signed in and the backend exposes
these two RPC functions:

- `sync_pull_calendar_series(p_profile_id bigint, p_since timestamptz default null)`
  returns rows with `content_id`, `content_type`, `name`, optional `poster`,
  `background`, `logo`, an `episodes` array (`video_id`, `season`, `episode`,
  `released`, optional `title`, `thumbnail`), `fetched_at`,
  `next_refresh_at`, and `updated_at`.
- `sync_push_calendar_series(p_series jsonb, p_profile_id bigint)` receives the
  same row shape in batches of at most 100.

`CalendarSyncService` treats a 404 / `PGRST202` / `PGRST205` ("function not
found") response as a missing backend feature and disables cloud sync for the
rest of the session. The Calendar remains fully usable from local snapshots.

## Verification

```sh
node --test js/core/calendar/*.test.mjs
node --test js/core/util/episodeReleaseDate.test.mjs
node --test js/data/local/calendarStore.test.mjs
node --test js/data/repository/calendarRepository.test.mjs
node --test js/data/repository/calendarSyncService.test.mjs
node --test js/data/repository/metaEpisodeSchedule.test.mjs
npm run lint
npm run build
```
