/* Tests of the charter. Seeded, so every run is the same. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/mohar_charter.h"
#define CHECK(x) do { if (!(x)) { printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #x); exit(1); } } while (0)
#define NOW 1800007200u /* Friday, 3:30 pm in India */
static uint32_t seed = 20261224;
static uint32_t rnd(uint32_t n) { seed = (uint32_t)((uint64_t)seed * 48271 % 2147483647); return seed % n; }
static uint8_t sk[5][64], keys[5 * 32], dev[32], id[16] = "DOOR-0001";
static uint32_t count_of[5];
static mohar_charter c;
static uint8_t why = MOHAR_WHY_CONTRACT;
enum { USER, OWNER, HELPER, JUDGE, STRANGER, NOBODY };
enum { LOCK = 1, LIGHT, UNLOCK, SHUT_OUT, WIPE };
/* A front door: lock (safe), light 0 to 100 (plain), unlock (risky), shut the tenant out (takes), wipe the log (never). */
static const mohar_rule DOOR[] = {
  { LOCK, MOHAR_SAFE, 7, 0, 0, 1, 0, 0 }, { LIGHT, MOHAR_PLAIN, 7, 0, 0, 100, 5, 0 }, { UNLOCK, MOHAR_RISKY, 7, 0, 0, 1, 0, 0 },
  { SHUT_OUT, MOHAR_TAKES, 2, 1, 0, 0, 0, MOHAR_NOTICE }, { WIPE, MOHAR_NEVER, 0, 0, 0, 0, 0, 0 } };
static void put(uint8_t *b, uint32_t v) { b[0] = (uint8_t)v; b[1] = (uint8_t)(v >> 8); b[2] = (uint8_t)(v >> 16); b[3] = (uint8_t)(v >> 24); }
static uint32_t make(uint8_t *t, int says, int signs, int second, uint8_t action, uint32_t value, uint32_t issued, uint32_t expires) {
  memset(t, 0, MOHAR_ORDER_TWO); memcpy(t, "MHC1", 4); memcpy(t + 4, id, 16);
  t[20] = (uint8_t)says; t[21] = action; t[22] = why; put(t + 24, ++count_of[says]); put(t + 28, issued); put(t + 32, expires); put(t + 36, value);
  crypto_ed25519_sign(t + 40, sk[signs], t, 40);
  if (second == NOBODY) return MOHAR_ORDER_SIZE;
  crypto_ed25519_sign(t + 104, sk[second], t, 40);
  return MOHAR_ORDER_TWO;
}
static int tell(int who, int second, uint8_t action, uint32_t value, uint32_t now) { uint8_t t[MOHAR_ORDER_TWO]; uint32_t n = make(t, who, who, second, action, value, now, now + 100); return mohar_order(&c, t, n, now); }
static void fresh(void) { memset(count_of, 0, sizeof count_of); CHECK(!mohar_charter_init(&c, id, keys, dev, DOOR, 5, NOW)); }
/* Lets time pass in steps of five seconds and returns the first order that starts, and when. */
static uint32_t live(int busy, int ok, uint32_t from, uint32_t to, uint32_t *at) { uint32_t t, r; for (t = from; t <= to; t += 5) if ((r = mohar_charter_tick(&c, busy, ok, t))) { *at = t; return r; } return 0; }

int main(void) {
  uint8_t s[32], t[MOHAR_ORDER_TWO], rep[MOHAR_CHARTER_REPORT], sig[64]; uint32_t i, k, n, at = 0, due, tried = 0, wrong = 0, sound = 0;
  for (i = 0; i < 5; i++) { for (k = 0; k < 32; k++) s[k] = (uint8_t)rnd(256); crypto_ed25519_key_pair(sk[i], keys + 32 * i, s); }
  for (k = 0; k < 32; k++) dev[k] = (uint8_t)rnd(256);

  /* The kinds. */
  fresh();
  CHECK(!tell(USER, NOBODY, LOCK, 1, NOW)); CHECK(!tell(HELPER, NOBODY, LOCK, 1, NOW));
  CHECK(!tell(HELPER, NOBODY, LIGHT, 80, NOW)); CHECK(tell(HELPER, NOBODY, LIGHT, 80, NOW + 4) == MOHAR_ERR_SOON); CHECK(tell(OWNER, NOBODY, LIGHT, 101, NOW + 9) == MOHAR_ERR_RANGE); CHECK(tell(OWNER, NOBODY, LIGHT, (uint32_t)-1, NOW + 9) == MOHAR_ERR_RANGE);
  CHECK(tell(HELPER, NOBODY, UNLOCK, 1, NOW) == MOHAR_ERR_CONFIRM); CHECK(tell(HELPER, HELPER, UNLOCK, 1, NOW) == MOHAR_ERR_CONFIRM); CHECK(tell(HELPER, OWNER, UNLOCK, 1, NOW) == MOHAR_ERR_CONFIRM); CHECK(tell(OWNER, NOBODY, UNLOCK, 1, NOW) == MOHAR_ERR_CONFIRM);
  CHECK(!tell(HELPER, USER, UNLOCK, 1, NOW)); CHECK(!tell(USER, NOBODY, UNLOCK, 1, NOW));
  CHECK(tell(OWNER, JUDGE, WIPE, 0, NOW) == MOHAR_ERR_NEVER); CHECK(tell(USER, USER, WIPE, 0, NOW) == MOHAR_ERR_NEVER); CHECK(tell(USER, NOBODY, 77, 0, NOW) == MOHAR_ERR_UNKNOWN);
  n = make(t, HELPER, HELPER, USER, UNLOCK, 1, NOW, NOW + 86400); CHECK(mohar_order(&c, t, n, NOW) == MOHAR_ERR_EXPIRED); /* a confirmation for "some time today" */

  /* Taking it away. */
  fresh(); due = NOW + MOHAR_NOTICE + 3600;
  CHECK(tell(OWNER, NOBODY, SHUT_OUT, due, NOW) == MOHAR_ERR_COSIGN); CHECK(tell(OWNER, OWNER, SHUT_OUT, due, NOW) == MOHAR_ERR_COSIGN); CHECK(tell(OWNER, USER, SHUT_OUT, due, NOW) == MOHAR_ERR_COSIGN);
  CHECK(tell(HELPER, JUDGE, SHUT_OUT, due, NOW) == MOHAR_ERR_HELPER); CHECK(tell(JUDGE, JUDGE, SHUT_OUT, due, NOW) == MOHAR_ERR_ROLE); CHECK(tell(OWNER, JUDGE, SHUT_OUT, NOW + MOHAR_NOTICE - 1, NOW) == MOHAR_ERR_NOTICE);
  why = 0; CHECK(tell(OWNER, JUDGE, SHUT_OUT, due, NOW) == MOHAR_ERR_WHY); why = MOHAR_WHYS; CHECK(tell(OWNER, JUDGE, SHUT_OUT, due, NOW) == MOHAR_ERR_FORMAT); why = MOHAR_WHY_CONTRACT;
  CHECK(!tell(OWNER, JUDGE, SHUT_OUT, due, NOW)); CHECK(!live(0, 1, NOW, due - 5, &at)); CHECK(!live(1, 1, due, due + 600, &at)); CHECK(!live(0, 0, due + 605, due + 900, &at));
  CHECK(live(0, 1, due + 905, due + 86400, &at) == SHUT_OUT); CHECK((at + 19800) % 86400 >= MOHAR_OPEN_FLOOR && (at + 19800) % 86400 < MOHAR_CLOSE_FLOOR && at >= due + 900 + MOHAR_PARK_SECONDS); CHECK(!live(0, 1, at + 5, at + 86400, &at));
  fresh(); CHECK(!tell(OWNER, JUDGE, SHUT_OUT, due, NOW)); CHECK(!tell(JUDGE, NOBODY, MOHAR_LIFT, 0, NOW)); CHECK(!live(0, 1, NOW, due + 4 * 86400, &at)); CHECK(tell(HELPER, NOBODY, MOHAR_LIFT, 0, c.clock) == MOHAR_ERR_ROLE);

  /* In use, and silence. */
  { mohar_rule arm[2] = { { 1, MOHAR_SAFE, 7, 0, 0, 0, 0, 0 }, { 2, MOHAR_PLAIN, 7, 1, 0, 90, 0, 0 } };
    memset(count_of, 0, sizeof count_of); CHECK(!mohar_charter_init(&c, id, keys, dev, arm, 2, NOW)); CHECK(tell(USER, NOBODY, 2, 10, NOW) == MOHAR_ERR_BUSY); /* nothing known yet */
    mohar_charter_tick(&c, 0, 1, NOW); n = make(t, OWNER, OWNER, NOBODY, 2, 10, NOW, NOW + 9999); mohar_charter_tick(&c, 1, 1, NOW + 5); CHECK(mohar_order(&c, t, n, NOW + 5) == MOHAR_ERR_BUSY);
    mohar_charter_tick(&c, 0, 1, NOW + 10); CHECK(mohar_order(&c, t, n, NOW + 10) == MOHAR_ERR_REPLAY); /* a refused order cannot be sent again when the moment is better */
    CHECK(!tell(OWNER, NOBODY, 2, 10, NOW + 12)); CHECK(tell(OWNER, NOBODY, 2, 10, NOW + 40) == MOHAR_ERR_BUSY); CHECK(!tell(HELPER, NOBODY, 1, 0, NOW + 41)); }

  /* Below the floor: the machine obeys nothing. */
  { mohar_rule r[2]; memset(r, 0, sizeof r); r[0].number = 1; r[0].kind = MOHAR_SAFE; r[0].who = 1;
#define BAD(want, change) do { mohar_rule b[2]; memcpy(b, r, sizeof b); b[1] = DOOR[3]; change; CHECK(mohar_charter_fault(b, 2) == (want)); } while (0)
    BAD(0, (void)0); BAD(MOHAR_CHARTER_TAKES, b[1].who |= MOHAR_BIT(MOHAR_HELPER)); BAD(MOHAR_CHARTER_TAKES, b[1].notice = 3600); BAD(MOHAR_CHARTER_TAKES, b[1].idle = 0); BAD(MOHAR_CHARTER_NUMBER, b[1].number = 1); BAD(MOHAR_CHARTER_NUMBER, b[1].number = 255);
    BAD(MOHAR_CHARTER_SAFE, b[0].who = 2); BAD(MOHAR_CHARTER_SAFE, b[0].idle = 1); BAD(MOHAR_CHARTER_NO_WAY_OUT, b[0].kind = MOHAR_PLAIN); BAD(MOHAR_CHARTER_RANGE, b[0].low = 2); BAD(MOHAR_CHARTER_KIND, b[1].kind = 9); BAD(MOHAR_CHARTER_WHO, b[0].who = 16);
    r[0].who = 2; CHECK(mohar_charter_init(&c, id, keys, dev, r, 1, NOW) == MOHAR_CHARTER_SAFE); count_of[OWNER] = 0; CHECK(tell(OWNER, NOBODY, 1, 0, NOW) == MOHAR_ERR_UNKNOWN); }

  /* 4,000 hostile orders: noise, changed bytes, stranger's keys, wrong second person. None may be obeyed. */
  fresh(); CHECK(!mohar_charter_tick(&c, 0, 1, NOW));
  for (i = 0; i < 4000; i++) {
    int who = (int)rnd(4), way = (int)rnd(4);
    if (i % 200 == 0) fresh();
    if (way == 0) { n = rnd(2) ? MOHAR_ORDER_SIZE : MOHAR_ORDER_TWO; for (k = 0; k < n; k++) t[k] = (uint8_t)rnd(256); if (rnd(2)) memcpy(t, "MHC1", 4); }
    else if (way == 1) { n = make(t, who, who, NOBODY, LOCK, 1, NOW, NOW + 100); t[rnd(n)] ^= (uint8_t)(1 + rnd(255)); }
    else if (way == 2) n = make(t, who, STRANGER, rnd(2) ? STRANGER : NOBODY, (uint8_t)(1 + rnd(5)), 1, NOW, NOW + 100);
    else n = make(t, HELPER, HELPER, (int[]){ HELPER, OWNER, JUDGE, STRANGER, NOBODY }[rnd(5)], rnd(2) ? UNLOCK : SHUT_OUT, due, NOW, NOW + 100);
    tried++; wrong += mohar_order(&c, t, n, NOW) == 0;
  }
  CHECK(!wrong);
  for (i = 0; i < 1000; i++) { if (i % 200 == 0) fresh(); sound += !tell((int)rnd(3), NOBODY, LOCK, rnd(2), NOW); }
  CHECK(sound == 1000);

  mohar_charter_report(&c, rep, sig); { uint8_t h[32]; mohar_charter_hash(DOOR, 5, h); CHECK(!memcmp(rep + 62, h, 32) && !crypto_ed25519_check(sig, c.device_key + 32, rep, sizeof rep)); }
  printf("charter: %u hostile orders, %u obeyed. %u of 1000 proper orders obeyed.\n", tried, wrong, sound);
  return 0;
}
