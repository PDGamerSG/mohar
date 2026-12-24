/* A stand-in for an ESP32, for tests on a computer: pins, a keypad, a clock, a serial line and flash. No Arduino code is used.
 * It copies only what mohar_pack.ino calls. It knows nothing about timing inside the chip, voltages or radio. */
#pragma once
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <map>
#include <string>
#include <vector>
enum { LOW = 0, HIGH = 1, INPUT = 0, OUTPUT = 1, INPUT_PULLUP = 2 };

struct Board {
  uint32_t ms = 0, step = 0;       /* step: how far delay() moves the clock. 0 = as asked */
  int in[40], out[40], mode[40];   /* in: what the outside puts on a pin. A pin with a pull-up reads HIGH when nobody does */
  char key = 0;                    /* the keypad key that is held down */
  int rows[4] = {-1, -1, -1, -1}, cols[3] = {-1, -1, -1};
  int watch = -1, watch_level = HIGH, driven = 0; /* counts how often one output was driven to one level */
  std::string typed, printed;
  std::map<std::string, std::vector<uint8_t>> flash;
  Board() { for (int i = 0; i < 40; i++) in[i] = HIGH, out[i] = LOW, mode[i] = INPUT; }
  void look(int pin) { if (pin == watch && mode[pin] == OUTPUT && out[pin] == watch_level) driven++; }
};
inline Board board;

inline void pinMode(int pin, int mode) { board.mode[pin] = mode; board.look(pin); }
inline void digitalWrite(int pin, int level) { board.out[pin] = level ? HIGH : LOW; board.look(pin); }
inline int digitalRead(int pin) {
  static const char KEYS[4][4] = {"123", "456", "789", "*0#"};
  for (int c = 0; c < 3; c++) if (pin == board.cols[c]) {
    for (int r = 0; r < 4; r++) if (board.key && KEYS[r][c] == board.key && board.mode[board.rows[r]] == OUTPUT && board.out[board.rows[r]] == LOW) return LOW;
    return HIGH;
  }
  return board.in[pin];
}
inline int analogRead(int) { return 2048; } /* 25 C on the sensor of the sketch */
inline uint32_t millis() { return board.ms; }
inline uint32_t micros() { return board.ms * 1000; }
inline void delay(uint32_t n) { board.ms += board.step ? board.step : n; }
inline void delayMicroseconds(uint32_t) {}
inline void esp_fill_random(uint8_t *b, size_t n) { for (size_t i = 0; i < n; i++) b[i] = (uint8_t)rand(); }

struct String : std::string {
  String(const char *s) : std::string(s) {}
  String operator+(const char *s) const { String r(*this); r.append(s); return r; }
};
struct SerialLine {
  void begin(int) {}
  void println(const char *s) { board.printed += s; board.printed += '\n'; }
  __attribute__((format(printf, 2, 3))) void printf(const char *f, ...) { char b[300]; va_list a; va_start(a, f); vsnprintf(b, sizeof b, f, a); va_end(a); board.printed += b; }
  int available() { return (int)board.typed.size(); }
  int read() { if (board.typed.empty()) return -1; int c = (uint8_t)board.typed[0]; board.typed.erase(0, 1); return c; }
};
inline SerialLine Serial;
