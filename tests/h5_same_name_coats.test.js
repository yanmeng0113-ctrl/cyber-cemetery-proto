'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(process.env.GARDEN_H5_SOURCE || path.join(__dirname,'../index.html'),'utf8');
function section(first, after) {
  const start = src.indexOf(first), end = src.indexOf(after, start);
  assert.ok(start !== -1 && end > start, first);
  return src.slice(start,end);
}
const functions = [
  section('function migrateStarLamp(record){','try{ normalizeSave(); }'),
  section('function catCanvasFor(pet, pose){','function drawCatSprite('),
].join('\n');
const make = (id, coat, extra={}) => ({
  id, name:'噗噗', species:'cat', status:'memorial', coat,
  photo:'data:image/jpeg;base64,' + id, plot:0, counts:{candle:1}, ...extra,
});
function coldRead(pets) {
  const S = {pets: JSON.parse(JSON.stringify(pets))};
  const context = {
    S, PLOTS:[], migrateDayKeys(){}, rollDay(){}, settleBowl(){},
    photoCatCanvas: () => 'legacy-photo-atlas', PCATR: {},
    coatPackCanvas: key => [key,{}], photoTexCanvas: () => null,
    defaultPackCanvas: () => null, recoloredCat: () => null,
    ATLAS3: null, CATR:{}
  };
  const result = vm.runInNewContext(functions + '\nnormalizeSave(); S.pets.map(p => catCanvasFor(p,"stand")?.[0] ?? null);',context);
  return {pets:S.pets, sprites:Array.from(result)};
}
test('cold-read keeps two new same-name photographed cats on their own chosen coats', () => {
  const pets=[make('alpha','cat-short-tabby'),make('beta','cat-long-white')];
  const {pets:stored,sprites}=coldRead(pets);
  assert.deepEqual(sprites,pets.map(p=>p.coat));
  assert.deepEqual(stored.map(p=>[p.id,p.photo,p.coat,p.counts.candle,p.pack]),pets.map(p=>[p.id,p.photo,p.coat,1,undefined]));
});
test('cold-read preserves an already assigned legacy pack without disturbing a manually chosen coat', () => {
  const pets=[make('legacy','cat-short-tabby',{pack:'photo'}),make('edited','cat-long-white',{customCoat:true})];
  const first=coldRead(pets), reopened=coldRead(first.pets);
  assert.deepEqual(reopened.sprites,['legacy-photo-atlas','cat-long-white']);
  assert.deepEqual(reopened.pets.map(p=>[p.id,p.photo,p.coat,p.counts.candle,p.pack,p.customCoat]),
    pets.map(p=>[p.id,p.photo,p.coat,1,p.pack,p.customCoat]));
});
