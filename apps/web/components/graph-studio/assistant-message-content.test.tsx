// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AssistantMessageContent } from "./assistant-message-content";

afterEach(cleanup);

function message(text: string) {
  const { container } = render(<AssistantMessageContent text={text} />);
  return container.querySelector(".graph-assistant-message-content")!;
}

describe("authored assistant list markers", () => {
  it("keeps authored numbering through paragraph, unordered and ordered transitions", () => {
    const content = message("Before\ncontinuation\n- first\n* second\n7. seventh\n12) twelfth\nAfter\nShot 03: Preserve the action.\nScene 12: Keep the light.");

    expect(Array.from(content.children, child => child.tagName)).toEqual(["P", "UL", "OL", "P"]);
    expect(content.children[0].textContent).toBe("Before\ncontinuation");
    expect(Array.from(content.querySelectorAll("ul li"), item => item.textContent)).toEqual(["first", "second"]);
    expect(Array.from(content.querySelectorAll("ol li"), item => [item.getAttribute("value"), item.textContent]))
      .toEqual([["7", "seventh"], ["12", "twelfth"]]);
    expect(content.children[3].textContent).toBe("After\nShot 03: Preserve the action.\nScene 12: Keep the light.");
  });

  it.each(["0", "1", "2147483647"])("preserves native ordered value %s with both delimiters", number => {
    const content = message(`${number}. dot\n${number}) parenthesis`);

    expect(Array.from(content.querySelectorAll("ol li"), item => [item.getAttribute("value"), item.textContent]))
      .toEqual([[number, "dot"], [number, "parenthesis"]]);
  });

  it.each([
    "007. padded shot",
    "00) padded zero",
    "2147483648. outside native range",
    "99999999999999999999) preserve every digit",
    " 7. indented label",
    "  - nested-looking bullet",
    "-1. negative label",
    "+1. signed label",
    "1.",
    "Shot 03: keep the authored label",
  ])("keeps unsupported marker source literal: %s", text => {
    const content = message(text);

    expect(content.textContent).toBe(text);
    expect(content.querySelector("ul, ol, li")).toBeNull();
    expect(content.children[0].tagName).toBe("P");
  });

  it("flushes an unordered list at EOF without an extra paragraph", () => {
    const content = message("- one\n* two");

    expect(Array.from(content.children, child => child.tagName)).toEqual(["UL"]);
    expect(Array.from(content.querySelectorAll("li"), item => item.textContent)).toEqual(["one", "two"]);
  });

  it("keeps blank-line boundaries and trailing list-item whitespace", () => {
    const content = message("- first  \n\n7. second \n12) third  \n\nTail  ");

    expect(Array.from(content.children, child => child.tagName)).toEqual(["UL", "OL", "P"]);
    expect(Array.from(content.querySelectorAll("li"), item => item.textContent)).toEqual(["first  ", "second ", "third  "]);
    expect(content.children[2].textContent).toBe("Tail  ");
  });

  it("preserves CRLF source instead of normalizing it into recognized lists", () => {
    const text = "Intro  \r\n7. alpha \r\n12) beta\r\n\r\nTail  ";
    const content = message(text);

    expect(Array.from(content.children, child => child.tagName)).toEqual(["P", "P"]);
    expect(content.children[0].textContent).toBe("Intro  \r\n7. alpha \r\n12) beta\r");
    expect(content.children[1].textContent).toBe("Tail  ");
    expect(content.querySelector("li")).toBeNull();
  });

  it("keeps fenced marker-looking text literal between real lists", () => {
    const fence = "```text\n7. literal number\n- literal bullet\n```";
    const content = message(`- before\n\n${fence}\n12) after\nFinal paragraph`);

    expect(Array.from(content.children, child => child.tagName)).toEqual(["UL", "PRE", "OL", "P"]);
    expect(content.querySelector("pre")?.textContent).toBe(fence);
    expect(content.querySelectorAll("li")).toHaveLength(2);
    expect(content.querySelector("ol li")?.getAttribute("value")).toBe("12");
    expect(content.children[3].textContent).toBe("Final paragraph");
  });

  it("does not reinterpret markers in an unclosed literal fence at EOF", () => {
    const fence = "```text\n007. keep the digits\n- keep the bullet";
    const content = message(`7. before\n${fence}`);

    expect(Array.from(content.children, child => child.tagName)).toEqual(["OL", "PRE"]);
    expect(content.querySelector("pre")?.textContent).toBe(fence);
    expect(content.querySelectorAll("li")).toHaveLength(1);
    expect(content.querySelector("li")?.getAttribute("value")).toBe("7");
  });

  it.each(["", " ", "\n\t\n"])("retains the empty/blank fallback for %j", text => {
    const content = message(text);

    expect(Array.from(content.children, child => child.tagName)).toEqual(["P"]);
    expect(content.textContent).toBe(text);
  });
});

describe("authored assistant text and safe links", () => {
  it("preserves authored prose, hard line breaks and literal punctuation", () => {
    const text = "Keep Lens - 40mm and take 7. Preserve every word.\n  Shot 03 stays on this line with two leading spaces.";
    const content = message(text);
    expect(content.textContent).toBe(text);
    expect(content.querySelector("li")).toBeNull();
  });

  it("keeps inline and fenced code literal, including whitespace, emphasis markers and list-like lines", () => {
    const literal = "  **literal stars**  \n7. preserve this code line\n\n<script>literal only</script>";
    const fenced = ["```text", literal, "```"].join("\n");
    const content = message("Inline `**keep stars**` and `7. keep number`.\n\n" + fenced);
    expect(content.querySelector("pre")?.textContent).toBe(fenced);
    expect(content.querySelector("code")?.textContent).toBe("**keep stars**");
    expect(content.querySelector("strong")).toBeNull();
    expect(content.querySelector("li")).toBeNull();
    expect(content.querySelector("script")).toBeNull();
  });

  it("degrades headings, tables and nested-looking lists to readable source text without flattening structure", () => {
    const text = "# Unsupported heading\n\n| Field | Value |\n| --- | --- |\n| Lens | 40mm |\n\n  - Nested-looking line\n    - Keep this indentation";
    const content = message(text);
    expect(content.textContent).toContain("| Field | Value |\n| --- | --- |\n| Lens | 40mm |");
    expect(content.textContent).toContain("  - Nested-looking line\n    - Keep this indentation");
    expect(content.querySelector("h1,table,li")).toBeNull();
  });

  it("renders only explicit HTTP(S) links as accessible native links, without interpreting code or unsafe schemes", () => {
    message("[Media Studio](http://127.0.0.1:3000/graph-studio) and [Reference](https://example.test/docs?q=1&x=2).\n[Unsafe](javascript:alert(1)) [Data](data:text/html,hello) [Local](file:///private/test).\nInline `[Literal](https://example.test/literal)`.");
    const links = screen.getAllByRole("link", {name: /Media Studio|Reference/});
    expect(links.map(link => link.getAttribute("href"))).toEqual(["http://127.0.0.1:3000/graph-studio", "https://example.test/docs?q=1&x=2"]);
    expect(links.every(link => link.getAttribute("target") === "_blank" && link.getAttribute("rel")?.includes("noopener") && link.getAttribute("rel")?.includes("noreferrer"))).toBe(true);
    expect(screen.queryByRole("link", {name: /Unsafe|Data|Local|Literal/})).toBeNull();
  });

  it("keeps a full long creative prompt without truncation", () => {
    const prompt = "Keep camera action identity dialogue atmosphere and the exact geography. ".repeat(160) + "Exact ending: Now that’s a strong coffee.";
    const content = message("Shot 06: " + prompt);
    expect(content.querySelector("p")?.textContent).toBe("Shot 06: " + prompt);
  });

  it("keeps image syntax and numeric labels that cannot be represented faithfully as native markers literal", () => {
    const content = message("![Photo](https://example.test/photo.png)\n\n007. Preserve the padded label.\n99999999999999999999. Preserve every digit.");
    expect(content.textContent).toContain("![Photo](https://example.test/photo.png)");
    expect(content.textContent).toContain("007. Preserve the padded label.");
    expect(content.textContent).toContain("99999999999999999999. Preserve every digit.");
    expect(content.querySelector("a, img, li")).toBeNull();
  });

  it("retains balanced parentheses in an HTTP(S) destination and leaves more deeply nested destinations literal", () => {
    const nested = "[Nested](https://example.test/a((b)))";
    const content = message("[Function](https://en.wikipedia.org/wiki/Function_(mathematics))\n" + nested);
    expect(screen.getByRole("link", {name: "Function"}).getAttribute("href")).toBe("https://en.wikipedia.org/wiki/Function_(mathematics)");
    expect(content.textContent).toContain(nested);
    expect(screen.queryByRole("link", {name: "Nested"})).toBeNull();
  });
});
