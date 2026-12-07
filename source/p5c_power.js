// ================= EMPOWER + ABYSSAL COUNTDOWN =================
// Two dome cards from ROUNDS.
//
// EMPOWER: blocking powers up your next shot. It hits harder, flies faster and glows violet, and wherever it lands your
// dome abilities go off there instead of around you: EMP, Bombs Away, Shockwave, Frost Slam, Overpower, Implode,
// Silence, Healing Field, Supernova, even a spinning Saw. Your aura dome (Static Field, Chilling Presence, Lifestealer) is
// left there for 4 seconds too. With Teleport you blink to where it landed.
// Online: the shot carries an "empowered" flag. Every screen plays the landing where its copy of the shot lands
// (or where the hit was confirmed); each shot's landing only ever plays once per screen.
//
// ABYSSAL COUNTDOWN: stand still to summon dark powers. Standing still charges it (moving drains it at the same rate);
// a faint deep-purple dome fades in and a ring at your feet fills up. Full after 7 seconds: your dome spins wildly and
// blocks nonstop for 5 seconds, setting off every on-block dome ability each time, shredding anyone close like a saw and
// slowly pulling them in. Aura cards are not affected. With no dome abilities it's just a spinning dome that hurts.
// Online: your own game decides when it's full and sends a counter; every screen then plays the 5 seconds itself.

// ---------- Empower ----------
const EMP_DMG=n=>1.6+0.3*(Math.max(1,n)-1), EMP_SPEED=1.6;
let empGlowMat=null, empRingMat=null;
function empowerBullet(b,owner){ if(b.emp) return; b.emp=true; b.dmg*=EMP_DMG(owner.stats.empower|0); b.vel.multiplyScalar(EMP_SPEED); b.tint=0xd7b8ff;
  if(!empGlowMat){ empGlowMat=new T.SpriteMaterial({map:TX.glow,color:col(0xb07aff),blending:T.AdditiveBlending,transparent:true,depthWrite:false}); empRingMat=basic({color:0xffffff}); }
  const gl=new T.Sprite(empGlowMat); gl.scale.setScalar(b.r*15); b.mesh.add(gl);
  const ring=new T.Mesh(orbRingGeo,empRingMat); ring.scale.setScalar(b.r*2.2); ring.rotation.set(rand(0,3),rand(0,3),0); b.mesh.add(ring); b.ring2=ring; }

function empowerLand(b,pos,target){ if(!b.emp||b.empDone) return; b.empDone=true; const f=b.owner; if(!f||state!=='fight') return;
  const key=(NET.on&&b.sid)?'s'+b.sid:'v'+(b.vol||0), seen=f.empFired||(f.empFired=new Set()); if(seen.has(key)) return; seen.add(key); if(seen.size>40) seen.delete(seen.values().next().value);
  const R=f.domeR()*0.9, c=pos.clone();
  shockRing(V3(c.x,c.y+0.05,c.z),0xb07aff,R*1.3,0.5,R*0.2); shockRing(c.clone(),0xffffff,R*1.05,0.3,R*0.1,V3().subVectors(camera.position,c).normalize());
  flashAt(c,0xb07aff,R*2.4,0.25); burst(c,0xd7b8ff,18,R*2.2,0.08,0.45,0); burst(c,0xffffff,8,R*1.4,0.06,0.3,0); SFX.block();
  domeAbilities(f,c,R,true);
  if(f.stats.hasAura){ const g=groundAt(c.x,c.z,c.y+0.6,0.1); addField('aura',g===null?c.clone():V3(c.x,g,c.z),Math.max(2.5,f.stats.auraR*0.85),4,f,1); } // and a copy of your aura dome for 4 seconds
  if(f.stats.teleport>0&&!f.dead) empowerBlink(f,c); }

// Teleport + Empower: blink to where the shot landed (the nearest spot you fit)
function empowerBlink(f,c){ let dest=null;
  for(const r of [0,0.8,1.6,2.4,3.2]){ for(let k=0;k<(r?8:1);k++){ const a=k/8*Math.PI*2, x=c.x+Math.cos(a)*r, z=c.z+Math.sin(a)*r;
      const g=groundAt(x,z,c.y+1.2,0.25); if(g===null||g<c.y-6) continue;
      const test={pos:V3(x,g,z),vel:V3(),radius:f.radius,height:f.height}; resolveWalls(test); const g2=groundAt(test.pos.x,test.pos.z,g+0.3,0.2); if(g2===null) continue; test.pos.y=g2; dest=test.pos; break; }
    if(dest) break; }
  if(!dest){ if(f.isPlayer) floatText(f.center().add(V3(0,1.2,0)),'NO ROOM TO BLINK','status'); return; }
  blinkFx(f,f.pos.clone(),dest.clone()); SFX.shatter(); SFX.teleport(); f.pos.copy(dest); f.visY=dest.y; f.onGround=true; f.dashT=0; f.vel.set(0,0,0); f.invulnT=Math.max(f.invulnT,0.3);
  if(f.isPlayer) floatText(f.center().add(V3(0,1.2,0)),'BLINK!','status'); }

// ---------- Abyssal Countdown ----------
var FX_PULSE=false; // true while Abyssal Countdown re-fires your dome: same effects, fewer repeated words and shards
const ABY={ charge:n=>Math.max(4,7-(Math.max(1,n)-1)), dur:n=>5+(Math.max(1,n)-1), gap:0.25, dps:n=>16*Math.max(1,n), pull:2.4 };
const ABY_PAL=[new T.Color(0x2a0a5a),new T.Color(0x7b2fff),new T.Color(0xb98cff),new T.Color(0x14042c)];
const abyLocal=f=>f.isPlayer||f.ctl==='ai'; // fighters this screen moves itself (you, and bots on the host)
const abyCharge01=f=>f.stats.abyss>0?clamp((f.abyC||0)/ABY.charge(f.stats.abyss),0,1):0;
function abyNoDome(f){ return f.silenceT>0||f.stunT>0||(f===player&&secretNoDome(true)); }

function abyssTick(f,dt){ const s=f.stats; if(!(s.abyss>0)){ f.abyC=0; f.abyT=0; return; }
  if(f.dead||state!=='fight') return;
  if(f.abyT>0){ f.abyT-=dt; f.abyP-=dt;
    if(f.abyP<=0){ f.abyP=ABY.gap; f.abyK=(f.abyK|0)+1;
      if(!abyNoDome(f)){ const blink=s.teleport>0&&abyLocal(f)&&f.abyK%3===1; FX_PULSE=f.abyK>1; try{ doBlock(f,!blink); } finally{ FX_PULSE=false; } } } // every on-block ability, again and again (Teleport every third, so you can still steer)
    const c=f.domeC(), R=f.domeR();
    for(const e of enemies(f)){ if(e.dead) continue; const d=e.center().distanceTo(c);
      if(d<R+0.6) tickDamage(f,'abyAcc'+e.id,ABY.dps(s.abyss),dt,e,'dome',0x9b5cff);
      if(d<R*2.6+2&&e.ctl!=='net'){ const v=V3(c.x-e.pos.x,0,c.z-e.pos.z), L=v.length(); if(L>R*0.6){ v.multiplyScalar(ABY.pull*dt/L); e.pos.add(v); } } } // a slow drag toward you
    if(Math.random()<dt*28){ const a=rand(0,6.28), rr=rand(0.4,1)*R; burst(V3(c.x+Math.cos(a)*rr,c.y+rand(0.1,R*0.8),c.z+Math.sin(a)*rr),Math.random()<0.5?0x7b2fff:0x1c0638,1,1.2,0.1,0.6,-0.4); }
    if(f.abyT<=0){ f.abyT=0; abyssEnd(f); }
    return; }
  if(abyLocal(f)){ const C=ABY.charge(s.abyss), sp=Math.hypot(f.vel.x,f.vel.z)+Math.abs(f.vel.y)*0.4;
    f.abyC=clamp((f.abyC||0)+(sp<0.9?dt:-dt),0,C);
    if(f.abyC>=C&&!abyNoDome(f)){ f.abyN=(f.abyN|0)+1; abyssStart(f); } }
  else f.abyC=(f.abyCr||0)*ABY.charge(s.abyss); } // someone else's: drawn from what their game sends

function abyssStart(f){ const s=f.stats; f.abyT=ABY.dur(s.abyss); f.abyP=0; f.abyK=0; f.abyC=0; f.abyCr=0;
  const c=f.domeC(), R=f.domeR();
  flashAt(V3(c.x,c.y+R*0.5,c.z),0x7b2fff,R*4,0.5); shockRing(V3(c.x,c.y+0.06,c.z),0x9b5cff,R*2.4,0.7,R*0.4); shockRing(V3(c.x,c.y+0.08,c.z),0x2a0a5a,R*3.2,0.9,R*0.6);
  burst(f.center(),0x7b2fff,40,R*3,0.12,0.8,0.3); burst(f.center(),0x14042c,24,R*2,0.16,1.0,0); floatText(f.center().add(V3(0,1.6,0)),'DARK POWER!','status'); SFX.blackhole();
  if(player&&!player.dead&&player.pos.distanceTo(f.pos)<R*3) shakeT=Math.max(shakeT,0.3); }
function abyssEnd(f){ const c=f.domeC(), R=f.domeR(); shatterDome(c,R,0x7b2fff,30,5); SFX.shatter(); f.abyC=0; }

// bots with the card hold still to charge it when nobody is right on top of them
function abyHold(f){ const s=f.stats; let near=1e9; for(const e of enemies(f)) if(!e.dead) near=Math.min(near,e.pos.distanceTo(f.pos));
  if(!(s.abyss>0)||f.abyT>0||f.hp<f.maxHp()*0.35||near<5.5){ f.abyHolding=false; return false; }
  if(!f.abyHolding&&Math.random()<0.005) f.abyHolding=true; // now and then they plant their feet and charge it
  return !!f.abyHolding; }
