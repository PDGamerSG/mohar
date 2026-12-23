/* Login before data. A phone may read the machine's live data only after it proved who it is, and what it then reads is encrypted.
 * The machine proves itself in the same step, so a copy cannot pose as the battery. Commands do not need this: each one is signed.
 *
 *   machine: mohar_login_start   gives a fresh challenge, good for one try
 *   phone:   mohar_phone_hello   answers with its pass, a fresh key and a signature
 *   machine: mohar_login         checks all of it, opens a session for ten minutes and signs the exchange
 *   phone:   mohar_phone_check   checks that signature against the battery's recorded key
 *   machine: mohar_read          gives the data, encrypted for this phone only
 *   phone:   mohar_phone_open    decrypts it
 *
 * Nothing here is saved to flash: a restart closes every session. Written by us on standard parts (Ed25519, X25519,
 * XChaCha20-Poly1305 from Monocypher). The exchange itself has not been reviewed by an outside expert. */
#ifndef MOHAR_LOGIN_H
#define MOHAR_LOGIN_H
#include "mohar_agent.h"

#define MOHAR_PASS_SIZE 120   /* "MHP1", id, expiry, the phone's public key, then the service key's signature */
#define MOHAR_HELLO_SIZE 216  /* pass, the phone's one-time key, the phone's signature */
#define MOHAR_DATA_SIZE 32    /* eight little-endian u32 */
#define MOHAR_SEALED_SIZE (24 + 16 + MOHAR_DATA_SIZE) /* nonce, check value, encrypted data */
#define MOHAR_SESSION 600u
#define MOHAR_ERR_LOGIN 22    /* no session, or the login did not check out */

typedef struct { uint8_t secret[32], challenge[32], key[32]; uint32_t until, count; uint8_t waiting; } mohar_session;
/* random: 32 fresh random bytes from the chip. */
void mohar_login_start(mohar_session *s, const uint8_t random[32], uint8_t challenge[32]);
int mohar_login(mohar_session *s, const mohar_pack *p, const uint8_t hello[MOHAR_HELLO_SIZE], uint32_t now, uint8_t proof[64]);
int mohar_read(mohar_session *s, const uint8_t data[MOHAR_DATA_SIZE], uint32_t now, uint8_t sealed[MOHAR_SEALED_SIZE]);

typedef struct { uint8_t id[16], challenge[32], mine[32], key[32]; } mohar_phone;
/* seed: the phone's own signing key. random: 32 fresh random bytes. */
int mohar_phone_hello(mohar_phone *f, const uint8_t pass[MOHAR_PASS_SIZE], const uint8_t seed[32], const uint8_t random[32],
                      const uint8_t challenge[32], uint8_t hello[MOHAR_HELLO_SIZE]);
int mohar_phone_check(const mohar_phone *f, const uint8_t battery_key[32], const uint8_t proof[64]);
int mohar_phone_open(const mohar_phone *f, const uint8_t sealed[MOHAR_SEALED_SIZE], uint8_t data[MOHAR_DATA_SIZE]);
#endif
