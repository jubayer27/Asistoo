// The hands of Asistoo on a Mac: sees the buttons and fields of the app in front, and clicks, types and scrolls when the user says so.
// It only does what the app asks for, one line of JSON at a time, and ends together with the app.
import AppKit
import EventKit
import ApplicationServices

typealias Json = [String: Any]
struct Problem: Error { let text: String }
var seen: [AXUIElement] = []
var opened = Set<pid_t>()

func reply(_ j: Json) {
  guard var d = try? JSONSerialization.data(withJSONObject: j) else { return }
  d.append(10); FileHandle.standardOutput.write(d)
}
func get(_ e: AXUIElement, _ name: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil }
func words(_ v: AnyObject?) -> String { ((v as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
func element(_ v: AnyObject?) -> AXUIElement? { guard let v, CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }; return (v as! AXUIElement) }
func frame(_ p: AnyObject?, _ s: AnyObject?) -> CGRect? {
  guard let p, let s, CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID() else { return nil }
  var a = CGPoint.zero, b = CGSize.zero
  guard AXValueGetValue(p as! AXValue, .cgPoint, &a), AXValueGetValue(s as! AXValue, .cgSize, &b) else { return nil }
  return CGRect(origin: a, size: b)
}

/// The app in front. Browsers and apps made with web technology only describe their pages when they are asked to.
func front() throws -> (NSRunningApplication, AXUIElement, Bool) {
  guard let a = NSWorkspace.shared.frontmostApplication else { throw Problem(text: "No app is in front") }
  let e = AXUIElementCreateApplication(a.processIdentifier)
  AXUIElementSetMessagingTimeout(e, 1.5)
  var fresh = false
  if !opened.contains(a.processIdentifier) {
    opened.insert(a.processIdentifier)
    fresh = AXUIElementSetAttributeValue(e, "AXManualAccessibility" as CFString, kCFBooleanTrue) == .success
    if ["com.google.Chrome", "com.brave.Browser", "com.microsoft.edgemac", "company.thebrowser.Browser"].contains(a.bundleIdentifier ?? "") {
      fresh = AXUIElementSetAttributeValue(e, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue) == .success || fresh
    }
  }
  return (a, e, fresh)
}

let NAMES = [kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXHelpAttribute, "AXPlaceholderValue", kAXPositionAttribute, kAXSizeAttribute, kAXChildrenAttribute, kAXEnabledAttribute, "AXVisibleChildren", kAXTitleUIElementAttribute]
let PRESS: Set<String> = ["AXButton", "AXLink", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXMenuItem", "AXMenuBarItem", "AXTextField", "AXTextArea", "AXComboBox", "AXTab", "AXDisclosureTriangle", "AXSlider", "AXSwitch", "AXCell", "AXRow", "AXDockItem", "AXSearchField", "AXColorWell", "AXIncrementor"]
struct Seen { var e: AXUIElement; var role: String; var name: String; var box: CGRect }

/// The words on something, or on what is inside it.
func nameOf(_ e: AXUIElement, _ v: [AnyObject], _ role: String, _ deep: Int) -> String {
  let field = role == "AXTextField" || role == "AXTextArea" || role == "AXComboBox" || role == "AXSearchField"
  for i in [2, 3] { let t = words(v[i]); if !t.isEmpty { return t } }
  if field { let t = words(v[6]); if !t.isEmpty { return t } }
  if let t = element(v[12]) { let n = words(get(t, kAXValueAttribute)); if !n.isEmpty { return n }; let m = words(get(t, kAXTitleAttribute)); if !m.isEmpty { return m } }
  // What stands in a field is not its name, and may be private.
  if !field { let t = words(v[4]); if !t.isEmpty { return t } }
  if deep > 0, !field, let l = v[9] as? [AXUIElement] {
    var out: [String] = []
    for c in l.prefix(6) { if let w = read(c) { let n = nameOf(c, w, words(w[0]), deep - 1); if !n.isEmpty { out.append(n) } } }
    if !out.isEmpty { return out.joined(separator: " ") }
  }
  return words(v[5])
}
func read(_ e: AXUIElement) -> [AnyObject]? { var v: CFArray?; return AXUIElementCopyMultipleAttributeValues(e, NAMES as CFArray, AXCopyMultipleAttributeOptions(), &v) == .success ? v as? [AnyObject] : nil }

func gather(_ roots: [AXUIElement], limit: Int, inside: CGRect?, seconds: Double) -> [Seen] {
  var line = roots, at = 0, out: [Seen] = []
  let end = Date().addingTimeInterval(seconds)
  while at < line.count, out.count < limit, at < 9000, Date() < end {
    let e = line[at]; at += 1
    guard let v = read(e), v.count == NAMES.count else { continue }
    let role = words(v[0]), box = frame(v[7], v[8])
    if let box, let inside, box.width > 0, box.height > 0, !inside.intersects(box) { continue }
    if PRESS.contains(role), let box, box.width > 3, box.height > 3, (v[10] as? Bool) ?? true {
      let n = nameOf(e, v, role, 3)
      if !n.isEmpty || role != "AXCell" && role != "AXRow" { out.append(Seen(e: e, role: role, name: String(n.prefix(120)), box: box)) }
      if role != "AXCell" && role != "AXRow" && role != "AXMenuBarItem" { continue }
    }
    // Long lists only show a part of what they hold.
    if let some = v[11] as? [AXUIElement], !some.isEmpty, role != "AXMenuBar" { line += some } else if let all = v[9] as? [AXUIElement] { line += all.prefix(600) }
  }
  return out
}

func list(menus: Bool) throws -> Json {
  let (a, e, fresh) = try front()
  var window = element(get(e, kAXFocusedWindowAttribute)) ?? element(get(e, kAXMainWindowAttribute)) ?? (get(e, kAXWindowsAttribute) as? [AXUIElement])?.first
  var found: [Seen] = []
  for turn in 0..<4 {
    if let window { found = gather([window], limit: 700, inside: frame(get(window, kAXPositionAttribute), get(window, kAXSizeAttribute)), seconds: 1.6) }
    // A browser needs a moment before it can describe its page for the first time.
    if !fresh || found.count > 25 || turn == 3 { break }
    Thread.sleep(forTimeInterval: 0.4)
    window = window ?? element(get(e, kAXFocusedWindowAttribute))
  }
  if let bar = element(get(e, kAXMenuBarAttribute)) {
    let tops = (get(bar, kAXChildrenAttribute) as? [AXUIElement]) ?? []
    for t in tops.dropFirst() { let n = words(get(t, kAXTitleAttribute)); if !n.isEmpty, let b = frame(get(t, kAXPositionAttribute), get(t, kAXSizeAttribute)) { found.append(Seen(e: t, role: "AXMenuBarItem", name: n, box: b)) } }
    // Everything the menus offer can be chosen without opening them.
    if menus { found += tops.flatMap { t in menu(t, 0) } }
  }
  seen = found.map { $0.e }
  return ["app": a.localizedName ?? "", "items": found.enumerated().map { (i, s) -> Json in ["i": i, "role": String(s.role.dropFirst(2)), "name": s.name, "x": s.box.minX, "y": s.box.minY, "w": s.box.width, "h": s.box.height] }]
}
func menu(_ e: AXUIElement, _ deep: Int) -> [Seen] {
  var out: [Seen] = []
  for m in (get(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] {
    for c in (get(m, kAXChildrenAttribute) as? [AXUIElement]) ?? [] {
      let n = words(get(c, kAXTitleAttribute))
      if n.isEmpty { continue }
      let kids = (get(c, kAXChildrenAttribute) as? [AXUIElement]) ?? []
      if kids.isEmpty { if (get(c, kAXEnabledAttribute) as? Bool) ?? true { out.append(Seen(e: c, role: "AXMenuItem", name: n, box: .zero)) } } else if deep < 2 { out += menu(c, deep + 1) }
      if out.count > 700 { return out }
    }
  }
  return out
}

func mouse(_ p: CGPoint, _ how: String) {
  let right = how == "right", back = CGEvent(source: nil)?.location
  func send(_ t: CGEventType, _ n: Int64) { let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: right ? .right : .left); e?.setIntegerValueField(.mouseEventClickState, value: n); e?.flags = []; e?.post(tap: .cghidEventTap); usleep(20_000) }
  send(.mouseMoved, 0)
  for n in 1...(how == "double" ? 2 : 1) { send(right ? .rightMouseDown : .leftMouseDown, Int64(n)); send(right ? .rightMouseUp : .leftMouseUp, Int64(n)) }
  if let back { usleep(60_000); CGWarpMouseCursorPosition(back) }
}
func press(_ i: Int, _ how: String) throws {
  guard seen.indices.contains(i) else { throw Problem(text: "That is no longer there") }
  let e = seen[i], role = words(get(e, kAXRoleAttribute)), box = frame(get(e, kAXPositionAttribute), get(e, kAXSizeAttribute))
  if role.isEmpty { throw Problem(text: "That is no longer there") }
  let field = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(role)
  if how == "" && !field && role != "AXCell" && role != "AXRow" {
    let r = AXUIElementPerformAction(e, kAXPressAction as CFString)
    // Some buttons open a dialog and answer only when it is closed.
    if r == .success || r == .cannotComplete { return }
  }
  if field { AXUIElementSetAttributeValue(e, kAXFocusedAttribute as CFString, kCFBooleanTrue) }
  guard let box, box.width > 0 else { if field { return }; throw Problem(text: "That cannot be clicked") }
  mouse(CGPoint(x: box.midX, y: box.midY), how)
}

let KEYS: [String: CGKeyCode] = ["a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "return": 36, "l": 37, "j": 38, "k": 40, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "tab": 48, "space": 49, "`": 50, "delete": 51, "escape": 53, "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111, "home": 115, "pageup": 116, "forwarddelete": 117, "end": 119, "pagedown": 121, "left": 123, "right": 124, "down": 125, "up": 126]
func key(_ combo: String, _ times: Int) throws {
  var parts = combo.split(separator: "+").map(String.init)
  guard let last = parts.popLast(), let code = KEYS[last] else { throw Problem(text: "There is no such key") }
  var flags: CGEventFlags = []
  for p in parts { switch p { case "cmd": flags.insert(.maskCommand); case "shift": flags.insert(.maskShift); case "alt": flags.insert(.maskAlternate); case "ctrl": flags.insert(.maskControl); default: throw Problem(text: "There is no such key") } }
  for _ in 0..<max(1, min(500, times)) { for down in [true, false] { let e = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down); e?.flags = flags; e?.post(tap: .cghidEventTap); usleep(times > 20 ? 1500 : 6000) } }
}
/// Writes any letters of any language, without touching what the user has copied.
func type(_ text: String) throws {
  var part: [UniChar] = []
  func send() { if part.isEmpty { return }; for down in [true, false] { let e = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down); e?.flags = []; e?.keyboardSetUnicodeString(stringLength: part.count, unicodeString: part); e?.post(tap: .cghidEventTap); usleep(5000) }; part = [] }
  for c in text {
    // A new line, and not Enter: in a chat that would send the message.
    if c == "\n" { send(); try key("shift+return", 1); continue }
    let u = Array(String(c).utf16)
    if part.count + u.count > 16 { send() }
    part += u
  }
  send()
}
func field() throws -> Json {
  let (a, e, _) = try front()
  var j: Json = ["app": a.localizedName ?? "", "pid": Int(a.processIdentifier)]
  if let f = element(get(e, kAXFocusedUIElementAttribute)) {
    let role = words(get(f, kAXRoleAttribute))
    var can = DarwinBoolean(false)
    AXUIElementIsAttributeSettable(f, kAXValueAttribute as CFString, &can)
    j["role"] = String(role.dropFirst(2)); j["secret"] = words(get(f, kAXSubroleAttribute)) == "AXSecureTextField"
    j["writes"] = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(role) || (can.boolValue && get(f, kAXSelectedTextRangeAttribute) != nil)
    j["selected"] = String(((get(f, kAXSelectedTextAttribute) as? String) ?? "").prefix(20_000))
  }
  if let w = element(get(e, kAXFocusedWindowAttribute)), let b = frame(get(w, kAXPositionAttribute), get(w, kAXSizeAttribute)) { j["window"] = ["x": b.minX, "y": b.minY, "w": b.width, "h": b.height] }
  return j
}

// The list "Asistoo" in Reminders. iCloud brings it to the phone.
let store = EKEventStore()
func remindersList(make: Bool) throws -> EKCalendar? {
  if let c = store.calendars(for: .reminder).first(where: { $0.title == "Asistoo" }) { return c }
  if !make { return nil }
  let c = EKCalendar(for: .reminder, eventStore: store)
  c.title = "Asistoo"
  // Only a list in iCloud reaches the phone, so that comes first.
  guard let s = store.sources.first(where: { $0.sourceType == .calDAV && $0.title.lowercased().contains("icloud") }) ?? store.defaultCalendarForNewReminders()?.source ?? store.sources.first(where: { $0.sourceType == .local }) else { throw Problem(text: "Reminders has no place for a list. Open the Reminders app once") }
  c.source = s
  try store.saveCalendar(c, commit: true)
  return c
}
func dayText(_ c: DateComponents?) -> String {
  guard let c, let y = c.year, let m = c.month, let d = c.day else { return "" }
  let day = String(format: "%04d-%02d-%02d", y, m, d)
  if let h = c.hour { return day + String(format: " %02d:%02d", h, c.minute ?? 0) }
  return day
}
func reminders(_ q: Json, _ what: String) throws -> Json {
  let status = EKEventStore.authorizationStatus(for: .reminder), yes = status.rawValue == 3
  if what == "reminders-allowed" {
    if status == .notDetermined && q["ask"] as? Bool == true { if #available(macOS 14, *) { store.requestFullAccessToReminders { _, _ in } } else { store.requestAccess(to: .reminder) { _, _ in } } }
    return ["answer": yes ? "yes" : status == .notDetermined ? "ask" : "no"]
  }
  guard yes else { throw Problem(text: "Allow Asistoo under Reminders in System Settings, Privacy & Security") }
  if what == "reminders-list" {
    store.refreshSourcesIfNecessary()
    guard let c = try remindersList(make: true) else { return ["items": []] }
    let wait = DispatchSemaphore(value: 0)
    var found: [EKReminder]? = []
    store.fetchReminders(matching: store.predicateForReminders(in: [c])) { found = $0; wait.signal() }
    if wait.wait(timeout: .now() + 10) == .timedOut { throw Problem(text: "Reminders does not answer") }
    guard let found else { throw Problem(text: "Reminders does not answer") }
    return ["items": found.map { ["id": $0.calendarItemIdentifier, "title": $0.title ?? "", "due": dayText($0.dueDateComponents), "done": $0.isCompleted] as Json }]
  }
  if what == "reminders-save" {
    guard let c = try remindersList(make: true) else { return ["ids": []] }
    var ids: [String] = []
    for x in q["items"] as? [Json] ?? [] {
      let old = (x["id"] as? String).flatMap { store.calendarItem(withIdentifier: $0) as? EKReminder }, r = old ?? EKReminder(eventStore: store)
      if old == nil { r.calendar = c }
      r.title = x["title"] as? String ?? ""
      let due = x["due"] as? String ?? "", n = due.split(whereSeparator: { "- :".contains($0) }).compactMap { Int($0) }
      for a in r.alarms ?? [] { r.removeAlarm(a) }
      if n.count >= 3 {
        var d = DateComponents(); d.calendar = Calendar(identifier: .gregorian); d.year = n[0]; d.month = n[1]; d.day = n[2]
        if n.count >= 5 { d.hour = n[3]; d.minute = n[4]; d.timeZone = .current; if let at = d.date { r.addAlarm(EKAlarm(absoluteDate: at)) } }
        r.dueDateComponents = d
      } else { r.dueDateComponents = nil }
      if r.isCompleted != (x["done"] as? Bool == true) { r.isCompleted = x["done"] as? Bool == true }
      try store.save(r, commit: false)
      ids.append(r.calendarItemIdentifier)
    }
    try store.commit()
    return ["ids": ids]
  }
  // Only what is in our own list is ever removed.
  for id in q["ids"] as? [String] ?? [] { if let r = store.calendarItem(withIdentifier: id) as? EKReminder, r.calendar?.title == "Asistoo" { try store.remove(r, commit: false) } }
  try store.commit()
  return [:]
}

func work(_ q: Json) throws -> Json {
  let what = q["do"] as? String ?? "", how = q["how"] as? String ?? "", number = { (k: String) in (q[k] as? NSNumber)?.doubleValue ?? 0 }
  if what == "trusted" { return ["yes": q["ask"] as? Bool == true ? AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) : AXIsProcessTrusted()] }
  // Files need no special permission. The bin tells where something went, so that it can come back.
  if what == "bin" {
    var out: [Json] = []
    for p in q["paths"] as? [String] ?? [] { var to: NSURL?; do { try FileManager.default.trashItem(at: URL(fileURLWithPath: p), resultingItemURL: &to); out.append(["from": p, "to": to?.path ?? ""]) } catch { out.append(["from": p, "to": "", "problem": error.localizedDescription]) } }
    return ["moved": out]
  }
  if what == "front" { let a = NSWorkspace.shared.frontmostApplication; return ["app": a?.localizedName ?? "", "pid": Int(a?.processIdentifier ?? 0)] }
  if what.hasPrefix("reminders-") { return try reminders(q, what) }
  guard AXIsProcessTrusted() else { throw Problem(text: "not trusted") }
  switch what {
  case "list": return try list(menus: q["menus"] as? Bool == true)
  case "field": return try field()
  case "press": try press(Int(number("i")), how)
  case "click": mouse(q["here"] as? Bool == true ? CGEvent(source: nil)?.location ?? .zero : CGPoint(x: number("x"), y: number("y")), how)
  case "key": try key(q["key"] as? String ?? "", Int(number("times")))
  case "type": try type(String((q["text"] as? String ?? "").prefix(20_000)))
  case "scroll":
    // The wheel turns where the pointer is, so it is told to be over the window in front.
    let f = try field()["window"] as? Json, at = f.map { CGPoint(x: ($0["x"] as! CGFloat) + ($0["w"] as! CGFloat) / 2, y: ($0["y"] as! CGFloat) + ($0["h"] as! CGFloat) / 2) }
    let n = max(1, min(40, Int(number("times"))))
    for _ in 0..<n { let e = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32(how == "up" ? 60 : how == "down" ? -60 : 0), wheel2: Int32(how == "left" ? 60 : how == "right" ? -60 : 0), wheel3: 0); if let at { e?.location = at }; e?.flags = []; e?.post(tap: .cghidEventTap); usleep(9000) }
  default: throw Problem(text: "There is no such thing to do")
  }
  return [:]
}

Thread.detachNewThread {
  while let line = readLine() {
    guard let d = line.data(using: .utf8), let q = try? JSONSerialization.jsonObject(with: d) as? Json else { continue }
    // The list of running apps is only kept up to date on the main thread.
    DispatchQueue.main.async {
      var out: Json
      do { out = try work(q); out["ok"] = true } catch let p as Problem { out = ["ok": false, "problem": p.text] } catch { out = ["ok": false, "problem": error.localizedDescription] }
      out["id"] = q["id"] ?? 0
      reply(out)
    }
  }
  exit(0)
}
CFRunLoopRun()
