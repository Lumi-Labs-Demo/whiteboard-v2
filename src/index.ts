import { Worker } from "@notionhq/workers";
const worker = new Worker();
export default worker;
worker.customBlock("canvas", {
  path: "./blocks/canvas",
  command: "npx vite build",
  output: "dist",
  name: "Flow Canvas",
  description: "Draw diagrams and connect Notion pages",
  version: 1,
  slashCommand: "flow-canvas",
  icon: { type: "emoji", emoji: "🎨" },
  dataSources: {
    boards: {
      name: "Whiteboards",
      properties: {
        board: { type: "title", name: "Board" },
        canvas: { type: "rich_text", name: "Canvas" },
      },
    },
  },
  grants: [
    { action: "page.read", resource: "workspace" },
    { action: "page.update", resource: "data_source:boards" },
    { action: "page.insert", resource: "data_source:boards" },
  ],
});
