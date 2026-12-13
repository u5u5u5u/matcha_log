import { hashPassword, verifyPassword } from "better-auth/crypto";
import { compare, truncates } from "bcryptjs";

export interface PasswordUpgrade {
  previous: string;
  replacement: string;
}

// Bound imported work factors. Ambiguous (>72-byte) bcrypt inputs use email recovery.
const legacyBcrypt = /^\$2[aby]\$(?:0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}$/;

export function passwordMethods(prepareUpgrade: (upgrade: PasswordUpgrade) => void) {
  return {
    hash: hashPassword,
    async verify(input: { hash: string; password: string }) {
      if (!input.hash.startsWith("$2")) return verifyPassword(input);
      if (!legacyBcrypt.test(input.hash) || truncates(input.password)) return false;
      if (!await compare(input.password, input.hash)) return false;
      prepareUpgrade({ previous: input.hash, replacement: await hashPassword(input.password) });
      return true;
    },
  };
}
