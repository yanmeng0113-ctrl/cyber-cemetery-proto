"""Exercise the portable Other profile at 320 px with a real canvas and simulated platform."""
from pathlib import Path
exec(Path(__file__).with_name("wx_cold_journey.py").read_text("utf8").split("def run():")[0])
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    launch((320,568,20,0))
    click("进入星星小园");click("选个空位");waitLabel("登记");click("登记")
    fill("点击输入","小耳朵");click("其他");pic("registration")
    click("过彩虹桥并安家");waitLabel("进屋");click("进屋");r("ready()");tick(8)
    assert owner()["species"]=="other" and not owner()["coat"]
    pic("other-room")
    click("花色");r("ready()");tick(3)
    assert any("1 /" in label or "种" in label for label in labels()),labels()
    pic("selector")
    stored=finish("registration and visible picker for Other")
    launch((390,844,47,34),stored)
    if "进入星星小园" in labels():click("进入星星小园")
    click("小屋");waitLabel("进屋");click("进屋");r("ready()")
    assert owner()["species"]=="other" and owner()["name"]=="小耳朵"
    click("家具");assert owner()["furnish"]["A"]=="cat_tree"
    click("家具");assert owner()["furnish"]=={"A":"none","B":"none"}
    finish("reload and toggle reversible furniture without losing species")
    browser.close()
assert not faults,faults
(out/"report.json").write_text(json.dumps(logbook,ensure_ascii=False,indent=2),encoding="utf8")
