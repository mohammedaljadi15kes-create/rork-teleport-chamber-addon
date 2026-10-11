import JSZip from "jszip";

import { scriptSource } from "./script";
import { canvasToPngBytes, renderPackIcon, renderTextureCanvas } from "./textures";

export interface ChamberConfig {
  packName: string;
  description: string;
  /** Maximum teleport distance in blocks (same-dimension trips). */
  maxRange: number;
  /** Recharge time between teleports, in seconds. */
  cooldownSeconds: number;
  /** XP levels charged per teleport. */
  xpCost: number;
  allowCrossDimension: boolean;
  includeCraftingRecipe: boolean;
  /** Portal hue in degrees. */
  hue: number;
  /** Stable UUIDs so re-generated packs update in-place inside a world. */
  uuids: PackUuids;
}

export interface PackUuids {
  bpHeader: string;
  bpData: string;
  bpScript: string;
  rpHeader: string;
  rpModule: string;
}

export const DEFAULT_CONFIG: ChamberConfig = {
  packName: "Teleport Chamber",
  description: "Place linked chambers and warp across your world.",
  maxRange: 512,
  cooldownSeconds: 3,
  xpCost: 0,
  allowCrossDimension: true,
  includeCraftingRecipe: true,
  hue: 265,
  uuids: {
    bpHeader: "00000000-0000-0000-0000-000000000000",
    bpData: "00000000-0000-0000-0000-000000000000",
    bpScript: "00000000-0000-0000-0000-000000000000",
    rpHeader: "00000000-0000-0000-0000-000000000000",
    rpModule: "00000000-0000-0000-0000-000000000000",
  },
};

const BP_DIR = "TeleportChamber_BP";
const RP_DIR = "TeleportChamber_RP";

/** The chamber block identifier used both by the block definition and the script. */
export const BLOCK_ID = "tc:teleport_chamber";

function sanitizeSegment(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9 _-]/g, "").trim();
  return cleaned.length > 0 ? cleaned : "TeleportChamber";
}

function json(obj: unknown): string {
  return JSON.stringify(obj, null, 2) + "\n";
}

/* ── Behavior pack files ────────────────────────────────────────────────── */

function bpManifest(cfg: ChamberConfig): string {
  return json({
    format_version: 2,
    header: {
      name: `${cfg.packName} [BP]`,
      description: cfg.description,
      uuid: cfg.uuids.bpHeader,
      version: [1, 2, 0],
      min_engine_version: [1, 21, 0],
    },
    modules: [
      { type: "data", uuid: cfg.uuids.bpData, version: [1, 2, 0] },
      {
        type: "script",
        language: "javascript",
        uuid: cfg.uuids.bpScript,
        entry: "scripts/main.js",
        version: [1, 2, 0],
      },
    ],
    dependencies: [
      { module_name: "@minecraft/server", version: "1.11.0" },
      { uuid: cfg.uuids.rpHeader, version: [1, 2, 0] },
    ],
  });
}

function blockDefinition(): string {
  return json({
    format_version: "1.21.0",
    "minecraft:block": {
      description: {
        identifier: BLOCK_ID,
        menu_category: { category: "construction" },
      },
      components: {
        "minecraft:destructible_by_mining": { seconds_to_destroy: 3 },
        "minecraft:destructible_by_explosion": { explosion_resistance: 6 },
        "minecraft:light_emission": 12,
        "minecraft:map_color": "#7C3AED",
        "minecraft:material_instances": {
          "*": { texture: "tc_teleport_chamber", render_method: "opaque" },
        },
      },
    },
  });
}

function recipe(): string {
  return json({
    format_version: "1.21.0",
    "minecraft:recipe_shaped": {
      description: { identifier: "tc:teleport_chamber_recipe" },
      tags: ["crafting_table"],
      pattern: ["OEO", "ECE", "OEO"],
      key: {
        O: { item: "minecraft:obsidian" },
        E: { item: "minecraft:ender_pearl" },
        C: { item: "minecraft:diamond" },
      },
      result: { item: BLOCK_ID },
      unlock: [{ item: "minecraft:ender_pearl" }],
    },
  });
}


/* ── Resource pack files ────────────────────────────────────────────────── */

function rpManifest(cfg: ChamberConfig): string {
  return json({
    format_version: 2,
    header: {
      name: `${cfg.packName} [RP]`,
      description: cfg.description,
      uuid: cfg.uuids.rpHeader,
      version: [1, 2, 0],
      min_engine_version: [1, 21, 0],
    },
    modules: [{ type: "resources", uuid: cfg.uuids.rpModule, version: [1, 2, 0] }],
  });
}

function blocksJson(): string {
  return json({
    format_version: "1.21.0",
    "tc:teleport_chamber": {
      textures: "tc_teleport_chamber",
      sound: "stone",
    },
  });
}

function terrainTexture(): string {
  return json({
    resource_pack_name: "TeleportChamber",
    texture_name: "atlas.terrain",
    padding: 8,
    num_mipmaps: 4,
    texture_data: {
      tc_teleport_chamber: { textures: "textures/blocks/teleport_chamber" },
    },
  });
}

/* ── Assembly ───────────────────────────────────────────────────────────── */

/** Build the complete .mcaddon zip as a downloadable blob. */
export async function buildAddon(cfg: ChamberConfig): Promise<Blob> {
  const zip = new JSZip();

  // Behavior pack
  const bp = zip.folder(BP_DIR);
  if (!bp) throw new Error("zip init failed");
  bp.file("manifest.json", bpManifest(cfg));
  bp.file("pack_icon.png", await canvasToPngBytes(renderPackIcon(cfg.hue)));
  bp.file("blocks/teleport_chamber.json", blockDefinition());
  bp.file("scripts/main.js", scriptSource(cfg, BLOCK_ID));
  if (cfg.includeCraftingRecipe) {
    bp.file("recipes/teleport_chamber.json", recipe());
  }

  // Resource pack
  const rp = zip.folder(RP_DIR);
  if (!rp) throw new Error("zip init failed");
  rp.file("manifest.json", rpManifest(cfg));
  rp.file("pack_icon.png", await canvasToPngBytes(renderPackIcon(cfg.hue)));
  rp.file("blocks.json", blocksJson());
  rp.file("textures/terrain_texture.json", terrainTexture());
  rp.file(
    "textures/blocks/teleport_chamber.png",
    await canvasToPngBytes(renderTextureCanvas(cfg.hue)),
  );

  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** Trigger a browser download of the built addon. */
export function downloadBlob(blob: Blob, packName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${sanitizeSegment(packName)}.mcaddon`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** The files contained in the addon, for the UI file tree. */
export function packFileTree(cfg: ChamberConfig): Array<{ dir: string; files: string[] }> {
  return [
    {
      dir: `${sanitizeSegment(cfg.packName)}.mcaddon`,
      files: [BP_DIR + "/", RP_DIR + "/"],
    },
    {
      dir: BP_DIR,
      files: [
        "manifest.json",
        "pack_icon.png",
        "blocks/teleport_chamber.json",
        "scripts/main.js",
        ...(cfg.includeCraftingRecipe ? ["recipes/teleport_chamber.json"] : []),
      ],
    },
    {
      dir: RP_DIR,
      files: [
        "manifest.json",
        "pack_icon.png",
        "blocks.json",
        "textures/terrain_texture.json",
        "textures/blocks/teleport_chamber.png",
      ],
    },
  ];
}
