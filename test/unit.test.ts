import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, namehash, stringToBytes } from "viem";
import { emailLocalToName, hostToName, nameToEmailLocal, nameToHost } from "../packages/ens/names";
import { dnsEncode, textResource } from "../packages/ens/index";
import { extractOtp } from "../apps/edge/src/mail/otp";
import { accountSetters, consentTypedData, proofKey } from "../packages/ens/accounts";
import { decodeFunctionData, recoverTypedDataAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { resolverAbi } from "../packages/ens/index";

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
  it("ignores order IDs", () => expect(extractOtp("Order HH-E81RTM confirmed", "Thanks! Order HH-E81RTM: 1 x Agentflare Hoodie (size L).")).toBeNull());
  it("ignores codes in quoted replies", () => {
    expect(extractOtp("Re: Console test", "Got it, thanks.\n\nOn 12/5/2026, 12:10 PM, a@b.c wrote:\n> your verification code is 552817")).toBeNull();
    expect(extractOtp("Re: hi", "new code 123456\n> old code 999999")?.code).toBe("123456");
  });
  it("returns null when nothing looks like a code", () => expect(extractOtp("Hello", "No digits here")).toBeNull());
});

describe("ENSIP-28", () => {
  it("type hashes match the ENSIP", () => {
    expect(keccak256(stringToBytes("Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)"))).toBe("0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d");
    expect(keccak256(stringToBytes("EIP712Domain(string name,string version,uint256 chainId)"))).toBe("0xc2f8787176b8ac6bf7215b4adcc1e069bf4ab82d9ab1df05a57a91d425935b6e");
  });
  it("agent key consent round-trips and setters use reserved keys", async () => {
    const acct = privateKeyToAccount(generatePrivateKey()), exp = 1798761600n;
    const td = consentTypedData("research.agentflare.eth", 11155111, 11155111, acct.address, exp);
    const sig = await acct.signTypedData(td);
    expect(await recoverTypedDataAddress({ ...td, signature: sig })).toBe(acct.address);
    const keys = accountSetters("research.agentflare.eth", 11155111, acct.address, exp, sig).map((d) => (decodeFunctionData({ abi: resolverAbi, data: d }).args as any[])[1]);
    expect(keys).toEqual(["accounts-chains", "accounts[11155111]", proofKey(11155111, acct.address)]);
    expect(proofKey(11155111, acct.address)).toBe(`accounts[11155111][${acct.address.toLowerCase()}]`);
  });
});
