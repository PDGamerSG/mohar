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
static mohar_pack fresh(uint32_t credit) { mohar_pack p; mohar_init(&p, id, (const uint8_t *)pk, secret, pk[4], NOW, credit, 0); return p; }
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

  /* 12. Firmware: sealed offer, checked image, parked start, automatic undo, no way back to an old version. */
  { uint8_t u[136], image[3000], h[64]; int bad;
    for (k = 0; k < sizeof image; k++) image[k] = (uint8_t)rnd(256);
    crypto_sha512(h, image, sizeof image);
#define OFFER(version, signer, count) do { memset(u, 0, sizeof u); memcpy(u, "MHR1", 4); memcpy(u + 4, id, 16); u[20] = MOHAR_ROOT; u[21] = MOHAR_UPDATE; \
      w32(u + 24, count); w32(u + 28, NOW); w32(u + 32, NOW + 90000); w32(u + 36, version); memcpy(u + 40, h, 32); crypto_ed25519_sign(u + 72, sk[signer], u, 72); } while (0)
    p = fresh(NOW + MOHAR_DAY);
    CHECK(mohar_update_data(&p, image, 10) == MOHAR_ERR_VALUE);                     /* nothing was offered */
    OFFER(2, 1, 1); CHECK(mohar_receive(&p, u, 136, NOW) == MOHAR_ERR_SEAL);        /* the lender cannot install firmware */
    OFFER(1, 3, 1); CHECK(mohar_receive(&p, u, 136, NOW) == MOHAR_ERR_ROLLBACK);
    for (bad = 1; bad >= 0; bad--) {
      OFFER(2, 3, 2u - (uint32_t)bad); CHECK(mohar_receive(&p, u, 136, NOW) == MOHAR_OK);
      if (bad) image[1234] ^= 1;
      for (k = 0; k < sizeof image; k += 500) CHECK(!mohar_update_data(&p, image + k, 500));
      CHECK(mohar_update_end(&p, NOW) == (bad ? MOHAR_ERR_IMAGE : MOHAR_OK));
      if (bad) image[1234] ^= 1;
    }
    i = NOW;
    for (k = 0; k < 200; k++) { mohar_tick(&p, 180, 9000, 1, i += 5); CHECK(!mohar_update_due(&p) && mohar_update_started(&p, i)); } /* never while riding */
    for (k = 0; k < 26; k++) mohar_tick(&p, 0, 0, 1, i += 5);
    CHECK(mohar_update_due(&p) && !mohar_update_started(&p, i) && p.fw_version == 2);
    for (k = 0; k < 119; k++) mohar_tick(&p, 0, 0, 1, i += 5);
    CHECK(p.fw_version == 2); mohar_tick(&p, 0, 0, 1, i += 5); CHECK(p.fw_version == 1 && p.on);  /* never said it was healthy */
    OFFER(2, 3, 3); CHECK(!mohar_receive(&p, u, 136, i) && !mohar_update_data(&p, image, sizeof image) && !mohar_update_end(&p, i));
    mohar_tick(&p, 0, 0, 1, i += 5); CHECK(!mohar_update_started(&p, i) && !mohar_update_healthy(&p, i));
    for (k = 0; k < 300; k++) mohar_tick(&p, 0, 0, 1, i += 5);
    CHECK(p.fw_version == 2);
    OFFER(2, 3, 4); CHECK(mohar_receive(&p, u, 136, i) == MOHAR_ERR_ROLLBACK); }

  /* 13. Heat: alarm on level or on a fast rise, charging refused, the ride goes on. Use is counted exactly. */
  p = fresh(NOW + MOHAR_DAY); i = NOW;
  for (k = 0; k < 60; k++) { i += 60; CHECK(mohar_health(&p, 300, 10000, 1, i)); }
  CHECK(p.used_mah == 9833 && !p.hot_at);                                          /* 59 minutes at 10 A */
  CHECK(!mohar_health(&p, 410, 10000, 1, i += 60) && p.hot_at && p.heat_alarms == 1); /* +11 C in a minute */
  for (k = 0; k < 40; k++) CHECK(mohar_tick(&p, 180, 9000, 1, i += 5) == 1);
  for (k = 0; k < 31; k++) CHECK(!mohar_health(&p, 300, 0, 1, i += 60) || !p.hot_at);
  CHECK(!p.hot_at && mohar_health(&p, 300, 0, 1, i += 60));
  CHECK(!mohar_health(&p, -10, 0, 1, i += 60) && !mohar_health(&p, 300, 0, 0, i += 60));
  p = fresh(NOW + MOHAR_DAY);
  for (k = 0, i = NOW; k < 40; k++) mohar_health(&p, 300 + 9 * (int)k, 0, 1, i += 60);
  CHECK(p.hot_at && p.temp_max == 651 && p.warm_seconds == 23 * 60);

  /* 14. Passport and proof of identity are signed by the pack and by nobody else. */
  { uint8_t rep[MOHAR_PASSPORT_SIZE], sig[64], nonce[32] = {7}, m[54]; mohar_passport(&p, rep, sig);
    CHECK(!crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); rep[34] ^= 1; CHECK(crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep));
    mohar_prove(&p, nonce, sig); memcpy(m, "MHRWHO", 6); memcpy(m + 6, id, 16); memcpy(m + 22, nonce, 32);
    CHECK(!crypto_ed25519_check(sig, p.device_key + 32, m, sizeof m)); m[22]++; CHECK(crypto_ed25519_check(sig, p.device_key + 32, m, sizeof m)); }

  CHECK(accepted == 0 && genuine == 1200);
  printf("{\"hostile\":%u,\"hostileAccepted\":%u,\"genuine\":1200,\"genuineAccepted\":%u,\"rides\":2000,\"cutsWhileMoving\":%u,\"cutsBeforeTwoMinutes\":%u,\"cutsWhenParked\":%u,\"stateBytes\":%u}\n",
         hostile, accepted, genuine, moving_cuts, early_cuts, parked_cuts, (unsigned)sizeof(mohar_pack));
  return 0;
}
