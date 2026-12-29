"use strict";

// ============================================================
// OWNER COMMANDS - !help !pos !come !follow !guard !goto !mine !inv !stop
// Only names listed in settings.json -> chat -> owners (or OWNERS env) can use
// them in game. The dashboard console can always use them (!command).
// While a command is running, botState.busy is set and the AFK movement
// modules pause. !stop (or finishing the task) returns the bot to AFK mode.
// ============================================================

const { Movements, goals } = require("mineflayer-pathfinder");
const { GoalNear, GoalFollow, GoalXZ } = goals;

const LOG_ALIASES = ["log", "logs", "wood"];
const MAX_MINE = 128;

module.exports = function createCommands({ getBot, config, addLog, botState }) {
  let task = null;

  const ownerList = () =>
    ((config.chat && config.chat.owners) || []).map((n) => String(n).toLowerCase());

  function isOwner(name) {
    return name === "dashboard" || ownerList().includes(String(name).toLowerCase());
  }

  function movements() {
    const bot = getBot();
    const m = new Movements(bot);
    m.canDig = false;
    m.allowFreeMotion = false;
    m.liquidCost = 1000;
    return m;
  }

  function cancelTask() {
    const bot = getBot();
    if (task) {
      task.cancelled = true;
      task.waiters.forEach((w) => w());
      task = null;
    }
    botState.busy = null;
    if (bot) {
      try {
        if (bot.pathfinder) bot.pathfinder.setGoal(null);
        if (bot.targetDigBlock) bot.stopDigging();
        bot.clearControlStates();
      } catch (e) {
        /* bot may be gone */
      }
    }
  }

  // Resolves with the promise result, "cancel" or "timeout".
  function race(t, promise, ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve("timeout"), ms);
      t.waiters.push(() => resolve("cancel"));
      promise.then(
        (v) => resolve(v),
        (e) => resolve("fail:" + (e && e.message)),
      );
      // timer cleanup happens when the race settles via resolve below
      promise.finally(() => clearTimeout(timer)).catch(() => {});
    });
  }

  async function goTo(t, goal, ms) {
    const bot = getBot();
    bot.pathfinder.setMovements(movements());
    const res = await race(
      t,
      bot.pathfinder.goto(goal).then(() => "ok"),
      ms,
    );
    if (res !== "ok") {
      try {
        bot.pathfinder.setGoal(null);
      } catch (e) {
        /* ignore */
      }
    }
    return res;
  }

  async function runTask(name, say, fn) {
    cancelTask();
    const t = { name, cancelled: false, waiters: [] };
    task = t;
    botState.busy = name;
    try {
      await fn(t);
    } catch (e) {
      if (!t.cancelled) say(`${name} failed: ${e.message}`);
    } finally {
      if (task === t) {
        task = null;
        botState.busy = null;
        try {
          const bot = getBot();
          if (bot && bot.pathfinder) bot.pathfinder.setGoal(null);
        } catch (e) {
          /* ignore */
        }
      }
    }
  }

  function resolveBlockIds(bot, query) {
    const q = query.toLowerCase().replace(/[^a-z0-9_]/g, "");
    const byName = bot.registry.blocksByName;
    const names = Object.keys(byName);
    let matches;
    if (LOG_ALIASES.includes(q)) {
      matches = names.filter((n) => n.endsWith("_log"));
    } else if (byName[q]) {
      matches = [q];
    } else {
      matches = names.filter(
        (n) => n === `${q}_ore` || n === `deepslate_${q}_ore` || n === `${q}_log`,
      );
    }
    return matches.map((n) => byName[n].id);
  }

  function nearLava(bot, pos) {
    const offs = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    return offs.some(([dx, dy, dz]) => {
      const b = bot.blockAt(pos.offset(dx, dy, dz));
      return b && b.name === "lava";
    });
  }

  async function mine(t, say, query, count) {
    const bot = getBot();
    const ids = resolveBlockIds(bot, query);
    if (ids.length === 0) {
      say(`I don't know a block called "${query}". Try: log, stone, coal, iron, diamond, sand...`);
      return;
    }
    const skip = new Set();
    const key = (p) => `${p.x},${p.y},${p.z}`;
    let mined = 0;
    while (mined < count && !t.cancelled) {
      const block = bot.findBlock({
        matching: ids,
        maxDistance: 64,
        useExtraInfo: (b) => !skip.has(key(b.position)),
      });
      if (!block) {
        say(mined > 0 ? `No more ${query} nearby. Mined ${mined}.` : `No ${query} found nearby.`);
        return;
      }
      const pos = block.position.clone();
      if (nearLava(bot, pos)) {
        skip.add(key(pos));
        continue;
      }
      const go = await goTo(t, new GoalNear(pos.x, pos.y, pos.z, 3), 60000);
      if (t.cancelled) return;
      if (go !== "ok") {
        skip.add(key(pos));
        continue;
      }
      const target = bot.blockAt(pos);
      if (!target || !ids.includes(target.type) || !bot.canDigBlock(target)) {
        skip.add(key(pos));
        continue;
      }
      try {
        const tool = bot.pathfinder.bestHarvestTool(target);
        if (tool) await bot.equip(tool, "hand");
      } catch (e) {
        /* mine with whatever is in hand */
      }
      const dug = await race(t, bot.dig(target).then(() => "ok"), 30000);
      if (t.cancelled) return;
      if (dug !== "ok") {
        skip.add(key(pos));
        try {
          bot.stopDigging();
        } catch (e) {
          /* ignore */
        }
        continue;
      }
      mined++;
      botState.lastActivity = Date.now();
      // walk over the spot so the dropped item is picked up
      await goTo(t, new GoalNear(pos.x, pos.y, pos.z, 1), 5000);
    }
    if (!t.cancelled) say(`Done. Mined ${mined} ${query}.`);
  }

  function playerEntity(bot, name) {
    const p = bot.players[name];
    return p && p.entity ? p.entity : null;
  }

  async function handle(sender, text, reply) {
    const bot = getBot();
    const say = (m) => {
      addLog(`[Cmd] ${m}`);
      if (reply) {
        try {
          reply(m);
        } catch (e) {
          /* ignore */
        }
      }
    };
    if (!isOwner(sender)) return;

    const parts = String(text).trim().split(/\s+/);
    const cmd = (parts.shift() || "").toLowerCase();
    const args = parts;
    if (!cmd || cmd === "tp") return;
    addLog(`[Cmd] ${sender}: ${cmd} ${args.join(" ")}`.trim());

    if (!bot || !botState.connected || !bot.entity) {
      say("I'm not in the game yet.");
      return;
    }

    const fallbackPlayer = () => (sender === "dashboard" ? ownerList()[0] : sender);

    switch (cmd) {
      case "help":
        say("Commands: help, pos, come, follow [player], guard [player], goto x y z, mine <block> [count], inv, stop");
        return;

      case "pos": {
        const p = bot.entity.position;
        say(`I'm at ${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}`);
        return;
      }

      case "inv": {
        const totals = {};
        bot.inventory.items().forEach((i) => (totals[i.name] = (totals[i.name] || 0) + i.count));
        const list = Object.entries(totals)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([n, c]) => `${n} x${c}`);
        say(list.length ? `Inventory: ${list.join(", ")}` : "Inventory is empty.");
        return;
      }

      case "stop":
      case "afk":
        cancelTask();
        say("Stopped. Back to AFK mode.");
        return;

      case "come": {
        const name = sender === "dashboard" ? args[0] || fallbackPlayer() : sender;
        const e = name && playerEntity(bot, name);
        if (!e) {
          say(name ? `I can't see ${name}. Get closer.` : "Say: !come <player>");
          return;
        }
        const p = e.position;
        say(`Coming to ${name}.`);
        await runTask("come", say, async (t) => {
          const r = await goTo(t, new GoalNear(p.x, p.y, p.z, 2), 90000);
          if (!t.cancelled) say(r === "ok" ? "I'm here." : "I couldn't reach you.");
        });
        return;
      }

      case "follow":
      case "guard": {
        const name = args[0] || fallbackPlayer();
        const e = name && playerEntity(bot, name);
        if (!e) {
          say(name ? `I can't see ${name}. Get closer.` : "Say: !follow <player>");
          return;
        }
        say(cmd === "guard" ? `Guarding ${name}.` : `Following ${name}. Say !stop to stop.`);
        await runTask(cmd, say, async (t) => {
          bot.pathfinder.setMovements(movements());
          bot.pathfinder.setGoal(new GoalFollow(e, 3), true);
          const poll = setInterval(() => {
            if (!bot.players[name]) {
              say(`${name} left. Back to AFK mode.`);
              cancelTask();
            }
          }, 5000);
          await new Promise((resolve) => t.waiters.push(resolve));
          clearInterval(poll);
        });
        return;
      }

      case "goto": {
        const nums = args.map(Number);
        if (nums.length < 2 || nums.length > 3 || nums.some((n) => !Number.isFinite(n) || Math.abs(n) > 30000000)) {
          say("Usage: !goto x y z  (or !goto x z)");
          return;
        }
        const goal = nums.length === 3 ? new GoalNear(nums[0], nums[1], nums[2], 1) : new GoalXZ(nums[0], nums[1]);
        say(`Going to ${nums.join(" ")}.`);
        await runTask("goto", say, async (t) => {
          const r = await goTo(t, goal, 180000);
          if (!t.cancelled) say(r === "ok" ? "Arrived." : "I couldn't get there.");
        });
        return;
      }

      case "mine": {
        const query = args[0];
        if (!query) {
          say("Usage: !mine <block> [count]  e.g. !mine log 10");
          return;
        }
        const count = Math.min(Math.max(parseInt(args[1], 10) || 5, 1), MAX_MINE);
        say(`Mining ${count} ${query}.`);
        await runTask("mine", say, (t) => mine(t, say, query, count));
        return;
      }

      default:
        say("Unknown command. Say !help");
    }
  }

  return { handle, cancelTask, isOwner, ownerList };
};
