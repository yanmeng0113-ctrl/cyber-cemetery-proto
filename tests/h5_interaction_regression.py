"""Focused keyboard and short-screen regressions against an isolated checkout.

python tests/h5_interaction_regression.py --out regression-evidence/interaction

--source-root can serve an older checkout for one-time before/after evidence.
--expect-known-failures records real failed checks but does not fail solely for
those assertions; browser startup, fixture and runtime errors still fail. Never
use that flag for the release gate. All saves are synthetic and local to fresh
browser contexts. Fixture setup uses existing state helpers, not production
debug interfaces; the journeys use the rendered controls.
"""

import argparse
import functools
import hashlib
import http.server
import json
import threading
import traceback
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


class LocalServer(http.server.ThreadingHTTPServer):
    request_queue_size = 64


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def seed(page, url, with_backup=False):
    """Construct a real save, then reload through the ordinary load path."""
    page.clock.set_fixed_time("2027-04-03T12:00:00+08:00")
    page.goto(url, wait_until="load")
    page.evaluate("""withBackup => {
        const plot = PLOTS.find(q => !S.pets.some(p =>
            p.status === 'memorial' && p.plot === q.no)) || PLOTS[0];
        const pet = mkPet('交互回归小星', 'cat', 'memorial', '#9aa0a4',
                          plot.x, plot.y, '', '');
        Object.assign(pet, {mine:true, plot:plot.no, coat:'cat-short-blue',
            furnish:defaultFurnish('cat'), firstLightPending:false,
            offerings:['yarn','mouse','bell','basket','yarn','mouse'].map(
                (kind,roomSlot) => ({kind,roomSlot}))});
        S.pets.push(pet); S.myPetId = pet.id;
        S.avatar = 'a1'; S.avatarChosen = true; S.playerTotal = 12;
        S.checkin = {total:3,last:todayStr()}; S.lastGiftDate = todayStr();
        const primary = JSON.parse(JSON.stringify(S));
        if(withBackup){
            const key = SAVE_KEY + '__recovery_1710000000000-layout';
            const backup = JSON.parse(JSON.stringify(S));
            backup.playerTotal = 10;
            localStorage.setItem(key, JSON.stringify(backup));
            primary[RECOVERY_FIELD] = [key];
        }
        localStorage.setItem(SAVE_KEY, JSON.stringify(primary));
    }""", with_backup)
    page.reload(wait_until="load")
    expect(page.locator("#btnTitleMain")).to_have_text("继续游戏")


def active(page):
    return page.evaluate("""() => {
        const e=document.activeElement;
        return {id:e?.id || '',tag:e?.tagName || '',
            slot:e?.dataset.slot || '',item:e?.dataset.id || '',
            toy:e?.dataset.toySlot ?? null,
            inDirectory:!!e?.closest('#dirOverlay'),
            inFurniture:!!e?.closest('#furnOverlay'),
            inFirstCandle:!!e?.closest('#firstCandle'),
            visible:!!e?.getClientRects().length};
    }""")


def control_bounds(page, selector):
    return page.locator(selector).evaluate("""e => {
        const r=e.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
        const hit=document.elementFromPoint(x,y);
        return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,
            width:r.width,height:r.height,viewport:[innerWidth,innerHeight],
            fullyVisible:r.left>=0 && r.top>=0 && r.right<=innerWidth+.5 &&
                         r.bottom<=innerHeight+.5,
            centerHit:hit===e || e.contains(hit)};
    }""")


def layout_state(page):
    return page.evaluate("""() => {
        const pick=p=>({furnish:p.furnish,offerings:p.offerings});
        const stored=JSON.parse(localStorage.getItem(SAVE_KEY));
        return {memory:pick(housePet),
            stored:pick(stored.pets.find(p=>p.id===housePet.id))};
    }""")


class Checks:
    def __init__(self, report, out, mode):
        self.report, self.out, self.mode = report, out, mode

    def check(self, name, passed, evidence):
        row = dict(mode=self.mode, name=name, passed=bool(passed), evidence=evidence)
        self.report["cases"].append(row)
        print(("PASS " if passed else "FAIL ") + self.mode + " " + name,
              json.dumps(evidence, ensure_ascii=False), flush=True)

    def snap(self, page, name):
        filename = self.mode + "-" + name + ".png"
        page.screenshot(path=self.out / filename, animations="disabled")
        self.report["screenshots"].append(filename)


def check_title(page, checks):
    expect(page.locator("#btnTitleRestore")).to_be_visible()
    selectors = ["#btnTitleMain", "#btnTitleLoad", "#btnTitleRestore"]
    initial = {s: control_bounds(page, s) for s in selectors}
    checks.snap(page, "title-initial")
    reachable = {}
    for selector in selectors:
        bounds = control_bounds(page, selector)
        # Exercise user scrolling rather than scroll_into_view_if_needed(),
        # which can programmatically reveal an overflow:hidden container.
        for attempt in range(2):
            if bounds["fullyVisible"] and bounds["centerHit"]:
                break
            width, height = bounds["viewport"]
            page.mouse.move(width / 2, height / 2)
            page.mouse.wheel(0, -height if bounds["top"] < 0 else height)
            page.evaluate("() => new Promise(resolve => requestAnimationFrame("
                          "() => requestAnimationFrame(resolve)))")
            bounds = control_bounds(page, selector)
        reachable[selector] = bounds
    restore = reachable["#btnTitleRestore"]
    clicked = False
    if restore["fullyVisible"] and restore["centerHit"]:
        page.mouse.click((restore["left"] + restore["right"]) / 2,
                         (restore["top"] + restore["bottom"]) / 2)
        expect(page.locator("#savePreviewOverlay")).to_be_visible()
        clicked = True
        page.locator("#btnSavePreviewCancel").click()
    checks.check("all three title actions remain reachable in short landscape",
                 clicked and all(b["fullyVisible"] and b["centerHit"]
                                 for b in reachable.values()),
                 dict(initial=initial, afterUserScroll=reachable,
                      restoreOpenedByPointer=clicked))
    checks.snap(page, "title-after-scroll")


def check_directory(page, checks):
    page.locator("#btnTitleMain").click()
    expect(page.locator("#titleOverlay")).to_be_hidden()
    page.locator("#btnDrawer").click()
    page.locator("#btnDir").click()
    expect(page.locator("#dirOverlay")).to_be_visible()
    opened = active(page)
    checks.check("directory opens with search focused",
                 opened["id"] == "dirSearch", opened)
    sizing = page.locator("#dirSearch").evaluate("""e => {
        const s=getComputedStyle(e), r=e.getBoundingClientRect();
        const explicitName=e.getAttribute('aria-label') ||
            (e.getAttribute('aria-labelledby') || '').split(/\\s+/).map(
                id=>document.getElementById(id)?.textContent || '').join(' ').trim() ||
            Array.from(e.labels || []).map(l=>l.textContent).join(' ').trim();
        return {height:r.height,fontSize:parseFloat(s.fontSize),name:explicitName};
    }""")
    checks.check("directory search has a touch target and accessible name",
                 sizing["height"] >= 44 and sizing["fontSize"] >= 16
                 and bool(sizing["name"]), sizing)
    checks.snap(page, "directory")
    search = page.locator("#dirSearch")
    search.click()
    search.fill("交互回归小星")
    expect(page.locator("#dirList .dirRow")).to_have_count(1)
    name = page.locator("#dirList .nm").inner_text()
    filtered = active(page)
    checks.check("directory filtering preserves input focus",
                 "交互回归小星" in name and filtered["id"] == "dirSearch",
                 dict(result=name, focus=filtered))
    trace = []
    for key in ("Shift+Tab", "Tab", "Tab", "Tab", "Tab"):
        page.keyboard.press(key)
        trace.append(active(page))
    checks.check("directory keyboard traversal wraps inside the dialog",
                 all(p["inDirectory"] for p in trace)
                 and trace[0]["id"] == "btnDirClose"
                 and trace[1]["id"] == "dirSearch"
                 and trace[-1]["id"] == "dirSearch", trace)
    page.locator("#btnDirClose").click()
    expect(page.locator("#dirOverlay")).to_be_hidden()
    closed = active(page)
    checks.check("closing directory returns to a visible opener",
                 closed["id"] in ("btnDir", "btnDrawer") and closed["visible"], closed)


def check_furniture(page, checks):
    page.locator("#btnHome").click()
    expect(page.locator("#house")).to_be_visible(timeout=25000)
    page.wait_for_function("houseEl.dataset.roomReady==='true'", timeout=40000)
    before = layout_state(page)
    page.locator("#btnFurn").click()
    expect(page.locator("#furnOverlay")).to_be_visible()
    opened = active(page)
    checks.check("furniture dialog receives opening focus", opened["inFurniture"], opened)
    checks.snap(page, "furniture-open")
    # Start at a known edge to test wrapping independently of opening focus.
    # This is only keyboard-test setup; no state or handler is replaced.
    page.locator("#btnFurnSave").focus()
    page.keyboard.press("Tab")
    forward = active(page)
    page.keyboard.press("Shift+Tab")
    backward = active(page)
    checks.check("furniture keyboard traversal wraps both directions",
                 forward["inFurniture"] and forward["toy"] == "0"
                 and backward["id"] == "btnFurnSave",
                 dict(forward=forward, backward=backward))
    page.locator('.furnOpt[data-slot="A"][data-id="cat_tree2"]').click()
    furniture = active(page)
    checks.check("furniture choice retains focus after rerender",
                 furniture["inFurniture"] and furniture["slot"] == "A"
                 and furniture["item"] == "cat_tree2", furniture)
    page.locator('[data-toy-slot="0"]').click()
    selected = active(page)
    pressed = page.locator('[data-toy-slot="0"]').get_attribute("aria-pressed")
    page.locator('[data-toy-slot="5"]').click()
    moved = active(page)
    checks.check("toy selection and move retain the activated slot focus",
                 selected["toy"] == "0" and pressed == "true" and moved["toy"] == "5",
                 dict(selected=selected, pressed=pressed, moved=moved))
    checks.snap(page, "furniture-rerender")
    page.locator("#btnFurnClose").click()
    expect(page.locator("#furnOverlay")).to_be_hidden()
    closed = active(page)
    after = layout_state(page)
    checks.check("cancel restores opener focus without committing the draft",
                 closed["id"] == "btnFurn" and closed["visible"] and after == before,
                 dict(focus=closed, layoutUnchanged=after == before))


def check_first_candle_failure(page, checks):
    page.locator("#btnLeave").click()
    # Arrange the completed-ceremony UI through its existing entry helper.
    # The failure and retry below both use the real candle button handler.
    before = page.evaluate("""() => {
        const pet=S.pets.find(p=>p.id===S.myPetId);
        pet.firstLightPending=true;
        if(!save()) throw new Error('Unable to prepare synthetic candle fixture');
        offerFirstCandle(pet);
        const write=Storage.prototype.setItem;
        window.restoreInteractionStorage=()=>{Storage.prototype.setItem=write;};
        Storage.prototype.setItem=function(key,value){
            if(key===SAVE_KEY) throw new DOMException('simulated primary failure','QuotaExceededError');
            return write.call(this,key,value);
        };
        return pet.counts.candle;
    }""")
    try:
        page.locator("#btnFirstCandle").click()
        expect(page.locator("#firstCandle")).to_be_visible()
        failed_focus = active(page)
        page.keyboard.press("Tab")
        tab_focus = active(page)
        unchanged = page.evaluate("""before => {
            const p=S.pets.find(p=>p.id===S.myPetId);
            const saved=JSON.parse(localStorage.getItem(SAVE_KEY)).pets.find(q=>q.id===p.id);
            return p.firstLightPending && p.counts.candle===before &&
                   saved.firstLightPending && saved.counts.candle===before;
        }""", before)
        checks.snap(page, "first-candle-save-failure")
    finally:
        page.evaluate("restoreInteractionStorage()")
    page.locator("#btnFirstCandle").click()
    expect(page.locator("#firstCandle")).to_be_hidden()
    retried = page.evaluate("""before => {
        const p=S.pets.find(p=>p.id===S.myPetId);
        const saved=JSON.parse(localStorage.getItem(SAVE_KEY)).pets.find(q=>q.id===p.id);
        return !p.firstLightPending && !saved.firstLightPending &&
               p.counts.candle===before+1 && saved.counts.candle===before+1;
    }""", before)
    checks.check("first-candle save failure retains modal focus and permits one retry",
                 failed_focus["inFirstCandle"] and tab_focus["inFirstCandle"]
                 and unchanged and retried,
                 dict(afterFailure=failed_focus, afterTab=tab_focus,
                      failedWritePreservedState=unchanged, retrySavedExactlyOnce=retried))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--source-root", type=Path,
                        default=Path(__file__).resolve().parents[1])
    parser.add_argument("--expect-known-failures", action="store_true")
    args = parser.parse_args()
    args.source_root = args.source_root.resolve()
    args.out.mkdir(parents=True, exist_ok=True)
    html = args.source_root / "index.html"
    report = dict(source=str(html), sha256=hashlib.sha256(html.read_bytes()).hexdigest(),
                  cases=[], errors=[], screenshots=[],
                  expectedKnownFailures=args.expect_known_failures)
    server = LocalServer(("127.0.0.1", 0),
                         functools.partial(QuietHandler, directory=str(args.source_root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:" + str(server.server_port) + "/"
    browser = None
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            report["browser"] = browser.version
            scenarios = [("landscape-844", 844, 390, True),
                         ("landscape-667", 667, 375, True),
                         ("landscape-568", 568, 320, True),
                         ("desktop", 1100, 900, False),
                         ("touch", 390, 844, False)]
            for mode, width, height, title_only in scenarios:
                context = browser.new_context(viewport=dict(width=width, height=height),
                    locale="zh-CN", timezone_id="Asia/Shanghai", reduced_motion="reduce",
                    has_touch=mode != "desktop", is_mobile=mode != "desktop")
                page = context.new_page()
                page.set_default_timeout(15000)
                page.on("pageerror", lambda error, m=mode:
                        report["errors"].append(dict(mode=m, error=str(error))))
                page.route("**/*", lambda route:
                           route.continue_() if route.request.url.startswith(url)
                           else route.abort())
                checks = Checks(report, args.out, mode)
                try:
                    seed(page, url, with_backup=title_only)
                    if title_only:
                        check_title(page, checks)
                    else:
                        check_directory(page, checks)
                        check_furniture(page, checks)
                        if mode == "desktop":
                            check_first_candle_failure(page, checks)
                except Exception:
                    report["errors"].append(dict(mode=mode, error=traceback.format_exc()))
                    checks.snap(page, "interrupted")
                finally:
                    context.close()
            browser.close()
            browser = None
    except Exception:
        report["errors"].append(dict(mode="runtime", error=traceback.format_exc()))
    finally:
        server.shutdown()
        server.server_close()
        failures = [case for case in report["cases"] if not case["passed"]]
        report["ok"] = not failures and not report["errors"]
        report["counts"] = dict(checks=len(report["cases"]), failures=len(failures),
                                errors=len(report["errors"]))
        (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf8")
    print(json.dumps(report["counts"], ensure_ascii=False), flush=True)
    return int(bool(report["errors"] or (failures and not args.expect_known_failures)))


if __name__ == "__main__":
    raise SystemExit(main())
