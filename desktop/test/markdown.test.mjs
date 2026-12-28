import test from "node:test";
import assert from "node:assert/strict";
import {parseMarkdown,renderMarkdown} from "../renderer/markdown.mjs";

const fence="\x60".repeat(3);
test("headings, numbered lists, bullets, quotes and tables",()=>{
  const blocks=parseMarkdown("# Plan\n\n3. Alpha\n4. Beta\n\n- One\n- Two\n\n> Evidence\n\n| Name | Value |\n| --- | :---: |\n| X | 42 |\n\n---");
  assert.deepEqual(blocks.map(b=>b.type),["heading","list","list","quote","table","rule"]);
  assert.equal(blocks[1].start,3);
  assert.deepEqual(blocks[4].rows,[["X","42"]]);
});
test("streaming unfinished fences preserve code and matching delimiters",()=>{
  const source=fence+"ts\nconst q = 42;\n";
  assert.deepEqual(parseMarkdown(source),[{type:"code",language:"ts",text:"const q = 42;\n"}]);
  const completed=fence+"ts\nconst q = 42;\n~~~\n"+fence+"\n\nDone";
  const blocks=parseMarkdown(completed);
  assert.equal(blocks[0].text,"const q = 42;\n~~~");
  assert.equal(blocks[1].text,"Done");
});
test("oversized response uses lossless text fallback",()=>{
  const value="x".repeat(200001);
  assert.deepEqual(parseMarkdown(value),[{type:"plain",text:value}]);
});
// Tiny DOM double: intentionally exposes only text-node operations, not HTML.
class Node {
  constructor(tag,text=""){this.tag=tag;this.value=text;this.children=[]}
  append(...children){this.children.push(...children)}
  set textContent(value){this.value=value;this.children=[]}
  get textContent(){return this.value+this.children.map(c=>c.textContent).join("")}
  addEventListener(){}
}
const doc={createElement:tag=>new Node(tag),createTextNode:text=>new Node("#text",text),createDocumentFragment:()=>new Node("#fragment")};
const all=n=>[n,...n.children.flatMap(all)];
test("untrusted HTML, links, data URLs and image syntax stay inert",()=>{
  const attack='<img src=x onerror=alert(1)> [click](javascript:alert(1)) ![remote](https://example.com/x) <script>alert(1)</script>';
  const root=renderMarkdown(doc,attack);
  assert.equal(root.textContent,attack);
  assert.deepEqual(all(root).map(n=>n.tag),["#fragment","p","#text"]);
});
test("rich inline and code syntax preserve text without active markup",()=>{
  const root=renderMarkdown(doc,"**Bold** and \x60inline\x60\n\n"+fence+"ts\nconst html = '<img onerror=alert(1)>';\n"+fence);
  const nodes=all(root);
  assert.ok(nodes.some(n=>n.tag==="strong"&&n.textContent==="Bold"));
  assert.ok(nodes.some(n=>n.tag==="code"&&n.textContent==="inline"));
  assert.ok(nodes.some(n=>n.className==="code-keyword"&&n.textContent==="const"));
  assert.ok(nodes.some(n=>n.tag==="pre"&&n.textContent==="const html = '<img onerror=alert(1)>';"));
  assert.ok(!nodes.some(n=>n.tag==="img"||n.tag==="script"));
});
