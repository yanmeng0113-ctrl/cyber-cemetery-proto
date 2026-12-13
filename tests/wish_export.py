"""Reproduce the wish-room and dated-export journeys offline.

python -B tests/wish_export.py --out ../wish-results --browser chrome firefox webkit
Use --firefox-exe for an isolated Playwright Firefox. WebKit is not native Safari.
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

ROOT = Path(__file__).resolve().parents[1]
DATE = "2026-12-12"
NAME = f"星星小园存档-{DATE}.json"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128

    def handle_error(self, request, address):
        # Chrome can close image requests when changing rooms or contexts.
        pass


def fresh(browser, url, errors):
    ctx = browser.new_context(accept_downloads=True, timezone_id="Asia/Shanghai",
                              viewport={"width": 390, "height": 844}, service_workers="block")
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((url, "blob:", "data:"))
              and r.request.method in ("GET", "HEAD") else r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(35000)
    page.clock.set_fixed_time(DATE + "T12:00:00+08:00")
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    expect(page.locator("#btnTitleMain")).to_be_visible()
    return page


def start(p):
    p.locator("#btnTitleMain").click()
    p.locator('[data-av=a1]').click()
    expect(p.locator("#btnDrawer")).to_be_visible()


def empty_slot(p):
    target = p.evaluate("""() => {
        const r = plaqueRects.find(r=>!r.pet), c = blessCanvas.getBoundingClientRect();
        return {x:(r.x+r.w/2)*c.width/880, y:(r.y+r.h/2)*c.height/500};
    }""")
    p.locator("#blessCanvas").click(position=target)
    p.locator("#plaqueInfo button").click()
    expect(p.locator("#regStatus")).to_have_value("prereg")


def wish(p, folder, checks):
    start(p)
    p.evaluate("enterBlessRoom()")
    empty_slot(p)
    p.locator("#regName").fill("汤圆")
    p.locator("#btnRegister").click()
    expect(p.locator("#blessRoom")).to_be_visible()
    expect(p.locator("#plaqueInfo b")).to_have_text("汤圆")
    expect(p.locator("#plaqueInfo")).to_contain_text("还在家里陪着主人")
    expect(p.locator("#plaqueInfo")).to_contain_text("暖光 0 炷")
    assert p.evaluate("""selSlot === -1 && selPlaque === myPets()[0] &&
        plaqueRects.some(r=>r.pet===selPlaque) && !regOverlay.getClientRects().length""")
    p.screenshot(path=folder / "new-plaque.png")
    checks.append("wish room retained, new plaque selected, warmth 0")
    before = p.evaluate("JSON.stringify({pets:S.pets,inv:S.inv,playerTotal:S.playerTotal,petMilestonesHit:S.petMilestonesHit})")
    p.locator("#wishPickerSummary").focus()
    p.locator("#wishPickerSummary").press("Enter")
    expect(p.locator("#wishSearch")).to_be_visible()
    p.locator('[data-wish-filter="mine"]').click()
    expect(p.locator("#wishPetList .wishPetChoice")).to_have_count(1)
    p.locator("#wishSearch").fill("没有这个名字")
    expect(p.locator("#wishPetList .wishPetChoice")).to_have_count(0)
    expect(p.locator("#plaqueInfo .wishOption")).to_have_count(0)
    p.locator("#btnWishClear").click()
    p.locator('[data-wish-filter="all"]').click()
    p.locator("#wishSearch").fill("汤圆")
    choice = p.locator("#wishPetList .wishPetChoice")
    expect(choice).to_have_count(1)
    choice.focus()
    choice.press("Enter")
    expect(p.locator("#wishSearch")).to_be_hidden()
    expect(p.locator("#wishPickerSummary")).to_be_focused()
    expect(p.locator("#plaqueInfo b")).to_have_text("汤圆")
    assert p.evaluate("selPlaque===myPets()[0] && selSlot===-1 && plaqueRects.some(r=>r.pet===selPlaque)")
    assert p.evaluate("JSON.stringify({pets:S.pets,inv:S.inv,playerTotal:S.playerTotal,petMilestonesHit:S.petMilestonesHit})") == before
    checks.append("native keyboard chooser, owned filter, empty search, selection sync and read-only progress")
    p.locator("#btnIncense").click()
    assert "暖光 1 炷" in p.locator("#plaqueInfo").inner_text()
    assert p.evaluate("S.pets.every(p=>p.counts.incense===1) && S.incenseDate===todayStr()")
    total = p.evaluate("S.playerTotal")
    p.screenshot(path=folder / "lit.png")
    p.locator("#btnIncense").click()
    assert "明天再来" in p.locator("#toast").inner_text()
    assert p.evaluate("S.pets.every(p=>p.counts.incense===1)") and p.evaluate("S.playerTotal") == total
    checks.append("warmth 0 to 1 immediately, second tap refused without duplicate credit")
    p.locator("#btnBlessLeave").click()


def export_roundtrip(p, url, folder, report):
    p.locator("#btnDrawer").click()
    p.locator("#saveManagement summary").click()
    p.evaluate("""() => {
        window.exportClick = null;
        // The garden keeps spawning blobs while the browser saves the download.
        // Compare every byte to the state at the start of this same click.
        document.getElementById('btnExport').addEventListener('click', () => {
            window.exportState = JSON.stringify(S);
        }, {capture:true, once:true});
        document.addEventListener('click', event=>{
            const a=event.target;
            if(a.tagName==='A' && a.download) window.exportClick=[a.isConnected,a.download];
        },true);
    }""")
    with p.expect_download(timeout=35000) as event:
        p.locator("#btnExport").click()
    download = event.value
    report["suggested_filename"] = download.suggested_filename
    assert download.suggested_filename == NAME, download.suggested_filename
    assert p.evaluate("window.exportClick") == [True, NAME]
    assert p.locator('a[download]').count() == 0
    path = folder / download.suggested_filename
    download.save_as(path)
    data = path.read_bytes()
    report["sha256"] = hashlib.sha256(data).hexdigest()
    state = json.loads(data)
    assert state["saveV"] == 36 and "regFromBlessRoom" not in state
    assert data == p.evaluate("window.exportState").encode("utf8")
    report["checks"].append("DOM-attached download, exact dated name, removed anchor, full save bytes")
    browser = p.context.browser
    p.context.close()
    dest = fresh(browser, url, report["errors"])
    try:
        dest.locator("#btnTitleLoad").click()
        with dest.expect_file_chooser() as chooser:
            dest.locator("#btnLoadImport").click()
        with dest.expect_navigation(wait_until="domcontentloaded", timeout=45000):
            chooser.value.set_files(path)
        assert dest.evaluate("""() => {
            const me=myPets()[0];
            return me.name==='汤圆' && me.status==='prereg' && me.counts.incense===1 &&
                S.saveV===36 && S.incenseDate===todayStr();
        }""")
        assert dest.evaluate("""raw => saveSignature(parseSave(raw)) ===
            saveSignature(parseSave(localStorage.getItem(SAVE_KEY)))""", data.decode("utf8"))
        report["checks"].append("actual file imported in fresh profile, normalized save equal")
    finally:
        dest.context.close()


def edges(browser, url, folder, report):
    p = fresh(browser, url, report["errors"])
    start(p)
    p.evaluate("""() => {
        while(S.pets.length<29) S.pets.push(mkPet('园友'+S.pets.length,'cat','prereg','#ba8',-999,-999,'',''));
        enterBlessRoom();
    }""")
    p.locator("#btnWallNext").click()
    p.wait_for_function("plaqueRects[0].slot===27")
    empty_slot(p)
    p.locator("#regName").fill("第二面墙")
    p.evaluate("""() => {
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
            if(k===SAVE_KEY){ Storage.prototype.setItem=set; throw new DOMException('test','QuotaExceededError'); }
            return set.call(this,k,v);
        };
    }""")
    p.locator("#btnRegister").click()
    expect(p.locator("#regOverlay")).to_be_visible()
    assert p.evaluate("!myPets().length && regFromBlessRoom")
    p.locator("#btnRegister").click()
    assert p.evaluate("wallPage===1 && selPlaque===myPets()[0] && plaqueRects[2].pet===selPlaque && !regFromBlessRoom")
    expect(p.locator("#plaqueInfo b")).to_have_text("第二面墙")
    p.screenshot(path=folder / "wall-two.png")
    report["checks"].append("registration quota failure, retry, page 2 and selection")
    empty_slot(p)
    p.locator("#btnRegCancel").click()
    assert p.evaluate("!regFromBlessRoom && !blessTimer")
    p.evaluate("""() => {
        const plot=allocPlot(); player.x=player.tx=plot.x;player.y=player.ty=plot.y+56;
    }""")
    p.locator("#btnRegHere").click()
    p.locator("#regName").fill("园外登记")
    p.locator("#regStatus").select_option("prereg")
    p.locator("#btnRegister").click()
    assert p.evaluate("!blessTimer && myPets().length===2 && !regFromBlessRoom")
    expect(p.locator("#mapWrap")).to_be_visible()
    report["checks"].append("cancel clears source; plot preregistration stays outside")
    p.context.close()
    p = fresh(browser, url, report["errors"])
    start(p)
    p.evaluate("enterBlessRoom()")
    empty_slot(p)
    p.locator("#regStatus").select_option("memorial")
    p.locator("#regName").fill("纪念登记")
    p.locator("#btnRegister").click()
    expect(p.locator("#btnSkipCer")).to_be_visible()
    assert p.evaluate("!blessTimer && !regFromBlessRoom && myPets()[0].status==='memorial'")
    p.locator("#btnSkipCer").click()
    expect(p.locator("#btnFirstCandle")).to_be_visible()
    report["checks"].append("switching to memorial still starts ceremony")
    p.context.close()


def run(pw, engine, url, folder, firefox_exe):
    folder.mkdir(parents=True, exist_ok=True)
    result = {"engine": engine, "checks": [], "errors": []}
    browser = None
    try:
        if engine == "chrome":
            browser = pw.chromium.launch(channel="chrome")
        elif engine == "firefox":
            browser = pw.firefox.launch(executable_path=firefox_exe)
        else:
            browser = pw.webkit.launch()
        result["version"] = browser.version
        p = fresh(browser, url, result["errors"])
        wish(p, folder, result["checks"])
        export_roundtrip(p, url, folder, result)
        if engine == "chrome":
            edges(browser, url, folder, result)
        assert not result["errors"], result["errors"]
        result["ok"] = True
    except Exception:
        result.update(ok=False, trace=traceback.format_exc())
        print(result["trace"][-1100:], flush=True)
    finally:
        if browser:
            browser.close()
    (folder / "report.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), "utf8")
    print(engine, result["ok"], result["checks"], flush=True)
    return result["ok"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", nargs="+", choices=["chrome", "firefox", "webkit"], default=["chrome"])
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--firefox-exe")
    args = parser.parse_args()
    server = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            results = [run(pw, engine, "http://127.0.0.1:%d/" % server.server_port,
                           args.out / engine, args.firefox_exe) for engine in args.browser]
    finally:
        server.shutdown()
        server.server_close()
    raise SystemExit(not all(results))
