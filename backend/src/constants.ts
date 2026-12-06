import { session } from "./services/session";

export const CHAIN = 11155111;
export const DAY = 86400;
/** Agentflare's own parent name: every signed-in account sees its agents and activity, read-only for agents it does not own. */
export const SHARED_ZONE = "agentflare.eth";
export const SESSION_TTL = 12 * 3600;
export const CONSENT_TTL = 90 * DAY;
/** Gas sent to a new JAW account for the one transaction that grants its session permission. */
export const JAW_GRANT_GAS = 10n ** 14n;
export const JAW_FACTORY = "0x5803c076563C85799989d42Fc00292A8aE52fa9E";
