// Test keys. sketch_test.cpp makes them before the sketch starts.
#pragma once
#include <stdint.h>
#define PACK_ID "EDGE-0A1B2C"
#define ROOM_ID "abcdefgh23"
#define MQTT_HOST "broker.example.org"
#define WIFI_NAME "test"
#define WIFI_PASSWORD ""
#define PROVISIONED_AT 1058400u /* 11:30 on a Tuesday morning in India */
#define CREDIT_UNTIL (PROVISIONED_AT - 86400u) /* one day late */
#define GRACE_SECONDS 0u
static uint8_t PACK_SECRET[32], ISSUER_KEYS[160];
