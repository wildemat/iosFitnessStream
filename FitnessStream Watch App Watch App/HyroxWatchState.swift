import Foundation

/// Race state mirrored from the phone via WatchConnectivity. The phone is
/// authoritative; the watch advances optimistically for instant feedback and
/// reconciles when the phone's next "station" command arrives.
struct HyroxWatchState {

    struct Station {
        let apiName: String
        let name: String
        let goalSeconds: TimeInterval
        let isRun: Bool
    }

    var plan: [Station]
    var index: Int
    var isFinished: Bool
    var stationStartedAt: Date
    var raceStartedAt: Date

    var currentStation: Station? {
        plan.indices.contains(index) ? plan[index] : nil
    }

    var nextStation: Station? {
        plan.indices.contains(index + 1) ? plan[index + 1] : nil
    }

    /// Parse the "hyrox" dictionary sent by the phone.
    static func from(payload: [String: Any]) -> HyroxWatchState? {
        guard let planArray = payload["plan"] as? [[String: Any]], !planArray.isEmpty else { return nil }
        let plan = planArray.compactMap { entry -> Station? in
            guard let api = entry["api"] as? String,
                  let name = entry["name"] as? String,
                  let goal = entry["goal"] as? Double else { return nil }
            return Station(
                apiName: api,
                name: name,
                goalSeconds: goal,
                isRun: entry["isRun"] as? Bool ?? false
            )
        }
        guard !plan.isEmpty else { return nil }

        let stationStarted = payload["stationStartedAt"] as? Double ?? 0
        let raceStarted = payload["raceStartedAt"] as? Double ?? 0
        return HyroxWatchState(
            plan: plan,
            index: payload["index"] as? Int ?? 0,
            isFinished: payload["finished"] as? Bool ?? false,
            stationStartedAt: Date(timeIntervalSince1970: stationStarted),
            raceStartedAt: Date(timeIntervalSince1970: raceStarted)
        )
    }

    /// Optimistic local advance while the phone confirmation is in flight.
    mutating func advanceLocally(at now: Date) -> Int? {
        guard !isFinished else { return nil }
        let target = index + 1
        if target >= plan.count {
            isFinished = true
        } else {
            index = target
            stationStartedAt = now
        }
        return target
    }
}
