/* Native tests of the battery agent. Seeded, so every run gives the same counts. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/mohar_agent.h"
#include "monocypher-ed25519.h"

#define NOW 1058400u /* 11:30 on a Tuesday morning in India */
#define CHECK(x) do { if (!(x)) { printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #x); exit(1); } } while (0)

static uint32_t seed = 20261223;
static uint32_t rnd(uint32_t n) { seed = (uint32_t)((uint64_t)seed * 48271 % 2147483647); return seed % n; }
static uint8_t sk[6][64], pk[6][32], secret[32], id[16] = "DL-ER-0412", other[16] = "DL-ER-0999";

static void w32(uint8_t *b, uint32_t v) { int i; for (i = 0; i < 4; i++) b[i] = (uint8_t)(v >> (8 * i)); }
static void make(uint8_t *t, const uint8_t *who, int role, int action, uint32_t counter, uint32_t issued, uint32_t expires, uint32_t value, int signer) {
  memset(t, 0, 168); memcpy(t, "MHR1", 4); memcpy(t + 4, who, 16);
  t[20] = (uint8_t)role; t[21] = (uint8_t)action;
  w32(t + 24, counter); w32(t + 28, issued); w32(t + 32, expires); w32(t + 36, value);
  crypto_ed25519_sign(t + 40, sk[signer], t, 40);
  crypto_ed25519_sign(t + 104, sk[MOHAR_GUARDIAN], t, 40); /* read only when the token is sent as a limit */
}
/* A real host sends 168 bytes for a limit and 104 for the rest. */
static uint32_t len(const uint8_t *t) { return t[21] == MOHAR_SCHEDULE_PAUSE || t[21] == MOHAR_LIMP || t[21] == MOHAR_NO_CHARGE ? MOHAR_LIMIT_SIZE : MOHAR_TOKEN_SIZE; }
static int send(mohar_pack *p, const uint8_t *t, uint32_t now) { return mohar_receive(p, t, len(t), now); }
/* Lives through time in five-second steps. */
static uint32_t live(mohar_pack *p, uint32_t from, uint32_t seconds, int activity, int in_use) { uint32_t e = from + seconds; while (from < e) mohar_tick(p, activity, activity ? 9000 : 200, in_use, 1, from += 5); return from; }
static mohar_pack fresh(uint32_t credit) { mohar_pack p; mohar_init(&p, id, (const uint8_t *)pk, secret, pk[5], NOW, credit, 0, MOHAR_BATTERY); return p; }
static mohar_pack machine(int kind) { mohar_pack p; mohar_init(&p, id, (const uint8_t *)pk, secret, pk[5], NOW, NOW - MOHAR_DAY, 0, (uint8_t)kind); return p; }
static void pause_token(uint8_t *t, uint32_t c) { make(t, id, MOHAR_LENDER, MOHAR_SCHEDULE_PAUSE, c, NOW, NOW + 600, NOW + MOHAR_NOTICE, MOHAR_LENDER); }
/* A battery whose sealed pause is due and whose notice has been lived through. */
static mohar_pack due(uint32_t *now) { mohar_pack p = fresh(NOW - MOHAR_DAY); uint8_t t[200]; pause_token(t, 1); CHECK(!send(&p, t, NOW)); *now = live(&p, NOW, MOHAR_NOTICE, 100, 1); CHECK(p.on); return p; }

int main(void) {
  uint8_t t[200], s[32];
  uint32_t i, k, hostile = 0, accepted = 0, genuine = 0, moving_cuts = 0, early_cuts = 0, parked_cuts = 0;
  mohar_pack p;
  for (i = 0; i < 6; i++) { for (k = 0; k < 32; k++) s[k] = (uint8_t)rnd(256); crypto_ed25519_key_pair(sk[i], pk[i], s); }
  for (k = 0; k < 32; k++) secret[k] = (uint8_t)rnd(256);

  /* 1. Hostile traffic: nothing may be accepted, and nothing may change the plan to stop. */
  for (i = 0; i < 300; i++) {
    int a;
    for (a = 0; a < 14; a++) {
      uint32_t before, size;
      p = fresh(NOW + MOHAR_DAY);
      switch (a) {
        case 0: for (k = 0; k < 200; k++) t[k] = (uint8_t)rnd(256); break;      /* junk */
        case 1: pause_token(t, 1); memset(t + 40, 0, 128); break;                                  /* no seal */
        case 2: make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 5); break;                /* forged key */
        case 3: pause_token(t, 1); t[rnd(168)] ^= (uint8_t)(1 + rnd(255)); break;                  /* one byte changed */
        case 4: make(t, id, 1, 3, 1, NOW, NOW + 600, 0, 1); CHECK(send(&p, t, NOW) == 0); break; /* replay */
        case 5: make(t, id, 1, 2, 1, NOW - 9000, NOW - 1 - rnd(8000), NOW + MOHAR_NOTICE, 1); break; /* expired */
        case 6: make(t, other, 1, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); break;             /* another pack */
        case 7: make(t, id, 0, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 0); break;                /* payments key pausing */
        case 8: make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + rnd(MOHAR_NOTICE), 1); break;           /* real lender, no notice */
        /* From here on the thief holds the lender's genuine key, or more. */
        case 9: pause_token(t, 1); break;                                                          /* sent below without the second signature */
        case 10: pause_token(t, 1); crypto_ed25519_sign(t + 104, sk[1], t, 40); break;             /* signs twice with the same key */
        case 11: make(t, id, 1, a & 1 ? 2 : 6, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); p.credit_until = NOW + MOHAR_NOTICE + 1 + rnd(9 * MOHAR_DAY); break; /* both keys, but the user has paid */
        case 12: make(t, id, 4, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 4); break;               /* the guardian alone */
        case 13: make(t, id, 1, 3, 1001 + rnd(4000000000u), NOW, NOW + 600, 0, 1); break;          /* uses up the counter, so nobody can lift a limit later */
      }
      size = a == 0 ? rnd(200) : a == 9 ? 104 : len(t);
      before = mohar_stop_at(&p);
      hostile++;
      if (mohar_receive(&p, t, size, NOW) == 0) accepted++;
      CHECK(mohar_stop_at(&p) == before && p.on);
    }
  }
  /* 2. Genuine traffic: all of it must work, so "refuse everything" cannot pass. */
  for (i = 0; i < 300; i++) {
    p = fresh(NOW - MOHAR_DAY);
    make(t, id, 0, MOHAR_ADD_CREDIT, 1 + i, NOW, NOW + 600, MOHAR_DAY, 0); genuine += !send(&p, t, NOW);
    make(t, id, 1, MOHAR_SCHEDULE_PAUSE, 1 + i, NOW + 1, NOW + 600, NOW + 1 + MOHAR_NOTICE, 1); genuine += !send(&p, t, NOW + 1);
    make(t, id, 1, MOHAR_CANCEL_PAUSE, 2 + i, NOW + 2, NOW + 600, 0, 1); genuine += !send(&p, t, NOW + 2);
    make(t, id, 1, MOHAR_RELEASE, 3 + i, NOW + 3, NOW + 600, 0, 1); genuine += !send(&p, t, NOW + 3);
  }
  /* 3. Random stop-and-go rides with a stop already due. Sensor faults, silences and traffic jams are thrown in. */
  for (i = 0; i < 2000; i++) {
    uint32_t now = NOW, still = 0;
    p = fresh(NOW - MOHAR_DAY);
    p.pause_at = NOW; /* notice already lived through */
    while (p.on && now < NOW + 4000) {
      int mode = (int)rnd(6); /* 0,1 drive  2,3 stand, key off  4 blind  5 a jam: standing, key on */
      uint32_t secs = 5 + rnd(mode < 2 ? 200 : mode == 5 ? 1200 : 115);
      for (k = 0; k < secs && p.on; k += 5) {
        int was = p.on, speed = mode < 2 ? 50 + (int)rnd(200) : 0;
        now += 5;
        still = mode == 2 || mode == 3 || mode == 5 ? still + 5 : 0;
        mohar_tick(&p, speed, mode < 2 ? 9000 : 200, mode < 2 || mode == 5, mode != 4, now);
        if (was && !p.on) { if (speed || mode == 4) moving_cuts++; else if (still < (mode == 5 ? 1800 : MOHAR_PARK_SECONDS)) early_cuts++; }
      }
    }
    for (k = 0; k < 30 && p.on; k++) mohar_tick(&p, 0, 200, 0, 1, now += 5);
    parked_cuts += !p.on;
  }
  CHECK(moving_cuts == 0 && early_cuts == 0 && parked_cuts == 2000);

  /* 4. Current alone counts as motion, and silence is never proof of standing still. */
  p = due(&i);
  for (k = 1; k < 100; k++) CHECK(mohar_tick(&p, 0, 5000, 0, 1, i += 5));
  p = due(&i);
  CHECK(mohar_tick(&p, 0, 0, 0, 1, i + 5000));

  /* 5. A pause sealed before a payment cannot arrive after it. */
  p = fresh(NOW); pause_token(t, 1); { uint8_t pay[200]; make(pay, id, 0, 1, 1, NOW + 5, NOW + 600, MOHAR_DAY, 0);
    CHECK(send(&p, pay, NOW + 6) == 0 && send(&p, t, NOW + 7) == MOHAR_ERR_STALE); }

  /* 6. Backup codes: once each, one day each, guessing locks the keypad. */
  p = due(&k); i = live(&p, k, 150, 0, 0);
  CHECK(!p.on);
  k = mohar_short_code(secret, id, 1);
  CHECK(k < 1000000000u && mohar_code(&p, k, i) == 0 && p.on && p.credit_until == i + MOHAR_DAY);
  CHECK(mohar_code(&p, k, i + 1) == MOHAR_ERR_CODE);
  for (k = 0; k < 4; k++) mohar_code(&p, 1000000000u, i + 2);
  CHECK(mohar_code(&p, mohar_short_code(secret, id, 2), i + 3) == MOHAR_ERR_KEYPAD);
  CHECK(mohar_code(&p, mohar_short_code(secret, id, 2), i + 3 + MOHAR_LOCKOUT) == 0);

  /* 7. Emergency: works while stopped, four hours, once in 30 days, and without the speed cap. */
  p = due(&k); i = live(&p, k, 150, 0, 0);
  CHECK(!p.on && mohar_emergency(&p, i) == 0 && p.on && mohar_emergency(&p, i + 100) == MOHAR_ERR_EMERGENCY);
  CHECK(mohar_stop_at(&p) == i + MOHAR_EMERGENCY);
  live(&p, i, MOHAR_EMERGENCY - 5, 0, 0); CHECK(p.on);
  p = fresh(NOW - 3 * MOHAR_DAY); i = live(&p, NOW, 200, 0, 0); CHECK(p.on && p.limited && !mohar_emergency(&p, i) && !p.limited);
  live(&p, i, 3600, 0, 0); CHECK(!p.limited);

  /* 8. Release ends lender control for good. After it a removal alarm rings but cannot stop the owner. Before it, it can. */
  p = fresh(NOW); make(t, id, 1, MOHAR_RELEASE, 9, NOW, NOW + 600, 0, 1); CHECK(!send(&p, t, NOW) && mohar_stop_at(&p) == 0 && mohar_limp_at(&p) == 0);
  make(t, id, 1, 2, 10, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_RELEASED);
  mohar_tamper(&p, NOW); live(&p, NOW, 9000, 0, 0); CHECK(p.on && p.tampered_at);
  p = fresh(NOW + MOHAR_DAY); mohar_tamper(&p, NOW); i = live(&p, NOW, 1700, 0, 0); CHECK(p.on); /* false-alarm grace */
  i = live(&p, i, 200, 0, 0); CHECK(!p.on);
  make(t, id, 0, 1, 1, NOW, NOW + 6000, MOHAR_DAY, 0); CHECK(!send(&p, t, i) && !p.on);
  make(t, id, 2, MOHAR_CLEAR_TAMPER, 1, NOW, NOW + 6000, 0, 2); CHECK(!send(&p, t, i) && p.on);

  /* 9. Speed cap: same notice, same rest rule, lifted at once by a payment. Not inside paid time, even with both keys. */
  p = fresh(NOW + 9 * MOHAR_DAY);
  make(t, id, 1, MOHAR_LIMP, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_PAID);
  p = fresh(NOW);
  make(t, id, 1, MOHAR_LIMP, 1, NOW, NOW + 600, NOW + 100, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_NOTICE);
  make(t, id, 1, MOHAR_LIMP, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(!send(&p, t, NOW));
  i = live(&p, NOW, MOHAR_NOTICE + 500, 150, 1); CHECK(!p.limited);
  i = live(&p, i, 150, 0, 0); CHECK(mohar_tick(&p, 0, 0, 0, 1, i) == 2);
  make(t, id, 1, MOHAR_SCHEDULE_PAUSE, 2, i, i + 600, i + MOHAR_NOTICE, 1); CHECK(!send(&p, t, i) && p.limited); /* the next step does not undo the first */
  make(t, id, 0, 1, 1, i, i + 600, MOHAR_DAY, 0); CHECK(!send(&p, t, i) && mohar_tick(&p, 0, 0, 0, 1, i) == 1);

  /* 10. A stolen lender key: root and guardian together replace it, and the old one stops working. */
  { uint8_t r[200];
#define SIGN2(a, b) do { crypto_ed25519_sign(r + 72, sk[a], r, 72); crypto_ed25519_sign(r + 136, sk[b], r, 72); } while (0)
    p = fresh(NOW);
    memset(r, 0, sizeof r); memcpy(r, "MHR1", 4); memcpy(r + 4, id, 16); r[20] = MOHAR_ROOT; r[21] = MOHAR_ROTATE_KEY;
    w32(r + 24, 1); w32(r + 28, NOW); w32(r + 32, NOW + 600); w32(r + 36, MOHAR_LENDER); memcpy(r + 40, pk[5], 32);
    SIGN2(1, 4); CHECK(mohar_receive(&p, r, 200, NOW) == MOHAR_ERR_SEAL);
    SIGN2(3, 3); CHECK(mohar_receive(&p, r, 200, NOW) == MOHAR_ERR_COSIGN); /* root alone cannot change a key */
    CHECK(mohar_receive(&p, r, 136, NOW) == MOHAR_ERR_COSIGN);
    SIGN2(3, 4); CHECK(mohar_receive(&p, r, 200, NOW) == MOHAR_OK);
    pause_token(t, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_SEAL);
    make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 5); CHECK(send(&p, t, NOW) == MOHAR_OK); }

  /* 11. The pack signs its own log head. */
  { uint8_t rep[MOHAR_REPORT_SIZE], sig[64]; mohar_attest(&p, rep, sig);
    CHECK(!crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); rep[30] ^= 1;
    CHECK(crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); }

  /* 12. Firmware: sealed offer, checked image, parked start, automatic undo, no way back to an old version. */
  { uint8_t u[200], image[3000], h[64]; int bad;
    for (k = 0; k < sizeof image; k++) image[k] = (uint8_t)rnd(256);
    crypto_sha512(h, image, sizeof image);
#define OFFER(version, signer, count) do { memset(u, 0, sizeof u); memcpy(u, "MHR1", 4); memcpy(u + 4, id, 16); u[20] = MOHAR_ROOT; u[21] = MOHAR_UPDATE; \
      w32(u + 24, count); w32(u + 28, NOW); w32(u + 32, NOW + 90000); w32(u + 36, version); memcpy(u + 40, h, 32); crypto_ed25519_sign(u + 72, sk[signer], u, 72); crypto_ed25519_sign(u + 136, sk[4], u, 72); } while (0)
    p = fresh(NOW + MOHAR_DAY);
    CHECK(mohar_update_data(&p, image, 10) == MOHAR_ERR_VALUE);                     /* nothing was offered */
    OFFER(2, 1, 1); CHECK(mohar_receive(&p, u, 200, NOW) == MOHAR_ERR_SEAL);        /* the lender cannot install firmware */
    OFFER(1, 3, 1); CHECK(mohar_receive(&p, u, 200, NOW) == MOHAR_ERR_ROLLBACK);
    for (bad = 1; bad >= 0; bad--) {
      OFFER(2, 3, 2u - (uint32_t)bad); CHECK(mohar_receive(&p, u, 200, NOW) == MOHAR_OK);
      if (bad) image[1234] ^= 1;
      for (k = 0; k < sizeof image; k += 500) CHECK(!mohar_update_data(&p, image + k, 500));
      CHECK(mohar_update_end(&p, NOW) == (bad ? MOHAR_ERR_IMAGE : MOHAR_OK));
      if (bad) image[1234] ^= 1;
    }
    i = NOW;
    for (k = 0; k < 200; k++) { mohar_tick(&p, 180, 9000, 1, 1, i += 5); CHECK(!mohar_update_due(&p) && mohar_update_started(&p, i)); } /* never while riding */
    for (k = 0; k < 26; k++) mohar_tick(&p, 0, 0, 0, 1, i += 5);
    CHECK(mohar_update_due(&p) && !mohar_update_started(&p, i) && p.fw_version == 2);
    for (k = 0; k < 119; k++) mohar_tick(&p, 0, 0, 0, 1, i += 5);
    CHECK(p.fw_version == 2); mohar_tick(&p, 0, 0, 0, 1, i += 5); CHECK(p.fw_version == 1 && p.on);  /* never said it was healthy */
    OFFER(2, 3, 3); CHECK(!mohar_receive(&p, u, 200, i) && !mohar_update_data(&p, image, sizeof image) && !mohar_update_end(&p, i));
    mohar_tick(&p, 0, 0, 0, 1, i += 5); CHECK(!mohar_update_started(&p, i) && !mohar_update_healthy(&p, i));
    for (k = 0; k < 300; k++) mohar_tick(&p, 0, 0, 0, 1, i += 5);
    CHECK(p.fw_version == 2);
    OFFER(2, 3, 4); CHECK(mohar_receive(&p, u, 200, i) == MOHAR_ERR_ROLLBACK); }

  /* 13. Heat: alarm on level or on a fast rise, charging refused, the ride goes on. Use is counted exactly. */
  p = fresh(NOW + MOHAR_DAY); i = NOW;
  for (k = 0; k < 60; k++) { i += 60; CHECK(mohar_health(&p, 300, 10000, 1, i)); }
  CHECK(p.used_mah == 9833 && !p.hot_at);                                          /* 59 minutes at 10 A */
  CHECK(!mohar_health(&p, 410, 10000, 1, i += 60) && p.hot_at && p.heat_alarms == 1); /* +11 C in a minute */
  for (k = 0; k < 40; k++) CHECK(mohar_tick(&p, 180, 9000, 1, 1, i += 5) == 1);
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

  /* 15. The company disappears: no payment can arrive, no command, for a year. Capped, never off. */
  p = fresh(NOW + MOHAR_DAY); i = live(&p, NOW, 365 * MOHAR_DAY, 0, 0);
  CHECK(p.on && p.limited && mohar_stop_at(&p) == 0);
  make(t, id, MOHAR_GUARDIAN, MOHAR_PROTECT, 1, i, i + 600, UINT32_MAX, 4); CHECK(!send(&p, t, i) && !p.limited); /* the guardian ends even that */
  make(t, id, 1, 2, 1, i, i + 600, i + MOHAR_NOTICE, 1); CHECK(send(&p, t, i) == MOHAR_ERR_PROTECTED);
  make(t, id, MOHAR_LENDER, MOHAR_PROTECT, 2, i, i + 600, 0, 1); CHECK(send(&p, t, i) == MOHAR_ERR_ROLE); /* the lender cannot undo it */
  make(t, id, MOHAR_GUARDIAN, MOHAR_PROTECT, 2, i, i + 600, 0, 4); CHECK(!send(&p, t, i));
  live(&p, i, 200, 0, 0); CHECK(p.limited);

  /* 16. A forged clock jumps past the notice. The machine still lives through its two days. */
  p = fresh(NOW - MOHAR_DAY); pause_token(t, 1); CHECK(!send(&p, t, NOW));
  i = live(&p, NOW + 7 * MOHAR_DAY, 9000, 0, 0); CHECK(p.on && mohar_waits(&p) == MOHAR_WAIT_NOTICE);
  live(&p, i, MOHAR_NOTICE, 0, 0); CHECK(!p.on);

  /* 17. A level crossing is not a parking place, and nobody is stopped at night. */
  p = due(&i); i = live(&p, i, 1700, 0, 1); CHECK(p.on && mohar_waits(&p) == MOHAR_WAIT_BUSY);
  i = live(&p, i, 200, 0, 1); CHECK(!p.on);
  p = due(&i); i = live(&p, i, 6 * 3600, 100, 1); i = live(&p, i, 3600, 0, 0); CHECK(p.on && mohar_waits(&p) == MOHAR_WAIT_HOURS);
  live(&p, i, 18 * 3600, 0, 0); CHECK(!p.on);

  /* 18. The same genuine stop, three other machines. */
  p = machine(MOHAR_PUMP); pause_token(t, 1); CHECK(!send(&p, t, NOW));
  i = live(&p, NOW, MOHAR_NOTICE + 3600, 20, 1); CHECK(p.on && mohar_waits(&p) == MOHAR_WAIT_BUSY); /* watering */
  i = live(&p, i, 900, 0, 1); CHECK(p.on);                                                          /* the turn goes on, the pump rests */
  i = live(&p, i, 700, 0, 0); CHECK(!p.on);                                                         /* turn over */
  p = machine(MOHAR_METER); make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + 5 * MOHAR_DAY, 1); CHECK(!send(&p, t, NOW));
  i = live(&p, NOW, 5 * MOHAR_DAY + 3 * 3600, 0, 0); CHECK(p.on && mohar_waits(&p) == MOHAR_WAIT_HOURS); /* Sunday, 14:30 */
  i = live(&p, i, 19 * 3600, 0, 0); CHECK(p.on); i = live(&p, i, 2 * 3600, 0, 0); CHECK(!p.on);         /* Monday, after ten */
  p = machine(MOHAR_CARE); pause_token(t, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_NEVER);
  mohar_tamper(&p, NOW); live(&p, NOW, 30 * MOHAR_DAY, 0, 0); CHECK(p.on && !p.limited && mohar_waits(&p) == MOHAR_WAIT_NEVER);
  p = machine(99); CHECK(p.kind == MOHAR_CARE); /* a wrong label fails towards the user */

  /* 19. The machine's own status, for the guardian. */
  { uint8_t rep[MOHAR_STATUS_SIZE], sig[64]; mohar_status(&p, rep, sig);
    CHECK(!crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); rep[26] ^= 1; CHECK(crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep)); }

  /* 20. A maker declares its own machine. The floor holds, the profile is fixed for good, and a bad one fails towards the user. */
  { static const mohar_profile door = { 1, 2000, 900, 0, 11 * 3600, 16 * 3600, 3 * MOHAR_DAY, 1, 1, 0 }; /* a cold store: never while goods are inside */
    static const struct { mohar_profile m; int fault; } bad[] = {
      { { 0, 2000, 900, 0, 36000, 61200, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_THRESHOLD }, { { 1, 2000, 60, 0, 36000, 61200, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_REST },
      { { 1, 2000, 2 * MOHAR_DAY, 0, 36000, 61200, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_REST }, { { 1, 2000, 900, 1200, 36000, 61200, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_IN_USE },
      { { 1, 2000, 900, 0, 0, 86400, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_HOURS }, { { 1, 2000, 900, 0, 50000, 50000, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_HOURS },
      { { 1, 2000, 900, 0, 36000, 61200, 3600, 0, 1, 0 }, MOHAR_FAULT_NOTICE }, { { MOHAR_BLIND, MOHAR_BLIND, 900, 0, 36000, 61200, MOHAR_NOTICE, 1, 1, 0 }, MOHAR_FAULT_BLIND },
      { { MOHAR_BLIND, MOHAR_BLIND, 900, 0, 36000, 50400, MOHAR_NOTICE, 0, 1, 0 }, MOHAR_FAULT_BLIND } };
    uint8_t h1[32], h2[32], rep[MOHAR_STATUS_SIZE], sig[64];
    for (k = 0; k < MOHAR_KINDS; k++) CHECK(!mohar_profile_fault(&MOHAR_PROFILES[k])); /* our own types obey the floor too */
    for (k = 0; k < sizeof bad / sizeof *bad; k++) {
      p = machine(MOHAR_CUSTOM); CHECK(mohar_declare(&p, &bad[k].m) == bad[k].fault && p.kind == MOHAR_CARE);
      pause_token(t, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_NEVER);
    }
    p = machine(MOHAR_CARE); CHECK(mohar_declare(&p, &door) == MOHAR_FAULT_LATE && p.kind == MOHAR_CARE); /* a care machine cannot be talked into a stop */
    p = machine(MOHAR_BATTERY); CHECK(mohar_declare(&p, &door) == MOHAR_FAULT_LATE && p.profile.hold == 120);
    p = machine(MOHAR_CUSTOM); CHECK(!mohar_declare(&p, &door) && p.kind == MOHAR_CUSTOM && mohar_declare(&p, &door) == MOHAR_FAULT_LATE);
    mohar_status(&p, rep, sig); mohar_profile_hash(&door, h1); CHECK(!memcmp(rep + 62, h1, 32) && !crypto_ed25519_check(sig, p.device_key + 32, rep, sizeof rep));
    mohar_profile_hash(&MOHAR_PROFILES[0], h2); CHECK(memcmp(h1, h2, 32));
    pause_token(t, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_NOTICE);                                  /* two days are not enough for this one */
    make(t, id, 1, 2, 1, NOW, NOW + 600, NOW + 3 * MOHAR_DAY, 1); CHECK(!send(&p, t, NOW));
    i = live(&p, NOW, 3 * MOHAR_DAY + 3600, 40, 1); CHECK(p.on && mohar_waits(&p) == MOHAR_WAIT_BUSY); /* goods inside */
    i = live(&p, i, 1200, 0, 1); CHECK(p.on);                                                         /* emptied, but the booking still runs */
    i = live(&p, i, 1000, 0, 0); CHECK(!p.on);
    /* Slower, never off: both keys and full notice cannot stop it. The milder limit works, and payment lifts it. */
    { mohar_profile slow = door; slow.only_slower = 1; mohar_profile_hash(&slow, h2); CHECK(memcmp(h1, h2, 32));
      p = machine(MOHAR_CUSTOM); CHECK(!mohar_declare(&p, &slow));
      make(t, id, 1, MOHAR_SCHEDULE_PAUSE, 1, NOW, NOW + 600, NOW + 3 * MOHAR_DAY, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_ONLY_SLOWER && !mohar_stop_at(&p));
      make(t, id, 1, MOHAR_LIMP, 1, NOW, NOW + 600, NOW + 3 * MOHAR_DAY, 1); CHECK(!send(&p, t, NOW));
      i = live(&p, NOW, 30 * MOHAR_DAY, 0, 0); CHECK(p.on && p.limited);
      make(t, id, 0, MOHAR_ADD_CREDIT, 1, i, i + 600, MOHAR_DAY, 0); CHECK(!send(&p, t, i) && !p.limited); } }

  /* 21. Charging refused: two signatures and full notice like any limit, never touches the ride, and a payment ends it. */
  p = fresh(NOW + MOHAR_NOTICE); /* paid until the limit is due, so it does not slow down by itself meanwhile */
  make(t, id, 1, MOHAR_NO_CHARGE, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1);
  CHECK(mohar_receive(&p, t, MOHAR_TOKEN_SIZE, NOW) == MOHAR_ERR_COSIGN);
  make(t, id, 1, MOHAR_NO_CHARGE, 1, NOW, NOW + 600, NOW + 3600, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_NOTICE);
  make(t, id, 1, MOHAR_NO_CHARGE, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(!send(&p, t, NOW));
  i = live(&p, NOW, MOHAR_NOTICE - 60, 0, 0); CHECK(!p.no_charge && mohar_health(&p, 300, 0, 1, i));
  for (k = 0; k < 200; k++) CHECK(mohar_tick(&p, 180, 9000, 1, 1, i += 5) == 1);                    /* riding right through it */
  CHECK(p.no_charge && !mohar_health(&p, 300, 0, 1, i) && !mohar_stop_at(&p));
  CHECK(!mohar_emergency(&p, i) && !p.no_charge && mohar_health(&p, 300, 0, 1, i)); i = live(&p, i, MOHAR_EMERGENCY + 60, 100, 1); CHECK(p.no_charge);
  make(t, id, 0, MOHAR_ADD_CREDIT, 1, i, i + 600, MOHAR_DAY, 0); CHECK(!send(&p, t, i) && !p.no_charge && mohar_health(&p, 300, 0, 1, i));
  p = machine(MOHAR_CARE); make(t, id, 1, MOHAR_NO_CHARGE, 1, NOW, NOW + 600, NOW + MOHAR_NOTICE, 1); CHECK(send(&p, t, NOW) == MOHAR_ERR_NEVER);

  CHECK(accepted == 0 && genuine == 1200);
  printf("{\"hostile\":%u,\"hostileAccepted\":%u,\"genuine\":1200,\"genuineAccepted\":%u,\"rides\":2000,\"cutsWhileMoving\":%u,\"cutsBeforeTwoMinutes\":%u,\"cutsWhenParked\":%u,\"stateBytes\":%u}\n",
         hostile, accepted, genuine, moving_cuts, early_cuts, parked_cuts, (unsigned)sizeof(mohar_pack));
  return 0;
}
