// Trackpad helper for the panel server (macOS only).
// Reads one JSON input per line on stdin, already validated by the server, and posts it as a
// pointer, scroll or key event. Writes one JSON line per input with the pointer position.
// Needs Accessibility permission (System Settings > Privacy & Security > Accessibility).
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func emit(_ obj: [String: Any]) {
  if let data = try? JSONSerialization.data(withJSONObject: obj), let line = String(data: data, encoding: .utf8) {
    FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!)
  }
}

/// Union of all displays, in global coordinates (top-left origin, like CGEvent locations).
func desktop() -> CGRect {
  var count: UInt32 = 0
  CGGetActiveDisplayList(0, nil, &count)
  let capacity = count
  var ids = [CGDirectDisplayID](repeating: 0, count: Int(capacity))
  CGGetActiveDisplayList(capacity, &ids, &count)
  let all = ids.prefix(Int(count)).map { CGDisplayBounds($0) }.reduce(CGRect.null) { $0.union($1) }
  return all.isNull ? CGRect(x: 0, y: 0, width: 1, height: 1) : all
}

func location() -> CGPoint { CGEvent(source: nil)?.location ?? .zero }

func pointer() {
  let d = desktop()
  let p = location()
  emit(["t": "pointer", "x": Int(p.x - d.minX), "y": Int(p.y - d.minY), "width": Int(d.width), "height": Int(d.height)])
}

let source = CGEventSource(stateID: .hidSystemState)

func click(_ right: Bool) {
  let p = location()
  let (down, up, button): (CGEventType, CGEventType, CGMouseButton) =
    right ? (.rightMouseDown, .rightMouseUp, .right) : (.leftMouseDown, .leftMouseUp, .left)
  CGEvent(mouseEventSource: source, mouseType: down, mouseCursorPosition: p, mouseButton: button)?.post(tap: .cghidEventTap)
  CGEvent(mouseEventSource: source, mouseType: up, mouseCursorPosition: p, mouseButton: button)?.post(tap: .cghidEventTap)
}

func move(_ dx: Double, _ dy: Double) {
  let d = desktop()
  let p = location()
  let x = min(max(p.x + dx, d.minX), d.maxX - 1)
  let y = min(max(p.y + dy, d.minY), d.maxY - 1)
  CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)?
    .post(tap: .cghidEventTap)
}

func scroll(_ dx: Double, _ dy: Double) {
  CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2, wheel1: Int32(dy), wheel2: Int32(dx), wheel3: 0)?
    .post(tap: .cghidEventTap)
}

func key(_ code: CGKeyCode, _ flags: CGEventFlags = []) {
  for down in [true, false] {
    let e = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
    e?.flags = flags
    e?.post(tap: .cghidEventTap)
  }
}

func typeText(_ text: String) {
  // One key event per character, carrying the character itself: works for Hangul and any layout.
  for ch in text {
    var units = Array(String(ch).utf16)
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
      e?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: &units)
      e?.post(tap: .cghidEventTap)
    }
  }
}

let KEYS: [String: CGKeyCode] = [
  "enter": 36, "backspace": 51, "tab": 48, "escape": 53, "space": 49,
  "up": 126, "down": 125, "left": 123, "right": 124,
]
let SHORTCUTS: [String: (CGKeyCode, CGEventFlags)] = [
  "cmd+c": (8, .maskCommand), "cmd+v": (9, .maskCommand), "cmd+x": (7, .maskCommand),
  "cmd+z": (6, .maskCommand), "cmd+shift+z": (6, [.maskCommand, .maskShift]), "cmd+a": (0, .maskCommand),
  "cmd+tab": (48, .maskCommand), "cmd+w": (13, .maskCommand),
]

// Media keys as the keyboard sends them: a system-defined event with the key code in data1 (down, then up).
// Codes from IOKit's ev_keymap.h: NX_KEYTYPE_PLAY 16, NX_KEYTYPE_NEXT 17, NX_KEYTYPE_PREVIOUS 18.
let MEDIA: [String: Int] = ["play": 16, "next": 17, "previous": 18]

func mediaKey(_ code: Int) {
  for down in [true, false] {
    let state = down ? 0xa : 0xb
    let event = NSEvent.otherEvent(
      with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(state << 8)),
      timestamp: 0, windowNumber: 0, context: nil, subtype: 8, data1: (code << 16) | (state << 8), data2: -1)
    event?.cgEvent?.post(tap: .cghidEventTap)
  }
}

// Ask macOS for Accessibility permission (shows the system prompt the first time).
let trusted = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
emit(["t": "status", "trusted": trusted])
pointer()

while let line = readLine() {
  guard let data = line.data(using: .utf8),
    let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
    let t = m["t"] as? String
  else { continue }
  let num = { (k: String) in (m[k] as? NSNumber)?.doubleValue ?? 0 }
  switch t {
  case "move": move(num("dx"), num("dy"))
  case "scroll": scroll(num("dx"), num("dy"))
  case "click": click(m["button"] as? String == "right")
  case "text": if let s = m["text"] as? String { typeText(s) }
  case "key": if let k = m["key"] as? String, let code = KEYS[k] { key(code) }
  case "shortcut": if let c = m["combo"] as? String, let s = SHORTCUTS[c] { key(s.0, s.1) }
  case "media": if let k = m["key"] as? String, let code = MEDIA[k] { mediaKey(code) }
  default: continue
  }
  pointer()
}
