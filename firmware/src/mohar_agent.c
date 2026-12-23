#include "mohar_agent.h"
#include <string.h>
#include "monocypher.h"
#include "monocypher-ed25519.h"

#define HOURS(n) ((n) * 3600u)
#define INDIA 19800u /* seconds ahead of UTC, all year */
const mohar_profile MOHAR_PROFILES[MOHAR_KINDS] = {
  /* activity, current, rest, rest while in use, from, to, notice, workdays, may be limited, only slower */
  { 5, 3000, 120, 1800, HOURS(10), HOURS(17), MOHAR_NOTICE, 0, 1, 0 },          /* battery: 0.5 km/h or 3 A is riding; a jam with the key on is not parked */
  { 1, 1000, 600, 0, HOURS(10), HOURS(17), MOHAR_NOTICE, 0, 1, 0 },             /* pump: never inside a watering turn */
  { MOHAR_BLIND, MOHAR_BLIND, 120, 0, HOURS(10), HOURS(14), MOHAR_NOTICE, 1, 1, 0 },/* meter: a home always draws power, so the clock decides */
  { 1, 1000, 600, 0, 0, 0, MOHAR_NOTICE, 0, 0, 0 },                             /* care: an oxygen concentrator, a vaccine fridge. No stop command exists */
};

int mohar_profile_fault(const mohar_profile *m) {
  if (!m->may_limit) return MOHAR_FAULT_NONE; /* never stopping needs no reason */
  if (m->busy_activity < 1 || m->busy_ma < 1) return MOHAR_FAULT_THRESHOLD;
  if (m->hold < MOHAR_PARK_SECONDS || m->hold > MOHAR_REST_MAX) return MOHAR_FAULT_REST;
  if (m->hold_in_use && (m->hold_in_use < MOHAR_IN_USE_FLOOR || m->hold_in_use < m->hold)) return MOHAR_FAULT_IN_USE;
  if (m->open < MOHAR_OPEN_FLOOR || m->close > MOHAR_CLOSE_FLOOR || m->open >= m->close) return MOHAR_FAULT_HOURS;
  if (m->notice < MOHAR_NOTICE || m->notice > 30u * MOHAR_DAY) return MOHAR_FAULT_NOTICE;
  if (m->busy_activity == MOHAR_BLIND && m->busy_ma == MOHAR_BLIND && (!m->workdays || m->close - m->open > MOHAR_BLIND_HOURS)) return MOHAR_FAULT_BLIND;
  return MOHAR_FAULT_NONE;
}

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

/* head = SHA-512(head | seq | time | kind detail result 0), first 32 bytes. The machine signs the head,
 * so anyone can tell if an event was edited, dropped or reordered after it left the machine. */
static void log_event(mohar_pack *p, uint32_t now, uint8_t kind, uint8_t detail, uint8_t result) {
  uint8_t m[32 + 12] = {0}, mac[64];
  mohar_event *e = &p->events[p->log_seq % MOHAR_EVENTS];
  e->at = now; e->kind = kind; e->detail = detail; e->result = result; e->pad = 0;
  memcpy(m, p->log_head, 32);
  wr32(m + 32, ++p->log_seq);
  wr32(m + 36, now);
  m[40] = kind; m[41] = detail; m[42] = result;
  crypto_sha512(mac, m, sizeof m);
  memcpy(p->log_head, mac, 32);
}

static void set_power(mohar_pack *p, int on, uint32_t now) {
  if (p->on == on) return;
  p->on = (uint8_t)on;
  log_event(p, now, on ? MOHAR_EV_POWER_ON : MOHAR_EV_POWER_OFF, 0, 0);
}

static int spared(const mohar_pack *p, uint32_t now) {
  return p->released || !p->profile.may_limit || p->protected_until > now;
}

/* Only a sealed pause or a removal alarm can stop a machine. Unpaid time and silence cannot. */
uint32_t mohar_stop_at(const mohar_pack *p) {
  uint32_t t = 0;
  if (!spared(p, p->clock)) t = p->pause_at;
  if (p->tampered_at && !p->released && p->profile.may_limit) { /* an owner's alarm rings, but nobody can use it to stop them */
    uint32_t a = add(p->tampered_at, MOHAR_TAMPER_GRACE);
    if (!t || a < t) t = a;
  }
  if (t && p->emergency_until > t) t = p->emergency_until;
  return t;
}

uint32_t mohar_limp_at(const mohar_pack *p) {
  uint32_t t;
  if (spared(p, p->clock)) return 0;
  t = add(p->credit_until, p->grace);
  if (p->limp_at && p->limp_at < t) t = p->limp_at;
  return p->emergency_until > t ? p->emergency_until : t;
}

static int stolen(const mohar_pack *p, uint32_t now) {
  return p->tampered_at && !p->released && p->profile.may_limit && now >= add(p->tampered_at, MOHAR_TAMPER_GRACE);
}
static int wants_off(const mohar_pack *p, uint32_t now) {
  if (now < p->emergency_until) return 0;
  return stolen(p, now) || (!spared(p, now) && p->pause_at && now >= p->pause_at && !p->pause_notice);
}
static int wants_limp(const mohar_pack *p, uint32_t now) {
  uint32_t t = mohar_limp_at(p);
  if (!t || now < t) return 0;
  return now >= add(p->credit_until, p->grace) || !p->limp_notice;
}
static int wants_no_charge(const mohar_pack *p, uint32_t now) {
  return p->charge_at && now >= p->charge_at && !p->charge_notice && now >= p->emergency_until && !spared(p, now);
}
static int open_now(const mohar_pack *p, uint32_t now) {
  const mohar_profile *m = &p->profile;
  uint64_t local = (uint64_t)now + INDIA;
  uint32_t s = (uint32_t)(local % MOHAR_DAY);
  return s >= m->open && s < m->close && !(m->workdays && (local / MOHAR_DAY + 4) % 7 == 0); /* day 0 was a Thursday */
}

int mohar_waits(const mohar_pack *p) {
  uint32_t now = p->clock;
  if (!p->profile.may_limit) return MOHAR_WAIT_NEVER;
  if (!p->on || p->released || !(p->pause_at || (p->limp_at && !p->limited) || (p->charge_at && !p->no_charge))) return MOHAR_WAIT_NOTHING;
  if (p->protected_until > now) return MOHAR_WAIT_PROTECTED;
  if (now < p->emergency_until) return MOHAR_WAIT_EMERGENCY;
  if (!wants_off(p, now) && (p->limited || !wants_limp(p, now))) return MOHAR_WAIT_NOTICE;
  if (!p->parked) return MOHAR_WAIT_BUSY;
  return open_now(p, now) ? MOHAR_WAIT_NOTHING : MOHAR_WAIT_HOURS;
}

static void grant(mohar_pack *p, uint32_t seconds, uint32_t sealed, uint32_t now) {
  p->credit_until = add(p->credit_until > now ? p->credit_until : now, seconds);
  if (sealed > p->credit_sealed) p->credit_sealed = sealed;
  p->pause_at = p->limp_at = p->charge_at = 0;
}

/* Lifting a limit is always immediate. Imposing one waits for a parked vehicle, in mohar_tick. */
static void relax(mohar_pack *p, uint32_t now) {
  if (!wants_off(p, now)) set_power(p, 1, now);
  if (p->limited && !wants_limp(p, now)) {
    p->limited = 0;
    log_event(p, now, MOHAR_EV_LIMP_OFF, 0, 0);
  }
  if (p->no_charge && !wants_no_charge(p, now)) {
    p->no_charge = 0;
    log_event(p, now, MOHAR_EV_CHARGE_ON, 0, 0);
  }
}

void mohar_init(mohar_pack *p, const uint8_t id[MOHAR_ID_SIZE], const uint8_t keys[MOHAR_ROLES * 32],
                const uint8_t secret[32], const uint8_t device_seed[32],
                uint32_t now, uint32_t credit_until, uint32_t grace, uint8_t kind) {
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
  p->kind = kind < MOHAR_KINDS ? kind : MOHAR_CARE; /* an unknown machine is never stopped, and nor is one that declared nothing yet */
  p->profile = MOHAR_PROFILES[p->kind];
  p->undeclared = kind == MOHAR_CUSTOM;
}

int mohar_declare(mohar_pack *p, const mohar_profile *m) {
  int fault = mohar_profile_fault(m);
  if (!p->undeclared || p->log_seq) return MOHAR_FAULT_LATE; /* it already lives by other rules */
  if (fault) return fault;
  p->undeclared = 0;
  p->kind = MOHAR_CUSTOM;
  p->profile = *m;
  p->profile.workdays = m->workdays != 0;
  p->profile.may_limit = m->may_limit != 0;
  p->profile.only_slower = m->only_slower != 0;
  if (p->grace < m->notice) p->grace = m->notice;
  return MOHAR_FAULT_NONE;
}

void mohar_profile_hash(const mohar_profile *m, uint8_t hash[32]) {
  uint8_t b[6 + 32], full[64];
  memcpy(b, "MHRPRF", 6);
  wr32(b + 6, (uint32_t)m->busy_activity); wr32(b + 10, (uint32_t)m->busy_ma); wr32(b + 14, m->hold); wr32(b + 18, m->hold_in_use);
  wr32(b + 22, m->open); wr32(b + 26, m->close); wr32(b + 30, m->notice);
  b[34] = m->workdays; b[35] = m->may_limit; b[36] = m->only_slower; b[37] = 0;
  crypto_sha512(full, b, sizeof b);
  memcpy(hash, full, 32);
}

static int apply(mohar_pack *p, const uint8_t *t, const uint8_t *extra, uint32_t now) {
  uint8_t role = t[20], action = t[21];
  uint32_t counter = rd32(t + 24), issued = rd32(t + 28), expires = rd32(t + 32), value = rd32(t + 36);

  if (memcmp(t + 4, p->id, MOHAR_ID_SIZE)) return MOHAR_ERR_PACK;
  if (now > expires) return MOHAR_ERR_EXPIRED;
  if (counter <= p->counter[role]) return MOHAR_ERR_REPLAY;
  if (counter - p->counter[role] > MOHAR_COUNTER_JUMP) return MOHAR_ERR_VALUE;

  switch (action) {
    case MOHAR_ADD_CREDIT:
      if (role != MOHAR_PAYMENTS) return MOHAR_ERR_ROLE;
      if (!value || value > MOHAR_MAX_CREDIT) return MOHAR_ERR_VALUE;
      grant(p, value, issued, now);
      break;
    case MOHAR_SCHEDULE_PAUSE:
    case MOHAR_LIMP:
    case MOHAR_NO_CHARGE:
      if (role != MOHAR_LENDER) return MOHAR_ERR_ROLE;
      if (!p->profile.may_limit) return MOHAR_ERR_NEVER;
      if (action == MOHAR_SCHEDULE_PAUSE && p->profile.only_slower) return MOHAR_ERR_ONLY_SLOWER;
      if (p->released) return MOHAR_ERR_RELEASED;
      if (p->protected_until > now) return MOHAR_ERR_PROTECTED;
      if (issued <= p->credit_sealed) return MOHAR_ERR_STALE;
      /* Measured from delivery, not from sealing: a token held back does not eat the notice. */
      if (value < add(now, p->profile.notice)) return MOHAR_ERR_NOTICE;
      if (value < p->credit_until) return MOHAR_ERR_PAID;
      if (action == MOHAR_NO_CHARGE) { p->charge_at = value; p->charge_notice = p->profile.notice; }
      else if (action == MOHAR_LIMP) { p->limp_at = value; p->limp_notice = p->profile.notice; }
      else { p->pause_at = value; p->pause_notice = p->profile.notice; }
      break;
    case MOHAR_CANCEL_PAUSE:
      if (role != MOHAR_LENDER && role != MOHAR_GUARDIAN) return MOHAR_ERR_ROLE;
      p->pause_at = p->limp_at = p->charge_at = 0;
      break;
    case MOHAR_RELEASE:
      if (role != MOHAR_LENDER && role != MOHAR_GUARDIAN) return MOHAR_ERR_ROLE;
      p->released = 1;
      p->pause_at = p->limp_at = p->charge_at = 0;
      break;
    case MOHAR_CLEAR_TAMPER:
      if (role != MOHAR_SERVICE && role != MOHAR_GUARDIAN) return MOHAR_ERR_ROLE;
      p->tampered_at = 0;
      break;
    case MOHAR_PROTECT:
      if (role != MOHAR_GUARDIAN) return MOHAR_ERR_ROLE;
      p->protected_until = value;
      if (value > now) p->pause_at = p->limp_at = p->charge_at = 0;
      break;
    case MOHAR_ROTATE_KEY:
      if (role != MOHAR_ROOT || !extra) return MOHAR_ERR_ROLE;
      if (value >= MOHAR_ROLES) return MOHAR_ERR_VALUE;
      memcpy(p->keys[value], extra, 32);
      if (value != MOHAR_ROOT) p->counter[value] = 0; /* the new holder starts counting afresh; old tokens have a bad seal now */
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

/* Everything that can take something away from the user needs a second signature from somebody else. */
static uint32_t size_of(uint8_t action) {
  if (action == MOHAR_ROTATE_KEY || action == MOHAR_UPDATE) return MOHAR_KEY_TOKEN_SIZE;
  return action == MOHAR_SCHEDULE_PAUSE || action == MOHAR_LIMP || action == MOHAR_NO_CHARGE ? MOHAR_LIMIT_SIZE : MOHAR_TOKEN_SIZE;
}

int mohar_receive(mohar_pack *p, const uint8_t *t, uint32_t size, uint32_t now) {
  int r;
  uint8_t action = size >= MOHAR_BODY_SIZE ? t[21] : 0;
  uint32_t want = size_of(action), body = want == MOHAR_KEY_TOKEN_SIZE ? MOHAR_BODY_SIZE + 32 : MOHAR_BODY_SIZE;
  now = now_of(p, now);
  if (size < MOHAR_TOKEN_SIZE || size > MOHAR_KEY_TOKEN_SIZE || memcmp(t, "MHR1", 4) || t[20] >= MOHAR_ROLES) r = MOHAR_ERR_FORMAT;
  else if (size != want) r = size + 64 == want ? MOHAR_ERR_COSIGN : MOHAR_ERR_FORMAT;
  else if (crypto_ed25519_check(t + body, p->keys[t[20]], t, body)) r = MOHAR_ERR_SEAL;
  else if (want != MOHAR_TOKEN_SIZE && crypto_ed25519_check(t + body + 64, p->keys[MOHAR_GUARDIAN], t, body)) r = MOHAR_ERR_COSIGN;
  else r = apply(p, t, want == MOHAR_KEY_TOKEN_SIZE ? t + MOHAR_BODY_SIZE : 0, now);
  log_event(p, now, MOHAR_EV_TOKEN, action, (uint8_t)r);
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
    relax(p, now); /* full power, not a capped trip to the hospital */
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
  if (!p->hot_at && (temp >= MOHAR_HOT || (p->rise_at && temp - (p->rise_from < p->rise_before ? p->rise_from : p->rise_before) >= MOHAR_RISE))) {
    p->hot_at = now;
    p->cool_since = 0;
    p->heat_alarms++;
    log_event(p, now, MOHAR_EV_HOT, 0, 0);
  }
  if (!p->rise_at) p->rise_before = p->rise_from = temp;
  if (!p->rise_at || now - p->rise_at >= 60) { /* a new minute; keep the lowest of the last one, so a rise across the border counts */
    p->rise_before = p->rise_from;
    p->rise_from = temp;
    p->rise_at = now;
  } else if (temp < p->rise_from) p->rise_from = temp;
  if (p->hot_at) {
    if (temp > MOHAR_CHARGE_MAX) p->cool_since = 0;
    else if (!p->cool_since) p->cool_since = now;
    else if (now - p->cool_since >= MOHAR_COOL) {
      p->hot_at = 0;
      log_event(p, now, MOHAR_EV_COOL, 0, 0);
    }
  }
  return p->charge_ok = !p->hot_at && !p->no_charge && temp >= MOHAR_CHARGE_MIN && temp <= MOHAR_CHARGE_MAX;
}

int mohar_tick(mohar_pack *p, int32_t activity, int32_t current, int in_use, int sensors_ok, uint32_t now) {
  const mohar_profile *m = &p->profile;
  uint32_t dt, hold;
  int may;
  now = now_of(p, now);
  dt = now - p->last_tick;
  p->last_tick = now;
  p->in_use = (uint8_t)(in_use != 0);
  p->moving = !sensors_ok || activity >= m->busy_activity || activity <= -m->busy_activity || current >= m->busy_ma;
  /* The rest timer starts again after any work and after any silence: no reading, no proof of rest. */
  if (p->moving || dt > MOHAR_TICK_GAP) p->stopped_at = now;
  hold = in_use ? m->hold_in_use : m->hold < MOHAR_PARK_SECONDS ? MOHAR_PARK_SECONDS : m->hold;
  p->parked = (uint8_t)(!p->moving && hold && now - p->stopped_at >= hold);
  /* A forged clock can jump two days. The machine still has to live through them. */
  if (dt > MOHAR_TICK_GAP) dt = MOHAR_TICK_GAP;
  p->pause_notice -= dt < p->pause_notice ? dt : p->pause_notice;
  p->limp_notice -= dt < p->limp_notice ? dt : p->limp_notice;
  p->charge_notice -= dt < p->charge_notice ? dt : p->charge_notice;
  if (!p->no_charge && wants_no_charge(p, now)) { /* strands nobody, so it need not wait for rest */
    p->no_charge = 1;
    p->charge_ok = 0;
    log_event(p, now, MOHAR_EV_CHARGE_OFF, 0, 0);
  }
  if (p->fw_state == MOHAR_FW_TRIAL && now >= p->fw_trial_until) {
    p->fw_version = p->fw_previous;
    p->fw_state = MOHAR_FW_IDLE;
    log_event(p, now, MOHAR_EV_UPDATE, 4, MOHAR_ERR_TRIAL);
  }
  may = p->parked && open_now(p, now);
  if (p->on && ((may && wants_off(p, now)) || (p->parked && now >= p->emergency_until && stolen(p, now)))) set_power(p, 0, now);
  if (may && !p->limited && wants_limp(p, now)) {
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
  uint32_t v[11];
  int i;
  v[0] = p->clock; v[1] = p->fw_version; v[2] = p->rated_mah; v[3] = p->used_mah;
  v[4] = p->temp_max < 0 ? 0 : (uint32_t)p->temp_max;
  v[5] = p->warm_seconds; v[6] = p->heat_alarms; v[7] = p->tampers; v[8] = p->released; v[9] = p->log_seq; v[10] = p->kind;
  memcpy(report, "MHRPAS", 6);
  memcpy(report + 6, p->id, MOHAR_ID_SIZE);
  for (i = 0; i < 11; i++) wr32(report + 22 + 4 * i, v[i]);
  mohar_profile_hash(&p->profile, report + 66);
  crypto_ed25519_sign(signature, p->device_key, report, MOHAR_PASSPORT_SIZE);
}

void mohar_prove(const mohar_pack *p, const uint8_t nonce[32], uint8_t signature[64]) {
  uint8_t m[6 + MOHAR_ID_SIZE + 32];
  memcpy(m, "MHRWHO", 6);
  memcpy(m + 6, p->id, MOHAR_ID_SIZE);
  memcpy(m + 6 + MOHAR_ID_SIZE, nonce, 32);
  crypto_ed25519_sign(signature, p->device_key, m, sizeof m);
}

void mohar_status(const mohar_pack *p, uint8_t report[MOHAR_STATUS_SIZE], uint8_t signature[64]) {
  uint32_t v[10];
  int i;
  v[0] = p->clock; v[1] = p->credit_until; v[2] = p->pause_at; v[3] = p->limp_at; v[4] = p->protected_until;
  v[5] = p->released; v[6] = p->limited; v[7] = p->kind; v[8] = p->log_seq; v[9] = p->on;
  memcpy(report, "MHRSTA", 6);
  memcpy(report + 6, p->id, MOHAR_ID_SIZE);
  for (i = 0; i < 10; i++) wr32(report + 22 + 4 * i, v[i]);
  mohar_profile_hash(&p->profile, report + 62);
  crypto_ed25519_sign(signature, p->device_key, report, MOHAR_STATUS_SIZE);
}
