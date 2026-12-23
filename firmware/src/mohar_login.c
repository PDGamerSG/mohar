#include "mohar_login.h"
#include <string.h>
#include "monocypher.h"

/* What both sides sign. The first word differs, so an answer can never be passed off as a question. */
static void transcript(uint8_t m[86], const char *word, const uint8_t id[16], const uint8_t challenge[32], const uint8_t phone[32]) {
  memcpy(m, word, 6); memcpy(m + 6, id, 16); memcpy(m + 22, challenge, 32); memcpy(m + 54, phone, 32);
}
static int agree(uint8_t key[32], const uint8_t mine[32], const uint8_t theirs[32], const uint8_t challenge[32], const uint8_t phone[32]) {
  static const uint8_t zero[32] = {0};
  uint8_t shared[32], h[64];
  crypto_sha512_ctx c;
  int bad;
  crypto_x25519(shared, mine, theirs);
  bad = !crypto_verify32(shared, zero); /* a crafted key that would give everybody the same secret */
  crypto_sha512_init(&c);
  crypto_sha512_update(&c, (const uint8_t *)"MHRKEY", 6);
  crypto_sha512_update(&c, shared, 32);
  crypto_sha512_update(&c, challenge, 32);
  crypto_sha512_update(&c, phone, 32);
  crypto_sha512_final(&c, h);
  memcpy(key, h, 32);
  crypto_wipe(shared, 32); crypto_wipe(h, 64);
  return bad;
}
static uint32_t rd(const uint8_t *b) { return (uint32_t)b[0] | (uint32_t)b[1] << 8 | (uint32_t)b[2] << 16 | (uint32_t)b[3] << 24; }

void mohar_login_start(mohar_session *s, const uint8_t random[32], uint8_t challenge[32]) {
  memcpy(s->secret, random, 32);
  crypto_x25519_public_key(s->challenge, s->secret);
  memcpy(challenge, s->challenge, 32);
  s->waiting = 1; /* an open session stays open: a stranger who asks for a challenge must not throw the driver out */
}

int mohar_login(mohar_session *s, const mohar_pack *p, const uint8_t hello[MOHAR_HELLO_SIZE], uint32_t now, uint8_t proof[64]) {
  const uint8_t *phone_key = hello + 24, *once = hello + MOHAR_PASS_SIZE;
  uint8_t m[86], key[32];
  int bad;
  if (now < p->clock) now = p->clock;
  if (!s->waiting) return MOHAR_ERR_LOGIN;
  s->waiting = 0; /* one try for each challenge */
  transcript(m, "MHRLGN", p->id, s->challenge, once);
  bad = memcmp(hello, "MHP1", 4) || memcmp(hello + 4, p->id, 16) || rd(hello + 20) < now
     || crypto_ed25519_check(hello + 56, p->keys[MOHAR_SERVICE], hello, 56)
     || crypto_ed25519_check(once + 32, phone_key, m, sizeof m)
     || agree(key, s->secret, once, s->challenge, once);
  crypto_wipe(s->secret, 32);
  if (bad) return MOHAR_ERR_LOGIN;
  memcpy(s->key, key, 32);
  crypto_wipe(key, 32);
  s->count = 0;
  s->until = now + MOHAR_SESSION;
  memcpy(m, "MHRANS", 6);
  crypto_ed25519_sign(proof, p->device_key, m, sizeof m);
  return MOHAR_OK;
}

int mohar_read(mohar_session *s, const uint8_t data[MOHAR_DATA_SIZE], uint32_t now, uint8_t sealed[MOHAR_SEALED_SIZE]) {
  if (!s->until || now >= s->until) { s->until = 0; crypto_wipe(s->key, 32); return MOHAR_ERR_LOGIN; }
  memset(sealed, 0, 24);
  s->count++; /* every message has its own number, so no nonce is used twice under one key */
  sealed[0] = (uint8_t)s->count; sealed[1] = (uint8_t)(s->count >> 8); sealed[2] = (uint8_t)(s->count >> 16); sealed[3] = (uint8_t)(s->count >> 24);
  crypto_aead_lock(sealed + 40, sealed + 24, s->key, sealed, 0, 0, data, MOHAR_DATA_SIZE);
  return MOHAR_OK;
}

int mohar_phone_hello(mohar_phone *f, const uint8_t pass[MOHAR_PASS_SIZE], const uint8_t seed[32], const uint8_t random[32],
                      const uint8_t challenge[32], uint8_t hello[MOHAR_HELLO_SIZE]) {
  uint8_t own[32], secret[64], public_key[32], m[86];
  int bad;
  memcpy(own, seed, 32);
  crypto_ed25519_key_pair(secret, public_key, own);
  bad = crypto_verify32(public_key, pass + 24); /* the pass was made for another phone */
  memcpy(f->id, pass + 4, 16); memcpy(f->challenge, challenge, 32);
  crypto_x25519_public_key(f->mine, random);
  memcpy(hello, pass, MOHAR_PASS_SIZE); memcpy(hello + MOHAR_PASS_SIZE, f->mine, 32);
  transcript(m, "MHRLGN", f->id, challenge, f->mine);
  crypto_ed25519_sign(hello + MOHAR_PASS_SIZE + 32, secret, m, sizeof m);
  crypto_wipe(secret, 64);
  return agree(f->key, random, challenge, challenge, f->mine) || bad ? MOHAR_ERR_LOGIN : MOHAR_OK;
}
int mohar_phone_check(const mohar_phone *f, const uint8_t battery_key[32], const uint8_t proof[64]) {
  uint8_t m[86];
  transcript(m, "MHRANS", f->id, f->challenge, f->mine);
  return crypto_ed25519_check(proof, battery_key, m, sizeof m) ? MOHAR_ERR_LOGIN : MOHAR_OK;
}
int mohar_phone_open(const mohar_phone *f, const uint8_t sealed[MOHAR_SEALED_SIZE], uint8_t data[MOHAR_DATA_SIZE]) {
  return crypto_aead_unlock(data, sealed + 24, f->key, sealed, 0, 0, sealed + 40, MOHAR_DATA_SIZE) ? MOHAR_ERR_LOGIN : MOHAR_OK;
}
