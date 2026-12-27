import { expect, it } from "vitest";
import { searchTree, visibleNodes } from "./tree";

it("reveals matching files in loaded folders without changing their saved expansion", () => {
  const child = { name: "PECA.stl", path: "/a/PECA.stl", isDir: false };
  const tree = [
    { name: "a", path: "/a", isDir: true, expanded: false, children: [child] },
    { name: "b", path: "/b", isDir: true }
  ];
  expect(visibleNodes(searchTree(tree, " peca ")).map(n => n.name)).toEqual(["a", "PECA.stl"]);
  expect(searchTree(tree, "other")).toEqual([]);
  expect(searchTree(tree, "")).toBe(tree);
  expect(tree[0].expanded).toBe(false);
});
