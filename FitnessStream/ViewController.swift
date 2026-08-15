import UIKit
import SwiftUI
import HealthKit
import FitnessStreamCore
import FitnessStreamUI

final class ViewController: UIViewController {

    private let streamStatusLabel: UILabel = {
        let l = UILabel()
        l.font = .systemFont(ofSize: 13, weight: .semibold)
        l.translatesAutoresizingMaskIntoConstraints = false
        return l
    }()

    private let workoutsLabel: UILabel = {
        let l = UILabel()
        l.text = "Select Workout"
        l.font = .preferredFont(forTextStyle: .subheadline)
        l.textColor = .darkGray
        l.translatesAutoresizingMaskIntoConstraints = false
        return l
    }()

    private let tableView: UITableView = {
        let tv = UITableView(frame: .zero, style: .plain)
        tv.backgroundColor = .systemGray6
        tv.separatorColor = .systemGray4
        tv.translatesAutoresizingMaskIntoConstraints = false
        return tv
    }()

    private let workoutTypes = WorkoutType.all

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemGray6
        title = "Fitness Stream"

        navigationItem.rightBarButtonItem = UIBarButtonItem(
            image: UIImage(systemName: "gearshape"),
            style: .plain,
            target: self,
            action: #selector(openSettings))

        setupUI()
        tableView.dataSource = self
        tableView.delegate = self
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "WorkoutCell")

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(watchRequestedStart(_:)),
            name: .watchRequestedWorkoutStart,
            object: nil
        )
    }

    /// Watch asked to start a workout: push the live screen (which auto-starts)
    /// unless one is already active.
    @objc private func watchRequestedStart(_ note: Notification) {
        guard let name = note.userInfo?["workoutName"] as? String,
              let type = WorkoutType.all.first(where: { $0.displayName == name }),
              let nav = navigationController,
              !nav.viewControllers.contains(where: { $0 is LiveMetricsViewController })
        else { return }
        nav.pushViewController(LiveMetricsViewController(workoutType: type), animated: false)
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        navigationController?.setNavigationBarHidden(false, animated: animated)
        if let selected = tableView.indexPathForSelectedRow {
            tableView.deselectRow(at: selected, animated: animated)
        }
        updateStreamStatus()
    }

    private let sdkConfig = WorkoutSessionManager.sharedConfiguration

    private func updateStreamStatus() {
        let enabled = sdkConfig.streamEnabled
        streamStatusLabel.text = enabled ? "Streaming Enabled" : "Streaming Disabled"
        streamStatusLabel.textColor = enabled ? .systemBlue : .systemRed
    }

    private func setupUI() {
        view.addSubview(workoutsLabel)
        view.addSubview(streamStatusLabel)
        view.addSubview(tableView)

        let margin: CGFloat = 20
        NSLayoutConstraint.activate([
            workoutsLabel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            workoutsLabel.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: margin),

            streamStatusLabel.centerYAnchor.constraint(equalTo: workoutsLabel.centerYAnchor),
            streamStatusLabel.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -margin),
            streamStatusLabel.leadingAnchor.constraint(greaterThanOrEqualTo: workoutsLabel.trailingAnchor, constant: 8),

            tableView.topAnchor.constraint(equalTo: workoutsLabel.bottomAnchor, constant: 8),
            tableView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tableView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            tableView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
    }

    @objc private func openSettings() {
        let engine = FitnessStreamEngine(
            healthStore: HKHealthStore(),
            configuration: sdkConfig
        )
        engine.register(metrics: [
            "heart_rate", "active_energy_kcal", "distance_meters",
            "step_count", "pace_min_per_km", "heart_rate_zone",
            "latitude", "longitude", "elevation_meters",
        ])
        let configView = StreamConfigView(engine: engine)
        let hostingVC = UIHostingController(rootView: configView)
        hostingVC.modalPresentationStyle = .formSheet
        hostingVC.presentationController?.delegate = self
        present(hostingVC, animated: true)
    }
}

extension ViewController: UIAdaptivePresentationControllerDelegate {
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        updateStreamStatus()
    }
}

// MARK: - UITableViewDataSource & Delegate

extension ViewController: UITableViewDataSource, UITableViewDelegate {
    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        workoutTypes.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "WorkoutCell", for: indexPath)
        let workout = workoutTypes[indexPath.row]
        cell.textLabel?.text = workout.displayName
        cell.textLabel?.textColor = .black
        cell.backgroundColor = .white
        cell.accessoryType = .disclosureIndicator
        return cell
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        let selected = workoutTypes[indexPath.row]
        if selected.displayName == Hyrox.workoutDisplayName {
            navigationController?.pushViewController(HyroxCustomizeViewController(), animated: true)
        } else {
            let vc = LiveMetricsViewController(workoutType: selected)
            navigationController?.pushViewController(vc, animated: true)
        }
    }
}
