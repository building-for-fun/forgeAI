import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Resolve the same package-local loader as bin/forge.mjs, never a workspace binary.
try {
  const result=spawnSync(process.execPath,["--import",import.meta.resolve("tsx"),fileURLToPath(new URL("./model-catalog-entry.mjs",import.meta.url))],{
    encoding:"utf8",timeout:12000,maxBuffer:128*1024,windowsHide:true,
    stdio:["ignore","pipe","pipe"],
  });
  if(result.status!==0||result.error)throw new Error("Model discovery failed.");
  process.stdout.write(JSON.stringify(JSON.parse(result.stdout)));
}catch{
  process.exitCode=1;
}
