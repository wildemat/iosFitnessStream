import UIKit

/// Pre-race configuration: per-station custom name and goal time
/// (goal pace per km for run stations). Persists via HyroxPlanStore.
final class HyroxCustomizeViewController: UIViewController {

    private var plan = HyroxPlanStore.load()

    private let tableView: UITableView = {
        let tv = UITableView(frame: .zero, style: .insetGrouped)
        tv.backgroundColor = .systemGray6
        tv.translatesAutoresizingMaskIntoConstraints = false
        return tv
    }()

    private let startButton: UIButton = {
        let b = UIButton(type: .system)
        b.setTitle("Start Hyrox", for: .normal)
        b.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        b.setTitleColor(.white, for: .normal)
        b.backgroundColor = .black
        b.layer.cornerRadius = 12
        b.translatesAutoresizingMaskIntoConstraints = false
        return b
    }()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemGray6
        title = "Customize Hyrox"

        navigationItem.rightBarButtonItem = UIBarButtonItem(
            title: "Reset",
            style: .plain,
            target: self,
            action: #selector(resetTapped))

        view.addSubview(tableView)
        view.addSubview(startButton)
        NSLayoutConstraint.activate([
            tableView.topAnchor.constraint(equalTo: view.topAnchor),
            tableView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tableView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            tableView.bottomAnchor.constraint(equalTo: startButton.topAnchor, constant: -8),

            startButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            startButton.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),
            startButton.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
            startButton.heightAnchor.constraint(equalToConstant: 50),
        ])

        tableView.dataSource = self
        tableView.register(HyroxStationCell.self, forCellReuseIdentifier: HyroxStationCell.reuseID)
        tableView.keyboardDismissMode = .onDrag

        startButton.addTarget(self, action: #selector(startTapped), for: .touchUpInside)
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        view.endEditing(true)
        HyroxPlanStore.save(plan)
    }

    @objc private func startTapped() {
        view.endEditing(true)
        HyroxPlanStore.save(plan)
        guard let hyroxType = WorkoutType.all.first(where: { $0.displayName == Hyrox.workoutDisplayName }) else { return }
        let vc = LiveMetricsViewController(workoutType: hyroxType)
        navigationController?.pushViewController(vc, animated: true)
    }

    @objc private func resetTapped() {
        HyroxPlanStore.reset()
        plan = HyroxPlanStore.load()
        tableView.reloadData()
    }

    // MARK: - Time formatting

    static func formatGoal(_ seconds: TimeInterval) -> String {
        let total = Int(seconds)
        return String(format: "%d:%02d", total / 60, total % 60)
    }

    /// Accepts "m:ss" or plain seconds; nil when unparseable.
    static func parseGoal(_ text: String) -> TimeInterval? {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if trimmed.contains(":") {
            let parts = trimmed.split(separator: ":")
            guard parts.count == 2,
                  let mins = Int(parts[0]),
                  let secs = Int(parts[1]),
                  secs < 60 else { return nil }
            return TimeInterval(mins * 60 + secs)
        }
        guard let secs = Int(trimmed), secs > 0 else { return nil }
        return TimeInterval(secs)
    }
}

// MARK: - UITableViewDataSource

extension HyroxCustomizeViewController: UITableViewDataSource {
    func numberOfSections(in tableView: UITableView) -> Int { plan.count }

    func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        let config = plan[section]
        let station = config.station
        let goalLabel = config.isRun ? "goal pace /km" : "goal time"
        return "\(section + 1). \(station?.defaultName ?? config.apiName)  (\(goalLabel))"
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { 1 }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(
            withIdentifier: HyroxStationCell.reuseID, for: indexPath) as! HyroxStationCell
        let config = plan[indexPath.section]
        cell.configure(with: config)
        cell.onChange = { [weak self] name, goalText in
            guard let self else { return }
            var updated = self.plan[indexPath.section]
            if let name, !name.trimmingCharacters(in: .whitespaces).isEmpty {
                updated.customName = name
            }
            if let goalText, let goal = Self.parseGoal(goalText) {
                updated.goalSeconds = goal
            }
            self.plan[indexPath.section] = updated
            HyroxPlanStore.save(self.plan)
        }
        return cell
    }
}

// MARK: - Cell

final class HyroxStationCell: UITableViewCell {
    static let reuseID = "HyroxStationCell"

    var onChange: ((String?, String?) -> Void)?

    private let nameField: UITextField = {
        let f = UITextField()
        f.placeholder = "Custom name"
        f.font = .systemFont(ofSize: 16)
        f.clearButtonMode = .whileEditing
        f.autocorrectionType = .no
        f.translatesAutoresizingMaskIntoConstraints = false
        return f
    }()

    private let goalField: UITextField = {
        let f = UITextField()
        f.placeholder = "m:ss"
        f.font = .monospacedDigitSystemFont(ofSize: 16, weight: .semibold)
        f.textAlignment = .right
        f.keyboardType = .numbersAndPunctuation
        f.translatesAutoresizingMaskIntoConstraints = false
        f.widthAnchor.constraint(equalToConstant: 72).isActive = true
        return f
    }()

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        selectionStyle = .none

        let stack = UIStackView(arrangedSubviews: [nameField, goalField])
        stack.axis = .horizontal
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 10),
            stack.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16),
            stack.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -10),
        ])

        nameField.addTarget(self, action: #selector(fieldChanged), for: .editingChanged)
        goalField.addTarget(self, action: #selector(fieldChanged), for: .editingDidEnd)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func configure(with config: HyroxStationConfig) {
        nameField.text = config.customName
        goalField.text = HyroxCustomizeViewController.formatGoal(config.goalSeconds)
        onChange = nil
    }

    @objc private func fieldChanged() {
        onChange?(nameField.text, goalField.text)
    }
}
