/* Thin WebAssembly surface: a table of packs and one shared buffer. No agent logic lives here. */
#include <string.h>
#include "monocypher.h"
#include "mohar_agent.h"
#include "mohar_login.h"
#include "mohar_charter.h"

#define SLOTS 8192
static mohar_pack packs[SLOTS];
static _Alignas(4) uint8_t io[1024];
#define X(n) __attribute__((export_name(n)))

X("io") uint8_t *w_io(void) { return io; }
X("slots") int w_slots(void) { return SLOTS; }
X("state_size") int w_state_size(void) { return (int)sizeof(mohar_pack); }
X("state_ptr") mohar_pack *w_state(int i) { return &packs[i]; }
/* io: id[16] keys[160] secret[32] device_seed[32] */
X("init") void w_init(int i, uint32_t now, uint32_t credit, uint32_t grace, uint32_t rated, uint32_t kind) {
  mohar_init(&packs[i], io, io + 16, io + 176, io + 208, now, credit, grace, (uint8_t)kind);
  packs[i].rated_mah = rated;
}
/* io: ten little-endian u32: activity, current, rest, rest in use, from, to, notice, workdays, may be limited, only slower */
static mohar_profile read_profile(void) {
  uint32_t v[10];
  mohar_profile m;
  memcpy(v, io, sizeof v);
  m.busy_activity = (int32_t)v[0]; m.busy_ma = (int32_t)v[1]; m.hold = v[2]; m.hold_in_use = v[3]; m.open = v[4]; m.close = v[5]; m.notice = v[6];
  m.workdays = v[7] != 0; m.may_limit = v[8] != 0; m.only_slower = v[9] != 0;
  return m;
}
X("declare") int w_declare(int i) { mohar_profile m = read_profile(); return mohar_declare(&packs[i], &m); }
X("profile_fault") int w_profile_fault(void) { mohar_profile m = read_profile(); return mohar_profile_fault(&m); }
/* Writes the machine's own profile into io, in the same order, then its 32-byte hash. */
X("profile") void w_profile(int i) {
  const mohar_profile *m = &packs[i].profile;
  uint32_t v[10] = {(uint32_t)m->busy_activity, (uint32_t)m->busy_ma, m->hold, m->hold_in_use, m->open, m->close, m->notice, m->workdays, m->may_limit, m->only_slower};
  memcpy(io, v, sizeof v);
  mohar_profile_hash(m, io + sizeof v);
}
X("receive") int w_receive(int i, uint32_t size, uint32_t now) { return mohar_receive(&packs[i], io, size, now); }
X("code") int w_code(int i, uint32_t code, uint32_t now) { return mohar_code(&packs[i], code, now); }
X("emergency") int w_emergency(int i, uint32_t now) { return mohar_emergency(&packs[i], now); }
X("tamper") void w_tamper(int i, uint32_t now) { mohar_tamper(&packs[i], now); }
X("tick") int w_tick(int i, int32_t activity, int32_t current, int in_use, int ok, uint32_t now) { return mohar_tick(&packs[i], activity, current, in_use, ok, now); }
X("health") int w_health(int i, int32_t temp, int32_t current, int ok, uint32_t now) { return mohar_health(&packs[i], temp, current, ok, now); }
X("update_data") int w_update_data(int i, uint32_t size) { return size > sizeof io ? MOHAR_ERR_VALUE : mohar_update_data(&packs[i], io, size); }
X("update_end") int w_update_end(int i, uint32_t now) { return mohar_update_end(&packs[i], now); }
X("update_due") int w_update_due(int i) { return mohar_update_due(&packs[i]); }
X("update_started") int w_update_started(int i, uint32_t now) { return mohar_update_started(&packs[i], now); }
X("update_healthy") int w_update_healthy(int i, uint32_t now) { return mohar_update_healthy(&packs[i], now); }
X("passport") void w_passport(int i) { mohar_passport(&packs[i], io, io + MOHAR_PASSPORT_SIZE); }
/* The public half of the key this machine made for itself. */
X("device_key") void w_device_key(int i) { memcpy(io, packs[i].device_key + 32, 32); }
X("status") void w_status(int i) { mohar_status(&packs[i], io, io + MOHAR_STATUS_SIZE); }
/* io: nonce[32] in, signature[64] out */
X("prove") void w_prove(int i) { uint8_t n[32]; memcpy(n, io, 32); mohar_prove(&packs[i], n, io); }
/* Writes a readable view into io: 35 little-endian u32, then the 32-byte log head. */
X("view") void w_view(int i) {
  const mohar_pack *p = &packs[i];
  uint32_t v[35] = {p->on, p->moving, p->released, p->tampered_at, p->credit_until, p->pause_at, mohar_stop_at(p), p->emergency_until,
                    p->emergency_next, p->keypad_locked_until, p->stopped_at, p->code_index, p->log_seq, p->clock, p->limp_at, p->limited,
                    p->fw_version, p->fw_state, p->fw_next, p->fw_trial_until, (uint32_t)p->temp, p->hot_at, p->charge_ok, p->used_mah,
                    p->rated_mah, p->warm_seconds, p->heat_alarms, p->tampers, mohar_limp_at(p), p->protected_until, p->kind, (uint32_t)mohar_waits(p),
                    p->in_use, p->charge_at, p->no_charge};
  memcpy(io, v, sizeof v);
  memcpy(io + sizeof v, p->log_head, 32);
}
/* Login before data. Sessions live beside the machines and are never saved. */
static mohar_session sessions[SLOTS];
static mohar_phone phone;
X("login_reset") void w_login_reset(int i) { memset(&sessions[i], 0, sizeof sessions[i]); }
/* io: random[32] in, challenge[32] out */
X("login_start") void w_login_start(int i) { uint8_t r[32]; memcpy(r, io, 32); mohar_login_start(&sessions[i], r, io); }
/* io: hello in, proof[64] out */
X("login") int w_login(int i, uint32_t now) { uint8_t h[MOHAR_HELLO_SIZE]; memcpy(h, io, sizeof h); return mohar_login(&sessions[i], &packs[i], h, now, io); }
/* io: data[32] in, sealed out */
X("read") int w_read(int i, uint32_t now) { uint8_t d[MOHAR_DATA_SIZE]; memcpy(d, io, sizeof d); return mohar_read(&sessions[i], d, now, io); }
/* The phone's side, one phone at a time. io: pass[120] seed[32] random[32] challenge[32] in, hello out */
X("phone_hello") int w_phone_hello(void) { uint8_t b[216]; memcpy(b, io, sizeof b); return mohar_phone_hello(&phone, b, b + 120, b + 152, b + 184, io); }
/* io: the battery's recorded key[32], proof[64] */
X("phone_check") int w_phone_check(void) { return mohar_phone_check(&phone, io, io + 32); }
/* io: sealed in, data out */
X("phone_open") int w_phone_open(void) { uint8_t s[MOHAR_SEALED_SIZE]; memcpy(s, io, sizeof s); return mohar_phone_open(&phone, s, io); }
/* io: seed[32] in, public key[32] out */
X("phone_key") void w_phone_key(void) { uint8_t s[32], sk[64]; memcpy(s, io, 32); crypto_ed25519_key_pair(sk, io, s); crypto_wipe(sk, 64); }
X("log_seq") uint32_t w_log_seq(int i) { return packs[i].log_seq; }
/* Writes the 62-byte report, then its 64-byte signature, into io. */
X("attest") void w_attest(int i) { mohar_attest(&packs[i], io, io + MOHAR_REPORT_SIZE); }
/* Copies event number seq (1-based) into io. Returns 0 if it was already overwritten or never happened. */
X("event") int w_event(int i, uint32_t seq) {
  const mohar_pack *p = &packs[i];
  if (!seq || seq > p->log_seq || p->log_seq - seq >= MOHAR_EVENTS) return 0;
  memcpy(io, &p->events[(seq - 1) % MOHAR_EVENTS], sizeof(mohar_event));
  return 1;
}

/* Charters: the same guard for any machine and any order. A few at a time, for the page and for the assistant's gateway. */
#define CHARTERS 256
static mohar_charter charters[CHARTERS];
static uint32_t read_rules(const uint8_t *b, uint32_t count, mohar_rule *r) {
  uint32_t i, v[8];
  if (count > MOHAR_RULES) return count;
  for (i = 0; i < count; i++) {
    memcpy(v, b + 32 * i, sizeof v);
    r[i].number = (uint8_t)v[0]; r[i].kind = (uint8_t)v[1]; r[i].who = (uint8_t)v[2]; r[i].idle = v[3] != 0;
    r[i].low = (int32_t)v[4]; r[i].high = (int32_t)v[5]; r[i].gap = v[6]; r[i].notice = v[7];
  }
  return count;
}
X("charters") int w_charters(void) { return CHARTERS; }
/* io: rules, eight u32 each: number, kind, who, idle, low, high, gap, notice */
X("charter_fault") int w_charter_fault(uint32_t count) { mohar_rule r[MOHAR_RULES] = {0}; count = read_rules(io, count, r); return mohar_charter_fault(r, count); }
/* io: id[16] keys[128] device_seed[32] rules */
X("charter_init") int w_charter_init(int i, uint32_t count, uint32_t now) { mohar_rule r[MOHAR_RULES] = {0}; count = read_rules(io + 176, count, r); return mohar_charter_init(&charters[i], io, io + 16, io + 144, r, count, now); }
X("order") int w_order(int i, uint32_t size, uint32_t now) { return mohar_order(&charters[i], io, size, now); }
X("charter_tick") uint32_t w_charter_tick(int i, int busy, int ok, uint32_t now) { return mohar_charter_tick(&charters[i], busy, ok, now); }
/* io: report[94] signature[64] */
X("charter_report") void w_charter_report(int i) { mohar_charter_report(&charters[i], io, io + MOHAR_CHARTER_REPORT); }
