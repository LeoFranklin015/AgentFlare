// Extracts address + ABI from the contracts-v2 Sepolia deployment files into a small JSON the
// Worker can bundle (the source files carry bytecode and are too large to parse per request).
import fs from "node:fs";
import path from "node:path";
const DEP = process.env.ENSV2_DEPLOYMENTS ?? path.join(process.env.HOME!, "repos/contracts-v2/contracts/deployments/sepolia");
const NAMES = ["VerifiableFactory", "ETHRegistrar", "ETHRegistry", "MockUSDC", "UserRegistryImpl", "PermissionedResolverImpl", "UniversalResolverV2", "UpgradableUniversalResolverProxy"];
const out: Record<string, { address: string; abi: unknown[] }> = {};
for (const n of NAMES) {
  const j = JSON.parse(fs.readFileSync(path.join(DEP, `${n}.json`), "utf8"));
  out[n] = { address: j.address, abi: j.abi.filter((x: any) => x.type === "function" || x.type === "error") };
}
const src = process.env.ENSV2_COMMIT ?? "unknown";
fs.writeFileSync("backend/src/ens/gen/deployments.sepolia.json", JSON.stringify({ source: `ensdomains/contracts-v2@${src}/contracts/deployments/sepolia`, contracts: out }));
console.log("wrote", Object.keys(out).join(", "));
