import { describe, expect, it } from "vitest";
import { redact, redactError } from "../src/server/redact";

describe("secret redaction", () => {
  it("redacts bearer tokens", () => {
    expect(redact("Authorization: Bearer sk-abcdef1234567890")).toContain("[REDACTED]");
  });

  it("redacts api keys", () => {
    expect(redact("api_key=sk-abcdef1234567890")).toContain("[REDACTED]");
    expect(redact("ANTHROPIC_API_KEY=sk-ant-abcdef1234567890")).toContain("[REDACTED]");
  });

  it("redacts private key blocks", () => {
    const pem = "-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----";
    expect(redact(pem)).toContain("[REDACTED]");
  });

  it("redacts long hex secrets", () => {
    expect(redact("token=0123456789abcdef0123456789abcdef01234567")).toContain("[REDACTED]");
  });

  it("redactError handles non-errors", () => {
    expect(redactError("sk-abcdef1234567890 boom")).toContain("[REDACTED]");
    expect(redactError(new Error("plain message"))).toBe("plain message");
  });
});
