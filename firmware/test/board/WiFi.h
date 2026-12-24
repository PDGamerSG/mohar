#pragma once
enum { WL_CONNECTED = 3, WL_DISCONNECTED = 6 };
struct WiFiClient {};
struct FakeWiFi { bool up = false; void begin(const char *, const char *) {} int status() { return up ? WL_CONNECTED : WL_DISCONNECTED; } };
inline FakeWiFi WiFi;
