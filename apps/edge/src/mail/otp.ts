// OTP extraction (spec 5.6): 4-8 digit codes or 6-8 char alphanumerics near code words.
const HINT = /(code|otp|verification|verify|passcode|one[- ]time|pin|confirm)/i;
export function extractOtp(subject: string, text: string): { code: string; confidence: number } | null {
  const hay = `${subject}\n${text}`.slice(0, 20000);
  const cands: { code: string; confidence: number }[] = [];
  const re = /\b([0-9]{4,8}|(?=[A-Z0-9]*[0-9])(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8})\b/g;
  for (const m of hay.matchAll(re)) {
    const code = m[1]; const i = m.index ?? 0;
    if (/[-\/#]/.test(hay[i - 1] ?? "") || /[-\/]/.test(hay[i + code.length] ?? "")) continue; // part of an ID like HH-E81RTM
    const near = hay.slice(Math.max(0, i - 80), i + code.length + 40);
    if (/^(19|20)\d{2}$/.test(code) && !HINT.test(near)) continue; // years
    let c = HINT.test(near) ? 0.9 : 0.4;
    if (/^\d{6}$/.test(code)) c += 0.05;
    if (i < subject.length + 1) c += 0.03;
    cands.push({ code, confidence: Math.min(0.99, c) });
  }
  cands.sort((a, b) => b.confidence - a.confidence);
  return cands[0] ?? null;
}
