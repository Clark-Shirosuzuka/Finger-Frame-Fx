// Canvas-2D effect compositor.
// The camera is drawn mirrored exactly as the visible <video>, then clipped to
// the tracked fingertip quadrilateral. This deliberately follows the proven
// finger-frame implementation pattern: no cropped/warped camera texture is
// required, so moving the fingers cannot desynchronise the effect from the
// camera image.

function clamp01(v){ return Math.max(0, Math.min(1, v)); }

function drawMirrored(ctx, video, w, h, mirror=true, source=null){
  ctx.save();
  if(mirror){ ctx.translate(w,0); ctx.scale(-1,1); }
  if(source){
    const sw=source.videoWidth||source.naturalWidth||source.width;
    const sh=source.videoHeight||source.naturalHeight||source.height;
    if(sw&&sh) ctx.drawImage(source,0,0,sw,sh,0,0,w,h);
  } else if(video && video.videoWidth){
    // Match the CSS object-fit: cover presentation exactly.
    const sw=video.videoWidth, sh=video.videoHeight;
    const srcAspect=sw/sh, dstAspect=w/h;
    let sx=0,sy=0,cw=sw,ch=sh;
    if(srcAspect>dstAspect){ cw=sh*dstAspect; sx=(sw-cw)/2; }
    else { ch=sw/dstAspect; sy=(sh-ch)/2; }
    ctx.drawImage(video,sx,sy,cw,ch,0,0,w,h);
  }
  ctx.restore();
}

function quadPath(ctx,q){
  ctx.beginPath();
  ctx.moveTo(q[0].x,q[0].y);
  for(let i=1;i<q.length;i++) ctx.lineTo(q[i].x,q[i].y);
  ctx.closePath();
}

function quadBBox(q){
  return {x0:Math.min(...q.map(p=>p.x)),y0:Math.min(...q.map(p=>p.y)),x1:Math.max(...q.map(p=>p.x)),y1:Math.max(...q.map(p=>p.y))};
}

export const EFFECT_NAMES=['neon','scan','vibrant','glitch','glow','hologram','chroma','zoom','portal','ripple','thermal','prism','invert','glass','vhs','pixel',
  'mirror','kaleidoscope','liquid','heat','duotone','sketch','bloom','lens','feedback','monochrome'];

export class EffectRenderer {
  constructor(canvas){
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d',{alpha:true,desynchronized:true});
    if(!this.ctx) throw new Error('Canvas 2D is not supported.');
    this.currentEffect='neon';
    this.previousEffect=null;
    this.transitionStart=0;
    this.transitionMs=420;
    this.transitionStyle='morph';
    this.sourceMode='camera';
    this.video=null;
    this.source=null;
    this.mirror=true;
    this.params={intensity:0.78,glow:0.72,glitch:0.62,rgbSplit:0.58,scanline:0.62,speed:1,motionReactivity:0.7,trailAmount:0.55,trailDuration:0.32};
    this.motion={speed:0,vx:0,vy:0,rotationSpeed:0,rotation:0,reactivity:0.7,contentZoom:1,contentRotation:0,pinchPulse:0,pinchStrength:0.35};
    this._scratch=document.createElement('canvas');
    this._scratchCtx=this._scratch.getContext('2d');
    this._trailFrames=[];
    this._trailMax=5;
    this._trailPool=[];
    this._pixelCanvas=document.createElement('canvas');
    this._pixelCtx=this._pixelCanvas.getContext('2d');
    this._impactUntil=0; this._impactCx=0; this._impactCy=0; this._impactSize=0; this._impactAngle=0;
    this._impactArmed=true;
  }
  resize(w,h){
    this.canvas.width=w; this.canvas.height=h;
    this._scratch.width=w; this._scratch.height=h;
    this._trailFrames.length=0;
    this._trailPool.length=0;
    for(let i=0;i<this._trailMax;i++){ const c=document.createElement('canvas'); c.width=w; c.height=h; this._trailPool.push(c); }
  }
  setSourceMode(mode){ this.sourceMode=mode==='media'?'media':'camera'; }
  updateCameraSource(video,mirror=true){ this.video=video; this.mirror=mirror; this.source=null; }
  setTextureSource(source){ this.source=source; }
  setParams(p){
    let changed=false;
    for(const k of Object.keys(p)){ if(this.params[k]!==p[k]){ changed=true; break; } }
    if(changed) this.params={...this.params,...p};
  }
  setTransitionStyle(style){
    const allowed=['fade','morph','glitch','flash','swipe'];
    this.transitionStyle=allowed.includes(style)?style:'morph';
  }
  setEffect(name, transitionStyle=null){
    if(!EFFECT_NAMES.includes(name)||name===this.currentEffect) return;
    this.previousEffect=this.currentEffect;
    this.currentEffect=name;
    if(transitionStyle) this.setTransitionStyle(transitionStyle);
    this.transitionStart=performance.now();
  }
  clear(){ this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height); }

  _ensureScratch(w,h){
    const ww=Math.max(2,Math.ceil(w)), hh=Math.max(2,Math.ceil(h));
    if(this._scratch.width!==ww || this._scratch.height!==hh){
      this._scratch.width=ww; this._scratch.height=hh;
    }
    return this._scratchCtx;
  }

  _localRegion(q, padding=18){
    const W=this.canvas.width,H=this.canvas.height;
    const b=quadBBox(q);
    const x0=Math.max(0,Math.floor(b.x0-padding));
    const y0=Math.max(0,Math.floor(b.y0-padding));
    const x1=Math.min(W,Math.ceil(b.x1+padding));
    const y1=Math.min(H,Math.ceil(b.y1+padding));
    return {x:x0,y:y0,w:Math.max(2,x1-x0),h:Math.max(2,y1-y0),W,H};
  }

  // Convert a screen-space region into the exact source rectangle that is
  // visible there. The <video> element is mirrored with CSS, so when mirror
  // is enabled the source X interval must be mirrored BEFORE drawing. The
  // old code cropped the unmirrored interval and then flipped that crop,
  // which sampled the wrong side of the person's head (very obvious in the
  // monochrome/chroma effect).
  _cameraSourceRect(region){
    const {x,y,w,h,W,H}=region;
    const sw=this.video.videoWidth, sh=this.video.videoHeight;
    const srcAspect=sw/sh, dstAspect=W/H;
    let coverW=sw, coverH=sh, cropX=0, cropY=0;
    if(srcAspect>dstAspect){ coverW=sh*dstAspect; cropX=(sw-coverW)/2; }
    else { coverH=sw/dstAspect; cropY=(sh-coverH)/2; }
    let sx=cropX+(x/W)*coverW;
    const sy=cropY+(y/H)*coverH;
    const srw=(w/W)*coverW;
    const srh=(h/H)*coverH;
    if(this.mirror){
      sx=sw-(sx+srw);
    }
    return {sx,sy,srw,srh};
  }

  _drawSourceLocal(ctx, region, filter='none', alpha=1, transform=1){
    const {x,y,w,h,W,H}=region;
    const scratch=this._ensureScratch(w,h);
    scratch.save();
    scratch.clearRect(0,0,w,h);
    scratch.globalAlpha=clamp01(alpha);
    scratch.filter=filter;
    const baseScale = typeof transform === 'number' ? transform : 1;
    const contentScale = Math.max(0.85, Math.min(1.2, Number(this.motion.contentZoom)||1));
    const contentRotation = Number(this.motion.contentRotation)||0;
    if(baseScale!==1 || contentScale!==1 || contentRotation!==0){
      scratch.translate(w/2,h/2);
      scratch.rotate(contentRotation);
      scratch.scale(baseScale*contentScale,baseScale*contentScale);
      scratch.translate(-w/2,-h/2);
    }

    if(this.sourceMode==='media' && this.source){
      const sw=this.source.videoWidth||this.source.naturalWidth||this.source.width;
      const sh=this.source.videoHeight||this.source.naturalHeight||this.source.height;
      if(sw&&sh){
        const sx=x/W*sw, sy=y/H*sh, srw=w/W*sw, srh=h/H*sh;
        scratch.drawImage(this.source,sx,sy,srw,srh,0,0,w,h);
      }
    } else if(this.video && this.video.videoWidth){
      const {sx,sy,srw,srh}=this._cameraSourceRect(region);
      // The source rectangle is selected from the mirrored screen position.
      // Because that interval is still stored in the camera's native (unmirrored)
      // pixel order, the destination must be flipped once to match the CSS-mirrored
      // <video> element. Without this, the effect shows the correct *region* but
      // reverses its left/right content (the classic split-face/mirror bug).
      if(this.mirror){
        scratch.translate(w,0);
        scratch.scale(-1,1);
      }
      scratch.drawImage(this.video,sx,sy,srw,srh,0,0,w,h);
    }
    scratch.restore();
    ctx.save();
    ctx.globalAlpha=1;
    ctx.filter='none';
    ctx.drawImage(this._scratch,x,y,w,h);
    ctx.restore();
  }

  _drawLocalOverlay(ctx, region, drawFn){
    const scratch=this._scratchCtx;
    const {x,y,w,h}=region;
    this._ensureScratch(w,h);
    scratch.save();
    scratch.clearRect(0,0,w,h);
    drawFn(scratch,w,h);
    scratch.restore();
    ctx.drawImage(this._scratch,x,y,w,h);
  }
  _apply(name,q,alpha,time){
    if(alpha<=0) return;
    const ctx=this.ctx,w=this.canvas.width,h=this.canvas.height;
    const motion=this.motion||{};
    const distanceFx = motion.distanceFx !== false;
    const dist = clamp01(Number(motion.handDistance)||0);
    const distSens = clamp01(Number(motion.distanceSensitivity)||0.65);
    const holdBoost = motion.holdActive ? clamp01(Number(motion.holdBoost)||0) : 0;
    const distanceGain = distanceFx ? (0.72 + dist * 0.56 * distSens) : 1;
    const holdGain = 1 + holdBoost;
    const pinchGain = 1 + clamp01(Number(motion.pinchPulse)||0) * clamp01(Number(motion.pinchStrength)||0.35);
    const p = { ...this.params, intensity: clamp01(this.params.intensity * distanceGain * holdGain * pinchGain), glow: clamp01(this.params.glow * distanceGain), glitch: clamp01(this.params.glitch * distanceGain * holdGain), rgbSplit: clamp01(this.params.rgbSplit * distanceGain), scanline: clamp01(this.params.scanline * distanceGain) };
    const react=clamp01(Number.isFinite(motion.reactivity)?motion.reactivity:(p.motionReactivity??0.7));
    const move=Math.min(1,Math.max(0,Number(motion.speed)||0)*0.7)*react;
    const rot=Math.min(1,Math.abs(Number(motion.rotationSpeed)||0)/4)*react;
    time *= (Number.isFinite(p.speed) ? p.speed : 1);
    const region=this._localRegion(q, Math.max(16,Math.min(30,Math.min(w,h)*0.018)));
    const rx=region.x, ry=region.y, rw=region.w, rh=region.h;

    ctx.save();
    quadPath(ctx,q); ctx.clip();
    ctx.globalCompositeOperation='source-over';

    switch(name){
      case 'neon': {
        this._drawSourceLocal(ctx,region,`saturate(${1.25+0.7*p.intensity}) contrast(1.08)`,alpha);
        const edgeW=Math.max(2,Math.min(w,h)*0.012);
        ctx.globalAlpha=alpha*(0.55+0.35*p.intensity);
        ctx.filter='blur(5px)'; ctx.strokeStyle='rgba(67,234,255,0.65)'; ctx.lineWidth=edgeW*2; quadPath(ctx,q); ctx.stroke();
        ctx.filter='none'; ctx.globalAlpha=alpha; ctx.strokeStyle='rgba(255,62,201,0.72)'; ctx.lineWidth=edgeW; quadPath(ctx,q); ctx.stroke();
        break;
      }
      case 'scan': {
        this._drawSourceLocal(ctx,region,'contrast(1.12) saturate(1.15)',alpha);
        ctx.globalAlpha=alpha*p.scanline*0.42; ctx.fillStyle='#08141a';
        for(let y=ry;y<ry+rh;y+=6) ctx.fillRect(rx,y,rw,2);
        const sweep=(Math.sin(time*3.2)+1)/2; ctx.globalAlpha=alpha*0.16*p.intensity;
        ctx.fillStyle='#43eaff'; ctx.fillRect(rx,(sweep*rh)+ry-12,rw,24);
        break;
      }
      case 'vibrant': {
        this._drawSourceLocal(ctx,region,`saturate(${1.65+1.1*p.intensity}) contrast(${1.08+0.25*p.intensity}) brightness(1.03)`,alpha);
        break;
      }
      case 'glitch': {
        this._drawSourceLocal(ctx,region,'saturate(1.45) contrast(1.12)',alpha);
        const slices=7, amp=6+28*p.glitch+26*move;
        for(let i=0;i<slices;i++){
          const seed=Math.sin(i*127.1+Math.floor(time*10)*311.7);
          const sy=ry+Math.floor(((seed*0.5+0.5)*rh));
          const sh=Math.min(rh-sy+ry,6+Math.abs(seed)*28);
          const dx=seed*amp;
          ctx.save();
          ctx.beginPath(); ctx.rect(rx,sy,rw,Math.max(1,sh)); ctx.clip();
          ctx.globalAlpha=alpha*0.68;
          // Reuse the local source region, shifted only for this slice.
          ctx.translate(dx,0);
          this._drawSourceLocal(ctx,region,'none',1);
          ctx.restore();
          ctx.save(); ctx.globalAlpha=alpha*p.rgbSplit*0.28; ctx.globalCompositeOperation='screen';
          ctx.translate(dx*0.65,0); ctx.filter='hue-rotate(75deg)';
          this._drawSourceLocal(ctx,region,'none',1);
          ctx.restore();
        }
        ctx.globalAlpha=alpha*p.scanline*0.22; ctx.fillStyle='#111';
        for(let y=ry;y<ry+rh;y+=7) ctx.fillRect(rx,y,rw,1);
        break;
      }
      case 'glow': {
        this._drawSourceLocal(ctx,region,'brightness(1.03) saturate(1.12)',alpha);
        ctx.save(); ctx.globalAlpha=alpha*0.55*p.glow; ctx.filter='blur(14px) saturate(1.4)';
        this._drawSourceLocal(ctx,region,'none',1); ctx.restore();
        break;
      }
      case 'hologram': {
        this._drawSourceLocal(ctx,region,'grayscale(0.85) saturate(1.15) contrast(1.12)',alpha*0.94);
        ctx.globalAlpha=alpha*0.24; ctx.fillStyle='rgba(20,210,255,1)'; ctx.globalCompositeOperation='screen'; ctx.fillRect(rx,ry,rw,rh);
        ctx.globalCompositeOperation='source-over'; ctx.globalAlpha=alpha*p.scanline*0.32; ctx.fillStyle='rgba(0,15,24,1)';
        for(let y=ry;y<ry+rh;y+=5) ctx.fillRect(rx,y,rw,1);
        break;
      }
      case 'chroma': {
        this._drawSourceLocal(ctx,region,`grayscale(1) contrast(${1.35+0.35*p.intensity}) brightness(1.02)`,alpha);
        ctx.globalAlpha=alpha*0.12*p.scanline; ctx.fillStyle='#000';
        for(let y=ry;y<ry+rh;y+=5) ctx.fillRect(rx,y,rw,1);
        break;
      }
      case 'zoom': {
        const z=1.0+0.42*(p.intensity||0.78)+0.10*move;
        this._drawSourceLocal(ctx,region,'saturate(1.08) contrast(1.04)',alpha,z);
        break;
      }
      case 'portal': {
        this._drawSourceLocal(ctx,region,'saturate(1.18) contrast(1.08)',alpha);
        const pulse=0.5+0.5*Math.sin(time*4 + move*4);
        ctx.globalAlpha=alpha*(0.28+0.18*p.glow+0.12*pulse); ctx.filter='blur(8px)';
        ctx.strokeStyle='#43eaff'; ctx.lineWidth=10; quadPath(ctx,q); ctx.stroke();
        ctx.filter='none'; ctx.globalAlpha=alpha*0.8; ctx.strokeStyle='#b8fbff'; ctx.lineWidth=2; quadPath(ctx,q); ctx.stroke();
        break;
      }
      case 'ripple': {
        // Real displacement-style ripple: draw the live camera in thin local
        // bands, with a sinusoidal horizontal offset that changes over time.
        const scratch=this._ensureScratch(rw,rh);
        scratch.save(); scratch.clearRect(0,0,rw,rh); scratch.filter='contrast(1.08) saturate(1.12)'; scratch.globalAlpha=1;
        if(this.sourceMode==='media' && this.source){
          const sw=this.source.videoWidth||this.source.naturalWidth||this.source.width;
          const sh=this.source.videoHeight||this.source.naturalHeight||this.source.height;
          if(sw&&sh) scratch.drawImage(this.source,rx/this.canvas.width*sw,ry/this.canvas.height*sh,rw/this.canvas.width*sw,rh/this.canvas.height*sh,0,0,rw,rh);
        } else if(this.video && this.video.videoWidth){
          const region={x:rx,y:ry,w:rw,h:rh,W:this.canvas.width,H:this.canvas.height};
          const {sx,sy,srw,srh}=this._cameraSourceRect(region);
          if(this.mirror){
            scratch.translate(rw,0);
            scratch.scale(-1,1);
          }
          scratch.drawImage(this.video,sx,sy,srw,srh,0,0,rw,rh);
        }
        scratch.filter='none'; scratch.restore();
        const band=4, amp=(4+22*p.intensity+24*move), freq=0.035+0.025*p.intensity+0.01*move, phase=time*5 + (motion.vx||0)*3;
        for(let yy=0;yy<rh;yy+=band){
          const dy=yy-rh/2; const fall=Math.max(0,1-Math.abs(dy)/(rh*0.62));
          const dx=Math.sin(dy*freq-phase)*amp*fall;
          ctx.drawImage(this._scratch,0,yy,rw,Math.min(band,rh-yy),rx+dx,ry+yy,rw,Math.min(band,rh-yy));
        }
        ctx.globalAlpha=alpha*0.18; ctx.strokeStyle='#8efcff'; ctx.lineWidth=2; ctx.filter='blur(2px)'; quadPath(ctx,q); ctx.stroke(); ctx.filter='none';
        break;
      }
      case 'thermal': {
        // Monochrome-to-thermal false color. The gradient is composited over
        // the actual camera luminance, so the person's features remain aligned.
        this._drawSourceLocal(ctx,region,`grayscale(1) contrast(${1.25+0.35*p.intensity})`,alpha);
        ctx.save(); ctx.globalAlpha=alpha*(0.72+0.2*p.intensity); ctx.globalCompositeOperation='color';
        const g=ctx.createLinearGradient(rx,ry+rh,rx,ry); g.addColorStop(0,'#1200ff'); g.addColorStop(0.28,'#00c8ff'); g.addColorStop(0.52,'#32ff72'); g.addColorStop(0.72,'#ffe600'); g.addColorStop(0.88,'#ff5a00'); g.addColorStop(1,'#ff0018');
        ctx.fillStyle=g; ctx.fillRect(rx,ry,rw,rh); ctx.restore();
        ctx.globalAlpha=alpha*0.12*p.scanline; ctx.fillStyle='#071018';
        for(let y=ry;y<ry+rh;y+=6) ctx.fillRect(rx,y,rw,1);
        break;
      }
      case 'prism': {
        this._drawSourceLocal(ctx,region,'saturate(1.12) contrast(1.06)',alpha);
        const split=(3+15*p.rgbSplit+18*move), drift=Math.sin(time*2.4)*split*(0.55+0.25*rot);
        const tilt=(motion.rotationSpeed||0)*0.004*react;
        ctx.save(); ctx.globalCompositeOperation='screen'; ctx.globalAlpha=alpha*0.52; ctx.filter='hue-rotate(135deg) saturate(1.4)';
        ctx.translate(split+drift, tilt*rh); this._drawSourceLocal(ctx,region,'none',1); ctx.restore();
        ctx.save(); ctx.globalCompositeOperation='screen'; ctx.globalAlpha=alpha*0.45; ctx.filter='hue-rotate(-120deg) saturate(1.4)';
        ctx.translate(-split+drift, -tilt*rh); this._drawSourceLocal(ctx,region,'none',1); ctx.restore();
        ctx.save(); ctx.globalAlpha=alpha*0.18; ctx.filter='blur(10px)'; ctx.strokeStyle='#ffffff'; ctx.lineWidth=3; quadPath(ctx,q); ctx.stroke(); ctx.restore();
        break;
      }
      case 'mirror': {
        const scratch=this._ensureScratch(rw,rh); scratch.save(); scratch.clearRect(0,0,rw,rh);
        const region2={x:rx,y:ry,w:rw,h:rh,W:this.canvas.width,H:this.canvas.height}; scratch.translate(rw,0); scratch.scale(-1,1);
        if(this.sourceMode==='media'&&this.source){const sw=this.source.videoWidth||this.source.naturalWidth||this.source.width,sh=this.source.videoHeight||this.source.naturalHeight||this.source.height;if(sw&&sh)scratch.drawImage(this.source,rx/this.canvas.width*sw,ry/this.canvas.height*sh,rw/this.canvas.width*sw,rh/this.canvas.height*sh,0,0,rw,rh);}
        else if(this.video&&this.video.videoWidth){const sr=this._cameraSourceRect(region2);scratch.drawImage(this.video,sr.sx,sr.sy,sr.srw,sr.srh,0,0,rw,rh);} scratch.restore(); ctx.globalAlpha=alpha; ctx.drawImage(this._scratch,rx,ry,rw,rh);
        ctx.globalAlpha=alpha*.22*p.glow;ctx.strokeStyle='#bdfcff';ctx.lineWidth=2;quadPath(ctx,q);ctx.stroke();break;
      }
      case 'kaleidoscope': {
        const scratch=this._ensureScratch(rw,rh);scratch.save();scratch.clearRect(0,0,rw,rh);const region2={x:rx,y:ry,w:rw,h:rh,W:this.canvas.width,H:this.canvas.height};
        if(this.sourceMode==='media'&&this.source){const sw=this.source.videoWidth||this.source.naturalWidth||this.source.width,sh=this.source.videoHeight||this.source.naturalHeight||this.source.height;if(sw&&sh)scratch.drawImage(this.source,rx/this.canvas.width*sw,ry/this.canvas.height*sh,rw/this.canvas.width*sw,rh/this.canvas.height*sh,0,0,rw,rh);}
        else if(this.video&&this.video.videoWidth){const sr=this._cameraSourceRect(region2);if(this.mirror){scratch.translate(rw,0);scratch.scale(-1,1);}scratch.drawImage(this.video,sr.sx,sr.sy,sr.srw,sr.srh,0,0,rw,rh);} scratch.restore();
        const tw=rw/2,th=rh/2;ctx.save();ctx.globalAlpha=alpha;ctx.translate(rx,ry);const tile=(x,y,fx,fy)=>{ctx.save();ctx.translate(x+(fx?tw:0),y+(fy?th:0));ctx.scale(fx?-1:1,fy?-1:1);ctx.drawImage(this._scratch,0,0,rw,rh,0,0,tw,th);ctx.restore();};tile(0,0,false,false);tile(tw,0,true,false);tile(0,th,false,true);tile(tw,th,true,true);ctx.restore();
        ctx.globalAlpha=alpha*.16*p.glow;ctx.strokeStyle='#8efcff';ctx.lineWidth=2;quadPath(ctx,q);ctx.stroke();break;
      }
      case 'liquid': { // Ink Flow
        this._drawSourceLocal(ctx,region,`grayscale(${0.35+0.2*p.intensity}) contrast(${1.45+0.45*p.intensity})`,alpha);
        ctx.save();
        ctx.globalAlpha=alpha*(0.28+0.28*p.intensity);
        ctx.globalCompositeOperation='screen';
        const inkW=Math.max(1.2,Math.min(4,rw*0.012));
        for(let i=-2;i<10;i++){
          const yy=ry+(i/8)*rh;
          ctx.beginPath();
          for(let x=rx-20;x<=rx+rw+20;x+=10){
            const yy2=yy+Math.sin(x*0.025+time*2.2+i*1.7)*(8+18*p.intensity+18*move);
            if(x===rx-20) ctx.moveTo(x,yy2); else ctx.lineTo(x,yy2);
          }
          ctx.strokeStyle=i%2?'#43eaff':'#ffffff'; ctx.lineWidth=inkW; ctx.stroke();
        }
        ctx.restore();
        break;
      }
      case 'heat': { // Solarize
        this._drawSourceLocal(ctx,region,`contrast(${1.18+0.35*p.intensity}) saturate(${1.05+0.35*p.intensity}) invert(${0.35+0.3*p.intensity}) sepia(${0.45+0.2*p.intensity})`,alpha);
        ctx.save();
        ctx.globalCompositeOperation='screen';
        ctx.globalAlpha=alpha*(0.18+0.16*p.intensity);
        const bandH=Math.max(10,rh/7), offset=((Math.sin(time*1.4)+1)/2)*(rh+bandH)-bandH;
        for(let y=ry-bandH;y<ry+rh+bandH;y+=bandH){
          const wobble=Math.sin(y*0.035+time*2.5)*8*move;
          const grad=ctx.createLinearGradient(rx, y, rx+rw, y+bandH);
          grad.addColorStop(0,'rgba(255,190,40,0)'); grad.addColorStop(.5,'rgba(255,100,30,.65)'); grad.addColorStop(1,'rgba(70,220,255,0)');
          ctx.fillStyle=grad; ctx.fillRect(rx+wobble,y,rw,Math.max(2,bandH*.32));
        }
        ctx.globalAlpha=alpha*.18; ctx.strokeStyle='#ffb000'; ctx.lineWidth=2; quadPath(ctx,q); ctx.stroke();
        ctx.restore();
        break;
      }
      case 'duotone': {this._drawSourceLocal(ctx,region,`grayscale(1) contrast(${1.15+.35*p.intensity})`,alpha);ctx.save();ctx.globalAlpha=alpha*(.34+.26*p.intensity);ctx.globalCompositeOperation='color';const g=ctx.createLinearGradient(rx,ry,rx+rw,ry+rh);g.addColorStop(0,'#43eaff');g.addColorStop(.52,'#7c4dff');g.addColorStop(1,'#ff3ec9');ctx.fillStyle=g;ctx.fillRect(rx,ry,rw,rh);ctx.restore();break;}
      case 'sketch': {this._drawSourceLocal(ctx,region,`grayscale(1) contrast(${1.7+.65*p.intensity}) brightness(${1.04+.08*p.intensity})`,alpha);ctx.save();ctx.globalAlpha=alpha*(.18+.16*p.intensity);ctx.globalCompositeOperation='multiply';ctx.fillStyle='#fff';for(let y=ry;y<ry+rh;y+=4)ctx.fillRect(rx,y,rw,1);ctx.globalCompositeOperation='screen';ctx.globalAlpha=alpha*.10;for(let x=rx;x<rx+rw;x+=7)ctx.fillRect(x,ry,1,rh);ctx.restore();break;}
      case 'bloom': { // Spark Field
        this._drawSourceLocal(ctx,region,`contrast(${1.05+0.18*p.intensity}) saturate(${1.08+0.3*p.intensity})`,alpha);
        ctx.save();
        ctx.globalCompositeOperation='screen';
        const count=18+Math.round(22*p.intensity);
        for(let i=0;i<count;i++){
          const seed=i*97.31;
          const px=rx+(0.5+0.5*Math.sin(seed))*rw;
          const py=ry+(0.5+0.5*Math.sin(seed*1.71))*rh;
          const tw=0.45+0.55*(0.5+0.5*Math.sin(time*(2.5+move*3)+seed));
          const size=(1.1+3.5*p.intensity)*tw;
          ctx.globalAlpha=alpha*(0.18+0.5*tw)*(.45+.55*p.intensity);
          ctx.fillStyle=i%3===0?'#ff3ec9':(i%3===1?'#43eaff':'#ffe95c');
          ctx.beginPath(); ctx.arc(px,py,size,0,Math.PI*2); ctx.fill();
          if(size>2){ctx.globalAlpha*=0.65;ctx.fillRect(px-size*2,py-0.5, size*4,1);ctx.fillRect(px-0.5,py-size*2,1,size*4);}
        }
        ctx.restore();
        break;
      }
      case 'lens': { // Fisheye
        const z=1.02+0.24*p.intensity+0.10*move;
        this._drawSourceLocal(ctx,region,`saturate(${1.12+0.3*p.intensity}) contrast(1.08)`,alpha,z);
        ctx.save();
        ctx.globalAlpha=alpha*(0.18+0.18*p.intensity);
        ctx.globalCompositeOperation='screen';
        const cx=rx+rw/2, cy=ry+rh/2, rr=Math.min(rw,rh)*0.44;
        const g=ctx.createRadialGradient(cx,cy,rr*.25,cx,cy,rr*1.45);
        g.addColorStop(0,'rgba(255,255,255,.08)'); g.addColorStop(.55,'rgba(70,220,255,.03)'); g.addColorStop(1,'rgba(0,0,0,.55)');
        ctx.fillStyle=g; ctx.fillRect(rx,ry,rw,rh);
        ctx.globalAlpha=alpha*.25;
        ctx.strokeStyle='#43eaff'; ctx.lineWidth=Math.max(1.5,Math.min(3,rw*.008));
        ctx.beginPath(); ctx.ellipse(cx,cy,rr*1.04,rr*.72,0,0,Math.PI*2); ctx.stroke();
        ctx.restore();
        break;
      }
      case 'feedback': { // RGB Ghost
        this._drawSourceLocal(ctx,region,`saturate(${1.12+0.3*p.intensity}) contrast(1.06)`,alpha);
        const shift=3+14*p.intensity+20*move;
        const passes=[[-shift,0,'hue-rotate(125deg)'],[shift,0,'hue-rotate(-125deg)'],[0,0,'none']];
        ctx.save(); ctx.globalCompositeOperation='screen';
        for(let i=0;i<passes.length;i++){
          const [dx,dy,filter]=passes[i];
          ctx.save(); ctx.globalAlpha=alpha*(i===2?0.22:0.28); ctx.translate(dx,dy); ctx.filter=filter; this._drawSourceLocal(ctx,region,'none',1); ctx.restore();
        }
        ctx.restore();
        break;
      }
      case 'monochrome': { // Posterize
        this._drawSourceLocal(ctx,region,`saturate(${1.15+0.35*p.intensity}) contrast(${1.35+0.55*p.intensity})`,alpha);
        ctx.save();
        ctx.globalCompositeOperation='multiply';
        ctx.globalAlpha=alpha*(0.18+0.18*p.intensity);
        const levels=5;
        const bh=rh/levels;
        for(let i=0;i<levels;i++){
          ctx.fillStyle=i%2?'rgba(25,35,55,.20)':'rgba(255,255,255,.12)';
          ctx.fillRect(rx,ry+i*bh,rw,bh);
        }
        ctx.globalCompositeOperation='screen';
        ctx.globalAlpha=alpha*.16;
        for(let y=ry+2;y<ry+rh;y+=Math.max(5,7+2*(1-p.intensity))) ctx.fillRect(rx,y,rw,1);
        ctx.restore();
        break;
      }
      case 'invert': {
        this._drawSourceLocal(ctx,region,`invert(${0.72+0.28*p.intensity}) contrast(${1.08+0.18*p.intensity})`,alpha);
        break;
      }
      case 'glass': {
        // Glass is a true camera-window treatment: the original pixels stay
        // visible while a subtle refraction-like double image and edge light
        // sell the impression of a transparent pane.
        this._drawSourceLocal(ctx,region,`saturate(${1.05+0.25*p.intensity}) contrast(1.04)`,alpha);
        const shift=1.5+5*p.intensity+10*move+5*rot;
        ctx.save();
        ctx.globalCompositeOperation='screen'; ctx.globalAlpha=alpha*(0.10+0.10*p.intensity);
        ctx.filter='blur(1.5px)'; ctx.translate(shift,0);
        this._drawSourceLocal(ctx,region,'none',1);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha=alpha*(0.22+0.16*p.intensity); ctx.globalCompositeOperation='screen';
        ctx.strokeStyle='rgba(220,250,255,0.9)'; ctx.lineWidth=Math.max(1.5,Math.min(w,h)*0.006);
        quadPath(ctx,q); ctx.stroke();
        ctx.globalAlpha=alpha*0.10; ctx.lineWidth=Math.max(1,Math.min(w,h)*0.02); ctx.filter='blur(5px)';
        quadPath(ctx,q); ctx.stroke(); ctx.restore();
        break;
      }
      case 'vhs': {
        // Analog VHS: real camera pixels + scanlines + drifting RGB ghosting.
        this._drawSourceLocal(ctx,region,`saturate(${1.1+0.45*p.intensity}) contrast(1.08)`,alpha);
        const drift=Math.sin(time*1.7)*((2+8*p.rgbSplit+10*move)) + (motion.vx||0)*10;
        ctx.save(); ctx.globalCompositeOperation='screen'; ctx.globalAlpha=alpha*0.20;
        ctx.filter='hue-rotate(35deg)'; ctx.translate(drift,0); this._drawSourceLocal(ctx,region,'none',1); ctx.restore();
        ctx.save(); ctx.globalCompositeOperation='multiply'; ctx.globalAlpha=alpha*0.16; ctx.fillStyle='#fff';
        for(let y=ry;y<ry+rh;y+=4) ctx.fillRect(rx,y,rw,1); ctx.restore();
        const bandY=ry+((Math.sin(time*2.3)*0.5+0.5)*rh);
        ctx.save(); ctx.globalAlpha=alpha*0.12; ctx.fillStyle='#dffcff'; ctx.fillRect(rx,bandY-8,rw,16); ctx.restore();
        break;
      }
      case 'pixel': {
        // Pixelation is produced by rendering the actual local camera source
        // into a tiny nearest-neighbour buffer, then scaling it back up.
        const block=Math.max(3,Math.round(5+14*p.intensity-5*move));
        const pw=Math.max(2,Math.ceil(rw/block)), ph=Math.max(2,Math.ceil(rh/block));
        const tiny=this._pixelCanvas;
        if(tiny.width!==pw || tiny.height!==ph){ tiny.width=pw; tiny.height=ph; }
        const tc=this._pixelCtx; tc.imageSmoothingEnabled=false;
        const local=this._ensureScratch(rw,rh); local.save(); local.clearRect(0,0,rw,rh); local.imageSmoothingEnabled=true;
        if(this.sourceMode==='media' && this.source){
          const sw=this.source.videoWidth||this.source.naturalWidth||this.source.width; const sh=this.source.videoHeight||this.source.naturalHeight||this.source.height;
          if(sw&&sh) local.drawImage(this.source,rx/this.canvas.width*sw,ry/this.canvas.height*sh,rw/this.canvas.width*sw,rh/this.canvas.height*sh,0,0,rw,rh);
        } else if(this.video && this.video.videoWidth){
          const r={x:rx,y:ry,w:rw,h:rh,W:this.canvas.width,H:this.canvas.height}; const {sx,sy,srw,srh}=this._cameraSourceRect(r);
          if(this.mirror){ local.translate(rw,0); local.scale(-1,1); }
          local.drawImage(this.video,sx,sy,srw,srh,0,0,rw,rh);
        }
        local.restore();
        tc.drawImage(this._scratch,0,0,rw,rh,0,0,pw,ph);
        ctx.save(); ctx.globalAlpha=alpha; ctx.imageSmoothingEnabled=false; ctx.drawImage(tiny,rx,ry,rw,rh); ctx.restore();
        break;
      }
    }
    ctx.restore();
  }
  _pushTrail(corners, now){
    const w=this.canvas.width,h=this.canvas.height;
    // Reuse a ring of trail canvases instead of allocating a full-resolution
    // canvas every animation frame. This matters a lot on mobile GPUs.
    let snap;
    if(this._trailFrames.length>=this._trailMax){
      snap=this._trailFrames.pop().canvas;
    } else {
      snap=this._trailPool.find(c=>!this._trailFrames.some(f=>f.canvas===c));
      if(!snap){ snap=document.createElement('canvas'); snap.width=w; snap.height=h; }
    }
    if(snap.width!==w || snap.height!==h){ snap.width=w; snap.height=h; }
    const sc=snap.getContext('2d');
    sc.clearRect(0,0,w,h);
    sc.drawImage(this.canvas,0,0);
    const cx=corners.reduce((a,p)=>a+p.x,0)/4, cy=corners.reduce((a,p)=>a+p.y,0)/4;
    const angle=Math.atan2(corners[1].y-corners[0].y,corners[1].x-corners[0].x);
    this._trailFrames.unshift({canvas:snap,cx,cy,angle,time:now});
    if(this._trailFrames.length>this._trailMax) this._trailFrames.pop();
  }
  _drawTrails(corners, now){
    const amount=clamp01(this.params.trailAmount||0), duration=Math.max(0,Number(this.params.trailDuration)||0);
    if(amount<=0 || duration<=0 || !this._trailFrames.length) return;
    const cx=corners.reduce((a,p)=>a+p.x,0)/4, cy=corners.reduce((a,p)=>a+p.y,0)/4;
    const angle=Math.atan2(corners[1].y-corners[0].y,corners[1].x-corners[0].x);
    const W=this.canvas.width,H=this.canvas.height;
    for(let i=this._trailFrames.length-1;i>=0;i--){
      const tr=this._trailFrames[i], age=(now-tr.time)/1000;
      if(age<=0 || age>duration) continue;
      const fade=(1-age/duration)*amount*0.48;
      if(fade<=0) continue;
      const dx=cx-tr.cx, dy=cy-tr.cy;
      let da=angle-tr.angle; while(da>Math.PI) da-=Math.PI*2; while(da<-Math.PI) da+=Math.PI*2;
      this.ctx.save();
      this.ctx.globalAlpha=fade;
      this.ctx.translate(cx,cy); this.ctx.rotate(da); this.ctx.translate(-cx-dx,-cy-dy);
      this.ctx.drawImage(tr.canvas,0,0,W,H);
      this.ctx.restore();
    }
  }
  _drawExperimental(corners, now, experimental){
    if(!experimental) return;
    const speed=Math.max(0, Number(this.motion?.speed)||0);
    const threshold=Math.max(0.2, Number(experimental.impactThreshold)||0.78);
    const cx=corners.reduce((a,p)=>a+p.x,0)/4, cy=corners.reduce((a,p)=>a+p.y,0)/4;
    const angle=Math.atan2(corners[1].y-corners[0].y,corners[1].x-corners[0].x);
    if(experimental.impactEnabled && speed>threshold && this._impactArmed){
      this._impactArmed=false;
      this._impactUntil=now+520; this._impactCx=cx; this._impactCy=cy; this._impactSize=Math.max(24,Math.min(this.canvas.width,this.canvas.height)*0.055 + speed*45); this._impactAngle=angle;
    }
    if(speed<threshold*0.62) this._impactArmed=true;
    if(experimental.impactEnabled && now<this._impactUntil){
      const t=1-(this._impactUntil-now)/520;
      const ease=1-Math.pow(1-t,3);
      this.ctx.save();
      this.ctx.globalCompositeOperation='screen';
      this.ctx.translate(this._impactCx,this._impactCy); this.ctx.rotate(this._impactAngle);
      this.ctx.globalAlpha=(1-t)*0.72;
      this.ctx.strokeStyle='#bffcff'; this.ctx.lineWidth=Math.max(2,Math.min(this.canvas.width,this.canvas.height)*0.006);
      const base=this._impactSize*(0.55+ease*1.45);
      this.ctx.strokeRect(-base,-base*.58,base*2,base*1.16);
      this.ctx.globalAlpha=(1-t)*0.32; this.ctx.lineWidth=Math.max(1,Math.min(this.canvas.width,this.canvas.height)*0.018);
      this.ctx.strokeRect(-base*.9,-base*.52,base*1.8,base*1.04);
      this.ctx.restore();
    }
    if(experimental.echoEnabled && speed>0.22){
      const count=Math.max(1,Math.min(5,Math.round(Number(experimental.echoCount)||3)));
      const step=Math.min(22,Math.max(5,speed*16));
      this.ctx.save(); this.ctx.globalCompositeOperation='screen';
      for(let i=count;i>=1;i--){
        const fade=(1-i/(count+1))*0.16*(Math.min(1,speed*1.8));
        const dx=-(this.motion.vx||0)*step*i, dy=-(this.motion.vy||0)*step*i;
        let da=-(this.motion.rotationSpeed||0)*0.035*i;
        this.ctx.save(); this.ctx.globalAlpha=fade; this.ctx.translate(dx,dy);
        this.ctx.translate(cx,cy); this.ctx.rotate(da); this.ctx.translate(-cx,-cy);
        this.ctx.strokeStyle=i%2?'#43eaff':'#ff3ec9'; this.ctx.lineWidth=Math.max(1.5,Math.min(this.canvas.width,this.canvas.height)*0.004);
        quadPath(this.ctx,corners); this.ctx.stroke(); this.ctx.restore();
      }
      this.ctx.restore();
    }
  }

  render(state){
    this.clear();
    const ctx=this.ctx;
    if(!state.corners || state.corners.length!==4){ this._trailFrames.length=0; return; }
    const now=performance.now(),t=Math.min(1,(now-this.transitionStart)/this.transitionMs),alpha=clamp01(state.opacity??1),time=now/1000;
    this.motion = state.motion || this.motion;
    // Draw older processed frames first so the trail remains behind the live frame.
    this._drawTrails(state.corners, now);
    if(this.previousEffect && t<1){
      const style=this.transitionStyle||'morph';
      const eased=t*t*(3-2*t);
      if(style==='swipe'){
        this._apply(this.previousEffect,state.corners,alpha,time);
        ctx.save();
        const b=quadBBox(state.corners);
        const progress=eased;
        ctx.beginPath();
        ctx.rect(b.x0,b.y0,(b.x1-b.x0)*progress,b.y1-b.y0);
        ctx.clip();
        this._apply(this.currentEffect,state.corners,alpha,time);
        ctx.restore();
      } else if(style==='glitch'){
        this._apply(this.previousEffect,state.corners,alpha*(1-eased),time);
        ctx.save();
        const jitter=(1-eased)*10;
        ctx.translate((Math.random()-.5)*jitter,(Math.random()-.5)*jitter);
        this._apply(this.currentEffect,state.corners,alpha*(0.25+0.75*eased),time+eased*8);
        ctx.restore();
      } else if(style==='flash'){
        this._apply(this.previousEffect,state.corners,alpha*(1-eased),time);
        this._apply(this.currentEffect,state.corners,alpha*eased,time);
        const flash=Math.sin(eased*Math.PI)*0.34;
        ctx.save(); ctx.globalAlpha=alpha*flash; ctx.fillStyle='#fff'; quadPath(ctx,state.corners); ctx.fill(); ctx.restore();
      } else if(style==='fade'){
        this._apply(this.previousEffect,state.corners,alpha*(1-eased),time);
        this._apply(this.currentEffect,state.corners,alpha*eased,time);
      } else {
        // Morph: crossfade plus a subtle scale/distortion pulse so the old FX
        // visually transforms into the new one rather than simply disappearing.
        this._apply(this.previousEffect,state.corners,alpha*(1-eased),time*(1+0.08*(1-eased)));
        ctx.save();
        const b=quadBBox(state.corners), pulse=1+0.025*Math.sin(eased*Math.PI);
        ctx.translate((b.x0+b.x1)/2,(b.y0+b.y1)/2); ctx.scale(pulse,pulse);
        ctx.translate(-(b.x0+b.x1)/2,-(b.y0+b.y1)/2);
        this._apply(this.currentEffect,state.corners,alpha*eased,time*(1+0.08*eased));
        ctx.restore();
      }
    } else {
      this.previousEffect=null;
      this._apply(this.currentEffect,state.corners,alpha,time);
    }
    if(alpha>0.01 && (this.params.trailAmount||0)>0) this._pushTrail(state.corners,now);
    this._drawExperimental(state.corners, now, state.experimental);
  }
}
