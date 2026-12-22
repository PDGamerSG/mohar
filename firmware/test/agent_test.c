/* Native tests of the battery agent. Seeded, so every run gives the same counts. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/mohar_agent.h"
#include "monocypher-ed25519.h"

#define NOW 1000000u
#define CHECK(x) do { if (!(x)) { printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #x); exit(1); } } while (0)

static uint32_t seed = 20261223;
static uint32_t rnd(uint32_t n) { seed = (uint32_t)((uint64_t)seed * 48271 % 2147483647); return seed % n; }
static uint8_t sk[5][64], pk[5][32], secret[32], id[16] = "DL-ER-0412", other[16] = "DL-ER-0999";

static void w32(uint8_t *b, uint32_t v) { int i; for (i = 0; i < 4; i++) b[i] = (uint8_t)(v >> (8 * i)); }
static void make(uint8_t *t, const uint8_t *who, int role, int action, uint32_t counter, uint32_t issued, uint32_t expires, uint32_t value, int signer) {
  memset(t, 0, 104); memcpy(t, "MHR1", 4); memcpy(t + 4, who, 16);
  t[20] = (uint8_t)role; t[21] = (uint8_t)action;
  w32(t + 24, counter); w32(t + 28, issued); w32(t + 32, expires); w32(t + 36, value);
  crypto_ed25519_sign(t + 40, sk[signer], t, 40);
}
static mohar_pack fresh(uint32_t credit) { mohar_pack p; mohar_init(&p, id, pk[0], secret, pk[4], NOW, credit, 0); return p; }
static void pause_token(uint8_t *t, uint32_t c) { make(t, id, MOHAR_LENDER, MOHAR_SCHEDULE_PAUSE, c, NOW, NOW + 600, NOW + MOHAR_NOTICE, MOHAR_LENDER); }

int main(void) {
  uint8_t t[104], s[32];
  uint32_t i, k, hostile = 0, accepted = 0, genuine = 0, moving_cuts = 0, early_cuts = 0, parked_cuts = 0;
  mohar_pack p;
  for (i = 0; i < 5; i++) { for (k = 0; k < 32; k++) s[k] = (uint8_t)rnd(256); crypto_ed25519_key_pair(sk[i], pk[i], s); }
  for (k = 0; k < 32; k++) secret[k] = (uint8_t)rnd(256);

  /* 1. Hostile traffic: nothing may be accepted, and nothing may change the plan to stop. */
  for (i = 0; i < 300; i++) {
    int a;
    for (a = 0; a < 9; a++) {
      uint32_t before, size = 104;
      p = fresh(NOW + MOHAR_DAY);
      switch (a) {
        case 0: size = rnd(104); for (k = 0; k < size; k++) t[k] = (uint8_t)rnd(256); break;      /* junk */
        case 1: pause_token(t, 1); memset(t + 40, 0, 64); break;                                   /* no seal */
        case 2: make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 4); break;                /* forged key */
        case 3: pause_token(t, 1); t[rnd(104)] ^= (uint8_t)(1 + rnd(255)); break;                  /* one byte changed */
        case 4: make(t, id, 1, 3, 1, NOW, NOW + 600, 0, 1); CHECK(mohar_receive(&p, t, 104, NOW) == 0); break; /* replay */
        case 5: make(t, id, 1, 2, 1, NOW - 9000, NOW - 1 - rnd(8000), NOW + MOHAR_NOTICE, 1); break; /* expired */
        case 6: make(t, other, 1, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); break;             /* another pack */
        case 7: make(t, id, 0, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 0); break;                /* payments key pausing */
        case 8: make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + rnd(MOHAR_NOTICE), 1); break;           /* real lender, no notice */
      }
      before = mohar_stop_at(&p);
      hostile++;
      if (mohar_receive(&p, t, size, NOW) == 0) accepted++;
      CHECK(mohar_stop_at(&p) == before && p.on);
    }
  }
  /* 2. Genuine traffic: all of it must work, so "refuse everything" cannot pass. */
  for (i = 0; i < 300; i++) {
    p = fresh(NOW + MOHAR_DAY);
    make(t, id, 0, MOHAR_ADD_CREDIT, 1 + i, NOW, NOW + 600, MOHAR_DAY, 0); genuine += !mohar_receive(&p, t, 104, NOW);
    make(t, id, 1, MOHAR_SCHEDULE_PAUSE, 1 + i, NOW + 1, NOW + 600, NOW + 1 + MOHAR_NOTICE, 1); genuine += !mohar_receive(&p, t, 104, NOW + 1);
    make(t, id, 1, MOHAR_CANCEL_PAUSE, 2 + i, NOW + 2, NOW + 600, 0, 1); genuine += !mohar_receive(&p, t, 104, NOW + 2);
    make(t, id, 1, MOHAR_RELEASE, 3 + i, NOW + 3, NOW + 600, 0, 1); genuine += !mohar_receive(&p, t, 104, NOW + 3);
  }
  /* 3. Random stop-and-go rides with a stop already due. Sensor faults and silences are thrown in. */
  for (i = 0; i < 2000; i++) {
    uint32_t now = NOW, still = 0;
    p = fresh(NOW - MOHAR_NOTICE - 1);
    p.stopped_at = p.last_tick = NOW;
    while (p.on && now < NOW + 4000) {
      int mode = (int)rnd(5); /* 0,1 drive  2,3 stand  4 blind */
      uint32_t secs = 5 + rnd(mode < 2 ? 200 : 115);
      for (k = 0; k < secs && p.on; k += 5) {
        int was = p.on, speed = mode < 2 ? 50 + (int)rnd(200) : 0;
        now += 5;
        still = mode == 2 || mode == 3 ? still + 5 : 0;
        mohar_tick(&p, speed, mode < 2 ? 9000 : 200, mode != 4, now);
        if (was && !p.on) { if (speed || mode == 4) moving_cuts++; else if (still < MOHAR_PARK_SECONDS) early_cuts++; }
      }
    }
    for (k = 0; k < 30 && p.on; k++) mohar_tick(&p, 0, 200, 1, now += 5);
    parked_cuts += !p.on;
  }
  CHECK(moving_cuts == 0 && early_cuts == 0 && parked_cuts == 2000);

  /* 4. Current alone counts as motion, and silence is never proof of standing still. */
  p = fresh(NOW - MOHAR_NOTICE - 1);
  for (k = 1; k < 100; k++) CHECK(mohar_tick(&p, 0, 5000, 1, NOW + 5 * k));
  p = fresh(NOW - MOHAR_NOTICE - 1);
  CHECK(mohar_tick(&p, 0, 0, 1, NOW + 5000));

  /* 5. A pause sealed before a payment cannot arrive after it. */
  p = fresh(NOW); pause_token(t, 1); { uint8_t pay[104]; make(pay, id, 0, 1, 1, NOW + 5, NOW + 600, MOHAR_DAY, 0);
    CHECK(mohar_receive(&p, pay, 104, NOW + 6) == 0 && mohar_receive(&p, t, 104, NOW + 7) == MOHAR_ERR_STALE); }

  /* 6. Backup codes: once each, one day each, guessing locks the keypad. */
  p = fresh(NOW - MOHAR_NOTICE - 1);
  for (k = 1; k <= 30; k++) mohar_tick(&p, 0, 0, 1, NOW + 5 * k);
  CHECK(!p.on);
  i = mohar_short_code(secret, id, 1);
  CHECK(i < 1000000000u && mohar_code(&p, i, NOW + 200) == 0 && p.on && p.credit_until == NOW + 200 + MOHAR_DAY);
  CHECK(mohar_code(&p, i, NOW + 201) == MOHAR_ERR_CODE);
  for (k = 0; k < 4; k++) mohar_code(&p, 1000000000u, NOW + 202);
  CHECK(mohar_code(&p, mohar_short_code(secret, id, 2), NOW + 203) == MOHAR_ERR_KEYPAD);
  CHECK(mohar_code(&p, mohar_short_code(secret, id, 2), NOW + 203 + MOHAR_LOCKOUT) == 0);

  /* 7. Emergency: works while stopped, four hours, once in 30 days. */
  p = fresh(NOW - MOHAR_NOTICE - 1);
  for (k = 1; k <= 30; k++) mohar_tick(&p, 0, 0, 1, NOW + 5 * k);
  CHECK(!p.on && mohar_emergency(&p, NOW + 200) == 0 && p.on && mohar_emergency(&p, NOW + 300) == MOHAR_ERR_EMERGENCY);
  CHECK(mohar_stop_at(&p) == NOW + 200 + MOHAR_EMERGENCY);

  /* 8. Release ends lender control; tamper stops a pack until the service key clears it. */
  p = fresh(NOW); make(t, id, 1, MOHAR_RELEASE, 9, NOW, NOW + 600, 0, 1); CHECK(!mohar_receive(&p, t, 104, NOW) && mohar_stop_at(&p) == 0);
  make(t, id, 1, 2, 10, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(mohar_receive(&p, t, 104, NOW) == MOHAR_ERR_RELEASED);
  mohar_tamper(&p, NOW); for (k = 1; k <= 30; k++) mohar_tick(&p, 0, 0, 1, NOW + 5 * k); CHECK(p.on); /* false-alarm grace */
  for (; k <= 360; k++) mohar_tick(&p, 0, 0, 1, NOW + 5 * k);
  CHECK(!p.on);
  make(t, id, 0, 1, 1, NOW, NOW + 6000, MOHAR_DAY, 0); CHECK(!mohar_receive(&p, t, 104, NOW + 2000) && !p.on);
  make(t, id, 2, MOHAR_CLEAR_TAMPER, 1, NOW, NOW + 6000, 0, 2); CHECK(!mohar_receive(&p, t, 104, NOW + 2001) && p.on);

  /* 9. Speed cap: same notice, same parked rule, lifted at once by a payment. */
  p = fresh(NOW + 9 * MOHAR_DAY);
  make(t, id, 1, MOHAR_LIMP, 1, NOW, NOW + 600, NOW + 100, 1); CHECK(mohar_receive(&p, t, 104, NOW) == MOHAR_ERR_NOTICE);
  make(t, id, 1, MOHAR_LIMP, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(!mohar_receive(&p, t, 104, NOW));
  i = NOW + MOHAR_NOTICE;
  for (k = 0; k < 100; k++) CHECK(mohar_tick(&p, 150, 9000, 1, i += 5) == 1);
  for (k = 0; k < 30; k++) mohar_tick(&p, 0, 0, 1, i += 5);
  CHECK(mohar_tick(&p, 0, 0, 1, i) == 2);
  make(t, id, 0, 1, 1, i, i + 600, MOHAR_DAY, 0); CHECK(!mohar_receive(&p, t, 104, i) && mohar_tick(&p, 0, 0, 1, i) == 1);

  /* 10. A stolen lender key: the root key replaces it, and the old one stops working. */
  { uint8_t r[136];
    p = fresh(NOW + MOHAR_DAY);
    memset(r, 0, sizeof r); memcpy(r, "MHR1", 4); memcpy(r + 4, id, 16); r[20] = MOHAR_ROOT; r[21] = MOHAR_ROTATE_KEY;
    w32(r + 24, 1); w32(r + 28, NOW); w32(r + 32, NOW + 600); w32(r + 36, MOHAR_LENDER); memcpy(r + 40, pk[4], 32);
    crypto_ed25519_sign(r + 72, sk[1], r, 72); CHECK(mohar_receive(&p, r, 136, NOW) == MOHAR_ERR_SEAL);
    crypto_ed25519_sign(r + 72, sk[3], r, 72); CHECK(mohar_receive(&p, r, 136, NOW) == MOHAR_OK);
    pause_token(t, 1); CHECK(mohar_receive(&p, t, 104, NOW) == MOHAR_ERR_SEAL);
    make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 4); CHECK(mohar_receive(&p, t, 104, NOW) == MOHAR_OK); }

  /* 11. The pack signs its own log head. */
  { uint8_t rep[MOHAR_REPORT_SIZE], sig[64]; mohar_attest(&p, rep, sig);
    CHECK(!crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); rep[30] ^= 1;
    CHECK(crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); }

  CHECK(accepted == 0 && genuine == 1200);
  printf("{\"hostile\":%u,\"hostileAccepted\":%u,\"genuine\":1200,\"genuineAccepted\":%u,\"rides\":2000,\"cutsWhileMoving\":%u,\"cutsBeforeTwoMinutes\":%u,\"cutsWhenParked\":%u,\"stateBytes\":%u}\n",
         hostile, accepted, genuine, moving_cuts, early_cuts, parked_cuts, (unsigned)sizeof(mohar_pack));
  return 0;
}
