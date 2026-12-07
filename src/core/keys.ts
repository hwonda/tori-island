// Game keys by physical position (KeyboardEvent.code), so they work whatever the input
// language: with a Korean IME on, W arrives as e.key "ㅈ" (or "Process"), but e.code is "KeyW".
const CODES: Record<string, string> = {
  KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", KeyQ: "q", KeyE: "e", KeyF: "f", KeyM: "m", KeyX: "x", KeyZ: "z", KeyC: "c",
  ArrowUp: "arrowup", ArrowDown: "arrowdown", ArrowLeft: "arrowleft", ArrowRight: "arrowright",
  Space: " ", ShiftLeft: "shift", ShiftRight: "shift",
  Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4", Digit5: "5", Digit6: "6",
  Numpad1: "1", Numpad2: "2", Numpad3: "3", Numpad4: "4", Numpad5: "5", Numpad6: "6",
};

// Some setups (IME composition, remote desktops) leave e.code empty; keyCode still says which key.
const KEYCODES: Record<number, string> = {
  87: "w", 65: "a", 83: "s", 68: "d", 81: "q", 69: "e", 70: "f", 77: "m", 88: "x", 90: "z", 67: "c",
  38: "arrowup", 40: "arrowdown", 37: "arrowleft", 39: "arrowright", 32: " ", 16: "shift",
  49: "1", 50: "2", 51: "3", 52: "4", 53: "5", 54: "6",
};

/** Normalised key name: "w", "arrowup", " ", "shift", "1"…; falls back to e.key in lower case. */
export function keyName(e: KeyboardEvent): string {
  return CODES[e.code] ?? KEYCODES[e.keyCode] ?? (e.key || "").toLowerCase();
}

export const MOVE_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
