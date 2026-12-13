import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';


const worker = typeof document === 'undefined';
function createScene({canvas, stops, cookiePath, width, height, ratio}, ready) {
 const small = width <= 900;
 let paused=false;
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.05;
renderer.outputColorSpace=T.SRGBColorSpace;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,70);
const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment();
scene.environment=pmrem.fromScene(room,.04).texture;
pmrem.dispose();room.dispose();
const light=(lamp,x,y,z)=>{lamp.position.set(x,y,z);scene.add(lamp);return lamp};
light(new T.HemisphereLight(0xf3fbff,0xcdd8e2,.7),0,1,0);
const key=light(new T.DirectionalLight(0xf9fcff,1.7),-3,5,4);
key.castShadow=true;key.shadow.mapSize.set(small?512:1024,small?512:1024);key.shadow.radius=6;key.shadow.bias=-.0005;
Object.assign(key.shadow.camera,{left:-3,right:3,top:3,bottom:-3,near:.1,far:15});key.shadow.camera.updateProjectionMatrix();
light(new T.DirectionalLight(0xe1f7ff,1.2),4,2,-4);
light(new T.PointLight(0x73cbff,2.2,6),-3.2,1.2,.6);
function texture(){
 const c=worker ? new OffscreenCanvas(512,512) : document.createElement('canvas');c.width=c.height=512;
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
 return [c.getContext('2d'),map]
}
const [paint,spectrum]=texture(),[face,display]=texture();
// Use the same vertical blue spectrum on the ceramic face frame.
const grad=paint.createLinearGradient(0,0,0,512);
if(stops){
 for(const [,color,at] of stops.matchAll(/(oklch\([^)]+\)) ([\d.]+)%/g))grad.addColorStop(Number(at)/100,color);
}else{
 ['#081124','#12365b','#177494','#5ac4d0','#dcfcff'].forEach((c,i)=>grad.addColorStop(i/4,c));
}
paint.fillStyle=grad;paint.fillRect(0,0,512,512);
const mat=(color,roughness,extra={})=>new T.MeshPhysicalMaterial({color,roughness,envMapIntensity:.9,...extra});
const ceramic={clearcoat:.45,clearcoatRoughness:.3};
const shell=mat(0xeeebe6,.38,ceramic),white=mat(0xf8f6f2,.34,ceramic);
const joint=mat(0x1b1b1f,.55,{metalness:.3}),black=mat(0x0f0f12,.6);
const ring=mat(0xffffff,.5,{map:spectrum,emissiveMap:spectrum,emissive:0xffffff,emissiveIntensity:.22,clearcoat:.35});
const screen=mat(0x020204,.19,{emissive:0xffffff,emissiveMap:display,emissiveIntensity:1.3,clearcoat:1,clearcoatRoughness:.25,envMapIntensity:.16});
const add=(parent,obj,x=0,y=0,z=0)=>{parent.add(obj);obj.position.set(x,y,z);return obj};
const group=(p,...pos)=>add(p,new T.Group(),...pos);
function mesh(p,g,m,...pos){
 const obj=add(p,new T.Mesh(g,m),...pos);
 obj.castShadow=true;obj.receiveShadow=true;return obj
}
const box=(p,m,w,h,d,r,...pos)=>mesh(p,new RoundedBoxGeometry(w,h,d,w<.05?1:small?2:3,r),m,...pos);
const ball=(p,m,r,...pos)=>mesh(p,new T.SphereGeometry(r,24,16),m,...pos);
const cyl=(p,m,r,len,...pos)=>mesh(p,new T.CylinderGeometry(r,r,len,40),m,...pos);
const cable=(p,r,t,...pos)=>mesh(p,new T.TorusGeometry(r,t,12,36,Math.PI),joint,...pos);
function rounded(w,h,r){
 const shape=new T.Shape(),x=w/2,y=h/2;
 shape.moveTo(-x+r,-y);shape.lineTo(x-r,-y);shape.absarc(x-r,-y+r,r,-Math.PI/2,0);
 shape.lineTo(x,y-r);shape.absarc(x-r,y-r,r,0,Math.PI/2);
 shape.lineTo(-x+r,y);shape.absarc(-x+r,y-r,r,Math.PI/2,Math.PI);
 shape.lineTo(-x,-y+r);shape.absarc(-x+r,-y+r,r,Math.PI,1.5*Math.PI);
 return shape
}
const bot=group(scene),pivot=group(bot,0,.78),head=group(pivot,0,.78);
function frame(m,w,h,r,hole,z,depth,bevel){
 const shape=rounded(w,h,r);
 if(hole)shape.holes.push(rounded(...hole));
 const geo=new T.ExtrudeGeometry(shape,{depth,bevelSize:bevel,bevelThickness:bevel,bevelSegments:4,curveSegments:12});
 const {uv,position}=geo.attributes;
 for(let i=0;i<uv.count;i++)uv.setXY(i,position.getX(i)/w+.5,position.getY(i)/h+.5);
 return mesh(head,geo,m,0,0,z)
}
box(head,shell,1.5,1.42,1.3,.2,0,0,-.055);
box(head,joint,1.28,1.14,.9,.14,0,0,-.37);
for(let i=0;i<26;i++){
 const x=(i%13-6)*.074;
 if(i<13)box(head,black,.031,.16+(i%4)*.043,.035,.01,x,0,-.82);
 else box(head,black,.032,.018,.21,.008,x,.711,-.24)
}
frame(ring,1.5,1.44,.3,[1.08,1.02,.2],.59,.1,.028);
frame(white,1.1,1.04,.2,[.92,.86,.145],.615,.064,.014);
frame(screen,.924,.864,.144,null,.633,.035,.004);
cyl(bot,joint,.285,.38,0,.65,0);
box(bot,shell,1.22,1.12,.92,.24,0,.055,0);
box(bot,white,1.02,.24,.86,.09,0,.475,.054);
box(bot,joint,.81,.3,.66,.12,0,-.5,0);
[0x1968a2,0x32a7da,0x82def4].forEach((color,i)=>{
 const led=cyl(bot,mat(color,.3,{emissive:color,emissiveIntensity:.65}),.032,.025,(i-1)*.113,.456,.486);
 led.rotation.x=Math.PI/2
});
const arms=[];
for(const side of [-1,1]){
 cyl(head,joint,.22,.105,side*.769,0,-.015).rotation.z=Math.PI/2;
 cyl(head,white,.18,.085,side*.85,0,-.015).rotation.z=Math.PI/2;
 cyl(head,joint,.057,.01,side*.895,0,-.015).rotation.z=Math.PI/2;
 box(bot,joint,.072,.245,.04,.018,side*.18,-.035,.458);
 cable(bot,.07,.021,side*.18,.096,.47);
 const shoulder=group(bot,side*.617,.309,0);
 ball(shoulder,joint,.147);
 box(shoulder,shell,.29,.45,.39,.118,side*.065,-.252,0);
 const elbow=group(shoulder,side*.065,-.526,0);
 ball(elbow,joint,.122);
 box(elbow,white,.335,.395,.386,.102,0,-.24,0);
 box(elbow,shell,.135,.22,.157,.064,-side*.125,-.216,.17);
 arms.push({shoulder,elbow,side});
 ball(bot,joint,.155,side*.282,-.656,0);
 box(bot,shell,.405,.458,.47,.1,side*.294,-.884,0);
 cyl(bot,joint,.148,.15,side*.294,-1.138,0);
 box(bot,white,.47,.237,.678,.087,side*.294,-1.293,.095);
 box(bot,joint,.427,.04,.596,.018,side*.294,-1.403,.09)
}
cable(head,.25,.034,.76,-.06,-.07).rotation.z=-Math.PI/2;
const pedestal=box(scene,mat(0x2a2928,.9),1.7,2.6,1.7,.022,0,-2.72,0);
pedestal.rotation.y=-.42;
const cookie=new Path2D(cookiePath);
let quoting=false,fade=1,blinkAt=3,lastFace='';
function drawFace(t,x,y){
 if(t>blinkAt+.18)blinkAt=t+2.5+3*Math.random();
 const open=paused||t<blinkAt?1:1-.9*Math.sin((t-blinkAt)/.18*Math.PI);
 const dx=Math.round(15*x),dy=Math.round(14*y);
 const signature=[quoting,fade,dx,dy,open.toFixed(2)].join('/');
 if(signature===lastFace)return;
 lastFace=signature;
 face.fillStyle='#040407';face.fillRect(0,0,512,512);face.save();face.globalAlpha=fade;
 face.translate(256,258);face.scale(8,8);
 face.fillStyle='#ffbf00';face.shadowColor='#f9a90066';face.shadowBlur=18;face.fill(cookie);
 face.shadowBlur=0;
 if(quoting){
  face.fillStyle='#171416';face.font='900 49px Georgia';face.textAlign='center';face.fillText('“',0,27)
 }else{
  for(const s of [-1,1]){
   face.save();face.translate(s*8,-4);face.scale(1,open);
   face.fillStyle='#fff';face.beginPath();face.arc(0,0,6.4,0,Math.PI*2);face.fill();
   face.fillStyle='#100e12';face.beginPath();face.arc(dx/8,dy/8,3.2,0,Math.PI*2);face.fill();face.restore()
  }
  face.strokeStyle='#100e12';face.lineWidth=2.4;face.lineCap='round';face.beginPath();face.moveTo(-6.5,6.5);
  face.quadraticCurveTo(0,13,6.5,6.5);face.stroke()
 }
 face.restore();display.needsUpdate=true
}

 let progress=0,x=0,y=0,t=0,last=0;
 let mobile,innerWidth,innerHeight,renderRatio;
 function resize(w,h,dpr){
   innerWidth=w;innerHeight=h;mobile=w<=900;
   renderRatio=Math.min(dpr,mobile?1.3:2);
   renderer.setPixelRatio(renderRatio);
   renderer.setSize(w,h,false);
   camera.aspect=w/h;
   camera.updateProjectionMatrix();
 }
 resize(width,height,ratio);
 let shown=false,slowFrames=0;
 canvas.addEventListener('webglcontextlost',()=>{shown=false;ready(false)});
 return function update({now,position,tx,ty,width,height,ratio,reduced,force}){
   if(width!==innerWidth || height!==innerHeight) resize(width,height,ratio);
   paused=reduced;
   if(!force && now-last<(mobile?30:15))return;
   // Drop resolution only after sustained missed frames, never after a hidden tab.
   if(mobile && shown && !paused && now-last>54 && now-last<200){
     if(++slowFrames>12 && renderRatio>1){
       renderRatio=1;renderer.setPixelRatio(1);
     }
   }else slowFrames=Math.max(0,slowFrames-1);
 const dt=Math.min((now-last)/1000,.06);last=now;
 t=paused?0:t+dt;
 const target=position;
 progress+= (target-progress)*(paused?1:1-Math.pow(.92,dt*60));
 x=paused?0:x+(tx-x)*(1-Math.pow(.94,dt*60));
 y=paused?0:y+(ty-y)*(1-Math.pow(.94,dt*60));
 const a=Math.min(progress,1),k=a<.5?4*a*a*a:1-Math.pow(-2*a+2,3)/2;
 if(quoting!==(progress>1.55)){quoting=!quoting;fade=0}
 fade=paused?1:Math.min(1,fade+dt*3);
 drawFace(t,x,y);
 const z=(11.6-4.7*k)*(mobile?Math.max(1.25,.56/camera.aspect):Math.max(1,1.54/camera.aspect));
 camera.position.set(x*.25,1.1+.85*k-y*.1,z);
 camera.lookAt(0,.55+1.17*k,0);
 camera.setViewOffset(innerWidth,innerHeight,mobile?0:-innerWidth*(.008+.113*k),mobile?innerHeight*((innerHeight<730?-.025:.008)+.114*k):0,innerWidth,innerHeight);
 bot.rotation.y=-.42+.22*k+.12*x;
 pivot.rotation.set(.16-.12*k+.18*y+.02*Math.sin(.9*t),-.21+.15*k+.29*x,.22*(1-k)+.02*Math.sin(.7*t));
 pivot.position.y=.78+.02*Math.sin(1.4*t);
 for(const {side,shoulder,elbow} of arms){
  shoulder.rotation.z=side*.16+.05*Math.sin(1.4*t+side);
  elbow.rotation.x=-.35+.06*Math.sin(1.4*t+side)
 }
 renderer.render(scene,camera);

   if(!shown&&!renderer.getContext().isContextLost()){shown=true;ready(true)}
 }
}
// Allow at most one frame in flight. Slow devices skip stale scroll positions.
if(worker){
 let update;
 self.onmessage=({data})=>{
   if(data.canvas) update=createScene(data,visible=>self.postMessage({visible}));
   else update(data);
   self.postMessage({idle:true});
 };
}else{
 window.startBobScene=createScene;
}
