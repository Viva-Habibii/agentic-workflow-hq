// Orca adaptation of repro2.mjs: same header matrix, plus truncated inputs.
import { mask } from "../src/core.mjs";
let leakSeen = false;
for (const label of ["", "RSA ", "EC ", "OPENSSH "]) {
  for (const complete of [true, false]) {
    const key = "-----BEGIN "+label+"PRIVATE "+"KEY-----\nFAKEBODY123" +
      (complete ? "\n-----END "+label+"PRIVATE "+"KEY-----" : "");
    const leaks = mask(key).includes("FAKEBODY");
    console.log('header "'+label+'PRIVATE KEY" '+(complete ? "complete" : "cut off")+" leaks -> orca", leaks);
    leakSeen ||= leaks;
  }
}
if (leakSeen) process.exitCode = 1;
