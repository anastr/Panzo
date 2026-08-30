/* Small bits of page behaviour: scroll reveals and the mobile nav toggle. */
(function () {
    'use strict';

    /* reveal-on-scroll for cards and sections */
    var items = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window && items.length) {
        var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                entry.target.classList.add('in');
                io.unobserve(entry.target);
            });
        }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
        items.forEach(function (el, i) {
            el.style.transitionDelay = (Math.min(i % 4, 3) * 70) + 'ms';
            io.observe(el);
        });
    } else {
        items.forEach(function (el) { el.classList.add('in'); });
    }

    /* the kill counter in the HUD bar counts up once, for flavour */
    var counter = document.querySelector('[data-count]');
    if (counter) {
        var goal = parseInt(counter.getAttribute('data-count'), 10) || 0;
        var n = 0;
        var tick = setInterval(function () {
            n += Math.max(1, Math.round(goal / 28));
            if (n >= goal) { n = goal; clearInterval(tick); }
            counter.textContent = n + '/' + goal;
        }, 45);
    }


    /* FAQ: one answer open at a time, sliding open and shut.
       <details> normally hides its content the instant `open` is removed, which
       kills the closing animation — so the open attribute is managed here and the
       height transition is driven by the .is-open class. */
    var faq = document.querySelectorAll('.faq details');
    Array.prototype.forEach.call(faq, function (item) {
        var summary = item.querySelector('summary');
        var body = item.querySelector('.faq-body');
        if (!summary || !body) return;

        if (item.open) item.classList.add('is-open');

        function close(target) {
            if (!target.classList.contains('is-open')) return;
            target.classList.remove('is-open');
            var panel = target.querySelector('.faq-body');
            var done = function (e) {
                if (e && e.propertyName !== 'grid-template-rows') return;
                panel.removeEventListener('transitionend', done);
                if (!target.classList.contains('is-open')) target.open = false;
            };
            panel.addEventListener('transitionend', done);
            /* transitionend never fires when motion is reduced away */
            setTimeout(done, 420);
        }

        summary.addEventListener('click', function (event) {
            event.preventDefault();
            if (item.classList.contains('is-open')) {
                close(item);
                return;
            }
            Array.prototype.forEach.call(faq, function (other) {
                if (other !== item) close(other);
            });
            item.open = true;
            /* let the browser lay the panel out at 0fr before growing it */
            requestAnimationFrame(function () {
                requestAnimationFrame(function () { item.classList.add('is-open'); });
            });
        });
    });

    /* current year in the footer */
    var year = document.getElementById('year');
    if (year) year.textContent = new Date().getFullYear();
})();
