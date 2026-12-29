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

it("combines folder and file terms with exact formats and button selections", () => {
  const files = ["Fíre.STL", "fire.obj", "stl fire.3mf"].map(name => ({name, path: name, isDir: false}));
  const tree = [{name: "Dragões", path: "/d", isDir: true, children: [
    {name: "Models", path: "/d/m", isDir: true, children: files}
  ]}];
  const matches = (text: string, formats?: string[]) =>
    visibleNodes(searchTree(tree, text, formats)).filter(n => !n.isDir);
  expect(matches("fire dragoes .stl obj")).toEqual(files.slice(0, 2));
  expect(matches("dragões")).toEqual(files);
  expect(matches("", ["obj", "3mf"])).toEqual(files.slice(1));
  expect(matches("stl", ["obj"])).toEqual([]);
});
