#pragma once
#include <stddef.h>
#include <string.h>
static inline int mbedtls_base64_decode(unsigned char *to, size_t room, size_t *n, const unsigned char *s, size_t len) {
  static const char *A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  unsigned v = 0; int bits = 0; *n = 0;
  for (size_t i = 0; i < len && s[i] != '='; i++) { const char *p = s[i] ? strchr(A, s[i]) : 0; if (!p) return -1; v = v << 6 | (unsigned)(p - A); bits += 6; if (bits >= 8) { bits -= 8; if (*n >= room) return -2; to[(*n)++] = (unsigned char)(v >> bits); } }
  return 0;
}
