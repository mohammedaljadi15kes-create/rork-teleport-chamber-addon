import type { ChamberConfig } from "./generate";

/**
 * The in-game teleport logic, emitted verbatim into the behavior pack.
 *
 * Design notes (why it works reliably on Bedrock):
 * - Blocks can't hold dynamic properties, so the chamber network is stored
 *   as JSON on the world (`world.setDynamicProperty`).
 * - Custom blocks without interaction components don't reliably fire
 *   "use" events, so activation is "stand on it + hold sneak", detected
 *   with a lightweight tick loop. This works on touch, controller and keyboard.
 * - Only stable `@minecraft/server` APIs are used — no experiments needed.
 */
export function scriptSource(cfg: ChamberConfig, blockId: string): string {
  return `/**
 * ${cfg.packName.replace(/\*\//g, "")} — Teleport Chamber network
 *
 * 1. Place two or more chambers anywhere. Each one joins the network.
 * 2. Stand on top of a chamber and hold SNEAK for 1 second (or tap the chamber).
 * 3. You warp to the next chamber in the network (they cycle in placement order).
 */
import { world, system } from "@minecraft/server";

const CONFIG = {
  maxRange: ${cfg.maxRange},
  cooldownSeconds: ${cfg.cooldownSeconds},
  xpCost: ${cfg.xpCost},
  allowCrossDimension: ${cfg.allowCrossDimension}
};

const BLOCK_ID = "${blockId}";
const NETWORK_KEY = "tc:network";
const TPS = 20;
const STEP = 2;
const CHARGE_TICKS = 20;

/* ── Network storage (world-level) ─────────────────────────────── */

function keyOf(dimId, loc) {
  return dimId + "|" + loc.x + "|" + loc.y + "|" + loc.z;
}

function loadNetwork() {
  const raw = world.getDynamicProperty(NETWORK_KEY);
  if (typeof raw !== "string") return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveNetwork(list) {
  world.setDynamicProperty(NETWORK_KEY, JSON.stringify(list));
}

function addChamber(dimId, loc) {
  const list = loadNetwork();
  const k = keyOf(dimId, loc);
  if (!list.some((c) => c.k === k)) {
    list.push({ k: k, d: dimId, x: loc.x, y: loc.y, z: loc.z });
    saveNetwork(list);
  }
  return list;
}

function removeChamber(dimId, loc) {
  const k = keyOf(dimId, loc);
  const list = loadNetwork().filter((c) => c.k !== k);
  saveNetwork(list);
  return list;
}

function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function dimName(id) {
  if (id.indexOf("nether") >= 0) return "Nether";
  if (id.indexOf("the_end") >= 0) return "End";
  return "Overworld";
}

/* ── Place / break keep the network in sync ────────────────────── */

world.afterEvents.playerPlaceBlock.subscribe((event) => {
  const block = event.block;
  if (block.typeId !== BLOCK_ID) return;
  const list = addChamber(block.dimension.id, block.location);
  const player = event.player;
  if (list.length < 2) {
    player.onScreenDisplay.setActionBar("§d✦ Chamber #1 placed §7— place another to link them");
  } else {
    player.onScreenDisplay.setActionBar("§d✦ Chamber #" + list.length + " linked! §7Stand on it + hold sneak");
  }
  try {
    player.playSound("random.orb", { pitch: 1.4 });
  } catch (e) {}
});

world.afterEvents.playerBreakBlock.subscribe((event) => {
  if (!event.brokenBlockPermutation.matches(BLOCK_ID)) return;
  const list = removeChamber(event.block.dimension.id, event.block.location);
  event.player.onScreenDisplay.setActionBar("§7Chamber removed — §f" + list.length + "§7 left in network");
});

/* ── Warp logic ────────────────────────────────────────────────── */

function findDestination(player, here) {
  const list = addChamber(player.dimension.id, here);
  const hereKey = keyOf(player.dimension.id, here);
  const start = list.findIndex((c) => c.k === hereKey);
  let blocked = "";

  for (let i = 1; i < list.length; i++) {
    const c = list[(start + i) % list.length];
    const sameDim = c.d === player.dimension.id;

    if (!sameDim && !CONFIG.allowCrossDimension) {
      blocked = "§cOther chambers are in another dimension (disabled).";
      continue;
    }
    if (sameDim && distance(c, here) > CONFIG.maxRange) {
      blocked = "§cNext chamber is out of range (max " + CONFIG.maxRange + " blocks).";
      continue;
    }

    // If the destination chunk is loaded, make sure the chamber still exists.
    let stillThere = true;
    try {
      const b = world.getDimension(c.d).getBlock({ x: c.x, y: c.y, z: c.z });
      if (b && b.typeId !== BLOCK_ID) stillThere = false;
    } catch (e) {}
    if (!stillThere) {
      removeChamber(c.d, c);
      continue;
    }
    return { dest: c, reason: "" };
  }

  if (list.length < 2) return { dest: undefined, reason: "§7Place a second chamber to link this one." };
  return { dest: undefined, reason: blocked || "§cNo reachable chamber in the network." };
}

function warp(player, here) {
  const result = findDestination(player, here);
  const dest = result.dest;
  if (!dest) {
    player.onScreenDisplay.setActionBar(result.reason);
    return false;
  }

  if (CONFIG.xpCost > 0) {
    if (player.level < CONFIG.xpCost) {
      player.onScreenDisplay.setActionBar("§cThe chamber demands " + CONFIG.xpCost + " XP levels.");
      return false;
    }
    player.addLevels(-CONFIG.xpCost);
  }

  const from = player.location;
  try {
    player.dimension.spawnParticle("minecraft:huge_explosion_emitter", from);
  } catch (e) {}

  const destDim = world.getDimension(dest.d);
  const target = { x: dest.x + 0.5, y: dest.y + 1, z: dest.z + 0.5 };
  player.teleport(target, { dimension: destDim });

  system.runTimeout(() => {
    try {
      player.playSound("mob.endermen.portal");
      destDim.spawnParticle("minecraft:huge_explosion_emitter", target);
    } catch (e) {}
  }, 2);

  const where = dest.d === here.dimId ? "" : " §7(" + dimName(dest.d) + ")";
  player.onScreenDisplay.setActionBar("§d✦ Teleported!" + where);
  return true;
}

/* ── Tick loop: stand on a chamber + hold sneak to charge ──────── */

const states = new Map();

function blockUnder(player) {
  const loc = player.location;
  try {
    return player.dimension.getBlock({
      x: Math.floor(loc.x),
      y: Math.floor(loc.y - 0.2),
      z: Math.floor(loc.z)
    });
  } catch (e) {
    return undefined;
  }
}

system.runInterval(() => {
  const tick = system.currentTick;

  for (const player of world.getPlayers()) {
    let s = states.get(player.id);
    if (!s) {
      s = { charge: 0, lastWarp: -100000, locked: false };
      states.set(player.id, s);
    }

    const block = blockUnder(player);
    if (!block || block.typeId !== BLOCK_ID) {
      s.charge = 0;
      s.locked = false;
      continue;
    }

    if (!player.isSneaking) {
      s.charge = 0;
      s.locked = false;
      player.onScreenDisplay.setActionBar("§7Hold §fsneak§7 to teleport");
      continue;
    }

    // After a warp you must release sneak before charging again (no ping-pong).
    if (s.locked) continue;

    const cooldownTicks = CONFIG.cooldownSeconds * TPS;
    const sinceWarp = tick - s.lastWarp;
    if (sinceWarp < cooldownTicks) {
      const remaining = Math.ceil((cooldownTicks - sinceWarp) / TPS);
      player.onScreenDisplay.setActionBar("§cRecharging… " + remaining + "s");
      continue;
    }

    s.charge += STEP;
    const filled = Math.min(10, Math.round((s.charge / CHARGE_TICKS) * 10));
    player.onScreenDisplay.setActionBar(
      "§dCharging §5[" + "§d|".repeat(filled) + "§8|".repeat(10 - filled) + "§5]"
    );
    try {
      player.dimension.spawnParticle("minecraft:portal_reverse_particle", {
        x: player.location.x,
        y: player.location.y + 1,
        z: player.location.z
      });
    } catch (e) {}

    if (s.charge >= CHARGE_TICKS) {
      s.charge = 0;
      s.locked = true;
      const here = { x: block.location.x, y: block.location.y, z: block.location.z, dimId: player.dimension.id };
      try {
        if (warp(player, here)) s.lastWarp = tick;
      } catch (e) {
        player.onScreenDisplay.setActionBar("§cChamber error: " + e);
      }
    }
  }
}, STEP);

/* ── Backup trigger: tap / use the chamber block directly ───────── */

world.afterEvents.playerInteractWithBlock.subscribe((event) => {
  const player = event.player;
  const block = event.block;
  if (!player || !block || block.typeId !== BLOCK_ID) return;

  let s = states.get(player.id);
  if (!s) {
    s = { charge: 0, lastWarp: -100000, locked: false };
    states.set(player.id, s);
  }

  const tick = system.currentTick;
  const cooldownTicks = Math.max(CONFIG.cooldownSeconds * TPS, TPS);
  const sinceWarp = tick - s.lastWarp;
  if (sinceWarp < cooldownTicks) {
    const remaining = Math.ceil((cooldownTicks - sinceWarp) / TPS);
    player.onScreenDisplay.setActionBar("§cRecharging… " + remaining + "s");
    return;
  }

  const here = { x: block.location.x, y: block.location.y, z: block.location.z, dimId: block.dimension.id };
  try {
    if (warp(player, here)) {
      s.lastWarp = tick;
      s.locked = true;
    }
  } catch (e) {
    player.onScreenDisplay.setActionBar("§cChamber error: " + e);
  }
});

world.afterEvents.playerLeave.subscribe((event) => {
  states.delete(event.playerId);
});

world.afterEvents.worldLoad?.subscribe?.(() => {
  console.warn("[Teleport Chamber] loaded — " + loadNetwork().length + " chamber(s) in network");
});
`;
}
