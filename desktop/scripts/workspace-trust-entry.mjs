import { config } from "dotenv";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { projectTrust, forgeHome } from "../../src/permissions/trust.ts";
import { trustOperation } from "./workspace-trust-operation.mjs";

config({path:join(homedir(),".forge",".env"),quiet:true});
config({quiet:true});

const trust=projectTrust();
const store=resolve(forgeHome(),"trust.json");
// Refuse mutation if the scope changed since the native-selected status check.
process.stdout.write(JSON.stringify(trustOperation(trust,store,process.argv.slice(2))));
