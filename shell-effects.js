// Two material layers in the original art's coordinate system. ShellPaint
// applies both through the same control exclusions and lighting as the tint.
const ShellEffects = (() => {
  const tau = Math.PI * 2;
  function place(ctx, x, y, angle, sx, sy, draw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(sx, sy);
    draw();
    ctx.restore();
  }

  function blossom(ctx, family) {
    const ps5 = family === 'ps5', xbox = family === 'xbox';
    const draw = (d, fill, line, weight = 1) => {
      const path = new Path2D(d);
      if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
      if (line) { ctx.strokeStyle = line; ctx.lineWidth = weight; ctx.stroke(path); }
    };
    ctx.lineJoin = ctx.lineCap = 'round';
    const petal = 'M0 3 C-11 -4 -31 -30 -23 -44 Q-16 -58 -5 -53 L0 -47 Q6 -58 16 -52 C37 -42 16 -10 0 3Z';
    const shades = [
      ['#ae194c','#f477a7','#ffe5ed','#fffdf7'],
      ['#be195b','#f35397','#ffabc7','#ffe3e6'],
      ['#941444','#d7317a','#ff71a3','#ffbccc']
    ].map(colors => {
      const g = ctx.createLinearGradient(0, 2, 0, -55);
      [0,.27,.74,1].forEach((point, i) => g.addColorStop(point, colors[i]));
      return g;
    });
    function flower(x, y, size, angle, tone, tilt = 1) {
      place(ctx, x, y, angle, size / 54, size / 54 * tilt, () => {
        for (let i = 0; i < 5; i++) {
          place(ctx, 0, 0, i * tau / 5, i % 2 ? 1 : 1.07, i === 1 ? .91 : 1, () => {
            draw(petal, shades[tone], '#8d214fc9', 1.6);
            draw('M-19 -46 Q-11 -55 -6 -51 L0 -45 Q8 -54 13 -51', null, '#fff8f4dc', 1.9);
            draw('M0 -6 Q-10 -20 -12 -35 M0 -12 L2 -40 M4 -10 Q16 -24 16 -35', null, '#a519573e', 1.3);
          });
        }
        for (let i = 0; i < 14; i++) {
          const len = 10 + (i * 7 % 11);
          place(ctx, 0, 0, i * tau / 14, 1, 1, () => {
            ctx.fillStyle = '#fff5cc';
            ctx.fillRect(-.68, -len, 1.35, len);
            ctx.beginPath(); ctx.arc(0, -len, 2.15, 0, tau);
            ctx.fillStyle = '#ffd475'; ctx.fill();
            ctx.strokeStyle = '#9f4144'; ctx.lineWidth = .65; ctx.stroke();
          });
        }
        ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, tau);
        ctx.fillStyle = '#fff2c4'; ctx.fill();
      });
    }
    function branch(shape, glint) {
      draw(shape, '#3f202d', '#2a1224', 1.4);
      draw(glint, null, '#d78a6c', 2.4);
    }
    function buds(entries) {
      for (const [x,y,a] of entries) place(ctx, x,y,a,.47,.58, () => {
        draw(petal, shades[2], '#6e163b', 2);
        draw('M0 7 Q-21 -7 -23 -32 L-4 -14 12 -25 8 -12 22 -25 Q16 -5 0 7', '#723245');
        draw('M-15 -39 Q-9 -46 -5 -45', null, '#fff1f2', 3);
      });
    }
    // A fork climbing the left grip. The PS5 has a much narrower lower plate.
    place(ctx, xbox ? 54 : ps5 ? 12 : 0, xbox ? 55 : 0, 0, ps5 ? .82 : 1, 1, () => {
      branch('M-13 930 Q95 778 114 714 L131 697 Q150 676 152 642 L180 624 L220 565 L256 556 Q292 553 325 498 L354 470 L331 505 Q297 560 257 565 L228 574 L192 636 L170 652 L158 695 L150 718 Q111 749 96 802 Q66 899 23 974Z',
        'M4 933 Q68 834 104 755 L139 708 158 650 186 629 224 570 266 558');
      branch('M140 697 L123 635 L131 588 Q137 567 124 537 L146 494 149 451 153 496 133 538 141 577 136 635 154 676Z',
        'M143 683 L130 633 135 588');
      draw('M160 664 Q226 666 257 640 L310 641 376 593 M242 648 L291 672 340 659 M134 573 L190 531 212 478 M311 526 L357 520 409 486 M133 631 L85 603 67 556 M111 730 L194 750 234 717', null, '#492033', 5);
      draw('M307 640 L330 613 M174 548 L174 510 M135 530 L107 491 M292 671 L320 697 M321 512 L303 461 M355 519 L374 488 M106 609 L94 579', null, '#70314a', 3);
      buds([[173,515,.2],[212,482,.5],[329,617,.4],[317,694,2.4],[103,496,-.55],[302,465,-.23],[375,488,.45],[203,743,1.05],[69,560,-.7],[374,595,.7]]);
      for (const f of [[134,707,39,.7,2,.78],[190,647,56,.34,0],[123,585,44,-.3,1],
        [153,489,25,.3,0,.83],[225,567,31,1.6,2],[284,534,54,.65,0,.94],
        [339,484,34,-.67,1],[338,638,31,1.2,0],[255,661,23,0,1],[82,779,25,.9,0]]) flower(...f);
    });
    // A separate falling spray on the right, arranged around the button wells.
    place(ctx, xbox ? -45 : 0, xbox ? 40 : 0, 0, 1, 1, () => {
      branch('M1493 347 Q1450 420 1441 482 L1390 534 1354 548 Q1329 589 1286 593 L1261 627 1212 640 1256 619 1281 583 1320 563 1348 533 1384 517 1429 476 1441 417 1468 345Z',
        'M1451 407 L1434 478 1384 525 1352 540 1324 571 1286 588');
      branch('M1407 506 Q1400 549 1410 580 L1381 631 1377 680 1335 754 1341 789 1328 753 1369 679 1371 624 1397 577 1392 526Z',
        'M1400 535 L1403 578 1376 627 1373 673');
      draw('M1380 625 L1432 647 1450 699 M1362 694 L1305 672 1288 640 M1340 548 L1287 534 1245 548 M1440 467 L1470 518 M1371 678 L1418 700 1430 749 M1259 620 L1202 588', null, '#522335', 5);
      buds([[1290,642,-.3],[1245,547,-1.65],[1418,703,2.6],[1448,688,2.8],[1205,591,-1.0],[1336,771,2.7],[1353,710,-2.5],[1428,746,2.8],[1466,514,2.26]]);
      for (const f of [[1436,458,32,1.1,1],[1388,531,55,.2,0],[1327,544,27,-.1,2],
        [1280,581,40,.7,1,.84],[1226,638,25,1.6,0],[1409,604,34,1.1,2],
        [1371,650,48,.5,0],[1441,685,24,-.45,0],[1340,730,30,-.28,1,.85]]) flower(...f);
    });
    // A small spray across the shoulder, with scattered petals towards the centre.
    place(ctx, xbox ? 532 : ps5 ? 372 : 410, xbox ? 114 : ps5 ? 98 : 128, 0, 1, 1, () => {
      draw('M64 -61 L12 -14 -39 -2 -79 32 -131 38 M-34 -6 L-46 36 -78 75 M-83 34 L-94 -2', null, '#552438', 6);
      buds([[-122,36,-1.3],[-71,66,-2.5]]);
      flower(-22,7,37,.33,1);
      flower(-86,22,29,-.5,0);
    });
    const petals = [[202,330,.6],[184,401,-.5],[263,440,2.2],[368,403,-1.4],[398,460,.7],
      [409,249,-.9],[324,757,2.4],[251,784,-.56],[225,739,1.3],[146,812,-.7],[180,860,.7],
      [423,521,-1.3],[629,394,-1.1],[685,513,2.6],[810,498,1],[858,432,.58],[801,632,-1.2],
      [649,665,-.6],[877,171,-.5],[973,198,-2.5],[1074,241,.7],[1170,130,-1.4],[1290,114,1.44],
      [1321,146,.5],[1399,270,-.84],[1080,386,.8],[1169,511,-1.2],[1214,527,.6],[1180,621,-.76],
      [1260,734,1.7],[1238,784,2.12],[1358,824,-.5],[1424,801,2.1],[1419,891,.2],[1363,914,1.4]];
    petals.forEach(([x,y,a],i) => {
      const size = .36 + (i % 5) * .061;
      if (xbox && (i===13 || i===15 || i===20)) return;
      place(ctx,x,y,a,size * (i % 3 ? .62 : .95),size,() => draw(petal,shades[i%3],'#a92d58bb',1.75));
    });
    // Small tangential petals carry the print onto the raised circular wells.
    const wells = ps5 ? [[543,526,112],[993,526,112]] :
      xbox ? [[401,317,104],[954,541,105]] : [[528,548,124],[1011,548,124]];
    wells.forEach(([x,y,r],i) => {
      for (const [a,t] of [[i ? -.93 : -2.3,0],[i ? -.63 : -2.55,1],[i ? 1.1 : 2.26,1]]) {
        place(ctx,x+r*Math.cos(a),y+r*Math.sin(a),a, xbox ? .17 : .24, .34,
          () => draw(petal,shades[t],'#a92d58bb',1.4));
      }
    });
  }

  // A monochrome depth layer for dyed, light-scattering ABS. The geometry
  // suggests the mechanisms under each shell, independent of actual electronics.
  function internals(ctx, family) {
    const xbox = family === 'xbox', ps5 = family === 'ps5';
    const rect = (x,y,w,h,fill,r = 0) => {
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fill();
    };
    const ring = (x,y,r,fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.arc(x,y,r,0,tau); ctx.fill();
    };
    const line = (path, color, width) => {
      ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(new Path2D(path));
    };
    const steel = (x,w) => {
      const gradient = ctx.createLinearGradient(x,0,x+w,0);
      ['#272727','#949494','#ededed','#838383','#494949','#262626','#878787']
        .forEach((c,i) => gradient.addColorStop(i/6,c));
      return gradient;
    };
    function screw(x,y,size) {
      place(ctx,x,y,.6,size,size,() => {
        for (const [r,color] of [[36,'#292929'],[32,'#b7b7b7'],[28,'#565656'],[21,'#202020'],[17,steel(-17,34)]])
          ring(0,0,r,color);
        rect(-11,-3,22,6,'#111'); rect(-3,-11,6,22,'#111');
      });
    }
    function chip(x,y,size) {
      place(ctx,x,y,0,size,size,() => {
        rect(-51,-51,102,102,'#212121',5);
        for (let side=0; side<4; side++) {
          for (let i=-39; i<=39; i+=6) rect(i,-60,3,14,'#b8b8b8');
          ctx.rotate(Math.PI/2);
        }
        rect(-46,-46,92,92,'#494949',4); ring(-33,-33,5,'#252525');
        for (let i=0;i<3;i++) rect(-24,-8+i*8,46-i*6,3,'#858585');
      });
    }
    function grip(mirror) {
      const x = ps5 ? 157 : xbox ? 244 : 217;
      place(ctx, mirror ? 1536-x : x, xbox ? 725 : ps5 ? 677 : 672,
        mirror ? -.3 : .3, (mirror ? -1 : 1)*(ps5 ? .8 : 1),1,() => {
          // Folded motor leads, motor can, retainers and the eccentric weight.
          for (const [i,c] of [[0,'#ccc'],[12,'#333']]) {
            place(ctx,i,0,0,1,1,() => {
              const wire = 'M-48 -90 C-60 -208 115 -97 87 -245 Q89 -308 146 -370';
              line(wire,'#111',12); line(wire,c,6);
            });
          }
          rect(-102,-127,204,244,'#303030',33);
          rect(-85,-104,170,185,steel(-85,170),18);
          rect(-67,-119,134,20,'#a1a1a1',5);
          for (const y of [-83,45]) {
            rect(-88,y,176,26,'#343434',5); rect(-89,y,178,4,'#d5d5d5',4);
          }
          rect(-79,78,158,13,'#191919',4);
          rect(-10,88,20,94,steel(-10,20));
          for (let i=0;i<4;i++) {
            rect(-57,119+i*15,107,14,steel(-57,107),5);
            rect(-53,119+i*15,97,3,'#d3d3d3');
          }
          for (const side of [-1,1]) {
            rect(side*114-8,-164,16,326,'#a8a8a8',6);
            rect(side*114+4,-164,5,326,'#333',3);
            for (let i=-2;i<=2;i++) rect(side*132-19,i*59,38,9,'#afafaf',3);
          }
          screw(-106,-138,.87);
          screw(54,204,.83);
        });
    }
    rect(0,0,1536,1024,'#494949');
    // Injection-moulded frame, with an inset circuit board and contact traces.
    const board = 'M163 373 L214 208 375 135 H1158 L1315 210 1390 369 1303 537 1081 613 1002 678 H530 L448 612 231 535Z';
    line(board,'#202020',76); line(board,'#a3a3a3',53); line(board,'#474747',35);
    ctx.fillStyle = '#676767'; ctx.fill(new Path2D(board));
    line(board,'#c3c3c3',8);
    ctx.save(); ctx.clip(new Path2D(board));
    for (const side of [0,1]) {
      place(ctx,side*1536,0,0,side?-1:1,1,() => {
        for (let n=0;n<5;n++) {
          for (let i=0;i<7;i++) {
            const y=160+n*114+i*10;
            const x=336+31*n+i*10;
            line('M131 '+y+' H'+x+' l75 75 h197 l58 -58 H759','#a6a6a6',3);
            ring(x+75,y+75,4.5,'#c3c3c3');
          }
          for (let i=0;i<6;i++) {
            const x=250+113*n, y=194+39*n+i*23;
            rect(x,y,31,13,'#d4d4d4',3); rect(x+6,y-1,19,15,'#292929',2);
          }
        }
        chip(514,218,.78); chip(356,479,.57); chip(694,561,.61);
        for(let i=0;i<3;i++) {
          const x=383+i*40;
          ring(x,180,19,'#202020'); ring(x,177,14,steel(x-14,28));
        }
      });
    }
    chip(768,293,1.5);
    ctx.restore();
    for (const mirror of [false,true]) {
      grip(mirror);
      place(ctx,mirror*1536,0,0,mirror?-1:1,1,() => {
        const dx = xbox ? 395 : ps5 ? 310 : family==='ps4' ? 303 : 352;
        const dy = xbox ? 317 : family==='generic' ? 352 : 322;
        const x = mirror && xbox ? 396 : dx;
        // Contact sheet and the raised guides surrounding the button wells.
        ring(x,dy,161,'#222'); ring(x,dy,152,'#999'); ring(x,dy,142,'#4a4a4a');
        if (!xbox || mirror) {
          for (const [ox,oy] of [[-101,0],[0,101],[101,0],[0,-101]]) {
            ring(x+ox,dy+oy,68,'#bcbcbc'); ring(x+ox,dy+oy,61,'#272727');
          }
          screw(x,dy,.61);
        } else {
          rect(x-115,dy-121,230,242,'#ababab',19); ring(x,dy,126,'#252525');
        }
        screw(xbox ? 340 : 242,xbox ? 154 : 148,.85);
        screw(xbox ? 581 : 467,xbox ? 405 : 351,.75);
        line('M128 529 L216 244 264 155 Q293 118 379 115 H591','#222',29);
        line('M128 529 L216 244 264 155 Q293 118 379 115 H591','#bbb',9);
      });
    }
    // Soften distant details behind the plastic while retaining the moulding.
    ctx.filter = 'blur(3px)';
    ctx.drawImage(ctx.canvas,0,0);
    ctx.filter = 'none';
  }

  function layer(ctx, family, draw) {
    ctx.save();
    ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
    draw(ctx, family);
    ctx.restore();
    return ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
  }
  // Reuse the same print at a scale that keeps its blossoms legible in the
  // circular selector. This canvas is prepared once, on first opening.
  function swatch(canvas, base) {
    if (canvas.width) return;
    canvas.width = canvas.height = 152;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = base;
    ctx.fillRect(0,0,152,152);
    ctx.scale(.54,.54);
    ctx.translate(-66,-472);
    blossom(ctx,'ps4');
  }
  return { swatch, blossom: (ctx,family) => layer(ctx,family,blossom),
    internals: (ctx,family) => layer(ctx,family,internals) };
})();
