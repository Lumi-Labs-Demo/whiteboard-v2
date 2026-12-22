import "@notionhq/custom-blocks/nds.css";
import { NotionCustomBlock } from "@notionhq/custom-blocks/react";
import ReactDOM from "react-dom/client";
import {
  useReducer,
  useEffect,
  useRef,
  useLayoutEffect,
  useState,
} from "react";
import { icons } from "./icons";
import { read, source, child, create, peek, save } from "./store";
import "./index.css";
type P = { x: number; y: number };
type Item = P & {
  id: string;
  k: string;
  t: string;
  c: number;
  w: number;
  h: number;
  s: number;
  b?: boolean;
  left?: boolean;
  page?: string;
  a?: string;
  z?: string;
  path?: number[][];
  dash?: boolean;
  straight?: boolean;
};
const tools = [
  ["v", "Select", "MousePointer2"],
  ["h", "Pan", "Hand"],
  ["r", "Rectangle", "Square"],
  ["o", "Ellipse", "Circle"],
  ["d", "Diamond", "Diamond"],
  ["n", "Sticky note", "StickyNote"],
  ["t", "Text", "Type"],
  ["p", "Pen", "Pencil"],
  ["c", "Connector", "MoveUpRight"],
  ["l", "Notion page", "FileText"],
  ["e", "Eraser", "Eraser"],
];
const kinds: Record<string, string> = {
  r: "rect",
  o: "oval",
  d: "diamond",
  n: "note",
  t: "text",
  l: "page",
  p: "pen",
};
const fill = [
    "#ffffff",
    "#ffdbcf",
    "#ffeca6",
    "#cfdefe",
    "#dbcffb",
    "#beeddc",
    "#f9cee6",
  ],
  ink = [
    "#69717e",
    "#ca583b",
    "#b57b06",
    "#336bd3",
    "#7851c1",
    "#197c65",
    "#bc4680",
  ];
const uid = () => crypto.randomUUID(),
  clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)),
  center = (i: Item) => ({ x: i.x + i.w / 2, y: i.y + i.h / 2 }),
  dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
let items: Item[] = [],
  sel: string[] = [],
  past: string[] = [],
  future: string[] = [],
  clip: Item[] = [],
  mode = "v",
  first = "",
  edit = "",
  modal = "",
  message = "",
  status = "Loading…",
  active = "",
  boards: { id: string; name: string; raw: string }[] = [],
  pending = "",
  busy = false,
  timer = 0,
  toastTimer = 0,
  base = "",
  snap = false,
  space = false,
  drag: any = null,
  box: any = null,
  pinch: any = null,
  desired = "",
  creating = false;
let cam = { x: 0, y: 0, z: 1 },
  cursor = { x: 0, y: 0 },
  draw = () => {},
  touches = new Map<number, P>();
const json = () => JSON.stringify(items),
  find = (id?: string) => items.find((i) => i.id === id),
  selected = () => items.filter((i) => sel.includes(i.id)),
  world = (p: P) => ({ x: (p.x - cam.x) / cam.z, y: (p.y - cam.y) / cam.z }),
  middle = () => ({ x: innerWidth / 2, y: innerHeight / 2 }),
  grid = (v: number) => Math.round(v / (snap ? 20 : 1)) * (snap ? 20 : 1);
function toast(t: string) {
  message = t;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    message = "";
    draw();
  }, 4200);
  draw();
}
function zoom(z: number, p = middle(), w = world(p)) {
  z = clamp(z, 0.08, 5);
  cam = { x: p.x - w.x * z, y: p.y - w.y * z, z };
  draw();
}
function fit(list = items) {
  const ns = list.filter((i) => i.k !== "edge");
  if (!ns.length) return zoom(1, middle(), { x: 0, y: 0 });
  let x = Math.min(...ns.map((i) => i.x)),
    y = Math.min(...ns.map((i) => i.y)),
    w = Math.max(...ns.map((i) => i.x + i.w)) - x,
    h = Math.max(...ns.map((i) => i.y + i.h)) - y;
  zoom(
    Math.min(1.3, (innerWidth - 130) / w, (innerHeight - 180) / h),
    { x: innerWidth / 2 + 20, y: innerHeight / 2 },
    { x: x + w / 2, y: y + h / 2 },
  );
}
function load(id: string) {
  if (pending || busy) return toast("Wait for changes to save first");
  const b = boards.find((b) => b.id === id);
  if (!b) return;
  try {
    let a = JSON.parse(b.raw || "[]");
    if (
      !Array.isArray(a) ||
      a.some(
        (i) =>
          !i ||
          !i.id ||
          typeof i.t !== "string" ||
          (i.k !== "edge" && ![i.x, i.y, i.w, i.h].every(Number.isFinite)),
      )
    )
      throw Error();
    items = a;
    active = id;
    base = b.raw;
    past = [];
    future = [];
    sel = [];
    edit = first = modal = "";
    mode = "v";
    status = "Saved";
    fit();
  } catch {
    toast("Invalid board data. Check the Canvas field.");
  }
}
async function sync() {
  if (!pending || busy) return;
  busy = true;
  const raw = pending;
  try {
    await save(active, raw, base);
    base = raw;
    let b = boards.find((b) => b.id === active);
    if (b) b.raw = raw;
    if (pending === raw) pending = "";
    status = pending ? "Saving…" : "Saved";
  } catch (e) {
    status = "Retry save";
    toast(String(e));
  } finally {
    busy = false;
    draw();
    if (pending && pending !== raw) void sync();
  }
}
function queue() {
  pending = json();
  status = "Saving…";
  clearTimeout(timer);
  timer = window.setTimeout(sync, 350);
  draw();
}
function commit(before: string) {
  if (before !== json()) {
    past.push(before);
    if (past.length > 80) past.shift();
    future = [];
    queue();
  }
  draw();
}
function mutate(fn: () => void) {
  const b = json();
  fn();
  commit(b);
}
function undo(redo = false) {
  let a = redo ? future : past,
    b = redo ? past : future;
  if (!a.length) return;
  b.push(json());
  items = JSON.parse(a.pop()!);
  sel = [];
  first = "";
  queue();
}
function patch(v: Partial<Item>) {
  mutate(() => selected().forEach((i) => Object.assign(i, v)));
}
function remove(ids = sel) {
  mutate(() => {
    items = items.filter(
      (i) => ![i.id, i.a!, i.z!].some((x) => ids.includes(x)),
    );
    sel = [];
    first = "";
  });
}
function copy() {
  clip = structuredClone(
    items.filter(
      (i) => sel.includes(i.id) || (sel.includes(i.a!) && sel.includes(i.z!)),
    ),
  );
}
function paste() {
  if (!clip.length) return;
  mutate(() => {
    let map = new Map(clip.map((i) => [i.id, uid()]));
    clip = clip.map((i) => ({
      ...i,
      id: map.get(i.id)!,
      ...(i.k === "edge"
        ? { a: map.get(i.a!) || i.a, z: map.get(i.z!) || i.z }
        : { x: i.x + 32, y: i.y + 32 }),
    }));
    items.push(...structuredClone(clip));
    sel = clip.map((i) => i.id);
  });
}
function tool(k: string) {
  first = edit = "";
  mode = k === "l" ? "v" : k;
  sel = [];
  if (k === "l") modal = "Notion page";
  draw();
}
function make(key: string, p: P, t = "", page?: string) {
  const w = key === "l" ? 250 : key === "t" ? 220 : key === "n" ? 180 : 160,
    h =
      key === "l"
        ? 74
        : key === "t"
          ? 58
          : key === "n"
            ? 160
            : key === "d"
              ? 140
              : 98;
  return {
    id: uid(),
    k: kinds[key],
    x: grid(p.x - w / 2),
    y: grid(p.y - h / 2),
    w,
    h,
    t,
    page,
    c: key === "n" ? 2 : key === "t" || key === "l" || key === "p" ? 0 : 3,
    s: key === "t" ? 24 : 18,
  } as Item;
}
function addPage(url: string, title: string, p = world(middle())) {
  let id = "";
  try {
    const u = new URL(url.trim());
    if (!/(^|\.)notion\.(so|com|site)$/i.test(u.hostname)) throw Error();
    id =
      u.pathname
        .replaceAll("-", "")
        .match(/[a-f0-9]{32}\/?$/i)?.[0]
        .slice(0, 32) || "";
    if (!id) throw Error();
    title =
      title.trim() ||
      decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "")
        .replace(/[-\da-f]{32,}$/i, "")
        .replaceAll("-", " ")
        .trim() ||
      "Notion page";
  } catch {
    return toast("Paste a Notion page link with a page ID");
  }
  placeCard(
    id.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5"),
    title,
    p,
  );
}
function placeCard(id: string, title: string, p: P) {
  const i = make("l", p, title, id);
  while (
    items.some(
      (o) => o.page && Math.abs(o.x - i.x) < 20 && Math.abs(o.y - i.y) < 75,
    )
  )
    i.y += 88;
  mutate(() => {
    items.push(i);
    sel = [i.id];
    modal = "";
    mode = "v";
  });
}
function link(a: string, z: string) {
  if (a === z || !find(a) || !find(z) || find(z)?.k === "edge") return;
  const id = uid();
  mutate(() => {
    items.push({ id, k: "edge", a, z, t: "", c: 0 } as Item);
    sel = [id];
    first = "";
    mode = "v";
  });
}
const point = (e: any) => ({ x: e.clientX, y: e.clientY }),
  hit = (el: any) => find(el?.closest?.("[data-id]")?.dataset.id);
function down(e: any) {
  if (
    !active ||
    modal ||
    e.button === 2 ||
    e.target.closest("[contenteditable]")
  )
    return;
  if (document.activeElement instanceof HTMLElement)
    document.activeElement.blur();
  const p = point(e),
    w = world(p),
    i = hit(e.target);
  cursor = w;
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, p);
    if (touches.size === 2) {
      let [a, b] = [...touches.values()];
      first = "";
      if (drag) {
        items = JSON.parse(drag.before);
        drag = box = null;
      }
      pinch = {
        z: cam.z,
        d: dist(a, b) || 1,
        w: world({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      };
      draw();
      return;
    }
  }
  if (pinch || drag) return;
  const d = (drag = {
    p,
    w,
    cam,
    before: json(),
    id: i?.id,
    kind: "pan",
  } as any);
  if (space || mode === "h" || e.button === 1) return;
  if (mode === "e") {
    drag = null;
    if (i) remove([i.id]);
    return;
  }
  if (mode === "c" || e.target.closest("[data-port]")) {
    if (!i || i.k === "edge") {
      first = "";
      drag = null;
    } else if (first && first !== i.id) {
      drag = null;
      link(first, i.id);
    } else {
      first = i.id;
      d.kind = "connect";
    }
    draw();
    return;
  }
  if (mode !== "v") {
    let n = make(mode, w);
    items.push(n);
    d.kind = mode === "p" ? "pen" : "new";
    d.id = n.id;
    if (mode === "p")
      Object.assign(n, { x: w.x, y: w.y, w: 1, h: 1, path: [[0, 0]] });
    sel = [n.id];
  } else if (i) {
    if (e.shiftKey) {
      sel = sel.includes(i.id) ? sel.filter((x) => x !== i.id) : [...sel, i.id];
      drag = null;
    } else {
      if (!sel.includes(i.id)) sel = [i.id];
      d.kind = e.target.closest("[data-size]") ? "resize" : "move";
      d.original = structuredClone(selected());
    }
  } else {
    d.kind = "box";
    d.old = e.shiftKey ? sel : [];
    sel = d.old;
  }
  draw();
}
function move(e: any) {
  const p = point(e);
  if (touches.has(e.pointerId)) touches.set(e.pointerId, p);
  if (pinch) {
    if (touches.size === 2) {
      let [a, b] = [...touches.values()];
      zoom(
        (pinch.z * dist(a, b)) / pinch.d,
        { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        pinch.w,
      );
    }
    return;
  }
  const d = drag;
  cursor = world(p);
  if (!d) {
    if (first) draw();
    return;
  }
  let dx = cursor.x - d.w.x,
    dy = cursor.y - d.w.y,
    n = find(d.id)!;
  if (dist(p, d.p) < 3 && !d.moved) return;
  d.moved = true;
  switch (d.kind) {
    case "pan":
      cam = { ...cam, x: d.cam.x + p.x - d.p.x, y: d.cam.y + p.y - d.p.y };
      break;
    case "move":
    case "resize":
      for (let a of d.original) {
        if (a.k === "edge") continue;
        let i = find(a.id)!;
        if (d.kind === "move") {
          i.x = grid(a.x + dx);
          i.y = grid(a.y + dy);
        } else {
          i.w = Math.max(40, grid(a.w + dx));
          i.h = Math.max(32, grid(a.h + dy));
        }
      }
      break;
    case "box":
    case "new": {
      if (e.shiftKey && d.kind === "new")
        dy = Math.sign(dy || 1) * Math.abs(dx);
      let q = {
        x: grid(Math.min(cursor.x, d.w.x)),
        y: grid(d.w.y + Math.min(0, dy)),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      if (d.kind === "new")
        Object.assign(n, q, {
          w: Math.max(40, grid(q.w)),
          h: Math.max(32, grid(q.h)),
        });
      else {
        box = q;
        sel = [
          ...new Set([
            ...d.old,
            ...items
              .filter(
                (i) =>
                  i.x < q.x + q.w &&
                  i.y < q.y + q.h &&
                  i.x + i.w > q.x &&
                  i.y + i.h > q.y,
              )
              .map((i) => i.id),
          ]),
        ] as string[];
      }
      break;
    }
    case "pen": {
      const a = n.path!.at(-1)!;
      if (Math.hypot(dx - a[0], dy - a[1]) > 2 / cam.z)
        n.path!.push([Math.round(dx), Math.round(dy)]);
      break;
    }
  }
  draw();
}
function up(e: any) {
  touches.delete(e.pointerId);
  if (pinch) {
    if (!touches.size) pinch = null;
    return;
  }
  let d = drag;
  if (!d) return;
  drag = box = null;
  let n = find(d.id);
  if (e.type === "pointercancel") {
    items = JSON.parse(d.before);
    first = "";
    draw();
    return;
  }
  if (d.kind === "connect" && d.moved) {
    const i = hit(document.elementFromPoint(e.clientX, e.clientY));
    if (i) link(first, i.id);
    first = "";
  }
  if (d.kind === "pen" && n) {
    let xs = n.path!.map((a) => a[0]),
      ys = n.path!.map((a) => a[1]),
      x = Math.min(...xs),
      y = Math.min(...ys);
    n.x += x;
    n.y += y;
    n.w = Math.max(1, Math.max(...xs) - x);
    n.h = Math.max(1, Math.max(...ys) - y);
    n.path = n.path!.map(([a, b]) => [a - x, b - y]);
    if (!d.moved) items.pop();
  }
  if (d.kind === "new" && n) {
    mode = "v";
    if (["text", "note"].includes(n.k)) edit = n.id;
  }
  if (d.kind === "move" && !d.moved && n?.page)
    peek(n.page).catch((e) => toast(e.message));
  commit(d.before);
}
function key(e: KeyboardEvent) {
  if (
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement
  )
    return;
  let k = e.key.toLowerCase(),
    mod = e.metaKey || e.ctrlKey;
  if (creating) return;
  if (k === "escape") {
    if (drag) items = JSON.parse(drag.before);
    drag = box = null;
    modal = "";
    tool("v");
    return;
  }
  if (!active || modal || drag || edit) return;
  if (mod) {
    if (k === "z") undo(e.shiftKey);
    else if (k === "y") undo(true);
    else if (k === "a") {
      sel = items.map((i) => i.id);
    } else if (k === "d") {
      copy();
      paste();
    } else if (k === "c") {
      copy();
      return;
    } else if (k === "v" && clip.length) {
      paste();
    } else if (k === "x") {
      copy();
      remove();
    } else if (k === "s") void sync();
    else return;
  } else if (k === " ") space = true;
  else if (k === "?" || k === "/") modal = "Shortcuts";
  else if (k === "delete" || k === "backspace") remove();
  else if (k === "enter" && sel.length === 1) edit = sel[0];
  else if (k === "1") fit();
  else if (k === "2" && sel.length) fit(selected());
  else if (k === "0") zoom(1);
  else if (["+", "=", "-"].includes(k)) zoom(cam.z * (k === "-" ? 0.8 : 1.25));
  else if (k.startsWith("arrow")) {
    const s = e.shiftKey ? 10 : 1,
      x = s * (k === "arrowleft" ? -1 : k === "arrowright" ? 1 : 0),
      y = s * (k === "arrowup" ? -1 : k === "arrowdown" ? 1 : 0);
    if (sel.length)
      mutate(() =>
        selected()
          .filter((i) => i.k !== "edge")
          .forEach((i) => {
            i.x += x;
            i.y += y;
          }),
      );
    else cam = { ...cam, x: cam.x - 30 * x, y: cam.y - 30 * y };
  } else if (tools.some((a) => a[0] === k)) tool(k);
  else return;
  e.preventDefault();
  draw();
}
function Icon({ name }: { name: string }) {
  return <i dangerouslySetInnerHTML={{ __html: icons[name] }} />;
}
function btn(
  label: string,
  icon: string,
  fn: () => void,
  on = false,
  disabled = false,
) {
  return (
    <button
      key={label}
      aria-label={label}
      title={label}
      onClick={fn}
      disabled={disabled}
      className={on ? "on" : ""}
    >
      <Icon name={icon} />
    </button>
  );
}
function Editor({ i }: { i: Item }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.textContent = i.t;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);
  return (
    <span
      ref={ref}
      className="inlineLabel"
      role="textbox"
      aria-label="Edit label"
      aria-multiline="true"
      contentEditable="plaintext-only"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (edit !== i.id) return;
        edit = "";
        const value = e.currentTarget.innerText
          .replace(/\r/g, "")
          .replace(/\n$/, "");
        mutate(() => {
          i.t = value;
        });
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          edit = "";
          draw();
        } else if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
function anchor(i: Item, p: P) {
  let m = center(i),
    x = p.x - m.x,
    y = p.y - m.y,
    u = (2 * Math.abs(x)) / i.w,
    v = (2 * Math.abs(y)) / i.h,
    f = Math.max(
      0.001,
      i.k === "oval"
        ? Math.hypot(u, v)
        : i.k === "diamond"
          ? u + v
          : Math.max(u, v),
    );
  return { x: m.x + x / f, y: m.y + y / f };
}
function Edge({ i }: { i: Item }) {
  const a = find(i.a),
    z = find(i.z);
  if (!a || !z) return null;
  let p = anchor(a, center(z)),
    q = anchor(z, center(a)),
    x = (p.x + q.x) / 2,
    y = (p.y + q.y) / 2,
    flat = Math.abs(q.x - p.x) > Math.abs(q.y - p.y),
    color = sel.includes(i.id) ? "#3987fb" : ink[i.c],
    d =
      `M${p.x} ${p.y} ` +
      (i.straight
        ? "L"
        : flat
          ? `C${x} ${p.y} ${x} ${q.y} `
          : `C${p.x} ${y} ${q.x} ${y} `) +
      `${q.x} ${q.y}`;
  return (
    <g data-id={i.id} style={{ pointerEvents: "auto", cursor: "pointer" }}>
      <path d={d} stroke="transparent" strokeWidth={16} fill="none" />
      <path
        d={d}
        stroke={color}
        strokeWidth={2.4}
        fill="none"
        strokeDasharray={i.dash ? "7 5" : ""}
        markerEnd={`url(#arrow${i.c})`}
      />
      {(i.t || edit === i.id) && (
        <foreignObject
          x={x - 85}
          y={y - 25}
          width={170}
          height={50}
          style={{ pointerEvents: "none" }}
        >
          <div className="edgelabel">
            {edit === i.id ? <Editor i={i} /> : <span>{i.t}</span>}
          </div>
        </foreignObject>
      )}
    </g>
  );
}
function Node({ i }: { i: Item }) {
  let on = sel.includes(i.id) || first === i.id,
    pen = i.k === "pen",
    text = i.k === "text",
    diamond = i.k === "diamond";
  return (
    <div
      data-id={i.id}
      className={"node " + i.k + (on ? " selected" : "")}
      style={{
        left: i.x,
        top: i.y,
        width: i.w,
        height: i.h,
        fontSize: i.s,
        fontWeight: i.b ? 700 : 500,
        color: text ? (i.c ? ink[i.c] : "var(--content-primary)") : "#252839",
        textAlign: i.left ? "left" : undefined,
        background: pen || text || diamond ? "transparent" : fill[i.c],
        borderColor: ink[i.c] + "92",
        borderStyle: i.dash ? "dashed" : undefined,
      }}
    >
      {diamond && (
        <svg className="shape" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon
            points="50,0 100,50 50,100 0,50"
            fill={fill[i.c]}
            stroke={ink[i.c]}
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
            strokeDasharray={i.dash ? "6 4" : ""}
          />
        </svg>
      )}
      {pen ? (
        <svg className="shape" style={{ overflow: "visible" }}>
          <polyline
            points={i.path!.map((a) => a.join(",")).join(" ")}
            fill="none"
            stroke={i.c ? ink[i.c] : "var(--content-primary)"}
            strokeWidth={i.s / 5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <>
          {i.page && <Icon name="FileText" />}
          {edit === i.id ? (
            <Editor i={i} />
          ) : (
            <span style={{ width: "100%" }}>{i.t}</span>
          )}
          {i.page && <Icon name="ArrowUpRight" />}
        </>
      )}
      {on && sel.length === 1 && mode === "v" && !edit && (
        <>
          <b data-port title="Drag to connect" />
          {!pen && <b data-size title="Resize" />}
        </>
      )}
    </div>
  );
}
function Actions() {
  let i = selected()[0];
  if (!i || edit || mode !== "v") return null;
  return (
    <section className="panel style">
      {selected().filter((n) => n.k !== "edge").length > 1 && (
        <select
          title="Align selection"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            mutate(() => {
              const ns = selected().filter((n) => n.k !== "edge"),
                left = Math.min(...ns.map((n) => n.x)),
                right = Math.max(...ns.map((n) => n.x + n.w)),
                top = Math.min(...ns.map((n) => n.y)),
                bottom = Math.max(...ns.map((n) => n.y + n.h));
              for (const n of ns) {
                if (v === "Left") n.x = left;
                if (v === "Right") n.x = right - n.w;
                if (v === "Top") n.y = top;
                if (v === "Bottom") n.y = bottom - n.h;
                if (v === "Center") n.x = (left + right - n.w) / 2;
                if (v === "Middle") n.y = (top + bottom - n.h) / 2;
              }
            });
            e.target.blur();
          }}
        >
          <option value="">Align</option>
          {["Left", "Center", "Right", "Top", "Middle", "Bottom"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      )}
      {fill.map((color, c) => (
        <button
          key={color}
          title={
            ["Neutral", "Coral", "Gold", "Blue", "Purple", "Mint", "Pink"][c]
          }
          onClick={() => patch({ c })}
        >
          <span
            className="dot"
            style={{
              background: ["edge", "pen", "text"].includes(i.k)
                ? ink[c]
                : color,
              outline: c === i.c ? "2px solid #4985ef" : "",
            }}
          />
        </button>
      ))}
      <hr />
      {i.k !== "edge" ? (
        <>
          <select
            title="Size"
            value={i.s}
            onChange={(e) => patch({ s: +e.target.value })}
          >
            {[12, 14, 16, 17, 18, 20, 24, 28, 32, 38, 48, 64].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {btn("Bold", "Bold", () => patch({ b: !i.b }), !!i.b)}
          {btn("Bring to front", "BringToFront", () =>
            mutate(
              () =>
                (items = [
                  ...items.filter((x) => !sel.includes(x.id)),
                  ...selected(),
                ]),
            ),
          )}
          {btn("Send to back", "SendToBack", () =>
            mutate(
              () =>
                (items = [
                  ...selected(),
                  ...items.filter((x) => !sel.includes(x.id)),
                ]),
            ),
          )}
        </>
      ) : (
        btn(
          "Straight line",
          "MoveUpRight",
          () => patch({ straight: !i.straight }),
          !!i.straight,
        )
      )}
      {["edge", "rect", "diamond", "oval"].includes(i.k) && (
        <button title="Dashed stroke" onClick={() => patch({ dash: !i.dash })}>
          ┄
        </button>
      )}
      {i.k !== "pen" &&
        sel.length === 1 &&
        btn("Edit label · Enter", "Type", () => {
          edit = i.id;
          draw();
        })}
      {btn("Duplicate · ⌘D", "Copy", () => {
        copy();
        paste();
      })}
      {btn("Delete", "Trash2", () => remove())}
    </section>
  );
}
function Dialog() {
  const [fresh, setFresh] = useState(modal === "Notion page");
  const page = modal === "Notion page";
  return (
    <div
      className="veil"
      onPointerDown={(e) => {
        if (!creating && e.target === e.currentTarget) {
          modal = "";
          draw();
        }
      }}
    >
      <div
        className="dialog panel"
        onKeyDown={(e) => {
          if (!creating && e.key === "Escape") {
            modal = "";
            draw();
          }
        }}
      >
        <header>
          {modal}
          {btn("Close", "X", () => {
            if (creating) return;
            modal = "";
            draw();
          })}
        </header>
        {modal === "Shortcuts" ? (
          <>
            {tools.map(([k, t]) => (
              <div key={k}>
                {t}
                <kbd>{k.toUpperCase()}</kbd>
              </div>
            ))}
            {Object.entries({
              Pan: "Wheel / Space + drag",
              Zoom: "Pinch / Ctrl + wheel / + −",
              "Fit all / selection / 100%": "1 / 2 / 0",
              "Select multiple": "Drag / Shift + click",
              "Edit label": "Double-click / Enter",
              "New line": "Shift + Enter",
              "Nudge 1 / 10 px": "Arrows / Shift",
              Duplicate: "⌘ or Ctrl + D",
              "Copy / cut / paste": "⌘ or Ctrl + C / X / V",
              "Undo / redo": "⌘ or Ctrl + Z / ⇧Z",
              Cancel: "Esc",
            }).map(([t, k]) => (
              <div key={t}>
                {t}
                <kbd>{k}</kbd>
              </div>
            ))}
          </>
        ) : (
          <form
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget
                  .querySelector<HTMLButtonElement>(".primary")
                  ?.click();
              }
            }}
          >
            {page && (
              <div className="tabs">
                {["Create new", "Link existing"].map((t, j) => (
                  <button
                    type="button"
                    disabled={creating}
                    aria-pressed={fresh === (j === 0)}
                    key={t}
                    onClick={() => setFresh(j === 0)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            {page && !fresh && (
              <label>
                Notion link
                <input
                  required
                  name="url"
                  autoFocus
                  placeholder="Paste page URL"
                />
              </label>
            )}
            <label key={String(fresh)}>
              {page
                ? fresh
                  ? "Page title"
                  : "Card label (optional)"
                : "Board name"}
              <input
                autoFocus={!page || fresh}
                disabled={creating}
                name="name"
                required={!page || fresh}
                maxLength={100}
              />
            </label>
            <small>
              {fresh
                ? `Creates a subpage under ${boards.find((b) => b.id === active)?.name}. It inherits board access and may be public. Removing the card keeps the page.`
                : "Board content and links may be visible to anyone with access to the build area. Use non-sensitive information."}
            </small>
            <button
              type="button"
              onClick={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget.form!),
                  name = String(f.get("name")).trim();
                if (page && fresh) {
                  if (!name) return toast("Enter a page title");
                  if (creating) return;
                  if (status === "Retry save")
                    return toast("Save board changes first");
                  creating = true;
                  draw();
                  try {
                    const id = await child(active, name);
                    placeCard(id, name, world(middle()));
                    void sync();
                  } catch (err) {
                    toast(String(err));
                  } finally {
                    creating = false;
                    draw();
                  }
                  return;
                }
                if (page) return addPage(String(f.get("url")), name);
                if (
                  !name ||
                  creating ||
                  busy ||
                  (pending && status !== "Retry save")
                )
                  return toast("Enter a name and wait for saves to finish");
                creating = true;
                draw();
                try {
                  desired = await create(name);
                  if (pending && status === "Retry save") {
                    active = desired;
                    base = "[]";
                    queue();
                    desired = "";
                  }
                  modal = "";
                  if (boards.some((b) => b.id === desired)) {
                    load(desired);
                    desired = "";
                  }
                } catch (e) {
                  toast(String(e));
                } finally {
                  creating = false;
                  draw();
                }
              }}
              className="primary"
              disabled={creating}
            >
              {modal === "Notion page"
                ? fresh
                  ? creating
                    ? "Creating…"
                    : "Create & add"
                  : "Add page"
                : creating
                  ? "Creating…"
                  : status === "Retry save"
                    ? "Save as new board"
                    : "Create board"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
function App() {
  const [, render] = useReducer((a) => a + 1, 0);
  draw = render;
  useEffect(() => {
    let stop = () => {},
      closed = false;
    const failure = (e: any) => {
      status = String(e);
      draw();
    };
    source
      .get()
      .then((r) => {
        if (closed) return;
        if (r.status === "error" || r.type !== "available")
          return failure("Check Whiteboards access and binding");
        stop = source.createQuery().subscribe({
          limit: 999,
          onError: (e) => failure(e.code),
          onSnapshot: (s) => {
            if (s.status === "loading") return;
            if (s.status === "error") return failure(s.error.code);
            try {
              boards = s.items
                .map(({ page, data }) => ({
                  id: page.target.pageId,
                  name: read(data.getPropertyByKey("board")),
                  raw: read(data.getPropertyByKey("canvas")),
                }))
                .sort((a, b) => a.name.localeCompare(b.name));
              if (desired && boards.some((b) => b.id === desired)) {
                load(desired);
                desired = "";
              } else if (!active && boards.length) load(boards[0].id);
              else if (!active) status = "No boards";
              else if (
                !pending &&
                !busy &&
                !drag &&
                !edit &&
                boards.find((b) => b.id === active)?.raw !== base
              ) {
                const c = cam;
                load(active);
                cam = c;
              }
              if (s.hasMore) toast("Only the first 999 boards are available");
              draw();
            } catch (e) {
              failure(e);
            }
          },
        });
      })
      .catch(failure);
    const wheel = (e: WheelEvent) => {
      if (modal || edit) return;
      e.preventDefault();
      let m = e.deltaMode ? 16 : 1;
      if (e.ctrlKey || e.metaKey)
        zoom(cam.z * Math.exp(-e.deltaY * m * 0.009), point(e));
      else {
        cam = {
          ...cam,
          x: cam.x - m * (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX),
          y: cam.y - m * (e.shiftKey ? 0 : e.deltaY),
        };
        draw();
      }
    };
    const release = (e: KeyboardEvent) => {
      if (e.key === " ") {
        space = false;
        draw();
      }
    };
    const pasted = (e: ClipboardEvent) => {
      if (modal || edit || !active) return;
      let t = e.clipboardData?.getData("text/plain") || "";
      if (/^https:\/\/([a-z0-9-]+\.)*notion\.(com|so|site)\//i.test(t))
        addPage(t, "");
      else if (clip.length) paste();
    };
    const blur = () => {
      space = false;
      touches.clear();
      pinch = null;
      if (drag) {
        items = JSON.parse(drag.before);
        drag = box = null;
      }
      if (pending) void sync();
      draw();
    };
    const transfer = (e: ClipboardEvent) => {
      if (!edit && !modal && clip.length) {
        e.clipboardData?.setData("text/plain", clip.map((i) => i.t).join("\n"));
        e.preventDefault();
      }
    };
    window.addEventListener("copy", transfer);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", release);
    window.addEventListener("paste", pasted);
    window.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("blur", blur);
    return () => {
      closed = true;
      stop();
      window.removeEventListener("copy", transfer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", release);
      window.removeEventListener("paste", pasted);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("blur", blur);
    };
  }, []);
  let a = find(first),
    step = 20 * cam.z;
  while (step < 12) step *= 2;
  while (step > 38) step /= 2;
  return (
    <>
      <main
        className={
          mode === "h" || space ? "pan" : mode === "v" ? "select" : "paint"
        }
        style={{
          backgroundSize: `${step}px ${step}px`,
          backgroundPosition: `${cam.x - step / 2}px ${cam.y - step / 2}px`,
        }}
        onPointerDown={down}
        onDoubleClick={(e) => {
          if (!active || mode !== "v" || edit) return;
          const i = hit(e.target);
          if (i && i.k !== "pen" && !i.page) {
            edit = i.id;
            sel = [i.id];
            draw();
          } else if (!i)
            mutate(() => {
              let n = make("t", world(point(e)));
              items.push(n);
              sel = [n.id];
              edit = n.id;
            });
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (active)
            addPage(
              e.dataTransfer.getData("text/uri-list") ||
                e.dataTransfer.getData("text/plain"),
              "",
              world(point(e)),
            );
        }}
      >
        <div
          className="world"
          style={{
            transform: `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`,
          }}
        >
          <svg className="links">
            <defs>
              {ink.map((c, j) => (
                <marker
                  key={c}
                  id={"arrow" + j}
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0 0 L7 3.5 0 7 1.8 3.5Z" fill={c} />
                </marker>
              ))}
            </defs>
            {items
              .filter((i) => i.k === "edge")
              .map((i) => (
                <Edge key={i.id} i={i} />
              ))}
            {a && (
              <line
                x1={center(a).x}
                y1={center(a).y}
                x2={cursor.x}
                y2={cursor.y}
                stroke="#438bff"
                strokeWidth={2}
                strokeDasharray="5 4"
              />
            )}
          </svg>
          {items
            .filter((i) => i.k !== "edge")
            .map((i) => (
              <Node key={i.id} i={i} />
            ))}
          {box && (
            <div
              className="box"
              style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
            />
          )}
        </div>
      </main>
      <section className="panel top">
        <i className="brand">
          <Icon name="LayoutDashboard" />
        </i>
        <select
          onChangeCapture={(e) => e.currentTarget.blur()}
          title="Switch board"
          value={active}
          onChange={(e) => load(e.target.value)}
        >
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name || "Untitled"}
            </option>
          ))}
        </select>
        {btn("New board", "Plus", () => {
          modal = "New board";
          draw();
        })}
        <hr />
        {btn("Undo · ⌘Z", "Undo2", () => undo(), false, !past.length)}
        {btn("Redo · ⇧⌘Z", "Redo2", () => undo(true), false, !future.length)}
      </section>
      <section className="panel right">
        {status === "Retry save" ? (
          <button onClick={sync}>Retry save</button>
        ) : (
          <small>{status}</small>
        )}
        <hr />
        {btn(
          "Snap to grid",
          "Magnet",
          () => {
            snap = !snap;
            draw();
          },
          snap,
        )}
        {btn("Shortcuts · ?", "Keyboard", () => {
          modal = "Shortcuts";
          draw();
        })}
      </section>
      <section className="panel tools">
        {tools.map(([k, t, icon]) =>
          btn(
            `${t} · ${k.toUpperCase()}`,
            icon,
            () => tool(k),
            mode === k,
            !active,
          ),
        )}
      </section>
      <Actions />
      <section className="panel zoom">
        {btn("Zoom out", "Minus", () => zoom(cam.z * 0.8))}
        <button title="Reset zoom · 0" onClick={() => zoom(1)}>
          {Math.round(cam.z * 100)}%
        </button>
        {btn("Zoom in", "Plus", () => zoom(cam.z * 1.25))}
        <hr />
        {btn("Fit all · 1", "Scan", () => fit())}
      </section>
      {!items.length && (
        <div className="empty">
          {active ? "Double-click to add text or choose a tool" : status}
        </div>
      )}
      {(mode === "c" || first) && (
        <aside>
          {first
            ? "Choose a destination"
            : "Click two objects or drag between them"}
        </aside>
      )}
      {modal && <Dialog key={modal} />}
      {message && <aside className="toast">{message}</aside>}
    </>
  );
}
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

ReactDOM.createRoot(root).render(
  <NotionCustomBlock>
    <App />
  </NotionCustomBlock>,
);
