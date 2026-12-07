// Runs inside the page (classic script). Drives Torph itself, pauses every
// animation, seeks it to exact times and reads each segment's pose off the DOM.
// Positions are relative to the root's top-left at rest.
(() => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const running = () =>
    document.getAnimations().some((a) => a.playState === "running" || a.playState === "pending");

  async function settle() {
    for (let i = 0; i < 600 && running(); i++) await frame();
    await frame();
  }

  const moverOf = (el) => (el.hasAttribute("torph-slot") ? el.firstElementChild ?? el : el);
  const blurOf = (el) => {
    const m = /blur\(([-\d.]+)px\)/.exec(getComputedStyle(el).filter);
    return m ? parseFloat(m[1]) : 0;
  };

  // How much of the box a clip-path inset() cuts from its top and bottom, as fractions.
  const clipOf = (el, height) => {
    const m = /inset\(([^)]*)\)/.exec(getComputedStyle(el).clipPath);
    if (!m) return [0, 0];
    const parts = m[1].split(/\s+/).filter((x) => x && !x.startsWith("round"));
    const [top, right = top, bottom = top] = parts;
    const frac = (v) => (v.endsWith("%") ? parseFloat(v) / 100 : height ? parseFloat(v) / height : 0);
    // A negative inset (a number slot's mask, grown for ink) cuts nothing.
    return [Math.max(0, frac(top)), Math.max(0, frac(bottom))];
  };

  function boxes(root, origin, withExits) {
    const out = [];
    for (const el of root.children) {
      if (el.hasAttribute("torph-sr") || el.hasAttribute("torph-text")) continue;
      if (!withExits && el.hasAttribute("torph-exiting")) continue;
      const id = el.getAttribute("torph-id") ?? "";
      if (el.tagName === "BR") {
        out.push({ id, br: true, x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, opacity: 1, blur: 0 });
        continue;
      }
      if (!id) continue;
      const mover = moverOf(el);
      const r = mover.getBoundingClientRect();
      const opacity =
        parseFloat(getComputedStyle(el).opacity) *
        (mover === el ? 1 : parseFloat(getComputedStyle(mover).opacity));
      // A number slot's clip is its fixed mask, which the engine draws from its slot flag;
      // only a box's own clip (the slot preset's roll) is compared.
      const [clipTop, clipBottom] = el.hasAttribute("torph-slot") ? [0, 0] : clipOf(el, el.getBoundingClientRect().height);
      // Wholly outside its slot's clip (the box inset a pixel): out of sight. A paused harness
      // never lets torph remove a leaving box, so mask's exits would otherwise linger in view.
      const box = el.getBoundingClientRect();
      const masked = el.hasAttribute("torph-slot") && (r.bottom <= box.top + 1 || r.top >= box.bottom - 1);
      out.push({
        masked,
        id,
        text: el.textContent,
        clipTop,
        clipBottom,
        exiting: el.hasAttribute("torph-exiting"),
        x: r.left - origin.left,
        y: r.top - origin.top,
        w: r.width,
        h: r.height,
        cx: r.left + r.width / 2 - origin.left,
        cy: r.top + r.height / 2 - origin.top,
        opacity,
        blur: blurOf(el) + (mover === el ? 0 : blurOf(mover)),
      });
    }
    return out;
  }

  // Each box's code units, for words the matcher splits into letters.
  function units(root, origin) {
    const out = [];
    let index = 0;
    for (const el of root.children) {
      if (el.hasAttribute("torph-sr") || el.hasAttribute("torph-text") || el.hasAttribute("torph-exiting")) continue;
      if (el.tagName !== "BR" && !el.getAttribute("torph-id")) continue;
      const node = el.tagName === "BR" ? null : moverOf(el).firstChild;
      if (node && node.nodeType === Node.TEXT_NODE) {
        const range = document.createRange();
        for (let k = 0; k < node.length; k++) {
          range.setStart(node, k);
          range.setEnd(node, k + 1);
          const r = range.getBoundingClientRect();
          out.push([index, k, r.left - origin.left, r.top - origin.top, r.width, r.height]);
        }
      }
      index++;
    }
    return out;
  }

  window.__segment = (text, byWord) =>
    Array.from(new Intl.Segmenter("en", { granularity: byWord ? "word" : "grapheme" }).segment(text), (s) => s.segment);
  // torph's SHAPED scripts (utils/ligature.ts): neighbours in one join into a box.
  const SHAPED =
    /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Adlam}\p{Script=Mandaic}\p{Script=Hanifi_Rohingya}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Myanmar}\p{Script=Khmer}\p{Script=Tibetan}]/u;
  window.__shaped = (text) => Array.from(new Set(Array.from(text).filter((c) => SHAPED.test(c)))).join("");
  window.__currency = (text) => Array.from(new Set(Array.from(text).filter((c) => /\p{Sc}/u.test(c)))).join("");

  window.__capture = async ({ a, b, preset, times, font }) => {
    document.body.replaceChildren();
    const root = document.createElement("span");
    // Ligatures off: the engine is fed no joins here (they are covered on device).
    root.style.cssText = `font: ${font}; font-variant-ligatures: none; position: absolute; left: 20px; top: 40px; white-space: pre;`;
    document.body.append(root);
    const { TextMorph, blur, slot, wave, mask, trend } = window.__torph;
    const plugins = {
      classic: undefined,
      blur: [blur()],
      slot: [slot()],
      "slot-down": [slot({ direction: "down" })],
      wave: [wave()],
      mask: [mask()],
      "mask?cascade=line": [mask({ cascade: "line" })],
      "mask?letters=true": [mask({ letters: true })],
      "mask?from=auto": [mask({ from: "auto" })],
      // Colour isn't measured: trend must move exactly as classic does under its flash.
      trend: [trend()],
      // A list: the first look moves the text, trend adds its flash.
      "mask|trend": [mask(), trend()],
    }[preset];
    const morph = new TextMorph({ element: root, ...(plugins ? { plugins } : {}) });
    const end = (x) => x.effect?.getComputedTiming().endTime ?? 0;
    // The first value arrives and truly settles, as in an app: torph's rest is plain text, and the
    // change under test splits it again. The old boxes are torph's own measures of that split
    // (where its FLIP starts them), in its own segment order.
    morph.update("\u00B7");
    await settle();
    morph.update(a);
    await settle();
    for (let i = 0; i < 20; i++) await frame();
    const origin = root.getBoundingClientRect();
    const fontSize = parseFloat(getComputedStyle(root).fontSize);
    const rtl = getComputedStyle(root).direction === "rtl";
    // What torph matches on (previousSegments: before runs and ligatures join them), as the engine does.
    const segsA = (morph.previousSegments ?? []).map((x) => ({ id: x.id, text: x.string, kind: x.kind }));
    // Each segment's own glyphs in the plain text at rest: its line box, and its code units.
    const restText = root.querySelector("[torph-text]") ?? root;
    const nodes = [];
    const walker = document.createTreeWalker(restText, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    let ni = 0, no = 0;
    const take = (len) => {
      const out = [];
      for (let k = 0; k < len; k++) {
        while (ni < nodes.length && no >= nodes[ni].length) { ni++; no = 0; }
        if (ni >= nodes.length) break;
        out.push([nodes[ni], no]);
        no++;
      }
      return out;
    };
    const range = document.createRange();
    const rectOf = (node, k, len) => {
      range.setStart(node, k);
      range.setEnd(node, k + len);
      return range.getBoundingClientRect();
    };
    const restBoxes = [];
    const letterBoxes = [];
    segsA.forEach((seg, index) => {
      if (seg.text === "\n") { restBoxes.push(null); return; }
      const units = take(seg.text.length);
      let l = Infinity, t = Infinity, r = -Infinity, bt = -Infinity;
      units.forEach(([node, k], ci) => {
        const u = rectOf(node, k, 1);
        letterBoxes.push([index, ci, u.left - origin.left, u.top - origin.top, u.width, u.height]);
        l = Math.min(l, u.left); t = Math.min(t, u.top); r = Math.max(r, u.right); bt = Math.max(bt, u.bottom);
      });
      restBoxes.push({ x: l - origin.left, y: t - origin.top, w: r - l, h: bt - t });
    });
    // The change under test. Only the animations it starts are seeked.
    const arrival = document.getAnimations();
    morph.update(b);
    await tick();
    const old = new Set(arrival);
    const anims = document.getAnimations().filter((x) => !old.has(x));
    anims.forEach((x) => x.pause());
    // The old boxes where the change starts them (t = 0): each one's own glyph box (a slot's
    // mover), as the frames measure them; torph's measure, or the text at rest, otherwise.
    anims.forEach((x) => (x.currentTime = 0));
    const measured = morph.prevMeasures ?? {};
    const anySlot = root.querySelector("[torph-slot]");
    const slotPad = anySlot ? parseFloat(getComputedStyle(anySlot).paddingTop) || 0 : 0;
    const byId = new Map([...root.querySelectorAll("[torph-id]")].map((e) => [e.getAttribute("torph-id"), e]));
    const before = segsA.map((seg, i) => {
      if (seg.text === "\n") return { id: seg.id, br: true, x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, opacity: 1, blur: 0 };
      const rest = restBoxes[i];
      const el = byId.get(seg.id);
      if (el) {
        // The glyph box where the change starts it, as the frames measure it. Torph measures a
        // box by its top edge, a slot's by its padding, so a box that turned into a slot or out
        // of one starts that far off: add the old padding back, take the new one away.
        const r = moverOf(el).getBoundingClientRect();
        // Digits are slots in every look; mask makes every box one.
        const padOld = seg.kind || String(preset).startsWith("mask") ? slotPad : 0;
        const padNew = el.hasAttribute("torph-slot") ? slotPad : 0;
        const x = r.left - origin.left, y = r.top - origin.top + padOld - padNew;
        return { id: seg.id, text: seg.text, x, y, w: r.width, h: r.height, cx: x + r.width / 2, cy: y + r.height / 2, opacity: 1, blur: 0 };
      }
      const m = measured[seg.id];
      const x = m ? m.x : rest.x, w = m ? m.width : rest.w;
      return { id: seg.id, text: seg.text, x, y: rest.y, w, h: rest.h, cx: x + w / 2, cy: rest.y + rest.h / 2, opacity: 1, blur: 0 };
    });
    const frames = [];
    for (const t of times) {
      anims.forEach((x) => (x.currentTime = t));
      frames.push({ t, items: boxes(root, origin, true) });
    }
    // The slot's padding: the clip's reach past the line. Read from layout, not the screen
    // rect (an exiting group scales its slots by 0.8). The engine adds it to its own line.
    const slotEl = root.querySelector("[torph-slot]");
    const px = (v) => parseFloat(v) || 0;
    const slotStyle = slotEl ? getComputedStyle(slotEl) : null;
    const slotTop = slotStyle ? px(slotStyle.paddingTop) : 0;
    const slotBottom = slotStyle ? px(slotStyle.paddingBottom) : 0;
    // A set line-height, or 0 for "normal" (the engine then follows torph's own rule).
    const lineHeight = getComputedStyle(root).lineHeight === "normal" ? 0 : px(getComputedStyle(root).lineHeight);
    // The second value at rest: every new animation at its end (finishing would collapse
    // the boxes back into plain text).
    anims.forEach((x) => (x.currentTime = end(x)));
    const after = boxes(root, origin, false);
    document.getAnimations().forEach((x) => x.cancel());
    morph.destroy?.();
    return { before, letterBoxes, after, frames, fontSize, lineHeight, slotTop, slotBottom, rtl };
  };
})();
