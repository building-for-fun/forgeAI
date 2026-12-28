// A deliberately small, offline Markdown subset. All user/model strings
// become text nodes. No HTML parser, URL navigation, remote images or eval.
const FENCE=/^\s{0,3}(\x60{3,}|~{3,})\s*([a-zA-Z0-9_+#.-]{0,32})\s*$/;
const HEADING=/^\s{0,3}(#{1,6})\s+(.+)$/;
const ITEM=/^\s{0,3}([-+*]|\d{1,9}[.)])\s+(.+)$/;
const QUOTE=/^\s{0,3}>\s?(.*)$/;
const RULE=/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
function cells(line) {
  const s=line.trim();
  if (!s.includes("|")) return null;
  return s.replace(/^\|/,"").replace(/\|$/,"").split("|").map(c=>c.trim());
}
function tableAt(lines,i) {
  const header=cells(lines[i]||""), separator=cells(lines[i+1]||"");
  return header && separator && header.length===separator.length &&
    header.length>1 && separator.every(s=>/^:?-{3,}:?$/.test(s)) ? header : null;
}
function blockStart(lines,i) {
  const s=lines[i];
  return !s.trim() || FENCE.test(s) || HEADING.test(s) || ITEM.test(s) ||
    QUOTE.test(s) || RULE.test(s) || tableAt(lines,i);
}
export function parseMarkdown(source) {
  const text=String(source);
  if(text.length>200000) return [{type:"plain",text}];
  const lines=text.replace(/\r\n?/g,"\n").split("\n"), blocks=[];
  let i=0;
  while(i<lines.length) {
    const line=lines[i];
    if(!line.trim()){i++;continue}
    const fence=line.match(FENCE);
    if(fence) {
      const content=[];i++;
      // Closing fence must use the same marker and be at least as long.
      const close=new RegExp("^\\s{0,3}"+fence[1][0]+"{"+fence[1].length+",}\\s*$");
      while(i<lines.length&&!close.test(lines[i]))content.push(lines[i++]);
      if(i<lines.length)i++;
      blocks.push({type:"code",language:fence[2],text:content.join("\n")});continue;
    }
    const heading=line.match(HEADING);
    if(heading){blocks.push({type:"heading",level:heading[1].length,text:heading[2]});i++;continue}
    if(RULE.test(line)){blocks.push({type:"rule"});i++;continue}
    const header=tableAt(lines,i);
    if(header) {
      const rows=[];i+=2;
      while(i<lines.length&&lines[i].trim()) {
        const row=cells(lines[i]);
        if(!row||row.length!==header.length)break;
        rows.push(row);i++;
      }
      blocks.push({type:"table",header,rows});continue;
    }
    const item=line.match(ITEM);
    if(item) {
      const ordered=/^\d/.test(item[1]),items=[];
      while(i<lines.length) {
        const match=lines[i].match(ITEM);
        if(!match||/^\d/.test(match[1])!==ordered)break;
        items.push(match[2]);i++;
      }
      blocks.push({type:"list",ordered,start:ordered?parseInt(item[1],10):1,items});continue;
    }
    if(QUOTE.test(line)){
      const quote=[];
      while(i<lines.length){const m=lines[i].match(QUOTE);if(!m)break;quote.push(m[1]);i++}
      blocks.push({type:"quote",text:quote.join("\n")});continue;
    }
    const paragraph=[line];i++;
    while(i<lines.length&&!blockStart(lines,i))paragraph.push(lines[i++]);
    blocks.push({type:"paragraph",text:paragraph.join("\n")});
  }
  return blocks;
}
const INLINE=/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|~~[^~\n]+~~)/g;
function inline(doc,parent,source) {
  if(source.length>4096){parent.append(doc.createTextNode(source));return}
  let pos=0;
  for(const m of source.matchAll(INLINE)){
    parent.append(doc.createTextNode(source.slice(pos,m.index)));
    const s=m[0], n=s.startsWith("\x60")?1:s.startsWith("**")||s.startsWith("__")||s.startsWith("~~")?2:1;
    const tag=s.startsWith("\x60")?"code":s.startsWith("~~")?"s":n===2?"strong":"em";
    const el=doc.createElement(tag);el.textContent=s.slice(n,-n);parent.append(el);pos=m.index+s.length;
  }
  parent.append(doc.createTextNode(source.slice(pos)));
}
const LANGS=new Set(["js","javascript","ts","typescript","jsx","tsx","json","python","py","rust","rs","java","go","bash","sh","shell","sql","css","c","cpp","csharp"]);
const CODE_TOKEN=/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|class|return|if|else|for|while|import|export|from|async|await|new|throw|try|catch|true|false|null|undefined|fn|pub|struct|impl|match|use|def|self|None|True|False|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE)\b|\b\d+(?:\.\d+)?\b)/g;
function highlight(doc,code,source,language) {
  if(!LANGS.has(language.toLowerCase())||source.length>20000){code.textContent=source;return}
  let pos=0;
  for(const m of source.matchAll(CODE_TOKEN)){
    code.append(doc.createTextNode(source.slice(pos,m.index)));
    const span=doc.createElement("span"),s=m[0];
    span.className=/^(\/\/|\/\*|#)/.test(s)?"code-comment":/^["']/.test(s)?"code-string":/^\d/.test(s)?"code-number":"code-keyword";
    span.textContent=s;code.append(span);pos=m.index+s.length;
  }
  code.append(doc.createTextNode(source.slice(pos)));
}
function el(doc,tag,cls) {const n=doc.createElement(tag);if(cls)n.className=cls;return n}
export function copyButton(doc,source,label="Copy") {
  const button=el(doc,"button","copy-button");button.type="button";button.textContent=label;
  button.addEventListener("click",async()=>{
    try {
      await doc.defaultView.navigator.clipboard.writeText(source);
      button.textContent="Copied";
    }catch{
      button.textContent="Select and copy manually";
    }
    setTimeout(()=>{button.textContent=label},1800);
  });
  return button;
}
export function renderMarkdown(doc,source) {
  const root=doc.createDocumentFragment();
  for(const b of parseMarkdown(source)) {
    if(b.type==="code"){
      const wrap=el(doc,"div","code-block"), bar=el(doc,"div","code-toolbar");
      const language=el(doc,"span");language.textContent=b.language||"Code";
      bar.append(language,copyButton(doc,b.text,"Copy code"));
      const pre=el(doc,"pre"),code=el(doc,"code");highlight(doc,code,b.text,b.language);pre.append(code);
      wrap.append(bar,pre);root.append(wrap);continue;
    }
    if(b.type==="list"){
      const list=el(doc,b.ordered?"ol":"ul");if(b.ordered)list.start=b.start;
      for(const item of b.items){const li=el(doc,"li");inline(doc,li,item);list.append(li)}
      root.append(list);continue;
    }
    if(b.type==="table"){
      const wrap=el(doc,"div","table-scroll"),table=el(doc,"table");
      const head=el(doc,"thead"),body=el(doc,"tbody"),row=el(doc,"tr");
      for(const value of b.header){const th=el(doc,"th");th.scope="col";inline(doc,th,value);row.append(th)}
      head.append(row);
      for(const values of b.rows){const tr=el(doc,"tr");for(const value of values){const td=el(doc,"td");inline(doc,td,value);tr.append(td)}body.append(tr)}
      table.append(head,body);wrap.append(table);root.append(wrap);continue;
    }
    const n=el(doc,b.type==="heading"?"h"+Math.min(b.level+1,6):b.type==="quote"?"blockquote":b.type==="rule"?"hr":"p");
    if(b.type==="plain"){n.textContent=b.text;n.className="markdown-plain"}
    else if(b.text)inline(doc,n,b.text);
    root.append(n);
  }
  return root;
}
