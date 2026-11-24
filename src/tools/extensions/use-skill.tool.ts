import { z } from "zod";

import { loadSkills } from "../../extensions/registry";
import { defineTool, failure, success } from "../types";

export const useSkill = defineTool({
  name: "use_skill",
  description:
    "Load a skill's full instructions by name (see the skills list " +
    "in the system prompt) and follow them for the current task.",
  access: "read",

  schema: z.strictObject({
    name: z.string().min(1).max(50).describe("Skill name"),
  }),

  async execute({ name }) {
    const skills = loadSkills();
    const skill = skills.find((s) => s.name === name);

    if (!skill) {
      return failure(
        `Unknown skill: ${name}. Available: ${
          skills.map((s) => s.name).join(", ") || "none"
        }`
      );
    }

    return success(`Skill "${skill.name}" instructions:\n\n${skill.body}`);
  },
});
