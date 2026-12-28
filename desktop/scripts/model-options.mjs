// Match the native request validator and never expose credentials or base URLs.
export const validModelRef=ref=>typeof ref==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(ref);
export function buildCatalog(installed,providers,defaultModel){
  const choices=[],seen=new Set();
  const add=(ref,label,provider)=>{
    if(!validModelRef(ref)||seen.has(ref)||choices.length>=200)return;
    seen.add(ref);choices.push({ref,label,provider});
  };
  for(const name of Array.isArray(installed)?installed:[]){
    if(validModelRef(name))add("ollama/"+name,name,"ollama");
  }
  for(const provider of providers){
    if(!validModelRef(provider.name)||provider.name.includes("/")||provider.name==="ollama")continue;
    for(const name of Array.isArray(provider.models)?provider.models:[]){
      if(validModelRef(name))add(provider.name+"/"+name,name,provider.name);
    }
  }
  return {defaultModel:validModelRef(defaultModel)?defaultModel:"",localStatus:installed===null?"unreachable":installed.length?"ready":"empty",choices};
}
