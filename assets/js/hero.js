/* ===========================================================================
   Panzo — playable hero battlefield.

   A miniature of the real game rendered on a canvas with the game's own
   sprites: drive with WASD / arrows (or drag), aim with the pointer, click to
   fire, blow up barrels and knock out the cannon turrets. Left alone it plays
   itself (attract mode) so the header is never a still image.
   =========================================================================== */
(function () {
    'use strict';

    var canvas = document.getElementById('battlefield');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ------------------------------------------------------------ sprites */
    var SRC = {
        body: 'assets/img/game/body-player.png',
        gun: 'assets/img/game/gun-player.png',
        enemyBody: 'assets/img/game/cannon-body.png',
        enemyGun: 'assets/img/game/cannon-gun.png',
        panzerBody: 'assets/img/game/body-enemy3.png',
        panzerGun: 'assets/img/game/gun-enemy.png',
        barrel: 'assets/img/game/barrel.png',
        bullet: 'assets/img/game/bullet.png',
        medkit: 'assets/img/game/medkit.png'
    };
    var img = {}, pending = 0, ready = false;
    Object.keys(SRC).forEach(function (k) {
        pending++;
        var i = new Image();
        i.onload = i.onerror = function () { if (--pending === 0) ready = true; };
        i.src = SRC[k];
        img[k] = i;
    });

    /* --------------------------------------------------------------- world
       Units are the game's own: 30 px = 1 metre, a tank is 60x48 px. */
    var W = 0, H = 0, dpr = 1;
    var player, turrets, panzers, barrels, bullets, bursts, pickup;
    var kills = 0, total = 0;
    var pointer = { x: 0, y: 0, down: false, inside: false };
    var keys = {};
    var manual = 0;            /* frames left of "the visitor is driving" */

    function rand(a, b) { return a + Math.random() * (b - a); }

    function reset() {
        /* the hero copy sits on the left, so the fight is staged on the right half */
        player = { x: W * 0.62, y: H * 0.62, a: 0, ga: 0, hp: 1, cool: 0 };
        bullets = []; bursts = []; kills = 0;
        turrets = []; panzers = []; barrels = [];

        var slots = W < 700 ? 2 : 3;
        for (var i = 0; i < slots; i++) {
            turrets.push({
                x: W * (0.6 + i * 0.13) + rand(-30, 30),
                y: H * (0.28 + (i % 2) * 0.42) + rand(-30, 30),
                a: 180, hp: 1, cool: rand(0, 2)
            });
        }
        panzers.push({ x: W * 0.82, y: H * 0.55, a: 180, ga: 180, hp: 1, cool: 1.4 });

        for (var b = 0; b < (W < 700 ? 4 : 7); b++) {
            barrels.push({ x: rand(W * 0.42, W * 0.92), y: rand(H * 0.12, H * 0.88), hp: 1 });
        }
        pickup = { x: W * 0.52, y: H * 0.3, taken: false, t: 0 };
        total = turrets.length + panzers.length;
    }

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        var r = canvas.getBoundingClientRect();
        W = r.width; H = r.height;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
        reset();
    }

    /* --------------------------------------------------------------- input */
    canvas.addEventListener('pointermove', function (e) {
        var r = canvas.getBoundingClientRect();
        pointer.x = e.clientX - r.left;
        pointer.y = e.clientY - r.top;
        pointer.inside = true;
        manual = 240;
    });
    canvas.addEventListener('pointerleave', function () { pointer.inside = false; pointer.down = false; });
    canvas.addEventListener('pointerdown', function (e) {
        canvas.setPointerCapture(e.pointerId);
        var r = canvas.getBoundingClientRect();
        pointer.x = e.clientX - r.left;
        pointer.y = e.clientY - r.top;
        pointer.inside = true;
        pointer.down = true;
        manual = 240;
        e.preventDefault();
    });
    window.addEventListener('pointerup', function () { pointer.down = false; });
    window.addEventListener('keydown', function (e) {
        var k = e.key.toLowerCase();
        if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) === -1) return;
        keys[k] = true;
        manual = 240;
        if (document.activeElement === canvas || canvas.matches(':hover')) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });

    /* ------------------------------------------------------------ helpers */
    function shortest(a, b) { var d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; }
    function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

    function fire(from, angle, mine, speed) {
        bullets.push({
            x: from.x + Math.cos(angle * Math.PI / 180) * 42,
            y: from.y + Math.sin(angle * Math.PI / 180) * 42,
            a: angle, mine: mine, life: 1.5, v: speed || 640
        });
    }

    function boom(x, y, size, color) {
        bursts.push({ x: x, y: y, r: 4, max: size, t: 0, color: color || '#ffb23c' });
    }

    /* -------------------------------------------------------------- update */
    function update(dt) {
        manual = Math.max(0, manual - 1);
        var auto = manual === 0;

        /* --- aim ------------------------------------------------------- */
        var target;
        if (auto) {
            target = turrets.concat(panzers).filter(function (t) { return t.hp > 0; })[0] || { x: W, y: H / 2 };
        } else {
            target = pointer.inside ? pointer : { x: W, y: H / 2 };
        }
        var wanted = Math.atan2(target.y - player.y, target.x - player.x) * 180 / Math.PI;
        player.ga += shortest(player.ga, wanted) * Math.min(1, dt * 7);

        /* --- drive ----------------------------------------------------- */
        var mx = 0, my = 0;
        if (auto) {
            /* attract mode: patrol a slow figure-of-eight on the right-hand side */
            var t = performance.now() / 1000;
            var cx = W * 0.70 + Math.cos(t * 0.42) * W * 0.15;
            var cy = H * 0.55 + Math.sin(t * 0.84) * H * 0.24;
            var dx = cx - player.x, dy = cy - player.y, dl = Math.hypot(dx, dy) || 1;
            if (dl > 12) { mx = dx / dl; my = dy / dl; }
        } else {
            if (keys.a || keys.arrowleft) mx -= 1;
            if (keys.d || keys.arrowright) mx += 1;
            if (keys.w || keys.arrowup) my -= 1;
            if (keys.s || keys.arrowdown) my += 1;
            if (!mx && !my && pointer.down && pointer.inside) {
                var d = dist(player, pointer);
                if (d > 70) { mx = (pointer.x - player.x) / d; my = (pointer.y - player.y) / d; }
            }
        }
        var speed = 78;                       /* 2.6 m/s at 30 px per metre */
        player.x += mx * speed * dt;
        player.y += my * speed * dt;
        player.x = Math.max(46, Math.min(W - 46, player.x));
        player.y = Math.max(40, Math.min(H - 40, player.y));
        if (mx || my) player.a += shortest(player.a, Math.atan2(my, mx) * 180 / Math.PI) * Math.min(1, dt * 5);

        /* --- player gun ------------------------------------------------ */
        player.cool -= dt;
        var shooting = auto ? true : (pointer.down || keys[' ']);
        if (shooting && player.cool <= 0) {
            player.cool = 0.45;
            fire(player, player.ga, true);
        }
        player.hp = Math.min(1, player.hp + dt * 0.06);

        /* --- turrets --------------------------------------------------- */
        turrets.forEach(function (t) {
            if (t.hp <= 0) return;
            var want = Math.atan2(player.y - t.y, player.x - t.x) * 180 / Math.PI;
            var near = dist(t, player) < 340;
            t.a += shortest(t.a, near ? want : t.a + 40) * Math.min(1, dt * (near ? 2.2 : 0.6));
            t.cool -= dt;
            if (near && t.cool <= 0 && Math.abs(shortest(t.a, want)) < 12) { t.cool = 1.2; fire(t, t.a, false, 420); }
        });

        /* --- mobile panzer: chase, hold at range, fire ------------------ */
        panzers.forEach(function (p) {
            if (p.hp <= 0) return;
            var d = dist(p, player);
            var want = Math.atan2(player.y - p.y, player.x - p.x) * 180 / Math.PI;
            p.ga += shortest(p.ga, want) * Math.min(1, dt * 3);
            if (d < 360 && d > 150) {           /* close to hold distance */
                p.x += Math.cos(want * Math.PI / 180) * 42 * dt;
                p.y += Math.sin(want * Math.PI / 180) * 42 * dt;
                p.a += shortest(p.a, want) * Math.min(1, dt * 3);
            }
            p.cool -= dt;
            if (d < 360 && p.cool <= 0 && Math.abs(shortest(p.ga, want)) < 14) { p.cool = 0.9; fire(p, p.ga, false, 480); }
        });

        /* --- bullets --------------------------------------------------- */
        for (var i = bullets.length - 1; i >= 0; i--) {
            var b = bullets[i];
            b.x += Math.cos(b.a * Math.PI / 180) * b.v * dt;
            b.y += Math.sin(b.a * Math.PI / 180) * b.v * dt;
            b.life -= dt;
            var gone = b.life <= 0 || b.x < -40 || b.x > W + 40 || b.y < -40 || b.y > H + 40;

            if (!gone && b.mine) {
                barrels.forEach(function (br) {
                    if (br.hp > 0 && !gone && dist(b, br) < 22) { gone = true; explodeBarrel(br); }
                });
                turrets.concat(panzers).forEach(function (t) {
                    if (t.hp > 0 && !gone && dist(b, t) < 32) {
                        gone = true; t.hp -= 0.34; boom(b.x, b.y, 26, '#ffd24a');
                        if (t.hp <= 0) { kills++; boom(t.x, t.y, 90, '#ff6a3c'); }
                    }
                });
            } else if (!gone && dist(b, player) < 26) {
                gone = true; player.hp = Math.max(0.12, player.hp - 0.1); boom(b.x, b.y, 24, '#ff5a4a');
            }
            if (gone) bullets.splice(i, 1);
        }

        /* --- barrels: 3 m blast that chains, exactly like the real ones - */
        function explodeBarrel(br) {
            br.hp = 0;
            boom(br.x, br.y, 130, '#ff8a2b');
            barrels.forEach(function (o) { if (o.hp > 0 && dist(o, br) < 92) setTimeout(function () { if (o.hp > 0) explodeBarrel(o); }, 90); });
            turrets.concat(panzers).forEach(function (t) {
                if (t.hp > 0 && dist(t, br) < 100) { t.hp -= 0.6; if (t.hp <= 0) { kills++; boom(t.x, t.y, 90, '#ff6a3c'); } }
            });
            if (dist(player, br) < 100) player.hp = Math.max(0.12, player.hp - 0.25);
        }

        /* --- medkit ---------------------------------------------------- */
        pickup.t += dt;
        if (!pickup.taken && dist(player, pickup) < 34) {
            pickup.taken = true; player.hp = 1; boom(pickup.x, pickup.y, 60, '#ff4d8d');
            setTimeout(function () { pickup.taken = false; pickup.x = rand(W * 0.3, W * 0.9); pickup.y = rand(60, H - 60); }, 6000);
        }

        /* --- bursts ---------------------------------------------------- */
        for (var j = bursts.length - 1; j >= 0; j--) {
            var e = bursts[j];
            e.t += dt; e.r += (e.max - e.r) * Math.min(1, dt * 9);
            if (e.t > 0.5) bursts.splice(j, 1);
        }

        /* everything down? rebuild the skirmish after a beat */
        if (kills >= total) {
            kills = -99;
            setTimeout(reset, 1200);
        }
    }

    /* --------------------------------------------------------------- draw */
    function sprite(im, x, y, w, h, deg) {
        if (!im.width) return;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(deg * Math.PI / 180);
        ctx.drawImage(im, -w / 2, -h / 2, w, h);
        ctx.restore();
    }

    function bar(x, y, w, progress, mine) {
        ctx.fillStyle = 'rgba(51,51,51,.8)';
        ctx.fillRect(x - w / 2, y, w, 5);
        ctx.fillStyle = mine ? '#33cc33' : '#cc3333';
        ctx.fillRect(x - w / 2, y, w * Math.max(0, progress), 5);
    }

    function draw() {
        ctx.clearRect(0, 0, W, H);

        barrels.forEach(function (b) { if (b.hp > 0) sprite(img.barrel, b.x, b.y, 32, 32, 0); });

        if (!pickup.taken) {
            var pulse = 1 + Math.sin(pickup.t * 4) * 0.08;
            ctx.save();
            ctx.globalAlpha = 0.85;
            sprite(img.medkit, pickup.x, pickup.y, 44 * pulse, 44 * pulse, 0);
            ctx.restore();
        }

        turrets.forEach(function (t) {
            if (t.hp <= 0) return;
            sprite(img.enemyBody, t.x, t.y, 48, 48, 0);
            sprite(img.enemyGun, t.x, t.y, 80, 48, t.a);
            bar(t.x, t.y + 32, 48, t.hp, false);
        });

        panzers.forEach(function (p) {
            if (p.hp <= 0) return;
            sprite(img.panzerBody, p.x, p.y, 60, 48, p.a);
            sprite(img.panzerGun, p.x, p.y, 80, 48, p.ga);
            bar(p.x, p.y + 34, 48, p.hp, false);
        });

        sprite(img.body, player.x, player.y, 60, 48, player.a);
        sprite(img.gun, player.x, player.y, 80, 48, player.ga);
        bar(player.x, player.y + 34, 48, player.hp, true);

        bullets.forEach(function (b) { sprite(img.bullet, b.x, b.y, 14, 7, b.a); });

        bursts.forEach(function (e) {
            var k = 1 - e.t / 0.5;
            var g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r);
            g.addColorStop(0, 'rgba(255,248,214,' + (0.9 * k).toFixed(3) + ')');
            g.addColorStop(0.45, rgba(e.color, 0.62 * k));
            g.addColorStop(1, rgba(e.color, 0));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
            ctx.fill();
        });
    }

    function rgba(hex, alpha) {
        var n = parseInt(hex.slice(1), 16);
        return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + Math.max(0, alpha).toFixed(3) + ')';
    }

    /* --------------------------------------------------------------- loop */
    var last = performance.now(), running = true;
    function frame(now) {
        var dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        if (ready && running) { update(dt); draw(); }
        requestAnimationFrame(frame);
    }

    /* pause the simulation when the hero is off screen or the tab is hidden */
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) {
            running = entries[0].isIntersecting;
            last = performance.now();
        }, { threshold: 0.02 }).observe(canvas);
    }
    document.addEventListener('visibilitychange', function () { last = performance.now(); });

    window.addEventListener('resize', function () {
        clearTimeout(window.__panzoResize);
        window.__panzoResize = setTimeout(resize, 180);
    });

    resize();
    if (!reduced) requestAnimationFrame(frame);
    else { var wait = setInterval(function () { if (ready) { draw(); clearInterval(wait); } }, 120); }
})();
