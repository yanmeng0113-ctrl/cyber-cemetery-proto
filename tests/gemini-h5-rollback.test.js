const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("garden change exceptions roll back the same pet and array and never save", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const source = html.match(/function commitGarden\(change,credit=true\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(source);
  const pet = { name:"花花", bowl:3 };
  const pets = [pet], S = { pets, sparks:4 }, rewardQ = [];
  let saves = 0;
  const ctx = { S, rewardQ, housePet:null, gardenNotices:null,
    save() { ++saves; return true; }, structuredClone };
  vm.runInNewContext(source,ctx);
  assert.throws(() => ctx.commitGarden(() => {
    pet.bowl=0; pet.temporary=true; pets.push({name:"临时"});
    S.sparks=99; S.temp=1; ctx.gardenNotices.push("不应显示");
    throw new Error("test write preparation error");
  },false), /test write preparation error/);
  assert.equal(S.pets,pets);
  assert.equal(S.pets[0],pet);
  assert.equal(S.pets.length,1);
  assert.equal(pet.bowl,3);
  assert.equal(S.sparks,4);
  assert.equal(Object.hasOwn(S,"temp"),false);
  assert.equal(Object.hasOwn(pet,"temporary"),false);
  assert.equal(ctx.gardenNotices,null);
  assert.deepEqual(rewardQ,[]);
  assert.equal(saves,0);
});
