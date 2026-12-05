// Inserts the step-0 agent into D1 with its key AES-GCM-encrypted under AGENT_KEY_ENC_KEY.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { privateKeyToAccount } from "viem/accounts";
import { nameToEmailLocal, nameToHost } from "../packages/ens/names";
const st = JSON.parse(fs.readFileSync(".secrets/step0.json", "utf8"));
const { AGENT_KEY_ENC_KEY } = JSON.parse(fs.readFileSync(".secrets/edge.json", "utf8"));
const name = `${process.env.AGENT_LABEL ?? "research"}.${process.env.PARENT_LABEL ?? "agentflare"}.eth`;
const key = await crypto.subtle.importKey("raw", Buffer.from(AGENT_KEY_ENC_KEY, "base64"), "AES-GCM", false, ["encrypt"]);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(st.agentKey)));
const enc = Buffer.concat([iv, ct]).toString("base64");
const owner = privateKeyToAccount(((k) => (k.startsWith("0x") ? k : `0x${k}`))(process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim()) as `0x${string}`).address;
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sql = `INSERT OR REPLACE INTO agents (name, hostname, email_local, agent_key_address, agent_key_enc, owner_address, resolver_address, created_at) VALUES (${[name, nameToHost(name, "leofranklin.me"), nameToEmailLocal(name), privateKeyToAccount(st.agentKey).address, enc, owner, st.agentResolver].map(q).join(",")}, ${Math.floor(Date.now() / 1000)});`;
execFileSync("npx", ["wrangler", "d1", "execute", "limen", "--remote", "--command", sql], { cwd: "apps/edge", stdio: ["ignore", "ignore", "inherit"] });
console.log("seeded", name);
