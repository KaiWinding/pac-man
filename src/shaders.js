// 着色器。光照分两步：
// 1) 俯视着把墙和所有发光体画进一张小图，用 radiance cascades 算出每个点收到的光；
// 2) 画 3D 画面时，地面和墙面直接去那张图里取光。
// 所以每颗豆子、每只幽灵都是真的光源，会被墙挡住，也会从拐角漏出来。
const GI_PAD = 2; // 光照图在迷宫四周多留几格

const GLSL = {
  head: `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
#define PAD ${GI_PAD.toFixed(1)}
#define WALL_H ${WALL_H.toFixed(3)}
`,
  full: `out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0,1); }`,

  // —— 俯视场景：墙是黑色的遮挡物，圆是光源 ——
  capVS: `layout(location=0) in vec3 aPos; uniform vec2 uRegion;
void main(){ gl_Position=vec4((aPos.xz+PAD)/uRegion*2.-1.,0,1); }`,
  capFS: `out vec4 o; void main(){ o=vec4(0,0,0,1); }`,
  lampVS: `layout(location=0) in vec4 aLamp; layout(location=1) in vec3 aCol; uniform vec2 uRegion; out vec2 vP; out vec3 vCol;
void main(){ vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vP=c; vCol=aCol; gl_Position=vec4((aLamp.xy+c*aLamp.z+PAD)/uRegion*2.-1.,0,1); }`,
  lampFS: `in vec2 vP; in vec3 vCol; out vec4 o; void main(){ if(dot(vP,vP)>1.) discard; o=vec4(vCol,1); }`,

  // —— 跳跃洪泛，得到到最近物体的距离 ——
  seedFS: `uniform sampler2D uScene; out vec4 o; void main(){ float a=texelFetch(uScene,ivec2(gl_FragCoord.xy),0).a; o=vec4(a>.5?gl_FragCoord.xy:vec2(-1),0,1); }`,
  jumpFS: `uniform sampler2D uSeed; uniform int uStep; uniform ivec2 uSize; out vec4 o;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec2 best=vec2(-1); float bd=1e9;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 q=p+ivec2(x,y)*uStep; if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,uSize))) continue;
  vec2 s=texelFetch(uSeed,q,0).xy; if(s.x<0.) continue; float d=distance(s,gl_FragCoord.xy); if(d<bd){bd=d;best=s;} }
 o=vec4(best,0,1); }`,
  distFS: `uniform sampler2D uSeed; uniform float uScale; out vec4 o; void main(){ vec2 s=texelFetch(uSeed,ivec2(gl_FragCoord.xy),0).xy; o=vec4(s.x<0.?1e3:distance(s,gl_FragCoord.xy)*uScale,0,0,1); }`,

  // —— radiance cascades：近处探针密、方向少；远处探针疏、方向多，逐级合并 ——
  cascadeFS: `uniform sampler2D uScene,uDist,uUpper; uniform ivec2 uSize; uniform int uLevel,uTop; uniform float uBase; out vec4 o;
vec4 trace(vec2 p0, vec2 dir, float len){ float t=0.;
 for(int i=0;i<28;i++){ vec2 p=p0+dir*t; if(any(lessThan(p,vec2(0)))||any(greaterThanEqual(p,vec2(uSize)))) return vec4(0);
  float s=texelFetch(uDist,ivec2(p),0).r; if(s<.6) return vec4(texelFetch(uScene,ivec2(p),0).rgb,0); t+=max(s,.8); if(t>=len) break; }
 return vec4(0,0,0,1); }
void main(){ ivec2 px=ivec2(gl_FragCoord.xy); int sq=1<<uLevel; ivec2 sub=uSize/sq; ivec2 tile=px/sub; vec2 pos=(vec2(px-tile*sub)+.5)*float(sq);
 float n=float(4<<(2*uLevel)), p4=float(1<<(2*uLevel)); float t0=uBase*(p4-1.)/3., t1=uBase*(p4*4.-1.)/3.; int base=(tile.x+tile.y*sq)*4; vec4 sum=vec4(0);
 for(int k=0;k<4;k++){ int r=base+k; float a=(float(r)+.5)/n*6.2831853; vec2 dir=vec2(cos(a),sin(a)); vec4 h=trace(pos+dir*t0,dir,t1-t0);
  if(h.a>0.&&uLevel<uTop){ int sq2=sq*2; vec2 sub2=vec2(uSize/sq2); vec2 q=clamp(pos/float(sq2),vec2(.5),sub2-.5); h.rgb+=texture(uUpper,(vec2(r%sq2,r/sq2)*sub2+q)/vec2(uSize)).rgb; }
  sum+=h; }
 o=vec4(sum.rgb*.25,1); }`,
  settleFS: `uniform sampler2D uNow,uPrev; uniform float uMix; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=vec4(mix(texelFetch(uPrev,p,0).rgb,texelFetch(uNow,p,0).rgb,uMix),1); }`,

  // —— 3D 部分共用 ——
  light: `uniform sampler2D uLight,uWallDist; uniform vec2 uRegion; uniform vec3 uSky,uSun,uSunDir; uniform float uTime;
vec2 lightUv(vec2 xz){ return (xz+PAD)/uRegion; }
vec3 lamp(vec2 xz,float lod){ return textureLod(uLight,lightUv(xz),lod).rgb; }
float wallDist(vec2 xz){ return texture(uWallDist,lightUv(xz)).r; }
float sunShadow(vec3 p){ if(dot(uSun,uSun)<1e-4) return 0.; float s=1.; vec2 d=uSunDir.xz/uSunDir.y; float top=(WALL_H-p.y);
 for(int i=1;i<=12;i++){ float h=top*float(i)/12.; s=min(s, wallDist(p.xz+d*h)*9./(.25+h)); if(s<.02) break; } return clamp(s,0.,1.); }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`,

  wallVS: `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aCell;
uniform mat4 uVP; uniform float uFlip,uGrow; uniform vec2 uCenter; out vec3 vP,vN; out float vG;
void main(){ float dl=distance(aCell,uCenter)*.055+fract(sin(dot(aCell,vec2(12.9,78.2)))*43758.5)*.18; float g=clamp((uGrow-dl)*2.2,0.,1.); g=1.-pow(1.-g,3.);
 vec3 p=aPos; p.y=p.y*g-(1.-g)*.02; vP=p; vN=aNor; vG=g; p.y*=uFlip; gl_Position=uVP*vec4(p,1); }`,
  wallFS: `in vec3 vP,vN; in float vG; uniform vec3 uWall,uTop,uEdge,uEye; uniform float uFlash; out vec4 o;
void main(){ if(vG<.01) discard; vec3 n=normalize(vN), v=normalize(uEye-vP); float up=n.y;
 vec3 side=lamp(vP.xz+n.xz*.16,0.)*1.0+lamp(vP.xz+n.xz*.3,2.)*.5; side*=mix(1.,.5,smoothstep(0.,WALL_H,vP.y));
 vec3 spill=lamp(vP.xz,3.6); float grain=.95+.1*noise(vP.xz*24.+vP.y*31.);
 vec3 alb=mix(uWall,uTop,smoothstep(.55,1.,up))*grain;
 vec3 sky=uSky*(.45+.55*up)*mix(.55,1.,smoothstep(0.,WALL_H,vP.y));
 float nl=max(dot(n,uSunDir),0.); vec3 sun=uSun*nl*(up>.9?1.:sunShadow(vP+n*.06));
 vec3 c=alb*(sky+sun+side*(1.-.75*up)*2.6+spill*(.35+.75*up));
 float rim=smoothstep(.12,.5,up)*(1.-smoothstep(.75,.995,up));
 c+=uEdge*rim*(.16+.55*min(vec3(1.4),lamp(vP.xz+n.xz*.3,1.)*1.6+spill)+uFlash*2.5);
 vec3 h=normalize(v+normalize(vec3(.2,1.,.35))); c+=pow(max(dot(n,h),0.),60.)*(.06+spill*.5+uSun*.12);
 c+=uTop*uFlash*.5*up; o=vec4(c,1); }`,

  floorVS: `layout(location=0) in vec2 aQ; uniform mat4 uVP; uniform vec4 uBounds; out vec3 vP; void main(){ vP=vec3(mix(uBounds.xy,uBounds.zw,aQ),0.).xzy; gl_Position=uVP*vec4(vP,1); }`,
  floorFS: `in vec3 vP; uniform vec3 uFloor,uEye,uBack; uniform vec2 uBoard; uniform float uGloss; out vec4 o;
void main(){ vec2 g=vP.xz, c=fract(g)-.5; vec2 id=floor(g); vec3 v=normalize(uEye-vP);
 vec2 out2=max(max(-g,g-uBoard),0.); float off=length(out2);
 float wd=wallDist(g); float ao=smoothstep(-.05,.42,wd)*.6+.4;
 float seam=smoothstep(.5,.485,max(abs(c.x),abs(c.y))); float tone=.86+.28*hash(id+7.)*seam+.08*noise(g*14.);
 vec3 L=lamp(g,0.)*.75+lamp(g,1.5)*.35; 
 vec3 alb=uFloor*tone*mix(.8,1.,seam);
 vec3 col=alb*(uSky*ao+uSun*uSunDir.y*sunShadow(vec3(g.x,0.,g.y))+L*3.0);
 float fres=.10+.9*pow(1.-max(v.y,0.),4.); float refl=uGloss*fres*seam;
 float fade=smoothstep(5.5,.2,off); col=mix(uBack,col,fade); o=vec4(col*(1.-refl*fade),1.-refl*fade); }`,

  // 角色统一的朝向：绕竖直轴转身，再整体向镜头后仰，保证从上往下看也能看到正脸
  body: `uniform mat4 uVP; uniform vec3 uAt; uniform float uYaw,uLean,uScale,uFlip,uTime; out vec3 vP,vN,vL;
vec3 lean(vec3 p){ float c=cos(uLean),s=sin(uLean); return vec3(p.x, p.y*c+p.z*s, -p.y*s+p.z*c); }
vec3 yaw(vec3 p){ float c=cos(uYaw),s=sin(uYaw); return vec3(p.x*c-p.z*s,p.y,p.x*s+p.z*c); }
void place(vec3 p, vec3 n){ vP=lean(p)*uScale+uAt; vN=normalize(lean(n)); vec3 q=vP; q.y*=uFlip; gl_Position=uVP*vec4(q,1); }`,
  pacVS: `layout(location=0) in vec3 aU; uniform float uMouth,uSquash; out float vIn;
void main(){ float m=max(uMouth,.012), R=.44; float pol=aU.y*3.14159265; vec3 p,n; vIn=0.;
 if(aU.z<.5){ float a=mix(m,6.2831853-m,aU.x); p=vec3(sin(pol)*cos(a),cos(pol),sin(pol)*sin(a)); n=p; }
 else { float a=aU.z<1.5?m:-m; p=aU.x*vec3(sin(pol)*cos(a),cos(pol),sin(pol)*sin(a)); n=vec3(sin(a),0,-cos(a))*(aU.z<1.5?1.:-1.); vIn=1.; }
 p*=vec3(1.+uSquash,1.-uSquash*.6,1.-uSquash); vL=p; place(yaw(p*R),yaw(n)); }`,
  ghostVS: `layout(location=0) in vec3 aU; uniform float uPhase; uniform vec2 uTrail; out float vIn;
void main(){ vIn=0.; float a=aU.x*6.2831853, R=.40, H=.92; float r,y; vec3 n; float w=0.;
 if(aU.y<.45){ float f=aU.y/.45*1.5707963; r=R*sin(f); y=H-R+R*cos(f); n=vec3(sin(f)*cos(a),cos(f),sin(f)*sin(a)); }
 else { w=(aU.y-.45)/.55; r=R*(1.+.10*w*w+.03*sin(6.*a+uPhase)*w); y=(H-R)*(1.-w)+w*w*.075*(sin(6.*a+uPhase)+1.); n=vec3(cos(a),-.08,sin(a)); }
 vec3 p=vec3(r*cos(a),y,r*sin(a)); p.xz-=uTrail*w*w*.16; vL=vec3(p.x,p.y/H,p.z); place(p,n); }`,
  ballVS: `layout(location=0) in vec3 aU; uniform vec3 uOff,uSize; out float vIn; void main(){ vIn=0.; vL=aU; place(aU*uSize+uOff,normalize(aU/uSize)); }`,
  bodyFS: `in vec3 vP,vN,vL; in float vIn; uniform vec3 uColor,uInner,uEye; uniform float uGlow,uSpec,uJelly; out vec4 o;
void main(){ vec3 v=normalize(uEye-vP), n=normalize(vN); if(dot(n,v)<0.) n=-n; float nv=max(dot(n,v),0.);
 vec3 L=lamp(vP.xz,3.2); L/=1.+max(L.r,max(L.g,L.b))*1.6; vec3 key=normalize(vec3(-.35,.8,.45)); float wrap=dot(n,key)*.5+.5;
 vec3 base=mix(uColor,uInner,vIn);
 vec3 lit=base*(uSky*(.6+.4*n.y)+uSun*max(dot(n,uSunDir),0.)*.8+L*.35);
 vec3 self=base*uGlow*mix(.45+.75*wrap*wrap, .55+.6*nv, uJelly)*(1.-.55*vIn);
 float fr=pow(1.-nv,2.5); self+=mix(base,vec3(1),.35)*fr*uGlow*uJelly*.9; self*=mix(1.,.72+.4*vL.y,uJelly);
 vec3 h=normalize(v+key); float sp=pow(max(dot(n,h),0.),70.)*uSpec*(1.-vIn); o=vec4(lit+self+sp,1); }`,

  dotVS: `layout(location=0) in vec3 aU; layout(location=1) in vec4 aDot; uniform mat4 uVP; uniform float uFlip; out vec3 vP,vN; out float vK;
void main(){ vK=aDot.w; vN=aU; vP=vec3(aDot.x,.17,aDot.y)+aU*aDot.z; vec3 q=vP; q.y*=uFlip; gl_Position=uVP*vec4(q,1); }`,
  dotFS: `in vec3 vP,vN; in float vK; uniform vec3 uEye,uDot; out vec4 o; void main(){ vec3 v=normalize(uEye-vP); float nv=max(dot(normalize(vN),v),0.); o=vec4(uDot*(.35+1.0*nv)*mix(1.5,3.2,vK),1); }`,

  cardVS: `layout(location=0) in vec2 aQ; uniform vec2 uCard; uniform float uSpin; out vec2 vUv; out float vIn;
void main(){ vIn=0.; vUv=vec2(aQ.x,1.-aQ.y); vec3 p=vec3((aQ.x-.5)*uCard.x*cos(uSpin),aQ.y*uCard.y,(aQ.x-.5)*uCard.x*sin(uSpin)); vL=p; place(p,vec3(0,0,1)); }`,
  cardFS: `in vec3 vP,vN,vL; in vec2 vUv; in float vIn; uniform sampler2D uTex; uniform float uAlpha,uGlow; out vec4 o;
void main(){ vec4 t=texture(uTex,vUv); if(t.a<.05) discard; vec3 c=pow(t.rgb,vec3(2.2)); float a=t.a*uAlpha; o=vec4(c*(uSky+uSun*.6+min(lamp(vP.xz,3.),vec3(.35))+uGlow)*a,a); }`,

  sparkVS: `layout(location=0) in vec4 aS; layout(location=1) in vec4 aC; uniform mat4 uVP; uniform vec3 uRight,uUp; out vec2 vQ; out vec4 vC;
void main(){ vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vC=aC; gl_Position=uVP*vec4(aS.xyz+(uRight*vQ.x+uUp*vQ.y)*aS.w,1); }`,
  sparkFS: `in vec2 vQ; in vec4 vC; uniform float uSolid; out vec4 o; void main(){ float d=length(vQ); float a=smoothstep(1.,.2,d); float m=smoothstep(1.,.8,d)*min(1.,vC.a*2.5); o=mix(vec4(vC.rgb*vC.a*a*a,0),vec4(min(vC.rgb,vec3(1.1))*m,m),uSolid); }`,

  // —— 后期 ——
  downFS: `in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uPx; uniform float uFirst; out vec4 o;
vec3 s(vec2 d){ vec3 c=texture(uSrc,vUv+d*uPx).rgb; return uFirst>.5?min(c,vec3(24.))/(1.+max(c.r,max(c.g,c.b))*.12):c; }
void main(){ vec3 c=s(vec2(0))*.25+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,2))+s(vec2(0,-2)))*.0625; o=vec4(c,1); }`,
  upFS: `in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uPx; out vec4 o; vec3 s(float x,float y){ return texture(uSrc,vUv+vec2(x,y)*uPx).rgb; }
void main(){ o=vec4((s(0.,0.)*4.+(s(1.,0.)+s(-1.,0.)+s(0.,1.)+s(0.,-1.))*2.+s(1.,1.)+s(-1.,1.)+s(1.,-1.)+s(-1.,-1.))/16.,1); }`,
  finalFS: `in vec2 vUv; uniform sampler2D uSrc,uBloom; uniform vec2 uRes; uniform float uTime,uBack,uDrain,uExpo; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec3 tone(vec3 x){ x*=uExpo; float l=max(x.r,max(x.g,x.b)); x=mix(x,vec3(dot(x,vec3(.3,.5,.2))),smoothstep(2.,14.,l)*.55); return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec2 uv=vUv; float t=floor(uTime*24.);
 float band=smoothstep(.0,.06,fract(uv.y*1.3-uTime*1.7))*smoothstep(.16,.06,fract(uv.y*1.3-uTime*1.7));
 uv.x+=uBack*((h(vec2(floor(uv.y*180.),t))-.5)*.006+band*.018); vec2 ca=vec2(.0035*uBack+.0006*length(vUv-.5),0);
 vec3 c=vec3(texture(uSrc,uv+ca).r,texture(uSrc,uv).g,texture(uSrc,uv-ca).b); vec3 b=texture(uBloom,uv).rgb; c+=b*.055;
 c=tone(c); float l=dot(c,vec3(.3,.59,.11)); c=mix(c,vec3(l)*vec3(.92,1.,1.12),uDrain); c*=1.-uBack*.12*step(.5,fract(gl_FragCoord.y/uRes.y*160.));
 vec2 q=vUv-.5; c*=1.-dot(q,q)*.5; c=pow(c,vec3(1./2.2)); c+=(h(gl_FragCoord.xy+t)-.5)*.018; o=vec4(c,1); }`,
};
