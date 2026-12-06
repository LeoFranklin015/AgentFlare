import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, namehash, stringToBytes } from "viem";
import { emailLocalToName, hostToName, nameToEmailLocal, nameToHost } from "../src/ens/names";
import { dnsEncode, textResource } from "../src/ens/index";
import { extractOtp } from "../src/mail/otp";
import { accountSetters, consentTypedData, proofKey } from "../src/ens/accounts";
import { decodeFunctionData, recoverTypedDataAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { resolverAbi } from "../src/ens/index";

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
  it("text resource = keccak(key), resolver-wide", () => {
    expect(textResource("agent-status")).toBe(BigInt(keccak256(stringToBytes("agent-status"))));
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

describe("app session keys", async () => {
  const { appGrant, newAppKey, openAppKey, parsePermission, parseSpend, sealedKeyOf, serializePermission, withSealedKey } = await import("../src/app-keys");
  const { SPEND_PERMISSIONS_MANAGER_ABI } = await import("../../node_modules/@jaw.id/core/dist/rpc/permissions.js");
  const env = { AGENT_KEY_ENC_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))) } as any;
  const owner = "0x1111111111111111111111111111111111111111", spender = privateKeyToAccount(generatePrivateKey()).address;

  it("opens a sealed key only for its own connection", async () => {
    const k = await newAppKey(env, "chatgpt.research.agentflare.eth");
    const pk = await openAppKey(env, k.sealed, "chatgpt.research.agentflare.eth");
    expect(pk && privateKeyToAccount(pk).address).toBe(k.address);
    expect(await openAppKey(env, k.sealed, "claude.research.agentflare.eth")).toBeNull();
    expect(await openAppKey({ AGENT_KEY_ENC_KEY: btoa("x".repeat(32)) } as any, k.sealed, "chatgpt.research.agentflare.eth")).toBeNull();
  });

  it("carries the sealed key in tokens", () => {
    expect(sealedKeyOf(withSealedKey("abc", "sealed-key"))).toBe("sealed-key");
    expect(sealedKeyOf(withSealedKey("abc", null))).toBeNull();
  });

  it("validates the spend choice", () => {
    expect(parseSpend({ allowance_eth: "0.001", gas_eth: "0.0002" })).toEqual({ allowance: 10n ** 15n, gas: 2n * 10n ** 14n });
    expect(() => parseSpend({ allowance_eth: "0" })).toThrow();
    expect(() => parseSpend({ allowance_eth: "2" })).toThrow();
    expect(() => parseSpend({ allowance_eth: "abc" })).toThrow();
    expect(() => parseSpend({ allowance_eth: "0.001", gas_eth: "1" })).toThrow();
  });

  it("grants a daily native cap to the app key and tops up its gas", () => {
    const { permission, calls } = appGrant(owner, spender, 10n ** 15n, 10n ** 14n);
    expect(calls).toHaveLength(2);
    const d = decodeFunctionData({ abi: SPEND_PERMISSIONS_MANAGER_ABI, data: calls[0].data }) as any;
    expect(d.functionName).toBe("approve");
    expect(d.args[0].account).toBe(owner);
    expect(d.args[0].spender).toBe(spender);
    expect(d.args[0].spends[0]).toMatchObject({ allowance: 10n ** 15n, unit: 2, multiplier: 1 });
    expect(d.args[0].end - d.args[0].start).toBe(30 * 86400);
    expect(calls[1]).toEqual({ to: spender, data: "0x", value: "0x5af3107a4000" });
    expect(parsePermission(serializePermission(permission))).toEqual(permission);
    expect(appGrant(owner, spender, 1n, 0n).calls).toHaveLength(1);
  });
});
