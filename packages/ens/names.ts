// Name mapping (spec 5.1): research.alice.eth <-> research--alice.<domain> <-> research.alice@<mailDomain>
const LABEL = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isValidLabel = (l: string) => l.length > 0 && l.length <= 63 && LABEL.test(l);

function labelsOf(name: string): string[] {
  if (!name.endsWith(".eth")) throw new Error(`not a .eth name: ${name}`);
  const labels = name.slice(0, -4).split(".");
  if (labels.length < 1 || !labels.every(isValidLabel)) throw new Error(`invalid label in ${name}`);
  return labels;
}
export function nameToHost(name: string, domain: string): string {
  const sub = labelsOf(name).join("--");
  if (sub.length > 63) throw new Error("hostname label over 63 characters");
  return `${sub}.${domain}`;
}
export function hostToName(host: string, domain: string): string | null {
  const suffix = `.${domain}`;
  if (!host.endsWith(suffix)) return null;
  const sub = host.slice(0, -suffix.length);
  if (!sub || sub.includes(".")) return null;
  const labels = sub.split("--");
  if (labels.length < 2 || !labels.every(isValidLabel)) return null;
  return `${labels.join(".")}.eth`;
}
export function nameToEmailLocal(name: string): string {
  const local = labelsOf(name).join(".");
  if (local.length > 64) throw new Error("email local part over 64 characters");
  return local;
}
export function emailLocalToName(local: string): string | null {
  const labels = local.toLowerCase().split(".");
  if (labels.length < 2 || !labels.every(isValidLabel)) return null;
  return `${labels.join(".")}.eth`;
}
