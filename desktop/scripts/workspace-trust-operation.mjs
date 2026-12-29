// This module is intentionally independent of model/runtime startup.
export function trustOperation(trust,store,args){
  const [action,expectedRoot,expectedStore,...extra]=args;
  if(extra.length||!["status","trust","untrust"].includes(action))throw new Error("Invalid trust operation");
  if(action==="status"){
    if(expectedRoot!==undefined||expectedStore!==undefined)throw new Error("Invalid status operation");
  }else{
    if(expectedRoot!==trust.root||expectedStore!==store)throw new Error("Trust scope changed. Refresh status.");
    if(action==="trust")trust.trust();else trust.untrust();
  }
  return {root:trust.root,store,trusted:trust.isTrusted()};
}
