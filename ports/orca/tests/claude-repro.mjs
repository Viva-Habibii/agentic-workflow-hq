// Orca-only adaptation of the Claude review's repro.mjs masked-input matrix.
import { mask } from "../src/core.mjs";
const BEGIN = "-----BEGIN " + "PRIVATE KEY-----", END = "-----END " + "PRIVATE KEY-----";
const S = {
  pem: BEGIN+"\nMIIFAKEFAKEBODY\n"+END, pemCut: BEGIN+"\nMIIFAKEFAKEBODY",
  bearer:"Bearer FAKEbearer123456789", json:'{"password": "FAKEjsonpw99"}',
  pat:"github_pat_FAKEFAKEFAKEFAKEFAKE1234", akia:"AKIAFAKEFAKEFAKE1234"
};
const probe = {pem:"FAKEFAKEBODY", pemCut:"FAKEFAKEBODY", bearer:"FAKEbearer",
  json:"FAKEjsonpw", pat:"FAKEFAKEFAKE", akia:"AKIAFAKE"};
const leaks = Object.keys(S).filter(name => mask(S[name]).includes(probe[name]));
console.log("mask", "orca".padEnd(12), "leaks:", leaks.join(",") || "-");
if (leaks.length) process.exitCode = 1;
