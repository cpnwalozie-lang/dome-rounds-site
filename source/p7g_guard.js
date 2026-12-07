// ================= REFEREE CHECKS (anti-cheat) =================
// Each player's game sends its own moves, shots, domes, cards and hits. The player running the match (the host) is the
// referee: it decides health, knockouts and score. Before, it believed whatever the others sent, so someone who edited
// their copy of the game could send fake hits, claim 80 cards or keep their dome up forever. Now the referee checks:
//  - hits: only your own shots, only shots you actually fired, each pellet hits each player once, near where they are
//  - shots: no faster than your cards allow, counting ammo and reload time (with room to spare for lag)
//  - cards: no more than the picks you've had (plus the secret's cards if you really hold it)
//  - domes: not while yours is still cooling down, and never while you hold the secret
// Anything that fails is ignored, so a cheat does nothing. These checks only run on the referee's screen.
const GUARD={ n:0, why:{} };
function refOn(){ return !!NET.on&&(NET.kind==='battle'?(typeof btHost==='function'&&btHost()):NET.role==='host'); }
function guardFlag(f,why){ GUARD.n++; GUARD.why[why]=(GUARD.why[why]||0)+1; if(f) f.guardN=(f.guardN|0)+1; }
function guardHolder(f){ try{ return typeof SEC!=='undefined'&&!!SEC.holder&&secFighter(SEC.holder)===f; }catch(e){ return false; } }

// ---- cards: you get one pick per round (one per knockout in Battle, plus your first) ----
// Between matches their game can still be sending last match's cards for a moment: those get trimmed but don't count as cheating.
function guardCards(f,ids){ if(!refOn()) return ids;
  const picks=NET.kind==='battle'?(f.deaths|0)+2:Math.max(1,roundNum|0);
  const max=picks+(guardHolder(f)?SECRET_CARDS.length:0);
  if(ids.length<=max) return ids; if(state==='fight') guardFlag(f,'cards'); /*DEBUG-START*/if(window.__gl) window.__gl.push([state,roundNum|0,ids.length,max,NET.mid,Math.round(performance.now())]);/*DEBUG-END*/ return ids.slice(0,max); }

// ---- domes ----
function guardDome(f){ if(!refOn()) return true;
  if(guardHolder(f)){ guardFlag(f,'dome'); return false; }
  if(f.stats.refresh>0) return true;                       // Refresh resets the cooldown when they deal damage; that can arrive a moment later
  if((f.blockCdT||0)>0.7){ guardFlag(f,'dome'); return false; } // still cooling down here (0.7s of leeway for a laggy connection)
  return true; }

// ---- shots: a bucket of shots that refills at the rate your ammo and reload allow ----
function guardShotRate(f){ const s=f.stats, per=1+(s.burst|0), cap=s.ammo*per+3;
  let rate;
  if(s.pact>0||s.scavenger>0) rate=per/Math.max(0.035,s.fireInt)*1.5;     // these reload themselves, so allow the full fire rate
  else { rate=cap/(s.reload*0.75); if(s.tacreload>0) rate=Math.max(rate,cap/(s.blockCd*0.6)); }
  return {cap,rate}; }
function guardShot(f,s){ if(!refOn()) return true; const now=performance.now();
  if(f.dead){ if(!f.gDeadAt) f.gDeadAt=now; if(now-f.gDeadAt>700) return false; } else f.gDeadAt=0;
  const {cap,rate}=guardShotRate(f); const G=f.gShot||(f.gShot={t:now,n:cap});
  G.n=Math.min(cap,G.n+(now-G.t)/1000*rate); G.t=now;
  if(G.n<1){ guardFlag(f,'shots'); return false; }
  G.n-=1; const ok=f.gSid||(f.gSid=new Map()); ok.set(s[0],now); f.gLastShot=now;
  if(s[7]===1){ if(f.gEmp&&f.stats.empower>0) f.gEmp=false; else { s[7]=0; guardFlag(f,'empower'); } } // Empower needs a dome first
  if(ok.size>160) for(const [k,t] of ok){ if(now-t>8000) ok.delete(k); else break; }
  return true; }

// ---- hits: returns why a hit doesn't count, or 0 if it does ----
function guardHit(peer,owner,tgt,h,pos){ if(!refOn()) return 0; const now=performance.now();
  if(owner.peer!==peer){ guardFlag(null,'owner'); return 'owner'; }      // you can only report hits from your own shots
  const sid=h[2]|0, pi=h[3]|0, refl=h[8]>0;
  if(refl){ if(now-(owner.domeAt||-1e9)>4000){ guardFlag(owner,'reflect'); return 'reflect'; } } // a bounced-back shot needs a dome that was up
  else { if(!(owner.gSid&&owner.gSid.has(sid))){ guardFlag(owner,'noshot'); return 'noshot'; }    // a shot they actually fired
    if(pi<0||pi>=Math.max(1,owner.stats.pellets)+1){ guardFlag(owner,'pellet'); return 'pellet'; } }
  const key=(refl?'r':'')+sid+':'+pi+':'+tgt.slot, seen=owner.gHit||(owner.gHit=new Map());   // each pellet hits each player once
  if(seen.has(key)){ guardFlag(owner,'twice'); return 'twice'; }
  const s=owner.stats, big=s.size*(1+4*(s.grow|0))*3;                    // close to where the target really is
  if(pos.distanceTo(tgt.center())>8+big+tgt.vel.length()*0.6){ guardFlag(owner,'far'); return 'far'; }
  seen.set(key,now); if(seen.size>300) for(const [k,t] of seen){ if(now-t>10000) seen.delete(k); else break; }
  return 0; }

// ---- Abyssal Countdown: only once it could really have charged (standing still for most of the charge time) ----
function guardAbyss(f){ if(!refOn()) return true; const now=performance.now(), s=f.stats;
  if(guardHolder(f)){ guardFlag(f,'abyss'); return false; }
  const since=now-Math.max(f.gAbyEnd||0,f.gRoundAt||0); if(since<ABY.charge(s.abyss)*0.75*1000){ guardFlag(f,'abyss'); return false; }
  f.gAbyEnd=now+ABY.dur(s.abyss)*1000; return true; }
// ---- the secret: you have to have fired a shot just now to have hit it ----
function guardSecret(f){ if(!refOn()) return true; if(!f||f===player) return true; if(performance.now()-(f.gLastShot||-1e9)>4000){ guardFlag(f,'secret'); return false; } return true; }
function guardReset(f){ f.gShot=null; f.gSid=null; f.gHit=null; f.gDeadAt=0; f.gLastShot=0; f.gEmp=false; f.gAbyEnd=0; f.gRoundAt=performance.now(); }
/*DEBUG-START*/window.__guard={GUARD,refOn,guardCards,guardDome,guardShot,guardHit};/*DEBUG-END*/
