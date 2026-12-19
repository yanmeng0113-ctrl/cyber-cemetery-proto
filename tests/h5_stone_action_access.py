"""Use throwaway local profiles only. Example: python tests/h5_stone_action_access.py --out /tmp/stone"""
import argparse
import functools
import json
import threading
from pathlib import Path

from wish_export import ROOT, Quiet, Server, expect, sync_playwright


def hit(page, selector):
    """No Playwright auto-scroll: ensure a real first-viewport tap would reach this button."""
    sample = page.locator(selector).evaluate("""el => {
      const r = el.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2;
      return {top:r.top,bottom:r.bottom,whole:r.top>=0 && r.bottom<=innerHeight &&
        r.left>=0 && r.right<=innerWidth,hit:el.contains(document.elementFromPoint(x,y))};
    }""")
    assert sample["whole"] and sample["hit"], (selector, sample)
    return sample


def journey(browser, url, out, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=width < 600,
                              has_touch=width < 600, reduced_motion="reduce", service_workers="block")
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url)
              and r.request.method in ("GET", "HEAD") else r.abort())
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(35000)
    records = {}
    click = page.tap if width < 600 else page.click
    def shot(name):
        page.screenshot(path=out / f"{width}-{name}.png")
    page.goto(url)
    click("#btnTitleMain")
    click(".avCard")
    click("#btnFirstPlot")
    expect(page.locator("#btnRegHere")).to_be_visible(timeout=45000)
    records["empty stone"] = hit(page, "#btnRegHere")
    click("#btnRegHere")
    expect(page.locator("#regStatus")).to_have_value("memorial")
    records["appearance"] = hit(page, "#regAppearance summary")
    click("#regAppearance summary")
    expect(page.locator("#regAppearance")).to_have_attribute("open", "")
    click("#regAppearance summary")
    page.fill("#regName", "测试小星")
    click("#btnRegister")
    expect(page.locator("#btnSkipCer")).to_be_visible()
    records["ceremony"] = page.evaluate("""() => {
      let blobs = 0, halos = 0, icons = 0;
      const prevBlob = drawBlobs, arc = btx.arc, image = ctx.drawImage;
      try {
        drawBlobs = (...a) => { blobs++; return prevBlob(...a); };
        btx.arc = function(...a){ if(a[2]===17)halos++; return arc.apply(this,a); };
        ctx.drawImage = function(...a){ if(a[0] === ATLAS_ITEMS)icons++; return image.apply(this,a); };
        draw(); return {blobs,halos,icons,available:pickups.length};
      } finally {drawBlobs=prevBlob;btx.arc=arc;ctx.drawImage=image;}
    }""")
    assert records["ceremony"]["available"] > 0
    assert all(records["ceremony"][x] == 0 for x in ("blobs","halos","icons"))
    shot("ceremony")
    click("#btnSkipCer")
    click("#btnFirstCandleSkip")
    expect(page.locator("#btnEnter")).to_be_visible()
    page.evaluate("scrollTo(0,0)")
    records["enter"] = hit(page, "#btnEnter")
    records["guide"] = hit(page, "#btnGuide")
    shot("stone")
    click("#btnGuide")
    expect(page.locator("#btnEnter")).to_be_visible()
    click("#btnEnter")
    page.wait_for_function("houseEl.dataset.roomReady === 'true'")
    click("#btnLeave")
    click("#btnDrawer")
    click("#btnBlessGo")
    page.locator("#btnRouteEnter").wait_for(state="visible",timeout=90000)
    click("#btnRouteEnter")
    click("#wishPickerSummary")
    page.evaluate("scrollTo(0,0)")
    records["light"] = hit(page, "#btnIncense")
    records["leave"] = hit(page, "#btnBlessLeave")
    shot("wish")
    click("#btnBlessLeave")
    expect(page.locator("#blessRoom")).to_be_hidden()
    assert not errors, errors
    (out / f"{width}.json").write_text(json.dumps(records, indent=2))
    ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--chromium", help="optional local Chromium executable")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    server = Server(("127.0.0.1",0),functools.partial(Quiet,directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(**({"executable_path":args.chromium} if args.chromium else {"channel":"chrome"}))
            for size in ((375,667),(1280,800)):
                journey(browser, f"http://127.0.0.1:{server.server_port}/", args.out, *size)
            browser.close()
            print("PASS 2 isolated registrations, post-ceremony stone controls, wish-room actions")
    finally:
        server.shutdown()
        server.server_close()
