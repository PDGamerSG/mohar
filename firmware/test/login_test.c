/* Tests of the login before data. Seeded, so every run is the same. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/mohar_login.h"
#define CHECK(x) do { if (!(x)) { printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #x); exit(1); } } while (0)
#define NOW 1800007200u
static uint32_t seed = 20261224;
static uint32_t rnd(uint32_t n) { seed = (uint32_t)((uint64_t)seed * 48271 % 2147483647); return seed % n; }
static void fill(uint8_t *b, int n) { while (n--) *b++ = (uint8_t)rnd(256); }
static uint8_t keys[MOHAR_ROLES * 32], secret[32], service[64], stranger[64], id[16] = "DL-ER-0412";
static mohar_pack p;
static void make_pass(uint8_t *t, const uint8_t *who, uint32_t until, const uint8_t phone_seed[32], const uint8_t *signer) {
  uint8_t s[32], sk[64];
  memcpy(t, "MHP1", 4); memcpy(t + 4, who, 16);
  t[20] = (uint8_t)until; t[21] = (uint8_t)(until >> 8); t[22] = (uint8_t)(until >> 16); t[23] = (uint8_t)(until >> 24);
  memcpy(s, phone_seed, 32); crypto_ed25519_key_pair(sk, t + 24, s);
  crypto_ed25519_sign(t + 56, signer, t, 56);
}
int main(void) {
  uint8_t s[32], phone[32], thief[32], r[32], ch[32], pass[MOHAR_PASS_SIZE], hello[MOHAR_HELLO_SIZE], proof[64], data[MOHAR_DATA_SIZE], got[MOHAR_DATA_SIZE], sealed[MOHAR_SEALED_SIZE], other[16] = "DL-ER-0999";
  mohar_session x; mohar_phone f, g; uint32_t i, refused = 0;
  fill(s, 32); crypto_ed25519_key_pair(service, keys + 32 * MOHAR_SERVICE, s); fill(s, 32); crypto_ed25519_key_pair(stranger, ch, s);
  fill(secret, 32); fill(s, 32); fill(phone, 32); fill(thief, 32); fill(data, sizeof data);
  mohar_init(&p, id, keys, secret, s, NOW, NOW, 0, MOHAR_BATTERY); memset(&x, 0, sizeof x);
#define START() do { fill(r, 32); mohar_login_start(&x, r, ch); fill(r, 32); } while (0)

  /* A stranger reads nothing and cannot log in without a challenge. */
  CHECK(mohar_read(&x, data, NOW, sealed) == MOHAR_ERR_LOGIN);
  make_pass(pass, id, NOW + 86400, phone, service); START(); CHECK(!mohar_phone_hello(&f, pass, phone, r, ch, hello));
  { mohar_session y; memset(&y, 0, sizeof y); CHECK(mohar_login(&y, &p, hello, NOW, proof) == MOHAR_ERR_LOGIN); }

  /* The driver's phone logs in, checks the battery and reads. */
  CHECK(!mohar_login(&x, &p, hello, NOW, proof) && !mohar_phone_check(&f, p.device_key + 32, proof));
  CHECK(!mohar_read(&x, data, NOW, sealed) && !mohar_phone_open(&f, sealed, got) && !memcmp(got, data, sizeof data));
  { uint8_t two[MOHAR_SEALED_SIZE]; CHECK(!mohar_read(&x, data, NOW, two) && memcmp(two, sealed, 24) && memcmp(two + 40, sealed + 40, MOHAR_DATA_SIZE)); } /* same data, never the same bytes */
  CHECK(memcmp(sealed + 40, data, sizeof data)); sealed[50] ^= 1; CHECK(mohar_phone_open(&f, sealed, got));
  CHECK(mohar_login(&x, &p, hello, NOW, proof) == MOHAR_ERR_LOGIN);                              /* the same hello again */
  START(); CHECK(mohar_login(&x, &p, hello, NOW, proof) == MOHAR_ERR_LOGIN);                     /* a recorded hello, new challenge */
  CHECK(!mohar_read(&x, data, NOW + 599, sealed) && mohar_read(&x, data, NOW + 600, sealed) == MOHAR_ERR_LOGIN); /* a failed try did not end the session; time does */

  /* Wrong passes: another battery, expired, signed by a stranger, or stolen and used by another phone. */
  make_pass(pass, other, NOW + 9, phone, service); START(); mohar_phone_hello(&g, pass, phone, r, ch, hello); CHECK(mohar_login(&x, &p, hello, NOW, proof));
  make_pass(pass, id, NOW - 1, phone, service); START(); mohar_phone_hello(&g, pass, phone, r, ch, hello); CHECK(mohar_login(&x, &p, hello, NOW, proof));
  make_pass(pass, id, NOW + 9, phone, stranger); START(); mohar_phone_hello(&g, pass, phone, r, ch, hello); CHECK(mohar_login(&x, &p, hello, NOW, proof));
  make_pass(pass, id, NOW + 9, phone, service); START(); CHECK(mohar_phone_hello(&g, pass, thief, r, ch, hello)); CHECK(mohar_login(&x, &p, hello, NOW, proof));
  for (i = 0; i < 1000; i++) { /* one byte changed anywhere, or plain noise */
    make_pass(pass, id, NOW + 9, phone, service); START(); mohar_phone_hello(&g, pass, phone, r, ch, hello);
    if (i & 1) hello[rnd(MOHAR_HELLO_SIZE)] ^= (uint8_t)(1 + rnd(255)); else fill(hello, sizeof hello);
    refused += mohar_login(&x, &p, hello, NOW, proof) != 0;
  }
  CHECK(refused == 1000 && mohar_read(&x, data, NOW, sealed) == MOHAR_ERR_LOGIN);
  /* A one-time key of all zeros would give everybody the same secret. */
  { uint8_t zero[32] = {0}, m[86], sd[32], sk[64], pk[32]; make_pass(pass, id, NOW + 9, phone, service); START(); memcpy(hello, pass, sizeof pass); memcpy(hello + 120, zero, 32);
    memcpy(m, "MHRLGN", 6); memcpy(m + 6, id, 16); memcpy(m + 22, ch, 32); memcpy(m + 54, zero, 32); memcpy(sd, phone, 32); crypto_ed25519_key_pair(sk, pk, sd); crypto_ed25519_sign(hello + 152, sk, m, sizeof m); CHECK(mohar_login(&x, &p, hello, NOW, proof)); }
  /* A copy of the battery with another key is noticed by the phone, and cannot be read as genuine. */
  { mohar_pack copy; uint8_t ds[32]; fill(ds, 32); mohar_init(&copy, id, keys, secret, ds, NOW, NOW, 0, MOHAR_BATTERY); make_pass(pass, id, NOW + 9, phone, service); START();
    mohar_phone_hello(&g, pass, phone, r, ch, hello); CHECK(!mohar_login(&x, &copy, hello, NOW, proof) && mohar_phone_check(&g, p.device_key + 32, proof)); }
  printf("{\"wrongLogins\":%u,\"accepted\":%u,\"sessionBytes\":%u}\n", refused, 1000 - refused, (unsigned)sizeof(mohar_session));
  return 0;
}
