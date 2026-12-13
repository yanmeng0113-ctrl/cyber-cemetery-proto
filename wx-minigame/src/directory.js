// 全园地图的可点选名录与心愿小屋共用同一套宠物肖像。
const wxAdapter = require('./wx-adapter');
const { COATPACKS, DEFAULT_COAT, REG_SPECIES } = require('./coats');
const { isMine } = require('./state');
const { drawPawIcon } = require('./icons');

function portrait(ctx, pet, x, baseline, size) {
  const key=pet.coat || DEFAULT_COAT[pet.species];
  const pack=COATPACKS[key];
  const r=pack && (pack.stand || pack.front || pack.side0);
  const img=r && wxAdapter.ensureSubpackage('coats') && wxAdapter.loadImage('assets/v65/coats/'+key+'.webp');
  if (!r || !wxAdapter.isImageReady(img)) {
    drawPawIcon(ctx,x,baseline-size/2,size*.32,'#925c3e');
    return;
  }
  const k=size/Math.max(r[2], r[3]);
  ctx.drawImage(img,r[0],r[1],r[2],r[3],x-r[2]*k/2,baseline-r[4]*k,r[2]*k,r[3]*k);
}

function drawDirectory(ctx, view, state, pager, button, fit, exit, travel) {
  const w=view.w, top=view.menuBottom+6, bottom=view.h-view.safeBottom-12;
  const left=Math.max(14,(w-540)/2), span=w-2*left;
  const name=pager.term.toLowerCase();
  const items=state.pets.filter(p=>p.status==='memorial' &&
    (!name || p.name.toLowerCase().includes(name) || String(p.plot)===name))
    .sort((a,b)=>Number(isMine(state,b))-Number(isMine(state,a)) || a.plot-b.plot);
  const listY=top+106, maxHeight=bottom-listY-54;
  const count=Math.max(1,Math.min(9,Math.floor(maxHeight/60)));
  const step=Math.min(76,maxHeight/count), pages=Math.max(1,Math.ceil(items.length/count));
  pager.page=Math.min(pager.page,pages-1);
  ctx.fillStyle='#f5efd9';ctx.fillRect(0,0,w,view.h);
  ctx.textAlign='center';ctx.font='700 19px sans-serif';ctx.fillStyle='#324932';
  ctx.fillText('园友名录',w/2,top+19);
  button(left,top,60,38,'地图',exit,{radius:19});
  ctx.font='500 12px sans-serif';ctx.fillStyle='#556e46';
  ctx.fillText(items.length+' 位',w-left-27,top+20);
  button(left,top+49,span-66,43,pager.term || '输入名字或纪念石编号',async()=>{
    const text=await wxAdapter.promptText(pager.term,24);
    if (text!==null) {pager.term=text; pager.page=0;}
  },{bg:'#fffdf5',border:'#d8cca8',color:'#576747'});
  button(w-left-59,top+49,59,43,'全部',()=>{pager.term='';pager.page=0;},{bg:'#e6efd9',border:'#b1c59a'});
  items.slice(pager.page*count,(pager.page+1)*count).forEach((p,i)=>{
    const y=listY+i*step, mid=y+(step-7)/2, mine=isMine(state,p);
    button(left,y,span,step-7,'',()=>travel(p),{bg:mine?'#e8f0da':'#fffdf6',border:mine?'#94af7b':'#e2d8bd',borderWidth:1.2});
    portrait(ctx,p,left+31,mid+17,39);
    ctx.textAlign='left';ctx.fillStyle='#334b30';ctx.font='700 15px sans-serif';
    ctx.fillText(fit(p.name,span-133),left+61,mid-9);
    const sp=REG_SPECIES.find(item=>item.key===p.species);
    ctx.font='500 12px sans-serif';ctx.fillStyle='#656a50';
    ctx.fillText((mine?'自家 · ':'')+(sp?sp.label:'')+' · '+p.plot+' 号纪念石',left+61,mid+12);
    ctx.fillStyle='#557e40';ctx.font='600 13px sans-serif';ctx.textAlign='right';
    ctx.fillText('前往  ›',w-left-15,mid);
  });
  ctx.textAlign='center';ctx.fillStyle='#3e5834';ctx.font='600 14px sans-serif';
  if (!items.length) ctx.fillText(pager.term?'没找到，换个名字或编号试试':'还没有登记纪念石',w/2,listY+62);
  if (pages>1) {
    button(left,bottom-43,82,43,'上一页',()=>{pager.page=(pager.page+pages-1)%pages;});
    button(w-left-82,bottom-43,82,43,'下一页',()=>{pager.page=(pager.page+1)%pages;});
    ctx.fillText((pager.page+1)+' / '+pages,w/2,bottom-21);
  }
}

function wishShelf(ctx, pets, selected, x, y, w, h, buttons, pick, lit, now) {
  ctx.save();
  if (lit) {
    const pulse=.82+.1*Math.sin(now/740);
    const glow=ctx.createRadialGradient(x+w*.5,y+h*.67,1,x+w*.5,y+h*.67,w*.52);
    glow.addColorStop(0,'rgba(255,218,126,'+(.55*pulse)+')');
    glow.addColorStop(1,'rgba(255,205,112,0)');
    ctx.fillStyle=glow;ctx.fillRect(x,y,w,h);
    for (const pos of [.408,.59]) {
      const cx=x+w*pos, cy=y+h*.594;
      const halo=ctx.createRadialGradient(cx,cy,1,cx,cy,w*.099);
      halo.addColorStop(0,'rgba(255,255,231,.98)');halo.addColorStop(.22,'rgba(255,208,91,.84)');halo.addColorStop(1,'rgba(255,183,59,0)');
      ctx.fillStyle=halo;ctx.fillRect(cx-w*.10,cy-w*.10,w*.20,w*.20);
    }
  }
  // 按实际木板的三排高度对齐。第一排上方空间更窄。
  pets.forEach((pet,i)=>{
    const row=Math.floor(i/4), col=i%4;
    const n=Math.min(4,pets.length-row*4);
    const cx=x+w*(.5+(col-(n-1)/2)*.132), base=y+h*[.12,.31,.502][row];
    const size=h*(row===0 ? .112 : .155);
    if (selected===pet) {
      ctx.fillStyle='rgba(255,245,187,.9)';
      ctx.beginPath();ctx.ellipse(cx,base-size*.45,size*.61,size*.56,0,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='#b68032';ctx.lineWidth=1;ctx.stroke();
    }
    portrait(ctx,pet,cx,base,size);
    buttons.push({x:cx-w*.064,y:base-h*(row===0 ? .12 : .17),w:w*.128,h:h*.18,onClick:()=>pick(pet.id)});
  });
  ctx.restore();
}
module.exports={drawDirectory,wishShelf};
