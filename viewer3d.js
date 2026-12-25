/* 3D viewer for the portfolio. Reads the models written by step2model.mjs (window.KLEM_MODELS).
   Markup: <div class="v3" data-v3="cone" data-pose="upright">…<div class="v3-stage"></div>…</div>
   Buttons in the block drive the scene: [data-part], [data-group], [data-stage], [data-pov], [data-act], input[data-ctl].
   Assemblies: data-explode='{"group":[dx,dy,dz,spreadX,spreadY,spreadZ]}', data-views='{"name":{dir,at,zoom,explode,cut}}'
   and data-motion='{"tag":{pivot,axis,rpm | swing}}' (tags come from the "mv" key of the conversion rules). */
(function(){
const T=window.THREE3,RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const HOT=0xD9641F,STEEL=0xB9C0CA;

async function inflate(key){
  const s=atob(window.KLEM_MODELS[key]),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);
  const buf=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n=new DataView(buf).getUint32(0,true);
  return {buf,head:JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,n))),b0:4+n};
}
async function unpack(key){
  const {buf,head,b0}=await inflate(key);
  return head.parts.map(p=>{
    const q=new Uint16Array(buf,b0+p.p,p.v*3),pos=new Float32Array(p.v*3);
    for(let i=0;i<q.length;i++){const a=i%3;pos[i]=p.lo[a]+q[i]/65535*(p.hi[a]-p.lo[a])}
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(pos,3));
    g.setAttribute('normal',new T.BufferAttribute(new Int8Array(buf,b0+p.nr,p.v*3),3,true));
    g.setIndex(new T.BufferAttribute(p.w===2?new Uint16Array(buf,b0+p.i,p.t):new Uint32Array(buf,b0+p.i,p.t),1));
    return {name:p.n,group:p.g,mv:p.m,color:p.c,geo:g,tris:p.t/3,c:new T.Vector3(...p.lo).add(new T.Vector3(...p.hi)).multiplyScalar(.5)};
  });
}

async function mount(root){
  const stage=root.querySelector('.v3-stage'),keys=root.dataset.v3.split(',');
  const models={};for(const k of keys)models[k]=await unpack(k);
  /* data-extra: parts from another file, added to the last model */
  for(const k of (root.dataset.extra||'').split(',').filter(Boolean))models[keys[keys.length-1]].push(...await unpack(k));
  const ren=new T.WebGLRenderer({antialias:true,alpha:true});
  ren.setPixelRatio(Math.min(devicePixelRatio||1,2));ren.localClippingEnabled=true;
  ren.toneMapping=T.NeutralToneMapping;ren.toneMappingExposure=1.05;
  const cv=ren.domElement;cv.tabIndex=0;cv.setAttribute('role','img');cv.setAttribute('aria-label',root.dataset.label||'3D model');
  stage.prepend(cv);
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(28,1,1,20000),world=new T.Group();scene.add(world);
  const pm=new T.PMREMGenerator(ren);scene.environment=pm.fromScene(new T.RoomEnvironment(),.04).texture;scene.environmentIntensity=.75;
  const key=new T.DirectionalLight(0xffffff,1.7);cam.add(key);key.position.set(.6,1,.8);scene.add(cam);
  /* models are Z-up; "lathe" lays the axis horizontally, as on the machine */
  const pose=root.dataset.pose;
  if(pose==='lathe')world.rotation.set(0,Math.PI/2,0);else if(pose!=='yup')world.rotation.x=-Math.PI/2;
  const clip=new T.Plane(new T.Vector3(-1,0,0),1e9);
  /* section faces: where the cut opens a solid we see its inner side, so paint it flat and hatched. It is pulled 1.2 mm forward to hide the edges drawn on it */
  const U={uPr:{value:new T.Vector2()},uPx:{value:1}};
  function capped(mat){mat.onBeforeCompile=sh=>{Object.assign(sh.uniforms,U);
    sh.fragmentShader='uniform vec2 uPr;uniform float uPx;\n'+sh.fragmentShader.replace('#include <dithering_fragment>',`#include <dithering_fragment>
#ifdef DOUBLE_SIDED
gl_FragDepth=gl_FragCoord.z;
if(!gl_FrontFacing){float z=1.2-vViewPosition.z;gl_FragDepth=clamp(.5+.5*(uPr.x*z+uPr.y)/-z,0.,1.);
float h=mod(gl_FragCoord.x+gl_FragCoord.y,9.*uPx);vec3 c=mix(pow(diffuse,vec3(1./2.2)),vec3(1.),.42);gl_FragColor=vec4(mix(c*.62,c,smoothstep(0.,1.2*uPx,abs(h-4.5*uPx)-.35*uPx)),opacity);}
#endif`)}}
  const layers={},AL=root.dataset.alpha?JSON.parse(root.dataset.alpha):{}; /* data-alpha: groups shown translucent by default */
  for(const k of keys){
    const G=new T.Group();world.add(G);const total=models[k].reduce((s,p)=>s+p.tris,0);
    layers[k]={G,parts:models[k].map(p=>{
      const mat=new T.MeshStandardMaterial({color:p.color?new T.Color(p.color):STEEL,metalness:.55,roughness:.42,clippingPlanes:[clip],polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
      capped(mat);
      const m=new T.Mesh(p.geo,mat);m.userData=p;G.add(m);
      let ed=null;if(total<450000&&!/fasteners|nuts$/.test(p.name)){ed=new T.LineSegments(new T.EdgesGeometry(p.geo,28),new T.LineBasicMaterial({color:0x1b2436,transparent:true,opacity:.55,clippingPlanes:[clip]}));m.add(ed)}
      const al=AL[p.group]||1;if(al<1){mat.transparent=true;mat.opacity=al;mat.depthWrite=false;m.renderOrder=2;if(ed)ed.material.opacity=.3}
      return {...p,al,mesh:m,mat,ed,base:mat.color.clone()};
    })};
  }
  const last=keys[keys.length-1];let cur=last;
  const box=new T.Box3().setFromObject(world),ball=box.getBoundingSphere(new T.Sphere());
  const ctr=new T.OrbitControls(cam,cv);ctr.enableDamping=!RM;ctr.dampingFactor=.08;ctr.enablePan=false;ctr.enableZoom=false;
  cv.style.touchAction='pan-y';
  const home=(root.dataset.dir||'1,.55,1.25').split(',').map(Number);
  let zoom=1,span=1,dirty=true,seen=false,auto=!RM,raf=0;
  const size=new T.Vector3();box.getSize(size);
  function dist(){const h=Math.tan(cam.fov*Math.PI/360),r=ball.radius*span*(+root.dataset.fit||.92);return Math.max(r/h,r/(h*cam.aspect)*(pose==='lathe'?(cam.aspect<1.5?1.32:1.05):1))/zoom*(root.classList.contains('cine')&&stage.clientWidth>900?1.1:1)}
  function reset(){zoom=1;if(root.dataset.explode)span=1;const d=new T.Vector3(...home).normalize();ctr.target.copy(ball.center);cam.position.copy(ball.center).addScaledVector(d,dist());ctr.update();dirty=true}
  function rezoom(){const d=cam.position.clone().sub(ctr.target).normalize();cam.position.copy(ctr.target).addScaledVector(d,dist());dirty=true}
  function resize(){const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;ren.setSize(w,h,false);cam.aspect=w/h;const sh=root.classList.contains('cine')&&document.fullscreenElement!==root;if(sh&&w>900)cam.setViewOffset(w,h,-w*.13,root.classList.contains('filming')?0:h*.085,w,h);else if(sh)cam.setViewOffset(w,h,0,-h*.07,w,h);else cam.clearViewOffset();cam.near=ball.radius/50;cam.far=ball.radius*60;cam.updateProjectionMatrix();rezoom()}
  new ResizeObserver(resize).observe(stage);
  resize();reset();

  /* label that follows the selected part */
  const tag=document.createElement('div');tag.className='v3-tag';tag.hidden=true;stage.appendChild(tag);
  let sel=null;const v=new T.Vector3();
  function place(){if(tag.hidden||!sel)return;v.copy(sel.c);sel.mesh.localToWorld(v).project(cam);
    const w=stage.clientWidth,h=stage.clientHeight,tw=tag.offsetWidth/2+8;
    tag.style.left=Math.max(tw,Math.min(w-tw,(v.x*.5+.5)*w))+'px';tag.style.top=Math.max(20,Math.min(h-56,(-v.y*.5+.5)*h))+'px'}
  function select(name,label){
    const L=layers[cur];sel=null;
    for(const p of L.parts){const on=name!=null&&p.name===name;if(on&&!sel)sel=p;
      p.mat.color.copy(on?new T.Color(HOT):p.base);p.mat.metalness=on?.2:.55;
      const dim=name!=null&&!on&&root.dataset.dim!=null;p.mat.transparent=dim;p.mat.opacity=dim?.14:1;p.mat.depthWrite=!dim;if(p.ed)p.ed.material.opacity=dim?.12:.55;p.mat.needsUpdate=true}
    root.querySelectorAll('[data-part]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.part===name?'true':'false'));
    tag.hidden=!sel;if(sel)tag.textContent=label||sel.name;dirty=true;
  }
  function selectGroup(g,part){ /* keeps the colours of the sub-assembly and fades the rest */
    const L=layers[cur];sel=part||null;
    for(const p of L.parts){const on=g==null||p.group===g,hot=part&&p.name===part.name&&p.group===g;
      p.mat.color.copy(hot?new T.Color(HOT):p.base);const o=g==null?p.al:on?1:.07,full=o===1;p.mat.transparent=!full;p.mat.opacity=o;p.mat.depthWrite=full;p.mesh.renderOrder=full?0:2;if(p.ed)p.ed.material.opacity=g==null&&p.al<1?.3:on?.55:.07;p.mat.needsUpdate=true}
    root.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.group===g?'true':'false'));
    tag.hidden=!sel;if(sel)tag.textContent=sel.name;dirty=true}
  function stageTo(k){
    cur=k;select(null);
    const i=keys.indexOf(k);
    for(const q of keys){const on=q===k,ghost=!on&&q===keys[0]&&i>0&&keys.length>1;layers[q].G.visible=on||ghost;layers[q].G.scale.set(ghost?1.008:1,ghost?1.008:1,ghost?1.004:1);
      if(keys.length>1)for(const p of layers[q].parts){p.mat.transparent=ghost;p.mat.opacity=ghost?.13:1;p.mat.depthWrite=!ghost;if(ghost)p.mat.color.set(0x2F5BD3);else p.mat.color.copy(p.base);if(p.ed)p.ed.material.opacity=ghost?.22:.55;p.mat.needsUpdate=true}}
    root.querySelectorAll('[data-stage]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.stage===k?'true':'false'));
    root.querySelectorAll('[data-stagep]').forEach(p=>p.hidden=p.dataset.stagep!==k);
    dirty=true;
  }
  if(keys.length>1)stageTo(root.dataset.start||keys[0]);

  /* exploded view and section */
  const all=layers[last].parts,C=new T.Vector3(),gc={};
  all.forEach(p=>C.add(p.c));C.multiplyScalar(1/all.length);
  all.forEach(p=>{const g=p.group||p.name;(gc[g]=gc[g]||{s:new T.Vector3(),n:0}).s.add(p.c);gc[g].n++});
  for(const g in gc)gc[g].s.multiplyScalar(1/gc[g].n);
  const EX=root.dataset.explode&&JSON.parse(root.dataset.explode),MO=root.dataset.motion?JSON.parse(root.dataset.motion):{},VW=root.dataset.views?JSON.parse(root.dataset.views):{};
  let far=ball;
  all.forEach(p=>{p.off=new T.Vector3();p.full=new T.Vector3();const g=gc[p.group||p.name].s;
    if(EX){const e=EX[p.group]||[0,0,0];p.full.set(e[0]||0,e[1]||0,e[2]||0);v.copy(p.c).sub(g);p.full.add(new T.Vector3(v.x*(e[3]||0),v.y*(e[4]||0),v.z*(e[5]||0)))}
    else p.full.copy(g).sub(C).multiplyScalar(1.1).addScaledVector(v.copy(p.c).sub(g),.8)});
  if(EX){const B=new T.Box3();all.forEach(p=>{p.geo.computeBoundingBox();B.union(p.geo.boundingBox.clone().translate(p.full))});world.updateMatrixWorld();far=B.getBoundingSphere(new T.Sphere());far.center.applyMatrix4(world.matrixWorld)}
  let turn=0,running=false,then=0;const ax=new T.Vector3(),pv=new T.Vector3();
  const swing=m=>{const j=m.swing[1],t=turn*(m.rate||1)%1;return m.amp*(1-Math.cos(Math.PI*(t<j?t/j:1-(t-j)/(1-j))))*Math.PI/180};
  function pose1(p){p.mesh.position.copy(p.off);const m=MO[p.mv];if(!m)return;
        /* a swing goes from one end to the other between its two dead points, i then j (fractions of a turn) */
    const a=m.swing?swing(m):-(turn*(m.rate||1)%1)*2*Math.PI*(m.sign||1);
    p.mesh.quaternion.setFromAxisAngle(ax.set(...m.axis),a);pv.set(...m.pivot);p.mesh.position.add(pv).sub(v.copy(pv).applyQuaternion(p.mesh.quaternion))}
  function explode(k){all.forEach(p=>{p.off.copy(p.full).multiplyScalar(k);pose1(p)});
    if(EX){span=1+k*(far.radius/ball.radius-1);const d=cam.position.clone().sub(ctr.target);ctr.target.lerpVectors(ball.center,far.center,k);cam.position.copy(ctr.target).add(d)}else span=1+k*.75;rezoom()}
  /* data-nuts: recorded walnuts (tools/noix.py), loaded at the first run. A sample is either in the machine or in the frame of the moving tray */
  let NU=null,asked=false;
  async function nuts(){
    if(asked)return;asked=true;const k=root.dataset.nuts;
    if(!(window.KLEM_MODELS||{})[k])await new Promise((ok,ko)=>{const x=document.createElement('script');x.src='m-'+k+'.js';x.onload=ok;x.onerror=ko;document.head.appendChild(x)});
    const {buf,head:h,b0}=await inflate(k),geo={},G=new T.Group();world.add(G);
    for(const n in h.shapes){const s=h.shapes[n],g=new T.BufferGeometry(),q=new Int16Array(buf,b0+s.p,s.v*3);
      g.setAttribute('position',new T.BufferAttribute(Float32Array.from(q,x=>x/100),3));
      g.setAttribute('normal',new T.BufferAttribute(new Int8Array(buf,b0+s.n,s.v*3),3,true));
      g.setAttribute('color',new T.BufferAttribute(Float32Array.from(new Uint8Array(buf,b0+s.c,s.v*3),x=>Math.pow(x/255,2.2)),3));
      g.setIndex(new T.BufferAttribute(new Uint16Array(buf,b0+s.i,s.t),1));geo[n]=g}
    const mat=new T.MeshStandardMaterial({vertexColors:true,metalness:0,roughness:.75,side:T.DoubleSide,clippingPlanes:[clip]});
    let o=b0+h.d;const B=h.bodies.map(([s,f0,n])=>{const d=new Int16Array(buf.slice(o,o+n*16));o+=n*16;for(let c=0;c<8;c++)for(let i=1;i<n;i++)d[c*n+i]+=d[c*n+i-1];
      const m=new T.Mesh(geo[s],mat);m.visible=false;G.add(m);return {m,d,f0,n,whole:h.shapes[s].k==='nut'}});
    NU={h,B,G,mat,tray:MO.tray,loop:h.dur*(+root.dataset.rpm||30)/60};if(running){veil(true);roll()}dirty=true}
  const qa=new T.Mesh().quaternion,qb=qa.clone(),qt=qa.clone(),va=new T.Vector3(),vb=new T.Vector3(),tp=new T.Vector3();
  function sample(b,i,q,p){const {d,n}=b;p.set(d[n+i]/20,d[2*n+i]/20,d[3*n+i]/20);q.set(d[4*n+i],d[5*n+i],d[6*n+i],d[7*n+i]).normalize();
    if(d[i]){p.sub(tp).applyQuaternion(qt).add(tp);q.premultiply(qt)}}
  function roll(){if(!NU)return;const {h,B,G}=NU,s=turn%NU.loop/NU.loop*h.dur,f=s*h.fps;
    tp.set(...NU.tray.pivot);qt.setFromAxisAngle(ax.set(...NU.tray.axis),swing(NU.tray));
    const k=Math.max(0,Math.min(1,(h.dur-s)/.7));NU.mat.transparent=k<1;NU.mat.opacity=k;
    for(const b of B){const x=f-b.f0,i=Math.floor(x);
      if(x<0||(b.whole&&i>=b.n)){b.m.visible=false;continue}
      b.m.visible=true;const j=Math.min(i,b.n-1),l=Math.min(i+1,b.n-1);sample(b,j,qa,va);sample(b,l,qb,vb);
      b.m.position.copy(va).lerp(vb,x-i);b.m.quaternion.copy(qa).slerp(qb,x-i)}
    G.visible=true}
  /* the walls that hide the cracking go translucent while nuts are falling */
  const HIDE=/^(Outer cylinder|Cylinder blade|Cylinder fasteners|Lid|Lid bearing|Handle|Guide rod and nuts|Guide plate|Plate fasteners|Aluminium profile.*|Corner bracket|Frame fasteners)$/;
  function veil(on){for(const p of all){if(!HIDE.test(p.name))continue;p.mat.transparent=on;p.mat.opacity=on?.13:1;p.mat.depthWrite=!on;p.mesh.renderOrder=on?2:0;if(p.ed)p.ed.material.opacity=on?.16:.55;p.mat.needsUpdate=true}}
  function run(on){if(root.dataset.nuts){
      if(on){go('run');turn=0;nuts().catch(e=>console.warn('nuts',e));if(NU){veil(true);roll()}}
      else if(running){veil(false);if(NU)NU.G.visible=false}}
    running=on;then=0;root.querySelectorAll('[data-act="run"]').forEach(b=>{b.setAttribute('aria-pressed',on?'true':'false');b.textContent=on?b.dataset.on:b.dataset.off});dirty=true}
  function setCtl(n,x){root.querySelectorAll('input[data-ctl="'+n+'"]').forEach(i=>i.value=x*100)}
  const cutK=x=>{const a=root.dataset.cut||'x';return (box.max[a]-x)/(box.max[a]-box.min[a])};
  function go(name){const w=VW[name];if(!w)return;halt();if(name!=='run')stop();selectGroup(null);const k=w.explode||0,c=w.cut!=null?cutK(w.cut):0;
    explode(k);section(c);setCtl('explode',k);setCtl('section',c);zoom=w.zoom||1;ctr.target.copy(w.at?new T.Vector3(...w.at):k?far.center:ball.center);
    cam.position.copy(ctr.target).addScaledVector(v.set(...(w.dir||home)).normalize(),1);rezoom();ctr.update();mark(name)}
  /* data-film: views chained by the page scroll. film(u) shows the state between view floor(u) and the next */
  const FK=root.dataset.film?JSON.parse(root.dataset.film):null;
  function film(u){if(!FK)return;auto=false;stop();if(sel||root.querySelector('[data-group][aria-pressed="true"]'))selectGroup(null);
    const i=Math.min(FK.length-1,Math.floor(u)),j=Math.min(FK.length-1,i+1),q=u-i,st=n=>{const w=VW[n]||{},k=w.explode||0;return {k,cut:w.cut!=null?cutK(w.cut):0,z:w.zoom||1,at:w.at?new T.Vector3(...w.at):k?far.center:ball.center,d:new T.Vector3(...(w.dir||home)).normalize()}},A=st(FK[i]),B=st(FK[j]),m=(a,b)=>a+(b-a)*q,k=m(A.k,B.k);
    explode(k);section(m(A.cut,B.cut));setCtl('explode',k);setCtl('section',m(A.cut,B.cut));zoom=m(A.z,B.z);ctr.target.lerpVectors(A.at,B.at,q);
    v.copy(A.d).lerp(B.d,q).normalize().applyAxisAngle(ax.set(0,1,0),Math.sin(q*Math.PI)*.35);cam.position.copy(ctr.target).add(v);rezoom();ctr.update();mark(FK[Math.round(u)])}
  /* pulling apart, picking a part or changing view ends the walnut run */
  const stop=()=>{if(running&&root.dataset.nuts)run(false)};
  const mark=n=>root.querySelectorAll('[data-pov]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pov===n?'true':'false'));
  function section(k){ /* k from 0 (whole) to 1 */
    if(k<=0){clip.constant=1e9}else{const a=root.dataset.cut||'x';clip.normal.set(a==='x'?-1:0,a==='y'?-1:0,a==='z'?-1:0);clip.constant=box.max[a]-k*(box.max[a]-box.min[a])}
    for(const q in layers)for(const p of layers[q].parts){const s=k>0?T.DoubleSide:T.FrontSide;if(p.mat.side!==s){p.mat.side=s;p.mat.needsUpdate=true}}dirty=true}

  const grouped=!!root.querySelector('[data-group]');
  const halt=()=>{auto=false;root.classList.add('used')};
  cv.addEventListener('pointerdown',halt);
  const ray=new T.Raycaster(),pt=new T.Vector2();let dn=null;
  cv.addEventListener('pointerdown',e=>dn=[e.clientX,e.clientY]);
  cv.addEventListener('pointerup',e=>{if(!dn||Math.hypot(e.clientX-dn[0],e.clientY-dn[1])>5)return;
    const r=cv.getBoundingClientRect();pt.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pt,cam);
    const hit=ray.intersectObjects(layers[cur].parts.map(p=>p.mesh),false).find(h=>clip.distanceToPoint(h.point)>=0);
    stop();const p=hit&&hit.object.userData.name;if(!p||p==='_body'){grouped?selectGroup(null):select(null);return}
    if(grouped){const q=hit.object.userData;selectGroup(q.group,layers[cur].parts.find(x=>x.mesh===hit.object));return}
    const b=[...root.querySelectorAll('[data-part]')].find(x=>x.dataset.part===p);if(b)b.click();else if(keys.length===1)select(p)});
  cv.addEventListener('keydown',e=>{const s={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!s)return;e.preventDefault();halt();
    const o=cam.position.clone().sub(ctr.target),y=new T.Vector3(0,1,0);o.applyAxisAngle(y,s[0]*.15);
    const ax=new T.Vector3().crossVectors(y,o).normalize(),n=o.clone().applyAxisAngle(ax,s[1]*.12);if(Math.abs(n.y)<n.length()*.98)o.copy(n);
    cam.position.copy(ctr.target).add(o);ctr.update();dirty=true});
  cv.addEventListener('wheel',e=>{if(!e.ctrlKey&&document.fullscreenElement!==root)return;e.preventDefault();halt();zoom=Math.min(5,Math.max(.6,zoom*Math.exp(-e.deltaY*.002)));rezoom()},{passive:false});

  root.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.part!=null){halt();const on=b.getAttribute('aria-pressed')==='true';select(on?null:b.dataset.part,b.dataset.name)}
    else if(b.dataset.group){halt();stop();selectGroup(b.getAttribute('aria-pressed')==='true'?null:b.dataset.group);
      if(stage.getBoundingClientRect().bottom<220)root.scrollIntoView({block:'start',behavior:RM?'auto':'smooth'})}
    else if(b.dataset.pov)go(b.dataset.pov);
    else if(b.dataset.act==='run'){halt();run(!running)}
    else if(b.dataset.stage)stageTo(b.dataset.stage);
    else if(b.dataset.act==='in'||b.dataset.act==='out'){halt();zoom=Math.min(5,Math.max(.6,zoom*(b.dataset.act==='in'?1.25:.8)));rezoom()}
    else if(b.dataset.act==='reset'){run(false);turn=0;grouped?selectGroup(null):select(null);mark(Object.keys(VW)[0]);root.querySelectorAll('input[data-ctl]').forEach(i=>{i.value=0;i.dispatchEvent(new Event('input'))});reset()}
    else if(b.dataset.act==='full'){if(document.fullscreenElement)document.exitFullscreen();else if(root.requestFullscreen)root.requestFullscreen().catch(()=>{})}
  });
  root.querySelectorAll('input[data-ctl]').forEach(i=>i.addEventListener('input',()=>{halt();mark(null);if(i.dataset.ctl==='explode')stop();(i.dataset.ctl==='explode'?explode:section)(i.value/100)}));

  function draw(){if(auto){const o=cam.position.clone().sub(ctr.target).applyAxisAngle(new T.Vector3(0,1,0),.0035);cam.position.copy(ctr.target).add(o);dirty=true}
    if(running){const n=performance.now();if(then)turn+=Math.min(n-then,100)/60000*(+root.dataset.rpm||30);then=n;all.forEach(p=>p.mv&&pose1(p));roll();dirty=true}
    if(ctr.update())dirty=true;if(dirty){dirty=false;
      if(clip.constant<1e8){U.uPr.value.set(cam.projectionMatrix.elements[10],cam.projectionMatrix.elements[14]);U.uPx.value=ren.getPixelRatio()}ren.render(scene,cam);place()}}
  function loop(){raf=0;if(!seen)return;draw();raf=requestAnimationFrame(loop)}
  new IntersectionObserver(es=>{seen=es[es.length-1].isIntersecting;if(seen){dirty=true;if(!raf)raf=requestAnimationFrame(loop)}}).observe(stage);
  root.classList.add('ready');root._v3={film,resize,selectGroup,go,run,at(t){turn=t;all.forEach(pose1);roll();dirty=true},nuts:()=>NU,select,stageTo,explode,section,draw,reset,parts:all};
}
window.KlemViewer={mount};
})();
