import HealthKit
import CoreLocation
import FitnessStreamCore

enum WorkoutState {
    case notStarted, running, paused, ended
}

protocol WorkoutSessionDelegate: AnyObject {
    func workoutSession(_ manager: WorkoutSessionManager, didUpdateMetrics metrics: WorkoutMetrics)
    func workoutSession(_ manager: WorkoutSessionManager, didChangeState state: WorkoutState)
    func workoutSession(_ manager: WorkoutSessionManager, didFailWith error: Error)
    func workoutSession(_ manager: WorkoutSessionManager, didSaveWorkout success: Bool, error: Error?)
    func workoutSessionDidAdvanceHyroxStation(_ manager: WorkoutSessionManager)
}

final class WorkoutSessionManager: NSObject {

    let workoutType: WorkoutType
    let healthStore = HKHealthStore()
    weak var delegate: WorkoutSessionDelegate?

    private(set) var state: WorkoutState = .notStarted
    private(set) var metrics = WorkoutMetrics()

    private var session: HKWorkoutSession?
    private var workoutBuilder: HKWorkoutBuilder?
    private var startDate: Date?
    private var endDate: Date?

    /// SDK streaming engine — handles metric collection, schema, and transport.
    let streamEngine: FitnessStreamEngine

    private var updateTimer: Timer?

    private let notificationManager = WorkoutNotificationManager.shared
    private let watchSession = WatchSessionManager.shared

    /// Tracks which metric fields are currently being provided by the Apple Watch.
    private var watchProvidedMetrics: Set<String> = []

    // MARK: - Test workout segment tracking

    private var segmentTimer: Timer?
    private var currentSegmentStart: Date?
    private var segmentIndex: Int = 0

    private var isTestWorkout: Bool {
        workoutType.displayName == "Test"
    }

    // MARK: - Hyrox race tracking

    let hyroxTracker: HyroxRaceTracker?

    var isHyrox: Bool { hyroxTracker != nil }

    /// Shared configuration — the SDK's persisted state that StreamConfigView also reads/writes.
    static let sharedConfiguration = StreamConfiguration()

    init(workoutType: WorkoutType) {
        self.workoutType = workoutType
        self.hyroxTracker = workoutType.displayName == Hyrox.workoutDisplayName
            ? HyroxRaceTracker(plan: HyroxPlanStore.load())
            : nil
        self.streamEngine = FitnessStreamEngine(
            healthStore: HKHealthStore(),
            configuration: Self.sharedConfiguration
        )

        super.init()

        setupStreamEngine()
        watchSession.delegate = self
        metrics.workoutType = workoutType.displayName
        notificationManager.requestAuthorization()
    }

    private func setupStreamEngine() {
        streamEngine.register(metrics: [
            "heart_rate",
            "active_energy_kcal",
            workoutType.activityType == .cycling ? "distance_cycling_meters" : "distance_meters",
            "step_count",
            "pace_min_per_km",
            "heart_rate_zone",
            "latitude",
            "longitude",
            "elevation_meters",
        ])

        if isHyrox {
            // Custom metrics must be registered before the schema resolves and
            // force-toggled on: registerCustom never seeds metricToggles, and
            // un-toggled metrics are silently dropped from the payload.
            for (identifier, valueType) in HyroxRaceTracker.metricDescriptors {
                streamEngine.registerCustom(identifier: identifier, valueType: valueType)
                Self.sharedConfiguration.metricToggles[identifier] = true
            }
        }

        streamEngine.refreshEndpoint()
        streamEngine.collector.watchProvidedMetrics = watchProvidedMetrics
    }

    // MARK: - Authorization

    func requestAuthorization(completion: @escaping (Bool, Error?) -> Void) {
        let share: Set<HKSampleType> = [
            HKWorkoutType.workoutType(),
            HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.distanceWalkingRunning),
            HKQuantityType(.distanceCycling),
        ]
        let read: Set<HKObjectType> = [
            HKWorkoutType.workoutType(),
            HKQuantityType(.heartRate),
            HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.distanceWalkingRunning),
            HKQuantityType(.distanceCycling),
            HKQuantityType(.stepCount),
        ]
        healthStore.requestAuthorization(toShare: share, read: read, completion: completion)
    }

    // MARK: - Session lifecycle

    func startWorkout() {
        let config = HKWorkoutConfiguration()
        config.activityType = workoutType.activityType
        config.locationType = .outdoor

        do {
            session = try HKWorkoutSession(healthStore: healthStore, configuration: config)
            session?.delegate = self
        } catch {
            delegate?.workoutSession(self, didFailWith: error)
            return
        }

        let now = Date()
        startDate = now
        endDate = nil
        metrics.timestamp = now
        session?.startActivity(with: now)

        workoutBuilder = HKWorkoutBuilder(healthStore: healthStore, configuration: config, device: .local())
        workoutBuilder?.beginCollection(withStart: now) { _, _ in }

        watchProvidedMetrics.removeAll()
        streamEngine.collector.watchProvidedMetrics = watchProvidedMetrics

        streamEngine.refreshEndpoint()

        if streamEngine.configuration.streamEnabled {
            streamEngine.startStreaming(workoutType: workoutType.displayName, startDate: now)
        }

        startUpdateTimer()
        notificationManager.postWorkoutActive(name: workoutType.displayName, elapsed: 0)

        if let tracker = hyroxTracker {
            tracker.start(at: now)
            pushHyroxMetricValues(at: now)
            watchSession.sendWorkoutCommand(
                "start",
                workoutName: workoutType.displayName,
                extra: ["hyrox": tracker.watchPayload()]
            )
        } else {
            watchSession.sendWorkoutCommand("start", workoutName: workoutType.displayName)
        }

        state = .running
        delegate?.workoutSession(self, didChangeState: state)

        if isTestWorkout {
            segmentIndex = 0
            currentSegmentStart = now
            segmentTimer = Timer.scheduledTimer(withTimeInterval: 10.0, repeats: true) { [weak self] _ in
                self?.rotateSegment()
            }
        }
    }

    func pauseWorkout() {
        session?.pause()
        streamEngine.pauseStreaming()
        updateTimer?.invalidate()
        watchSession.sendWorkoutCommand("pause", workoutName: workoutType.displayName)
        state = .paused
        delegate?.workoutSession(self, didChangeState: state)
    }

    func resumeWorkout() {
        session?.resume()
        streamEngine.resumeStreaming()
        startUpdateTimer()
        watchSession.sendWorkoutCommand("resume", workoutName: workoutType.displayName)
        state = .running
        delegate?.workoutSession(self, didChangeState: state)
    }

    func endWorkout() {
        session?.end()
        streamEngine.stopStreaming()
        updateTimer?.invalidate()
        notificationManager.removeWorkoutNotification()
        watchSession.sendWorkoutCommand("end", workoutName: workoutType.displayName)
        watchProvidedMetrics.removeAll()

        endDate = Date()
        state = .ended
        delegate?.workoutSession(self, didChangeState: state)

        if isTestWorkout {
            segmentTimer?.invalidate()
            segmentTimer = nil
            finalizeCurrentSegment { [weak self] in
                self?.saveWorkoutToHealthKit()
            }
        } else if let tracker = hyroxTracker {
            if let split = tracker.finish(at: endDate ?? Date()) {
                addHyroxSegment(for: split) { [weak self] in
                    self?.saveWorkoutToHealthKit()
                }
            } else {
                saveWorkoutToHealthKit()
            }
        } else {
            saveWorkoutToHealthKit()
        }
    }

    // MARK: - Hyrox stations

    /// Advance the race to `targetIndex` (defaults to the next station).
    /// Idempotent — duplicate requests from watch retries are no-ops.
    func advanceHyroxStation(to targetIndex: Int? = nil) {
        guard let tracker = hyroxTracker, state == .running else { return }
        let now = Date()
        let target = targetIndex ?? tracker.currentIndex + 1

        guard let split = tracker.advance(to: target, at: now, distanceMeters: metrics.distanceMeters ?? 0)
        else { return }

        addHyroxSegment(for: split, completion: nil)
        pushHyroxMetricValues(at: now)

        watchSession.sendWorkoutCommand(
            "station",
            workoutName: workoutType.displayName,
            extra: ["hyrox": tracker.watchPayload()]
        )

        delegate?.workoutSessionDidAdvanceHyroxStation(self)
    }

    private func pushHyroxMetricValues(at now: Date) {
        guard let tracker = hyroxTracker else { return }
        let values = tracker.metricValues(at: now, distanceMeters: metrics.distanceMeters ?? 0)
        for (identifier, value) in values {
            streamEngine.setCustomValue(value, for: identifier)
        }
        // The custom store retains last-set values, so absent metrics must be
        // cleared or a finished run's pace would stream through the next station.
        if values["station_pace_min_per_km"] == nil {
            streamEngine.clearCustomValue(for: "station_pace_min_per_km")
        }
    }

    /// Record the completed station as an HKWorkoutActivity + segment event,
    /// mirroring the Test workout's segment pattern.
    private func addHyroxSegment(for split: HyroxRaceTracker.Split, completion: (() -> Void)?) {
        guard let builder = workoutBuilder else {
            completion?()
            return
        }

        let isRun = Hyrox.station(for: split.apiName)?.isRun ?? false
        let config = HKWorkoutConfiguration()
        config.activityType = isRun ? .running : .functionalStrengthTraining
        config.locationType = .outdoor

        let metadata: [String: Any] = [
            "station_name": split.apiName,
            "station_custom_name": split.customName,
            "station_goal_seconds": NSNumber(value: split.goalSeconds),
            "station_actual_seconds": NSNumber(value: split.actualSeconds),
        ]

        let activity = HKWorkoutActivity(
            workoutConfiguration: config,
            start: split.startDate,
            end: split.endDate,
            metadata: metadata
        )
        let event = HKWorkoutEvent(
            type: .segment,
            dateInterval: DateInterval(start: split.startDate, end: split.endDate),
            metadata: metadata
        )

        let group = DispatchGroup()
        group.enter()
        builder.addWorkoutActivity(activity) { _, error in
            if let error { print("[Hyrox] Failed to add activity: \(error)") }
            group.leave()
        }
        group.enter()
        builder.addWorkoutEvents([event]) { _, error in
            if let error { print("[Hyrox] Failed to add event: \(error)") }
            group.leave()
        }
        group.notify(queue: .main) {
            completion?()
        }
    }

    // MARK: - Save workout to HealthKit (Fitness app)

    private func saveWorkoutToHealthKit() {
        guard let builder = workoutBuilder,
              let start = startDate,
              let end = endDate else { return }

        var samples: [HKQuantitySample] = []
        if let energy = metrics.activeEnergyKcal, energy > 0 {
            let quantity = HKQuantity(unit: .kilocalorie(), doubleValue: energy)
            let sample = HKQuantitySample(type: HKQuantityType(.activeEnergyBurned),
                                          quantity: quantity, start: start, end: end)
            samples.append(sample)
        }
        if let distance = metrics.distanceMeters, distance > 0 {
            let distType: HKQuantityType = workoutType.activityType == .cycling
                ? HKQuantityType(.distanceCycling)
                : HKQuantityType(.distanceWalkingRunning)
            let quantity = HKQuantity(unit: .meter(), doubleValue: distance)
            let sample = HKQuantitySample(type: distType, quantity: quantity, start: start, end: end)
            samples.append(sample)
        }

        let addSamples: (@escaping () -> Void) -> Void = { next in
            guard !samples.isEmpty else { next(); return }
            builder.add(samples) { _, _ in next() }
        }

        addSamples { [weak self] in
            builder.endCollection(withEnd: end) { _, _ in
                builder.finishWorkout { _, error in
                    DispatchQueue.main.async {
                        guard let self else { return }
                        self.delegate?.workoutSession(self, didSaveWorkout: error == nil, error: error)
                        self.workoutBuilder = nil
                    }
                }
            }
        }
    }

    // MARK: - Test workout segments

    private func rotateSegment() {
        finalizeCurrentSegment()
        currentSegmentStart = Date()
    }

    private func finalizeCurrentSegment(completion: (() -> Void)? = nil) {
        guard let builder = workoutBuilder,
              let segmentStart = currentSegmentStart else {
            completion?()
            return
        }

        let segmentEnd = endDate ?? Date()
        segmentIndex += 1

        let config = HKWorkoutConfiguration()
        config.activityType = .highIntensityIntervalTraining
        config.locationType = .indoor

        let metadata: [String: Any] = [
            "exercise_name": "Exercise \(segmentIndex)",
            "reps_count": NSNumber(value: 50),
            "load_lb": NSNumber(value: 120),
        ]

        let activity = HKWorkoutActivity(
            workoutConfiguration: config,
            start: segmentStart,
            end: segmentEnd,
            metadata: metadata
        )

        let event = HKWorkoutEvent(
            type: .segment,
            dateInterval: DateInterval(start: segmentStart, end: segmentEnd),
            metadata: metadata
        )

        let group = DispatchGroup()

        group.enter()
        builder.addWorkoutActivity(activity) { _, error in
            if let error { print("[Test] Failed to add activity: \(error)") }
            group.leave()
        }

        group.enter()
        builder.addWorkoutEvents([event]) { _, error in
            if let error { print("[Test] Failed to add event: \(error)") }
            group.leave()
        }

        group.notify(queue: .main) {
            completion?()
        }

        currentSegmentStart = nil
    }

    // MARK: - Timer

    private func startUpdateTimer() {
        updateTimer?.invalidate()
        updateTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            self?.tick()
        }
    }

    private var tickCount = 0

    private func tick() {
        guard let start = startDate else { return }
        let elapsed = Date().timeIntervalSince(start)
        metrics.elapsedSeconds = elapsed
        metrics.timestamp = Date()

        // Sync SDK-collected values back into the legacy WorkoutMetrics struct
        // so the UI and watch still get updates via the existing delegate path.
        syncMetricsFromEngine()

        delegate?.workoutSession(self, didUpdateMetrics: metrics)

        if isHyrox {
            pushHyroxMetricValues(at: Date())
        }

        if streamEngine.configuration.streamEnabled {
            _ = streamEngine.tick(elapsedSeconds: elapsed)
        }

        tickCount += 1
        if tickCount % 5 == 0 {
            notificationManager.postWorkoutActive(
                name: workoutType.displayName,
                elapsed: metrics.elapsedSeconds
            )
        }
    }

    /// Pull values from the SDK collector back into the legacy WorkoutMetrics for UI display.
    private func syncMetricsFromEngine() {
        let values = streamEngine.collector.currentValues()
        let locationValues = streamEngine.locationCollector.currentValues()

        if case .double(let v)? = values["heart_rate"] {
            metrics.heartRate = v
            metrics.heartRateZone = ComputedMetrics.heartRateZone(bpm: v)
        }
        if case .double(let v)? = values["active_energy_kcal"] {
            metrics.activeEnergyKcal = v
        }
        if case .double(let v)? = values["distance_meters"] ?? values["distance_cycling_meters"] {
            metrics.distanceMeters = v
            if metrics.elapsedSeconds > 0, v > 0 {
                metrics.paceMinPerKm = (metrics.elapsedSeconds / 60.0) / (v / 1000.0)
            }
        }
        if case .int(let v)? = values["step_count"] {
            metrics.stepCount = v
        }
        if case .double(let v)? = locationValues["latitude"] {
            metrics.latitude = v
        }
        if case .double(let v)? = locationValues["longitude"] {
            metrics.longitude = v
        }
        if case .double(let v)? = locationValues["elevation_meters"] {
            metrics.elevationMeters = v
        }
    }
}

// MARK: - HKWorkoutSessionDelegate

extension WorkoutSessionManager: HKWorkoutSessionDelegate {
    func workoutSession(
        _ workoutSession: HKWorkoutSession,
        didChangeTo toState: HKWorkoutSessionState,
        from fromState: HKWorkoutSessionState,
        date: Date
    ) {}

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.delegate?.workoutSession(self, didFailWith: error)
        }
    }
}

// MARK: - WatchSessionDelegate

extension WorkoutSessionManager: WatchSessionDelegate {
    func watchSession(_ manager: WatchSessionManager, didReceiveMetrics watchMetrics: [String: Double]) {
        if let hr = watchMetrics["heartRate"] {
            metrics.heartRate = hr
            metrics.heartRateZone = ComputedMetrics.heartRateZone(bpm: hr)
            watchProvidedMetrics.insert("heart_rate")
            streamEngine.collector.watchProvidedMetrics.insert("heart_rate")
            streamEngine.collector.setValue(.double(hr), for: "heart_rate")
        }
        if let energy = watchMetrics["activeEnergyKcal"] {
            metrics.activeEnergyKcal = energy
            watchProvidedMetrics.insert("active_energy_kcal")
            streamEngine.collector.watchProvidedMetrics.insert("active_energy_kcal")
            streamEngine.collector.setValue(.double(energy), for: "active_energy_kcal")
        }
        if let distance = watchMetrics["distanceMeters"] {
            metrics.distanceMeters = distance
            watchProvidedMetrics.insert("distance_meters")
            streamEngine.collector.watchProvidedMetrics.insert("distance_meters")
            streamEngine.collector.setValue(.double(distance), for: "distance_meters")
        }
        if let pace = watchMetrics["paceMinPerKm"], pace.isFinite {
            metrics.paceMinPerKm = pace
            watchProvidedMetrics.insert("pace_min_per_km")
        }
        if let steps = watchMetrics["stepCount"] {
            metrics.stepCount = Int(steps)
            watchProvidedMetrics.insert("step_count")
            streamEngine.collector.watchProvidedMetrics.insert("step_count")
            streamEngine.collector.setValue(.int(Int(steps)), for: "step_count")
        }
    }

    func watchSession(_ manager: WatchSessionManager, didChangeReachability reachable: Bool) {
        if !reachable {
            watchProvidedMetrics.removeAll()
            streamEngine.collector.watchProvidedMetrics.removeAll()
        } else if let tracker = hyroxTracker, state == .running {
            // Re-sync race state after a connectivity gap.
            watchSession.sendWorkoutCommand(
                "station",
                workoutName: workoutType.displayName,
                extra: ["hyrox": tracker.watchPayload()]
            )
        }
    }

    func watchSession(_ manager: WatchSessionManager, didRequestAdvanceToStation targetIndex: Int) {
        advanceHyroxStation(to: targetIndex)
    }
}
