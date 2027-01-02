/* The Hope Connection — Listen (read aloud) v2, Dec 12, 2026.
   One tap reads the main content of the page aloud using the device voice
   (browser speechSynthesis, or the app's native voice through HCListen).
   v2 adds: remembered speed, resume where you left off, previous/next part,
   a sleep timer, progress, and optional "keep playing" to the next teaching
   in the Library. No account, no tracking, nothing leaves the phone.
   Skips header/nav/footer/forms/buttons. Safe to include on every page:
   it hides itself on short/redirect/tool pages. */
(function () {
  "use strict";
  if (window.__hcListen) return;
  window.__hcListen = true;

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }
  ready(function () { try { init(); } catch (e) { /* never break the page */ } });

  function extractText() {
    var root = document.querySelector("article") || document.querySelector("main") ||
               document.querySelector(".wrap") || document.body;
    if (!root) return "";
    var clone = root.cloneNode(true);
    var kill = clone.querySelectorAll(
      "header,nav,footer,script,style,noscript,form,button,input,select,textarea," +
      "iframe,video,audio,svg,img,.site-header,.site-nav,.site-footer,#hc-listen,#hc-panel," +
      "[aria-hidden='true']");
    for (var i = 0; i < kill.length; i++) kill[i].remove();
    var blocks = clone.querySelectorAll("h1,h2,h3,h4,p,li,blockquote,td");
    for (var j = 0; j < blocks.length; j++) blocks[j].appendChild(document.createTextNode(". "));
    var text = (clone.innerText || clone.textContent || "")
      .replace(/[\u00a0]/g, " ").replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n")
      .replace(/(\.\s*){2,}/g, ". ").trim();
    var title = (document.querySelector("h1") || {}).innerText || document.title || "";
    title = title.replace(/\s+/g, " ").trim();
    if (title && text.indexOf(title) !== 0) text = title + ". " + text;
    return text;
  }

  function chunks(text) {
    var parts = text.match(/[^.!?\n]+[.!?]+["'”’)]*\s*|\n+|[^.!?\n]+$/g) || [text];
    var out = [], cur = "";
    parts.forEach(function (p) {
      p = p.trim(); if (!p) return;
      if ((cur + " " + p).length > 220 && cur) { out.push(cur); cur = p; }
      else cur = cur ? cur + " " + p : p;
      while (cur.length > 320) { out.push(cur.slice(0, 320)); cur = cur.slice(320); }
    });
    if (cur) out.push(cur);
    return out;
  }


  /* Your Next Step footer (Dec 13, 2026 audit): no page is a dead end.
     One door first: the free book, then Feeling,
     Gather & Grow, and help. Skips redirect stubs and pages that
     already carry both Feeling and Gather & Grow doors, and any page
     with a static #hc-next-step footer. */
  function injectNextStep() {
    try {
      if (document.getElementById("hc-next-step")) return;
      if (document.querySelector('meta[http-equiv="refresh" i]')) return;
      var hrefs = Array.prototype.map.call(document.querySelectorAll("a[href]"),
        function (a) { return a.getAttribute("href") || ""; }).join(" ");
      if (hrefs.indexOf("/feeling/") !== -1 && hrefs.indexOf("/gather-grow/") !== -1) return;
      var s = document.createElement("section");
      s.id = "hc-next-step";
      s.setAttribute("aria-label", "Your next step");
      s.style.cssText = "max-width:820px;margin:36px auto;background:#000;border:2px solid #d8b45a;" +
        "border-radius:14px;padding:24px;text-align:center;font-family:Georgia,serif;color:#f3ead3";
      s.innerHTML =
        '<h2 style="margin-top:0;color:#f0d47a">Your Next Step</h2>' +
        '<p><strong>&ldquo;Hope Met Me Where I Was&rdquo;</strong> &mdash; Lewis\'s book, free now: ' +
        'download the PDF or EPUB free, print at cost &mdash; ' +
        '<a href="/books/hope-met-me-where-i-was/" style="color:#f0d47a">get the free book</a>.</p>' +
        '<p style="font-weight:bold;color:#f0d47a">Christ Proclaimed. Jesus is Lord.</p>' +
        '<p><a href="/feeling/" style="color:#f0d47a">How are you feeling today?</a> &middot; ' +
        '<a href="/gather-grow/" style="color:#f0d47a">Gather &amp; Grow &mdash; your next step</a> &middot; ' +
        '<a href="/help/" style="color:#f0d47a">Need Help Now</a></p>' +
        '<p><a href="/library/" style="color:#f0d47a">Ministry Library</a> &middot; ' +
        '<a href="/books/" style="color:#f0d47a">Books Shelf</a> &middot; ' +
        '<a href="/sneak-peek/" style="color:#f0d47a">Sneak Peek &amp; release order</a></p>';
      var foot = document.querySelector("footer");
      if (foot && foot.parentNode) foot.parentNode.insertBefore(s, foot);
      else document.body.appendChild(s);
    } catch (e) {}
  }

  function init() {
    injectNextStep();
    var path = location.pathname || "";
    if (path.indexOf("/generator") === 0) return;
    try {
      var q = new URLSearchParams(location.search).get("q");
      var ls = document.getElementById("libsearch");
      if (q && ls) { ls.value = q; ls.dispatchEvent(new Event("input", { bubbles: true })); }
    } catch (e) {}
    var pageText = extractText();
    if (!pageText || pageText.length < 400) return;

    var store = {
      get: function (k, d) { try { var v = localStorage.getItem("hc-" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
      set: function (k, v) { try { localStorage.setItem("hc-" + k, JSON.stringify(v)); } catch (e) {} },
      del: function (k) { try { localStorage.removeItem("hc-" + k); } catch (e) {} }
    };

    var nativeBridge = (window.HCListen && typeof window.HCListen.speak === "function") ? window.HCListen : null;
    var nativeSeek = !!(nativeBridge && typeof nativeBridge.next === "function");
    var supported = !!nativeBridge || ("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);

    var speeds = [0.85, 1, 1.15, 1.3, 1.5];
    var savedRate = store.get("listenRate", 1);
    var speedIdx = speeds.indexOf(savedRate); if (speedIdx < 0) speedIdx = 1;

    var queue = chunks(pageText), idx = 0, playing = false, paused = false;
    var keepAlive = null, gen = 0, stoppedByUser = false;
    var posKey = "listenPos:" + path;
    var saved = store.get(posKey, null);
    var resumeIdx = (saved && saved.n === queue.length && saved.i > 0 && saved.i < queue.length - 1) ? saved.i : 0;

    var bar = document.createElement("div");
    bar.id = "hc-listen";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Listen to this page");
    bar.innerHTML =
      '<style>' +
      '#hc-listen{position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;' +
      'font-family:Georgia,"Times New Roman",serif;display:flex;gap:6px;align-items:center;flex-wrap:wrap;' +
      'justify-content:flex-end;background:#0a1120;border:1px solid #d8b45a;border-radius:28px;padding:6px;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.45);max-width:calc(100vw - 24px);box-sizing:border-box}' +
      '#hc-listen button{appearance:none;border:1px solid #d8b45a;background:#132033;color:#f3ead3;' +
      'border-radius:999px;min-height:48px;min-width:48px;padding:0 14px;font-size:16px;font-family:inherit;cursor:pointer}' +
      '#hc-listen button:active{background:#d8b45a;color:#0a1120}' +
      '#hc-listen .hc-main{background:#d8b45a;color:#0a1120;font-weight:bold}' +
      '#hc-listen .hc-prog{color:#d8b45a;font-size:13px;padding:0 2px;white-space:nowrap}' +
      '#hc-listen [hidden]{display:none!important}' +
      '@media (max-width:480px){#hc-listen button{padding:0 8px;font-size:15px;min-width:44px}#hc-listen .hc-prog{font-size:12px}}' +
      '</style>';
    function btn(label, cls, aria) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.className = cls;
      b.setAttribute("aria-label", aria); b.title = aria;
      return b;
    }
    var playBtn = btn(resumeIdx ? "▶ Resume listening" : "▶ Listen", "hc-main",
      resumeIdx ? "Resume listening where you left off" : "Listen to this page");
    var pauseBtn = btn("❚❚", "", "Pause or resume");
    var prevBtn = btn("⏮", "", "Back one part");
    var nextBtn = btn("⏭", "", "Skip to next part");
    var stopBtn = btn("■", "", "Stop listening");
    var speedBtn = btn(speeds[speedIdx] + "×", "", "Reading speed (remembered)");
    var prog = document.createElement("span"); prog.className = "hc-prog"; prog.hidden = true;
    pauseBtn.hidden = true; prevBtn.hidden = true; nextBtn.hidden = true; stopBtn.hidden = true;
    bar.appendChild(playBtn); bar.appendChild(pauseBtn); bar.appendChild(prevBtn);
    bar.appendChild(nextBtn); bar.appendChild(stopBtn); bar.appendChild(prog);
    bar.appendChild(speedBtn);
    document.body.appendChild(bar);

    function showPlaying() {
      playBtn.hidden = true;
      pauseBtn.hidden = false; stopBtn.hidden = false;
      var seekable = !nativeBridge || nativeSeek;
      prevBtn.hidden = !seekable; nextBtn.hidden = !seekable;
      prog.hidden = false; if (typeof homeBtn !== 'undefined' && homeBtn) homeBtn.hidden = true; updateProg();
    }
    function updateProg() {
      prog.textContent = queue.length ? (Math.min(idx + 1, queue.length) + "/" + queue.length) : "";
      prog.title = queue.length ? ("Part " + Math.min(idx + 1, queue.length) + " of " + queue.length) : "";
    }
    function savePos() {
      if (idx > 0 && idx < queue.length - 1) store.set(posKey, { i: idx, n: queue.length });
      else if (idx >= queue.length - 1) store.del(posKey);
      updateProg();
    }

    function pickVoice() {
      var vs = window.speechSynthesis.getVoices() || [];
      for (var i = 0; i < vs.length; i++)
        if (/^en[-_]US/i.test(vs[i].lang) && /natural|neural|google|samantha|zira|aria/i.test(vs[i].name)) return vs[i];
      for (var j = 0; j < vs.length; j++) if (/^en[-_]US/i.test(vs[j].lang)) return vs[j];
      for (var k = 0; k < vs.length; k++) if (/^en/i.test(vs[k].lang)) return vs[k];
      return null;
    }
    if (!nativeBridge && window.speechSynthesis && window.speechSynthesis.onvoiceschanged !== undefined)
      window.speechSynthesis.onvoiceschanged = function () {};

    function speakNext() {
      if (!playing || idx >= queue.length) { finish(true); return; }
      savePos();
      var u = new SpeechSynthesisUtterance(queue[idx]);
      u.rate = speeds[speedIdx]; u.pitch = 1;
      var v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US";
      var myGen = gen;
      u.onend = function () { if (myGen === gen && playing && !paused) { idx++; speakNext(); } };
      u.onerror = function (e) {
        if (e && (e.error === "interrupted" || e.error === "canceled")) return;
        if (myGen === gen && playing && !paused) { idx++; speakNext(); }
      };
      window.speechSynthesis.speak(u);
    }

    function start(fromIdx) {
      stoppedByUser = false;
      pageText = extractText(); queue = chunks(pageText);
      idx = Math.max(0, Math.min(fromIdx || 0, Math.max(0, queue.length - 1)));
      playing = true; paused = false; pauseBtn.textContent = "❚❚";
      showPlaying();
      if (nativeBridge) {
        window.__hcState = function (st) {
          if (st === "ended") finish(true);
          else if (st === "sleep") { resumeIdx = idx; savePos(); finish(false); }
          else if (st === "error") finish(false);
        };
        window.__hcProgress = function (i, n) { if (typeof i === "number") { idx = i; savePos(); } };
        try {
          if (typeof nativeBridge.speakFrom === "function")
            nativeBridge.speakFrom(pageText, speeds[speedIdx], idx);
          else nativeBridge.speak(pageText, speeds[speedIdx]);
        } catch (e) { finish(false); }
        return;
      }
      gen++; window.speechSynthesis.cancel();
      clearInterval(keepAlive);
      keepAlive = setInterval(function () {
        if (playing && !paused && window.speechSynthesis.speaking) {
          window.speechSynthesis.pause(); window.speechSynthesis.resume();
        }
      }, 10000);
      setTimeout(speakNext, 60);
    }

    function finish(natural) {
      var wasPlaying = playing;
      playing = false; paused = false; clearInterval(keepAlive);
      if (natural) { store.del(posKey); resumeIdx = 0; }
      playBtn.hidden = false;
      playBtn.textContent = resumeIdx && !natural ? "▶ Resume listening" : "▶ Listen";
      pauseBtn.hidden = true; prevBtn.hidden = true; nextBtn.hidden = true;
      stopBtn.hidden = true; prog.hidden = true; if (typeof homeBtn !== 'undefined' && homeBtn) homeBtn.hidden = false;
      if (natural && wasPlaying && !stoppedByUser && store.get("autoNext", false)) goNextTeaching();
    }
    function stopPlayback(clearResume) {
      stoppedByUser = true; playing = false; paused = false;
      clearInterval(keepAlive); gen++;
      try { if (nativeBridge) nativeBridge.stop(); else window.speechSynthesis.cancel(); } catch (e) {}
      if (clearResume) { store.del(posKey); resumeIdx = 0; }
      else if (idx > 0 && idx < queue.length - 1) { resumeIdx = idx; savePos(); }
      finish(false);
    }

    playBtn.addEventListener("click", function () {
      if (!supported) {
        playBtn.textContent = "Listen needs Chrome or Safari";
        setTimeout(function () { playBtn.textContent = "▶ Listen"; }, 3500);
        return;
      }
      start(resumeIdx);
    });
    pauseBtn.addEventListener("click", function () {
      if (!playing) return;
      if (paused) {
        paused = false;
        if (nativeBridge) { try { nativeBridge.resume(); } catch (e) {} }
        else window.speechSynthesis.resume();
        pauseBtn.textContent = "❚❚";
      } else {
        paused = true; savePos(); resumeIdx = idx;
        if (nativeBridge) { try { nativeBridge.pause(); } catch (e) {} }
        else window.speechSynthesis.pause();
        pauseBtn.textContent = "▶ Resume";
      }
    });
    stopBtn.addEventListener("click", function () { stopPlayback(true); });
    function seek(delta) {
      if (!playing) return;
      idx = Math.max(0, Math.min(idx + delta, queue.length - 1));
      savePos(); resumeIdx = idx; paused = false; pauseBtn.textContent = "❚❚";
      if (nativeBridge) {
        try { if (delta < 0) nativeBridge.prev(); else nativeBridge.next(); } catch (e) {}
      } else { gen++; window.speechSynthesis.cancel(); setTimeout(speakNext, 60); }
    }
    prevBtn.addEventListener("click", function () { seek(-1); });
    nextBtn.addEventListener("click", function () { seek(1); });
    speedBtn.addEventListener("click", function () {
      speedIdx = (speedIdx + 1) % speeds.length;
      speedBtn.textContent = speeds[speedIdx] + "×";
      store.set("listenRate", speeds[speedIdx]);
      if (playing && !paused) {
        if (nativeBridge) { try { nativeBridge.setRate(speeds[speedIdx]); } catch (e) {} }
        else { gen++; window.speechSynthesis.cancel(); setTimeout(speakNext, 60); }
      }
    });

    /* Sleep timer: stops the voice after the chosen time. Session only. */
    var sleepMins = [0, 10, 20, 30, 45, 60], sleepIdx = 0, sleepTimer = null, sleepEnds = 0, sleepTick = null;
    function setSleep(mins) {
      clearTimeout(sleepTimer); clearInterval(sleepTick); sleepEnds = 0;
      if (nativeBridge && typeof nativeBridge.setSleep === "function") {
        try { nativeBridge.setSleep(mins); } catch (e) {}
      }
      if (!mins) { renderSleep(); return; }
      sleepEnds = Date.now() + mins * 60000;
      sleepTimer = setTimeout(function () {
        sleepIdx = 0; sleepEnds = 0; renderSleep();
        if (playing) stopPlayback(false);
      }, mins * 60000);
      sleepTick = setInterval(renderSleep, 20000);
      renderSleep();
    }
    function renderSleep() {
      if (!sleepBtn) return;
      if (!sleepEnds) sleepBtn.textContent = "🌙 Sleep timer: Off";
      else {
        var left = Math.max(1, Math.round((sleepEnds - Date.now()) / 60000));
        sleepBtn.textContent = "🌙 Sleep in " + left + " min (tap to change)";
      }
    }

    /* Keep playing: next teaching = explicit Next link, else the next
       content page after this one in the Ministry Library list. */
    var HUBS = ["/", "/library/", "/books/", "/courses/", "/episodes/", "/feeling/",
      "/gather-grow/", "/links/", "/prayer-wall/", "/previous-teachings/",
      "/from-lewiss-heart/", "/start-here/", "/ask/", "/generator/", "/beliefs/"];
    function norm(p) {
      try { p = decodeURIComponent(p); } catch (e) {}
      return p.replace(/index\.html$/, "").replace(/\/$/, "") || "/";
    }
    function goNextTeaching() {
      var next = null;
      var rel = document.querySelector('a[rel~="next"]');
      if (rel && rel.href) next = rel.href;
      if (!next) {
        var anchors = document.querySelectorAll("a[href]");
        for (var i = 0; i < anchors.length; i++) {
          var t = (anchors[i].textContent || "").trim();
          if (/^(next|continue)\b/i.test(t) && anchors[i].hostname === location.hostname &&
              norm(anchors[i].pathname) !== norm(path)) { next = anchors[i].href; break; }
        }
      }
      if (next) { location.href = next.split("#")[0] + (next.indexOf("?") < 0 ? "?" : "&") + "hc-play=1"; return; }
      fetch("/library/", { credentials: "same-origin" }).then(function (r) { return r.text(); })
        .then(function (html) {
          var doc = new DOMParser().parseFromString(html, "text/html");
          var seen = {}, list = [];
          var links = doc.querySelectorAll("a[href]");
          for (var i = 0; i < links.length; i++) {
            var a = links[i];
            if (a.hostname !== location.hostname) continue;
            var p = a.pathname;
            if (HUBS.indexOf(p) >= 0 || seen[norm(p)]) continue;
            seen[norm(p)] = true; list.push(p);
          }
          var at = -1;
          for (var j = 0; j < list.length; j++) if (norm(list[j]) === norm(path)) { at = j; break; }
          if (at >= 0 && at + 1 < list.length)
            location.href = list[at + 1] + "?hc-play=1";
          else {
            playBtn.textContent = "▶ Listen (last in Library list)";
            setTimeout(function () { playBtn.textContent = "▶ Listen"; }, 4000);
          }
        }).catch(function () { /* stay put; never strand the reader */ });
    }

    /* Reading help panel: text size, contrast, bookmarks, search,
       sleep timer, keep-playing, start over, honest background note. */
    var mainEl = document.querySelector("article") || document.querySelector("main") ||
                 document.querySelector(".wrap") || document.body;
    function applyText(scale) {
      store.set("textScale", scale);
      if (mainEl) mainEl.style.fontSize = scale === 1 ? "" : Math.round(scale * 100) + "%";
    }
    function applyContrast(on) {
      store.set("contrast", on);
      var id = "hc-contrast-style", el = document.getElementById(id);
      if (on && !el) {
        el = document.createElement("style"); el.id = id;
        el.textContent = "body,article,main,.wrap{background:#000!important;color:#fff!important}" +
          "p,li,td,blockquote,h1,h2,h3,h4,span,div{color:#fff!important}" +
          "a{color:#ffd94d!important;text-decoration:underline!important}";
        document.head.appendChild(el);
      } else if (!on && el) el.remove();
    }
    applyText(store.get("textScale", 1));
    applyContrast(store.get("contrast", false));

    var aaBtn = btn("Aa", "", "Text size, sleep timer, bookmarks and search");
    var homeBtn = btn("⌂", "", "Back to home");
    homeBtn.addEventListener("click", function () { location.href = "/"; });
    bar.appendChild(aaBtn); bar.appendChild(homeBtn);

    var panel = document.createElement("div");
    panel.id = "hc-panel"; panel.hidden = true;
    panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Reading and listening help");
    panel.innerHTML =
      '<style>#hc-panel{position:fixed;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:9999;' +
      'background:#0a1120;border:1px solid #d8b45a;border-radius:16px;padding:14px;width:min(330px,calc(100vw - 24px));' +
      'max-height:calc(100vh - 110px);overflow:auto;box-sizing:border-box;' +
      'font-family:Georgia,serif;color:#f3ead3;box-shadow:0 6px 24px rgba(0,0,0,.5)}' +
      '#hc-panel button{appearance:none;border:1px solid #d8b45a;background:#132033;color:#f3ead3;border-radius:999px;' +
      'min-height:48px;padding:0 14px;font-size:16px;font-family:inherit;margin:4px 2px;cursor:pointer}' +
      '#hc-panel input{width:100%;box-sizing:border-box;min-height:48px;font-size:16px;border-radius:10px;' +
      'border:1px solid #d8b45a;padding:0 12px;margin:6px 0;background:#fff;color:#0a1120}' +
      '#hc-panel a{color:#ffd94d;display:block;padding:8px 2px;font-size:16px}' +
      '#hc-panel .hc-row{display:flex;flex-wrap:wrap;align-items:center;gap:2px}' +
      '#hc-panel h2{font-size:17px;margin:10px 0 2px;color:#d8b45a}' +
      '#hc-panel p{font-size:14px;line-height:1.45;color:#cfc3a3;margin:6px 0}</style>' +
      '<h2>Listening</h2><div class="hc-row">' +
      '<button type="button" data-hc="sleep">🌙 Sleep timer: Off</button></div>' +
      '<div class="hc-row"><button type="button" data-hc="autonext"></button></div>' +
      '<div class="hc-row"><button type="button" data-hc="restart">↺ Start this page over</button></div>' +
      '<p>Speed is remembered. Your place is remembered — leave and come back, ' +
      'and Listen becomes Resume. ⏮ and ⏭ move one part at a time.</p>' +
      '<p>Honest word on background: in a browser, keep this tab open — switching ' +
      'apps or locking the phone may stop the voice. In The Hope Connection app ' +
      'it usually keeps reading with the screen off; if Android closes the app, ' +
      'your place is still saved for Resume.</p>' +
      '<h2>Reading help</h2><div class="hc-row">' +
      '<button type="button" data-hc="smaller">A− Smaller</button>' +
      '<button type="button" data-hc="bigger">A+ Bigger</button>' +
      '<button type="button" data-hc="contrast">Contrast</button></div>' +
      '<div class="hc-row"><button type="button" data-hc="bookmark">🔖 Bookmark this page</button></div>' +
      '<div data-hc="saved"></div>' +
      '<h2>Search the Library</h2>' +
      '<input type="search" data-hc="q" placeholder="Try: worry, prodigal, Psalm 13" aria-label="Search the Ministry Library">' +
      '<div class="hc-row"><button type="button" data-hc="search">Search</button>' +
      '<button type="button" data-hc="close">Close</button></div>';
    document.body.appendChild(panel);
    var sleepBtn = panel.querySelector('[data-hc="sleep"]');
    var autoBtn = panel.querySelector('[data-hc="autonext"]');
    function renderAuto() {
      autoBtn.textContent = store.get("autoNext", false)
        ? "▶▶ Keep playing next teaching: On" : "▶▶ Keep playing next teaching: Off";
    }
    renderAuto(); renderSleep();

    function renderSaved() {
      var box = panel.querySelector('[data-hc="saved"]');
      var marks = store.get("bookmarks", []);
      box.innerHTML = marks.length ? "<h2>Saved pages</h2>" : "";
      marks.slice(0, 8).forEach(function (m) {
        var a = document.createElement("a"); a.href = m.url; a.textContent = "🔖 " + m.title;
        box.appendChild(a);
      });
    }
    renderSaved();
    aaBtn.addEventListener("click", function () {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { renderSaved(); renderAuto(); renderSleep(); }
    });
    panel.addEventListener("click", function (e) {
      var act = e.target && e.target.getAttribute && e.target.getAttribute("data-hc");
      if (!act) return;
      if (act === "sleep") { sleepIdx = (sleepIdx + 1) % sleepMins.length; setSleep(sleepMins[sleepIdx]); }
      else if (act === "autonext") { store.set("autoNext", !store.get("autoNext", false)); renderAuto(); }
      else if (act === "restart") {
        store.del(posKey); resumeIdx = 0;
        if (playing) start(0); else playBtn.textContent = "▶ Listen";
        panel.hidden = true;
      }
      else if (act === "bigger") applyText(Math.min(1.6, Math.round((store.get("textScale", 1) + 0.15) * 100) / 100));
      else if (act === "smaller") applyText(Math.max(0.85, Math.round((store.get("textScale", 1) - 0.15) * 100) / 100));
      else if (act === "contrast") applyContrast(!store.get("contrast", false));
      else if (act === "bookmark") {
        var marks = store.get("bookmarks", []).filter(function (m) { return m.url !== location.pathname; });
        marks.unshift({ url: location.pathname, title: (document.title || "Saved page").replace(/\s*\|.*$/, "") });
        store.set("bookmarks", marks.slice(0, 30)); renderSaved();
        e.target.textContent = "🔖 Saved ✓";
      }
      else if (act === "search") {
        var q = panel.querySelector('[data-hc="q"]').value.trim();
        if (q) location.href = "/library/?q=" + encodeURIComponent(q);
      }
      else if (act === "close") panel.hidden = true;
    });
    panel.querySelector('[data-hc="q"]').addEventListener("keydown", function (e) {
      if (e.key === "Enter") panel.querySelector('[data-hc="search"]').click();
    });

    /* Scroll resume chip (unchanged from v1). */
    var scrollKey = "pos:" + location.pathname, savedPos = store.get(scrollKey, 0), saveTimer = null;
    window.addEventListener("scroll", function () {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        if (window.scrollY > 600) store.set(scrollKey, Math.round(window.scrollY));
      }, 400);
    }, { passive: true });
    if (savedPos > 600 && document.documentElement.scrollHeight > savedPos + 400) {
      var chip = btn("↩ Where you left off", "hc-main", "Go back to where you left off");
      chip.style.cssText = "position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;" +
        "background:#d8b45a;color:#0a1120;border:1px solid #d8b45a;border-radius:999px;min-height:48px;" +
        "padding:0 16px;font-size:16px;font-family:Georgia,serif;font-weight:bold;cursor:pointer";
      chip.addEventListener("click", function () { window.scrollTo({ top: savedPos, behavior: "smooth" }); chip.remove(); });
      document.body.appendChild(chip);
      setTimeout(function () { if (chip.parentNode) chip.remove(); }, 20000);
    }

    window.addEventListener("pagehide", function () {
      if (playing && idx > 0) { resumeIdx = idx; savePos(); }
      try { if (nativeBridge) nativeBridge.stop(); else window.speechSynthesis.cancel(); } catch (e) {}
    });

    /* Arrived from "keep playing": start on our own where the platform
       allows it (the app always does; some browsers need one tap). */
    try {
      if (new URLSearchParams(location.search).get("hc-play") === "1" && store.get("autoNext", false)) {
        setTimeout(function () {
          start(0);
          if (!nativeBridge) setTimeout(function () {
            if (playing && !window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
              stopPlayback(false); resumeIdx = 0;
              playBtn.textContent = "▶ Tap to keep listening";
            }
          }, 1800);
        }, 700);
      }
    } catch (e) {}
  }
})();

/* The Hope Connection — attribution footer, Dec 13, 2026.
   Every page that quotes the ESV carries the required link to www.esv.org,
   plus Sources & Legal, copyright, AI-image disclosure, and crisis help.
   Runs independently of Listen so short/tool pages are covered too. */
(function () {
  "use strict";
  function addLegalFooter() {
    try {
      if (document.getElementById("hc-legal-footer")) return;
      if (location.pathname.indexOf("/sources") === 0) return;
      var text = (document.body && (document.body.innerText || document.body.textContent)) || "";
      var quotesESV = /\bESV\b/.test(text);
      var hasEsvLink = !!document.querySelector('a[href*="esv.org"]');
      var foot = document.createElement("footer");
      foot.id = "hc-legal-footer";
      foot.setAttribute("aria-label", "Sources and legal");
      foot.style.cssText = "text-align:center;padding:20px 18px 34px;font-family:Georgia,serif;" +
        "font-size:15px;line-height:1.6;color:#b9ad8e;border-top:1px solid rgba(216,180,90,.35);margin-top:28px";
      var html = "";
      if (quotesESV && !hasEsvLink) {
        html += 'Scripture quotations marked &ldquo;ESV&rdquo; are from the ESV&reg; Bible, &copy; 2001 by Crossway. ' +
          'Used by permission. <a href="https://www.esv.org/" style="color:#d8b45a">www.esv.org</a><br>';
      }
      html += '&copy; Lewis Fuller / The Hope Connection &middot; ' +
        '<a href="/sources/" style="color:#d8b45a;font-weight:bold">Sources, Citations &amp; Legal</a> &middot; ' +
        'Scenic images are AI-generated illustrations &middot; ' +
        'Need help now? Call or text <a href="tel:988" style="color:#d8b45a;font-weight:bold">988</a>';
      foot.innerHTML = html;
      document.body.appendChild(foot);
    } catch (e) { /* never break the page */ }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addLegalFooter);
  else addLegalFooter();
})();

/* Jan 1, 2027 banner + styling repair (one file, every page):
   173 teaching hero photos point at image files that were never
   uploaded, and ~15 recent pages miss the stylesheet link.
   Broken hero images fall back to the navy wax-seal logo over
   the designed hero background; pages without style.css get it. */
(function () {
  "use strict";
  function fix() {
    try {
      var hasCss = false;
      var links = document.querySelectorAll('link[rel="stylesheet"]');
      for (var i = 0; i < links.length; i++)
        if ((links[i].getAttribute("href") || "").indexOf("style.css") >= 0) hasCss = true;
      if (!hasCss) {
        var l = document.createElement("link");
        l.rel = "stylesheet"; l.href = "/assets/style.css";
        document.head.appendChild(l);
      }
      var imgs = document.querySelectorAll(".hero img, article img");
      for (var j = 0; j < imgs.length; j++) {
        (function (img) {
          function fallback() {
            if (img.getAttribute("data-hc-fallback")) return;
            img.setAttribute("data-hc-fallback", "1");
            img.src = "/assets/img/logo-b.svg";
            img.style.objectFit = "contain";
            img.style.background = "linear-gradient(180deg,#10233f,#0a1830)";
            img.style.padding = "24px";
            img.style.boxSizing = "border-box";
          }
          img.addEventListener("error", fallback);
          if (img.complete && img.naturalWidth === 0) fallback();
        })(imgs[j]);
      }
    } catch (e) { /* never break the page */ }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", fix);
  else fix();
})();
