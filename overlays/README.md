# Fitness Stream Overlays

Real-time workout metric overlays for OBS / streaming, powered by a React + Vite frontend that consumes Server-Sent Events from the companion iOS app.

## URL Parameters

Each parameter may be passed either as a query string or in the hash fragment
(`#key=…`); the hash wins when both are present. Values set here take
precedence over anything saved in the browser.

| Parameter | Type   | Default                                   | Description                                                                                     |
| --------- | ------ | ----------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `server`  | string | `https://api.wildmat.dev/fitness/events`  | SSE endpoint URL. Point this at your Mac's IP when the phone and OBS are on different machines. |
| `key`     | string | _(falls back to `localStorage`)_          | API key for the SSE endpoint. Prefer `#key=…` — see below.                                      |
| `preset`  | string | _(last saved layout)_                     | Widget layout to load: `full`, `minimal`, `running`, `streaming`.                               |

Which widgets appear, and where, is otherwise controlled from the control bar
and persisted per browser profile — use `preset` to pin a layout instead.

### Examples

```
# Full dashboard against the local server
http://localhost:5173/?server=http://localhost:8080/events

# Running layout against the hosted endpoint, key kept out of the query string
https://fitness.wildmat.dev/?preset=running#key=YOUR_KEY
```

## Using it as an OBS browser source

An OBS browser source runs on its own Chromium profile, so nothing saved in
your everyday browser — API key, widget layout — is visible to it. A key held
only in `localStorage` yields a page that renders but never receives metrics:
the SSE request is rejected and `EventSource` retries silently.

Put the configuration in the URL instead:

```
https://fitness.wildmat.dev/?preset=streaming#key=YOUR_KEY
```

`#key=…` is preferred over `?key=…`: a fragment is never sent to the overlay
host or leaked through a `Referer` header. The metrics API still receives the
key on the SSE request itself, since `EventSource` cannot send headers.

The control bar shows connection status, which distinguishes the failure modes
that otherwise look identical:

| Status             | Meaning                                                            |
| ------------------ | ------------------------------------------------------------------ |
| `No connection`    | The stream never opened — bad key, wrong URL, or unreachable host. |
| `Waiting for data` | Connected; no metrics yet. Start the workout on the phone.          |
| `Signal lost`      | Connected, but nothing for 20 s. Last known values are held.        |
| `Receiving`        | Live.                                                               |

## Storybook

A built Storybook is served at `/storybook` on the same Vite origin:

```
http://localhost:5173/storybook/
```

To include Storybook in the dev server or production build, build it first:

```bash
# Build storybook then start dev server
npm run dev:all

# Build storybook + app together for production
npm run build:all
```

If you only run `npm run dev`, the `/storybook` route will work as long as `storybook-static/` exists from a previous `npm run build-storybook`. The standalone Storybook dev server (with hot reload for stories) is still available at port 6006 via `npm run storybook`.

## Screenshots

### Overlays in browser

<img src='assets/overlays.png'/>

### Watch interface

<img src='assets/watch.png'/>

### Phone interface

<img src='assets/phone.png'/>

### Server interface

<img src='assets/server.png'/>
