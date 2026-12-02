import { createFileRoute } from "@tanstack/react-router";

import Index from "@/pages/Index";

export const Route = createFileRoute("/")({
  component: Index,
  head: (ctx) =>
    // Imported lazily to keep the route file thin; seo comes from src/lib/seo.ts.
    import("@/lib/seo").then(({ seo }) =>
      seo(ctx, {
        title: "Teleport Chamber — Addon Studio for Minecraft Bedrock",
        description:
          "Design and generate a Teleport Chamber addon (.mcaddon) for Minecraft Bedrock / Pocket Edition — custom block, script and crafting recipe included.",
      }),
    ),
});
