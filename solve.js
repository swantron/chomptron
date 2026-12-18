// The kitchen scheduler. The model writes the steps (what, how long, what uses which gear, what
// comes first); this decides when each one starts, so a plan fits the kitchen by construction:
// one oven at one temperature with time to heat between, the burners there are, one-at-a-time
// gear, one cook's hands, and food that doesn't sit getting cold. checkTiming in plan.js is its
// test: a solved plan passes it whenever the steps can fit at all.
//
// How: work backward from serving time, placing each step as late as its successors and the
// kitchen allow (late is fresh), in an order set by a priority list. Many priority lists are
// tried, the first from the longest chains, the rest random variations around the best found,
// and the cheapest schedule wins: shortest from first step to serving, plus a heavy charge for
// every minute food waits past what it can hold. A fixed seed and count make it deterministic.
// Shared by the server and the phone (cook mode re-plans with it, with no signal).
(function () {
  const Plan =
    typeof module === "object" && module.exports
      ? require("./plan.js")
      : globalThis.ChompPlan;

  const FIRST_HEAT = 15; // a cold oven to temperature
  const RAISE_HEAT = 10; // up 50 F or more, as checkTiming asks
  const BROIL_HEAT = 5; // the broiler is its own element and is hot in minutes
  const STAGE_WAIT = 20; // the waits checkTiming allows before it wants a hold
  const SERVE_WAIT = 30;
  const WAIT_COST = 4; // a minute of food going cold costs four minutes of span
  const FRESH_COST = 0.25; // and between equal schedules, the one with food fresher wins
  const ANCHOR_COST = 0.5; // mid-cook, a step moved a minute from where the cook expects it
  const OVEN_LOAD = 3; // dishes one oven holds
  const ITERATIONS = 300;

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const heats = (step) =>
    !["hands", "none", "sous-vide"].includes(step.uses) &&
    !Plan.isPreheat(step);

  // The problem, from a chart: tasks, what must come first, and the kitchen.
  function model(chart, kitchenInput, options = {}) {
    const kitchen = Plan.normalizeKitchen(kitchenInput) || Plan.DEFAULT_KITCHEN;
    const has = (id) => kitchen.items.includes(id);
    const ovens = has("oven") ? (has("second-oven") ? 2 : 1) : 0;
    const normal = Plan.normalizeChart(chart, { keepBrokenAfter: true });
    const fixed = options.fixed || {};
    // The oven heats are the solver's to place: the model's own are dropped and made again.
    const dropped = new Set(
      normal.steps
        .filter((s) => s.uses === "oven" && Plan.isPreheat(s) && !fixed[s.id])
        .map((s) => s.id),
    );
    const steps = normal.steps.filter(
      (s) => !dropped.has(s.id) && !fixed[s.id],
    );
    const index = new Map(steps.map((s, i) => [s.id, i]));
    const end = (s) => s.startMinute + s.durationMinutes;
    const before = steps.map(() => new Set());
    const reaches = (from, to) => {
      // Is there a path from task `from` back to task `to` (to comes before from)?
      const seen = new Set();
      const stack = [from];
      while (stack.length) {
        const at = stack.pop();
        if (at === to) return true;
        if (seen.has(at)) continue;
        seen.add(at);
        before[at].forEach((b) => stack.push(b));
      }
      return false;
    };
    const link = (a, b) => {
      if (a === b || before[b].has(a) || reaches(a, b)) return false;
      before[b].add(a);
      return true;
    };
    // The steps' own "after" links, kept unless they'd make a loop, or only queue one dish
    // behind another for the same gear ("bake the bacon after the casserole"): the solver
    // shares the oven, burners and hands itself, and such a link only stops two dishes going
    // in together. A link that carries food between dishes (gravy after the turkey) stays.
    const explicit = steps.map(() => []);
    const unlinked = new Set();
    const queues = (pred, step) =>
      pred.dish &&
      step.dish &&
      pred.dish !== step.dish &&
      (pred.uses === step.uses || (step.uses === "hands" && heats(pred)));
    [...steps]
      .sort((a, b) => a.startMinute - b.startMinute)
      .forEach((s) => {
        s.after.forEach((id) => {
          if (!index.has(id)) return;
          if (queues(steps[index.get(id)], s)) {
            unlinked.add(`${id}>${s.id}`);
            return;
          }
          if (link(index.get(id), index.get(s.id)))
            explicit[index.get(s.id)].push(index.get(id));
        });
      });
    // Within one dish, the order the model wrote stands: it knows the sear comes before the
    // braise even when it forgot to say so. Steps for no dish in particular (plating the meal)
    // keep their order against everything. Across dishes the solver decides. Steps an
    // assistant sent with no times are ordered by the list instead, or only by their own
    // links when it gave any ("explicit").
    const order = options.order || "times";
    if (order !== "explicit") {
      steps.forEach((a, i) => {
        steps.forEach((b, j) => {
          if (i === j) return;
          const related = a.dish === b.dish || !a.dish || !b.dish;
          const first = order === "list" ? i < j : end(a) <= b.startMinute + 1;
          if (related && first) link(i, j);
        });
      });
    }
    const after = steps.map(() => []);
    before.forEach((set, j) => set.forEach((i) => after[i].push(j)));
    const dishBefore = new Map(normal.dishes.map((d) => [d.id, d.before || 0]));
    const taskOf = (s, i) => ({
      i,
      step: s,
      dur: s.durationMinutes,
      uses: s.uses,
      temp: s.uses === "oven" ? s.ovenF : null,
      broil: s.uses === "oven" && /\bbroil/i.test(`${s.id} ${s.name}`),
      hands: Plan.usesHands(s),
      dueOffset: dishBefore.get(s.dish) || 0,
      stageWait: Plan.allowedWait(s, STAGE_WAIT, Plan.STAGE_HELD),
      serveWait: Plan.allowedWait(s, SERVE_WAIT, Plan.SERVE_HELD),
      heats: heats(s),
    });
    const tasks = steps.map(taskOf);
    // The stage waits checkTiming measures: a cooked step and the next step of its dish.
    const stages = [];
    tasks.forEach((t) => {
      explicit[t.i].forEach((p) => {
        const pred = tasks[p];
        if (
          pred.heats &&
          pred.stageWait !== Infinity &&
          t.uses !== "none" &&
          pred.step.dish === t.step.dish
        )
          stages.push([p, t.i]);
      });
    });
    // As in checkTiming: only a later step of the same dish picks food up.
    const waitedOn = new Set();
    tasks.forEach((t) =>
      explicit[t.i].forEach((p) => {
        if (tasks[p].step.dish === t.step.dish) waitedOn.add(p);
      }),
    );
    // The steps that pick a cooked food up: the next step of its dish that handles it.
    const pickup = tasks.map(() => []);
    tasks.forEach((t) =>
      explicit[t.i].forEach((p) => {
        if (t.uses !== "none" && tasks[p].step.dish === t.step.dish)
          pickup[p].push(t.i);
      }),
    );
    return {
      normal,
      steps,
      tasks,
      before: before.map((set) => [...set]),
      after,
      explicit,
      stages,
      waitedOn,
      pickup,
      dropped,
      unlinked,
      taskOf,
      anchor: null,
      spanWeight: 1,
      ovens,
      burners: has("stovetop") ? kitchen.burners : Infinity,
      ovenLimited: ovens > 0,
      single: new Set(Plan.SINGLE_USE),
    };
  }

  // Can task t run over [st, en) next to what's placed? `placed` holds [task, start] pairs, and
  // `held` the fixed intervals of a cook in progress.
  function fits(m, t, st, en, busy) {
    const near = busy.filter(
      (b) => b.st < en + RAISE_HEAT && b.en > st - RAISE_HEAT,
    );
    const overlap = near.filter((b) => b.st < en && b.en > st);
    if (t.hands && overlap.some((b) => b.t.hands)) return false;
    if (m.single.has(t.uses) && overlap.some((b) => b.t.uses === t.uses))
      return false;
    if (t.uses === "burner" && m.burners !== Infinity) {
      const live = overlap.filter((b) => b.t.uses === "burner");
      if (peak(live, st, en) + 1 > m.burners) return false;
    }
    if (t.uses === "oven" && m.ovenLimited) {
      const live = overlap.filter((b) => b.t.uses === "oven");
      if (peak(live, st, en) + 1 > m.ovens * OVEN_LOAD) return false;
      if (t.temp) {
        // At every moment, no more temperatures than ovens.
        const points = [st, ...live.map((b) => b.st).filter((x) => x > st)];
        for (const at of points) {
          const temps = new Set([t.temp]);
          live.forEach((b) => {
            if (b.t.temp && b.st <= at && b.en > at) temps.add(b.t.temp);
          });
          if (temps.size > m.ovens) return false;
        }
        // One oven going up 50 F or more needs ten minutes between.
        if (m.ovens === 1) {
          for (const b of near) {
            if (b.t.uses !== "oven" || !b.t.temp || b.t.temp === t.temp)
              continue;
            if (
              b.en <= st &&
              t.temp - b.t.temp >= 50 &&
              st - b.en < heatTime(t)
            )
              return false;
            if (
              en <= b.st &&
              b.t.temp - t.temp >= 50 &&
              b.st - en < heatTime(b.t)
            )
              return false;
          }
        }
      }
    }
    return true;
  }

  const heatTime = (t) => (t.broil ? BROIL_HEAT : RAISE_HEAT);

  // The most of these intervals running at once inside [st, en).
  function peak(list, st, en) {
    if (!list.length) return 0;
    const points = [
      st,
      ...list.map((b) => b.st).filter((x) => x > st && x < en),
    ];
    let most = 0;
    points.forEach((at) => {
      most = Math.max(most, list.filter((b) => b.st <= at && b.en > at).length);
    });
    return most;
  }

  // One schedule for one priority list. Times run up to `finish` (serving); returns each
  // task's start, or null when something can't start by `release`.
  function place(m, priority, finish, release, held) {
    const n = m.tasks.length;
    const start = new Array(n).fill(null);
    const waiting = m.after.map((list) => list.length);
    const busy = held.slice();
    const ready = [];
    for (let i = 0; i < n; i++) if (!waiting[i]) ready.push(i);
    while (ready.length) {
      let pick = 0;
      for (let k = 1; k < ready.length; k++)
        if (priority[ready[k]] > priority[ready[pick]]) pick = k;
      const i = ready.splice(pick, 1)[0];
      const t = m.tasks[i];
      let latest = finish - t.dueOffset;
      m.after[i].forEach((j) => {
        latest = Math.min(latest, start[j]);
      });
      // The latest end that fits is the latest allowed, or lines up with something placed:
      // just before it starts (or heats up), or just after it ends.
      const ends = [latest];
      busy.forEach((b) => {
        [
          b.st,
          b.st - RAISE_HEAT,
          b.st - BROIL_HEAT,
          b.en + BROIL_HEAT + t.dur,
          b.en + t.dur,
          b.en + RAISE_HEAT + t.dur,
        ].forEach((x) => {
          if (x < latest) ends.push(x);
        });
      });
      ends.sort((a, b) => b - a);
      let placedAt = null;
      for (const en of ends) {
        const st = en - t.dur;
        if (st < (Array.isArray(release) ? release[i] : release)) break;
        if (fits(m, t, st, en, busy)) {
          placedAt = st;
          break;
        }
      }
      if (placedAt === null) return null;
      start[i] = placedAt;
      busy.push({ t, st: placedAt, en: placedAt + t.dur });
      m.before[i].forEach((p) => {
        waiting[p]--;
        if (!waiting[p]) ready.push(p);
      });
    }
    return start;
  }

  // The oven heats a schedule needs: one from cold before the first dish at each temperature
  // that opens an oven, and ten minutes before any jump of 50 F or more in a one-oven kitchen.
  function heatsFor(m, start, held) {
    if (!m.ovenLimited) return [];
    const ovenTasks = m.tasks
      .filter((t) => t.uses === "oven" && t.temp)
      .map((t) => ({
        temp: t.temp,
        broil: t.broil,
        st: start[t.i],
        en: start[t.i] + t.dur,
      }))
      .concat(
        held
          .filter((b) => b.t.uses === "oven" && b.t.temp)
          .map((b) => ({ temp: b.t.temp, st: b.st, en: b.en, held: true })),
      )
      .sort((a, b) => a.st - b.st || a.en - b.en);
    const out = [];
    const opened = [];
    ovenTasks.forEach((o) => {
      if (o.held) {
        if (!opened.includes(o.temp)) opened.push(o.temp);
        return;
      }
      // Already at this temperature: something there is still in, or just came out.
      const running = ovenTasks.some(
        (p) => p !== o && p.temp === o.temp && p.st < o.st && p.en >= o.st,
      );
      const last = ovenTasks
        .filter((p) => p !== o && p.en <= o.st)
        .sort((a, b) => b.en - a.en)[0];
      if (running || out.some((h) => h.temp === o.temp && h.en === o.st))
        return;
      if (opened.length < m.ovens && !opened.includes(o.temp)) {
        opened.push(o.temp);
        const time = o.broil ? BROIL_HEAT : FIRST_HEAT;
        out.push({ ...o, st: o.st - time, en: o.st, cold: true });
        return;
      }
      if (
        m.ovens === 1 &&
        last &&
        last.temp !== o.temp &&
        o.temp - last.temp >= 50
      ) {
        const time = o.broil ? BROIL_HEAT : RAISE_HEAT;
        out.push({ ...o, st: o.st - time, en: o.st, cold: false });
      }
    });
    return out;
  }

  // What a schedule costs: minutes from the first step (or oven heat) to serving, plus food
  // waiting past what it can hold.
  function costOf(m, start, finish, held) {
    const heatsNeeded = heatsFor(m, start, held);
    const first = Math.min(
      ...m.tasks.map((t) => start[t.i]),
      ...heatsNeeded.map((h) => h.st),
    );
    let waste = 0;
    m.stages.forEach(([p, i]) => {
      const gap = start[i] - (start[p] + m.tasks[p].dur);
      const allowed = m.tasks[p].stageWait;
      if (gap > allowed) waste += gap - allowed;
    });
    let fresh = 0;
    m.tasks.forEach((t) => {
      if (!t.heats) return;
      const due = finish - t.dueOffset;
      const picked = m.pickup[t.i].length
        ? Math.min(...m.pickup[t.i].map((j) => start[j]))
        : due;
      fresh += Math.max(0, picked - (start[t.i] + t.dur));
      if (m.waitedOn.has(t.i)) return;
      const gap = due - (start[t.i] + t.dur);
      if (gap > t.serveWait) waste += gap - t.serveWait;
    });
    // Re-planning mid-cook, steps stay near where the cook expects them.
    let moved = 0;
    if (m.anchor)
      m.tasks.forEach((t) => {
        moved += Math.abs(start[t.i] - m.anchor[t.i]);
      });
    return {
      span: finish - first,
      waste,
      fresh,
      cost:
        m.spanWeight * (finish - first) +
        WAIT_COST * waste +
        FRESH_COST * fresh +
        ANCHOR_COST * moved,
    };
  }

  // The longest chain through each task, for priorities and the bound.
  function chains(m) {
    const n = m.tasks.length;
    const head = new Array(n).fill(null);
    const tail = new Array(n).fill(null);
    const headOf = (i) => {
      if (head[i] !== null) return head[i];
      head[i] = m.tasks[i].dur + Math.max(0, ...m.before[i].map(headOf));
      return head[i];
    };
    const tailOf = (i) => {
      if (tail[i] !== null) return tail[i];
      tail[i] = Math.max(
        m.tasks[i].dueOffset,
        ...m.after[i].map((j) => m.tasks[j].dur + tailOf(j)),
      );
      return tail[i];
    };
    for (let i = 0; i < n; i++) {
      headOf(i);
      tailOf(i);
    }
    return { head, tail };
  }

  function search(m, finish, release, held, seed, iterations = ITERATIONS) {
    const n = m.tasks.length;
    if (!n) return null;
    const { head, tail } = chains(m);
    const random = rng(seed);
    const bound = Math.max(
      ...m.tasks.map((t) => head[t.i] + tail[t.i]),
      m.tasks.filter((t) => t.hands).reduce((sum, t) => sum + t.dur, 0),
    );
    const modelOrder = m.tasks.map(
      (t) => t.step.startMinute + t.dur + t.step.startMinute / 1000,
    );
    const lists = [head.map((h, i) => h + tail[i] / 1000), modelOrder];
    let best = null;
    const tryList = (priority) => {
      const start = place(m, priority, finish, release, held);
      if (!start) return;
      const scored = costOf(m, start, finish, held);
      if (!best || scored.cost < best.cost)
        best = { ...scored, start, priority };
    };
    lists.forEach(tryList);
    for (let k = 0; k < iterations; k++) {
      if (
        !m.anchor &&
        k >= 60 &&
        best &&
        best.waste === 0 &&
        best.span <= bound
      )
        break;
      if (!best && k >= 20) break;
      const around = best && k % 2 ? best.priority : lists[0];
      const spread = 0.15 + 0.6 * random();
      tryList(around.map((p) => p * (1 + spread * (random() - 0.5))));
    }
    if (best) best.optimal = best.waste === 0 && best.span <= bound;
    return best;
  }

  function heatStep(heat, taken) {
    const base = heat.broil ? "heat-broiler" : `heat-oven-${heat.temp}`;
    let id = base;
    for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
    taken.add(id);
    return {
      id,
      lane: "Oven",
      name: heat.broil
        ? "Preheat the broiler"
        : `Heat the oven to ${heat.temp} F`,
      startMinute: heat.st,
      durationMinutes: heat.en - heat.st,
      doneTest: heat.broil
        ? "The broiler is glowing hot"
        : `The oven reads ${heat.temp} F`,
      nudge: heat.broil
        ? "Turn the broiler on high."
        : heat.cold
          ? `Turn the oven on to ${heat.temp} F.`
          : `Turn the oven up to ${heat.temp} F.`,
      tip: "",
      handsOn: false,
      uses: "oven",
      ovenF: heat.temp,
      adds: [],
      cues: [],
      after: [],
      dish: "",
    };
  }

  // The chart with the solved times. Steps the solver didn't place (none, here) keep theirs.
  function build(m, best, held, shift) {
    const taken = new Set(m.steps.map((s) => s.id));
    const heats = heatsFor(m, best.start, held).map((h) => heatStep(h, taken));
    const heatIds = new Set(heats.map((h) => h.id));
    const steps = m.steps.map((s, i) => {
      const step = { ...s, startMinute: best.start[i] };
      step.after = s.after.filter(
        (id) => !m.dropped.has(id) && !m.unlinked.has(`${id}>${s.id}`),
      );
      if (s.uses === "oven" && s.ovenF) {
        const heat = heats.find(
          (h) =>
            h.ovenF === s.ovenF &&
            h.startMinute + h.durationMinutes === step.startMinute,
        );
        if (heat) step.after = [...step.after, heat.id];
      }
      return step;
    });
    const all = [...steps, ...heats].map((s) => ({
      ...s,
      startMinute: s.startMinute - shift,
    }));
    all.sort((a, b) => a.startMinute - b.startMinute);
    // A full plan has no room for every heat: the later ones go first, never a food step.
    for (let k = all.length - 1; all.length > Plan.MAX_STEPS && k >= 0; k--) {
      if (heatIds.has(all[k].id)) all.splice(k, 1);
    }
    return all;
  }

  // Re-time a whole plan. Returns the chart with new start times and oven heats, whether the
  // schedule is proven as short as it can be, and how long the solve took.
  function solveChart(chart, kitchenInput, options = {}) {
    const began = Date.now();
    const m = model(chart, kitchenInput, { order: options.order });
    const best = search(m, 0, -Infinity, [], options.seed || 7);
    if (!best)
      return { chart, solved: false, optimal: false, ms: Date.now() - began };
    const first = Math.min(...build(m, best, [], 0).map((s) => s.startMinute));
    const steps = build(m, best, [], first);
    return {
      chart: { ...chart, steps },
      solved: true,
      optimal: best.optimal,
      span: best.span,
      waste: best.waste,
      ms: Date.now() - began,
    };
  }

  // Mid-cook: a step ran long. What's done stays where it was; what's running or due runs on
  // (a late step for at least 5 more minutes; a due step the cook didn't tap is taken to be
  // under way, as planned); everything still to come is placed again from now, as near its old
  // time as the kitchen allows. Dinner moves only when nothing else fits, and then by as little
  // as it can. Runs on the phone, with no model call.
  function replan(chart, nowMinute, marks, kitchenInput) {
    const now = Math.ceil(nowMinute);
    const status = new Map(
      chart.steps.map((step) => [
        step.id,
        Plan.stepStatus(step, nowMinute, marks[step.id]),
      ]),
    );
    const late = chart.steps.filter((step) => status.get(step.id) === "late");
    const none = { chart, moved: [], delay: 0, late };
    if (!late.length) return none;
    // A due step that waits on a late one isn't under way: it moves with what's still to come.
    const related = (a, b) => a.dish === b.dish || !a.dish || !b.dish;
    const dependsOn = (step, other) =>
      (step.after || []).includes(other.id) ||
      (related(step, other) &&
        other.startMinute + other.durationMinutes <= step.startMinute + 1);
    const moving = new Set(late.map((step) => step.id));
    for (let changed = true; changed; ) {
      changed = false;
      chart.steps.forEach((step) => {
        if (status.get(step.id) !== "due" || moving.has(step.id)) return;
        const blocked = chart.steps.some(
          (other) =>
            moving.has(other.id) && other !== step && dependsOn(step, other),
        );
        if (blocked) {
          moving.add(step.id);
          changed = true;
        }
      });
    }
    const fixed = {};
    chart.steps.forEach((step) => {
      const state = status.get(step.id);
      if (state === "done" || state === "running" || state === "late")
        fixed[step.id] = true;
      if (state === "due" && !(moving.has(step.id) && !late.includes(step)))
        fixed[step.id] = true;
    });
    const m = model(chart, kitchenInput, { fixed });
    if (!m.tasks.length) return none;
    const plannedEnd = (s) => s.startMinute + s.durationMinutes;
    const held = m.normal.steps
      .filter((s) => fixed[s.id])
      .map((s) => {
        const en =
          status.get(s.id) === "late"
            ? Math.max(now + 5, plannedEnd(s))
            : plannedEnd(s);
        return { t: m.taskOf(s, -1), st: s.startMinute, en, step: s };
      })
      // Done steps matter only for the oven they left hot; the rest hold their gear.
      .filter((b) => status.get(b.step.id) !== "done" || b.t.uses === "oven");
    const live = (b) => status.get(b.step.id) !== "done";
    // Nothing starts before now, or before what it waits on is out of the way.
    const release = m.tasks.map((t) => {
      let from = now;
      held.forEach((b) => {
        if (!live(b)) return;
        const waits =
          t.step.after.includes(b.step.id) ||
          ((t.step.dish === b.step.dish || !t.step.dish || !b.step.dish) &&
            plannedEnd(b.step) <= t.step.startMinute + 1);
        if (waits) from = Math.max(from, b.en);
      });
      // An oven step may need the oven heated first.
      if (t.uses === "oven" && t.temp) {
        const hot = held
          .filter((b) => b.t.uses === "oven" && b.t.temp)
          .sort((a, b) => b.en - a.en)[0];
        if (!hot) from += t.broil ? BROIL_HEAT : FIRST_HEAT;
        else if (t.temp - hot.t.temp >= 50) from += heatTime(t);
      }
      return from;
    });
    m.anchor = m.tasks.map((t) => t.step.startMinute);
    m.spanWeight = 0;
    const planned = Plan.spanMinutes(chart);
    const finishAt = Math.max(planned, ...held.filter(live).map((b) => b.en));
    const tryFinish = (finish) => search(m, finish, release, held, 7, 100);
    let best = tryFinish(finishAt);
    let finish = finishAt;
    if (!best) {
      // The smallest delay that fits: double up to it, then halve back.
      let low = finishAt;
      let high = finishAt + 15;
      let found = tryFinish(high);
      while (!found && high - finishAt < 720) {
        low = high;
        high = finishAt + (high - finishAt) * 2;
        found = tryFinish(high);
      }
      if (!found) return none;
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        const tried = tryFinish(mid);
        if (tried) {
          high = mid;
          found = tried;
        } else low = mid;
      }
      best = found;
      finish = high;
    }
    const taken = new Set(
      chart.steps
        .filter((step) => !m.dropped.has(step.id))
        .map((step) => step.id),
    );
    const heatSteps = heatsFor(m, best.start, held)
      .filter((h) => h.st >= now - 1)
      .map((h) => heatStep(h, taken));
    const startOf = new Map(m.tasks.map((t) => [t.step.id, best.start[t.i]]));
    const steps = chart.steps
      .filter((step) => !m.dropped.has(step.id))
      .map((step) => {
        if (!startOf.has(step.id)) return step;
        let after = (step.after || []).filter(
          (id) => !m.dropped.has(id) && !m.unlinked.has(`${id}>${step.id}`),
        );
        const heat = heatSteps.find(
          (h) =>
            step.uses === "oven" &&
            h.ovenF === step.ovenF &&
            h.startMinute + h.durationMinutes === startOf.get(step.id),
        );
        if (heat) after = [...after, heat.id];
        return { ...step, startMinute: startOf.get(step.id), after };
      })
      .concat(heatSteps)
      .sort((a, b) => a.startMinute - b.startMinute);
    const moved = chart.steps.filter(
      (step) =>
        startOf.has(step.id) && startOf.get(step.id) !== step.startMinute,
    );
    // How long each late step was given: until then it's running over, not late again.
    const heldUntil = Object.fromEntries(
      late.map((step) => [step.id, Math.max(now + 5, plannedEnd(step))]),
    );
    return {
      chart: { ...chart, steps },
      moved,
      late,
      heldUntil,
      delay: Math.max(0, finish - planned),
    };
  }

  const ChompSolve = { solveChart, replan, model, search };
  if (typeof module === "object" && module.exports) module.exports = ChompSolve;
  globalThis.ChompSolve = ChompSolve;
})();
