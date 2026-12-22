/* The desktop test file, compiled as it is. Only its entry point is renamed, and a failed check reports and halts. */
#include <stdio.h>
#include <stdlib.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
static void halt(void) { printf("MOHAR BOARD TEST FAILED\n"); fflush(stdout); for (;;) vTaskDelay(1000); }
#define exit(code) halt()
#define main mohar_native_tests
#include "src/test/agent_test.inc"
