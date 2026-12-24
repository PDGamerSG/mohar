#pragma once
#include "Arduino.h"
#include "WiFi.h"
struct PubSubClient {
  void (*heard)(char *, uint8_t *, unsigned int) = nullptr;
  bool on = false; int reports = 0; std::string last;
  explicit PubSubClient(WiFiClient &) {}
  void setServer(const char *, int) {}
  void setBufferSize(int) {}
  void setCallback(void (*f)(char *, uint8_t *, unsigned int)) { heard = f; }
  bool connected() { if (!WiFi.up) on = false; return on; }
  bool connect(const char *) { return on = WiFi.up; }
  void subscribe(const char *, int) {}
  bool publish(const char *, const uint8_t *m, unsigned int n) { if (!connected()) return false; reports++; last.assign((const char *)m, n); return true; }
  void loop() {}
};
