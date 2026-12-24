#pragma once
#include "Arduino.h"
struct Preferences {
  void begin(const char *) {}
  size_t getBytesLength(const char *k) { return board.flash.count(k) ? board.flash[k].size() : 0; }
  size_t getBytes(const char *k, void *b, size_t n) { size_t have = getBytesLength(k); if (!have || have > n) return 0; memcpy(b, board.flash[k].data(), have); return have; }
  size_t putBytes(const char *k, const void *b, size_t n) { const uint8_t *p = (const uint8_t *)b; board.flash[k].assign(p, p + n); return n; }
  uint32_t getUInt(const char *k, uint32_t other) { uint32_t v; return getBytes(k, &v, 4) == 4 ? v : other; }
  void putUInt(const char *k, uint32_t v) { putBytes(k, &v, 4); }
  void remove(const char *k) { board.flash.erase(k); }
};
