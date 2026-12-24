// Runs the real ESP32 sketch, mohar_pack.ino, on a computer with a stand-in board (test/board). Pins, keys and time are played;
// the sketch, the battery program and the signatures are the real ones. It cannot show timing on the chip, wiring or radio.
#include "mohar_pack.ino"
#include <sys/wait.h>
#include <unistd.h>

#define CHECK(x) do { if (!(x)) { printf("FAIL %s:%d %s\n%s", __FILE__, __LINE__, #x, board.printed.c_str()); fflush(stdout); _exit(1); } } while (0)
static uint8_t sk[MOHAR_ROLES][64];
static bool power() { return board.out[PIN_RELAY] != RELAY_CUTS; }             // the lamp hangs on the relay's closed contact
static void run(uint32_t ms) { for (uint32_t end = board.ms + ms; board.ms < end;) loop(); }
static void live(uint32_t seconds) { board.step = 1000; run(seconds * 1000); board.step = 0; } // the same loop, a second at a time
static void press(int pin) { board.in[pin] = LOW; run(100); board.in[pin] = HIGH; run(100); }
static void type(const char *keys) { for (; *keys; keys++) { board.key = *keys; run(100); board.key = 0; run(100); } }
/** Types a code and gives the relay the second it may take. */
static void enter(uint32_t index);
static bool said(const char *text) { bool y = board.printed.find(text) != std::string::npos; board.printed.clear(); return y; }
static const char *code(uint32_t index) { static char s[12]; snprintf(s, sizeof s, "%09u#", (unsigned)mohar_short_code(PACK_SECRET, pack.id, index)); return s; }
static void enter(uint32_t index) { type(code(index)); run(1100); }

static void w32(uint8_t *b, uint32_t v) { for (int i = 0; i < 4; i++) b[i] = (uint8_t)(v >> (8 * i)); }
/** Sends a sealed order the way the broker would. */
static void order(int role, int action, uint32_t counter, uint32_t value) {
  uint8_t t[168] = {0}; const char *A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  bool two = action == MOHAR_SCHEDULE_PAUSE; size_t n = two ? 168 : 104;
  memcpy(t, "MHR1", 4); memcpy(t + 4, pack.id, 16); t[20] = (uint8_t)role; t[21] = (uint8_t)action;
  w32(t + 24, counter); w32(t + 28, now_s); w32(t + 32, now_s + 600); w32(t + 36, value);
  crypto_ed25519_sign(t + 40, sk[role], t, 40); if (two) crypto_ed25519_sign(t + 104, sk[MOHAR_GUARDIAN], t, 40);
  std::string b; for (size_t i = 0; i < n; i += 3) { uint32_t v = t[i] << 16 | (i + 1 < n ? t[i + 1] << 8 : 0) | (i + 2 < n ? t[i + 2] : 0); for (int k = 0; k < 4; k++) b += i + (size_t)k > n ? '=' : A[v >> (18 - 6 * k) & 63]; }
  char topic[80]; strcpy(topic, t_cmd); on_message(topic, (uint8_t *)&b[0], (unsigned)b.size());
}
static void start() { board.in[PIN_SEAT] = LOW; setup(); run(300); }
/** Late, a sealed stop two days ago, ridden all the time, then parked. */
static void stopped() {
  start(); order(MOHAR_LENDER, MOHAR_SCHEDULE_PAUSE, 1, now_s + MOHAR_NOTICE); CHECK(said("accepted"));
  live(MOHAR_NOTICE + 60); CHECK(power()); // still riding
  press(PIN_RIDE); live(100); CHECK(power()); live(40); CHECK(!power());
}

static void a_paid_code_brings_the_power_back() {
  stopped(); enter(1); CHECK(said("accepted")); CHECK(power());
  CHECK(pack.credit_until > now_s); type(code(1)); CHECK(said("REFUSED")); // each code works once
}
static void a_code_works_from_the_serial_line_too() { stopped(); board.typed = code(1); run(1100); CHECK(said("accepted")); CHECK(power()); }
static void a_slip_is_not_a_wrong_code() {
  stopped(); type("12345#"); CHECK(said("9 digits")); type("1234567890#"); CHECK(said("9 digits")); CHECK(pack.bad_codes == 0);
  type("999*"); enter(1); CHECK(power());                                    // the star starts again
}
static void half_a_code_is_forgotten() { stopped(); type("123"); live(40); enter(1); CHECK(power()); }
static void a_held_key_counts_once() { start(); board.key = '7'; run(3000); board.key = 0; run(100); type("#"); CHECK(said("9 digits")); CHECK(pack.bad_codes == 0); }
static void five_wrong_codes_lock_the_keypad_for_an_hour() {
  stopped(); for (int i = 0; i < 5; i++) { type("000000001#"); CHECK(said("REFUSED")); }
  enter(1); CHECK(said("REFUSED")); CHECK(!power()); live(MOHAR_LOCKOUT); enter(1); CHECK(power());
}
static void pulled_out() {
  start(); press(PIN_RIDE); live(300); CHECK(power());                             // parked
  board.in[PIN_SEAT] = HIGH; run(400); board.in[PIN_SEAT] = LOW; run(2000); CHECK(!pack.tampered_at); // a bump in the road
  board.in[PIN_SEAT] = HIGH; run(1500); CHECK(pack.tampered_at); CHECK(said("removed")); CHECK(power());
  live(MOHAR_TAMPER_GRACE - 60); CHECK(power()); live(120); CHECK(!power()); CHECK(pack.tampers == 1);
  board.in[PIN_SEAT] = LOW; run(2000); CHECK(!power());                            // putting it back is not enough
  order(MOHAR_SERVICE, MOHAR_CLEAR_TAMPER, 1, 0); CHECK(said("accepted")); run(1500); CHECK(power()); CHECK(!pack.tampered_at);
}
static void a_removal_never_cuts_a_ride() { start(); board.in[PIN_SEAT] = HIGH; live(2 * MOHAR_TAMPER_GRACE); CHECK(pack.tampered_at); CHECK(power()); press(PIN_RIDE); live(130); CHECK(!power()); }
static void removal_is_reported_when_the_network_is_back() {
  start(); board.in[PIN_SEAT] = HIGH; run(1500); int before = mqtt.reports; WiFi.up = true; run(4000); CHECK(mqtt.reports > before);
  char want[40]; snprintf(want, sizeof want, "{\"v\":[1,1,0,%u,", (unsigned)pack.tampered_at); CHECK(mqtt.last.compare(0, strlen(want), want) == 0);
}
static void a_restart_never_blinks_the_power_off() {
  start(); press(PIN_RIDE); press(PIN_RIDE); board.watch = PIN_RELAY; board.watch_level = RELAY_CUTS; board.driven = 0;
  board.mode[PIN_RELAY] = INPUT; memset(&pack, 0, sizeof pack); setup(); run(3000); CHECK(board.driven == 0); CHECK(power());
}
static void a_stopped_battery_stays_stopped_after_a_restart() { stopped(); memset(&pack, 0, sizeof pack); setup(); CHECK(!power()); run(2000); CHECK(!power()); enter(1); CHECK(power()); }
static void a_used_code_is_remembered_when_the_power_fails_at_once() {
  stopped(); type(code(1)); CHECK(said("accepted")); memset(&pack, 0, sizeof pack); setup(); run(1100); CHECK(power()); enter(1); CHECK(said("REFUSED"));
}
static void noise_does_nothing() {
  start(); for (int i = 0; i < 20000; i++) board.typed += (char)(rand() % 256 | 1); run(5000);
  CHECK(power()); CHECK(pack.credit_until == CREDIT_UNTIL);
}

int main() {
  uint8_t s[32];
  for (int i = 0; i < MOHAR_ROLES; i++) { for (int k = 0; k < 32; k++) s[k] = (uint8_t)rand(); crypto_ed25519_key_pair(sk[i], ISSUER_KEYS + 32 * i, s); }
  for (int k = 0; k < 32; k++) PACK_SECRET[k] = (uint8_t)rand();
  for (int i = 0; i < 4; i++) board.rows[i] = PIN_ROWS[i];
  for (int i = 0; i < 3; i++) board.cols[i] = PIN_COLS[i];
  struct { const char *name; void (*f)(); } all[] = {
#define T(f) {#f, f}
    T(a_paid_code_brings_the_power_back), T(a_code_works_from_the_serial_line_too), T(a_slip_is_not_a_wrong_code), T(half_a_code_is_forgotten), T(a_held_key_counts_once),
    T(five_wrong_codes_lock_the_keypad_for_an_hour), T(pulled_out), T(a_removal_never_cuts_a_ride), T(removal_is_reported_when_the_network_is_back),
    T(a_restart_never_blinks_the_power_off), T(a_stopped_battery_stays_stopped_after_a_restart), T(a_used_code_is_remembered_when_the_power_fails_at_once), T(noise_does_nothing)};
  int bad = 0, n = 0;
  for (auto &t : all) { // every test gets a new board, in a process of its own
    fflush(stdout); pid_t child = fork(); if (!child) { t.f(); _exit(0); }
    int status = 0; waitpid(child, &status, 0); n++; if (status) bad++, printf("failed: %s\n", t.name);
  }
  printf("sketch: %d of %d tests passed on a stand-in board\n", n - bad, n);
  return bad != 0;
}
