"use strict";
/*
  Astrocartography MVP — deterministic, simplified astronomy.
  Method (documented, NOT Swiss Ephemeris precision):
  1. Birth local time -> UTC using the timezone offset the user picks.
  2. Julian Date + GMST (standard low-precision formula).
  3. Planet ecliptic longitudes from JPL approximate Keplerian elements
     (Table 1, valid 1800-2050), solving Kepler's equation; Earth position
     subtracted to get geocentric direction. Moon uses a mean-longitude
     approximation only.
  4. Ecliptic -> RA/Dec with obliquity 23.439 deg.
  5. Lines: MC longitude = RA - GMST; IC = MC + 180.
     ASC/DSC longitudes at a city's latitude from the rising/setting
     hour angle cos(H0) = -tan(lat) * tan(dec).
  6. City score = weighted sum over focus planets/lines of
     exp(-(longitude distance to line / 12 deg)^2); display score = 100*(1-exp(-raw/1.2)).
  Birthplace lat/lon does not change the lines; only the UTC birth
  instant does. Birthplace is kept for the user's record / future chart.
*/

const DEG = Math.PI / 180;
const norm180 = (x) => ((x + 540) % 360) - 180;
const norm360 = (x) => ((x % 360) + 360) % 360;

const CITIES = [
  ["New York","United States",40.71,-74.01],["Los Angeles","United States",34.05,-118.24],
  ["Chicago","United States",41.88,-87.63],["Houston","United States",29.76,-95.37],
  ["San Francisco","United States",37.77,-122.42],["Seattle","United States",47.61,-122.33],
  ["Miami","United States",25.76,-80.19],["Denver","United States",39.74,-104.99],
  ["Austin","United States",30.27,-97.74],["Boston","United States",42.36,-71.06],
  ["Toronto","Canada",43.65,-79.38],["Vancouver","Canada",49.28,-123.12],
  ["Mexico City","Mexico",19.43,-99.13],["Sao Paulo","Brazil",-23.55,-46.63],
  ["Buenos Aires","Argentina",-34.60,-58.38],["Santiago","Chile",-33.45,-70.66],
  ["London","United Kingdom",51.51,-0.13],["Paris","France",48.86,2.35],
  ["Berlin","Germany",52.52,13.41],["Madrid","Spain",40.42,-3.70],
  ["Rome","Italy",41.90,12.50],["Amsterdam","Netherlands",52.37,4.90],
  ["Stockholm","Sweden",59.33,18.07],["Oslo","Norway",59.91,10.75],
  ["Warsaw","Poland",52.23,21.01],["Prague","Czechia",50.08,14.44],
  ["Athens","Greece",37.98,23.73],["Istanbul","Turkiye",41.01,28.98],
  ["Dubai","UAE",25.20,55.27],["Cairo","Egypt",30.04,31.24],
  ["Lagos","Nigeria",6.52,3.37],["Nairobi","Kenya",-1.29,36.82],
  ["Cape Town","South Africa",-33.92,18.42],["Mumbai","India",19.08,72.88],
  ["Delhi","India",28.61,77.21],["Bangalore","India",12.97,77.59],
  ["Bangkok","Thailand",13.76,100.50],["Singapore","Singapore",1.35,103.82],
  ["Kuala Lumpur","Malaysia",3.14,101.69],["Jakarta","Indonesia",-6.21,106.85],
  ["Manila","Philippines",14.60,120.98],["Hong Kong","China",22.32,114.17],
  ["Shanghai","China",31.23,121.47],["Beijing","China",39.90,116.40],
  ["Taipei","Taiwan",25.03,121.57],["Seoul","South Korea",37.57,126.98],
  ["Tokyo","Japan",35.68,139.69],["Osaka","Japan",34.69,135.50],
  ["Sydney","Australia",-33.87,151.21],["Melbourne","Australia",-37.81,144.96],
  ["Auckland","New Zealand",-36.85,174.76],["Honolulu","United States",21.31,-157.86]
].map(([name,country,lat,lon]) => ({name,country,lat,lon}));

const BIRTH_PRESETS = [
  {label:"Chaozhou, China (UTC+8)", lat:23.66, lon:116.62, tz:8},
  {label:"Beijing, China (UTC+8)", lat:39.90, lon:116.40, tz:8},
  {label:"Shanghai, China (UTC+8)", lat:31.23, lon:121.47, tz:8},
  {label:"Tokyo, Japan (UTC+9)", lat:35.68, lon:139.69, tz:9},
  {label:"London, UK (UTC+0)", lat:51.51, lon:-0.13, tz:0},
  {label:"Paris, France (UTC+1)", lat:48.86, lon:2.35, tz:1},
  {label:"New York, USA (UTC-5)", lat:40.71, lon:-74.01, tz:-5},
  {label:"Los Angeles, USA (UTC-8)", lat:34.05, lon:-118.24, tz:-8},
  {label:"Mumbai, India (UTC+5.5)", lat:19.08, lon:72.88, tz:5.5},
  {label:"Sydney, Australia (UTC+10)", lat:-33.87, lon:151.21, tz:10}
];

// JPL approximate Keplerian elements: a(AU), e, I(deg), L(deg), long.peri(deg), long.node(deg) + rates/century
const ELEMENTS = {
  Mercury:[0.38709927,0.00000037,0.20563593,0.00001906,7.00497902,-0.00594749,252.25032350,149472.67411175,77.45779628,0.16047689,48.33076593,-0.12534081],
  Venus:[0.72333566,0.00000390,0.00677672,-0.00004107,3.39467605,-0.00078890,181.97909950,58517.81538729,131.60246718,0.00268329,76.67984255,-0.27769418],
  Earth:[1.00000261,0.00000562,0.01671123,-0.00004392,-0.00001531,-0.01294668,100.46457166,35999.37244981,102.93768193,0.32327364,0,0],
  Mars:[1.52371034,0.00001847,0.09339410,0.00007882,1.84969142,-0.00813131,-4.55343205,19140.30268499,-23.94362959,0.44441088,49.55953891,-0.29257343],
  Jupiter:[5.20288700,-0.00011607,0.04838624,-0.00013253,1.30439695,-0.00183714,34.39644051,3034.74612775,14.72847983,0.21252668,100.47390909,0.20469106],
  Saturn:[9.53667594,-0.00125060,0.05386179,-0.00050991,2.48599187,0.00193609,49.95424423,1222.49362201,92.59887831,-0.41897216,113.66242448,-0.28867794]
};

function julianDate(dateUtc){ return dateUtc.getTime()/86400000 + 2440587.5; }
function gmstDeg(jd){
  const T=(jd-2451545.0)/36525;
  return norm360(280.46061837 + 360.98564736629*(jd-2451545) + 0.000387933*T*T - T*T*T/38710000);
}
function heliocentric(name,T){
  const e=ELEMENTS[name];
  const a=e[0]+e[1]*T, ecc=e[2]+e[3]*T, I=(e[4]+e[5]*T)*DEG;
  const L=norm360(e[6]+e[7]*T), peri=e[8]+e[9]*T, node=e[10]+e[11]*T;
  const M=norm180(L-peri)*DEG, w=(peri-node)*DEG, Om=node*DEG;
  let E=M+ecc*Math.sin(M);
  for(let i=0;i<8;i++) E=E-(E-ecc*Math.sin(E)-M)/(1-ecc*Math.cos(E));
  const xp=a*(Math.cos(E)-ecc), yp=a*Math.sqrt(1-ecc*ecc)*Math.sin(E);
  const v=Math.atan2(yp,xp), r=Math.hypot(xp,yp);
  const u=v+w;
  return {
    x:r*(Math.cos(Om)*Math.cos(u)-Math.sin(Om)*Math.sin(u)*Math.cos(I)),
    y:r*(Math.sin(Om)*Math.cos(u)+Math.cos(Om)*Math.sin(u)*Math.cos(I)),
    z:r*(Math.sin(u)*Math.sin(I))
  };
}
function planetRaDec(jd){
  const T=(jd-2451545.0)/36525, earth=heliocentric("Earth",T), out={};
  for(const name of ["Mercury","Venus","Mars","Jupiter","Saturn"]){
    const p=heliocentric(name,T);
    const x=p.x-earth.x, y=p.y-earth.y, z=p.z-earth.z;
    out[name]=eclipticToRaDec(Math.atan2(y,x)/DEG, Math.atan2(z,Math.hypot(x,y))/DEG);
  }
  // Sun: geocentric direction is opposite Earth's heliocentric position
  out.Sun=eclipticToRaDec(Math.atan2(-earth.y,-earth.x)/DEG, Math.atan2(-earth.z,Math.hypot(earth.x,earth.y))/DEG);
  // Moon: mean longitude approximation only (documented simplification)
  const moonLon=norm360(218.3165 + 481267.8813*T);
  out.Moon=eclipticToRaDec(moonLon, 0);
  return out;
}
function eclipticToRaDec(lonDeg,latDeg){
  const eps=23.439*DEG, l=lonDeg*DEG, b=latDeg*DEG;
  const ra=Math.atan2(Math.sin(l)*Math.cos(eps)-Math.tan(b)*Math.sin(eps), Math.cos(l))/DEG;
  const dec=Math.asin(Math.sin(b)*Math.cos(eps)+Math.cos(b)*Math.sin(eps)*Math.sin(l))/DEG;
  return {ra:norm360(ra), dec, eclipticLon:norm360(lonDeg)};
}

const FOCUS = {
  career:{label:"Career", planets:{Sun:1.0,Jupiter:0.9,Mars:0.7,Saturn:0.6,Mercury:0.5},
    theme:{Sun:"visibility and being noticed for your work",Jupiter:"growth, mentors and bigger rooms",Mars:"drive and getting things moving",Saturn:"structure and long-term credibility",Mercury:"communication and deals"}},
  love:{label:"Love", planets:{Venus:1.0,Moon:0.9,Jupiter:0.6,Sun:0.4},
    theme:{Venus:"warmth, attraction and ease with people",Moon:"feeling at home and emotionally settled",Jupiter:"openness and generous connections",Sun:"confidence and being seen as yourself"}},
  life:{label:"Life", planets:{Jupiter:1.0,Venus:0.9,Sun:0.7,Moon:0.7},
    theme:{Jupiter:"luck, space and a wider life",Venus:"pleasure, beauty and good company",Sun:"energy and a clearer sense of self",Moon:"comfort, home and daily rhythm"}}
};
const LINE_WEIGHT={MC:1.0,ASC:0.9,DSC:0.7,IC:0.6};
const LINE_MEANING={MC:"public life / career direction",ASC:"how you show up in person",DSC:"partners and close relationships",IC:"home and roots"};

function lineLongitudes(raDec, gmst, latDeg){
  const mc=norm180(raDec.ra-gmst);
  const lines={MC:mc, IC:norm180(mc+180)};
  const c=-Math.tan(latDeg*DEG)*Math.tan(raDec.dec*DEG);
  if(c>=-1 && c<=1){
    const H0=Math.acos(c)/DEG;
    lines.ASC=norm180(raDec.ra-H0-gmst);
    lines.DSC=norm180(raDec.ra+H0-gmst);
  }
  return lines;
}

function rankCities(input){
  const {date,time,tzOffset,focus}=input;
  const [y,mo,d]=date.split("-").map(Number);
  const [hh,mm]=time.split(":").map(Number);
  const utcMs=Date.UTC(y,mo-1,d,hh,mm)-tzOffset*3600000;
  const jd=julianDate(new Date(utcMs)), gmst=gmstDeg(jd), planets=planetRaDec(jd);
  const cfg=FOCUS[focus]||FOCUS.career;
  const ranked=CITIES.map(city=>{
    let raw=0,best=null;
    for(const [planet,pw] of Object.entries(cfg.planets)){
      const lines=lineLongitudes(planets[planet],gmst,city.lat);
      for(const [line,lineLon] of Object.entries(lines)){
        const dist=Math.abs(norm180(city.lon-lineLon));
        const contrib=pw*LINE_WEIGHT[line]*Math.exp(-Math.pow(dist/12,2));
        raw+=contrib;
        if(!best||contrib>best.contrib) best={planet,line,dist,contrib,lineLon};
      }
    }
    const score=Math.round(100*(1-Math.exp(-raw/1.2))*10)/10; // calibrated 0-100 display score
    const reason=`Your ${best.planet} ${best.line} line passes about ${best.dist.toFixed(1)}° from here (${LINE_MEANING[best.line]}) — in this simplified model that points to ${cfg.theme[best.planet]||"a stronger fit"}.`;
    return {...city,score,best,reason};
  }).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
  return {ranked,planets,gmst,jd,utcIso:new Date(utcMs).toISOString()};
}

if(typeof module!=="undefined" && module.exports){
  module.exports={CITIES,BIRTH_PRESETS,rankCities,planetRaDec,gmstDeg,julianDate};
}

/* ---------- Browser UI ---------- */
if(typeof document!=="undefined"){
  const $=id=>document.getElementById(id);
  const presetSel=$("preset");
  BIRTH_PRESETS.forEach((p,i)=>{const o=document.createElement("option");o.value=i;o.textContent=p.label;presetSel.appendChild(o);});
  function applyPreset(){
    const p=BIRTH_PRESETS[Number(presetSel.value)];
    $("birthLat").value=p.lat;$("birthLon").value=p.lon;$("tz").value=p.tz;
  }
  presetSel.addEventListener("change",applyPreset); applyPreset();

  function drawMap(ranked,planets,gmst){
    const cv=$("map"),ctx=cv.getContext("2d"),W=cv.width,H=cv.height;
    ctx.clearRect(0,0,W,H);ctx.fillStyle="#0b1026";ctx.fillRect(0,0,W,H);
    ctx.strokeStyle="rgba(255,255,255,.14)";
    for(let lon=-180;lon<=180;lon+=30){const x=(lon+180)/360*W;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
    for(let lat=-60;lat<=60;lat+=30){const y=(90-lat)/180*H;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
    // MC lines for focus planets (vertical, simplified visual)
    ctx.strokeStyle="rgba(255,200,80,.75)";ctx.lineWidth=1.5;
    for(const name of ["Sun","Venus","Jupiter","Moon"]){
      const lon=norm180(planets[name].ra-gmst),x=(lon+180)/360*W;
      ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();
      ctx.fillStyle="#ffd27a";ctx.font="11px sans-serif";ctx.fillText(name+" MC",x+3,14);
    }
    ranked.forEach((c,i)=>{
      const x=(c.lon+180)/360*W,y=(90-c.lat)/180*H;
      ctx.beginPath();ctx.arc(x,y,i===0?6:3,0,7);
      ctx.fillStyle=i===0?"#ffcf5c":(i<20?"#8fd0ff":"rgba(255,255,255,.55)");ctx.fill();
      if(i===0){ctx.fillStyle="#fff";ctx.font="bold 13px sans-serif";ctx.fillText("#1 "+c.name,x+9,y-8);}
    });
  }

  let lastResult=null;
  function wrapText(ctx,text,x,y,maxWidth,lineHeight){
    const words=text.split(" ");let line="",yy=y;
    for(const w of words){
      const test=line?line+" "+w:w;
      if(ctx.measureText(test).width>maxWidth&&line){ctx.fillText(line,x,yy);line=w;yy+=lineHeight;}
      else line=test;
    }
    if(line)ctx.fillText(line,x,yy);
    return yy;
  }
  function drawShareCard(top,focusLabel){
    const cv=$("shareCard"),ctx=cv.getContext("2d"),W=cv.width,H=cv.height;
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,"#0b1026");g.addColorStop(1,"#1b2350");
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    ctx.fillStyle="#ffd27a";ctx.font="700 34px sans-serif";
    ctx.fillText("WHERE ON EARTH FITS YOU?",70,110);
    ctx.fillStyle="#c6cdf5";ctx.font="36px sans-serif";
    ctx.fillText("My #1 city for "+focusLabel.toLowerCase()+" is",70,210);
    ctx.fillStyle="#ffffff";ctx.font="800 110px sans-serif";
    wrapText(ctx,top.name,70,340,W-140,120);
    ctx.fillStyle="#ffd27a";ctx.font="700 52px sans-serif";
    ctx.fillText(top.country+"  ·  "+top.score+" / 100",70,560);
    ctx.fillStyle="#eef1ff";ctx.font="38px sans-serif";
    wrapText(ctx,top.reason,70,660,W-140,52);
    ctx.fillStyle="#8f99c9";ctx.font="30px sans-serif";
    ctx.fillText("52 cities ranked from my birth chart lines.",70,H-130);
    ctx.fillText("For entertainment only. Find yours — link in bio.",70,H-80);
  }
  $("downloadCard").addEventListener("click",()=>{
    if(!lastResult)return;
    const a=document.createElement("a");
    a.download="my-number-one-city.png";
    a.href=$("shareCard").toDataURL("image/png");
    a.click();
    $("shareMsg").textContent="Card downloaded.";
  });
  $("copyResult").addEventListener("click",async()=>{
    if(!lastResult)return;
    const text=`My #1 city for ${lastResult.focusLabel.toLowerCase()} is ${lastResult.top.name}, ${lastResult.top.country} (${lastResult.top.score}/100). Where on Earth fits you?`;
    try{await navigator.clipboard.writeText(text);$("shareMsg").textContent="Copied — paste it anywhere.";}
    catch(e){$("shareMsg").textContent=text;}
  });

  $("go").addEventListener("click",()=>{
    const input={date:$("date").value,time:$("time").value||"12:00",tzOffset:Number($("tz").value),focus:$("focus").value};
    if(!input.date){$("result").innerHTML="<p>Please pick your birth date.</p>";return;}
    const {ranked,planets,gmst}=rankCities(input);
    const top=ranked[0];
    drawMap(ranked,planets,gmst);
    $("result").innerHTML=
      `<h2>Your #1 city: ${top.name}, ${top.country}</h2>`+
      `<p class="score">Fit score: <strong>${top.score} / 100</strong> · Focus: ${FOCUS[input.focus].label}</p>`+
      `<p>${top.reason}</p>`+
      `<p class="small">Free result. Your full Top 20 with reasons and a suggested moving window is in the report below.</p>`;
    $("lockedList").innerHTML=ranked.slice(1,20).map((c,i)=>
      `<li><span class="blur">#${i+2} ${c.name}, ${c.country} — ${c.score}</span></li>`).join("");
    $("locked").hidden=false;
    lastResult={top,focusLabel:FOCUS[input.focus].label};
    drawShareCard(top,lastResult.focusLabel);
    $("share").hidden=false;
    $("result").scrollIntoView({behavior:"smooth",block:"nearest"});
  });

  $("unlock").addEventListener("click",()=>{
    $("paywall").innerHTML=
      `<h3>Coming soon — join the waitlist</h3>`+
      `<p>Top 20 cities + reasons + moving window: <strong>$19.90 one-time</strong> (test price).</p>`+
      `<p>No payment is taken in this hackathon demo.</p>`+
      `<label>Email <input type="email" id="waitEmail" placeholder="you@example.com"></label> `+
      `<button type="button" id="waitBtn">Join waitlist</button> <span id="waitMsg" class="small"></span>`;
    $("waitBtn").addEventListener("click",()=>{
      const v=$("waitEmail").value.trim();
      if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)){$("waitMsg").textContent="Please enter a valid email.";return;}
      try{
        const list=JSON.parse(localStorage.getItem("astroWaitlist")||"[]");
        if(!list.includes(v))list.push(v);
        localStorage.setItem("astroWaitlist",JSON.stringify(list));
      }catch(e){/* storage unavailable; still confirm in-page */}
      $("waitMsg").textContent="Thanks — saved on this device for the demo. No email was sent and no payment taken.";
    });
  });
}
