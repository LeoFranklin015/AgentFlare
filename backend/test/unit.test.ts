import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, namehash, stringToBytes } from "viem";
import { emailLocalToName, hostToName, nameToEmailLocal, nameToHost } from "../src/ens/names";
import { dnsEncode, textResource } from "../src/ens/index";
import { extractOtp } from "../src/mail/otp";
import { accountSetters, consentTypedData, proofKey } from "../src/ens/accounts";
import { decodeFunctionData, recoverTypedDataAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { resolverAbi } from "../src/ens/index";
import { IDENTITY_REGISTRY, interopAddress, registerCall, registrationFile, registrationKey } from "../src/ens/erc8004";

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
  const { appGrant, keyGas, newAppKey, openAppKey, parsePermission, parsePolicy, sealedKeyOf, serializePermission, withSealedKey, USDC } = await import("../src/app-keys");
  const { SPEND_PERMISSIONS_MANAGER_ABI } = await import("../../node_modules/@jaw.id/core/dist/rpc/permissions.js");
  const env = { AGENT_KEY_ENC_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))) } as any;
  const owner = "0x1111111111111111111111111111111111111111", spender = privateKeyToAccount(generatePrivateKey()).address;
  const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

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

  it("reads ETH and USDC caps with a default call for each", () => {
    const p = parsePolicy({ eth: "0.001", usdc: "5" });
    expect(p.caps).toEqual({ ETH: 10n ** 15n, USDC: 5_000_000n });
    expect(p.calls.map((c) => [c.target, c.selector])).toEqual([["0x3232323232323232323232323232323232323232", "0xe0e0e0e0"], [USDC, "0xa9059cbb"]]);
    expect(parsePolicy({ eth: "0.001", usdc: "" }).calls).toHaveLength(1);
  });

  it("takes custom calls and refuses bad input", () => {
    const p = parsePolicy({ usdc: "1", calls: [{ token: "USDC" }, { target: owner, signature: "deposit(uint256, address)" }] });
    expect(p.calls[1]).toMatchObject({ target: owner, selector: "0x6e553f65" });
    expect(() => parsePolicy({})).toThrow();
    expect(() => parsePolicy({ eth: "2" })).toThrow();
    expect(() => parsePolicy({ usdc: "abc" })).toThrow();
    expect(() => parsePolicy({ eth: "0.1", calls: [] })).toThrow();
    expect(() => parsePolicy({ eth: "0.1", calls: [{ target: "nope", signature: "f()" }] })).toThrow();
    expect(() => parsePolicy({ eth: "0.1", calls: [{ target: owner, signature: "not a sig" }] })).toThrow();
  });

  it("sizes the key's gas from the gas price within bounds", () => {
    expect(keyGas(0n)).toBe(10n ** 14n);
    expect(keyGas(10n ** 12n)).toBe(5n * 10n ** 15n);
    expect(keyGas(10n ** 8n)).toBe(10n ** 8n * 200_000n * 25n);
  });

  it("grants daily caps to the app key and tops up its gas", () => {
    const { permission, calls } = appGrant(owner, spender, parsePolicy({ eth: "0.001", usdc: "5" }), 10n ** 14n);
    expect(calls).toHaveLength(2);
    const d = decodeFunctionData({ abi: SPEND_PERMISSIONS_MANAGER_ABI, data: calls[0].data }) as any;
    expect(d.functionName).toBe("approve");
    expect(d.args[0]).toMatchObject({ account: owner, spender });
    expect(d.args[0].spends).toEqual([{ token: NATIVE, allowance: 10n ** 15n, unit: 2, multiplier: 1 }, { token: USDC, allowance: 5_000_000n, unit: 2, multiplier: 1 }]);
    expect(d.args[0].end - d.args[0].start).toBe(30 * 86400);
    expect(calls[1]).toEqual({ to: spender, data: "0x", value: "0x5af3107a4000" });
    expect(parsePermission(serializePermission(permission))).toEqual(permission);
    expect(appGrant(owner, spender, parsePolicy({ eth: "1" }), 0n).calls).toHaveLength(1);
  });
});

describe("ERC-8004", () => {
  it("encodes the registry as an ERC-7930 address in the ENSIP-25 key", () => {
    expect(interopAddress(1, "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432")).toBe("0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432");
    expect(registrationKey("7")).toBe(`agent-registration[0x0001000003aa36a714${IDENTITY_REGISTRY.slice(2).toLowerCase()}][7]`);
  });
  it("registers the agent's well-known registration file", () => {
    const { to, data } = registerCall("shop--agentflare-eth.leofranklin.me");
    expect(to).toBe(IDENTITY_REGISTRY);
    const d = decodeFunctionData({ abi: [{ type: "function", name: "register", inputs: [{ type: "string", name: "agentURI" }], outputs: [{ type: "uint256" }], stateMutability: "nonpayable" }], data });
    expect(d.args[0]).toBe("https://shop--agentflare-eth.leofranklin.me/.well-known/agent-registration.json");
  });
  it("lists the registry entry in the registration file once registered", () => {
    const base = { name: "shop.agentflare.eth", image: "https://x/icon.png", mcp: "https://x/mcp", email: "shop@x", live: true };
    expect(registrationFile({ ...base, agentId: null }).registrations).toEqual([]);
    expect(registrationFile({ ...base, agentId: "12" }).registrations).toEqual([{ agentId: 12, agentRegistry: `eip155:11155111:${IDENTITY_REGISTRY}` }]);
  });
});
