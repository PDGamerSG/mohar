#include "mohar_agent.h"
#include <string.h>
#include "monocypher.h"
#include "monocypher-ed25519.h"

static uint32_t rd32(const uint8_t *b) {
  return (uint32_t)b[0] | (uint32_t)b[1] << 8 | (uint32_t)b[2] << 16 | (uint32_t)b[3] << 24;
}
static void wr32(uint8_t *b, uint32_t v) {
  b[0] = (uint8_t)v; b[1] = (uint8_t)(v >> 8); b[2] = (uint8_t)(v >> 16); b[3] = (uint8_t)(v >> 24);
}
/* Saturating, so a far-future date can never wrap round to "already due". */
static uint32_t add(uint32_t a, uint32_t b) { return a > UINT32_MAX - b ? UINT32_MAX : a + b; }

static uint32_t now_of(mohar_pack *p, uint32_t now) {
  if (now > p->clock) p->clock = now;
  return p->clock;
}

/* head = HMAC-SHA512(secret, head | seq | time | kind detail result 0), first 32 bytes.
 * Whoever holds the pack secret can tell if an event was edited, dropped or
 * reordered on its way to the cloud. */
static void log_event(mohar_pack *p, uint32_t now, uint8_t kind, uint8_t detail, uint8_t result) {
  uint8_t m[32 + 12] = {0}, mac[64];
  mohar_event *e = &p->events[p->log_seq % MOHAR_EVENTS];
  e->at = now; e->kind = kind; e->detail = detail; e->result = result; e->pad = 0;
  memcpy(m, p->log_head, 32);
  wr32(m + 32, ++p->log_seq);
  wr32(m + 36, now);
  m[40] = kind; m[41] = detail; m[42] = result;
  crypto_sha512_hmac(mac, p->secret, 32, m, sizeof m);
  memcpy(p->log_head, mac, 32);
}

static void set_power(mohar_pack *p, int on, uint32_t now) {
  if (p->on == on) return;
  p->on = (uint8_t)on;
  log_event(p, now, on ? MOHAR_EV_POWER_ON : MOHAR_EV_POWER_OFF, 0, 0);
}

uint32_t mohar_stop_at(const mohar_pack *p) {
  uint32_t t = 0;
  if (!p->released) {
    t = add(p->credit_until, p->grace);
    if (p->pause_at && p->pause_at < t) t = p->pause_at;
  }
  if (p->tampered_at) {
    uint32_t a = add(p->tampered_at, MOHAR_TAMPER_GRACE);
    if (!t || a < t) t = a;
  }
  if (t && p->emergency_until > t) t = p->emergency_until;
  return t;
}

static int wants_off(const mohar_pack *p, uint32_t now) {
  uint32_t t = mohar_stop_at(p);
  return t && now >= t;
}

static void grant(mohar_pack *p, uint32_t seconds, uint32_t sealed, uint32_t now) {
  p->credit_until = add(p->credit_until > now ? p->credit_until : now, seconds);
  if (sealed > p->credit_sealed) p->credit_sealed = sealed;
  p->pause_at = 0;
  p->limp_at = 0;
}

/* Lifting a limit is always immediate. Imposing one waits for a parked vehicle, in mohar_tick. */
static void relax(mohar_pack *p, uint32_t now) {
  if (!wants_off(p, now)) set_power(p, 1, now);
  if (p->limited && !p->limp_at) {
    p->limited = 0;
    log_event(p, now, MOHAR_EV_LIMP_OFF, 0, 0);
  }
}

void mohar_init(mohar_pack *p, const uint8_t id[MOHAR_ID_SIZE], const uint8_t keys[MOHAR_ROLES * 32],
                const uint8_t secret[32], const uint8_t device_seed[32],
                uint32_t now, uint32_t credit_until, uint32_t grace) {
  uint8_t seed[32], public_key[32];
  memcpy(seed, device_seed, 32); /* the key maker wipes its input */
  memset(p, 0, sizeof *p);
  crypto_ed25519_key_pair(p->device_key, public_key, seed);
  memcpy(p->id, id, MOHAR_ID_SIZE);
  memcpy(p->keys, keys, sizeof p->keys);
  memcpy(p->secret, secret, 32);
  p->clock = p->stopped_at = p->last_tick = now;
  p->credit_until = credit_until;
  p->grace = grace < MOHAR_NOTICE ? MOHAR_NOTICE : grace;
  p->on = 1;
  p->fw_version = 1;
  p->temp_max = INT32_MIN;
}

static int apply(mohar_pack *p, const uint8_t *t, const uint8_t *extra, uint32_t now) {
  uint8_t role = t[20], action = t[21];
  uint32_t counter = rd32(t + 24), issued = rd32(t + 28), expires = rd32(t + 32), value = rd32(t + 36);

  if (memcmp(t + 4, p->id, MOHAR_ID_SIZE)) return MOHAR_ERR_PACK;
  if (now > expires) return MOHAR_ERR_EXPIRED;
  if (counter <= p->counter[role]) return MOHAR_ERR_REPLAY;

  switch (action) {
    case MOHAR_ADD_CREDIT:
      if (role != MOHAR_PAYMENTS) return MOHAR_ERR_ROLE;
      if (!value || value > MOHAR_MAX_CREDIT) return MOHAR_ERR_VALUE;
      grant(p, value, issued, now);
      break;
    case MOHAR_SCHEDULE_PAUSE:
    case MOHAR_LIMP:
      if (role != MOHAR_LENDER) return MOHAR_ERR_ROLE;
      if (p->released) return MOHAR_ERR_RELEASED;
      if (issued <= p->credit_sealed) return MOHAR_ERR_STALE;
      /* Measured from delivery, not from sealing: a token held back does not eat the notice. */
      if (value < add(now, MOHAR_NOTICE)) return MOHAR_ERR_NOTICE;
      if (action == MOHAR_LIMP) p->limp_at = value; else p->pause_at = value;
      break;
    case MOHAR_CANCEL_PAUSE:
      if (role != MOHAR_LENDER) return MOHAR_ERR_ROLE;
      p->pause_at = p->limp_at = 0;
      break;
    case MOHAR_RELEASE:
      if (role != MOHAR_LENDER) return MOHAR_ERR_ROLE;
      p->released = 1;
      p->pause_at = p->limp_at = 0;
      break;
    case MOHAR_CLEAR_TAMPER:
      if (role != MOHAR_SERVICE) return MOHAR_ERR_ROLE;
      p->tampered_at = 0;
      break;
    case MOHAR_ROTATE_KEY:
      if (role != MOHAR_ROOT || !extra) return MOHAR_ERR_ROLE;
      if (value >= MOHAR_ROLES) return MOHAR_ERR_VALUE;
      memcpy(p->keys[value], extra, 32);
      break;
    case MOHAR_UPDATE:
      if (role != MOHAR_ROOT || !extra) return MOHAR_ERR_ROLE;
      if (p->fw_state == MOHAR_FW_TRIAL) return MOHAR_ERR_VALUE;
      if (value <= p->fw_version) return MOHAR_ERR_ROLLBACK;
      p->fw_next = value;
      memcpy(p->fw_hash, extra, 32);
      crypto_sha512_init(&p->fw_sha);
      p->fw_state = MOHAR_FW_LOADING;
      break;
    default:
      return MOHAR_ERR_VALUE;
  }
  p->counter[role] = counter;
  relax(p, now);
  return MOHAR_OK;
}

int mohar_receive(mohar_pack *p, const uint8_t *t, uint32_t size, uint32_t now) {
  int r, sized = size == MOHAR_TOKEN_SIZE || size == MOHAR_KEY_TOKEN_SIZE;
  uint32_t body = sized ? size - 64 : 0;
  now = now_of(p, now);
  if (!sized || memcmp(t, "MHR1", 4) || t[20] >= MOHAR_ROLES || (t[21] == MOHAR_ROTATE_KEY || t[21] == MOHAR_UPDATE) != (size == MOHAR_KEY_TOKEN_SIZE))
    r = MOHAR_ERR_FORMAT;
  else if (crypto_ed25519_check(t + body, p->keys[t[20]], t, body)) r = MOHAR_ERR_SEAL;
  else r = apply(p, t, size == MOHAR_KEY_TOKEN_SIZE ? t + MOHAR_BODY_SIZE : 0, now);
  log_event(p, now, MOHAR_EV_TOKEN, sized ? t[21] : 0, (uint8_t)r);
  return r;
}

uint32_t mohar_short_code(const uint8_t secret[32], const uint8_t id[MOHAR_ID_SIZE], uint32_t index) {
  uint8_t m[4 + MOHAR_ID_SIZE + 4], mac[64];
  uint64_t v = 0;
  int i;
  memcpy(m, "CODE", 4);
  memcpy(m + 4, id, MOHAR_ID_SIZE);
  wr32(m + 4 + MOHAR_ID_SIZE, index);
  crypto_sha512_hmac(mac, secret, 32, m, sizeof m);
  for (i = 0; i < 8; i++) v = v << 8 | mac[i];
  return (uint32_t)(v % 1000000000u);
}

int mohar_code(mohar_pack *p, uint32_t code, uint32_t now) {
  uint32_t i;
  int r = MOHAR_ERR_CODE;
  now = now_of(p, now);
  if (now < p->keypad_locked_until) {
    r = MOHAR_ERR_KEYPAD;
  } else {
    for (i = p->code_index + 1; i <= p->code_index + MOHAR_CODE_WINDOW; i++) {
      if (mohar_short_code(p->secret, p->id, i) == code) {
        p->code_index = i;
        p->bad_codes = 0;
        grant(p, MOHAR_DAY, now, now);
        relax(p, now);
        r = MOHAR_OK;
        break;
      }
    }
    if (r && ++p->bad_codes >= MOHAR_MAX_BAD_CODES) {
      p->bad_codes = 0;
      p->keypad_locked_until = add(now, MOHAR_LOCKOUT);
    }
  }
  log_event(p, now, MOHAR_EV_CODE, 0, (uint8_t)r);
  return r;
}

/* Works with no network and no payment: a hospital run must not wait for a server. */
int mohar_emergency(mohar_pack *p, uint32_t now) {
  int r = MOHAR_OK;
  now = now_of(p, now);
  if (now < p->emergency_next) r = MOHAR_ERR_EMERGENCY;
  else {
    p->emergency_until = add(now, MOHAR_EMERGENCY);
    p->emergency_next = add(now, MOHAR_EMERGENCY_EVERY);
    set_power(p, 1, now);
  }
  log_event(p, now, MOHAR_EV_EMERGENCY, 0, (uint8_t)r);
  return r;
}

void mohar_tamper(mohar_pack *p, uint32_t now) {
  now = now_of(p, now);
  if (p->tampered_at) return;
  p->tampered_at = now ? now : 1;
  p->tampers++;
  log_event(p, now, MOHAR_EV_TAMPER, 0, 0);
}

int mohar_update_data(mohar_pack *p, const uint8_t *bytes, uint32_t size) {
  if (p->fw_state != MOHAR_FW_LOADING) return MOHAR_ERR_VALUE;
  crypto_sha512_update(&p->fw_sha, bytes, size);
  return MOHAR_OK;
}

int mohar_update_end(mohar_pack *p, uint32_t now) {
  uint8_t h[64];
  int r;
  if (p->fw_state != MOHAR_FW_LOADING) return MOHAR_ERR_VALUE;
  now = now_of(p, now);
  crypto_sha512_final(&p->fw_sha, h);
  r = crypto_verify32(h, p->fw_hash) ? MOHAR_ERR_IMAGE : MOHAR_OK;
  p->fw_state = r ? MOHAR_FW_IDLE : MOHAR_FW_READY;
  log_event(p, now, MOHAR_EV_UPDATE, 1, (uint8_t)r);
  return r;
}

int mohar_update_due(const mohar_pack *p) { return p->fw_state == MOHAR_FW_READY && p->parked; }

int mohar_update_started(mohar_pack *p, uint32_t now) {
  if (!mohar_update_due(p)) return MOHAR_ERR_VALUE;
  now = now_of(p, now);
  p->fw_previous = p->fw_version;
  p->fw_version = p->fw_next;
  p->fw_trial_until = add(now, MOHAR_TRIAL);
  p->fw_state = MOHAR_FW_TRIAL;
  log_event(p, now, MOHAR_EV_UPDATE, 2, 0);
  return MOHAR_OK;
}

int mohar_update_healthy(mohar_pack *p, uint32_t now) {
  if (p->fw_state != MOHAR_FW_TRIAL) return MOHAR_ERR_VALUE;
  p->fw_state = MOHAR_FW_IDLE;
  log_event(p, now_of(p, now), MOHAR_EV_UPDATE, 3, 0);
  return MOHAR_OK;
}

int mohar_health(mohar_pack *p, int32_t temp, int32_t current, int sensor_ok, uint32_t now) {
  uint32_t dt;
  now = now_of(p, now);
  dt = p->health_at ? now - p->health_at : 0;
  p->health_at = now;
  if (dt > MOHAR_HEALTH_GAP) { dt = 0; p->rise_at = 0; }
  if (current > 0) {
    uint64_t mas = (uint64_t)(uint32_t)current * dt + p->used_mas;
    p->used_mah = add(p->used_mah, (uint32_t)(mas / 3600u));
    p->used_mas = (uint32_t)(mas % 3600u);
  }
  if (!sensor_ok) { /* no reading, no proof that charging is safe */
    p->rise_at = p->cool_since = 0;
    return p->charge_ok = 0;
  }
  p->temp = temp;
  if (temp > p->temp_max) p->temp_max = temp;
  if (temp > MOHAR_CHARGE_MAX) p->warm_seconds = add(p->warm_seconds, dt);
  if (!p->hot_at && (temp >= MOHAR_HOT || (p->rise_at && temp - p->rise_from >= MOHAR_RISE))) {
    p->hot_at = now;
    p->cool_since = 0;
    p->heat_alarms++;
    log_event(p, now, MOHAR_EV_HOT, 0, 0);
  }
  if (!p->rise_at || now - p->rise_at >= 60 || temp < p->rise_from) { p->rise_at = now; p->rise_from = temp; }
  if (p->hot_at) {
    if (temp > MOHAR_CHARGE_MAX) p->cool_since = 0;
    else if (!p->cool_since) p->cool_since = now;
    else if (now - p->cool_since >= MOHAR_COOL) {
      p->hot_at = 0;
      log_event(p, now, MOHAR_EV_COOL, 0, 0);
    }
  }
  return p->charge_ok = !p->hot_at && temp >= MOHAR_CHARGE_MIN && temp <= MOHAR_CHARGE_MAX;
}

int mohar_tick(mohar_pack *p, int32_t speed, int32_t current, int sensors_ok, uint32_t now) {
  int gap, parked;
  now = now_of(p, now);
  gap = now - p->last_tick > MOHAR_TICK_GAP;
  p->last_tick = now;
  p->moving = !sensors_ok || speed >= MOHAR_MOVING_DKMH || speed <= -MOHAR_MOVING_DKMH || current >= MOHAR_MOVING_MA;
  /* The park timer restarts on any movement and after any silence: no reading, no proof of standing still. */
  if (p->moving || gap) p->stopped_at = now;
  p->parked = (uint8_t)(parked = !p->moving && now - p->stopped_at >= MOHAR_PARK_SECONDS);
  if (p->fw_state == MOHAR_FW_TRIAL && now >= p->fw_trial_until) {
    p->fw_version = p->fw_previous;
    p->fw_state = MOHAR_FW_IDLE;
    log_event(p, now, MOHAR_EV_UPDATE, 4, MOHAR_ERR_TRIAL);
  }
  if (parked && p->on && wants_off(p, now)) set_power(p, 0, now);
  if (parked && !p->limited && p->limp_at && now >= p->limp_at) {
    p->limited = 1;
    log_event(p, now, MOHAR_EV_LIMP_ON, 0, 0);
  }
  return p->on ? 1 + p->limited : 0;
}

void mohar_attest(const mohar_pack *p, uint8_t report[MOHAR_REPORT_SIZE], uint8_t signature[64]) {
  memcpy(report, "MHRLOG", 6);
  memcpy(report + 6, p->id, MOHAR_ID_SIZE);
  wr32(report + 22, p->log_seq);
  wr32(report + 26, p->clock);
  memcpy(report + 30, p->log_head, 32);
  crypto_ed25519_sign(signature, p->device_key, report, MOHAR_REPORT_SIZE);
}

void mohar_passport(const mohar_pack *p, uint8_t report[MOHAR_PASSPORT_SIZE], uint8_t signature[64]) {
  uint32_t v[10];
  int i;
  v[0] = p->clock; v[1] = p->fw_version; v[2] = p->rated_mah; v[3] = p->used_mah;
  v[4] = p->temp_max < 0 ? 0 : (uint32_t)p->temp_max;
  v[5] = p->warm_seconds; v[6] = p->heat_alarms; v[7] = p->tampers; v[8] = p->released; v[9] = p->log_seq;
  memcpy(report, "MHRPAS", 6);
  memcpy(report + 6, p->id, MOHAR_ID_SIZE);
  for (i = 0; i < 10; i++) wr32(report + 22 + 4 * i, v[i]);
  crypto_ed25519_sign(signature, p->device_key, report, MOHAR_PASSPORT_SIZE);
}

void mohar_prove(const mohar_pack *p, const uint8_t nonce[32], uint8_t signature[64]) {
  uint8_t m[6 + MOHAR_ID_SIZE + 32];
  memcpy(m, "MHRWHO", 6);
  memcpy(m + 6, p->id, MOHAR_ID_SIZE);
  memcpy(m + 6 + MOHAR_ID_SIZE, nonce, 32);
  crypto_ed25519_sign(signature, p->device_key, m, sizeof m);
}
