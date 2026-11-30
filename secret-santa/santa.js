(function () {
  const $ = (id) => document.getElementById(id);
  const ERRORS = {
    "bad-link": "This link isn’t on the list. Check that you copied all of it, or ask the organizer for a new one.",
    closed: "Drawing isn’t open yet. Come back to this link when the organizer says it’s time.",
    stuck: "There’s no valid name left for you to draw. Let the organizer know.",
    unavailable: "Santa’s workshop isn’t answering. Try again in a minute, or let the organizer know.",
    network: "Couldn’t reach the North Pole. Check your connection and try again."
  };
  let state = null;
  let key = "";
  let canPick = false;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, calm() ? 0 : ms));

  // Throws a burst of confetti out of the centre of `from`, inside the stage.
  function confetti(from, count = 44, colors = ["#ff4d4d", "#ffd23f", "#35d07f", "#4da8ff", "#ff7ac6", "#ffffff"]) {
    if (calm()) return;
    const host = from.closest("#stage") || document.body;
    const box = from.getBoundingClientRect();
    const origin = host.getBoundingClientRect();
    const x = box.left + box.width / 2 - origin.left;
    const y = box.top + box.height / 3 - origin.top;
    for (let i = 0; i < count; i++) {
      const bit = document.createElement("span");
      const angle = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.3;
      const power = 90 + Math.random() * 160;
      bit.className = "confetti";
      bit.style.cssText = `left:${x}px;top:${y}px;--c:${colors[i % colors.length]};` +
        `--x:${Math.cos(angle) * power}px;--y:${Math.sin(angle) * power + 120}px;` +
        `--r:${Math.random() * 720 - 360}deg;--w:${5 + Math.random() * 6}px;--h:${8 + Math.random() * 8}px;` +
        `--t:${.8 + Math.random() * .6}s`;
      host.append(bit);
      setTimeout(() => bit.remove(), 1600);
    }
  }

  // The lights chase along each strand once when the page opens.
  document.querySelectorAll(".strand").forEach((strand) => {
    strand.querySelectorAll("i").forEach((bulb, i) => bulb.style.setProperty("--i", i));
  });
  document.querySelector(".lights").classList.add("intro");
  setTimeout(() => document.querySelector(".lights").classList.remove("intro"), 1400);

  async function call(action, extra) {
    let data;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 40000);
    try {
      // A plain-text body keeps this a "simple" request, which Apps Script needs.
      const response = await fetch(window.SANTA_API, {
        method: "POST",
        body: JSON.stringify({ action, key, ...extra }),
        signal: controller.signal
      });
      data = await response.json();
    } catch {
      throw new Error("network");
    } finally {
      clearTimeout(timer);
    }
    if (!data.ok) throw new Error(data.error);
    return data;
  }

  const say = (text) => { $("message").textContent = text; };

  function button(label, onClick) {
    $("action").hidden = !label;
    $("action").disabled = false;
    $("action").textContent = label || "";
    $("action").onclick = onClick || null;
  }

  function fail(err, retry) {
    say(ERRORS[err.message] || ERRORS.unavailable);
    const canRetry = !["bad-link", "stuck"].includes(err.message);
    button(canRetry ? "Try again" : "", retry);
  }

  // Shows an idea as plain text, or as a link when it's a web address.
  function ideaItem(idea) {
    const li = document.createElement("li");
    let url = null;
    try { url = new URL(idea); } catch { /* not a link */ }
    if (url && /^https?:$/.test(url.protocol)) {
      const a = document.createElement("a");
      a.href = url.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = url.hostname.replace(/^www\./, "") + (url.pathname.length > 1 ? "/…" : "");
      li.append(a);
    } else {
      li.textContent = idea;
    }
    return li;
  }

  function render() {
    document.title = state.event || "Secret Santa";
    $("event").textContent = state.event || "Secret Santa";
    $("details").textContent = [state.date, state.budget && `${state.budget} budget`].filter(Boolean).join(", ");
    $("details").hidden = !$("details").textContent;
    $("count").textContent = `${state.drawn} of ${state.total} friends have drawn`;

    const n = state.myIdeas.length;
    $("wish").hidden = false;
    $("wish-summary").textContent = n
      ? `You’ve added ${n} idea${n > 1 ? "s" : ""}. Only the person who draws you can see them.`
      : "Only the person who draws you will see it.";
    $("wish-edit").textContent = n ? "Edit ideas" : "Add ideas";
  }

  function showMain(visible) {
    for (const id of ["stage", "action", "details", "wish"]) $(id).hidden = !visible;
    $("editor").hidden = visible;
  }

  function resetPresents(arrive) {
    const presents = $("presents");
    presents.className = "presents";
    presents.querySelectorAll(".present").forEach((p) => { p.className = p.className.replace(/ (chosen|open)/g, ""); });
    presents.hidden = false;
    if (arrive && !calm()) {
      presents.classList.add("arrive");
      setTimeout(() => presents.classList.remove("arrive"), 800);
    }
  }

  function folded(arrive) {
    showMain(true);
    render();
    resetPresents(arrive === true);
    $("tag").hidden = true;
    $("tag").className = "tag";
    canPick = state.hasDrawn || state.open;
    $("presents").classList.toggle("can-pick", canPick);
    if (state.hasDrawn) {
      say(`${state.name}, you’ve already picked. Peek when nobody’s looking.`);
      button("Open my gift tag", reveal);
    } else if (state.open) {
      say(`${state.name}, your mystery friend awaits. Tap a present. You only get one pick.`);
      button("Pick a present", reveal);
    } else {
      say(`Hi ${state.name}! Drawing isn’t open yet, but you can add your wishlist now.`);
      button("Check again", load);
    }
  }

  async function wrapUp() {
    $("action").disabled = true;
    $("tag").classList.add("sink");
    await wait(350);
    folded(true);
  }

  $("presents").onclick = (event) => {
    const present = event.target.closest(".present");
    if (present && canPick && !$("action").disabled) reveal(present);
  };

  async function reveal(picked) {
    const presents = $("presents");
    const chosen = picked instanceof Element ? picked : presents.querySelector(".gold");
    canPick = false;
    presents.classList.remove("can-pick");
    presents.classList.add("picking");
    chosen.classList.add("chosen");
    $("action").disabled = true;
    $("stage").classList.add("busy");
    try {
      const [data] = await Promise.all([call("draw"), wait(800)]);
      state = data;
      render();
      $("recipient").textContent = state.recipient;
      const ideas = $("their-ideas");
      ideas.replaceChildren();
      const h = document.createElement("h2");
      if (state.recipientIdeas.length) {
        h.textContent = `${state.recipient}’s wishlist`;
        const ul = document.createElement("ul");
        ul.append(...state.recipientIdeas.map(ideaItem));
        ideas.append(h, ul);
      } else {
        h.textContent = `${state.recipient} hasn’t added any ideas yet. Check back later.`;
        ideas.append(h);
      }
      $("stage").classList.remove("busy");
      chosen.classList.add("open");
      confetti(chosen);
      await wait(280);
      $("tag").hidden = false;
      if (!calm()) $("tag").classList.add("rise");
      say("Act natural. You can come back to this link any time.");
      await wait(450);
      presents.hidden = true;
      button("Wrap it back up", wrapUp);
    } catch (err) {
      $("stage").classList.remove("busy");
      resetPresents(false);
      fail(err, () => reveal(chosen));
    }
  }

  function openEditor() {
    showMain(false);
    const inputs = $("editor").elements.idea;
    inputs.forEach((input, i) => { input.value = state.myIdeas[i] || ""; });
    say("");
    inputs[0].focus();
  }

  $("wish-edit").onclick = openEditor;
  $("editor-cancel").onclick = folded;
  $("editor").onsubmit = async (event) => {
    event.preventDefault();
    const save = $("editor").querySelector("button[type=submit]");
    save.disabled = true;
    try {
      const ideas = [...$("editor").elements.idea].map((input) => input.value);
      state = await call("wishlist", { ideas });
      folded();
      say("Sent to the North Pole! Your Secret Santa will see it.");
      $("wish-edit").focus();
      confetti($("wish-edit"), 22, ["#ffd23f", "#ffffff", "#ffe27a"]);
    } catch (err) {
      say(ERRORS[err.message] || ERRORS.unavailable);
    } finally {
      save.disabled = false;
    }
  };

  async function load() {
    key = location.hash.slice(1);
    button("");
    for (const id of ["stage", "details", "wish", "editor"]) $(id).hidden = true;
    if (!key) return say("To pick a present, open the private link the organizer sent you.");
    if (!window.SANTA_API) return say("Santa’s still setting up. Check back soon.");
    say("Loading…");
    try {
      state = await call("status");
      folded();
    } catch (err) {
      fail(err, load);
    }
  }

  window.addEventListener("hashchange", () => location.reload());
  load();
})();
