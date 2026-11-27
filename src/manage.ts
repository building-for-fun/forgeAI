import { runMcpCommand } from "./cli/mcp-manage";
import { runProviderCommand } from "./cli/provider-manage";
import { runSkillCommand } from "./cli/skills-install";
import { runRulesCommand } from "./permissions/rules-cli";
import { runDoctorCommand } from "./doctor";
import { runAuditCommand } from "./security/audit-view";

const [group, ...args] = process.argv.slice(2);

try {
  if (group === "skill" || group === "skills") await runSkillCommand(args);
  else if (group === "provider" || group === "providers") await runProviderCommand(args);
  else if (group === "rules") runRulesCommand(args);
  else if (group === "doctor") await runDoctorCommand(args);
  else if (group === "audit") runAuditCommand(args);
  else if (group === "mcp") await runMcpCommand(args);
  else throw new Error(`Unknown command: ${group}`);
} catch (error) {
  console.error(`[Forge] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
