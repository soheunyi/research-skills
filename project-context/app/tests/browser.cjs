// Optional integration test. Install Playwright and Chromium outside the app.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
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
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
