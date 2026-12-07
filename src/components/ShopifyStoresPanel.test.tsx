import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fns = vi.hoisted(() => ({
  getShopifyStatus: vi.fn(),
  startShopifyConnect: vi.fn(),
  saveShopifyCredentials: vi.fn(),
  disconnectShopify: vi.fn(),
  getVitrineScriptStatus: vi.fn(),
  installVitrineScript: vi.fn(),
  removeVitrineScript: vi.fn(),
  setExitFilter: vi.fn(),
}));
vi.mock("@/lib/shop.functions", () => fns);
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { ShopifyStoresPanel } from "./ShopifyStoresPanel";

const CONN = "11111111-1111-4111-8111-111111111111";

const connectedVitrine = {
  side: "vitrine",
  shop_domain: "vitrine-loja.myshopify.com",
  currency: "BRL",
  scopes: "read_products,read_themes,write_themes",
  status: "connected",
  last_error: null,
  connected_at: "2026-10-01T12:00:00.000Z",
  token_expires_at: null,
  auth_mode: "credentials",
  client_id: "abcdef1234567890",
  script_theme_id: "gid://shopify/OnlineStoreTheme/1",
  script_theme_name: "Dawn",
  script_installed_at: "2026-10-01T12:05:00.000Z",
};

const scriptInstalled = {
  available: true,
  themeId: "gid://shopify/OnlineStoreTheme/1",
  themeName: "Dawn",
  installed: true,
  installedThemeId: "gid://shopify/OnlineStoreTheme/1",
  installedThemeName: "Dawn",
  installedAt: "2026-10-01T12:05:00.000Z",
  themeChanged: false,
  exitFilterInstalled: false,
  exitFilterHosts: ["checkout.minhaloja.com"],
};

function renderPanel(onRedirect = vi.fn(), exitFilter = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ShopifyStoresPanel
        connectionId={CONN}
        vitrineDomain="minhavitrine.com.br"
        checkoutDomain="checkout-loja.myshopify.com"
        exitFilter={exitFilter}
        onRedirect={onRedirect}
      />
    </QueryClientProvider>,
  );
  return { onRedirect };
}

const card = (side: "vitrine" | "checkout") => within(screen.getByTestId(`shopify-store-${side}`));
const scriptBlock = () => within(screen.getByTestId("vitrine-script"));

beforeEach(() => {
  Object.values(fns).forEach((f) => f.mockReset());
  toastMock.success.mockReset();
  toastMock.error.mockReset();
  fns.getVitrineScriptStatus.mockResolvedValue(scriptInstalled);
});

describe("ShopifyStoresPanel", () => {
  it("sem lojas: ambos os lados não conectados, em modo público, com botão Conectar", async () => {
    fns.getShopifyStatus.mockResolvedValue([]);
    renderPanel();
    for (const side of ["vitrine", "checkout"] as const) {
      expect(await card(side).findByText("Não conectada")).toBeInTheDocument();
      expect(card(side).getByText(/products\.json \(modo público\)/)).toBeInTheDocument();
      expect(card(side).getByRole("button", { name: "Conectar" })).toBeInTheDocument();
    }
    expect(
      card("vitrine").getByText("Domínio da conexão: minhavitrine.com.br"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("vitrine-script")).not.toBeInTheDocument();
    expect(fns.getShopifyStatus).toHaveBeenCalledWith({ data: { connection_id: CONN } });
  });

  it("Conectar abre o modal “Adicionar loja” já no lado certo", async () => {
    fns.getShopifyStatus.mockResolvedValue([]);
    renderPanel();
    fireEvent.click(await card("checkout").findByRole("button", { name: "Conectar" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Adicionar loja")).toBeInTheDocument();
    expect(dialog.getByRole("radio", { name: "Checkout" })).toHaveAttribute("aria-checked", "true");
    expect(dialog.getByLabelText("Domínio Shopify")).toHaveValue("checkout-loja");
  });

  it("loja conectada por credenciais: dados da loja, modo, ações e script instalado", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    renderPanel();
    const vitrine = card("vitrine");
    expect(await vitrine.findByText("vitrine-loja.myshopify.com")).toBeInTheDocument();
    expect(vitrine.getByText("Conectada")).toBeInTheDocument();
    expect(vitrine.getByText(/App do lojista/)).toBeInTheDocument();
    expect(vitrine.getByText(/Client ID abcdef12…/)).toBeInTheDocument();
    expect(vitrine.getByText("BRL")).toBeInTheDocument();
    expect(vitrine.getByText("read_products, read_themes, write_themes")).toBeInTheDocument();
    expect(vitrine.getByText("Sync via Shopify Admin API")).toBeInTheDocument();
    for (const name of ["Reconectar", "Trocar credenciais", "Desconectar"]) {
      expect(vitrine.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(await scriptBlock().findByText("Script instalado")).toBeInTheDocument();
    expect(scriptBlock().getByText("Dawn")).toBeInTheDocument();
    expect(scriptBlock().getByRole("button", { name: "Reinstalar script" })).toBeInTheDocument();
    expect(scriptBlock().getByRole("button", { name: "Remover script" })).toBeInTheDocument();
    expect(fns.getVitrineScriptStatus).toHaveBeenCalledWith({ data: { connection_id: CONN } });
    // O checkout continua independente e sem bloco de script.
    expect(card("checkout").getByText("Não conectada")).toBeInTheDocument();
  });

  it("checkout conectado não mostra bloco de script", async () => {
    fns.getShopifyStatus.mockResolvedValue([
      { ...connectedVitrine, side: "checkout", scopes: "read_products" },
    ]);
    renderPanel();
    expect(await card("checkout").findByText("vitrine-loja.myshopify.com")).toBeInTheDocument();
    expect(screen.queryByTestId("vitrine-script")).not.toBeInTheDocument();
    expect(fns.getVitrineScriptStatus).not.toHaveBeenCalled();
  });

  it("filtro de saída: liga o switch e persiste com setExitFilter(enabled=true)", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.setExitFilter.mockResolvedValue({
      themeId: "gid://shopify/OnlineStoreTheme/1",
      themeName: "Dawn",
      exitFilterInstalled: true,
      layoutChanged: true,
      enabled: true,
    });
    renderPanel();
    await screen.findByTestId("vitrine-script");
    const toggle = await scriptBlock().findByRole("switch");
    // Estado inicial: reflete a preferência persistida (filtro desligado).
    expect(toggle).toHaveAttribute("data-state", "unchecked");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(fns.setExitFilter).toHaveBeenCalledWith({
        data: { connection_id: CONN, enabled: true },
      }),
    );
    await waitFor(() => expect(toggle).toHaveAttribute("data-state", "checked"));
    expect(toastMock.success).toHaveBeenCalledWith(
      expect.stringMatching(/filtro de saída ativado/i),
    );
  });

  it("filtro de saída: desliga o switch e persiste com setExitFilter(enabled=false)", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.getVitrineScriptStatus.mockResolvedValue({
      ...scriptInstalled,
      exitFilterInstalled: true,
    });
    fns.setExitFilter.mockResolvedValue({
      themeId: "gid://shopify/OnlineStoreTheme/1",
      themeName: "Dawn",
      exitFilterInstalled: false,
      layoutChanged: true,
      enabled: false,
    });
    renderPanel(vi.fn(), true);
    await screen.findByTestId("vitrine-script");
    const toggle = await scriptBlock().findByRole("switch");
    // Preferência persistida ligada -> switch marcado.
    expect(toggle).toHaveAttribute("data-state", "checked");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(fns.setExitFilter).toHaveBeenCalledWith({
        data: { connection_id: CONN, enabled: false },
      }),
    );
    await waitFor(() => expect(toggle).toHaveAttribute("data-state", "unchecked"));
    expect(toastMock.success).toHaveBeenCalledWith(
      expect.stringMatching(/filtro de saída desativado/i),
    );
  });

  it("filtro de saída: falha ao persistir reverte o switch e mostra o erro", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.setExitFilter.mockRejectedValue(new Error("sem permissão de tema"));
    renderPanel();
    await screen.findByTestId("vitrine-script");
    const toggle = await scriptBlock().findByRole("switch");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "sem permissão de tema",
        expect.objectContaining({ duration: 12000 }),
      ),
    );
    await waitFor(() => expect(toggle).toHaveAttribute("data-state", "unchecked"));
  });

  it("filtro de saída: preferência e estado do tema divergentes são sinalizados", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.getVitrineScriptStatus.mockResolvedValue({
      ...scriptInstalled,
      exitFilterInstalled: false,
    });
    renderPanel(vi.fn(), true);
    await screen.findByTestId("vitrine-script");
    expect(
      await scriptBlock().findByText(/Preferência ativa, mas o filtro ainda não está no tema/),
    ).toBeInTheDocument();
  });

  it("filtro de saída: instalar/reinstalar usa a preferência persistida", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.installVitrineScript.mockResolvedValue({
      themeId: "gid://shopify/OnlineStoreTheme/1",
      themeName: "Dawn",
      layoutChanged: false,
      exitFilter: true,
    });
    renderPanel(vi.fn(), true);
    await screen.findByTestId("vitrine-script");
    fireEvent.click(await scriptBlock().findByRole("button", { name: "Reinstalar script" }));
    await waitFor(() =>
      expect(fns.installVitrineScript).toHaveBeenCalledWith({
        data: { connection_id: CONN, exit_filter: true },
      }),
    );
    expect(toastMock.success).toHaveBeenCalledWith(expect.stringMatching(/filtro de saída/i));
  });

  it("tema trocado: avisa e Reinstalar chama installVitrineScript", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.getVitrineScriptStatus.mockResolvedValue({
      ...scriptInstalled,
      themeId: "gid://shopify/OnlineStoreTheme/2",
      themeName: "Novo Tema",
      installed: false,
      themeChanged: true,
    });
    fns.installVitrineScript.mockResolvedValue({
      themeId: "gid://shopify/OnlineStoreTheme/2",
      themeName: "Novo Tema",
      layoutChanged: true,
    });
    renderPanel();
    await screen.findByTestId("vitrine-script");
    expect(await scriptBlock().findByText("Script não instalado")).toBeInTheDocument();
    expect(scriptBlock().getByText(/O tema publicado mudou \(antes: “Dawn”\)/)).toBeInTheDocument();
    fireEvent.click(scriptBlock().getByRole("button", { name: "Reinstalar script" }));
    await waitFor(() =>
      expect(fns.installVitrineScript).toHaveBeenCalledWith({
        data: { connection_id: CONN, exit_filter: false },
      }),
    );
    expect(toastMock.success).toHaveBeenCalledWith(expect.stringMatching(/“Novo Tema”/));
  });

  it("remover script exige confirmação", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.removeVitrineScript.mockResolvedValue({ themeId: "t", themeName: "Dawn" });
    renderPanel();
    await screen.findByTestId("vitrine-script");
    fireEvent.click(await scriptBlock().findByRole("button", { name: "Remover script" }));
    expect(fns.removeVitrineScript).not.toHaveBeenCalled();
    const dialog = within(await screen.findByRole("alertdialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Remover" }));
    await waitFor(() =>
      expect(fns.removeVitrineScript).toHaveBeenCalledWith({ data: { connection_id: CONN } }),
    );
  });

  it("escopos de tema ausentes: sem bloco de script na vitrine", async () => {
    fns.getShopifyStatus.mockResolvedValue([{ ...connectedVitrine, scopes: "read_products" }]);
    renderPanel();
    expect(await card("vitrine").findByText("vitrine-loja.myshopify.com")).toBeInTheDocument();
    expect(screen.queryByTestId("vitrine-script")).not.toBeInTheDocument();
  });

  it("reautorizar: mostra last_error e o modo público", async () => {
    fns.getShopifyStatus.mockResolvedValue([
      {
        ...connectedVitrine,
        side: "checkout",
        status: "reauthorize",
        last_error: "Não foi possível renovar o token com o Client ID/Secret. Reconecte a loja.",
      },
    ]);
    renderPanel();
    const checkout = card("checkout");
    expect(await checkout.findByText("Reautorizar")).toBeInTheDocument();
    expect(checkout.getByText(/Reconecte a loja/)).toBeInTheDocument();
    expect(checkout.getByText(/products\.json/)).toBeInTheDocument();
  });

  it("falha ao carregar o status: estado indisponível, sem ações", async () => {
    fns.getShopifyStatus.mockRejectedValue(new Error("Unauthorized: Invalid token"));
    renderPanel();
    expect(
      await screen.findByText(
        "Não foi possível carregar o status Shopify: Unauthorized: Invalid token",
      ),
    ).toBeInTheDocument();
    for (const side of ["vitrine", "checkout"] as const) {
      expect(card(side).getByText("Status indisponível")).toBeInTheDocument();
      expect(card(side).queryByText("Não conectada")).not.toBeInTheDocument();
      expect(card(side).queryByText(/products\.json|Admin API/)).not.toBeInTheDocument();
      for (const name of ["Conectar", "Reconectar", "Desconectar"]) {
        expect(card(side).queryByRole("button", { name })).not.toBeInTheDocument();
      }
    }
  });

  it("reconectar (credenciais): reutiliza o secret salvo, sem pedir de novo", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    fns.saveShopifyCredentials.mockResolvedValue({
      shopDomain: "vitrine-loja.myshopify.com",
      currency: "BRL",
      scopes: connectedVitrine.scopes,
      script: { installed: true, themeName: "Dawn" },
    });
    renderPanel();
    fireEvent.click(await card("vitrine").findByRole("button", { name: "Reconectar" }));
    await waitFor(() =>
      expect(fns.saveShopifyCredentials).toHaveBeenCalledWith({
        data: {
          connection_id: CONN,
          side: "vitrine",
          shop: "vitrine-loja.myshopify.com",
          client_id: "abcdef1234567890",
        },
      }),
    );
    expect(toastMock.success).toHaveBeenCalledWith(expect.stringMatching(/reconectada/));
    expect(fns.startShopifyConnect).not.toHaveBeenCalled();
  });

  it("reconectar (OAuth legado): mantém o redirect do app único", async () => {
    fns.getShopifyStatus.mockResolvedValue([
      { ...connectedVitrine, auth_mode: "oauth", client_id: null, scopes: "read_products" },
    ]);
    fns.startShopifyConnect.mockResolvedValue({ url: "https://x/authorize", shop: "x" });
    const { onRedirect } = renderPanel();
    expect(await card("vitrine").findByText("OAuth (app único)")).toBeInTheDocument();
    fireEvent.click(card("vitrine").getByRole("button", { name: "Reconectar" }));
    await waitFor(() => expect(onRedirect).toHaveBeenCalledWith("https://x/authorize"));
    expect(fns.saveShopifyCredentials).not.toHaveBeenCalled();
  });

  it("desconectar: exige confirmação, chama disconnectShopify e atualiza a UI", async () => {
    fns.getShopifyStatus.mockResolvedValueOnce([connectedVitrine]).mockResolvedValue([]);
    fns.disconnectShopify.mockResolvedValue({ disconnected: true, side: "vitrine" });
    renderPanel();
    fireEvent.click(await card("vitrine").findByRole("button", { name: "Desconectar" }));
    expect(fns.disconnectShopify).not.toHaveBeenCalled();

    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/Variantes e matches já sincronizados/)).toBeInTheDocument();
    expect(dialog.getByText(/script já instalado no tema não é removido/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Desconectar" }));

    await waitFor(() =>
      expect(fns.disconnectShopify).toHaveBeenCalledWith({
        data: { connection_id: CONN, side: "vitrine" },
      }),
    );
    expect(await card("vitrine").findByText("Não conectada")).toBeInTheDocument();
    expect(card("vitrine").queryByText("vitrine-loja.myshopify.com")).not.toBeInTheDocument();
    expect(toastMock.success).toHaveBeenCalledWith(expect.stringMatching(/mantidos/));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("cancelar a confirmação não desconecta", async () => {
    fns.getShopifyStatus.mockResolvedValue([connectedVitrine]);
    renderPanel();
    fireEvent.click(await card("vitrine").findByRole("button", { name: "Desconectar" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(fns.disconnectShopify).not.toHaveBeenCalled();
    expect(card("vitrine").getByText("vitrine-loja.myshopify.com")).toBeInTheDocument();
  });
});
