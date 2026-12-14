"""First visit can be declined. Check the actual touch flow on a small screen.
Run python -B tests/h5_first_visit.py --out ../first-visit
"""
import argparse
import functools
import threading
from pathlib import Path
from wish_export import Server, Quiet, ROOT, expect, sync_playwright


def scene(browser, url, out):
    errors = []
    ctx = browser.new_context(viewport={"width": 320, "height": 568},
                              timezone_id="Asia/Shanghai", has_touch=True,
                              is_mobile=True, reduced_motion="reduce", service_workers="block")
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((url, "blob:", "data:"))
              and r.request.method in ("GET", "HEAD") else r.abort())
    p = ctx.new_page()
    p.on("pageerror", lambda exc: errors.append(str(exc)))
    p.set_default_timeout(18000)
    p.goto(url, wait_until="domcontentloaded")

    def snap(key):
        p.screenshot(path=out / f"{key}.png", animations="disabled")

    def owned():
        return p.evaluate("""() => {
          const s=JSON.parse(localStorage.getItem('cyberCemeteryProtoV1'));
          return (s?.pets||[]).filter(pet=>pet.mine || pet.id===s.myPetId);
        }""")

    def direct_hit(selector):
        el = p.locator(selector)
        expect(el).to_be_visible()
        assert el.evaluate("""el=>{
          const r = el.getBoundingClientRect();
          return r.width>=44 && r.height>=44 && r.left>=0 && r.top>=0 &&
            r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
            el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
        }"""), selector

    p.tap("#btnTitleMain")
    p.tap(".avCard")
    direct_hit("#btnFirstPlot")
    snap("cta")
    p.tap("#btnFirstPlot")
    expect(p.locator("#btnFirstPlot")).not_to_be_visible()
    p.tap("#btnRouteCancel")
    direct_hit("#btnFirstPlot")
    assert not owned()
    print("PASS optional guide and cancel without creating a pet")
    p.tap("#btnFirstPlot")
    expect(p.locator("#btnRegHere")).to_be_visible(timeout=30000)
    assert not owned()
    p.tap("#btnRegHere")
    name = "小星小月小银河暖阳晚安呀"
    line = "一直在山坡上的那棵树下等你。今天想和你一起看星星。"
    p.fill("#regName", name)
    p.select_option("#regStatus", "memorial")
    p.fill("#regBirthday", "2021-07-18")
    p.fill("#regLine", line)
    p.tap("#btnRegister")
    p.tap("#btnSkipCer")
    expect(p.locator("#firstCandle")).to_be_visible()
    p.wait_for_timeout(500)
    direct_hit("#btnFirstCandle")
    direct_hit("#btnFirstCandleSkip")
    assert p.locator("#btnFirstPlot").is_hidden()
    assert p.locator("#toast").evaluate("el=>Number(getComputedStyle(el).opacity)===0||!el.getClientRects().length")
    snap("first-light")
    p.tap("#btnFirstCandleSkip")
    assert owned()[0]["firstLightPending"]
    print("PASS first-light controls are visible, unobscured and deferrable")
    p.tap("#btnHome")
    expect(p.locator("#btnLeave")).to_be_visible()
    expect(p.locator("#houseName")).to_contain_text(name)
    expect(p.locator("#houseDesc")).not_to_be_visible()
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    snap("room")
    p.tap("#houseNote summary")
    expect(p.locator("#houseDesc")).to_be_visible()
    expect(p.locator("#houseDesc")).to_contain_text(line)
    expect(p.locator("#houseDesc")).to_contain_text("2021 年 7 月 18 日")
    p.wait_for_function("""() => {
        const toast = document.querySelector("#toast");
        const note = document.querySelector("#houseDesc");
        return Number(getComputedStyle(toast).opacity)===0 ||
            toast.getBoundingClientRect().top >= note.getBoundingClientRect().bottom;
    }""", timeout=750)
    snap("expanded")
    p.tap("#houseNote summary")
    expect(p.locator("#prayLabel")).to_have_text("默默祈福")
    p.tap('#houseActions button[data-act="pray"]')
    assert owned()[0]["counts"]["pray"] == 1 and owned()[0]["counts"]["bless"] == 0
    assert not errors, errors
    print("PASS full name, note and birthday preserved; prayer separate from blessing")
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, type=Path)
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    server = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True,
                                         args=["--blink-settings=minimumFontSize=20,minimumLogicalFontSize=20"])
            scene(browser, f"http://127.0.0.1:{server.server_port}/", args.out)
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
