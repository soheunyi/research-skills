// Optional integration test. Install Playwright and Chromium outside the app.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
/**
 * Real pointer input against a map saved before notes had sizes.
 * Uses its own temporary project, so it cannot touch the first test or any user map.
 */
async function pointerTests() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "rm-pointer-"));
  const map = path.join(folder, "map.md");
  const record = (id, x, y, text) =>
    `\n<!-- rm:${JSON.stringify({ id, x, y, color: "", group: null, files: [], history: [] })} -->\n${text}\n`;
  const long =
    "# Alpha\nA paragraph with **bold** words that wraps over a few lines, " +
    "with $x^2 + y^2$ inline.\n\n$$a + b + c + d + e + f + g + h + i + j + k = \\frac{1}{2}$$";
  const seed =
    '# Research map\n\n<!-- rm:{"edges":[{"from":"a","to":"b"}],"view":{"x":0,"y":0,"zoom":1}} -->\n' +
    record("a", 80, 200, long) +
    record("b", 560, 220, "Beta") +
    record("c", 560, 480, "Gamma");
  fs.writeFileSync(map, seed);
  const server = spawn(
    "python3",
    ["research_manager.py", folder, "--no-browser", "--canvas", map],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser,
    step = "start";
  try {
    const url = (await once(server.stdout, "data"))[0]
      .toString()
      .match(/http:\/\/127.0.0.1:\d+/)[0];
    browser = await chromium.launch({
      channel: process.env.CHANNEL || undefined,
    });
    const page = await browser.newPage({
      viewport: { width: 1340, height: 830 },
    });
    page.setDefaultTimeout(2800);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(url);
    const { mouse, keyboard } = page;
    const cdp = await page.context().newCDPSession(page);
    const $ = (s) => page.locator(s);
    const card = (id) => $(`[data-note-id="${id}"]`);
    await card("c").waitFor();
    await page.evaluate(() => document.fonts.ready);
    const stage = await $(".rc-stage").boundingBox();

    /** Stored geometry in canvas units, and the box on screen. */
    const at = (id) =>
      card(id).evaluate((n) => ({
        x: parseFloat(n.style.left),
        y: parseFloat(n.style.top),
        w: n.offsetWidth,
        h: n.offsetHeight,
      }));
    const screen = async (id) => {
      const r = await card(id).boundingBox();
      return { ...r, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
    };
    /** Press, move and release. One step is a flick with nothing in between. */
    const drag = async (x, y, dx, dy, steps = 1) => {
      await mouse.move(x, y);
      await mouse.down();
      await mouse.move(x + dx, y + dy, { steps });
      await mouse.up();
    };
    const near = (actual, expected, message, slack = 2) =>
      assert.ok(
        Math.abs(actual - expected) <= slack,
        `${message}: ${actual} is not near ${expected}`,
      );
    /** A point on a resize handle's outer half, which only the handle covers. */
    const handle = async (id, edge) => {
      const r = await card(id).locator(`[data-resize="${edge}"]`).boundingBox();
      const f = (low, high) => (edge.includes(low) ? 2 : high);
      return [
        edge.includes("e")
          ? r.x + r.width - 2
          : edge.includes("w")
            ? r.x + f("w", 0)
            : r.x + r.width / 4,
        edge.includes("s")
          ? r.y + r.height - 2
          : edge.includes("n")
            ? r.y + f("n", 0)
            : r.y + r.height / 4,
      ];
    };
    const resize = async (id, edge, dx, dy, steps = 5) =>
      drag(...(await handle(id, edge)), dx, dy, steps);
    const deselect = async () => {
      await keyboard.press("Escape");
      assert.equal(await $(".rc-note.is-selected").count(), 0);
    };
    const saved = async () => {
      await page.waitForTimeout(450);
      await page.waitForFunction(
        () => document.getElementById("saved").textContent === "Saved",
      );
      return Object.fromEntries(
        fs
          .readFileSync(map, "utf8")
          .split("<!-- rm:")
          .slice(2)
          .map((block) => JSON.parse(block.split(" -->\n")[0]))
          .map((note) => [note.id, note]),
      );
    };
    const counts = async (notes, edges) => {
      assert.equal(await $(".rc-note").count(), notes, "number of notes");
      assert.equal(await $(".rc-edge").count(), edges, "number of edges");
    };

    step = "old map opens unchanged";
    assert.deepEqual(
      [(await at("a")).w, (await at("b")).w, (await at("b")).x],
      [288, 288, 560],
    );
    assert.equal(fs.readFileSync(map, "utf8"), seed);

    step = "first press drags from anywhere on a note";
    for (const [px, py] of [
      [0.5, 0.5],
      [0.05, 0.1],
      [0.95, 0.9],
      [0.5, 0.06],
      [0.06, 0.5],
      [0.94, 0.5],
      [0.2, 0.18],
    ]) {
      await deselect();
      const [before, r] = [await at("a"), await screen("a")];
      await drag(r.x + r.width * px, r.y + r.height * py, 40, 30);
      const after = await at("a");
      assert.deepEqual(
        [after.x - before.x, after.y - before.y, after.w, after.h],
        [40, 30, before.w, before.h],
        `drag from ${px}, ${py}`,
      );
      await keyboard.press("Control+z");
    }
    assert.deepEqual([(await at("a")).x, (await at("a")).y], [80, 200]);
    await counts(3, 1);

    step = "a flick straight onto other controls keeps the note";
    for (const [selector, dx] of [
      [".tools", 0],
      ["#sidebar", 0],
      [".top", 0],
    ]) {
      await deselect();
      const [before, r] = [await at("b"), await screen("b")];
      const over = await $(selector).boundingBox();
      const to = [over.x + over.width / 2 + dx, over.y + over.height / 2];
      await drag(r.cx, r.cy, to[0] - r.cx, to[1] - r.cy);
      const after = await at("b");
      near(after.x - before.x, to[0] - r.cx, `x over ${selector}`);
      near(after.y - before.y, to[1] - r.cy, `y over ${selector}`);
      await keyboard.press("Control+z");
      assert.deepEqual(await at("b"), before);
    }

    step = "release beyond the last reported move";
    {
      await deselect();
      const [before, r] = [await at("b"), await screen("b")];
      const send = (type, x, y, buttons) =>
        cdp.send("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          buttons,
          button: type === "mouseMoved" ? "none" : "left",
          clickCount: 1,
        });
      await send("mousePressed", r.cx, r.cy, 1);
      await send("mouseReleased", r.cx - 60, r.cy + 50, 0);
      let after = await at("b");
      assert.deepEqual([after.x - before.x, after.y - before.y], [-60, 50]);

      step = "a release the page never saw";
      await send("mousePressed", r.cx - 60, r.cy + 50, 1);
      await send("mouseMoved", r.cx - 50, r.cy + 60, 1);
      await send("mouseMoved", r.cx + 100, r.cy + 160, 0);
      after = await at("b");
      assert.deepEqual([after.x - before.x, after.y - before.y], [-50, 60]);
      assert.equal(await $(".rc-stage[data-gesture]").count(), 0);
      await send("mouseReleased", r.cx + 100, r.cy + 160, 0);
      const now = await screen("b");
      await drag(now.cx, now.cy, 50, -60);
      assert.deepEqual(await at("b"), before);
    }

    step = "lost capture does not drop the note";
    {
      const [before, r] = [await at("b"), await screen("b")];
      await page.evaluate(() =>
        addEventListener(
          "pointerdown",
          (e) => (window.pointer = e.pointerId),
          true,
        ),
      );
      await mouse.move(r.cx, r.cy);
      await mouse.down();
      await mouse.move(r.cx + 30, r.cy + 10);
      await $(".rc-stage").evaluate((n) =>
        n.releasePointerCapture(window.pointer),
      );
      await mouse.move(r.cx + 60, r.cy + 20);
      await mouse.move(r.cx + 90, r.cy + 30);
      await mouse.up();
      const after = await at("b");
      assert.deepEqual([after.x - before.x, after.y - before.y], [90, 30]);

      step = "Escape cancels a drag";
      const s = await screen("b");
      await mouse.move(s.cx, s.cy);
      await mouse.down();
      await mouse.move(s.cx - 90, s.cy + 80, { steps: 3 });
      await keyboard.press("Escape");
      await mouse.move(s.cx - 10, s.cy + 8);
      await mouse.up();
      assert.deepEqual(await at("b"), after);
      await keyboard.press("Control+z");
      assert.deepEqual(await at("b"), before);
      await counts(3, 1);
    }

    step = "the toolbar stays off the note and out of the drag";
    {
      await card("a").click();
      const [bar, r] = [
        await $(".rc-toolbar").boundingBox(),
        await screen("a"),
      ];
      assert.ok(
        bar.y + bar.height <= r.y || bar.y >= r.y + r.height,
        "toolbar covers its note",
      );
      const b = await screen("b");
      await mouse.move(b.cx, b.cy);
      await mouse.down();
      assert.equal(await $(".rc-toolbar").isVisible(), false);
      await mouse.move(b.cx + 20, b.cy);
      assert.equal(await $(".rc-toolbar").isVisible(), false);
      await mouse.up();
      assert.equal(await $(".rc-toolbar").isVisible(), true);
      await keyboard.press("Control+z");
      // Near the top there is no room above, so it must go below or beside.
      const top = await screen("b");
      await drag(top.cx, top.cy, 0, stage.y + 70 - top.y, 4);
      const [low, moved] = [
        await $(".rc-toolbar").boundingBox(),
        await screen("b"),
      ];
      assert.ok(low.y >= moved.y + moved.height, "toolbar covers a high note");
      await keyboard.press("Control+z");
    }

    step = "wheel pans, pinch zooms at the pointer";
    {
      await deselect();
      const r = await screen("c");
      await mouse.move(r.cx, r.cy);
      await mouse.wheel(-35, -45);
      await page.waitForTimeout(60);
      let now = await screen("c");
      near(now.x - r.x, 35, "pan x");
      near(now.y - r.y, 45, "pan y");
      await mouse.move(r.cx, r.cy);
      // Over the floating controls too, which are not inside the canvas.
      const zoomBar = await $(".zoom").boundingBox();
      await mouse.move(zoomBar.x + 30, zoomBar.y + 15);
      await mouse.wheel(35, 45);
      await page.waitForTimeout(60);
      now = await screen("c");
      near(now.x, r.x, "pan back x");
      near(now.y, r.y, "pan back y");
      const pinch = (x, y, deltaY) =>
        cdp.send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x,
          y,
          deltaX: 0,
          deltaY,
          modifiers: 2,
        });
      await pinch(r.x + 20, r.y + 20, 20);
      await page.waitForTimeout(60);
      now = await screen("c");
      const scale = Math.exp(-0.2);
      near(now.width, r.width * scale, "pinch scale");
      near(now.x + 20 * scale, r.x + 20, "pinch anchor x");
      near(now.y + 20 * scale, r.y + 20, "pinch anchor y");
      await pinch(zoomBar.x + 30, zoomBar.y + 15, -20);
      await page.waitForTimeout(60);
      near((await screen("c")).width, r.width, "pinch over controls");
      assert.equal(await page.evaluate(() => visualViewport.scale), 1);
      await keyboard.press("0");
      await counts(3, 1);
    }

    step = "Space-drag pans without changing the selection";
    {
      await card("b").click();
      const [before, r] = [await at("b"), await screen("b")];
      await keyboard.down("Space");
      await drag(r.cx, r.cy, 30, 25);
      await keyboard.up("Space");
      const now = await screen("b");
      near(now.x - r.x, 30, "space pan");
      assert.deepEqual(await at("b"), before);
      assert.equal(await $(".rc-note.is-selected").count(), 1);
      await keyboard.press("Space");
      assert.equal(await $(".rc-note.is-selected").count(), 0);
      await keyboard.press("Space");
      await mouse.wheel(30, 25);
      await page.waitForTimeout(60);
    }

    step = "handles are visible on hover and apart from connectors";
    {
      await deselect();
      await card("a").hover();
      await page.waitForTimeout(200);
      const seen = await card("a").evaluate((n) =>
        [...n.querySelectorAll(".rc-resize")].map((h) => {
          const r = h.getBoundingClientRect();
          return {
            opacity: getComputedStyle(h, "::before").opacity,
            thin: Math.min(r.width, r.height),
            clear: [...n.querySelectorAll(".rc-handle")].every((c) => {
              const b = c.getBoundingClientRect();
              return (
                b.left >= r.right ||
                b.right <= r.left ||
                b.top >= r.bottom ||
                b.bottom <= r.top
              );
            }),
          };
        }),
      );
      assert.equal(seen.length, 8);
      for (const h of seen) {
        assert.equal(h.opacity, "1");
        assert.ok(h.thin >= 10.9, `handle is ${h.thin}px thick`);
        assert.ok(h.clear, "a handle overlaps a connector");
      }
    }

    step = "resize wider, narrower, taller and shorter";
    {
      const before = await at("a");
      const line = () => $(".rc-line").first().getAttribute("d");
      const link = await line();
      await resize("a", "e", 150, 0);
      const wide = await at("a");
      near(wide.w, before.w + 150, "wider");
      assert.ok(wide.h < before.h, "text reflows in a wider note");
      assert.deepEqual([wide.x, wide.y], [before.x, before.y]);
      assert.notEqual(await line(), link, "the edge follows the new size");
      await resize("a", "s", 0, 120);
      const tall = await at("a");
      near(tall.h, wide.h + 120, "taller");
      await resize("a", "se", -900, -900);
      const small = await at("a");
      assert.equal(small.w, 140, "minimum width");
      assert.ok(small.h > before.h, "a narrow note grows to fit its text");
      const overflow = await card("a").evaluate(
        (n) =>
          n.querySelector(".rc-chips").previousElementSibling.offsetTop +
            n.querySelector(".rc-body").offsetHeight >
          n.clientHeight,
      );
      assert.equal(overflow, false, "text stays inside the note");
      const stored = (await saved()).a;
      assert.equal(stored.width, 140);
      assert.equal("height" in stored, false, "height returned to automatic");
      for (let i = 0; i < 3; i++) await keyboard.press("Control+z");
      assert.deepEqual(await at("a"), before);
      assert.equal("width" in (await saved()).a, false);
      await keyboard.press("Control+Shift+z");
      assert.deepEqual(await at("a"), wide);
      await keyboard.press("Control+z");
    }

    step = "every edge keeps the opposite side in place";
    for (const edge of ["n", "e", "s", "w", "ne", "se", "sw", "nw"]) {
      const before = await at("c");
      const dx = edge.includes("e") ? 60 : edge.includes("w") ? -60 : 0;
      const dy = edge.includes("s") ? 70 : edge.includes("n") ? -70 : 0;
      await card("c").hover();
      await resize("c", edge, dx, dy);
      const after = await at("c");
      near(after.w, before.w + Math.abs(dx), `${edge} width`);
      near(after.h, before.h + Math.abs(dy), `${edge} height`);
      near(after.x, before.x + Math.min(dx, 0), `${edge} x`);
      near(after.y, before.y + Math.min(dy, 0), `${edge} y`);
      await keyboard.press("Control+z");
      assert.deepEqual(await at("c"), before);
    }
    await counts(3, 1);

    step = "Escape cancels a resize, double-click restores automatic size";
    {
      const before = await at("c");
      const [x, y] = await handle("c", "se");
      await mouse.move(x, y);
      await mouse.down();
      await mouse.move(x + 80, y + 90, { steps: 3 });
      assert.ok((await at("c")).w > before.w);
      await keyboard.press("Escape");
      await mouse.up();
      assert.deepEqual(await at("c"), before);
      await resize("c", "se", 80, 90);
      await mouse.dblclick(...(await handle("c", "se")));
      assert.deepEqual(await at("c"), before);
      assert.equal(await $(".rc-input").count(), 0);
      await keyboard.press("Alt+Shift+ArrowRight");
      await keyboard.press("Alt+Shift+ArrowDown");
      const keyed = await at("c");
      assert.deepEqual([keyed.w, keyed.h], [before.w + 20, before.h + 20]);
      await keyboard.press("Control+z");
      await keyboard.press("Control+z");
      assert.deepEqual(await at("c"), before);
    }

    step = "sizes, moves and wheel at other zoom levels";
    for (const clicks of [-3, 3]) {
      await deselect();
      for (let i = 0; i < Math.abs(clicks); i++)
        await $(clicks < 0 ? "#minus" : "#plus").click();
      const zoom = 1.2 ** clicks;
      let r = await screen("c");
      await mouse.move(stage.x + 400, stage.y + 300);
      await mouse.wheel(r.x - stage.x - 150, r.y - stage.y - 300);
      await page.waitForTimeout(80);
      await card("c").click();
      const before = await at("c");
      r = await screen("c");
      near(r.width, before.w * zoom, "zoomed width");
      await drag(r.cx, r.cy, 60, -48);
      let after = await at("c");
      near(after.x - before.x, 60 / zoom, "zoomed move x");
      near(after.y - before.y, -48 / zoom, "zoomed move y");
      await resize("c", "se", 60, 66);
      const grown = await at("c");
      near(grown.w - after.w, 60 / zoom, "zoomed resize width");
      near(grown.h - after.h, 66 / zoom, "zoomed resize height");
      // Scrolling in the middle of a drag keeps the note under the pointer.
      r = await screen("c");
      await mouse.move(r.cx, r.cy);
      await mouse.down();
      await mouse.move(r.cx - 20, r.cy, { steps: 2 });
      await mouse.wheel(0, 50);
      await page.waitForTimeout(80);
      const now = await screen("c");
      near(now.x, r.x - 20, "scrolled drag x");
      near(now.y, r.y, "scrolled drag y");
      await mouse.up();
      await mouse.wheel(0, -50);
      await page.waitForTimeout(80);
      for (let i = 0; i < 3; i++) await keyboard.press("Control+z");
      assert.deepEqual(await at("c"), before);
      await keyboard.press("1");
      await keyboard.press("0");
    }

    step = "tiny notes can still be dragged when zoomed far out";
    {
      await deselect();
      for (let i = 0; i < 8; i++) await $("#minus").click();
      const [before, r] = [await at("b"), await screen("b")];
      assert.ok(r.height < 14);
      await drag(r.cx, r.cy, 20, 15);
      const after = await at("b");
      assert.ok(after.x > before.x + 50 && after.w === before.w);
      await keyboard.press("Control+z");
      await keyboard.press("0");
      await keyboard.press("1");
      await keyboard.press("0");
    }

    step = "groups move together and follow a resize";
    {
      await deselect();
      await card("b").click();
      await card("c").click({ modifiers: ["Shift"] });
      await $("#group").click();
      await deselect();
      const [b, c, r] = [await at("b"), await at("c"), await screen("b")];
      await drag(r.cx, r.cy, -40, 10);
      assert.equal((await at("b")).x, b.x - 40);
      assert.equal((await at("c")).x, c.x - 40);
      const frame = () => $(".rc-group").evaluate((n) => n.offsetWidth);
      const width = await frame();
      await resize("c", "e", 100, 0);
      near((await at("c")).w, c.w + 100, "group member width");
      near(await frame(), width + 100, "group frame width");
      assert.equal((await at("b")).w, b.w);
      for (let i = 0; i < 3; i++) await keyboard.press("Control+z");
      assert.equal(await $(".rc-group").count(), 0);
      assert.deepEqual([await at("b"), await at("c")], [b, c]);
    }

    step = "connectors connect and do not move or resize";
    {
      await deselect();
      const before = await at("b");
      await card("b").hover();
      const dot = await card("b")
        .locator(".rc-handle[data-side=bottom]")
        .boundingBox();
      const c = await screen("c");
      const [x, y] = [dot.x + dot.width / 2, dot.y + dot.height / 2];
      await drag(x, y, c.cx - x, c.cy - y, 3);
      await counts(3, 2);
      assert.deepEqual(await at("b"), before);
      await keyboard.press("Control+z");
      await counts(3, 1);
    }

    step = "text selection, grip and resize while editing";
    {
      await card("b").dblclick();
      const input = $(".rc-input");
      await input.fill("Beta has some more words now");
      const before = await at("b");
      const t = await input.boundingBox();
      await drag(t.x + 4, t.y + 10, 90, 2, 6);
      const picked = await input.evaluate((i) => [
        i.selectionStart,
        i.selectionEnd,
      ]);
      assert.ok(picked[1] - picked[0] > 4, "dragging in the text selects it");
      assert.deepEqual(await at("b"), before);
      const grip = card("b").locator(".rc-grip");
      assert.equal(await grip.innerText(), "Move");
      const g = await grip.boundingBox();
      assert.ok(g.height >= 24 && g.width >= 80);
      await drag(g.x + g.width / 2, g.y + g.height / 2, -70, 40);
      const after = await at("b");
      assert.deepEqual([after.x - before.x, after.y - before.y], [-70, 40]);
      await resize("b", "se", 90, 80);
      const grown = await at("b");
      near(grown.w, after.w + 90, "width while editing");
      near(grown.h, after.h + 80, "height while editing");
      assert.deepEqual(
        await input.evaluate((i) => [
          document.activeElement === i,
          i.selectionStart,
          i.selectionEnd,
        ]),
        [true, ...picked],
      );
      assert.ok((await input.boundingBox()).height > t.height + 60);
      await keyboard.press("Escape");
      near((await at("b")).h, grown.h, "height after editing");
      const stored = (await saved()).b;
      assert.deepEqual([stored.width, stored.height], [grown.w, grown.h]);
      await page.reload();
      await card("b").waitFor();
      assert.deepEqual(await at("b"), grown);
    }

    step = "an input method keeps its text and never deletes the note";
    {
      await card("c").dblclick();
      const input = $(".rc-input");
      await input.press("End");
      const compose = (text) =>
        cdp.send("Input.imeSetComposition", {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
      await compose("한");
      const before = await at("c");
      const g = await card("c").locator(".rc-grip").boundingBox();
      await drag(g.x + 20, g.y + 12, 30, 20, 3);
      assert.equal((await at("c")).x, before.x + 30);
      assert.equal(await input.count(), 1);
      await cdp.send("Input.insertText", { text: "한" });
      await compose("글");
      const b = await screen("b");
      await drag(b.cx, b.cy, 0, -30, 2);
      assert.equal(await input.count(), 0);
      const body = await card("c").locator(".rc-body").innerText();
      assert.ok(body.startsWith("Gamma") && body.includes("한글"), body);
      await counts(3, 1);
    }

    step = "an empty note leaves nothing behind";
    {
      await deselect();
      const [x, y] = [stage.x + 120, stage.y + stage.height - 130];
      await mouse.click(x, y);
      assert.equal(await $(".rc-input").count(), 1);
      const g = await $(".is-editing .rc-grip").boundingBox();
      await drag(g.x + 20, g.y + 12, 50, -20, 3);
      assert.equal(Object.keys(await saved()).length, 3, "empty note on disk");
      await keyboard.press("Escape");
      await counts(3, 1);
      const before = await at("b");
      await keyboard.press("Control+z");
      await counts(3, 1);
      assert.notDeepEqual(await at("b"), before, "undo skips the empty note");
      await keyboard.press("Control+Shift+z");
      assert.deepEqual(await at("b"), before);
      // Dragging across blank canvas selects. It does not write.
      await deselect();
      await drag(x, y, 60, 40, 3);
      await counts(3, 1);
      await keyboard.press("Backspace");
      await counts(3, 1);
    }
    step = "tidy clears an arrow, and one undo restores every note";
    {
      await deselect();
      const [a, b] = [await at("a"), await at("b")];
      const c = await screen("c");
      // Put the third note across the arrow, covering part of both others.
      const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const from = await at("c");
      const zoom = c.width / from.w;
      await drag(c.cx, c.cy, (x - from.x) * zoom, (y - from.y) * zoom, 4);
      await deselect();
      const all = async () => [await at("a"), await at("b"), await at("c")];
      const before = await all();
      const covered = (notes) =>
        notes.some((n, i) =>
          notes
            .slice(i + 1)
            .some(
              (m) =>
                n.x < m.x + m.w &&
                m.x < n.x + n.w &&
                n.y < m.y + m.h &&
                m.y < n.y + n.h,
            ),
        );
      assert.ok(covered(before));
      await $("#tidy").click();
      await page.waitForTimeout(500);
      const tidied = await all();
      assert.ok(!covered(tidied));
      const disk = await saved();
      assert.deepEqual(
        ["a", "b", "c"].map((id) => [disk[id].x, disk[id].y]),
        tidied.map((n) => [n.x, n.y]),
      );
      await $("#tidy").click();
      await page.waitForTimeout(500);
      assert.deepEqual(await all(), tidied, "a second run changes nothing");
      await $("#undo").click();
      assert.deepEqual(await all(), before);
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS: old maps, first-press and fast drags, lost release and capture, toolbar, pan and zoom, resize, groups, edges, editing grip, IME, empty notes, saved sizes, tidy",
    );
  } catch (e) {
    console.error(`FAILED STEP: ${step}`);
    throw e;
  } finally {
    if (browser) await browser.close();
    server.kill();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

(async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "rm-browser-"));
  const history = path.join(folder, "project-history");
  fs.mkdirSync(history);
  const name = "2026-01-01_attention.md";
  const source =
    "---\ndate: 2026-01-01\nsignificance: major\n---\n# Test observation\nOriginal text";
  fs.writeFileSync(path.join(history, name), source);
  fs.writeFileSync(path.join(folder, "example.txt"), "file");
  const map = path.join(folder, "map.md");
  const server = spawn(
    "python3",
    ["research_manager.py", folder, "--no-browser", "--canvas", map],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser, page;
  try {
    const url = (await once(server.stdout, "data"))[0]
      .toString()
      .match(/http:\/\/127.0.0.1:\d+/)[0];
    browser = await chromium.launch({
      channel: process.env.CHANNEL || undefined,
    });
    page = await browser.newPage({ viewport: { width: 1340, height: 830 } });
    page.setDefaultTimeout(2800);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!r.url().startsWith(url)) errors.push(r.url());
    });
    await page.goto(url);
    await page.waitForSelector("#empty");
    await page.waitForSelector(".record");
    const $ = (s) => page.locator(s),
      click = (s) => $(s).click();
    assert.equal(await $(".record").count(), 1);
    await click("[data-level=minor]");
    assert.equal(await $(".record").count(), 0);
    await click("[data-level=major]");
    assert.equal(await $(".record").count(), 1);
    const stage = await $(".rc-stage").boundingBox();
    await page.mouse.click(stage.x + 120, stage.y + 160);
    const input = $(".rc-input");
    await input.fill(
      '# 질문\n**bold** $x^2$\n$$\\frac{1}{2}$$\n<img src="https://example.invalid/a.png">\nother',
    );
    await input.evaluate((i) =>
      i.setSelectionRange(i.value.length - 5, i.value.length),
    );
    await input.press("Control+Shift+Enter");
    assert.equal(await $(".rc-note").count(), 2);
    assert.equal(await $(".rc-body .katex").count(), 2);
    assert.equal(await $(".rc-body img").count(), 0);
    const notes = $(".rc-note"),
      first = notes.first(),
      second = notes.last();
    await first.hover();
    await first.locator(".rc-handle[data-side=right]").click();
    await second.click();
    assert.equal(await $(".rc-edge").count(), 1);
    await first.click();
    await second.click({ modifiers: ["Shift"] });
    await click("#group");
    assert.equal(await $(".rc-group").count(), 1);
    await click("#ungroup");
    assert.equal(await $(".rc-group").count(), 0);
    await click("#undo");
    assert.equal(await $(".rc-group").count(), 1);
    await click("#redo");
    await first.click();
    await $("#filter").fill("observation");
    await click(".record");
    await click("#attach");
    assert.equal(await first.locator("[data-kind=history]").count(), 1);
    await click("#file");
    await $("#file-path").fill("example.txt");
    await click("#path-form button");
    await first.locator("[data-kind=files]").waitFor();
    assert.equal(await first.locator("[data-kind=files]").count(), 1);
    await click("#plus");
    await page.waitForTimeout(900);
    assert.equal(await $("#saved").textContent(), "Saved");
    const before = fs.readFileSync(map, "utf8");
    assert.ok(before.includes("질문") && before.includes(name));
    await page.reload();
    await first.waitFor();
    assert.equal(await notes.count(), 2);
    assert.equal(await $("#percent").textContent(), "120%");
    assert.equal(await $(".rc-edge").count(), 1);
    await click(".rc-chip[data-kind=history] .rc-chip-open");
    await $("#entry h1").waitFor();
    assert.equal(await $("#entry h1").textContent(), "Test observation");
    assert.equal(fs.readFileSync(path.join(history, name), "utf8"), source);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: local-only rendering, Korean and math, split, connect, groups, undo/redo, history search, attachments, save and reload",
    );
  } catch (e) {
    if (page)
      console.log((await page.locator("body").innerText()).slice(0, 500));
    throw e;
  } finally {
    if (browser) await browser.close();
    server.kill();
    fs.rmSync(folder, { recursive: true, force: true });
  }
  await pointerTests();
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
