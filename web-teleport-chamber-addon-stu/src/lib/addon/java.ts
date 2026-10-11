import JSZip from "jszip";

import type { ChamberConfig } from "./generate";
import { canvasToPngBytes, renderPackIcon, renderTextureCanvas } from "./textures";

/**
 * Java Edition (vanilla / Fabric / Quilt / NeoForge) export for 26.x.
 *
 * Java can't add real custom blocks without a mod, so the chamber uses the classic
 * data-pack technique: the crafted item is an invisible item frame that, once placed,
 * is swapped for a crying-obsidian base wrapped in a full-bright item_display that
 * renders the custom chamber texture from the resource pack.
 *
 * Chambers are tracked in command storage (`tc:net chambers`) with their exact
 * coordinates + dimension, so warping works even when the destination chunk is unloaded.
 */

/** Data pack format of Java 26.2 (107.1). */
const DATA_FORMAT = 107;
/** Resource pack format of Java 26.2 (88.0). */
const RESOURCE_FORMAT = 88;

const BASE_BLOCK = "minecraft:crying_obsidian";
const TPS = 20;
const CHARGE_TICKS = 20;

function sanitize(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9 _-]/g, "").trim();
  return cleaned.length > 0 ? cleaned.replace(/\s+/g, "") : "TeleportChamber";
}

function json(obj: unknown): string {
  return JSON.stringify(obj, null, 2) + "\n";
}

function lines(...rows: Array<string | false | null | undefined>): string {
  return rows.filter((r): r is string => typeof r === "string").join("\n") + "\n";
}

/* ── Item definition (shared by recipe, /give and break drops) ───────────── */

const ENTITY_DATA_SNBT =
  '{id:"minecraft:item_frame",Tags:["tc.place"],Invisible:1b,Fixed:1b,Invulnerable:1b}';
const ITEM_NAME_SNBT = '{text:"Teleport Chamber",color:"light_purple"}';
const LORE_SNBT =
  '[{text:"Place 2+ to link them.",color:"gray",italic:false},{text:"Stand on top + hold sneak to warp.",color:"gray",italic:false}]';

const ITEM_COMPONENTS_SNBT = `{"minecraft:entity_data":${ENTITY_DATA_SNBT},"minecraft:item_model":"tc:teleport_chamber","minecraft:item_name":${ITEM_NAME_SNBT},"minecraft:lore":${LORE_SNBT}}`;

const GIVE_ITEM = `minecraft:item_frame[entity_data=${ENTITY_DATA_SNBT},item_model="tc:teleport_chamber",item_name=${ITEM_NAME_SNBT},lore=${LORE_SNBT}]`;

function recipeJson(): string {
  return json({
    type: "minecraft:crafting_shaped",
    category: "misc",
    pattern: ["OEO", "EDE", "OEO"],
    key: {
      O: "minecraft:obsidian",
      E: "minecraft:ender_pearl",
      D: "minecraft:diamond",
    },
    result: {
      id: "minecraft:item_frame",
      count: 2,
      components: {
        "minecraft:entity_data": {
          id: "minecraft:item_frame",
          Tags: ["tc.place"],
          Invisible: true,
          Fixed: true,
          Invulnerable: true,
        },
        "minecraft:item_model": "tc:teleport_chamber",
        "minecraft:item_name": { text: "Teleport Chamber", color: "light_purple" },
        "minecraft:lore": [
          { text: "Place 2+ to link them.", color: "gray", italic: false },
          { text: "Stand on top + hold sneak to warp.", color: "gray", italic: false },
        ],
      },
    },
  });
}

/* ── Functions ──────────────────────────────────────────────────────────── */

function functions(cfg: ChamberConfig): Record<string, string> {
  const cooldownTicks = Math.max(0, Math.round(cfg.cooldownSeconds * TPS));
  const range = Math.max(1, Math.round(cfg.maxRange));
  const xp = Math.max(0, Math.round(cfg.xpCost));

  return {
    load: lines(
      "scoreboard objectives add tc.id dummy",
      "scoreboard objectives add tc.tmp dummy",
      "scoreboard objectives add tc.charge dummy",
      "scoreboard objectives add tc.lock dummy",
      "scoreboard objectives add tc.cd dummy",
      `scoreboard players set #r2 tc.tmp ${range * range}`,
      "execute unless data storage tc:net chambers run data modify storage tc:net chambers set value []",
      `tellraw @a [{text:"[Teleport Chamber] ",color:"light_purple"},{text:"loaded. ",color:"gray"},{text:"/function tc:give",color:"aqua"},{text:" for chambers.",color:"gray"}]`,
    ),

    tick: lines(
      "execute as @e[type=minecraft:item_frame,tag=tc.place] at @s run function tc:place",
      `execute as @e[type=minecraft:item_display,tag=tc.chamber] at @s unless block ~ ~ ~ ${BASE_BLOCK} run function tc:broken`,
      "scoreboard players remove @a[scores={tc.cd=1..}] tc.cd 1",
      "execute as @a[gamemode=!spectator] at @s run function tc:player",
      "scoreboard players add #ambient tc.tmp 1",
      "execute if score #ambient tc.tmp matches 10.. run function tc:ambient",
    ),

    ambient: lines(
      "scoreboard players set #ambient tc.tmp 0",
      "execute at @e[type=minecraft:item_display,tag=tc.chamber] if entity @a[distance=..24] run particle minecraft:portal ~ ~0.7 ~ 0.25 0.1 0.25 0.4 3",
    ),

    give: lines(`give @s ${GIVE_ITEM} 2`),

    list: lines(
      `tellraw @s [{text:"[Teleport Chamber] ",color:"light_purple"},{text:"network: ",color:"gray"},{storage:"tc:net",nbt:"chambers",color:"white"}]`,
    ),

    /* Item frame was just placed → turn it into a chamber. */
    place: lines(
      "execute align xyz positioned ~0.5 ~0.5 ~0.5 run function tc:place_at",
    ),

    place_at: lines(
      "kill @s",
      `setblock ~ ~ ~ ${BASE_BLOCK}`,
      `summon minecraft:item_display ~ ~ ~ {Tags:["tc.chamber","tc.new"],item:{id:"minecraft:stone",count:1,components:{"minecraft:item_model":"tc:teleport_chamber"}},item_display:"none",brightness:{sky:15,block:15},view_range:2.0f,transformation:{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[0f,0f,0f],scale:[1.004f,1.004f,1.004f]}}`,
      "scoreboard players add #next tc.id 1",
      "scoreboard players operation @e[type=minecraft:item_display,tag=tc.new,limit=1] tc.id = #next tc.id",
      "data modify storage tc:tmp new set value {}",
      "execute store result storage tc:tmp new.id int 1 run scoreboard players get #next tc.id",
      "data modify storage tc:tmp new.x set from entity @e[type=minecraft:item_display,tag=tc.new,limit=1] Pos[0]",
      "data modify storage tc:tmp new.y set from entity @e[type=minecraft:item_display,tag=tc.new,limit=1] Pos[1]",
      "data modify storage tc:tmp new.z set from entity @e[type=minecraft:item_display,tag=tc.new,limit=1] Pos[2]",
      "execute store result storage tc:tmp new.ix int 1 run data get entity @e[type=minecraft:item_display,tag=tc.new,limit=1] Pos[0]",
      "execute store result storage tc:tmp new.iz int 1 run data get entity @e[type=minecraft:item_display,tag=tc.new,limit=1] Pos[2]",
      'data modify storage tc:tmp new.dim set value "minecraft:overworld"',
      "data modify storage tc:tmp new.dim set from entity @p Dimension",
      "data modify storage tc:net chambers append from storage tc:tmp new",
      "tag @e[type=minecraft:item_display,tag=tc.new] remove tc.new",
      "playsound minecraft:block.respawn_anchor.charge block @a ~ ~ ~ 1 1.4",
      "particle minecraft:reverse_portal ~ ~0.5 ~ 0.3 0.4 0.3 0.05 40",
      `execute store result score #count tc.tmp run data get storage tc:net chambers`,
      `tellraw @a[distance=..8] [{text:"Chamber linked ",color:"light_purple"},{text:"(",color:"dark_gray"},{score:{name:"#count",objective:"tc.tmp"},color:"white"},{text:" in network)",color:"dark_gray"}]`,
    ),

    /* Base block disappeared → drop the chamber item and unlink. */
    broken: lines(
      `kill @e[type=minecraft:item,distance=..2,nbt={Item:{id:"${BASE_BLOCK}"}},sort=nearest,limit=1]`,
      `execute if entity @p[distance=..8,gamemode=!creative] run summon minecraft:item ~ ~ ~ {Item:{id:"minecraft:item_frame",count:1,components:${ITEM_COMPONENTS_SNBT}}}`,
      "execute store result storage tc:tmp rm.id int 1 run scoreboard players get @s tc.id",
      "function tc:unlink with storage tc:tmp rm",
      "playsound minecraft:block.respawn_anchor.deplete block @a ~ ~ ~ 1 1",
      `tellraw @a[distance=..8] {text:"Chamber unlinked",color:"gray"}`,
      "kill @s",
    ),

    unlink: lines("$data remove storage tc:net chambers[{id:$(id)}]"),

    /* Per-player logic: stand on chamber + hold sneak to charge. */
    player: lines(
      "execute positioned ~ ~-0.5 ~ store result score #on tc.tmp if entity @e[type=minecraft:item_display,tag=tc.chamber,distance=..0.85]",
      "execute if score #on tc.tmp matches 0 run scoreboard players set @s tc.charge 0",
      "execute if score #on tc.tmp matches 0 run return run scoreboard players set @s tc.lock 0",
      "execute unless predicate tc:sneaking run scoreboard players set @s tc.charge 0",
      "execute unless predicate tc:sneaking run scoreboard players set @s tc.lock 0",
      `execute unless predicate tc:sneaking run return run title @s actionbar [{text:"Hold ",color:"gray"},{text:"sneak",color:"white"},{text:" to teleport",color:"gray"}]`,
      "execute if score @s tc.lock matches 1 run return 0",
      `execute if score @s tc.cd matches 1.. run return run title @s actionbar {text:"Recharging…",color:"red"}`,
      "scoreboard players add @s tc.charge 1",
      "particle minecraft:portal ~ ~1 ~ 0.3 0.6 0.3 0.6 4",
      `execute if score @s tc.charge matches ..4 run title @s actionbar {text:"Charging [▮▯▯▯▯]",color:"light_purple"}`,
      `execute if score @s tc.charge matches 5..8 run title @s actionbar {text:"Charging [▮▮▯▯▯]",color:"light_purple"}`,
      `execute if score @s tc.charge matches 9..12 run title @s actionbar {text:"Charging [▮▮▮▯▯]",color:"light_purple"}`,
      `execute if score @s tc.charge matches 13..16 run title @s actionbar {text:"Charging [▮▮▮▮▯]",color:"light_purple"}`,
      `execute if score @s tc.charge matches 17.. run title @s actionbar {text:"Charging [▮▮▮▮▮]",color:"light_purple"}`,
      `execute if score @s tc.charge matches ${CHARGE_TICKS}.. run function tc:warp`,
    ),

    warp: lines(
      "scoreboard players set @s tc.charge 0",
      "scoreboard players set @s tc.lock 1",
      "execute positioned ~ ~-0.5 ~ run scoreboard players operation #orig tc.id = @e[type=minecraft:item_display,tag=tc.chamber,distance=..0.85,sort=nearest,limit=1] tc.id",
      "scoreboard players operation #cur tc.id = #orig tc.id",
      "data modify storage tc:tmp curdim set from entity @s Dimension",
      "execute store result score #px tc.tmp run data get entity @s Pos[0]",
      "execute store result score #pz tc.tmp run data get entity @s Pos[2]",
      "scoreboard players set #best tc.id 2147483647",
      "data remove storage tc:tmp target",
      "data modify storage tc:tmp list set from storage tc:net chambers",
      "function tc:find",
      "execute if score #best tc.id matches 2147483647 run function tc:find_wrap",
      `execute if score #best tc.id matches 2147483647 run return run title @s actionbar {text:"No linked chamber in range",color:"red"}`,
      xp > 0 &&
        `execute unless entity @s[level=${xp}..] run return run title @s actionbar {text:"Need ${xp} XP level${xp === 1 ? "" : "s"} to warp",color:"red"}`,
      xp > 0 && `xp add @s -${xp} levels`,
      "particle minecraft:reverse_portal ~ ~1 ~ 0.3 0.8 0.3 0.1 60",
      "playsound minecraft:entity.enderman.teleport player @a ~ ~ ~ 1 0.8",
      "function tc:tp with storage tc:tmp target",
      "execute at @s run particle minecraft:reverse_portal ~ ~1 ~ 0.3 0.8 0.3 0.1 60",
      "execute at @s run playsound minecraft:entity.enderman.teleport player @a ~ ~ ~ 1 1.2",
      `title @s actionbar {text:"Warped!",color:"aqua"}`,
      `scoreboard players set @s tc.cd ${cooldownTicks}`,
    ),

    find_wrap: lines(
      "scoreboard players set #cur tc.id -1",
      "data modify storage tc:tmp list set from storage tc:net chambers",
      "function tc:find",
    ),

    /* Recursive scan: smallest chamber id greater than #cur (excluding origin). */
    find: lines(
      "execute unless data storage tc:tmp list[0] run return 0",
      "execute store result score #id tc.tmp run data get storage tc:tmp list[0].id",
      "scoreboard players set #ok tc.tmp 1",
      "execute if score #id tc.tmp = #orig tc.id run scoreboard players set #ok tc.tmp 0",
      "execute unless score #id tc.tmp > #cur tc.id run scoreboard players set #ok tc.tmp 0",
      "execute unless score #id tc.tmp < #best tc.id run scoreboard players set #ok tc.tmp 0",
      "execute if score #ok tc.tmp matches 1 run function tc:check",
      "data remove storage tc:tmp list[0]",
      "function tc:find",
    ),

    check: lines(
      "data modify storage tc:tmp cmp set from storage tc:tmp curdim",
      "execute store success score #diff tc.tmp run data modify storage tc:tmp cmp set from storage tc:tmp list[0].dim",
      !cfg.allowCrossDimension && "execute if score #diff tc.tmp matches 1 run return 0",
      "execute if score #diff tc.tmp matches 0 run function tc:range",
      "execute if score #ok tc.tmp matches 0 run return 0",
      "scoreboard players operation #best tc.id = #id tc.tmp",
      "data modify storage tc:tmp target set from storage tc:tmp list[0]",
    ),

    range: lines(
      "execute store result score #dx tc.tmp run data get storage tc:tmp list[0].ix",
      "execute store result score #dz tc.tmp run data get storage tc:tmp list[0].iz",
      "scoreboard players operation #dx tc.tmp -= #px tc.tmp",
      "scoreboard players operation #dz tc.tmp -= #pz tc.tmp",
      "scoreboard players operation #dx tc.tmp *= #dx tc.tmp",
      "scoreboard players operation #dz tc.tmp *= #dz tc.tmp",
      "scoreboard players operation #dx tc.tmp += #dz tc.tmp",
      "execute if score #dx tc.tmp > #r2 tc.tmp run scoreboard players set #ok tc.tmp 0",
    ),

    tp: lines("$execute in $(dim) positioned $(x) $(y) $(z) run tp @s ~ ~0.51 ~"),

    uninstall: lines(
      "kill @e[type=minecraft:item_display,tag=tc.chamber]",
      "data remove storage tc:net chambers",
      "scoreboard objectives remove tc.id",
      "scoreboard objectives remove tc.tmp",
      "scoreboard objectives remove tc.charge",
      "scoreboard objectives remove tc.lock",
      "scoreboard objectives remove tc.cd",
      `tellraw @s {text:"Teleport Chamber data removed. Now disable the pack.",color:"gray"}`,
    ),
  };
}

/* ── Builders ───────────────────────────────────────────────────────────── */

/** Build the Java data pack zip (drop into the world's datapacks folder). */
export async function buildJavaDataPack(cfg: ChamberConfig): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    "pack.mcmeta",
    json({
      pack: {
        description: `${cfg.packName} — ${cfg.description}`,
        min_format: DATA_FORMAT,
        max_format: DATA_FORMAT,
      },
    }),
  );
  zip.file("pack.png", await canvasToPngBytes(renderPackIcon(cfg.hue)));

  zip.file("data/minecraft/tags/function/load.json", json({ values: ["tc:load"] }));
  zip.file("data/minecraft/tags/function/tick.json", json({ values: ["tc:tick"] }));
  zip.file(
    "data/tc/predicate/sneaking.json",
    json({
      condition: "minecraft:entity_properties",
      entity: "this",
      predicate: { flags: { is_sneaking: true } },
    }),
  );
  for (const [name, body] of Object.entries(functions(cfg))) {
    zip.file(`data/tc/function/${name}.mcfunction`, body);
  }
  if (cfg.includeCraftingRecipe) {
    zip.file("data/tc/recipe/teleport_chamber.json", recipeJson());
  }
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** Build the Java resource pack zip (chamber texture + item model). */
export async function buildJavaResourcePack(cfg: ChamberConfig): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    "pack.mcmeta",
    json({
      pack: {
        description: `${cfg.packName} textures`,
        min_format: RESOURCE_FORMAT,
        max_format: RESOURCE_FORMAT,
      },
    }),
  );
  zip.file("pack.png", await canvasToPngBytes(renderPackIcon(cfg.hue)));
  zip.file(
    "assets/tc/items/teleport_chamber.json",
    json({ model: { type: "minecraft:model", model: "tc:block/teleport_chamber" } }),
  );
  zip.file(
    "assets/tc/models/block/teleport_chamber.json",
    json({ parent: "minecraft:block/cube_all", textures: { all: "tc:block/teleport_chamber" } }),
  );
  zip.file(
    "assets/tc/textures/block/teleport_chamber.png",
    await canvasToPngBytes(renderTextureCanvas(cfg.hue)),
  );
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** File names used for the two Java downloads. */
export function javaFileNames(cfg: ChamberConfig): { dataPack: string; resourcePack: string } {
  const base = sanitize(cfg.packName);
  return { dataPack: `${base}_DataPack.zip`, resourcePack: `${base}_ResourcePack.zip` };
}

/** Trigger a browser download of a blob with an explicit file name. */
export function downloadNamed(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** The files contained in the Java packs, for the UI file tree. */
export function javaFileTree(cfg: ChamberConfig): Array<{ dir: string; files: string[] }> {
  const names = javaFileNames(cfg);
  return [
    {
      dir: names.dataPack,
      files: [
        "pack.mcmeta",
        "pack.png",
        "data/minecraft/tags/function/{load,tick}.json",
        "data/tc/predicate/sneaking.json",
        `data/tc/function/*.mcfunction (${Object.keys(functions(cfg)).length})`,
        ...(cfg.includeCraftingRecipe ? ["data/tc/recipe/teleport_chamber.json"] : []),
      ],
    },
    {
      dir: names.resourcePack,
      files: [
        "pack.mcmeta",
        "pack.png",
        "assets/tc/items/teleport_chamber.json",
        "assets/tc/models/block/teleport_chamber.json",
        "assets/tc/textures/block/teleport_chamber.png",
      ],
    },
  ];
}

/** Exposed for tests / debugging. */
export const __javaInternals = { functions, GIVE_ITEM };
