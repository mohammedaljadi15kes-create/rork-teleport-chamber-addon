import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDownToLine,
  Blocks,
  Boxes,
  Download,
  FileArchive,
  FileCode2,
  FileJson,
  FileImage,
  Hammer,
  Layers,
  Loader2,
  PackageOpen,
  Rocket,
  Smartphone,
  Sparkles,
  Wand2,
} from "lucide-react";

import { BlockPreview } from "@/components/BlockPreview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  buildAddon,
  BLOCK_ID,
  DEFAULT_CONFIG,
  downloadBlob,
  packFileTree,
  type ChamberConfig,
} from "@/lib/addon/generate";
import {
  buildJavaDataPack,
  buildJavaResourcePack,
  downloadNamed,
  javaFileNames,
  javaFileTree,
} from "@/lib/addon/java";

const STORAGE_KEY = "teleport-chamber-config-v1";
const PLATFORM_KEY = "teleport-chamber-platform-v1";

type Platform = "java" | "bedrock";

const PLATFORMS: Array<{ id: Platform; title: string; sub: string }> = [
  { id: "java", title: "Java · Fabric", sub: "26.x · PC / Mac / Linux" },
  { id: "bedrock", title: "Bedrock · PE", sub: "Phones, consoles, Win10+" },
];

const JAVA_STEPS: string[] = [
  "Download both zips below (data pack + resource pack). Don't unzip them.",
  "Put the Resource Pack zip in your Fabric instance's resourcepacks folder, then enable it in Options → Resource Packs.",
  "Put the Data Pack zip in saves/<your world>/datapacks (or pick it under Data Packs when creating a world), then run /reload.",
  "Craft chambers (makes 2) or run /function tc:give, and place them on any surface — they turn into glowing chambers and auto-link.",
  "Stand on a chamber and hold sneak for 1 second to warp to the next one. Break it to unlink.",
];

const BEDROCK_STEPS: string[] = [
  "Download the .mcaddon file below.",
  "Open it on your device — Minecraft launches and imports both packs.",
  "In your world settings, activate the behavior pack (resources activate with it).",
  "Craft or /give yourself 2+ chambers (tc:teleport_chamber) and place them anywhere — they auto-link.",
  "Stand on a chamber and hold sneak for 1 second (or just tap the chamber) to warp to the next one.",
];

const PORTAL_PRESETS: Array<{ name: string; hue: number }> = [
  { name: "End Violet", hue: 265 },
  { name: "Soul Cyan", hue: 188 },
  { name: "Ectoplasm", hue: 140 },
  { name: "Nether Crimson", hue: 350 },
  { name: "Molten Gold", hue: 42 },
];

const RECIPE_GRID: Array<Array<{ item: string; label: string } | null>> = [
  [
    { item: "minecraft:obsidian", label: "Obsidian" },
    { item: "minecraft:ender_pearl", label: "Ender Pearl" },
    { item: "minecraft:obsidian", label: "Obsidian" },
  ],
  [
    { item: "minecraft:ender_pearl", label: "Ender Pearl" },
    { item: "minecraft:diamond", label: "Diamond" },
    { item: "minecraft:ender_pearl", label: "Ender Pearl" },
  ],
  [
    { item: "minecraft:obsidian", label: "Obsidian" },
    { item: "minecraft:ender_pearl", label: "Ender Pearl" },
    { item: "minecraft:obsidian", label: "Obsidian" },
  ],
];

const ITEM_STYLES: Record<string, string> = {
  "minecraft:obsidian": "bg-[#17091f] text-purple-200/80",
  "minecraft:ender_pearl": "bg-[#0b2b25] text-emerald-200/80",
  "minecraft:diamond": "bg-[#0a2a3a] text-cyan-200/80",
};

function randomUuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function freshUuids(): ChamberConfig["uuids"] {
  return {
    bpHeader: randomUuid(),
    bpData: randomUuid(),
    bpScript: randomUuid(),
    rpHeader: randomUuid(),
    rpModule: randomUuid(),
  };
}

/* ── Small building blocks ──────────────────────────────────────────────── */

function SectionTitle({
  icon,
  title,
  hint,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
}) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <div className="slot-panel mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center text-primary">
        {icon}
      </div>
      <div>
        <h2 className="font-pixel text-[13px] uppercase tracking-wide text-foreground">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

function RuleSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-sm text-foreground/90">{label}</span>
        <span className="font-pixel text-[11px] text-primary">
          {value}
          {unit}
        </span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(vals: number[]) => onChange(vals[0] ?? min)}
      />
    </div>
  );
}

function RuleToggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="slot-panel flex items-center justify-between gap-4 p-3">
      <div>
        <div className="text-sm text-foreground/90">{label}</div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function FileIcon({ name }: { name: string }) {
  if (name.endsWith("/")) return <Boxes className="h-3.5 w-3.5 text-primary/80" />;
  if (name.endsWith(".json")) return <FileJson className="h-3.5 w-3.5 text-amber-300/80" />;
  if (name.endsWith(".zip")) return <FileArchive className="h-3.5 w-3.5 text-primary/80" />;
  if (name.endsWith(".js") || name.includes(".mcfunction")) return <FileCode2 className="h-3.5 w-3.5 text-emerald-300/80" />;
  return <FileImage className="h-3.5 w-3.5 text-cyan-300/80" />;
}

/* ── Page ───────────────────────────────────────────────────────────────── */

export default function Index() {
  const [config, setConfig] = useState<ChamberConfig>(() => ({
    ...DEFAULT_CONFIG,
    uuids: freshUuids(),
  }));
  const [platform, setPlatform] = useState<Platform>("java");
  const [isBuilding, setIsBuilding] = useState(false);
  const isJava = platform === "java";

  // The page renders on the server first, where there is no localStorage: load the saved
  // config after mount, then persist every later change.
  const hydrated = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ChamberConfig>;
        setConfig({ ...DEFAULT_CONFIG, ...parsed, uuids: parsed.uuids ?? freshUuids() });
      }
      if (localStorage.getItem(PLATFORM_KEY) === "bedrock") setPlatform("bedrock");
    } catch {
      // Corrupt storage: keep the defaults.
    }
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (!hydrated.current) return;
    localStorage.setItem(PLATFORM_KEY, platform);
  }, [platform]);

  const update = useCallback(
    (patch: Partial<ChamberConfig>) => setConfig((c) => ({ ...c, ...patch })),
    [],
  );

  const fileTree = useMemo(
    () => (isJava ? javaFileTree(config) : packFileTree(config)),
    [config, isJava],
  );
  const javaNames = useMemo(() => javaFileNames(config), [config]);

  const handleJavaDownload = useCallback(
    async (kind: "data" | "resource") => {
      setIsBuilding(true);
      try {
        if (kind === "data") {
          downloadNamed(await buildJavaDataPack(config), javaNames.dataPack);
          toast.success("Data pack ready", {
            description: `${javaNames.dataPack} → saves/<world>/datapacks`,
          });
        } else {
          downloadNamed(await buildJavaResourcePack(config), javaNames.resourcePack);
          toast.success("Resource pack ready", {
            description: `${javaNames.resourcePack} → .minecraft/resourcepacks`,
          });
        }
      } catch {
        toast.error("Failed to build pack", { description: "Please try again." });
      } finally {
        setIsBuilding(false);
      }
    },
    [config, javaNames],
  );

  const handleDownload = useCallback(async () => {
    setIsBuilding(true);
    try {
      const blob = await buildAddon(config);
      downloadBlob(blob, config.packName);
      toast.success("Addon packed!", {
        description: `${config.packName}.mcaddon — open it to import into Minecraft.`,
      });
    } catch {
      toast.error("Failed to build addon", {
        description: "Please try again.",
      });
    } finally {
      setIsBuilding(false);
    }
  }, [config]);

  return (
    <div className="min-h-screen pb-32">
      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-border/70 bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Blocks className="h-5 w-5 text-primary" />
            <span className="font-pixel text-[13px] tracking-wide">CHAMBER&nbsp;STUDIO</span>
          </div>
          <Badge variant="outline" className="font-pixel text-[9px] text-accent">
            {isJava ? "JAVA 26.2 · FABRIC" : "BEDROCK 26.X"}
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4">
        {/* Hero */}
        <section className="flex flex-col items-center pb-10 pt-10 text-center sm:flex-row sm:gap-8 sm:pt-14 sm:text-left">
          <div className="animate-float shrink-0">
            <BlockPreview hue={config.hue} className="h-28 w-28 sm:h-36 sm:w-36" />
          </div>
          <div className="mt-8 sm:mt-0">
            <h1 className="font-pixel text-2xl leading-snug text-glow-violet sm:text-3xl">
              Teleport Chamber
            </h1>
            <p className="mt-1 font-pixel text-[10px] uppercase tracking-widest text-accent">
              Chamber Studio · {isJava ? "Java Edition" : "Pocket Edition"}
            </p>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
              {isJava ? (
                <>
                  Tune your chamber and grab a{" "}
                  <span className="text-foreground">data pack + resource pack</span> — no mods
                  needed, runs on vanilla and Fabric 26.x with an auto-linking chamber network.
                </>
              ) : (
                <>
                  Tune your chamber, hit download, and open the{" "}
                  <span className="text-foreground">.mcaddon</span> on your device — Minecraft
                  imports everything: custom block, auto-linking network and crafting recipe.
                </>
              )}
            </p>
          </div>
        </section>

        {/* Platform */}
        <section className="mb-8">
          <SectionTitle
            icon={<Blocks className="h-4 w-4" />}
            title="Edition"
            hint="Fabric = Java Edition. Bedrock addons don't load on Java, and vice versa."
          />
          <div className="grid grid-cols-2 gap-3">
            {PLATFORMS.map((p) => {
              const selected = platform === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setPlatform(p.id)}
                  className={`slot-panel p-3 text-left transition-transform active:scale-[0.97] ${
                    selected ? "outline outline-2 outline-offset-0 outline-primary" : "opacity-70"
                  }`}
                >
                  <div className="font-pixel text-[12px] text-foreground">{p.title}</div>
                  <div className="mt-1 text-[11px] text-muted-foreground">{p.sub}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Identity */}
        <section className="mb-8">
          <SectionTitle
            icon={<Wand2 className="h-4 w-4" />}
            title="Pack Identity"
            hint="How the addon shows up in Minecraft's pack list."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs text-muted-foreground">Pack name</span>
              <Input
                value={config.packName}
                maxLength={32}
                onChange={(e) => update({ packName: e.target.value })}
                className="font-pixel text-[12px]"
                placeholder="Teleport Chamber"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs text-muted-foreground">Description</span>
              <Input
                value={config.description}
                maxLength={80}
                onChange={(e) => update({ description: e.target.value })}
                className="text-xs"
                placeholder="Place linked chambers and warp across your world."
              />
            </label>
          </div>
        </section>

        {/* Portal look */}
        <section className="mb-8">
          <SectionTitle
            icon={<Sparkles className="h-4 w-4" />}
            title="Portal Core"
            hint="The chamber texture is generated pixel-by-pixel and baked into the pack."
          />
          <div className="flex flex-wrap gap-2.5">
            {PORTAL_PRESETS.map((preset) => {
              const selected = Math.abs(config.hue - preset.hue) < 4;
              return (
                <button
                  key={preset.name}
                  onClick={() => update({ hue: preset.hue })}
                  className={`slot-panel flex items-center gap-2 px-3 py-2 text-xs transition-transform active:scale-95 ${
                    selected ? "outline outline-2 outline-offset-0 outline-primary" : ""
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full"
                    style={{
                      background: `hsl(${preset.hue} 85% 60%)`,
                      boxShadow: `0 0 10px hsla(${preset.hue}, 90%, 60%, 0.8)`,
                    }}
                  />
                  {preset.name}
                </button>
              );
            })}
          </div>
        </section>

        {/* Rules */}
        <section className="mb-8">
          <SectionTitle
            icon={<Layers className="h-4 w-4" />}
            title="Chamber Rules"
            hint={isJava ? "Baked into the data pack's functions." : "Baked straight into the pack's script."}
          />
          <div className="grid gap-5 sm:grid-cols-3">
            <RuleSlider
              label="Max range"
              value={config.maxRange}
              min={16}
              max={4096}
              step={16}
              unit=" blocks"
              onChange={(v) => update({ maxRange: v })}
            />
            <RuleSlider
              label="Cooldown"
              value={config.cooldownSeconds}
              min={0}
              max={30}
              unit="s"
              onChange={(v) => update({ cooldownSeconds: v })}
            />
            <RuleSlider
              label="XP cost"
              value={config.xpCost}
              min={0}
              max={10}
              unit=" lv"
              onChange={(v) => update({ xpCost: v })}
            />
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <RuleToggle
              label="Cross-dimension travel"
              hint="Warp between Overworld, Nether and End."
              checked={config.allowCrossDimension}
              onChange={(v) => update({ allowCrossDimension: v })}
            />
            <RuleToggle
              label="Crafting recipe"
              hint="Or survivors must use /give — your call."
              checked={config.includeCraftingRecipe}
              onChange={(v) => update({ includeCraftingRecipe: v })}
            />
          </div>
        </section>

        {/* Recipe */}
        {config.includeCraftingRecipe && (
          <section className="mb-8">
            <SectionTitle
              icon={<Hammer className="h-4 w-4" />}
              title="Recipe"
              hint="Survival-friendly: obsidian frame, ender pearls, a diamond core."
            />
            <div className="slot-panel inline-flex items-center gap-5 p-4">
              <div className="grid grid-cols-3 gap-1">
                {RECIPE_GRID.flat().map((cell, i) => (
                  <div
                    key={i}
                    className={`flex h-10 w-10 items-center justify-center text-[8px] font-semibold leading-none ${
                      ITEM_STYLES[cell?.item ?? ""] ?? "bg-secondary"
                    }`}
                    title={cell?.label}
                  >
                    {cell?.item.split("_")[1]?.slice(0, 3).toUpperCase() ?? ""}
                  </div>
                ))}
              </div>
              <ArrowDownToLine className="h-4 w-4 rotate-[-90deg] text-muted-foreground" />
              <div className="animate-flicker">
                <BlockPreview hue={config.hue} className="h-10 w-10" />
              </div>
            </div>
          </section>
        )}

        {/* Pack contents */}
        <section className="mb-8">
          <SectionTitle
            icon={<FileArchive className="h-4 w-4" />}
            title="Pack Contents"
            hint={
              isJava
                ? "Data pack (logic + recipe) and resource pack (texture + model)."
                : "Two packs in one file — behavior + resources, linked by UUID."
            }
          />
          <div className="slot-panel space-y-2 p-4 text-xs">
            {fileTree.map((group) => (
              <div key={group.dir}>
                <div className="flex items-center gap-2 font-semibold text-foreground/90">
                  <PackageOpen className="h-3.5 w-3.5 text-primary" />
                  {group.dir}
                </div>
                <ul className="ml-5 mt-1 space-y-1">
                  {group.files.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-muted-foreground">
                      <FileIcon name={f} />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="pt-1 text-[11px] text-muted-foreground/70">
              {isJava ? (
                <>
                  give command: <span className="text-accent">/function tc:give</span>
                </>
              ) : (
                <>
                  block id: <span className="text-accent">{BLOCK_ID}</span>
                </>
              )}
            </p>
          </div>
        </section>

        {/* Install steps */}
        <section className="mb-10">
          <SectionTitle
            icon={<Smartphone className="h-4 w-4" />}
            title="Install"
            hint="Takes about thirty seconds."
          />
          <ol className="space-y-2.5 text-sm">
            {(isJava ? JAVA_STEPS : BEDROCK_STEPS).map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="slot-panel flex h-6 w-6 shrink-0 items-center justify-center font-pixel text-[10px] text-primary">
                  {i + 1}
                </span>
                <span className="text-foreground/85">{step}</span>
              </li>
            ))}
          </ol>
        </section>
      </main>

      {/* Sticky download bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="truncate font-pixel text-[11px]">{config.packName || "Untitled"}</div>
            <div className="text-[11px] text-muted-foreground">
              {config.maxRange > 0 && `range ${config.maxRange}`}
              {config.cooldownSeconds > 0 && ` · cd ${config.cooldownSeconds}s`}
              {config.xpCost > 0 && ` · ${config.xpCost} lv`}
              {config.allowCrossDimension ? " · cross-dim" : ""}
            </div>
          </div>
          {isJava ? (
            <div className="flex shrink-0 gap-2">
              <Button
                onClick={() => handleJavaDownload("data")}
                disabled={isBuilding}
                size="lg"
                className="px-3 font-pixel text-[10px] shadow-[0_0_24px_hsla(263,84%,66%,0.45)] transition-transform active:scale-95"
              >
                {isBuilding ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-4 w-4" />
                )}
                DATA PACK
              </Button>
              <Button
                onClick={() => handleJavaDownload("resource")}
                disabled={isBuilding}
                size="lg"
                variant="secondary"
                className="px-3 font-pixel text-[10px] transition-transform active:scale-95"
              >
                <FileImage className="mr-1.5 h-4 w-4" />
                RESOURCES
              </Button>
            </div>
          ) : (
            <Button
              onClick={handleDownload}
              disabled={isBuilding}
              size="lg"
              className="font-pixel text-[11px] shadow-[0_0_24px_hsla(263,84%,66%,0.45)] transition-transform active:scale-95"
            >
              {isBuilding ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              {isBuilding ? "PACKING…" : "DOWNLOAD .MCADDON"}
            </Button>
          )}
        </div>
      </div>

      <footer className="pb-24 pt-4 text-center text-[11px] text-muted-foreground/60">
        <Rocket className="mx-auto mb-2 h-3.5 w-3.5" />
        {isJava
          ? "Java data pack format 107 · resource pack format 88 — Minecraft Java 26.2, vanilla or Fabric."
          : "Works with Minecraft Bedrock 1.21 through 26.x — phones, consoles and Windows."}
      </footer>
    </div>
  );
}
