import { NotionDataSource } from "@notionhq/custom-blocks/data-sources";
import { createPage, NotionPage } from "@notionhq/custom-blocks/pages";
import { openPage } from "@notionhq/custom-blocks/navigation";
export const source = NotionDataSource.fromKey("boards");
export function text(v: string) {
  if (typeof v !== "string") throw Error("Invalid text");
  const parts = [];
  for (let i = 0; i < v.length;) {
    let end = i + 1800;
    if (/[\uD800-\uDBFF]/.test(v[end - 1] || "")) end--;
    parts.push({ type: "text" as const, text: { content: v.slice(i, end) } });
    i = end;
  }
  if (parts.length > 100)
    throw Error("Board too large. Undo or create another board.");
  return parts;
}
export function read(p: any) {
  if (!p || p.restricted) throw Error("Check board permissions");
  return (p.title ?? p.richText)
    .map((x: any) => {
      const s = x.plainText ?? x.text?.content;
      if (typeof s !== "string") throw Error("Invalid text");
      return s;
    })
    .join("");
}
async function check(id: string) {
  const r = await source.page(id).get();
  if (r.status === "error") throw Error(r.error.code);
  return read(r.data.getPropertyByKey("canvas"));
}
export async function save(id: string, raw: string, base: string) {
  const current = await check(id);
  if (current === raw) return;
  if (current !== base)
    throw Error(
      "Another edit was saved. Copy your work to a new board before reloading.",
    );
  const r = await source.page(id).updateByKey({
    dataSource: source,
    properties: { canvas: { type: "rich_text", richText: text(raw) } },
  });
  if (r.status === "error") throw Error(r.error.code);
  if ((await check(id)) !== raw)
    throw Error("Could not verify save. Retry before leaving.");
}
export async function create(name: string) {
  const r = await createPage({
    parent: source,
    properties: {
      board: { type: "title", title: text(name) },
      canvas: { type: "rich_text", richText: text("[]") },
    },
  });
  if (r.status === "error") throw Error(r.error.code);
  return r.page.target.pageId;
}
export async function peek(id: string) {
  const r = await openPage(NotionPage.fromId(id), { mode: "side_peek" });
  if (r.status === "error") throw Error("Cannot open page: " + r.error.code);
}
export async function child(board: string, name: string) {
  if (!board || !name.trim()) throw Error("Enter a page title");
  const r = await createPage({
    parent: source.page(board),
    properties: { title: { type: "title", title: text(name) } },
  });
  if (r.status === "error")
    throw Error(
      r.error.code + " · Check the board’s child pages before retrying.",
    );
  return r.page.target.pageId;
}
