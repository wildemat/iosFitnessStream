import Foundation
import FitnessStreamCore

/// Owns live race state during a Hyrox workout: current station, per-station
/// splits, and the custom-metric values streamed to the endpoint.
final class HyroxRaceTracker {

    struct Split {
        let apiName: String
        let customName: String
        let goalSeconds: TimeInterval
        let actualSeconds: TimeInterval
        let startDate: Date
        let endDate: Date
    }

    let plan: [HyroxStationConfig]

    private(set) var currentIndex = 0
    private(set) var raceStartDate: Date?
    private(set) var stationStartDate: Date?
    private(set) var stationStartDistanceMeters: Double = 0
    private(set) var splits: [Split] = []
    private(set) var isFinished = false

    init(plan: [HyroxStationConfig]) {
        self.plan = plan
    }

    var currentStation: HyroxStationConfig? {
        plan.indices.contains(currentIndex) ? plan[currentIndex] : nil
    }

    var nextStation: HyroxStationConfig? {
        plan.indices.contains(currentIndex + 1) ? plan[currentIndex + 1] : nil
    }

    func start(at date: Date) {
        raceStartDate = date
        stationStartDate = date
        stationStartDistanceMeters = 0
        currentIndex = 0
        splits = []
        isFinished = false
    }

    func stationSeconds(at now: Date) -> TimeInterval {
        guard let start = stationStartDate, !isFinished else {
            return splits.last?.actualSeconds ?? 0
        }
        return now.timeIntervalSince(start)
    }

    func totalSeconds(at now: Date) -> TimeInterval {
        guard let start = raceStartDate else { return 0 }
        return now.timeIntervalSince(start)
    }

    /// Advance to `targetIndex`. Idempotent: repeats and stale requests
    /// (watch retries, duplicate messages) are ignored. Advancing past the
    /// last station finishes the race. Returns the completed split, if any.
    @discardableResult
    func advance(to targetIndex: Int, at now: Date, distanceMeters: Double = 0) -> Split? {
        guard !isFinished,
              targetIndex == currentIndex + 1,
              let station = currentStation,
              let start = stationStartDate else { return nil }

        let split = Split(
            apiName: station.apiName,
            customName: station.customName,
            goalSeconds: station.goalSeconds,
            actualSeconds: now.timeIntervalSince(start),
            startDate: start,
            endDate: now
        )
        splits.append(split)

        if targetIndex >= plan.count {
            isFinished = true
            stationStartDate = nil
        } else {
            currentIndex = targetIndex
            stationStartDate = now
            stationStartDistanceMeters = distanceMeters
        }
        return split
    }

    /// Finalize the in-progress station without advancing (workout ended mid-station).
    @discardableResult
    func finish(at now: Date) -> Split? {
        guard !isFinished, let station = currentStation, let start = stationStartDate else { return nil }
        let split = Split(
            apiName: station.apiName,
            customName: station.customName,
            goalSeconds: station.goalSeconds,
            actualSeconds: now.timeIntervalSince(start),
            startDate: start,
            endDate: now
        )
        splits.append(split)
        isFinished = true
        stationStartDate = nil
        return split
    }

    // MARK: - Streaming values

    /// Wire identifiers and value types for the custom metrics this tracker feeds.
    static let metricDescriptors: [(identifier: String, valueType: ValueType)] = [
        ("total_time", .double),
        ("station_time", .double),
        ("station_goal_time", .double),
        ("station_name", .string),
        ("station_custom_name", .string),
        ("station_index", .int),
        ("station_pace_min_per_km", .double),
        ("station_splits", .object),
    ]

    /// Pace over the current station only (min/km), so run segments are not
    /// polluted by earlier stations. Needs a little distance and time before
    /// it stabilises; nil until then.
    func stationPaceMinPerKm(at now: Date, distanceMeters: Double) -> Double? {
        guard let station = currentStation, station.isRun else { return nil }
        let deltaMeters = distanceMeters - stationStartDistanceMeters
        let seconds = stationSeconds(at: now)
        guard deltaMeters >= 25, seconds >= 5 else { return nil }
        let pace = (seconds / 60.0) / (deltaMeters / 1000.0)
        return pace.isFinite ? pace : nil
    }

    func metricValues(at now: Date, distanceMeters: Double = 0) -> [String: MetricValue] {
        // After the final advance the last station's values stay in place so
        // the overlay keeps a stable end-of-race card.
        let station = currentStation ?? plan.last
        var values: [String: MetricValue] = [
            "total_time": .double(totalSeconds(at: now)),
            "station_time": .double(stationSeconds(at: now)),
            "station_index": .int(currentIndex),
            "station_splits": .object(splitsObject()),
        ]
        if let station {
            values["station_goal_time"] = .double(station.goalSeconds)
            values["station_name"] = .string(station.apiName)
            values["station_custom_name"] = .string(station.customName)
        }
        if let pace = stationPaceMinPerKm(at: now, distanceMeters: distanceMeters) {
            values["station_pace_min_per_km"] = .double(pace)
        }
        return values
    }

    private func splitsObject() -> [String: MetricValue] {
        var object: [String: MetricValue] = [:]
        for split in splits {
            object[split.apiName] = .object([
                "name": .string(Hyrox.station(for: split.apiName)?.defaultName ?? split.apiName),
                "custom_name": .string(split.customName),
                "goal": .double(split.goalSeconds),
                "actual": .double(split.actualSeconds),
            ])
        }
        return object
    }

    // MARK: - Watch payload

    /// Compact race state pushed to the watch on start, each advance, and reconnect.
    func watchPayload(sentAt: Date = Date()) -> [String: Any] {
        [
            "index": currentIndex,
            "finished": isFinished,
            "stationStartedAt": stationStartDate?.timeIntervalSince1970 ?? 0,
            "raceStartedAt": raceStartDate?.timeIntervalSince1970 ?? 0,
            "plan": plan.map { config -> [String: Any] in
                [
                    "api": config.apiName,
                    "name": config.customName,
                    "goal": config.goalSeconds,
                    "isRun": config.isRun,
                ]
            },
        ]
    }
}
