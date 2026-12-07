import { createFileRoute } from "@tanstack/react-router";

// Endpoint público chamado pela Shopify após o consentimento (GET browser redirect).
// A lógica vive em um módulo .server.ts carregado dinamicamente — route files
// vão para o bundle do client; o handler server é removido no build do cliente.
export const Route = createFileRoute("/api/shopify/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleShopifyCallback } = await import("@/lib/shopify/oauth.server");
        return handleShopifyCallback(request);
      },
    },
  },
});
