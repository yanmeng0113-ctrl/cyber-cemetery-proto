// Build the game-ready strips from the untouched source plates and the previous
// shipped atlas. Usage: node tools/pack-coat-art.mjs <original wx-minigame> <art> <empty-output>
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const [base,art,out]=process.argv.slice(2);
if(!base||!art||!out)throw Error('Expected baseline wx-minigame, PNG source and build directories');
const baseline=path.join(base,'subpackages/coats/v65/coats');
const dict=JSON.parse(/const COATPACKS = (\{[^\n]+\});/.exec(fs.readFileSync(path.join(base,'src/coats.js'),'utf8'))[1]);
assert.equal(Object.keys(dict).length,149);
if(fs.existsSync(out))assert.equal(fs.readdirSync(out).length,0,'Build into an empty directory');
fs.mkdirSync(out,{recursive:true});
const catRows=["cat-fold-white","cat-fold-cow","cat-curl-tabby","cat-curl-white"];
const eating={
  "03": [
    "cat-long-black",
    "cat-long-calico",
    "cat-long-cream",
    "cat-long-goldshade",
    "cat-munchkin-calico",
    "cat-munchkin-orangewhite",
    "cat-munchkin-cow",
    "cat-short-goldtabby",
    "cat-short-colorpointwhite",
    "cat-long-colorpointwhite",
    "cat-short-goldshade",
    "cat-short-tortoise",
    "cat-curl-orange",
    "cat-short-cream",
    "cat-bobtail-calico",
    "cat-bobtail-tabby"
  ],
  "04": [
    "cat-short-black",
    "cat-short-blue",
    "cat-short-white",
    "cat-fold-blue",
    "cat-short-orange",
    "cat-short-orangewhite",
    "cat-short-silvertabby",
    "cat-short-tabby",
    "cat-short-bluewhite",
    "cat-short-calico",
    "cat-short-colorpoint",
    "cat-short-cow",
    "cat-long-cow",
    "cat-long-orangewhite",
    "cat-long-silver",
    "cat-long-white"
  ],
  "05": [
    "dog-std-black",
    "dog-std-white",
    "dog-std-cream",
    "dog-std-yellow",
    "dog-std-gold",
    "dog-std-redbrown",
    "dog-std-chocolate",
    "dog-std-brindle",
    "dog-std-blackwhite",
    "dog-std-graywhite",
    "dog-std-tricolor",
    "dog-std-spotted",
    "dog-std-merle",
    "dog-shortleg-blackwhite",
    "dog-shortleg-tricolor",
    "dog-shortleg-yellow"
  ],
  "06": [
    "dog-curly-chocolate",
    "dog-curly-cream",
    "dog-curly-redbrown",
    "dog-curly-white",
    "dog-flatface-brindle",
    "dog-flatface-cream",
    "dog-flatface-black",
    "dog-flatface-white",
    "dog-fluffy-gold",
    "dog-fluffy-graywhite",
    "dog-fluffy-white",
    "dog-giant-tricolor",
    "dog-giant-black",
    "dog-giant-white",
    "cat-hairless-gray",
    "cat-hairless-pink"
  ]
};
const updated={},footprints={};
function add(k,pose,id,i,w,h){
  assert(dict[k][pose]); (updated[k]??={})[pose]={id,i,w,h};
}
for(const [i,k] of catRows.entries()){
  add(k,'stand','02',3*i,84,62);
  add(k,'walk1','02',3*i+1,87,56);
  add(k,'walk2','01',4*i,88,56);
  add(k,'standUp','01',4*i+1,78,86);
  add(k,'lie','01',4*i+3,75,49);
  add(k,'eat','01',4*i+2,82,63);
  add(k,'sit','02',3*i+2,73,84);
}
for(const [id,keys] of Object.entries(eating)){
 keys.forEach((k,i)=>add(k,'eat',id,i,k.startsWith('dog-giant-')?96:k.startsWith('dog-')?88:k.startsWith('cat-long-')?90:84));
}
const bob='cat-bobtail-calico',turtle='turtle-land-radial';
add(bob,'walk1','07',0,79,63);add(bob,'walk2','07',1,77,63);add(bob,'standUp','07',2,59,85);
add(turtle,'walk1','07',3,75,44);add(turtle,'walk2','07',4,75,44);add(turtle,'eat','07',5,72,42);
add('cat-short-cream','sit','07',6,60,85);add('dog-flatface-white','sit','07',7,54,84);
add('cat-short-tabby','sit','07',8,67,84);
for(const [i,color] of ['white','brown','gray'].entries()){
 const k='rabbit-longhair-'+color;
 add(k,'lie','rabbit',i,96,96);add(k,'eat','rabbit',i+3,96,96);
}
const sheet=id=>id==='rabbit'?path.join(baseline,'rabbit-rest.webp'):path.join(art,id+'.png');
const sources={};
const exec=(bin,args)=>execFileSync(bin,args,{maxBuffer:32*1024*1024,windowsHide:true});
const ff=args=>exec('ffmpeg',['-hide_banner','-nostdin','-v','error','-threads','1',...args]);
for(const id of ['01','02','03','04','05','06','07']){
 const f=sheet(id),buf=fs.readFileSync(f),w=buf.readUInt32BE(16),h=buf.readUInt32BE(20);
 const a=ff(['-i',f,'-vf','alphaextract','-f','rawvideo','-pix_fmt','gray','pipe:1']);
 assert.equal(a.length,w*h);
 const col=id==='07'||id==='02'?3:4;
 const cuts=({'01':[0,322,630,930,h],'02':[0,400,727,1060,h],'07':[0,453,770,h]})[id]||[0,365,682,990,h];
 const boxes=sources[id]=[];
 for(let j=0;j<cuts.length-1;j++)for(let i=0;i<col;i++){
  let x0=w,x1=0,y0=h,y1=0;
  const l=Math.round(i*w/col),r=Math.round((i+1)*w/col);
  for(let y=cuts[j];y<cuts[j+1];y++)for(let x=l;x<r;x++)if(a[y*w+x]>85){
   x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  assert(x0>=l+2 && x1<r-2 && y0>cuts[j]+1 && y1<cuts[j+1]-2 && x1-x0>100 && y1-y0>90,JSON.stringify([id,i,j,x0,y0,x1,y1]));
  boxes.push([x0-2,y0-2,x1-x0+5,y1-y0+5]);
 }
}
for(const [k,patches] of Object.entries(updated)){
 const args=['-filter_complex_threads','1','-i',path.join(baseline,k+'.webp')];
 const ids=[...new Set(Object.values(patches).map(p=>p.id))];
 for(const id of ids)args.push('-i',sheet(id));
 const graph=[],tiles=[];
 const next={};let cursor=0;
 for(const [name,rect] of Object.entries(dict[k])){
  const patch=patches[name];let src=0,[x,y,w,h,b]=rect;
  let spec='format=rgba,crop='+w+':'+h+':'+x+':'+y;
  if(patch){
   src=1+ids.indexOf(patch.id);
   if(patch.id==='rabbit'){
    b=74;w=h=96;
    spec='format=rgba,crop=96:96:'+(patch.i%3*96)+':'+(patch.i>=3?96:0);
   }else{
    const [cx,cy,cw,ch]=sources[patch.id][patch.i];
    const dh=patch.h||Math.round(ch*patch.w/cw);
    w=patch.w;h=96;b=90;assert(dh<=86&&dh>35);
    spec='format=rgba,crop='+cw+':'+ch+':'+cx+':'+cy+',scale='+w+':'+dh+':flags=lanczos,format=rgba,pad='+w+':96:0:'+(90-dh)+':black@0';
    (footprints[k]??={})[name]=[w,dh];
   }
  }
  const tag='[p'+tiles.length+']';
  graph.push('['+src+':v]'+spec+',pad='+(w+6)+':96:3:0:black@0'+tag);
  tiles.push(tag);next[name]=[cursor+3,0,w,h,b];cursor+=w+6;
 }
 graph.push(tiles.join('')+'hstack=inputs='+tiles.length+',format=bgra[out]');
 ff([...args,'-filter_complex',graph.join(';'),'-map','[out]','-frames:v','1','-c:v','libwebp','-lossless','1','-compression_level','6','-threads','1',path.join(out,k+'.webp')]);
 dict[k]=next;
}
for(const [k,poses] of Object.entries(dict)){
 const seen=new Set(Object.values(poses).map(p=>p.join(',')));
 assert.equal(seen.size,Object.keys(poses).length,k);
}
const meta={updated,footprints,sources,dict};
fs.writeFileSync(path.join(out,'pose-build.json'),JSON.stringify(meta,null,2));
console.log('Packed',Object.keys(updated).length,'strips;',Object.values(updated).flatMap(p=>Object.keys(p)).length,'frames supplied. No duplicated rectangles.');
