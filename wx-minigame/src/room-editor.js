// 仅编辑副本。主人确认并成功保存后才替换陈设，不增减背包物品。
const { ROOM_W, TOY_SLOTS, FURN_KITS, FURN_ALTS, FURN_ITEMS, OFF_NAMES, OFFR,
  furnishOf, moveToy, drawRoomProps } = require('./furniture');
const { isImageReady, showToast } = require('./wx-adapter');

function openLayout(pet) {
  return { pet:{...pet, furnish:{...furnishOf(pet)}, offerings:pet.offerings.map(t=>({...t}))}, selected:-1 };
}

function drawLayout(ctx, view, assets, draft, now, button, close, rounded) {
  const pet=draft.pet, w=view.w, mid=w/2, top=view.menuBottom+6, bottom=view.h-view.safeBottom;
  const short=bottom-top<605;
  const header=short?47:60;
  const side=Math.max(86,Math.min(w-22,bottom-top-header-(short?193:234)));
  const x=mid-side/2,y=top+header;
  const label=(value,cx,cy,size,color='#344d32',weight='600')=>{
    ctx.fillStyle=color;ctx.textAlign='center';ctx.font=weight+' '+size+'px sans-serif';
    ctx.fillText(value,cx,cy);
  };
  ctx.fillStyle='#faf5e6';ctx.fillRect(0,0,w,view.h);
  button(12,top,60,38,'取消',()=>close(false),{radius:19});
  label('布置小屋',mid,top+19,18);
  button(w-72,top,60,38,'保存',()=>close(true),{radius:19,bg:'#547646',border:'#476f3e',color:'#fffef5'});
  ctx.save();
  rounded(ctx,x,y,side,side,16);
  ctx.clip();
  ctx.translate(x,y);ctx.scale(side/ROOM_W,side/ROOM_W);
  const plan=drawRoomProps(ctx,pet,now,assets);
  const selected=plan.toys.find(t=>t.index===draft.selected);
  // 编号随实际落点显示，前排的 5 / 6 / 4 也能与下方按钮一一对照。
  // 标记按屏幕像素保持可读；描边只在选择后出现，避免挡住小摆件。
  const unit=ROOM_W/side;
  TOY_SLOTS.forEach(([tx,ty],slot)=>{
    const active=selected && slot===selected.slot;
    if (selected) {
      ctx.beginPath();ctx.ellipse(tx,ty-26,46,42,0,0,2*Math.PI);
      ctx.fillStyle=active?'rgba(255,242,140,.18)':'rgba(255,249,204,.12)';ctx.fill();
      ctx.lineWidth=(active?2:1.2)*unit;ctx.strokeStyle=active?'#496b38':'#fffadd';ctx.stroke();
    }
    const bx=tx+36, by=ty-54, radius=7*unit;
    ctx.beginPath();ctx.arc(bx,by,radius,0,2*Math.PI);
    ctx.fillStyle=active?'#547646':'rgba(255,253,240,.94)';ctx.fill();
    ctx.lineWidth=unit;ctx.strokeStyle=active?'#416034':'#bda67c';ctx.stroke();
    label(String(slot+1),bx,by,10*unit,active?'#fffef5':'#6c593b');
  });
  ctx.restore();
  rounded(ctx,x,y,side,side,16);
  ctx.strokeStyle='#c3a370';ctx.lineWidth=1.2;ctx.stroke();
  function choose(slot) {
    const here=plan.toys.find(t=>t.slot===slot);
    if (!selected) {
      if (here) draft.selected=here.index;
      else showToast('先选一件玩具，再选位置');
    } else {
      if (selected.slot!==slot) moveToy(pet.offerings,draft.selected,slot);
      draft.selected=-1;
    }
  }
  // 预览图可以直接点，短屏也可通过下方六个等宽按钮操作。
  const base=y+side, height=bottom-base;
  const sy=base+height*.10;
  const help=selected?('已选 '+(selected.slot+1)+' 号'+OFF_NAMES[selected.id]+' · 点目标移动 / 互换'):
    plan.toys.length?'点玩具选中，再点目标编号移动 / 互换':'先在小屋放一件玩具，就能调整位置';
  label(help,mid,sy,w<350?11:13,'#6c593b','500');
  const margin=12, gap=5, tw=(w-margin*2-5*gap)/6, th=Math.min(56,height*.225);
  const row=base+height*.19;
  TOY_SLOTS.forEach(([tx,ty],slot)=>{
    const toy=plan.toys.find(t=>t.slot===slot), active=selected && slot===selected.slot;
    const left=margin+(tw+gap)*slot;
    button(left,row,tw,th,toy?'':String(slot+1),()=>choose(slot),{
      radius:12,bg:active?'#e5f0d7':'#fffdf5',border:active?'#547943':'#d6c8a9',
      borderWidth:active?2.4:1,color:'#8b7b60'});
    if (toy && isImageReady(assets.imgOfferings)) {
      const [a,b,c,d]=OFFR[toy.id], k=Math.min((tw-17)/c,(th-14)/d);
      ctx.drawImage(assets.imgOfferings,a,b,c,d,left+(tw-c*k)/2+3,row+(th-d*k)/2+3,c*k,d*k);
      label(String(slot+1),left+9,row+10,10,active?'#3e6233':'#8b7b60');
    }
  });
  const baseKit=FURN_KITS[pet.species] || FURN_KITS.cat;
  const alt=FURN_ALTS[pet.species] || {};
  for (const [i,slot] of ['A','B'].entries()) {
    const ty=base+height*(i ? .72 : .46);
    const ids=[baseKit[i],alt[slot],'none'].filter(Boolean);
    const start=w<350?53:64;
    const cw=(w-start-margin-(ids.length-1)*gap)/ids.length;
    const ch=Math.min(50,height*.219);
    label(i?'休息':'活动',start/2+3,ty+ch/2,13);
    ids.forEach((id,j)=>{
      const active=(pet.furnish[slot] || 'none')===id;
      const title=id==='none'?'收起':FURN_ITEMS[id].name;
      button(start+j*(cw+gap),ty,cw,ch,title,()=>{pet.furnish[slot]=id;},{
        radius:12,bg:active?'#e6f0da':'#fffdf6',border:active?'#658749':'#d9c9a6',
        borderWidth:active?2:1,fontSize:Math.min(13,Math.floor((cw-9)/title.length))});
    });
  }
  return (px,py)=>{
    if (px<x || px>x+side || py<y || py>y+side) return;
    const tx=(px-x)*ROOM_W/side,ty=(py-y)*ROOM_W/side;
    // 小屏玩具图案很小，使用至少 44px 的触控区域；相邻区域按最近中心裁决。
    let best=-1, distance=Infinity;
    TOY_SLOTS.forEach(([sx,sy],i)=>{
      const dx=Math.abs(sx-tx),dy=Math.abs(sy-26-ty),d=Math.hypot(dx,dy);
      if (dx<=22*unit && dy<=22*unit && d<distance) {distance=d;best=i;}
    });
    if (best>=0) choose(best);
  };
}
module.exports={openLayout,drawLayout};
