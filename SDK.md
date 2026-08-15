# FitnessStream SDK — Feasibility & Implementation Strategy

## Executive Summary

The current FitnessStream app has its streaming logic (HealthKit queries → JSON POST → SSE broadcast) hardwired into `WorkoutSessionManager`, `StreamClient`, `EndpointStorage`, and a flat `WorkoutMetrics` struct. The goal is to extract this into a **schema-driven streaming SDK** that:

1. Can be embedded in any iOS/watchOS app via Swift Package Manager
2. Dynamically negotiates which metrics to collect and stream based on what an endpoint requests vs. what the host app can provide
3. Constrains HK-sourced schema definitions to the set of metrics Apple HealthKit actually exposes during a live workout session
4. Supports **app-defined custom metrics** — arbitrary key-value pairs, nested objects, or domain-specific data — that participate in schema negotiation alongside HK metrics

**Verdict: fully feasible.** HealthKit's `HKQuantityType` identifiers are a finite, well-documented catalog. Custom metrics are open-ended but host-app-defined — the SDK doesn't need to know how to collect them, it just needs to know they exist and let the app push values. A schema is a list of identifiers (HK or custom) plus metadata. The negotiation is a set intersection against the combined registry. The main work is decoupling the existing code from app-specific singletons and introducing a registry/descriptor layer with two metric sources.

---

## 1. Current Architecture (what exists today)

```
┌─────────────────────────────────────────────────┐
│  WorkoutSessionManager                          │
│  ┌────────────┐  hardcoded   ┌───────────────┐  │
│  │ HK queries │──────────────│WorkoutMetrics │  │
│  │ (HR,energy, │  flat struct │ 12 fields     │  │
│  │  distance)  │             └───────┬───────┘  │
│  └────────────┘                      │          │
│       │                     filteredMetrics()   │
│       │                     (boolean toggles)   │
│       ▼                              │          │
│  EndpointStorage ◄───────────────────┘          │
│  (URL, freq, API key,                           │
│   per-field on/off)         ┌──────────────┐    │
│       │                     │ StreamClient │    │
│       └─────────────────────│ POST JSON    │    │
│                             └──────────────┘    │
└─────────────────────────────────────────────────┘
```

### Problems for SDK extraction

| Issue | Detail |
|-------|--------|
| **Flat struct** | `WorkoutMetrics` has 12 named properties. Adding a metric means editing Swift, TypeScript, and the server pretty-printer. |
| **Hardcoded queries** | `startQueries()` manually creates 3 anchored queries. No way to add/remove metrics at runtime. |
| **Global singletons** | `EndpointStorage` is a static enum reading `UserDefaults`. Not injectable or testable. |
| **Tight coupling** | `StreamClient` reads `EndpointStorage` directly. `WorkoutSessionManager` owns `StreamClient` as a stored property. |
| **No schema concept** | The "schema" is implicit — whatever properties `WorkoutMetrics` has. There's no way for an endpoint to say "I only want HR and distance." |

---

## 2. Target Architecture

### 2.1 Conceptual Model

```
                        ┌──────────────────────┐
                        │   Remote Endpoint    │
                        │                      │
                        │  GET /schema         │
                        │  → returns desired   │
                        │    metric list       │
                        │                      │
                        │  POST /metrics       │
                        │  ← receives matching │
                        │    data              │
                        └──────────┬───────────┘
                                   │
                          schema request
                                   │
              ┌────────────────────▼─────────────────────┐
              │         FitnessStreamSDK                 │
              │                                          │
              │  ┌─────────────┐   ┌──────────────────┐  │
              │  │MetricRegistry│   │SchemaResolver   │  │
              │  │(what app CAN │◄──│(negotiate)      │  │
              │  │ provide)     │   └────────┬─────────┘  │
              │  └──────┬──────┘            │            │
              │         │            resolved schema     │
              │         ▼                   │            │
              │  ┌──────────────┐  ┌───────▼──────────┐  │
              │  │MetricCollector│  │StreamTransport  │  │
              │  │(dynamic HK   │──│(POST payloads   │  │
              │  │ queries)     │  │ matching schema) │  │
              │  └──────────────┘  └──────────────────┘  │
              │                                          │
              │  ┌──────────────────────────────────────┐ │
              │  │MetricCatalog (static)               │ │
              │  │ All Apple HK workout-time metrics    │ │
              │  │ with identifier, unit, aggregation   │ │
              │  └──────────────────────────────────────┘ │
              └──────────────────────────────────────────┘
                              ▲
                              │ import via SPM
                              │
              ┌───────────────┴───────────────────────┐
              │     Host App                           │
              │  (FitnessStream or any app)            │
              │  - registers HK metrics                │
              │  - registers custom metrics             │
              │  - pushes custom values during workout  │
              │  - provides HKHealthStore               │
              │  - calls sdk.startStreaming()           │
              └────────────────────────────────────────┘
```

### 2.2 Key Concepts

**MetricDescriptor** — describes a single metric and how it's sourced:

```swift
struct MetricDescriptor: Codable, Hashable {
    let identifier: String       // e.g. "heart_rate" or "current_exercise"
    let source: MetricSource     // where the value comes from
    let valueType: ValueType     // what shape the value takes
}

enum MetricSource: Codable, Hashable {
    case healthKit(hkIdentifier: String, unit: String, aggregation: Aggregation)
    case computed           // SDK-derived (pace, HR zone)
    case location           // CoreLocation
    case custom             // host app provides values directly
}

enum Aggregation: String, Codable { case latest, cumulative, average }

enum ValueType: String, Codable { case double, int, string, bool, object }
```

The `source` discriminator is what makes the system extensible. HK metrics are auto-collected by the SDK. Custom metrics are **pushed by the host app** — the SDK includes them in snapshots but never tries to query HealthKit for them.

**MetricCatalog** — the static, exhaustive list of HealthKit workout metrics the SDK can auto-collect. This is the hard boundary for HK-sourced schema entries. Custom metrics are NOT in the catalog — they live only in the registry.

**MetricRegistry** — the combined set of what the host app has registered as available. Contains two buckets:
1. **HK / computed / location metrics** — subset of the catalog the app opted into
2. **Custom metrics** — app-defined, with identifier + value type + an optional JSON Schema for validation

**SchemaDefinition** — a named list of metric identifiers an endpoint wants. The endpoint doesn't need to know whether a metric is HK-sourced or custom — it just lists identifiers:

```json
{
  "schema_version": "1.0",
  "name": "cycling-overlay",
  "metrics": [
    { "identifier": "heart_rate" },
    { "identifier": "active_energy_kcal" },
    { "identifier": "distance_meters" },
    { "identifier": "cadence" },
    { "identifier": "current_exercise" },
    { "identifier": "segment_reps" }
  ],
  "meta_fields": ["workout_type", "elapsed_seconds", "timestamp"]
}
```

Here `heart_rate` through `cadence` are HK catalog metrics; `current_exercise` and `segment_reps` are custom metrics the app registered. The endpoint schema treats them uniformly.

**Resolved Schema** — `registry ∩ requested`. If the endpoint asks for `cadence` but the app didn't register it, `cadence` is excluded. If it asks for `current_exercise` and the app registered that custom metric, it's included. The SDK reports what was dropped so the endpoint can degrade gracefully.

---

## 3. Apple HealthKit Workout Metric Catalog

These are the `HKQuantityType` identifiers available during a live `HKWorkoutSession`. This is the universe of metrics external schemas can reference.

| SDK Identifier | HKQuantityType Identifier | Unit | Aggregation | Currently Used |
|---|---|---|---|---|
| `heart_rate` | `heartRate` | count/min | latest | Yes |
| `active_energy_kcal` | `activeEnergyBurned` | kcal | cumulative | Yes |
| `distance_meters` | `distanceWalkingRunning` | m | cumulative | Yes |
| `distance_cycling_meters` | `distanceCycling` | m | cumulative | Yes |
| `step_count` | `stepCount` | count | cumulative | Partial (watch only) |
| `cadence` | `cyclingCadence` | count/min | latest | No |
| `cycling_power` | `cyclingPower` | W | latest | No |
| `cycling_speed` | `cyclingSpeed` | m/s | latest | No |
| `running_power` | `runningPower` | W | latest | No |
| `running_speed` | `runningSpeed` | m/s | latest | No |
| `running_stride_length` | `runningStrideLength` | m | latest | No |
| `running_vertical_oscillation` | `runningVerticalOscillation` | cm | latest | No |
| `running_ground_contact_time` | `runningGroundContactTime` | ms | latest | No |
| `swimming_stroke_count` | `swimmingStrokeCount` | count | cumulative | No |
| `distance_swimming` | `distanceSwimming` | m | cumulative | No |
| `vo2_max` | `vo2Max` | mL/kg/min | latest | No |
| `respiratory_rate` | `respiratoryRate` | count/min | latest | No |

**Computed / non-HK metrics** the SDK can also provide:

| SDK Identifier | Source | Currently Used |
|---|---|---|
| `pace_min_per_km` | derived from elapsed + distance | Yes |
| `heart_rate_zone` | formula on HR | Yes |
| `latitude` | CoreLocation | Yes |
| `longitude` | CoreLocation | Yes |
| `elevation_meters` | CoreLocation | Yes |

External schemas can request any of these. The SDK validates each requested identifier against the catalog and rejects unknown ones.

---

## 4. Custom Metrics (App-Defined)

Custom metrics let the host app attach **any data** to the streaming payload beyond what HealthKit or CoreLocation provide. The SDK doesn't collect these — the app pushes values, and the SDK includes them in snapshots and schema negotiation.

### 4.1 Registration API

```swift
// Simple key-value (most common)
sdk.registerCustom(identifier: "current_exercise", valueType: .string)
sdk.registerCustom(identifier: "segment_reps", valueType: .int)
sdk.registerCustom(identifier: "exercise_load_lb", valueType: .double)

// Nested object — for structured data
sdk.registerCustom(
    identifier: "segment_info",
    valueType: .object,
    schema: [
        "exercise_name": .string,
        "reps": .int,
        "load_lb": .double,
        "segment_index": .int
    ]
)

// Boolean flag
sdk.registerCustom(identifier: "is_rest_period", valueType: .bool)
```

Each `registerCustom` call adds a `MetricDescriptor` with `source: .custom` to the registry. The identifier namespace is flat and shared with HK metrics — the SDK rejects registration of an identifier that collides with a catalog entry (you can't register a custom `"heart_rate"`).

### 4.2 Pushing Values

During a workout, the app pushes custom values at any time:

```swift
sdk.setCustomValue(.string("Bench Press"), for: "current_exercise")
sdk.setCustomValue(.int(12), for: "segment_reps")
sdk.setCustomValue(.double(135.0), for: "exercise_load_lb")

// Or push a structured object
sdk.setCustomValue(.object([
    "exercise_name": .string("Bench Press"),
    "reps": .int(12),
    "load_lb": .double(135.0),
    "segment_index": .int(3)
]), for: "segment_info")
```

On the next tick, the snapshot includes these alongside HK metrics:

```json
{
  "timestamp": "2026-04-15T12:30:45Z",
  "elapsed_seconds": 845,
  "workout_type": "HIIT",
  "values": {
    "heart_rate": 148.0,
    "active_energy_kcal": 285.0,
    "current_exercise": "Bench Press",
    "segment_reps": 12,
    "exercise_load_lb": 135.0,
    "segment_info": {
      "exercise_name": "Bench Press",
      "reps": 12,
      "load_lb": 135.0,
      "segment_index": 3
    }
  }
}
```

### 4.3 Schema Negotiation with Custom Metrics

The negotiation flow doesn't change — it just searches a wider pool:

```
Endpoint requests:         ["heart_rate", "current_exercise", "mood_score"]
                                 │                  │               │
Catalog lookup (HK):       ✅ found             ❌ skip          ❌ skip
Registry lookup (custom):     —                 ✅ found         ❌ not registered
                                 │                  │               │
Result:                    resolved            resolved         dropped
                                                              (not_registered)
```

The resolver checks the catalog first (for HK/computed/location metrics), then falls through to the custom registry. An identifier is only rejected if it's in **neither**.

This means an endpoint can define a schema mixing HK and custom identifiers freely. The endpoint doesn't need to know the metric source — it just says "give me these fields." The SDK figures out which ones it can satisfy.

### 4.4 Validation

- **Namespace collisions:** `registerCustom("heart_rate", ...)` throws — can't shadow a catalog identifier.
- **Type mismatch:** If the endpoint schema specifies a `value_type` hint and it doesn't match the registered type, the SDK logs a warning but still resolves (the app is authoritative on its own custom types).
- **Object schema validation:** If the custom metric was registered with a nested schema, `setCustomValue` validates the object's keys and types at runtime in debug builds and logs mismatches.
- **Unregistered push:** `setCustomValue` for an identifier that wasn't registered is a no-op with a warning log.

### 4.5 Use Cases

| Custom Metric | Value Type | Example Use |
|---|---|---|
| `current_exercise` | string | Segment-aware workout overlays |
| `segment_reps` | int | Rep counter display |
| `exercise_load_lb` | double | Weight tracking |
| `segment_info` | object | Structured segment data for rich overlays |
| `is_rest_period` | bool | Toggle overlay styling during rest |
| `user_note` | string | Freeform annotation (voice-to-text, etc.) |
| `mood_score` | int | RPE or subjective effort rating |
| `equipment_id` | string | Gym machine identifier (NFC/BLE) |
| `custom_zone` | object | App-specific training zone with thresholds |

---

## 5. Schema Negotiation Protocol

### 5.1 Flow

```
Host App                  SDK                         Endpoint
   │                       │                             │
   │  register(HK metrics) │                             │
   │  registerCustom(...)  │                             │
   │──────────────────────>│                             │
   │                       │                             │
   │  configure(endpoint)  │                             │
   │──────────────────────>│   GET /schema               │
   │                       │────────────────────────────>│
   │                       │   SchemaDefinition          │
   │                       │<────────────────────────────│
   │                       │                             │
   │                       │ for each requested metric:  │
   │                       │  1. check HK catalog        │
   │                       │  2. check custom registry   │
   │                       │  3. reject if in neither    │
   │                       │                             │
   │  onSchemaResolved     │                             │
   │  (resolved, dropped)  │   POST /schema/ack          │
   │<──────────────────────│────────────────────────────>│
   │                       │   { resolved, dropped }     │
   │                       │                             │
   │  startStreaming()     │                             │
   │──────────────────────>│   POST /metrics (loop)      │
   │                       │   (HK auto + custom pushed) │
   │  setCustomValue(...)  │────────────────────────────>│
   │──────────────────────>│                             │
```

### 5.2 Negotiation Rules

1. **In HK catalog and registered** → resolved. HK queries created dynamically.
2. **In HK catalog but not registered** → rejected with reason `"not_registered"`. Host app didn't opt in or lacks authorization.
3. **Not in HK catalog, but registered as custom** → resolved. SDK will include the app-pushed value.
4. **Not in HK catalog and not registered as custom** → rejected with reason `"not_registered"`. The endpoint asked for something the app doesn't provide.
5. **Meta fields** (`workout_type`, `elapsed_seconds`, `timestamp`) → always included, not negotiable.

### 5.3 Fallback

If `GET /schema` returns 404 or the endpoint doesn't support schema negotiation, the SDK falls back to streaming all registered metrics (current behavior, just dynamic instead of hardcoded).

---

## 6. SDK Public API (Swift)

```swift
import FitnessStreamSDK

// 1. Create an instance with your HealthKit store
let sdk = FitnessStreamEngine(healthStore: myHealthStore)

// 2. Register HK metrics this app can provide
sdk.register(metrics: [.heartRate, .activeEnergy, .distance, .pace, .location])

// 3. Register custom metrics (app-defined, any shape)
sdk.registerCustom(identifier: "current_exercise", valueType: .string)
sdk.registerCustom(identifier: "segment_reps", valueType: .int)
sdk.registerCustom(identifier: "segment_info", valueType: .object, schema: [
    "exercise_name": .string, "reps": .int, "load_lb": .double
])

// 4. Configure a streaming endpoint (triggers schema negotiation)
let endpoint = StreamEndpoint(
    url: URL(string: "https://my-server.com/metrics")!,
    schemaURL: URL(string: "https://my-server.com/schema"),  // optional
    apiKey: "sk-...",
    frequency: .seconds(5)
)

sdk.configure(endpoint: endpoint) { result in
    switch result {
    case .resolved(let schema):
        print("Streaming \(schema.metrics.count) metrics")
        print("Dropped: \(schema.dropped)")
    case .fallback(let reason):
        print("No schema negotiation: \(reason), streaming all registered")
    case .failure(let error):
        print("Configuration failed: \(error)")
    }
}

// 5. Start/stop with a workout configuration
let config = HKWorkoutConfiguration()
config.activityType = .running
config.locationType = .outdoor

try sdk.startStreaming(configuration: config)

// 6. Push custom values during the workout
sdk.setCustomValue(.string("Squats"), for: "current_exercise")
sdk.setCustomValue(.int(10), for: "segment_reps")
sdk.setCustomValue(.object([
    "exercise_name": .string("Squats"),
    "reps": .int(10),
    "load_lb": .double(185.0)
]), for: "segment_info")

// later...
sdk.pauseStreaming()
sdk.resumeStreaming()
sdk.stopStreaming()

// 7. Delegate for events
sdk.delegate = self  // FitnessStreamDelegate
```

### Delegate Protocol

```swift
protocol FitnessStreamDelegate: AnyObject {
    func engine(_ engine: FitnessStreamEngine, didCollect snapshot: MetricSnapshot)
    func engine(_ engine: FitnessStreamEngine, didStreamTo endpoint: StreamEndpoint, statusCode: Int)
    func engine(_ engine: FitnessStreamEngine, didFailWith error: FitnessStreamError)
    func engine(_ engine: FitnessStreamEngine, didChangeState state: StreamState)
}
```

### MetricSnapshot (replaces WorkoutMetrics)

```swift
struct MetricSnapshot: Codable {
    let timestamp: Date
    let elapsedSeconds: TimeInterval
    let workoutType: String
    let values: [String: MetricValue]  // keyed by SDK identifier
}

indirect enum MetricValue: Codable, Equatable {
    case double(Double)
    case int(Int)
    case string(String)
    case bool(Bool)
    case object([String: MetricValue])
}
```

`MetricValue` is `indirect` to support nested objects. The `Codable` conformance serializes each case to its natural JSON type — numbers, strings, booleans, and nested objects pass through without wrapper keys.

JSON output becomes dynamic, mixing HK and custom metrics uniformly:

```json
{
  "timestamp": "2026-04-15T12:30:45Z",
  "elapsed_seconds": 845,
  "workout_type": "HIIT",
  "values": {
    "heart_rate": 148.0,
    "active_energy_kcal": 285.0,
    "distance_meters": 4200.0,
    "pace_min_per_km": 5.72,
    "current_exercise": "Squats",
    "segment_reps": 10,
    "segment_info": {
      "exercise_name": "Squats",
      "reps": 10,
      "load_lb": 185.0
    }
  }
}
```

The endpoint sees a flat `values` dictionary. It doesn't know or care which values came from HealthKit queries and which the app injected — they're all just keyed values in the snapshot.

---

## 7. Distribution & Vending Strategy

### 7.1 How consumers install the SDK

The SDK ships as a **Swift Package** — the iOS equivalent of an npm package. No special marketplace submission is needed (unlike App Store apps). Distribution is via a Git repo URL.

**Consumer workflow (analogous to npm):**

| Step | npm equivalent | Swift/Xcode equivalent |
|---|---|---|
| Add dependency | `npm install fitness-stream-sdk` | Xcode → File → Add Package → paste repo URL. Or add to `Package.swift`: `.package(url: "https://github.com/…", from: "1.0.0")` |
| Import | `import { StreamEngine } from '...'` | `import FitnessStreamCore` |
| Use | Instantiate classes, call methods | Same — create engine, register, stream |
| Version resolution | `package-lock.json` + semver | `Package.resolved` + semver (identical model) |

### 7.2 Distribution channels

| Channel | Role | Priority |
|---|---|---|
| **GitHub repo + SPM** | Primary distribution. Developers add the URL, Xcode resolves versions from git tags. This is the npm of iOS. | Required |
| **Swift Package Index** (swiftpackageindex.com) | Discovery catalog — indexes public SPM packages, shows platform/Swift version compatibility badges. Like npmjs.com search. | List after v1 |
| **CocoaPods** | Legacy centralized registry (`Podfile` ≈ `package.json`). Some large companies still use it. | Optional, if adoption demands it |
| **Pre-built XCFramework** | Binary distribution for consumers who can't/won't build from source. Common for commercial SDKs (Stripe, Firebase). | Phase 3 |

**No App Store submission** is needed. SDKs are developer tools, not user-facing apps. The App Store only applies to the final app that embeds the SDK.

### 7.3 Multi-product package (Core + UI)

iOS SDKs commonly ship both business logic and optional UI components in the same package, split into separate importable products. This is how Stripe, Firebase, RevenueCat, and MapKit work.

```swift
// Package.swift
let package = Package(
    name: "FitnessStreamSDK",
    platforms: [.iOS(.v16), .watchOS(.v9)],
    products: [
        // Core — streaming engine, schema negotiation, no UI
        .library(name: "FitnessStreamCore", targets: ["FitnessStreamCore"]),

        // UI — optional SwiftUI components for metric display
        .library(name: "FitnessStreamUI", targets: ["FitnessStreamUI"]),
    ],
    targets: [
        .target(name: "FitnessStreamCore"),
        .target(name: "FitnessStreamUI", dependencies: ["FitnessStreamCore"]),
        .testTarget(name: "FitnessStreamCoreTests", dependencies: ["FitnessStreamCore"]),
        .testTarget(name: "FitnessStreamUITests", dependencies: ["FitnessStreamUI"]),
    ]
)
```

**Consumer chooses what to import:**

```swift
// App that only wants streaming (headless / custom UI)
import FitnessStreamCore

// App that also wants pre-built widgets
import FitnessStreamCore
import FitnessStreamUI
```

### 7.4 What goes in each product

**FitnessStreamCore** (business logic — no UIKit/SwiftUI dependency):

- `FitnessStreamEngine` — main coordinator
- `MetricCatalog`, `MetricDescriptor`, `MetricValue` — schema primitives
- `MetricRegistry`, `SchemaResolver`, `SchemaDefinition` — negotiation
- `MetricCollector`, `CustomMetricStore`, `LocationCollector` — data collection
- `StreamTransport`, `HTTPPostTransport`, `SchemaFetcher` — networking
- `StreamEndpoint`, `StreamState`, `FitnessStreamDelegate` — configuration & events

**FitnessStreamUI** (optional — depends on Core):

A single **streaming configuration panel** — everything a user needs to set up, test, and control the streaming connection. Designed to drop into any app as a pushed view, sheet, or tab.

- `StreamConfigView` — the main view. A SwiftUI `Form` containing all configuration sections below. Host app presents it however they want (`NavigationLink`, `.sheet`, tab, etc.)
- **Endpoint section** — URL text field, API key (secure field), connection test button with status indicator (spinner → green check / red X)
- **Streaming controls** — enable/disable toggle, interval picker (1–30s slider or stepper)
- **Metric toggles** — list of all registered metrics (HK + custom) with on/off switches. Grouped by source (e.g. "Health Metrics", "Location", "Custom"). Shows which metrics the endpoint schema requested vs. what's available.
- **Schema status** — after negotiation, shows resolved metrics (checkmark) and dropped metrics (with reason). Collapsed by default, expandable.

The view reads and writes to the `FitnessStreamEngine` instance passed in via the environment or initializer. No global state, no singletons.

```swift
// Host app drops it in wherever makes sense:
NavigationLink("Stream Settings") {
    StreamConfigView(engine: sdk)
}

// Or as a sheet:
.sheet(isPresented: $showSettings) {
    StreamConfigView(engine: sdk)
}
```

Styled with system defaults (adapts to light/dark, Dynamic Type) but customizable via standard SwiftUI modifiers. No opinionated colors or branding.

### 7.5 Versioning & release strategy

| Stage | Version | What ships |
|---|---|---|
| **Local package** | `0.1.0` | Folder inside this repo. FitnessStream app imports it via relative path. Validates the API. |
| **Standalone repo** | `0.9.0` | Extracted to its own GitHub repo. Tagged pre-release. Invited testers. |
| **Public release** | `1.0.0` | Listed on Swift Package Index. README with integration guide, example app, API docs. |
| **Binary framework** | `1.x` | Optional: publish pre-built `XCFramework` as a GitHub Release asset for consumers who want faster builds. |

### 7.6 iOS SDK norms this follows

| Practice | Status | Notes |
|---|---|---|
| SPM as primary distribution | Yes | Industry standard since Xcode 11 (2019). CocoaPods/Carthage are legacy. |
| Separate Core/UI products | Yes | Matches Stripe, Firebase, RevenueCat patterns. Consumers import only what they need. |
| Zero third-party dependencies | Yes | Core has no deps beyond Apple frameworks (HealthKit, CoreLocation, Foundation). UI depends only on SwiftUI. Critical for adoption — devs avoid SDKs with transitive dependency trees. |
| Minimum deployment target | iOS 16 / watchOS 9 | Covers 95%+ of active devices. Uses modern Swift concurrency. |
| Source distribution (not binary-only) | Yes initially | Builds trust — devs can audit the code. Binary XCFramework offered later as an optimization. |
| DocC documentation | Phase 3 | Apple's native doc format, integrated into Xcode. Equivalent to JSDoc/TypeDoc. |
| Example app in repo | Phase 3 | Standard practice — a minimal app demonstrating integration. |

---

## 8. Package Structure

```
FitnessStreamSDK/
├── Package.swift                              // multi-product: Core + UI
│
├── Sources/
│   ├── FitnessStreamCore/
│   │   ├── FitnessStreamEngine.swift          // main entry point
│   │   ├── FitnessStreamDelegate.swift        // delegate protocol
│   │   ├── StreamState.swift                  // state enum
│   │   │
│   │   ├── Catalog/
│   │   │   ├── MetricCatalog.swift            // static HK metric definitions
│   │   │   ├── MetricDescriptor.swift         // descriptor model + MetricSource enum
│   │   │   ├── MetricValue.swift              // indirect enum (double/int/string/bool/object)
│   │   │   └── ComputedMetrics.swift          // pace, HR zone, location
│   │   │
│   │   ├── Schema/
│   │   │   ├── SchemaDefinition.swift         // Codable model for GET response
│   │   │   ├── SchemaResolver.swift           // (catalog ∪ custom registry) ∩ requested
│   │   │   ├── ResolvedSchema.swift           // result with resolved + dropped
│   │   │   └── MetricRegistry.swift           // HK registrations + custom registrations
│   │   │
│   │   ├── Collection/
│   │   │   ├── MetricCollector.swift           // dynamic HK query creation
│   │   │   ├── MetricSnapshot.swift            // timestamped values dict
│   │   │   ├── CustomMetricStore.swift         // holds app-pushed custom values
│   │   │   ├── LocationCollector.swift         // CoreLocation wrapper
│   │   │   └── ComputedMetricEngine.swift      // derived values (pace, zones)
│   │   │
│   │   └── Transport/
│   │       ├── StreamEndpoint.swift            // endpoint config model
│   │       ├── StreamTransport.swift           // protocol for pluggable transports
│   │       ├── HTTPPostTransport.swift         // current POST-based transport
│   │       └── SchemaFetcher.swift             // GET /schema + ACK
│   │
│   └── FitnessStreamUI/
│       ├── StreamConfigView.swift             // main config panel (SwiftUI Form)
│       ├── EndpointSection.swift              // URL, API key, test connection
│       ├── StreamControlSection.swift         // enable/disable, interval picker
│       ├── MetricToggleSection.swift          // per-metric on/off, grouped by source
│       ├── SchemaStatusSection.swift          // resolved/dropped after negotiation
│       └── ConnectionTestIndicator.swift      // spinner → check/X for ping result
│
├── Tests/
│   ├── FitnessStreamCoreTests/
│   │   ├── SchemaResolverTests.swift
│   │   ├── MetricCatalogTests.swift
│   │   ├── MetricCollectorTests.swift
│   │   └── HTTPPostTransportTests.swift
│   └── FitnessStreamUITests/
│       └── MetricCardViewTests.swift
│
└── Example/                                    // minimal integration demo app
    └── ExampleApp.xcodeproj
```

Starts as a **local Swift Package** (folder in this repo), then extracted to a standalone GitHub repo for public distribution.

---

## 9. Implementation Phases

### Phase 1: Extract & Abstract (no behavior change)

**Goal:** Pull streaming logic out of the app into SDK boundaries without changing what the app does.

| Step | Work | Files touched |
|------|------|---------------|
| 1a | Create SPM package skeleton with `Package.swift` | New: `FitnessStreamSDK/` |
| 1b | Define `MetricDescriptor` with `MetricSource` enum (.healthKit, .computed, .location, .custom), `MetricCatalog` with all HK workout metrics | New: Catalog/ |
| 1c | Define `MetricValue` as indirect enum (double/int/string/bool/object). Move `WorkoutMetrics` → `MetricSnapshot` with `[String: MetricValue]` dictionary | New: Catalog/MetricValue.swift, Collection/MetricSnapshot.swift |
| 1d | Extract `StreamClient` → `HTTPPostTransport` conforming to `StreamTransport` protocol | New: Transport/ |
| 1e | Extract HK query logic from `WorkoutSessionManager.startQueries()` → `MetricCollector` | New: Collection/MetricCollector.swift |
| 1f | Extract `LocationManager` → `LocationCollector` (already nearly standalone) | New: Collection/LocationCollector.swift |
| 1g | Wire `FitnessStreamEngine` as the coordinator; app creates and configures it instead of owning `StreamClient` directly | New: FitnessStreamEngine.swift |
| 1h | Update `WorkoutSessionManager` to use the SDK. Remove `StreamClient` property, use engine. | Modified: WorkoutSessionManager.swift |
| 1i | Verify existing behavior is identical (manual test: start workout, see POST data) | — |

### Phase 2: Schema Negotiation

**Goal:** SDK can fetch a schema from an endpoint and dynamically decide which metrics to collect.

| Step | Work |
|------|------|
| 2a | Define `SchemaDefinition` Codable model |
| 2b | Implement `SchemaFetcher` (GET + parse + ACK) |
| 2c | Implement `MetricRegistry` with two buckets: HK registrations + custom registrations. `registerCustom()` API with namespace collision guard |
| 2c′ | Implement `CustomMetricStore` — thread-safe store for app-pushed values, merged into snapshots on each tick |
| 2d | Implement `SchemaResolver` — two-tier lookup: catalog then custom registry. `(catalog ∪ custom) ∩ requested → resolved + dropped` |
| 2e | `MetricCollector` takes a `ResolvedSchema` and creates only the needed HK queries |
| 2f | `HTTPPostTransport` serializes only resolved metric keys |
| 2g | Fallback path: no schema URL → stream all registered metrics |
| 2h | Update server (`local/server.js`) to serve `GET /schema` with a configurable definition |
| 2i | Update TypeScript types to handle dynamic `values` dict |

### Phase 3: UI Product & Polish

**Goal:** Ship `FitnessStreamUI`, make the SDK production-ready, and prepare for public distribution.

| Step | Work |
|------|------|
| 3a | Split `Package.swift` into two products: `FitnessStreamCore` + `FitnessStreamUI` |
| 3b | Build `StreamConfigView` — SwiftUI Form with endpoint, controls, metric toggles, schema status sections |
| 3c | Build `ConnectionTestIndicator` — POST a ping to the endpoint URL, show spinner → success/failure |
| 3d | Build `MetricToggleSection` — lists all registered metrics (HK + custom) grouped by source, with on/off switches tied to the engine's registry |
| 3e | `StreamTransport` protocol with async/callback variants; allow WebSocket, gRPC, etc. |
| 3f | Schema caching (don't re-fetch every session; honor Cache-Control / ETag) |
| 3g | Retry / backoff for transport failures |
| 3h | Combine/AsyncSequence publisher for metric snapshots (modern Swift API) |
| 3i | Watch support: `MetricCollector` variant using `HKLiveWorkoutBuilder` stats |
| 3j | Unit tests for schema resolver, catalog validation, snapshot encoding, UI snapshot tests |
| 3k | Example app in `Example/` demonstrating Core-only and Core+UI integration |
| 3l | DocC documentation on all public API |

### Phase 4: Public Distribution

**Goal:** Extract to standalone repo, publish, and list for discovery.

| Step | Work |
|------|------|
| 4a | Create standalone GitHub repo `FitnessStreamSDK` |
| 4b | Tag `1.0.0`, create GitHub Release |
| 4c | Submit to Swift Package Index for discovery |
| 4d | Write integration guide (README + DocC) |
| 4e | Optional: build + attach `XCFramework` binary to release for faster consumer builds |

---

## 10. Schema Definition Spec

### Endpoint serves `GET /schema`

```json
{
  "schema_version": "1.0",
  "name": "hiit-overlay",
  "description": "Metrics for a HIIT workout stream overlay",
  "metrics": [
    {
      "identifier": "heart_rate",
      "required": true
    },
    {
      "identifier": "active_energy_kcal",
      "required": false
    },
    {
      "identifier": "distance_meters",
      "required": false
    },
    {
      "identifier": "current_exercise",
      "required": true,
      "value_type": "string"
    },
    {
      "identifier": "segment_reps",
      "required": false,
      "value_type": "int"
    },
    {
      "identifier": "segment_info",
      "required": false,
      "value_type": "object"
    }
  ],
  "meta_fields": ["workout_type", "elapsed_seconds", "timestamp"]
}
```

- `required: true` means the endpoint cannot function without this metric. If the SDK can't provide it, the entire schema is rejected and `configure()` returns `.failure`.
- `required: false` means best-effort — stream it if available, omit if not.
- `value_type` is an optional hint. For HK catalog metrics the SDK already knows the type. For custom metrics it's informational — the app's registration is authoritative.
- `meta_fields` are always present; listing them is informational.
- The endpoint doesn't need to distinguish HK vs. custom metrics. It just lists identifiers.

### SDK responds `POST /schema/ack`

```json
{
  "schema_version": "1.0",
  "status": "resolved",
  "resolved_metrics": [
    { "identifier": "heart_rate", "source": "healthkit" },
    { "identifier": "active_energy_kcal", "source": "healthkit" },
    { "identifier": "current_exercise", "source": "custom" },
    { "identifier": "segment_reps", "source": "custom" },
    { "identifier": "segment_info", "source": "custom" }
  ],
  "dropped_metrics": [
    { "identifier": "distance_meters", "reason": "not_registered" }
  ],
  "device": "iPhone",
  "sdk_version": "1.0.0"
}
```

The ACK includes `source` so the endpoint knows which metrics are auto-collected (reliable cadence) vs. app-pushed (dependent on the host app updating values).

---

## 11. Migration Path for Current App

The FitnessStream app becomes the first consumer of the SDK. Migration is incremental:

| Current Code | Becomes |
|---|---|
| `WorkoutMetrics` struct | `MetricSnapshot` (SDK Core) |
| `StreamClient` class | `HTTPPostTransport` (SDK Core) |
| `EndpointStorage` URL/key/freq | `StreamEndpoint` (SDK Core); toggles become registry |
| `WorkoutSessionManager.startQueries()` | `MetricCollector.start(schema:)` (SDK Core) |
| `WorkoutSessionManager.filteredMetrics()` | Automatic — only resolved metrics are collected |
| `EndpointStorage` per-field toggles | Replaced by schema negotiation or explicit `register()` calls |
| `LocationManager` | `LocationCollector` (SDK Core), same logic |
| `StreamSettingsViewController` (UIKit) | `StreamConfigView` (SDK UI) — drop-in SwiftUI replacement |

`WorkoutSessionManager` shrinks to: HK session lifecycle (start/pause/end), segment tracking, and watch coordination. It delegates all metric collection and streaming to the SDK engine.

The current `StreamSettingsViewController` (148 lines of UIKit) gets replaced by a single line: `StreamConfigView(engine: sdk)`. The FitnessStream app can present it as a `UIHostingController` wrapping the SwiftUI view, or migrate the settings screen to SwiftUI entirely.

The overlay TypeScript code changes from a flat interface to:

```typescript
type MetricValue = number | string | boolean | { [key: string]: MetricValue };

interface MetricSnapshot {
  timestamp: string;
  elapsed_seconds: number;
  workout_type: string;
  values: Record<string, MetricValue>;
}
```

Overlays read `snapshot.values.heart_rate` instead of `snapshot.heart_rate`. Custom metrics are accessed the same way: `snapshot.values.current_exercise`, `snapshot.values.segment_info.reps`. A migration shim can flatten the snapshot for backward compat during transition.

---

## 12. Risks & Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| HealthKit authorization is per-app, not per-SDK | SDK can't force auth; host app must request it | SDK provides a helper that returns the `Set<HKObjectType>` needed for the registered metrics; host app calls `requestAuthorization` |
| Watch `HKLiveWorkoutBuilder` stats API differs from phone anchored queries | Two collection strategies | `MetricCollector` protocol with `PhoneMetricCollector` and `WatchMetricCollector` implementations |
| Dynamic `values` dict loses type safety for overlay consumers | TypeScript `Record<string, number>` is loose | Generate typed interfaces from schema definitions; provide a `narrowMetrics()` helper |
| Schema endpoint unavailable at workout start | Blocks streaming | Aggressive timeout (3s) + fallback to cached schema or "stream all registered" |
| Expanding the catalog for new Apple APIs (e.g., future HK types) | Requires SDK update | Catalog is a single file; new descriptors are additive, never breaking |
| Breaking change if we move from flat JSON to nested `values` | Existing server/overlay code breaks | Phase 1 ships a flat-compat serialization mode; nested is opt-in until overlays migrate |
| Custom metric values are app-pushed, not auto-collected | Stale or missing values if app forgets to update | SDK marks custom values with `last_updated` internally; optionally emits a warning if a custom value hasn't been refreshed within N ticks |
| Custom object schemas can be arbitrarily complex | Large payloads, hard to validate | Enforce a max nesting depth (e.g. 3 levels) and max object size at registration time |

---

## 13. Open Questions

1. **Should the SDK own the `HKWorkoutSession`?** Currently `WorkoutSessionManager` owns it. If the SDK owns it, the API is simpler (`sdk.startWorkout(config:)`) but less flexible for apps that need custom session management (segments, custom events). **Recommendation:** SDK does NOT own the session. It takes a running session (or just a start date + config) and attaches its queries.

2. **Multi-endpoint streaming?** Should the SDK support streaming to multiple endpoints simultaneously (each with its own schema)? Architecturally straightforward — `FitnessStreamEngine` holds an array of `(endpoint, resolvedSchema, transport)` tuples. **Recommendation:** Design for it, implement single-endpoint first.

3. **Bidirectional communication?** Could an endpoint send commands back (pause, mark lap)? Out of scope for v1 but the transport protocol should be extensible. **Recommendation:** Note in the `StreamTransport` protocol that a future `receive()` method may be added.

4. **Payload format flexibility?** Some endpoints may want Protobuf, MessagePack, or flat CSV instead of JSON. **Recommendation:** `StreamTransport` protocol is format-agnostic — `HTTPPostTransport` encodes JSON, another transport could encode differently.

5. **Custom metric discovery?** Should the SDK expose a `GET /capabilities` endpoint (or include it in the ACK) listing all registered custom metrics so an endpoint author can discover what's available before writing a schema? **Recommendation:** Include the full registry (HK + custom, with value types) in the `/schema/ack` response. Endpoint authors can hit the ACK without a schema request to discover capabilities.

6. **Custom metric lifecycle?** Should custom values persist across pause/resume, or should the SDK clear them? What about values that are only relevant per-segment? **Recommendation:** Custom values persist by default. The app can call `sdk.clearCustomValue(for: "segment_reps")` when a segment ends. The SDK should also support `setCustomValue(..., ttl: .seconds(30))` for auto-expiring values.

---

## 14. Success Criteria

- [ ] A third-party app can `import FitnessStreamSDK`, register metrics, point at an endpoint, and stream workout data — without copying any FitnessStream app code
- [ ] An endpoint can define a schema, and the SDK only collects and sends the requested metrics
- [ ] Adding a new Apple HealthKit metric to the catalog requires exactly one `MetricDescriptor` addition — zero changes to the collection, transport, or serialization layers
- [ ] A host app can register custom metrics (string, int, double, bool, nested object) and push values that appear in the streamed payload alongside HK metrics
- [ ] Schema negotiation resolves both HK and custom identifiers uniformly — the endpoint doesn't need to know the source
- [ ] Namespace collisions between custom and catalog identifiers are rejected at registration time
- [ ] The existing FitnessStream app + local server + overlays work identically after migration to the SDK
- [ ] Schema negotiation gracefully degrades (404 → stream all; missing metrics → report dropped)
