// The Mac app: a menu bar item that runs Keel's local server while it is open and shows Keel in the browser.
// If the install command's background service is there, the app offers to take its place (takeOver).
// For tests: KEEL_QUIET=1 opens no browser and shows no dialog (it says yes, and runs from any folder), KEEL_SERVICE names another service.
import AppKit
import ServiceManagement

final class Keel: NSObject, NSApplicationDelegate, NSMenuDelegate {
  static let kept = ["KEEL_PORT", "KEEL_DATA_DIR"] // taken over from the background service
  let home = FileManager.default.homeDirectoryForCurrentUser
  var env = (UserDefaults.standard.dictionary(forKey: "service") as? [String: String] ?? [:]).merging(ProcessInfo.processInfo.environment) { $1 }
  var quiet: Bool { env["KEEL_QUIET"] != nil }
  var page: URL { URL(string: "http://127.0.0.1:\(env["KEEL_PORT"] ?? "4319")/")! }
  var data: URL { env["KEEL_DATA_DIR"].map { URL(fileURLWithPath: $0) } ?? home.appendingPathComponent(".keel") }
  var service: String { env["KEEL_SERVICE"] ?? "app.keel" }
  var plist: URL { home.appendingPathComponent("Library/LaunchAgents/\(service).plist") }
  /// A test run sees only a service it names, never the real one: it would replace it without asking.
  var installed: Bool { (!quiet || env["KEEL_SERVICE"] != nil) && FileManager.default.fileExists(atPath: plist.path) }
  let node = Bundle.main.resourceURL!.appendingPathComponent("node")
  let main = Bundle.main.resourceURL!.appendingPathComponent("app/src/server/main.ts").path
  let login = NSMenuItem(title: "Start at Login", action: #selector(toggleLogin), keyEquivalent: "")
  var item: NSStatusItem!
  var server: Process?
  var helper: Process? // the command run() waits for
  var lifeline = Pipe() // the server's stdin: it closes when this app is gone, however it ended, and the server stops
  var ready = false
  var updated: Bool { env["KEEL_UPDATED"] != nil } // the version before this one waits until this app runs Keel
  var replacing = false // the background service is stopped, but this app does not run Keel yet

  func applicationDidFinishLaunching(_: Notification) {
    if !Self.inApplications(Bundle.main.bundlePath, home: home.path) {
      let why = "Drag Keel into Applications, then open it there. Already there? Drag it out and back in: until you move it in Finder, macOS runs a temporary copy.\n\nFrom another place, Start at Login and the connection to Claude can stop working."
      if quiet { FileHandle.standardError.write(Data("Not in Applications. \(why)\n".utf8)) } else {
        _ = ask("Move Keel to your Applications folder first", why, "Quit")
        return NSApp.terminate(nil)
      }
    }
    let event = NSAppleEventManager.shared().currentAppleEvent
    let atLogin = event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    addMenu()
    Task { @MainActor in
      if installed, !atLogin, wantsToReplace() { return await takeOver() }
      let running = await answers()
      if !updated, installed || running { // leave Keel to whoever runs it already
        if running, !atLogin { show() }
        return NSApp.terminate(nil)
      }
      await start(thenShow: !atLogin && !updated) // after an update, the open page reloads by itself
    }
  }

  /// Until a person moves a downloaded app in Finder, macOS runs it from a temporary copy, even in Applications. From the disk image it is gone after ejecting.
  static func inApplications(_ path: String, home: String) -> Bool { path.hasPrefix("/Applications/") || path.hasPrefix(home + "/Applications/") }

  func addMenu() {
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    let icon = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in // the mark from web/favicon.svg
      for r in [NSRect(x: 1, y: 2.5, width: 16, height: 2.5), NSRect(x: 4, y: 6.5, width: 10, height: 2.5),
                NSRect(x: 7.75, y: 10.5, width: 2.5, height: 2.5), NSRect(x: 7.75, y: 14, width: 2.5, height: 2.5)] { r.fill() }
      return true
    }
    icon.isTemplate = true
    icon.accessibilityDescription = "Keel"
    item.button?.image = icon
    let menu = NSMenu()
    menu.delegate = self
    menu.addItem(withTitle: "Keel \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")", action: nil, keyEquivalent: "")
    menu.addItem(withTitle: "Open Keel", action: #selector(show), keyEquivalent: "")
    menu.addItem(.separator())
    menu.addItem(login)
    menu.addItem(withTitle: "See New Versions", action: #selector(versions), keyEquivalent: "")
    menu.addItem(.separator())
    menu.addItem(withTitle: "Quit Keel", action: #selector(NSApplication.terminate), keyEquivalent: "q")
    item.menu = menu
  }

  func menuWillOpen(_: NSMenu) { login.state = SMAppService.mainApp.status == .enabled ? .on : .off }

  @MainActor func start(thenShow: Bool) async {
    ready = false
    do {
      try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700]) // private, the log in it too
      let logFile = data.appendingPathComponent("keel.log")
      if !FileManager.default.fileExists(atPath: logFile.path) { FileManager.default.createFile(atPath: logFile.path, contents: nil) }
      let log = try FileHandle(forWritingTo: logFile)
      let begin = try log.seekToEnd()
      let p = Process()
      p.executableURL = node
      p.arguments = [main]
      p.environment = env.merging(["NODE_ENV": "production", "KEEL_APP": "1"]) { $1 }
      lifeline = Pipe() // a new one each time: running the server closes this app's reading end
      p.standardInput = lifeline
      p.standardOutput = log
      p.standardError = log
      p.terminationHandler = { p in DispatchQueue.main.async {
        if p.terminationStatus == 75 { Task { @MainActor in await self.update() } } else { self.stopped(logFile, from: begin) } // 75: UPDATE_READY in src/server/update.ts
      } }
      try p.run()
      server = p
    } catch { return failed(error.localizedDescription) }
    // No time limit: macOS may be waiting for an answer about the keychain. If the server ends instead, stopped() says so.
    while server?.isRunning == true, !(await answers()) { try? await Task.sleep(nanoseconds: 250_000_000) }
    guard server?.isRunning == true else { return }
    ready = true
    env["KEEL_UPDATED"] = nil
    if replacing { replaced() }
    if thenShow { show() }
  }

  // MARK: Updating

  /// The server has put the checked new app beside this one. This one, still in memory, goes only when the new one runs Keel.
  @MainActor func update() async {
    let app = Bundle.main.bundleURL, other = app.deletingLastPathComponent().appendingPathComponent(".Keel-update.app")
    let swap = { renamex_np(other.path, app.path, UInt32(RENAME_SWAP)) == 0 } // both at once: there is a Keel.app at every moment
    var why = "macOS did not let Keel replace itself."
    if swap() {
      let how = NSWorkspace.OpenConfiguration()
      how.createsNewApplicationInstance = true
      how.activates = false
      how.environment = env.filter { $0.key.hasPrefix("KEEL_") }.merging(["KEEL_UPDATED": "1"]) { $1 }
      let (pid, said): (pid_t?, String?) = await withCheckedContinuation { done in
        NSWorkspace.shared.openApplication(at: app, configuration: how) { done.resume(returning: ($0?.processIdentifier, $1?.localizedDescription)) }
      }
      while let pid, kill(pid, 0) == 0 { // no time limit: macOS may be asking about the keychain
        if await answers() {
          try? FileManager.default.removeItem(at: other)
          return NSApp.terminate(nil)
        }
        try? await Task.sleep(nanoseconds: 250_000_000)
      }
      why = said ?? "The new version did not start."
      if !swap() { return failed("\(why)\n\nThe version before is at \(other.path).") }
    }
    try? FileManager.default.removeItem(at: other)
    await start(thenShow: false)
    guard ready else { return } // it has said why
    why += "\n\nThe version before runs again. Install the new one by hand: choose See New Versions in Keel's menu.\n\nMore: \(data.appendingPathComponent("keel.log").path)"
    if quiet { FileHandle.standardError.write(Data("Update failed: \(why)\n".utf8)) } else { _ = ask("The update did not work", why, "OK") }
  }

  // MARK: Taking the place of the background service from install.sh

  @MainActor func wantsToReplace() -> Bool {
    if quiet { return true }
    return ask("Let this app run Keel from now on?", "Keel runs in the background on this Mac, from the install command. This app can take its place. Your data stays where it is.\n\nmacOS may ask whether \"node\" may use the key to your data. Choose Always Allow.", "Replace", "Not Now")
  }

  /// Stops nothing until this app can read the key. If it then cannot run Keel, the service comes back.
  @MainActor func takeOver() async {
    guard let old = NSDictionary(contentsOf: plist), let its = old["EnvironmentVariables"] as? [String: String] else { return failed("\(plist.path) is not readable. Your Keel in the background is unchanged.") }
    let keep = its.filter { Self.kept.contains($0.key) }
    env.merge(keep) { $1 }
    let (key, said) = await run(node, [main, "--check-key"])
    guard key == 0 else { return failed("\(said)\n\nNothing has changed: Keel still runs in the background.") }
    replacing = true
    _ = await run(launchctl, ["bootout", domain + "/" + service])
    for _ in 0..<80 { // it closes the database first
      if await run(launchctl, ["print", domain + "/" + service]).0 != 0, !(await answers()) { break }
      try? await Task.sleep(nanoseconds: 250_000_000)
    }
    UserDefaults.standard.set(keep, forKey: "service")
    await start(thenShow: true)
  }

  func replaced() {
    replacing = false
    do { try FileManager.default.removeItem(at: plist) } catch { NSLog("Keel could not remove %@: %@", plist.path, error.localizedDescription) }
    if !quiet { try? SMAppService.mainApp.register() } // the service started at login too
  }

  func bringServiceBack() {
    replacing = false
    UserDefaults.standard.removeObject(forKey: "service")
    let p = Process()
    p.executableURL = launchctl
    p.arguments = ["bootstrap", domain, plist.path]
    try? p.run()
    p.waitUntilExit()
  }

  let launchctl = URL(fileURLWithPath: "/bin/launchctl")
  let domain = "gui/\(getuid())"

  /// Runs a command to its end, without blocking the menu.
  func run(_ command: URL, _ arguments: [String]) async -> (Int32, String) {
    await withCheckedContinuation { done in
      let p = Process(), out = Pipe()
      p.executableURL = command
      p.arguments = arguments
      p.environment = env
      p.standardOutput = out
      p.standardError = out
      p.terminationHandler = { p in done.resume(returning: (p.terminationStatus, String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self))) }
      helper = p
      do { try p.run() } catch { p.terminationHandler = nil; done.resume(returning: (-1, error.localizedDescription)) }
    }
  }

  // MARK: When something goes wrong

  func stopped(_ logFile: URL, from begin: UInt64) {
    var said = ""
    if let log = try? FileHandle(forReadingFrom: logFile), (try? log.seek(toOffset: begin)) != nil, let d = try? log.readToEnd() { said = String(decoding: d, as: UTF8.self) }
    failed(said.split(separator: "\n").suffix(4).joined(separator: "\n") + "\n\nMore: \(logFile.path)")
  }

  func failed(_ reason: String) {
    var why = reason
    let service = installed // the background service is still in charge
    if replacing {
      bringServiceBack()
      why += "\n\nKeel runs in the background again, as before."
    }
    if quiet || (updated && !ready) { FileHandle.standardError.write(Data("Keel stopped: \(why)\n".utf8)); exit(1) }
    if service { _ = ask("This app could not take over Keel", why, "OK") } else if ask("Keel has stopped", why, "Start Again", "Quit") {
      Task { @MainActor in await start(thenShow: true) }
      return
    }
    NSApp.terminate(nil)
  }

  /// Whether the first button was chosen.
  func ask(_ question: String, _ more: String, _ buttons: String...) -> Bool {
    let alert = NSAlert()
    alert.messageText = question
    alert.informativeText = more
    for b in buttons { alert.addButton(withTitle: b) }
    NSApp.activate(ignoringOtherApps: true)
    return alert.runModal() == .alertFirstButtonReturn
  }

  /// Whether Keel, and not some other program, answers on the port.
  func answers() async -> Bool {
    let request = URLRequest(url: page, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
    guard let (body, _) = try? await URLSession.shared.data(for: request) else { return false }
    return String(decoding: body, as: UTF8.self).contains("keel-token")
  }

  @objc func show() { if !quiet { NSWorkspace.shared.open(page) } }
  @objc func versions() { NSWorkspace.shared.open(URL(string: "https://github.com/jonathantiedchen/keel/releases")!) }

  @objc func toggleLogin() {
    do {
      if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() }
      if SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
    } catch {
      NSApp.activate(ignoringOtherApps: true)
      NSAlert(error: error).runModal()
    }
  }

  func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows _: Bool) -> Bool { if ready { show() }; return false }

  func applicationWillTerminate(_: Notification) {
    if let helper, helper.isRunning { helper.terminate() } // such as a key check that still waits for an answer
    if let server, server.isRunning {
      server.terminationHandler = nil
      server.terminate()
      server.waitUntilExit() // it closes the database first
    }
    if replacing { bringServiceBack() } // quit in the middle of taking over
  }
}

let app = NSApplication.shared, keel = Keel()
app.delegate = keel
app.setActivationPolicy(.accessory)
app.run()
