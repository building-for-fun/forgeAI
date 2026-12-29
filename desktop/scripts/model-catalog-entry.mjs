import { listModels, model } from "../../src/llm.ts";
import { allProviders, providerAvailable } from "../../src/providers.ts";
import { loadSettings } from "../../src/settings.ts";
import { buildCatalog } from "./model-options.mjs";

const settings=loadSettings();
const providers=Object.entries(allProviders())
  .filter(([,config])=>providerAvailable(config))
  .map(([name,config])=>({name,models:config.models||[]}));
const installed=await listModels();
process.stdout.write(JSON.stringify(buildCatalog(installed,providers,settings.buildModel??settings.model??model)));
