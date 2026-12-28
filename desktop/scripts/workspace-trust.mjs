import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Resolve the same package-local loader as bin/forge.mjs, never a workspace binary.
try {
  const result=spawnSync(process.execPath,["--import",import.meta.resolve("tsx"),fileURLToPath(new URL("./workspace-trust-entry.mjs",import.meta.url)),...process.argv.slice(2)],{
    encoding:"utf8",timeout:10000,maxBuffer:128*1024,windowsHide:true,
    stdio:["ignore","pipe","pipe"],
  });
  if(result.status!==0||result.error)throw new Error("Trust operation failed.");
  process.stdout.write(JSON.stringify(JSON.parse(result.stdout)));
}catch{
  process.exitCode=1;
}
