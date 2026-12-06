import { createFileRoute } from "@tanstack/react-router";
import { SplitPayDemo } from "@/components/split/SplitPayDemo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Adina Split Pay Agent — context-aware card splitting" },
      { name: "description", content: "An AI agent that splits a checkout across debit and credit cards using live Chalk features, then pays with one virtual card." },
      { property: "og:title", content: "Adina Split Pay Agent" },
      { property: "og:description", content: "Let Adina split it: AI + Chalk context to avoid overdrafts at checkout." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SplitPayDemo,
});
