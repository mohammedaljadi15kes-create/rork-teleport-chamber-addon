import { createFileRoute } from "@tanstack/react-router";

import { seo } from "@/lib/seo";
import Index from "@/pages/Index";

export const Route = createFileRoute("/")({
  component: Index,
  // seo comes from src/lib/seo.ts, which the root route already loads statically.
  head: (ctx) =>
    seo(ctx, {
      title: "Teleport Chamber — Addon Studio for Minecraft Bedrock",
      description:
        "Design and generate a Teleport Chamber addon (.mcaddon) for Minecraft Bedrock / Pocket Edition — custom block, script and crafting recipe included.",
    }),
});
