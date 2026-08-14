import Foundation

/// Static HYROX race definition: 8 x (1km run + station), in official order.
/// `apiName` is the stable wire identifier; display names are user-customizable.
struct HyroxStation: Equatable {
    let apiName: String
    let defaultName: String
    let isRun: Bool
    let defaultGoalSeconds: TimeInterval
}

enum Hyrox {
    static let workoutDisplayName = "Hyrox"

    static let stations: [HyroxStation] = [
        HyroxStation(apiName: "run_1", defaultName: "Run 1", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "ski_erg", defaultName: "SkiErg", isRun: false, defaultGoalSeconds: 270),
        HyroxStation(apiName: "run_2", defaultName: "Run 2", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "sled_push", defaultName: "Sled Push", isRun: false, defaultGoalSeconds: 180),
        HyroxStation(apiName: "run_3", defaultName: "Run 3", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "sled_pull", defaultName: "Sled Pull", isRun: false, defaultGoalSeconds: 240),
        HyroxStation(apiName: "run_4", defaultName: "Run 4", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "burpee_broad_jumps", defaultName: "Burpee Broad Jumps", isRun: false, defaultGoalSeconds: 270),
        HyroxStation(apiName: "run_5", defaultName: "Run 5", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "rowing", defaultName: "Rowing", isRun: false, defaultGoalSeconds: 285),
        HyroxStation(apiName: "run_6", defaultName: "Run 6", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "farmers_carry", defaultName: "Farmers Carry", isRun: false, defaultGoalSeconds: 150),
        HyroxStation(apiName: "run_7", defaultName: "Run 7", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "sandbag_lunges", defaultName: "Sandbag Lunges", isRun: false, defaultGoalSeconds: 270),
        HyroxStation(apiName: "run_8", defaultName: "Run 8", isRun: true, defaultGoalSeconds: 330),
        HyroxStation(apiName: "wall_balls", defaultName: "Wall Balls", isRun: false, defaultGoalSeconds: 360),
    ]

    static func station(for apiName: String) -> HyroxStation? {
        stations.first { $0.apiName == apiName }
    }
}

/// One station's user customization: display name + goal.
/// For run stations `goalSeconds` is goal pace in seconds per km
/// (runs are 1km, so it doubles as the station goal time).
struct HyroxStationConfig: Codable, Equatable {
    let apiName: String
    var customName: String
    var goalSeconds: TimeInterval

    var station: HyroxStation? { Hyrox.station(for: apiName) }
    var isRun: Bool { station?.isRun ?? false }
}

/// Persists the customized plan; always returns a full plan in race order,
/// so stations added to `Hyrox.stations` pick up defaults automatically.
enum HyroxPlanStore {
    private static let key = "com.fitnessstream.hyrox.plan"

    static func load() -> [HyroxStationConfig] {
        var saved: [String: HyroxStationConfig] = [:]
        if let data = UserDefaults.standard.data(forKey: key),
           let decoded = try? JSONDecoder().decode([HyroxStationConfig].self, from: data) {
            for config in decoded { saved[config.apiName] = config }
        }
        return Hyrox.stations.map { station in
            saved[station.apiName] ?? HyroxStationConfig(
                apiName: station.apiName,
                customName: station.defaultName,
                goalSeconds: station.defaultGoalSeconds
            )
        }
    }

    static func save(_ plan: [HyroxStationConfig]) {
        if let data = try? JSONEncoder().encode(plan) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }

    static func reset() {
        UserDefaults.standard.removeObject(forKey: key)
    }
}
