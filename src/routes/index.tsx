import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/conexoes" });
  },
  head: () => ({
    meta: [
      { title: "Hiddenfy — Vitrine → Checkout" },
      { name: "description", content: "Painel privado de mapeamento de variantes Shopify." },
      { property: "og:title", content: "Hiddenfy — Vitrine → Checkout" },
      { property: "og:description", content: "Painel privado de mapeamento de variantes Shopify." },
    ],
  }),
});
