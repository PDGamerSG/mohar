// Runs the native test suite (firmware/test/agent_test.c), unchanged, on an ESP32 or on Espressif's ESP32 emulator.
// test.sh copies the sources in and compiles them. Prints "MOHAR BOARD TEST PASSED" at the end.
#include "esp_chip_info.h"
extern "C" int mohar_native_tests(void);

static void run(void *) {
  esp_chip_info_t chip;
  esp_chip_info(&chip);
  Serial.printf("MOHAR BOARD TEST on %s, %d cores, %u MHz\n", ESP.getChipModel(), chip.cores, (unsigned)getCpuFrequencyMhz());
  uint32_t t0 = millis();
  int bad = mohar_native_tests();
  fflush(stdout);
  Serial.printf("stack left at the deepest point: %u bytes of 32768\n", (unsigned)uxTaskGetStackHighWaterMark(nullptr));
  Serial.printf("MOHAR BOARD TEST %s after %u s\n", bad ? "FAILED" : "PASSED", (unsigned)((millis() - t0) / 1000));
  vTaskDelete(nullptr);
}

void setup() {
  Serial.begin(115200);
  xTaskCreatePinnedToCore(run, "mohar", 32768, nullptr, 1, nullptr, 1);
}
void loop() { delay(1000); }
