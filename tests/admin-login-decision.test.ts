import { describe, expect, it } from "vitest";
import {
  adminLoginErrorMessage,
  decideAdminLogin,
} from "@/lib/admin-login-decision";

describe("admin login lockout", () => {
  it("accepts the correct password even while earlier failures are locked", () => {
    expect(
      decideAdminLogin({ blocked: true, credentialsValid: true })
    ).toBe("accept");
  });

  it("does not report a lockout as an invalid password", () => {
    expect(
      decideAdminLogin({ blocked: true, credentialsValid: false })
    ).toBe("locked");
    expect(adminLoginErrorMessage("locked", 90)).toContain(
      "Too many failed sign-in attempts"
    );
    expect(adminLoginErrorMessage("locked", 90)).not.toBe(
      "Invalid email or password"
    );
  });

  it("still rejects a wrong password before the lockout starts", () => {
    expect(
      decideAdminLogin({ blocked: false, credentialsValid: false })
    ).toBe("invalid");
    expect(adminLoginErrorMessage("invalid")).toBe("Invalid email or password");
  });
});
