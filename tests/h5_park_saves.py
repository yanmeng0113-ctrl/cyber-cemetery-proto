"""Offline Chrome regression tests for park saves and direct WeChat save migration."""
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = "https://garden.test/"


def local(route):
    url = urlsplit(route.request.url)
    asset = (ROOT / (url.path.strip("/") or "index.html")).resolve()
    if url.hostname == "garden.test" and ROOT in asset.parents and asset.is_file():
        route.fulfill(path=asset)
    else:
        route.abort()


def test_lamps(page):
    page.evaluate("""() => {
        const data = JSON.parse(JSON.stringify(S));
        const counts = data.pets[0].counts;
        delete data.inv.candle; delete counts.candle;
        data.inv.starLamp = 11; counts.starLamp = 6;
        localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    }""")
    page.reload(wait_until="domcontentloaded")
    assert page.evaluate("S.inv.candle === 11 && S.pets[0].counts.candle === 6")
    print("PASS localStorage cold load with WeChat fields only")
    row = page.evaluate("""() => {
        const counts = S.pets[0].counts;
        delete S.inv.candle; delete counts.candle;
        S.inv.starLamp = '12'; counts.starLamp = 8;
        S.pets[1].counts.starLamp = 0; S.pets[1].counts.candle = 9;
        normalizeSave();
        const clean = !('starLamp' in S.inv) && S.pets.every(p => !('starLamp' in p.counts));
        const result = [S.inv.candle, counts.candle, S.pets[1].counts.candle, clean];
        S.inv.candle--; counts.candle++; result.push(save());
        return result;
    }""")
    assert row == [12, 8, 0, True, True], row
    page.reload(wait_until="domcontentloaded")
    assert page.evaluate("S.inv.candle === 11 && S.pets[0].counts.candle === 9")
    print("PASS direct normalize, zero, resave and reload")


# Run one animation step synchronously while storage is unavailable. Keep the same
# scene objects on retry, so orphaned objects or duplicated rewards fail the test.
SCENARIO = """kind => {
    titleOverlay.style.display = avatarOverlay.style.display = 'none';
    S.avatarChosen = true; rollDay(); blobTimer = 20;
    const pet = mkPet('小花','cat','prereg','#aa8888',-999,-999,'还在家里，活蹦乱跳','');
    pet.mine = true; S.myPetId = pet.id; S.pets.push(pet);
    const plot = allocPlot(), item = {x:player.x,y:player.y,type:'flower',emoji:'🌸',born:Date.now()};
    const blob = {id:'trial',x:player.x,y:player.y,state:'drift',t:0,motes:[],wait:10};
    pickups = [item]; blobs = [blob]; blob.tx=blob.x; blob.ty=blob.y;
    syncParkWorld(); // The fixture's runtime entities must match its persisted queue.
    if(!save()) throw Error('cannot seed');
    const stored = localStorage.getItem(SAVE_KEY);
    const old = JSON.stringify(S);
    const set = Storage.prototype.setItem;
    let writes = 0;
    Storage.prototype.setItem = function(key, value) {
        if(key === SAVE_KEY){writes++; throw new DOMException('test','QuotaExceededError');}
        return set.call(this,key,value);
    };
    function run(){
        if(kind === 'bridge'){
            if(!document.getElementById('convertOverlay').classList.contains('show')){
                Object.assign(CER_PLOT, plot); nearestPet = pet;
                document.getElementById('btnConvert').click();
                const name = document.getElementById('convertName');
                name.value = pet.name; name.dispatchEvent(new Event('input'));
            }
            document.getElementById('btnConvertGo').click();
            document.getElementById('btnSkipCer').click();
        }else if(kind === 'pickup'){
            pendingPickup = item; loop(performance.now());
        }else{
            const random = Math.random;
            try {
                Math.random = () => 0.1;
                disperseBlob(blob); blobTick(0.3); blobTick(0.9);
            } finally { Math.random = random; }
        }
    }
    try { run(); } finally { Storage.prototype.setItem = set; }
    const retry = pickups.length === 1 && pickups[0] === item && !pendingPickup &&
        blobs[0] === blob && blob.state === 'drift' && !ceremony &&
        !document.getElementById('firstCandle').classList.contains('show') &&
        S.pets.includes(pet) && allocPlot().no === plot.no &&
        (kind !== 'bridge' || (document.getElementById('convertOverlay').classList.contains('show') &&
            !document.getElementById('btnConvertGo').disabled));
    const result = {once:writes === 1, disk:stored === localStorage.getItem(SAVE_KEY),
        state:old === JSON.stringify(S), retry,
        warning:/未保存|没存上|未能保存|保存失败|没有存上/.test(document.getElementById('toast').textContent)};
    if(Object.values(result).every(Boolean)){
        run();
        result.committed = localStorage.getItem(SAVE_KEY) !== stored;
        result.world = kind === 'bridge' ? pet.plot === plot.no && pet.firstLightPending :
            kind === 'pickup' ? !pickups.includes(item) : !blobs.includes(blob) &&
            pickups.length === 2 && pickups[1].fromBlob && pickups[1].type === 'candle';
    }
    return result;
}"""


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for kind in ["lamps", "pickup", "blob", "bridge"]:
            page = browser.new_page()
            page.route("**/*", local)
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(URL, wait_until="domcontentloaded")
            try:
                if kind == "lamps":
                    test_lamps(page)
                    continue
                row = page.evaluate(SCENARIO, kind)
                assert all(row.values()), row
                page.reload(wait_until="domcontentloaded")
                assert page.evaluate({
                    "pickup": "S.inv.flower === 6 && S.pickToday === 1",
                    "blob": "S.disperseTotal === 1 && S.guardDays === 1 && S.blobDrops === 1",
                    "bridge": "myHomePet().status === 'memorial' && myHomePet().firstLightPending",
                }[kind]), "reload mismatch"
                print("PASS", kind, "write failure, rollback, retry, reload")
            except AssertionError as exc:
                errors.append(f"{kind}: {exc}")
            finally:
                page.close()
        browser.close()
    assert not errors, errors


if __name__ == "__main__":
    main()
