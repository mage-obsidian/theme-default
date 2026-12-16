// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2026 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const withoutTwigComments = (source: string): string => source.replace(/\{#[\s\S]*?#\}/g, "");
const withoutCssComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "");

describe("PDP buy form", () => {
    const forms = [
        "Magento_Catalog/templates/product/form/simple.twig",
        "Magento_Catalog/templates/product/form/downloadable.twig",
        "Magento_Catalog/templates/product/form/grouped.twig",
        "Magento_Catalog/templates/product/form/bundle.twig",
        "Magento_Catalog/templates/product/form/configurable/initial.twig",
    ];

    it.each(forms)("%s marks its form as the canonical buy form", (path) => {
        expect(read(path)).toMatch(/<form[^>]*data-buy-form\s+data-product-id="\{\{ (view\.getProductId\(\)|productId) \}\}"/);
    });

    it("resolves the form template through the registry instead of a type chain", () => {
        const view = withoutTwigComments(read("Magento_Catalog/templates/product/view.twig"));

        expect(view).toContain("include view.getFormTemplate()");
        expect(view).not.toMatch(/type_id/);
        expect(view).not.toMatch(/view\.is(Downloadable|Bundle)\(\)|elseif view\.is/);
    });

    it("hands the product id to the instant purchase island", () => {
        const view = read("Magento_Catalog/templates/product/view.twig");
        const island = view.slice(view.indexOf("InstantPurchaseButton"));

        expect(island).toMatch(/productId: view\.getProductId\(\)/);
    });

    it("feeds the configurable island its variant payloads", () => {
        const configurable = read("Magento_Catalog/templates/product/form/configurable.twig");

        expect(configurable).toContain("gallery.getVariantVideos()");
        expect(configurable).toContain("stock.getVariantStock()");
        expect(configurable).toContain("variantFpt.getJson()");
        for (const prop of ["variantFpt", "variantVideos", "variantStock"]) {
            expect(configurable).toMatch(new RegExp(`\\n    ${prop}: `));
        }
    });
});

describe("storefront wiring", () => {
    it("passes the registration flag to the mobile menu", () => {
        expect(read("Magento_Theme/templates/html/header/mobile-menu.twig")).toContain(
            "registrationEnabled: feature('registration')",
        );
    });

    it("keeps non-JS review pagination links", () => {
        const reviews = read("Magento_Review/templates/review/reviews.twig");

        expect(reviews).toContain('href="{{ reviews.getPageUrl(page)|escape_url }}"');
    });

    it("renders the checkout result details region from the success page", () => {
        const success = withoutTwigComments(read("Magento_Checkout/templates/checkout/success.twig"));
        const layout = read("Magento_Checkout/layout/checkout_onepage_success.xml");

        expect(success).toContain("child_html('checkout.result.details')");
        expect(layout).toContain('<move element="checkout.result.details" destination="checkout.success"/>');
    });

    it("attaches pickup details to the result region and to order emails only when the module is present", () => {
        const base = "MageObsidian_InventoryInStorePickup/layout/";

        expect(read(`${base}checkout_onepage_success.xml`)).toContain('referenceBlock name="checkout.result.details"');
        expect(read(`${base}sales_email_order_items.xml`)).toContain("OrderPickupDetails");
        expect(read(`${base}sales_email_order_shipment_items.xml`)).toContain("OrderPickupDetails");
        expect(read("MageObsidian_InventoryInStorePickup/templates/checkout/pickup-details.twig")).toContain(
            "getForLastOrder()",
        );
    });
});

describe("dialog notices", () => {
    it("declares a notice region in the filter panel dialog before its content", () => {
        const view = read("Magento_LayeredNavigation/templates/layer/view.twig");
        const dialog = view.slice(view.indexOf("<dialog"), view.indexOf("</dialog>"));

        expect(dialog).toContain('<div data-dialog-notices role="alert"></div>');
        expect(dialog.indexOf("data-dialog-notices")).toBeLessThan(dialog.indexOf('<nav class="ln"'));
    });
});

describe("order communications", () => {
    it("renders order and item gift messages in the order email without empty containers", () => {
        const items = read("Magento_Sales/templates/email/items.twig");
        const partial = read("Magento_Sales/templates/email/gift-message.twig");

        expect(items).toContain("giftMessage.getOrderMessageView(order)");
        expect(items).toContain("giftMessage.getItemMessageView(item)");
        expect(partial.trimStart().split("#}")[1].trimStart()).toMatch(/^\{% if message %\}/);
    });

    it("renders pickup details in order and shipment emails", () => {
        expect(read("Magento_Sales/templates/email/items.twig")).toContain("pickupDetails.getForOrder(order)");
        expect(read("Magento_Sales/templates/email/shipment/items.twig")).toContain("pickupDetails.getForOrder(order)");
    });

    it("groups bundle selections by option label in the order view and the order email", () => {
        expect(read("Magento_Sales/templates/order/items/item-options.twig")).toContain("getGroupedChildren(item)");
        expect(read("Magento_Sales/templates/email/items/order/bundle.twig")).toContain("getGroupedChildren(parent)");
        expect(read("MageObsidian_Sales/layout/sales_email_order_renderers.xml")).toContain('name="item_options_vm"');
    });

    it.each([
        ["Magento_Sales/templates/account/order-view.twig", "canShowAction(order, 'reorder')", "canShowAction(order, 'cancel')"],
        ["Magento_Sales/templates/account/order-history.twig", "canShowAction(order, 'reorder')", "canShowAction(order, 'cancel')"],
        ["Magento_Sales/templates/account/dashboard-orders.twig", "canShowAction(latest, 'reorder')", "canShowAction(latest, 'cancel')"],
    ])("%s hides actions rejected for received orders", (path, reorder, cancel) => {
        const template = read(path);

        expect(template).toContain(reorder);
        expect(template).toContain(cancel);
    });

    it.each([
        "Magento_Sales/templates/account/order-totals.twig",
        "Magento_Checkout/templates/cart/totals.twig",
    ])("%s consumes the policy-arranged totals without re-sorting them", (path) => {
        const template = withoutTwigComments(read(path));

        expect(template).toContain("block.getTotals()");
        expect(template).not.toMatch(/\|\s*(sort|reverse)\b/);
    });
});

describe("branded email stylesheets", () => {
    const sheets = ["web/css/email.css", "web/css/email-inline.css"];

    it.each(sheets)("%s has no unresolved custom properties or build directives", (path) => {
        const css = withoutCssComments(read(path));

        expect(css).not.toContain("var(");
        expect(css).not.toContain(":root");
        expect(css).not.toContain("@import");
        expect(css).not.toContain("@apply");
        expect(css).not.toMatch(/(^|[;{\s])--[a-z0-9-]+\s*:/i);
        expect(css.split("{").length).toBe(css.split("}").length);
    });

    it("keeps media queries out of the inlined sheet and in the head sheet", () => {
        expect(read("web/css/email-inline.css")).not.toContain("@media");
        expect(read("web/css/email.css")).toMatch(/@media\s+only\s+screen\s+and\s+\(max-width:\s*\d+px\)/);
    });

    it("carries the MageObsidian brand tokens as concrete colours", () => {
        const inline = withoutCssComments(read("web/css/email-inline.css"));
        const theme = read("web/css/theme.source.css");
        const accent = theme.match(/--color-accent:\s*(#[0-9a-f]{6})/i)?.[1] ?? "";
        const ink = theme.match(/--color-ink:\s*(#[0-9a-f]{6})/i)?.[1] ?? "";

        expect(accent).not.toBe("");
        expect(inline.toLowerCase()).toContain(accent.toLowerCase());
        expect(inline.toLowerCase()).toContain(ink.toLowerCase());
        expect(inline).not.toContain("#303f9f");
    });

    it("styles the classes the order email templates emit", () => {
        const inline = read("web/css/email-inline.css");

        for (const selector of [".gift-message", ".gift-message-order", ".pickup-details", ".bundle-group-title", ".bundle-group-selection"]) {
            expect(inline).toContain(selector);
        }
    });
});
