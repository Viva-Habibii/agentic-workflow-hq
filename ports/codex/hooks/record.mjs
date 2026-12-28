import { defaultRoot, ingest } from "../src/store.mjs";

try{
  const input=[];let limit=0;
  for await(const bytes of process.stdin){limit+=bytes.length;if(limit>1_048_576)throw Error("oversize");input.push(bytes);}
  await ingest(defaultRoot(),JSON.parse(Buffer.concat(input).toString("utf8")));
}catch{
  // Never log hook data or block a Codex turn merely because HQ could not observe it.
}
process.stdout.write("{}\n");
