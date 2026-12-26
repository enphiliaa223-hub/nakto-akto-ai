import { randomBytes } from "node:crypto";
import { hashPassword, validatePassword } from "./password.mjs";
import { encryptValue, INTERNAL_PASSWORD_AAD } from "./secure.mjs";

/**
 * Provision or rotate the AKTO password verifier.
 *
 * The Supabase password is replaced with a fresh random value that is never
 * printed or stored outside the encrypted verifier row. This ensures a
 * previously known Supabase password cannot bypass the AKTO login gate.
 */
export async function setOwnerPassword(
  admin,
  { userId, password, encryptionKey },
) {
  const strengthError = validatePassword(password);
  if (strengthError) {
    throw new Error(`The password does not meet the requirements: ${strengthError}`);
  }

  const internalPassword = randomBytes(48).toString("base64url");
  const { error: authError } = await admin.auth.admin.updateUserById(userId, {
    password: internalPassword,
  });
  if (authError) {
    throw new Error(
      `Could not rotate the internal Supabase password: ${authError.message}`,
    );
  }

  const passwordHash = await hashPassword(password);
  const encrypted = encryptValue(
    internalPassword,
    encryptionKey,
    INTERNAL_PASSWORD_AAD,
  );

  const { error } = await admin.from("owner_credentials").upsert(
    {
      user_id: userId,
      password_hash: passwordHash,
      internal_password_encrypted: encrypted,
      password_changed_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (error) {
    if (error.code === "42P01" || /owner_credentials/.test(error.message ?? "")) {
      throw new Error(
        "The owner_credentials table is missing. Apply " +
          "supabase/migrations/20261023000000_password_auth.sql first.",
      );
    }
    throw new Error(`Could not store the password verifier: ${error.message}`);
  }

  const { error: sessionError } = await admin
    .from("owner_sessions")
    .delete()
    .eq("user_id", userId);

  if (sessionError) {
    throw new Error(
      `The password was stored but existing sessions could not be revoked: ${sessionError.message}`,
    );
  }
}
