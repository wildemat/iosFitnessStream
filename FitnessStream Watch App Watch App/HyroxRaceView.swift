import SwiftUI
import WatchKit

/// Race screen: unlabeled value stack on black, per the overlay spec —
/// station (white), goal (yellow), station time (light green), total race
/// time (light blue), heart rate (red), next station (light grey).
/// Double-tap anywhere or hit the chevron to advance to the next station.
struct HyroxRaceView: View {

    @EnvironmentObject var coordinator: WorkoutCoordinator

    private static let lightGreen = Color(red: 0.6, green: 1.0, blue: 0.6)
    private static let lightBlue = Color(red: 0.6, green: 0.85, blue: 1.0)
    private static let lightGrey = Color(white: 0.65)

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let state = coordinator.hyrox {
                if state.isFinished {
                    finishedView(state)
                } else {
                    raceView(state)
                }
            }
        }
        .contentShape(Rectangle())
        .onTapGesture(count: 2) {
            advance()
        }
    }

    private func raceView(_ state: HyroxWatchState) -> some View {
        VStack(spacing: 2) {
            Text(state.currentStation?.name ?? "")
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(.white)
                .lineLimit(1)
                .minimumScaleFactor(0.6)

            Text(goalText(state.currentStation))
                .font(.system(size: 18, weight: .semibold, design: .rounded))
                .foregroundStyle(.yellow)
                .monospacedDigit()

            Text(actualText(state))
                .font(.system(size: 34, weight: .bold, design: .rounded))
                .foregroundStyle(Self.lightGreen)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.5)

            Text(formatTime(raceSeconds(state)))
                .font(.system(size: 18, weight: .semibold, design: .rounded))
                .foregroundStyle(Self.lightBlue)
                .monospacedDigit()

            Text(coordinator.heartRate > 0 ? "\(Int(coordinator.heartRate))" : "--")
                .font(.system(size: 22, weight: .bold, design: .rounded))
                .foregroundStyle(.red)
                .monospacedDigit()

            HStack(spacing: 4) {
                Text(state.nextStation?.name ?? "Finish")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Self.lightGrey)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)

                Button {
                    advance()
                } label: {
                    Image(systemName: "chevron.forward.2")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(Self.lightGrey)
                }
                .buttonStyle(.plain)
            }

            if coordinator.workoutState == .paused {
                Text("PAUSED")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(.yellow)
            }
        }
        .padding(.horizontal, 4)
    }

    private func finishedView(_ state: HyroxWatchState) -> some View {
        VStack(spacing: 6) {
            Text("FINISHED")
                .font(.system(size: 20, weight: .bold))
                .foregroundStyle(.white)
            Text(formatTime(coordinator.elapsedSeconds))
                .font(.system(size: 32, weight: .bold, design: .rounded))
                .foregroundStyle(Self.lightBlue)
                .monospacedDigit()
            Text(coordinator.heartRate > 0 ? "\(Int(coordinator.heartRate))" : "--")
                .font(.system(size: 20, weight: .bold, design: .rounded))
                .foregroundStyle(.red)
                .monospacedDigit()
        }
    }

    // MARK: - Actions

    private func advance() {
        guard coordinator.workoutState == .active else { return }
        coordinator.advanceStation()
        WKInterfaceDevice.current().play(.success)
    }

    // MARK: - Formatting

    /// Station clock, recomputed on every elapsedSeconds tick.
    private func stationSeconds(_ state: HyroxWatchState) -> TimeInterval {
        max(0, Date().timeIntervalSince(state.stationStartedAt))
    }

    /// The green "actual" value: current-segment pace for runs (this run only,
    /// never a race-wide average), station clock everywhere else. Falls back
    /// to the clock until enough of the run has accumulated to trust the pace.
    private func actualText(_ state: HyroxWatchState) -> String {
        let seconds = stationSeconds(state)
        guard state.currentStation?.isRun == true else { return formatTime(seconds) }

        let deltaMeters = coordinator.distanceMeters - coordinator.hyroxStationStartDistance
        guard deltaMeters >= 25, seconds >= 5 else { return formatTime(seconds) }
        let pace = (seconds / 60.0) / (deltaMeters / 1000.0)
        guard pace.isFinite, pace > 0 else { return formatTime(seconds) }
        return "\(formatTime(pace * 60)) /km"
    }

    /// Total race clock from the phone-authoritative race start; falls back to
    /// the watch's own workout clock when the timestamp is missing.
    private func raceSeconds(_ state: HyroxWatchState) -> TimeInterval {
        guard state.raceStartedAt.timeIntervalSince1970 > 0 else {
            return coordinator.elapsedSeconds
        }
        return max(0, Date().timeIntervalSince(state.raceStartedAt))
    }

    private func goalText(_ station: HyroxWatchState.Station?) -> String {
        guard let station else { return "" }
        let time = formatTime(station.goalSeconds)
        return station.isRun ? "\(time) /km" : time
    }

    private func formatTime(_ seconds: TimeInterval) -> String {
        let total = Int(seconds)
        let hrs = total / 3600
        let mins = (total % 3600) / 60
        let secs = total % 60
        if hrs > 0 {
            return String(format: "%d:%02d:%02d", hrs, mins, secs)
        }
        return String(format: "%d:%02d", mins, secs)
    }
}
