import { useEffect, useRef } from "react";
import { toast } from "sonner";

import {
  shopifyConnectedMessage,
  shopifyErrorMessage,
  type ShopifySide,
} from "@/lib/shopify/messages";

export type ShopifyReturnSearch = {
  connected?: ShopifySide;
  shopify_error?: string;
};

// validateSearch das rotas que recebem o redirect do callback OAuth.
export function parseShopifyReturnSearch(search: Record<string, unknown>): ShopifyReturnSearch {
  const out: ShopifyReturnSearch = {};
  const connected = search["connected"];
  if (connected === "vitrine" || connected === "checkout") out.connected = connected;
  const error = search["shopify_error"];
  if (typeof error === "string" && error) out.shopify_error = error;
  return out;
}

// Mostra o toast do retorno do OAuth uma única vez, executa onHandled
// (invalidação de queries) e limpa os search params via clear().
export function useShopifyOAuthReturn(
  search: ShopifyReturnSearch,
  clear: () => void,
  onHandled?: () => void,
) {
  const handled = useRef<string | null>(null);
  const { connected, shopify_error } = search;
  useEffect(() => {
    if (!connected && !shopify_error) return;
    const key = `${connected ?? ""}|${shopify_error ?? ""}`;
    if (handled.current === key) return;
    handled.current = key;
    if (shopify_error) toast.error(shopifyErrorMessage(shopify_error), { duration: 10000 });
    else if (connected) toast.success(shopifyConnectedMessage(connected));
    onHandled?.();
    clear();
  }, [connected, shopify_error, clear, onHandled]);
}
