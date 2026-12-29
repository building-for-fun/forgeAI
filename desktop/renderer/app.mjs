import {newTurn,applyEvent} from "./state.mjs";
import {renderMarkdown,copyButton} from "./markdown.mjs";
const $=id=>document.getElementById(id);
const api=window.__TAURI__;
let workspace=null, chats=[], activeId=null, runningId=null, counter=0;
let renderQueued=false, eventsReady=false, discovering=false, choosing=false;
let trustInfo=null, checkingTrust=false, confirmTrust=null, trustError=false;
const createChat=()=>{
  const chat={id:"chat-"+Date.now()+"-"+(++counter),title:"New conversation",profile:$("profile").value,permission:"read-only",messages:[],turn:newTurn()};
  chats.unshift(chat);activeId=chat.id;return chat;
};
const active=()=>chats.find(c=>c.id===activeId);
const busy=()=>runningId!==null;
const text=(id,value)=>{$(id).textContent=value??"—"};
const num=value=>typeof value==="number"&&Number.isFinite(value)?value.toLocaleString():"—";
const node=(tag,className,content)=>{const e=document.createElement(tag);if(className)e.className=className;if(content!==undefined)e.textContent=String(content);return e};
const setNote=(message)=>{active().turn.status=message;scheduleRender()};
const shortcuts=[
  ["Explore this folder","Summarize the notes in this directory","Understand what is in your workspace."],
  ["Ask about a project","What is this project about? Read the README first and answer concisely.","Find and explain relevant documentation."],
  ["Find a reference","Search this repository for an identifier and explain what you find.","Locate files and exact matches."],
  ["Review the roadmap","What are the next priorities in this project?","Turn documentation into next steps."],
];
function renderWelcome(){
  const chat=active(), standalone=!workspace&&chat.profile==="general";
  const section=node("div","welcome");
  section.append(node("div","hero-mark","F"),node("h1","","What are we working on?"),
    node("p","",workspace?"Ask a question about your files. Forge can inspect your workspace, find relevant evidence and explain what it finds.":standalone?"Ask a general question, draft something, or explore an idea. Open a folder whenever you want Forge to work with local files.":"Choose a workspace to enable Coding mode."));
  const standaloneShortcuts=[
    ["Explain a concept","Explain a concept in simple terms with a practical example.","Understand a topic or idea."],
    ["Draft something","Help me draft a clear, thoughtful message.","Write and refine content."],
    ["Plan an idea","Help me turn an idea into a practical plan.","Organize thoughts into next steps."]
  ];
  const cards=node("div","suggestions");
  for(const [label,prompt,description] of (workspace?shortcuts:standalone?standaloneShortcuts:[])){
    const button=node("button","suggestion");button.type="button";
    button.append(node("strong","",label),node("small","",description));
    button.disabled=busy();button.addEventListener("click",()=>{$("prompt").value=prompt;$("prompt").focus()});
    cards.append(button);
  }
  if(workspace||standalone)section.append(cards);
  return section;
}
const messageNodes=new WeakMap();
let displayedChat=null;
function renderMessages(){
  const chat=active(), area=$("conversation");
  const nearBottom=area.scrollHeight-area.clientHeight-area.scrollTop<100;
  const switched=displayedChat!==chat;
  if(!chat.messages.length){area.replaceChildren(renderWelcome())}
  else{
    if(switched||area.querySelector(".welcome"))area.replaceChildren();
    for(const message of chat.messages){
      let view=messageNodes.get(message);
      if(!view){
        const article=node("article","message "+message.role);
        const modeLabel=message.profile==="code"?"Coding":message.profile==="general"?"General":null;
        const header=node("div","message-header"),label=node("div","message-label",message.role==="user"?"You":modeLabel?"Forge · "+modeLabel:"Forge");
        const actions=node("div","message-actions"),body=node("div","message-body");
        header.append(label,actions);article.append(header,body);
        view={article,body,actions,source:null,rich:null};messageNodes.set(message,view);
      }
      const source=message.turn?(message.turn.answer||"Working…"):message.text;
      const rich=message.role==="assistant"&&!!message.turn?.answer&&!message.turn.error;
      view.article.classList.toggle("error",!!message.turn?.error);
      if(view.source!==source||view.rich!==rich){
        view.body.classList.toggle("markdown",rich);
        if(rich)view.body.replaceChildren(renderMarkdown(document,source));
        else view.body.textContent=source;
        view.actions.replaceChildren();
        if(message.role==="assistant"&&message.turn?.answer)view.actions.append(copyButton(document,source));
        view.source=source;view.rich=rich;
      }
      if(view.article.parentNode!==area)area.append(view.article);
    }
  }
  displayedChat=chat;
  area.setAttribute("aria-busy",String(runningId===activeId));
  if(nearBottom||switched)area.scrollTop=area.scrollHeight;
}
function renderSidebar(){
  const list=$("chat-list");list.replaceChildren();
  for(const chat of chats){
    const b=node("button","chat-item"+(chat.id===activeId?" active":""),chat.title);
    b.type="button";b.title=chat.title;b.disabled=busy()&&chat.id!==activeId;
    b.addEventListener("click",()=>{if(busy())return;activeId=chat.id;$("profile").value=chat.profile;render()});
    list.append(b);
  }
  text("folder-name",workspace?workspace.split(/[\\/]/).filter(Boolean).at(-1)||workspace:"Open a folder");
  text("folder-path",workspace||"Choose files to work with");
  $("choose-folder").title=workspace||"Choose workspace";
  text("workspace-mode-status",workspace?"Local workspace":"Standalone chat");
  text("chat-title",active().title);text("chat-subtitle",workspace||"No workspace selected");
}
function renderInspector(){
  const t=active().turn, stats=t.trace?.stats;
  text("route",t.route||"—");text("calls",t.calls||"—");
  const permission=t.trace?.permissionContext;
  text("runtime-permission",({"chat-only":"Chat only","read-only":"Read-only",edit:"Edit · ask",auto:"Auto · file edits"})[permission?.current]||"—");
  renderTiming();text("active-model",t.model||"—");
  const used=stats?.estimatedContextChars,limit=stats?.contextBudgetChars;
  text("context-used",typeof used==="number"?num(used)+" chars":"—");
  text("context-limit",typeof limit==="number"?num(limit)+" budget":"—");
  $("context-bar").style.width=typeof used==="number"&&limit>0?Math.min(100,used/limit*100)+"%":"0%";
  text("prompt-tokens",num(t.usage?.promptTokens));text("completion-tokens",num(t.usage?.completionTokens));
  const sources=$("sources");sources.replaceChildren();text("source-count",t.sources.length);
  if(!t.sources.length)sources.append(node("p","empty-detail","No selected source excerpts for this turn."));
  for(const source of t.sources){
    const row=node("div","detail",source.path);
    const ranges=source.ranges.map(r=>"L"+r.startLine+"–"+r.endLine).join(", ");
    row.append(node("small","", [source.representation,ranges,source.truncated?"Partial evidence":""].filter(Boolean).join(" · ")));
    sources.append(row);
  }
  text("offered-count",t.offeredTools===null?"Offered tools: —":"Offered tools: "+t.offeredTools.length);
  text("offered-list",t.offeredTools?.length?t.offeredTools.join(", "):t.offeredTools===null?"No model request recorded.":"No tools were offered.");
  const tools=$("tools");tools.replaceChildren();text("tool-count",t.tools.length);
  if(!t.tools.length)tools.append(node("p","empty-detail","No tools called yet."));
  for(const tool of t.tools){
    const row=node("div","detail",tool.name);
    row.append(node("small",tool.status==="success"?"success":tool.status==="running"?"":"failure",tool.status));
    tools.append(row);
  }
  const v=$("verification");v.replaceChildren();
  if(t.verification){
    const {kind,value}=t.verification;
    v.append(node("div","detail",value?.status||"Report"));
    if(kind==="citations")v.append(node("p","empty-detail",num(value?.validCitations)+" valid · "+num(value?.invalidCitations)+" invalid references. Reference checks do not prove factual correctness."));
    else v.append(node("p","empty-detail","Checklist reference coverage; not semantic proof."));
  }else v.append(node("p","empty-detail","No citation or checklist report yet."));
  $("inspector-dot").classList.toggle("active",busy());
}
function renderTiming(){
  const t=active().turn;
  const ms=t.startedAt==null?t.elapsed:(t.endedAt??performance.now())-t.startedAt;
  const seconds=v=>typeof v==="number"&&Number.isFinite(v)?(Math.max(0,v)/1000).toFixed(1)+"s":"—";
  text("elapsed",seconds(ms));
  const p=t.modelProgress;
  const callMs=p?.elapsedMs==null?null:p.elapsedMs+(busy()&&t.modelRunning?Math.max(0,performance.now()-t.progressAt):0);
  text("model-time",seconds(callMs));
  text("first-chunk",p?.firstChunkMs==null?(t.modelRunning?"Waiting…":"—"):seconds(p.firstChunkMs));
}
async function refreshModels(){
  if(!api||!workspace||discovering||busy()||choosing||checkingTrust||confirmTrust!==null)return;
  discovering=true;renderControls();text("model-status","Discovering installed models…");
  const select=$("model"),previous=select.value;
  try{
    const catalog=await api.core.invoke("list_models");
    const base=node("option","",catalog.defaultModel?"Default · "+catalog.defaultModel:"Configured default");base.value="";
    select.replaceChildren(base);
    const groups=new Map();
    for(const choice of catalog.choices||[]){
      if(!groups.has(choice.provider)){
        const group=node("optgroup");group.label=choice.provider==="ollama"?"Installed models":choice.provider+" (configured)";
        groups.set(choice.provider,group);select.append(group);
      }
      const option=node("option","",choice.label);option.value=choice.ref;groups.get(choice.provider).append(option);
    }
    select.value=[...select.options].some(o=>o.value===previous)?previous:"";
    const status=catalog.localStatus==="unreachable"?"Model server not reachable; check Ollama or provider configuration.":catalog.localStatus==="empty"?"No local models installed.":"Installed models loaded.";
    text("model-status",status+" Refresh after installing a model. Default uses existing Forge settings.");
  }catch{
    text("model-status","Could not load model list. Configured default remains available; try Refresh.");
  }finally{discovering=false;renderControls()}
}
function renderTrust(){
  const locked=busy()||choosing||discovering||checkingTrust||!api;
  $("workspace-trust").hidden=!workspace;
  text("trust-status",checkingTrust?"Checking trust…":trustInfo?(trustInfo.trusted?"Trusted workspace":"Untrusted workspace"):trustError?"Trust status unavailable":"Checking trust…");
  $("trust-indicator").classList.toggle("trusted",trustInfo?.trusted===true);
  $("trust-indicator").classList.toggle("untrusted",trustInfo?.trusted===false);
  text("trust-root",trustInfo?.root||"");$("trust-root").title=trustInfo?.root||"";
  $("trust-action").hidden=!trustInfo||confirmTrust!==null;
  text("trust-action",trustInfo?.trusted?"Revoke trust":"Trust workspace");
  $("trust-action").disabled=locked;
  $("trust-refresh").hidden=!trustError;$("trust-refresh").disabled=locked;
  $("trust-confirm").hidden=confirmTrust===null;
  $("trust-apply").disabled=$("trust-cancel").disabled=locked;
  if(confirmTrust!==null){
    text("trust-explanation",confirmTrust?
      "Trust this project root? "+trustInfo.root+" — enables project instructions, trusted hooks/settings and automatic edits when Auto is selected. Only trust code you know.":
      "Revoke trust for "+trustInfo.root+"? Saved CLI permission grants for this project will also be cleared.");
    text("trust-apply",confirmTrust?"Trust project":"Revoke trust");
  }
}
async function updateTrust(change=null){
  if(!api||!workspace||busy()||discovering||choosing||checkingTrust)return;
  checkingTrust=true;confirmTrust=null;trustError=false;renderControls();
  try{
    const result=await api.core.invoke(change===null?"workspace_trust":"set_workspace_trust",change===null?{}:{value:change});
    if(typeof result.root!=="string"||typeof result.trusted!=="boolean")throw Error("Invalid trust status.");
    trustInfo=result;
  }catch(error){trustInfo=null;trustError=true;setNote(String(error))}
  finally{
    if(!trustInfo?.trusted)for(const chat of chats)if(chat.permission==="auto")chat.permission="read-only";
    checkingTrust=false;renderControls();
  }
}
function renderControls(){
  const chat=active();
  for(const id of ["new-chat","choose-folder","model","quick","refresh-models"])$(id).disabled=busy()||discovering||choosing||checkingTrust||!api;
  $("refresh-models").disabled ||= !workspace;
  $("permission").querySelector('option[value="auto"]').disabled=!workspace||!trustInfo?.trusted;
  $("permission").value=chat.permission;
  $("permission").disabled=busy()||choosing||checkingTrust||!api||$("quick").checked;
  text("permission-status",$("quick").checked?"Chat only":!workspace?(chat.permission==="edit"?"Public fetch · approval":"Standalone · no local tools"):chat.permission==="edit"?"Review edits":chat.permission==="auto"?"Auto file edits":"Read-only");
  text("mode-description",chat.profile==="code"?"Git inspection · repo map · knowledge graph":workspace?"Workspace tasks · public fetch by approval":"Standalone chat · optional approved web fetch");
  $("profile").title=chat.profile==="code"?"Coding mode adds read-only Git and repository intelligence tools.":"General mode can run without a workspace; local file tools require selecting a folder.";
  $("intelligence").disabled=busy()||choosing||!api||$("quick").checked;
  $("profile").disabled=busy()||choosing||!api;
  $("send").disabled=busy()||discovering||choosing||checkingTrust||confirmTrust!==null||(!workspace&&chat.profile==="code")||!eventsReady;
  $("prompt").placeholder=workspace?"Ask Forge about your workspace…":chat.profile==="code"?"Choose a workspace to use Coding mode…":"Ask Forge anything…";
  if(!workspace)text("model-status","Using the configured default model. Open a workspace to discover installed models.");
  $("stop").hidden=!busy();
  $("prompt").disabled=busy()||!api;
  renderTrust();
  text("run-status",api?(chat.turn.status||(workspace?($("quick").checked?"Chat only: no file tools for this turn.":""):chat.profile==="code"?"Choose a workspace to use Coding mode.":$("quick").checked?"Chat only: no tools for this turn.":chat.permission==="edit"?"Standalone General · public fetch requires approval; local files are unavailable.":"Standalone General · local file tools are unavailable.")):"Run this preview using npm run dev in desktop.");
}
function renderApproval(){
  const pending=active().turn.approval;
  $("approval").hidden=!pending;
  if(!pending){text("approval-preview","");return;}
  text("approval-title",pending.tool==="web_fetch"?"Approve public web fetch":"Approve file change");
  text("approval-tool",pending.tool);text("approval-preview",pending.preview);
  $("approve-change").disabled=$("reject-change").disabled=pending.submitting;
}
async function decideApproval(approved){
  const chat=active(),pending=chat.turn.approval;
  if(!busy()||!pending||pending.submitting)return;
  pending.submitting=true;renderApproval();
  try{await api.core.invoke("decide_approval",{chatId:chat.id,requestId:pending.id,approved});}
  catch(error){if(chat.turn.approval===pending){pending.submitting=false;setNote(String(error));renderApproval();}}
}
function render(){renderSidebar();renderMessages();renderInspector();renderControls();renderApproval()}
function scheduleRender(){if(!renderQueued){renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;render()})}}
createChat();render();
setInterval(()=>{if(busy())renderTiming()},1000);
$("refresh-models").addEventListener("click",refreshModels);
$("quick").addEventListener("change",renderControls);
$("permission").addEventListener("change",()=>{
  const chat=active(),next=$("permission").value;
  if(next==="auto"&&(!trustInfo?.trusted||!window.confirm("Allow automatic file edits in this trusted workspace? Public web fetches are never auto-approved. Explicit ask rules still require approval. Shell and Git write tools are not enabled."))) {renderControls();return;}
  chat.permission=next;renderControls();
});
$("trust-action").addEventListener("click",()=>{if(trustInfo&&!busy()&&!checkingTrust){confirmTrust=!trustInfo.trusted;renderControls()}});
$("trust-cancel").addEventListener("click",()=>{confirmTrust=null;renderControls()});
$("trust-apply").addEventListener("click",()=>{if(confirmTrust!==null)updateTrust(confirmTrust)});
$("trust-refresh").addEventListener("click",()=>updateTrust());
$("approve-change").addEventListener("click",()=>decideApproval(true));
$("reject-change").addEventListener("click",()=>decideApproval(false));
$("new-chat").addEventListener("click",()=>{if(busy())return;createChat();$("prompt").value="";render();$("prompt").focus()});
$("profile").addEventListener("change",()=>{if(!busy()){active().profile=$("profile").value;renderMessages();renderControls()}});
$("choose-folder").addEventListener("click",async()=>{
  if(!api||busy()||discovering||choosing||checkingTrust)return;
  confirmTrust=null;choosing=true;renderControls();
  let changed=false;
  try{
    const chosen=await api.core.invoke("choose_workspace");
    if(chosen&&chosen!==workspace){workspace=chosen;trustInfo=null;trustError=false;chats=[];createChat();$("prompt").value="";$("model").replaceChildren(Object.assign(node("option","","Configured default"),{value:""}));changed=true}
  }catch(error){setNote(String(error))}
  choosing=false;render();
  if(changed){await updateTrust();await refreshModels();}
  else if(workspace)await updateTrust();
});
$("toggle-inspector").addEventListener("click",()=>{
  const hidden=document.querySelector(".shell").classList.toggle("inspector-hidden");
  $("toggle-inspector").setAttribute("aria-pressed",String(!hidden));
});
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();$("composer").requestSubmit()}});
$("composer").addEventListener("submit",async e=>{
  e.preventDefault();
  const prompt=$("prompt").value.trim();
  const chat=active();
  if(!prompt||!eventsReady||(!workspace&&chat.profile==="code")||busy()||discovering||choosing||checkingTrust||confirmTrust!==null)return;
  chat.turn=newTurn();chat.turn.status="Starting Forge…";chat.turn.startedAt=performance.now();
  if(!chat.messages.length)chat.title=prompt.replace(/\s+/g," ").slice(0,60);
  const turnProfile=chat.profile;
  chat.messages.push({role:"user",text:prompt,profile:turnProfile},{role:"assistant",turn:chat.turn,profile:turnProfile});
  runningId=chat.id;$("prompt").value="";render();
  try{
    await api.core.invoke("run_turn",{request:{chatId:chat.id,prompt,profile:chat.profile,model:$("model").value.trim(),intelligent:$("intelligence").checked,quick:$("quick").checked,permission:chat.permission}});
  }catch(error){chat.turn.error=true;chat.turn.answer=String(error);chat.turn.status="Could not start Forge.";chat.turn.endedAt=performance.now();runningId=null;render()}
});
$("stop").addEventListener("click",async()=>{if(!busy())return;const id=runningId, turn=active().turn;try{await api.core.invoke("stop_turn");if(runningId===id&&active().turn===turn){turn.approval=null;setNote("Stopping Forge…")}}catch(error){if(runningId===id&&active().turn===turn)setNote(String(error))}});
if(api){
  // Do not allow sending until the event listener is attached.
  $("send").disabled=true;
  try{
    await api.event.listen("forge-event",({payload})=>{
      const chat=chats.find(c=>c.id===payload?.chatId);
      if(!chat||runningId!==chat.id)return;
      applyEvent(chat.turn,payload.record);
      if(payload.record.type==="desktop.exit"){chat.turn.endedAt=performance.now();runningId=null;render();$("prompt").focus()}
      else scheduleRender();
    });
    eventsReady=true;render();
  }catch(error){setNote("Unable to subscribe to Forge events: "+String(error));$("send").disabled=true}
}
