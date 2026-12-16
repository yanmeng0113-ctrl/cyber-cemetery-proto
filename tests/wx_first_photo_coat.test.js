'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const {wantsFirstCatCoat, sampleFirstCatCoat, COAT_LINES, COAT_HEX} = require('../wx-minigame/src/coats');
const {validateSave, freshState, mkPet} = require('../wx-minigame/src/state');
const base = {species:'cat', coat:'cat-short-tabby', firstPhotoCoatPending:true};

test('only new unedited cats can get a first-photo coat, regardless of name', () => {
  assert.equal(wantsFirstCatCoat({...base,name:'噗噗'}),true);
  assert.equal(wantsFirstCatCoat({...base,name:'米糕'}),true);
  for (const change of [{firstPhotoCoatPending:undefined},{firstPhotoCoatPending:'yes'},{species:'dog'},
    {customCoat:true},{pack:'photo'},{photo:'image'},{photoPath:'old'},{breed:'布偶猫'},{coat:'cat-long-white'}]) {
    assert.equal(wantsFirstCatCoat({...base,...change}),false,JSON.stringify(change));
  }
});

test('legacy saves stay unchanged, a new untouched choice survives reload', () => {
  const s=freshState(), p=mkPet('噗噗','cat','prereg','#33333a',0,0,'','',true);
  p.coat=base.coat; s.pets.push(p);
  const restored=validateSave(s).pets.at(-1);
  assert.equal(restored.coat,p.coat);
  assert.equal(wantsFirstCatCoat(restored),false);
  p.firstPhotoCoatPending=true;
  assert.equal(wantsFirstCatCoat(validateSave(s).pets.at(-1)),true);
});

test('unavailable or malformed pixel readback does not invent a coat', () => {
  for (const ctx of [null,{}, {getImageData(){throw Error('no readback');}},
    {getImageData(){return {data:new Uint8Array(1)};}}, {getImageData(){return null;}}]) {
    assert.equal(sampleFirstCatCoat(ctx,48,64),null);
  }
});

test('central crop matches the real H5 snap and nearest-coat functions, including a 1px image', () => {
  const src=fs.readFileSync(require.resolve('../index.html'),'utf8');
  const part=(a,b)=>{const i=src.indexOf(a), j=src.indexOf(b,i+1);assert.ok(i>=0 && j>i);return src.slice(i,j);};
  const fields={regSpecies:{value:'cat'}, regBreed:{value:''}, regCoat:{value:''}};
  const context=vm.createContext({document:{getElementById:k=>fields[k]}, COAT_LINES, COAT_HEX, BREED_LINE:{}});
  vm.runInContext(part('const COAT_SNAP =','/* ===== v0.16') + part('function coatLineFor(', 'function coatDefaultFor(') +
    part('function preselectCoatByColor(', 'document.getElementById("regSpecies").addEventListener("change", syncCoatRow);'),context);
  for (const rgb of [0xf2ede4,0xe8e0d0,0xd9a45b,0xb8b0a8,0x8a6642,0x33333a,0x7fb6d9,0x010101,0xff8a23,0xffffff,0x9a7d55]) {
    for(const [width,height] of [[1,1],[63,65],[480,270]]) {
      const g={getImageData(x,y,w,h) {
        assert.deepEqual([x,y,w,h],[width>>2,height>>2,Math.max(1,width>>1),Math.max(1,height>>1)]);
        const data=new Uint8ClampedArray(w*h*4);
        for (let i=0;i<data.length;i+=4)data.set([rgb>>16,(rgb>>8)&255,rgb&255,255],i);
        return {data};
      }};
      context.cv={getContext:()=>g,width,height};
      vm.runInContext('preselectCoatByColor(snapCoatFromCanvas(cv)[0])',context);
      assert.equal(sampleFirstCatCoat(g,width,height),'cat-short-'+fields.regCoat.value,rgb.toString(16));
    }
  }
});
