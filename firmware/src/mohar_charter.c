#include "mohar_charter.h"
#include <string.h>
#include "monocypher.h"
#include "monocypher-ed25519.h"

#define INDIA 19800u
static uint32_t rd32(const uint8_t *b) { return (uint32_t)b[0] | (uint32_t)b[1] << 8 | (uint32_t)b[2] << 16 | (uint32_t)b[3] << 24; }
static void wr32(uint8_t *b, uint32_t v) { b[0] = (uint8_t)v; b[1] = (uint8_t)(v >> 8); b[2] = (uint8_t)(v >> 16); b[3] = (uint8_t)(v >> 24); }
static uint32_t add(uint32_t a, uint32_t b) { return a > UINT32_MAX - b ? UINT32_MAX : a + b; }

int mohar_charter_fault(const mohar_rule *r, uint32_t count) {
  uint32_t i, j, out = 0;
  if (!count || count > MOHAR_RULES) return MOHAR_CHARTER_COUNT;
  for (i = 0; i < count; i++) {
    if (!r[i].number || r[i].number == MOHAR_LIFT) return MOHAR_CHARTER_NUMBER;
    for (j = 0; j < i; j++) if (r[j].number == r[i].number) return MOHAR_CHARTER_NUMBER;
    if (r[i].kind > MOHAR_NEVER) return MOHAR_CHARTER_KIND;
    if (r[i].low > r[i].high) return MOHAR_CHARTER_RANGE;
    if (r[i].kind == MOHAR_NEVER) continue;
    if (!r[i].who || r[i].who >= MOHAR_BIT(MOHAR_PEOPLE)) return MOHAR_CHARTER_WHO;
    if (r[i].kind == MOHAR_SAFE) {
      /* Safety waits for nothing, and the user is never locked out of it. */
      if (r[i].idle || r[i].gap || !(r[i].who & MOHAR_BIT(MOHAR_USER))) return MOHAR_CHARTER_SAFE;
      out = 1;
    }
    if (r[i].kind == MOHAR_TAKES && (r[i].who != MOHAR_BIT(MOHAR_OWNER) || !r[i].idle || r[i].notice < MOHAR_NOTICE || r[i].notice > 30u * MOHAR_DAY)) return MOHAR_CHARTER_TAKES;
  }
  return out ? MOHAR_CHARTER_OK : MOHAR_CHARTER_NO_WAY_OUT;
}

void mohar_charter_hash(const mohar_rule *r, uint32_t count, uint8_t hash[32]) {
  uint8_t b[6 + 20 * MOHAR_RULES] = {0}, full[64];
  uint32_t i;
  memcpy(b, "MHRCHT", 6);
  if (count > MOHAR_RULES) count = MOHAR_RULES;
  for (i = 0; i < count; i++) {
    uint8_t *p = b + 6 + 20 * i;
    p[0] = r[i].number; p[1] = r[i].kind; p[2] = r[i].who; p[3] = r[i].idle != 0;
    wr32(p + 4, (uint32_t)r[i].low); wr32(p + 8, (uint32_t)r[i].high); wr32(p + 12, r[i].gap); wr32(p + 16, r[i].notice);
  }
  crypto_sha512(full, b, 6 + 20 * count);
  memcpy(hash, full, 32);
}

int mohar_charter_init(mohar_charter *c, const uint8_t id[16], const uint8_t *keys, const uint8_t device_seed[32], const mohar_rule *rules, uint32_t count, uint32_t now) {
  uint8_t seed[32], pub[32];
  int fault = mohar_charter_fault(rules, count);
  memset(c, 0, sizeof *c);
  memcpy(c->id, id, 16);
  memcpy(c->keys, keys, sizeof c->keys);
  memcpy(seed, device_seed, 32);
  crypto_ed25519_key_pair(c->device_key, pub, seed);
  c->clock = now; c->busy = 1; /* in use until the sensors have shown otherwise */
  if (fault) return fault;
  memcpy(c->rules, rules, count * sizeof *rules);
  c->count = (uint8_t)count;
  return MOHAR_CHARTER_OK;
}

static void note(mohar_charter *c, uint8_t who, uint8_t action, uint8_t result, uint8_t why) {
  uint8_t m[44] = {0}, mac[64];
  memcpy(m, c->log_head, 32);
  wr32(m + 32, ++c->log_seq); wr32(m + 36, c->clock);
  m[40] = who; m[41] = action; m[42] = result; m[43] = why;
  crypto_sha512(mac, m, sizeof m);
  memcpy(c->log_head, mac, 32);
}

static uint32_t clock_of(mohar_charter *c, uint32_t now) { if (now > c->clock) c->clock = now; return c->clock; }
static int in_use(const mohar_charter *c, uint32_t now) { return c->busy || !c->seen || now - c->seen > MOHAR_TICK_GAP; }

static int judge(mohar_charter *c, const uint8_t *t, uint32_t size, uint32_t now) {
  uint8_t who = t[20], action = t[21];
  uint32_t counter = rd32(t + 24), issued = rd32(t + 28), expires = rd32(t + 32), i, second;
  int32_t value = (int32_t)rd32(t + 36);
  const mohar_rule *r = 0;

  if (memcmp(t + 4, c->id, MOHAR_ID_SIZE)) return MOHAR_ERR_PACK;
  if (now > expires) return MOHAR_ERR_EXPIRED;
  if (counter <= c->counter[who]) return MOHAR_ERR_REPLAY;
  if (counter - c->counter[who] > MOHAR_COUNTER_JUMP) return MOHAR_ERR_VALUE;
  /* Used up now, also if the answer is no. Otherwise a recorded order that was refused a minute ago could be sent again
   * at a moment when it would be accepted. */
  c->counter[who] = counter;
  if (action == MOHAR_LIFT) {
    if (who != MOHAR_OWNER && who != MOHAR_JUDGE) return MOHAR_ERR_ROLE;
    memset(c->planned, 0, sizeof c->planned);
    return MOHAR_OK;
  }
  for (i = 0; i < c->count; i++) if (c->rules[i].number == action) { r = &c->rules[i]; break; }
  if (!r) return MOHAR_ERR_UNKNOWN;
  if (r->kind == MOHAR_NEVER) return MOHAR_ERR_NEVER;
  if (who == MOHAR_HELPER && r->kind == MOHAR_TAKES) return MOHAR_ERR_HELPER;
  if (!(r->who & MOHAR_BIT(who))) return MOHAR_ERR_ROLE;

  /* Who has to agree besides the asker. The user needs nobody's leave to do a risky thing to their own machine. */
  second = r->kind == MOHAR_TAKES ? MOHAR_JUDGE : r->kind == MOHAR_RISKY && who != MOHAR_USER ? MOHAR_USER : MOHAR_PEOPLE;
  if (second != MOHAR_PEOPLE) {
    int bad = size != MOHAR_ORDER_TWO || crypto_ed25519_check(t + MOHAR_ORDER_SIZE, c->keys[second], t, MOHAR_BODY_SIZE);
    if (bad) return second == MOHAR_JUDGE ? MOHAR_ERR_COSIGN : MOHAR_ERR_CONFIRM;
  }
  if (r->kind == MOHAR_RISKY && (issued > add(now, 60) || expires > add(issued, MOHAR_CONFIRM_SECONDS))) return MOHAR_ERR_EXPIRED;
  if (r->kind == MOHAR_TAKES) {
    uint32_t at = rd32(t + 36);
    if (!t[22]) return MOHAR_ERR_WHY;
    if (at < add(now, r->notice)) return MOHAR_ERR_NOTICE;
    if (at > add(now, 60u * MOHAR_DAY)) return MOHAR_ERR_RANGE;
    c->planned[i] = at;
    return MOHAR_OK;
  }
  if (value < r->low || value > r->high) return MOHAR_ERR_RANGE;
  if (r->idle && in_use(c, now)) return MOHAR_ERR_BUSY;
  if (r->gap && c->last[i] && now - c->last[i] < r->gap) return MOHAR_ERR_SOON;
  c->last[i] = now;
  return MOHAR_OK;
}

int mohar_order(mohar_charter *c, const uint8_t *t, uint32_t size, uint32_t now) {
  int result;
  now = clock_of(c, now);
  if ((size != MOHAR_ORDER_SIZE && size != MOHAR_ORDER_TWO) || memcmp(t, "MHC1", 4) || t[20] >= MOHAR_PEOPLE || t[22] >= MOHAR_WHYS || t[23]) return MOHAR_ERR_FORMAT;
  /* Noise from strangers is not written down here: it could push out what matters. The host counts it. */
  if (crypto_ed25519_check(t + MOHAR_BODY_SIZE, c->keys[t[20]], t, MOHAR_BODY_SIZE)) return MOHAR_ERR_SEAL;
  result = judge(c, t, size, now);
  note(c, t[20], t[21], (uint8_t)result, t[22]);
  return result;
}

uint32_t mohar_charter_tick(mohar_charter *c, int busy, int ok, uint32_t now) {
  uint32_t i, s, gap = c->seen ? now - c->seen : 0;
  now = clock_of(c, now);
  c->busy = busy || !ok;
  if (c->busy || !c->seen || gap > MOHAR_TICK_GAP) c->rest_from = now;
  c->seen = now;
  s = (uint32_t)(((uint64_t)now + INDIA) % MOHAR_DAY);
  if (c->busy || now - c->rest_from < MOHAR_PARK_SECONDS || s < MOHAR_OPEN_FLOOR || s >= MOHAR_CLOSE_FLOOR) return 0;
  for (i = 0; i < c->count; i++) if (c->planned[i] && now >= c->planned[i]) {
    c->planned[i] = 0;
    note(c, MOHAR_JUDGE, c->rules[i].number, MOHAR_OK, MOHAR_WHY_NONE);
    return c->rules[i].number;
  }
  return 0;
}

void mohar_charter_report(const mohar_charter *c, uint8_t report[MOHAR_CHARTER_REPORT], uint8_t signature[64]) {
  memcpy(report, "MHRCHR", 6);
  memcpy(report + 6, c->id, 16);
  wr32(report + 22, c->clock); wr32(report + 26, c->log_seq);
  memcpy(report + 30, c->log_head, 32);
  mohar_charter_hash(c->rules, c->count, report + 62);
  crypto_ed25519_sign(signature, c->device_key, report, MOHAR_CHARTER_REPORT);
}
