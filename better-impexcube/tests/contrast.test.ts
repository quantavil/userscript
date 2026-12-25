import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { markUnreadable } from "../src/contrast";

test("marks only unreadable text, in the direction that fixes it", async () => {
  const window = new Window();
  Object.assign(globalThis, {
    getComputedStyle: window.getComputedStyle.bind(window),
  });
  window.document.body.innerHTML = `
    <div style="background-color: rgb(20, 22, 27)">
      <textarea id="black" style="color: rgb(0, 0, 0)">Goods</textarea>
      <span id="readable" style="color: rgb(233, 236, 242)">Fine</span>
      <div style="background-color: rgb(255, 255, 255)">
        <span id="pale" style="color: rgb(233, 236, 242)">On white</span>
      </div>
      <div class="MSRS-RVC"><span id="report" style="color: rgb(0, 0, 0)">Report</span></div>
    </div>`;
  markUnreadable(window.document.body as unknown as HTMLElement);
  const ink = (id: string) =>
    window.document.getElementById(id)?.getAttribute("data-bic-ink");
  expect(ink("black")).toBe("light");
  expect(ink("readable")).toBeNull();
  expect(ink("pale")).toBe("dark");
  expect(ink("report")).toBeNull();
  await window.happyDOM.abort();
});
