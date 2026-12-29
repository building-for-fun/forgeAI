export function newTurn() {
  return {route:"",trace:null,calls:0,model:"",elapsed:null,startedAt:null,endedAt:null,modelProgress:null,progressAt:null,modelRunning:false,usage:null,tools:[],offeredTools:null,sources:[],verification:null,status:"",answer:"",received:false,error:false,approval:null};
}
const n = value => Number.isFinite(value) && value >= 0 ? value : null;
export function applyEvent(turn, event, now=()=>performance.now()) {
  if (!event || typeof event.type !== "string") return;
  switch(event.type) {
    case "message.reset":
      if (!turn.received) turn.answer="";
      break;
    case "message.delta":
      if (typeof event.text === "string" && !turn.received) turn.answer += event.text;
      break;
    case "model.progress":
      turn.model=event.model||turn.model;
      turn.modelProgress=event;turn.progressAt=now();turn.modelRunning=true;
      turn.status=event.phase==="waiting"?"Waiting for the first model chunk…":event.phase==="idle"?"Model stream idle…":"Generating response…";
      break;
    case "model.finished":
      turn.calls++;
      turn.modelProgress=event.metrics||null;turn.progressAt=now();turn.modelRunning=false;
      turn.model=event.model||turn.model;
      turn.status="Processing response…";
      break;
    case "context.selected": {
      turn.trace=event.trace||null;
      turn.route=event.trace?.route||turn.route;
      if(Array.isArray(event.trace?.offeredTools))turn.offeredTools=[...new Set([...(turn.offeredTools||[]),...event.trace.offeredTools.filter(t=>typeof t==="string")])];
      const selected = event.trace?.toolResults;
      if (Array.isArray(selected)) {
        const sources = new Map();
        for (const item of selected) {
          const e=item.evidence;
          if (!e?.sourcePath) continue;
          sources.set(e.sourcePath,{path:e.sourcePath,representation:e.representation,
            ranges:Array.isArray(e.relevance?.selected)?e.relevance.selected:[],truncated:!!e.truncated});
        }
        turn.sources=[...sources.values()];
      }
      break;
    }
    case "approval.request":
      if(!turn.received && typeof event.requestId==="string" && typeof event.preview==="string" && ["create_file","edit_file","multi_edit_file"].includes(event.tool)){
        turn.approval={id:event.requestId,tool:event.tool,preview:event.preview,submitting:false};
        turn.status="Waiting for your approval…";
      }
      break;
    case "approval.resolved":
      if(turn.approval?.id===event.requestId){turn.approval=null;turn.status=event.approved?"Applying approved change…":"Change rejected or approval expired.";}
      break;
    case "tool.started":
      turn.tools.push({name:event.name,status:"running"});
      turn.status="Running "+String(event.name)+"…";
      break;
    case "tool.completed": {
      const row=turn.tools.findLast(t=>t.name===event.name&&t.status==="running");
      if(row) row.status=event.status;
      else turn.tools.push({name:event.name,status:event.status});
      break;
    }
    case "citations.verified": turn.verification={kind:"citations",value:event.verification};break;
    case "response.verified": turn.verification={kind:"checklist",value:event.verification};break;
    case "notice": turn.status=String(event.text||"");break;
    case "result":
      turn.approval=null;turn.modelRunning=false;turn.received=true;turn.error=event.is_error===true;
      turn.answer=String(event.result??"");
      turn.usage=event.usage||null;turn.elapsed=n(event.duration_ms);
      if (Array.isArray(event.model_metrics)) turn.calls=event.model_metrics.length;
      if (event.citation_verification) turn.verification={kind:"citations",value:event.citation_verification};
      else if(event.verification)turn.verification={kind:"checklist",value:event.verification};
      if(Array.isArray(event.tools))turn.tools=event.tools.map(t=>({name:t.name,status:t.status}));
      turn.status=turn.error?"Forge returned an error.": "Finishing…";
      break;
    case "desktop.error": turn.answer=String(event.text||"Runtime error.");turn.error=true;break;
    case "desktop.exit":
      turn.approval=null;turn.modelRunning=false;
      if(event.cancelled) {
        turn.status="Stopped. Interrupted turns may not be saved.";
        if(!turn.answer)turn.answer="Response stopped.";
      } else if(!turn.received || event.code!==0 || turn.error) {
        turn.error=true;turn.status="Runtime stopped with an error.";
        if(!turn.answer)turn.answer="Forge exited before returning a result. Check the provider configuration and CLI installation.";
      } else turn.status="Response complete";
      break;
  }
}
