import type { DefaultTreeAdapterMap } from "parse5";

export const factory = "Kumudu Tea Factory";
export type Node = DefaultTreeAdapterMap["node"];
export type Element = DefaultTreeAdapterMap["element"];
export function elements(root: Node, tag: string): Element[] {
  const matches: Element[] = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if ("tagName" in node && node.tagName === tag) matches.push(node);
    if ("childNodes" in node) for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i]);
  }
  return matches;
}
export const attr = (node: Element, key: string) => node.attrs.find(a => a.name === key)?.value;
export function text(node: Node): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node)) return "";
  return node.childNodes.map(text).join(" ").replace(/\s+/g, " ").trim();
}
