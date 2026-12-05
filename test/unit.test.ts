import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, namehash, stringToBytes } from "viem";
import { emailLocalToName, hostToName, nameToEmailLocal, nameToHost } from "../packages/ens/names";
import { dnsEncode, textResource } from "../packages/ens/index";
import { extractOtp } from "../apps/edge/src/mail/otp";

describe("name mapping", () => {
  it("round-trips host and email", () => {
    for (const n of ["research.alice.eth", "a-b.c1.eth", "x.y.z.eth"]) {
      expect(hostToName(nameToHost(n, "leofranklin.me"), "leofranklin.me")).toBe(n);
      expect(emailLocalToName(nameToEmailLocal(n))).toBe(n);
    }
    expect(nameToHost("research.agentflare.eth", "leofranklin.me")).toBe("research--agentflare.leofranklin.me");
  });
  it("rejects bad labels and non-agent hosts", () => {
    expect(() => nameToHost("a--b.alice.eth", "d.me")).toThrow();
    expect(() => nameToHost("Bad.alice.eth", "d.me")).toThrow();
    expect(() => nameToHost(`${"a".repeat(40)}.${"b".repeat(30)}.eth`, "d.me")).toThrow();
    expect(hostToName("www.leofranklin.me", "leofranklin.me")).toBeNull();
    expect(hostToName("leofranklin.me", "leofranklin.me")).toBeNull();
    expect(hostToName("a.b.leofranklin.me", "leofranklin.me")).toBeNull();
    expect(emailLocalToName("shop")).toBeNull();
  });
});

describe("ens helpers", () => {
  it("dns-encodes names", () => expect(dnsEncode("ab.eth")).toBe("0x0261620365746800"));
  it("text resource = keccak(namehash, keccak(key))", () => {
    const want = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [namehash("research.agentflare.eth"), keccak256(stringToBytes("agent-status"))])));
    expect(textResource("research.agentflare.eth", "agent-status")).toBe(want);
  });
});

describe("otp extraction", () => {
  it("finds codes near hint words", () => {
    expect(extractOtp("Your verification code", "Your verification code is 604940. It expires in 10 minutes.")?.code).toBe("604940");
    expect(extractOtp("Welcome", "Use passcode AB12CD to continue")?.code).toBe("AB12CD");
  });
  it("prefers hinted codes over years and order numbers", () => {
    expect(extractOtp("Receipt 2026", "Order 1234 shipped. Your one-time code: 778899")?.code).toBe("778899");
  });
  it("ignores order IDs", () => expect(extractOtp("Order HH-E81RTM confirmed", "Thanks! Order HH-E81RTM: 1 x Limen Hoodie (size L).")).toBeNull());
  it("ignores codes in quoted replies", () => {
    expect(extractOtp("Re: Console test", "Got it, thanks.\n\nOn 12/5/2026, 12:10 PM, a@b.c wrote:\n> your verification code is 552817")).toBeNull();
    expect(extractOtp("Re: hi", "new code 123456\n> old code 999999")?.code).toBe("123456");
  });
  it("returns null when nothing looks like a code", () => expect(extractOtp("Hello", "No digits here")).toBeNull());
});
