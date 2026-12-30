// The Mac app: a menu bar item that runs Keel's local server while it is open and shows Keel in the browser.
// KEEL_QUIET=1 opens no browser and shows no dialog, for the check in .github/start-check.mjs.
import AppKit
import ServiceManagement

final class Keel: NSObject, NSApplicationDelegate, NSMenuDelegate {
  let env = ProcessInfo.processInfo.environment
  lazy var quiet = env["KEEL_QUIET"] != nil
  lazy var page = URL(string: "http://127.0.0.1:\(env["KEEL_PORT"] ?? "4319")/")!
  lazy var data = env["KEEL_DATA_DIR"].map { URL(fileURLWithPath: $0) } ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".keel")
  let login = NSMenuItem(title: "Start at Login", action: #selector(toggleLogin), keyEquivalent: "")
  var item: NSStatusItem!
  var server: Process?
  let lifeline = Pipe() // the server's stdin: it closes when this app is gone, however it ended, and the server stops
  var ready = false

  func applicationDidFinishLaunching(_: Notification) {
    let event = NSAppleEventManager.shared().currentAppleEvent
    let atLogin = event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    addMenu()
    Task { @MainActor in
      if await answers() { // Keel runs already, for example from the install command
        if !atLogin { show() }
        return NSApp.terminate(nil)
      }
      await start(thenShow: !atLogin)
    }
  }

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
      let resources = Bundle.main.resourceURL!
      let p = Process()
      p.executableURL = resources.appendingPathComponent("node")
      p.arguments = [resources.appendingPathComponent("app/src/server/main.ts").path]
      p.environment = env.merging(["NODE_ENV": "production", "KEEL_APP": "1"]) { $1 }
      p.standardInput = lifeline
      p.standardOutput = log
      p.standardError = log
      p.terminationHandler = { _ in DispatchQueue.main.async { self.stopped(logFile, from: begin) } }
      try p.run()
      server = p
    } catch { return failed(error.localizedDescription) }
    // No time limit: macOS may be waiting for an answer about the keychain. If the server ends instead, stopped() says so.
    while server?.isRunning == true, !(await answers()) { try? await Task.sleep(nanoseconds: 250_000_000) }
    guard server?.isRunning == true else { return }
    ready = true
    if thenShow { show() }
  }

  func stopped(_ logFile: URL, from begin: UInt64) {
    var said = ""
    if let log = try? FileHandle(forReadingFrom: logFile), (try? log.seek(toOffset: begin)) != nil, let d = try? log.readToEnd() { said = String(decoding: d, as: UTF8.self) }
    failed(said.split(separator: "\n").suffix(4).joined(separator: "\n") + "\n\nMore: \(logFile.path)")
  }

  func failed(_ why: String) {
    if quiet { FileHandle.standardError.write(Data("Keel stopped: \(why)\n".utf8)); exit(1) }
    let alert = NSAlert()
    alert.messageText = "Keel has stopped"
    alert.informativeText = why
    alert.addButton(withTitle: "Start Again")
    alert.addButton(withTitle: "Quit")
    NSApp.activate(ignoringOtherApps: true)
    if alert.runModal() == .alertFirstButtonReturn { Task { @MainActor in await start(thenShow: true) } } else { NSApp.terminate(nil) }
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
    guard let server, server.isRunning else { return }
    server.terminationHandler = nil
    server.terminate()
    server.waitUntilExit() // it closes the database first
  }
}

let app = NSApplication.shared, keel = Keel()
app.delegate = keel
app.setActivationPolicy(.accessory)
app.run()
