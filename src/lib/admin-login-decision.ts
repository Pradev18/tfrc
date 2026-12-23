export type AdminLoginDecision = "accept" | "invalid" | "locked";

/**
 * A correct password must still be accepted during a lockout. Earlier failed
 * attempts should not make the real administrator password look wrong.
 */
export function decideAdminLogin(input: {
  blocked: boolean;
  credentialsValid: boolean;
}): AdminLoginDecision {
  if (input.credentialsValid) return "accept";
  if (input.blocked) return "locked";
  return "invalid";
}

export function adminLoginErrorMessage(
  decision: Exclude<AdminLoginDecision, "accept">,
  retryAfterSeconds = 15 * 60
): string {
  if (decision === "locked") {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return `Too many failed sign-in attempts. Wait ${minutes} minute${
      minutes === 1 ? "" : "s"
    }, then try again with the correct password.`;
  }
  return "Invalid email or password";
}
