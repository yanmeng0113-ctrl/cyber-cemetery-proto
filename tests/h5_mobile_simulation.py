"""Run touch journeys in WebKit/iPhone and Chromium/Android browser emulation.

python -B tests/h5_mobile_simulation.py --out regression-evidence/mobile

These are desktop browser engines with emulated mobile viewport, pixel ratio,
user agent and touch input, not real iOS/Android or the WeChat developer tool.
Each profile starts with an empty browser context and creates its save using
the rendered controls. Only the calendar is fixed; saves are never injected.
The script serves a local checkout, blocks external requests, and keeps JSON
results and screenshots even when a journey fails.
"""

import argparse
import functools
import hashlib
import http.server
import json
import os
import subprocess
import threading
import traceback
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


class LocalServer(http.server.ThreadingHTTPServer):
    request_queue_size = 64


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def source_revision(root):
    try:
        return subprocess.check_output(
            ["git", "-C", str(root), "rev-parse", "HEAD"], text=True
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return os.environ.get("GITHUB_SHA", "unknown")


def bounds(page, selector):
    return page.locator(selector).evaluate("""e => {
        const r=e.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
        const hit=document.elementFromPoint(x,y);
        return {x,y,width:r.width,height:r.height,
            fullyVisible:r.left>=0 && r.top>=0 && r.right<=innerWidth+.5 &&
                         r.bottom<=innerHeight+.5,
            centerHit:hit===e || e.contains(hit)};
    }""")


def pet_state(page):
    return page.evaluate("""() => {
        const p=myHomePet(), stored=JSON.parse(localStorage.getItem(SAVE_KEY));
        const q=stored.pets.find(q=>q.id===p.id);
        const pick=p=>({id:p.id,name:p.name,plot:p.plot,birthday:p.birthday,
            furnish:furnishOf(p),offerings:p.offerings,
            firstLightPending:p.firstLightPending,candle:p.counts.candle});
        return {memory:pick(p),stored:pick(q),checkin:S.checkin.total,
                inventory:{...S.inv}};
    }""")


def journey(browser, options, url, row, out):
    context = browser.new_context(**options, locale="zh-CN", timezone_id="Asia/Shanghai",
                                  service_workers="block")
    page = None
    current_step = "launch"
    closing_page = False

    def request_failed(req):
        failure = {"url": req.url, "failure": req.failure}
        # Only classify cancellations caused during our explicit close as
        # expected; the same error during gameplay remains a failed request.
        cancelled = any(s in str(req.failure).upper() for s in ("ABORT", "CANCELLED"))
        row["navigationAborts" if closing_page and cancelled else "failedRequests"].append(failure)

    def attach(p):
        p.set_default_timeout(20000)
        p.on("pageerror", lambda err: row["pageErrors"].append(str(err)))
        p.on("console", lambda msg: row["consoleErrors"].append(msg.text)
             if msg.type == "error" else None)
        p.on("requestfailed", request_failed)
        p.on("response", lambda res: row["httpErrors"].append(
            {"url": res.url, "status": res.status}) if res.status >= 400 else None)
        p.clock.set_fixed_time("2027-04-03T12:00:00+08:00")

    def route_request(route):
        target = urlparse(route.request.url)
        if target.path == "/favicon.ico" and target.netloc == urlparse(url).netloc:
            route.fulfill(status=204)
        elif target.netloc == urlparse(url).netloc:
            route.continue_()
        else:
            row["externalRequests"].append(route.request.url)
            route.abort()

    context.route("**/*", route_request)

    def tap(selector):
        page.locator(selector).tap()

    def check(name, passed, evidence=None):
        row["checks"].append(dict(name=name, passed=bool(passed), evidence=evidence))
        print(("PASS " if passed else "FAIL ") + row["profile"] + " " + name,
              flush=True)
        if not passed:
            raise AssertionError(name + ": " + json.dumps(evidence, ensure_ascii=False))

    def snap(name):
        filename = row["profile"] + "-" + name + ".png"
        page.screenshot(path=out / filename, animations="disabled")
        row["screenshots"].append(filename)

    def wait_walk():
        page.wait_for_function(
            "!player.destQ.length && Math.hypot(player.tx-player.x,player.ty-player.y)<=4",
            timeout=40000)

    try:
        page = context.new_page()
        attach(page)
        page.goto(url, wait_until="load")
        expect(page.locator("#btnTitleMain")).to_have_text("开始游戏")
        row["observedBrowser"] = page.evaluate("""() => ({
            userAgent:navigator.userAgent,viewport:[innerWidth,innerHeight],
            pixelRatio:devicePixelRatio,maxTouchPoints:navigator.maxTouchPoints,
            coarsePointer:matchMedia('(pointer:coarse)').matches})""")
        current_step = "portrait and landscape entry"
        portrait = options["viewport"]
        for orientation, size in [("portrait", portrait),
                                  ("landscape", {"width": portrait["height"],
                                                 "height": portrait["width"]})]:
            page.set_viewport_size(size)
            page.wait_for_function("w=>innerWidth===w", arg=size["width"])
            controls = {s: bounds(page, s) for s in ("#btnTitleMain", "#btnTitleLoad")}
            snap(orientation + "-entry")
            check(orientation + " title actions have visible hit targets",
                  all(b["fullyVisible"] and b["centerHit"] and b["height"] >= 44
                      for b in controls.values()), controls)
            # Coordinate taps do not auto-scroll a clipped control into view.
            b = controls["#btnTitleLoad"]
            page.touchscreen.tap(b["x"], b["y"])
            expect(page.locator("#loadChoiceOverlay")).to_be_visible()
            tap("#btnLoadClose")
            expect(page.locator("#loadChoiceOverlay")).to_be_hidden()
        page.set_viewport_size(portrait)
        page.wait_for_function("w=>innerWidth===w", arg=portrait["width"])
        b = bounds(page, "#btnTitleMain")
        page.touchscreen.tap(b["x"], b["y"])
        expect(page.locator("#avatarOverlay")).to_be_visible()
        page.wait_for_function("Array.from(document.querySelectorAll('.avCard canvas')).every(c => "
                               "c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v))")
        tap('[data-av="a2"]')
        expect(page.locator("#avatarOverlay")).to_be_hidden()
        check("new visitor saves avatar and first check-in", page.evaluate(
            "S.avatar==='a2' && S.avatarChosen && S.checkin.total===1 && "
            "JSON.parse(localStorage.getItem(SAVE_KEY)).avatar==='a2'"))

        current_step = "register through map and ceremony"
        tap("#btnMapTop")
        tap("#btnNearestPlot")
        wait_walk()
        expect(page.locator("#btnRegHere")).to_be_visible()
        tap("#btnRegHere")
        pet_name = "仿真小星"
        page.locator("#regName").fill(pet_name)
        page.locator("#regStatus").select_option("memorial")
        page.locator("#regBirthday").fill("2024-02-29")
        page.locator("#regLine").fill("每天一起看星星")
        tap("#btnRegister")
        tap("#btnSkipCer")
        tap("#btnFirstCandle")
        expect(page.locator("#firstCandle")).to_be_hidden()
        created = pet_state(page)
        check("registration and first candle persist", created["memory"] == created["stored"]
              and created["stored"]["name"] == pet_name
              and created["stored"]["birthday"] == "2024-02-29"
              and created["stored"]["candle"] == 1
              and not created["stored"]["firstLightPending"], created)
        snap("registered")

        current_step = "directory search and return"
        tap("#btnDrawer")
        tap("#btnDir")
        expect(page.locator("#dirOverlay")).to_be_visible()
        # A visible dialog can still be in its 220 ms cardPop scale(.98)
        # entrance. CI observed 44*.98 == 43.12 px while both searches already
        # worked. Measure the settled control, keeping the 44 px requirement.
        page.locator("#dirOverlay").evaluate("""async e => {
            await Promise.all(e.getAnimations({subtree:true})
                .map(animation=>animation.finished.catch(()=>{})));
            await new Promise(resolve=>requestAnimationFrame(
                ()=>requestAnimationFrame(resolve)));
        }""")
        search = page.locator("#dirSearch")
        search.fill(pet_name)
        expect(page.locator("#dirList .dirRow")).to_have_count(1)
        expect(page.locator("#dirList .nm")).to_contain_text(pet_name)
        search.fill(str(created["memory"]["plot"]))
        expect(page.locator("#dirList .dirRow")).to_have_count(1)
        expect(page.locator("#dirList .nm")).to_contain_text(pet_name)
        search_box = bounds(page, "#dirSearch")
        check("directory finds the new pet by name and plot", search_box["height"] >= 44,
              {"plot": created["memory"]["plot"], "searchBox": search_box})
        snap("directory")
        tap("#btnDirClose")

        current_step = "room edit cancel and save"
        tap("#btnHome")
        expect(page.locator("#house")).to_be_visible(timeout=40000)
        page.wait_for_function("houseEl.dataset.roomReady==='true'", timeout=40000)
        before = pet_state(page)
        tap("#btnFurn")
        tap('.furnOpt[data-slot="A"][data-id="cat_tree2"]')
        tap("#btnFurnClose")
        expect(page.locator("#furnOverlay")).to_be_hidden()
        check("cancel discards the furniture draft", pet_state(page) == before)
        tap("#btnFurn")
        tap('.furnOpt[data-slot="A"][data-id="cat_tree2"]')
        snap("furniture-draft")
        tap("#btnFurnSave")
        expect(page.locator("#furnOverlay")).to_be_hidden()
        saved = pet_state(page)
        check("save commits furniture without spending inventory",
              saved["memory"] == saved["stored"]
              and saved["stored"]["furnish"]["A"] == "cat_tree2"
              and saved["inventory"] == before["inventory"], saved)
        snap("room-saved")

        current_step = "closed-page reopen and persisted save"
        # Close the page, preserving the same browser profile/local storage.
        # This is a fresh document; it is not a mobile operating-system restart.
        closing_page = True
        page.close()
        closing_page = False
        page = context.new_page()
        attach(page)
        page.goto(url, wait_until="load")
        expect(page.locator("#btnTitleMain")).to_have_text("继续游戏")
        tap("#btnTitleLoad")
        expect(page.locator("#titleOverlay")).to_be_hidden()
        reloaded = pet_state(page)
        check("reopen reads the same pet, layout, inventory and day once", reloaded == saved,
              reloaded)
        tap("#btnHome")
        expect(page.locator("#house")).to_be_visible(timeout=40000)
        page.wait_for_function("houseEl.dataset.roomReady==='true'", timeout=40000)
        check("reopened room renders without missing art",
              page.evaluate("failedArt.size===0"))
        snap("reopened-room")
        row["passed"] = True
    except Exception as exc:
        row["passed"] = False
        row["failure"] = dict(step=current_step, message=str(exc), traceback=traceback.format_exc())
        print("FAIL " + row["profile"] + " " + current_step + ": " + str(exc), flush=True)
        if page and not page.is_closed():
            try:
                snap("failed")
            except Exception:
                pass
    finally:
        closing_page = True
        context.close()
        if any(row[k] for k in ("pageErrors", "consoleErrors", "failedRequests",
                               "httpErrors", "externalRequests")):
            row["passed"] = False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--source-root", type=Path,
                        default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    root, out = args.source_root.resolve(), args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    report = dict(sourceCommit=source_revision(root),
                  sourceSha256=hashlib.sha256((root / "index.html").read_bytes()).hexdigest(),
                  environment="Playwright mobile browser emulation; not physical devices or WeChat DevTools",
                  fixtureDate="2027-04-03T12:00:00+08:00", profiles=[])
    server = LocalServer(("127.0.0.1", 0),
                         functools.partial(QuietHandler, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:" + str(server.server_port) + "/"
    try:
        with sync_playwright() as pw:
            profiles = [
                ("webkit-small-320", "webkit", {**pw.devices["iPhone SE"],
                    "viewport": {"width": 320, "height": 568},
                    "screen": {"width": 320, "height": 568}}),
                ("webkit-iphone-13", "webkit", dict(pw.devices["iPhone 13"])),
                ("chromium-pixel-7", "chromium", dict(pw.devices["Pixel 7"])),
            ]
            for label, engine, options in profiles:
                options.pop("default_browser_type", None)
                row = dict(profile=label, engine=engine, options=options,
                           checks=[], screenshots=[], pageErrors=[], consoleErrors=[],
                           failedRequests=[], navigationAborts=[], httpErrors=[],
                           externalRequests=[], passed=False)
                report["profiles"].append(row)
                browser = None
                try:
                    browser = getattr(pw, engine).launch(headless=True)
                    row["browserVersion"] = browser.version
                    journey(browser, options, url, row, out)
                except Exception as exc:
                    row["failure"] = dict(step="browser launch", message=str(exc),
                                          traceback=traceback.format_exc())
                    print("FAIL " + label + " launch: " + str(exc), flush=True)
                finally:
                    if browser:
                        browser.close()
                    (out / "report.json").write_text(
                        json.dumps(report, ensure_ascii=False, indent=2), "utf8")
    finally:
        server.shutdown()
        server.server_close()
    report["passed"] = all(p["passed"] for p in report["profiles"])
    report["checkCount"] = sum(len(p["checks"]) for p in report["profiles"])
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf8")
    print(json.dumps({"passed": report["passed"], "checks": report["checkCount"],
                      "profiles": [{"name": p["profile"], "passed": p["passed"]}
                                   for p in report["profiles"]]}, ensure_ascii=False), flush=True)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
