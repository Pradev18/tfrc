import { describe, expect, it } from "vitest";
import { isStaffMessagingEnabled, sendStaffTextMessage } from "@/lib/whatsapp-cloud/staff-messaging";

describe("Staff messaging safety", () => {
  it("is disabled by default", () => {
    expect(isStaffMessagingEnabled()).toBe(false);
  });

  it("returns mocked Graph body without sending when disabled", async () => {
    const result = await sendStaffTextMessage({
      recipientDigits: "97450000000",
      text: "Hello from staff draft",
      fetchImpl: async () => {
        throw new Error("network should not be called");
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.mode).toBe("mocked");
  });
});
