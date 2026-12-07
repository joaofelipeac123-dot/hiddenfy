import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fns = vi.hoisted(() => ({ saveShopifyCredentials: vi.fn() }));
vi.mock("@/lib/shop.functions", () => fns);
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { ShopifyCredentialsDialog } from "./ShopifyCredentialsDialog";

const CONN = "11111111-1111-4111-8111-111111111111";
const domains = { vitrine: "minhavitrine.com.br", checkout: "checkout-loja.myshopify.com" };

function renderDialog(side: "vitrine" | "checkout" = "vitrine") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenChange = vi.fn();
  const onSaved = vi.fn();
  render(
    <QueryClientProvider client={qc}>
      <ShopifyCredentialsDialog
        open
        onOpenChange={onOpenChange}
        connectionId={CONN}
        initialSide={side}
        domains={domains}
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
  return { onOpenChange, onSaved, dialog: within(screen.getByRole("dialog")) };
}

async function fill(dialog: ReturnType<typeof within>, shop: string) {
  fireEvent.change(dialog.getByLabelText("Domínio Shopify"), { target: { value: shop } });
  fireEvent.change(dialog.getByLabelText("Client ID"), { target: { value: "  abc123  " } });
  fireEvent.change(dialog.getByLabelText("Client Secret"), { target: { value: "shh " } });
}

beforeEach(() => {
  fns.saveShopifyCredentials.mockReset();
  toastMock.success.mockReset();
  toastMock.error.mockReset();
});

describe("ShopifyCredentialsDialog", () => {
  it("mostra o guia com os escopos do lado e alterna para Checkout", () => {
    const { dialog } = renderDialog("vitrine");
    expect(dialog.getByText("Adicionar loja")).toBeInTheDocument();
    expect(dialog.getByText("read_products, read_themes, write_themes")).toBeInTheDocument();
    expect(dialog.getByText("Script de redirecionamento no tema")).toBeInTheDocument();
    expect(dialog.getByRole("link", { name: /Abrir Dev Dashboard/ })).toHaveAttribute(
      "href",
      "https://dev.shopify.com/dashboard",
    );

    fireEvent.click(dialog.getByRole("radio", { name: "Checkout" }));
    expect(dialog.getByRole("radio", { name: "Checkout" })).toHaveAttribute("aria-checked", "true");
    expect(dialog.getByText("read_products")).toBeInTheDocument();
    expect(dialog.queryByText("Script de redirecionamento no tema")).not.toBeInTheDocument();
  });

  it("pré-preenche o domínio quando a conexão já é .myshopify.com", () => {
    const { dialog } = renderDialog("checkout");
    expect(dialog.getByLabelText("Domínio Shopify")).toHaveValue("checkout-loja");
    expect(dialog.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("alterna visibilidade do Client Secret", () => {
    const { dialog } = renderDialog();
    const secret = dialog.getByLabelText("Client Secret");
    expect(secret).toHaveAttribute("type", "password");
    fireEvent.click(dialog.getByRole("button", { name: "Mostrar Client Secret" }));
    expect(secret).toHaveAttribute("type", "text");
  });

  it("salvar: normaliza a URL, envia credenciais limpas e fecha", async () => {
    fns.saveShopifyCredentials.mockResolvedValue({
      shopDomain: "minha-loja.myshopify.com",
      currency: "BRL",
      scopes: "read_products,read_themes,write_themes",
      script: { installed: true, themeName: "Dawn" },
    });
    const { dialog, onOpenChange, onSaved } = renderDialog("vitrine");
    await fill(dialog, "https://Minha-Loja.myshopify.com/admin");
    const save = dialog.getByRole("button", { name: "Salvar" });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(fns.saveShopifyCredentials).toHaveBeenCalledWith({
        data: {
          connection_id: CONN,
          side: "vitrine",
          shop: "minha-loja.myshopify.com",
          client_id: "abc123",
          client_secret: "shh",
        },
      }),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("vitrine"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(toastMock.success).toHaveBeenCalledWith(
      "Loja Vitrine conectada: minha-loja.myshopify.com (BRL).",
    );
    expect(toastMock.success).toHaveBeenCalledWith(
      expect.stringMatching(/instalado no tema “Dawn”/),
    );
  });

  it("conexão ok mas script falhou: avisa sem desfazer a conexão", async () => {
    fns.saveShopifyCredentials.mockResolvedValue({
      shopDomain: "minha-loja.myshopify.com",
      currency: "BRL",
      scopes: "read_products",
      script: { installed: false, error: "layout/theme.liquid não encontrado" },
    });
    const { dialog, onSaved } = renderDialog("vitrine");
    await fill(dialog, "minha-loja");
    fireEvent.click(dialog.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringMatching(/script não foi instalado: layout\/theme\.liquid/),
      expect.anything(),
    );
  });

  it("erro do servidor: toast em pt-BR e o modal continua aberto", async () => {
    fns.saveShopifyCredentials.mockRejectedValue(
      new Error("Client ID ou Client Secret inválidos. Confira os valores."),
    );
    const { dialog, onOpenChange, onSaved } = renderDialog("checkout");
    await fill(dialog, "minha-loja");
    fireEvent.click(dialog.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        expect.stringMatching(/Client ID ou Client Secret inválidos/),
        expect.anything(),
      ),
    );
    expect(onSaved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
