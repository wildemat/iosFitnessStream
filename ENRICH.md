# Stream Enrichment Features

Three feature tracks to add dynamic, location-aware, and interactive content to the livestream overlay layer. All features build on the existing pipeline: iOS app streams `WorkoutMetrics` (including GPS) over HTTP POST → Node SSE server → React/Vite browser source in OBS.

---

## 1. Geofence-Triggered Content Zones

Location-based events that fire when the runner enters or exits predefined geographic areas. The phone already streams `latitude` and `longitude` at the configured write frequency (~5s). The overlay already consumes these fields for the Leaflet minimap.

### 1.1 Zone Definition Format

A route config file defines an ordered list of content zones:

```json
{
  "route_name": "Golden Gate Loop",
  "zones": [
    {
      "id": "bridge-start",
      "lat": 37.8077,
      "lon": -122.4745,
      "radius_m": 40,
      "trigger": "enter",
      "content": {
        "type": "banner",
        "title": "Golden Gate Bridge",
        "subtitle": "1.7 mi crossing — built 1937",
        "duration_s": 8
      }
    },
    {
      "id": "mile-1",
      "lat": 37.8020,
      "lon": -122.4680,
      "radius_m": 25,
      "trigger": "enter",
      "content": {
        "type": "milestone",
        "title": "Mile 1 Complete",
        "show_split": true,
        "duration_s": 6
      }
    },
    {
      "id": "hill-warning",
      "lat": 37.7985,
      "lon": -122.4590,
      "radius_m": 50,
      "trigger": "enter",
      "content": {
        "type": "alert",
        "title": "Hill Ahead",
        "subtitle": "+120 ft over 0.3 mi",
        "icon": "elevation",
        "duration_s": 5
      }
    }
  ]
}
```

Content types: `banner` (full-width text overlay), `milestone` (celebratory animation with optional split time), `alert` (warning/info with icon), `segment_stats` (show stats for the segment just completed), `custom_html` (arbitrary markup for sponsor messages, images, etc.).

### 1.2 Geofence Engine (overlay-side)

New module in `overlays/src/hooks/` or `overlays/src/lib/`:

- Haversine distance calculation between current `(latitude, longitude)` and each zone center
- State machine per zone: `outside → inside → cooldown` to prevent re-triggering on GPS jitter
- Configurable cooldown period per zone (default 60s) so passing the same spot twice in a loop fires again but GPS bounce doesn't
- Fires events to a new Zustand store (`useZoneStore`) with the active zone's content payload
- Supports `enter` and `exit` triggers independently

### 1.3 Zone Overlay Widget

New React component `ZoneOverlay` registered in `DashboardGrid`:

- Subscribes to `useZoneStore` for the current active content
- Renders content type-specific layouts (banner, milestone, alert, etc.)
- Animate in/out with CSS transitions; auto-dismiss after `duration_s`
- Queue system: if two zones trigger in quick succession, show them sequentially
- Transparent background by default (composites cleanly in OBS browser source)

### 1.4 Route Config Management

- ControlBar gains a "Routes" section with import/export for route JSON files
- Stored in `localStorage` alongside layout presets (same pattern as `exportState`/`importState`)
- Optional: a simple route editor that plots zones on the minimap Leaflet instance and lets you click-to-place zones with radius handles

### 1.5 Server Changes

None required for the basic implementation — the overlay computes geofence proximity client-side from the `latitude`/`longitude` already in each `metrics` SSE event.

Optional enhancement: move geofence evaluation to the server so it can emit a dedicated `event: zone` SSE event. This enables other consumers (chat bots, external webhooks) to react to zone changes.

### 1.6 Tasks

- [ ] `haversine.ts` utility with distance function and zone-check logic
- [ ] `useZoneStore.ts` Zustand store: loaded route, per-zone state machine, active content queue
- [ ] `useGeofenceEngine.ts` hook: subscribes to `metricsStore` GPS updates → evaluates zones → updates `useZoneStore`
- [ ] `ZoneOverlay` component with renderers for each content type
- [ ] Register `zones` panel key in `DashboardGrid` RENDERERS
- [ ] Route config import/export in ControlBar
- [ ] Unit tests: haversine accuracy, zone state transitions, cooldown behavior, content queueing

---

## 2. Chat-Interactive Overlays

Viewer-triggered visual events from livestream chat. The overlay already listens to SSE; this extends the server to accept and broadcast a second event type for chat actions.

### 2.1 Architecture

```
Chat platform (Twitch/YouTube) → Bot / EventSub webhook → POST /chat-action → Node server
  → SSE event: chat_action → React overlay renders effect
```

The server gains a new endpoint and SSE event type. The overlay subscribes to both `metrics` and `chat_action` events.

### 2.2 Chat Action Protocol

New POST endpoint on the Node server:

```
POST /chat-action
Content-Type: application/json

{
  "type": "command" | "redemption" | "poll_update" | "raid" | "milestone",
  "user": "viewer_name",
  "action": "cheer",
  "payload": { ... },
  "timestamp": "2026-04-14T18:30:00Z"
}
```

Server broadcasts as `event: chat_action` to all SSE clients.

### 2.3 Supported Interactions

#### Chat commands

| Command | Effect |
|---------|--------|
| `!stats` | Briefly displays a stats summary card (HR, pace, distance, elapsed) |
| `!cheer` | Triggers a particle/confetti burst on the overlay |
| `!route` | Shows remaining distance and estimated time overlay |
| `!zoom` | Temporarily zooms the minimap in/out for 10s |
| `!elevation` | Shows an elevation profile sparkline of the run so far |

Rate-limited per user (e.g., 1 command per 30s) at the bot layer before it hits the server.

#### Channel point / bit redemptions

| Redemption | Effect |
|------------|--------|
| "Change overlay theme" | Cycles the widget color theme for 60s |
| "Show heart rate spotlight" | Enlarges the HR widget with a glow effect |
| "Drop a pin" | Places a viewer-named marker on the minimap at the runner's current location |

#### Polls

- Bot sends `poll_update` actions with question + option vote counts
- Overlay renders a live-updating poll bar chart widget
- Auto-dismiss after poll closes

#### Raid / milestone events

- Raid alert banner with viewer count
- Sub/follow milestone celebrations

### 2.4 Overlay Components

- `ChatEffectsLayer`: full-screen transparent layer for particle effects, confetti, screen flashes
- `ChatCardOverlay`: transient card renderer for `!stats`, `!route`, etc.
- `PollOverlay`: live poll bar chart
- `AlertBanner`: raid/milestone/custom alert banners with enter/exit animations

All rendered above the existing widgets but below OBS scene elements.

### 2.5 Server Changes

- New `POST /chat-action` endpoint with JSON body parsing
- New SSE event type `event: chat_action` broadcast to all connected clients
- `useMetricsStream.ts` updated to also listen for `chat_action` events and route them to a new `useChatStore`
- Optional: API key validation on `/chat-action` (reuse `X-API-Key` header pattern)

### 2.6 Bot / Integration Layer

Not part of the overlay codebase, but a companion process:

- Twitch: `tmi.js` IRC client or EventSub webhooks listening for chat messages, channel point redemptions, raids
- YouTube: YouTube Live Chat API polling
- Parses commands, applies rate limits, POSTs to `/chat-action`
- Can run as a simple Node script alongside the existing `local/server.js`

### 2.7 Tasks

- [ ] Server: add `POST /chat-action` endpoint and `event: chat_action` SSE broadcast
- [ ] `useChatStore.ts` Zustand store: action queue, active effects, poll state
- [ ] Extend `useMetricsStream.ts` EventSource to listen for `chat_action` events
- [ ] `ChatEffectsLayer` component: confetti, particles, screen effects (CSS/canvas)
- [ ] `ChatCardOverlay` component: transient info cards for `!stats`, `!route`, `!elevation`
- [ ] `PollOverlay` component: live vote bar chart
- [ ] `AlertBanner` component: raid/milestone alerts
- [ ] Register chat overlay panels in `DashboardGrid`
- [ ] Bot scaffold: `tmi.js` Twitch listener → rate limiter → POST to `/chat-action`
- [ ] Unit tests: action parsing, rate limiting, effect queueing, poll state transitions

---

## 3. Biometric-Reactive Visuals

Overlay visual properties that respond to real-time physiological data. The stream already includes `heart_rate`, `heart_rate_zone` (1–5), `active_energy_kcal`, `pace_min_per_km`, and `distance_meters`.

### 3.1 Heart Rate Zone Theming

The existing `HeartRateOverlay` displays zone labels (Recovery through Max). This extends zone awareness to the entire overlay:

| Zone | BPM Range | Color | Border Effect |
|------|-----------|-------|---------------|
| 1 — Recovery | <104 | Cool blue `#3B82F6` | Calm steady glow |
| 2 — Aerobic | 104–122 | Green `#22C55E` | Gentle pulse |
| 3 — Tempo | 123–141 | Yellow `#EAB308` | Medium pulse |
| 4 — Threshold | 142–160 | Orange `#F97316` | Fast pulse |
| 5 — Max | 161+ | Red `#EF4444` | Intense pulse + vignette |

Implementation:
- CSS custom properties (`--zone-color`, `--zone-pulse-speed`) set at the dashboard root based on `heart_rate_zone`
- All widgets inherit the zone accent color for borders/highlights
- Optional full-screen vignette overlay that intensifies with zone (subtle at zone 1, prominent at zone 5)
- Transition smoothly between zones (CSS transitions on color, 1s ease)

### 3.2 Effort Intensity Indicator

A new compact widget or overlay element:

- Horizontal bar or ring that fills based on HR as a percentage of estimated max
- Max HR configurable in ControlBar (default 190, matching the existing zone thresholds in `WorkoutSessionManager.swift`)
- Color follows zone theming
- Optional numeric percentage label

### 3.3 Calorie Milestones

Automatic celebrations when calorie thresholds are crossed:

- Define milestones: 100, 250, 500, 750, 1000 kcal (configurable)
- Overlay shows a brief animation + "500 kcal burned!" banner
- Uses the same content queue as the geofence `ZoneOverlay` to avoid conflicts
- Tracked via a simple threshold-crossing check on each `active_energy_kcal` update

### 3.4 Pace Zone Feedback

Visual feedback based on pace relative to a target:

- Target pace configurable (e.g., 5:30/km)
- Pace widget border: green when at/below target, yellow within 15% above, red beyond
- Optional "pace alert" banner when pace drifts significantly off target for >30s
- Streak counter: "3 min at target pace" with a small badge

### 3.5 Recovery / Breathing Indicator

During low-activity periods (HR dropping, pace zero or very slow):

- Overlay shifts to a "recovery mode" theme (muted colors, slower animations)
- Optional breathing guide animation (expanding/contracting circle at configurable BPM)
- Useful during custom workout rest segments (pairs well with the custom segment feature in TODO.md)

### 3.6 Implementation Approach

New Zustand store `useBiometricThemeStore`:

```typescript
interface BiometricThemeState {
  zoneColor: string;
  zonePulseSpeed: number;
  effortPercent: number;
  isRecoveryMode: boolean;
  maxHR: number;
  targetPaceMinPerKm: number | null;
  paceStatus: 'on_target' | 'drifting' | 'off_target';
}
```

A hook `useBiometricTheme` subscribes to `metricsStore` and derives theme state on each update. The dashboard root element applies the derived CSS custom properties. Individual widgets opt in to biometric theming via their existing `widgetOptions`.

### 3.7 Configuration

ControlBar gains a "Biometrics" section:

- Max HR input (number, default 190)
- Target pace input (mm:ss/km format)
- Toggles: zone theming, vignette, calorie milestones, pace alerts, recovery mode
- Calorie milestone thresholds (comma-separated numbers)

All persisted in the existing layout state export/import system.

### 3.8 Tasks

- [ ] `useBiometricThemeStore.ts` Zustand store for derived theme state
- [ ] `useBiometricTheme.ts` hook: subscribes to metrics, computes zone color/pulse/effort/pace status
- [ ] CSS custom property injection at dashboard root for zone theming
- [ ] Vignette overlay component (CSS radial gradient, opacity driven by zone)
- [ ] `EffortIndicator` widget: HR percentage bar/ring
- [ ] Calorie milestone detection logic + integration with content queue (shared with geofence)
- [ ] Pace zone feedback: target pace config, deviation detection, widget border coloring
- [ ] Recovery mode detection and theme switching
- [ ] ControlBar "Biometrics" config section with max HR, target pace, and toggles
- [ ] Persist biometric config in layout export/import state
- [ ] Unit tests: zone color derivation, calorie threshold crossing, pace deviation logic

---

## Shared Infrastructure

Several pieces are shared across all three tracks:

### Content Queue System

Both geofence zones and biometric milestones (and chat alerts) produce transient overlay content. A shared content queue manages:

- Priority ordering (chat effects < milestones < zone banners)
- Maximum concurrent visible items
- Auto-dismiss timers with configurable durations
- Animation in/out coordination

### SSE Event Type Expansion

The server currently broadcasts only `event: metrics`. Chat interactivity requires `event: chat_action`. Optionally, server-side geofence evaluation adds `event: zone`. The `useMetricsStream` hook (or a new `useEventStream` abstraction) needs to handle multiple named SSE event types and route them to the appropriate stores.

### Suggested Build Order

| Phase | Track | Reason |
|-------|-------|--------|
| 1 | Geofence zones (basic) | Zero server changes, uses existing GPS data, highest standalone value |
| 2 | Biometric zone theming | Zero server changes, uses existing HR/zone data, visually impactful |
| 3 | Content queue system | Unifies transient content from phases 1 and 2 before adding more sources |
| 4 | Calorie milestones + pace feedback | Builds on phase 2 store + phase 3 queue |
| 5 | Chat server endpoint + SSE expansion | Server change required, enables phase 6 |
| 6 | Chat overlay components | Depends on phase 5 server + phase 3 queue |
| 7 | Chat bot scaffold | External integration, can be developed in parallel with phase 6 |
