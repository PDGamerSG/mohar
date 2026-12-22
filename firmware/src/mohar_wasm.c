/* Thin WebAssembly surface: a table of packs and one shared buffer. No agent logic lives here. */
#include <string.h>
#include "mohar_agent.h"

#define SLOTS 8192
static mohar_pack packs[SLOTS];
static uint8_t io[512];
#define X(n) __attribute__((export_name(n)))

X("io") uint8_t *w_io(void) { return io; }
X("slots") int w_slots(void) { return SLOTS; }
X("state_size") int w_state_size(void) { return (int)sizeof(mohar_pack); }
X("state_ptr") mohar_pack *w_state(int i) { return &packs[i]; }
/* io: id[16] keys[128] secret[32] device_seed[32] */
X("init") void w_init(int i, uint32_t now, uint32_t credit, uint32_t grace) { mohar_init(&packs[i], io, io + 16, io + 144, io + 176, now, credit, grace); }
X("receive") int w_receive(int i, uint32_t size, uint32_t now) { return mohar_receive(&packs[i], io, size, now); }
X("code") int w_code(int i, uint32_t code, uint32_t now) { return mohar_code(&packs[i], code, now); }
X("emergency") int w_emergency(int i, uint32_t now) { return mohar_emergency(&packs[i], now); }
X("tamper") void w_tamper(int i, uint32_t now) { mohar_tamper(&packs[i], now); }
X("tick") int w_tick(int i, int32_t speed, int32_t current, int ok, uint32_t now) { return mohar_tick(&packs[i], speed, current, ok, now); }
/* Writes a readable view into io: 16 little-endian u32, then the 32-byte log head. */
X("view") void w_view(int i) {
  const mohar_pack *p = &packs[i];
  uint32_t v[16] = {p->on, p->moving, p->released, p->tampered_at, p->credit_until, p->pause_at, mohar_stop_at(p), p->emergency_until,
                    p->emergency_next, p->keypad_locked_until, p->stopped_at, p->code_index, p->log_seq, p->clock, p->limp_at, p->limited};
  memcpy(io, v, sizeof v);
  memcpy(io + sizeof v, p->log_head, 32);
}
/* Writes the 62-byte report, then its 64-byte signature, into io. */
X("attest") void w_attest(int i) { mohar_attest(&packs[i], io, io + MOHAR_REPORT_SIZE); }
/* Copies event number seq (1-based) into io. Returns 0 if it was already overwritten or never happened. */
X("event") int w_event(int i, uint32_t seq) {
  const mohar_pack *p = &packs[i];
  if (!seq || seq > p->log_seq || p->log_seq - seq >= MOHAR_EVENTS) return 0;
  memcpy(io, &p->events[(seq - 1) % MOHAR_EVENTS], sizeof(mohar_event));
  return 1;
}
